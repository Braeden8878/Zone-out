// Reboots (Duos and Squads). An eliminated player drops a reboot card where they fell. A standing
// teammate who walks over it carries it, and holding E at a Reboot Station brings everyone whose
// card they carry back into the match, with full health and just their melee weapon. Each station
// needs time to recharge after a reboot, and every station shuts down for good once the storm
// reaches REBOOT.closesAtPhase. Bots pick up cards and reboot their teammates too.
// All numbers are in REBOOT (config.js).

// ---- Setup ----

function setupReboots(world) {
  world.rebootCards = [];
  world.rebootStations = [];
  world.rebootsClosed = false;
  world.rebootTarget = null;
  if (world.demo || !isTeamMode(world)) return;
  const map = world.map;
  const size = map.size;
  const margin = 300;
  const spaced = (x, y) => world.rebootStations.every(s => dist(s.x, s.y, x, y) >= REBOOT.minSpacing);
  // A clear spot near a named location, outside its buildings.
  const near = (cx, cy) => {
    for (let tries = 0; tries < 16; tries++) {
      const a = rand(0, TAU);
      const r = rand(REBOOT.nearLocation[0], REBOOT.nearLocation[1]);
      const p = nearestWalkable(map, clamp(cx + Math.cos(a) * r, margin, size - margin), clamp(cy + Math.sin(a) * r, margin, size - margin));
      // Clear of buildings all round, so no roof covers the pad.
      const clear = [0, 1, 2, 3, 4, 5, 6, 7].every(i => !buildingAt(map, p.x + Math.cos(i * TAU / 8) * REBOOT.clearance, p.y + Math.sin(i * TAU / 8) * REBOOT.clearance));
      if (clear && !buildingAt(map, p.x, p.y) && spaced(p.x, p.y)) return p;
    }
    return null;
  };
  for (const loc of shuffle(map.locations.slice())) {
    if (world.rebootStations.length >= REBOOT.stations) break;
    const p = near(loc.x, loc.y);
    if (p) world.rebootStations.push({ x: p.x, y: p.y, readyAt: 0, use: null, place: loc.name });
  }
  // Not enough named locations: fill in anywhere open.
  for (let tries = 0; tries < 60 && world.rebootStations.length < REBOOT.stations; tries++) {
    const p = near(rand(margin, size - margin), rand(margin, size - margin));
    if (p) world.rebootStations.push({ x: p.x, y: p.y, readyAt: 0, use: null, place: null });
  }
}

// ---- Rules ----

function rebootsOpen(world) {
  return !!world.rebootStations && world.rebootStations.length > 0 && !world.rebootsClosed;
}

function stationReady(world, station) {
  return rebootsOpen(world) && world.time >= station.readyAt;
}

function cardsCarriedBy(world, ch) {
  return world.rebootCards ? world.rebootCards.filter(c => c.carrier === ch) : [];
}

// The card of an eliminated character, if it is still in play.
function rebootCardOf(world, ch) {
  return world.rebootCards ? world.rebootCards.find(c => c.owner === ch) || null : null;
}

// The closest station within reach of a character, or null.
function stationNear(world, ch) {
  if (!rebootsOpen(world)) return null;
  let best = null;
  let bestD = REBOOT.range;
  for (const s of world.rebootStations) {
    const d = dist(ch.x, ch.y, s.x, s.y);
    if (d < bestD) {
      bestD = d;
      best = s;
    }
  }
  return best;
}

// The station a character could use right now (carrying a card and standing at one), or null.
function rebootTargetFor(world, ch) {
  if (!isStanding(ch) || !ch.isGrounded() || !cardsCarriedBy(world, ch).length) return null;
  return stationNear(world, ch);
}

// Runs fn for each human on a team: online that is every human player on it (as them, so banners
// and toasts reach the right person); in single player it is you, if it is your team.
function forTeamHumans(world, team, fn) {
  if (world.server) {
    for (const ch of world.characters) {
      if (ch.humanId !== undefined && ch.team === team) world.withCtx(ch, () => fn(ch));
    }
    return;
  }
  if (!world.demo && world.player.team === team) fn(world.player);
}

// Called from eliminate(): the eliminated character drops their own card, and any cards they
// were carrying fall where they were.
function onRebootElimination(world, target) {
  if (!world.rebootCards) return;
  for (const c of world.rebootCards) {
    if (c.carrier !== target) continue;
    c.carrier = null;
    c.x = target.x + rand(-16, 16);
    c.y = target.y + rand(-16, 16);
    c.time = world.time;
  }
  // The whole team is out: nobody is left to use their cards.
  if (!teamMembers(world, target.team).some(m => m.alive)) {
    world.rebootCards = world.rebootCards.filter(c => c.team !== target.team);
    return;
  }
  if (!rebootsOpen(world)) return;
  world.rebootCards.push({ owner: target, team: target.team, x: target.x, y: target.y, time: world.time, carrier: null });
}

function updateReboots(world, dt) {
  if (!world.rebootStations || !world.rebootStations.length || world.rebootsClosed) return;
  if (world.zone.phase >= REBOOT.closesAtPhase) {
    world.rebootsClosed = true;
    const teams = new Set(world.rebootCards.map(c => c.team));
    world.rebootCards = [];
    for (const s of world.rebootStations) s.use = null;
    for (const team of teams) forTeamHumans(world, team, () => world.toast('Reboot Stations have shut down', '#ff8a8a'));
    return;
  }
  const now = world.time;
  // Cards on the ground don't last forever, and nobody comes back twice from one card.
  world.rebootCards = world.rebootCards.filter(c => !c.owner.alive && (c.carrier || now - c.time < REBOOT.cardLife));
  for (const c of world.rebootCards) {
    if (c.carrier) {
      c.x = c.carrier.x;
      c.y = c.carrier.y;
      continue;
    }
    for (const m of teamMembers(world, c.team)) {
      if (!isStanding(m) || !m.isGrounded() || dist(m.x, m.y, c.x, c.y) > REBOOT.pickupRange) continue;
      c.carrier = m;
      forTeamHumans(world, c.team, me => {
        world.toast(`${m === me ? 'You' : m.name} picked up ${c.owner === me ? 'your' : `${c.owner.name}'s`} reboot card`, SQUADS.myTeamColor);
      });
      if (m.humanId !== undefined || m === world.player) Sound.play('pickup', m.x, m.y);
      break;
    }
  }
  for (const s of world.rebootStations) {
    if (s.use && now - s.use.last > 0.25) s.use = null;
  }
}

// One frame of someone holding E at a station with cards. Getting hit starts it over.
function rebootTick(world, ch, station, dt) {
  if (!station || !isStanding(ch) || !ch.isGrounded() || !stationReady(world, station)) return false;
  if (dist(ch.x, ch.y, station.x, station.y) > REBOOT.range) return false;
  const cards = cardsCarriedBy(world, ch);
  if (!cards.length) return false;
  const u = station.use;
  if (!u || u.by !== ch || ch.lastHurt > u.start) station.use = { by: ch, progress: 0, start: world.time, last: world.time, total: REBOOT.time };
  station.use.progress += dt;
  station.use.last = world.time;
  ch.healing = null;
  if (station.use.progress >= station.use.total) finishReboot(world, station, ch, cards);
  return true;
}

function finishReboot(world, station, by, cards) {
  station.use = null;
  station.readyAt = world.time + REBOOT.cooldown;
  world.rebootCards = world.rebootCards.filter(c => !cards.includes(c));
  const back = [];
  cards.forEach((c, i) => {
    const ch = c.owner;
    // Already back, or (in single player) already gone to the results screen.
    if (ch.alive || (ch === world.player && !world.server && world.state === 'ended')) return;
    const a = (i / cards.length) * TAU + rand(0, 1);
    const p = nearestWalkable(world.map, station.x + Math.cos(a) * 64, station.y + Math.sin(a) * 64);
    rebootCharacter(world, ch, p.x, p.y);
    back.push(ch);
  });
  world.effects.ring(station.x, station.y, 150, '#7ee081', 0.6);
  world.effects.sparkle(station.x, station.y, ['#7ee081', '#ffffff', '#ffd23f'], 30);
  Sound.play('revived', station.x, station.y);
  if (!back.length) return;
  const names = back.map(c => c.name).join(' and ');
  world.addKillFeed(`${by.name} rebooted ${names}`, back.includes(world.player) || by === world.player, { killer: by.name, victim: names, verb: 'REBOOTED' });
  forTeamHumans(world, by.team, me => {
    world.toast(`${by === me ? 'You' : by.name} rebooted ${back.map(c => (c === me ? 'you' : c.name)).join(' and ')}`, SQUADS.myTeamColor);
  });
}

// Back in the match at a station: full health, no shield, just the melee weapon, and a moment
// where nothing can hurt them.
function rebootCharacter(world, ch, x, y) {
  const old = ch.inventory;
  ch.inventory = new Inventory(old.melee ? old.melee.meleeId : world.theme.melee);
  if (old.melee) ch.inventory.melee = old.melee;
  ch.inventory.throwCap = old.throwCap || 0;
  ch.inventory.carry = old.carry;
  Object.assign(ch, {
    x, y, alive: true, health: REBOOT.health, shield: 0,
    downed: null, revive: null, selfRevive: null, healing: null, opening: null,
    killer: null, placement: 0, deathTime: 0, dropState: null, altitude: 0, diving: false,
    charging: false, charge: 0, spin: 0, burstLeft: 0, reloadTimer: 0, aimingThrow: false, triggerHeld: false,
    emote: null, poison: null, slowUntil: -9, frozenUntil: 0, shrinkUntil: 0, squash: 1,
    vx: 0, vy: 0, kbx: 0, kby: 0, landedTime: world.time, rebootedAt: world.time,
    protectedUntil: world.time + REBOOT.protect,
  });
  const brain = ch.brain;
  if (brain) {
    Object.assign(brain, {
      goal: 'wander', target: null, path: null, pathGoal: null, repath: false, goalPoint: null, lootTarget: null,
      campSpot: null, rotation: null, ultimate: null, landing: null, ambush: null, detour: null, reviveTarget: null,
      rebootCard: null, rebootStation: null, thinkTimer: 0, lastAttacker: null, attackedTime: -9, lastSeen: null,
    });
  }
  world.effects.sparkle(x, y, ['#7ee081', '#ffffff'], 22);
  if (world.server) {
    world.withCtx(ch, () => world.showBanner("You're back!", '#7ee081', 'Rebooted with just your melee weapon. Find a gun fast.'));
  } else if (ch === world.player && !world.demo) {
    world.focus = ch;
    // Don't let the location name replace the banner straight away.
    world.lastLocation = locationAt(world.map, x, y);
    world.showBanner("You're back!", '#7ee081', 'Rebooted with just your melee weapon. Find a gun fast.');
  }
}

// Just back from a reboot: no damage for a moment.
function rebootProtected(world, ch) {
  return !!ch.protectedUntil && world.time < ch.protectedUntil;
}

// ---- Bots ----

// A station a bot can walk to: inside the safe circle, ready (or nearly), closest first.
function botRebootStation(world, bot) {
  let best = null;
  let bestScore = Infinity;
  for (const s of world.rebootStations) {
    if (!world.zone.isInside(s.x, s.y, 120)) continue;
    const wait = Math.max(0, s.readyAt - world.time);
    if (wait > REBOOT.botMaxWait) continue;
    const score = dist(bot.x, bot.y, s.x, s.y) + wait * 220;
    if (score < bestScore) {
      bestScore = score;
      best = s;
    }
  }
  return best;
}

// Goals that come before fighting, when it's quiet: pick up a teammate's card, then take it to a station.
function rebootGoal(world, bot, brain, targetDist, underFire) {
  brain.rebootCard = null;
  brain.rebootStation = null;
  if (!rebootsOpen(world) || !world.rebootCards.length) return null;
  if (underFire || targetDist < REBOOT.botSafeRange) return null;
  if (world.rebootCards.some(c => c.carrier === bot)) {
    brain.rebootStation = botRebootStation(world, bot);
    return brain.rebootStation ? 'reboot' : null;
  }
  let bestD = REBOOT.botCardSearch;
  for (const c of world.rebootCards) {
    if (c.carrier || c.team !== bot.team || !world.zone.isInside(c.x, c.y, 60)) continue;
    const d = dist(bot.x, bot.y, c.x, c.y);
    if (d < bestD) {
      bestD = d;
      brain.rebootCard = c;
    }
  }
  return brain.rebootCard ? 'rebootCard' : null;
}

function rebootGoalPoint(world, bot, brain, dt) {
  if (brain.goal === 'rebootCard') {
    const c = brain.rebootCard;
    return c && !c.carrier && world.rebootCards.includes(c) ? c : null;
  }
  const s = brain.rebootStation;
  if (!s) return null;
  if (dist(bot.x, bot.y, s.x, s.y) > REBOOT.range * 0.6) return s;
  rebootTick(world, bot, s, dt);
  return null;
}

// ---- The player ----

// Hold E at a station while carrying cards.
function rebootPlayerControls(world, player, dt) {
  world.rebootTarget = rebootTargetFor(world, player);
  if (world.rebootTarget && Input.isDown('KeyE')) rebootTick(world, player, world.rebootTarget, dt);
}

// ---- Drawing ----

function drawRebootStations(ctx, world, view) {
  if (!world.rebootStations) return;
  for (const s of world.rebootStations) {
    if (s.x < view.x0 - 80 || s.x > view.x1 + 80 || s.y < view.y0 - 80 || s.y > view.y1 + 80) continue;
    const closed = world.rebootsClosed;
    const wait = Math.max(0, s.readyAt - world.time);
    const color = closed ? '#8b8798' : wait > 0 ? '#ffb347' : '#7ee081';
    // Ready stations glow.
    if (!closed && !wait) {
      ctx.globalAlpha = 0.45 + Math.sin(world.time * 3 + s.x) * 0.15;
      ctx.drawImage(glowSprite('#7ee081'), s.x - 70, s.y - 70, 140, 140);
      ctx.globalAlpha = 1;
    }
    // Base plate.
    ctx.beginPath();
    ctx.arc(s.x, s.y, 36, 0, TAU);
    fillStroke(ctx, '#4a4658', 4);
    ctx.beginPath();
    ctx.arc(s.x, s.y, 26, 0, TAU);
    fillStroke(ctx, '#2f2c3b', 3);
    // Coloured ring: full when ready, filling up while it recharges.
    ctx.lineWidth = 6;
    ctx.strokeStyle = color;
    ctx.beginPath();
    const k = closed ? 1 : wait > 0 ? 1 - wait / REBOOT.cooldown : 1;
    ctx.arc(s.x, s.y, 31, -Math.PI / 2, -Math.PI / 2 + TAU * k);
    ctx.stroke();
    // The beacon in the middle: two arrows chasing each other round.
    ctx.save();
    ctx.translate(s.x, s.y);
    ctx.rotate(closed ? 0 : world.time * (wait > 0 ? 0.6 : 2));
    ctx.strokeStyle = closed ? '#6d6a7a' : '#ffffff';
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    for (let i = 0; i < 2; i++) {
      ctx.rotate(Math.PI);
      ctx.beginPath();
      ctx.arc(0, 0, 13, 0.2, Math.PI - 0.5);
      ctx.stroke();
      const ex = Math.cos(Math.PI - 0.5) * 13;
      const ey = Math.sin(Math.PI - 0.5) * 13;
      ctx.beginPath();
      ctx.moveTo(ex - 6, ey - 2);
      ctx.lineTo(ex, ey);
      ctx.lineTo(ex + 1, ey - 7);
      ctx.stroke();
    }
    ctx.restore();
    // Someone rebooting: a progress ring and a label for everyone to see.
    if (s.use) {
      const p = clamp(s.use.progress / s.use.total, 0, 1);
      ctx.lineWidth = 8;
      ctx.strokeStyle = INK;
      ctx.beginPath();
      ctx.arc(s.x, s.y, 48, 0, TAU);
      ctx.stroke();
      ctx.lineWidth = 5;
      ctx.strokeStyle = '#7ee081';
      ctx.beginPath();
      ctx.arc(s.x, s.y, 48, -Math.PI / 2, -Math.PI / 2 + TAU * p);
      ctx.stroke();
      drawOutlinedText(ctx, 'Rebooting...', s.x, s.y - 62, 14, '#7ee081', 'center', FONT_BODY);
    } else {
      const text = closed ? 'Reboot Station (off)' : wait > 0 ? `Recharging ${Math.ceil(wait)}s` : 'Reboot Station';
      drawOutlinedText(ctx, text, s.x, s.y - 50, 12, color, 'center', FONT_BODY);
    }
  }
}

// Your team's cards on the ground: a floating card in the owner's colour.
function drawRebootCards(ctx, world, view) {
  if (!world.rebootCards) return;
  for (const c of world.rebootCards) {
    if (c.carrier || c.team !== world.player.team) continue;
    if (c.x < view.x0 - 40 || c.x > view.x1 + 40 || c.y < view.y0 - 60 || c.y > view.y1 + 40) continue;
    const bob = Math.sin(world.time * 3 + c.x) * 4;
    const left = REBOOT.cardLife - (world.time - c.time);
    ctx.globalAlpha = 0.5 + Math.sin(world.time * 4) * 0.15;
    ctx.drawImage(glowSprite(SQUADS.myTeamColor), c.x - 40, c.y - 40, 80, 80);
    ctx.globalAlpha = left < 10 && Math.sin(world.time * 12) < 0 ? 0.5 : 1;
    ctx.save();
    ctx.translate(c.x, c.y - 14 + bob);
    ctx.rotate(Math.sin(world.time * 1.7 + c.y) * 0.15);
    roundRectPath(ctx, -12, -16, 24, 32, 5);
    fillStroke(ctx, '#ffffff', 3);
    ctx.beginPath();
    ctx.arc(0, -3, 7, 0, TAU);
    fillStroke(ctx, c.owner.color || SQUADS.myTeamColor, 2.5);
    ctx.fillStyle = SQUADS.myTeamColor;
    ctx.fillRect(-8, 7, 16, 4);
    ctx.restore();
    ctx.globalAlpha = 1;
    drawOutlinedText(ctx, `${c.owner === world.player ? 'Your' : `${c.owner.name}'s`} card  ${Math.max(0, Math.ceil(left))}s`, c.x, c.y - 44 + bob, 12, SQUADS.myTeamColor, 'center', FONT_BODY);
  }
}

// Stations (and your team's cards) on the minimap and the full map.
function drawRebootMap(ctx, game, x, y, size, detailed) {
  if (!game.rebootStations || !game.rebootStations.length) return;
  const s = size / game.map.size;
  for (const st of game.rebootStations) {
    const px = x + st.x * s;
    const py = y + st.y * s;
    const wait = st.readyAt - game.time;
    const color = game.rebootsClosed ? '#8b8798' : wait > 0 ? '#ffb347' : '#7ee081';
    const r = detailed ? 7 : 4.5;
    ctx.beginPath();
    ctx.arc(px, py, r, 0, TAU);
    fillStroke(ctx, color, 1.5);
    ctx.strokeStyle = INK;
    ctx.lineWidth = detailed ? 2 : 1.5;
    ctx.beginPath();
    ctx.moveTo(px - r * 0.5, py);
    ctx.lineTo(px + r * 0.5, py);
    ctx.moveTo(px, py - r * 0.5);
    ctx.lineTo(px, py + r * 0.5);
    ctx.stroke();
    if (detailed) drawOutlinedText(ctx, 'Reboot', px, py - 12, 11, color, 'center', FONT_BODY);
  }
  for (const c of game.rebootCards) {
    if (c.carrier || c.team !== game.player.team) continue;
    const px = x + c.x * s;
    const py = y + c.y * s;
    roundRectPath(ctx, px - 3.5, py - 5, 7, 10, 2);
    fillStroke(ctx, '#ffffff', 1.5);
  }
}

// On the HUD: the cards you carry, and the hold-E prompt at a station.
function drawRebootHud(ctx, game, w, h) {
  const me = game.player;
  if (!game.rebootCards || !me.alive) return;
  const cards = cardsCarriedBy(game, me);
  if (!cards.length) return;
  const names = cards.map(c => c.owner.name).join(', ');
  const target = game.rebootTarget;
  let text;
  let color = SQUADS.myTeamColor;
  if (!target) text = `Reboot card: ${names}. Take it to a Reboot Station (green on the map).`;
  else if (game.rebootsClosed) text = 'Reboot Stations have shut down';
  else if (target.readyAt > game.time) {
    text = `Station recharging: ${Math.ceil(target.readyAt - game.time)}s`;
    color = '#ffb347';
  } else if (target.use && target.use.by === me) {
    text = `Rebooting ${names}  ${Math.max(0, target.use.total - target.use.progress).toFixed(1)}s`;
  } else text = `Hold E to reboot ${names}`;
  drawOutlinedText(ctx, text, w / 2, h - 250, 18, color, 'center', FONT_BODY);
}

// While you are out: what's happening with your card.
function rebootSpectateLine(game) {
  const me = game.player;
  if (!isTeamMode(game) || !game.rebootStations || !game.rebootStations.length) return null;
  if (game.rebootsClosed) return { text: 'Reboot Stations are off: no coming back this match', color: '#d8d4e6' };
  const card = rebootCardOf(game, me);
  if (!card) return null;
  if (card.carrier) return { text: `${card.carrier.name} has your reboot card`, color: SQUADS.myTeamColor };
  const left = Math.max(0, Math.ceil(REBOOT.cardLife - (game.time - card.time)));
  return { text: `Your reboot card is waiting for a teammate (${left}s)`, color: SQUADS.myTeamColor };
}
