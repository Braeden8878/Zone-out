// Mythic weapons: the per-match limit, the "X got a Mythic" announcement and map marker, the
// aura a held Mythic gives off, the screen effects when one fires, a unique effect for every
// Mythic kill, and the six newer specials: Frost Nova Staff, Gravity Gun, Meteor Marker,
// Ricochet Disc Launcher, Drone Launcher and Shrink Ray. All numbers live in config.js
// (WEAPONS and MYTHICS); this file only has looks.

// Colours and kill effect for each Mythic. Merged Mythic guns use `merged`.
const MYTHIC_STYLE = {
  stormCaller: { color: '#9fe8ff', colors: ['#9fe8ff', '#ffffff', '#4aa8ff'], kill: 'zap' },
  singularity: { color: '#b77dff', colors: ['#b77dff', '#5a2a9a', '#ffffff'], kill: 'implode' },
  railgun: { color: '#7cf3ff', colors: ['#7cf3ff', '#ffffff', '#2fb8d6'], kill: 'disintegrate' },
  frostStaff: { color: '#bfe6ff', colors: ['#ffffff', '#bfe6ff', '#7cc4ff'], kill: 'shatter' },
  gravityGun: { color: '#7a6bff', colors: ['#7a6bff', '#c3b8ff', '#2a2160'], kill: 'implode' },
  meteorMarker: { color: '#ff7a2f', colors: ['#ff7a2f', '#ffd23f', '#5a2a14'], kill: 'pillar' },
  discLauncher: { color: '#ffe066', colors: ['#ffe066', '#ffffff', '#ff9b3d'], kill: 'slice' },
  droneLauncher: { color: '#5dff9b', colors: ['#5dff9b', '#ffffff', '#1f9e5a'], kill: 'pixels' },
  shrinkRay: { color: '#ff6bd6', colors: ['#ff6bd6', '#ffffff', '#ffd1f3'], kill: 'pop' },
  merged: { color: '#ff3b5c', colors: ['#ff3b5c', '#ffd23f', '#5dff9b', '#4aa8ff', '#b77dff'], kill: 'starburst' },
};

function mythicStyle(weaponId) {
  return MYTHIC_STYLE[weaponId] || MYTHIC_STYLE.merged;
}

// The dev-only Minigun Sniper is Mythic in name only: no announcement, marker, aura or effects.
function isMythicItem(item) {
  return !!item && item.kind === 'weapon' && item.tier === MYTHIC && !isSecretItem(item);
}

// ---- The match limit ----

let mythicBudget = { made: 0 };

function mythicAvailable() {
  return mythicBudget.made < MYTHICS.maxPerMatch;
}

function claimMythic() {
  mythicBudget.made++;
}

// Called by setupMatch: clears every Mythic effect from the last match.
function resetMythics(world) {
  mythicBudget = { made: 0 };
  world.mythicMarks = [];
  world.mythicFx = [];
  world.mythicFlash = null;
  world.gravityWells = [];
  world.beacons = [];
  world.meteors = [];
  world.drones = [];
  world.mythicCheck = 0;
}

// ---- Announcements and map markers ----

// A few times a second: anyone who just got a Mythic (picked up, looted, merged or from a drop)
// is announced in the kill feed and marked on everyone's map for a few seconds.
function updateMythicHolders(world, dt) {
  world.mythicCheck -= dt;
  if (world.mythicCheck <= 0) {
    world.mythicCheck = 0.25;
    for (const ch of world.characters) {
      if (!ch.alive) continue;
      for (const item of ch.inventory.weapons) {
        if (!isMythicItem(item) || item.holder === ch) continue;
        item.holder = ch;
        if (!world.demo) announceMythic(world, ch, item);
      }
    }
  }
  world.mythicMarks = world.mythicMarks.filter(m => m.ch.alive && world.time < m.until);
}

function announceMythic(world, ch, item) {
  const mine = ch === world.player;
  world.addKillFeed(`${ch.name} got the ${WEAPONS[item.weaponId].name}`, mine, {
    killer: ch.name, victim: `got ${WEAPONS[item.weaponId].name}`, icon: item, mythic: true,
  });
  world.mythicMarks = world.mythicMarks.filter(m => m.ch !== ch);
  world.mythicMarks.push({ ch, until: world.time + MYTHICS.markTime, color: mythicStyle(item.weaponId).color });
  if (!mine) {
    Sound.play('mythicAlert');
    world.toast(`${ch.name} has a Mythic! They're marked on your map.`, tierColor(MYTHIC));
  }
}

// A pulsing rainbow ring with a star on the minimap and the full map.
function drawMythicMarks(ctx, game, x, y, size, detailed) {
  const s = size / game.map.size;
  for (const m of game.mythicMarks || []) {
    const left = m.until - game.time;
    const blink = left < 2 ? (Math.sin(game.time * 14) > 0 ? 1 : 0.3) : 1;
    const pulse = 1 + Math.sin(game.time * 7) * 0.2;
    const r = (detailed ? 14 : 9) * pulse;
    const cx = x + m.ch.x * s;
    const cy = y + m.ch.y * s;
    ctx.globalAlpha = blink;
    ctx.strokeStyle = tierColor(MYTHIC);
    ctx.lineWidth = 3;
    circlePath(ctx, cx, cy, r);
    ctx.stroke();
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const rr = i % 2 ? r * 0.3 : r * 0.7;
      const a = -Math.PI / 2 + (i * Math.PI) / 5 + game.time;
      ctx.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
    }
    ctx.closePath();
    fillStroke(ctx, m.color, 1.5);
    if (detailed) drawOutlinedText(ctx, m.ch.name, cx, cy - r - 8, 13, tierColor(MYTHIC), 'center', FONT_BODY);
    ctx.globalAlpha = 1;
  }
}

// ---- Aura, firing and kills ----

// A held Mythic gives off a steady trail of its own coloured sparks.
function mythicAura(world, ch, dt) {
  const item = ch.currentWeapon();
  if (!isMythicItem(item) || !world.effects.high || !ch.isGrounded()) return;
  if (Math.random() > dt * 16) return;
  const style = mythicStyle(item.weaponId);
  const along = ch.radius * 0.55 + rand(8, (MODEL_INFO[item.weaponId] || { length: 40 }).length);
  const x = ch.x + Math.cos(ch.aim) * along + rand(-6, 6);
  const y = ch.y + Math.sin(ch.aim) * along + rand(-6, 6);
  world.effects.burst(x, y, { count: 1, angle: -Math.PI / 2, spread: 1.2, speed: [15, 55], life: [0.35, 0.7], size: [2, 4], colors: style.colors, shape: 'star', drag: 2 });
}

// Every Mythic shot: a coloured shockwave at the muzzle, extra shake, and a tinted flash around
// the edges of the screen when it is you (or right next to you) firing.
function mythicFired(world, ch, item, muzzle) {
  const style = mythicStyle(WEAPONS[item.weaponId].ultimate ? item.weaponId : 'merged');
  world.effects.ring(muzzle.x, muzzle.y, 46, style.color, 0.25);
  world.effects.burst(muzzle.x, muzzle.y, { count: 6, angle: ch.aim, spread: 0.7, speed: [120, 320], life: [0.2, 0.4], size: [2, 4], colors: style.colors, shape: 'star', drag: 4 });
  world.effects.light(muzzle.x, muzzle.y, 180, style.color, 0.16, 1);
  const f = world.focus;
  if (!f) return;
  const d = dist(ch.x, ch.y, f.x, f.y);
  const cfg = MYTHICS.flash;
  if (ch === f || d < cfg.nearRange) {
    const k = ch === f ? 1 : 1 - d / cfg.nearRange;
    world.mythicFlash = { color: style.color, time: world.time, strength: k };
    if (ch === f) world.camera.shake(WEAPONS[item.weaponId].shake * cfg.shake);
  }
}

function drawMythicFlash(ctx, game, w, h) {
  const fl = game.mythicFlash;
  if (!fl) return;
  const k = 1 - (game.time - fl.time) / MYTHICS.flash.time;
  if (k <= 0) return;
  const grad = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.3, w / 2, h / 2, Math.max(w, h) * 0.72);
  grad.addColorStop(0, withAlpha(fl.color, 0));
  grad.addColorStop(1, withAlpha(fl.color, MYTHICS.flash.alpha * k * fl.strength));
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);
}

// Which Mythic (if any) a kill came from.
function mythicKillId(killer, source) {
  if (!killer) return null;
  const id = weaponIdFromSource(source);
  if (!WEAPONS[id]) return null;
  if (WEAPONS[id].ultimate) return id;
  const held = killer.currentWeapon();
  return isMythicItem(held) && held.weaponId === id ? 'merged' : null;
}

// Each Mythic leaves its own mark when it finishes someone.
function mythicKillEffect(world, target, id) {
  const style = mythicStyle(id);
  const fx = world.effects;
  const { x, y } = target;
  const now = world.time;
  switch (style.kill) {
    case 'zap':
      fx.lightning([{ x: x + rand(-80, 80), y: y - 700 }, { x, y }], '#ffffff');
      fx.lightning([{ x: x + rand(-120, 120), y: y - 650 }, { x, y }], style.color);
      fx.burst(x, y, { count: 18, speed: [80, 300], life: [0.3, 0.7], size: [2, 4], colors: style.colors, shape: 'star', drag: 3 });
      fx.burst(x, y, { count: 10, speed: [20, 80], life: [0.8, 1.4], size: [6, 12], colors: ['#3a3640', '#5a5560'], shape: 'smoke', drag: 1.5, lift: 20 });
      break;
    case 'implode':
      world.mythicFx.push({ type: 'implode', x, y, color: style.color, start: now, life: 0.6 });
      fx.burst(x, y, { count: 16, speed: [40, 160], life: [0.5, 0.9], size: [3, 6], colors: style.colors, shape: 'star', drag: 2 });
      break;
    case 'disintegrate':
      fx.burst(x, y, { count: 30, speed: [10, 90], life: [0.8, 1.5], size: [3, 6], colors: [...style.colors, target.color], shape: 'square', drag: 1, lift: 60 });
      fx.ring(x, y, 70, style.color, 0.4);
      break;
    case 'shatter':
      fx.burst(x, y, { count: 26, speed: [120, 380], life: [0.5, 1], size: [4, 9], colors: style.colors, shape: 'square', pop: 260, drag: 3 });
      fx.ring(x, y, 120, '#ffffff', 0.4);
      world.mythicFx.push({ type: 'iceSpikes', x, y, color: style.color, start: now, life: 0.8 });
      break;
    case 'pillar':
      world.mythicFx.push({ type: 'pillar', x, y, color: style.color, start: now, life: 0.9 });
      fx.burst(x, y, { count: 22, angle: -Math.PI / 2, spread: 0.6, speed: [180, 420], life: [0.5, 1], size: [3, 7], colors: style.colors, pop: 300, drag: 2 });
      break;
    case 'slice':
      world.mythicFx.push({ type: 'halves', x, y, color: target.color, angle: rand(0, Math.PI), start: now, life: 0.7, r: target.radius });
      fx.burst(x, y, { count: 12, speed: [100, 260], life: [0.3, 0.6], size: [2, 4], colors: style.colors, shape: 'star', drag: 4 });
      break;
    case 'pixels':
      fx.burst(x, y, { count: 34, speed: [60, 280], life: [0.4, 0.9], size: [4, 7], colors: [...style.colors, target.color], shape: 'square', drag: 3 });
      fx.ring(x, y, 80, style.color, 0.35);
      break;
    case 'pop':
      fx.burst(x, y, { count: 24, speed: [80, 220], life: [0.4, 0.8], size: [2, 5], colors: style.colors, shape: 'star', pop: 160, drag: 3 });
      fx.ring(x, y, 50, style.color, 0.3);
      fx.ring(x, y, 90, '#ffffff', 0.45);
      break;
    default:
      world.mythicFx.push({ type: 'rays', x, y, color: tierColor(MYTHIC), start: now, life: 0.7 });
      fx.burst(x, y, { count: 30, speed: [120, 380], life: [0.5, 1], size: [3, 7], colors: style.colors, shape: 'star', pop: 220, drag: 3 });
  }
  Sound.play('mythicKill', x, y);
}

// ---- Frost Nova Staff ----

function frostNova(world, b, x, y) {
  const stats = WEAPONS[b.weaponId];
  const nova = stats.nova;
  for (const ch of world.charBuckets.query(x, y, nova.radius + 40)) {
    if (ch === b.owner || !ch.isGrounded() || sameTeam(ch, b.owner)) continue;
    if (dist(x, y, ch.x, ch.y) > nova.radius + ch.radius) continue;
    if (!hasLineOfSight(world.map, x, y, ch.x, ch.y)) continue;
    damageCharacter(world, ch, b.damage, b.owner, stats.name);
    if (!ch.alive) continue;
    ch.frozenUntil = world.time + nova.freeze;
    ch.cancelHeal();
    ch.charging = false;
    ch.charge = 0;
  }
  world.mythicFx.push({ type: 'nova', x, y, radius: nova.radius, start: world.time, life: 0.6 });
  world.effects.ring(x, y, nova.radius, '#ffffff', 0.45);
  world.effects.burst(x, y, { count: 30, speed: [150, 420], life: [0.4, 0.8], size: [3, 7], colors: mythicStyle('frostStaff').colors, shape: 'star', drag: 3 });
  world.effects.light(x, y, nova.radius * 1.4, '#bfe6ff', 0.4, 1);
  Sound.play('frostNova', x, y);
  shakeNear(world, x, y, 10);
}

function isFrozen(world, ch) {
  return world.time < (ch.frozenUntil || 0);
}

// ---- Shrink Ray ----

function shrinkTarget(world, ch, stats) {
  const fresh = !(world.time < (ch.shrinkUntil || 0));
  ch.shrinkUntil = world.time + stats.shrink.time;
  ch.shrinkStart = fresh ? world.time : ch.shrinkStart;
  world.effects.ring(ch.x, ch.y, 60, mythicStyle('shrinkRay').color, 0.35);
  world.effects.burst(ch.x, ch.y, { count: 14, speed: [60, 200], life: [0.3, 0.6], size: [2, 4], colors: mythicStyle('shrinkRay').colors, shape: 'star', drag: 3 });
  if (fresh) Sound.play('shrink', ch.x, ch.y);
}

function isShrunk(world, ch) {
  return world.time < (ch.shrinkUntil || 0);
}

// Drawing scale: eases down when zapped and back up when it wears off.
function shrinkScale(ch, time) {
  if (!(time < (ch.shrinkUntil || 0))) return 1;
  const s = WEAPONS.shrinkRay.shrink;
  const inK = clamp((time - (ch.shrinkStart || 0)) / 0.25, 0, 1);
  const outK = clamp((ch.shrinkUntil - time) / 0.35, 0, 1);
  return lerp(1, s.scale, Math.min(inK, outK));
}

// ---- Gravity Gun ----

function spawnGravityWell(world, b, x, y) {
  const w = WEAPONS[b.weaponId].well;
  world.gravityWells.push({ x, y, owner: b.owner, damage: b.damage, time: 0, ...w, launched: false, spin: 0 });
  Sound.play('gravityPull', x, y);
}

function updateGravityWells(world, dt) {
  for (const g of world.gravityWells) {
    g.time += dt;
    g.spin += dt * 8;
    if (g.time < g.pullTime) {
      // Pull: characters, loot and grenades slide toward the centre.
      for (const ch of world.charBuckets.query(g.x, g.y, g.radius)) {
        if (ch === g.owner || !ch.isGrounded()) continue;
        const d = dist(ch.x, ch.y, g.x, g.y);
        if (d > g.radius || d < 4) continue;
        const k = 0.35 + 0.65 * (1 - d / g.radius);
        ch.kbx += ((g.x - ch.x) / d) * g.pull * k * dt * 6;
        ch.kby += ((g.y - ch.y) / d) * g.pull * k * dt * 6;
      }
      for (const gi of world.itemBuckets.query(g.x, g.y, g.radius)) {
        gi.vx += (g.x - gi.x) * dt * 9;
        gi.vy += (g.y - gi.y) * dt * 9;
      }
      for (const gr of world.grenades) {
        if (distSq(gr.x, gr.y, g.x, g.y) > g.radius * g.radius) continue;
        gr.vx += (g.x - gr.x) * dt * 5;
        gr.vy += (g.y - gr.y) * dt * 5;
      }
      if (Math.random() < dt * 40) {
        const a = rand(0, TAU);
        const r = g.radius * rand(0.5, 1);
        world.effects.burst(g.x + Math.cos(a) * r, g.y + Math.sin(a) * r, {
          count: 1, angle: a + Math.PI, spread: 0.15, speed: [260, 420], life: [0.3, 0.5], size: [2, 5], colors: mythicStyle('gravityGun').colors, drag: 0.5,
        });
      }
      continue;
    }
    if (g.launched) continue;
    // Launch: everyone and everything near the centre is flung outward.
    g.launched = true;
    g.launchTime = g.time;
    const reach = g.radius * 0.75;
    for (const ch of world.charBuckets.query(g.x, g.y, reach + 30)) {
      if (ch === g.owner || !ch.isGrounded()) continue;
      const d = dist(ch.x, ch.y, g.x, g.y);
      if (d > reach + ch.radius) continue;
      const a = d > 4 ? angleTo(g.x, g.y, ch.x, ch.y) : rand(0, TAU);
      damageCharacter(world, ch, g.damage, g.owner, WEAPONS.gravityGun.name);
      ch.kbx = Math.cos(a) * g.launch;
      ch.kby = Math.sin(a) * g.launch;
      ch.squash = 1;
    }
    for (const gi of world.itemBuckets.query(g.x, g.y, reach)) {
      const a = rand(0, TAU);
      gi.vx = Math.cos(a) * rand(300, 600);
      gi.vy = Math.sin(a) * rand(300, 600);
    }
    for (const ob of world.map.grid.query(g.x - reach * 0.5, g.y - reach * 0.5, g.x + reach * 0.5, g.y + reach * 0.5)) {
      if (ob.dead || !ob.breakable) continue;
      if (obstacleOverlapsCircle(ob, g.x, g.y, reach * 0.5)) damageObstacle(world, ob, g.damage * WEAPONS.gravityGun.objectDamage, g.owner);
    }
    world.effects.ring(g.x, g.y, g.radius * 1.1, '#c3b8ff', 0.5);
    world.effects.ring(g.x, g.y, g.radius * 0.6, '#ffffff', 0.35);
    world.effects.burst(g.x, g.y, { count: 30, speed: [250, 520], life: [0.4, 0.7], size: [3, 6], colors: mythicStyle('gravityGun').colors, drag: 2 });
    Sound.play('gravityLaunch', g.x, g.y);
    shakeNear(world, g.x, g.y, 14);
  }
  world.gravityWells = world.gravityWells.filter(g => !g.launched || g.time - g.launchTime < 0.4);
}

function drawGravityWells(ctx, world, view) {
  for (const g of world.gravityWells) {
    if (g.x < view.x0 - g.radius || g.x > view.x1 + g.radius || g.y < view.y0 - g.radius || g.y > view.y1 + g.radius) continue;
    ctx.save();
    ctx.translate(g.x, g.y);
    if (g.launched) {
      const k = (g.time - g.launchTime) / 0.4;
      ctx.globalAlpha = 1 - k;
      ctx.strokeStyle = '#c3b8ff';
      ctx.lineWidth = 10 * (1 - k);
      circlePath(ctx, 0, 0, g.radius * (0.3 + k));
      ctx.stroke();
      ctx.restore();
      continue;
    }
    const grow = Math.min(1, g.time * 5);
    const k = g.time / g.pullTime;
    ctx.globalAlpha = 0.16;
    circlePath(ctx, 0, 0, g.radius * grow);
    ctx.fillStyle = '#7a6bff';
    ctx.fill();
    ctx.globalAlpha = 0.85;
    ctx.lineWidth = 3;
    for (let i = 0; i < 4; i++) {
      ctx.strokeStyle = i % 2 ? '#c3b8ff' : '#7a6bff';
      ctx.beginPath();
      for (let s = 0; s <= 20; s++) {
        const t = s / 20;
        const a = -g.spin + i * (TAU / 4) + t * 3;
        const rr = g.radius * grow * (1 - t) * 0.95 + 10;
        ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
      }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    // The core swells just before it launches.
    const core = 14 + k * k * 16 + Math.sin(world.time * 30) * 2;
    circlePath(ctx, 0, 0, core);
    fillStroke(ctx, '#2a2160', 3);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, core + 5, g.spin, g.spin + 2.2);
    ctx.stroke();
    ctx.restore();
  }
}

// ---- Meteor Marker ----

// The beacon is lobbed to where you aim (up to the weapon's range) and lands after a short arc.
function throwBeacon(world, ch, item, stats) {
  const d = clamp(ch.aimDist || 500, 120, stats.range);
  const tx = ch.x + Math.cos(ch.aim) * d;
  const ty = ch.y + Math.sin(ch.aim) * d;
  const spot = segmentBlocked(world.map, ch.x, ch.y, tx, ty) ? firstOpenBefore(world, ch.x, ch.y, tx, ty) : { x: tx, y: ty };
  world.beacons.push({ x0: ch.x, y0: ch.y, x1: spot.x, y1: spot.y, t: 0, dur: 0.35 + d / 1600, owner: ch, damage: getWeaponStats(item.weaponId, item.tier).damage });
  Sound.play('throw', ch.x, ch.y);
}

// The furthest point along a line before it hits a wall.
function firstOpenBefore(world, x0, y0, x1, y1) {
  const hit = firstSolidOnSegment(world.map, x0, y0, x1, y1);
  const t = hit ? Math.max(0, hit.t - 0.05) : 1;
  return { x: lerp(x0, x1, t), y: lerp(y0, y1, t) };
}

function updateMeteors(world, dt) {
  const m = WEAPONS.meteorMarker.meteor;
  for (const b of world.beacons) {
    b.t += dt;
    if (b.t < b.dur) continue;
    world.meteors.push({ x: b.x1, y: b.y1, timer: m.delay, owner: b.owner, damage: b.damage, struck: false });
    Sound.play('meteorWhistle', b.x1, b.y1);
  }
  world.beacons = world.beacons.filter(b => b.t < b.dur);
  for (const mt of world.meteors) {
    mt.timer -= dt;
    if (mt.timer > 0 || mt.struck) continue;
    mt.struck = true;
    mt.struckAt = world.time;
    queueExplosion(world, mt.x, mt.y, m.radius, mt.damage, mt.owner, WEAPONS.meteorMarker.name, m.objectDamage);
    world.effects.ring(mt.x, mt.y, m.radius * 1.4, '#ffd23f', 0.6);
    world.effects.burst(mt.x, mt.y, { count: 40, speed: [200, 600], life: [0.6, 1.3], size: [3, 8], colors: mythicStyle('meteorMarker').colors, pop: 380, drag: 2 });
    world.effects.debris(mt.x, mt.y, [world.theme.groundDark, '#5a2a14', '#3a3640'], 30);
    Sound.play('meteorImpact', mt.x, mt.y);
    shakeNear(world, mt.x, mt.y, 30, 1500);
  }
  world.meteors = world.meteors.filter(mt => !mt.struck || world.time - mt.struckAt < 0.6);
}

function drawMeteors(ctx, world, view) {
  const m = WEAPONS.meteorMarker.meteor;
  for (const b of world.beacons) {
    const k = b.t / b.dur;
    const x = lerp(b.x0, b.x1, k);
    const y = lerp(b.y0, b.y1, k) - Math.sin(k * Math.PI) * 60;
    drawBeacon(ctx, x, y, world.time);
  }
  for (const mt of world.meteors) {
    if (mt.x < view.x0 - 900 || mt.x > view.x1 + 900 || mt.y < view.y0 - 900 || mt.y > view.y1 + 900) continue;
    if (mt.struck) {
      const k = (world.time - mt.struckAt) / 0.6;
      ctx.globalAlpha = 1 - k;
      ctx.fillStyle = '#2a1a14';
      circlePath(ctx, mt.x, mt.y, m.radius * 0.45);
      ctx.fill();
      ctx.globalAlpha = 1;
      continue;
    }
    const k = 1 - mt.timer / m.delay;
    // Warning: a pulsing red target with a shrinking countdown ring.
    ctx.save();
    ctx.globalAlpha = 0.18 + Math.sin(world.time * 14) * 0.08;
    circlePath(ctx, mt.x, mt.y, m.radius);
    ctx.fillStyle = '#ff3b2f';
    ctx.fill();
    ctx.globalAlpha = 0.9;
    ctx.setLineDash([18, 12]);
    ctx.strokeStyle = '#ff5a3d';
    ctx.lineWidth = 6;
    circlePath(ctx, mt.x, mt.y, m.radius);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeStyle = '#ffd23f';
    ctx.lineWidth = 5;
    circlePath(ctx, mt.x, mt.y, Math.max(4, m.radius * (1 - k)));
    ctx.stroke();
    ctx.restore();
    drawBeacon(ctx, mt.x, mt.y, world.time);
    // The meteor streaks in from the sky over the last part of the countdown.
    const fall = 0.6;
    if (mt.timer < fall) {
      const f = mt.timer / fall;
      const mx = mt.x - 500 * f;
      const my = mt.y - 900 * f;
      ctx.save();
      ctx.translate(mx, my);
      const ang = Math.atan2(900, 500);
      ctx.rotate(ang);
      const tail = ctx.createLinearGradient(-260, 0, 0, 0);
      tail.addColorStop(0, 'rgba(255, 122, 47, 0)');
      tail.addColorStop(1, 'rgba(255, 210, 63, 0.9)');
      ctx.fillStyle = tail;
      ctx.beginPath();
      ctx.moveTo(-260, -10);
      ctx.lineTo(0, -34);
      ctx.lineTo(0, 34);
      ctx.lineTo(-260, 10);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      circlePath(ctx, mx, my, 34);
      fillStroke(ctx, '#5a2a14', 4);
      ctx.fillStyle = '#ff7a2f';
      circlePath(ctx, mx - 8, my - 6, 9);
      ctx.fill();
      circlePath(ctx, mx + 10, my + 8, 6);
      ctx.fill();
    }
  }
}

function drawBeacon(ctx, x, y, time) {
  const blink = Math.sin(time * 18) > 0;
  ctx.fillStyle = 'rgba(0, 0, 0, 0.25)';
  ctx.beginPath();
  ctx.ellipse(x, y + 8, 10, 5, 0, 0, TAU);
  ctx.fill();
  roundRectPath(ctx, x - 7, y - 12, 14, 18, 3);
  fillStroke(ctx, '#3b3f4a', 2.5);
  rod(ctx, x, y - 12, x + 4, y - 24, 1.5, '#7d8696');
  circlePath(ctx, x + 4, y - 26, 4);
  fillStroke(ctx, blink ? '#ff3b2f' : '#7a1a14', 2);
  if (blink) {
    ctx.globalAlpha = 0.35;
    circlePath(ctx, x + 4, y - 26, 12);
    ctx.fillStyle = '#ff3b2f';
    ctx.fill();
    ctx.globalAlpha = 1;
  }
}

// ---- Ricochet Disc Launcher ----

// Bounces a disc off the surface it just hit. Returns false when it has no bounces left.
function bounceDisc(world, b, ob, x, y) {
  if (b.bounces <= 0) return false;
  b.bounces--;
  const sx = Math.sign(b.vx) * 10;
  const sy = Math.sign(b.vy) * 10;
  const blockedX = !!solidAt(world.map, x + sx, y);
  const blockedY = !!solidAt(world.map, x, y + sy);
  if (blockedX) b.vx = -b.vx;
  if (blockedY) b.vy = -b.vy;
  if (!blockedX && !blockedY) {
    b.vx = -b.vx;
    b.vy = -b.vy;
  }
  // Every bounce can hit the same people again.
  b.hitSet.clear();
  damageObstacle(world, ob, b.damage * (WEAPONS.discLauncher.objectDamage || 0.5), b.owner);
  world.effects.sparks(x, y, Math.atan2(b.vy, b.vx));
  Sound.play('discBounce', x, y);
  return true;
}

function drawDisc(ctx, b, time) {
  ctx.save();
  ctx.translate(b.x, b.y);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.2)';
  ctx.beginPath();
  ctx.ellipse(3, 10, 13, 6, 0, 0, TAU);
  ctx.fill();
  ctx.rotate(time * 30);
  ctx.globalAlpha = 0.35;
  circlePath(ctx, 0, 0, 19);
  ctx.fillStyle = '#ffe066';
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.beginPath();
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * TAU;
    const r = i % 2 ? 11 : 15;
    ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  ctx.closePath();
  fillStroke(ctx, '#dfe3ec', 2.5);
  circlePath(ctx, 0, 0, 5);
  fillStroke(ctx, '#ff9b3d', 2);
  ctx.restore();
}

// ---- Drone Launcher ----

function spawnDrone(world, ch, item, stats) {
  const d = stats.drone;
  const count = world.drones.filter(dr => dr.owner === ch).length;
  world.drones.push({
    owner: ch, x: ch.x + Math.cos(ch.aim) * 40, y: ch.y + Math.sin(ch.aim) * 40,
    until: world.time + d.life, cool: 0.6, phase: count * Math.PI + rand(0, 1), aim: ch.aim, target: null,
    damage: getWeaponStats(item.weaponId, item.tier).damage, recoil: 0, spin: 0,
  });
  world.effects.ring(ch.x, ch.y, 60, mythicStyle('droneLauncher').color, 0.3);
  Sound.play('droneDeploy', ch.x, ch.y);
}

function hasActiveDrone(world, ch) {
  return (world.drones || []).some(d => d.owner === ch);
}

function updateDrones(world, dt) {
  const cfg = WEAPONS.droneLauncher.drone;
  for (const d of world.drones) {
    d.spin += dt * 50;
    d.recoil = Math.max(0, d.recoil - dt * 6);
    const o = d.owner;
    if (!o.alive || world.time >= d.until) {
      d.dead = true;
      world.effects.burst(d.x, d.y, { count: 14, speed: [60, 220], life: [0.3, 0.6], size: [3, 6], colors: mythicStyle('droneLauncher').colors, shape: 'square', drag: 3 });
      world.effects.smoke(d.x, d.y, 4);
      Sound.play('break', d.x, d.y);
      continue;
    }
    // Hover near the owner's shoulder, circling slowly.
    d.phase += dt * 0.9;
    const hx = o.x + Math.cos(d.phase) * cfg.orbit;
    const hy = o.y + Math.sin(d.phase) * cfg.orbit - 20;
    const ease = Math.min(1, dt * 5);
    d.x += (hx - d.x) * ease;
    d.y += (hy - d.y) * ease;
    // Shoot the nearest enemy it can see.
    d.cool -= dt;
    let best = null;
    let bestD = cfg.range;
    for (const c of world.charBuckets.query(d.x, d.y, cfg.range)) {
      if (c === o || !c.alive || !c.isGrounded() || sameTeam(c, o)) continue;
      const dd = dist(d.x, d.y, c.x, c.y);
      if (dd < bestD && canSee(world, d, c, cfg.range)) {
        bestD = dd;
        best = c;
      }
    }
    d.target = best;
    if (!best) continue;
    d.aim = angleTo(d.x, d.y, best.x + best.vx * (bestD / cfg.bulletSpeed) * 0.6, best.y + best.vy * (bestD / cfg.bulletSpeed) * 0.6);
    if (d.cool > 0) continue;
    d.cool = 1 / cfg.fireRate;
    d.recoil = 1;
    const a = d.aim + rand(-0.05, 0.05);
    world.bullets.push({
      x: d.x, y: d.y, vx: Math.cos(a) * cfg.bulletSpeed, vy: Math.sin(a) * cfg.bulletSpeed,
      speed: cfg.bulletSpeed, travelled: 0, range: cfg.range * 1.1, damage: d.damage,
      owner: o, weaponId: 'droneLauncher', tier: MYTHIC, kind: 'bullet', ox: d.x, oy: d.y,
      explosive: false, splash: 0, spin: 0, trail: 0,
    });
    world.effects.muzzleFlash(d.x + Math.cos(a) * 14, d.y + Math.sin(a) * 14, a, 6, '#5dff9b');
    Sound.play('droneShot', d.x, d.y);
    addShotPing(world, d.x, d.y);
  }
  world.drones = world.drones.filter(d => !d.dead);
}

function drawDrones(ctx, world, view) {
  for (const d of world.drones) {
    if (d.x < view.x0 - 60 || d.x > view.x1 + 60 || d.y < view.y0 - 60 || d.y > view.y1 + 60) continue;
    const bob = Math.sin(world.time * 6 + d.phase) * 3;
    ctx.fillStyle = 'rgba(0, 0, 0, 0.22)';
    ctx.beginPath();
    ctx.ellipse(d.x, d.y + 34, 18, 7, 0, 0, TAU);
    ctx.fill();
    ctx.save();
    ctx.translate(d.x, d.y + bob);
    const left = d.until - world.time;
    if (left < 3 && Math.sin(world.time * 16) > 0) ctx.globalAlpha = 0.6;
    for (const [ax, ay] of [[-13, -13], [13, -13], [-13, 13], [13, 13]]) {
      rod(ctx, 0, 0, ax, ay, 2.5, '#3b3f4a');
      ctx.globalAlpha *= 0.5;
      circlePath(ctx, ax, ay, 9);
      ctx.fillStyle = '#dfe3ec';
      ctx.fill();
      ctx.globalAlpha = left < 3 && Math.sin(world.time * 16) > 0 ? 0.6 : 1;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(ax - Math.cos(d.spin) * 9, ay - Math.sin(d.spin) * 9);
      ctx.lineTo(ax + Math.cos(d.spin) * 9, ay + Math.sin(d.spin) * 9);
      ctx.stroke();
    }
    circlePath(ctx, 0, 0, 10);
    fillStroke(ctx, '#2d3039', 3);
    ctx.strokeStyle = tierColor(MYTHIC);
    ctx.lineWidth = 2;
    circlePath(ctx, 0, 0, 7);
    ctx.stroke();
    // A little gun barrel and eye that track the target.
    ctx.rotate(d.aim);
    piece(ctx, 4 - d.recoil * 3, -2.5, 12, 5, '#4f5563', 1.5);
    circlePath(ctx, 3, 0, 3);
    ctx.fillStyle = d.target ? '#ff3b2f' : '#5dff9b';
    ctx.fill();
    ctx.restore();
    ctx.globalAlpha = 1;
  }
}

// ---- Shared drawing for Mythic effects ----

function drawMythicFx(ctx, world, view) {
  for (const f of world.mythicFx) {
    if (f.x < view.x0 - 300 || f.x > view.x1 + 300 || f.y < view.y0 - 600 || f.y > view.y1 + 300) continue;
    const k = (world.time - f.start) / f.life;
    if (k < 0 || k > 1) continue;
    ctx.save();
    ctx.translate(f.x, f.y);
    switch (f.type) {
      case 'nova': {
        // An icy ring of spikes bursting outward.
        ctx.globalAlpha = 1 - k;
        const r = f.radius * Math.min(1, k * 3);
        ctx.fillStyle = 'rgba(191, 230, 255, 0.3)';
        circlePath(ctx, 0, 0, r);
        ctx.fill();
        for (let i = 0; i < 14; i++) {
          const a = (i / 14) * TAU;
          ctx.beginPath();
          ctx.moveTo(Math.cos(a - 0.12) * r * 0.75, Math.sin(a - 0.12) * r * 0.75);
          ctx.lineTo(Math.cos(a) * r * 1.05, Math.sin(a) * r * 1.05);
          ctx.lineTo(Math.cos(a + 0.12) * r * 0.75, Math.sin(a + 0.12) * r * 0.75);
          ctx.closePath();
          fillStroke(ctx, i % 2 ? '#ffffff' : '#bfe6ff', 2);
        }
        break;
      }
      case 'iceSpikes':
        ctx.globalAlpha = 1 - k;
        for (let i = 0; i < 7; i++) {
          const a = (i / 7) * TAU + 0.3;
          const len = 30 + (i % 3) * 14;
          ctx.save();
          ctx.rotate(a);
          ctx.beginPath();
          ctx.moveTo(6, -7);
          ctx.lineTo(6 + len * Math.min(1, k * 5), 0);
          ctx.lineTo(6, 7);
          ctx.closePath();
          fillStroke(ctx, '#dff1ff', 2);
          ctx.restore();
        }
        break;
      case 'implode': {
        ctx.globalAlpha = 1 - k * 0.5;
        const r = 70 * (1 - k);
        ctx.strokeStyle = f.color;
        ctx.lineWidth = 6;
        for (let i = 0; i < 3; i++) {
          ctx.beginPath();
          ctx.arc(0, 0, Math.max(1, r * (1 - i * 0.25)), k * 10 + i, k * 10 + i + 3.5);
          ctx.stroke();
        }
        circlePath(ctx, 0, 0, Math.max(1, 10 * (1 - k)));
        ctx.fillStyle = '#0c0614';
        ctx.fill();
        break;
      }
      case 'pillar': {
        ctx.globalAlpha = 1 - k;
        const h = 260 * Math.min(1, k * 4);
        const grad = ctx.createLinearGradient(0, 0, 0, -h);
        grad.addColorStop(0, 'rgba(255, 210, 63, 0.95)');
        grad.addColorStop(0.5, 'rgba(255, 122, 47, 0.7)');
        grad.addColorStop(1, 'rgba(255, 122, 47, 0)');
        ctx.fillStyle = grad;
        const w = 30 * (1 - k * 0.6);
        ctx.fillRect(-w, -h, w * 2, h);
        break;
      }
      case 'halves':
        // Sliced clean in two: the halves slide apart and fade.
        ctx.rotate(f.angle);
        ctx.globalAlpha = 1 - k;
        for (const s of [-1, 1]) {
          ctx.save();
          ctx.translate(0, s * 30 * k);
          ctx.rotate(s * k * 0.8);
          ctx.beginPath();
          ctx.arc(0, 0, f.r, s > 0 ? 0 : Math.PI, s > 0 ? Math.PI : TAU);
          ctx.closePath();
          fillStroke(ctx, f.color, 3.5);
          ctx.restore();
        }
        break;
      case 'rays':
        ctx.globalAlpha = 1 - k;
        ctx.rotate(k * 2);
        for (let i = 0; i < 10; i++) {
          ctx.rotate(TAU / 10);
          ctx.fillStyle = `hsl(${(i * 36 + world.time * 300) % 360}, 95%, 62%)`;
          ctx.beginPath();
          ctx.moveTo(0, -4);
          ctx.lineTo(160 * Math.min(1, k * 4), 0);
          ctx.lineTo(0, 4);
          ctx.closePath();
          ctx.fill();
        }
        break;
      default:
        break;
    }
    ctx.restore();
  }
  ctx.globalAlpha = 1;
}

// Ice block over a frozen character, drawn in their body frame by characterModels.js.
function drawFrozenOverlay(ctx, r, time, left) {
  const wobble = left < 0.4 ? Math.sin(time * 60) * 1.5 : 0;
  ctx.save();
  ctx.translate(wobble, 0);
  roundRectPath(ctx, -r - 7, -r - 7, (r + 7) * 2, (r + 7) * 2, 8);
  ctx.fillStyle = 'rgba(191, 230, 255, 0.55)';
  ctx.fill();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.7)';
  ctx.beginPath();
  ctx.moveTo(-r - 2, -r + 4);
  ctx.lineTo(-r + 10, -r - 2);
  ctx.lineTo(-r + 4, -r + 14);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(124, 196, 255, 0.9)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(r * 0.2, -r - 6);
  ctx.lineTo(r * 0.05, -r * 0.3);
  ctx.lineTo(r * 0.4, r * 0.1);
  ctx.stroke();
  ctx.restore();
}

// Shakes the camera for blasts near whoever you are watching.
function shakeNear(world, x, y, amount, range = 1000) {
  const f = world.focus;
  if (!f) return;
  const d = dist(x, y, f.x, f.y);
  if (d < range) world.camera.shake(amount * (1 - d / range));
}

// One update for every Mythic system, called from the game loop.
function updateMythics(world, dt) {
  updateMythicHolders(world, dt);
  updateGravityWells(world, dt);
  updateMeteors(world, dt);
  updateDrones(world, dt);
  world.mythicFx = world.mythicFx.filter(f => world.time - f.start < f.life);
}

// Drawn with the world, above characters and bullets.
function drawMythics(ctx, world, view) {
  drawGravityWells(ctx, world, view);
  drawMythicFx(ctx, world, view);
  drawMeteors(ctx, world, view);
  drawDrones(ctx, world, view);
}
