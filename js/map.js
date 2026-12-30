// Builds each themed map (named locations, buildings, nature, props, chests, loot spots)
// and draws the ground, decals, obstacles and roofs.

const OBSTACLE_KINDS = {
  tree: { hp: 160, solid: true, breakable: true },
  cactus: { hp: 110, solid: true, breakable: true },
  rock: { hp: 0, solid: true, breakable: false },
  bush: { hp: 0, solid: false, breakable: false },
  crate: { hp: 60, solid: true, breakable: true, dropChance: 0.55 },
  barrel: { hp: 35, solid: true, breakable: true, explosive: true },
  fence: { hp: 45, solid: true, breakable: true },
  wall: { hp: CONFIG.wallHp, solid: true, breakable: true },
  giftPile: { hp: 80, solid: true, breakable: true, dropChance: 1 },
  snowman: { hp: 70, solid: true, breakable: true },
  car: { hp: 380, solid: true, breakable: true },
  lighthouse: { hp: 0, solid: true, breakable: false },
  rail: { hp: 0, solid: true, breakable: false },
  // Doors stay open while the map is checked for walkability, then most of them close.
  door: { hp: 150, solid: false, breakable: true },
};

function createObstacle(kind, props) {
  const base = OBSTACLE_KINDS[kind];
  return {
    kind, shape: 'circle', hp: base.hp, maxHp: base.hp, solid: base.solid, breakable: base.breakable,
    dropChance: base.dropChance || 0, explosive: !!base.explosive, dead: false, hitTime: -9, ...props,
  };
}

function obstacleBounds(ob) {
  if (ob.shape === 'rect') return [ob.x, ob.y, ob.x + ob.w, ob.y + ob.h];
  const r = Math.max(ob.r, ob.canopy || 0);
  return [ob.x - r, ob.y - r, ob.x + r, ob.y + r];
}

function addObstacle(map, ob) {
  map.obstacles.push(ob);
  const [x0, y0, x1, y1] = obstacleBounds(ob);
  map.grid.insert(ob, x0, y0, x1, y1);
  return ob;
}

function obstacleOverlapsCircle(ob, x, y, r) {
  if (ob.shape === 'rect') return circleIntersectsRect(x, y, r, ob.x, ob.y, ob.w, ob.h);
  return distSq(x, y, ob.x, ob.y) < (r + ob.r) * (r + ob.r);
}

function obstacleCenter(ob) {
  return ob.shape === 'rect' ? { x: ob.x + ob.w / 2, y: ob.y + ob.h / 2 } : { x: ob.x, y: ob.y };
}

// ---- Generation ----

// Every match calls this with a fresh seed, so the layout is different each time,
// but the same seed always rebuilds the same map.
function generateMap(themeId, seed, size = CONFIG.worldSize) {
  const theme = MAP_THEMES[themeId];
  const rng = makeRng(seed);
  const map = {
    themeId, theme, size, seed,
    areaScale: (size / 4000) ** 2,
    obstacles: [], buildings: [], decals: [], chests: [], lootSpots: [], locations: [], roads: [], doors: [],
    // Water and lava areas, and docks (which keep you dry over water).
    hazards: [], docks: [],
    grid: new SpatialGrid(size, 200),
    // Areas that props must stay clear of: buildings, chests and roads.
    reserved: new SpatialGrid(size, 400),
    groundTile: makeGroundTile(theme, rng),
    groundPattern: null,
  };
  placeLocations(map, rng);
  placeHighLoot(map, rng);
  connectLocations(map, rng);
  placeHazards(map, rng);
  placeLandmarks(map, rng);
  for (const loc of map.locations) buildLocation(map, loc, rng);
  placeEpicChests(map, rng);
  scatterCabins(map, rng);
  plantForests(map, rng);
  scatterFences(map, rng);
  scatterNature(map, rng);
  scatterProps(map, rng);
  scatterCars(map, rng);
  scatterDecor(map, rng);
  scatterDetails(map, rng);
  for (let i = 0; i < scaled(map, CONFIG.counts.floorLoot); i++) {
    const spot = findFreeSpot(map, rng, 20);
    if (spot) map.lootSpots.push(spot);
  }
  ensureWalkable(map);
  closeDoors(map, rng);
  map.minimap = renderMinimapImage(map, 512);
  return map;
}

function scaled(map, n) {
  return Math.round(n * map.areaScale);
}

function reserveRect(map, x, y, w, h) {
  map.reserved.insert({ type: 'rect', x, y, w, h }, x, y, x + w, y + h);
}

function reserveCircle(map, x, y, r) {
  map.reserved.insert({ type: 'circle', x, y, r }, x - r, y - r, x + r, y + r);
}

// Roads are stored as short pieces so a grid lookup only returns the nearby part.
function reserveRoad(map, road) {
  const steps = Math.ceil(dist(road.x1, road.y1, road.x2, road.y2) / 200);
  for (let i = 0; i < steps; i++) {
    const a = i / steps;
    const b = (i + 1) / steps;
    const piece = {
      type: 'seg', w: road.w,
      x1: lerp(road.x1, road.x2, a), y1: lerp(road.y1, road.y2, a),
      x2: lerp(road.x1, road.x2, b), y2: lerp(road.y1, road.y2, b),
    };
    const pad = road.w / 2;
    map.reserved.insert(piece, Math.min(piece.x1, piece.x2) - pad, Math.min(piece.y1, piece.y2) - pad,
      Math.max(piece.x1, piece.x2) + pad, Math.max(piece.y1, piece.y2) + pad);
  }
}

function reservedHit(map, x, y, r) {
  for (const item of map.reserved.query(x - r, y - r, x + r, y + r)) {
    if (item.type === 'rect' && circleIntersectsRect(x, y, r, item.x, item.y, item.w, item.h)) return true;
    if (item.type === 'circle' && distSq(x, y, item.x, item.y) < (r + item.r) ** 2) return true;
    if (item.type === 'seg' && pointSegmentDist(x, y, item.x1, item.y1, item.x2, item.y2) < r + item.w / 2) return true;
    // A high loot compound keeps everything else out, except while it is being built itself.
    if (item.type === 'zone' && item.loc !== map.activeCompound && circleIntersectsRect(x, y, r, item.x, item.y, item.w, item.h)) return true;
  }
  return false;
}

function isAreaFree(map, x, y, r) {
  const s = map.size;
  if (x < r + 80 || y < r + 80 || x > s - r - 80 || y > s - r - 80) return false;
  for (const ob of map.grid.query(x - r - 40, y - r - 40, x + r + 40, y + r + 40)) {
    if (!ob.dead && obstacleOverlapsCircle(ob, x, y, r)) return false;
  }
  return !reservedHit(map, x, y, r);
}

function findFreeSpot(map, rng, r, center = null, spread = 0) {
  for (let i = 0; i < 40; i++) {
    const x = center ? center.x + rng.range(-spread, spread) : rng.range(0, map.size);
    const y = center ? center.y + rng.range(-spread, spread) : rng.range(0, map.size);
    if (isAreaFree(map, x, y, r)) return { x, y };
  }
  return null;
}

// One location per cell of a jittered grid keeps towns spread evenly, while the empty
// cells become wilderness between them.
function placeLocations(map, rng) {
  const cols = Math.max(2, Math.round(CONFIG.locationGrid * map.size / CONFIG.worldSize));
  const cell = map.size / cols;
  const cells = [];
  for (let gy = 0; gy < cols; gy++) for (let gx = 0; gx < cols; gx++) cells.push({ gx, gy });
  rng.shuffle(cells);
  const count = Math.min(cells.length, Math.round(CONFIG.locationCount * (cols * cols) / CONFIG.locationGrid ** 2));
  const names = rng.shuffle([...map.theme.locations]);
  const margin = cell * 0.3;
  for (let i = 0; i < count; i++) {
    const { gx, gy } = cells[i];
    map.locations.push({
      name: names[i % names.length],
      x: gx * cell + rng.range(margin, cell - margin),
      y: gy * cell + rng.range(margin, cell - margin),
      r: 480,
    });
  }
}

// ---- High loot locations ----

// Turns 2 or 3 of the towns into high loot compounds: away from the map edge (and the island's
// shore), spread apart, and given a themed name. Their area is reserved straight away so lakes,
// lava and forests stay out.
function placeHighLoot(map, rng) {
  const cfg = HIGH_LOOT;
  const s = map.size;
  const shore = (map.theme.features && map.theme.features.seaBorder) || 0;
  const want = rng.int(cfg.count[0], cfg.count[1]);
  const sites = rng.shuffle([...(HIGH_LOOT_SITES[map.themeId] || HIGH_LOOT_SITES.forest)]);
  const edgeOf = l => Math.min(l.x, l.y, s - l.x, s - l.y) - shore;
  const chosen = [];
  // Try strict spacing first and relax it only if a layout can't fit two.
  for (const relax of [1, 0.85, 0.7]) {
    chosen.length = 0;
    const pool = rng.shuffle(map.locations.filter(l => edgeOf(l) >= cfg.edgeMargin * relax));
    for (const loc of pool) {
      if (chosen.length >= want) break;
      if (chosen.every(c => dist(c.x, c.y, loc.x, loc.y) >= cfg.minApart * relax)) chosen.push(loc);
    }
    if (chosen.length >= cfg.count[0]) break;
  }
  // A layout with too few towns far enough in gets new spots instead.
  for (let tries = 0; chosen.length < cfg.count[0] && tries < 200; tries++) {
    const m = cfg.edgeMargin + shore;
    const spot = { x: rng.range(m, s - m), y: rng.range(m, s - m), r: 480, name: '' };
    if (chosen.every(c => dist(c.x, c.y, spot.x, spot.y) >= cfg.minApart * 0.7)) {
      // Drop any ordinary town that would overlap it.
      map.locations = map.locations.filter(l => dist(l.x, l.y, spot.x, spot.y) > 900);
      map.locations.push(spot);
      chosen.push(spot);
    }
  }
  chosen.forEach((loc, i) => {
    const site = sites[i % sites.length];
    loc.name = site.name;
    loc.r = cfg.radius;
    loc.highLoot = { kind: site.kind, color: cfg.color };
    // The compound sits a little inside the map so its walls clear the edge margin.
    loc.x = clamp(loc.x, cfg.halfSize + 300 + shore, s - cfg.halfSize - 300 - shore);
    loc.y = clamp(loc.y, cfg.halfSize + 300 + shore, s - cfg.halfSize - 300 - shore);
    const h = cfg.halfSize + 40;
    map.reserved.insert({ type: 'zone', loc, x: loc.x - h, y: loc.y - h, w: h * 2, h: h * 2 }, loc.x - h, loc.y - h, loc.x + h, loc.y + h);
  });
  map.highLoot = chosen;
}

// A walled compound with a big central keep, a few more buildings, piles of crates and much
// better loot. Gates are cut where roads come in, plus at least two more.
function buildHighLootLocation(map, loc, rng) {
  const cfg = HIGH_LOOT;
  const kind = loc.highLoot.kind;
  const half = cfg.halfSize;
  const x0 = loc.x - half;
  const y0 = loc.y - half;
  const size = half * 2;
  map.activeCompound = loc;
  addDecal(map, { type: 'compound', kind, x: x0 - 20, y: y0 - 20, w: size + 40, h: size + 40, color: map.theme.building.floor, stripe: cfg.color });

  // The keep: a large building in the middle with its own roof colour and emblem.
  const scale = map.theme.building.scale || 1;
  const kw = Math.round(rng.int(400, 460) * Math.min(scale, 1.1));
  const kh = Math.round(rng.int(300, 340) * Math.min(scale, 1.1));
  const before = map.buildings.length;
  for (let tries = 0; tries < 30 && map.buildings.length === before; tries++) {
    const kx = Math.round(loc.x - kw / 2 + rng.range(-60, 60));
    const ky = Math.round(loc.y - kh / 2 + rng.range(-60, 60));
    if (buildingFits(map, kx, ky, kw, kh)) createBuilding(map, kx, ky, kw, kh, rng);
  }
  const keep = map.buildings.length > before ? map.buildings[map.buildings.length - 1] : null;
  if (keep) {
    keep.keep = { kind, color: cfg.color };
    keep.roof = { vault: '#d9a521', fort: '#6b4428', base: '#5f6e3a', factory: '#c9354a' }[kind] || keep.roof;
    if (kind === 'factory') keep.interior = { type: 'conveyor', x: keep.x + 40, y: keep.y + keep.h / 2 - 18, w: keep.w - 80, h: 36 };
  }
  // Two to four smaller buildings around it, all inside the walls.
  const target = rng.int(2, 4);
  let built = 0;
  for (let tries = 0; tries < 160 && built < target; tries++) {
    const w = Math.round(rng.int(220, 300) * scale);
    const h = Math.round(rng.int(180, 240) * scale);
    const x = Math.round(loc.x + rng.range(-half + 90, half - 90 - w));
    const y = Math.round(loc.y + rng.range(-half + 90, half - 90 - h));
    if (buildingFits(map, x, y, w, h)) {
      createBuilding(map, x, y, w, h, rng);
      built++;
    }
  }
  // Cover in the yard: crate stacks everywhere, sandbag-like barrels for bases, and a few fences.
  const crates = kind === 'base' ? 14 : 9;
  for (let i = 0; i < crates; i++) {
    const spot = findFreeSpot(map, rng, 34, loc, half - 70);
    if (spot) addObstacle(map, createObstacle('crate', { shape: 'rect', x: spot.x - 23, y: spot.y - 23, w: 46, h: 46 }));
  }
  for (let i = 0; i < (kind === 'base' ? 4 : 2); i++) {
    const spot = findFreeSpot(map, rng, 26, loc, half - 70);
    if (spot) addObstacle(map, createObstacle('barrel', { x: spot.x, y: spot.y, r: 20 }));
  }

  // Chests: upgrade what the buildings already hold, then add more until the counts are met.
  const inside = c => Math.abs(c.x - loc.x) < half && Math.abs(c.y - loc.y) < half;
  const epic = rng.int(cfg.chests.epic[0], cfg.chests.epic[1]);
  const rare = rng.int(cfg.chests.rare[0], cfg.chests.rare[1]);
  const local = rng.shuffle(map.chests.filter(inside));
  const tiers = [...Array(epic).fill('epic'), ...Array(rare).fill('rare')];
  // The keep's chests are the best ones.
  if (keep) local.sort((a, b) => Number(pointInRect(b.x, b.y, keep.x, keep.y, keep.w, keep.h)) - Number(pointInRect(a.x, a.y, keep.x, keep.y, keep.w, keep.h)));
  for (const chest of local) {
    if (!tiers.length) {
      if (chest.tier === 'basic') chest.tier = 'rare';
      continue;
    }
    chest.tier = tiers.shift();
  }
  for (const tier of tiers) {
    const spot = findFreeSpot(map, rng, 30, loc, half - 80);
    if (spot) addChest(map, spot.x, spot.y, rng, tier);
  }
  for (const chest of map.chests.filter(inside)) chest.highLoot = loc;

  // Better floor loot, and sometimes one Legendary weapon.
  const spots = rng.int(cfg.floorSpots[0], cfg.floorSpots[1]);
  for (let i = 0; i < spots; i++) {
    const spot = findFreeSpot(map, rng, 20, loc, half - 60);
    if (spot) map.lootSpots.push({ ...spot, source: 'highFloor' });
  }
  if (rng.chance(cfg.legendaryChance)) {
    const spot = keep ? { x: keep.x + keep.w / 2 + rng.range(-60, 60), y: keep.y + keep.h / 2 + 50 } : findFreeSpot(map, rng, 20, loc, 200);
    if (spot) map.lootSpots.push({ ...spot, source: 'legendaryFloor' });
  }

  // The outer wall, with a gate wherever a road crosses it and at least two gates in all.
  const gateGap = 150;
  const gates = { top: [], bottom: [], left: [], right: [] };
  const edges = {
    top: [x0, y0, x0 + size, y0], bottom: [x0, y0 + size, x0 + size, y0 + size],
    left: [x0, y0, x0, y0 + size], right: [x0 + size, y0, x0 + size, y0 + size],
  };
  for (const road of map.roads) {
    for (const side of Object.keys(edges)) {
      const [ex0, ey0, ex1, ey1] = edges[side];
      const hit = segmentIntersection(road.x1, road.y1, road.x2, road.y2, ex0, ey0, ex1, ey1);
      if (!hit) continue;
      const along = side === 'top' || side === 'bottom' ? hit.x - x0 : hit.y - y0;
      gates[side].push(clamp(along, 120, size - 120));
    }
  }
  for (const side of rng.shuffle(['top', 'bottom', 'left', 'right'])) {
    if (Object.values(gates).filter(g => g.length).length >= 2) break;
    if (!gates[side].length) gates[side].push(rng.range(size * 0.3, size * 0.7));
  }
  const thick = kind === 'fort' ? 26 : 18;
  const wallSide = (side, horizontal, x, y) => {
    const cuts = gates[side].sort((a, b) => a - b);
    let from = 0;
    for (const c of [...cuts, size + gateGap / 2]) {
      const to = Math.min(size, c - gateGap / 2);
      if (to - from > 30) {
        if (horizontal) addWallLine(map, x + from, y, to - from, thick, true, null, side);
        else addWallLine(map, x, y + from, to - from, thick, false, null, side);
      }
      from = c + gateGap / 2;
    }
  };
  wallSide('top', true, x0, y0);
  wallSide('bottom', true, x0, y0 + size - thick);
  wallSide('left', false, x0, y0);
  wallSide('right', false, x0 + size - thick, y0);
  loc.gates = gates;
  map.activeCompound = null;
}

// A minimum spanning tree guarantees every town is linked, plus a few extra roads for loops.
function connectLocations(map, rng) {
  const locs = map.locations;
  const edges = [];
  for (let i = 0; i < locs.length; i++) {
    for (let j = i + 1; j < locs.length; j++) edges.push({ a: locs[i], b: locs[j], d: dist(locs[i].x, locs[i].y, locs[j].x, locs[j].y) });
  }
  edges.sort((p, q) => p.d - q.d);
  const group = new Map(locs.map(l => [l, l]));
  const root = l => (group.get(l) === l ? l : root(group.get(l)));
  const spare = [];
  for (const e of edges) {
    const ra = root(e.a);
    const rb = root(e.b);
    if (ra !== rb) {
      group.set(ra, rb);
      addRoad(map, e.a, e.b);
    } else if (e.d < map.size * 0.35) {
      spare.push(e);
    }
  }
  for (const e of spare.slice(0, Math.round(locs.length / 4))) {
    if (rng.chance(0.7)) addRoad(map, e.a, e.b);
  }
}

function addRoad(map, a, b) {
  // Roads into a high loot compound stop just inside its gate, leaving the yard for the keep.
  const trim = (from, to) => {
    if (!from.highLoot) return { x: from.x, y: from.y };
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const k = (HIGH_LOOT.halfSize - 60) / Math.max(Math.abs(dx), Math.abs(dy), 1);
    return { x: from.x + dx * k, y: from.y + dy * k };
  };
  const p1 = trim(a, b);
  const p2 = trim(b, a);
  const road = { x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y, w: map.theme.roadWidth || 90 };
  map.roads.push(road);
  addDecal(map, { type: 'path', ...road });
  reserveRoad(map, road);
}

function addDecal(map, decal) {
  if (decal.type === 'path') {
    const pad = decal.w;
    decal.bounds = [Math.min(decal.x1, decal.x2) - pad, Math.min(decal.y1, decal.y2) - pad,
      Math.max(decal.x1, decal.x2) + pad, Math.max(decal.y1, decal.y2) + pad];
  } else {
    decal.bounds = [decal.x, decal.y, decal.x + decal.w, decal.y + decal.h];
  }
  map.decals.push(decal);
}

function buildLocation(map, loc, rng) {
  if (loc.highLoot) {
    buildHighLootLocation(map, loc, rng);
    return;
  }
  const target = rng.int(3, 5);
  const scale = map.theme.building.scale || 1;
  let built = 0;
  for (let tries = 0; tries < 120 && built < target; tries++) {
    const w = Math.round(rng.int(240, 360) * scale);
    const h = Math.round(rng.int(190, 280) * scale);
    const x = Math.round(loc.x + rng.range(-380, 380) - w / 2);
    const y = Math.round(loc.y + rng.range(-380, 380) - h / 2);
    if (buildingFits(map, x, y, w, h)) {
      createBuilding(map, x, y, w, h, rng);
      built++;
    }
  }
  for (let i = 0; i < 5; i++) {
    const spot = findFreeSpot(map, rng, 34, loc, 460);
    if (spot) addObstacle(map, createObstacle('crate', { shape: 'rect', x: spot.x - 23, y: spot.y - 23, w: 46, h: 46 }));
  }
  const barrelSpot = findFreeSpot(map, rng, 26, loc, 460);
  if (barrelSpot) addObstacle(map, createObstacle('barrel', { x: barrelSpot.x, y: barrelSpot.y, r: 20 }));
  for (let i = 0; i < 6; i++) {
    const spot = findFreeSpot(map, rng, 20, loc, 420);
    if (spot) map.lootSpots.push(spot);
  }
}

// Lone cabins out in the wild give travellers something to loot between towns.
function scatterCabins(map, rng) {
  for (let i = 0; i < scaled(map, CONFIG.counts.cabins); i++) {
    for (let tries = 0; tries < 30; tries++) {
      const w = rng.int(200, 250);
      const h = rng.int(170, 210);
      const x = Math.round(rng.range(200, map.size - 200 - w));
      const y = Math.round(rng.range(200, map.size - 200 - h));
      const farFromTowns = map.locations.every(l => dist(x, y, l.x, l.y) > 900);
      if (farFromTowns && buildingFits(map, x, y, w, h)) {
        createBuilding(map, x, y, w, h, rng);
        break;
      }
    }
  }
}

function buildingFits(map, x, y, w, h) {
  if (x < 140 || y < 140 || x + w > map.size - 140 || y + h > map.size - 140) return false;
  const apart = map.buildings.every(b => !(x < b.x + b.w + 90 && x + w + 90 > b.x && y < b.y + b.h + 90 && y + h + 90 > b.y));
  if (!apart) return false;
  if (map.hazards.some(hz => hazardTouchesRect(hz, x - 40, y - 40, w + 80, h + 80))) return false;
  if (map.docks.some(d => x < d.x + d.w + 60 && x + w + 60 > d.x && y < d.y + d.h + 60 && y + h + 60 > d.y)) return false;
  // Keep a clear gap between buildings and roads.
  for (const item of map.reserved.query(x - 60, y - 60, x + w + 60, y + h + 60)) {
    // Landmarks, hazards and chests reserved earlier keep buildings off them too.
    if (item.type === 'rect' && x < item.x + item.w && x + w > item.x && y < item.y + item.h && y + h > item.y) return false;
    if (item.type === 'circle' && circleIntersectsRect(item.x, item.y, item.r, x, y, w, h)) return false;
    if (item.type !== 'seg') continue;
    for (let t = 0; t <= 1; t += 0.05) {
      const px = lerp(item.x1, item.x2, t);
      const py = lerp(item.y1, item.y2, t);
      if (circleIntersectsRect(px, py, item.w / 2 + 30, x, y, w, h)) return false;
    }
  }
  return true;
}

function createBuilding(map, x, y, w, h, rng) {
  const theme = map.theme;
  const t = 16;
  const building = { x, y, w, h, roof: rng.pick(theme.building.roofs), roofAlpha: 1, interior: null, doors: [], windows: [], details: roofDetails(rng, w, h) };
  const doorSides = rng.shuffle(['top', 'bottom', 'left', 'right']).slice(0, 2);
  const doorAt = {};
  for (const side of doorSides) doorAt[side] = rng.range(0.3, 0.7);
  const door = side => doorAt[side] ?? null;
  const walls = [
    addWallLine(map, x, y, w, t, true, door('top'), 'top'),
    addWallLine(map, x, y + h - t, w, t, true, door('bottom'), 'bottom'),
    addWallLine(map, x, y + t, h - t * 2, t, false, door('left'), 'left'),
    addWallLine(map, x + w - t, y + t, h - t * 2, t, false, door('right'), 'right'),
  ];
  building.doors = walls.filter(Boolean);
  for (const doorway of building.doors) doorway.ob.building = building;
  // Windows: one or two per wall, kept clear of the door. You can see shapes moving behind them.
  for (const side of ['top', 'bottom', 'left', 'right']) {
    const horizontal = side === 'top' || side === 'bottom';
    const length = horizontal ? w : h;
    const count = length > 260 ? rng.int(1, 2) : rng.int(0, 1);
    for (let i = 0; i < count; i++) {
      const k = count === 1 ? rng.range(0.25, 0.75) : (i === 0 ? rng.range(0.18, 0.38) : rng.range(0.62, 0.82));
      if (doorAt[side] !== undefined && Math.abs(k - doorAt[side]) * length < 90) continue;
      const along = k * length;
      building.windows.push(horizontal
        ? { side, horizontal, x: x + along, y: side === 'top' ? y + t / 2 : y + h - t / 2 }
        : { side, horizontal, x: side === 'left' ? x + t / 2 : x + w - t / 2, y: y + along });
    }
  }

  if (theme.decor === 'conveyors') {
    building.interior = { type: 'conveyor', x: x + 40, y: y + h / 2 - 18, w: w - 80, h: 36 };
  } else if (rng.chance(0.6)) {
    building.interior = { type: 'rug', x: x + w / 2 - 60, y: y + h / 2 - 40, w: 120, h: 80, color: rng.pick(['#b8433a', '#3d6e9e', '#6a8f3a']) };
  }
  map.buildings.push(building);
  reserveRect(map, x - 24, y - 24, w + 48, h + 48);

  // Every building has a chest, sometimes two, plus some loose loot on the floor.
  // Some of them are Rare chests.
  const chestCount = rng.chance(0.4) ? 2 : 1;
  for (let i = 0; i < chestCount; i++) {
    const cx = rng.range(x + 50, x + w - 50);
    let cy = rng.range(y + 50, y + h - 50);
    if (building.interior && building.interior.type === 'conveyor' && Math.abs(cy - (y + h / 2)) < 44) cy = y + 50;
    addChest(map, cx, cy, rng, rng.chance(LOOT_TABLE.placement.rareInBuilding) ? 'rare' : 'basic');
  }
  const loose = rng.int(1, 2);
  for (let i = 0; i < loose; i++) map.lootSpots.push({ x: rng.range(x + 40, x + w - 40), y: rng.range(y + 40, y + h - 40) });
}

// One straight wall split into short breakable segments, with an optional door gap.
// Returns the doorway (for drawing the door) when there is one.
function addWallLine(map, x, y, length, thickness, horizontal, doorAt, side) {
  const gap = 80;
  const spans = [];
  let doorway = null;
  if (doorAt === null) {
    spans.push([0, length]);
  } else {
    const mid = length * doorAt;
    spans.push([0, mid - gap / 2], [mid + gap / 2, length]);
    doorway = horizontal
      ? { x: x + mid, y: y + thickness / 2, horizontal, side, gap }
      : { x: x + thickness / 2, y: y + mid, horizontal, side, gap };
    // The door itself: a breakable obstacle filling the gap. It blocks movement, bullets
    // and line of sight while closed.
    const rect = horizontal
      ? { x: x + mid - gap / 2, y, w: gap, h: thickness }
      : { x, y: y + mid - gap / 2, w: thickness, h: gap };
    doorway.ob = addObstacle(map, createObstacle('door', {
      shape: 'rect', ...rect, open: true, swing: 1, toggleTime: -9, side, horizontal, cx: doorway.x, cy: doorway.y,
      hinge: map.doors.length % 2 ? 1 : -1,
    }));
    map.doors.push(doorway.ob);
  }
  for (const [start, end] of spans) {
    const pieces = Math.max(1, Math.ceil((end - start) / 90));
    const step = (end - start) / pieces;
    for (let i = 0; i < pieces; i++) {
      const a = start + i * step;
      const rect = horizontal
        ? { x: x + a, y, w: step, h: thickness }
        : { x, y: y + a, w: thickness, h: step };
      addObstacle(map, createObstacle('wall', { shape: 'rect', ...rect }));
    }
  }
  return doorway;
}

function addChest(map, x, y, rng, tier = 'basic') {
  const chest = { x, y, tier, opened: false, color: rng.pick(['#d6334a', '#2f9a5a', '#2f6fd6']), phase: rng.range(0, TAU) };
  map.chests.push(chest);
  reserveCircle(map, x, y, 30);
  return chest;
}

// The towns closest to the middle of the map see the most fights, so each gets one Epic chest.
function placeEpicChests(map, rng) {
  const mid = map.size / 2;
  const hot = [...map.locations].sort((a, b) => dist(a.x, a.y, mid, mid) - dist(b.x, b.y, mid, mid));
  for (const loc of hot.slice(0, LOOT_TABLE.placement.epicLocations)) {
    loc.hot = true;
    const local = map.chests.filter(c => dist(c.x, c.y, loc.x, loc.y) < loc.r + 200);
    if (local.length) {
      rng.pick(local).tier = 'epic';
      continue;
    }
    const spot = findFreeSpot(map, rng, 30, loc, 300);
    if (spot) addChest(map, spot.x, spot.y, rng, 'epic');
  }
}

function scatterFences(map, rng) {
  for (let i = 0; i < scaled(map, CONFIG.counts.fences); i++) {
    const start = findFreeSpot(map, rng, 40);
    if (!start) continue;
    const horizontal = rng.chance(0.5);
    const pieces = rng.int(3, 6);
    for (let p = 0; p < pieces; p++) {
      const x = horizontal ? start.x + p * 52 : start.x;
      const y = horizontal ? start.y : start.y + p * 52;
      const cx = horizontal ? x + 26 : x + 5;
      const cy = horizontal ? y + 5 : y + 26;
      if (!isAreaFree(map, cx, cy, 24)) break;
      addObstacle(map, createObstacle('fence', {
        shape: 'rect', x, y, w: horizontal ? 52 : 10, h: horizontal ? 10 : 52, horizontal,
      }));
    }
  }
}

function addTree(map, rng, x, y, r) {
  const kind = map.theme.tree.kind;
  if (kind === 'cactus') {
    addObstacle(map, createObstacle('cactus', { x, y, r, arms: rng.int(1, 2), flower: rng.chance(0.3) }));
  } else {
    const spread = kind === 'charred' ? rng.range(1.6, 2) : rng.range(2.3, 2.8);
    addObstacle(map, createObstacle('tree', {
      x, y, r, canopy: r * spread, variant: rng.int(0, 2), angle: rng.range(0, TAU),
      candy: kind === 'lollipop' ? rng.pick(['#ff6fa5', '#7ad0ff', '#ffd23f', '#8be07a', '#c792ea']) : null,
    }));
  }
}

// Dense patches of trees (or cactus groves) out between the towns.
function plantForests(map, rng) {
  for (let i = 0; i < scaled(map, CONFIG.counts.forests); i++) {
    let center = null;
    for (let tries = 0; tries < 30 && !center; tries++) {
      const x = rng.range(400, map.size - 400);
      const y = rng.range(400, map.size - 400);
      if (map.locations.every(l => dist(x, y, l.x, l.y) > 950)) center = { x, y };
    }
    if (!center) continue;
    const radius = rng.range(380, 700);
    const trees = Math.round((radius * radius) / 9000);
    for (let t = 0; t < trees; t++) {
      const a = rng.range(0, TAU);
      const d = Math.sqrt(rng.next()) * radius;
      const r = rng.range(18, 24);
      const x = center.x + Math.cos(a) * d;
      const y = center.y + Math.sin(a) * d;
      if (isAreaFree(map, x, y, r + 30)) addTree(map, rng, x, y, r);
    }
    for (let b = 0; b < 4; b++) {
      const spot = findFreeSpot(map, rng, 40, center, radius * 0.7);
      if (spot) addObstacle(map, createObstacle('bush', { x: spot.x, y: spot.y, r: 34, canopy: 34, blobs: bushBlobs(rng, 34, map.theme) }));
    }
  }
}

function scatterNature(map, rng) {
  const theme = map.theme;
  for (let i = 0; i < scaled(map, theme.tree.count * 0.6); i++) {
    const r = rng.range(18, 24);
    const spot = findFreeSpot(map, rng, r + 34);
    if (spot) addTree(map, rng, spot.x, spot.y, r);
  }
  const n = theme.nature;
  for (let i = 0; i < scaled(map, n.rocks); i++) {
    const r = rng.range(22, 40);
    const spot = findFreeSpot(map, rng, r + 20);
    if (spot) {
      addObstacle(map, createObstacle('rock', {
        x: spot.x, y: spot.y, r, points: rockPoints(rng),
        // Each rock gets its own shade, and some have a crack and pebbles around the base.
        tone: rng.range(-0.14, 0.1), crack: rng.chance(0.45) ? rng.range(0, TAU) : null,
        pebbles: Array.from({ length: rng.int(0, 3) }, () => ({ a: rng.range(0, TAU), d: rng.range(1.05, 1.35), s: rng.range(3, 6) })),
      }));
    }
  }
  for (let i = 0; i < scaled(map, n.bushes); i++) {
    const r = rng.range(30, 40);
    const spot = findFreeSpot(map, rng, r + 10);
    if (spot) addObstacle(map, createObstacle('bush', { x: spot.x, y: spot.y, r, canopy: r, blobs: bushBlobs(rng, r, map.theme) }));
  }
  for (let i = 0; i < scaled(map, n.snowmen); i++) {
    const spot = findFreeSpot(map, rng, 40);
    if (spot) addObstacle(map, createObstacle('snowman', { x: spot.x, y: spot.y, r: 22 }));
  }
  for (let i = 0; i < scaled(map, n.giftPiles); i++) {
    const spot = findFreeSpot(map, rng, 44);
    if (spot) addObstacle(map, createObstacle('giftPile', { x: spot.x, y: spot.y, r: 30, boxes: giftBoxes(rng) }));
  }
}

function rockPoints(rng) {
  const pts = [];
  for (let i = 0; i < 8; i++) pts.push(rng.range(0.82, 1.08));
  return pts;
}

const GUMDROP_COLORS = ['#e94f6a', '#ffb627', '#5fd25b', '#7a5cff', '#3aa0ff', '#ff7ad9'];

function bushBlobs(rng, r, theme) {
  const blobs = [];
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU + rng.range(-0.4, 0.4);
    const color = theme && theme.bushStyle === 'gumdrop' ? rng.pick(GUMDROP_COLORS) : null;
    blobs.push({ x: Math.cos(a) * r * 0.45, y: Math.sin(a) * r * 0.45, r: r * rng.range(0.55, 0.7), color });
  }
  return blobs;
}

function giftBoxes(rng) {
  const colors = ['#d6334a', '#2f9a5a', '#2f6fd6', '#e6a23a'];
  return [
    { x: -14, y: 6, s: 26, color: rng.pick(colors) },
    { x: 12, y: 8, s: 22, color: rng.pick(colors) },
    { x: -2, y: -14, s: 24, color: rng.pick(colors) },
  ];
}

function scatterProps(map, rng) {
  const c = CONFIG.counts;
  for (let i = 0; i < scaled(map, c.crates); i++) {
    const spot = findFreeSpot(map, rng, 34);
    if (spot) addObstacle(map, createObstacle('crate', { shape: 'rect', x: spot.x - 23, y: spot.y - 23, w: 46, h: 46 }));
  }
  for (let i = 0; i < scaled(map, c.barrels); i++) {
    const spot = findFreeSpot(map, rng, 28);
    if (spot) addObstacle(map, createObstacle('barrel', { x: spot.x, y: spot.y, r: 20 }));
  }
  for (let i = 0; i < scaled(map, c.outsideChests); i++) {
    const spot = findFreeSpot(map, rng, 30);
    if (spot) addChest(map, spot.x, spot.y, rng);
  }
}

// Small ground details all over the map: grass tufts, pebbles, twigs, snow lumps, rubble.
const DETAIL_STYLES = {
  forest: ['tuft', 'tuft', 'pebbles', 'twig', 'flower'],
  desert: ['pebbles', 'pebbles', 'drytuft', 'twig'],
  village: ['lump', 'lump', 'twig', 'pebbles'],
  workshop: ['lump', 'bolts', 'lump'],
  island: ['tuft', 'pebbles', 'drytuft'],
  city: ['rubble', 'rubble', 'paper', 'drytuft'],
  volcano: ['pebbles', 'rubble', 'ember'],
  gingerbread: ['lump', 'candy', 'lump', 'twig'],
};

function scatterDetails(map, rng) {
  const styles = DETAIL_STYLES[map.themeId] || ['pebbles'];
  const count = scaled(map, 220);
  for (let i = 0; i < count; i++) {
    const x = rng.range(80, map.size - 80);
    const y = rng.range(80, map.size - 80);
    if (map.hazards.some(hz => hazardTouchesRect(hz, x - 20, y - 20, 40, 40))) continue;
    if (map.buildings.some(b => pointInRect(x, y, b.x - 10, b.y - 10, b.w + 20, b.h + 20))) continue;
    const kind = rng.pick(styles);
    const bits = [];
    const n = kind === 'tuft' || kind === 'drytuft' ? rng.int(4, 7) : rng.int(2, 5);
    for (let j = 0; j < n; j++) bits.push({ x: rng.range(-16, 16), y: rng.range(-10, 10), s: rng.range(0.7, 1.3), r: rng.range(-0.6, 0.6), c: rng.range(0, 1) });
    addDecal(map, { type: 'detail', kind, x: x - 24, y: y - 24, w: 48, h: 48, cx: x, cy: y, bits });
  }
}

function drawDetail(ctx, d, theme) {
  const dark = theme.groundDark;
  ctx.lineCap = 'round';
  for (const b of d.bits) {
    const x = d.cx + b.x;
    const y = d.cy + b.y;
    switch (d.kind) {
      case 'tuft':
      case 'drytuft':
        ctx.strokeStyle = d.kind === 'tuft' ? shade(dark, -0.18 + b.c * 0.1) : shade(theme.speck, -0.25);
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + b.r * 6, y - 9 * b.s);
        ctx.stroke();
        break;
      case 'pebbles':
      case 'rubble':
        ctx.fillStyle = shade(theme.rock || '#8f8a94', -0.1 + b.c * 0.25);
        ctx.beginPath();
        if (d.kind === 'rubble') ctx.rect(x - 3 * b.s, y - 2.5 * b.s, 6 * b.s, 5 * b.s);
        else ctx.ellipse(x, y, 3.2 * b.s, 2.4 * b.s, b.r, 0, TAU);
        ctx.fill();
        break;
      case 'twig':
        ctx.strokeStyle = '#7b5634';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(x - 6 * b.s, y);
        ctx.lineTo(x + 6 * b.s, y + b.r * 6);
        ctx.stroke();
        break;
      case 'flower':
        ctx.fillStyle = b.c > 0.5 ? '#fff4a8' : '#ffffff';
        circlePath(ctx, x, y, 2.5 * b.s);
        ctx.fill();
        break;
      case 'lump':
        ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
        ctx.beginPath();
        ctx.ellipse(x, y, 7 * b.s, 3.5 * b.s, 0, 0, TAU);
        ctx.fill();
        ctx.fillStyle = 'rgba(140, 170, 210, 0.25)';
        ctx.beginPath();
        ctx.ellipse(x + 1, y + 2, 7 * b.s, 2 * b.s, 0, 0, Math.PI);
        ctx.fill();
        break;
      case 'bolts':
        ctx.fillStyle = '#8796a8';
        circlePath(ctx, x, y, 2.4 * b.s);
        ctx.fill();
        break;
      case 'paper':
        ctx.fillStyle = b.c > 0.5 ? '#efeae0' : '#d8d2c4';
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(b.r * 2);
        ctx.fillRect(-4, -3, 8, 6);
        ctx.restore();
        break;
      case 'ember':
        ctx.fillStyle = b.c > 0.6 ? '#ff8a3d' : '#5a4a46';
        circlePath(ctx, x, y, 2.2 * b.s);
        ctx.fill();
        break;
      case 'candy':
        ctx.fillStyle = GUMDROP_COLORS[Math.floor(b.c * GUMDROP_COLORS.length) % GUMDROP_COLORS.length];
        circlePath(ctx, x, y, 2.6 * b.s);
        ctx.fill();
        break;
      default:
        break;
    }
  }
  ctx.lineCap = 'butt';
}

function scatterDecor(map, rng) {
  const decor = map.theme.decor;
  const count = scaled(map, decor === 'conveyors' ? 14 : decor === 'cracks' ? 45 : 60);
  for (let i = 0; i < count; i++) {
    const x = rng.range(100, map.size - 300);
    const y = rng.range(100, map.size - 300);
    if (map.hazards.some(hz => hazardTouchesRect(hz, x, y, 120, 120))) continue;
    if (decor === 'shells' || decor === 'litter' || decor === 'sprinkles') {
      addDecal(map, { type: decor, x, y, w: 80, h: 80, bits: decorBits(rng, decor) });
    } else if (decor === 'cracks') {
      addDecal(map, { type: 'crack', x, y, w: 220, h: 220, lines: crackLines(rng), phase: rng.range(0, TAU) });
    } else if (decor === 'flowers') {
      addDecal(map, { type: 'flowers', x, y, w: 60, h: 60, dots: flowerDots(rng) });
    } else if (decor === 'dunes') {
      addDecal(map, { type: 'dune', x, y, w: rng.range(120, 220), h: 50 });
    } else if (decor === 'ice') {
      addDecal(map, { type: 'ice', x, y, w: rng.range(90, 180), h: rng.range(50, 90) });
    } else if (decor === 'conveyors') {
      const horizontal = rng.chance(0.5);
      addDecal(map, { type: 'conveyor', x, y, w: horizontal ? rng.range(240, 420) : 40, h: horizontal ? 40 : rng.range(240, 420) });
    }
  }
}

function decorBits(rng, decor) {
  const bits = [];
  const n = decor === 'litter' ? rng.int(1, 3) : rng.int(3, 6);
  for (let i = 0; i < n; i++) {
    const kind = decor === 'shells' ? rng.pick(['shell', 'star', 'hibiscus'])
      : decor === 'litter' ? rng.pick(['paper', 'manhole', 'puddle', 'paper'])
        : 'sprinkle';
    const colors = decor === 'shells' ? ['#ffb3a7', '#ffd8a8', '#ff6f91', '#fff1c9'] : decor === 'litter' ? ['#e8e4da', '#d8d2c4'] : GUMDROP_COLORS;
    bits.push({ x: rng.range(8, 72), y: rng.range(8, 72), kind, rot: rng.range(0, TAU), color: rng.pick(colors) });
  }
  return bits;
}

function crackLines(rng) {
  const lines = [];
  for (let b = 0; b < rng.int(2, 3); b++) {
    let x = 110;
    let y = 110;
    let a = rng.range(0, TAU);
    const pts = [[x, y]];
    for (let i = 0; i < 5; i++) {
      a += rng.range(-0.7, 0.7);
      x += Math.cos(a) * rng.range(16, 26);
      y += Math.sin(a) * rng.range(16, 26);
      pts.push([x, y]);
    }
    lines.push(pts);
  }
  return lines;
}

// Little rooftop props (AC units, vents), picked once so the roof never flickers.
function roofDetails(rng, w, h) {
  const list = [];
  for (let i = 0; i < rng.int(2, 4); i++) {
    list.push({ x: rng.range(0.12, 0.75) * w, y: rng.range(0.15, 0.7) * h, s: rng.range(22, 34), kind: rng.pick(['ac', 'vent', 'ac']) });
  }
  return list;
}

// ---- Hazards and landmarks ----

function hazardContains(hz, x, y) {
  if (hz.shape === 'rect') return pointInRect(x, y, hz.x, hz.y, hz.w, hz.h);
  const dx = (x - hz.x) / hz.rx;
  const dy = (y - hz.y) / hz.ry;
  return dx * dx + dy * dy < 1;
}

function hazardTouchesRect(hz, x, y, w, h) {
  if (hz.shape === 'rect') return x < hz.x + hz.w && x + w > hz.x && y < hz.y + hz.h && y + h > hz.y;
  const cx = clamp(hz.x, x, x + w);
  const cy = clamp(hz.y, y, y + h);
  return hazardContains(hz, cx, cy) || pointInRect(hz.x, hz.y, x, y, w, h);
}

// 'water', 'lava' or null. Docks keep you dry over water.
function hazardAt(map, x, y) {
  const list = map.hazards;
  if (!list || !list.length) return null;
  for (const hz of list) {
    if (!hazardContains(hz, x, y)) continue;
    if (hz.type === 'water' && map.docks.some(d => pointInRect(x, y, d.x, d.y, d.w, d.h))) return null;
    return hz.type;
  }
  return null;
}

// What the ground is made of here, for footsteps, prints and impact dust.
function surfaceAt(map, x, y) {
  const hz = hazardAt(map, x, y);
  if (hz === 'water') return 'water';
  if (hz === 'lava') return 'stone';
  const [ground, floor] = THEME_SURFACES[map.themeId] || ['grass', 'wood'];
  if (map.docks.some(d => pointInRect(x, y, d.x, d.y, d.w, d.h))) return 'wood';
  if (buildingAt(map, x, y)) return floor;
  return ground;
}

function addHazard(map, hz) {
  map.hazards.push(hz);
  if (hz.shape === 'rect') reserveRect(map, hz.x, hz.y, hz.w, hz.h);
  else reserveCircle(map, hz.x, hz.y, Math.max(hz.rx, hz.ry) + 30);
  hz.bounds = hz.shape === 'rect' ? [hz.x, hz.y, hz.x + hz.w, hz.y + hz.h]
    : [hz.x - hz.rx - 50, hz.y - hz.ry - 50, hz.x + hz.rx + 50, hz.y + hz.ry + 50];
}

// Pools sit out in the wild: away from towns and never across a road.
function placePools(map, rng, type, count, rxRange, ryRange) {
  for (let i = 0; i < count; i++) {
    for (let tries = 0; tries < 40; tries++) {
      const rx = rng.range(...rxRange);
      const ry = rng.range(...ryRange);
      const x = rng.range(500, map.size - 500);
      const y = rng.range(500, map.size - 500);
      const big = Math.max(rx, ry);
      if (map.locations.some(l => dist(x, y, l.x, l.y) < big + 650)) continue;
      if (reservedHit(map, x, y, big + 40)) continue;
      addHazard(map, { type, shape: 'ellipse', x, y, rx, ry, phase: rng.range(0, TAU) });
      break;
    }
  }
}

function placeHazards(map, rng) {
  const f = map.theme.features || {};
  if (f.seaBorder) {
    const b = f.seaBorder;
    const s = map.size;
    for (const r of [[0, 0, s, b], [0, s - b, s, b], [0, b, b, s - b * 2], [s - b, b, b, s - b * 2]]) {
      addHazard(map, { type: 'water', shape: 'rect', x: r[0], y: r[1], w: r[2], h: r[3], border: true });
    }
  }
  if (f.lagoons) placePools(map, rng, 'water', scaled(map, f.lagoons / 4), [180, 320], [130, 240]);
  if (f.lava) placePools(map, rng, 'lava', scaled(map, f.lava / 4), [90, 210], [80, 170]);
}

function placeLandmarks(map, rng) {
  const f = map.theme.features || {};
  if (f.dock) placeDock(map, rng);
  if (f.subway) placeSubway(map, rng);
}

// A wooden pier from the town nearest the sea out over the water, with a lighthouse on the shore.
function placeDock(map, rng) {
  const b = map.theme.features.seaBorder;
  const s = map.size;
  const edgeOf = l => Math.min(l.x, l.y, s - l.x, s - l.y);
  const loc = [...map.locations].sort((p, q) => edgeOf(p) - edgeOf(q))[0];
  if (!loc) return;
  const d = { left: loc.x, top: loc.y, right: s - loc.x, bottom: s - loc.y };
  const side = Object.keys(d).sort((p, q) => d[p] - d[q])[0];
  const len = b + 160;
  const along = side === 'left' || side === 'right' ? clamp(loc.y + rng.range(-120, 120), b + 200, s - b - 200) : clamp(loc.x + rng.range(-120, 120), b + 200, s - b - 200);
  const dock = side === 'left' ? { x: 30, y: along - 36, w: len, h: 72 }
    : side === 'right' ? { x: s - 30 - len, y: along - 36, w: len, h: 72 }
      : side === 'top' ? { x: along - 36, y: 30, w: 72, h: len }
        : { x: along - 36, y: s - 30 - len, w: 72, h: len };
  dock.side = side;
  map.docks.push(dock);
  addDecal(map, { type: 'dock', ...dock });
  reserveRect(map, dock.x - 10, dock.y - 10, dock.w + 20, dock.h + 20);
  // A Rare chest waits at the far end of the pier.
  const endX = side === 'left' ? dock.x + 50 : side === 'right' ? dock.x + dock.w - 50 : dock.x + 36;
  const endY = side === 'top' ? dock.y + 50 : side === 'bottom' ? dock.y + dock.h - 50 : dock.y + 36;
  addChest(map, endX, endY, rng, 'rare');
  // The lighthouse stands on the beach beside the pier.
  const inward = { left: [1, 0], right: [-1, 0], top: [0, 1], bottom: [0, -1] }[side];
  const perp = [inward[1], inward[0]];
  for (const k of [1, -1, 1.6, -1.6]) {
    const lx = (side === 'left' ? b + 110 : side === 'right' ? s - b - 110 : along) + perp[0] * 150 * k;
    const ly = (side === 'top' ? b + 110 : side === 'bottom' ? s - b - 110 : along) + perp[1] * 150 * k;
    if (!isAreaFree(map, lx, ly, 60)) continue;
    addObstacle(map, createObstacle('lighthouse', { x: lx, y: ly, r: 42, canopy: 60, beam: inward }));
    reserveCircle(map, lx, ly, 70);
    break;
  }
}

// Stairs down into the subway, fenced by railings, with a Rare chest at the bottom.
function placeSubway(map, rng) {
  const locs = rng.shuffle([...map.locations]);
  for (const loc of locs) {
    const spot = findFreeSpot(map, rng, 95, loc, 320);
    if (!spot) continue;
    const x = spot.x - 60;
    const y = spot.y - 50;
    addDecal(map, { type: 'subway', x, y, w: 120, h: 100 });
    addObstacle(map, createObstacle('rail', { shape: 'rect', x, y, w: 120, h: 10 }));
    addObstacle(map, createObstacle('rail', { shape: 'rect', x, y: y + 10, w: 10, h: 90 }));
    addObstacle(map, createObstacle('rail', { shape: 'rect', x: x + 110, y: y + 10, w: 10, h: 90 }));
    addChest(map, spot.x, y + 38, rng, 'rare');
    reserveRect(map, x - 20, y - 20, 160, 150);
    loc.name = 'Subway Station';
    return;
  }
}

const CAR_COLORS = ['#c0392b', '#2f6fd6', '#e0a13a', '#3a9b46', '#8e44ad', '#d8d4cc', '#4a4f5c'];

// Abandoned cars parked along the streets, plus a few crashed ones out in the open.
function scatterCars(map, rng) {
  const f = map.theme.features || {};
  if (!f.cars) return;
  const target = scaled(map, f.cars / 4);
  let placed = 0;
  const addCar = (cx, cy, horizontal) => {
    if (!isAreaFree(map, cx, cy, 54)) return false;
    const w = horizontal ? 96 : 46;
    const h = horizontal ? 46 : 96;
    addObstacle(map, createObstacle('car', { shape: 'rect', x: cx - w / 2, y: cy - h / 2, w, h, horizontal, color: rng.pick(CAR_COLORS), rust: rng.range(0, 1) }));
    placed++;
    return true;
  };
  for (const road of map.roads) {
    const len = dist(road.x1, road.y1, road.x2, road.y2);
    const dx = (road.x2 - road.x1) / len;
    const dy = (road.y2 - road.y1) / len;
    const horizontal = Math.abs(dx) > Math.abs(dy);
    for (let t = 200; t < len - 200 && placed < target; t += rng.range(220, 420)) {
      if (!rng.chance(0.55)) continue;
      const side = rng.chance(0.5) ? 1 : -1;
      const off = road.w / 2 + 62;
      addCar(road.x1 + dx * t - dy * off * side, road.y1 + dy * t + dx * off * side, horizontal);
    }
  }
  for (let i = 0; placed < target && i < target * 3; i++) {
    const spot = findFreeSpot(map, rng, 60);
    if (spot) addCar(spot.x, spot.y, rng.chance(0.5));
  }
}

function flowerDots(rng) {
  const colors = ['#ff6f91', '#ffd23f', '#ffffff', '#c792ea'];
  const dots = [];
  for (let i = 0; i < 6; i++) dots.push({ x: rng.range(6, 54), y: rng.range(6, 54), color: rng.pick(colors) });
  return dots;
}

function makeGroundTile(theme, rng) {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d');
  g.fillStyle = theme.ground;
  g.fillRect(0, 0, size, size);
  const wrap = (fn, x, y) => {
    for (const ox of [-size, 0, size]) for (const oy of [-size, 0, size]) fn(x + ox, y + oy);
  };
  g.fillStyle = theme.groundDark;
  for (let i = 0; i < 10; i++) {
    const x = rng.range(0, size);
    const y = rng.range(0, size);
    const rx = rng.range(20, 50);
    const ry = rng.range(12, 30);
    wrap((px, py) => {
      g.beginPath();
      g.ellipse(px, py, rx, ry, 0, 0, TAU);
      g.fill();
    }, x, y);
  }
  g.fillStyle = theme.speck;
  g.strokeStyle = theme.speck;
  g.lineWidth = 2;
  for (let i = 0; i < 40; i++) {
    const x = rng.range(4, size - 4);
    const y = rng.range(4, size - 4);
    if (theme.decor === 'flowers') {
      g.beginPath();
      g.moveTo(x - 3, y + 3);
      g.lineTo(x, y - 3);
      g.lineTo(x + 3, y + 3);
      g.stroke();
    } else {
      g.beginPath();
      g.arc(x, y, rng.range(1, 2.5), 0, TAU);
      g.fill();
    }
  }
  return canvas;
}

// ---- Reachability ----
// The map is rasterised into small cells a character could stand in. Any sizeable pocket
// that cannot be reached from the main open area gets opened up by removing the props
// around it, so random layouts can never trap anyone.

const WALK_CELL = 20;

function buildWalkGrid(map) {
  const n = Math.ceil(map.size / WALK_CELL);
  const blocked = new Uint8Array(n * n);
  const r = CONFIG.characterRadius;
  for (const ob of map.obstacles) {
    if (ob.dead || !ob.solid) continue;
    const x0 = ob.shape === 'rect' ? ob.x : ob.x - ob.r;
    const y0 = ob.shape === 'rect' ? ob.y : ob.y - ob.r;
    const x1 = ob.shape === 'rect' ? ob.x + ob.w : ob.x + ob.r;
    const y1 = ob.shape === 'rect' ? ob.y + ob.h : ob.y + ob.r;
    const gx0 = Math.max(0, Math.floor((x0 - r) / WALK_CELL));
    const gy0 = Math.max(0, Math.floor((y0 - r) / WALK_CELL));
    const gx1 = Math.min(n - 1, Math.floor((x1 + r) / WALK_CELL));
    const gy1 = Math.min(n - 1, Math.floor((y1 + r) / WALK_CELL));
    for (let gy = gy0; gy <= gy1; gy++) {
      for (let gx = gx0; gx <= gx1; gx++) {
        if (obstacleOverlapsCircle(ob, (gx + 0.5) * WALK_CELL, (gy + 0.5) * WALK_CELL, r)) blocked[gy * n + gx] = 1;
      }
    }
  }
  const edge = Math.ceil(r / WALK_CELL);
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < edge; k++) {
      blocked[k * n + i] = blocked[(n - 1 - k) * n + i] = 1;
      blocked[i * n + k] = blocked[i * n + n - 1 - k] = 1;
    }
  }
  return { n, blocked };
}

// Labels connected open areas. Returns the label array and each area's size and border cells.
function labelAreas(walk) {
  const { n, blocked } = walk;
  const label = new Int32Array(n * n);
  const areas = [null];
  const queue = new Int32Array(n * n);
  for (let start = 0; start < n * n; start++) {
    if (blocked[start] || label[start]) continue;
    const id = areas.length;
    const area = { id, size: 0, border: [] };
    areas.push(area);
    let head = 0;
    let tail = 0;
    queue[tail++] = start;
    label[start] = id;
    while (head < tail) {
      const cell = queue[head++];
      area.size++;
      const x = cell % n;
      const neighbours = [x > 0 ? cell - 1 : -1, x < n - 1 ? cell + 1 : -1, cell - n, cell + n];
      for (const next of neighbours) {
        if (next < 0 || next >= n * n) continue;
        if (blocked[next]) {
          if (area.border.length < 400) area.border.push(next);
        } else if (!label[next]) {
          label[next] = id;
          queue[tail++] = next;
        }
      }
    }
  }
  return { label, areas };
}

function ensureWalkable(map) {
  const minPocket = 30;
  for (let pass = 0; pass < 8; pass++) {
    const walk = buildWalkGrid(map);
    const { label, areas } = labelAreas(walk);
    const main = areas.slice(1).reduce((a, b) => (b.size > a.size ? b : a));
    let opened = false;
    for (const area of areas.slice(1)) {
      if (area === main || area.size < minPocket) continue;
      opened = openPocket(map, walk, area) || opened;
    }
    if (!opened || pass === 7) {
      const reach = new Uint8Array(label.length);
      for (let i = 0; i < label.length; i++) reach[i] = label[i] === main.id ? 1 : 0;
      map.walk = { n: walk.n, reach };
      break;
    }
  }
  map.obstacles = map.obstacles.filter(ob => !ob.dead);
  // Nobody should land, loot or wander into lava, so those cells don't count as walkable.
  const w = map.walk;
  for (const hz of map.hazards) {
    if (hz.type !== 'lava') continue;
    const gx0 = Math.max(0, Math.floor((hz.x - hz.rx - 30) / WALK_CELL));
    const gx1 = Math.min(w.n - 1, Math.floor((hz.x + hz.rx + 30) / WALK_CELL));
    const gy0 = Math.max(0, Math.floor((hz.y - hz.ry - 30) / WALK_CELL));
    const gy1 = Math.min(w.n - 1, Math.floor((hz.y + hz.ry + 30) / WALK_CELL));
    const pad = { ...hz, rx: hz.rx + 30, ry: hz.ry + 30 };
    for (let gy = gy0; gy <= gy1; gy++) {
      for (let gx = gx0; gx <= gx1; gx++) {
        if (hazardContains(pad, (gx + 0.5) * WALK_CELL, (gy + 0.5) * WALK_CELL)) w.reach[gy * w.n + gx] = 0;
      }
    }
  }
  for (const chest of map.chests) Object.assign(chest, nearestWalkable(map, chest.x, chest.y));
  map.lootSpots = map.lootSpots.map(s => ({ ...s, ...nearestWalkable(map, s.x, s.y) }));
}

// Removes the props bordering a closed-off pocket. Walls only go if nothing else is in the way.
function openPocket(map, walk, area) {
  const touching = new Set();
  for (const cell of area.border) {
    const x = (cell % walk.n + 0.5) * WALK_CELL;
    const y = (Math.floor(cell / walk.n) + 0.5) * WALK_CELL;
    for (const ob of map.grid.query(x - 30, y - 30, x + 30, y + 30)) {
      if (!ob.dead && ob.solid && obstacleOverlapsCircle(ob, x, y, CONFIG.characterRadius)) touching.add(ob);
    }
  }
  const props = [...touching].filter(ob => ob.kind !== 'wall');
  const remove = props.length ? props : [...touching].slice(0, 1);
  for (const ob of remove) {
    ob.dead = true;
    map.grid.remove(ob);
  }
  return remove.length > 0;
}

function isWalkable(map, x, y) {
  const w = map.walk;
  const gx = Math.floor(x / WALK_CELL);
  const gy = Math.floor(y / WALK_CELL);
  if (gx < 0 || gy < 0 || gx >= w.n || gy >= w.n) return false;
  return w.reach[gy * w.n + gx] === 1;
}

// Closest spot to (x, y) where a character can stand and walk to the rest of the map.
function nearestWalkable(map, x, y) {
  const w = map.walk;
  const cx = clamp(Math.floor(x / WALK_CELL), 0, w.n - 1);
  const cy = clamp(Math.floor(y / WALK_CELL), 0, w.n - 1);
  for (let ring = 0; ring < w.n; ring++) {
    for (let gy = cy - ring; gy <= cy + ring; gy++) {
      for (let gx = cx - ring; gx <= cx + ring; gx++) {
        if (Math.max(Math.abs(gx - cx), Math.abs(gy - cy)) !== ring) continue;
        if (gx < 0 || gy < 0 || gx >= w.n || gy >= w.n) continue;
        if (!w.reach[gy * w.n + gx]) continue;
        if (ring === 0 && !circleBlocked(map, x, y, CONFIG.characterRadius) && hazardAt(map, x, y) !== 'lava') return { x, y };
        return { x: (gx + 0.5) * WALK_CELL, y: (gy + 0.5) * WALK_CELL };
      }
    }
  }
  return { x, y };
}

// ---- Queries used by movement, bullets and AI ----

// Returns the obstacle that blocks bullets at this point, if any.
function solidAt(map, x, y) {
  for (const ob of map.grid.at(x, y)) {
    if (ob.dead || !ob.solid) continue;
    if (ob.shape === 'rect') {
      if (pointInRect(x, y, ob.x, ob.y, ob.w, ob.h)) return ob;
    } else if (distSq(x, y, ob.x, ob.y) < ob.r * ob.r) {
      return ob;
    }
  }
  return null;
}

// Exact test against every solid obstacle on the line, so thin walls and closed doors always block.
function segmentIntersection(ax, ay, bx, by, cx, cy, dx, dy) {
  const rx = bx - ax;
  const ry = by - ay;
  const sx = dx - cx;
  const sy = dy - cy;
  const den = rx * sy - ry * sx;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((cx - ax) * sy - (cy - ay) * sx) / den;
  const u = ((cx - ax) * ry - (cy - ay) * rx) / den;
  if (t < 0 || t > 1 || u < 0 || u > 1) return null;
  return { x: ax + rx * t, y: ay + ry * t };
}

function hasLineOfSight(map, x0, y0, x1, y1) {
  return !segmentBlocked(map, x0, y0, x1, y1);
}

function circleBlocked(map, x, y, r) {
  if (x < r || y < r || x > map.size - r || y > map.size - r) return true;
  for (const ob of map.grid.query(x - r, y - r, x + r, y + r)) {
    if (!ob.dead && ob.solid && obstacleOverlapsCircle(ob, x, y, r)) return true;
  }
  return false;
}

function resolveCollisions(map, body, r) {
  for (let pass = 0; pass < 2; pass++) {
    for (const ob of map.grid.query(body.x - r, body.y - r, body.x + r, body.y + r)) {
      if (ob.dead || !ob.solid) continue;
      if (ob.shape === 'rect') pushOutOfRect(body, r, ob.x, ob.y, ob.w, ob.h);
      else pushOutOfCircle(body, r, ob.x, ob.y, ob.r);
    }
  }
  body.x = clamp(body.x, r, map.size - r);
  body.y = clamp(body.y, r, map.size - r);
}

function isInBush(map, x, y) {
  return map.grid.at(x, y).some(ob => ob.kind === 'bush' && distSq(x, y, ob.x, ob.y) < ob.r * ob.r);
}

function buildingAt(map, x, y) {
  return map.buildings.find(b => pointInRect(x, y, b.x, b.y, b.w, b.h)) || null;
}

function locationAt(map, x, y) {
  return map.locations.find(l => distSq(x, y, l.x, l.y) < l.r * l.r) || null;
}

// Finds a spot behind the nearest solid obstacle, on the far side from a threat.
function findCover(map, x, y, threatX, threatY) {
  let best = null;
  for (const ob of map.grid.query(x - 320, y - 320, x + 320, y + 320)) {
    if (ob.dead || !ob.solid || ob.kind === 'fence' || ob.kind === 'door' || ob.explosive) continue;
    const c = obstacleCenter(ob);
    const size = ob.shape === 'rect' ? Math.max(ob.w, ob.h) / 2 : ob.r;
    const a = angleTo(threatX, threatY, c.x, c.y);
    const px = c.x + Math.cos(a) * (size + CONFIG.characterRadius + 10);
    const py = c.y + Math.sin(a) * (size + CONFIG.characterRadius + 10);
    const d = dist(x, y, px, py);
    if ((!best || d < best.d) && !circleBlocked(map, px, py, CONFIG.characterRadius)) best = { x: px, y: py, d };
  }
  return best;
}

// ---- Damage ----

function damageObstacle(world, ob, amount, attacker) {
  if (!ob.breakable || ob.dead) return;
  ob.hp -= amount;
  ob.hitTime = world.time;
  const c = obstacleCenter(ob);
  if (ob.hp <= 0) breakObstacle(world, ob, attacker, c);
}

const DEBRIS_COLORS = {
  tree: ['#7b4a2a', '#3aa64c', '#2b8a3d'],
  cactus: ['#4fa45a', '#3b8a47', '#9be3a2'],
  crate: ['#cf914e', '#9c6532', '#e8b177'],
  barrel: ['#d9413a', '#3b3540'],
  fence: ['#b07a41', '#ffffff', '#d6334a'],
  wall: ['#8b5a35', '#6b4428', '#c9a47a'],
  door: ['#8b5a35', '#b0773f', '#5c3a1f'],
  giftPile: ['#d6334a', '#2f9a5a', '#ffd23f', '#2f6fd6'],
  car: ['#8a8f99', '#c0392b', '#2d3039', '#9fc4d8'],
  snowman: ['#ffffff', '#e8eef7', '#f08a2c'],
};

function breakObstacle(world, ob, attacker, center) {
  ob.dead = true;
  world.map.grid.remove(ob);
  const colors = ob.kind === 'wall' ? [world.theme.building.wall, shade(world.theme.building.wall, 0.3)] : DEBRIS_COLORS[ob.kind];
  world.effects.debris(center.x, center.y, colors, ob.kind === 'fence' ? 8 : 16);
  if (ob.kind === 'tree') world.effects.leaves(center.x, center.y, [world.theme.tree.leaf, world.theme.tree.leafLight]);
  Sound.play('break', center.x, center.y);
  if (ob.explosive) {
    queueExplosion(world, center.x, center.y, CONFIG.barrel.radius, CONFIG.barrel.damage, attacker, 'Barrel');
  }
  if (ob.dropChance && Math.random() < ob.dropChance) {
    for (const item of rollLooseLoot('crate')) spawnGroundItem(world, item, center.x, center.y, true);
  }
}

// ---- Drawing ----

function drawMapGround(ctx, map, view) {
  if (!map.groundPattern) map.groundPattern = ctx.createPattern(map.groundTile, 'repeat');
  const x0 = Math.max(0, view.x0);
  const y0 = Math.max(0, view.y0);
  const x1 = Math.min(map.size, view.x1);
  const y1 = Math.min(map.size, view.y1);
  if (x1 <= x0 || y1 <= y0) return;
  ctx.fillStyle = map.groundPattern;
  ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 8;
  ctx.strokeRect(0, 0, map.size, map.size);
}

function inView(bounds, view) {
  return bounds[2] > view.x0 && bounds[0] < view.x1 && bounds[3] > view.y0 && bounds[1] < view.y1;
}

// `part` splits the ground for graphics.js: 'static' is everything that never moves (baked into the
// terrain once), 'live' is the rest. Without it, both are drawn.
const LIVE_DECALS = new Set(['conveyor', 'crack', 'dock']);

function drawDecals(ctx, map, view, time, part) {
  const theme = map.theme;
  drawHazards(ctx, map, view, time, part);
  // High loot compounds sit on a paved yard with a gold and black hazard border.
  for (const d of map.decals) {
    if (d.type !== 'compound' || part === 'live' || !inView(d.bounds, view)) continue;
    roundRectPath(ctx, d.x, d.y, d.w, d.h, 28);
    fillStroke(ctx, shade(d.color, -0.08), 5);
    ctx.save();
    roundRectPath(ctx, d.x + 4, d.y + 4, d.w - 8, d.h - 8, 24);
    ctx.clip();
    ctx.lineWidth = 16;
    ctx.setLineDash([26, 26]);
    ctx.strokeStyle = d.stripe;
    roundRectPath(ctx, d.x + 10, d.y + 10, d.w - 20, d.h - 20, 22);
    ctx.stroke();
    ctx.lineDashOffset = 26;
    ctx.strokeStyle = '#2a2433';
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.lineDashOffset = 0;
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.07)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let gx = d.x + 80; gx < d.x + d.w; gx += 80) {
      ctx.moveTo(gx, d.y);
      ctx.lineTo(gx, d.y + d.h);
    }
    for (let gy = d.y + 80; gy < d.y + d.h; gy += 80) {
      ctx.moveTo(d.x, gy);
      ctx.lineTo(d.x + d.w, gy);
    }
    ctx.stroke();
    ctx.restore();
  }
  for (const d of map.decals) {
    if (d.type !== 'compound' || part === 'static' || !inView(d.bounds, view)) continue;
    // Flags on the four corners, waving.
    for (const [fx, fy] of [[d.x + 34, d.y + 34], [d.x + d.w - 34, d.y + 34], [d.x + 34, d.y + d.h - 34], [d.x + d.w - 34, d.y + d.h - 34]]) {
      const wave = Math.sin(time * 4 + fx * 0.01) * 4;
      circlePath(ctx, fx, fy, 7);
      fillStroke(ctx, '#8b8f99', 3);
      ctx.beginPath();
      ctx.moveTo(fx, fy - 4);
      ctx.quadraticCurveTo(fx + 20, fy - 12 + wave, fx + 38, fy - 6 + wave);
      ctx.lineTo(fx + 36, fy + 12 + wave);
      ctx.quadraticCurveTo(fx + 18, fy + 6 + wave * 0.5, fx, fy + 10);
      ctx.closePath();
      fillStroke(ctx, d.stripe, 3);
    }
  }
  ctx.lineCap = 'round';
  for (const d of map.decals) {
    if (d.type !== 'path' || part === 'live' || !inView(d.bounds, view)) continue;
    ctx.strokeStyle = theme.pathEdge;
    ctx.lineWidth = d.w + 12;
    ctx.beginPath();
    ctx.moveTo(d.x1, d.y1);
    ctx.lineTo(d.x2, d.y2);
    ctx.stroke();
  }
  for (const d of map.decals) {
    if (d.type !== 'path' || part === 'live' || !inView(d.bounds, view)) continue;
    ctx.strokeStyle = theme.path;
    ctx.lineWidth = d.w;
    ctx.beginPath();
    ctx.moveTo(d.x1, d.y1);
    ctx.lineTo(d.x2, d.y2);
    ctx.stroke();
  }
  if (theme.pathStyle && part !== 'live') {
    for (const d of map.decals) {
      if (d.type === 'path' && inView(d.bounds, view)) drawPathMarkings(ctx, d, theme.pathStyle);
    }
  }
  for (const d of map.decals) {
    if (d.type === 'path' || !inView(d.bounds, view)) continue;
    if (part && LIVE_DECALS.has(d.type) !== (part === 'live')) continue;
    if (d.type === 'flowers') {
      for (const dot of d.dots) {
        ctx.fillStyle = dot.color;
        circlePath(ctx, d.x + dot.x, d.y + dot.y, 4);
        ctx.fill();
      }
    } else if (d.type === 'dune') {
      ctx.strokeStyle = theme.groundDark;
      ctx.lineWidth = 5;
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.moveTo(d.x, d.y + i * 16);
        ctx.quadraticCurveTo(d.x + d.w / 2, d.y + i * 16 - 14, d.x + d.w, d.y + i * 16);
        ctx.stroke();
      }
    } else if (d.type === 'ice') {
      ctx.fillStyle = 'rgba(170, 215, 245, 0.55)';
      ctx.beginPath();
      ctx.ellipse(d.x + d.w / 2, d.y + d.h / 2, d.w / 2, d.h / 2, 0, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.8)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(d.x + d.w * 0.3, d.y + d.h * 0.35);
      ctx.lineTo(d.x + d.w * 0.55, d.y + d.h * 0.3);
      ctx.stroke();
    } else if (d.type === 'conveyor') {
      drawConveyor(ctx, d, time);
    } else if (d.type === 'shells' || d.type === 'litter' || d.type === 'sprinkles') {
      drawDecorBits(ctx, d);
    } else if (d.type === 'crack') {
      drawCrack(ctx, d, time);
    } else if (d.type === 'detail') {
      drawDetail(ctx, d, theme);
    } else if (d.type === 'dock') {
      drawDock(ctx, d);
    } else if (d.type === 'subway') {
      drawSubway(ctx, d);
    }
  }
  ctx.lineCap = 'butt';
}

// Lane lines on city streets, sprinkles on frosting roads.
function drawPathMarkings(ctx, d, style) {
  const len = dist(d.x1, d.y1, d.x2, d.y2);
  const nx = -(d.y2 - d.y1) / len;
  const ny = (d.x2 - d.x1) / len;
  ctx.save();
  if (style === 'street') {
    ctx.strokeStyle = '#e8c547';
    ctx.lineWidth = 5;
    ctx.setLineDash([34, 30]);
    ctx.beginPath();
    ctx.moveTo(d.x1, d.y1);
    ctx.lineTo(d.x2, d.y2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
    ctx.lineWidth = 3;
    for (const side of [-1, 1]) {
      const o = (d.w / 2 - 8) * side;
      ctx.beginPath();
      ctx.moveTo(d.x1 + nx * o, d.y1 + ny * o);
      ctx.lineTo(d.x2 + nx * o, d.y2 + ny * o);
      ctx.stroke();
    }
  } else if (style === 'frosting') {
    ctx.lineWidth = 6;
    ctx.lineCap = 'round';
    GUMDROP_COLORS.slice(0, 4).forEach((color, i) => {
      const o = (i - 1.5) * d.w * 0.22;
      ctx.strokeStyle = color;
      ctx.setLineDash([2, 46]);
      ctx.lineDashOffset = i * 17;
      ctx.beginPath();
      ctx.moveTo(d.x1 + nx * o, d.y1 + ny * o);
      ctx.lineTo(d.x2 + nx * o, d.y2 + ny * o);
      ctx.stroke();
    });
  }
  ctx.restore();
}

function drawHazards(ctx, map, view, time, part) {
  // Beaches and scorched rims go under every pool first, then the water or lava on top.
  for (const hz of map.hazards) {
    if (part === 'live' || !inView(hz.bounds, view)) continue;
    if (hz.type === 'water') {
      ctx.fillStyle = '#f2dc9b';
      if (hz.shape === 'rect') {
        const pad = 80;
        ctx.fillRect(hz.x - pad, hz.y - pad, hz.w + pad * 2, hz.h + pad * 2);
      } else {
        ctx.beginPath();
        ctx.ellipse(hz.x, hz.y, hz.rx + 46, hz.ry + 46, 0, 0, TAU);
        ctx.fill();
      }
    } else {
      ctx.fillStyle = '#2a1f1c';
      ctx.beginPath();
      ctx.ellipse(hz.x, hz.y, hz.rx + 22, hz.ry + 22, 0, 0, TAU);
      ctx.fill();
    }
  }
  if (part === 'static') return;
  const rippling = Gfx.on('water');
  for (const hz of map.hazards) {
    if (!inView(hz.bounds, view)) continue;
    if (hz.type !== 'water') drawLava(ctx, hz, time);
    else if (!rippling) drawWater(ctx, hz, view, time);
  }
  if (rippling) drawShaderWater(ctx, Gfx.game, view);
}

function hazardPath(ctx, hz, grow = 0) {
  ctx.beginPath();
  if (hz.shape === 'rect') ctx.rect(hz.x - grow, hz.y - grow, hz.w + grow * 2, hz.h + grow * 2);
  else ctx.ellipse(hz.x, hz.y, hz.rx + grow, hz.ry + grow, 0, 0, TAU);
}

function drawWater(ctx, hz, view, time) {
  hazardPath(ctx, hz);
  ctx.fillStyle = '#5ec8e5';
  ctx.fill();
  if (!hz.border) {
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.7)';
    ctx.stroke();
  }
  ctx.save();
  hazardPath(ctx, hz);
  ctx.clip();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.18)';
  if (hz.shape !== 'rect') {
    ctx.beginPath();
    ctx.ellipse(hz.x, hz.y, hz.rx * 0.6, hz.ry * 0.6, 0, 0, TAU);
    ctx.fill();
  }
  // Gently moving ripple dashes, only where the camera can see.
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  const x0 = Math.max(view.x0, hz.bounds[0]);
  const y0 = Math.max(view.y0, hz.bounds[1]);
  const x1 = Math.min(view.x1, hz.bounds[2]);
  const y1 = Math.min(view.y1, hz.bounds[3]);
  ctx.beginPath();
  for (let y = Math.floor(y0 / 70) * 70; y < y1; y += 70) {
    for (let x = Math.floor(x0 / 90) * 90; x < x1; x += 90) {
      const ox = Math.sin(time * 1.2 + x * 0.01 + y * 0.02) * 10 + ((y / 70) % 2) * 45;
      ctx.moveTo(x + ox, y);
      ctx.quadraticCurveTo(x + ox + 10, y - 5, x + ox + 20, y);
    }
  }
  ctx.stroke();
  ctx.restore();
}

function drawLava(ctx, hz, time) {
  const pulse = 0.5 + Math.sin(time * 2 + hz.phase) * 0.5;
  hazardPath(ctx, hz, 6);
  ctx.fillStyle = withAlpha('#ff7a1a', 0.25 + pulse * 0.2);
  ctx.fill();
  hazardPath(ctx, hz);
  ctx.fillStyle = '#ff5a1a';
  ctx.fill();
  ctx.lineWidth = 5;
  ctx.strokeStyle = INK;
  ctx.stroke();
  ctx.save();
  hazardPath(ctx, hz);
  ctx.clip();
  ctx.fillStyle = '#ffb627';
  ctx.beginPath();
  ctx.ellipse(hz.x, hz.y, hz.rx * (0.55 + pulse * 0.08), hz.ry * (0.5 + pulse * 0.08), 0, 0, TAU);
  ctx.fill();
  ctx.fillStyle = '#fff1a8';
  for (let i = 0; i < 5; i++) {
    const a = hz.phase + i * 1.9 + time * 0.3;
    const k = (time * 0.6 + i * 0.37) % 1;
    circlePath(ctx, hz.x + Math.cos(a) * hz.rx * 0.6, hz.y + Math.sin(a) * hz.ry * 0.6, 3 + Math.sin(k * Math.PI) * 7);
    ctx.fill();
  }
  ctx.restore();
}

function drawDock(ctx, d) {
  ctx.fillStyle = 'rgba(0, 0, 0, 0.22)';
  ctx.fillRect(d.x + 8, d.y + 10, d.w, d.h);
  roundRectPath(ctx, d.x, d.y, d.w, d.h, 4);
  fillStroke(ctx, '#b98552', 4);
  ctx.strokeStyle = '#8f6236';
  ctx.lineWidth = 2;
  ctx.beginPath();
  const horizontal = d.w > d.h;
  const len = horizontal ? d.w : d.h;
  for (let i = 18; i < len; i += 18) {
    if (horizontal) {
      ctx.moveTo(d.x + i, d.y + 3);
      ctx.lineTo(d.x + i, d.y + d.h - 3);
    } else {
      ctx.moveTo(d.x + 3, d.y + i);
      ctx.lineTo(d.x + d.w - 3, d.y + i);
    }
  }
  ctx.stroke();
  for (let i = 30; i < len; i += 90) {
    for (const side of [0, 1]) {
      const px = horizontal ? d.x + i : d.x + side * d.w;
      const py = horizontal ? d.y + side * d.h : d.y + i;
      circlePath(ctx, px, py, 7);
      fillStroke(ctx, '#6b4428', 3);
    }
  }
}

function drawSubway(ctx, d) {
  roundRectPath(ctx, d.x, d.y, d.w, d.h, 4);
  fillStroke(ctx, '#3b3f47', 4);
  // Steps get darker as they go down.
  for (let i = 0; i < 6; i++) {
    ctx.fillStyle = shade('#7d8696', -i * 0.1);
    ctx.fillRect(d.x + 12, d.y + d.h - 16 - i * 13, d.w - 24, 11);
  }
  ctx.fillStyle = '#1f1d2b';
  ctx.fillRect(d.x + 12, d.y + 12, d.w - 24, 12);
  roundRectPath(ctx, d.x + d.w / 2 - 34, d.y - 30, 68, 24, 6);
  fillStroke(ctx, '#2f6fd6', 3);
  ctx.fillStyle = '#ffffff';
  ctx.font = `15px ${FONT_DISPLAY}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('SUBWAY', d.x + d.w / 2, d.y - 17);
}

function drawDecorBits(ctx, d) {
  for (const b of d.bits) {
    const x = d.x + b.x;
    const y = d.y + b.y;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(b.rot);
    if (b.kind === 'shell') {
      ctx.beginPath();
      ctx.moveTo(0, 6);
      ctx.arc(0, 0, 8, Math.PI * 0.85, Math.PI * 2.15);
      ctx.closePath();
      fillStroke(ctx, b.color, 2);
    } else if (b.kind === 'star') {
      starPath(ctx, 0, 0, 5, 9, 4);
      fillStroke(ctx, '#ff9a5a', 2);
    } else if (b.kind === 'hibiscus') {
      ctx.fillStyle = '#ff4f7a';
      for (let i = 0; i < 5; i++) {
        circlePath(ctx, Math.cos(i * 1.256) * 5, Math.sin(i * 1.256) * 5, 4.5);
        ctx.fill();
      }
      circlePath(ctx, 0, 0, 2.5);
      ctx.fillStyle = '#ffd23f';
      ctx.fill();
    } else if (b.kind === 'paper') {
      ctx.fillStyle = b.color;
      ctx.fillRect(-7, -9, 14, 18);
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.25)';
      ctx.lineWidth = 1;
      ctx.strokeRect(-7, -9, 14, 18);
    } else if (b.kind === 'manhole') {
      circlePath(ctx, 0, 0, 17);
      fillStroke(ctx, '#5d6068', 3);
      ctx.strokeStyle = '#43464d';
      ctx.lineWidth = 2;
      for (const o of [-8, 0, 8]) {
        ctx.beginPath();
        ctx.moveTo(-13, o);
        ctx.lineTo(13, o);
        ctx.stroke();
      }
    } else if (b.kind === 'puddle') {
      ctx.fillStyle = 'rgba(80, 110, 140, 0.35)';
      ctx.beginPath();
      ctx.ellipse(0, 0, 22, 12, 0, 0, TAU);
      ctx.fill();
    } else {
      ctx.fillStyle = b.color;
      roundRectPath(ctx, -6, -2, 12, 4, 2);
      ctx.fill();
    }
    ctx.restore();
  }
}

// Glowing cracks in the volcanic rock, pulsing slowly.
function drawCrack(ctx, d, time) {
  const glow = 0.55 + Math.sin(time * 1.6 + d.phase) * 0.35;
  ctx.lineJoin = 'round';
  for (const [width, color] of [[11, 'rgba(0, 0, 0, 0.4)'], [6, withAlpha('#ff6a1a', glow)], [2.5, withAlpha('#ffd23f', glow)]]) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    for (const line of d.lines) {
      line.forEach(([px, py], i) => (i ? ctx.lineTo(d.x + px, d.y + py) : ctx.moveTo(d.x + px, d.y + py)));
    }
    ctx.stroke();
  }
}

function drawConveyor(ctx, d, time) {
  const horizontal = d.w > d.h;
  roundRectPath(ctx, d.x, d.y, d.w, d.h, 8);
  fillStroke(ctx, '#4a5160', 4);
  ctx.save();
  roundRectPath(ctx, d.x + 4, d.y + 4, d.w - 8, d.h - 8, 6);
  ctx.clip();
  ctx.strokeStyle = '#6a7384';
  ctx.lineWidth = 4;
  const offset = (time * 40) % 24;
  const length = horizontal ? d.w : d.h;
  for (let i = -24; i < length + 24; i += 24) {
    ctx.beginPath();
    if (horizontal) {
      ctx.moveTo(d.x + i + offset, d.y);
      ctx.lineTo(d.x + i + offset + 10, d.y + d.h / 2);
      ctx.lineTo(d.x + i + offset, d.y + d.h);
    } else {
      ctx.moveTo(d.x, d.y + i + offset);
      ctx.lineTo(d.x + d.w / 2, d.y + i + offset + 10);
      ctx.lineTo(d.x + d.w, d.y + i + offset);
    }
    ctx.stroke();
  }
  const colors = ['#d6334a', '#2f9a5a', '#2f6fd6', '#e6a23a'];
  for (let i = 0; i * 110 < length; i++) {
    const p = ((time * 40 + i * 110) % (length + 40)) - 20;
    const bx = horizontal ? d.x + p : d.x + d.w / 2;
    const by = horizontal ? d.y + d.h / 2 : d.y + p;
    ctx.fillStyle = colors[i % colors.length];
    ctx.fillRect(bx - 11, by - 11, 22, 22);
    ctx.fillStyle = '#ffd23f';
    ctx.fillRect(bx - 2, by - 11, 4, 22);
    ctx.fillRect(bx - 11, by - 2, 22, 4);
  }
  ctx.restore();
}

function drawFloors(ctx, map, view, time) {
  const style = map.theme.building;
  for (const b of map.buildings) {
    if (!inView([b.x, b.y, b.x + b.w, b.y + b.h], view)) continue;
    ctx.fillStyle = style.floor;
    ctx.fillRect(b.x, b.y, b.w, b.h);
    ctx.strokeStyle = style.floorLine;
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let y = b.y + 26; y < b.y + b.h; y += 26) {
      ctx.moveTo(b.x, y);
      ctx.lineTo(b.x + b.w, y);
    }
    ctx.stroke();
    const inner = b.interior;
    if (inner && inner.type === 'rug') {
      roundRectPath(ctx, inner.x, inner.y, inner.w, inner.h, 12);
      fillStroke(ctx, inner.color, 3);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.5)';
      ctx.lineWidth = 3;
      roundRectPath(ctx, inner.x + 10, inner.y + 10, inner.w - 20, inner.h - 20, 8);
      ctx.stroke();
    } else if (inner && inner.type === 'conveyor') {
      drawConveyor(ctx, inner, time);
    }
    for (const door of b.doors) drawDoor(ctx, door, style);
  }
}

const DOOR_OUTWARD = { top: [0, -1], bottom: [0, 1], left: [-1, 0], right: [1, 0] };

// A welcome mat outside and the door itself swung open into the room.
function drawDoor(ctx, door, style) {
  const [ox, oy] = DOOR_OUTWARD[door.side];
  const half = door.gap / 2;
  ctx.save();
  ctx.translate(door.x, door.y);
  ctx.rotate(Math.atan2(oy, ox) - Math.PI / 2);
  // Local space: +y points out of the building, x runs along the wall.
  roundRectPath(ctx, -half + 8, 14, door.gap - 16, 22, 5);
  fillStroke(ctx, '#b8433a', 2.5);
  ctx.fillStyle = style.floor;
  ctx.fillRect(-half, -8, door.gap, 16);
  ctx.restore();
}

function drawObstacleBases(ctx, obstacles, map, time) {
  for (const ob of obstacles) {
    if (ob.dead || ob.kind === 'bush') continue;
    const flash = Math.max(0, 0.1 - (time - ob.hitTime)) * 10;
    ctx.save();
    applyWobble(ctx, ob, time);
    OBSTACLE_DRAW[ob.kind](ctx, ob, map.theme, time);
    if (flash > 0) {
      ctx.globalAlpha = flash * 0.6;
      ctx.fillStyle = '#ffffff';
      if (ob.shape === 'rect') ctx.fillRect(ob.x, ob.y, ob.w, ob.h);
      else {
        circlePath(ctx, ob.x, ob.y, ob.r);
        ctx.fill();
      }
    }
    ctx.restore();
  }
}

const OBSTACLE_DRAW = {
  tree(ctx, ob, theme) {
    ctx.fillStyle = plainShadow(0.16);
    circlePath(ctx, ob.x + 10, ob.y + 12, ob.canopy * 0.95);
    ctx.fill();
    circlePath(ctx, ob.x, ob.y, ob.r * (theme.tree.kind === 'lollipop' ? 0.45 : 0.8));
    fillStroke(ctx, theme.tree.trunk || '#7b4a2a', 3);
  },
  car(ctx, ob) {
    const { x, y, w, h } = ob;
    const hz = ob.horizontal;
    ctx.fillStyle = plainShadow(0.22);
    roundRectPath(ctx, x + 6, y + 8, w, h, 12);
    ctx.fill();
    // Wheels poke out from under the body.
    ctx.fillStyle = INK;
    for (const a of [0.2, 0.8]) {
      if (hz) {
        ctx.fillRect(x + w * a - 9, y - 4, 18, 8);
        ctx.fillRect(x + w * a - 9, y + h - 4, 18, 8);
      } else {
        ctx.fillRect(x - 4, y + h * a - 9, 8, 18);
        ctx.fillRect(x + w - 4, y + h * a - 9, 8, 18);
      }
    }
    roundRectPath(ctx, x, y, w, h, 12);
    fillStroke(ctx, ob.color, 3.5);
    // Roof and windscreens.
    const rx = hz ? x + w * 0.28 : x + 7;
    const ry = hz ? y + 7 : y + h * 0.28;
    const rw = hz ? w * 0.44 : w - 14;
    const rh = hz ? h - 14 : h * 0.44;
    roundRectPath(ctx, rx, ry, rw, rh, 6);
    fillStroke(ctx, shade(ob.color, 0.18), 2.5);
    ctx.fillStyle = '#9fc4d8';
    if (hz) {
      ctx.fillRect(rx - 10, ry + 2, 8, rh - 4);
      ctx.fillRect(rx + rw + 2, ry + 2, 7, rh - 4);
    } else {
      ctx.fillRect(rx + 2, ry - 10, rw - 4, 8);
      ctx.fillRect(rx + 2, ry + rh + 2, rw - 4, 7);
    }
    ctx.fillStyle = 'rgba(140, 80, 40, 0.55)';
    circlePath(ctx, x + w * (0.3 + ob.rust * 0.4), y + h * (0.65 - ob.rust * 0.3), 6 + ob.rust * 4);
    ctx.fill();
    if (ob.hp < ob.maxHp * 0.5) {
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x + w * 0.6, y + 3);
      ctx.lineTo(x + w * 0.5, y + h * 0.4);
      ctx.lineTo(x + w * 0.66, y + h * 0.6);
      ctx.stroke();
    }
  },
  lighthouse(ctx, ob) {
    ctx.fillStyle = plainShadow(0.22);
    circlePath(ctx, ob.x + 12, ob.y + 16, ob.r * 1.1);
    ctx.fill();
    circlePath(ctx, ob.x, ob.y, ob.r + 8);
    fillStroke(ctx, '#a3abb5', 4);
  },
  rail(ctx, ob) {
    ctx.fillStyle = '#c3c9d2';
    ctx.fillRect(ob.x, ob.y, ob.w, ob.h);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.5;
    ctx.strokeRect(ob.x, ob.y, ob.w, ob.h);
  },
  cactus(ctx, ob, theme) {
    const t = theme.tree;
    ctx.fillStyle = plainShadow(0.16);
    circlePath(ctx, ob.x + 6, ob.y + 8, ob.r * 1.2);
    ctx.fill();
    for (let i = 0; i < ob.arms; i++) {
      const side = i === 0 ? 1 : -1;
      circlePath(ctx, ob.x + side * (ob.r + 4), ob.y - 6 * side, ob.r * 0.55);
      fillStroke(ctx, t.leaf, 3);
    }
    circlePath(ctx, ob.x, ob.y, ob.r);
    fillStroke(ctx, t.leaf, 4);
    ctx.strokeStyle = t.leafDark;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(ob.x - ob.r * 0.5, ob.y - ob.r * 0.6);
    ctx.lineTo(ob.x - ob.r * 0.5, ob.y + ob.r * 0.6);
    ctx.moveTo(ob.x + ob.r * 0.5, ob.y - ob.r * 0.6);
    ctx.lineTo(ob.x + ob.r * 0.5, ob.y + ob.r * 0.6);
    ctx.stroke();
    if (ob.flower) {
      circlePath(ctx, ob.x, ob.y - ob.r * 0.2, 6);
      fillStroke(ctx, '#ff6f91', 2);
    }
  },
  rock(ctx, ob, theme) {
    ctx.fillStyle = plainShadow(0.18);
    circlePath(ctx, ob.x + 6, ob.y + 8, ob.r);
    ctx.fill();
    const color = shade(theme.rock, ob.tone || 0);
    if (ob.pebbles) {
      for (const p of ob.pebbles) {
        circlePath(ctx, ob.x + Math.cos(p.a) * ob.r * p.d, ob.y + Math.sin(p.a) * ob.r * p.d, p.s);
        fillStroke(ctx, color, 2);
      }
    }
    ctx.beginPath();
    ob.points.forEach((k, i) => {
      const a = (i / ob.points.length) * TAU;
      const px = ob.x + Math.cos(a) * ob.r * k;
      const py = ob.y + Math.sin(a) * ob.r * k;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.closePath();
    ctx.lineJoin = 'round';
    fillStroke(ctx, color, 4);
    ctx.fillStyle = theme.snow ? '#ffffff' : shade(color, 0.3);
    ctx.beginPath();
    ctx.ellipse(ob.x - ob.r * 0.25, ob.y - ob.r * 0.3, ob.r * 0.45, ob.r * 0.3, -0.4, 0, TAU);
    ctx.fill();
    if (ob.crack !== null && ob.crack !== undefined) {
      const a = ob.crack;
      ctx.strokeStyle = shade(color, -0.35);
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(ob.x + Math.cos(a) * ob.r * 0.75, ob.y + Math.sin(a) * ob.r * 0.75);
      ctx.lineTo(ob.x + Math.cos(a) * ob.r * 0.2 + 4, ob.y + Math.sin(a) * ob.r * 0.2);
      ctx.lineTo(ob.x + Math.cos(a + 0.5) * ob.r * 0.05, ob.y + Math.sin(a + 0.5) * ob.r * 0.05);
      ctx.stroke();
    }
  },
  crate(ctx, ob, theme) {
    ctx.fillStyle = plainShadow(0.18);
    ctx.fillRect(ob.x + 5, ob.y + 7, ob.w, ob.h);
    roundRectPath(ctx, ob.x, ob.y, ob.w, ob.h, 5);
    fillStroke(ctx, theme.crate, 3);
    ctx.strokeStyle = shade(theme.crate, -0.3);
    ctx.lineWidth = 3;
    ctx.strokeRect(ob.x + 6, ob.y + 6, ob.w - 12, ob.h - 12);
    ctx.beginPath();
    ctx.moveTo(ob.x + 6, ob.y + 6);
    ctx.lineTo(ob.x + ob.w - 6, ob.y + ob.h - 6);
    ctx.stroke();
    if (ob.hp < ob.maxHp * 0.5) {
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(ob.x + ob.w * 0.7, ob.y + 4);
      ctx.lineTo(ob.x + ob.w * 0.55, ob.y + ob.h * 0.35);
      ctx.lineTo(ob.x + ob.w * 0.72, ob.y + ob.h * 0.5);
      ctx.stroke();
    }
  },
  barrel(ctx, ob, theme) {
    ctx.fillStyle = plainShadow(0.18);
    circlePath(ctx, ob.x + 5, ob.y + 7, ob.r);
    ctx.fill();
    circlePath(ctx, ob.x, ob.y, ob.r);
    fillStroke(ctx, theme.barrel, 4);
    ctx.strokeStyle = '#ffd23f';
    ctx.lineWidth = 4;
    circlePath(ctx, ob.x, ob.y, ob.r * 0.62);
    ctx.stroke();
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.moveTo(ob.x, ob.y - 7);
    ctx.lineTo(ob.x + 6, ob.y + 5);
    ctx.lineTo(ob.x - 6, ob.y + 5);
    ctx.closePath();
    ctx.fill();
  },
  fence(ctx, ob, theme) {
    roundRectPath(ctx, ob.x, ob.y, ob.w, ob.h, 4);
    if (theme.fence === 'candy') {
      fillStroke(ctx, '#ffffff', 3);
      ctx.save();
      roundRectPath(ctx, ob.x, ob.y, ob.w, ob.h, 4);
      ctx.clip();
      ctx.strokeStyle = '#e0313f';
      ctx.lineWidth = 5;
      ctx.beginPath();
      for (let i = -60; i < 60; i += 14) {
        ctx.moveTo(ob.x + i, ob.y + 60);
        ctx.lineTo(ob.x + i + 60, ob.y);
      }
      ctx.stroke();
      ctx.restore();
      roundRectPath(ctx, ob.x, ob.y, ob.w, ob.h, 4);
      ctx.strokeStyle = INK;
      ctx.lineWidth = 3;
      ctx.stroke();
    } else {
      fillStroke(ctx, theme.fenceColor, 3);
      ctx.fillStyle = shade(theme.fenceColor, -0.25);
      const post = 14;
      if (ob.horizontal) ctx.fillRect(ob.x + ob.w - post / 2, ob.y - 2, post / 2, ob.h + 4);
      else ctx.fillRect(ob.x - 2, ob.y + ob.h - post / 2, ob.w + 4, post / 2);
    }
  },
  // The door leaf swings from its hinge into the room. Closed it fills the doorway.
  door(ctx, ob, theme) {
    const inward = DOOR_OUTWARD[ob.side].map(v => -v);
    const along = ob.horizontal ? [1, 0] : [0, 1];
    const hingeX = ob.horizontal ? (ob.hinge < 0 ? ob.x : ob.x + ob.w) : ob.x + ob.w / 2;
    const hingeY = ob.horizontal ? ob.y + ob.h / 2 : (ob.hinge < 0 ? ob.y : ob.y + ob.h);
    const closedA = Math.atan2(along[1] * -ob.hinge, along[0] * -ob.hinge);
    const openA = Math.atan2(inward[1], inward[0]);
    const k = smoothstep(clamp(ob.swing, 0, 1));
    const a = closedA + angleDiff(closedA, openA) * k;
    const length = (ob.horizontal ? ob.w : ob.h) - 4;
    ctx.save();
    ctx.translate(hingeX, hingeY);
    ctx.rotate(a);
    ctx.fillStyle = plainShadow(0.2);
    ctx.fillRect(4, -2, length, 12);
    roundRectPath(ctx, 0, -5, length, 10, 3);
    fillStroke(ctx, ob.hp < ob.maxHp * 0.5 ? '#94603a' : '#a86b3c', 2.5);
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.25)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(6, 0);
    ctx.lineTo(length - 6, 0);
    ctx.stroke();
    circlePath(ctx, length - 10, 0, 3);
    fillStroke(ctx, '#ffd23f', 1.5);
    if (ob.hp < ob.maxHp * 0.5) {
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(length * 0.4, -5);
      ctx.lineTo(length * 0.48, 0);
      ctx.lineTo(length * 0.42, 5);
      ctx.stroke();
    }
    ctx.restore();
  },
  wall(ctx, ob, theme) {
    ctx.fillStyle = theme.building.wall;
    ctx.fillRect(ob.x, ob.y, ob.w, ob.h);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    ctx.strokeRect(ob.x, ob.y, ob.w, ob.h);
    if (ob.hp < ob.maxHp * 0.5) {
      ctx.fillStyle = 'rgba(0, 0, 0, 0.25)';
      ctx.fillRect(ob.x + ob.w * 0.3, ob.y + ob.h * 0.3, ob.w * 0.3, ob.h * 0.4);
    }
  },
  giftPile(ctx, ob) {
    ctx.fillStyle = plainShadow(0.18);
    circlePath(ctx, ob.x + 6, ob.y + 8, ob.r);
    ctx.fill();
    for (const box of ob.boxes) {
      const x = ob.x + box.x - box.s / 2;
      const y = ob.y + box.y - box.s / 2;
      roundRectPath(ctx, x, y, box.s, box.s, 4);
      fillStroke(ctx, box.color, 3);
      ctx.fillStyle = '#ffd23f';
      ctx.fillRect(x + box.s / 2 - 3, y, 6, box.s);
      ctx.fillRect(x, y + box.s / 2 - 3, box.s, 6);
    }
  },
  snowman(ctx, ob) {
    ctx.fillStyle = plainShadow(0.15);
    circlePath(ctx, ob.x + 6, ob.y + 8, ob.r * 1.1);
    ctx.fill();
    circlePath(ctx, ob.x, ob.y + 4, ob.r);
    fillStroke(ctx, '#ffffff', 3);
    circlePath(ctx, ob.x, ob.y - ob.r * 0.6, ob.r * 0.68);
    fillStroke(ctx, '#f7fbff', 3);
    ctx.fillStyle = INK;
    circlePath(ctx, ob.x - 5, ob.y - ob.r * 0.7, 2.5);
    ctx.fill();
    circlePath(ctx, ob.x + 5, ob.y - ob.r * 0.7, 2.5);
    ctx.fill();
    ctx.fillStyle = '#f08a2c';
    ctx.beginPath();
    ctx.moveTo(ob.x - 2, ob.y - ob.r * 0.5);
    ctx.lineTo(ob.x + 12, ob.y - ob.r * 0.42);
    ctx.lineTo(ob.x - 2, ob.y - ob.r * 0.36);
    ctx.fill();
    ctx.strokeStyle = '#d6334a';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(ob.x, ob.y - ob.r * 0.6, ob.r * 0.7, 0.3, Math.PI - 0.3);
    ctx.stroke();
  },
};

// Tall things drawn above characters. They fade when the focused character is underneath.
// Something that was just hit wobbles like a spring for a moment before settling (or breaking).
function applyWobble(ctx, ob, time) {
  const age = time - ob.hitTime;
  if (age < 0 || age > 0.45) return;
  const k = (1 - age / 0.45) * Math.sin(age * 38);
  if (ob.shape === 'rect') {
    ctx.translate(k * 4, 0);
    return;
  }
  const s = k * 0.07;
  ctx.translate(ob.x, ob.y);
  ctx.rotate(s * 0.8);
  ctx.scale(1 + s, 1 - s);
  ctx.translate(-ob.x, -ob.y);
}

function drawCanopies(ctx, obstacles, theme, focus, time = 0) {
  for (const ob of obstacles) {
    if (ob.dead || !ob.canopy) continue;
    const wobbling = ob.kind !== 'bush' && time - ob.hitTime < 0.45;
    if (wobbling) {
      ctx.save();
      applyWobble(ctx, ob, time);
    }
    // Tree tops fade when you walk under them. Bushes stay solid so they hide whoever is inside.
    const under = ob.kind !== 'bush' && focus && distSq(focus.x, focus.y, ob.x, ob.y) < ob.canopy * ob.canopy;
    ctx.globalAlpha = under ? 0.45 : 1;
    if (ob.kind === 'bush') drawBush(ctx, ob, theme);
    else if (ob.kind === 'lighthouse') drawLighthouseTop(ctx, ob);
    else if (theme.tree.kind === 'round') drawRoundCanopy(ctx, ob, theme.tree);
    else if (theme.tree.kind === 'palm') drawPalmCanopy(ctx, ob, theme.tree);
    else if (theme.tree.kind === 'lollipop') drawLollipop(ctx, ob, theme);
    else if (theme.tree.kind === 'charred') drawCharredTree(ctx, ob, theme.tree);
    else drawPineCanopy(ctx, ob, theme);
    if (wobbling) ctx.restore();
  }
  ctx.globalAlpha = 1;
}

function drawRoundCanopy(ctx, ob, t) {
  circlePath(ctx, ob.x, ob.y, ob.canopy);
  fillStroke(ctx, t.leafDark, 4);
  circlePath(ctx, ob.x - ob.canopy * 0.12, ob.y - ob.canopy * 0.12, ob.canopy * 0.8);
  ctx.fillStyle = t.leaf;
  ctx.fill();
  ctx.fillStyle = t.leafLight;
  const offsets = [[-0.35, -0.3], [0.2, -0.38], [-0.1, 0.15]];
  offsets.forEach(([ox, oy], i) => {
    circlePath(ctx, ob.x + ox * ob.canopy, ob.y + oy * ob.canopy, ob.canopy * (0.22 + ((i + ob.variant) % 3) * 0.04));
    ctx.fill();
  });
}

function drawPalmCanopy(ctx, ob, t) {
  const c = ob.canopy;
  ctx.lineJoin = 'round';
  for (let i = 0; i < 7; i++) {
    const a = ob.angle + (i / 7) * TAU;
    ctx.save();
    ctx.translate(ob.x, ob.y);
    ctx.rotate(a);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(c * 0.5, -c * 0.32, c, 0);
    ctx.quadraticCurveTo(c * 0.5, c * 0.22, 0, 0);
    fillStroke(ctx, i % 2 ? t.leaf : t.leafDark, 3);
    ctx.strokeStyle = t.leafLight;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(c * 0.1, 0);
    ctx.quadraticCurveTo(c * 0.5, -c * 0.06, c * 0.9, 0);
    ctx.stroke();
    ctx.restore();
  }
  for (const [ox, oy] of [[-6, -4], [6, -3], [0, 6]]) {
    circlePath(ctx, ob.x + ox, ob.y + oy, 7);
    fillStroke(ctx, '#7a4a26', 2.5);
  }
}

function drawLollipop(ctx, ob, theme) {
  const c = ob.canopy * 0.78;
  circlePath(ctx, ob.x, ob.y, c);
  fillStroke(ctx, ob.candy || theme.tree.leaf, 4);
  ctx.save();
  circlePath(ctx, ob.x, ob.y, c - 3);
  ctx.clip();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
  ctx.lineWidth = c * 0.16;
  ctx.beginPath();
  for (let k = 0; k < 60; k++) {
    const a = ob.angle + k * 0.32;
    const r = (k / 60) * c;
    if (k === 0) ctx.moveTo(ob.x, ob.y);
    else ctx.lineTo(ob.x + Math.cos(a) * r, ob.y + Math.sin(a) * r);
  }
  ctx.stroke();
  ctx.restore();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
  ctx.beginPath();
  ctx.ellipse(ob.x - c * 0.35, ob.y - c * 0.4, c * 0.25, c * 0.13, -0.6, 0, TAU);
  ctx.fill();
}

function drawCharredTree(ctx, ob, t) {
  const c = ob.canopy;
  ctx.lineCap = 'round';
  for (const [width, color] of [[9, INK], [5, t.trunk]]) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    for (let i = 0; i < 5; i++) {
      const a = ob.angle + (i / 5) * TAU;
      const mx = ob.x + Math.cos(a) * c * 0.55;
      const my = ob.y + Math.sin(a) * c * 0.55;
      ctx.moveTo(ob.x, ob.y);
      ctx.lineTo(mx, my);
      ctx.lineTo(mx + Math.cos(a + 0.6) * c * 0.4, my + Math.sin(a + 0.6) * c * 0.4);
      ctx.moveTo(mx, my);
      ctx.lineTo(mx + Math.cos(a - 0.5) * c * 0.35, my + Math.sin(a - 0.5) * c * 0.35);
    }
    ctx.stroke();
  }
  circlePath(ctx, ob.x, ob.y, ob.r * 0.7);
  fillStroke(ctx, t.trunk, 3);
  ctx.fillStyle = '#ff7a1a';
  circlePath(ctx, ob.x + 3, ob.y - 2, 3);
  ctx.fill();
  ctx.lineCap = 'butt';
}

// The lamp room on top, and a beam that sweeps slowly out over the sea.
function drawLighthouseTop(ctx, ob) {
  const time = performance.now() / 1000;
  const a = time * 0.8;
  ctx.save();
  ctx.globalAlpha *= 0.35;
  ctx.fillStyle = '#fff6b0';
  ctx.beginPath();
  ctx.moveTo(ob.x, ob.y);
  ctx.arc(ob.x, ob.y, 520, a - 0.18, a + 0.18);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  circlePath(ctx, ob.x, ob.y, ob.r);
  fillStroke(ctx, '#ffffff', 4);
  ctx.save();
  circlePath(ctx, ob.x, ob.y, ob.r - 2);
  ctx.clip();
  ctx.strokeStyle = '#d6334a';
  ctx.lineWidth = 9;
  for (const r of [ob.r * 0.85, ob.r * 0.55]) {
    circlePath(ctx, ob.x, ob.y, r);
    ctx.stroke();
  }
  ctx.restore();
  circlePath(ctx, ob.x, ob.y, ob.r * 0.32);
  fillStroke(ctx, '#ffd23f', 3);
}

function starPath(ctx, x, y, points, outer, inner) {
  ctx.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outer : inner;
    const a = (i / (points * 2)) * TAU;
    if (i === 0) ctx.moveTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
    else ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
  }
  ctx.closePath();
}

function drawPineCanopy(ctx, ob, theme) {
  const t = theme.tree;
  const c = ob.canopy;
  ctx.lineJoin = 'round';
  starPath(ctx, ob.x, ob.y, 9, c, c * 0.78);
  fillStroke(ctx, t.leafDark, 4);
  starPath(ctx, ob.x, ob.y, 9, c * 0.68, c * 0.52);
  ctx.fillStyle = t.leaf;
  ctx.fill();
  starPath(ctx, ob.x, ob.y, 7, c * 0.38, c * 0.28);
  ctx.fillStyle = t.leafLight;
  ctx.fill();
  if (theme.snow) {
    ctx.fillStyle = '#ffffff';
    for (let i = 0; i < 9; i += 2) {
      const a = (i / 9) * TAU;
      circlePath(ctx, ob.x + Math.cos(a) * c * 0.82, ob.y + Math.sin(a) * c * 0.82, 5);
      ctx.fill();
    }
    circlePath(ctx, ob.x, ob.y, c * 0.14);
    ctx.fill();
  }
}

function drawBush(ctx, ob, theme) {
  if (theme.bushStyle === 'gumdrop') {
    drawGumdrops(ctx, ob);
    return;
  }
  for (const b of ob.blobs) {
    circlePath(ctx, ob.x + b.x, ob.y + b.y, b.r);
    fillStroke(ctx, theme.bush, 3);
  }
  for (const b of ob.blobs) {
    circlePath(ctx, ob.x + b.x, ob.y + b.y, b.r - 2);
    ctx.fillStyle = theme.bush;
    ctx.fill();
  }
  ctx.fillStyle = theme.snow ? '#ffffff' : shade(theme.bush, 0.25);
  circlePath(ctx, ob.x - ob.r * 0.2, ob.y - ob.r * 0.25, ob.r * 0.22);
  ctx.fill();
}

// Shiny sugar-coated domes in candy colours.
function drawGumdrops(ctx, ob) {
  for (const b of ob.blobs) {
    circlePath(ctx, ob.x + b.x, ob.y + b.y, b.r);
    fillStroke(ctx, b.color || '#e94f6a', 3);
  }
  for (const b of ob.blobs) {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.beginPath();
    ctx.ellipse(ob.x + b.x - b.r * 0.3, ob.y + b.y - b.r * 0.35, b.r * 0.3, b.r * 0.18, -0.6, 0, TAU);
    ctx.fill();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.8)';
    for (let i = 0; i < 4; i++) {
      ctx.fillRect(ob.x + b.x + Math.cos(i * 2.3) * b.r * 0.5, ob.y + b.y + Math.sin(i * 2.3) * b.r * 0.5, 2, 2);
    }
  }
}

// ---- Doors and windows ----

// About three doors in four start closed. Doors are open while the map's walkability is
// worked out, so every room counts as reachable through its doorway.
function closeDoors(map, rng) {
  for (const door of map.doors) {
    door.open = rng.chance(0.25);
    door.solid = !door.open;
    door.swing = door.open ? 1 : 0;
  }
}

// Drawn over the roofs: each door shows on the roof edge (wood when shut, a dark gap when open
// or broken), and windows show the shapes of anyone standing near them inside.
function drawRoofOpenings(ctx, map, view, time, characters) {
  for (const b of map.buildings) {
    if (b.roofAlpha < 0.3 || !inView([b.x - 30, b.y - 30, b.x + b.w + 30, b.y + b.h + 30], view)) continue;
    ctx.globalAlpha = b.roofAlpha;
    for (const d of b.doors) {
      const [ox, oy] = DOOR_OUTWARD[d.side];
      const cx = d.x + ox * 10;
      const cy = d.y + oy * 10;
      const w = d.horizontal ? d.gap : 14;
      const h = d.horizontal ? 14 : d.gap;
      const shut = !d.ob.dead && !d.ob.open;
      roundRectPath(ctx, cx - w / 2, cy - h / 2, w, h, 4);
      fillStroke(ctx, shut ? '#a86b3c' : '#2a2433', 2.5);
      if (shut) {
        circlePath(ctx, cx + (d.horizontal ? w * 0.3 : 0), cy + (d.horizontal ? 0 : h * 0.3), 2.5);
        ctx.fillStyle = '#ffd23f';
        ctx.fill();
      }
    }
    for (const win of b.windows) {
      const [ox, oy] = DOOR_OUTWARD[win.side];
      const cx = win.x + ox * 10;
      const cy = win.y + oy * 10;
      const w = win.horizontal ? 56 : 18;
      const h = win.horizontal ? 18 : 56;
      roundRectPath(ctx, cx - w / 2, cy - h / 2, w, h, 3);
      fillStroke(ctx, '#bfe3ff', 2.5);
      ctx.save();
      roundRectPath(ctx, cx - w / 2 + 1.5, cy - h / 2 + 1.5, w - 3, h - 3, 2);
      ctx.clip();
      for (const ch of characters) {
        if (!pointInRect(ch.x, ch.y, b.x, b.y, b.w, b.h)) continue;
        const d = dist(ch.x, ch.y, win.x, win.y);
        if (d > 180) continue;
        // The shape slides along the glass as they move, darker the closer they are.
        const along = win.horizontal ? clamp(ch.x - win.x, -24, 24) : clamp(ch.y - win.y, -24, 24);
        ctx.globalAlpha = b.roofAlpha * Math.min(1, 1.25 - d / 180);
        ctx.fillStyle = '#1f1d2b';
        ctx.beginPath();
        ctx.ellipse(cx + (win.horizontal ? along : 0), cy + (win.horizontal ? 3 : along), 11, 11, 0, 0, TAU);
        ctx.fill();
      }
      ctx.restore();
      ctx.globalAlpha = b.roofAlpha;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.8)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(cx - w / 2 + 4, cy - h / 2 + 3);
      ctx.lineTo(cx - w / 2 + (win.horizontal ? 12 : 6), cy - h / 2 + (win.horizontal ? 3 : 12));
      ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;
}

// The roof over you fades out. It starts as soon as you step into an open doorway and goes
// fast (about a tenth of a second), so you see the room before anyone inside can react.
function updateRoofs(map, focus, dt) {
  for (const b of map.buildings) {
    let inside = focus && pointInRect(focus.x, focus.y, b.x - 4, b.y - 4, b.w + 8, b.h + 8);
    if (focus && !inside) {
      inside = b.doors.some(d => (d.ob.open || d.ob.dead) && distSq(focus.x, focus.y, d.x, d.y) < 46 * 46);
    }
    const target = inside ? 0.12 : 1;
    b.roofAlpha += (target - b.roofAlpha) * Math.min(1, dt * (inside ? 26 : 8));
  }
}

function drawRoofs(ctx, map, view, time) {
  const theme = map.theme;
  for (const b of map.buildings) {
    if (!inView([b.x - 20, b.y - 20, b.x + b.w + 20, b.y + b.h + 20], view)) continue;
    ctx.globalAlpha = b.roofAlpha;
    const x = b.x - 10;
    const y = b.y - 10;
    const w = b.w + 20;
    const h = b.h + 20;
    const style = theme.building.roofStyle;
    ctx.fillStyle = plainShadow(0.2);
    if (style === 'flat') ctx.fillRect(x + 22, y + 30, w, h);
    else ctx.fillRect(x + 10, y + 14, w, h);
    if (style === 'flat') {
      drawFlatRoof(ctx, b, x, y, w, h);
      continue;
    }
    roundRectPath(ctx, x, y, w, h, 8);
    fillStroke(ctx, b.roof, 5);
    if (style === 'thatch') {
      drawThatch(ctx, b, x, y, w, h);
      continue;
    }
    ctx.strokeStyle = shade(b.roof, 0.15);
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (let i = 22; i < h - 10; i += 22) {
      ctx.moveTo(x + 8, y + i);
      ctx.lineTo(x + w - 8, y + i);
    }
    ctx.stroke();
    ctx.strokeStyle = shade(b.roof, -0.35);
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(x + 12, y + h / 2);
    ctx.lineTo(x + w - 12, y + h / 2);
    ctx.stroke();
    if (theme.snow && style !== 'icing') {
      ctx.fillStyle = '#ffffff';
      roundRectPath(ctx, x + 4, y + 4, w - 8, h * 0.28, 8);
      ctx.fill();
      roundRectPath(ctx, x + 4, y + h * 0.72, w - 8, h * 0.28 - 4, 8);
      ctx.fill();
    }
    if (style === 'icing') drawIcing(ctx, b, x, y, w, h);
    ctx.fillStyle = shade(theme.building.wall, -0.1);
    roundRectPath(ctx, x + w * 0.72, y + h * 0.18, 26, 26, 4);
    fillStroke(ctx, shade(theme.building.wall, -0.1), 3);
    if (theme.roofLights) drawRoofLights(ctx, x, y, w, h, time);
  }
  // The keep of a high loot compound carries a big gold emblem on its roof.
  for (const b of map.buildings) {
    if (!b.keep || b.roofAlpha < 0.05 || !inView([b.x, b.y, b.x + b.w, b.y + b.h], view)) continue;
    ctx.globalAlpha = b.roofAlpha;
    ctx.save();
    ctx.translate(b.x + b.w / 2, b.y + b.h / 2);
    circlePath(ctx, 0, 0, 44);
    fillStroke(ctx, '#2a2433', 5);
    drawHighLootIcon(ctx, b.keep.kind, 34, b.keep.color);
    ctx.restore();
  }
  ctx.globalAlpha = 1;
}

// The gold badge for a high loot location: a crown for vaults, a tower for forts, a star for
// bases and a cog for factories. Drawn centred on the origin, `size` across.
function drawHighLootIcon(ctx, kind, size, color = HIGH_LOOT.color) {
  const s = size / 2;
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.beginPath();
  if (kind === 'vault') {
    ctx.moveTo(-s, s * 0.6);
    ctx.lineTo(-s, -s * 0.5);
    ctx.lineTo(-s * 0.5, 0);
    ctx.lineTo(0, -s * 0.8);
    ctx.lineTo(s * 0.5, 0);
    ctx.lineTo(s, -s * 0.5);
    ctx.lineTo(s, s * 0.6);
  } else if (kind === 'fort') {
    const w = s * 0.28;
    ctx.moveTo(-s, s * 0.8);
    ctx.lineTo(-s, -s * 0.8);
    for (let i = 0; i < 3; i++) {
      const lx = -s + i * w * 2.6;
      ctx.lineTo(lx + w, -s * 0.8);
      ctx.lineTo(lx + w, -s * 0.45);
      ctx.lineTo(lx + w * 1.6, -s * 0.45);
      ctx.lineTo(lx + w * 1.6, -s * 0.8);
    }
    ctx.lineTo(s, -s * 0.8);
    ctx.lineTo(s, s * 0.8);
  } else if (kind === 'factory') {
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * TAU;
      const rr = i % 2 ? s * 0.72 : s;
      ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
    }
  } else {
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i / 10) * TAU;
      const rr = i % 2 ? s * 0.45 : s;
      ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
    }
  }
  ctx.closePath();
  fillStroke(ctx, color, Math.max(2, size * 0.08));
  if (kind === 'factory') {
    circlePath(ctx, 0, 0, s * 0.3);
    fillStroke(ctx, '#2a2433', Math.max(1.5, size * 0.05));
  }
  ctx.restore();
}

// City towers: a flat roof with a raised ledge, AC units, vents and a stair hut.
function drawFlatRoof(ctx, b, x, y, w, h) {
  roundRectPath(ctx, x, y, w, h, 4);
  fillStroke(ctx, shade(b.roof, -0.15), 5);
  ctx.fillStyle = b.roof;
  ctx.fillRect(x + 12, y + 12, w - 24, h - 24);
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.2)';
  ctx.lineWidth = 2;
  ctx.strokeRect(x + 12, y + 12, w - 24, h - 24);
  for (const d of b.details) {
    const dx = x + d.x;
    const dy = y + d.y;
    roundRectPath(ctx, dx, dy, d.s, d.s, 3);
    fillStroke(ctx, '#c3c9d2', 3);
    if (d.kind === 'ac') {
      circlePath(ctx, dx + d.s / 2, dy + d.s / 2, d.s * 0.32);
      fillStroke(ctx, '#7d8696', 2);
    } else {
      ctx.fillStyle = '#4f5563';
      for (let i = 0; i < 3; i++) ctx.fillRect(dx + 4, dy + 5 + i * (d.s / 3.5), d.s - 8, 2.5);
    }
  }
  roundRectPath(ctx, x + w - 62, y + h - 56, 40, 34, 3);
  fillStroke(ctx, '#5d5f66', 3);
}

function drawThatch(ctx, b, x, y, w, h) {
  ctx.save();
  roundRectPath(ctx, x, y, w, h, 8);
  ctx.clip();
  ctx.strokeStyle = shade(b.roof, -0.2);
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (let i = -h; i < w; i += 12) {
    ctx.moveTo(x + i, y + h);
    ctx.lineTo(x + i + h * 0.35, y);
  }
  ctx.stroke();
  ctx.restore();
  ctx.strokeStyle = shade(b.roof, -0.35);
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.moveTo(x + 12, y + h / 2);
  ctx.lineTo(x + w - 12, y + h / 2);
  ctx.stroke();
  ctx.fillStyle = shade(b.roof, -0.3);
  for (let i = 10; i < w - 6; i += 16) {
    ctx.beginPath();
    ctx.moveTo(x + i - 6, y + h);
    ctx.lineTo(x + i, y + h + 8);
    ctx.lineTo(x + i + 6, y + h);
    ctx.fill();
  }
}

// White icing scallops around the edge and gumdrops along the ridge.
function drawIcing(ctx, b, x, y, w, h) {
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2;
  const scallop = (x0, y0, x1, y1, out) => {
    const len = dist(x0, y0, x1, y1);
    const n = Math.max(2, Math.round(len / 22));
    const nx = out[0];
    const ny = out[1];
    for (let i = 0; i < n; i++) {
      const cx = lerp(x0, x1, (i + 0.5) / n);
      const cy = lerp(y0, y1, (i + 0.5) / n);
      ctx.beginPath();
      ctx.arc(cx - nx * 6, cy - ny * 6, len / n / 2, 0, TAU);
      ctx.fill();
    }
  };
  scallop(x + 6, y + 6, x + w - 6, y + 6, [0, -1]);
  scallop(x + 6, y + h - 6, x + w - 6, y + h - 6, [0, 1]);
  scallop(x + 6, y + 12, x + 6, y + h - 12, [-1, 0]);
  scallop(x + w - 6, y + 12, x + w - 6, y + h - 12, [1, 0]);
  for (let i = 0; i < 5; i++) {
    const gx = x + w * (0.15 + i * 0.175);
    circlePath(ctx, gx, y + h / 2, 7);
    fillStroke(ctx, GUMDROP_COLORS[i % GUMDROP_COLORS.length], 2);
  }
}

function drawRoofLights(ctx, x, y, w, h, time) {
  const perimeter = [];
  for (let i = 10; i < w - 6; i += 24) perimeter.push([x + i, y + 3], [x + i, y + h - 3]);
  for (let i = 18; i < h - 10; i += 24) perimeter.push([x + 3, y + i], [x + w - 3, y + i]);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.5;
  perimeter.forEach(([px, py], i) => {
    const on = Math.sin(time * 3 + i * 1.3) > -0.2;
    ctx.fillStyle = on ? LIGHT_COLORS[i % LIGHT_COLORS.length] : '#6b6672';
    circlePath(ctx, px, py, 4.5);
    ctx.fill();
    ctx.stroke();
  });
}

function drawStorm(ctx, zone, theme, view, time) {
  const c = zone.current;
  ctx.save();
  ctx.beginPath();
  ctx.rect(view.x0, view.y0, view.x1 - view.x0, view.y1 - view.y0);
  ctx.arc(c.x, c.y, Math.max(1, c.r), 0, TAU, true);
  ctx.fillStyle = theme.storm.fill;
  ctx.fill('evenodd');
  ctx.strokeStyle = theme.storm.edge;
  ctx.lineWidth = 8 + Math.sin(time * 4) * 2;
  circlePath(ctx, c.x, c.y, Math.max(1, c.r));
  ctx.stroke();
  if (zone.next && zone.state === 'waiting') {
    ctx.setLineDash([24, 18]);
    ctx.lineDashOffset = -time * 30;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.lineWidth = 5;
    circlePath(ctx, zone.next.x, zone.next.y, Math.max(1, zone.next.r));
    ctx.stroke();
    ctx.setLineDash([]);
  }
  ctx.restore();
}

// Small top-down picture of the whole map, used by the minimap and map select cards.
function renderMinimapImage(map, size) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d');
  const s = size / map.size;
  const theme = map.theme;
  g.fillStyle = theme.ground;
  g.fillRect(0, 0, size, size);
  for (const hz of map.hazards) {
    g.fillStyle = hz.type === 'water' ? '#5ec8e5' : '#ff5a1a';
    g.beginPath();
    if (hz.shape === 'rect') g.rect(hz.x * s, hz.y * s, hz.w * s, hz.h * s);
    else g.ellipse(hz.x * s, hz.y * s, hz.rx * s, hz.ry * s, 0, 0, TAU);
    g.fill();
  }
  g.fillStyle = '#b98552';
  for (const d of map.docks) g.fillRect(d.x * s, d.y * s, Math.max(2, d.w * s), Math.max(2, d.h * s));
  for (const d of map.decals) {
    if (d.type !== 'compound') continue;
    g.fillStyle = shade(d.color, -0.08);
    g.fillRect(d.x * s, d.y * s, d.w * s, d.h * s);
    g.strokeStyle = d.stripe;
    g.lineWidth = 2;
    g.strokeRect(d.x * s, d.y * s, d.w * s, d.h * s);
  }
  g.lineCap = 'round';
  for (const d of map.decals) {
    if (d.type !== 'path') continue;
    g.strokeStyle = theme.path;
    g.lineWidth = Math.max(2, d.w * s);
    g.beginPath();
    g.moveTo(d.x1 * s, d.y1 * s);
    g.lineTo(d.x2 * s, d.y2 * s);
    g.stroke();
  }
  for (const ob of map.obstacles) {
    if (ob.kind === 'tree' || ob.kind === 'cactus' || ob.kind === 'bush') {
      g.fillStyle = ob.kind === 'bush' ? theme.bush : theme.tree.leafDark;
      g.beginPath();
      g.arc(ob.x * s, ob.y * s, Math.max(1.2, (ob.canopy || ob.r) * s * 0.8), 0, TAU);
      g.fill();
    } else if (ob.kind === 'car') {
      g.fillStyle = ob.color;
      g.fillRect(ob.x * s, ob.y * s, Math.max(2, ob.w * s), Math.max(2, ob.h * s));
    } else if (ob.kind === 'lighthouse') {
      g.fillStyle = '#ffffff';
      g.beginPath();
      g.arc(ob.x * s, ob.y * s, 4, 0, TAU);
      g.fill();
    } else if (ob.kind === 'rock') {
      g.fillStyle = theme.rock;
      g.beginPath();
      g.arc(ob.x * s, ob.y * s, Math.max(1, ob.r * s), 0, TAU);
      g.fill();
    }
  }
  for (const b of map.buildings) {
    g.fillStyle = b.roof;
    g.fillRect(b.x * s, b.y * s, b.w * s, b.h * s);
    g.strokeStyle = INK;
    g.lineWidth = 1;
    g.strokeRect(b.x * s, b.y * s, b.w * s, b.h * s);
  }
  return canvas;
}
