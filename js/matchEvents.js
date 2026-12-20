// Things that make each match play differently: a random match modifier, mid-match events
// (hot zones, bounties, storm surges), kill streak rewards and two small in-match quests.
// Also the sound direction markers that show where nearby enemies are making noise.

// ---- Match modifiers ----

const MODIFIER_CHANCE = 0.6;
const MATCH_MODIFIERS = {
  night: {
    name: 'Night', color: '#9fb4ff',
    desc: 'It is dark. You only see what your flashlight lights up, and so do the bots.',
  },
  sniper: {
    name: 'Sniper Showdown', color: '#ffd23f',
    desc: 'Snipers everywhere, a wider view and bots that see further.',
  },
  doubleLoot: {
    name: 'Double Loot', color: '#5fd25b',
    desc: 'Every chest drops twice the loot, and there is twice as much on the floor.',
  },
  lowGravity: {
    name: 'Low Gravity', color: '#b38cff',
    desc: 'Grenades fly much further and bounce higher.',
  },
  fastStorm: {
    name: 'Fast Storm', color: '#ff7a7a',
    desc: 'The storm waits less and closes faster.',
  },
  supplyFrenzy: {
    name: 'Supply Drop Frenzy', color: '#ff8a7a',
    desc: 'Supply drops fall early and often.',
  },
};

// Weapon weights get multiplied by these in Sniper Showdown.
const SNIPER_SHOWDOWN_WEIGHTS = { sniper: 6, crossbow: 2, rifle: 1.5, burstRifle: 1.5 };
let lootModifier = null;

function setLootModifier(id) {
  lootModifier = id;
}

function pickModifier() {
  return chance(MODIFIER_CHANCE) ? pick(Object.keys(MATCH_MODIFIERS)) : null;
}

function hasModifier(world, id) {
  return !!world && world.modifier === id;
}

// Called once the match is set up (never for the menu's background match).
function applyModifier(world) {
  const id = world.modifier;
  setLootModifier(id);
  if (id === 'fastStorm') {
    world.zone.baseSpeed = 1.6;
    world.zone.minLength = PACING.minMatchLengthFastStorm;
  }
  if (id === 'supplyFrenzy') world.nextSupplyAt = 45;
}

function supplyDropMax(world) {
  return hasModifier(world, 'supplyFrenzy') ? 14 : SUPPLY_DROP.max;
}

function supplyDropInterval(world) {
  const [a, b] = SUPPLY_DROP.interval;
  const k = hasModifier(world, 'supplyFrenzy') ? 0.35 : 1;
  return rand(a * k, b * k);
}

function throwRange(world) {
  return THROW_RANGE * (hasModifier(world, 'lowGravity') ? 1.6 : 1);
}

function grenadeGravity(world) {
  return hasModifier(world, 'lowGravity') ? 380 : 900;
}

// How far bots can spot someone, after the match modifier.
function sightModifier(world) {
  if (hasModifier(world, 'night')) return 0.5;
  if (hasModifier(world, 'sniper')) return 1.3;
  return 1;
}

// ---- Night ----

// Radius around you that stays lit, and how far your flashlight reaches, in world pixels.
// maxLight caps how far a muzzle flash or blast lights the dark, lightAlpha how much it lifts it.
const NIGHT = { glow: 230, beam: 640, beamWidth: 0.42, otherBeam: 330, darkness: 'rgba(8, 10, 28, 0.86)', maxLight: 260, lightAlpha: 0.55 };
let nightCanvas = null;

function drawNight(ctx, game) {
  const w = game.canvas.width;
  const h = game.canvas.height;
  if (!nightCanvas) nightCanvas = document.createElement('canvas');
  if (nightCanvas.width !== w || nightCanvas.height !== h) {
    nightCanvas.width = w;
    nightCanvas.height = h;
  }
  const g = nightCanvas.getContext('2d');
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalCompositeOperation = 'source-over';
  g.clearRect(0, 0, w, h);
  g.fillStyle = NIGHT.darkness;
  g.fillRect(0, 0, w, h);
  game.camera.apply(g, game.dpr);
  g.globalCompositeOperation = 'destination-out';
  const view = game.camera.view(NIGHT.beam);
  const lightUp = (x, y, r, alpha) => {
    // One bad value must never break the darkness for a frame (that shows as a full-screen flash).
    if (!Number.isFinite(x) || !Number.isFinite(y) || !(r > 1) || !(alpha > 0)) return;
    const grad = g.createRadialGradient(x, y, r * 0.2, x, y, r);
    grad.addColorStop(0, `rgba(0, 0, 0, ${alpha})`);
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    g.fillStyle = grad;
    g.beginPath();
    g.arc(x, y, r, 0, TAU);
    g.fill();
  };
  const beam = (ch, length, alpha) => {
    const grad = g.createRadialGradient(ch.x, ch.y, 20, ch.x, ch.y, length);
    grad.addColorStop(0, `rgba(0, 0, 0, ${alpha})`);
    grad.addColorStop(0.7, `rgba(0, 0, 0, ${alpha * 0.7})`);
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    g.fillStyle = grad;
    g.beginPath();
    g.moveTo(ch.x, ch.y);
    g.arc(ch.x, ch.y, length, ch.aim - NIGHT.beamWidth, ch.aim + NIGHT.beamWidth);
    g.closePath();
    g.fill();
  };
  // Everyone carries a flashlight, so you can spot other players by their beams.
  for (const ch of game.characters) {
    if (!ch.isGrounded() || ch.x < view.x0 || ch.x > view.x1 || ch.y < view.y0 || ch.y > view.y1) continue;
    if (ch === game.focus) continue;
    beam(ch, NIGHT.otherBeam, 0.55);
    lightUp(ch.x, ch.y, 70, 0.5);
  }
  const f = game.focus;
  if (f && f.isGrounded()) {
    lightUp(f.x, f.y, NIGHT.glow, 1);
    beam(f, NIGHT.beam, 1);
  } else if (f) {
    lightUp(f.x, f.y, NIGHT.glow * 2.5, 0.9);
  }
  // Muzzle flashes, explosions and lava light the night up too: a soft local glow that fades
  // smoothly, kept gentle so rapid fire lights a small patch instead of strobing the screen.
  for (const l of game.effects.lights) {
    const k = l.life / l.max;
    lightUp(l.x, l.y, Math.min(l.radius, NIGHT.maxLight), Math.min(NIGHT.lightAlpha, k * l.intensity * NIGHT.lightAlpha));
  }
  for (const hz of game.map.hazards) {
    if (hz.type === 'lava' && inView(hz.bounds, view)) lightUp(hz.x, hz.y, Math.max(hz.rx, hz.ry) * 1.5, 0.7);
  }
  for (const drop of game.supplyDrops) lightUp(drop.x, drop.y, 160, 0.8);
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(nightCanvas, 0, 0);
  ctx.restore();
}

// ---- Sound direction markers ----

const NOISE = {
  range: { step: 650, door: 900, shot: 2400, boom: 2600 },
  life: { step: 0.9, door: 1.4, shot: 1.6, boom: 2 },
  color: { step: '#ffffff', door: '#e8c39a', shot: '#ff8a3d', boom: '#ff5a5f' },
};

// Someone you can plainly see doesn't need a marker; anyone hidden or off screen does.
function plainlyVisible(world, ch) {
  const v = world.camera.view(-30);
  if (ch.x < v.x0 || ch.x > v.x1 || ch.y < v.y0 || ch.y > v.y1) return false;
  const b = buildingAt(world.map, ch.x, ch.y);
  if (b && b.roofAlpha > 0.5) return false;
  if (isInBush(world.map, ch.x, ch.y)) return false;
  if (hasModifier(world, 'night') && dist(ch.x, ch.y, world.player.x, world.player.y) > NIGHT.glow) return false;
  return true;
}

function addNoise(world, x, y, kind, source) {
  if (!world || world.demo || !world.noises) return;
  const p = world.player;
  if (!p.alive || !p.isGrounded() || (source && source === p)) return;
  const range = NOISE.range[kind] * (kind === 'step' ? trait(p, 'stepHearing') : 1);
  if (distSq(x, y, p.x, p.y) > range * range) return;
  // Logged when a Trapper hears steps nobody else would (once a second at most).
  if (kind === 'step' && hasAbility(p, 'trapper') && distSq(x, y, p.x, p.y) > NOISE.range.step ** 2 && world.time - (world.trapperLogged || -9) > 1) {
    world.trapperLogged = world.time;
    abilityEvent(world, p, `heard steps ${Math.round(dist(x, y, p.x, p.y))} px away`);
  }
  if (source && source.isGrounded && plainlyVisible(world, source)) return;
  const existing = source ? world.noises.find(n => n.source === source && n.kind === kind) : null;
  if (existing) {
    existing.x = x;
    existing.y = y;
    existing.time = world.time;
    return;
  }
  world.noises.push({ x, y, kind, source, time: world.time });
  if (world.noises.length > 24) world.noises.shift();
}

// Markers sit on an oval near the edge of the screen, pointing toward the sound.
function drawNoiseMarkers(ctx, game, w, h) {
  const p = game.player;
  if (!p.alive || !p.isGrounded()) return;
  const cx = w / 2;
  const cy = h / 2;
  const rx = w / 2 - 90;
  const ry = h / 2 - 90;
  const marker = (a, color, size, alpha, label) => {
    const x = cx + Math.cos(a) * rx;
    const y = cy + Math.sin(a) * ry;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(x, y);
    ctx.rotate(a);
    ctx.beginPath();
    ctx.moveTo(size, 0);
    ctx.lineTo(-size * 0.6, -size * 0.75);
    ctx.lineTo(-size * 0.25, 0);
    ctx.lineTo(-size * 0.6, size * 0.75);
    ctx.closePath();
    ctx.lineJoin = 'round';
    fillStroke(ctx, color, 3);
    ctx.restore();
    if (label) {
      ctx.globalAlpha = alpha;
      drawOutlinedText(ctx, label, x - Math.cos(a) * 30, y - Math.sin(a) * 22, 13, color, 'center', FONT_BODY);
    }
    ctx.globalAlpha = 1;
  };
  for (const n of game.noises) {
    const age = game.time - n.time;
    const life = NOISE.life[n.kind];
    if (age > life) continue;
    const d = dist(p.x, p.y, n.x, n.y);
    const near = clamp(1 - d / (NOISE.range[n.kind] * (n.kind === 'step' ? trait(p, 'stepHearing') : 1)), 0, 1);
    const size = (n.kind === 'step' ? 9 : n.kind === 'door' ? 11 : 14) + near * 8;
    marker(Math.atan2(n.y - p.y, n.x - p.x), NOISE.color[n.kind], size, clamp((life - age) / life, 0, 1) * (0.55 + near * 0.45));
  }
  game.noises = game.noises.filter(n => game.time - n.time <= NOISE.life[n.kind]);
  // Kill streak radar: every enemy nearby, with how far away they are.
  if (game.radarUntil > game.time) {
    const fade = clamp(game.radarUntil - game.time, 0, 1);
    for (const ch of game.characters) {
      if (!ch.alive || ch === p || !ch.isGrounded()) continue;
      const d = dist(p.x, p.y, ch.x, ch.y);
      if (d > KILL_STREAKS.radarRange) continue;
      marker(Math.atan2(ch.y - p.y, ch.x - p.x), '#ff5a5f', 13, fade, `${Math.round(d / 10)}m`);
    }
  }
}

// ---- Mid-match events ----

// Timings live in MATCH_EVENTS in config.js.

function setupMatchEvents(world) {
  world.noises = [];
  world.radarUntil = 0;
  world.matchEvents = { nextAt: rand(...MATCH_EVENTS.firstAt), active: [] };
  world.quests = world.demo ? [] : pickQuests(world);
  world.streakShown = 0;
  world.modifierAnnounced = false;
}

function updateMatchEvents(world, dt) {
  if (world.demo) return;
  if (!world.modifierAnnounced && world.modifier && world.time > 3.6) {
    world.modifierAnnounced = true;
    const mod = MATCH_MODIFIERS[world.modifier];
    world.showBanner(`Modifier: ${mod.name}`, mod.color, mod.desc);
  }
  const ev = world.matchEvents;
  ev.active = ev.active.filter(e => {
    if (e.type === 'hotZone') return !e.chest.opened && world.time < e.until;
    if (e.type === 'bounty') return e.target.alive && world.time < e.until;
    if (e.type === 'surge') return world.time < e.until;
    return false;
  });
  world.zone.surge = ev.active.some(e => e.type === 'surge');
  const landed = world.flight && world.flight.done;
  if (!landed || world.time < ev.nextAt || world.aliveCount() <= 3 || world.zone.state === 'done') return;
  ev.nextAt = world.time + rand(...MATCH_EVENTS.interval);
  const options = ['hotZone', 'surge'];
  const leader = bountyCandidate(world);
  if (leader) options.push('bounty', 'bounty');
  const kind = pick(options.filter(k => !ev.active.some(e => e.type === k)));
  if (kind === 'hotZone') startHotZone(world);
  else if (kind === 'bounty') startBounty(world, leader);
  else if (kind === 'surge') startSurge(world);
}

// An Epic chest drops at a named place inside the next circle and is marked on the map.
function startHotZone(world) {
  const circle = world.zone.next || world.zone.current;
  const inside = world.map.locations.filter(l => dist(l.x, l.y, circle.x, circle.y) < circle.r - 150);
  let spot;
  let name;
  if (inside.length) {
    const loc = pick(inside);
    spot = nearestWalkable(world.map, loc.x + rand(-120, 120), loc.y + rand(-120, 120));
    name = loc.name;
  } else {
    const a = rand(0, TAU);
    const d = rand(0, circle.r * 0.6);
    spot = nearestWalkable(world.map, circle.x + Math.cos(a) * d, circle.y + Math.sin(a) * d);
    name = 'the marked spot';
  }
  const chest = { x: spot.x, y: spot.y, tier: 'epic', opened: false, color: '#ff8a3d', phase: 0, hot: true };
  world.chests.push(chest);
  world.matchEvents.active.push({ type: 'hotZone', x: spot.x, y: spot.y, chest, name, until: world.time + MATCH_EVENTS.hotZone.duration });
  world.effects.ring(spot.x, spot.y, 140, '#ff8a3d', 0.6);
  world.showBanner(`Hot zone: ${name}`, '#ff8a3d', 'An Epic chest just landed there. It is marked on your map.');
  Sound.play('supply');
}

function bountyCandidate(world) {
  let best = null;
  for (const ch of world.characters) {
    if (!ch.alive || !ch.brain || !ch.isGrounded() || ch.kills < MATCH_EVENTS.bounty.minKills || onHumanTeam(world, ch)) continue;
    if (!best || ch.kills > best.kills) best = ch;
  }
  return best;
}

function startBounty(world, target) {
  const b = MATCH_EVENTS.bounty;
  const reward = b.base + target.kills * b.perKill;
  world.matchEvents.active.push({ type: 'bounty', target, reward, until: world.time + b.duration });
  world.showBanner(`Bounty on ${target.name}!`, '#ff5a5f', `${target.kills} kills so far. Take them out for +${reward} coins. Their position pings on your map.`);
  Sound.play('zone');
}

// The storm surges: the wait is cut short and it hits twice as hard for a while.
function startSurge(world) {
  const s = MATCH_EVENTS.surge;
  const zone = world.zone;
  if (zone.state === 'waiting' && zone.timeLeft() > s.warn) {
    zone.timer = Math.min(zone.timer, s.warn * zone.speed);
    zone.elapsed = Math.max(zone.elapsed, 1e6);
  }
  world.matchEvents.active.push({ type: 'surge', until: world.time + s.duration });
  world.showBanner('Storm surge!', world.theme.storm.edge, `The storm moves in early and hits twice as hard for ${s.duration} seconds.`);
  Sound.play('siren');
}

function activeEvent(world, type) {
  return world.matchEvents ? world.matchEvents.active.find(e => e.type === type) : null;
}

// Called for every elimination: bounties and kill streaks.
function onEliminationEvents(world, target, killer, source) {
  if (world.demo) return;
  const bounty = activeEvent(world, 'bounty');
  if (bounty && bounty.target === target) {
    world.matchEvents.active = world.matchEvents.active.filter(e => e !== bounty);
    if (killer === world.player) {
      awardBonusCoins(world, bounty.reward, `Bounty claimed on ${target.name}`);
    } else if (killer) {
      world.toast(`${killer.name} claimed the bounty on ${target.name}`, '#ff8a7a');
    }
  }
  if (killer === world.player) checkKillStreak(world);
}

// ---- Kill streaks ----

const KILL_STREAKS = {
  radarRange: 1800,
  rewards: [
    { kills: 3, radar: 6, text: 'Radar ping: nearby enemies show on screen for 6 seconds.' },
    { kills: 5, radar: 9, shield: 50, text: 'Radar ping for 9 seconds and +50 shield.' },
    { kills: 8, radar: 12, shield: 100, text: 'Radar ping for 12 seconds and a full shield.' },
  ],
};

function checkKillStreak(world) {
  const p = world.player;
  const reward = KILL_STREAKS.rewards.find(r => r.kills === p.kills);
  if (!reward) return;
  world.radarUntil = world.time + reward.radar;
  if (reward.shield) p.shield = Math.min(maxShieldOf(p), p.shield + reward.shield);
  world.showBanner(`${reward.kills} kill streak!`, '#ffd23f', reward.text);
  world.effects.ring(p.x, p.y, KILL_STREAKS.radarRange * 0.3, '#ff5a5f', 0.8);
  Sound.play('levelUp');
}

// ---- In-match quests ----

// Each match offers two of these. `make` can pick a place on this map; `test` filters the event.
const QUEST_POOL = [
  {
    id: 'chestAt', event: 'chest', target: 1, reward: 60,
    make: world => {
      const loc = pick(world.map.locations);
      return { text: `Open a chest in ${loc.name}`, loc };
    },
    test: (world, q) => dist(world.player.x, world.player.y, q.loc.x, q.loc.y) < q.loc.r,
  },
  { id: 'grenadeKill', event: 'kill', target: 1, reward: 80, text: 'Get a kill with a grenade', test: (world, q, d) => d.source === THROWABLES.frag.name },
  { id: 'chests', event: 'chest', target: 3, reward: 50, text: 'Open 3 chests' },
  { id: 'damage', event: 'damage', target: 300, reward: 50, text: 'Deal 300 damage' },
  {
    id: 'landAt', event: 'land', target: 1, reward: 40,
    make: world => {
      const loc = pick(world.map.locations);
      return { text: `Land at ${loc.name}`, loc };
    },
    test: (world, q, d) => dist(d.x, d.y, q.loc.x, q.loc.y) < q.loc.r,
  },
  { id: 'kills', event: 'kill', target: 2, reward: 60, text: 'Get 2 eliminations' },
  { id: 'farKill', event: 'kill', target: 1, reward: 70, text: 'Get a kill from over 30m away', test: (world, q, d) => d.distance > 300 },
  { id: 'heals', event: 'heal', target: 3, reward: 40, text: 'Use 3 heals or shields' },
  { id: 'supply', event: 'chest', target: 1, reward: 80, text: 'Open a supply drop', test: (world, q, d) => d.tier === 'supply' },
];

function pickQuests(world) {
  return shuffle([...QUEST_POOL]).slice(0, 2).map(def => {
    const made = def.make ? def.make(world) : {};
    return { def, text: made.text || def.text, loc: made.loc || null, progress: 0, target: def.target, reward: def.reward, done: false };
  });
}

function questEvent(world, event, data = {}, amount = 1) {
  if (world.demo || !world.quests) return;
  for (const q of world.quests) {
    if (q.done || q.def.event !== event) continue;
    if (q.def.test && !q.def.test(world, q, data)) continue;
    q.progress = Math.min(q.target, q.progress + amount);
    if (q.progress >= q.target) {
      q.done = true;
      q.doneTime = world.time;
      awardBonusCoins(world, q.reward, `Quest done: ${q.text}`);
    }
  }
}

// Coins from quests and bounties are saved straight away and shown on the results screen.
function awardBonusCoins(world, coins, text) {
  Progress.addCoins(coins);
  Progress.save();
  world.matchStats.challengeCoins += coins;
  world.toast(`${text}  +${coins} coins`, '#ffd23f');
  Sound.play('coin');
}

// ---- HUD ----

// Left side, under the kill feed: active events, the radar, then this match's two quests.
function drawMatchPanel(ctx, game, x, y) {
  if (game.demo) return;
  const rows = [];
  const p = game.focus;
  for (const e of game.matchEvents.active) {
    if (e.type === 'hotZone') rows.push({ color: '#ff8a3d', title: 'HOT ZONE', text: `${e.name}  ${Math.round(dist(p.x, p.y, e.x, e.y) / 10)}m` });
    if (e.type === 'bounty') rows.push({ color: '#ff5a5f', title: 'BOUNTY', text: `${e.target.name}  +${e.reward}` });
    if (e.type === 'surge') rows.push({ color: game.theme.storm.edge, title: 'STORM SURGE', text: `${Math.ceil(e.until - game.time)}s left` });
  }
  if (game.radarUntil > game.time) rows.push({ color: '#ff5a5f', title: 'RADAR', text: `${Math.ceil(game.radarUntil - game.time)}s` });
  const quests = game.quests || [];
  const height = 30 + rows.length * 24 + quests.length * 40;
  if (!rows.length && !quests.length) return;
  panel(ctx, x, y, 250, height, PANEL_FILL, UI.radius);
  let cy = y + 16;
  for (const r of rows) {
    label(ctx, r.title, x + 12, cy, r.color, 'left', UI.size.tiny);
    label(ctx, r.text, x + 238, cy, '#ffffff', 'right', UI.size.small);
    cy += 24;
  }
  label(ctx, 'QUESTS', x + 12, cy, UI.muted, 'left', UI.size.tiny);
  cy += 22;
  for (const q of quests) {
    const fresh = q.done && game.time - q.doneTime < 1.5;
    label(ctx, q.done ? '✓' : '•', x + 14, cy, q.done ? '#5fd25b' : '#ffffff', 'left', UI.size.small);
    label(ctx, q.text, x + 30, cy, q.done ? '#5fd25b' : (fresh ? '#ffd23f' : '#ffffff'), 'left', UI.size.small);
    const k = q.progress / q.target;
    roundRectPath(ctx, x + 30, cy + 10, 150, 6, 3);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.15)';
    ctx.fill();
    roundRectPath(ctx, x + 30, cy + 10, Math.max(6, 150 * k), 6, 3);
    ctx.fillStyle = q.done ? '#5fd25b' : '#ffd23f';
    ctx.fill();
    label(ctx, q.done ? 'DONE' : `+${q.reward}`, x + 238, cy + 12, '#ffd23f', 'right', UI.size.tiny);
    cy += 40;
  }
}

// The active modifier, next to the alive and kill counters.
function drawModifierPill(ctx, game, x, y) {
  if (!game.modifier) return;
  const mod = MATCH_MODIFIERS[game.modifier];
  ctx.font = `900 14px ${FONT_BODY}`;
  const width = ctx.measureText(mod.name.toUpperCase()).width + 28;
  panel(ctx, x, y, width, 40, PANEL_FILL, 20);
  label(ctx, mod.name.toUpperCase(), x + width / 2, y + 21, mod.color, 'center', 14);
}

// Hot zones and bounties on the minimap and the big map.
function drawEventMarkers(ctx, game, x, y, size) {
  if (game.demo || !game.matchEvents) return;
  const s = size / game.map.size;
  const pulse = 1 + Math.sin(game.time * 6) * 0.2;
  for (const e of game.matchEvents.active) {
    if (e.type === 'hotZone') {
      ctx.strokeStyle = '#ff8a3d';
      ctx.lineWidth = 3;
      circlePath(ctx, x + e.x * s, y + e.y * s, 9 * pulse);
      ctx.stroke();
      circlePath(ctx, x + e.x * s, y + e.y * s, 4);
      fillStroke(ctx, '#ff8a3d', 1.5);
    } else if (e.type === 'bounty') {
      // The bounty's position updates every few seconds rather than live.
      if (!e.ping || game.time - e.ping.time > 4) e.ping = { x: e.target.x, y: e.target.y, time: game.time };
      const k = 1 - (game.time - e.ping.time) / 4;
      ctx.globalAlpha = 0.4 + k * 0.6;
      circlePath(ctx, x + e.ping.x * s, y + e.ping.y * s, 6 + (1 - k) * 6);
      fillStroke(ctx, '#ff5a5f', 2);
      ctx.globalAlpha = 1;
    }
  }
}

// A red target over the bounty's head in the world.
function drawBountyMark(ctx, game) {
  const e = activeEvent(game, 'bounty');
  if (!e || !e.target.alive) return;
  const t = e.target;
  const y = t.y - t.radius - 30 + Math.sin(game.time * 4) * 3;
  ctx.strokeStyle = '#ff5a5f';
  ctx.lineWidth = 3;
  circlePath(ctx, t.x, y, 9);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(t.x - 14, y);
  ctx.lineTo(t.x + 14, y);
  ctx.moveTo(t.x, y - 14);
  ctx.lineTo(t.x, y + 14);
  ctx.stroke();
}
