// Boss Mode: a giant themed boss that wakes up partway through a normal battle royale, roams
// the circle and attacks anyone nearby, players and bots alike. It has three phases that get
// faster and meaner as its health drops, five attacks (slam, barrage, charge and the map's
// special: blizzard, eruption or laser), and whoever lands the final hit gets a guaranteed
// Mythic. All numbers are in config.js (BOSS).
//
// The boss is not a Character: it never counts as a player, so it can't win, place, or keep a
// match going. It has the fields bots read from a target (x, y, vx, vy, radius, health, alive)
// so they can fight it with their usual code.

function createBoss(world) {
  const theme = BOSS.themes[world.map.themeId] || BOSS.themes.forest;
  return {
    isBoss: true,
    name: theme.name,
    theme,
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    aim: Math.PI / 2,
    radius: BOSS.radius,
    health: BOSS.health,
    maxHealth: BOSS.health,
    shield: 0,
    alive: true,
    awake: false,
    warned: false,
    team: -1,
    color: theme.skin,
    downed: null,
    revive: null,
    revealedUntil: Infinity,
    phase: 0,
    target: null,
    aggro: null,
    wander: null,
    action: null,
    nextAttack: 0,
    cooldowns: {},
    lastHurt: -9,
    stepTimer: 0,
    smashTimer: 0,
    walk: 0,
    playerNear: false,
    isGrounded() {
      return this.awake && this.alive;
    },
  };
}

// Called by setupMatch.
function setupBoss(world, enabled) {
  world.boss = enabled && !world.demo ? createBoss(world) : null;
  world.bossShots = [];
  world.bossPools = [];
}

function bossActive(world) {
  return !!world.boss && world.boss.awake && world.boss.alive;
}

function bossPhase(boss) {
  const k = boss.health / boss.maxHealth;
  return BOSS.phases.findIndex(p => k > p.above);
}

// A walkable spot inside the circle, far from the player if possible.
function bossSpawnSpot(world) {
  const zone = world.zone.current;
  let best = null;
  let bestScore = -Infinity;
  for (let i = 0; i < 60; i++) {
    const a = rand(0, TAU);
    const r = Math.sqrt(Math.random()) * zone.r * 0.7;
    const x = zone.x + Math.cos(a) * r;
    const y = zone.y + Math.sin(a) * r;
    if (!isWalkable(world.map, x, y)) continue;
    // As far as possible from the humans (just you in single player).
    let d = 1500;
    for (const h of world.characters) if (h.isPlayer && h.isGrounded()) d = Math.min(d, dist(x, y, h.x, h.y));
    const score = Math.min(d, 1600) + rand(0, 300);
    if (score > bestScore) {
      bestScore = score;
      best = { x, y };
    }
  }
  return best || nearestWalkable(world.map, zone.x, zone.y);
}

// `spot` is only given by the dev controls.
function wakeBoss(world, spot = bossSpawnSpot(world)) {
  const boss = world.boss;
  boss.warned = true;
  boss.x = spot.x;
  boss.y = spot.y;
  boss.awake = true;
  boss.nextAttack = world.time + 3;
  world.effects.explosion(boss.x, boss.y, 180);
  world.effects.ring(boss.x, boss.y, 320, boss.theme.glow, 0.8);
  world.effects.debris(boss.x, boss.y, [boss.theme.skin, boss.theme.dark], 30);
  world.showBanner(`${boss.name} has awoken!`, boss.theme.glow, 'It\'s marked on your map. Whoever lands the final hit gets a Mythic.');
  Sound.play('bossRoar');
  if (world.focus) world.camera.shake(Math.max(4, 22 * (1 - dist(boss.x, boss.y, world.focus.x, world.focus.y) / 2500)));
}

// ---- Damage to the boss ----

function damageBoss(world, amount, attacker, source, x = world.boss.x, y = world.boss.y) {
  const boss = world.boss;
  if (!bossActive(world) || amount <= 0) return;
  if (attacker && attacker.brain) amount *= BOSS.botDamageScale;
  if (attacker && attacker !== boss && isShrunk(world, attacker)) amount *= WEAPONS.shrinkRay.shrink.damage;
  amount = Math.max(1, Math.round(amount));
  boss.health -= amount;
  boss.lastHurt = world.time;
  if (attacker && attacker.alive) boss.aggro = { ch: attacker, time: world.time };
  if (attacker === world.player) {
    world.effects.damageNumber(x, y, String(amount), '#ffd23f', 24);
    world.player.damageDealt += amount;
    boss.playerHitAt = world.time;
    world.hitMarker = { time: world.time, kill: boss.health <= 0 };
    Sound.play('hit');
  }
  // Every third of its health it gets angrier.
  const phase = bossPhase(boss);
  if (phase > boss.phase && boss.health > 0) {
    boss.phase = phase;
    boss.nextAttack = Math.min(boss.nextAttack, world.time + 0.8);
    world.effects.ring(boss.x, boss.y, 260, '#ff5a5f', 0.6);
    Sound.play('bossRoar', boss.x, boss.y);
    if (boss.playerNear) world.showBanner(`${boss.name} is ${BOSS.phases[phase].name}!`, '#ff5a5f', phase === 2 ? 'Almost down. It hits much harder now.' : 'It\'s faster and has new attacks.');
  }
  if (boss.health <= 0) defeatBoss(world, attacker, source);
}

function defeatBoss(world, killer, source) {
  const boss = world.boss;
  boss.health = 0;
  boss.alive = false;
  boss.action = null;
  boss.deathTime = world.time;
  world.bossShots = [];
  world.effects.explosion(boss.x, boss.y, 240);
  world.effects.ring(boss.x, boss.y, 420, boss.theme.glow, 1);
  world.effects.debris(boss.x, boss.y, [boss.theme.skin, boss.theme.dark, boss.theme.glow], 50);
  world.effects.sparkle(boss.x, boss.y, ['#ffd23f', '#ffffff', boss.theme.glow], 50);
  Sound.play('bossDefeat');
  if (world.focus) world.camera.shake(Math.max(6, 26 * (1 - dist(boss.x, boss.y, world.focus.x, world.focus.y) / 2500)));
  // The reward: a random Mythic straight into the killer's hands (it doesn't count toward
  // the match's Mythic limit). If nobody gets the credit, it drops where the boss fell.
  const ids = Object.keys(WEAPONS).filter(id => WEAPONS[id].mythic || WEAPONS[id].ultimate);
  const item = createWeaponItem(pick(ids), MYTHIC);
  const winner = killer && killer.alive && !killer.downed && killer.isGrounded() ? killer : null;
  spawnGroundItem(world, item, winner ? winner.x : boss.x, winner ? winner.y : boss.y, false);
  if (winner) pickUpGroundItem(world, winner, world.items[world.items.length - 1]);
  // Plus a pile of heals and shields where it fell.
  for (const extra of [createConsumableItem('shieldBig', 2), createConsumableItem('medkit', 2), rollWeapon(LOOT_TABLE.supply.tiers)]) {
    spawnGroundItem(world, extra, boss.x, boss.y, true);
  }
  const who = winner ? winner.name : killer ? killer.name : 'Nobody';
  world.addKillFeed(`${who} defeated ${boss.name}`, killer === world.player, {
    killer: who, victim: boss.name, verb: 'DEFEATED', mythic: true,
  });
  if (killer === world.player) world.showBanner(`You defeated ${boss.name}!`, '#ffd23f', `Your reward: the ${WEAPONS[item.weaponId].name}.`);
  else world.showBanner(`${boss.name} is down!`, boss.theme.glow, winner ? `${who} got the final hit and a Mythic ${WEAPONS[item.weaponId].name}.` : 'Its Mythic reward dropped where it fell.');
}

// Damage from the boss's attacks. Bots take a bit less of it.
function bossHit(world, ch, amount, push = 0, fromX = world.boss.x, fromY = world.boss.y) {
  if (!ch.isGrounded()) return;
  const boss = world.boss;
  damageCharacter(world, ch, amount * (ch.brain ? BOSS.damageToBots : 1), null, boss.name);
  if (push && ch.alive) {
    const a = angleTo(fromX, fromY, ch.x, ch.y);
    ch.vx += Math.cos(a) * push;
    ch.vy += Math.sin(a) * push;
  }
  if (ch.brain && ch.alive) {
    ch.brain.lastAttacker = boss;
    ch.brain.attackedTime = world.time;
  }
  world.effects.blood(ch.x, ch.y, angleTo(fromX, fromY, ch.x, ch.y), ch.shield > 0 ? '#7cc4ff' : ch.color);
}

// ---- The boss's brain ----

function pickBossTarget(world, boss) {
  if (boss.aggro && world.time - boss.aggro.time < 5 && boss.aggro.ch.alive && boss.aggro.ch.isGrounded()
    && dist(boss.x, boss.y, boss.aggro.ch.x, boss.aggro.ch.y) < BOSS.aggroRange * 1.4) return boss.aggro.ch;
  let best = null;
  let bestD = BOSS.aggroRange;
  for (const ch of world.charBuckets.query(boss.x, boss.y, BOSS.aggroRange)) {
    if (!ch.alive || !ch.isGrounded()) continue;
    // Knocked-down players are only picked on when nobody else is around.
    const d = dist(boss.x, boss.y, ch.x, ch.y) + (ch.downed ? 500 : 0);
    if (d < bestD) {
      bestD = d;
      best = ch;
    }
  }
  return best;
}

function chooseBossAttack(world, boss, d) {
  const options = [];
  const attacks = BOSS.attacks;
  for (const id of ['slam', 'barrage', 'charge', boss.theme.special]) {
    const a = attacks[id];
    if ((a.minPhase || 0) > boss.phase) continue;
    if ((boss.cooldowns[id] || 0) > world.time) continue;
    if (d > a.maxRange || d < (a.minRange || 0)) continue;
    options.push(id);
  }
  return options.length ? pick(options) : null;
}

function startBossAttack(world, boss, id) {
  const a = BOSS.attacks[id];
  const t = boss.target;
  if (!t) return;
  const phaseCd = BOSS.phases[boss.phase].cooldown;
  boss.cooldowns[id] = world.time + a.cooldown * phaseCd;
  boss.action = { id, t: 0, windup: a.windup * (boss.phase === 2 ? 0.8 : 1), fired: false, aim: angleTo(boss.x, boss.y, t.x, t.y) };
  if (id === 'eruption') {
    // Marks spots under and around everyone nearby; they blow up after the wind-up.
    const spots = [];
    const near = world.charBuckets.query(boss.x, boss.y, a.maxRange).filter(c => c.isGrounded() && c.alive);
    near.sort((p, q) => dist(boss.x, boss.y, p.x, p.y) - dist(boss.x, boss.y, q.x, q.y));
    for (const c of near.slice(0, a.count[boss.phase])) spots.push({ x: c.x + c.vx * 0.5, y: c.y + c.vy * 0.5 });
    while (spots.length < a.count[boss.phase]) {
      const r = rand(120, 420);
      const ang = rand(0, TAU);
      spots.push({ x: t.x + Math.cos(ang) * r * 0.6, y: t.y + Math.sin(ang) * r * 0.6 });
    }
    boss.action.spots = spots;
  }
  Sound.play(id === 'laser' ? 'bossCharge' : 'bossWindup', boss.x, boss.y);
}

function updateBoss(world, dt) {
  const boss = world.boss;
  if (!boss) return;
  updateBossShots(world, dt);
  updateBossPools(world, dt);
  if (!boss.alive) return;
  if (!boss.awake) {
    if (!boss.warned && world.time >= BOSS.spawnAt - BOSS.warnBefore) {
      boss.warned = true;
      world.showBanner('The ground is shaking...', boss.theme.glow, `${boss.name} wakes up in ${BOSS.warnBefore} seconds.`);
      Sound.play('bossRumble');
    }
    if (world.time >= BOSS.spawnAt) wakeBoss(world);
    return;
  }
  const phase = BOSS.phases[boss.phase];
  boss.target = pickBossTarget(world, boss);
  const p = world.player;
  const near = p.isGrounded() && p.alive && dist(p.x, p.y, boss.x, boss.y) < BOSS.warnRange;
  if (near && !boss.playerNear) {
    world.toast(`${boss.name} is close!`, '#ff5a5f');
    Sound.play('bossAlert');
  }
  boss.playerNear = near;

  let speed = 0;
  let goal = null;
  if (boss.action) {
    runBossAction(world, boss, dt);
    if (boss.action && boss.action.id === 'charge' && boss.action.t > boss.action.windup) return;
  } else if (boss.target) {
    const t = boss.target;
    const d = dist(boss.x, boss.y, t.x, t.y);
    boss.aim = turnAngle(boss.aim, angleTo(boss.x, boss.y, t.x, t.y), 4 * dt);
    if (world.time >= boss.nextAttack) {
      const id = chooseBossAttack(world, boss, d);
      if (id) startBossAttack(world, boss, id);
    }
    if (d > 170) {
      goal = t;
      speed = BOSS.speed * phase.speed;
    }
  } else {
    // Nobody around: roam somewhere inside the circle.
    const zone = world.zone;
    if (!boss.wander || dist(boss.x, boss.y, boss.wander.x, boss.wander.y) < 80 || !zone.isInsideNext(boss.wander.x, boss.wander.y, 100)) {
      const target = zone.next || zone.current;
      const a = rand(0, TAU);
      const r = Math.sqrt(Math.random()) * target.r * 0.75;
      boss.wander = { x: target.x + Math.cos(a) * r, y: target.y + Math.sin(a) * r };
    }
    goal = boss.wander;
    speed = BOSS.speed * 0.7;
  }
  if (goal && !boss.action) {
    const a = angleTo(boss.x, boss.y, goal.x, goal.y);
    boss.aim = turnAngle(boss.aim, a, 3 * dt);
    boss.vx = Math.cos(a) * speed;
    boss.vy = Math.sin(a) * speed;
  } else {
    boss.vx *= Math.max(0, 1 - dt * 8);
    boss.vy *= Math.max(0, 1 - dt * 8);
  }
  moveBoss(world, boss, dt);
}

function turnAngle(from, to, maxStep) {
  const d = angleDiff(from, to);
  return from + clamp(d, -maxStep, maxStep);
}

// The boss is a giant: it walks over walls and fences, smashes anything breakable it touches,
// and stomps the ground as it goes. It never leaves the map.
function moveBoss(world, boss, dt) {
  boss.x = clamp(boss.x + boss.vx * dt, 60, world.map.size - 60);
  boss.y = clamp(boss.y + boss.vy * dt, 60, world.map.size - 60);
  const moving = Math.hypot(boss.vx, boss.vy);
  boss.walk += moving * dt * 0.02;
  boss.stepTimer -= dt * (moving / BOSS.speed);
  if (moving > 20 && boss.stepTimer <= 0) {
    boss.stepTimer = 0.55;
    world.effects.smoke(boss.x + rand(-30, 30), boss.y + boss.radius * 0.6, 3);
    Sound.play('bossStep', boss.x, boss.y);
    if (world.focus && world.focus.isGrounded()) world.camera.shake(Math.max(0, 5 * (1 - dist(boss.x, boss.y, world.focus.x, world.focus.y) / 900)));
  }
  boss.smashTimer -= dt;
  if (boss.smashTimer <= 0) {
    boss.smashTimer = 0.25;
    const r = boss.radius * 0.8;
    for (const ob of world.map.grid.query(boss.x - r, boss.y - r, boss.x + r, boss.y + r)) {
      if (!ob.dead && ob.breakable && obstacleOverlapsCircle(ob, boss.x, boss.y, r)) damageObstacle(world, ob, 400, null);
    }
    // People it walks into get shoved aside.
    for (const ch of world.charBuckets.query(boss.x, boss.y, boss.radius + 30)) {
      if (!ch.isGrounded()) continue;
      const d = dist(boss.x, boss.y, ch.x, ch.y);
      if (d > boss.radius + ch.radius) continue;
      const a = angleTo(boss.x, boss.y, ch.x, ch.y);
      ch.vx += Math.cos(a) * 260;
      ch.vy += Math.sin(a) * 260;
    }
  }
}

function runBossAction(world, boss, dt) {
  const act = boss.action;
  const a = BOSS.attacks[act.id];
  act.t += dt;
  const t = boss.target;
  // Tracks its target during the wind-up (except the charge, which commits to a line).
  if (act.t < act.windup && t && act.id !== 'charge') act.aim = turnAngle(act.aim, angleTo(boss.x, boss.y, t.x, t.y), 2.5 * dt);
  boss.aim = act.aim;
  if (act.t < act.windup) return;
  const done = () => {
    boss.action = null;
    boss.nextAttack = world.time + BOSS.attackGap * BOSS.phases[boss.phase].cooldown;
  };
  switch (act.id) {
    case 'slam':
      bossSlam(world, boss, a);
      done();
      break;
    case 'barrage':
      bossFan(world, boss, act.aim, a.count[boss.phase], a.spread, a, 'rock');
      done();
      break;
    case 'blizzard': {
      const n = a.count[boss.phase];
      for (let i = 0; i < n; i++) bossShoot(world, boss, act.aim + (i / n) * TAU, a, 'snow');
      Sound.play('bossThrow', boss.x, boss.y);
      done();
      break;
    }
    case 'eruption':
      for (const s of act.spots) {
        world.effects.explosion(s.x, s.y, a.radius);
        for (const ch of world.charBuckets.query(s.x, s.y, a.radius + 30)) {
          if (ch.isGrounded() && dist(s.x, s.y, ch.x, ch.y) < a.radius + ch.radius) bossHit(world, ch, a.damage, 300, s.x, s.y);
        }
        world.bossPools.push({ x: s.x, y: s.y, r: a.radius * 0.8, until: world.time + a.poolTime, tick: 0 });
      }
      Sound.play('explosion', act.spots[0].x, act.spots[0].y);
      done();
      break;
    case 'charge': {
      if (!act.fired) {
        act.fired = true;
        act.hit = new Set();
        Sound.play('bossRoar', boss.x, boss.y);
      }
      const k = BOSS.phases[boss.phase].speed;
      boss.vx = Math.cos(act.aim) * a.speed * k;
      boss.vy = Math.sin(act.aim) * a.speed * k;
      moveBoss(world, boss, dt);
      for (const ch of world.charBuckets.query(boss.x, boss.y, boss.radius + 40)) {
        if (!ch.isGrounded() || act.hit.has(ch) || dist(boss.x, boss.y, ch.x, ch.y) > boss.radius + ch.radius + 6) continue;
        act.hit.add(ch);
        bossHit(world, ch, a.damage, a.push);
        Sound.play('bossSlam', ch.x, ch.y);
      }
      if (act.t > act.windup + a.time) {
        boss.vx = boss.vy = 0;
        done();
      }
      break;
    }
    case 'laser': {
      if (!act.fired) {
        act.fired = true;
        act.start = act.aim - a.sweep / 2 * (Math.random() < 0.5 ? 1 : -1);
        act.dir = act.start < act.aim ? 1 : -1;
        act.tick = 0;
        Sound.play('bossLaser', boss.x, boss.y);
      }
      const k = (act.t - act.windup) / a.time;
      act.beam = act.start + act.dir * a.sweep * k;
      boss.aim = act.beam;
      act.tick -= dt;
      const end = bossBeamEnd(world, boss, act.beam, a.length);
      act.end = end;
      if (act.tick <= 0) {
        act.tick = 0.1;
        const dx = Math.cos(act.beam);
        const dy = Math.sin(act.beam);
        const len = dist(boss.x, boss.y, end.x, end.y);
        for (const ch of world.charBuckets.query(boss.x, boss.y, len + 40)) {
          if (!ch.isGrounded()) continue;
          const along = (ch.x - boss.x) * dx + (ch.y - boss.y) * dy;
          if (along < 0 || along > len) continue;
          if (Math.abs((ch.x - boss.x) * dy - (ch.y - boss.y) * dx) > ch.radius + 12) continue;
          bossHit(world, ch, a.dps * 0.1);
        }
        world.effects.sparks(end.x, end.y, act.beam + Math.PI);
      }
      if (k >= 1) done();
      break;
    }
  }
}

// Where the laser stops: the first wall in its way.
function bossBeamEnd(world, boss, angle, length) {
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  for (let d = boss.radius; d < length; d += 16) {
    const x = boss.x + dx * d;
    const y = boss.y + dy * d;
    const ob = solidAt(world.map, x, y);
    if (ob && !ob.breakable) return { x, y };
  }
  return { x: boss.x + dx * length, y: boss.y + dy * length };
}

function bossSlam(world, boss, a) {
  const r = a.radius * (boss.phase === 2 ? 1.15 : 1);
  world.effects.ring(boss.x, boss.y, r, boss.theme.glow, 0.5);
  world.effects.ring(boss.x, boss.y, r * 0.6, '#ffffff', 0.35);
  world.effects.debris(boss.x, boss.y, [boss.theme.skin, boss.theme.dark], 24);
  world.effects.smoke(boss.x, boss.y, 14);
  Sound.play('bossSlam', boss.x, boss.y);
  if (world.focus && world.focus.isGrounded()) world.camera.shake(Math.max(0, 22 * (1 - dist(boss.x, boss.y, world.focus.x, world.focus.y) / 1200)));
  for (const ch of world.charBuckets.query(boss.x, boss.y, r + 30)) {
    if (!ch.isGrounded()) continue;
    const d = dist(boss.x, boss.y, ch.x, ch.y);
    if (d > r + ch.radius) continue;
    bossHit(world, ch, a.damage * (1 - (d / r) * 0.4), a.push);
  }
  for (const ob of world.map.grid.query(boss.x - r, boss.y - r, boss.x + r, boss.y + r)) {
    if (!ob.dead && ob.breakable && obstacleOverlapsCircle(ob, boss.x, boss.y, r * 0.7)) damageObstacle(world, ob, 300, null);
  }
}

function bossFan(world, boss, aim, count, spread, a, kind) {
  for (let i = 0; i < count; i++) {
    const k = count === 1 ? 0 : i / (count - 1) - 0.5;
    bossShoot(world, boss, aim + k * spread, a, kind);
  }
  Sound.play('bossThrow', boss.x, boss.y);
}

function bossShoot(world, boss, angle, a, kind) {
  const r = kind === 'snow' ? 11 : 15;
  world.bossShots.push({
    x: boss.x + Math.cos(angle) * boss.radius * 0.9,
    y: boss.y + Math.sin(angle) * boss.radius * 0.9,
    vx: Math.cos(angle) * a.speed,
    vy: Math.sin(angle) * a.speed,
    r, damage: a.damage, travelled: 0, range: a.range, kind, slow: a.slow || 0, spin: rand(0, TAU),
  });
}

function updateBossShots(world, dt) {
  if (!world.bossShots.length) return;
  const keep = [];
  for (const s of world.bossShots) {
    s.x += s.vx * dt;
    s.y += s.vy * dt;
    s.spin += dt * 8;
    s.travelled += Math.hypot(s.vx, s.vy) * dt;
    let hit = s.travelled > s.range || s.x < 0 || s.y < 0 || s.x > world.map.size || s.y > world.map.size;
    const ob = !hit && solidAt(world.map, s.x, s.y);
    if (ob) {
      hit = true;
      if (ob.breakable) damageObstacle(world, ob, s.damage * 2, null);
    }
    if (!hit) {
      for (const ch of world.charBuckets.query(s.x, s.y, s.r + 30)) {
        if (!ch.isGrounded() || dist(s.x, s.y, ch.x, ch.y) > s.r + ch.radius) continue;
        bossHit(world, ch, s.damage, 140, s.x - s.vx, s.y - s.vy);
        if (s.slow) ch.slowUntil = world.time + s.slow;
        hit = true;
        break;
      }
    }
    if (hit) {
      const colors = s.kind === 'snow' ? ['#ffffff', '#dff1ff'] : [world.boss.theme.shot, world.boss.theme.dark];
      world.effects.burst(s.x, s.y, { count: 10, speed: [60, 220], life: [0.3, 0.6], size: [3, 7], colors, drag: 4 });
    } else {
      keep.push(s);
    }
  }
  world.bossShots = keep;
}

// Eruption pools burn anyone standing in them for a few seconds.
function updateBossPools(world, dt) {
  if (!world.bossPools.length) return;
  world.bossPools = world.bossPools.filter(p => world.time < p.until);
  for (const p of world.bossPools) {
    p.tick -= dt;
    if (p.tick > 0) continue;
    p.tick = 0.5;
    for (const ch of world.charBuckets.query(p.x, p.y, p.r + 30)) {
      if (ch.isGrounded() && dist(p.x, p.y, ch.x, ch.y) < p.r + ch.radius * 0.5) bossHit(world, ch, BOSS.attacks.eruption.poolDps * 0.5);
    }
  }
}

// ---- Hits from players ----

// Bullets: called after a bullet has missed every player this step.
function bulletHitsBoss(world, b) {
  const boss = world.boss;
  if (!bossActive(world) || !b.owner) return false;
  if (distSq(b.x, b.y, boss.x, boss.y) > (boss.radius + 4) ** 2) return false;
  const stats = WEAPONS[b.weaponId];
  if (b.kind === 'disc') {
    if (b.hitSet.has(boss)) return false;
    b.hitSet.add(boss);
    damageBoss(world, b.damage, b.owner, stats.name, b.x, b.y);
    return false;
  }
  if (b.explosive) {
    explodeBullet(world, b);
    return true;
  }
  let falloff = b.kind === 'bullet' && b.travelled > b.range * 0.7 ? 0.8 : 1;
  if (stats.pointBlank) {
    const pb = stats.pointBlank;
    falloff = b.travelled <= pb.full ? 1 : lerp(1, pb.min, clamp((b.travelled - pb.full) / (b.range - pb.full), 0, 1));
  }
  damageBoss(world, b.damage * falloff, b.owner, stats.name, b.x, b.y);
  if (b.kind === 'singularity') spawnVortex(world, b, b.x, b.y);
  else if (b.kind === 'frost') frostNova(world, b, b.x, b.y);
  else if (b.kind === 'gravity') spawnGravityWell(world, b, b.x, b.y);
  else if (b.kind === 'hive') burstHive(world, b, b.x, b.y);
  world.effects.burst(b.x, b.y, { count: 5, speed: [60, 180], life: [0.15, 0.35], size: [2, 5], colors: [boss.theme.skin, boss.theme.glow], drag: 5 });
  if (b.owner !== world.player) Sound.play('impact_body', b.x, b.y);
  return true;
}

function explosionHitsBoss(world, ex) {
  const boss = world.boss;
  // Barrels the boss smashes itself (no attacker) don't hurt it.
  if (!bossActive(world) || !ex.attacker) return;
  const d = dist(ex.x, ex.y, boss.x, boss.y);
  if (d > ex.radius + boss.radius) return;
  damageBoss(world, ex.damage * (1 - Math.max(0, d - boss.radius) / ex.radius * 0.6), ex.attacker, ex.source);
}

function meleeHitsBoss(world, ch, reach, arc, damage, name) {
  const boss = world.boss;
  if (!bossActive(world)) return false;
  if (dist(ch.x, ch.y, boss.x, boss.y) > reach + boss.radius) return false;
  if (Math.abs(angleDiff(ch.aim, angleTo(ch.x, ch.y, boss.x, boss.y))) > arc / 2 + 0.4) return false;
  damageBoss(world, damage, ch, name);
  return true;
}

// The railgun's beam (and anything else that hits along a straight line).
function lineHitsBoss(world, ch, start, dx, dy, range, damage, name) {
  const boss = world.boss;
  if (!bossActive(world)) return;
  const along = (boss.x - start.x) * dx + (boss.y - start.y) * dy;
  if (along < 0 || along > range) return;
  if (Math.abs((boss.x - start.x) * dy - (boss.y - start.y) * dx) > boss.radius) return;
  damageBoss(world, damage, ch, name);
}

// Bots treat the boss like any enemy they can see, if it's closer than anyone else.
function bossAsBotTarget(world, bot, sight, bestDistSq) {
  const boss = world.boss;
  if (!bossActive(world)) return null;
  const d2 = distSq(bot.x, bot.y, boss.x, boss.y);
  if (d2 > sight * sight || d2 > bestDistSq * 1.2) return null;
  return hasLineOfSight(world.map, bot.x, bot.y, boss.x, boss.y) || d2 < 300 * 300 ? boss : null;
}

// ---- Drawing ----

// Warnings on the ground: the slam ring, eruption marks, the laser's aim line, eruption pools.
function drawBossGround(ctx, world) {
  const boss = world.boss;
  if (!boss) return;
  for (const p of world.bossPools) {
    const left = p.until - world.time;
    ctx.globalAlpha = Math.min(1, left) * 0.7;
    ctx.fillStyle = boss.theme.glow;
    circlePath(ctx, p.x, p.y, p.r * (0.9 + Math.sin(world.time * 6 + p.x) * 0.05));
    ctx.fill();
    ctx.globalAlpha = 1;
  }
  const act = boss.alive && boss.action;
  if (!act || act.t >= act.windup) return;
  const k = act.t / act.windup;
  const a = BOSS.attacks[act.id];
  ctx.save();
  ctx.fillStyle = 'rgba(255, 60, 60, 0.18)';
  ctx.strokeStyle = 'rgba(255, 60, 60, 0.85)';
  ctx.lineWidth = 4;
  ctx.setLineDash([16, 10]);
  if (act.id === 'slam') {
    const r = a.radius * (boss.phase === 2 ? 1.15 : 1);
    circlePath(ctx, boss.x, boss.y, r);
    ctx.fill();
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(255, 60, 60, 0.3)';
    circlePath(ctx, boss.x, boss.y, r * k);
    ctx.fill();
  } else if (act.id === 'eruption') {
    for (const s of act.spots) {
      circlePath(ctx, s.x, s.y, a.radius);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = 'rgba(255, 60, 60, 0.3)';
      circlePath(ctx, s.x, s.y, a.radius * k);
      ctx.fill();
      ctx.fillStyle = 'rgba(255, 60, 60, 0.18)';
    }
  } else if (act.id === 'charge') {
    const len = a.speed * BOSS.phases[boss.phase].speed * a.time;
    ctx.translate(boss.x, boss.y);
    ctx.rotate(act.aim);
    ctx.fillRect(0, -boss.radius, len, boss.radius * 2);
    ctx.strokeRect(0, -boss.radius, len, boss.radius * 2);
  } else if (act.id === 'laser') {
    ctx.translate(boss.x, boss.y);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, a.length, act.aim - a.sweep / 2, act.aim + a.sweep / 2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}

function drawBoss(ctx, world, view) {
  const boss = world.boss;
  if (!boss || !boss.awake) return;
  // Shots first, so the body covers the ones still leaving its hands.
  for (const s of world.bossShots) {
    ctx.save();
    ctx.translate(s.x, s.y);
    ctx.rotate(s.spin);
    if (s.kind === 'snow') {
      fillStrokeCircle(ctx, 0, 0, s.r, boss.theme.body === 'snowman' ? '#ffffff' : boss.theme.shot);
    } else {
      ctx.beginPath();
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * TAU;
        const r = s.r * (i % 2 ? 0.8 : 1.05);
        ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      ctx.closePath();
      fillStroke(ctx, boss.theme.shot, 3);
    }
    ctx.restore();
  }
  if (!boss.alive) return;
  if (boss.x < view.x0 - 200 || boss.x > view.x1 + 200 || boss.y < view.y0 - 200 || boss.y > view.y1 + 200) return;
  const act = boss.action;
  if (act && act.id === 'laser' && act.t >= act.windup && act.end) {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.strokeStyle = boss.theme.glow;
    ctx.globalAlpha = 0.5;
    ctx.lineWidth = 34;
    ctx.beginPath();
    ctx.moveTo(boss.x, boss.y);
    ctx.lineTo(act.end.x, act.end.y);
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 12;
    ctx.stroke();
    ctx.restore();
  }
  drawBossBody(ctx, world, boss);
}

function fillStrokeCircle(ctx, x, y, r, color, width = 3) {
  circlePath(ctx, x, y, r);
  fillStroke(ctx, color, width);
}

function drawBossBody(ctx, world, boss) {
  const th = boss.theme;
  const r = boss.radius;
  const time = world.time;
  const act = boss.action;
  const winding = act && act.t < act.windup;
  // Squash while winding up a slam, then a hop.
  const squash = winding && act.id === 'slam' ? 1 - (act.t / act.windup) * 0.15 : 1;
  const bob = Math.sin(boss.walk * 2) * 3;
  ctx.save();
  // Shadow.
  ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
  ctx.beginPath();
  ctx.ellipse(boss.x, boss.y + r * 0.75, r * 1.1, r * 0.4, 0, 0, TAU);
  ctx.fill();
  // An angry aura in the later phases.
  if (boss.phase > 0) {
    const pulse = 0.5 + Math.sin(time * (boss.phase === 2 ? 10 : 5)) * 0.5;
    ctx.globalAlpha = 0.25 + pulse * 0.2;
    ctx.fillStyle = boss.phase === 2 ? '#ff3b3b' : th.glow;
    circlePath(ctx, boss.x, boss.y, r * (1.25 + pulse * 0.08));
    ctx.fill();
    ctx.globalAlpha = 1;
  }
  ctx.translate(boss.x, boss.y + bob);
  ctx.scale(2 - squash, squash);
  const facing = Math.cos(boss.aim) >= 0 ? 1 : -1;
  if (th.body === 'snowman') drawSnowmanBoss(ctx, boss, r, facing, time);
  else if (th.body === 'robot') drawRobotBoss(ctx, boss, r, facing, time);
  else drawGolemBoss(ctx, boss, r, facing, time);
  // A white flash when hit.
  if (time - boss.lastHurt < 0.06) {
    ctx.globalAlpha = 0.45;
    ctx.fillStyle = '#ffffff';
    circlePath(ctx, 0, 0, r);
    ctx.fill();
  }
  ctx.restore();
  // Its name over its head.
  drawOutlinedText(ctx, boss.name, boss.x, boss.y - r * 1.55, 18, boss.phase === 2 ? '#ff6b6b' : th.glow, 'center', FONT_DISPLAY);
}

function bossEyes(ctx, boss, x, y, gap, size, facing) {
  const color = boss.phase === 2 ? '#ff3b3b' : boss.theme.glow;
  for (const s of [-1, 1]) {
    circlePath(ctx, x + s * gap + facing * 6, y, size);
    fillStroke(ctx, color, 3);
    ctx.fillStyle = INK;
    circlePath(ctx, x + s * gap + facing * 9, y + 1, size * 0.4);
    ctx.fill();
  }
}

function drawSnowmanBoss(ctx, boss, r, facing, time) {
  const th = boss.theme;
  // Stick arms, waving.
  ctx.strokeStyle = '#6b4226';
  ctx.lineWidth = 8;
  ctx.lineCap = 'round';
  for (const s of [-1, 1]) {
    const wave = Math.sin(time * 3 + s) * 0.3;
    ctx.beginPath();
    ctx.moveTo(s * r * 0.7, -r * 0.1);
    ctx.lineTo(s * r * 1.45, -r * (0.55 + wave));
    ctx.lineTo(s * r * 1.65, -r * (0.8 + wave));
    ctx.stroke();
  }
  fillStrokeCircle(ctx, 0, r * 0.15, r * 0.95, th.skin, 4);
  fillStrokeCircle(ctx, 0, -r * 0.75, r * 0.6, th.skin, 4);
  // Shading and coal buttons.
  ctx.fillStyle = th.dark;
  ctx.globalAlpha = 0.6;
  circlePath(ctx, r * 0.25, r * 0.35, r * 0.6);
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.fillStyle = INK;
  for (const y of [-0.1, 0.2, 0.5]) {
    circlePath(ctx, 0, r * y, 6);
    ctx.fill();
  }
  // Face: eyes and a carrot nose pointing where it looks.
  bossEyes(ctx, boss, 0, -r * 0.85, r * 0.22, 9, facing);
  ctx.beginPath();
  ctx.moveTo(facing * 4, -r * 0.68);
  ctx.lineTo(facing * r * 0.55, -r * 0.62);
  ctx.lineTo(facing * 4, -r * 0.56);
  ctx.closePath();
  fillStroke(ctx, '#ff8a3d', 3);
  // Top hat.
  ctx.fillStyle = INK;
  roundRectPath(ctx, -r * 0.55, -r * 1.3, r * 1.1, r * 0.14, 4);
  ctx.fill();
  roundRectPath(ctx, -r * 0.35, -r * 1.75, r * 0.7, r * 0.5, 6);
  ctx.fill();
  ctx.fillStyle = '#e63946';
  ctx.fillRect(-r * 0.35, -r * 1.36, r * 0.7, r * 0.1);
}

function drawGolemBoss(ctx, boss, r, facing, time) {
  const th = boss.theme;
  const act = boss.action;
  const raise = act && act.id === 'slam' && act.t < act.windup ? act.t / act.windup : 0;
  // Fists at the sides, raised for a slam.
  for (const s of [-1, 1]) {
    const fx = s * r * 1.05;
    const fy = r * 0.15 - raise * r * 0.9 + Math.sin(boss.walk * 2 + s) * 4;
    fillStrokeCircle(ctx, fx, fy, r * 0.38, th.dark, 4);
    ctx.strokeStyle = th.glow;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(fx - r * 0.15, fy - r * 0.05);
    ctx.lineTo(fx + r * 0.1, fy + r * 0.1);
    ctx.stroke();
  }
  // A lumpy rock body.
  ctx.beginPath();
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU;
    const k = 1 + Math.sin(i * 2.7) * 0.07;
    ctx.lineTo(Math.cos(a) * r * k, Math.sin(a) * r * k * 0.95);
  }
  ctx.closePath();
  fillStroke(ctx, th.skin, 4);
  // Glowing cracks.
  ctx.strokeStyle = th.glow;
  ctx.lineWidth = 4;
  ctx.globalAlpha = 0.6 + Math.sin(time * 4) * 0.3;
  ctx.beginPath();
  ctx.moveTo(-r * 0.5, r * 0.2);
  ctx.lineTo(-r * 0.2, r * 0.35);
  ctx.lineTo(-r * 0.25, r * 0.6);
  ctx.moveTo(r * 0.3, r * 0.1);
  ctx.lineTo(r * 0.55, r * 0.3);
  ctx.moveTo(r * 0.1, r * 0.45);
  ctx.lineTo(r * 0.25, r * 0.7);
  ctx.stroke();
  ctx.globalAlpha = 1;
  // Icing and gumdrops for the gingerbread giant, a leafy crown for the forest and island.
  if (th.icing) {
    ctx.strokeStyle = th.icing;
    ctx.lineWidth = 5;
    ctx.beginPath();
    for (let x = -r * 0.7; x <= r * 0.7; x += r * 0.2) ctx.lineTo(x, r * 0.7 + (Math.round(x / (r * 0.2)) % 2 ? 6 : -6));
    ctx.stroke();
    ['#ff5a5f', '#3ee07a', '#4aa8ff'].forEach((c, i) => fillStrokeCircle(ctx, 0, r * (-0.05 + i * 0.22), 7, c, 2));
  }
  if (th.crown) {
    for (let i = 0; i < 5; i++) fillStrokeCircle(ctx, (i - 2) * r * 0.32, -r * 0.95 - Math.abs(i - 2) * -6, r * 0.28, th.crown, 3);
  }
  // A scowling face.
  bossEyes(ctx, boss, 0, -r * 0.35, r * 0.28, 11, facing);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(-r * 0.45, -r * 0.62);
  ctx.lineTo(-r * 0.12, -r * 0.5);
  ctx.moveTo(r * 0.45, -r * 0.62);
  ctx.lineTo(r * 0.12, -r * 0.5);
  ctx.stroke();
  ctx.fillStyle = INK;
  roundRectPath(ctx, -r * 0.25, -r * 0.1, r * 0.5, r * 0.14, 5);
  ctx.fill();
}

function drawRobotBoss(ctx, boss, r, facing, time) {
  const th = boss.theme;
  // Legs and shoulders.
  for (const s of [-1, 1]) {
    const step = Math.sin(boss.walk * 2 + (s > 0 ? Math.PI : 0)) * 6;
    roundRectPath(ctx, s * r * 0.45 - r * 0.2, r * 0.6 + step, r * 0.4, r * 0.45, 8);
    fillStroke(ctx, th.dark, 4);
    fillStrokeCircle(ctx, s * r * 1.0, -r * 0.2, r * 0.36, th.dark, 4);
    // Arm cannons.
    roundRectPath(ctx, s * r * 1.0 - r * 0.15, -r * 0.1, r * 0.3, r * 0.6, 6);
    fillStroke(ctx, '#3a3f4b', 3);
  }
  // Body.
  roundRectPath(ctx, -r * 0.85, -r * 0.85, r * 1.7, r * 1.6, r * 0.3);
  fillStroke(ctx, th.skin, 4);
  ctx.fillStyle = th.dark;
  roundRectPath(ctx, -r * 0.6, r * 0.25, r * 1.2, r * 0.35, 8);
  ctx.fill();
  // Rivets.
  ctx.fillStyle = INK;
  for (const [x, y] of [[-0.7, -0.7], [0.7, -0.7], [-0.7, 0.6], [0.7, 0.6]]) {
    circlePath(ctx, x * r, y * r, 4);
    ctx.fill();
  }
  // Visor with a single eye that slides toward its aim, glowing hotter as the laser charges.
  roundRectPath(ctx, -r * 0.6, -r * 0.55, r * 1.2, r * 0.45, 12);
  fillStroke(ctx, '#1f2430', 3);
  const act = boss.action;
  const charging = act && act.id === 'laser';
  const eyeX = clamp(Math.cos(boss.aim), -1, 1) * r * 0.35;
  ctx.fillStyle = boss.phase === 2 ? '#ff3b3b' : th.glow;
  ctx.shadowColor = ctx.fillStyle;
  ctx.shadowBlur = charging ? 30 : 12;
  circlePath(ctx, eyeX, -r * 0.33, charging ? 16 + Math.sin(time * 30) * 3 : 12);
  ctx.fill();
  ctx.shadowBlur = 0;
  // Antenna.
  ctx.strokeStyle = INK;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(0, -r * 0.85);
  ctx.lineTo(0, -r * 1.25);
  ctx.stroke();
  fillStrokeCircle(ctx, 0, -r * 1.3, 9, Math.sin(time * 6) > 0 ? th.glow : '#ffffff', 3);
}

// The minimap and full map: a skull marker, pulsing red while it's close to you.
function drawBossMap(ctx, game, x, y, size, detailed) {
  const boss = game.boss;
  if (!bossActive(game)) return;
  const s = size / game.map.size;
  const bx = x + boss.x * s;
  const by = y + boss.y * s;
  const pulse = 1 + Math.sin(game.time * 6) * 0.15;
  const r = (detailed ? 14 : 9) * pulse;
  if (boss.playerNear) {
    ctx.strokeStyle = '#ff5a5f';
    ctx.lineWidth = 2;
    circlePath(ctx, bx, by, r + 6 + (game.time * 20) % 10);
    ctx.stroke();
  }
  circlePath(ctx, bx, by, r);
  fillStroke(ctx, boss.phase === 2 ? '#ff3b3b' : boss.theme.glow, 2);
  // A tiny skull.
  ctx.fillStyle = INK;
  circlePath(ctx, bx - r * 0.33, by - r * 0.1, r * 0.22);
  circlePath(ctx, bx + r * 0.33, by - r * 0.1, r * 0.22);
  ctx.fill();
  ctx.fillRect(bx - r * 0.3, by + r * 0.3, r * 0.6, r * 0.18);
  if (detailed) drawOutlinedText(ctx, boss.name, bx, by - r - 8, 13, '#ffffff', 'center', FONT_BODY);
}

// The big health bar across the top of the screen, and a red edge when it's close.
function drawBossHud(ctx, game, w, h) {
  const boss = game.boss;
  if (!boss || !boss.awake || !game.player.isGrounded()) return;
  const p = game.focus || game.player;
  const d = dist(p.x, p.y, boss.x, boss.y);
  const recent = game.time - (boss.playerHitAt || -99) < 6;
  const justDied = !boss.alive && game.time - boss.deathTime < 3;
  if (!justDied && (!boss.alive || (d > BOSS.barRange && !recent))) return;
  if (boss.alive && d < BOSS.warnRange) {
    const k = 1 - d / BOSS.warnRange;
    const pulse = 0.5 + Math.sin(game.time * 6) * 0.5;
    const grad = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, Math.max(w, h) * 0.75);
    grad.addColorStop(0, 'rgba(255, 40, 40, 0)');
    grad.addColorStop(1, `rgba(255, 40, 40, ${(0.12 + pulse * 0.1) * k})`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
  }
  // Between the counters (top left) and the minimap (top right); in a narrow window, centred
  // under the banner text instead.
  const left = 320;
  const right = w - 250;
  const roomy = right - left >= 300;
  const bw = roomy ? Math.min(520, right - left) : Math.min(420, w - 60);
  const x = roomy ? (left + right) / 2 - bw / 2 : w / 2 - bw / 2;
  const y = roomy ? 16 : 158;
  panel(ctx, x - 10, y - 6, bw + 20, 50, UI.panel, UI.radiusSmall);
  const phase = BOSS.phases[boss.phase];
  label(ctx, boss.name.toUpperCase(), x, y + 7, boss.phase === 2 ? '#ff6b6b' : boss.theme.glow, 'left', UI.size.small);
  const tag = !boss.alive ? 'DEFEATED' : phase.name ? phase.name.toUpperCase() : boss.playerNear ? 'NEARBY!' : `${Math.round(d / 10)} m`;
  label(ctx, tag, x + bw, y + 7, boss.playerNear || phase.name ? '#ff6b6b' : UI.muted, 'right', UI.size.tiny);
  const k = clamp(boss.health / boss.maxHealth, 0, 1);
  roundRectPath(ctx, x, y + 18, bw, 16, 8);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
  ctx.fill();
  if (k > 0) {
    roundRectPath(ctx, x, y + 18, Math.max(16, bw * k), 16, 8);
    ctx.fillStyle = boss.phase === 2 ? '#ff3b3b' : boss.phase === 1 ? '#ff8a3d' : '#e8c341';
    ctx.fill();
  }
  // Notches where the phases change.
  ctx.fillStyle = INK;
  for (const ph of BOSS.phases) if (ph.above > 0) ctx.fillRect(x + bw * ph.above - 1.5, y + 18, 3, 16);
}
