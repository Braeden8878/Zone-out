// Playable characters (CHARACTERS in config.js): trait lookups used across the game, how bots pick
// one, and each character's outfit and gear, drawn in layers by characterModels.js so every
// cosmetic (hats, backpacks, gliders, melee skins, skins) still layers on top correctly.

// ---- Traits ----

function characterInfo(ch) {
  return (ch && CHARACTERS[ch.character]) || null;
}

// One trait multiplier for a character (1 when it has none, no character at all, or the match
// has Fair Traits on: then every character keeps its look but plays the same).
function trait(ch, key) {
  if (!ch || ch.traitsOff) return 1;
  const info = characterInfo(ch);
  const v = info && info.traits[key];
  return typeof v === 'number' && Number.isFinite(v) ? v : 1;
}

// A premium character's ability (also off with Fair Traits).
function hasAbility(ch, id) {
  const info = characterInfo(ch);
  return !!info && info.ability === id && !ch.traitsOff;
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

// A Commander's boost (set every tick by updateAbilities) speeds up reloads near them.
function reloadTrait(ch, weaponId) {
  const shotgun = CHARACTER_GROUPS.shotgun.includes(publicWeaponId(weaponId));
  const boost = ch && ch.commandBoost ? CHARACTER_ABILITIES.commander.reload : 1;
  return trait(ch, 'reload') * (shotgun ? trait(ch, 'shotgunReload') : 1) * boost;
}

// How long a revive takes for this reviver (Medic trait, Commander boost).
function reviveTimeOf(reviver) {
  const boost = reviver && reviver.commandBoost ? CHARACTER_ABILITIES.commander.reviveTime : 1;
  return SQUADS.reviveTime * trait(reviver, 'reviveTime') * boost;
}

// How many of a throwable fit (the Demolitionist carries extra).
function throwableCap(ch, throwId) {
  const extra = hasAbility(ch, 'demolitionist') ? CHARACTER_ABILITIES.demolitionist.extraThrowables : 0;
  return THROWABLES[throwId].stackMax + extra;
}

function cleanCharacterId(id) {
  return typeof id === 'string' && Object.prototype.hasOwnProperty.call(CHARACTERS, id) ? id : DEFAULT_CHARACTER;
}

// Gives a character its playable character and starts it at that character's full health.
// `fair` (Fair Traits) keeps the look but turns every trait and ability off.
function setCharacter(ch, id, fair = false) {
  ch.character = cleanCharacterId(id);
  ch.traitsOff = !!fair;
  ch.health = maxHealthOf(ch);
  ch.shield = Math.min(ch.shield, maxShieldOf(ch));
  if (ch.inventory) ch.inventory.throwCap = hasAbility(ch, 'demolitionist') ? CHARACTER_ABILITIES.demolitionist.extraThrowables : 0;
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
  const info = characterInfo(ch);
  const out = { character: ch.character, fair: !!ch.traitsOff, ability: info && info.ability && !ch.traitsOff ? info.ability : null,
    maxHealth: maxHealthOf(ch), maxShield: maxShieldOf(ch) };
  for (const key of ['speed', 'healTime', 'reviveTime', 'damage', 'melee', 'reload', 'shotgunReload', 'range', 'openTime', 'reach',
    'chestSight', 'precisionSpread', 'closeSpread', 'precisionView', 'blastDamage', 'blastRadius', 'stepHearing', 'pingTime']) {
    out[key] = trait(ch, key);
  }
  if (ch.inventory && ch.inventory.throwCap) out.extraThrowables = ch.inventory.throwCap;
  return out;
}

// ---- Abilities (run every tick, in single player and on the server) ----

// Ability events, for tests and the dev log: { time, name, ability, what }.
function abilityEvent(world, ch, what) {
  if (!world.abilityLog) world.abilityLog = [];
  world.abilityLog.push({ time: Math.round(world.time * 10) / 10, name: ch.name, ability: ch.character, what });
  if (world.abilityLog.length > 200) world.abilityLog.shift();
}

// Private bookkeeping per character (not sent over the network).
function abilityState(ch) {
  return ch.ability || (ch.ability = { still: 0, x: ch.x, y: ch.y, outside: 0, inside: 99, regen: false, faded: false });
}

function updateAbilities(world, dt) {
  if (world.demo) return;
  const commanders = world.characters.filter(c => c.alive && !c.downed && c.isGrounded() && hasAbility(c, 'commander'));
  for (const ch of world.characters) {
    if (!ch.alive) continue;
    const st = abilityState(ch);
    const grounded = ch.isGrounded();

    // Commander: you and teammates in range get the boost.
    let boost = false;
    if (grounded && !ch.downed) {
      const range = CHARACTER_ABILITIES.commander.range;
      boost = commanders.some(c => (c === ch || (ch.team !== undefined && sameTeam(c, ch))) && distSq(c.x, c.y, ch.x, ch.y) < range * range);
    }
    if (boost !== !!ch.commandBoost) {
      ch.commandBoost = boost;
      if (boost && ch.character !== 'commander') abilityEvent(world, ch, 'commander boost on');
    }

    // Ghost: fade after standing still; anything active brings you back at once.
    if (hasAbility(ch, 'ghost')) {
      const g = CHARACTER_ABILITIES.ghost;
      const moved = Math.hypot(ch.x - st.x, ch.y - st.y) > g.stillSpeed * dt + 0.5;
      const busy = !grounded || ch.downed || moved || ch.healing || ch.reloadTimer > 0
        || world.time - (ch.lastFire || -9) < 0.3 || world.time - (ch.lastHurt || -9) < 0.3;
      st.still = busy ? 0 : st.still + dt;
      const target = st.still >= g.delay ? 1 : 0;
      // The exact fade stays private; the shared copy is rounded so it isn't resent every tick.
      st.fade = target ? Math.min(1, (st.fade || 0) + dt / g.fade) : 0;
      ch.ghostFade = Math.round(st.fade * 10) / 10;
      if (ch.ghostFade >= 1 && !st.faded) abilityEvent(world, ch, 'faded');
      if (ch.ghostFade === 0 && st.faded) abilityEvent(world, ch, 'visible again');
      st.faded = ch.ghostFade >= 1;
    } else if (ch.ghostFade) {
      ch.ghostFade = 0;
    }
    st.x = ch.x;
    st.y = ch.y;

    // Survivor: health comes back out of combat.
    if (hasAbility(ch, 'survivor')) {
      const s = CHARACTER_ABILITIES.survivor;
      const calm = world.time - Math.max(ch.lastCombat || -99, ch.lastHurt || -99) >= s.delay;
      const regen = grounded && !ch.downed && calm && ch.health < maxHealthOf(ch);
      if (regen) ch.health = Math.min(maxHealthOf(ch), ch.health + s.perSecond * dt);
      if (regen !== st.regen) abilityEvent(world, ch, regen ? 'regenerating' : 'regen stopped');
      st.regen = regen;
      ch.regenerating = regen;
    }

    // Jumper: a few seconds of storm grace each time you leave the zone.
    if (hasAbility(ch, 'jumper') && grounded && world.zone) {
      const j = CHARACTER_ABILITIES.jumper;
      if (world.zone.isInside(ch.x, ch.y)) {
        st.inside += dt;
        if (st.inside >= j.recharge) st.outside = 0;
      } else {
        if (st.outside === 0) abilityEvent(world, ch, 'storm grace started');
        st.inside = 0;
        st.outside += dt;
        if (st.outside >= j.grace && st.outside - dt < j.grace) abilityEvent(world, ch, 'storm grace ran out');
      }
      const left = Math.max(0, Math.ceil(j.grace - st.outside));
      ch.stormGrace = world.zone.isInside(ch.x, ch.y) ? 0 : left;
    }
  }
}

// True while a Jumper's storm grace protects them.
function stormGraceActive(ch) {
  if (!hasAbility(ch, 'jumper')) return false;
  const st = abilityState(ch);
  return st.outside < CHARACTER_ABILITIES.jumper.grace;
}

// How see-through a Ghost is drawn for whoever is watching (1 = solid).
function ghostAlpha(world, ch) {
  const f = ch.ghostFade || 0;
  if (!f) return 1;
  const g = CHARACTER_ABILITIES.ghost;
  const mine = ch === world.focus || (world.focus && sameTeam(ch, world.focus));
  return 1 - f * (1 - (mine ? g.selfAlpha : g.enemyAlpha));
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
  ghost: { gloves: '#3d3358', boots: '#2b2540', hood: '#40355e', mask: '#eef0f7' },
  trapper: { gloves: '#7a5230', boots: '#5a3d22', fur: '#e8d5b5', hat: '#7a5230', rope: '#c9a66b' },
  demolitionist: { gloves: '#2f2f35', boots: '#3a2a20', muffs: '#e63946' },
  survivor: { gloves: '#d9c7a0', boots: '#4a3b2a', hair: '#3b2a20', roll: '#6b8f4e' },
  jumper: { gloves: '#8b5a2b', boots: '#1f6f99', leather: '#8b5a2b', wing: '#3fc1ff' },
  commander: { gloves: '#ffffff', boots: '#1b1f3a', cap: '#24346e', gold: '#ffd166', cape: '#c1121f' },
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
  if (ctx.isToon) return;
  ctx.fillStyle = 'rgba(255, 255, 255, 0.35)';
  ctx.beginPath();
  ctx.ellipse(cx - radius * 0.25, -radius * 0.4, radius * 0.45, radius * 0.22, -0.3, 0, TAU);
  ctx.fill();
}

// Cel shading for a hood pulled over the round head: everything but the face opening.
function shadeHood(ctx, r, x, rx, ry) {
  if (!ctx.isToon) return;
  ctx.save();
  ctx.beginPath();
  ctx.arc(0, 0, r - 1, 0, TAU);
  ctx.ellipse(r * x, 0, r * rx + 1.5, r * ry + 1.5, 0, 0, TAU, true);
  ctx.clip('evenodd');
  ctx.shadeDisc(r);
  ctx.restore();
}

function redCross(ctx, x, y, s) {
  ctx.fillStyle = '#e63946';
  ctx.fillRect(x - s * 0.3, y - s, s * 0.6, s * 2);
  ctx.fillRect(x - s, y - s * 0.3, s * 2, s * 0.6);
}

// Flowing tails (scarf ends, cape) drift with time and swing on a spring behind every move and turn.
function swayOf(ch, time, moving, speed = 6) {
  const fx = CharFx.of(ch);
  return Math.sin(time * speed + (ch.blinkSeed || 0) * 10) * (moving ? 0.1 : 0.06) + (fx ? fx.sway : 0);
}

// How far tails and capes stream out: longer when running ahead, bunched up when backing away.
function streamOf(ch) {
  const fx = CharFx.of(ch);
  return fx ? fx.stream : 0;
}

const CHARACTER_GEAR = {
  // Scout: a long scarf whose two tails stream behind, goggles pushed up, a spiky tuft of hair.
  scout: {
    back(ctx, r, ch, time, moving) {
      // Two long tails in a V, each lagging a little differently.
      const color = CHARACTERS.scout.color;
      const len = 0.98 + streamOf(ch) * 0.22;
      const swing = swayOf(ch, time, moving, 7);
      for (const [side, late] of [[-1, 0.75], [1, 1.1]]) {
        const s = swing * late + Math.sin(time * 9 + side) * (moving ? 0.07 : 0.02);
        const tip = side * 0.72 + s * 1.7;
        ctx.beginPath();
        ctx.moveTo(-r * 0.66, side * r * 0.3);
        ctx.quadraticCurveTo(-r * (0.8 + len * 0.45), r * (side * 0.56 + s * 0.5), -r * (0.86 + len), r * (tip + side * 0.26));
        ctx.lineTo(-r * (0.74 + len), r * tip);
        ctx.lineTo(-r * (0.8 + len), r * (tip - side * 0.28));
        ctx.quadraticCurveTo(-r * (0.8 + len * 0.35), r * (side * 0.12 + s * 0.4), -r * 0.7, -side * r * 0.05);
        ctx.closePath();
        fillStroke(ctx, side < 0 ? color : shade(color, -0.12), 2);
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
      // Slabs of armour much wider than the body, each with a raised ridge and rivets.
      for (const s of [-1, 1]) {
        const edge = s > 0 ? 0.74 : -1.46;
        roundRectPath(ctx, -r * 0.78, r * edge, r * 1.22, r * 0.72, r * 0.17);
        fillStroke(ctx, steel, 3);
        roundRectPath(ctx, -r * 0.6, s * r * 1.22 - r * 0.13, r * 0.86, r * 0.26, r * 0.08);
        fillStroke(ctx, shade(steel, 0.14), 2);
        ctx.fillStyle = '#e6ebf2';
        for (const x of [-0.62, 0.28]) {
          circlePath(ctx, r * x, s * r * 0.92, 1.6);
          ctx.fill();
        }
      }
    },
  },

  // Medic: a white cap with a red cross, a white coat collar, gloves, a med bag at the hip and a big
  // cross-shaped field pack on the back.
  medic: {
    back(ctx, r, ch, time, moving) {
      ctx.save();
      ctx.translate(-r * 1.12, 0);
      ctx.rotate(-swayOf(ch, time, moving, 3) * 0.3);
      const a = r * 0.3;
      const b = r * 0.86;
      ctx.beginPath();
      for (const [x, y] of [[-a, -b], [a, -b], [a, -a], [b, -a], [b, a], [a, a], [a, b], [-a, b], [-a, a], [-b, a], [-b, -a], [-a, -a]]) ctx.lineTo(x, y);
      ctx.closePath();
      fillStroke(ctx, '#ffffff', 3);
      ctx.translate(-r * 0.3, 0);
      redCross(ctx, 0, 0, r * 0.3);
      ctx.restore();
    },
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

  // Engineer: a yellow hard hat with a lamp, a tool belt and a huge wrench across the back.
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
    back(ctx, r, ch, time, moving) {
      // A huge wrench slung across the back: open jaws on one side, a ring on the other.
      const metal = '#aeb6c2';
      ctx.save();
      ctx.translate(-r * 0.78, 0);
      ctx.rotate(-0.42 - swayOf(ch, time, moving, 3) * 0.25);
      circlePath(ctx, 0, r * 1.5, r * 0.36);
      fillStroke(ctx, metal, 3);
      roundRectPath(ctx, -r * 0.18, -r * 1.35, r * 0.36, r * 2.65, r * 0.08);
      fillStroke(ctx, metal, 3);
      ctx.beginPath();
      ctx.moveTo(-r * 0.24, -r * 1.05);
      ctx.lineTo(-r * 0.56, -r * 1.4);
      ctx.lineTo(-r * 0.5, -r * 1.95);
      ctx.lineTo(-r * 0.2, -r * 1.9);
      ctx.lineTo(-r * 0.2, -r * 1.5);
      ctx.lineTo(r * 0.2, -r * 1.5);
      ctx.lineTo(r * 0.2, -r * 1.9);
      ctx.lineTo(r * 0.5, -r * 1.95);
      ctx.lineTo(r * 0.56, -r * 1.4);
      ctx.lineTo(r * 0.24, -r * 1.05);
      ctx.closePath();
      fillStroke(ctx, metal, 3);
      ctx.fillStyle = INK;
      circlePath(ctx, 0, r * 1.5, r * 0.15);
      ctx.fill();
      ctx.restore();
    },
  },

  // Marksman: a pointed hood, a leafy cape that narrows to a long point and a scope eyepiece.
  marksman: {
    back(ctx, r, ch, time, moving) {
      const hood = CHARACTER_LOOKS.marksman.hood;
      const sway = swayOf(ch, time, moving, 4);
      // A camouflage cape cut into big leaves, narrowing to one long point.
      const far = 1.95 + streamOf(ch) * 0.2;
      ctx.beginPath();
      ctx.moveTo(-r * 0.1, -r * 0.96);
      const edge = [[-0.62, -1.24], [-0.78, -0.86], [-1.2, -0.98], [-1.22, -0.52], [-1.62, -0.5], [-1.56, -0.18]];
      for (const [x, y] of edge) ctx.lineTo(r * x, r * (y - (x + 0.4) * sway * 0.55));
      ctx.lineTo(-r * far, r * sway * 1.25);
      for (const [x, y] of edge.reverse()) ctx.lineTo(r * x, r * (-y - (x + 0.4) * sway * 0.55));
      ctx.lineTo(-r * 0.1, r * 0.96);
      ctx.closePath();
      fillStroke(ctx, shade(hood, -0.12), 3);
      ctx.fillStyle = shade(hood, 0.2);
      for (const [x, y] of [[-1.05, -0.5], [-1.3, 0.2], [-0.95, 0.62]]) {
        ctx.beginPath();
        ctx.ellipse(r * x, r * (y + sway * 0.6), r * 0.15, r * 0.08, 0.6, 0, TAU);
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
      shadeHood(ctx, r, 0.38, 0.58, 0.7);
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

  // Brawler: a tall orange mohawk, a tank-top strap, white hand wraps, a plaster on the cheek and a
  // pair of boxing gloves slung over the shoulders.
  brawler: {
    back(ctx, r, ch, time, moving) {
      const swing = swayOf(ch, time, moving, 5);
      for (const s of [-1, 1]) {
        const x = -r * (0.62 + swing * 0.2 * s);
        const y = s * r * 1.12 + swing * r * 0.35;
        circlePath(ctx, x, y, r * 0.42);
        fillStroke(ctx, '#d62839', 3);
        circlePath(ctx, x + r * 0.34, y + s * r * 0.12, r * 0.19);
        fillStroke(ctx, '#d62839', 2.5);
      }
    },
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
      ctx.lineTo(-r * 0.72, -r * 0.5);
      ctx.lineTo(-r * 0.9, -r * 0.3);
      ctx.lineTo(-r * 1.5, -r * 0.55);
      ctx.lineTo(-r * 1.16, -r * 0.14);
      ctx.lineTo(-r * 1.78, 0);
      ctx.lineTo(-r * 1.16, r * 0.14);
      ctx.lineTo(-r * 1.5, r * 0.55);
      ctx.lineTo(-r * 0.9, r * 0.3);
      ctx.lineTo(-r * 0.72, r * 0.5);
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
      if (ctx.isToon) return;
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

  // Ghost: a deep rounded hood, a tattered cloak that drifts behind and a pale cloth mask.
  ghost: {
    back(ctx, r, ch, time, moving) {
      const hood = CHARACTER_LOOKS.ghost.hood;
      const sway = swayOf(ch, time, moving, 3);
      ctx.beginPath();
      ctx.moveTo(-r * 0.1, -r * 0.95);
      ctx.quadraticCurveTo(-r * 1.1, -r * (1.15 - sway), -r * 1.35, -r * (0.7 - sway));
      // Ragged hem: long and short tatters down the back edge.
      const rags = [1.5, 1.18, 1.95, 1.22, 1.7, 1.2, 2.05, 1.25, 1.55];
      for (let i = 0; i < rags.length; i++) {
        const y = -0.85 + (1.7 * i) / (rags.length - 1);
        const out = rags[i] + (i % 2 ? 0 : streamOf(ch) * 0.2 + Math.sin(time * 3 + i * 2) * 0.05);
        ctx.lineTo(-r * out, r * (y + sway * out * 0.8));
      }
      ctx.quadraticCurveTo(-r * 1.1, r * (1.15 + sway), -r * 0.1, r * 0.95);
      ctx.closePath();
      fillStroke(ctx, shade(hood, 0.08), 3);
      ctx.strokeStyle = 'rgba(142, 125, 255, 0.55)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-r * 0.7, -r * 0.5);
      ctx.lineTo(-r * 1.15, -r * 0.2 + r * sway);
      ctx.moveTo(-r * 0.7, r * 0.45);
      ctx.lineTo(-r * 1.15, r * 0.3 + r * sway);
      ctx.stroke();
    },
    outfit(ctx, r) {
      gearBand(ctx, r, CHARACTER_LOOKS.ghost.hood, 8, 1.45, 0.82);
    },
    head(ctx, r) {
      const hood = CHARACTER_LOOKS.ghost.hood;
      ctx.save();
      circlePath(ctx, 0, 0, r - 1);
      ctx.clip();
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, TAU);
      ctx.ellipse(r * 0.46, 0, r * 0.5, r * 0.62, 0, 0, TAU, true);
      ctx.fillStyle = hood;
      ctx.fill('evenodd');
      ctx.strokeStyle = CHARACTERS.ghost.color;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(r * 0.46, 0, r * 0.5, r * 0.62, 0, 0, TAU);
      ctx.stroke();
      ctx.restore();
      shadeHood(ctx, r, 0.46, 0.5, 0.62);
      if (ctx.isToon) return;
      // A soft highlight on the top of the hood.
      ctx.fillStyle = 'rgba(255, 255, 255, 0.18)';
      ctx.beginPath();
      ctx.ellipse(-r * 0.45, -r * 0.3, r * 0.35, r * 0.14, -0.4, 0, TAU);
      ctx.fill();
    },
    face(ctx, r) {
      // A pale cloth mask over the lower face, with a stitched seam.
      ctx.save();
      circlePath(ctx, 0, 0, r - 1.5);
      ctx.clip();
      ctx.beginPath();
      ctx.moveTo(r * 0.62, -r * 0.62);
      ctx.quadraticCurveTo(r * 0.48, 0, r * 0.62, r * 0.62);
      ctx.lineTo(r * 1.1, r * 0.62);
      ctx.lineTo(r * 1.1, -r * 0.62);
      ctx.closePath();
      fillStroke(ctx, CHARACTER_LOOKS.ghost.mask, 2.5);
      ctx.strokeStyle = 'rgba(64, 53, 94, 0.6)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(r * 0.78, -r * 0.45);
      ctx.lineTo(r * 0.78, r * 0.45);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    },
  },

  // Trapper: a fur hat with ear flaps, a rope bandolier, a ringed tail, a coil of rope and a steel
  // trap at the hip.
  trapper: {
    back(ctx, r, ch, time, moving) {
      const rope = CHARACTER_LOOKS.trapper.rope;
      // The hat's long ringed tail, curling off to one side.
      const swing = swayOf(ch, time, moving, 4);
      const at = k => [-r * (0.7 + k * (0.95 + streamOf(ch) * 0.15)), r * (-0.25 - k * k * 0.75 + swing * k * 1.5)];
      for (let i = 0; i <= 5; i++) {
        const [x, y] = at(1 - i / 5);
        circlePath(ctx, x, y, r * [0.2, 0.31, 0.34, 0.33, 0.29, 0.25][i]);
        fillStroke(ctx, i % 2 ? CHARACTER_LOOKS.trapper.fur : '#5b4030', 2.5);
      }
      circlePath(ctx, -r * 0.95, r * 0.42, r * 0.36);
      fillStroke(ctx, rope, 3);
      ctx.strokeStyle = shade(rope, -0.3);
      ctx.lineWidth = 2;
      for (const k of [0.24, 0.12]) {
        circlePath(ctx, -r * 0.95, r * 0.42, r * k);
        ctx.stroke();
      }
    },
    outfit(ctx, r) {
      const rope = CHARACTER_LOOKS.trapper.rope;
      ctx.save();
      circlePath(ctx, 0, 0, r - 2);
      ctx.clip();
      ctx.strokeStyle = INK;
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.moveTo(-r * 0.85, r * 0.5);
      ctx.lineTo(r * 0.2, -r * 0.95);
      ctx.stroke();
      ctx.strokeStyle = rope;
      ctx.lineWidth = 5;
      ctx.stroke();
      // The rope's twist.
      ctx.strokeStyle = shade(rope, -0.3);
      ctx.lineWidth = 1.5;
      for (let i = 1; i < 6; i++) {
        const k = i / 6;
        const x = lerp(-r * 0.85, r * 0.2, k);
        const y = lerp(r * 0.5, -r * 0.95, k);
        ctx.beginPath();
        ctx.moveTo(x - 3, y - 1);
        ctx.lineTo(x + 2, y + 3);
        ctx.stroke();
      }
      ctx.restore();
    },
    head(ctx, r) {
      const look = CHARACTER_LOOKS.trapper;
      // Ear flaps first, under the hat.
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.ellipse(-r * 0.12, s * r * 1.0, r * 0.32, r * 0.36, 0, 0, TAU);
        fillStroke(ctx, look.fur, 2.5);
      }
      gearDome(ctx, r, look.hat, -r * 0.3, r * 0.62);
      // The fur trim round the front of the hat: a bumpy band.
      ctx.fillStyle = look.fur;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2;
      for (let i = 0; i <= 6; i++) {
        const a = -1.15 + (2.3 * i) / 6;
        circlePath(ctx, -r * 0.3 + Math.cos(a) * r * 0.6, Math.sin(a) * r * 0.6, r * 0.15);
        ctx.fill();
        ctx.stroke();
      }
      for (let i = 0; i <= 6; i++) {
        const a = -1.15 + (2.3 * i) / 6;
        circlePath(ctx, -r * 0.3 + Math.cos(a) * r * 0.6, Math.sin(a) * r * 0.6, r * 0.12);
        ctx.fill();
      }
    },
    side(ctx, r) {
      // A small steel trap hanging at the hip: a ring with teeth.
      ctx.save();
      ctx.translate(-r * 0.1, r * 1.02);
      circlePath(ctx, 0, 0, r * 0.24);
      fillStroke(ctx, '#aeb6c2', 2.5);
      ctx.fillStyle = '#5c6470';
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * TAU;
        ctx.moveTo(Math.cos(a) * r * 0.08, Math.sin(a) * r * 0.08);
        ctx.lineTo(Math.cos(a + 0.2) * r * 0.2, Math.sin(a + 0.2) * r * 0.2);
        ctx.lineTo(Math.cos(a + 0.4) * r * 0.08, Math.sin(a + 0.4) * r * 0.08);
      }
      ctx.fill();
      ctx.restore();
    },
  },

  // Demolitionist: red ear defenders, a grenade bandolier, soot smudges and a bundle of
  // dynamite strapped to the back.
  demolitionist: {
    back(ctx, r, ch, time) {
      for (const [y, out] of [[-0.32, 1.62], [0.3, 1.62], [-0.01, 1.78]]) {
        roundRectPath(ctx, -r * out, r * y - r * 0.17, r * (out - 0.7), r * 0.34, r * 0.1);
        fillStroke(ctx, '#d62828', 2.5);
      }
      ctx.fillStyle = INK;
      ctx.fillRect(-r * 1.24, -r * 0.5, r * 0.13, r * 0.98);
      // A fuse with a little spark.
      ctx.strokeStyle = '#5a4630';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-r * 1.6, -r * 0.35);
      ctx.quadraticCurveTo(-r * 1.95, -r * 0.5, -r * 1.75, -r * 0.88);
      ctx.stroke();
      this.spark(ctx, r, time);
    },
    // The burning end flickers, so it is drawn fresh over the baked bundle.
    spark(ctx, r, time) {
      ctx.fillStyle = Math.sin(time * 20) > 0 ? '#ffd166' : '#ff8c42';
      circlePath(ctx, -r * 1.75, -r * 0.88, 3);
      ctx.fill();
    },
    outfit(ctx, r) {
      ctx.save();
      circlePath(ctx, 0, 0, r - 2);
      ctx.clip();
      ctx.strokeStyle = INK;
      ctx.lineWidth = 9;
      ctx.beginPath();
      ctx.moveTo(-r * 0.9, -r * 0.4);
      ctx.lineTo(r * 0.2, r * 0.95);
      ctx.stroke();
      ctx.strokeStyle = '#4a4a52';
      ctx.lineWidth = 6;
      ctx.stroke();
      ctx.restore();
      // Three grenades along the strap.
      for (const k of [0.22, 0.45, 0.68]) {
        const x = lerp(-r * 0.9, r * 0.2, k);
        const y = lerp(-r * 0.4, r * 0.95, k);
        circlePath(ctx, x, y, r * 0.13);
        fillStroke(ctx, '#6a994e', 2);
      }
    },
    head(ctx, r) {
      const muffs = CHARACTER_LOOKS.demolitionist.muffs;
      // The headband over the top of the head, then the ear cups.
      ctx.strokeStyle = INK;
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.moveTo(-r * 0.15, -r * 0.92);
      ctx.quadraticCurveTo(-r * 0.4, 0, -r * 0.15, r * 0.92);
      ctx.stroke();
      ctx.strokeStyle = '#3a3a42';
      ctx.lineWidth = 4;
      ctx.stroke();
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.ellipse(-r * 0.12, s * r * 1.04, r * 0.36, r * 0.3, 0, 0, TAU);
        fillStroke(ctx, muffs, 2.5);
        if (ctx.isToon) continue;
        ctx.fillStyle = 'rgba(255, 255, 255, 0.35)';
        ctx.beginPath();
        ctx.ellipse(-r * 0.18, s * r * 0.92 - r * 0.06, r * 0.1, r * 0.05, 0, 0, TAU);
        ctx.fill();
      }
    },
    face(ctx, r) {
      // Soot smudges on the cheeks.
      ctx.fillStyle = 'rgba(40, 36, 46, 0.45)';
      for (const [x, y, w] of [[0.55, -0.55, 0.16], [0.68, 0.5, 0.12], [0.2, 0.62, 0.1]]) {
        ctx.beginPath();
        ctx.ellipse(r * x, r * y, r * w, r * w * 0.6, 0.5, 0, TAU);
        ctx.fill();
      }
    },
  },

  // Survivor: messy hair under a bandage headband, a patched collar, a bedroll on the back and a
  // canteen at the hip.
  survivor: {
    back(ctx, r, ch, time, moving) {
      const roll = CHARACTER_LOOKS.survivor.roll;
      roundRectPath(ctx, -r * 1.42, -r * 1.3, r * 0.62, r * 2.6, r * 0.28);
      fillStroke(ctx, roll, 3);
      ctx.strokeStyle = shade(roll, -0.3);
      ctx.lineWidth = 2;
      for (const y of [-1.02, -0.5, 0.5, 1.02]) {
        ctx.beginPath();
        ctx.moveTo(-r * 1.4, r * y);
        ctx.lineTo(-r * 0.84, r * y);
        ctx.stroke();
      }
      // The headband's loose ends flutter behind.
      const sway = swayOf(ch, time, moving, 7);
      ctx.strokeStyle = INK;
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(-r * 0.75, r * 0.1);
      ctx.quadraticCurveTo(-r * 1.05, r * (0.25 + sway), -r * 1.25, r * (0.15 + sway * 2));
      ctx.stroke();
      ctx.strokeStyle = '#f3efe4';
      ctx.lineWidth = 3.5;
      ctx.stroke();
    },
    outfit(ctx, r) {
      gearBand(ctx, r, shade(CHARACTERS.survivor.color, -0.15), 7, 1.3, 0.84);
      // Two patches.
      for (const [x, y, c] of [[-0.55, -0.62, '#d9a066'], [-0.3, 0.72, '#8ecae6']]) {
        roundRectPath(ctx, r * x - 4, r * y - 4, 8, 8, 2);
        fillStroke(ctx, c, 1.5);
      }
    },
    head(ctx, r) {
      const hair = CHARACTER_LOOKS.survivor.hair;
      // Messy hair: jagged tufts sticking out over the back of the head.
      ctx.beginPath();
      const tufts = 11;
      for (let i = 0; i <= tufts; i++) {
        const a = Math.PI * 0.62 + (Math.PI * 0.76 * i) / tufts;
        const rad = r * (i % 2 ? 0.98 : 0.66);
        const x = Math.cos(a) * rad;
        const y = Math.sin(a) * rad;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.quadraticCurveTo(-r * 0.15, 0, Math.cos(Math.PI * 0.62) * r * 0.66, Math.sin(Math.PI * 0.62) * r * 0.66);
      ctx.closePath();
      fillStroke(ctx, hair, 2.5);
      // A bandage tied round the head: a ring near the edge with a red stain, knotted at the back.
      ctx.strokeStyle = INK;
      ctx.lineWidth = 6.5;
      circlePath(ctx, 0, 0, r * 0.86);
      ctx.stroke();
      ctx.strokeStyle = '#f3efe4';
      ctx.lineWidth = 3.5;
      ctx.stroke();
      ctx.strokeStyle = '#e05a6a';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.86, -1.15, -0.85);
      ctx.stroke();
      circlePath(ctx, -r * 0.9, r * 0.08, r * 0.14);
      fillStroke(ctx, '#f3efe4', 2);
    },
    side(ctx, r) {
      circlePath(ctx, r * 0.02, -r * 1.0, r * 0.22);
      fillStroke(ctx, '#8a9a5b', 2.5);
      ctx.fillStyle = '#5c4a32';
      ctx.fillRect(r * 0.18, -r * 1.06, r * 0.1, r * 0.12);
    },
  },

  // Jumper: a leather aviator cap with a stripe and a wing badge, a blue jumpsuit and wingsuit flaps.
  jumper: {
    back(ctx, r, ch, time, moving) {
      const wing = CHARACTER_LOOKS.jumper.wing;
      const flap = moving ? Math.sin(time * 10) * 0.05 : 0;
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(r * 0.15, s * r * 0.82);
        ctx.lineTo(-r * 0.45, s * r * (1.5 + flap));
        ctx.lineTo(-r * 0.75, s * r * (1.32 + flap));
        ctx.lineTo(-r * 1.0, s * r * (1.12 + flap));
        ctx.lineTo(-r * 0.7, s * r * 0.55);
        ctx.closePath();
        fillStroke(ctx, s < 0 ? wing : shade(wing, -0.12), 2.5);
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.6)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(-r * 0.1, s * r * 0.95);
        ctx.lineTo(-r * 0.55, s * r * (1.3 + flap));
        ctx.stroke();
      }
    },
    outfit(ctx, r) {
      gearBand(ctx, r, CHARACTER_LOOKS.jumper.wing, 7, 1.4, 0.84);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.84, Math.PI - 0.25, Math.PI + 0.25);
      ctx.stroke();
    },
    head(ctx, r) {
      const leather = CHARACTER_LOOKS.jumper.leather;
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.ellipse(-r * 0.05, s * r * 0.78, r * 0.24, r * 0.2, 0, 0, TAU);
        fillStroke(ctx, shade(leather, -0.1), 2.5);
      }
      gearDome(ctx, r, leather, -r * 0.26, r * 0.66);
      // Seams on the cap.
      ctx.strokeStyle = shade(leather, -0.35);
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(-r * 0.88, 0);
      ctx.lineTo(r * 0.3, 0);
      ctx.stroke();
      // A white racing stripe and a gold wing badge on the front of the cap.
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(-r * 0.86, r * 0.12);
      ctx.lineTo(r * 0.3, r * 0.12);
      ctx.stroke();
      ctx.save();
      ctx.translate(r * 0.2, 0);
      ctx.fillStyle = '#ffd166';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.5;
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.quadraticCurveTo(-r * 0.08, s * r * 0.18, -r * 0.24, s * r * 0.3);
        ctx.lineTo(-r * 0.12, s * r * 0.08);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      circlePath(ctx, 0, 0, r * 0.08);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    },
  },

  // Commander: a peaked officer's cap with a gold star, gold epaulettes, a sash and a red swallowtail cape.
  commander: {
    back(ctx, r, ch, time, moving) {
      const look = CHARACTER_LOOKS.commander;
      const sway = swayOf(ch, time, moving, 4);
      // Flares out to two sharp corners with a deep notch between them.
      const out = 1.72 + streamOf(ch) * 0.22;
      ctx.beginPath();
      ctx.moveTo(-r * 0.1, -r * 0.9);
      ctx.quadraticCurveTo(-r * 0.9, -r * (0.85 - sway * 0.6), -r * out, -r * (1.32 - sway * 1.3));
      ctx.lineTo(-r * 1.12, r * sway * 0.9);
      ctx.lineTo(-r * out, r * (1.32 + sway * 1.3));
      ctx.quadraticCurveTo(-r * 0.9, r * (0.85 + sway * 0.6), -r * 0.1, r * 0.9);
      ctx.closePath();
      fillStroke(ctx, look.cape, 3);
      ctx.strokeStyle = look.gold;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-r * (out - 0.18), -r * (1.16 - sway * 1.2));
      ctx.lineTo(-r * 1.0, r * sway * 0.8);
      ctx.lineTo(-r * (out - 0.18), r * (1.16 + sway * 1.2));
      ctx.stroke();
    },
    outfit(ctx, r) {
      const look = CHARACTER_LOOKS.commander;
      gearBand(ctx, r, look.cap, 7, 1.35, 0.84);
      ctx.save();
      circlePath(ctx, 0, 0, r - 2);
      ctx.clip();
      ctx.strokeStyle = INK;
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.moveTo(-r * 0.8, r * 0.55);
      ctx.lineTo(r * 0.25, -r * 0.95);
      ctx.stroke();
      ctx.strokeStyle = look.cape;
      ctx.lineWidth = 4;
      ctx.stroke();
      ctx.restore();
    },
    head(ctx, r) {
      const look = CHARACTER_LOOKS.commander;
      // The visor at the front, then the round crown with a gold band and a star badge.
      ctx.beginPath();
      ctx.arc(-r * 0.12, 0, r * 0.78, -0.75, 0.75);
      ctx.arc(-r * 0.12, 0, r * 0.52, 0.75, -0.75, true);
      ctx.closePath();
      fillStroke(ctx, '#11162e', 2.5);
      ctx.beginPath();
      ctx.ellipse(-r * 0.22, 0, r * 0.66, r * 0.74, 0, 0, TAU);
      fillStroke(ctx, look.cap, 3);
      ctx.strokeStyle = look.gold;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(-r * 0.22, 0, r * 0.5, r * 0.58, 0, -1.1, 1.1);
      ctx.stroke();
      // A five-point star on the front of the cap.
      ctx.save();
      ctx.translate(r * 0.2, 0);
      ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        const rad = i % 2 ? r * 0.08 : r * 0.19;
        ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
      }
      ctx.closePath();
      fillStroke(ctx, look.gold, 1.5);
      ctx.restore();
    },
    side(ctx, r) {
      const gold = CHARACTER_LOOKS.commander.gold;
      for (const s of [-1, 1]) {
        roundRectPath(ctx, -r * 0.4, s * r * 0.92 - r * 0.17, r * 0.62, r * 0.34, r * 0.14);
        fillStroke(ctx, gold, 2.5);
        ctx.strokeStyle = shade(gold, -0.35);
        ctx.lineWidth = 1.5;
        for (let i = 0; i < 4; i++) {
          const x = -r * 0.32 + i * r * 0.15;
          ctx.beginPath();
          ctx.moveTo(x, s * r * 1.06);
          ctx.lineTo(x, s * r * 1.2);
          ctx.stroke();
        }
      }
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
  const s = size / (r * 3.85);
  const paint = t => {
    const fake = {
      character: id, radius: r, aim: 0, color, pattern: null, blinkSeed: 0.3, health: 100, alive: true,
      lastHurt: -9, botType: null,
    };
    // The back gear reaches further than the face does.
    t.translate(r * 0.42, 0);
    const c = t.c;
    t.lineScale = CHAR_FX.outerLine;
    drawCharacterGear(t, fake, 'back', time, false);
    t.lineScale = 1;
    drawCharacterBody(t, r, color, null, time, 0, t2 => drawCharacterGear(t2, fake, 'outfit', time, false));
    drawCharacterGear(t, fake, 'head', time, false);
    drawCharacterFace(c, fake, time, 0);
    drawCharacterGear(c, fake, 'face', time, false);
    drawCharacterGear(t, fake, 'side', time, false);
  };
  ctx.save();
  ctx.scale(s, s);
  useCharLight(ctx);
  // The team list draws these every frame, so they are kept like any other baked layer.
  drawLayer(ctx, `portrait:${id}:${color}`, r, 0, 0, layerScale(ctx), paint, 'plain', 1);
  ctx.restore();
}
