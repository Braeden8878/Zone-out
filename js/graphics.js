// The graphics layer: extra effects laid on top of the game's normal drawing. Every effect has its
// own switch in Settings, and with one off the game draws that part the way it always did.
//
//   terrain     noise-based ground, baked into canvas chunks
//   lighting    a tinted darkness over the world, with lights cutting through it
//   shadows     soft shadows that all fall the same way (one sun angle per map)
//   water       ripples, foam and shimmer
//   atmosphere  wind-blown particles, ground mist, fog at the map edges, a tint per map
//   post        a WebGL pass: colour grading, vignette, bloom, a colour split on big hits
//
// Only looks live here, never rules: the server doesn't load this file, and nothing in it touches
// the match or the map's random numbers.

const GFX_FEATURES = {
  terrain: 'gfxTerrain', lighting: 'gfxLighting', shadows: 'gfxShadows',
  water: 'gfxWater', atmosphere: 'gfxAtmosphere', post: 'gfxPost',
};

// How each map looks.
// sun: where shadows fall (angle), how long and how dark they are.
// light: the tint the whole world is multiplied by; windows and other lamps cut through it.
// patches: ground colours laid over the base one where noise is above `at`. Bigger `size` = bigger patches.
// scatter: small bits on the ground: [kind, how many per chunk, colours].
// weather: drifting particles. mist: drifting ground haze. fog: colour at the map's edges.
// grade: contrast, saturation, per-channel gain, vignette, and bloom (threshold, strength).
const GFX_THEMES = {
  forest: {
    sun: { angle: 0.75, length: 1, alpha: 0.3, color: '#14301c' }, light: '#efece0',
    patches: [
      { color: '#5da345', size: 620, at: 0.12, soft: 0.1, alpha: 0.75 },
      { color: '#96cf63', size: 430, at: 0.2, soft: 0.12, alpha: 0.7 },
      { color: '#b08f58', size: 330, at: 0.4, soft: 0.07, alpha: 0.8 },
    ],
    scatter: [['grass', 34, ['#4c8f3a', '#5fa648', '#a9dc7c']], ['flower', 7, ['#ffffff', '#ffe27a', '#ff9fc0', '#b9a2ff']], ['pebble', 7, ['#9aa39b', '#7f8a80']], ['clover', 8, ['#4a9440', '#6dbb52']]],
    weather: { kind: 'leaf', count: 26, size: [3.5, 6], speed: 38, sway: 30, wind: 0.35, colors: ['#8fc653', '#d8b04a', '#c8793a', '#6fae45'] },
    mist: { color: '#f2ffe0', alpha: 0.1 }, fog: '#cfe5c0',
    grade: { contrast: 1.07, saturation: 1.1, gain: [1.035, 1.01, 0.94], vignette: 0.34, bloom: [0.82, 0.55] },
  },
  desert: {
    sun: { angle: 0.35, length: 1.35, alpha: 0.32, color: '#4a2413' }, light: '#fff6e8',
    patches: [
      { color: '#d9a55c', size: 760, at: 0.1, soft: 0.16, alpha: 0.7 },
      { color: '#f7dfa4', size: 520, at: 0.18, soft: 0.14, alpha: 0.75 },
      { color: '#c07c4c', size: 380, at: 0.42, soft: 0.08, alpha: 0.65 },
    ],
    scatter: [['ripple', 12, ['#cf9e58', '#fbe9ba']], ['crack', 3, ['#a8743f']], ['pebble', 12, ['#b98a5a', '#94643f', '#dcb27c']], ['grass', 5, ['#a3924a', '#c0ab5a']]],
    weather: { kind: 'sand', count: 70, size: [1, 2.4], speed: 210, sway: 26, wind: 0.12, colors: ['#fff0c4', '#f0cf90', '#d9a962'] },
    mist: { color: '#ffe2a8', alpha: 0.2 }, fog: '#f0cf98',
    grade: { contrast: 1.08, saturation: 1.04, gain: [1.02, 1.0, 0.96], vignette: 0.34, bloom: [0.9, 0.4] },
  },
  village: {
    sun: { angle: 2.45, length: 1.5, alpha: 0.27, color: '#24386b' }, light: '#d6def2',
    patches: [
      { color: '#cddcf0', size: 640, at: 0.08, soft: 0.16, alpha: 0.85 },
      { color: '#ffffff', size: 420, at: 0.16, soft: 0.12, alpha: 0.9 },
      { color: '#a9cbe6', size: 360, at: 0.45, soft: 0.05, alpha: 0.75 },
    ],
    scatter: [['drift', 9, ['#ffffff', '#b9cde6']], ['sparkle', 12, ['#ffffff']], ['pebble', 3, ['#93a4ba', '#7d90a8']], ['twig', 3, ['#7a5a44']]],
    weather: { kind: 'snow', count: 110, size: [1.1, 3.4], speed: 62, sway: 22, wind: 1.95, colors: ['#ffffff', '#eaf4ff'] },
    mist: { color: '#ffffff', alpha: 0.18 }, fog: '#dbe8f7',
    grade: { contrast: 1.08, saturation: 1.14, gain: [0.98, 1.0, 1.05], vignette: 0.36, bloom: [0.86, 0.75] },
  },
  workshop: {
    sun: { angle: 2.2, length: 1.3, alpha: 0.27, color: '#26375f' }, light: '#d6dcec',
    patches: [
      { color: '#bfcfe2', size: 560, at: 0.1, soft: 0.14, alpha: 0.85 },
      { color: '#fbfdff', size: 430, at: 0.18, soft: 0.12, alpha: 0.9 },
      { color: '#9fb0c6', size: 300, at: 0.44, soft: 0.05, alpha: 0.7 },
    ],
    scatter: [['drift', 7, ['#ffffff', '#b4c6dc']], ['sparkle', 9, ['#ffffff']], ['pebble', 5, ['#8494aa', '#a3b1c3']], ['confetti', 5, ['#c9354a', '#d9a23a', '#2f7a55', '#3a7fd0']]],
    weather: { kind: 'snow', count: 85, size: [1.1, 3], speed: 52, sway: 20, wind: 1.2, colors: ['#ffffff', '#eaf4ff'] },
    mist: { color: '#ffffff', alpha: 0.14 }, fog: '#d3dfee',
    grade: { contrast: 1.07, saturation: 1.12, gain: [1.01, 1.0, 1.04], vignette: 0.36, bloom: [0.86, 0.65] },
  },
  island: {
    sun: { angle: 0.95, length: 0.9, alpha: 0.3, color: '#123a44' }, light: '#fbf6e8',
    patches: [
      { color: '#6dbd52', size: 600, at: 0.1, soft: 0.12, alpha: 0.75 },
      { color: '#a9e07a', size: 420, at: 0.2, soft: 0.12, alpha: 0.7 },
      { color: '#ecd79a', size: 480, at: 0.34, soft: 0.06, alpha: 0.95 },
    ],
    scatter: [['grass', 28, ['#4fa544', '#7ccb5e', '#c2ee94']], ['flower', 8, ['#ff7fa8', '#ffffff', '#ffd23f', '#ff9a5a']], ['shell', 5, ['#fff1dc', '#ffd0c0']], ['pebble', 6, ['#c2b298', '#a59a84']]],
    weather: { kind: 'petal', count: 24, size: [2.6, 4.4], speed: 46, sway: 34, wind: 0.6, colors: ['#ff8fb1', '#ffffff', '#ffd1e3', '#8fd36a'] },
    mist: { color: '#ffffff', alpha: 0.08 }, fog: '#bfe9f5',
    grade: { contrast: 1.06, saturation: 1.13, gain: [1.03, 1.01, 0.97], vignette: 0.28, bloom: [0.88, 0.5] },
  },
  city: {
    sun: { angle: 2.75, length: 1.7, alpha: 0.36, color: '#171a2c' }, light: '#d2d5e4',
    patches: [
      { color: '#767b84', size: 520, at: 0.1, soft: 0.08, alpha: 0.75 },
      { color: '#a5a69f', size: 380, at: 0.22, soft: 0.08, alpha: 0.6 },
      { color: '#6f8a55', size: 330, at: 0.42, soft: 0.06, alpha: 0.8 },
    ],
    scatter: [['crack', 7, ['#5f646c', '#6d727a']], ['pebble', 13, ['#6f747c', '#b2b5b9', '#8a8278']], ['grass', 8, ['#5f8a48', '#7ba55c']], ['stain', 3, ['#4a4e57']]],
    weather: { kind: 'dust', count: 42, size: [1, 2.4], speed: 44, sway: 16, wind: 0.2, colors: ['#e8e4da', '#c9c4b8', '#b0a58f'] },
    mist: { color: '#c3cad6', alpha: 0.2 }, fog: '#9aa1ad',
    grade: { contrast: 1.1, saturation: 0.9, gain: [0.98, 1.0, 1.03], vignette: 0.44, bloom: [0.78, 0.7] },
  },
  volcano: {
    sun: { angle: 2.05, length: 1.2, alpha: 0.42, color: '#120808' }, light: '#d9c4bd',
    // The ground is dark already, so nights here are lit a little more or nothing would show.
    nightLight: '#6a6488',
    patches: [
      { color: '#463834', size: 560, at: 0.08, soft: 0.1, alpha: 0.85 },
      { color: '#74594d', size: 400, at: 0.2, soft: 0.1, alpha: 0.7 },
      { color: '#2f2524', size: 340, at: 0.4, soft: 0.05, alpha: 0.85 },
    ],
    scatter: [['crack', 6, ['#2c2120', '#382b28']], ['pebble', 16, ['#3a2f2d', '#81685d', '#2b2221']], ['ember', 3, ['#ff7a2a', '#ffb347']], ['ash', 6, ['#8a7a74']]],
    weather: { kind: 'ash', count: 78, size: [1.2, 3], speed: 40, sway: 18, wind: 1.0, colors: ['#a59a98', '#7a7272', '#cfc6c1'], ember: 0.28 },
    mist: { color: '#ff9a6a', alpha: 0.12 }, fog: '#5a3a34',
    grade: { contrast: 1.12, saturation: 1.12, gain: [1.09, 1.0, 0.95], vignette: 0.42, bloom: [0.7, 0.5] },
  },
  gingerbread: {
    sun: { angle: 0.6, length: 1.1, alpha: 0.25, color: '#5b2b3f' }, light: '#fbe6ea',
    patches: [
      { color: '#efcfc2', size: 600, at: 0.1, soft: 0.14, alpha: 0.85 },
      { color: '#fffaf6', size: 430, at: 0.18, soft: 0.1, alpha: 0.9 },
      { color: '#f7bfd2', size: 340, at: 0.42, soft: 0.05, alpha: 0.8 },
    ],
    scatter: [['confetti', 16, ['#ff6fa5', '#5bc0eb', '#ffd23f', '#6ee7b7', '#b98cff']], ['sparkle', 8, ['#ffffff']], ['drift', 5, ['#ffffff', '#e9c3bd']], ['pebble', 5, ['#c79a6a', '#a8743f']]],
    weather: { kind: 'snow', count: 70, size: [1.2, 3.2], speed: 40, sway: 26, wind: 1.3, colors: ['#ffffff', '#ffd9e8', '#fff4d6'] },
    mist: { color: '#ffffff', alpha: 0.12 }, fog: '#ffe3ec',
    grade: { contrast: 1.05, saturation: 1.14, gain: [1.04, 0.99, 1.0], vignette: 0.3, bloom: [0.88, 0.6] },
  },
};

const NIGHT_LIGHT = '#232741';
// `budget` is how many milliseconds a frame may spend making new ground: a little when some of it is
// already on screen, less when it is only being made ahead of time, more while a map is loading.
const TERRAIN = { chunk: 512, cell: 8, farCell: 16, maxChunks: 84, overviewCell: 24, overviewScale: 0.125, budget: 2.2, aheadBudget: 0.9, loadBudget: 9 };

function rgbOf(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

// ---- Simplex noise ----

// 2D simplex noise, about -1..1. The same seed always gives the same noise.
function makeSimplex(seed) {
  const rng = makeRng(seed);
  const perm = new Uint8Array(512);
  const base = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(rng.range(0, i + 1)) % (i + 1);
    [base[i], base[j]] = [base[j], base[i]];
  }
  for (let i = 0; i < 512; i++) perm[i] = base[i & 255];
  const gx = new Float64Array(16);
  const gy = new Float64Array(16);
  for (let i = 0; i < 16; i++) {
    gx[i] = Math.cos((i / 16) * Math.PI * 2);
    gy[i] = Math.sin((i / 16) * Math.PI * 2);
  }
  const F = (Math.sqrt(3) - 1) / 2;
  const G = (3 - Math.sqrt(3)) / 6;
  return (x, y) => {
    const s = (x + y) * F;
    const i = Math.floor(x + s);
    const j = Math.floor(y + s);
    const t = (i + j) * G;
    const x0 = x - (i - t);
    const y0 = y - (j - t);
    const i1 = x0 > y0 ? 1 : 0;
    const j1 = 1 - i1;
    const x1 = x0 - i1 + G;
    const y1 = y0 - j1 + G;
    const x2 = x0 - 1 + 2 * G;
    const y2 = y0 - 1 + 2 * G;
    const ii = i & 255;
    const jj = j & 255;
    let n = 0;
    let k = 0.5 - x0 * x0 - y0 * y0;
    if (k > 0) {
      const g = perm[ii + perm[jj]] & 15;
      k *= k;
      n += k * k * (gx[g] * x0 + gy[g] * y0);
    }
    k = 0.5 - x1 * x1 - y1 * y1;
    if (k > 0) {
      const g = perm[ii + i1 + perm[jj + j1]] & 15;
      k *= k;
      n += k * k * (gx[g] * x1 + gy[g] * y1);
    }
    k = 0.5 - x2 * x2 - y2 * y2;
    if (k > 0) {
      const g = perm[ii + 1 + perm[jj + 1]] & 15;
      k *= k;
      n += k * k * (gx[g] * x2 + gy[g] * y2);
    }
    return 99 * n;
  };
}

// A square of noise that repeats without a seam. `fn(value)` returns the pixel's [r, g, b, a].
function noiseTile(size, seed, cells, fn) {
  const rng = makeRng(seed);
  const layers = cells.map(n => ({ n, v: Array.from({ length: n * n }, () => rng.range(-1, 1)) }));
  const at = (l, x, y) => l.v[(y % l.n) * l.n + (x % l.n)];
  const canvas = makeCanvas(size, size);
  const g = canvas.getContext('2d');
  const img = g.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let sum = 0;
      let amp = 1;
      let total = 0;
      for (const l of layers) {
        const fx = (x / size) * l.n;
        const fy = (y / size) * l.n;
        const ix = Math.floor(fx);
        const iy = Math.floor(fy);
        const tx = smoothstep(fx - ix);
        const ty = smoothstep(fy - iy);
        const v = lerp(lerp(at(l, ix, iy), at(l, ix + 1, iy), tx), lerp(at(l, ix, iy + 1), at(l, ix + 1, iy + 1), tx), ty);
        sum += v * amp;
        total += amp;
        amp *= 0.55;
      }
      const [r, gr, b, a] = fn(sum / total);
      const k = (y * size + x) * 4;
      img.data[k] = r;
      img.data[k + 1] = gr;
      img.data[k + 2] = b;
      img.data[k + 3] = a;
    }
  }
  g.putImageData(img, 0, 0);
  return canvas;
}

// ---- The layer itself ----

const Gfx = {
  game: null,
  // The hard little shadows built into the old drawing code are hidden while this is on.
  softShadows: false,
  terrain: null,
  tiles: new Map(),
  weather: [],
  ripples: [],
  // Last frame's lamps, for the coloured edge they put on characters.
  lights: [],
  lastCam: null,
  hitSplit: 0,
  lastHurt: 0,

  theme(game) {
    return GFX_THEMES[game.map.themeId] || GFX_THEMES.forest;
  },

  // Whether an effect is drawn right now: switched on in Settings, and allowed by the quality level.
  on(name) {
    const game = this.game;
    if (!game || game.settings[GFX_FEATURES[name]] === false) return false;
    return GRAPHICS_LEVELS[game.graphicsLevel()].fx.includes(name);
  },

  begin(game) {
    this.game = game;
    this.softShadows = this.on('shadows');
    this.ripples.length = 0;
    if (!this.on('lighting')) this.lights = [];
  },

  end() {
    this.softShadows = false;
  },

  tile(name, make) {
    if (!this.tiles.has(name)) this.tiles.set(name, make());
    return this.tiles.get(name);
  },
};

// Used by the drawing code all over the game for its built-in shadows.
function plainShadow(alpha) {
  return Gfx.softShadows ? 'rgba(0, 0, 0, 0)' : `rgba(0, 0, 0, ${alpha})`;
}

// ---- 1. Terrain ----

function prepareTerrain(map) {
  if (Gfx.terrain && Gfx.terrain.map === map) return Gfx.terrain;
  const t = { map, look: GFX_THEMES[map.themeId] || GFX_THEMES.forest, noise: makeSimplex(map.seed * 7 + 13), chunks: new Map(), scatter: new Map(), overview: null, frame: 0, job: null };
  Gfx.terrain = t;
  // A small picture of the whole ground, shown wherever a sharp chunk isn't ready yet.
  const s = TERRAIN.overviewScale;
  t.overview = makeCanvas(map.size * s, map.size * s);
  const g = t.overview.getContext('2d');
  g.scale(s, s);
  const job = startGroundNoise(t, 0, 0, map.size, TERRAIN.overviewCell);
  runGroundNoise(job);
  drawGroundNoise(g, job);
  paintStaticGround(g, map, { x0: 0, y0: 0, x1: map.size, y1: map.size });
  return t;
}

// Colours a square of ground from noise: slow drifts of light and dark, then patches of other ground.
// It is worked out a few rows at a time (runGroundNoise), so it can be spread over several frames.
function startGroundNoise(t, x, y, size, cell) {
  const theme = t.map.theme;
  // One extra cell on every side, so neighbouring chunks blend into each other without a seam.
  const n = Math.ceil(size / cell) + 3;
  const small = makeCanvas(n, n);
  const sg = small.getContext('2d');
  const img = sg.createImageData(n, n);
  const base = rgbOf(theme.ground);
  const dark = rgbOf(theme.groundDark);
  const light = rgbOf(theme.speck);
  const patches = t.look.patches.map((p, i) => ({ ...p, rgb: rgbOf(p.color), ox: 311.7 * (i + 1), oy: 173.3 * (i + 1) }));
  return { t, x, y, cell, n, small, sg, img, base, dark, light, patches, row: 0 };
}

// Returns true once every row is done. Stops at `until` (a performance.now() time).
function runGroundNoise(job, until = Infinity) {
  const { x, cell, n, img, base, dark, light, patches } = job;
  const { noise } = job.t;
  for (; job.row < n; job.row++) {
    if (performance.now() > until) return false;
    let k = job.row * n * 4;
    const wy = job.y + (job.row - 1) * cell;
    for (let i = 0; i < n; i++) {
      const wx = x + (i - 1) * cell;
      const slow = noise(wx / 1100, wy / 1100) * 0.65 + noise(wx / 240 + 50, wy / 240) * 0.35;
      const to = slow < 0 ? dark : light;
      const m = Math.min(1, Math.abs(slow) * 0.9);
      let r = base[0] + (to[0] - base[0]) * m;
      let gr = base[1] + (to[1] - base[1]) * m;
      let b = base[2] + (to[2] - base[2]) * m;
      // Fine wobble shared by every patch keeps their edges ragged instead of round.
      const rough = noise(wx / 70, wy / 70) * 0.09 + noise(wx / 23, wy / 23) * 0.045;
      for (const p of patches) {
        const v = noise(wx / p.size + p.ox, wy / p.size + p.oy) * 0.75 + rough + slow * 0.12;
        const e = (v - p.at + p.soft) / (p.soft * 2);
        if (e <= 0) continue;
        const a = (e >= 1 ? 1 : e * e * (3 - 2 * e)) * p.alpha;
        r += (p.rgb[0] - r) * a;
        gr += (p.rgb[1] - gr) * a;
        b += (p.rgb[2] - b) * a;
      }
      const grain = 1 + rough * 0.42;
      img.data[k] = r * grain;
      img.data[k + 1] = gr * grain;
      img.data[k + 2] = b * grain;
      img.data[k + 3] = 255;
      k += 4;
    }
  }
  job.sg.putImageData(img, 0, 0);
  return true;
}

function drawGroundNoise(g, job) {
  const { x, y, cell, n } = job;
  g.imageSmoothingEnabled = true;
  // Pixel centres sit on the sample points.
  g.drawImage(job.small, x - cell * 1.5, y - cell * 1.5, n * cell, n * cell);
}

// Everything on the ground that never moves: beaches, yards, roads, flowers, tufts.
function paintStaticGround(g, map, view) {
  g.save();
  drawDecals(g, map, view, 0, 'static');
  g.restore();
}

// Small bits for one chunk, picked by the map's seed so they are always in the same place.
function chunkScatter(t, cx, cy) {
  const key = cx + ',' + cy;
  if (t.scatter.has(key)) return t.scatter.get(key);
  const rng = makeRng((t.map.seed * 92821 + cx * 68917 + cy * 28351 + 7) % 2147483646 + 1);
  const list = [];
  for (const [kind, count, colors] of t.look.scatter) {
    for (let i = 0; i < count; i++) {
      const x = (cx + rng.range(0, 1)) * TERRAIN.chunk;
      const y = (cy + rng.range(0, 1)) * TERRAIN.chunk;
      const bit = { kind, x, y, s: rng.range(0.75, 1.35), a: rng.range(0, TAU), color: colors[Math.floor(rng.range(0, colors.length)) % colors.length], v: rng.range(0, 1), v2: rng.range(0, 1) };
      if (x > 8 && y > 8 && x < t.map.size - 8 && y < t.map.size - 8) list.push(bit);
    }
  }
  t.scatter.set(key, list);
  return list;
}

const SCATTER_DRAW = {
  grass(g, b) {
    g.strokeStyle = b.color;
    g.lineWidth = 2;
    g.beginPath();
    for (const k of [-1, 0, 1]) {
      g.moveTo(b.x + k * 2.5, b.y);
      g.quadraticCurveTo(b.x + k * 3, b.y - 5 * b.s, b.x + k * 5 + b.v * 3, b.y - (8 - Math.abs(k) * 2) * b.s);
    }
    g.stroke();
  },
  flower(g, b) {
    g.fillStyle = b.color;
    for (let i = 0; i < 5; i++) {
      const a = b.a + (i / 5) * TAU;
      circlePath(g, b.x + Math.cos(a) * 3 * b.s, b.y + Math.sin(a) * 3 * b.s, 2 * b.s);
      g.fill();
    }
    g.fillStyle = b.color === '#ffd23f' || b.color === '#ffe27a' ? '#c8793a' : '#ffd23f';
    circlePath(g, b.x, b.y, 1.7 * b.s);
    g.fill();
  },
  clover(g, b) {
    g.fillStyle = b.color;
    g.globalAlpha = 0.7;
    for (let i = 0; i < 6; i++) {
      const a = b.a + i * 1.1;
      circlePath(g, b.x + Math.cos(a) * (3 + i) * b.s, b.y + Math.sin(a) * (3 + i) * 0.7 * b.s, 2.6 * b.s);
      g.fill();
    }
    g.globalAlpha = 1;
  },
  pebble(g, b) {
    g.fillStyle = 'rgba(0, 0, 0, 0.18)';
    g.beginPath();
    g.ellipse(b.x + 1.2, b.y + 1.6, 3.6 * b.s, 2.7 * b.s, b.a, 0, TAU);
    g.fill();
    g.fillStyle = b.color;
    g.beginPath();
    g.ellipse(b.x, b.y, 3.6 * b.s, 2.7 * b.s, b.a, 0, TAU);
    g.fill();
    g.fillStyle = 'rgba(255, 255, 255, 0.25)';
    circlePath(g, b.x - 1 * b.s, b.y - 1 * b.s, 1.1 * b.s);
    g.fill();
  },
  crack(g, b) {
    g.strokeStyle = b.color;
    g.lineWidth = 1.8 * b.s;
    g.globalAlpha = 0.65;
    g.beginPath();
    let x = b.x;
    let y = b.y;
    g.moveTo(x, y);
    for (let i = 0; i < 5; i++) {
      const a = b.a + Math.sin(i * 2.4 + b.v * 9) * 0.9;
      x += Math.cos(a) * 9 * b.s;
      y += Math.sin(a) * 9 * b.s;
      g.lineTo(x, y);
      if (i === 2) {
        g.lineTo(x + Math.cos(a + 1.2) * 9, y + Math.sin(a + 1.2) * 9);
        g.moveTo(x, y);
      }
    }
    g.stroke();
    g.globalAlpha = 1;
  },
  ripple(g, b) {
    g.strokeStyle = b.color;
    g.lineWidth = 2.2;
    g.globalAlpha = 0.5;
    for (let i = 0; i < 3; i++) {
      const w = (26 + b.v * 26) * b.s * (1 - i * 0.18);
      g.beginPath();
      g.moveTo(b.x - w, b.y + i * 8);
      g.quadraticCurveTo(b.x, b.y + i * 8 - 7, b.x + w, b.y + i * 8);
      g.stroke();
    }
    g.globalAlpha = 1;
  },
  drift(g, b) {
    const w = (16 + b.v * 20) * b.s;
    g.globalAlpha = 0.5;
    g.fillStyle = b.v2 > 0.5 ? '#b4c8e2' : b.color;
    g.beginPath();
    g.ellipse(b.x + 2, b.y + 3, w, w * 0.34, 0, 0, TAU);
    g.fill();
    g.globalAlpha = 0.85;
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.ellipse(b.x, b.y, w * 0.94, w * 0.3, 0, 0, TAU);
    g.fill();
    g.globalAlpha = 1;
  },
  sparkle(g, b) {
    const r = 3.4 * b.s;
    g.fillStyle = b.color;
    g.globalAlpha = 0.85;
    g.fillRect(b.x - r, b.y - 0.6, r * 2, 1.2);
    g.fillRect(b.x - 0.6, b.y - r, 1.2, r * 2);
    g.globalAlpha = 1;
  },
  twig(g, b) {
    g.strokeStyle = b.color;
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(b.x, b.y);
    g.lineTo(b.x + Math.cos(b.a) * 13 * b.s, b.y + Math.sin(b.a) * 13 * b.s);
    g.moveTo(b.x + Math.cos(b.a) * 6, b.y + Math.sin(b.a) * 6);
    g.lineTo(b.x + Math.cos(b.a + 0.8) * 11, b.y + Math.sin(b.a + 0.8) * 11);
    g.stroke();
  },
  confetti(g, b) {
    g.save();
    g.translate(b.x, b.y);
    g.rotate(b.a);
    g.fillStyle = b.color;
    roundRectPath(g, -4 * b.s, -1.4, 8 * b.s, 2.8, 1.4);
    g.fill();
    g.restore();
  },
  shell(g, b) {
    g.fillStyle = b.color;
    g.strokeStyle = 'rgba(140, 90, 70, 0.5)';
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(b.x, b.y + 4 * b.s);
    g.arc(b.x, b.y, 4.5 * b.s, Math.PI * 1.05, Math.PI * 1.95);
    g.closePath();
    g.fill();
    g.stroke();
  },
  stain(g, b) {
    g.fillStyle = b.color;
    g.globalAlpha = 0.2;
    g.beginPath();
    g.ellipse(b.x, b.y, 22 * b.s, 13 * b.s, b.a, 0, TAU);
    g.ellipse(b.x + 14, b.y + 6, 12 * b.s, 8 * b.s, b.a, 0, TAU);
    g.fill();
    g.globalAlpha = 1;
  },
  ember(g, b) {
    g.drawImage(lightSprite(b.color), b.x - 13, b.y - 13, 26, 26);
    g.fillStyle = b.color;
    circlePath(g, b.x, b.y, 1.8 * b.s);
    g.fill();
  },
  ash(g, b) {
    g.fillStyle = b.color;
    g.globalAlpha = 0.22;
    g.beginPath();
    g.ellipse(b.x, b.y, 18 * b.s, 8 * b.s, b.a, 0, TAU);
    g.fill();
    g.globalAlpha = 1;
  },
};

function bakeChunk(t, cx, cy, scale, noise) {
  const size = TERRAIN.chunk;
  // A pixel of overlap on each side hides the hairline between chunks.
  const pad = 1 / scale;
  const canvas = makeCanvas(size * scale + 2, size * scale + 2);
  const g = canvas.getContext('2d');
  const x = cx * size;
  const y = cy * size;
  g.setTransform(scale, 0, 0, scale, 1 - x * scale, 1 - y * scale);
  drawGroundNoise(g, noise);
  const near = 60;
  for (let ny = cy - 1; ny <= cy + 1; ny++) {
    for (let nx = cx - 1; nx <= cx + 1; nx++) {
      for (const b of chunkScatter(t, nx, ny)) {
        if (b.x < x - near || b.x > x + size + near || b.y < y - near || b.y > y + size + near) continue;
        SCATTER_DRAW[b.kind](g, b);
      }
    }
  }
  paintStaticGround(g, t.map, { x0: x - 4, y0: y - 4, x1: x + size + 4, y1: y + size + 4 });
  return { canvas, scale, pad, used: 0 };
}

// The ground, from baked chunks. New ones are made a slice at a time, so walking never stutters.
function drawTerrain(ctx, game, view) {
  const map = game.map;
  const t = prepareTerrain(map);
  t.frame++;
  const size = TERRAIN.chunk;
  const x0 = Math.max(0, view.x0);
  const y0 = Math.max(0, view.y0);
  const x1 = Math.min(map.size, view.x1);
  const y1 = Math.min(map.size, view.y1);
  if (x1 <= x0 || y1 <= y0) return;
  const px = game.camera.zoom * game.dpr;
  const want = px <= 0.55 ? 0.5 : px <= 1.1 ? 1 : 1.5;
  const last = Math.ceil(map.size / size) - 1;
  const ax = Math.floor(x0 / size);
  const ay = Math.floor(y0 / size);
  const bx = Math.min(last, Math.floor((x1 - 0.01) / size));
  const by = Math.min(last, Math.floor((y1 - 0.01) / size));
  const queue = [];
  const midX = game.camera.x / size - 0.5;
  const midY = game.camera.y / size - 0.5;
  // One ring further out than the screen is made ahead of time.
  for (let cy = Math.max(0, ay - 1); cy <= Math.min(last, by + 1); cy++) {
    for (let cx = Math.max(0, ax - 1); cx <= Math.min(last, bx + 1); cx++) {
      const c = t.chunks.get(cy * 1000 + cx);
      if (c) c.used = t.frame;
      if (!c || c.scale < want) {
        const off = cx < ax || cx > bx || cy < ay || cy > by;
        queue.push({ cx, cy, d: Math.hypot(cx - midX, cy - midY) + (off ? 100 : 0) + (c ? 50 : 0) });
      }
    }
  }
  if (queue.length) {
    queue.sort((p, q) => p.d - q.d);
    const loading = game.state === 'loading';
    const until = performance.now() + (loading ? TERRAIN.loadBudget : queue[0].d < 50 ? TERRAIN.budget : TERRAIN.aheadBudget);
    // Finish the chunk already begun, unless the camera has left it behind.
    let job = t.job;
    if (!job || job.scale !== want || !queue.some(q => q.cx === job.cx && q.cy === job.cy)) {
      const next = queue[0];
      job = t.job = {
        cx: next.cx, cy: next.cy, scale: want,
        noise: startGroundNoise(t, next.cx * size, next.cy * size, size, want < 1 ? TERRAIN.farCell : TERRAIN.cell),
      };
    }
    if (runGroundNoise(job.noise, until)) {
      const made = bakeChunk(t, job.cx, job.cy, want, job.noise);
      made.used = t.frame;
      t.chunks.set(job.cy * 1000 + job.cx, made);
      t.job = null;
    }
    if (t.chunks.size > TERRAIN.maxChunks) {
      let oldest = null;
      for (const [key, c] of t.chunks) if (!oldest || c.used < oldest[1].used) oldest = [key, c];
      if (oldest[1].used < t.frame) t.chunks.delete(oldest[0]);
    }
  }
  const s = TERRAIN.overviewScale;
  // The last chunks reach past the map's far edges, so the ground is cut off there.
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, map.size, map.size);
  ctx.clip();
  for (let cy = ay; cy <= by; cy++) {
    for (let cx = ax; cx <= bx; cx++) {
      const c = t.chunks.get(cy * 1000 + cx);
      const x = cx * size;
      const y = cy * size;
      if (c) ctx.drawImage(c.canvas, x - c.pad, y - c.pad, size + c.pad * 2, size + c.pad * 2);
      else ctx.drawImage(t.overview, x * s, y * s, size * s, size * s, x, y, size + 1, size + 1);
    }
  }
  ctx.restore();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 8;
  ctx.strokeRect(0, 0, map.size, map.size);
}

// ---- 3. Soft shadows from one sun ----

const SunShadows = { a: null, b: null };

// The outline of a box and everything between it and where its top's shadow lands.
function sweptRect(g, x, y, w, h, dx, dy) {
  g.beginPath();
  const x1 = x + w;
  const y1 = y + h;
  if (dx >= 0 === dy >= 0) {
    const [ax, ay, bx, by] = dx >= 0 ? [0, 0, dx, dy] : [dx, dy, 0, 0];
    g.moveTo(x + ax, y + ay);
    g.lineTo(x1 + ax, y + ay);
    g.lineTo(x1 + bx, y + by);
    g.lineTo(x1 + bx, y1 + by);
    g.lineTo(x + bx, y1 + by);
    g.lineTo(x + ax, y1 + ay);
  } else {
    const [ax, ay, bx, by] = dx >= 0 ? [0, 0, dx, dy] : [dx, dy, 0, 0];
    g.moveTo(x + ax, y1 + ay);
    g.lineTo(x + ax, y + ay);
    g.lineTo(x + bx, y + by);
    g.lineTo(x1 + bx, y + by);
    g.lineTo(x1 + bx, y1 + by);
    g.lineTo(x1 + ax, y1 + ay);
  }
  g.closePath();
  g.fill();
}

const SHADOW_HEIGHT = { crate: 15, barrel: 15, rock: 12, cactus: 24, giftPile: 16, snowman: 24, car: 16, fence: 11, wall: 20, rail: 9, lighthouse: 105 };

function drawSunShadows(ctx, game, view, obstacles) {
  const sun = Gfx.theme(game).sun;
  const night = hasModifier(game, 'night');
  const dx = Math.cos(sun.angle) * sun.length;
  const dy = Math.sin(sun.angle) * sun.length;
  // Drawn small and stretched back up, which softens every edge. Its pixels stick to the world,
  // not the screen, so shadows don't shimmer as the camera moves.
  const cell = game.camera.zoom < 0.6 ? 8 : 4;
  const ox = Math.floor(view.x0 / cell) * cell;
  const oy = Math.floor(view.y0 / cell) * cell;
  const w = Math.ceil((view.x1 - ox) / cell) + 1;
  const h = Math.ceil((view.y1 - oy) / cell) + 1;
  for (const key of ['a', 'b']) {
    const c = SunShadows[key];
    if (!c || c.width < w || c.height < h) SunShadows[key] = makeCanvas(Math.ceil(w / 64) * 64, Math.ceil(h / 64) * 64);
  }
  const g = SunShadows.a.getContext('2d');
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, w, h);
  g.setTransform(1 / cell, 0, 0, 1 / cell, -ox / cell, -oy / cell);
  g.fillStyle = '#000';
  g.strokeStyle = '#000';
  g.lineCap = 'round';
  // A round thing of some height: its base, its top's shadow, and everything between.
  const capsule = (x, y, r, tall) => {
    g.lineWidth = r * 2;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + dx * tall + 0.01, y + dy * tall);
    g.stroke();
  };
  const map = game.map;
  const tall = map.theme.building.roofStyle === 'flat' ? 74 : 46;
  const seen = [];
  for (const b of map.buildings) {
    if (!inView([b.x - 140, b.y - 140, b.x + b.w + 140, b.y + b.h + 140], view)) continue;
    seen.push(b);
    sweptRect(g, b.x - 10, b.y - 10, b.w + 20, b.h + 20, dx * tall, dy * tall);
  }
  // Rooms stay lit: only the ground outside is in the building's shadow.
  for (const b of seen) g.clearRect(b.x, b.y, b.w, b.h);
  for (const ob of obstacles) {
    if (ob.dead || ob.kind === 'door') continue;
    const shown = SHADOW_HEIGHT[ob.kind];
    if (ob.kind === 'tree') {
      capsule(ob.x, ob.y, ob.r * 0.6, 30);
      const crown = map.theme.tree.kind === 'palm' || map.theme.tree.kind === 'charred' ? 0.72 : 0.96;
      circlePath(g, ob.x + dx * 30, ob.y + dy * 30, ob.canopy * crown);
      g.fill();
    } else if (ob.kind === 'bush') {
      circlePath(g, ob.x + dx * 11, ob.y + dy * 11, (ob.canopy || ob.r) * 0.96);
      g.fill();
    } else if (ob.shape === 'rect') sweptRect(g, ob.x, ob.y, ob.w, ob.h, dx * (shown || 12), dy * (shown || 12));
    else capsule(ob.x, ob.y, ob.r * 0.95, shown || 12);
  }
  const inside = (x, y, m = 60) => x > view.x0 - m && x < view.x1 + m && y > view.y0 - m && y < view.y1 + m;
  for (const c of game.chests) if (inside(c.x, c.y)) sweptRect(g, c.x - 22, c.y - 14, 44, 32, dx * 11, dy * 11);
  for (const gi of game.items) if (inside(gi.x, gi.y)) capsule(gi.x, gi.y + 5, 18, 7);
  for (const box of game.lootBoxes) if (inside(box.x, box.y)) capsule(box.x, box.y + 6, 15, 10);
  for (const d of game.ultimateDrops) if (inside(d.x, d.y, 200)) sweptRect(g, d.x - 34, d.y - 24, 68, 50, dx * 20, dy * 20);
  for (const ch of game.characters) {
    if (!inside(ch.x, ch.y, 120) || !ch.alive) continue;
    // Never let a shadow give away someone who is hidden.
    if (ch.isGrounded()) {
      if (ch !== game.focus && (!game.isVisibleToFocus(ch) || ghostAlpha(game, ch) < 1)) continue;
      if (isInBush(map, ch.x, ch.y)) continue;
      const mini = shrinkScale(ch, game.time);
      capsule(ch.x, ch.y + ch.r * 0.45, ch.r * 0.82 * mini, 21 * mini);
    } else if (ch.dropState === 'glide') capsule(ch.x + dx * ch.altitude * 70, ch.y + dy * ch.altitude * 70, 17, 1);
  }
  if (game.boss && game.boss.alive && game.boss.awake && inside(game.boss.x, game.boss.y, 300)) capsule(game.boss.x, game.boss.y + (game.boss.r || 80) * 0.4, (game.boss.r || 80) * 0.85, 70);
  const shots = game.net ? game.net.bulletView().bullets : game.bullets;
  for (const b of shots) {
    if (!inside(b.x, b.y)) continue;
    const v = Math.hypot(b.vx, b.vy) || 1;
    const long = Math.min(b.travelled || 0, 26);
    g.lineWidth = 6;
    g.beginPath();
    g.moveTo(b.x + dx * 15 - (b.vx / v) * long, b.y + dy * 15 - (b.vy / v) * long);
    g.lineTo(b.x + dx * 15 + 0.01, b.y + dy * 15);
    g.stroke();
  }
  for (const n of game.grenades) if (inside(n.x, n.y)) capsule(n.x + dx * n.z * 0.6, n.y + dy * n.z * 0.6, 8, 5);
  for (const d of game.drones || []) if (inside(d.x, d.y)) capsule(d.x + dx * 34, d.y + dy * 34, 15, 1);

  // A cheap blur: the same picture twice, a pixel and a half apart, then coloured in. Stretching it
  // back up softens it again.
  const bg = SunShadows.b.getContext('2d');
  bg.setTransform(1, 0, 0, 1, 0, 0);
  bg.globalCompositeOperation = 'source-over';
  bg.clearRect(0, 0, w, h);
  const taps = [[-0.6, -0.5], [0.6, 0.5]];
  taps.forEach(([tx, ty], i) => {
    bg.globalAlpha = 1 / (i + 1);
    bg.drawImage(SunShadows.a, 0, 0, w, h, tx, ty, w, h);
  });
  bg.globalAlpha = 1;
  bg.globalCompositeOperation = 'source-in';
  bg.fillStyle = sun.color;
  bg.fillRect(0, 0, w, h);
  ctx.globalAlpha = sun.alpha * (night ? 0.5 : 1);
  ctx.drawImage(SunShadows.b, 0, 0, w, h, ox, oy, w * cell, h * cell);
  ctx.globalAlpha = 1;
}

// ---- 4. Water ----

function waterTiles() {
  return {
    // Thin bright lines that wander like light on the bottom of a pool.
    caustic: Gfx.tile('caustic', causticTile),
    swell: Gfx.tile('swell', () => noiseTile(256, 47, [4, 9, 17], v => [10, 70, 120, clamp(v * 1.5 + 0.35, 0, 1) * 150])),
  };
}

// Cell noise: bright where a point is about as close to one seed as to the next, which gives the
// net of curved lines sunlight makes under water. Repeats without a seam.
function causticTile() {
  const size = 256;
  const rng = makeRng(91);
  const seeds = [];
  // One seed per square of a 6 x 6 grid, so cells are all about the same size.
  for (let i = 0; i < 36; i++) seeds.push([((i % 6) + rng.range(0.1, 0.9)) / 6 * size, (Math.floor(i / 6) + rng.range(0.1, 0.9)) / 6 * size]);
  const canvas = makeCanvas(size, size);
  const g = canvas.getContext('2d');
  const img = g.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const px = x + Math.sin((y / size) * TAU * 3) * 5;
      const py = y + Math.sin((x / size) * TAU * 3) * 5;
      let a = 1e9;
      let b = 1e9;
      for (const [sx, sy] of seeds) {
        let dx = Math.abs(px - sx) % size;
        let dy = Math.abs(py - sy) % size;
        if (dx > size / 2) dx = size - dx;
        if (dy > size / 2) dy = size - dy;
        const d = dx * dx + dy * dy;
        if (d < a) {
          b = a;
          a = d;
        } else if (d < b) b = d;
      }
      const edge = clamp(1 - (Math.sqrt(b) - Math.sqrt(a)) / 15, 0, 1);
      const k = (y * size + x) * 4;
      img.data[k] = img.data[k + 1] = img.data[k + 2] = 255;
      img.data[k + 3] = edge * edge * 255;
    }
  }
  g.putImageData(img, 0, 0);
  return canvas;
}

function fillTile(ctx, tile, x0, y0, x1, y1, sx, sy, scale, alpha) {
  if (!tile.pattern) tile.pattern = ctx.createPattern(tile, 'repeat');
  ctx.save();
  ctx.globalAlpha *= alpha;
  // Kept small so the scroll stays exact however long the match goes on.
  const span = tile.width * scale;
  const ox = sx % span;
  const oy = sy % span;
  ctx.translate(ox, oy);
  ctx.scale(scale, scale);
  ctx.fillStyle = tile.pattern;
  ctx.fillRect((x0 - ox) / scale, (y0 - oy) / scale, (x1 - x0) / scale, (y1 - y0) / scale);
  ctx.restore();
}

function drawShaderWater(ctx, game, view) {
  const map = game.map;
  const time = game.time;
  const tiles = waterTiles();
  let sea = null;
  for (const hz of map.hazards) {
    if (hz.type !== 'water') continue;
    if (hz.border) sea = sea || hz;
    if (!inView(hz.bounds, view)) continue;
    const x0 = Math.max(view.x0, hz.bounds[0]);
    const y0 = Math.max(view.y0, hz.bounds[1]);
    const x1 = Math.min(view.x1, hz.bounds[2]);
    const y1 = Math.min(view.y1, hz.bounds[3]);
    ctx.save();
    hazardPath(ctx, hz);
    ctx.clip();
    // Pale over the sand, deeper further out.
    if (hz.border) {
      const flat = hz.w > hz.h;
      const deepFirst = flat ? hz.y === 0 : hz.x === 0;
      const grad = flat ? ctx.createLinearGradient(0, hz.y, 0, hz.y + hz.h) : ctx.createLinearGradient(hz.x, 0, hz.x + hz.w, 0);
      grad.addColorStop(deepFirst ? 0 : 1, '#2389c4');
      grad.addColorStop(deepFirst ? 0.65 : 0.35, '#3fb2dc');
      grad.addColorStop(deepFirst ? 1 : 0, '#7ddbe6');
      ctx.fillStyle = grad;
      ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
    } else {
      ctx.save();
      ctx.translate(hz.x, hz.y);
      ctx.scale(hz.rx, hz.ry);
      const grad = ctx.createRadialGradient(0, 0, 0.1, 0, 0, 1);
      grad.addColorStop(0, '#2a93ca');
      grad.addColorStop(0.62, '#45b8de');
      grad.addColorStop(1, '#8be3e8');
      ctx.fillStyle = grad;
      ctx.fillRect(-1, -1, 2, 2);
      ctx.restore();
    }
    // Two layers of noise sliding across each other never repeat the same way: that is the ripple.
    fillTile(ctx, tiles.swell, x0, y0, x1, y1, time * 9, time * 6, 2.6, 0.5);
    ctx.globalCompositeOperation = 'lighter';
    fillTile(ctx, tiles.caustic, x0, y0, x1, y1, time * 16, time * 7, 1.15, 0.3);
    fillTile(ctx, tiles.caustic, x0, y0, x1, y1, -time * 11, time * 13, 1.7, 0.26);
    // Glints that flash as the swell passes.
    ctx.fillStyle = '#ffffff';
    for (let gy = Math.floor(y0 / 62); gy * 62 < y1; gy++) {
      for (let gx = Math.floor(x0 / 74); gx * 74 < x1; gx++) {
        const seed = Math.sin(gx * 127.1 + gy * 311.7) * 43758.5;
        const f = seed - Math.floor(seed);
        const k = Math.sin(time * (1.1 + f) + f * 40);
        if (k < 0.86) continue;
        const r = ((k - 0.86) / 0.14) * 7;
        const px = gx * 74 + f * 74;
        const py = gy * 62 + ((f * 7) % 1) * 62;
        ctx.fillRect(px - r, py - 0.8, r * 2, 1.6);
        ctx.fillRect(px - 0.8, py - r, 1.6, r * 2);
      }
    }
    ctx.globalCompositeOperation = 'source-over';
    if (!hz.border) drawPoolFoam(ctx, hz, time);
    ctx.restore();
  }
  if (sea) drawSeaFoam(ctx, map, view, time);
  drawWading(ctx, game, view);
}

// How far the foam reaches in at a point along the shore, always moving a little.
function foamReach(along, time) {
  return 9 + Math.sin(along * 0.045 + time * 0.9) * 4 + Math.sin(along * 0.11 - time * 1.4) * 2.5 + Math.sin(time * 0.8) * 3;
}

function drawPoolFoam(ctx, hz, time) {
  const steps = Math.ceil((hz.rx + hz.ry) / 2.5);
  const around = (hz.rx + hz.ry) * Math.PI;
  const line = inset => {
    for (let i = 0; i <= steps; i++) {
      const a = (i / steps) * TAU;
      // A whole number of waves fits around the pool, so the ends meet.
      const d = inset(Math.round(around / 60), a);
      const x = hz.x + Math.cos(a) * (hz.rx - d);
      const y = hz.y + Math.sin(a) * (hz.ry - d);
      if (i) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
    }
  };
  ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
  ctx.beginPath();
  ctx.ellipse(hz.x, hz.y, hz.rx + 2, hz.ry + 2, 0, 0, TAU);
  line((n, a) => 9 + Math.sin(a * n + time * 0.9) * 4 + Math.sin(a * (n * 2 + 1) - time * 1.4) * 2.5 + Math.sin(time * 0.8) * 3);
  ctx.fill('evenodd');
  // Thin wavelets that roll in and fade out at the sand.
  for (const phase of [0, 0.5]) {
    const k = (time * 0.16 + phase) % 1;
    ctx.strokeStyle = `rgba(255, 255, 255, ${Math.sin(k * Math.PI) * 0.5})`;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    line((n, a) => 46 - k * 34 + Math.sin(a * (n + 3) + time * 0.6 + phase * 9) * 5);
    ctx.stroke();
  }
}

function drawSeaFoam(ctx, map, view, time) {
  const b = map.theme.features.seaBorder;
  const s = map.size;
  // Each shore: where it is, which way is out to sea, and whether it runs across or down.
  for (const [at, out, across] of [[b, -1, true], [s - b, 1, true], [b, -1, false], [s - b, 1, false]]) {
    const [lo, hi] = across ? [view.y0, view.y1] : [view.x0, view.x1];
    if (at < lo - 80 || at > hi + 80) continue;
    const from = Math.floor(Math.max(b, across ? view.x0 : view.y0) / 14) * 14;
    const to = Math.min(s - b, (across ? view.x1 : view.y1) + 14);
    if (from >= to) continue;
    const point = (k, d) => (across ? ctx.lineTo(clamp(k, b, s - b), at + out * d) : ctx.lineTo(at + out * d, clamp(k, b, s - b)));
    ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
    ctx.beginPath();
    for (let k = from; k <= to; k += 14) point(k, foamReach(k, time));
    point(to, -2);
    point(from, -2);
    ctx.closePath();
    ctx.fill();
    for (const phase of [0, 0.5]) {
      const f = (time * 0.13 + phase) % 1;
      ctx.strokeStyle = `rgba(255, 255, 255, ${Math.sin(f * Math.PI) * 0.5})`;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      for (let k = from; k <= to; k += 14) point(k, 62 - f * 48 + Math.sin(k * 0.03 + time * 0.5 + phase * 9) * 7);
      ctx.stroke();
    }
  }
}

// Rings spreading from anyone standing in water. The WebGL pass also bends the picture around them.
function drawWading(ctx, game, view) {
  Gfx.ripples.length = 0;
  for (const ch of game.characters) {
    if (!ch.isGrounded() || ch.x < view.x0 || ch.x > view.x1 || ch.y < view.y0 || ch.y > view.y1) continue;
    if (hazardAt(game.map, ch.x, ch.y) !== 'water') continue;
    const speed = Math.min(1, Math.hypot(ch.vx, ch.vy) / 90);
    Gfx.ripples.push({ x: ch.x, y: ch.y, k: 0.45 + speed * 0.55 });
    for (let i = 0; i < 3; i++) {
      const k = (game.time * (0.5 + speed * 0.6) + i / 3) % 1;
      ctx.strokeStyle = `rgba(255, 255, 255, ${(1 - k) * (0.3 + speed * 0.4)})`;
      ctx.lineWidth = 3 - k * 2;
      ctx.beginPath();
      ctx.ellipse(ch.x - ch.vx * k * 0.16, ch.y + 8 - ch.vy * k * 0.16, 20 + k * 34, 14 + k * 26, 0, 0, TAU);
      ctx.stroke();
    }
  }
}

// ---- 5. Atmosphere ----

// Slow haze over the ground plus fog at the map's edges. Drawn under players and objects, so it
// never hides anyone.
function drawGroundFog(ctx, game, view) {
  const look = Gfx.theme(game);
  const [r, g, b] = rgbOf(look.mist.color);
  const tile = Gfx.tile('mist' + look.mist.color, () => noiseTile(256, 23, [3, 6, 12], v => [r, g, b, clamp(v * 1.4 + 0.25, 0, 1) * 255]));
  const wind = look.weather.wind;
  const drift = game.time * (12 + look.weather.speed * 0.25);
  const s = game.map.size;
  const x0 = Math.max(0, view.x0);
  const y0 = Math.max(0, view.y0);
  const x1 = Math.min(s, view.x1);
  const y1 = Math.min(s, view.y1);
  if (x1 > x0 && y1 > y0) fillTile(ctx, tile, x0, y0, x1, y1, Math.cos(wind) * drift, Math.sin(wind) * drift, 5, look.mist.alpha);
  const deep = 460;
  for (const [near, ax, ay, bx, by, rect] of [
    [view.x0 < deep, 0, 0, deep, 0, [0, 0, deep, s]],
    [view.x1 > s - deep, s, 0, s - deep, 0, [s - deep, 0, deep, s]],
    [view.y0 < deep, 0, 0, 0, deep, [0, 0, s, deep]],
    [view.y1 > s - deep, 0, s, 0, s - deep, [0, s - deep, s, deep]],
  ]) {
    if (!near) continue;
    const grad = ctx.createLinearGradient(ax, ay, bx, by);
    const breathe = 0.62 + Math.sin(game.time * 0.5) * 0.05;
    grad.addColorStop(0, withAlpha(look.fog, breathe));
    grad.addColorStop(0.45, withAlpha(look.fog, breathe * 0.42));
    grad.addColorStop(1, withAlpha(look.fog, 0));
    ctx.fillStyle = grad;
    ctx.fillRect(...rect);
  }
}

function weatherDot(color) {
  return Gfx.tile('dot' + color, () => {
    const canvas = makeCanvas(32, 32);
    const g = canvas.getContext('2d');
    g.fillStyle = color;
    g.beginPath();
    g.arc(16, 16, 15.5, 0, TAU);
    g.fill();
    return canvas;
  });
}

// Weather in front of the camera. Bits closer to the camera move more as you walk, which gives depth.
function drawWeather(ctx, game, dt) {
  const look = Gfx.theme(game).weather;
  const w = game.width;
  const h = game.height;
  const cam = game.camera;
  const list = Gfx.weather;
  if (list.look !== look) {
    list.length = 0;
    list.look = look;
    Gfx.lastCam = null;
  }
  const want = Math.round(look.count * clamp((w * h) / (1280 * 720), 0.5, 2.2));
  while (list.length < want) {
    const ember = !!look.ember && Math.random() < look.ember;
    list.push({
      x: rand(0, w), y: rand(0, h), z: rand(0.55, 1.35), size: rand(...look.size), phase: rand(0, TAU),
      rot: rand(0, TAU), ember, color: ember ? pick(['#ff8a3d', '#ffb347']) : pick(look.colors),
    });
  }
  if (list.length > want) list.length = want;
  const last = Gfx.lastCam || { x: cam.x, y: cam.y };
  let mx = (cam.x - last.x) * cam.zoom;
  let my = (cam.y - last.y) * cam.zoom;
  // A jump (spectating someone else, a new match) isn't movement.
  if (Math.abs(mx) + Math.abs(my) > 300) mx = my = 0;
  Gfx.lastCam = { x: cam.x, y: cam.y };
  const t = game.time;
  // Gusts: the wind rises, falls and turns a little.
  const gust = 1 + Math.sin(t * 0.37) * 0.35 + Math.sin(t * 0.91 + 2) * 0.25;
  const angle = look.wind + Math.sin(t * 0.21) * 0.18;
  const vx = Math.cos(angle) * look.speed * gust;
  const vy = Math.sin(angle) * look.speed * gust;
  const m = 14;
  for (const p of list) {
    p.phase += dt * (1 + p.z);
    p.rot += dt * (1.4 + p.z);
    const sway = Math.sin(p.phase) * look.sway;
    p.x += ((p.ember ? vx * 0.5 : vx) * p.z + sway * -Math.sin(angle)) * dt - mx * p.z;
    p.y += ((p.ember ? -46 : vy) * p.z + sway * Math.cos(angle) * 0.6) * dt - my * p.z;
    if (p.x < -m) p.x += w + m * 2;
    else if (p.x > w + m) p.x -= w + m * 2;
    if (p.y < -m) p.y += h + m * 2;
    else if (p.y > h + m) p.y -= h + m * 2;
    const size = p.size * p.z;
    ctx.globalAlpha = p.ember ? 0.55 + Math.sin(p.phase * 5) * 0.4 : look.kind === 'sand' || look.kind === 'dust' ? 0.5 : 0.85;
    // Stamped from one small picture per colour, which is much cheaper than a new curve each time.
    const dot = weatherDot(p.color);
    if (look.kind === 'leaf' || look.kind === 'petal') {
      const flat = 0.25 + Math.abs(Math.sin(p.phase * 1.7)) * 0.55;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.drawImage(dot, -size * 1.5, -size * 1.5 * flat, size * 3, size * 3 * flat);
      ctx.restore();
    } else if (look.kind === 'sand') {
      const len = size * 5 * gust;
      ctx.strokeStyle = p.color;
      ctx.lineWidth = size * 0.8;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(p.x - Math.cos(angle) * len, p.y - Math.sin(angle) * len);
      ctx.stroke();
    } else ctx.drawImage(dot, p.x - size, p.y - size, size * 2, size * 2);
  }
  ctx.globalAlpha = 1;
}

// ---- 2. Lighting ----

const LightMap = { canvas: null, windows: new WeakMap() };

// Bright in the middle, fading smoothly to nothing at the edge.
function lampSprite(color, hold = 0) {
  return Gfx.tile(`lamp${color}${hold}`, () => {
    const c = makeCanvas(128, 128);
    const g = c.getContext('2d');
    const grad = g.createRadialGradient(64, 64, 64 * hold, 64, 64, 64);
    for (let i = 0; i <= 8; i++) {
      const k = i / 8;
      grad.addColorStop(k, withAlpha(color, (1 - k) ** (hold ? 1 : 1.8)));
    }
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
    return c;
  });
}

// A flashlight beam pointing right, starting at the left edge. Same reach and width as the plain Night.
function beamLampSprite() {
  return Gfx.tile('beam', () => {
    const c = makeCanvas(320, 288);
    const g = c.getContext('2d');
    for (let i = 0; i < 5; i++) {
      const half = NIGHT.beamWidth * (0.9 + i * 0.05);
      const grad = g.createRadialGradient(0, 144, 10, 0, 144, 320);
      grad.addColorStop(0, 'rgba(255, 246, 220, 0.34)');
      grad.addColorStop(0.7, 'rgba(255, 246, 220, 0.24)');
      grad.addColorStop(1, 'rgba(255, 246, 220, 0)');
      g.fillStyle = grad;
      g.beginPath();
      g.moveTo(0, 144);
      g.arc(0, 144, 320, -half, half);
      g.closePath();
      g.fill();
    }
    return c;
  });
}

// Which windows have a light on, worked out once per map. Abandoned places have fewer.
function litWindows(map) {
  if (LightMap.windows.has(map)) return LightMap.windows.get(map);
  const share = map.themeId === 'city' ? 0.35 : 0.75;
  const color = map.themeId === 'city' ? '#ffe0a0' : map.themeId === 'volcano' ? '#ff9a4a' : '#ffc76a';
  const list = [];
  for (const b of map.buildings) {
    b.windows.forEach((win, i) => {
      const h = Math.abs(Math.sin(win.x * 12.9 + win.y * 78.2 + i) * 43758.5) % 1;
      if (h > share) return;
      const [ox, oy] = DOOR_OUTWARD[win.side];
      list.push({ x: win.x + ox * 34, y: win.y + oy * 34, gx: win.x + ox * 12, gy: win.y + oy * 12, color, b, h });
    });
  }
  LightMap.windows.set(map, list);
  return list;
}

// Every light near the screen: { x, y, r, color, power, glow }. `power` is how much it cuts
// through the tint; `glow` is how much coloured light it adds on top.
function collectLights(game, view, night) {
  const lights = [];
  const time = game.time;
  const near = (x, y, r) => x > view.x0 - r && x < view.x1 + r && y > view.y0 - r && y < view.y1 + r;
  const add = (x, y, r, color, power, glow) => {
    if (Number.isFinite(x) && Number.isFinite(y) && near(x, y, r)) lights.push({ x, y, r, color, power, glow });
  };
  for (const l of game.effects.lights) {
    const k = (l.life / l.max) * l.intensity;
    // Kept local and gentle at night, so rapid fire never strobes the whole screen.
    add(l.x, l.y, Math.min(l.radius * 1.15, night ? 300 : 420), l.color, Math.min(night ? 0.75 : 1, k), 0);
  }
  for (const hz of game.map.hazards) {
    if (hz.type === 'lava') add(hz.x, hz.y, Math.max(hz.rx, hz.ry) * 2.1, '#ff7a2f', 0.85 + Math.sin(time * 2 + hz.phase) * 0.12, 0);
  }
  for (const w of litWindows(game.map)) {
    if (w.b.roofAlpha < 0.3) continue;
    const flicker = 0.92 + Math.sin(time * (2 + w.h * 3) + w.h * 40) * 0.08;
    add(w.x, w.y, night ? 135 : 110, w.color, 0.6 * flicker, 0);
    add(w.gx, w.gy, 40, w.color, 0.8 * flicker, night ? 0.75 : 0.32);
  }
  if (game.theme.roofLights) {
    for (const b of game.map.buildings) {
      if (!inView([b.x - 90, b.y - 90, b.x + b.w + 90, b.y + b.h + 90], view) || b.roofAlpha < 0.3) continue;
      // One soft light per stretch of the string, changing colour as the bulbs blink.
      const points = [];
      for (let x = b.x + 40; x < b.x + b.w; x += 96) points.push([x, b.y - 6], [x, b.y + b.h + 6]);
      for (let y = b.y + 60; y < b.y + b.h - 20; y += 96) points.push([b.x - 6, y], [b.x + b.w + 6, y]);
      points.forEach(([x, y], i) => {
        const beat = Math.sin(time * 3 + i * 1.3);
        const color = LIGHT_COLORS[(i + Math.floor(time * 0.5)) % LIGHT_COLORS.length];
        add(x, y, 78, color, 0.42 + beat * 0.12, (night ? 0.3 : 0.16) + beat * 0.05);
      });
    }
  }
  for (const gi of game.items) {
    const tier = gi.item.tier;
    if (tier >= 4) add(gi.x, gi.y, tier === MYTHIC ? 150 : 105, RARITIES[tier].color, 0.7 + Math.sin(time * 3 + gi.x) * 0.15, 0);
  }
  for (const ch of game.characters) {
    if (!ch.isGrounded() || !near(ch.x, ch.y, 200)) continue;
    const gun = ch.currentWeapon();
    if (gun && gun.tier === MYTHIC && (ch === game.focus || game.isVisibleToFocus(ch))) {
      add(ch.x + Math.cos(ch.aim) * 26, ch.y + Math.sin(ch.aim) * 26, 120, RARITIES[MYTHIC].color, 0.65, 0.3 + Math.sin(time * 5) * 0.08);
    }
  }
  for (const b of game.net ? game.net.bulletView().bullets : game.bullets) {
    if (b.tier >= 3 || b.kind) add(b.x, b.y, 58, (RARITIES[b.tier] || RARITIES[0]).color, 0.45, 0.16);
  }
  for (const s of game.rebootStations || []) if (!game.rebootsClosed) add(s.x, s.y, 130, '#5dff9b', 0.55, 0.14);
  for (const d of game.supplyDrops) add(d.x, d.y, 170, '#ffd98a', 0.75, 0.1);
  for (const d of game.ultimateDrops) add(d.x, d.y, 210, '#ff5a7a', 0.8, 0.22);
  return lights;
}

function drawLighting(ctx, game) {
  const night = hasModifier(game, 'night');
  const w = Math.ceil(game.canvas.width / 4);
  const h = Math.ceil(game.canvas.height / 4);
  if (!LightMap.canvas || LightMap.canvas.width !== w || LightMap.canvas.height !== h) LightMap.canvas = makeCanvas(w, h);
  const g = LightMap.canvas.getContext('2d');
  const view = game.camera.view(NIGHT.beam);
  const lights = collectLights(game, game.camera.view(40), night);
  Gfx.lights = lights;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalCompositeOperation = 'source-over';
  g.globalAlpha = 1;
  g.fillStyle = night ? Gfx.theme(game).nightLight || NIGHT_LIGHT : Gfx.theme(game).light;
  g.fillRect(0, 0, w, h);
  game.camera.apply(g, w / game.width);
  g.globalCompositeOperation = 'lighter';
  const put = (sprite, x, y, r, alpha) => {
    g.globalAlpha = clamp(alpha, 0, 1);
    g.drawImage(sprite, x - r, y - r, r * 2, r * 2);
  };
  if (night) {
    const beam = beamLampSprite();
    const shine = (ch, length, alpha) => {
      g.save();
      g.globalAlpha = alpha;
      g.translate(ch.x, ch.y);
      g.rotate(ch.aim);
      g.drawImage(beam, 0, -length * 0.45, length, length * 0.9);
      g.restore();
    };
    const white = lampSprite('#fff6e0', 0.2);
    for (const ch of game.characters) {
      if (ch === game.focus || !ch.isGrounded() || ch.x < view.x0 || ch.x > view.x1 || ch.y < view.y0 || ch.y > view.y1) continue;
      shine(ch, NIGHT.otherBeam, 0.55);
      put(white, ch.x, ch.y, 70, 0.5);
    }
    const f = game.focus;
    if (f && f.isGrounded()) {
      put(white, f.x, f.y, NIGHT.glow, 1);
      shine(f, NIGHT.beam, 1);
    } else if (f) put(white, f.x, f.y, NIGHT.glow * 2.5, 0.9);
  }
  for (const l of lights) put(lampSprite(l.color), l.x, l.y, l.r, l.power);
  g.globalAlpha = 1;

  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalCompositeOperation = 'multiply';
  ctx.drawImage(LightMap.canvas, 0, 0, game.canvas.width, game.canvas.height);
  ctx.restore();
  ctx.globalCompositeOperation = 'lighter';
  for (const l of lights) {
    if (l.glow <= 0) continue;
    ctx.globalAlpha = Math.min(1, l.glow);
    ctx.drawImage(lightSprite(l.color), l.x - l.r, l.y - l.r, l.r * 2, l.r * 2);
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
}

// ---- 6. Post processing (WebGL) ----

const POST_VERTEX = `
attribute vec2 p;
varying vec2 uv;
void main() { uv = p * 0.5 + 0.5; gl_Position = vec4(p, 0.0, 1.0); }`;

// Keeps only bright, colourful things, so snow and pale sand don't glow.
const POST_BRIGHT = `
precision mediump float;
varying vec2 uv;
uniform sampler2D scene;
uniform vec2 px;
uniform float threshold;
void main() {
  vec3 c = (texture2D(scene, uv + px * vec2(-1.0, -1.0)).rgb + texture2D(scene, uv + px * vec2(1.0, -1.0)).rgb
    + texture2D(scene, uv + px * vec2(-1.0, 1.0)).rgb + texture2D(scene, uv + px * vec2(1.0, 1.0)).rgb) * 0.25;
  float hi = max(c.r, max(c.g, c.b));
  float lo = min(c.r, min(c.g, c.b));
  float sat = hi > 0.0 ? (hi - lo) / hi : 0.0;
  float keep = smoothstep(threshold, 1.0, hi) * smoothstep(0.28, 0.75, sat);
  gl_FragColor = vec4(c * keep, 1.0);
}`;

const POST_BLUR = `
precision mediump float;
varying vec2 uv;
uniform sampler2D scene;
uniform vec2 px;
void main() {
  vec3 c = texture2D(scene, uv).rgb * 0.227;
  c += (texture2D(scene, uv + px * 1.385).rgb + texture2D(scene, uv - px * 1.385).rgb) * 0.316;
  c += (texture2D(scene, uv + px * 3.231).rgb + texture2D(scene, uv - px * 3.231).rgb) * 0.0703;
  gl_FragColor = vec4(c, 1.0);
}`;

const POST_FINAL = `
precision highp float;
varying vec2 uv;
uniform sampler2D scene;
uniform sampler2D bloom;
uniform vec2 size;
uniform float contrast;
uniform float saturation;
uniform vec3 gain;
uniform float vignette;
uniform float glow;
uniform float split;
uniform float time;
uniform vec4 ripples[6];
void main() {
  vec2 at = uv;
  for (int i = 0; i < 6; i++) {
    vec4 r = ripples[i];
    if (r.w <= 0.0) continue;
    vec2 d = uv * size - r.xy;
    float len = length(d);
    if (len > r.z || len < 1.0) continue;
    float k = 1.0 - len / r.z;
    at += (d / len) * sin(len / r.z * 22.0 - time * 7.0) * k * r.w * 3.2 / size;
  }
  vec3 c;
  if (split > 0.001) {
    vec2 o = (uv - 0.5) * split * 0.02;
    c = vec3(texture2D(scene, at + o).r, texture2D(scene, at).g, texture2D(scene, at - o).b);
  } else {
    c = texture2D(scene, at).rgb;
  }
  c += texture2D(bloom, uv).rgb * glow;
  c *= gain;
  c = mix(vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))), c, saturation);
  c = (c - 0.5) * contrast + 0.5;
  vec2 v = (uv - 0.5) * vec2(1.0, 0.92);
  c *= 1.0 - smoothstep(0.32, 0.8, length(v)) * vignette;
  gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
}`;

const Post = {
  // null: not tried yet. false: this browser or graphics chip can't do it, so the plain canvas is used.
  gl: null,
  canvas: null,

  ready() {
    if (this.gl === null) this.start();
    return !!this.gl;
  },

  start() {
    this.gl = false;
    try {
      const canvas = document.createElement('canvas');
      // Refuses slow software WebGL: drawing the plain canvas is faster there.
      const gl = canvas.getContext('webgl', { alpha: false, depth: false, stencil: false, antialias: false, failIfMajorPerformanceCaveat: true, powerPreference: 'high-performance' });
      if (!gl) return;
      canvas.addEventListener('webglcontextlost', e => {
        e.preventDefault();
        this.gl = false;
      });
      canvas.addEventListener('webglcontextrestored', () => {
        this.gl = null;
      });
      this.build(gl);
      this.canvas = canvas;
      this.gl = gl;
    } catch (err) {
      console.warn('Post effects are off:', err.message);
      this.gl = false;
    }
  },

  build(gl) {
    const program = source => {
      const prog = gl.createProgram();
      for (const [type, text] of [[gl.VERTEX_SHADER, POST_VERTEX], [gl.FRAGMENT_SHADER, source]]) {
        const sh = gl.createShader(type);
        gl.shaderSource(sh, text);
        gl.compileShader(sh);
        if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh));
        gl.attachShader(prog, sh);
      }
      gl.bindAttribLocation(prog, 0, 'p');
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
      const at = new Map();
      return { prog, u: name => at.get(name) || (at.set(name, gl.getUniformLocation(prog, name)), at.get(name)) };
    };
    this.bright = program(POST_BRIGHT);
    this.blur = program(POST_BLUR);
    this.final = program(POST_FINAL);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    this.scene = this.texture(gl);
    this.small = null;
  },

  texture(gl, w, h) {
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    for (const [k, v] of [['MIN_FILTER', 'LINEAR'], ['MAG_FILTER', 'LINEAR'], ['WRAP_S', 'CLAMP_TO_EDGE'], ['WRAP_T', 'CLAMP_TO_EDGE']]) gl.texParameteri(gl.TEXTURE_2D, gl[`TEXTURE_${k}`], gl[v]);
    if (!w) return tex;
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    const fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    return { tex, fb, w, h };
  },

  pass(prog, from, to) {
    const gl = this.gl;
    gl.useProgram(prog.prog);
    gl.bindFramebuffer(gl.FRAMEBUFFER, to ? to.fb : null);
    gl.viewport(0, 0, to ? to.w : this.canvas.width, to ? to.h : this.canvas.height);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, from);
    gl.uniform1i(prog.u('scene'), 0);
  },

  // Reads the finished world off the game's canvas and puts the graded picture back on it.
  // The HUD is drawn afterwards, so it stays crisp.
  draw(ctx, game) {
    const gl = this.gl;
    const source = game.canvas;
    const w = source.width;
    const h = source.height;
    if (this.canvas.width !== w || this.canvas.height !== h || !this.small) {
      this.canvas.width = w;
      this.canvas.height = h;
      for (const s of this.small || []) {
        gl.deleteTexture(s.tex);
        gl.deleteFramebuffer(s.fb);
      }
      const sw = Math.max(1, w >> 2);
      const sh = Math.max(1, h >> 2);
      this.small = [this.texture(gl, sw, sh), this.texture(gl, sw >> 1 || 1, sh >> 1 || 1), this.texture(gl, sw >> 1 || 1, sh >> 1 || 1)];
    }
    const look = Gfx.theme(game).grade;
    const night = hasModifier(game, 'night');
    const [a, b, c] = this.small;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.scene);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, source);

    this.pass(this.bright, this.scene, a);
    gl.uniform2f(this.bright.u('px'), 1 / w, 1 / h);
    gl.uniform1f(this.bright.u('threshold'), night ? 0.55 : look.bloom[0]);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    this.pass(this.blur, a.tex, b);
    gl.uniform2f(this.blur.u('px'), 1 / b.w, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    this.pass(this.blur, b.tex, c);
    gl.uniform2f(this.blur.u('px'), 0, 1 / b.h);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    const f = this.final;
    this.pass(f, this.scene, null);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, c.tex);
    gl.uniform1i(f.u('bloom'), 1);
    gl.uniform2f(f.u('size'), w, h);
    gl.uniform1f(f.u('contrast'), look.contrast);
    gl.uniform1f(f.u('saturation'), look.saturation);
    gl.uniform3f(f.u('gain'), ...look.gain);
    gl.uniform1f(f.u('vignette'), look.vignette);
    gl.uniform1f(f.u('glow'), look.bloom[1] * (night ? 1.2 : 1));
    gl.uniform1f(f.u('split'), Gfx.hitSplit);
    gl.uniform1f(f.u('time'), game.time % 1000);
    const spots = new Float32Array(24);
    const px = game.camera.zoom * game.dpr;
    Gfx.ripples.slice(0, 6).forEach((r, i) => {
      const cam = game.camera;
      spots[i * 4] = w / 2 + (r.x - cam.x - cam.offsetX) * px;
      spots[i * 4 + 1] = h - (h / 2 + (r.y - cam.y - cam.offsetY) * px);
      spots[i * 4 + 2] = 66 * px;
      spots[i * 4 + 3] = r.k * game.dpr;
    });
    gl.uniform4fv(f.u('ripples[0]'), spots);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(this.canvas, 0, 0);
  },
};

// A quick split of the colours at the screen's edges when one hit takes a big bite. It fades in a
// third of a second, and is skipped for anyone whose system asks for less motion.
function updateHitSplit(game, dt) {
  const jump = game.hurtFlash - Gfx.lastHurt;
  Gfx.lastHurt = game.hurtFlash;
  Gfx.hitSplit = Math.max(0, Gfx.hitSplit - dt * 3);
  if (game.demo || jump < 0.42) return;
  if (Gfx.calm === undefined) Gfx.calm = !!window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!Gfx.calm) Gfx.hitSplit = 1;
}
