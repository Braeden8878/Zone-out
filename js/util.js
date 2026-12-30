// Small math, random, geometry and drawing helpers shared by every system.

const TAU = Math.PI * 2;

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function smoothstep(t) {
  t = clamp(t, 0, 1);
  return t * t * (3 - 2 * t);
}

// Eases a value toward a target at a frame-rate independent speed.
function approach(value, target, dt, speed) {
  return value + (target - value) * (1 - Math.exp(-dt * speed));
}

function dist(ax, ay, bx, by) {
  return Math.hypot(bx - ax, by - ay);
}

function distSq(ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  return dx * dx + dy * dy;
}

function angleTo(ax, ay, bx, by) {
  return Math.atan2(by - ay, bx - ax);
}

// Shortest signed difference from angle a to angle b.
function angleDiff(a, b) {
  let d = (b - a) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return d;
}

function rand(min, max) {
  return min + Math.random() * (max - min);
}

function randInt(min, max) {
  return Math.floor(rand(min, max + 1));
}

function pick(list) {
  return list[Math.floor(Math.random() * list.length)];
}

function chance(p) {
  return Math.random() < p;
}

function weightedIndex(weights, random = Math.random) {
  const total = weights.reduce((sum, w) => sum + w, 0);
  let r = random() * total;
  for (let i = 0; i < weights.length; i++) {
    r -= weights[i];
    if (r < 0) return i;
  }
  return weights.length - 1;
}

function shuffle(list, random = Math.random) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

// Seeded generator (mulberry32) so a map seed always builds the same layout.
function makeRng(seed) {
  let s = seed >>> 0;
  const next = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    range: (min, max) => min + next() * (max - min),
    int: (min, max) => Math.floor(min + next() * (max - min + 1)),
    pick: list => list[Math.floor(next() * list.length)],
    chance: p => next() < p,
    shuffle: list => shuffle(list, next),
  };
}

function pointInRect(px, py, rx, ry, rw, rh) {
  return px >= rx && px <= rx + rw && py >= ry && py <= ry + rh;
}

function circleIntersectsRect(cx, cy, r, rx, ry, rw, rh) {
  const nx = clamp(cx, rx, rx + rw);
  const ny = clamp(cy, ry, ry + rh);
  return distSq(cx, cy, nx, ny) < r * r;
}

// Pushes a circular body out of a rectangle. Returns true if they overlapped.
function pushOutOfRect(body, r, rx, ry, rw, rh) {
  const nx = clamp(body.x, rx, rx + rw);
  const ny = clamp(body.y, ry, ry + rh);
  const dx = body.x - nx;
  const dy = body.y - ny;
  const d2 = dx * dx + dy * dy;
  if (d2 >= r * r) return false;
  if (d2 > 0.0001) {
    const d = Math.sqrt(d2);
    body.x += (dx / d) * (r - d);
    body.y += (dy / d) * (r - d);
    return true;
  }
  // The centre is inside the rectangle, so push out through the closest side.
  const left = body.x - rx;
  const right = rx + rw - body.x;
  const top = body.y - ry;
  const bottom = ry + rh - body.y;
  const m = Math.min(left, right, top, bottom);
  if (m === left) body.x = rx - r;
  else if (m === right) body.x = rx + rw + r;
  else if (m === top) body.y = ry - r;
  else body.y = ry + rh + r;
  return true;
}

function pushOutOfCircle(body, r, cx, cy, cr) {
  const dx = body.x - cx;
  const dy = body.y - cy;
  const min = r + cr;
  const d2 = dx * dx + dy * dy;
  if (d2 >= min * min) return false;
  const d = Math.sqrt(d2) || 0.01;
  body.x = cx + (dx / d) * min;
  body.y = cy + (dy / d) * min;
  return true;
}

// Buckets static objects into square cells so collision and drawing only look nearby.
class SpatialGrid {
  constructor(worldSize, cellSize) {
    this.cellSize = cellSize;
    this.cols = Math.ceil(worldSize / cellSize);
    this.cells = [];
    for (let i = 0; i < this.cols * this.cols; i++) this.cells.push([]);
    this.stamp = 0;
  }

  cellRange(x0, y0, x1, y1) {
    const c = this.cellSize;
    const max = this.cols - 1;
    return [
      clamp(Math.floor(x0 / c), 0, max), clamp(Math.floor(y0 / c), 0, max),
      clamp(Math.floor(x1 / c), 0, max), clamp(Math.floor(y1 / c), 0, max),
    ];
  }

  insert(obj, x0, y0, x1, y1) {
    const [a, b, c, d] = this.cellRange(x0, y0, x1, y1);
    obj.gridCells = [];
    for (let gy = b; gy <= d; gy++) {
      for (let gx = a; gx <= c; gx++) {
        const cell = this.cells[gy * this.cols + gx];
        cell.push(obj);
        obj.gridCells.push(cell);
      }
    }
  }

  remove(obj) {
    for (const cell of obj.gridCells || []) {
      const i = cell.indexOf(obj);
      if (i >= 0) cell.splice(i, 1);
    }
    obj.gridCells = [];
  }

  query(x0, y0, x1, y1) {
    const [a, b, c, d] = this.cellRange(x0, y0, x1, y1);
    const stamp = ++this.stamp;
    const out = [];
    for (let gy = b; gy <= d; gy++) {
      for (let gx = a; gx <= c; gx++) {
        for (const obj of this.cells[gy * this.cols + gx]) {
          if (obj.gridStamp !== stamp) {
            obj.gridStamp = stamp;
            out.push(obj);
          }
        }
      }
    }
    return out;
  }

  at(x, y) {
    const gx = Math.floor(x / this.cellSize);
    const gy = Math.floor(y / this.cellSize);
    if (gx < 0 || gy < 0 || gx >= this.cols || gy >= this.cols) return [];
    return this.cells[gy * this.cols + gx];
  }
}

function roundRectPath(ctx, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// Filled shape with the chunky dark outline used across the art style.
function fillStroke(ctx, fill, lineWidth = 3) {
  // Characters are cel shaded (characterFx.js).
  if (ctx.isToon) {
    ctx.fillStroke(fill, lineWidth);
    return;
  }
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = lineWidth;
  ctx.strokeStyle = INK;
  ctx.stroke();
}

function circlePath(ctx, x, y, r) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
}

const colorCache = new Map();

// Lightens (amount > 0) or darkens (amount < 0) a hex colour.
function shade(hex, amount) {
  const key = hex + amount;
  let out = colorCache.get(key);
  if (!out) {
    const n = parseInt(hex.slice(1), 16);
    const adjust = v => clamp(Math.round(amount > 0 ? v + (255 - v) * amount : v * (1 + amount)), 0, 255);
    out = `rgb(${adjust(n >> 16)}, ${adjust((n >> 8) & 255)}, ${adjust(n & 255)})`;
    colorCache.set(key, out);
  }
  return out;
}

function withAlpha(hex, alpha) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

function formatTime(seconds) {
  const s = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function drawOutlinedText(ctx, text, x, y, size, color, align = 'left', font = FONT_DISPLAY) {
  ctx.font = `${size}px ${font}`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = Math.max(3, size / 5);
  ctx.strokeStyle = INK;
  ctx.strokeText(text, x, y);
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
}

function pointSegmentDist(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const t = clamp(((px - x1) * dx + (py - y1) * dy) / (dx * dx + dy * dy || 1), 0, 1);
  return dist(px, py, x1 + dx * t, y1 + dy * t);
}

// Loose buckets rebuilt every frame for things that move (characters and ground items),
// so range checks only look at nearby cells instead of the whole list.
class Buckets {
  constructor(cellSize) {
    this.cellSize = cellSize;
    this.cells = new Map();
  }

  rebuild(list) {
    this.cells.clear();
    for (const obj of list) {
      const key = Math.floor(obj.x / this.cellSize) * 4096 + Math.floor(obj.y / this.cellSize);
      let cell = this.cells.get(key);
      if (!cell) this.cells.set(key, (cell = []));
      cell.push(obj);
    }
  }

  // Rebuilds only if something was added, taken or moved since the last time.
  refresh(list) {
    const was = this.last || (this.last = []);
    let same = was.length === list.length * 3;
    for (let i = 0, k = 0; same && i < list.length; i++, k += 3) same = was[k] === list[i] && was[k + 1] === list[i].x && was[k + 2] === list[i].y;
    if (same) return;
    was.length = 0;
    for (const obj of list) was.push(obj, obj.x, obj.y);
    this.rebuild(list);
  }

  query(x, y, r) {
    const c = this.cellSize;
    const out = [];
    for (let gx = Math.floor((x - r) / c); gx <= Math.floor((x + r) / c); gx++) {
      for (let gy = Math.floor((y - r) / c); gy <= Math.floor((y + r) / c); gy++) {
        const cell = this.cells.get(gx * 4096 + gy);
        if (cell) out.push(...cell);
      }
    }
    return out;
  }
}
