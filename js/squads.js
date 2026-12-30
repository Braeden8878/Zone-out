// Team play: Solo, Duos and Squads with bot teammates. Teams, knockdowns and revives,
// teammates who follow you, fight with you and revive you, callouts and pings, and the team HUD,
// map markers and outlines. All numbers are in config.js (SQUAD_MODES and SQUADS).
//
// Every character has a `team`. In Solo every team has one member, so none of the team rules
// (no friendly fire, knockdowns) ever come up.

function isTeamMode(world) {
  return !!world.squad && world.squad.size > 1;
}

function sameTeam(a, b) {
  return !!a && !!b && a !== b && a.team !== undefined && a.team === b.team;
}

// Alive and not knocked down: can shoot, loot, revive.
function isStanding(ch) {
  return ch.alive && !ch.downed;
}

function teamMembers(world, team) {
  return world.characters.filter(c => c.team === team);
}

function teammatesOf(world, ch) {
  return world.characters.filter(c => sameTeam(c, ch));
}

function teamColor(world, team) {
  if (team === world.player.team) return SQUADS.myTeamColor;
  return SQUADS.teamColors[team % SQUADS.teamColors.length];
}

// A team with a human on it: just yours in single player, any player's team online.
function onHumanTeam(world, ch) {
  if (!ch || ch.team === undefined) return false;
  return world.humanTeams ? world.humanTeams.has(ch.team) : ch.team === world.player.team;
}

// The human a bot teammate sticks with: you in single player, the first human still in the
// match on its team online.
function followTarget(world, bot) {
  const lead = bot.brain.leader;
  if (lead && lead.alive) return lead;
  const next = world.characters.find(c => c.isPlayer && c.team === bot.team && c.alive);
  if (next) bot.brain.leader = next;
  return next || lead || world.player;
}

// How many teams still have someone alive.
function teamsAlive(world) {
  const teams = new Set();
  for (const ch of world.characters) if (ch.alive) teams.add(ch.team);
  return teams;
}

// The number of players for a match in the chosen mode, player included.
function squadPlayerCount(mode, demo) {
  if (demo || !mode || mode.size <= 1) return (demo ? CONFIG.demoBotCount : CONFIG.botCount) + (demo ? 0 : 1);
  return mode.teams * mode.size;
}

// Called by setupMatch once the characters exist.
function setupTeams(world, modeId) {
  world.squad = world.demo ? SQUAD_MODES.solo : SQUAD_MODES[modeId] || SQUAD_MODES.solo;
  const size = world.squad.size;
  world.characters.forEach((ch, i) => {
    ch.team = size > 1 ? Math.floor(i / size) : i;
    ch.downed = null;
    ch.revive = null;
  });
  world.teamCount = size > 1 ? world.squad.teams : world.characters.length;
  world.teamPlacement = new Map();
  world.teamThreats = new Map();
  world.pings = [];
  world.reviveTarget = null;
  // Bot teammates of the player follow you; bots on other teams stick with their leader.
  for (const ch of world.characters) {
    if (!ch.brain) continue;
    ch.brain.followPlayer = size > 1 && !world.demo && world.characters.some(c => c.isPlayer && c.team === ch.team);
    ch.brain.leader = ch.brain.followPlayer ? world.characters.find(c => c.isPlayer && c.team === ch.team) : null;
    ch.brain.lastCallout = -99;
    ch.brain.calledOut = new Map();
  }
}

// Bots on a team land together. Your teammates wait for you to jump and glide after you.
function groupTeamLandings(world) {
  if (!isTeamMode(world)) return;
  const byTeam = new Map();
  for (const ch of world.characters) {
    if (!byTeam.has(ch.team)) byTeam.set(ch.team, []);
    byTeam.get(ch.team).push(ch);
  }
  for (const members of byTeam.values()) {
    const bots = members.filter(c => c.brain);
    if (members.some(c => c.isPlayer)) {
      bots.forEach((b, i) => {
        b.brain.jumpAt = Infinity;
        b.brain.followSlot = i;
      });
      continue;
    }
    const leader = bots[0];
    bots.slice(1).forEach((b, i) => {
      const a = ((i + 1) / bots.length) * TAU;
      b.brain.landing = nearestWalkable(world.map, leader.brain.landing.x + Math.cos(a) * 110, leader.brain.landing.y + Math.sin(a) * 110);
      b.brain.landingSite = leader.brain.landingSite;
      b.brain.jumpAt = leader.brain.jumpAt + rand(0, 0.01);
    });
  }
}

// Where a teammate gliding after you aims: a spot beside you.
function followSpot(world, ch) {
  const p = followTarget(world, ch);
  const a = (ch.brain.followSlot || 0) * 2.1 + 2.4;
  return { x: p.x + Math.cos(a) * 110, y: p.y + Math.sin(a) * 110 };
}

function botReadyToJump(world, ch, flight) {
  if (ch.brain.followPlayer) return followTarget(world, ch).dropState !== 'bus' || flight.t >= 1;
  return flight.t >= ch.brain.jumpAt;
}

// ---- Knockdowns and revives ----

// Someone can only be knocked down (instead of eliminated) while a teammate is still standing.
// A Self Revive Kit lets anyone be knocked down instead, in any mode.
function canKnockDown(world, ch) {
  if (ch.downed) return false;
  if (hasSelfRevive(ch)) return true;
  if (!isTeamMode(world)) return false;
  return teammatesOf(world, ch).some(isStanding);
}

function hasSelfRevive(ch) {
  return !!(ch.inventory && ch.inventory.selfRevives > 0);
}

function knockDown(world, ch, attacker, source) {
  ch.downed = { by: attacker && attacker !== ch ? attacker : null, source, time: world.time };
  ch.health = SQUADS.downedHealth;
  ch.shield = 0;
  ch.healing = null;
  ch.opening = null;
  ch.charging = false;
  ch.charge = 0;
  ch.aimingThrow = false;
  ch.burstLeft = 0;
  ch.revive = null;
  ch.selfRevive = null;
  ch.selfReviveWait = SELF_REVIVE.delay;
  ch.squash = 1;
  ch.emote = null;
  world.effects.burst(ch.x, ch.y, { count: 14, speed: [60, 200], life: [0.3, 0.6], size: [3, 6], colors: [ch.color, '#ffffff'], drag: 4 });
  const mine = ch === world.player || attacker === world.player || ch.team === world.player.team;
  world.addKillFeed(`${attacker ? attacker.name : 'The storm'} knocked down ${ch.name}`, ch === world.player || attacker === world.player, {
    killer: attacker && attacker !== ch ? attacker.name : null, victim: ch.name, verb: 'KNOCKED',
  });
  if (mine) Sound.play('knocked', ch === world.player ? undefined : ch.x, ch === world.player ? undefined : ch.y);
  if (ch === world.player) {
    world.showBanner('Knocked down!', '#ff6b6b', hasSelfRevive(ch)
      ? `You have a ${SELF_REVIVE.name}: hold E in ${SELF_REVIVE.delay} seconds to get back up.`
      : 'Crawl to safety. A teammate can revive you before you bleed out.');
  }
  else if (ch.team === world.player.team) world.toast(`${ch.name} is down! Hold E next to them to revive.`, '#ff8a8a');
  if (ch.brain) ch.brain.thinkTimer = 0;
  // Knocked down by the last of a team only thanks to a Self Revive Kit: teammates already down
  // with no kit of their own have nobody left to get them up.
  if (isTeamMode(world) && !teamMembers(world, ch.team).some(isStanding)) {
    for (const m of teamMembers(world, ch.team)) {
      if (m !== ch && m.alive && m.downed && !hasSelfRevive(m)) eliminate(world, m, m.downed.by, m.downed.source || 'Bled out');
    }
  }
}

// One frame of someone holding E next to a downed teammate.
function reviveTick(world, reviver, downed, dt) {
  if (!downed.downed || !downed.alive || !isStanding(reviver)) return false;
  if (dist(reviver.x, reviver.y, downed.x, downed.y) > SQUADS.reviveRange + downed.radius) return false;
  // Medics revive faster (CHARACTERS in config.js).
  const total = reviveTimeOf(reviver);
  if (!downed.revive || downed.revive.by !== reviver) downed.revive = { by: reviver, progress: 0, last: world.time, total };
  downed.revive.progress += dt;
  downed.revive.last = world.time;
  downed.selfRevive = null;
  reviver.healing = null;
  if (downed.revive.progress >= total) finishRevive(world, downed, reviver);
  return true;
}

// One frame of a downed character holding E with a Self Revive Kit. Damage restarts it.
function selfReviveReady(world, ch) {
  return !!(ch.alive && ch.downed && hasSelfRevive(ch) && !ch.revive && world.time - ch.downed.time >= SELF_REVIVE.delay);
}

function selfReviveTick(world, ch, dt) {
  if (!selfReviveReady(world, ch)) return false;
  const total = SELF_REVIVE.time * trait(ch, 'reviveTime');
  const s = ch.selfRevive;
  if (!s || ch.lastHurt > s.start) ch.selfRevive = { progress: 0, start: world.time, last: world.time, total };
  ch.selfRevive.progress += dt;
  ch.selfRevive.last = world.time;
  if (ch.selfRevive.progress >= total) {
    ch.inventory.selfRevives--;
    finishRevive(world, ch, ch);
    ch.health = SELF_REVIVE.health;
  }
  return true;
}

function finishRevive(world, ch, reviver) {
  ch.downed = null;
  ch.revive = null;
  ch.selfRevive = null;
  ch.health = SQUADS.reviveHealth;
  ch.shield = 0;
  ch.squash = 1;
  world.effects.sparkle(ch.x, ch.y, ['#7ee081', '#ffffff'], 18);
  world.effects.ring(ch.x, ch.y, 70, '#7ee081', 0.4);
  if (ch.team === world.player.team) {
    Sound.play('revived');
    world.toast(reviver === ch ? `${ch.name} revived ${ch === world.player ? 'yourself' : 'themselves'}` : `${reviver.name} revived ${ch.name}`, SQUADS.myTeamColor);
  }
  if (ch.brain) ch.brain.thinkTimer = 0;
}

// When someone is eliminated: if their whole team is now down or out, the downed ones go too.
function onSquadElimination(world, target) {
  target.downed = null;
  target.revive = null;
  target.selfRevive = null;
  if (!isTeamMode(world)) return;
  const members = teamMembers(world, target.team);
  // Nobody left to revive them: the downed go too, unless they can get themselves up.
  if (!members.some(isStanding)) {
    for (const m of members) {
      if (m.alive && m.downed && !hasSelfRevive(m)) eliminate(world, m, m.downed.by, m.downed.source || 'Bled out');
    }
  }
  if (!members.some(m => m.alive) && !world.teamPlacement.has(target.team)) {
    world.teamPlacement.set(target.team, teamsAlive(world).size + 1);
    if (target.team === world.player.team && !world.demo) {
      world.showBanner('Your team is out', '#ff6b6b', `Placed #${world.teamPlacement.get(target.team)} of ${world.teamCount} teams.`);
    }
  }
}

// Someone landing a hit on a team marks the shooter as that team's threat (and the other way
// round), so the whole team joins the fight.
function noteTeamThreat(world, target, attacker) {
  if (!isTeamMode(world) || !attacker || attacker === target || sameTeam(attacker, target)) return;
  world.teamThreats.set(target.team, { ch: attacker, time: world.time });
  world.teamThreats.set(attacker.team, { ch: target, time: world.time });
}

function teamThreat(world, bot, range) {
  const t = world.teamThreats && world.teamThreats.get(bot.team);
  if (!t || world.time - t.time > 4 || !t.ch.alive) return null;
  return dist(bot.x, bot.y, t.ch.x, t.ch.y) < range ? t.ch : null;
}

// ---- Bot teammates ----

// Whoever a bot sticks with: you for your teammates, the first standing member for other teams.
function squadAnchor(world, bot) {
  if (!isTeamMode(world)) return null;
  if (bot.brain.followPlayer) {
    const lead = followTarget(world, bot);
    return lead.alive && lead.isGrounded() ? lead : null;
  }
  const leader = teamMembers(world, bot.team).find(c => isStanding(c) && c.isGrounded());
  return leader && leader !== bot ? leader : null;
}

// A downed teammate this bot should go and pick up, or null.
function reviveCandidate(world, bot) {
  let best = null;
  let bestD = SQUADS.reviveSearch;
  for (const m of teammatesOf(world, bot)) {
    if (!m.alive || !m.downed) continue;
    const d = dist(bot.x, bot.y, m.x, m.y);
    // Someone else is already on it.
    if (m.revive && m.revive.by !== bot && world.time - m.revive.last < 0.3) continue;
    if (d < bestD) {
      bestD = d;
      best = m;
    }
  }
  return best;
}

// Goals that come before fighting: getting a downed teammate up when it's safe enough.
function squadUrgentGoal(world, bot, brain, targetDist, underFire) {
  if (!isTeamMode(world)) return null;
  const mate = reviveCandidate(world, bot);
  brain.reviveTarget = mate;
  // No downed teammate: maybe a teammate's reboot card to pick up or take to a station.
  if (!mate) return rebootGoal(world, bot, brain, targetDist, underFire);
  const close = dist(bot.x, bot.y, mate.x, mate.y) < SQUADS.reviveRange * 2;
  // A teammate bleeding out is worth a risk; bots only drop a close fight for it if nearly there.
  if (targetDist > SQUADS.reviveSafeRange || (!underFire && close) || mate.health < 35) return 'revive';
  return null;
}

// Goals for when nothing is happening: stay with the team, or go where you pinged.
function squadIdleGoal(world, bot, brain) {
  if (!isTeamMode(world)) return null;
  if (brain.pingGoal && world.time < brain.pingGoal.until) {
    if (dist(bot.x, bot.y, brain.pingGoal.x, brain.pingGoal.y) > 140) return 'ping';
    brain.pingGoal = null;
  }
  const anchor = squadAnchor(world, bot);
  if (!anchor) return null;
  const d = dist(bot.x, bot.y, anchor.x, anchor.y);
  const leash = brain.followPlayer ? SQUADS.followDistance : SQUADS.regroupDistance;
  return d > leash ? 'regroup' : null;
}

// Loot further than this from your anchor isn't worth wandering off for.
function squadLootAllowed(world, bot, x, y) {
  if (!isTeamMode(world) || !bot.brain.followPlayer) return true;
  const anchor = squadAnchor(world, bot);
  return !anchor || dist(anchor.x, anchor.y, x, y) < SQUADS.lootLeash;
}

function squadGoalPoint(world, bot, brain, dt) {
  switch (brain.goal) {
    case 'revive': {
      const mate = brain.reviveTarget;
      if (!mate || !mate.downed || !mate.alive) return null;
      if (dist(bot.x, bot.y, mate.x, mate.y) > SQUADS.reviveRange * 0.8) return mate;
      turnToward(bot, angleTo(bot.x, bot.y, mate.x, mate.y), 8, dt);
      reviveTick(world, bot, mate, dt);
      return null;
    }
    case 'regroup': {
      const anchor = squadAnchor(world, bot);
      if (!anchor) return null;
      const a = (brain.followSlot || 0) * 2.1 + 2.4;
      return { x: anchor.x + Math.cos(a) * 140, y: anchor.y + Math.sin(a) * 140 };
    }
    case 'ping':
      return brain.pingGoal;
    case 'rebootCard':
    case 'reboot':
      return rebootGoalPoint(world, bot, brain, dt);
    default:
      return null;
  }
}

// A downed bot crawls toward its closest standing teammate, and away from enemies who are close.
function updateDownedBot(world, bot, dt) {
  const brain = bot.brain;
  let point = null;
  let best = Infinity;
  for (const m of teammatesOf(world, bot)) {
    if (!isStanding(m)) continue;
    const d = dist(bot.x, bot.y, m.x, m.y);
    if (d < best) {
      best = d;
      point = m;
    }
  }
  const enemy = brain.target && brain.target.alive && !sameTeam(brain.target, bot) ? brain.target : null;
  if (enemy && dist(bot.x, bot.y, enemy.x, enemy.y) < 300 && (!point || best < 60)) {
    const away = angleTo(enemy.x, enemy.y, bot.x, bot.y);
    point = { x: bot.x + Math.cos(away) * 200, y: bot.y + Math.sin(away) * 200 };
  } else if (point && best < 50) {
    point = null;
  }
  brain.thinkTimer -= dt;
  if (brain.thinkTimer <= 0) {
    brain.thinkTimer = 0.5;
    updateTarget(world, bot, brain);
  }
  steer(world, bot, brain, point, dt);
  // A Self Revive Kit: used once the enemy that dropped it isn't right there.
  if (selfReviveReady(world, bot) && (!enemy || dist(bot.x, bot.y, enemy.x, enemy.y) > SELF_REVIVE.botSafeRange)) selfReviveTick(world, bot, dt);
}

// Your teammates call out enemies they spot with a ping, so you know where to look.
function squadCallout(world, bot, target) {
  if (!isTeamMode(world) || !bot.brain.followPlayer || !target || target.downed) return;
  const brain = bot.brain;
  if (world.time - brain.lastCallout < SQUADS.calloutCooldown) return;
  const last = brain.calledOut.get(target);
  if (last && world.time - last < 20) return;
  brain.lastCallout = world.time;
  brain.calledOut.set(target, world.time);
  addPing(world, bot, target.x, target.y, target);
}

// ---- Pings ----

// Marks a spot for the team. It snaps to an enemy or an item near the spot.
function addPing(world, by, x, y, enemy = null) {
  if (!enemy) {
    for (const ch of world.charBuckets.query(x, y, SQUADS.pingSnap * 1.5)) {
      if (!ch.alive || ch === by || sameTeam(ch, by)) continue;
      if (dist(x, y, ch.x, ch.y) < SQUADS.pingSnap * 1.5) {
        enemy = ch;
        break;
      }
    }
  }
  let ping;
  if (enemy) {
    ping = { kind: 'enemy', target: enemy, x: enemy.x, y: enemy.y, label: enemy.isBoss ? enemy.name : 'Enemy spotted' };
    world.teamThreats.set(by.team, { ch: enemy, time: world.time });
  } else {
    let item = null;
    let bestD = SQUADS.pingSnap * SQUADS.pingSnap;
    for (const gi of world.itemBuckets.query(x, y, SQUADS.pingSnap)) {
      const d = distSq(x, y, gi.x, gi.y);
      if (!gi.taken && d < bestD) {
        bestD = d;
        item = { x: gi.x, y: gi.y, label: itemName(gi.item), color: itemColor(gi.item) };
      }
    }
    for (const chest of world.chests) {
      const d = distSq(x, y, chest.x, chest.y);
      if (!chest.opened && d < bestD) {
        bestD = d;
        item = { x: chest.x, y: chest.y, label: chest.ultimate ? 'Ultimate Drop' : chest.supply ? 'Supply Drop' : 'Chest', color: '#ffd23f' };
      }
    }
    ping = item ? { kind: 'item', x: item.x, y: item.y, label: item.label, color: item.color } : { kind: 'spot', x, y, label: 'Going here' };
  }
  // A Commander's pings last longer.
  Object.assign(ping, { by, team: by.team, time: world.time, life: SQUADS.pingTime * trait(by, 'pingTime') });
  // One ping per person: a new one replaces their old one.
  world.pings = world.pings.filter(p => p.by !== by).concat([ping]).slice(-SQUADS.maxPings);
  if (by.team === world.player.team && !world.demo) {
    Sound.play('ping');
    if (by !== world.player) world.toast(`${by.name}: ${ping.label}${ping.kind === 'enemy' ? '!' : ''}`, teamColor(world, by.team));
    // Your teammates head for spots and items you ping.
    if (by === world.player && ping.kind !== 'enemy') {
      for (const m of teammatesOf(world, by)) {
        if (m.brain) m.brain.pingGoal = { x: ping.x, y: ping.y, until: world.time + SQUADS.pingTime + 4 };
      }
    }
  }
  return ping;
}

function updatePings(world) {
  world.pings = world.pings.filter(p => world.time - p.time < (p.life || SQUADS.pingTime) && (p.kind !== 'enemy' || p.target.alive));
  for (const p of world.pings) {
    if (p.kind === 'enemy') {
      p.x = p.target.x;
      p.y = p.target.y;
    }
  }
}

// ---- The match loop hook ----

// (Also runs in Solo, where only a Self Revive Kit can knock you down instead of out.)
function updateSquads(world, dt) {
  for (const ch of world.characters) {
    if (!ch.alive || !ch.downed) continue;
    // Bleeding out, paused completely while a teammate is reviving you. Letting go of E, walking
    // off or getting knocked down themselves clears the revive, and the bleeding picks up again.
    if (ch.revive && world.time - ch.revive.last > 0.25) ch.revive = null;
    if (ch.selfRevive && world.time - ch.selfRevive.last > 0.25) ch.selfRevive = null;
    if (!ch.revive) ch.health -= SQUADS.bleedPerSecond * dt;
    // Whole seconds until a Self Revive Kit can be used (sent to online players, whose clock
    // differs from the server's).
    const wait = hasSelfRevive(ch) ? Math.max(0, Math.ceil(SELF_REVIVE.delay - (world.time - ch.downed.time))) : 0;
    if (ch.selfReviveWait !== wait) ch.selfReviveWait = wait;
    if (ch.health <= 0) {
      ch.health = 0;
      eliminate(world, ch, ch.downed.by, ch.downed.source || 'Bled out');
    }
  }
  if (isTeamMode(world)) updatePings(world);
}

// The player's part: hold E to revive (a teammate, or yourself with a kit), and ping with Q or
// the middle mouse button.
function squadPlayerControls(world, player, mouse, dt) {
  if (player.downed && Input.isDown('KeyE')) selfReviveTick(world, player, dt);
  if (!isTeamMode(world)) return;
  if (Input.wasPressed('KeyQ') || Input.middlePressed) addPing(world, player, mouse.x, mouse.y);
  const mate = nearbyDownedMate(world, player);
  world.reviveTarget = mate;
  if (mate && Input.isDown('KeyE')) reviveTick(world, player, mate, dt);
  // Carrying reboot cards at a station: hold E (reboot.js).
  if (!mate) rebootPlayerControls(world, player, dt);
  else world.rebootTarget = null;
}

function nearbyDownedMate(world, ch) {
  if (!isStanding(ch)) return null;
  for (const m of teammatesOf(world, ch)) {
    if (m.alive && m.downed && dist(ch.x, ch.y, m.x, m.y) < SQUADS.reviveRange + m.radius) return m;
  }
  return null;
}

// ---- Drawing ----

// A coloured ring at the feet (team modes), with names over your teammates' heads.
function drawTeamMarker(ctx, world, ch) {
  if (!isTeamMode(world) || !ch.isGrounded()) return;
  const color = teamColor(world, ch.team);
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = ch.team === world.player.team ? 4 : 3;
  ctx.globalAlpha = ch.team === world.player.team ? 0.95 : 0.7;
  ctx.beginPath();
  ctx.ellipse(ch.x, ch.y + ch.radius * 0.7, ch.radius * 1.15, ch.radius * 0.55, 0, 0, TAU);
  ctx.stroke();
  ctx.restore();
}

function drawTeamLabels(ctx, world, ch) {
  if (!isTeamMode(world) || !ch.isGrounded()) return;
  if (ch.team === world.player.team && ch !== world.player) {
    drawOutlinedText(ctx, ch.name, ch.x, ch.y - ch.radius - 26, 13, SQUADS.myTeamColor, 'center', FONT_BODY);
  }
  if (!ch.downed) return;
  // Downed: a bleed-out ring and, while someone helps, the revive progress.
  const k = clamp(ch.health / SQUADS.downedHealth, 0, 1);
  ctx.save();
  ctx.lineWidth = 5;
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.35)';
  circlePath(ctx, ch.x, ch.y, ch.radius + 12);
  ctx.stroke();
  ctx.strokeStyle = '#ff5a5f';
  ctx.beginPath();
  ctx.arc(ch.x, ch.y, ch.radius + 12, -Math.PI / 2, -Math.PI / 2 + TAU * k);
  ctx.stroke();
  if (ch.revive) {
    ctx.strokeStyle = '#7ee081';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.arc(ch.x, ch.y, ch.radius + 20, -Math.PI / 2, -Math.PI / 2 + TAU * clamp(ch.revive.progress / (ch.revive.total || SQUADS.reviveTime), 0, 1));
    ctx.stroke();
  }
  ctx.restore();
  // A pulsing cross so teammates can find you.
  if (ch.team === world.player.team) {
    const pulse = 1 + Math.sin(world.time * 6) * 0.15;
    ctx.save();
    ctx.translate(ch.x, ch.y - ch.radius - 44);
    ctx.scale(pulse, pulse);
    ctx.fillStyle = '#ff5a5f';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.rect(-4, -11, 8, 22);
    ctx.rect(-11, -4, 22, 8);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
}

// Ping markers in the world: a bobbing pin in the team colour with a label.
function drawPings(ctx, world) {
  for (const p of world.pings || []) {
    if (p.team !== world.player.team) continue;
    const age = world.time - p.time;
    const left = (p.life || SQUADS.pingTime) - age;
    const bob = Math.sin(world.time * 5) * 4;
    const color = p.kind === 'enemy' ? '#ff5a5f' : p.color || teamColor(world, p.team);
    ctx.save();
    ctx.globalAlpha = Math.min(1, left);
    // A ring that pops out when the ping appears.
    if (age < 0.5) {
      ctx.strokeStyle = color;
      ctx.lineWidth = 4;
      circlePath(ctx, p.x, p.y, 20 + age * 120);
      ctx.globalAlpha = 1 - age * 2;
      ctx.stroke();
      ctx.globalAlpha = Math.min(1, left);
    }
    const y = p.y - (p.kind === 'enemy' ? (p.target.radius || 20) + 50 : 40) + bob;
    ctx.beginPath();
    ctx.moveTo(p.x, y + 18);
    ctx.lineTo(p.x - 12, y);
    ctx.arc(p.x, y - 4, 13, Math.PI * 0.85, Math.PI * 0.15);
    ctx.closePath();
    fillStroke(ctx, color, 3);
    ctx.fillStyle = '#ffffff';
    circlePath(ctx, p.x, y - 4, 5);
    ctx.fill();
    drawOutlinedText(ctx, `${p.label} (${p.by === world.player ? 'you' : p.by.name})`, p.x, y - 26, 13, '#ffffff', 'center', FONT_BODY);
    ctx.restore();
  }
}

// Teammates and pings on the minimap and the full map.
function drawSquadMap(ctx, game, x, y, size, detailed) {
  if (!isTeamMode(game)) return;
  drawRebootMap(ctx, game, x, y, size, detailed);
  const s = size / game.map.size;
  for (const p of game.pings) {
    if (p.team !== game.player.team) continue;
    const px = x + p.x * s;
    const py = y + p.y * s;
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.lineTo(px - 5, py - 8);
    ctx.lineTo(px + 5, py - 8);
    ctx.closePath();
    fillStroke(ctx, p.kind === 'enemy' ? '#ff5a5f' : SQUADS.myTeamColor, 1.5);
  }
  for (const m of teammatesOf(game, game.player)) {
    if (!m.alive) continue;
    const mx = x + m.x * s;
    const my = y + m.y * s;
    if (m.downed) {
      ctx.fillStyle = '#ff5a5f';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.rect(mx - 2, my - 6, 4, 12);
      ctx.rect(mx - 6, my - 2, 12, 4);
      ctx.fill();
      ctx.stroke();
      continue;
    }
    ctx.save();
    ctx.translate(mx, my);
    ctx.rotate(m.aim);
    const k = detailed ? 1.3 : 0.9;
    ctx.beginPath();
    ctx.moveTo(8 * k, 0);
    ctx.lineTo(-5 * k, -5 * k);
    ctx.lineTo(-2 * k, 0);
    ctx.lineTo(-5 * k, 5 * k);
    ctx.closePath();
    fillStroke(ctx, SQUADS.myTeamColor, 1.5);
    ctx.restore();
    if (detailed) drawOutlinedText(ctx, m.name, mx, my - 12, 12, SQUADS.myTeamColor, 'center', FONT_BODY);
  }
}

// Over anyone being revived (by a teammate or their own kit): a progress ring and a label, for
// everyone to see.
function drawReviveRing(ctx, world, ch) {
  const up = ch.alive && ch.downed && (ch.revive || ch.selfRevive);
  if (!up || !ch.isGrounded()) return;
  const k = clamp(up.progress / (up.total || SQUADS.reviveTime), 0, 1);
  // Above the name tag, so the two never overlap.
  const x = ch.x;
  const y = ch.y - ch.radius - 58;
  circlePath(ctx, x, y, 15);
  fillStroke(ctx, 'rgba(31, 29, 43, 0.8)', 3);
  ctx.strokeStyle = 'rgba(126, 224, 129, 0.25)';
  ctx.lineWidth = 6;
  circlePath(ctx, x, y, 9.5);
  ctx.stroke();
  ctx.strokeStyle = '#7ee081';
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(x, y, 9.5, -Math.PI / 2, -Math.PI / 2 + k * TAU);
  ctx.stroke();
  ctx.lineCap = 'butt';
  // A little plus in the middle.
  ctx.fillStyle = '#7ee081';
  ctx.fillRect(x - 1.5, y - 5, 3, 10);
  ctx.fillRect(x - 5, y - 1.5, 10, 3);
  drawOutlinedText(ctx, ch.selfRevive ? 'Self reviving' : 'Being revived', x, y - 24, 13, '#7ee081', 'center', FONT_BODY);
}

// The team panel: each teammate's health and shield, or how long they have left when down.
function drawTeamPanel(ctx, game, x, y) {
  if (!isTeamMode(game)) return 0;
  const mates = teammatesOf(game, game.player);
  const rowH = 40;
  const w = 200;
  panel(ctx, x, y, w, 12 + mates.length * rowH, UI.panel, UI.radiusSmall);
  mates.forEach((m, i) => {
    const ry = y + 8 + i * rowH;
    const out = !m.alive;
    // Their character: a little portrait and its name after theirs.
    const info = CHARACTERS[m.character];
    let nx = x + 12;
    if (info) {
      ctx.save();
      ctx.translate(x + 22, ry + 10);
      if (out) ctx.globalAlpha = 0.45;
      drawCharacterPortrait(ctx, m.character, 30, m.color);
      ctx.restore();
      nx = x + 38;
    }
    label(ctx, m.name, nx, ry + 10, out ? '#8a8496' : SQUADS.myTeamColor, 'left', UI.size.small);
    if (info && !m.downed && !out) {
      label(ctx, info.name.toUpperCase(), x + w - 12, ry + 10, info.color, 'right', UI.size.tiny);
    }
    if (out) {
      label(ctx, 'OUT', x + w - 12, ry + 10, '#8a8496', 'right', UI.size.tiny);
      return;
    }
    if (m.downed) {
      const up = m.revive || m.selfRevive;
      label(ctx, up ? 'REVIVING' : 'DOWN', x + w - 12, ry + 10, up ? '#7ee081' : '#ff6b6b', 'right', UI.size.tiny);
      miniBar(ctx, x + 12, ry + 22, w - 24, 8, m.health / SQUADS.downedHealth, '#ff5a5f');
      if (up) miniBar(ctx, x + 12, ry + 32, w - 24, 4, up.progress / (up.total || SQUADS.reviveTime), '#7ee081');
      return;
    }
    miniBar(ctx, x + 12, ry + 20, w - 24, 6, m.shield / maxShieldOf(m), UI.shield);
    miniBar(ctx, x + 12, ry + 28, w - 24, 6, m.health / maxHealthOf(m), UI.health);
  });
  return 12 + mates.length * rowH;
}

function miniBar(ctx, x, y, w, h, k, color) {
  roundRectPath(ctx, x, y, w, h, h / 2);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.4)';
  ctx.fill();
  if (k > 0) {
    roundRectPath(ctx, x, y, Math.max(h, w * clamp(k, 0, 1)), h, h / 2);
    ctx.fillStyle = color;
    ctx.fill();
  }
}

// Your own knocked-down screen, and the revive prompt.
function drawSquadOverlay(ctx, game, w, h) {
  const p = game.player;
  if (p.alive && p.downed) {
    const k = clamp(p.health / SQUADS.downedHealth, 0, 1);
    const grad = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.25, w / 2, h / 2, Math.max(w, h) * 0.7);
    grad.addColorStop(0, 'rgba(120, 0, 20, 0)');
    grad.addColorStop(1, `rgba(120, 0, 20, ${0.55 - k * 0.25})`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
    const bw = 320;
    panel(ctx, w / 2 - bw / 2, h - 210, bw, 64, UI.panel, UI.radiusSmall);
    const up = p.revive || p.selfRevive;
    const title = p.revive ? `Being revived by ${p.revive.by ? p.revive.by.name : 'a teammate'}...` : p.selfRevive ? 'Reviving yourself...' : 'KNOCKED DOWN';
    label(ctx, title, w / 2, h - 192, up ? '#7ee081' : '#ff6b6b', 'center', UI.size.body);
    miniBar(ctx, w / 2 - bw / 2 + 16, h - 176, bw - 32, 10, k, '#ff5a5f');
    if (up) miniBar(ctx, w / 2 - bw / 2 + 16, h - 162, bw - 32, 8, up.progress / (up.total || SQUADS.reviveTime), '#7ee081');
    if (p.revive) label(ctx, 'Bleeding paused while they revive you.', w / 2, h - 142, UI.muted, 'center', UI.size.tiny);
    else if (!up) label(ctx, `Bleeding out in ${Math.ceil(p.health / SQUADS.bleedPerSecond)} s. ${isTeamMode(game) ? 'Crawl toward a teammate.' : 'Crawl to safety.'}`, w / 2, h - 156, UI.muted, 'center', UI.size.tiny);
    // The Self Revive Kit prompt.
    if (hasSelfRevive(p) && !p.revive && game.state === 'playing') {
      const wait = p.selfReviveWait || 0;
      const text = wait > 0 ? `Self Revive ready in ${Math.ceil(wait)} s` : p.selfRevive ? 'Keep holding E...' : 'Hold E to revive yourself';
      ctx.font = `800 17px ${FONT_BODY}`;
      const width = ctx.measureText(text).width + 62;
      const y = h - 262;
      panel(ctx, w / 2 - width / 2, y, width, 40, PANEL_FILL, 10);
      keyCap(ctx, w / 2 - width / 2 + 6, y + 5, 'E');
      label(ctx, text, w / 2 - width / 2 + 46, y + 21, wait > 0 ? UI.muted : tierColor(SELF_REVIVE.tier), 'left', 17);
    }
    return;
  }
  if (!isTeamMode(game)) return;
  const mate = game.reviveTarget;
  if (mate && p.alive && game.state === 'playing') {
    const text = mate.revive && mate.revive.by === p ? `Reviving ${mate.name}...` : `Hold E to revive ${mate.name}`;
    ctx.font = `800 17px ${FONT_BODY}`;
    const width = ctx.measureText(text).width + 62;
    const y = h - 230;
    panel(ctx, w / 2 - width / 2, y, width, 40, PANEL_FILL, 10);
    keyCap(ctx, w / 2 - width / 2 + 6, y + 5, 'E');
    label(ctx, text, w / 2 - width / 2 + 46, y + 21, '#7ee081', 'left', 17);
    if (mate.revive && mate.revive.by === p) miniBar(ctx, w / 2 - width / 2 + 8, y + 44, width - 16, 6, mate.revive.progress / (mate.revive.total || SQUADS.reviveTime), '#7ee081');
  }
}

// The lobby's one-line summary of the match you're about to play.
function lobbyLine(settings) {
  const mode = SQUAD_MODES[settings.mode] || SQUAD_MODES.solo;
  const diff = DIFFICULTIES[settings.difficulty] || DIFFICULTIES.normal;
  const n = squadPlayerCount(mode, false);
  const who = mode.size > 1 ? `${mode.name}: ${mode.teams} teams of ${mode.size}` : `${n} players  -  ${n - 1} bots`;
  return `${who}  -  ${diff.name} bots${settings.boss ? '  -  Boss Mode' : ''}  -  random map. Press B to emote.`;
}
