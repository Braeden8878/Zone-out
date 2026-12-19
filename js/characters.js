// Playable characters (CHARACTERS in config.js): trait lookups used across the game, how bots pick
// one, and each character's outfit and gear, drawn in layers by characterModels.js so every
// cosmetic (hats, backpacks, gliders, melee skins, skins) still layers on top correctly.

// ---- Traits ----

function characterInfo(ch) {
  return (ch && CHARACTERS[ch.character]) || null;
}

// One trait multiplier for a character (1 when it has none, or no character at all).
function trait(ch, key) {
  const info = characterInfo(ch);
  const v = info && info.traits[key];
  return typeof v === 'number' && Number.isFinite(v) ? v : 1;
}

function maxHealthOf(ch) {
  return Math.round(CONFIG.maxHealth * trait(ch, 'maxHealth'));
}

function maxShieldOf(ch) {
  return Math.round(CONFIG.maxShield * trait(ch, 'maxShield'));
}

// A heal's cap scales with how much health or shield the character can hold
// (a Medkit fills a Scout to 90, a Shield Potion fills a Tank to 120).
function healCapOf(ch, info) {
  return Math.round(info.cap * trait(ch, info.stat === 'health' ? 'maxHealth' : 'maxShield'));
}

// Engineers open an Ultimate Supply Drop faster.
function openTimeOf(ch) {
  return ULTIMATE_DROP.openTime * trait(ch, 'openTime');
}

function weaponGroup(weaponId) {
  const id = publicWeaponId(weaponId);
  if (CHARACTER_GROUPS.precision.includes(id)) return 'precision';
  if (CHARACTER_GROUPS.close.includes(id)) return 'close';
  return null;
}

function spreadTrait(ch, weaponId) {
  const group = weaponGroup(weaponId);
  if (group === 'precision') return trait(ch, 'precisionSpread');
  if (group === 'close') return trait(ch, 'closeSpread');
  return 1;
}

function reloadTrait(ch, weaponId) {
  const shotgun = CHARACTER_GROUPS.shotgun.includes(publicWeaponId(weaponId));
  return trait(ch, 'reload') * (shotgun ? trait(ch, 'shotgunReload') : 1);
}

function cleanCharacterId(id) {
  return typeof id === 'string' && Object.prototype.hasOwnProperty.call(CHARACTERS, id) ? id : DEFAULT_CHARACTER;
}

// Gives a character its playable character and starts it at that character's full health.
function setCharacter(ch, id) {
  ch.character = cleanCharacterId(id);
  ch.health = maxHealthOf(ch);
  ch.shield = Math.min(ch.shield, maxShieldOf(ch));
}

// Bots pick a character that fits their personality.
function botCharacter(botType) {
  const weights = BOT_CHARACTERS[botType];
  if (!weights) return pick(CHARACTER_ORDER);
  const ids = Object.keys(weights);
  return ids[weightedIndex(ids.map(id => weights[id]))];
}

// A short summary of every trait value, for logs and tests.
function characterTraitLog(ch) {
  const out = { character: ch.character, maxHealth: maxHealthOf(ch), maxShield: maxShieldOf(ch) };
  for (const key of ['speed', 'healTime', 'reviveTime', 'damage', 'melee', 'reload', 'shotgunReload', 'range', 'openTime', 'reach', 'chestSight', 'precisionSpread', 'closeSpread', 'precisionView']) {
    out[key] = trait(ch, key);
  }
  return out;
}

// ---- Looks ----

// Glove and boot colours, and the default headwear's colour, for each character.
const CHARACTER_LOOKS = {
  scout: { gloves: null, boots: '#2ec4b6', hair: '#6b3e26' },
  tank: { gloves: '#3d4a5c', boots: '#2f3a4a', steel: '#8796ad' },
  medic: { gloves: '#8fd3ff', boots: '#e9eef5' },
  engineer: { gloves: '#f4a259', boots: '#7a4a24', belt: '#8a5a2b' },
  marksman: { gloves: '#3f5a36', boots: '#4a3b2a', hood: '#4f7a3a' },
  brawler: { gloves: '#f5f1e6', boots: '#3a2c2c', hair: '#e85d04' },
};

function gloveColor(ch) {
  const look = CHARACTER_LOOKS[ch.character];
  return (look && look.gloves) || ch.color;
}

function bootColor(ch) {
  const look = CHARACTER_LOOKS[ch.character];
  return (look && look.boots) || shade(ch.color, -0.3);
}

// Draws one layer of a character's gear, in the body's own frame (centre at 0,0, unrotated).
//   back:   behind everything (scarf tails, cape), under any cosmetic backpack
//   outfit: on the body (collar, straps, belt)
//   head:   the default headwear, only when no cosmetic hat is worn; drawn before the face
//   face:   on top of the face (goggles strap, scope eyepiece, plaster)
//   side:   at the shoulders and hips (armour plates, med bag, wrench)
function drawCharacterGear(ctx, ch, layer, time, moving) {
  const draw = CHARACTER_GEAR[ch.character];
  if (!draw || !draw[layer]) return;
  ctx.save();
  ctx.rotate(ch.aim);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  draw[layer](ctx, ch.radius, ch, time, moving);
  ctx.restore();
}

// A thick inked band around the back half of the body (collars, belts, coats).
function gearBand(ctx, r, color, width, spread = 1.25, radius = 0.86) {
  ctx.strokeStyle = INK;
  ctx.lineWidth = width + 4;
  ctx.beginPath();
  ctx.arc(0, 0, r * radius, Math.PI - spread, Math.PI + spread);
  ctx.stroke();
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke();
}

// A dome over the back of the head (helmets, hard hats, caps).
function gearDome(ctx, r, color, cx, radius) {
  circlePath(ctx, cx, 0, radius);
  fillStroke(ctx, color, 3);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.35)';
  ctx.beginPath();
  ctx.ellipse(cx - radius * 0.25, -radius * 0.4, radius * 0.45, radius * 0.22, -0.3, 0, TAU);
  ctx.fill();
}

function redCross(ctx, x, y, s) {
  ctx.fillStyle = '#e63946';
  ctx.fillRect(x - s * 0.3, y - s, s * 0.6, s * 2);
  ctx.fillRect(x - s, y - s * 0.3, s * 2, s * 0.6);
}

// Flowing tails (scarf ends, cape) sway with time and stream out more while moving.
function swayOf(ch, time, moving, speed = 6) {
  return Math.sin(time * speed + (ch.blinkSeed || 0) * 10) * (moving ? 0.28 : 0.12);
}

const CHARACTER_GEAR = {
  // Scout: a long scarf whose two tails stream behind, goggles pushed up, a spiky tuft of hair.
  scout: {
    back(ctx, r, ch, time, moving) {
      const color = CHARACTERS.scout.color;
      const len = moving ? 1.25 : 0.95;
      for (const [side, phase] of [[-1, 0], [1, 1.7]]) {
        const sway = Math.sin(time * 7 + phase + (ch.blinkSeed || 0) * 10) * (moving ? 0.35 : 0.15);
        ctx.beginPath();
        ctx.moveTo(-r * 0.7, side * r * 0.18);
        ctx.quadraticCurveTo(-r * (0.95 + len * 0.4), side * r * (0.3 + sway), -r * (0.85 + len), side * r * (0.32 + sway * 1.8));
        ctx.lineTo(-r * (0.78 + len), side * r * (0.06 + sway * 1.8));
        ctx.quadraticCurveTo(-r * (0.9 + len * 0.3), side * r * (0.08 + sway), -r * 0.7, -side * r * 0.02);
        ctx.closePath();
        fillStroke(ctx, side < 0 ? color : shade(color, -0.15), 2.5);
      }
    },
    outfit(ctx, r) {
      gearBand(ctx, r, CHARACTERS.scout.color, 7, 1.35, 0.84);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.84, Math.PI - 1.1, Math.PI - 0.4);
      ctx.stroke();
    },
    head(ctx, r) {
      const hair = CHARACTER_LOOKS.scout.hair;
      ctx.beginPath();
      ctx.moveTo(-r * 0.35, -r * 0.42);
      for (let i = 0; i <= 4; i++) {
        const y = -r * 0.42 + (i / 4) * r * 0.84;
        ctx.lineTo(-r * (i % 2 ? 0.98 : 0.62), y + (i % 2 ? 0 : 0));
        if (i < 4) ctx.lineTo(-r * 1.08, y + r * 0.105);
      }
      ctx.lineTo(-r * 0.35, r * 0.42);
      ctx.closePath();
      fillStroke(ctx, hair, 2.5);
    },
    face(ctx, r) {
      // Ski goggles pushed up on the forehead: a strap round the head and one wide orange lens,
      // well behind the eyes so they never read as a second pair.
      ctx.strokeStyle = INK;
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(-r * 0.32, -r * 0.95);
      ctx.lineTo(-r * 0.32, r * 0.95);
      ctx.stroke();
      ctx.strokeStyle = '#2b2f36';
      ctx.lineWidth = 2.5;
      ctx.stroke();
      roundRectPath(ctx, -r * 0.46, -r * 0.56, r * 0.28, r * 1.12, r * 0.13);
      fillStroke(ctx, '#ff9f1c', 2.5);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.6)';
      ctx.fillRect(-r * 0.4, -r * 0.44, r * 0.06, r * 0.5);
    },
  },

  // Tank: a steel helmet with a centre ridge, heavy shoulder plates and a back plate.
  tank: {
    outfit(ctx, r) {
      ctx.save();
      circlePath(ctx, 0, 0, r - 2);
      ctx.clip();
      ctx.fillStyle = CHARACTERS.tank.color;
      ctx.beginPath();
      ctx.moveTo(-r, -r * 0.7);
      ctx.lineTo(-r * 0.45, -r * 0.55);
      ctx.lineTo(-r * 0.45, r * 0.55);
      ctx.lineTo(-r, r * 0.7);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.5;
      ctx.stroke();
      ctx.restore();
    },
    head(ctx, r) {
      const steel = CHARACTER_LOOKS.tank.steel;
      gearDome(ctx, r, steel, -r * 0.2, r * 0.72);
      ctx.strokeStyle = shade(steel, -0.3);
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(-r * 0.85, 0);
      ctx.lineTo(r * 0.4, 0);
      ctx.stroke();
      // The brim over the brow.
      ctx.strokeStyle = INK;
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.arc(-r * 0.2, 0, r * 0.72, -0.9, 0.9);
      ctx.stroke();
      ctx.strokeStyle = shade(steel, -0.15);
      ctx.lineWidth = 3.5;
      ctx.stroke();
    },
    side(ctx, r) {
      const steel = CHARACTER_LOOKS.tank.steel;
      for (const s of [-1, 1]) {
        roundRectPath(ctx, -r * 0.42, s * r * 0.98 - r * 0.24, r * 0.74, r * 0.48, r * 0.2);
        fillStroke(ctx, steel, 3);
        ctx.fillStyle = shade(steel, -0.25);
        ctx.fillRect(-r * 0.34, s * r * 0.98 - r * 0.03 - (s > 0 ? 0 : 0), r * 0.58, r * 0.08);
        ctx.fillStyle = '#e6ebf2';
        for (const x of [-0.28, 0.2]) {
          circlePath(ctx, r * x, s * r * 0.98 + s * r * 0.12, 1.6);
          ctx.fill();
        }
      }
    },
  },

  // Medic: a white cap with a red cross, a white coat collar, gloves and a med bag at the hip.
  medic: {
    outfit(ctx, r) {
      gearBand(ctx, r, '#ffffff', 7, 1.3, 0.84);
      ctx.strokeStyle = INK;
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(-r * 0.75, -r * 0.45);
      ctx.lineTo(r * 0.15, r * 0.82);
      ctx.stroke();
      ctx.strokeStyle = '#ff5d73';
      ctx.lineWidth = 3;
      ctx.stroke();
    },
    head(ctx, r) {
      gearDome(ctx, r, '#ffffff', -r * 0.42, r * 0.46);
      redCross(ctx, -r * 0.45, 0, r * 0.2);
    },
    side(ctx, r) {
      roundRectPath(ctx, -r * 0.1, r * 0.78, r * 0.62, r * 0.46, 5);
      fillStroke(ctx, '#ffffff', 3);
      redCross(ctx, r * 0.21, r * 1.01, r * 0.13);
    },
  },

  // Engineer: a yellow hard hat with a lamp, a tool belt and a big wrench at the hip.
  engineer: {
    outfit(ctx, r) {
      gearBand(ctx, r, CHARACTER_LOOKS.engineer.belt, 6, 1.5, 0.8);
      ctx.fillStyle = '#d9d9d9';
      for (const a of [Math.PI - 1, Math.PI + 1]) {
        roundRectPath(ctx, Math.cos(a) * r * 0.8 - 3, Math.sin(a) * r * 0.8 - 3, 6, 6, 1.5);
        fillStroke(ctx, '#d9d9d9', 1.5);
      }
    },
    head(ctx, r) {
      const color = CHARACTERS.engineer.color;
      // The brim sticks out wider than the dome: the hard hat's tell-tale silhouette.
      ctx.beginPath();
      ctx.ellipse(-r * 0.3, 0, r * 0.72, r * 0.84, 0, 0, TAU);
      fillStroke(ctx, shade(color, -0.18), 3);
      gearDome(ctx, r, color, -r * 0.36, r * 0.5);
      ctx.strokeStyle = shade(color, -0.35);
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(-r * 0.82, 0);
      ctx.lineTo(r * 0.08, 0);
      ctx.stroke();
      // Head lamp on the front of the brim.
      circlePath(ctx, r * 0.36, 0, r * 0.12);
      fillStroke(ctx, '#fff3b0', 2);
    },
    side(ctx, r) {
      ctx.save();
      ctx.translate(-r * 0.25, -r * 0.95);
      ctx.rotate(-0.5);
      roundRectPath(ctx, -r * 0.08, -r * 0.1, r * 0.62, r * 0.2, 3);
      fillStroke(ctx, '#aeb6c2', 2.5);
      ctx.beginPath();
      ctx.arc(r * 0.6, 0, r * 0.2, 0.7, TAU - 0.7);
      ctx.closePath();
      fillStroke(ctx, '#aeb6c2', 2.5);
      ctx.restore();
    },
  },

  // Marksman: a pointed hood, a short cape that sways behind and a scope eyepiece.
  marksman: {
    back(ctx, r, ch, time, moving) {
      const hood = CHARACTER_LOOKS.marksman.hood;
      const sway = swayOf(ch, time, moving, 4);
      ctx.beginPath();
      ctx.moveTo(-r * 0.2, -r * 0.92);
      ctx.quadraticCurveTo(-r * 1.05, -r * (1.05 - sway), -r * (1.45 + Math.abs(sway) * 0.3), -r * (0.35 - sway));
      ctx.lineTo(-r * 1.3, r * (0.15 + sway));
      ctx.lineTo(-r * (1.45 + Math.abs(sway) * 0.3), r * (0.6 + sway));
      ctx.quadraticCurveTo(-r * 1.05, r * (1.05 + sway), -r * 0.2, r * 0.92);
      ctx.closePath();
      fillStroke(ctx, shade(hood, -0.12), 3);
      // A few leaf scraps on the cape.
      ctx.fillStyle = shade(hood, 0.2);
      for (const [x, y] of [[-1.1, -0.5], [-1.2, 0.35], [-0.95, 0.75]]) {
        ctx.beginPath();
        ctx.ellipse(r * x, r * (y + sway), r * 0.14, r * 0.07, 0.6, 0, TAU);
        ctx.fill();
      }
    },
    head(ctx, r) {
      const hood = CHARACTER_LOOKS.marksman.hood;
      ctx.save();
      circlePath(ctx, 0, 0, r - 1);
      ctx.clip();
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, TAU);
      ctx.ellipse(r * 0.38, 0, r * 0.58, r * 0.7, 0, 0, TAU, true);
      ctx.fillStyle = hood;
      ctx.fill('evenodd');
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.ellipse(r * 0.38, 0, r * 0.58, r * 0.7, 0, 0, TAU);
      ctx.stroke();
      ctx.restore();
      // The hood's point at the back.
      ctx.beginPath();
      ctx.moveTo(-r * 0.78, -r * 0.42);
      ctx.lineTo(-r * 1.28, 0);
      ctx.lineTo(-r * 0.78, r * 0.42);
      ctx.closePath();
      fillStroke(ctx, hood, 3);
    },
    face(ctx, r) {
      // Scope eyepiece over one eye, strapped round the head.
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(r * 0.3, r * 0.32);
      ctx.lineTo(-r * 0.5, r * 0.75);
      ctx.stroke();
      circlePath(ctx, r * 0.3, r * 0.32, 8);
      ctx.lineWidth = 4;
      ctx.strokeStyle = '#2b2f36';
      ctx.stroke();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = '#ff5a5f';
      circlePath(ctx, r * 0.3, r * 0.32, 5.8);
      ctx.stroke();
    },
  },

  // Brawler: an orange mohawk, a tank-top strap, white hand wraps and a plaster on the cheek.
  brawler: {
    outfit(ctx, r) {
      ctx.save();
      circlePath(ctx, 0, 0, r - 2);
      ctx.clip();
      ctx.strokeStyle = INK;
      ctx.lineWidth = 7;
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(r * 0.5, s * r * 0.9);
        ctx.quadraticCurveTo(-r * 0.1, s * r * 0.55, -r * 0.9, s * r * 0.55);
        ctx.stroke();
      }
      ctx.strokeStyle = '#2b2b33';
      ctx.lineWidth = 4;
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(r * 0.5, s * r * 0.9);
        ctx.quadraticCurveTo(-r * 0.1, s * r * 0.55, -r * 0.9, s * r * 0.55);
        ctx.stroke();
      }
      ctx.restore();
    },
    head(ctx, r) {
      // A tapered crest down the middle of the head, flaring into three spikes at the back.
      const hair = CHARACTER_LOOKS.brawler.hair;
      ctx.beginPath();
      ctx.moveTo(r * 0.22, 0);
      ctx.quadraticCurveTo(r * 0.05, -r * 0.14, -r * 0.55, -r * 0.24);
      ctx.lineTo(-r * 0.7, -r * 0.34);
      ctx.lineTo(-r * 0.8, -r * 0.22);
      ctx.lineTo(-r * 1.22, -r * 0.24);
      ctx.lineTo(-r * 0.98, -r * 0.06);
      ctx.lineTo(-r * 1.3, 0);
      ctx.lineTo(-r * 0.98, r * 0.06);
      ctx.lineTo(-r * 1.22, r * 0.24);
      ctx.lineTo(-r * 0.8, r * 0.22);
      ctx.lineTo(-r * 0.7, r * 0.34);
      ctx.lineTo(-r * 0.55, r * 0.24);
      ctx.quadraticCurveTo(r * 0.05, r * 0.14, r * 0.22, 0);
      ctx.closePath();
      fillStroke(ctx, hair, 2.5);
      ctx.strokeStyle = shade(hair, -0.25);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(r * 0.05, 0);
      ctx.lineTo(-r * 0.9, 0);
      ctx.stroke();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.4)';
      ctx.beginPath();
      ctx.ellipse(-r * 0.3, -r * 0.1, r * 0.3, r * 0.05, -0.1, 0, TAU);
      ctx.fill();
    },
    face(ctx, r) {
      ctx.save();
      ctx.translate(r * 0.55, -r * 0.55);
      ctx.rotate(0.6);
      roundRectPath(ctx, -r * 0.16, -r * 0.07, r * 0.32, r * 0.14, 2);
      fillStroke(ctx, '#f3c98b', 1.8);
      ctx.restore();
    },
  },
};

// Brawler hand wraps get stripes; everyone's hands use their glove colour.
function drawGloveDetail(ctx, ch, x, y, size) {
  if (ch.character !== 'brawler') return;
  ctx.strokeStyle = 'rgba(31, 29, 43, 0.35)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(x - size * 0.7, y - size * 0.2);
  ctx.lineTo(x + size * 0.7, y - size * 0.2);
  ctx.moveTo(x - size * 0.7, y + size * 0.25);
  ctx.lineTo(x + size * 0.7, y + size * 0.25);
  ctx.stroke();
}

// A small portrait of a character (lobby cards, shop, team HUD): body in a neutral colour plus
// all its gear, facing right.
function drawCharacterPortrait(ctx, id, size, color = '#ffd8a8', time = 0) {
  const r = 22;
  const s = size / (r * 3.2);
  const fake = {
    character: id, radius: r, aim: 0, color, pattern: null, blinkSeed: 0.3, health: 100, alive: true,
    lastHurt: -9, botType: null,
  };
  ctx.save();
  ctx.scale(s, s);
  ctx.translate(r * 0.25, 0);
  drawCharacterGear(ctx, fake, 'back', time, false);
  drawCharacterBody(ctx, r, color, null, time);
  drawCharacterGear(ctx, fake, 'outfit', time, false);
  drawCharacterGear(ctx, fake, 'head', time, false);
  drawCharacterFace(ctx, fake, time, 0);
  drawCharacterGear(ctx, fake, 'face', time, false);
  drawCharacterGear(ctx, fake, 'side', time, false);
  ctx.restore();
}
