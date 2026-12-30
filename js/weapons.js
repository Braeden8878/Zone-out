// Weapon stats by rarity, firing, projectiles, melee hits, grenades, clouds and explosions.

const statsCache = new Map();

function getWeaponStats(weaponId, tier) {
  let tiers = statsCache.get(weaponId);
  if (!tiers) statsCache.set(weaponId, (tiers = {}));
  if (!tiers[tier]) {
    const base = WEAPONS[weaponId];
    // `exact` weapons keep their numbers at any rarity.
    const rarity = base.exact ? RARITIES[0] : RARITIES[tier];
    tiers[tier] = {
      ...base,
      damage: Math.round(base.damage * rarity.damage),
      reload: +(base.reload * rarity.reload).toFixed(2),
      // Ultimate specials keep their exact mag, so their charge counts stay as described.
      mag: base.ultimate || base.exact ? base.mag : Math.max(base.mag, Math.round(base.mag * rarity.mag)),
    };
  }
  return tiers[tier];
}

// Rough "how good is this gun" number that bots use to compare weapons: the damage it can put
// out over a few seconds from a full magazine (reloads included, and only some of a shotgun's
// pellets landing), plus its rarity.
function weaponPower(item) {
  const s = getWeaponStats(item.weaponId, item.tier);
  if (s.botValue) return s.botValue + item.tier * 4;
  const pellets = s.pellets > 1 ? s.pellets * 0.6 : 1;
  const perShot = s.damage * pellets * (s.burst || 1) + (s.splash ? s.damage * 0.5 : 0);
  const rate = Math.min(s.fireRate, 8);
  const span = 3;
  const shots = s.mag >= rate * span ? rate * span : s.mag + Math.max(0, span - s.mag / rate - s.reload) * rate;
  return perShot * (shots / span) * 0.1 + item.tier * 4;
}

// What a bot thinks a gun is worth keeping (picking up, swapping, looting): its power, and any
// Mythic is worth more than any ordinary gun, so bots never swap one away.
function carryValue(item) {
  return weaponPower(item) + (item.tier === MYTHIC ? 20 : 0);
}

// Characters draw their gun mirrored when aiming left so it never hangs upside down.
function weaponFlip(ch) {
  return Math.cos(ch.aim) < 0 ? -1 : 1;
}

function muzzlePoint(ch) {
  const item = ch.currentWeapon();
  const info = MODEL_INFO[modelIdOf(item)];
  const along = ch.radius * 0.55 + info.muzzle[0];
  const side = info.muzzle[1] * weaponFlip(ch);
  return {
    x: ch.x + Math.cos(ch.aim) * along - Math.sin(ch.aim) * side,
    y: ch.y + Math.sin(ch.aim) * along + Math.cos(ch.aim) * side,
  };
}

function ejectPoint(ch, info) {
  const along = ch.radius * 0.55 + info.eject[0];
  const side = info.eject[1] * weaponFlip(ch);
  return {
    x: ch.x + Math.cos(ch.aim) * along - Math.sin(ch.aim) * side,
    y: ch.y + Math.sin(ch.aim) * along + Math.cos(ch.aim) * side,
  };
}

// Fires one shot (or one pellet volley). `charge` is the bow draw, 0..1.
function fireWeapon(world, ch, item, charge = 1) {
  ch.lastFire = world.time;
  const stats = getWeaponStats(item.weaponId, item.tier);
  const muzzle = muzzlePoint(ch);
  // Projectiles start from the body when the muzzle pokes through a wall or a closed door,
  // so a gun pressed against a door can't shoot out the other side.
  const start = segmentBlocked(world.map, ch.x, ch.y, muzzle.x, muzzle.y) ? { x: ch.x, y: ch.y } : muzzle;
  const moving = Math.hypot(ch.vx, ch.vy) > 40 ? 1.35 : 1;
  const kind = stats.projectile || 'bullet';
  let damage = stats.damage;
  let range = stats.range;
  let speedScale = 1;
  if (kind === 'arrow') {
    damage = Math.round(stats.damage * (0.3 + 0.7 * charge));
    range = stats.range * (0.35 + 0.65 * charge);
    speedScale = 0.6 + 0.4 * charge;
  }
  // Character traits (CHARACTERS in config.js): Medics hit a little softer, Brawlers' shots fall
  // short sooner, Marksmen aim tighter with precision guns and looser with close range ones.
  damage *= trait(ch, 'damage');
  range *= trait(ch, 'range');
  const spread = stats.spread * spreadTrait(ch, item.weaponId);
  ch.opening = null;
  if (kind === 'rail') {
    fireRail(world, ch, item, start, stats);
  }
  // The beacon and the drone aren't bullets: they are placed in the world.
  const placed = kind === 'beacon' || kind === 'drone';
  if (kind === 'beacon') throwBeacon(world, ch, item, stats);
  if (kind === 'drone') spawnDrone(world, ch, item, stats);
  for (let i = 0; i < stats.pellets && kind !== 'rail' && !placed; i++) {
    const angle = ch.aim + rand(-spread, spread) * moving;
    const speed = stats.bulletSpeed * speedScale * (stats.pellets > 1 ? rand(0.9, 1.1) : 1);
    world.bullets.push({
      x: start.x, y: start.y,
      vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
      speed, travelled: 0, range, damage,
      owner: ch, weaponId: item.weaponId, tier: item.tier, kind, ox: start.x, oy: start.y,
      explosive: !!stats.explosive, splash: stats.splash || 0, spin: rand(0, TAU), trail: 0,
      bounces: stats.bounces || 0, hitSet: kind === 'disc' ? new Set() : null,
    });
  }
  if (isMythicItem(item)) mythicFired(world, ch, item, muzzle);
  // Shotguns: a cone of sparks and a puff of smoke from the muzzle.
  if (stats.blastSmoke) {
    world.effects.burst(muzzle.x, muzzle.y, { count: 10, angle: ch.aim, spread: stats.spread * 1.6, speed: [300, 700], life: [0.08, 0.2], size: [2, 4], colors: ['#ffe08a', '#ffb347', '#ffffff'], drag: 6 });
    world.effects.burst(muzzle.x, muzzle.y, { count: 4, angle: ch.aim, spread: 0.5, speed: [40, 140], life: [0.5, 0.9], size: [8, 14], colors: ['#d8d4dd', '#b9b4c0'], shape: 'smoke', drag: 2.5 });
  }
  if (stats.flash) world.effects.muzzleFlash(muzzle.x, muzzle.y, ch.aim, stats.flash, isMythicItem(item) ? RARITIES[MYTHIC].color : null);
  const info = MODEL_INFO[item.weaponId];
  if (stats.casing && info.eject) {
    const p = ejectPoint(ch, info);
    world.effects.casing(p.x, p.y, ch.aim + (Math.PI / 2) * weaponFlip(ch), stats.casing);
  }
  if (stats.silent) {
    if (ch === world.focus || dist(ch.x, ch.y, world.focus.x, world.focus.y) < 320) Sound.gun(item, ch.x, ch.y);
  } else {
    Sound.gun(item, ch.x, ch.y);
    addShotPing(world, ch.x, ch.y);
    addNoise(world, ch.x, ch.y, 'shot', ch);
  }
  ch.recoil = 1;
  // Screen shake and a small kick back from the aim, both scaled by how hard the gun hits.
  if (ch === world.focus) {
    world.camera.shake(stats.shake);
    world.camera.kick(ch.aim, stats.shake * 1.4);
  }
}

// ---- Mythic specials ----

// The railgun hits instantly along a straight line, through walls and everyone in the way.
function fireRail(world, ch, item, start, base) {
  const dx = Math.cos(ch.aim);
  const dy = Math.sin(ch.aim);
  const stats = { ...base, damage: base.damage * trait(ch, 'damage'), range: base.range * trait(ch, 'range') };
  const end = { x: start.x + dx * stats.range, y: start.y + dy * stats.range };
  for (const other of world.characters) {
    if (other === ch || !other.isGrounded()) continue;
    const along = (other.x - start.x) * dx + (other.y - start.y) * dy;
    if (along < 0 || along > stats.range) continue;
    const side = Math.abs((other.x - start.x) * dy - (other.y - start.y) * dx);
    if (side > other.radius + 6) continue;
    damageCharacter(world, other, stats.damage, ch, stats.name);
    world.effects.blood(other.x, other.y, ch.aim, other.shield > 0 ? '#7cc4ff' : other.color);
  }
  lineHitsBoss(world, ch, start, dx, dy, stats.range, stats.damage, stats.name);
  const struck = new Set();
  for (let d = 0; d < stats.range; d += 24) {
    const x = start.x + dx * d;
    const y = start.y + dy * d;
    const ob = solidAt(world.map, x, y);
    if (!ob || struck.has(ob)) continue;
    struck.add(ob);
    damageObstacle(world, ob, stats.damage * stats.objectDamage, ch);
    world.effects.sparks(x, y, ch.aim + Math.PI);
  }
  world.effects.beam([start, end], '#7cf3ff', 9, 0.35);
}

// Lightning jumps from the first person it hits to the nearest people around them.
function chainLightning(world, b, first) {
  const stats = WEAPONS[b.weaponId];
  const points = [{ x: b.ox, y: b.oy }, { x: first.x, y: first.y }];
  const hit = new Set([first, b.owner]);
  let from = first;
  let damage = b.damage;
  for (let i = 0; i < stats.chain.jumps; i++) {
    damage *= stats.chain.falloff;
    let next = null;
    let best = stats.chain.range;
    for (const c of world.charBuckets.query(from.x, from.y, stats.chain.range)) {
      if (hit.has(c) || !c.isGrounded()) continue;
      const d = dist(from.x, from.y, c.x, c.y);
      if (d < best && hasLineOfSight(world.map, from.x, from.y, c.x, c.y)) {
        best = d;
        next = c;
      }
    }
    if (!next) break;
    hit.add(next);
    damageCharacter(world, next, damage, b.owner, stats.name);
    points.push({ x: next.x, y: next.y });
    from = next;
  }
  world.effects.lightning(points, '#9fe8ff');
  world.effects.sparkle(first.x, first.y, ['#9fe8ff', '#ffffff'], 8);
}

function spawnVortex(world, b, x, y) {
  const v = WEAPONS[b.weaponId].vortex;
  world.vortices.push({ x, y, time: v.time, total: v.time, radius: v.radius, pull: v.pull, dps: v.dps, splash: v.splash, damage: b.damage, owner: b.owner, tick: 0, spin: 0 });
  Sound.play('vortex', x, y);
}

// Black holes drag in players and loot, hurt anyone inside, then collapse in a blast.
function updateVortices(world, dt) {
  for (const v of world.vortices) {
    v.time -= dt;
    v.spin += dt * 6;
    v.tick -= dt;
    const hurt = v.tick <= 0;
    if (hurt) v.tick = 0.5;
    for (const ch of world.charBuckets.query(v.x, v.y, v.radius)) {
      if (!ch.isGrounded()) continue;
      const d = dist(ch.x, ch.y, v.x, v.y);
      if (d > v.radius) continue;
      const k = 1 - d / v.radius;
      ch.vx += ((v.x - ch.x) / (d || 1)) * v.pull * k * dt * 8;
      ch.vy += ((v.y - ch.y) / (d || 1)) * v.pull * k * dt * 8;
      if (hurt) damageCharacter(world, ch, v.dps * 0.5, v.owner, 'Singularity Launcher');
    }
    for (const gi of world.itemBuckets.query(v.x, v.y, v.radius)) {
      gi.vx += (v.x - gi.x) * dt * 6;
      gi.vy += (v.y - gi.y) * dt * 6;
    }
    if (Math.random() < dt * 30) {
      const a = rand(0, TAU);
      const r = v.radius * rand(0.6, 1);
      world.effects.burst(v.x + Math.cos(a) * r, v.y + Math.sin(a) * r, {
        count: 1, angle: a + Math.PI + 0.9, spread: 0.2, speed: [180, 300], life: [0.4, 0.6], size: [3, 6],
        colors: ['#b77dff', '#5a2a9a', '#ffffff'], drag: 1,
      });
    }
    if (v.time <= 0) {
      queueExplosion(world, v.x, v.y, v.splash, v.damage, v.owner, 'Singularity Launcher', WEAPONS.singularity.objectDamage);
      world.effects.ring(v.x, v.y, v.splash * 1.3, '#d9b8ff', 0.5);
    }
  }
  world.vortices = world.vortices.filter(v => v.time > 0);
}

function drawVortices(ctx, world, view) {
  for (const v of world.vortices) {
    if (v.x < view.x0 - v.radius || v.x > view.x1 + v.radius || v.y < view.y0 - v.radius || v.y > view.y1 + v.radius) continue;
    const grow = Math.min(1, (v.total - v.time) * 4);
    const collapse = Math.min(1, v.time * 2.5);
    const r = v.radius * grow;
    ctx.save();
    ctx.translate(v.x, v.y);
    ctx.globalAlpha = 0.18 * collapse;
    circlePath(ctx, 0, 0, r);
    ctx.fillStyle = '#7d3cff';
    ctx.fill();
    ctx.globalAlpha = 0.8 * collapse;
    ctx.lineWidth = 4;
    for (let i = 0; i < 3; i++) {
      ctx.strokeStyle = i % 2 ? '#d9b8ff' : '#9b5cff';
      ctx.beginPath();
      for (let s = 0; s <= 24; s++) {
        const k = s / 24;
        const a = v.spin + i * (TAU / 3) + k * 4;
        const rr = r * (1 - k) * 0.9 + 14;
        ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
      }
      ctx.stroke();
    }
    ctx.globalAlpha = collapse;
    circlePath(ctx, 0, 0, Math.max(1, 22 * grow + Math.sin(world.time * 20) * 2));
    fillStroke(ctx, '#0c0614', 4);
    ctx.strokeStyle = '#d9b8ff';
    ctx.lineWidth = 2;
    circlePath(ctx, 0, 0, Math.max(1, 27 * grow));
    ctx.stroke();
    ctx.restore();
  }
  ctx.globalAlpha = 1;
}

// Gunshots show up briefly on the minimap, like hearing them in the distance.
function addShotPing(world, x, y) {
  if (!world.focus || distSq(x, y, world.focus.x, world.focus.y) > 3200 * 3200) return;
  const last = world.shotPings[world.shotPings.length - 1];
  if (last && world.time - last.time < 0.15 && distSq(x, y, last.x, last.y) < 200 * 200) return;
  world.shotPings.push({ x, y, time: world.time });
  if (world.shotPings.length > 40) world.shotPings.shift();
}

function updateBullets(world, dt) {
  const step = 18;
  const alive = [];
  for (const b of world.bullets) {
    const move = b.speed * dt;
    const steps = Math.ceil(move / step);
    const sx = (b.vx * dt) / steps;
    const sy = (b.vy * dt) / steps;
    let hit = false;
    for (let i = 0; i < steps && !hit; i++) {
      const px = b.x;
      const py = b.y;
      // Read the velocity every step: a bouncing disc changes direction mid-frame.
      b.x += b.bounces !== undefined && b.kind === 'disc' ? (b.vx * dt) / steps : sx;
      b.y += b.bounces !== undefined && b.kind === 'disc' ? (b.vy * dt) / steps : sy;
      b.travelled += move / steps;
      hit = bulletHitsObstacle(world, b, px, py) || bulletHitsCharacter(world, b) || bulletHitsBoss(world, b);
      if (!hit && b.travelled >= b.range) {
        bulletRunsOut(world, b);
        hit = true;
      }
    }
    if (!hit) {
      if (b.kind === 'rocket') rocketTrail(world, b, dt);
      alive.push(b);
    } else if (b.kind === 'bullet') {
      world.effects.tracerFade(b);
    }
  }
  world.bullets = alive;
}

function rocketTrail(world, b, dt) {
  b.trail -= dt;
  if (b.trail > 0) return;
  b.trail = 0.02;
  const back = Math.atan2(-b.vy, -b.vx);
  world.effects.burst(b.x + Math.cos(back) * 16, b.y + Math.sin(back) * 16, {
    count: 1, angle: back, spread: 0.4, speed: [20, 60], life: [0.5, 0.9], size: [7, 12],
    colors: ['#d8d4dd', '#b9b4c0', '#ffb36b'], shape: 'smoke', drag: 1.5,
  });
}

// What happens when a projectile reaches the end of its range without hitting anything.
function bulletRunsOut(world, b) {
  if (b.kind === 'lightning') world.effects.lightning([{ x: b.ox, y: b.oy }, { x: b.x, y: b.y }], '#9fe8ff');
  else if (b.kind === 'singularity') spawnVortex(world, b, b.x, b.y);
  else if (b.kind === 'frost') frostNova(world, b, b.x, b.y);
  else if (b.kind === 'gravity') spawnGravityWell(world, b, b.x, b.y);
  else if (b.kind === 'disc') world.effects.sparks(b.x, b.y, Math.atan2(b.vy, b.vx));
  else if (b.explosive) explodeBullet(world, b);
  else if (b.kind === 'hive') burstHive(world, b, b.x, b.y);
  else if (b.kind === 'arrow' || b.kind === 'bolt') world.effects.debris(b.x, b.y, [world.theme.groundDark, '#a0663a'], 4);
  else if (b.kind === 'snowball') world.effects.burst(b.x, b.y, { count: 8, speed: [40, 140], life: [0.3, 0.5], size: [3, 6], colors: ['#ffffff', '#dff1ff'], drag: 5 });
}

function bulletHitsCharacter(world, b) {
  for (const ch of world.charBuckets.query(b.x, b.y, 40)) {
    // Bullets pass through your own teammates.
    if (!ch.isGrounded() || ch === b.owner || sameTeam(ch, b.owner)) continue;
    const r = ch.radius + 3;
    if (distSq(b.x, b.y, ch.x, ch.y) > r * r) continue;
    if (b.explosive) {
      explodeBullet(world, b);
      return true;
    }
    if (b.kind === 'singularity') {
      spawnVortex(world, b, b.x, b.y);
      return true;
    }
    if (b.kind === 'frost') {
      frostNova(world, b, b.x, b.y);
      return true;
    }
    if (b.kind === 'gravity') {
      spawnGravityWell(world, b, b.x, b.y);
      return true;
    }
    // (The dev-only Minigun Sniper shows up as the gun it passes for.)
    const source = WEAPONS[publicWeaponId(b.weaponId)].name;
    // Discs slice straight through people, hitting each one once per bounce.
    if (b.kind === 'disc') {
      if (b.hitSet.has(ch)) continue;
      b.hitSet.add(ch);
      damageCharacter(world, ch, b.damage, b.owner, source);
      world.effects.blood(b.x, b.y, Math.atan2(b.vy, b.vx), ch.shield > 0 ? '#7cc4ff' : ch.color);
      Sound.play('discHit', b.x, b.y);
      continue;
    }
    if (b.kind === 'shrink') {
      damageCharacter(world, ch, b.damage, b.owner, source);
      if (ch.alive) shrinkTarget(world, ch, WEAPONS[b.weaponId]);
      return true;
    }
    if (b.kind === 'lightning') {
      damageCharacter(world, ch, b.damage, b.owner, source);
      chainLightning(world, b, ch);
      return true;
    }
    const stats = WEAPONS[b.weaponId];
    let falloff = b.kind === 'bullet' && b.travelled > b.range * 0.7 ? 0.8 : 1;
    // Shotgun pellets hit hardest point blank and fade the further they fly.
    if (stats.pointBlank) {
      const pb = stats.pointBlank;
      falloff = b.travelled <= pb.full ? 1 : lerp(1, pb.min, clamp((b.travelled - pb.full) / (b.range - pb.full), 0, 1));
    }
    damageCharacter(world, ch, b.damage * falloff, b.owner, source);
    // Shotguns shove harder than the usual cap (but still only so far).
    if (stats.knockback && ch.alive) {
      const k = stats.knockback * falloff;
      ch.kbx += (b.vx / b.speed) * k;
      ch.kby += (b.vy / b.speed) * k;
      const cap = CONFIG.maxHitShove + stats.knockback * 4;
      const kb = Math.hypot(ch.kbx, ch.kby);
      if (kb > cap) {
        ch.kbx *= cap / kb;
        ch.kby *= cap / kb;
      }
    }
    if (b.kind === 'snowball') {
      ch.slowUntil = world.time + stats.slow.time;
      world.effects.burst(b.x, b.y, { count: 12, speed: [60, 200], life: [0.3, 0.6], size: [3, 7], colors: ['#ffffff', '#dff1ff', '#bfe6ff'], drag: 4 });
    } else if (b.kind === 'dart') {
      ch.poison = { dps: stats.poison.dps, until: world.time + stats.poison.time, attacker: b.owner, tick: 0.5, source };
      world.effects.burst(b.x, b.y, { count: 6, speed: [30, 120], life: [0.3, 0.6], size: [3, 5], colors: ['#8fcf4a', '#c6f08a'], drag: 4 });
    } else if (b.kind === 'hive') {
      burstHive(world, b, b.x, b.y);
    } else {
      world.effects.blood(b.x, b.y, Math.atan2(b.vy, b.vx), ch.shield > 0 ? '#7cc4ff' : ch.color);
    }
    // The shooter and the target already hear their own hit sounds; everyone else hears a thud.
    if (b.owner !== world.player && ch !== world.player) Sound.play('impact_body', b.x, b.y);
    return true;
  }
  return false;
}

// Tests the whole step the bullet just moved, so it can never skip over a thin wall or door.
function bulletHitsObstacle(world, b, px, py) {
  const hitInfo = firstSolidOnSegment(world.map, px, py, b.x, b.y);
  if (!hitInfo) return false;
  const ob = hitInfo.ob;
  // Back the bullet up to just before the surface it hit.
  const t = Math.max(0, hitInfo.t - 0.02);
  b.x = px + (b.x - px) * t;
  b.y = py + (b.y - py) * t;
  const bx = b.x;
  const by = b.y;
  if (b.kind === 'disc') {
    // A bounce keeps the disc flying; out of bounces, it breaks on the wall.
    if (bounceDisc(world, b, ob, bx, by)) return false;
    damageObstacle(world, ob, b.damage, b.owner);
    world.effects.sparks(bx, by, Math.atan2(-b.vy, -b.vx));
  } else if (b.kind === 'frost') {
    frostNova(world, b, bx, by);
  } else if (b.kind === 'gravity') {
    spawnGravityWell(world, b, bx, by);
  } else if (b.explosive) {
    explodeBullet(world, b);
  } else if (b.kind === 'singularity') {
    spawnVortex(world, b, bx, by);
  } else if (b.kind === 'lightning') {
    damageObstacle(world, ob, b.damage, b.owner);
    world.effects.lightning([{ x: b.ox, y: b.oy }, { x: bx, y: by }], '#9fe8ff');
    world.effects.sparks(bx, by, Math.atan2(-b.vy, -b.vx));
  } else if (b.kind === 'hive') {
    burstHive(world, b, bx, by);
  } else {
    damageObstacle(world, ob, b.damage, b.owner);
    if (b.kind === 'snowball') bulletRunsOut(world, { ...b, x: bx, y: by });
    else bulletImpact(world, ob, bx, by, Math.atan2(-b.vy, -b.vx));
  }
  return true;
}

// What an obstacle is made of, for impact sounds and the bits that fly off it.
function obstacleMaterial(ob, map) {
  switch (ob.kind) {
    case 'rock':
    case 'lighthouse':
      return 'stone';
    case 'barrel':
    case 'car':
    case 'rail':
      return 'metal';
    case 'snowman':
      return 'snow';
    case 'cactus':
    case 'bush':
      return 'plant';
    case 'door':
      return 'wood';
    case 'wall': {
      const floor = (THEME_SURFACES[map.themeId] || [])[1];
      return floor === 'metal' ? 'metal' : floor === 'stone' ? 'stone' : 'wood';
    }
    default:
      return 'wood';
  }
}

function bulletImpact(world, ob, x, y, angle) {
  const material = obstacleMaterial(ob, world.map);
  world.effects.impact(x, y, angle, material, ob);
  Sound.play(`impact_${material}`, x, y);
}

function explodeBullet(world, b) {
  const stats = getWeaponStats(b.weaponId, b.tier);
  queueExplosion(world, b.x - b.vx * 0.006, b.y - b.vy * 0.006, b.splash, stats.damage * trait(b.owner, 'damage'), b.owner, stats.name, stats.objectDamage);
}

function burstHive(world, b, x, y) {
  const cloud = WEAPONS[b.weaponId].cloud;
  spawnCloud(world, x, y, 'bees', cloud.radius, cloud.time, b.owner, { dps: cloud.dps * RARITIES[b.tier].damage, source: WEAPONS[b.weaponId].name });
  world.effects.debris(x, y, ['#f2b632', '#8a5a2b'], 10);
  Sound.play('hive', x, y);
}

// Explosions run at the start of the next frame, so barrels set each other off in a chain.
// objectDamage multiplies the damage dealt to crates, walls and trees.
function queueExplosion(world, x, y, radius, damage, attacker, source, objectDamage = 1.5) {
  // A Demolitionist's explosions hit harder and wider.
  if (attacker && attacker.character) {
    radius *= trait(attacker, 'blastRadius');
    damage *= trait(attacker, 'blastDamage');
    if (hasAbility(attacker, 'demolitionist')) abilityEvent(world, attacker, `bigger blast (${Math.round(radius)} px, ${Math.round(damage)} dmg)`);
  }
  world.explosions.push({ x, y, radius, damage, attacker, source, objectDamage });
}

function processExplosions(world) {
  const queue = world.explosions;
  world.explosions = [];
  for (const ex of queue) {
    world.effects.explosion(ex.x, ex.y, ex.radius);
    Sound.play('explosion', ex.x, ex.y);
    addNoise(world, ex.x, ex.y, 'boom', ex.attacker);
    if (world.focus) {
      const d = dist(ex.x, ex.y, world.focus.x, world.focus.y);
      world.camera.shake(Math.max(0, 24 * (1 - d / 900)));
    }
    for (const ch of world.characters) {
      if (!ch.isGrounded()) continue;
      const d = dist(ex.x, ex.y, ch.x, ch.y);
      if (d > ex.radius + ch.radius) continue;
      let k = 1 - Math.max(0, d - ch.radius) / ex.radius * 0.6;
      // A wall or a closed door between you and the blast soaks up most of it.
      if (!hasLineOfSight(world.map, ex.x, ex.y, ch.x, ch.y)) k *= 0.35;
      damageCharacter(world, ch, ex.damage * k, ex.attacker, ex.source);
      ch.vx += ((ch.x - ex.x) / (d || 1)) * 300;
      ch.vy += ((ch.y - ex.y) / (d || 1)) * 300;
    }
    explosionHitsBoss(world, ex);
    for (const ob of world.map.grid.query(ex.x - ex.radius, ex.y - ex.radius, ex.x + ex.radius, ex.y + ex.radius)) {
      if (ob.dead || !ob.breakable) continue;
      if (obstacleOverlapsCircle(ob, ex.x, ex.y, ex.radius)) damageObstacle(world, ob, ex.damage * ex.objectDamage, ex.attacker);
    }
  }
}

// ---- Melee ----

// Hits everyone and every breakable thing inside the swing's arc in front of the attacker.
function meleeHit(world, ch) {
  const s = MELEE_STATS;
  const name = MELEE[ch.inventory.melee.meleeId].name;
  let landed = false;
  for (const other of world.charBuckets.query(ch.x, ch.y, s.reach + 40)) {
    if (other === ch || !other.isGrounded()) continue;
    const d = dist(ch.x, ch.y, other.x, other.y);
    if (d > s.reach + other.radius) continue;
    if (Math.abs(angleDiff(ch.aim, angleTo(ch.x, ch.y, other.x, other.y))) > s.arc / 2) continue;
    if (!hasLineOfSight(world.map, ch.x, ch.y, other.x, other.y)) continue;
    damageCharacter(world, other, s.damage * trait(ch, 'melee'), ch, name);
    other.vx += Math.cos(ch.aim) * 220;
    other.vy += Math.sin(ch.aim) * 220;
    world.effects.blood(other.x, other.y, ch.aim, other.shield > 0 ? '#7cc4ff' : other.color);
    landed = true;
  }
  if (meleeHitsBoss(world, ch, s.reach, s.arc, s.damage * trait(ch, 'melee'), name)) landed = true;
  const hx = ch.x + Math.cos(ch.aim) * (ch.radius + s.reach * 0.55);
  const hy = ch.y + Math.sin(ch.aim) * (ch.radius + s.reach * 0.55);
  for (const ob of world.map.grid.query(hx - 30, hy - 30, hx + 30, hy + 30)) {
    if (ob.dead || !ob.breakable || !obstacleOverlapsCircle(ob, hx, hy, 28)) continue;
    damageObstacle(world, ob, s.objectDamage, ch);
    world.effects.sparks(hx, hy, ch.aim + Math.PI);
    landed = true;
  }
  if (landed) Sound.play('meleeHit', ch.x, ch.y);
}

// ---- Grenades ----

// Lobs a grenade so its first bounce lands on (tx, ty), clamped to the throw range.
function throwGrenade(world, ch, tx, ty) {
  const t = ch.inventory.takeThrowable();
  if (!t) return false;
  const d = Math.min(throwRange(world), dist(ch.x, ch.y, tx, ty));
  const a = angleTo(ch.x, ch.y, tx, ty);
  const low = hasModifier(world, 'lowGravity');
  const flight = (0.45 + d / 1500) * (low ? 1.5 : 1);
  const gravity = grenadeGravity(world);
  world.grenades.push({
    x: ch.x + Math.cos(a) * 20, y: ch.y + Math.sin(a) * 20, z: 18,
    vx: (Math.cos(a) * d) / flight, vy: (Math.sin(a) * d) / flight, vz: (gravity * flight) / 2,
    fuse: THROWABLES[t.throwId].fuse * (low ? 1.3 : 1), throwId: t.throwId, tier: t.tier, owner: ch, spin: 0,
    gravity, bounce: low ? 0.6 : 0.35,
  });
  ch.cancelHeal();
  ch.throwTime = world.time;
  Sound.play('throw', ch.x, ch.y);
  return true;
}

function updateGrenades(world, dt) {
  const alive = [];
  for (const g of world.grenades) {
    g.fuse -= dt;
    g.spin += Math.hypot(g.vx, g.vy) * dt * 0.05;
    g.vz -= (g.gravity || 900) * dt;
    g.z += g.vz * dt;
    if (g.z <= 0) {
      g.z = 0;
      if (Math.abs(g.vz) > 90) {
        g.vz = -g.vz * (g.bounce || 0.35);
        Sound.play('bounce', g.x, g.y);
      } else {
        g.vz = 0;
      }
      const friction = Math.max(0, 1 - dt * 3);
      g.vx *= friction;
      g.vy *= friction;
    }
    // Moves one axis at a time and bounces back off anything solid.
    const nx = g.x + g.vx * dt;
    if (circleBlocked(world.map, nx, g.y, 6)) {
      g.vx = -g.vx * 0.55;
      if (Math.abs(g.vx) > 60) Sound.play('bounce', g.x, g.y);
    } else {
      g.x = nx;
    }
    const ny = g.y + g.vy * dt;
    if (circleBlocked(world.map, g.x, ny, 6)) {
      g.vy = -g.vy * 0.55;
      if (Math.abs(g.vy) > 60) Sound.play('bounce', g.x, g.y);
    } else {
      g.y = ny;
    }
    if (g.fuse > 0) {
      alive.push(g);
      continue;
    }
    const info = THROWABLES[g.throwId];
    if (g.throwId === 'frag') {
      const radius = info.radius * (1 + g.tier * 0.06);
      queueExplosion(world, g.x, g.y, radius, info.damage * RARITIES[g.tier].damage, g.owner, info.name, 2);
    } else {
      spawnCloud(world, g.x, g.y, 'smoke', info.radius * (1 + g.tier * 0.05), info.duration + g.tier * 1.5, g.owner, {});
      world.effects.smoke(g.x, g.y, 16);
      Sound.play('smokeHiss', g.x, g.y);
    }
  }
  world.grenades = alive;
}

function drawGrenades(ctx, world, view) {
  for (const g of world.grenades) {
    if (g.x < view.x0 || g.x > view.x1 || g.y < view.y0 || g.y > view.y1) continue;
    ctx.fillStyle = plainShadow(0.25);
    ctx.beginPath();
    ctx.ellipse(g.x, g.y + 4, 8, 4, 0, 0, TAU);
    ctx.fill();
    ctx.save();
    ctx.translate(g.x, g.y - g.z * 0.6);
    ctx.rotate(g.spin);
    ctx.scale(1.1, 1.1);
    drawWeaponModel(ctx, g.throwId, g.tier);
    ctx.restore();
    if (g.fuse < 1 && Math.sin(g.fuse * 30) > 0) {
      ctx.fillStyle = 'rgba(255, 80, 80, 0.8)';
      circlePath(ctx, g.x, g.y - g.z * 0.6 - 12, 3);
      ctx.fill();
    }
  }
}

// The dotted arc and landing ring shown while holding G.
function drawThrowAim(ctx, ch, tx, ty, time, world = null) {
  const t = ch.inventory.throwable;
  if (!t) return;
  const d = Math.min(world ? throwRange(world) : THROW_RANGE, dist(ch.x, ch.y, tx, ty));
  const a = angleTo(ch.x, ch.y, tx, ty);
  const ex = ch.x + Math.cos(a) * d;
  const ey = ch.y + Math.sin(a) * d;
  const height = 40 + d * 0.25;
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.5;
  const dots = 14;
  for (let i = 1; i <= dots; i++) {
    const k = (i - ((time * 2) % 1)) / dots;
    if (k <= 0) continue;
    const px = lerp(ch.x, ex, k);
    const py = lerp(ch.y, ey, k) - Math.sin(k * Math.PI) * height;
    circlePath(ctx, px, py, 3.5);
    ctx.fill();
    ctx.stroke();
  }
  const info = THROWABLES[t.throwId];
  const radius = t.throwId === 'frag' ? info.radius * (1 + t.tier * 0.06) * trait(ch, 'blastRadius') : info.radius * (1 + t.tier * 0.05);
  ctx.setLineDash([10, 8]);
  ctx.strokeStyle = t.throwId === 'frag' ? 'rgba(255, 90, 80, 0.9)' : 'rgba(255, 255, 255, 0.9)';
  ctx.lineWidth = 3;
  circlePath(ctx, ex, ey, radius);
  ctx.stroke();
  ctx.setLineDash([]);
  circlePath(ctx, ex, ey, 9);
  fillStroke(ctx, RARITIES[t.tier].color, 3);
}

// ---- Clouds: smoke that blocks vision, and bee swarms that sting ----

function spawnCloud(world, x, y, kind, radius, duration, owner, extra) {
  const puffs = [];
  const count = kind === 'smoke' ? 16 : 22;
  for (let i = 0; i < count; i++) {
    const a = rand(0, TAU);
    const d = Math.sqrt(Math.random()) * radius * 0.7;
    puffs.push({ x: Math.cos(a) * d, y: Math.sin(a) * d, r: rand(0.32, 0.5) * radius, phase: rand(0, TAU) });
  }
  world.clouds.push({ x, y, kind, radius, born: world.time, until: world.time + duration, owner, puffs, tick: 0.5, ...extra });
}

function updateClouds(world, dt) {
  world.clouds = world.clouds.filter(c => world.time < c.until);
  for (const c of world.clouds) {
    if (c.kind !== 'bees') continue;
    c.tick -= dt;
    if (c.tick > 0) continue;
    c.tick = 0.5;
    for (const ch of world.charBuckets.query(c.x, c.y, c.radius)) {
      if (ch === c.owner || !ch.isGrounded()) continue;
      if (distSq(ch.x, ch.y, c.x, c.y) < c.radius * c.radius) damageCharacter(world, ch, c.dps * 0.5, c.owner, c.source);
    }
  }
}

function cloudGrowth(world, c) {
  const age = world.time - c.born;
  const fadeOut = clamp((c.until - world.time) / 1.5, 0, 1);
  return { size: 0.45 + 0.55 * clamp(age / 0.8, 0, 1), alpha: Math.min(clamp(age / 0.3, 0, 1), fadeOut) };
}

function inSmoke(world, x, y) {
  for (const c of world.clouds) {
    if (c.kind !== 'smoke') continue;
    const r = c.radius * cloudGrowth(world, c).size * 0.85;
    if (distSq(x, y, c.x, c.y) < r * r) return true;
  }
  return false;
}

// True if a sight line passes through thick smoke.
function smokeBlocks(world, x0, y0, x1, y1) {
  for (const c of world.clouds) {
    if (c.kind !== 'smoke' || cloudGrowth(world, c).alpha < 0.5) continue;
    if (pointSegmentDist(c.x, c.y, x0, y0, x1, y1) < c.radius * 0.75) return true;
  }
  return false;
}

function drawClouds(ctx, world, view) {
  for (const c of world.clouds) {
    if (c.x + c.radius < view.x0 || c.x - c.radius > view.x1 || c.y + c.radius < view.y0 || c.y - c.radius > view.y1) continue;
    const g = cloudGrowth(world, c);
    if (c.kind === 'smoke') {
      ctx.globalAlpha = g.alpha;
      for (const pass of [['#9aa0aa', 6], ['#d9dce2', 0]]) {
        ctx.fillStyle = pass[0];
        for (const p of c.puffs) {
          const wobble = Math.sin(world.time * 0.8 + p.phase) * 6;
          circlePath(ctx, c.x + p.x * g.size + wobble, c.y + p.y * g.size + pass[1], p.r * g.size);
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
    } else {
      ctx.globalAlpha = g.alpha * 0.25;
      ctx.fillStyle = '#f2b632';
      circlePath(ctx, c.x, c.y, c.radius * g.size);
      ctx.fill();
      ctx.globalAlpha = g.alpha;
      for (const p of c.puffs) {
        const t = world.time * 3 + p.phase;
        const bx = c.x + (p.x + Math.cos(t) * 22) * g.size;
        const by = c.y + (p.y + Math.sin(t * 1.3) * 22) * g.size;
        ctx.fillStyle = '#ffd23f';
        ctx.beginPath();
        ctx.ellipse(bx, by, 4, 3, t, 0, TAU);
        ctx.fill();
        ctx.fillStyle = INK;
        ctx.fillRect(bx - 1, by - 3, 2, 6);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.8)';
        circlePath(ctx, bx, by - 3, 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
  }
}

// ---- Projectile drawing ----

function drawBullets(ctx, world, view) {
  ctx.lineCap = 'round';
  for (const b of world.bullets) {
    if (b.x < view.x0 || b.x > view.x1 || b.y < view.y0 || b.y > view.y1) continue;
    const angle = Math.atan2(b.vy, b.vx);
    switch (b.kind) {
      case 'gift':
        drawGiftBomb(ctx, b, world.time);
        break;
      case 'lightning':
        break;
      case 'singularity':
        ctx.save();
        ctx.translate(b.x, b.y);
        ctx.globalAlpha = 0.4;
        circlePath(ctx, 0, 0, 20);
        ctx.fillStyle = '#9b5cff';
        ctx.fill();
        ctx.globalAlpha = 1;
        circlePath(ctx, 0, 0, 10);
        fillStroke(ctx, '#0c0614', 3);
        ctx.strokeStyle = '#d9b8ff';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, 14, world.time * 9, world.time * 9 + 2);
        ctx.stroke();
        ctx.restore();
        break;
      case 'arrow':
      case 'bolt':
        drawArrow(ctx, b, angle);
        break;
      case 'disc':
        drawDisc(ctx, b, world.time);
        break;
      case 'frost':
        ctx.save();
        ctx.translate(b.x, b.y);
        ctx.rotate(world.time * 6);
        ctx.globalAlpha = 0.4;
        circlePath(ctx, 0, 0, 22);
        ctx.fillStyle = '#bfe6ff';
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.beginPath();
        for (let i = 0; i < 12; i++) {
          const r = i % 2 ? 6 : 15;
          ctx.lineTo(Math.cos((i / 12) * TAU) * r, Math.sin((i / 12) * TAU) * r);
        }
        ctx.closePath();
        fillStroke(ctx, '#ffffff', 2.5);
        ctx.restore();
        if (Math.random() < 0.5) world.effects.frost(b.x, b.y);
        break;
      case 'gravity':
        ctx.save();
        ctx.translate(b.x, b.y);
        ctx.globalAlpha = 0.35;
        circlePath(ctx, 0, 0, 22);
        ctx.fillStyle = '#7a6bff';
        ctx.fill();
        ctx.globalAlpha = 1;
        circlePath(ctx, 0, 0, 9);
        fillStroke(ctx, '#2a2160', 3);
        ctx.strokeStyle = '#c3b8ff';
        ctx.lineWidth = 2.5;
        for (let i = 0; i < 2; i++) {
          ctx.beginPath();
          ctx.arc(0, 0, 15, -world.time * 12 + i * Math.PI, -world.time * 12 + i * Math.PI + 1.6);
          ctx.stroke();
        }
        ctx.restore();
        break;
      case 'shrink':
        ctx.strokeStyle = 'rgba(255, 107, 214, 0.45)';
        ctx.lineWidth = 12;
        ctx.beginPath();
        ctx.moveTo(b.x - Math.cos(angle) * 60, b.y - Math.sin(angle) * 60);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
        ctx.strokeStyle = '#ffd1f3';
        ctx.lineWidth = 4;
        ctx.stroke();
        for (let i = 0; i < 3; i++) {
          circlePath(ctx, b.x - Math.cos(angle) * i * 16, b.y - Math.sin(angle) * i * 16, 7 - i * 2);
          ctx.strokeStyle = '#ff6bd6';
          ctx.lineWidth = 2;
          ctx.stroke();
        }
        break;
      case 'rocket':
        drawRocketProjectile(ctx, b, angle, world.time);
        break;
      case 'snowball':
        ctx.fillStyle = plainShadow(0.2);
        circlePath(ctx, b.x + 3, b.y + 8, 6);
        ctx.fill();
        circlePath(ctx, b.x, b.y, 8);
        fillStroke(ctx, '#ffffff', 2.5);
        ctx.fillStyle = '#dff1ff';
        circlePath(ctx, b.x + 2, b.y + 2, 3.5);
        ctx.fill();
        break;
      case 'hive':
        ctx.save();
        ctx.translate(b.x, b.y);
        ctx.rotate(b.spin + world.time * 8);
        ctx.beginPath();
        ctx.ellipse(0, 0, 11, 9, 0, 0, TAU);
        fillStroke(ctx, '#f2b632', 2.5);
        ctx.fillStyle = '#8a5a2b';
        ctx.fillRect(-2, -8, 4, 16);
        ctx.fillRect(-8, -1.5, 16, 3);
        ctx.restore();
        break;
      case 'dart':
        ctx.save();
        ctx.translate(b.x, b.y);
        ctx.rotate(angle);
        ctx.strokeStyle = withAlpha('#8fcf4a', 0.5);
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(-30, 0);
        ctx.lineTo(0, 0);
        ctx.stroke();
        rod(ctx, -12, 0, 2, 0, 1.6, '#3b2a1e');
        ctx.fillStyle = '#8fcf4a';
        ctx.fillRect(-14, -2.5, 4, 5);
        ctx.restore();
        break;
      default:
        drawTracer(ctx, b);
    }
  }
  ctx.lineCap = 'butt';
}

function drawTracer(ctx, b) {
  const long = publicWeaponId(b.weaponId) === 'sniper' || b.weaponId === 'revolver';
  const tail = Math.min(b.travelled, long ? 160 : 70) / b.speed;
  ctx.strokeStyle = withAlpha(RARITIES[b.tier].color, 0.5);
  ctx.lineWidth = long ? 7 : 5;
  ctx.beginPath();
  ctx.moveTo(b.x - b.vx * tail, b.y - b.vy * tail);
  ctx.lineTo(b.x, b.y);
  ctx.stroke();
  ctx.strokeStyle = '#fffbe6';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(b.x - b.vx * tail * 0.5, b.y - b.vy * tail * 0.5);
  ctx.lineTo(b.x, b.y);
  ctx.stroke();
}

// Arrows arc: they rise and fall over their range, with a shadow on the ground beneath.
function drawArrow(ctx, b, angle) {
  const k = b.travelled / b.range;
  const lift = b.kind === 'arrow' ? Math.sin(k * Math.PI) * (12 + b.range * 0.02) : 4;
  ctx.fillStyle = plainShadow(0.22);
  ctx.save();
  ctx.translate(b.x, b.y + 4);
  ctx.rotate(angle);
  ctx.fillRect(-16, -1.5, 30, 3);
  ctx.restore();
  ctx.save();
  ctx.translate(b.x, b.y - lift);
  ctx.rotate(angle);
  const fletch = RARITIES[b.tier].color;
  rod(ctx, -18, 0, 12, 0, 1.8, b.kind === 'bolt' ? '#7d8696' : '#a0663a');
  ctx.beginPath();
  ctx.moveTo(11, -3.5);
  ctx.lineTo(19, 0);
  ctx.lineTo(11, 3.5);
  ctx.closePath();
  fillStroke(ctx, '#7d8696', 2);
  ctx.beginPath();
  ctx.moveTo(-18, 0);
  ctx.lineTo(-13, -4.5);
  ctx.lineTo(-10, 0);
  ctx.lineTo(-13, 4.5);
  ctx.closePath();
  fillStroke(ctx, fletch, 1.5);
  ctx.restore();
}

function drawRocketProjectile(ctx, b, angle, time) {
  ctx.save();
  ctx.translate(b.x, b.y);
  ctx.rotate(angle);
  const flame = 10 + Math.sin(time * 60) * 3;
  ctx.fillStyle = '#ffd23f';
  ctx.beginPath();
  ctx.moveTo(-14, -4);
  ctx.lineTo(-14 - flame, 0);
  ctx.lineTo(-14, 4);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#ff8a3d';
  ctx.beginPath();
  ctx.moveTo(-14, -2.5);
  ctx.lineTo(-14 - flame * 0.6, 0);
  ctx.lineTo(-14, 2.5);
  ctx.closePath();
  ctx.fill();
  roundRectPath(ctx, -14, -5, 22, 10, 3);
  fillStroke(ctx, '#5f6f3c', 2.5);
  ctx.beginPath();
  ctx.moveTo(8, -5);
  ctx.lineTo(17, 0);
  ctx.lineTo(8, 5);
  ctx.closePath();
  fillStroke(ctx, RARITIES[b.tier].color, 2.5);
  ctx.beginPath();
  ctx.moveTo(-14, -5);
  ctx.lineTo(-19, -9);
  ctx.lineTo(-9, -5);
  ctx.moveTo(-14, 5);
  ctx.lineTo(-19, 9);
  ctx.lineTo(-9, 5);
  fillStroke(ctx, '#2d3039', 2);
  ctx.restore();
}

function drawGiftBomb(ctx, b, time) {
  ctx.save();
  ctx.translate(b.x, b.y);
  ctx.rotate(b.spin + time * 10);
  roundRectPath(ctx, -10, -10, 20, 20, 4);
  fillStroke(ctx, '#e94fa0', 3);
  ctx.fillStyle = '#ffd23f';
  ctx.fillRect(-2.5, -10, 5, 20);
  ctx.fillRect(-10, -2.5, 20, 5);
  ctx.restore();
}
