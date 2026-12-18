// Exact line tests against obstacles (bullets, line of sight) and A* pathfinding for bots.

// ---- Segment tests ----

// Where (0..1) the segment first enters the rectangle, or -1 if it misses. Liang-Barsky clipping.
function segmentRectEntry(x0, y0, x1, y1, rx, ry, rw, rh) {
  const dx = x1 - x0;
  const dy = y1 - y0;
  let t0 = 0;
  let t1 = 1;
  // Clip against the left/right slab, then the top/bottom slab.
  if (dx === 0) {
    if (x0 < rx || x0 > rx + rw) return -1;
  } else {
    let a = (rx - x0) / dx;
    let b = (rx + rw - x0) / dx;
    if (a > b) [a, b] = [b, a];
    if (a > t0) t0 = a;
    if (b < t1) t1 = b;
    if (t0 > t1) return -1;
  }
  if (dy === 0) {
    if (y0 < ry || y0 > ry + rh) return -1;
  } else {
    let a = (ry - y0) / dy;
    let b = (ry + rh - y0) / dy;
    if (a > b) [a, b] = [b, a];
    if (a > t0) t0 = a;
    if (b < t1) t1 = b;
    if (t0 > t1) return -1;
  }
  return t0;
}

// Where (0..1) the segment first enters the circle, or -1 if it misses.
function segmentCircleEntry(x0, y0, x1, y1, cx, cy, r) {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const fx = x0 - cx;
  const fy = y0 - cy;
  const c = fx * fx + fy * fy - r * r;
  if (c <= 0) return 0;
  const a = dx * dx + dy * dy;
  if (a === 0) return -1;
  const b = 2 * (fx * dx + fy * dy);
  const disc = b * b - 4 * a * c;
  if (disc < 0) return -1;
  const t = (-b - Math.sqrt(disc)) / (2 * a);
  return t >= 0 && t <= 1 ? t : -1;
}

function segmentObstacleEntry(ob, x0, y0, x1, y1) {
  if (ob.shape === 'rect') return segmentRectEntry(x0, y0, x1, y1, ob.x, ob.y, ob.w, ob.h);
  return segmentCircleEntry(x0, y0, x1, y1, ob.x, ob.y, ob.r);
}

// Visits every grid cell the segment passes through, in order (Amanatides-Woo traversal).
// Stops early when `visit` returns true.
function forEachGridCellOnSegment(grid, x0, y0, x1, y1, visit) {
  const c = grid.cellSize;
  const max = grid.cols - 1;
  let gx = clamp(Math.floor(x0 / c), 0, max);
  let gy = clamp(Math.floor(y0 / c), 0, max);
  const ex = clamp(Math.floor(x1 / c), 0, max);
  const ey = clamp(Math.floor(y1 / c), 0, max);
  const dx = x1 - x0;
  const dy = y1 - y0;
  const sx = dx > 0 ? 1 : -1;
  const sy = dy > 0 ? 1 : -1;
  const tdx = dx !== 0 ? Math.abs(c / dx) : Infinity;
  const tdy = dy !== 0 ? Math.abs(c / dy) : Infinity;
  let tmx = dx !== 0 ? (dx > 0 ? (gx + 1) * c - x0 : x0 - gx * c) / Math.abs(dx) : Infinity;
  let tmy = dy !== 0 ? (dy > 0 ? (gy + 1) * c - y0 : y0 - gy * c) / Math.abs(dy) : Infinity;
  for (let guard = 0; guard < grid.cols * 2 + 4; guard++) {
    if (visit(grid.cells[gy * grid.cols + gx])) return;
    if (gx === ex && gy === ey) return;
    if (tmx < tmy) {
      tmx += tdx;
      gx += sx;
    } else {
      tmy += tdy;
      gy += sy;
    }
    if (gx < 0 || gy < 0 || gx > max || gy > max) return;
  }
}

// The first solid obstacle along the segment and how far along it is hit (0..1), or null.
// Unlike sampling points, this can never skip over a thin wall or a closed door.
function firstSolidOnSegment(map, x0, y0, x1, y1) {
  const grid = map.grid;
  const stamp = ++grid.stamp;
  let best = null;
  let bestT = Infinity;
  forEachGridCellOnSegment(grid, x0, y0, x1, y1, cell => {
    for (const ob of cell) {
      if (ob.gridStamp === stamp) continue;
      ob.gridStamp = stamp;
      if (ob.dead || !ob.solid) continue;
      const t = segmentObstacleEntry(ob, x0, y0, x1, y1);
      if (t >= 0 && t < bestT) {
        bestT = t;
        best = ob;
      }
    }
    return false;
  });
  return best ? { ob: best, t: bestT } : null;
}

function segmentBlocked(map, x0, y0, x1, y1) {
  return firstSolidOnSegment(map, x0, y0, x1, y1) !== null;
}

// ---- Walkability along a straight line (used to skip pathfinding when the way is clear) ----

// True when a character can walk straight from one point to the other. The walk grid already
// keeps a character's radius away from walls, so checking the cells along the line is enough.
// The first few pixels are skipped so a bot pressed against a wall can still walk away from it.
function walkLineClear(map, x0, y0, x1, y1) {
  const d = dist(x0, y0, x1, y1);
  const steps = Math.ceil(d / 10);
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    if (t * d < 18) continue;
    if (!isWalkable(map, x0 + (x1 - x0) * t, y0 + (y1 - y0) * t)) return false;
  }
  return true;
}

// ---- A* over the walk grid ----

const NAV = {
  // Most cells one search may expand before it settles for the closest point it reached.
  budget: 9000,
  // Paths a frame may compute across all bots; the rest wait a frame and steer directly.
  perFrame: 5,
  // Paths are planned with a little extra weight on the heuristic, which is much faster
  // and still gives sensible routes.
  greed: 1.25,
};

class NavGrid {
  constructor(map) {
    this.map = map;
    this.n = map.walk.n;
    const cells = this.n * this.n;
    this.g = new Float32Array(cells);
    this.parent = new Int32Array(cells);
    this.seen = new Uint32Array(cells);
    this.closed = new Uint32Array(cells);
    this.heapCells = new Int32Array(cells);
    this.heapKeys = new Float32Array(cells);
    this.search = 0;
  }

  open(i) {
    return this.map.walk.reach[i] === 1;
  }

  // The walkable cell nearest to a point (a bot hugging a wall can stand in a "blocked" cell).
  snap(x, y) {
    const n = this.n;
    const cx = clamp(Math.floor(x / WALK_CELL), 0, n - 1);
    const cy = clamp(Math.floor(y / WALK_CELL), 0, n - 1);
    for (let ring = 0; ring < 8; ring++) {
      let best = -1;
      let bestD = Infinity;
      for (let gy = cy - ring; gy <= cy + ring; gy++) {
        for (let gx = cx - ring; gx <= cx + ring; gx++) {
          if (Math.max(Math.abs(gx - cx), Math.abs(gy - cy)) !== ring) continue;
          if (gx < 0 || gy < 0 || gx >= n || gy >= n) continue;
          const i = gy * n + gx;
          if (!this.open(i)) continue;
          const d = (gx - cx) ** 2 + (gy - cy) ** 2;
          if (d < bestD) {
            bestD = d;
            best = i;
          }
        }
      }
      if (best >= 0) return best;
    }
    return -1;
  }

  // Returns a list of waypoints from (sx, sy) toward (tx, ty), or null if there is no start cell.
  // When the goal can't be reached within the budget, the path ends at the closest cell found.
  find(sx, sy, tx, ty) {
    const n = this.n;
    const start = this.snap(sx, sy);
    const goal = this.snap(tx, ty);
    if (start < 0 || goal < 0) return null;
    const id = ++this.search;
    const gx = goal % n;
    const gy = (goal / n) | 0;
    const h = i => {
      const dx = Math.abs((i % n) - gx);
      const dy = Math.abs(((i / n) | 0) - gy);
      return (Math.max(dx, dy) + 0.414 * Math.min(dx, dy)) * NAV.greed;
    };
    let size = 0;
    const push = (cell, key) => {
      let i = size++;
      while (i > 0) {
        const parent = (i - 1) >> 1;
        if (this.heapKeys[parent] <= key) break;
        this.heapCells[i] = this.heapCells[parent];
        this.heapKeys[i] = this.heapKeys[parent];
        i = parent;
      }
      this.heapCells[i] = cell;
      this.heapKeys[i] = key;
    };
    const pop = () => {
      const top = this.heapCells[0];
      const lastCell = this.heapCells[--size];
      const lastKey = this.heapKeys[size];
      let i = 0;
      for (;;) {
        let child = i * 2 + 1;
        if (child >= size) break;
        if (child + 1 < size && this.heapKeys[child + 1] < this.heapKeys[child]) child++;
        if (this.heapKeys[child] >= lastKey) break;
        this.heapCells[i] = this.heapCells[child];
        this.heapKeys[i] = this.heapKeys[child];
        i = child;
      }
      this.heapCells[i] = lastCell;
      this.heapKeys[i] = lastKey;
      return top;
    };
    this.g[start] = 0;
    this.parent[start] = -1;
    this.seen[start] = id;
    push(start, h(start));
    let closest = start;
    let closestH = h(start);
    let expanded = 0;
    let found = false;
    while (size > 0 && expanded < NAV.budget) {
      const cell = pop();
      if (this.closed[cell] === id) continue;
      this.closed[cell] = id;
      expanded++;
      if (cell === goal) {
        found = true;
        break;
      }
      const hc = h(cell);
      if (hc < closestH) {
        closestH = hc;
        closest = cell;
      }
      const x = cell % n;
      const y = (cell / n) | 0;
      for (let oy = -1; oy <= 1; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          if (!ox && !oy) continue;
          const nx = x + ox;
          const ny = y + oy;
          if (nx < 0 || ny < 0 || nx >= n || ny >= n) continue;
          const next = ny * n + nx;
          if (!this.open(next) || this.closed[next] === id) continue;
          // No cutting corners past a wall end.
          if (ox && oy && (!this.open(y * n + nx) || !this.open(ny * n + x))) continue;
          const cost = this.g[cell] + (ox && oy ? 1.414 : 1);
          if (this.seen[next] === id && cost >= this.g[next]) continue;
          this.seen[next] = id;
          this.g[next] = cost;
          this.parent[next] = cell;
          push(next, cost + h(next));
        }
      }
    }
    const end = found ? goal : closest;
    const cells = [];
    for (let c = end, guard = 0; c >= 0 && guard < expanded + 2; c = this.parent[c], guard++) {
      cells.push(c);
      if (c === start) break;
    }
    cells.reverse();
    const points = cells.map(c => ({ x: ((c % n) + 0.5) * WALK_CELL, y: (((c / n) | 0) + 0.5) * WALK_CELL }));
    if (found) points.push({ x: tx, y: ty });
    return this.smooth(sx, sy, points);
  }

  // String pulling: drop every waypoint that can be skipped by walking in a straight line.
  smooth(sx, sy, points) {
    const out = [];
    let from = { x: sx, y: sy };
    let i = 0;
    while (i < points.length) {
      let j = Math.min(points.length - 1, i + 40);
      while (j > i && !walkLineClear(this.map, from.x, from.y, points[j].x, points[j].y)) j--;
      out.push(points[j]);
      from = points[j];
      i = j + 1;
    }
    return out;
  }
}

function navGrid(map) {
  if (!map.nav) map.nav = new NavGrid(map);
  return map.nav;
}
