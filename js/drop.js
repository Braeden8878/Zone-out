// The opening flight: everyone rides a vehicle across the map in a straight line,
// jumps out when they like, and glides down to land.

// Where a line through (cx, cy) going (dx, dy) enters and leaves the square [lo, hi].
function lineThroughSquare(cx, cy, dx, dy, lo, hi) {
  let t0 = -Infinity;
  let t1 = Infinity;
  for (const [p, d] of [[cx, dx], [cy, dy]]) {
    if (Math.abs(d) < 1e-6) continue;
    const a = (lo - p) / d;
    const b = (hi - p) / d;
    t0 = Math.max(t0, Math.min(a, b));
    t1 = Math.min(t1, Math.max(a, b));
  }
  return [t0, t1];
}

function createFlight(map) {
  const angle = rand(0, TAU);
  const offset = rand(-DROP.pathOffset, DROP.pathOffset) * (map.size / CONFIG.worldSize);
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  const cx = map.size / 2 - dy * offset;
  const cy = map.size / 2 + dx * offset;
  const [t0, t1] = lineThroughSquare(cx, cy, dx, dy, 150, map.size - 150);
  return {
    x0: cx + dx * t0, y0: cy + dy * t0,
    x1: cx + dx * t1, y1: cy + dy * t1,
    angle, t: 0, x: cx + dx * t0, y: cy + dy * t0,
    duration: DROP.flightTime, done: false, kind: map.theme.vehicle,
  };
}

function flightProgress(flight, x, y) {
  const dx = flight.x1 - flight.x0;
  const dy = flight.y1 - flight.y0;
  return clamp(((x - flight.x0) * dx + (y - flight.y0) * dy) / (dx * dx + dy * dy), 0.03, 0.97);
}

function glideReach() {
  return DROP.glideTime * DROP.glideSpeed * 0.8;
}

// Picks spread-out spots with farthest-point sampling: each new spot is the candidate
// furthest from every spot already taken, with a nudge toward named locations.
function pickSpreadSpots(map, count, spacing, accept) {
  const candidates = [];
  const margin = DROP.landingMargin;
  for (let i = 0; i < count * 30; i++) {
    const x = rand(margin, map.size - margin);
    const y = rand(margin, map.size - margin);
    if (!isWalkable(map, x, y) || !accept(x, y)) continue;
    const nearTown = map.locations.some(l => distSq(x, y, l.x, l.y) < 700 * 700);
    candidates.push({ x, y, bonus: nearTown ? 1.25 : 1 });
  }
  const chosen = [];
  while (chosen.length < count && candidates.length) {
    let best = null;
    let bestScore = -1;
    for (const c of candidates) {
      let nearest = Infinity;
      for (const s of chosen) nearest = Math.min(nearest, dist(c.x, c.y, s.x, s.y));
      const score = chosen.length ? Math.min(nearest, spacing * 1.6) * c.bonus * rand(0.85, 1.15) : Math.random();
      if (score > bestScore) {
        bestScore = score;
        best = c;
      }
    }
    chosen.push(nearestWalkable(map, best.x, best.y));
    candidates.splice(candidates.indexOf(best), 1);
  }
  return chosen;
}

// Gives every bot its own landing spot near the flight path and works out when to jump.
// High loot locations within gliding reach pull in extra bots, Rushers most of all, so landing
// there is risky. Everyone else spreads out as before.
function planBotLandings(world, bots) {
  const flight = world.flight;
  const map = world.map;
  const reach = glideReach();
  const inReach = (x, y) => pointSegmentDist(x, y, flight.x0, flight.y0, flight.x1, flight.y1) < reach;
  const sites = (map.highLoot || []).filter(l => inReach(l.x, l.y));
  const hotDrops = [];
  const rest = [];
  const capacity = sites.length * HIGH_LOOT.maxBotsPerSite;
  for (const bot of bots) {
    if (hotDrops.length < capacity && chance(HIGH_LOOT.landingChance[bot.botType] || 0)) hotDrops.push(bot);
    else rest.push(bot);
  }
  const placed = new Map(sites.map(s => [s, 0]));
  for (const bot of hotDrops) {
    // The emptiest site, and a different corner of it for each bot that lands there.
    const site = sites.reduce((a, b) => (placed.get(b) < placed.get(a) ? b : a));
    const n = placed.get(site);
    placed.set(site, n + 1);
    const a = (n / HIGH_LOOT.maxBotsPerSite) * TAU + rand(-0.4, 0.4) + Math.PI / 4;
    const d = rand(0.55, 0.8) * HIGH_LOOT.halfSize;
    const spot = nearestWalkable(map, site.x + Math.cos(a) * d, site.y + Math.sin(a) * d);
    bot.brain.landing = spot;
    bot.brain.landingSite = site;
    bot.brain.jumpAt = flightProgress(flight, spot.x, spot.y) + rand(-0.03, 0.01);
  }
  if (!rest.length) return;
  const spots = pickSpreadSpots(map, rest.length, DROP.botSpacing, inReach);
  shuffle(spots);
  rest.forEach((bot, i) => {
    const spot = spots[i % spots.length];
    bot.brain.landing = spot;
    bot.brain.jumpAt = flightProgress(flight, spot.x, spot.y) + rand(-0.03, 0.01);
  });
}

function boardFlight(ch, flight) {
  ch.dropState = 'bus';
  ch.x = flight.x;
  ch.y = flight.y;
}

function jumpOut(world, ch) {
  ch.dropState = 'glide';
  ch.altitude = 1;
  ch.diving = false;
  ch.deployTime = world.time;
  const f = world.flight;
  const speed = dist(f.x0, f.y0, f.x1, f.y1) / f.duration;
  ch.vx = Math.cos(f.angle) * speed * 0.4;
  ch.vy = Math.sin(f.angle) * speed * 0.4;
  if (ch.isPlayer) Sound.play('jump');
}

// One step of gliding. `dive` is whether the dive key (or a rusher bot's plan) wants to dive.
function glideStep(world, ch, dirX, dirY, dt, dive = false) {
  // Diving is only allowed above the deploy height; below it the glider opens by itself,
  // so a dive always ends in a normal soft landing.
  const diving = dive && ch.altitude > DROP.deployAltitude;
  if (ch.diving && !diving) {
    ch.deployTime = world.time;
    Sound.play('deploy', ch.x, ch.y);
    world.effects.ring(ch.x, ch.y - ch.altitude * 140, 50, '#ffffff', 0.3);
  }
  ch.diving = diving;
  const steer = diving ? DROP.diveSteer : 1;
  const k = Math.min(1, dt * (diving ? 2 : 3));
  // A Jumper glides faster (so farther in the same time) and dives down quicker.
  const jumper = hasAbility(ch, 'jumper') ? CHARACTER_ABILITIES.jumper : null;
  const glide = DROP.glideSpeed * (jumper ? jumper.glideSpeed : 1);
  ch.vx += (dirX * glide * steer - ch.vx) * k;
  ch.vy += (dirY * glide * steer - ch.vy) * k;
  ch.x = clamp(ch.x + ch.vx * dt, 100, world.map.size - 100);
  ch.y = clamp(ch.y + ch.vy * dt, 100, world.map.size - 100);
  if (Math.hypot(dirX, dirY) > 0.1) ch.aim = Math.atan2(dirY, dirX);
  ch.altitude -= (dt / DROP.glideTime) * (diving ? DROP.diveFall * (jumper ? jumper.diveFall : 1) : 1);
  if (ch.altitude <= 0) land(world, ch);
}

// Rusher bots dive as soon as their landing spot is close enough to reach while diving.
function botWantsDive(ch, distance) {
  if (ch.botType !== 'rusher' || ch.altitude <= DROP.deployAltitude) return false;
  const diveTime = ((ch.altitude - DROP.deployAltitude) * DROP.glideTime) / DROP.diveFall;
  const reach = DROP.diveSteer * DROP.glideSpeed * diveTime + DROP.deployAltitude * DROP.glideTime * DROP.glideSpeed;
  return distance < reach * 0.8;
}

function land(world, ch) {
  const spot = nearestWalkable(world.map, ch.x, ch.y);
  ch.x = spot.x;
  ch.y = spot.y;
  ch.vx = 0;
  ch.vy = 0;
  ch.altitude = 0;
  ch.dropState = null;
  ch.diving = false;
  ch.landedTime = world.time;
  ch.squash = 1;
  // Bots that followed you down loot around where they actually landed.
  if (ch.brain && ch.brain.followPlayer) ch.brain.landing = { x: ch.x, y: ch.y };
  world.effects.burst(ch.x, ch.y, { count: 14, speed: [80, 220], life: [0.3, 0.6], size: [5, 10], colors: [world.theme.groundDark, world.theme.speck], drag: 4 });
  world.effects.ring(ch.x, ch.y, 60, '#ffffff', 0.35);
  if (ch.isPlayer) {
    if (world.trackProgress) questEvent(world, 'land', { x: ch.x, y: ch.y });
    Sound.play('land');
    world.camera.shake(6);
  }
}

function updateDrop(world, dt) {
  const flight = world.flight;
  if (!flight) return;
  flight.t += dt / flight.duration;
  const k = Math.min(flight.t, 1.2);
  flight.x = lerp(flight.x0, flight.x1, k);
  flight.y = lerp(flight.y0, flight.y1, k);
  for (const ch of world.characters) {
    if (!ch.alive || !ch.dropState) continue;
    if (ch.dropState === 'bus') {
      ch.x = flight.x;
      ch.y = flight.y;
      const botReady = ch.brain && botReadyToJump(world, ch, flight);
      if (botReady || flight.t >= 1) jumpOut(world, ch);
    } else if (ch.brain) {
      // Your teammates glide after you and land beside you.
      const lead = ch.brain.followPlayer ? followTarget(world, ch) : null;
      const target = lead && lead.alive && lead.dropState !== 'bus' ? followSpot(world, ch) : ch.brain.landing;
      const d = dist(ch.x, ch.y, target.x, target.y);
      const dir = d > 25 ? Math.min(1, d / 120) : 0;
      const a = angleTo(ch.x, ch.y, target.x, target.y);
      glideStep(world, ch, Math.cos(a) * dir, Math.sin(a) * dir, dt, botWantsDive(ch, d));
    }
  }
  if (flight.t >= 1) flight.done = true;
}

// ---- Drawing ----

function drawFlight(ctx, world) {
  const f = world.flight;
  if (!f || f.t > 1.2) return;
  const t = world.time;
  ctx.fillStyle = 'rgba(0, 0, 0, 0.18)';
  ctx.beginPath();
  ctx.ellipse(f.x + 90, f.y + 140, 120, 60, f.angle, 0, TAU);
  ctx.fill();
  ctx.save();
  ctx.translate(f.x, f.y + Math.sin(t * 2) * 6);
  ctx.rotate(f.angle);
  ctx.lineJoin = 'round';
  const draw = VEHICLE_DRAW[f.kind] || drawBus;
  draw(ctx, t);
  ctx.restore();
}

// Every theme's flight vehicle. Each points along +x (the direction of travel).
const VEHICLE_DRAW = {
  bus: (ctx, t) => drawBus(ctx, t),
  balloon: (ctx, t) => drawBalloon(ctx, t),
  sleigh: (ctx, t) => drawSleigh(ctx, t),
  seaplane: (ctx, t) => drawSeaplane(ctx, t),
  helicopter: (ctx, t) => drawHelicopter(ctx, t),
  airship: (ctx, t) => drawAirship(ctx, t),
  gingerTrain: (ctx, t) => drawGingerTrain(ctx, t),
};

function drawSeaplane(ctx, t) {
  // Floats under the wings, then the body, wings and a spinning propeller.
  for (const side of [-1, 1]) {
    roundRectPath(ctx, -70, side * 58 - 10, 150, 20, 10);
    fillStroke(ctx, '#ffffff', 4);
  }
  roundRectPath(ctx, -40, -150, 64, 300, 18);
  fillStroke(ctx, '#ffd23f', 5);
  ctx.fillStyle = '#ff8a3d';
  ctx.fillRect(-36, -146, 12, 292);
  roundRectPath(ctx, -120, -24, 240, 48, 24);
  fillStroke(ctx, '#3aa0ff', 5);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(-100, -6, 180, 8);
  roundRectPath(ctx, 40, -16, 40, 32, 10);
  fillStroke(ctx, '#bfe6ff', 3);
  poly(ctx, [[-120, -10], [-150, -50], [-132, -50], [-100, -10]], '#3aa0ff');
  roundRectPath(ctx, -150, -60, 40, 120, 10);
  fillStroke(ctx, '#ffd23f', 4);
  ctx.save();
  ctx.translate(124, 0);
  ctx.rotate(t * 40);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.65)';
  ctx.beginPath();
  ctx.ellipse(0, 0, 8, 52, 0, 0, TAU);
  ctx.fill();
  ctx.restore();
  circlePath(ctx, 124, 0, 10);
  fillStroke(ctx, '#d6334a', 3);
}

function drawHelicopter(ctx, t) {
  roundRectPath(ctx, -170, -9, 120, 18, 8);
  fillStroke(ctx, '#4a5a3a', 4);
  roundRectPath(ctx, -186, -30, 26, 60, 8);
  fillStroke(ctx, '#4a5a3a', 3);
  ctx.save();
  ctx.translate(-173, 0);
  ctx.rotate(t * 30);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
  ctx.fillRect(-3, -30, 6, 60);
  ctx.restore();
  for (const side of [-1, 1]) {
    roundRectPath(ctx, -70, side * 56 - 6, 160, 12, 6);
    fillStroke(ctx, '#2d3039', 3);
  }
  ctx.beginPath();
  ctx.ellipse(0, 0, 100, 54, 0, 0, TAU);
  fillStroke(ctx, '#6b7d4a', 5);
  ctx.beginPath();
  ctx.ellipse(54, 0, 40, 40, 0, -1.2, 1.2);
  ctx.closePath();
  fillStroke(ctx, '#bfe6ff', 3);
  ctx.fillStyle = '#ffd23f';
  ctx.fillRect(-60, -6, 70, 12);
  ctx.save();
  ctx.rotate(t * 22);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
  for (let i = 0; i < 2; i++) {
    ctx.rotate(Math.PI / 2);
    ctx.beginPath();
    ctx.ellipse(0, 0, 190, 12, 0, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
  circlePath(ctx, 0, 0, 14);
  fillStroke(ctx, '#2d3039', 3);
}

function drawAirship(ctx, t) {
  // Glowing exhaust flames behind the envelope.
  for (const side of [-1, 1]) {
    const flick = 18 + Math.sin(t * 20 + side) * 8;
    ctx.fillStyle = '#ff8a3d';
    ctx.beginPath();
    ctx.ellipse(-190 - flick / 2, side * 34, flick, 9, 0, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#ffd23f';
    ctx.beginPath();
    ctx.ellipse(-184 - flick / 4, side * 34, flick / 2, 5, 0, 0, TAU);
    ctx.fill();
    roundRectPath(ctx, -192, side * 34 - 12, 26, 24, 6);
    fillStroke(ctx, '#4f5563', 3);
  }
  poly(ctx, [[-150, 0], [-200, -70], [-170, -70], [-120, -10]], '#7a2f24');
  poly(ctx, [[-150, 0], [-200, 70], [-170, 70], [-120, 10]], '#7a2f24');
  ctx.beginPath();
  ctx.ellipse(0, 0, 170, 70, 0, 0, TAU);
  fillStroke(ctx, '#5a4a46', 5);
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.3)';
  ctx.lineWidth = 3;
  for (const k of [-0.5, 0, 0.5]) {
    ctx.beginPath();
    ctx.ellipse(0, 0, 170, 70 * Math.abs(k) + 1, 0, 0, TAU);
    if (k) ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(-160, 0);
  ctx.lineTo(160, 0);
  ctx.stroke();
  roundRectPath(ctx, -50, -22, 110, 44, 10);
  fillStroke(ctx, '#c0392b', 4);
  for (let i = 0; i < 4; i++) {
    circlePath(ctx, -30 + i * 26, 0, 7);
    fillStroke(ctx, '#ffb627', 2.5);
  }
}

function drawGingerTrain(ctx, t) {
  // A flying gingerbread train: engine at the front, candy carriages behind.
  const cars = [['#c4844a', -150], ['#b8743a', -50]];
  ctx.strokeStyle = INK;
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(-190, 0);
  ctx.lineTo(120, 0);
  ctx.stroke();
  for (const [color, x] of cars) {
    roundRectPath(ctx, x - 44, -40, 88, 80, 12);
    fillStroke(ctx, color, 5);
    ctx.fillStyle = '#ffffff';
    for (let i = 0; i < 5; i++) {
      circlePath(ctx, x - 36 + i * 18, -36, 7);
      ctx.fill();
    }
    for (let i = 0; i < 3; i++) {
      circlePath(ctx, x - 22 + i * 22, 8, 7);
      fillStroke(ctx, GUMDROP_COLORS[(i + (x > -100 ? 2 : 0)) % GUMDROP_COLORS.length], 2.5);
    }
  }
  roundRectPath(ctx, 20, -44, 110, 88, 18);
  fillStroke(ctx, '#a8652f', 5);
  circlePath(ctx, 100, 0, 22);
  fillStroke(ctx, '#ff6fa5', 4);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(100, 0, 13, t * 3, t * 3 + 4);
  ctx.stroke();
  roundRectPath(ctx, 30, -30, 40, 60, 8);
  fillStroke(ctx, '#bfe6ff', 3);
  // Puffs of cotton candy steam.
  for (let i = 0; i < 3; i++) {
    const k = (t * 0.8 + i / 3) % 1;
    ctx.globalAlpha = 1 - k;
    circlePath(ctx, 100 - k * 160, Math.sin(k * 6 + i) * 20, 14 + k * 18);
    fillStroke(ctx, '#ffd1e3', 2);
    ctx.globalAlpha = 1;
  }
}

function drawBus(ctx, t) {
  roundRectPath(ctx, -110, -48, 220, 96, 22);
  fillStroke(ctx, '#ffb627', 6);
  ctx.fillStyle = '#ff8a3d';
  ctx.fillRect(-104, 18, 208, 14);
  for (let i = 0; i < 5; i++) {
    roundRectPath(ctx, -88 + i * 38, -34, 28, 24, 6);
    fillStroke(ctx, '#bfe6ff', 3);
  }
  roundRectPath(ctx, 86, -36, 22, 72, 8);
  fillStroke(ctx, '#bfe6ff', 3);
  for (const side of [-1, 1]) {
    ctx.save();
    ctx.translate(-30, side * 62);
    ctx.rotate(t * 30);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.6)';
    ctx.beginPath();
    ctx.ellipse(0, 0, 46, 9, 0, 0, TAU);
    ctx.fill();
    ctx.restore();
    circlePath(ctx, -30, side * 62, 8);
    fillStroke(ctx, '#4a4f5c', 3);
  }
}

function drawBalloon(ctx, t) {
  roundRectPath(ctx, -26, -22, 52, 44, 8);
  fillStroke(ctx, '#9c6532', 4);
  const r = 96;
  const colors = ['#e5383b', '#ffd23f'];
  for (let i = 0; i < 10; i++) {
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, r, (i / 10) * TAU + t * 0.2, ((i + 1) / 10) * TAU + t * 0.2);
    ctx.closePath();
    ctx.fillStyle = colors[i % 2];
    ctx.fill();
  }
  circlePath(ctx, 0, 0, r);
  ctx.lineWidth = 6;
  ctx.strokeStyle = INK;
  ctx.stroke();
  circlePath(ctx, 0, 0, 24);
  fillStroke(ctx, '#ff8a3d', 4);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.35)';
  ctx.beginPath();
  ctx.ellipse(-34, -38, 30, 16, -0.6, 0, TAU);
  ctx.fill();
}

function drawSleigh(ctx, t) {
  ctx.strokeStyle = INK;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(60, -18);
  ctx.lineTo(240, -18);
  ctx.moveTo(60, 18);
  ctx.lineTo(240, 18);
  ctx.stroke();
  for (let i = 0; i < 2; i++) {
    for (const side of [-1, 1]) {
      const x = 130 + i * 90;
      const y = side * 24 + Math.sin(t * 8 + i + side) * 3;
      ctx.beginPath();
      ctx.ellipse(x, y, 30, 15, 0, 0, TAU);
      fillStroke(ctx, '#9c6532', 3);
      circlePath(ctx, x + 30, y, 10);
      fillStroke(ctx, '#b07a41', 3);
      ctx.strokeStyle = '#6b4428';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(x + 30, y - 6);
      ctx.lineTo(x + 22, y - 20);
      ctx.moveTo(x + 30, y + 6);
      ctx.lineTo(x + 22, y + 20);
      ctx.stroke();
      if (i === 1 && side === -1) {
        circlePath(ctx, x + 40, y, 4);
        ctx.fillStyle = '#ff3b3b';
        ctx.fill();
      }
    }
  }
  roundRectPath(ctx, -90, -52, 160, 104, 30);
  fillStroke(ctx, '#d6334a', 6);
  roundRectPath(ctx, -70, -36, 110, 72, 18);
  fillStroke(ctx, '#8e1f2f', 3);
  ctx.strokeStyle = '#ffc531';
  ctx.lineWidth = 5;
  roundRectPath(ctx, -84, -46, 148, 92, 26);
  ctx.stroke();
  const gifts = [['#2f9a5a', -50, -12], ['#2f6fd6', -22, 10], ['#ffd23f', -40, 16]];
  for (const [color, x, y] of gifts) {
    roundRectPath(ctx, x, y - 14, 26, 26, 4);
    fillStroke(ctx, color, 3);
  }
}

function drawGliders(ctx, world, view) {
  for (const ch of world.characters) {
    if (!ch.alive || ch.dropState !== 'glide') continue;
    if (ch.x < view.x0 - 200 || ch.x > view.x1 + 200 || ch.y < view.y0 - 200 || ch.y > view.y1 + 200) continue;
    drawGlider(ctx, ch, world.time);
  }
}

function drawGlider(ctx, ch, time) {
  const alt = ch.altitude;
  ctx.fillStyle = plainShadow(0.2);
  ctx.beginPath();
  ctx.ellipse(ch.x, ch.y, 22 * (1 - alt * 0.4), 11 * (1 - alt * 0.4), 0, 0, TAU);
  ctx.fill();
  const scale = 1 + alt * 0.7;
  ctx.save();
  ctx.translate(ch.x, ch.y - alt * 140 + (ch.diving ? 0 : Math.sin(time * 3 + ch.walkPhase) * 3));
  ctx.scale(scale, scale);
  if (ch.diving) {
    // Freefall: canopy packed away, arms and legs spread, body tipped toward the ground.
    ctx.rotate(Math.sin(time * 9 + ch.walkPhase) * 0.06);
    for (const s of [-1, 1]) {
      circlePath(ctx, s * 22, -8 + Math.sin(time * 14 + s) * 2, 6);
      fillStroke(ctx, ch.color, 2.5);
      circlePath(ctx, s * 12, 20, 6);
      fillStroke(ctx, shade(ch.color, -0.2), 2.5);
    }
    roundRectPath(ctx, -10, -24, 20, 12, 4);
    fillStroke(ctx, shade(ch.color, -0.35), 2.5);
    drawGliderRider(ctx, ch, time, 4);
    ctx.restore();
    return;
  }
  // The canopy springs open after a jump or a dive.
  const open = clamp((time - (ch.deployTime || -9)) / 0.3, 0, 1);
  const pop = open < 1 ? 0.4 + 0.6 * open + Math.sin(open * Math.PI) * 0.18 : 1;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-14, -6);
  ctx.lineTo(-34 * pop, -44 * pop);
  ctx.moveTo(14, -6);
  ctx.lineTo(34 * pop, -44 * pop);
  ctx.stroke();
  ctx.save();
  ctx.scale(pop, pop);
  drawGliderCanopy(ctx, ch.cosmetics && ch.cosmetics.glider, ch.color, time);
  ctx.restore();
  drawGliderRider(ctx, ch, time, 2);
  ctx.restore();
}

// The rider seen from above while gliding: the shaded body, wide eyes and their hat.
function drawGliderRider(ctx, ch, time, eyeY) {
  // The hat peeks out over the top of the head, behind the body, so it never covers the eyes.
  // Without one, the character's own headwear (hair, helmet, hood, cap) shows instead.
  const hat = ch.cosmetics && HAT_DRAW[ch.cosmetics.hat] ? ch.cosmetics.hat : null;
  useCharLight(ctx);
  // Baked as one picture: 31 of these are in the air at once.
  drawLayer(ctx, `glide:${ch.character}:${ch.color}:${ch.pattern}:${hat}`, 18, 0, 0, layerScale(ctx), t => {
    t.lineScale = 1;
    if (hat) {
      t.save();
      t.translate(0, -13);
      t.scale(0.8, 0.8);
      HAT_DRAW[hat](t, 18, Math.PI / 2, 0);
      t.restore();
    }
    const gear = { character: ch.character, radius: 18, aim: Math.PI / 2, color: ch.color, blinkSeed: 0 };
    drawCharacterBody(t, 18, ch.color, ch.pattern, 0, gear.aim, t2 => drawCharacterGear(t2, gear, 'outfit', 0, false));
    if (!hat) drawCharacterGear(t, gear, 'head', 0, false);
    drawCharacterGear(t, gear, 'side', 0, false);
  }, 'both', 1);
  for (const s of [-1, 1]) {
    circlePath(ctx, s * 6, eyeY, 4);
    fillStroke(ctx, '#ffffff', 1.5);
    ctx.fillStyle = INK;
    circlePath(ctx, s * 6, eyeY + 1.2, 1.8);
    ctx.fill();
  }
}
