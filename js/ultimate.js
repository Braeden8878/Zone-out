// The Ultimate Supply Drop: once or twice a match, after the first zone phase, a crate holding a
// Mythic special lands inside the safe zone. It takes a few seconds to open, and damage interrupts it.

function createUltimatePlan() {
  return { left: randInt(ULTIMATE_DROP.count[0], ULTIMATE_DROP.count[1]), nextAt: null };
}

function updateUltimateDrops(world, dt) {
  const plan = world.ultimate;
  // A Mythic made by merging counts toward the match's limit, so it can cancel a drop.
  if (plan.left > 0 && plan.nextAt !== null && !mythicAvailable()) plan.left = 0;
  if (!world.demo && plan.left > 0 && world.flight && world.flight.done) {
    if (plan.nextAt === null && world.zone.phase >= ULTIMATE_DROP.afterPhase) plan.nextAt = world.time + rand(...ULTIMATE_DROP.delay);
    if (plan.nextAt !== null && world.time >= plan.nextAt) spawnUltimateDrop(world);
  }
  for (const drop of world.ultimateDrops) {
    if (drop.landed) continue;
    drop.timer -= dt;
    if (drop.timer <= 0) landUltimateDrop(world, drop);
  }
}

// `at` is a spot picked with the dev controls: that drop is extra, outside the match's plan and
// its Mythic limit.
function spawnUltimateDrop(world, at = null) {
  const plan = world.ultimate;
  const circle = world.zone.next || world.zone.current;
  const a = rand(0, TAU);
  const d = rand(0, circle.r * 0.6);
  const margin = 400;
  const spot = at || nearestWalkable(world.map,
    clamp(circle.x + Math.cos(a) * d, margin, world.map.size - margin),
    clamp(circle.y + Math.sin(a) * d, margin, world.map.size - margin));
  world.ultimateDrops.push({ x: spot.x, y: spot.y, timer: ULTIMATE_DROP.warning, landed: false, chest: null });
  if (!at) {
    claimMythic();
    plan.left--;
    plan.nextAt = plan.left > 0 ? world.time + rand(...ULTIMATE_DROP.gap) : null;
  }
  world.showBanner('ULTIMATE SUPPLY DROP', '#ff3b5c', `A Mythic weapon lands in ${ULTIMATE_DROP.warning} seconds. Follow the beam.`);
  Sound.play('siren');
}

function landUltimateDrop(world, drop) {
  drop.landed = true;
  drop.chest = { x: drop.x, y: drop.y, opened: false, ultimate: true, phase: 0 };
  world.chests.push(drop.chest);
  world.effects.debris(drop.x, drop.y, ['#ffffff', '#ff3b5c', world.theme.groundDark], 30);
  world.effects.ring(drop.x, drop.y, 220, '#ff3b5c', 0.6);
  world.effects.ring(drop.x, drop.y, 140, '#ffffff', 0.4);
  Sound.play('explosion', drop.x, drop.y);
  if (world.focus && dist(drop.x, drop.y, world.focus.x, world.focus.y) < 1400) world.camera.shake(16);
}

// The drop that is still worth fighting over, if any.
function activeUltimateDrop(world) {
  return world.ultimateDrops.find(d => !d.landed || !d.chest.opened) || null;
}

// Rushers always go for it, looters once they are well armed, campers only when it lands close by.
function botWantsUltimate(world, bot, brain) {
  const drop = activeUltimateDrop(world);
  if (!drop || !bot.inventory.hasGun()) return null;
  const d = dist(bot.x, bot.y, drop.x, drop.y);
  const u = ULTIMATE_DROP;
  if (d > u.botRadius) return null;
  // Once a camper commits, a fight that pushes it back a little does not make it give up.
  const committed = brain.ultimate === drop;
  if (brain.typeId === 'camper' && d > (committed ? u.botRadius : u.camperRadius)) return null;
  if (brain.typeId === 'looter' && bot.inventory.gearScore() < u.looterGear) return null;
  return drop;
}

// ---- Drawing ----

let ultimateBeam = null;

function ultimateBeamSprite() {
  if (!ultimateBeam) {
    const c = document.createElement('canvas');
    c.width = 120;
    c.height = 1600;
    const g = c.getContext('2d');
    const grad = g.createLinearGradient(0, 1600, 0, 0);
    grad.addColorStop(0, 'rgba(255, 59, 92, 0.85)');
    grad.addColorStop(0.6, 'rgba(255, 120, 160, 0.4)');
    grad.addColorStop(1, 'rgba(255, 59, 92, 0)');
    g.fillStyle = grad;
    g.fillRect(20, 0, 80, 1600);
    const core = g.createLinearGradient(0, 1600, 0, 200);
    core.addColorStop(0, 'rgba(255, 255, 255, 0.9)');
    core.addColorStop(1, 'rgba(255, 255, 255, 0)');
    g.fillStyle = core;
    g.fillRect(50, 200, 20, 1400);
    ultimateBeam = c;
  }
  return ultimateBeam;
}

// A towering beam marks the spot from far away, with a countdown ring while the crate falls.
function drawUltimateDrops(ctx, world, view) {
  for (const drop of world.ultimateDrops) {
    if (drop.landed && drop.chest.opened) continue;
    if (drop.x < view.x0 - 200 || drop.x > view.x1 + 200 || drop.y < view.y0 - 200 || drop.y > view.y1 + 1700) continue;
    const pulse = 0.75 + Math.sin(world.time * 5) * 0.2;
    ctx.globalAlpha = pulse;
    ctx.drawImage(ultimateBeamSprite(), drop.x - 60, drop.y - 1580);
    ctx.globalAlpha = 1;
    if (drop.landed) continue;
    const k = drop.timer / ULTIMATE_DROP.warning;
    ctx.strokeStyle = tierColor(MYTHIC);
    ctx.lineWidth = 5;
    ctx.setLineDash([14, 10]);
    circlePath(ctx, drop.x, drop.y, 90);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.arc(drop.x, drop.y, 110, -Math.PI / 2, -Math.PI / 2 + k * TAU);
    ctx.stroke();
    drawOutlinedText(ctx, String(Math.ceil(drop.timer)), drop.x, drop.y, 34, '#ffffff', 'center');
    // The crate itself falls in during the last few seconds.
    const fall = 5;
    if (drop.timer < fall) {
      const alt = drop.timer / fall;
      ctx.fillStyle = `rgba(0, 0, 0, ${0.4 - alt * 0.25})`;
      ctx.beginPath();
      ctx.ellipse(drop.x, drop.y + 10, 40 + alt * 30, 16 + alt * 10, 0, 0, TAU);
      ctx.fill();
      ctx.save();
      ctx.translate(drop.x, drop.y - alt * 700);
      ctx.scale(1 + alt, 1 + alt);
      drawUltimateCrate(ctx, 0, 0, false, world.time);
      ctx.restore();
    }
  }
}

function drawUltimateCrate(ctx, x, y, opened, time) {
  ctx.fillStyle = 'rgba(0, 0, 0, 0.25)';
  ctx.fillRect(x - 30, y - 18, 66, 50);
  roundRectPath(ctx, x - 34, y - 26, 68, 52, 8);
  fillStroke(ctx, opened ? '#2a1a2e' : '#24192c', 3.5);
  if (opened) return;
  const shimmer = tierColor(MYTHIC);
  ctx.fillStyle = shimmer;
  ctx.fillRect(x - 34, y - 5, 68, 10);
  ctx.fillRect(x - 5, y - 26, 10, 52);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.5;
  ctx.strokeRect(x - 34, y - 5, 68, 10);
  ctx.strokeRect(x - 5, y - 26, 10, 52);
  ctx.fillStyle = '#ffc531';
  for (const [cx, cy] of [[-27, -19], [27, -19], [-27, 19], [27, 19]]) {
    circlePath(ctx, x + cx, y + cy, 3.5);
    fillStroke(ctx, '#ffc531', 2);
  }
  ctx.save();
  ctx.shadowColor = shimmer;
  ctx.shadowBlur = 16;
  circlePath(ctx, x, y, 9 + Math.sin(time * 6) * 1.5);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.restore();
  circlePath(ctx, x, y, 9);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.5;
  ctx.stroke();
}
