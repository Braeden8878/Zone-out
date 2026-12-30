// How characters are lit and how they move (browser only; characterModels.js does the drawing).
//   - Toon: cel shading. Every shape gets a base, a purple-leaning shadow and a warm highlight with
//     hard edges, all lit from the map's sun.
//   - CharLayers: the parts that don't change (headwear, capes, shoulder gear, hands, boots) are drawn
//     once for each of 18 facing directions and reused. A body needs one picture only: its light sits
//     in a separate picture on top that never turns. Capes sway by bending their picture.
//   - CharFx: springs, squash and stretch, blinks, moods and hit stop. All of it is worked out from
//     what a character is visibly doing and kept here, never on the character, so nothing is sent
//     over the network and it can't change the match.

const CHAR_FX = {
  // Facing directions each baked layer is made for. In between, the nearest one is turned a little.
  angles: 18,
  // Baked pictures reach this far from the body's centre (in body radiuses). The least recently used
  // are dropped once they add up to this many pixels (4 bytes each).
  half: 2.2,
  maxPixels: 24e6,
  // Milliseconds a frame may spend baking when an older picture can stand in.
  bakeBudget: 1.5,
  // How much the outline grows around the whole figure, and the width of the bright edge on it.
  outline: 1.3,
  rim: 1.5,
  // Lines inside the figure are drawn this much thinner, and the outer edge of capes thicker.
  innerLine: 0.78,
  outerLine: 1.3,
  // Springs: stiffness and damping. Low damping gives the overshoot and settle.
  hat: { k: 210, d: 13, reach: 4.5 },
  sway: { k: 95, d: 8, max: 0.75 },
  squash: { k: 300, d: 13, max: 0.24 },
  // How hard each event squashes the body.
  squashLand: 6.5, squashHurt: 3, squashStart: 2.6, squashKill: -2.4,
  // Stretch along the direction of travel at full speed.
  stretch: 0.07,
  breathe: 0.022,
  killMood: 1.6,
  throwTime: 0.4,
  // Hit stop: a few frames held still, not again for a moment, then eased back into place.
  freeze: 0.055, freezeWait: 0.28, catchUp: 0.09,
};

// The colour of the thin bright edge on the side facing the sun, per map.
const CHAR_RIM = {
  forest: '#fff2ae', desert: '#ffe08a', village: '#8fd4ff', workshop: '#8fd4ff', island: '#fff4b8',
  city: '#b4c6ff', volcano: '#ff8a3c', gingerbread: '#ffc4e0', night: '#a9b8ff', menu: '#fff4cf',
};

// ---- Colours ----

const toneCache = new Map();

function toneRgb(color) {
  if (color[0] === '#') {
    const n = parseInt(color.slice(1), 16);
    return [n >> 16, (n >> 8) & 255, n & 255];
  }
  const m = /^rgb\((\d+), ?(\d+), ?(\d+)\)$/.exec(color);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

// { shadow, light } for a colour, or null for see-through ones. Shadows lean blue-purple and
// highlights lean warm yellow, instead of just being darker and lighter.
function tonesOf(color) {
  if (toneCache.has(color)) return toneCache.get(color);
  let out = null;
  const c = typeof color === 'string' ? toneRgb(color) : null;
  if (c) {
    const mix = (from, to, k) => `rgb(${from.map((v, i) => Math.round(v + (to[i] - v) * k)).join(', ')})`;
    out = {
      shadow: mix([c[0] * 0.74, c[1] * 0.63, c[2] * 0.9], [74, 53, 176], 0.12),
      light: mix(c, [255, 243, 166], 0.45),
    };
  }
  toneCache.set(color, out);
  return out;
}

// ---- Cel shading ----

// Stands in for a canvas context: passes everything through, and remembers the current path so
// fillStroke (util.js) can shade it.
class ToonContext {
  constructor() {
    this.isToon = true;
    this.c = null;
    this.path = null;
    this.lineScale = 1;
    // Flat: base colours only (the light is added later, over the whole body).
    this.flat = false;
    // Unit vector pointing at the light, on screen, and the rim colour.
    this.lx = -0.7;
    this.ly = -0.7;
    this.rim = null;
  }

  beginPath() {
    this.c.beginPath();
    this.path = new Path2D();
    this.x0 = this.y0 = 1e9;
    this.x1 = this.y1 = -1e9;
  }

  grow(x, y, rx = 0, ry = rx) {
    this.x0 = Math.min(this.x0, x - rx);
    this.x1 = Math.max(this.x1, x + rx);
    this.y0 = Math.min(this.y0, y - ry);
    this.y1 = Math.max(this.y1, y + ry);
  }

  moveTo(x, y) { this.c.moveTo(x, y); this.path.moveTo(x, y); this.grow(x, y); }
  lineTo(x, y) { this.c.lineTo(x, y); this.path.lineTo(x, y); this.grow(x, y); }
  quadraticCurveTo(a, b, x, y) { this.c.quadraticCurveTo(a, b, x, y); this.path.quadraticCurveTo(a, b, x, y); this.grow(x, y); }
  bezierCurveTo(a, b, e, f, x, y) { this.c.bezierCurveTo(a, b, e, f, x, y); this.path.bezierCurveTo(a, b, e, f, x, y); this.grow(x, y); }
  arcTo(a, b, x, y, r) { this.c.arcTo(a, b, x, y, r); this.path.arcTo(a, b, x, y, r); this.grow(a, b); }
  arc(x, y, r, from, to, back) { this.c.arc(x, y, r, from, to, back); this.path.arc(x, y, r, from, to, back); this.grow(x, y, r); }
  ellipse(x, y, rx, ry, rot, from, to, back) {
    this.c.ellipse(x, y, rx, ry, rot, from, to, back);
    this.path.ellipse(x, y, rx, ry, rot, from, to, back);
    this.grow(x, y, rx, ry);
  }
  rect(x, y, w, h) { this.c.rect(x, y, w, h); this.path.rect(x, y, w, h); this.grow(x, y); this.grow(x + w, y + h); }
  closePath() { this.c.closePath(); this.path.closePath(); }

  // The direction of the light as seen in the current (rotated, flipped) drawing frame.
  localLight() {
    const m = this.c.getTransform();
    const det = m.a * m.d - m.b * m.c || 1;
    const x = (m.d * this.lx - m.c * this.ly) / det;
    const y = (m.a * this.ly - m.b * this.lx) / det;
    const len = Math.hypot(x, y) || 1;
    return [x / len, y / len];
  }

  // Fills the part of `path` left uncovered when it is slid by (dx, dy): a hard-edged crescent.
  crescent(path, dx, dy, style) {
    const slid = new Path2D();
    slid.addPath(path, { a: 1, b: 0, c: 0, d: 1, e: dx, f: dy });
    slid.rect(-900, -900, 1800, 1800);
    this.c.fillStyle = style;
    this.c.fill(slid, 'evenodd');
  }

  fillStroke(fill, lineWidth) {
    const c = this.c;
    const path = this.path;
    const size = Math.min(this.x1 - this.x0, this.y1 - this.y0);
    const tones = size > 3.5 && !this.flat ? tonesOf(fill) : null;
    const line = lineWidth * this.lineScale;
    c.fillStyle = fill;
    c.fill(path);
    if (tones) {
      const [x, y] = this.localLight();
      const deep = clamp(size * 0.17, 0.8, 5.5) + line / 2;
      const thin = clamp(size * 0.07, 0.6, 2.2) + line / 2;
      c.save();
      c.clip(path);
      this.crescent(path, x * deep, y * deep, tones.shadow);
      this.crescent(path, -x * thin, -y * thin, this.rim || tones.light);
      c.restore();
    }
    c.lineWidth = line;
    c.strokeStyle = INK;
    c.stroke(path);
  }

  // Shades a whole disc at once, over whatever is painted on it (skin patterns, straps, hoods).
  shadeDisc(r) {
    const c = this.c;
    const [x, y] = this.localLight();
    const disc = new Path2D();
    disc.arc(0, 0, r, 0, TAU);
    c.save();
    c.clip(disc);
    c.globalCompositeOperation = 'multiply';
    this.crescent(disc, x * r * 0.34, y * r * 0.34, '#bd9fe6');
    c.globalCompositeOperation = 'source-over';
    this.crescent(disc, -x * r * 0.17, -y * r * 0.17, 'rgba(255, 243, 166, 0.5)');
    c.restore();
  }
}

for (const name of ['save', 'restore', 'rotate', 'translate', 'scale', 'fill', 'stroke', 'clip', 'fillRect', 'strokeRect', 'clearRect',
  'setLineDash', 'getTransform', 'setTransform', 'drawImage', 'fillText', 'strokeText', 'measureText', 'createLinearGradient', 'createRadialGradient']) {
  ToonContext.prototype[name] = function (...args) {
    return this.c[name](...args);
  };
}
for (const name of ['fillStyle', 'strokeStyle', 'lineWidth', 'lineCap', 'lineJoin', 'globalAlpha', 'globalCompositeOperation', 'lineDashOffset',
  'font', 'textAlign', 'textBaseline', 'canvas']) {
  Object.defineProperty(ToonContext.prototype, name, {
    get() { return this.c[name]; },
    set(v) { this.c[name] = v; },
  });
}

// ---- Light ----

const CharLight = { key: '', x: -0.7, y: -0.7, rim: CHAR_RIM.menu };

// Picks the light for a canvas: the map's sun in the match, a lamp up and to the left in menus.
function useCharLight(ctx) {
  const game = Gfx.game;
  let key = 'menu';
  let angle = Math.PI * 0.27;
  if (game && game.map && (ctx.canvas === game.canvas || ctx === CharWarm.ctx)) {
    key = game.map.themeId;
    angle = Gfx.theme(game).sun.angle;
    if (hasModifier(game, 'night')) key += ':night';
  }
  if (CharLight.key !== key) {
    CharLight.key = key;
    // The sun is on the opposite side to where shadows fall.
    CharLight.x = -Math.cos(angle);
    CharLight.y = -Math.sin(angle);
    CharLight.rim = key.endsWith(':night') ? CHAR_RIM.night : CHAR_RIM[key] || CHAR_RIM.menu;
  }
  return CharLight;
}

// One shared wrapper per use: `slot` keeps live drawing and baking apart.
const toonPool = { live: null, bake: null };

function toonOn(ctx, slot = 'live', lineScale = CHAR_FX.innerLine, rim = null) {
  if (ctx.isToon) return ctx;
  const t = toonPool[slot] || (toonPool[slot] = new ToonContext());
  const light = slot === 'live' ? useCharLight(ctx) : CharLight;
  t.c = ctx;
  t.lx = light.x;
  t.ly = light.y;
  t.lineScale = lineScale;
  t.rim = rim;
  t.flat = false;
  return t;
}

// ---- Baked layers ----

const CharLayers = { map: new Map(), pixels: 0, spent: 0, windowStart: 0, baked: 0, scratch: [] };

function layerScale(ctx, m = ctx.getTransform()) {
  const px = Math.hypot(m.a, m.b);
  for (const s of [1, 1.5, 2, 3, 4, 6]) if (px <= s * 1.08) return s;
  return 8;
}

function scratchCanvas(i, px) {
  let c = CharLayers.scratch[i];
  if (!c) c = CharLayers.scratch[i] = document.createElement('canvas');
  if (c.width !== px) c.width = c.height = px;
  const g = c.getContext('2d');
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalCompositeOperation = 'source-over';
  g.globalAlpha = 1;
  g.clearRect(0, 0, px, px);
  return [c, g];
}

// Draws `paint(toon)` centred on a square canvas.
function paintLayer(g, px, scale, paint) {
  g.save();
  g.setTransform(scale, 0, 0, scale, px / 2, px / 2);
  g.lineJoin = 'round';
  g.lineCap = 'round';
  paint(toonOn(g, 'bake'));
  g.restore();
}

// The figure's outline grown outward in ink, with a thin bright edge on the side facing the light.
function outlineLayer(g, shape, px, scale) {
  const [grown, gg] = scratchCanvas(2, px);
  const o = CHAR_FX.outline * scale;
  for (let i = 0; i < 12; i++) gg.drawImage(shape, Math.cos((i / 12) * TAU) * o, Math.sin((i / 12) * TAU) * o);
  gg.globalCompositeOperation = 'source-in';
  gg.fillStyle = INK;
  gg.fillRect(0, 0, px, px);
  const [edge, eg] = scratchCanvas(3, px);
  const w = CHAR_FX.rim * scale;
  eg.drawImage(grown, 0, 0);
  eg.globalCompositeOperation = 'destination-out';
  eg.drawImage(grown, -CharLight.x * w, -CharLight.y * w);
  eg.globalCompositeOperation = 'source-in';
  eg.fillStyle = CharLight.rim;
  eg.fillRect(0, 0, px, px);
  g.drawImage(grown, 0, 0);
  g.drawImage(edge, 0, 0);
}

// Draws a baked layer facing `aim`, for a body of radius r. `turn` is any extra turn already on the
// canvas (a dance, lying down), so the light stays where it is. `paint(toon, angle)` draws the layer;
// `mode` says what goes on the picture: 'plain', 'outline' (only the grown outline) or 'both'.
function drawLayer(ctx, key, r, aim, turn, scale, paint, mode = 'plain', n = CHAR_FX.angles) {
  const half = Math.ceil(r * CHAR_FX.half);
  const step = TAU / n;
  const facing = aim + turn;
  const want = ((Math.round(facing / step) % n) + n) % n;
  const base = `${CharLight.key}|${scale}|${r}|${mode}|${key}|`;
  const map = CharLayers.map;
  let index = want;
  let pic = map.get(base + want);
  if (!pic) {
    const now = performance.now();
    if (now - CharLayers.windowStart > 12) {
      CharLayers.windowStart = now;
      CharLayers.spent = 0;
    }
    if (CharLayers.spent > CHAR_FX.bakeBudget) {
      for (let d = 1; d <= n / 2 && !pic; d++) {
        for (const i of [(want + d) % n, (want - d + n) % n]) {
          pic = map.get(base + i);
          if (pic) {
            index = i;
            break;
          }
        }
      }
    }
    if (!pic) {
      const px = Math.ceil(half * 2 * scale);
      const angle = want * step;
      pic = document.createElement('canvas');
      pic.width = pic.height = px;
      const g = pic.getContext('2d');
      if (mode === 'plain') paintLayer(g, px, scale, t => paint(t, angle));
      else {
        const [shape, sg] = scratchCanvas(0, px);
        paintLayer(sg, px, scale, t => paint(t, angle));
        outlineLayer(g, shape, px, scale);
        if (mode === 'both') g.drawImage(shape, 0, 0);
      }
      map.set(base + want, pic);
      CharLayers.baked++;
      CharLayers.pixels += px * px;
      while (CharLayers.pixels > CHAR_FX.maxPixels && map.size > 1) {
        const [oldKey, old] = map.entries().next().value;
        map.delete(oldKey);
        CharLayers.pixels -= old.width * old.height;
      }
      CharLayers.spent += performance.now() - now;
    }
  } else {
    // Most recently used goes to the end, so the oldest is always first in line to be dropped.
    map.delete(base + want);
    map.set(base + want, pic);
  }
  const rest = angleDiff(index * step, facing) - turn;
  if (Math.abs(rest) < 0.001) {
    ctx.drawImage(pic, -half, -half, half * 2, half * 2);
    return;
  }
  ctx.rotate(rest);
  ctx.drawImage(pic, -half, -half, half * 2, half * 2);
  ctx.rotate(-rest);
}

// Bakes the lobby's pictures ahead of time, one character and direction a frame, so a fight breaking
// out doesn't have to. Starts in the air, where there is time to spare.
const CharWarm = {
  ctx: null, map: null, next: 0,

  step(game) {
    if (game.demo || game.state === 'loading' || !game.characters.length) return;
    if (this.map !== game.map) {
      this.map = game.map;
      this.next = 0;
    }
    // On the ground there are fights to draw, so whatever is left is done much more slowly.
    if (game.focus && game.focus.isGrounded() && game.frameCount % 5) return;
    const n = CHAR_FX.angles;
    if (this.next >= game.characters.length * n || CharLayers.pixels > CHAR_FX.maxPixels * 0.75) return;
    const ch = game.characters[this.next % game.characters.length];
    // Everyone gets one direction first, then the rest in an order that spreads them out.
    const turn = Math.floor(this.next / game.characters.length);
    this.next++;
    if (!ch.alive) return;
    if (!this.ctx) {
      const c = document.createElement('canvas');
      c.width = c.height = 1;
      this.ctx = c.getContext('2d');
    }
    // A stand-in with its own facing, so the real character's springs and pose are left alone.
    const twin = Object.create(ch);
    Object.assign(twin, { x: 0, y: 0, vx: 0, vy: 0, aim: ((turn * 5) % n) * (TAU / n), walkPhase: 0, recoil: 0, lean: 0, isPlayer: false });
    const zoom = game.canvas.width / game.width;
    this.ctx.setTransform(zoom, 0, 0, zoom, 0, 0);
    drawCharacterSafely(this.ctx, twin, game.time);
  },
};

// The light on a round body: hard-edged shadow and highlight, a small glint, and the bright rim.
function paintBodyLight(t, r) {
  const c = t.c;
  const lx = CharLight.x;
  const ly = CharLight.y;
  const inner = r - CHARACTER_MODEL.outline / 2;
  const disc = new Path2D();
  disc.arc(0, 0, inner, 0, TAU);
  c.save();
  c.clip(disc);
  t.crescent(disc, lx * r * 0.3, ly * r * 0.3, 'rgba(42, 10, 128, 0.33)');
  t.crescent(disc, -lx * r * 0.1, -ly * r * 0.1, 'rgba(255, 243, 166, 0.5)');
  c.restore();
  c.fillStyle = 'rgba(255, 255, 255, 0.85)';
  c.beginPath();
  c.ellipse(lx * r * 0.66, ly * r * 0.66, r * 0.13, r * 0.07, Math.atan2(ly, lx) + Math.PI / 2, 0, TAU);
  c.fill();
  const edge = new Path2D();
  edge.arc(0, 0, r + CHARACTER_MODEL.outline / 2 + CHAR_FX.outline, 0, TAU);
  c.save();
  c.clip(edge);
  t.crescent(edge, -lx * CHAR_FX.rim, -ly * CHAR_FX.rim, CharLight.rim);
  c.restore();
}

// One baked round thing (a hand) at x, y, always lit from the same side however the canvas is turned.
function drawBakedDisc(ctx, key, x, y, size, color) {
  const m = ctx.getTransform();
  const px = Math.sqrt(Math.abs(m.a * m.d - m.b * m.c));
  const scale = layerScale(ctx, m);
  ctx.save();
  ctx.setTransform(px, 0, 0, px, m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f);
  drawLayer(ctx, `${key}:${color}`, size, 0, 0, scale, t => {
    t.lineScale = 1;
    circlePath(t, 0, 0, size);
    fillStroke(t, color, 3);
  }, 'plain', 1);
  ctx.restore();
}

// A soft dark pool right under the feet, separate from the shadow the sun casts.
let contactPic = null;

function drawContactShadow(ctx, x, y, r, strength) {
  if (!contactPic) {
    contactPic = document.createElement('canvas');
    contactPic.width = contactPic.height = 64;
    const g = contactPic.getContext('2d');
    const grad = g.createRadialGradient(32, 32, 6, 32, 32, 32);
    grad.addColorStop(0, 'rgba(24, 16, 48, 0.85)');
    grad.addColorStop(0.55, 'rgba(24, 16, 48, 0.55)');
    grad.addColorStop(1, 'rgba(24, 16, 48, 0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
  }
  const before = ctx.globalAlpha;
  ctx.globalAlpha = before * strength;
  ctx.drawImage(contactPic, x - r * 1.22, y + r * 0.72 - r * 0.6, r * 2.44, r * 1.2);
  ctx.globalAlpha = before;
}

// ---- Movement ----

const charFxStates = new WeakMap();

const CharFx = {
  // Everyone still standing has won (set once a frame).
  victory: false,
  time: 0,

  of(ch) {
    return charFxStates.get(ch) || null;
  },

  beginFrame(game) {
    this.time = game.time;
    this.victory = false;
    if (game.demo || !game.characters.length) return;
    let first = null;
    for (const ch of game.characters) {
      if (!ch.alive) continue;
      if (first && !(isTeamMode(game) && sameTeam(first, ch))) return;
      if (!first) first = ch;
    }
    this.victory = !!first;
  },

  // Moves a character's springs along to `time`. Drawing the same moment twice changes nothing.
  update(ch, time) {
    let f = charFxStates.get(ch);
    if (!f || time < f.time - 0.001 || time - f.time > 1) {
      f = {
        time, sq: 0, sqv: 0, hx: 0, hy: 0, hvx: 0, hvy: 0, sway: 0, swayV: 0, stream: 0,
        aim: ch.aim, turn: 0, slow: Math.hypot(ch.vx, ch.vy), startAt: -9, squash: ch.squash, air: false,
        kills: ch.kills || 0, happyUntil: -9, swing: 0, swingEnd: -9, windUp: 0,
        blinkAt: time + rand(...CHARACTER_MODEL.blink), blinkEnd: -9,
        freezeUntil: -9, freezeWait: -9, held: null, ox: 0, oy: 0,
      };
      charFxStates.set(ch, f);
      return f;
    }
    const dt = Math.min(0.05, time - f.time);
    f.time = time;
    if (dt <= 0 || time < f.freezeUntil) return f;

    const speed = Math.hypot(ch.vx, ch.vy);
    // Knocks: landing, getting hit, setting off at a run, getting a kill.
    if (ch.squash > f.squash + 0.25) f.sqv += time - (ch.landedTime || -9) < 0.15 ? CHAR_FX.squashLand : CHAR_FX.squashHurt;
    f.squash = ch.squash;
    if (speed > 170 && f.slow < 70 && time - f.startAt > 0.6) {
      f.sqv += CHAR_FX.squashStart;
      f.startAt = time;
    }
    f.slow += (speed - f.slow) * Math.min(1, dt * 7);
    if ((ch.kills || 0) > f.kills) {
      f.happyUntil = time + CHAR_FX.killMood;
      f.sqv += CHAR_FX.squashKill;
    }
    f.kills = ch.kills || 0;

    // How fast the aim is turning.
    const turn = clamp(angleDiff(f.aim, ch.aim) / dt, -14, 14);
    f.aim = ch.aim;
    f.turn += (turn - f.turn) * Math.min(1, dt * 18);

    const ca = Math.cos(ch.aim);
    const sa = Math.sin(ch.aim);
    const top = CONFIG.moveSpeed;
    const side = (-ch.vx * sa + ch.vy * ca) / top;
    const ahead = (ch.vx * ca + ch.vy * sa) / top;
    const swayTo = clamp(-side * 0.42 - f.turn * 0.07, -CHAR_FX.sway.max, CHAR_FX.sway.max);
    const reach = CHAR_FX.hat.reach;
    const hatX = clamp(-ch.vx / top, -1.3, 1.3) * reach;
    const hatY = clamp(-ch.vy / top, -1.3, 1.3) * reach;
    f.stream += (clamp(ahead, -0.6, 1) - f.stream) * Math.min(1, dt * 6);
    // Two half steps keep the springs steady at low frame rates.
    const h = dt / 2;
    for (let i = 0; i < 2; i++) {
      f.sqv += (-CHAR_FX.squash.k * f.sq - CHAR_FX.squash.d * f.sqv) * h;
      f.sq += f.sqv * h;
      f.hvx += (CHAR_FX.hat.k * (hatX - f.hx) - CHAR_FX.hat.d * f.hvx) * h;
      f.hvy += (CHAR_FX.hat.k * (hatY - f.hy) - CHAR_FX.hat.d * f.hvy) * h;
      f.hx += f.hvx * h;
      f.hy += f.hvy * h;
      f.swayV += (CHAR_FX.sway.k * (swayTo - f.sway) - CHAR_FX.sway.d * f.swayV) * h;
      f.sway += f.swayV * h;
    }
    f.sq = clamp(f.sq, -CHAR_FX.squash.max, CHAR_FX.squash.max);

    // The swing runs on its own clock, so it stays smooth online (where the timer arrives in steps).
    const before = f.swing;
    f.swing = Math.max(0, f.swing - dt);
    if (ch.swingTime > f.swing + 0.09) f.swing = ch.swingTime;
    if (before > 0 && f.swing <= 0) f.swingEnd = time;
    f.windUp = ch.aimingThrow ? Math.min(1, f.windUp + dt / 0.28) : 0;

    if (time >= f.blinkAt) {
      f.blinkEnd = time + 0.13;
      // Now and then a quick double blink.
      f.blinkAt = time + (Math.random() < 0.18 ? 0.26 : rand(...CHARACTER_MODEL.blink));
    }
    const back = Math.exp(-dt / (CHAR_FX.catchUp / 3));
    f.ox *= back;
    f.oy *= back;
    return f;
  },

  // Holds both sides of a big hit still for a few frames.
  hitStop(target, attacker) {
    for (const ch of [target, attacker]) {
      const f = ch && charFxStates.get(ch);
      if (!f || f.time < f.freezeWait) continue;
      f.freezeUntil = f.time + CHAR_FX.freeze;
      f.freezeWait = f.time + CHAR_FX.freezeWait;
      f.held = { x: ch.x + f.ox, y: ch.y + f.oy, aim: ch.aim, walkPhase: ch.walkPhase, recoil: ch.recoil };
    }
  },

  // What the face should show.
  mood(ch, time, flinch) {
    if (ch.mood) return ch.mood;
    if (ch.downed) return 'knocked';
    if (flinch > 0.3) return 'hurt';
    const game = Gfx.game;
    if (this.victory && game && ch.alive && game.characters.includes(ch)) return 'victory';
    const f = charFxStates.get(ch);
    if (f && time < f.happyUntil) return 'kill';
    if (ch.healing) return 'healing';
    if (ch.health < 35 && ch.alive) return 'low';
    return 'calm';
  },
};

// The strongest nearby lamp (lava, an explosion, a muzzle flash) as a coloured edge on that side.
function drawLightRim(ctx, ch, r) {
  let best = null;
  let bestK = 0.12;
  for (const l of Gfx.lights) {
    const dx = l.x - ch.x;
    const dy = l.y - ch.y;
    const d = Math.hypot(dx, dy);
    if (d >= l.r || d < 12) continue;
    const k = l.power * (1 - d / l.r);
    if (k > bestK) {
      bestK = k;
      best = l;
    }
  }
  if (!best) return;
  const a = Math.atan2(best.y - ch.y, best.x - ch.x);
  const before = ctx.globalAlpha;
  ctx.strokeStyle = best.color;
  ctx.lineCap = 'round';
  ctx.globalAlpha = before * Math.min(0.95, 0.3 + bestK * 1.3);
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.arc(0, 0, r + 2, a - 1.05, a + 1.05);
  ctx.stroke();
  ctx.globalAlpha *= 0.4;
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.arc(0, 0, r - 3, a - 0.8, a + 0.8);
  ctx.stroke();
  ctx.globalAlpha = before;
}
