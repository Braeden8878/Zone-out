// Bot brains. Each bot re-thinks its goal a few times a second and steers, aims and shoots every frame.
// Personality (Rusher, Looter, Camper) changes what it values; difficulty changes how well it aims.

// Builds a believable gamer tag like "SneakyPanda42", "salty_otter" or "xXPickleXx".
function makeUsername(taken) {
  const { adjectives, nouns, titles } = NAME_PARTS;
  const styles = [
    () => `${pick(adjectives)}${pick(nouns)}${randInt(1, 99)}`,
    () => `${pick(adjectives).toLowerCase()}_${pick(nouns).toLowerCase()}`,
    () => `xX${pick(nouns)}Xx`,
    () => `${pick(nouns)}${pick(titles)}`,
    () => `its${pick(nouns)}${randInt(100, 999)}`,
    () => `${pick(titles)}${pick(nouns)}`,
    () => `${pick(nouns).toLowerCase()}${randInt(2005, 2016)}`,
    () => `Not${pick(adjectives)}`,
    () => `${pick(adjectives)}${pick(nouns)}`,
  ];
  for (let i = 0; i < 50; i++) {
    const name = pick(styles)();
    if (name.length <= 16 && !taken.has(name)) {
      taken.add(name);
      return name;
    }
  }
  return `Player${randInt(1000, 9999)}`;
}

// Every bot gets its own spin on its personality and difficulty: sharper or sloppier aim,
// quicker or slower reactions, more or less aggression and its own favourite weapons.
function varyPersonality(typeId, difficultyId) {
  const base = DIFFICULTIES[difficultyId];
  const skill = rand(0.75, 1.3);
  const diff = {
    ...base,
    aimError: base.aimError * rand(0.7, 1.45) / Math.sqrt(skill),
    reaction: base.reaction * rand(0.75, 1.35),
    leadSkill: clamp(base.leadSkill * rand(0.7, 1.25) * skill, 0, 1),
    shotDelay: base.shotDelay * rand(0.8, 1.3),
    turnSpeed: base.turnSpeed * rand(0.85, 1.2),
    sight: base.sight * rand(0.9, 1.12),
  };
  const type = BOT_TYPES[typeId];
  const aggression = rand(0.7, 1.35);
  const extras = shuffle(Object.keys(WEAPONS).filter(id => !WEAPONS[id].ultimate && !WEAPONS[id].secret)).slice(0, randInt(1, 2));
  const kept = type.favorites.filter(() => chance(0.8));
  return {
    diff,
    type: {
      ...type,
      favorites: [...new Set([...kept, ...extras])],
      lootRange: type.lootRange * rand(0.8, 1.3),
      huntRange: type.huntRange * aggression * base.aggression,
      fleeBelowGear: type.fleeBelowGear * (2 - aggression),
      rangeMultiplier: (type.rangeMultiplier || 1) * rand(0.85, 1.15),
    },
    aggression,
  };
}

function createBrain(typeId, difficultyId) {
  const style = varyPersonality(typeId, difficultyId);
  return {
    type: style.type,
    typeId,
    diff: style.diff,
    // The difficulty is how well a bot fights you and your team. Against other bots (and the
    // boss) every bot shoots at Normal skill, so matches last as long at every difficulty.
    vsBots: varyPersonality(typeId, 'normal').diff,
    aggression: style.aggression,
    // Seconds of slack this bot keeps when walking to the next circle. Campers cut it close.
    zoneMargin: typeId === 'camper' ? rand(3, 6) : rand(8, 16),
    path: null,
    pathGoal: null,
    pathTime: -99,
    repath: false,
    stuckCount: 0,
    avoid: null,
    ambush: null,
    ambushCooldown: 0,
    thinkTimer: rand(0, 0.3),
    goal: 'wander',
    target: null,
    reaction: 0,
    goalPoint: null,
    lootTarget: null,
    // Bots need a moment after each thing they pick up or open.
    lootReady: 0,
    zoneVersion: -1,
    zonePoint: null,
    campSpot: null,
    strafe: 1,
    strafeTimer: 0,
    stuckTimer: 0,
    lastX: 0,
    lastY: 0,
    detour: null,
    detourTimer: 0,
    aimDrift: rand(0, TAU),
    lastAttacker: null,
    attackedTime: -9,
    lastSeen: null,
    lastThrow: -99,
    bowGoal: 0.8,
    landing: null,
    jumpAt: 1,
    ultimate: null,
    // Named locations this bot has already passed through, and the one it is walking to.
    visited: new Set(),
    rotation: null,
  };
}

// Can `viewer` spot `target`? Bushes, roofs and smoke hide people unless you are close.
function canSee(world, viewer, target, range) {
  if (!target.isGrounded()) return false;
  const d2 = distSq(viewer.x, viewer.y, target.x, target.y);
  if (d2 > range * range) return false;
  if (d2 > 90 * 90 && (inSmoke(world, target.x, target.y) || smokeBlocks(world, viewer.x, viewer.y, target.x, target.y))) return false;
  const revealed = target.revealedUntil > world.time;
  // A faded Ghost is only spotted up close.
  if (!revealed && target.ghostFade >= 0.5 && d2 > (range * CHARACTER_ABILITIES.ghost.botSpot) ** 2) return false;
  if (!revealed && d2 > 140 * 140 && isInBush(world.map, target.x, target.y)) return false;
  const room = buildingAt(world.map, target.x, target.y);
  if (!revealed && room && d2 > 240 * 240 && buildingAt(world.map, viewer.x, viewer.y) !== room) return false;
  return hasLineOfSight(world.map, viewer.x, viewer.y, target.x, target.y);
}

function updateBot(world, bot, dt) {
  const brain = bot.brain;
  if (bot.downed) {
    updateDownedBot(world, bot, dt);
    return;
  }
  if (isFrozen(world, bot)) {
    bot.move(world, 0, 0, dt);
    return;
  }
  brain.thinkTimer -= dt;
  if (brain.thinkTimer <= 0) {
    brain.thinkTimer = rand(0.18, 0.32);
    think(world, bot, brain);
  }
  brain.reaction -= dt;
  const move = keepInZone(world, bot, brain, act(world, bot, brain, dt));
  steer(world, bot, brain, move, dt);
}

function think(world, bot, brain) {
  updateTarget(world, bot, brain);
  chooseWeapon(bot, brain, world);
  if (bot.inventory.autoMerge()) world.effects.sparkle(bot.x, bot.y, ['#ffd23f', '#ffffff'], 10);
  // Every few seconds each bot decides whether it is the kind to patch up mid fight right now.
  if (world.time >= (brain.healRollAt || 0)) {
    brain.healsInFight = chance(brain.diff.healInFight);
    brain.healsVsBots = chance((brain.vsBots || brain.diff).healInFight);
    brain.healRollAt = world.time + 6;
  }
  brain.goal = chooseGoal(world, bot, brain);
  // A doorway ambush ends for good once anything else (a fight, the storm) takes over.
  if (brain.goal !== 'ambush' && brain.ambush) {
    brain.ambush = null;
    brain.ambushCooldown = world.time + rand(35, 60);
  }
  maybeThrow(world, bot, brain);
}

// Frags go where an enemy was last seen when they have ducked behind cover.
// Smoke goes down when a hurt bot needs to get away.
function maybeThrow(world, bot, brain) {
  const t = bot.inventory.throwable;
  const aimedAt = (brain.lastSeen && brain.lastSeen.ch) || brain.target;
  const often = aimedAt ? skillVs(world, brain, aimedAt).throwChance : brain.vsBots.throwChance;
  if (!t || world.time - brain.lastThrow < 6 / often || bot.healing) return;
  if (t.throwId === 'frag') {
    const seen = brain.lastSeen;
    if (!seen || !seen.ch.alive || world.time - seen.time > 3.5) return;
    // Normally only at someone hiding out of sight; smart bots also punish anyone healing.
    const visible = brain.target && hasLineOfSight(world.map, bot.x, bot.y, brain.target.x, brain.target.y);
    if (visible && !(brain.diff.cover && seen.ch.healing)) return;
    const d = dist(bot.x, bot.y, seen.x, seen.y);
    if (d < 190 || d > throwRange(world) || !chance(Math.min(1, 0.5 * often))) return;
    bot.aim = angleTo(bot.x, bot.y, seen.x, seen.y);
    throwGrenade(world, bot, seen.x + rand(-40, 40), seen.y + rand(-40, 40));
    brain.lastThrow = world.time;
  } else if (brain.target && bot.health + bot.shield < (brain.diff.cover ? 90 : 45) && chance(Math.min(1, 0.6 * often))) {
    const a = angleTo(bot.x, bot.y, brain.target.x, brain.target.y);
    throwGrenade(world, bot, bot.x + Math.cos(a) * 90, bot.y + Math.sin(a) * 90);
    brain.lastThrow = world.time;
    brain.goal = 'flee';
  }
}

function updateTarget(world, bot, brain) {
  // Heads-down looting in the first minute: bots only notice people who come close.
  // Harder bots spot you (and your team) from further away; other bots at the Normal range.
  const home = homeArea(world, bot, brain);
  const sightFor = skill => {
    const full = skill.sight * brain.type.sightBonus * sightModifier(world);
    return home ? Math.min(full, CONFIG.earlySight) : full;
  };
  const sight = Math.max(sightFor(brain.diff), sightFor(brain.vsBots || brain.diff));
  const botSight = sightFor(brain.vsBots || brain.diff);
  let best = null;
  let bestD = Infinity;
  for (const other of world.charBuckets.query(bot.x, bot.y, sight)) {
    if (other === bot || !other.alive || sameTeam(bot, other)) continue;
    // Someone already knocked down is a low priority while anyone else is shooting back.
    const d = distSq(bot.x, bot.y, other.x, other.y) * (other.downed ? 6 : 1);
    if (d < bestD && canSee(world, bot, other, skillVs(world, brain, other) === brain.diff ? sightFor(brain.diff) : botSight)) {
      best = other;
      bestD = d;
    }
  }
  // Boss Mode: the boss is fair game when it's closer than anyone else.
  const bossTarget = bossAsBotTarget(world, bot, botSight, bestD);
  if (bossTarget) best = bossTarget;
  // A teammate's fight (or a ping) gives the enemy's position away to the whole team.
  if (!best && isTeamMode(world)) best = teamThreat(world, bot, sight * 1.4);
  // Getting shot gives away the shooter's position for a few seconds.
  if (!best && brain.lastAttacker && brain.lastAttacker.alive && world.time - brain.attackedTime < 3) {
    best = brain.lastAttacker;
  }
  if (best && best !== brain.target) brain.reaction = skillVs(world, brain, best).reaction * rand(0.7, 1.3);
  brain.target = best;
  if (best) brain.lastSeen = { x: best.x, y: best.y, time: world.time, ch: best };
  if (best) squadCallout(world, bot, best);
}

function chooseGoal(world, bot, brain) {
  const zone = world.zone;
  const hp = bot.health + bot.shield;
  const target = brain.target;
  const targetDist = target ? dist(bot.x, bot.y, target.x, target.y) : Infinity;
  const armed = bot.inventory.hasGun();
  const endgame = isEndgame(world);

  if (!zone.isInside(bot.x, bot.y, 40) || zoneIsUrgent(world, bot, brain)) return 'zone';
  // Duos and Squads: get a downed teammate back up when it's safe enough.
  const squadUrgent = squadUrgentGoal(world, bot, brain, targetDist, world.time - brain.attackedTime < 3);
  if (squadUrgent) return squadUrgent;
  // In the last few, bots move into the next circle as soon as it is shown instead of cutting it close.
  if (endgame && zone.state !== 'done' && !zone.isInsideNext(bot.x, bot.y, 70)) return 'zone';
  if (bot.healing && (targetDist > 260 || hp < 30)) return 'heal';
  // Easy bots rarely stop to heal with an enemy around; smart ones do it from cover (below).
  const enemyNear = target && targetDist < 700;
  const skill = target ? skillVs(world, brain, target) : brain.diff;
  const healsNow = skill === brain.diff ? brain.healsInFight : brain.healsVsBots;
  if (hp < 60 && bot.inventory.bestHeal(bot.health, bot.shield, bot) && targetDist > 380 && (!enemyNear || healsNow)) return 'heal';
  // Halfway through opening the Ultimate drop: keep at it unless someone is right there.
  if (bot.opening && targetDist > 300) return 'ultimate';
  brain.ultimate = botWantsUltimate(world, bot, brain);
  if (brain.ultimate && targetDist > 420) return 'ultimate';
  // Early on, bots focus on looting unless someone is close or shooting at them. Later, they
  // only go out of their way for a fight within their personality's range (PACING.engage);
  // anyone who shoots them gets a response at any range, and in the endgame everyone fights.
  const underFire = world.time - brain.attackedTime < 4 || (isTeamMode(world) && !!teamThreat(world, bot, brain.diff.sight));
  const lootingPhase = world.time - bot.landedTime < CONFIG.lootGracePeriod && targetDist > PACING.landingEngage && !underFire;
  // Hard and Insane bots charge anyone who is low or just lost their shield.
  // (Only against you and your team: among themselves bots fight at Normal, for the pacing.)
  brain.pushing = !!(target && armed && skill.pushWeak && !lootingPhase
    && target.health + target.shield < PUSH_WEAK_BELOW && targetDist < skill.sight);
  const worthIt = endgame || underFire || brain.pushing || targetDist <= engageRange(world, brain, target);
  if (target && !lootingPhase && worthIt) {
    // With only a melee weapon, bots brawl when someone is close and run otherwise.
    if (!armed) return targetDist < 230 ? 'fight' : 'flee';
    if (!endgame && brain.type.fleeBelowGear && bot.inventory.gearScore() < brain.type.fleeBelowGear && targetDist > 220) return 'flee';
    if (hp < (endgame ? 20 : PACING.retreatBelow) && targetDist > PACING.retreatMinDist) return 'cover';
    // Smart bots break off to cover to heal or reload, unless they are finishing someone off.
    if (skill.cover && !brain.pushing && targetDist > 170) {
      if (hp < 90 && bot.inventory.bestHeal(bot.health, bot.shield, bot) && healsNow) return 'cover';
      if (bot.isReloading() && hp < 150) return 'cover';
    }
    return 'fight';
  }
  // Endgame: everyone goes looking for the nearest enemy, except campers already holding a good spot.
  if (endgame && armed) {
    const spot = brain.typeId === 'camper' ? pickCampSpot(world, bot, brain) : null;
    if (spot && dist(bot.x, bot.y, spot.x, spot.y) < 250) return 'camp';
    if (findNearestEnemy(world, bot, brain)) return 'hunt';
  }
  // Teammates stay together (and go where you ping) before wandering off to loot or camp.
  const squadIdle = squadIdleGoal(world, bot, brain);
  if (squadIdle) return squadIdle;
  if (armed && wantsAmbush(world, bot, brain)) return 'ambush';
  if (findLootTarget(world, bot, brain)) return 'loot';
  // Even rushers give everyone a quiet first minute to loot before they go looking for trouble.
  const settled = world.time - bot.landedTime > CONFIG.lootGracePeriod && world.time > PACING.rusherHuntAfter;
  if (brain.typeId === 'rusher' && armed && settled && findHuntTarget(world, bot, brain)) return 'hunt';
  if (brain.typeId === 'camper' && pickCampSpot(world, bot, brain)) return 'camp';
  // Nothing to loot here: walk to another named location inside the safe zone.
  if (!homeArea(world, bot, brain) && pickRotation(world, bot, brain)) return 'rotate';
  return 'wander';
}

// The last few players, late enough in the match: everyone hunts.
function isEndgame(world) {
  return world.aliveCount() <= ENDGAME.players && world.time >= ENDGAME.notBefore;
}

// Whether a bot that is busy with something else (the zone, the Ultimate drop) shoots at target.
function wantsFight(world, bot, brain, target) {
  if (isEndgame(world) || world.time - brain.attackedTime < 4) return true;
  return dist(bot.x, bot.y, target.x, target.y) <= Math.min(engageRange(world, brain, target), 600);
}

// How far this bot will go out of its way to start a fight right now.
function engageRange(world, brain, target = null) {
  const aggression = target ? skillVs(world, brain, target).aggression : brain.diff.aggression;
  if (world.time < PACING.calmUntil) return PACING.calmEngage * Math.min(1, aggression);
  return PACING.engage[brain.typeId] * brain.aggression * aggression;
}

// Hard bots pull a door shut when it stands between them and an enemy while they hide or heal.
function shutDoorOnEnemy(world, bot, brain, target) {
  if (!target || !brain.diff.doors || world.time < (brain.doorShutAt || 0)) return;
  const door = nearestDoor(world, bot, 110);
  if (!door || !door.open) return;
  const viaDoor = dist(bot.x, bot.y, door.cx, door.cy) + dist(target.x, target.y, door.cx, door.cy);
  if (viaDoor > dist(bot.x, bot.y, target.x, target.y) * 1.25) return;
  if (setDoorOpen(world, door, false, bot)) brain.doorShutAt = world.time + 4;
}

// Picks (or keeps) a named location to walk to: inside the next circle, one this bot has not
// visited yet, not too close and not across the whole map.
function pickRotation(world, bot, brain) {
  const r = PACING.rotate;
  const zone = world.zone;
  const cur = brain.rotation;
  if (cur) {
    const d = dist(bot.x, bot.y, cur.x, cur.y);
    if (d < r.arrive) {
      brain.visited.add(cur.loc);
      brain.rotation = null;
    } else if (zone.isInsideNext(cur.x, cur.y, 120)) {
      return cur;
    }
  }
  const circle = zone.next || zone.current;
  const inside = world.map.locations.filter(l => dist(l.x, l.y, circle.x, circle.y) < circle.r - 150);
  let options = inside.filter(l => {
    const d = dist(bot.x, bot.y, l.x, l.y);
    return !brain.visited.has(l) && d > r.minDist && d < r.maxDist;
  });
  if (!options.length) options = inside.filter(l => dist(bot.x, bot.y, l.x, l.y) > r.arrive * 2);
  if (!options.length) return null;
  // Prefer places few other bots are already heading to, so they don't all pile into one.
  const claims = world.rotationClaims || (world.rotationClaims = new Map());
  if (cur) claims.set(cur.loc, Math.max(0, (claims.get(cur.loc) || 1) - 1));
  const fewest = Math.min(...options.map(l => claims.get(l) || 0));
  const loc = pick(options.filter(l => (claims.get(l) || 0) === fewest));
  claims.set(loc, (claims.get(loc) || 0) + 1);
  const spot = nearestWalkable(world.map, loc.x + rand(-180, 180), loc.y + rand(-180, 180));
  brain.rotation = { x: spot.x, y: spot.y, loc };
  return brain.rotation;
}

// Fights, chases and wandering never lead a bot out of the safe zone. In the endgame the
// next circle counts as the safe zone too, so bots don't get caught by the shrink mid-fight.
function keepInZone(world, bot, brain, point) {
  if (!point || brain.goal === 'zone') return point;
  const zone = world.zone;
  const endgame = isEndgame(world);
  const circles = [zone.current];
  if (endgame && zone.next && zone.state !== 'done') circles.push(zone.next);
  let { x, y } = point;
  for (const c of circles) {
    const limit = Math.max(0, c.r - 60);
    const d = dist(x, y, c.x, c.y);
    if (d > limit) {
      const k = d > 0 ? limit / d : 0;
      x = c.x + (x - c.x) * k;
      y = c.y + (y - c.y) * k;
    }
  }
  return x === point.x && y === point.y ? point : { x, y };
}

// Time to head for the next circle? Compares how long the walk takes (with some extra for
// going around buildings) against when the storm's edge will reach this bot.
function zoneIsUrgent(world, bot, brain) {
  const zone = world.zone;
  if (zone.state === 'done' || zone.isInsideNext(bot.x, bot.y, 60)) return false;
  const target = zone.next || zone.current;
  const distance = Math.max(0, dist(bot.x, bot.y, target.x, target.y) - target.r * 0.7);
  const travelTime = (distance * 1.35) / (CONFIG.moveSpeed * 0.85);
  const margin = brain ? brain.zoneMargin : 10;
  return zone.timeUntilEdgeReaches(bot.x, bot.y) < travelTime + margin;
}

// Holding a doorway: a bot inside a building sometimes waits just inside a door, facing it,
// for a few seconds before moving on. Campers do it far more often.
function wantsAmbush(world, bot, brain) {
  const a = brain.ambush;
  if (a) {
    if (world.time < a.until && world.zone.isInsideNext(a.x, a.y, 80) && !a.door.dead) return true;
    brain.ambush = null;
    brain.ambushCooldown = world.time + rand(35, 60);
    return false;
  }
  if (world.time < brain.ambushCooldown || world.time - bot.landedTime < CONFIG.lootGracePeriod) return false;
  if (!chance(brain.typeId === 'camper' ? 0.12 : 0.03)) return false;
  const b = buildingAt(world.map, bot.x, bot.y);
  if (!b || !b.doors.length) return false;
  const doorway = pick(b.doors);
  if (doorway.ob.dead) return false;
  const [ox, oy] = DOOR_OUTWARD[doorway.side];
  const spot = { x: doorway.x - ox * 90 + rand(-25, 25) * oy, y: doorway.y - oy * 90 + rand(-25, 25) * ox };
  if (!isWalkable(world.map, spot.x, spot.y)) return false;
  brain.ambush = { ...spot, door: doorway.ob, face: { x: doorway.x, y: doorway.y }, until: world.time + rand(8, 16) };
  return true;
}

function zonePoint(world, brain) {
  const zone = world.zone;
  if (brain.zoneVersion !== zone.version || !brain.zonePoint) {
    const target = zone.next || zone.current;
    const a = rand(0, TAU);
    const d = rand(0, target.r * 0.6);
    brain.zonePoint = { x: target.x + Math.cos(a) * d, y: target.y + Math.sin(a) * d };
    brain.zoneVersion = zone.version;
  }
  return brain.zonePoint;
}

// Picks the nearest chest or useful item within this bot's loot range.
// For their first minute on the ground bots loot around where they landed,
// so neighbours rarely run into each other straight away.
function homeArea(world, bot, brain) {
  return brain.landing && world.time - bot.landedTime < CONFIG.lootGracePeriod ? brain.landing : null;
}

// Whether loot belongs to a real player right now: they opened or won it, or they are nearer to it
// than this bot (see BOT_LOOTING).
function playerWants(world, bot, thing) {
  if (thing.claim && world.time < thing.claim.until && thing.claim.by.alive && thing.claim.by !== bot) return true;
  if (world.demo) return false;
  const d = dist(bot.x, bot.y, thing.x, thing.y);
  return world.characters.some(p => p.isPlayer && p.alive && !p.downed && p.isGrounded()
    && dist(p.x, p.y, thing.x, thing.y) < Math.min(d, sameTeam(p, bot) ? BOT_LOOTING.teamSpace : BOT_LOOTING.space));
}

function findLootTarget(world, bot, brain) {
  const home = homeArea(world, bot, brain);
  const range = home ? Math.min(brain.type.lootRange, 600) : brain.type.lootRange;
  let best = null;
  let bestScore = Infinity;
  const consider = (target, value) => {
    if (value <= 0) return;
    const d = dist(bot.x, bot.y, target.x, target.y);
    if (d > range || !world.zone.isInside(target.x, target.y, 30)) return;
    if (home && dist(home.x, home.y, target.x, target.y) > CONFIG.homeRadius) return;
    // Your teammates only loot near you.
    if (!squadLootAllowed(world, bot, target.x, target.y)) return;
    const score = d / value;
    if (score < bestScore) {
      if (playerWants(world, bot, target)) return;
      bestScore = score;
      best = target;
    }
  };
  for (const chest of world.chests) {
    // The Ultimate drop has its own goal, with its own rules for who goes.
    if (chest.opened || chest.ultimate) continue;
    // Somewhere this bot couldn't reach a moment ago: leave it for a while.
    if (brain.avoid && brain.avoid.target === chest && world.time < brain.avoid.until) continue;
    // Supply drops and hot zone chests are worth a long walk.
    if ((chest.supply || chest.hot) && dist(bot.x, bot.y, chest.x, chest.y) < 2600 && squadLootAllowed(world, bot, chest.x, chest.y)) {
      const d = dist(bot.x, bot.y, chest.x, chest.y);
      if (d / 8 < bestScore) {
        bestScore = d / 8;
        best = chest;
      }
    } else {
      consider(chest, { basic: 3, rare: 4.5, epic: 7 }[chest.tier]);
    }
  }
  for (const box of world.lootBoxes) {
    if (box.visited.has(bot)) continue;
    let value = 0;
    for (const item of box.items) value = Math.max(value, itemValue(bot, item));
    // A whole player's worth of gear is worth going out of the way for, especially for looters.
    consider(box, value * (brain.typeId === 'looter' ? 2 : 1.4));
  }
  for (const gi of world.itemBuckets.query(bot.x, bot.y, range)) {
    if (gi.taken || (brain.avoid && brain.avoid.target === gi && world.time < brain.avoid.until)) continue;
    consider(gi, itemValue(bot, gi.item));
  }
  brain.lootTarget = best;
  return best;
}

function itemValue(bot, item) {
  const inv = bot.inventory;
  if (item.kind === 'throwable') {
    const t = inv.throwable;
    if (!t) return 2;
    return t.throwId === item.throwId && t.tier === item.tier && t.amount < inv.throwMax(t.throwId) ? 1.2 : 0;
  }
  if (item.kind === 'consumable') return inv.consumables[item.id] < inv.healMax(item.id) ? 1.5 : 0;
  if (item.kind === 'revive') return inv.selfRevives > 0 ? 0 : 4;
  if (item.kind === 'ammo') {
    return inv.usesAmmo(item.ammoType) && inv.ammo[item.ammoType] < inv.ammoMax(item.ammoType) * 0.6 ? 1.2 : 0;
  }
  if (inv.freeSlot() >= 0) return 2.5 + item.tier * 0.5;
  const worst = worstWeaponIndex(bot);
  return carryValue(item) > carryValue(inv.weapons[worst]) + 2 ? 2 : 0;
}

function worstWeaponIndex(bot) {
  let worst = 0;
  bot.inventory.weapons.forEach((w, i) => {
    if (w && carryValue(w) < carryValue(bot.inventory.weapons[worst])) worst = i;
  });
  return worst;
}

function findHuntTarget(world, bot, brain) {
  let best = null;
  let bestD = brain.type.huntRange;
  for (const other of world.charBuckets.query(bot.x, bot.y, bestD)) {
    if (other === bot || !other.isGrounded() || sameTeam(bot, other)) continue;
    const d = dist(bot.x, bot.y, other.x, other.y);
    if (d < bestD) {
      bestD = d;
      best = other;
    }
  }
  brain.goalPoint = best ? { x: best.x, y: best.y } : null;
  return best;
}

// Late in the match, the nearest enemy anywhere on the map (bot or player alike).
function findNearestEnemy(world, bot, brain) {
  let best = null;
  let bestD = Infinity;
  for (const other of world.characters) {
    if (other === bot || !other.alive || !other.isGrounded() || sameTeam(bot, other)) continue;
    const d = distSq(bot.x, bot.y, other.x, other.y);
    if (d < bestD) {
      bestD = d;
      best = other;
    }
  }
  brain.goalPoint = best ? { x: best.x, y: best.y } : null;
  return best;
}

function pickCampSpot(world, bot, brain) {
  const spot = brain.campSpot;
  if (spot && world.zone.isInsideNext(spot.x, spot.y, 50)) return spot;
  let best = null;
  let bestD = 1800;
  for (const b of world.map.buildings) {
    const cx = b.x + b.w / 2;
    const cy = b.y + b.h / 2;
    const d = dist(bot.x, bot.y, cx, cy);
    if (d < bestD && world.zone.isInsideNext(cx, cy, 80)) {
      bestD = d;
      best = { x: cx + rand(-b.w * 0.25, b.w * 0.25), y: cy + rand(-b.h * 0.25, b.h * 0.25) };
    }
  }
  brain.campSpot = best;
  return best;
}

// Picks the weapon that best suits the current fight distance.
function chooseWeapon(bot, brain, world = null) {
  const inv = bot.inventory;
  const target = brain.target;
  const d = target ? dist(bot.x, bot.y, target.x, target.y) : 400;
  let bestIndex = -1;
  let bestScore = -Infinity;
  inv.weapons.forEach((w, i) => {
    if (!w || !inv.hasAmmoFor(w)) return;
    const stats = WEAPONS[w.weaponId];
    let score = weaponPower(w) - Math.abs(stats.botRange - d) * 0.03;
    // Never point a rocket or a black hole at someone standing inside its own blast.
    const blast = stats.splash || stats.blast || (stats.vortex ? stats.vortex.radius : 0);
    if (blast && d < blast + 60) score -= 100;
    // A meteor is an opening move: call it down on someone spotted at range, before closing in.
    if (stats.projectile === 'beacon' && brain.target && d > blast + 60 && d < stats.range * 0.9) score += 40;
    // Launch the drone as soon as a fight starts, so it helps for the whole fight.
    if (stats.projectile === 'drone' && brain.target && world && !hasActiveDrone(world, bot)) score += 40;
    // A drone already in the air: use something else until it's gone.
    if (stats.projectile === 'drone' && world && hasActiveDrone(world, bot)) score -= 100;
    if (brain.typeId === 'camper' && (w.weaponId === 'sniper' || w.weaponId === 'rifle')) score += 6;
    if (i === inv.active) score += 2;
    if (score > bestScore) {
      bestScore = score;
      bestIndex = i;
    }
  });
  if (bestIndex >= 0) bot.switchSlot(bestIndex);
  else bot.switchSlot(MELEE_SLOT);
}

// Runs the current goal. Returns the point the bot wants to move to (or null to stand still).
function act(world, bot, brain, dt) {
  const target = brain.target && brain.target.alive ? brain.target : null;
  if (target) aimAt(world, bot, brain, target, dt);
  else if (Math.hypot(bot.vx, bot.vy) > 40) turnToward(bot, Math.atan2(bot.vy, bot.vx), brain.diff.turnSpeed * 0.5, dt);

  const item = bot.inventory.current();
  // An empty gun reloads, unless the bot is healing (a reload would cancel the heal, and the
  // heal would cancel the reload, every frame): it reloads once the heal is done.
  if (item && item.ammoInMag === 0 && !bot.isReloading() && !bot.healing && brain.goal !== 'heal') bot.startReload();
  if (bot.charging && !target) bot.releaseBow(world);
  const needsTarget = brain.goal === 'fight' || brain.goal === 'cover' || brain.goal === 'flee';
  if (needsTarget && !target) {
    brain.thinkTimer = 0;
    return null;
  }

  switch (brain.goal) {
    case 'zone':
      // On the move to the next circle, only shoot back or at someone close.
      if (target && wantsFight(world, bot, brain, target)) tryShoot(world, bot, brain, target, dt);
      return zonePoint(world, brain);
    case 'fight':
      tryShoot(world, bot, brain, target, dt);
      return fightPosition(world, bot, brain, target, dt);
    case 'cover':
    case 'flee': {
      tryShoot(world, bot, brain, target, dt);
      shutDoorOnEnemy(world, bot, brain, target);
      if (brain.goal === 'cover') {
        // Safe behind something: smart bots heal up or reload, then go back in.
        if (brain.diff.cover && !hasLineOfSight(world.map, bot.x, bot.y, target.x, target.y)) {
          const heal = bot.inventory.bestHeal(bot.health, bot.shield, bot);
          if (!bot.healing && heal && bot.health + bot.shield < 190) bot.startHeal(heal);
          else if (!bot.healing && !bot.isReloading()) bot.startReload();
          return null;
        }
        const cover = findCover(world.map, bot.x, bot.y, target.x, target.y);
        if (cover) return cover;
      }
      const away = angleTo(target.x, target.y, bot.x, bot.y);
      return { x: bot.x + Math.cos(away) * 300, y: bot.y + Math.sin(away) * 300 };
    }
    case 'heal':
      shutDoorOnEnemy(world, bot, brain, target);
      if (!bot.healing) bot.startHeal(bot.inventory.bestHeal(bot.health, bot.shield, bot));
      return null;
    case 'loot':
      return lootStep(world, bot, brain);
    case 'hunt':
      return brain.goalPoint;
    case 'rotate':
      topUpAmmo(bot);
      return brain.rotation;
    case 'revive':
    case 'regroup':
    case 'ping':
    case 'rebootCard':
    case 'reboot':
      if (target && wantsFight(world, bot, brain, target)) tryShoot(world, bot, brain, target, dt);
      return squadGoalPoint(world, bot, brain, dt);
    case 'ultimate': {
      if (target && wantsFight(world, bot, brain, target)) tryShoot(world, bot, brain, target, dt);
      const drop = brain.ultimate || activeUltimateDrop(world);
      if (!drop) return null;
      // Gather around the beam while it falls, then crack it open.
      if (!drop.landed) return dist(bot.x, bot.y, drop.x, drop.y) > 160 ? drop : null;
      if (drop.chest.opened) {
        brain.thinkTimer = 0;
        return null;
      }
      if (dist(bot.x, bot.y, drop.x, drop.y) > CONFIG.pickupRange * 0.8) return drop;
      bot.startOpening(world, drop.chest);
      return null;
    }
    case 'ambush': {
      topUpAmmo(bot);
      const a = brain.ambush;
      if (!a) return null;
      if (!target) turnToward(bot, angleTo(bot.x, bot.y, a.face.x, a.face.y), brain.diff.turnSpeed * 0.6, dt);
      return dist(bot.x, bot.y, a.x, a.y) > 20 ? a : null;
    }
    case 'camp':
      topUpAmmo(bot);
      return brain.campSpot && dist(bot.x, bot.y, brain.campSpot.x, brain.campSpot.y) > 30 ? brain.campSpot : null;
    default:
      topUpAmmo(bot);
      if (!brain.goalPoint || dist(bot.x, bot.y, brain.goalPoint.x, brain.goalPoint.y) < 60) {
        brain.goalPoint = wanderPoint(world, bot);
      }
      return brain.goalPoint;
  }
}

// A nearby random spot that is still inside the safe zone.
function wanderPoint(world, bot) {
  const c = world.zone.current;
  const home = homeArea(world, bot, bot.brain);
  for (let i = 0; i < 10; i++) {
    const a = rand(0, TAU);
    const from = home || bot;
    const d = home ? rand(80, CONFIG.homeRadius) : rand(300, 1200);
    const x = from.x + Math.cos(a) * d;
    const y = from.y + Math.sin(a) * d;
    if (world.zone.isInside(x, y, 150) && isWalkable(world.map, x, y)) return { x, y };
  }
  return { x: lerp(bot.x, c.x, 0.3), y: lerp(bot.y, c.y, 0.3) };
}

function topUpAmmo(bot) {
  const item = bot.inventory.current();
  if (item && item.ammoInMag < getWeaponStats(item.weaponId, item.tier).mag * 0.5) bot.startReload();
}

function lootStep(world, bot, brain) {
  const goal = brain.lootTarget;
  if (!goal) return null;
  const isChest = goal.opened !== undefined;
  const isBox = goal.items !== undefined;
  const gone = isChest ? goal.opened : isBox ? !world.lootBoxes.includes(goal) || goal.visited.has(bot) : goal.taken || !world.items.includes(goal);
  if (gone) {
    brain.thinkTimer = 0;
    return null;
  }
  // A player got here first. (Supply drops and hot zone chests are for anyone to fight over.)
  if (!(isChest && (goal.supply || goal.hot || goal.ultimate)) && playerWants(world, bot, goal)) {
    brain.lootTarget = null;
    return null;
  }
  if (dist(bot.x, bot.y, goal.x, goal.y) > CONFIG.pickupRange * 0.8) return goal;
  if (world.time < brain.lootReady) return null;
  brain.lootReady = world.time + rand(...(isChest ? BOT_LOOTING.chestPause : isBox ? BOT_LOOTING.boxPause : BOT_LOOTING.itemPause));
  if (isChest && goal.ultimate) {
    bot.startOpening(world, goal);
    return null;
  }
  if (isChest) {
    openChest(world, goal);
  } else if (isBox) {
    botLootBox(world, bot, goal);
  } else {
    const replace = goal.item.kind === 'weapon' && bot.inventory.freeSlot() < 0 ? worstWeaponIndex(bot) : bot.inventory.active;
    pickUpGroundItem(world, bot, goal, replace);
  }
  brain.thinkTimer = 0;
  return null;
}

// Keeps the bot near its preferred range for the held weapon, strafing side to side.
function fightPosition(world, bot, brain, target, dt) {
  const item = bot.inventory.current();
  let preferred = item ? WEAPONS[item.weaponId].botRange * brain.type.rangeMultiplier : 20;
  const d = dist(bot.x, bot.y, target.x, target.y);
  const toward = angleTo(bot.x, bot.y, target.x, target.y);
  brain.strafeTimer -= dt;
  if (brain.strafeTimer <= 0) {
    brain.strafe = chance(0.5) ? 1 : -1;
    brain.strafeTimer = rand(0.6, 1.4) / brain.diff.strafe;
  }
  // Pushing a weakened enemy: close right in, even campers.
  if (brain.pushing) preferred = Math.min(preferred, 120);
  else if (brain.typeId === 'camper' && d > preferred * 0.6) return null;
  let forward = 0;
  if (d > preferred * 1.15) forward = 1;
  else if (d < preferred * 0.7) forward = -1;
  const side = toward + (Math.PI / 2) * brain.strafe;
  return {
    x: bot.x + Math.cos(toward) * forward * 120 + Math.cos(side) * 90,
    y: bot.y + Math.sin(toward) * forward * 120 + Math.sin(side) * 90,
  };
}

function turnToward(bot, angle, speed, dt) {
  const diff = angleDiff(bot.aim, angle);
  bot.aim += clamp(diff, -speed * dt, speed * dt);
}

// The aim and reaction skill a bot uses against this target (see vsBots in createBrain).
function skillVs(world, brain, target) {
  if (!brain.vsBots || world.demo) return brain.diff;
  return target.isPlayer || onHumanTeam(world, target) ? brain.diff : brain.vsBots;
}

// Aims ahead of moving targets based on skill, plus a slow wobble so bots miss sometimes.
function aimAt(world, bot, brain, target, dt) {
  const skill = skillVs(world, brain, target);
  const item = bot.inventory.current();
  // Placed specials (the meteor beacon, the drone) have no bullet speed, so there is nothing to lead.
  const speed = item ? WEAPONS[item.weaponId].bulletSpeed : 0;
  const travel = speed > 0 ? dist(bot.x, bot.y, target.x, target.y) / speed : 0;
  const lead = skill.leadSkill;
  const px = target.x + target.vx * travel * lead;
  const py = target.y + target.vy * travel * lead;
  brain.aimDrift += dt * rand(1.5, 3);
  const wobble = Math.sin(brain.aimDrift) * skill.aimError + Math.sin(brain.aimDrift * 2.7) * skill.aimError * 0.5;
  turnToward(bot, angleTo(bot.x, bot.y, px, py) + wobble, skill.turnSpeed, dt);
}

function tryShoot(world, bot, brain, target, dt) {
  if (!target || brain.reaction > 0 || bot.healing) return;
  const d = dist(bot.x, bot.y, target.x, target.y);
  const facing = Math.abs(angleDiff(bot.aim, angleTo(bot.x, bot.y, target.x, target.y)));
  const item = bot.inventory.current();
  if (!item) {
    if (d < MELEE_STATS.reach + target.radius + 6 && facing < 0.5) bot.tryFire(world, true);
    return;
  }
  const stats = getWeaponStats(item.weaponId, item.tier);
  if (d > stats.range * 0.95 || facing > 0.3) return;
  const blast = stats.splash || stats.blast || 0;
  if (blast && d < blast + 40) return;
  if (!hasLineOfSight(world.map, bot.x, bot.y, target.x, target.y)) return;
  if (!mythicShotMakesSense(world, bot, stats, target, d)) return;
  if (stats.drawTime) {
    bot.holdBow(world, dt);
    if (bot.charge >= brain.bowGoal) {
      bot.releaseBow(world);
      brain.bowGoal = rand(0.55, 1);
    }
    return;
  }
  bot.triggerHeld = true;
  if (bot.tryFire(world, true)) bot.fireCooldown += rand(0, skillVs(world, brain, target).shotDelay);
}

// The Mythic specials each want a different moment: one drone at a time, a meteor aimed where
// the target is heading, and no wasting a freeze or shrink on someone already under it.
function mythicShotMakesSense(world, bot, stats, target, d) {
  switch (stats.projectile) {
    case 'drone':
      return !hasActiveDrone(world, bot);
    case 'beacon': {
      const lead = WEAPONS.meteorMarker.meteor.delay * 0.45;
      const tx = target.x + target.vx * lead;
      const ty = target.y + target.vy * lead;
      // Never call a meteor down on yourself.
      if (dist(bot.x, bot.y, tx, ty) < stats.blast + 60) return false;
      bot.aim = angleTo(bot.x, bot.y, tx, ty);
      bot.aimDist = dist(bot.x, bot.y, tx, ty);
      return true;
    }
    case 'frost':
      return !isFrozen(world, target);
    case 'shrink':
      return !isShrunk(world, target) || target.health < 40;
    default:
      return true;
  }
}

// Movement: walk straight when the way is clear, otherwise follow an A* path around walls
// and through doorways. Probes keep the bot off small props, and bots open doors in their way.
function steer(world, bot, brain, point, dt) {
  if (!point) {
    bot.move(world, 0, 0, dt);
    brain.stuckTimer = 0;
    brain.lastX = bot.x;
    brain.lastY = bot.y;
    return;
  }
  const d = dist(bot.x, bot.y, point.x, point.y);
  if (d < 12) {
    bot.move(world, 0, 0, dt);
    brain.stuckTimer = 0;
    brain.lastX = bot.x;
    brain.lastY = bot.y;
    return;
  }
  const waypoint = navigate(world, bot, brain, point);
  let heading = angleTo(bot.x, bot.y, waypoint.x, waypoint.y);
  if (brain.detourTimer > 0) {
    brain.detourTimer -= dt;
    heading = brain.detour;
  } else {
    heading = openHeading(world, bot, heading);
  }
  botUseDoors(world, bot, heading);
  bot.move(world, Math.cos(heading), Math.sin(heading), dt);
  checkStuck(world, bot, brain, heading, dt);
}

// Picks the point to walk toward right now: the goal itself, or the next waypoint of a path.
function navigate(world, bot, brain, point) {
  const map = world.map;
  if (walkLineClear(map, bot.x, bot.y, point.x, point.y)) {
    brain.path = null;
    return point;
  }
  const goalMoved = !brain.pathGoal || dist(brain.pathGoal.x, brain.pathGoal.y, point.x, point.y) > 140;
  const stale = world.time - brain.pathTime > 4;
  if ((!brain.path || goalMoved || stale || brain.repath) && world.navBudget > 0) {
    world.navBudget--;
    brain.path = navGrid(map).find(bot.x, bot.y, point.x, point.y);
    brain.pathGoal = { x: point.x, y: point.y };
    brain.pathTime = world.time;
    brain.pathIndex = 0;
    brain.repath = false;
  }
  const path = brain.path;
  if (!path || !path.length) return point;
  // Skip ahead to the furthest waypoint that can be walked to directly.
  while (brain.pathIndex < path.length - 1) {
    const here = path[brain.pathIndex];
    const next = path[brain.pathIndex + 1];
    if (distSq(bot.x, bot.y, here.x, here.y) < 28 * 28 || walkLineClear(map, bot.x, bot.y, next.x, next.y)) brain.pathIndex++;
    else break;
  }
  return path[Math.min(brain.pathIndex, path.length - 1)];
}

// If a bot that is trying to move barely gets anywhere: first a fresh path and a sidestep,
// then, if it is still stuck, it gives up on that goal for a while and picks another.
function checkStuck(world, bot, brain, heading, dt) {
  brain.stuckTimer += dt;
  if (brain.stuckTimer < 0.6) return;
  const moved = dist(bot.x, bot.y, brain.lastX, brain.lastY);
  brain.stuckTimer = 0;
  brain.lastX = bot.x;
  brain.lastY = bot.y;
  if (moved >= 25 || bot.healing || bot.opening) {
    brain.stuckCount = 0;
    return;
  }
  brain.stuckCount++;
  world.botStuckEvents = (world.botStuckEvents || 0) + 1;
  brain.detour = heading + (chance(0.5) ? 1 : -1) * rand(1.2, 2.2);
  brain.detourTimer = rand(0.4, 0.8);
  if (brain.stuckCount >= 2) brain.repath = true;
  if (brain.stuckCount >= 4) {
    if (brain.lootTarget) brain.avoid = { target: brain.lootTarget, until: world.time + 20 };
    brain.lootTarget = null;
    brain.goalPoint = null;
    brain.zonePoint = null;
    brain.ambush = null;
    brain.path = null;
    brain.thinkTimer = 0;
    brain.stuckCount = 0;
    world.botGiveUps = (world.botGiveUps || 0) + 1;
  }
}

const PROBE_ANGLES = [0, 0.45, -0.45, 0.9, -0.9, 1.4, -1.4, 2, -2];

function openHeading(world, bot, heading) {
  const reach = bot.radius + 26;
  for (const offset of PROBE_ANGLES) {
    const a = heading + offset;
    const px = bot.x + Math.cos(a) * reach;
    const py = bot.y + Math.sin(a) * reach;
    // Bots step around lava as if it were a wall.
    if (!circleBlocked(world.map, px, py, bot.radius - 4) && hazardAt(world.map, px, py) !== 'lava') return a;
  }
  return heading;
}

function onBotDamaged(bot, attacker, time) {
  if (!attacker || attacker === bot) return;
  bot.brain.lastAttacker = attacker;
  bot.brain.attackedTime = time;
  bot.brain.thinkTimer = Math.min(bot.brain.thinkTimer, 0.1);
}
