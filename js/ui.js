// The in-match HUD, drawn on the canvas in screen space.

// One set of design tokens for every HUD element, matching the CSS variables used by the
// menus (see :root in style.css): the same ink outline, panel colour, corner radius and type.
const UI = {
  panel: 'rgba(31, 29, 43, 0.84)',
  panelLight: 'rgba(58, 54, 76, 0.9)',
  outline: 3,
  radius: 12,
  radiusSmall: 8,
  shadow: 'rgba(0, 0, 0, 0.28)',
  text: '#ffffff',
  muted: '#d8d4e6',
  accent: '#ffd23f',
  danger: '#ff6b6b',
  health: '#5fd25b',
  shield: '#4aa8ff',
  size: { tiny: 11, small: 13, body: 15, title: 22, big: 30 },
  gap: 10,
};
const PANEL_FILL = UI.panel;

function panel(ctx, x, y, w, h, fill = UI.panel, radius = UI.radius) {
  roundRectPath(ctx, x, y + 4, w, h, radius);
  ctx.fillStyle = UI.shadow;
  ctx.fill();
  roundRectPath(ctx, x, y, w, h, radius);
  fillStroke(ctx, fill, UI.outline);
  // A faint top highlight gives panels a little depth.
  ctx.save();
  roundRectPath(ctx, x + 3, y + 3, w - 6, Math.min(h * 0.4, 18), Math.max(2, radius - 3));
  ctx.fillStyle = 'rgba(255, 255, 255, 0.05)';
  ctx.fill();
  ctx.restore();
}

// Body text with a thin dark outline so it stays readable over snow, sand or anything else.
function label(ctx, text, x, y, color = UI.muted, align = 'left', size = UI.size.small) {
  ctx.font = `900 ${size}px ${FONT_BODY}`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = Math.max(2.5, size / 4.5);
  ctx.strokeStyle = 'rgba(31, 29, 43, 0.75)';
  ctx.strokeText(text, x, y);
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
}

function drawHud(ctx, game, width, height) {
  const scale = clamp(Math.min(width / 1280, height / 720), 0.7, 1.25);
  const w = width / scale;
  const h = height / scale;
  const player = game.player;
  // Eased copies of health, shield and the selected slot, so bars slide instead of jumping.
  const dt = game.hudDt || 1 / 60;
  if (!game.hud) game.hud = { health: player.health, shield: player.shield, healthTrail: player.health, shieldTrail: player.shield, slot: 0, lift: [] };
  const hud = game.hud;
  hud.health = approach(hud.health, player.health, dt, 12);
  hud.shield = approach(hud.shield, player.shield, dt, 12);
  hud.healthTrail = player.health >= hud.healthTrail ? hud.health : approach(hud.healthTrail, player.health, dt, 2.5);
  hud.shieldTrail = player.shield >= hud.shieldTrail ? hud.shield : approach(hud.shieldTrail, player.shield, dt, 2.5);
  ctx.save();
  ctx.scale(scale, scale);
  drawVignettes(ctx, game, w, h);
  drawBossHud(ctx, game, w, h);
  if (!game.demo && game.noises) drawNoiseMarkers(ctx, game, w, h);
  drawCounters(ctx, game);
  drawKillFeed(ctx, game);
  if (!player.dropState && game.matchEvents) drawMatchPanel(ctx, game, 16, 262);
  const mapSize = player.dropState === 'bus' ? 280 : 200;
  drawMinimap(ctx, game, w - mapSize - 14, 14, mapSize);
  drawZonePanel(ctx, game, w - 214, mapSize + 22, 200);
  if (!player.dropState || player.dropState === 'glide') drawTeamPanel(ctx, game, w - 214, mapSize + 140);
  drawBanners(ctx, game, w);
  if (player.dropState) {
    drawDropHud(ctx, game, w, h);
  } else if (player.alive) {
    drawVitals(ctx, game, w / 2 - 182, h - 136);
    drawAbilityChip(ctx, game, w / 2 - 192, h - 128);
    drawHotbar(ctx, game, player, w / 2 - 257, h - 88);
    drawConsumables(ctx, player, w - 250, h - 76);
    drawPrompt(ctx, game, w / 2, h - 176);
    drawUseLabel(ctx, player, w / 2, h - 212);
    drawRebootHud(ctx, game, w, h);
  } else {
    drawSpectating(ctx, game, w, h);
  }
  drawSquadOverlay(ctx, game, w, h);
  drawElimBanner(ctx, game, w, h);
  drawToasts(ctx, game, 20, h - 40);
  if (game.showBigMap) drawBigMap(ctx, game, w, h);
  if (game.settings.showFps) label(ctx, `${game.fps} FPS`, w - 16, h - 108, '#ffffff', 'right', 14);
  ctx.restore();
  if (player.isGrounded() && game.state === 'playing' && !game.showBigMap) drawCrosshair(ctx, game);
}

function drawVignettes(ctx, game, w, h) {
  drawMythicFlash(ctx, game, w, h);
  const hurt = game.hurtFlash;
  const p = game.player;
  const outside = p.isGrounded() && !game.zone.isInside(p.x, p.y);
  if (hurt > 0.01) {
    const grad = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, Math.max(w, h) * 0.7);
    grad.addColorStop(0, 'rgba(220, 30, 50, 0)');
    grad.addColorStop(1, `rgba(220, 30, 50, ${Math.min(0.7, hurt)})`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
  }
  if (outside) {
    const pulse = 0.35 + Math.sin(game.time * 5) * 0.1;
    const edge = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.3, w / 2, h / 2, Math.max(w, h) * 0.7);
    edge.addColorStop(0, 'rgba(0, 0, 0, 0)');
    edge.addColorStop(1, withAlpha(game.theme.storm.edge, pulse));
    ctx.fillStyle = edge;
    ctx.fillRect(0, 0, w, h);
  }
}

function pill(ctx, x, y, text, value, color) {
  ctx.font = `22px ${FONT_DISPLAY}`;
  const valueWidth = ctx.measureText(value).width;
  ctx.font = `900 14px ${FONT_BODY}`;
  const width = valueWidth + ctx.measureText(text).width + 40;
  panel(ctx, x, y, width, 40, PANEL_FILL, 20);
  drawOutlinedText(ctx, value, x + 16, y + 21, 22, color);
  label(ctx, text, x + 24 + valueWidth, y + 22, '#d8d4e6', 'left', 14);
  return width;
}

function drawCounters(ctx, game) {
  let width = pill(ctx, 16, 16, 'ALIVE', String(game.aliveCount()), '#ffffff');
  if (isTeamMode(game)) width += 10 + pill(ctx, 26 + width, 16, 'TEAMS', String(teamsAlive(game).size), SQUADS.myTeamColor);
  const width2 = pill(ctx, 26 + width, 16, 'KILLS', String(game.player.kills), '#ffd23f');
  if (!game.demo) drawModifierPill(ctx, game, 36 + width + width2, 16);
}

// Each line reads "killer [weapon icon] victim", or "victim [Storm]" with no killer. Your own
// kills and deaths are highlighted in gold.
function drawKillFeed(ctx, game) {
  let y = 70;
  const size = UI.size.small + 1;
  for (const entry of game.killFeed) {
    const age = game.time - entry.time;
    ctx.globalAlpha = clamp((6 - age) * 2, 0, 1);
    const slide = (1 - smoothstep(age / 0.25)) * 220;
    ctx.font = `900 ${size}px ${FONT_BODY}`;
    const killerW = entry.killer ? ctx.measureText(entry.killer).width : 0;
    const victimW = ctx.measureText(entry.victim || entry.text).width;
    ctx.font = `900 ${UI.size.tiny}px ${FONT_BODY}`;
    const verbW = entry.icon ? 44 : ctx.measureText(entry.verb || '').width + 16;
    const width = 20 + killerW + (entry.killer ? 8 : 0) + verbW + 8 + victimW;
    const x = 16 - slide;
    panel(ctx, x, y, width, 30, entry.mine ? 'rgba(255, 210, 63, 0.94)' : UI.panel, UI.radiusSmall);
    // Mythic pickups get a shimmering rainbow border so nobody misses them.
    if (entry.mythic) {
      roundRectPath(ctx, x, y, width, 30, UI.radiusSmall);
      ctx.strokeStyle = `hsl(${(game.time * 240) % 360}, 95%, 62%)`;
      ctx.lineWidth = 3;
      ctx.stroke();
    }
    const textColor = entry.mine ? INK : UI.text;
    let cx = x + 10;
    if (!entry.victim) {
      label(ctx, entry.text, cx, y + 16, textColor, 'left', size);
    } else {
      if (entry.killer) {
        label(ctx, entry.killer, cx, y + 16, entry.mine ? INK : UI.accent, 'left', size);
        cx += killerW + 8;
      }
      if (entry.icon) {
        drawItemIcon(ctx, entry.icon, cx + verbW / 2, y + 15, 30);
      } else {
        roundRectPath(ctx, cx, y + 7, verbW - 6, 17, 6);
        ctx.fillStyle = entry.mine ? 'rgba(31, 29, 43, 0.2)' : 'rgba(255, 255, 255, 0.12)';
        ctx.fill();
        label(ctx, entry.verb, cx + (verbW - 6) / 2, y + 16, textColor, 'center', UI.size.tiny);
      }
      cx += verbW + 8;
      label(ctx, entry.victim, cx, y + 16, textColor, 'left', size);
    }
    y += 36;
  }
  ctx.globalAlpha = 1;
}

// Shared by the minimap and the big map: the map picture, storm, next circle,
// flight path, supply drops and the player arrow.
function drawMapContents(ctx, game, x, y, size, detailed) {
  const map = game.map;
  const s = size / map.size;
  const zone = game.zone;
  ctx.drawImage(map.minimap, x, y, size, size);
  if (detailed) {
    for (const loc of map.locations) {
      if (loc.highLoot) continue;
      drawOutlinedText(ctx, loc.name, x + loc.x * s, y + loc.y * s, 15, '#ffffff', 'center', FONT_DISPLAY);
    }
  }
  drawHighLootMapMarkers(ctx, game, x, y, size, detailed || (game.player.dropState === 'bus'));
  ctx.beginPath();
  ctx.rect(x, y, size, size);
  ctx.arc(x + zone.current.x * s, y + zone.current.y * s, Math.max(0.5, zone.current.r * s), 0, TAU, true);
  ctx.fillStyle = withAlpha(game.theme.storm.edge, 0.4);
  ctx.fill('evenodd');
  ctx.strokeStyle = game.theme.storm.edge;
  ctx.lineWidth = 2;
  circlePath(ctx, x + zone.current.x * s, y + zone.current.y * s, Math.max(0.5, zone.current.r * s));
  ctx.stroke();
  if (zone.next && zone.state !== 'done') {
    ctx.setLineDash([5, 4]);
    ctx.strokeStyle = '#ffffff';
    circlePath(ctx, x + zone.next.x * s, y + zone.next.y * s, Math.max(1, zone.next.r * s));
    ctx.stroke();
    ctx.setLineDash([]);
  }
  if (typeof drawDevRadar === 'function') drawDevRadar(ctx, game, x, y, size);
  const f = game.flight;
  if (f && !f.done) {
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = detailed ? 4 : 3;
    ctx.setLineDash([8, 6]);
    ctx.beginPath();
    ctx.moveTo(x + f.x0 * s, y + f.y0 * s);
    ctx.lineTo(x + f.x1 * s, y + f.y1 * s);
    ctx.stroke();
    ctx.setLineDash([]);
    circlePath(ctx, x + f.x * s, y + f.y * s, detailed ? 9 : 6);
    fillStroke(ctx, '#ffd23f', 2.5);
  }
  // Recent gunshots flash on the map, so you can tell where fights are happening.
  for (const ping of game.shotPings) {
    const k = 1 - (game.time - ping.time) / 1.2;
    ctx.globalAlpha = Math.max(0, k);
    circlePath(ctx, x + ping.x * s, y + ping.y * s, (detailed ? 7 : 4) + (1 - k) * 4);
    fillStroke(ctx, '#ffb347', 1.5);
  }
  ctx.globalAlpha = 1;
  // Chests show up on the minimap only when they are close, coloured by tier.
  const p0 = game.focus;
  const near = detailed ? 0 : 1600;
  if (near && p0) {
    for (const chest of game.chests) {
      if (chest.opened || chest.supply || chest.ultimate) continue;
      if (Math.abs(chest.x - p0.x) > near || Math.abs(chest.y - p0.y) > near) continue;
      const size = chest.tier === 'epic' ? 6 : chest.tier === 'rare' ? 5 : 4;
      ctx.fillStyle = CHEST_LOOK[chest.tier].mini;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.5;
      ctx.fillRect(x + chest.x * s - size / 2, y + chest.y * s - size / 2, size, size);
      ctx.strokeRect(x + chest.x * s - size / 2, y + chest.y * s - size / 2, size, size);
    }
  }
  for (const drop of game.ultimateDrops) {
    if (drop.landed && drop.chest.opened) continue;
    const pulse = 1 + Math.sin(game.time * 6) * 0.25;
    const r = (detailed ? 12 : 8) * pulse;
    ctx.strokeStyle = tierColor(MYTHIC);
    ctx.lineWidth = 3;
    circlePath(ctx, x + drop.x * s, y + drop.y * s, r);
    ctx.stroke();
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const rr = i % 2 ? r * 0.35 : r * 0.75;
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      ctx.lineTo(x + drop.x * s + Math.cos(a) * rr, y + drop.y * s + Math.sin(a) * rr);
    }
    ctx.closePath();
    fillStroke(ctx, tierColor(MYTHIC), 1.5);
  }
  for (const drop of game.supplyDrops) {
    if (drop.landed && drop.chest.opened) continue;
    const blink = Math.sin(game.time * 6) > 0 ? 1 : 0.5;
    ctx.globalAlpha = blink;
    roundRectPath(ctx, x + drop.x * s - 6, y + drop.y * s - 6, 12, 12, 3);
    fillStroke(ctx, '#ff5a5f', 2.5);
    ctx.globalAlpha = 1;
  }
  drawEventMarkers(ctx, game, x, y, size);
  drawMythicMarks(ctx, game, x, y, size, detailed);
  drawSquadMap(ctx, game, x, y, size, detailed);
  drawBossMap(ctx, game, x, y, size, detailed);
  const p = game.player;
  if (p.alive) {
    ctx.save();
    ctx.translate(x + p.x * s, y + p.y * s);
    ctx.rotate(p.aim);
    const k = detailed ? 1.5 : 1;
    ctx.beginPath();
    ctx.moveTo(9 * k, 0);
    ctx.lineTo(-6 * k, -6 * k);
    ctx.lineTo(-3 * k, 0);
    ctx.lineTo(-6 * k, 6 * k);
    ctx.closePath();
    fillStroke(ctx, p.color === '#ffffff' ? '#ffd23f' : p.color, 2);
    ctx.restore();
  }
}

// High loot locations on the minimap and full map: a gold square for the walls, a badge, and
// the name on the full map and on the flight's big minimap so you can plan where to land.
function drawHighLootMapMarkers(ctx, game, x, y, size, named) {
  const s = size / game.map.size;
  const half = HIGH_LOOT.halfSize;
  for (const loc of game.map.highLoot || []) {
    const cx = x + loc.x * s;
    const cy = y + loc.y * s;
    ctx.strokeStyle = HIGH_LOOT.color;
    ctx.lineWidth = named ? 3 : 2;
    ctx.strokeRect(cx - half * s, cy - half * s, half * 2 * s, half * 2 * s);
    const badge = named ? 26 : 16;
    circlePath(ctx, cx, cy, badge * 0.62);
    fillStroke(ctx, '#2a2433', 2);
    ctx.save();
    ctx.translate(cx, cy);
    drawHighLootIcon(ctx, loc.highLoot.kind, badge * 0.8);
    ctx.restore();
    if (named) drawOutlinedText(ctx, loc.name, cx, cy + badge * 0.62 + 12, size > 300 ? 16 : 12, HIGH_LOOT.color, 'center', FONT_DISPLAY);
  }
}

// Seen from the air (on the flight and while gliding): each high loot location gets a gold
// outline and its name painted big over the ground, fading away as you land.
function drawHighLootGround(ctx, game) {
  const f = game.focus;
  if (game.demo || !f || !f.dropState) return;
  const alpha = f.dropState === 'bus' ? 1 : clamp(f.altitude * 1.4, 0, 1);
  if (alpha <= 0.02) return;
  const half = HIGH_LOOT.halfSize + 30;
  ctx.save();
  ctx.globalAlpha = alpha * (0.75 + Math.sin(game.time * 3) * 0.15);
  for (const loc of game.map.highLoot || []) {
    ctx.setLineDash([60, 40]);
    ctx.lineWidth = 16;
    ctx.strokeStyle = HIGH_LOOT.color;
    roundRectPath(ctx, loc.x - half, loc.y - half, half * 2, half * 2, 40);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.save();
    ctx.translate(loc.x, loc.y - 40);
    circlePath(ctx, 0, 0, 70);
    fillStroke(ctx, '#2a2433', 8);
    drawHighLootIcon(ctx, loc.highLoot.kind, 92);
    ctx.restore();
    drawOutlinedText(ctx, loc.name.toUpperCase(), loc.x, loc.y + 90, 64, HIGH_LOOT.color, 'center', FONT_DISPLAY);
    drawOutlinedText(ctx, 'HIGH LOOT', loc.x, loc.y + 150, 36, '#ffffff', 'center', FONT_DISPLAY);
  }
  ctx.restore();
}

function drawMinimap(ctx, game, x, y, size) {
  panel(ctx, x - 5, y - 5, size + 10, size + 10, INK, UI.radius);
  ctx.save();
  roundRectPath(ctx, x, y, size, size, UI.radiusSmall);
  ctx.clip();
  drawMapContents(ctx, game, x, y, size, false);
  // Soft inner edge so the map sits inside its frame.
  ctx.strokeStyle = 'rgba(31, 29, 43, 0.35)';
  ctx.lineWidth = 6;
  roundRectPath(ctx, x, y, size, size, UI.radiusSmall);
  ctx.stroke();
  ctx.restore();
  // North marker and the map key hint.
  roundRectPath(ctx, x + size / 2 - 10, y - 11, 20, 18, 6);
  fillStroke(ctx, UI.accent, 2.5);
  label(ctx, 'N', x + size / 2, y - 2, INK, 'center', UI.size.tiny);
  roundRectPath(ctx, x + size - 34, y + size - 22, 28, 18, 6);
  fillStroke(ctx, UI.panel, 2);
  label(ctx, 'M', x + size - 20, y + size - 13, UI.text, 'center', UI.size.tiny);
}

function drawBigMap(ctx, game, w, h) {
  ctx.fillStyle = 'rgba(31, 29, 43, 0.6)';
  ctx.fillRect(0, 0, w, h);
  const size = Math.min(w - 80, h - 110);
  const x = (w - size) / 2;
  const y = 60;
  drawOutlinedText(ctx, `${game.theme.name}`, w / 2, 32, 30, '#ffd23f', 'center');
  panel(ctx, x - 6, y - 6, size + 12, size + 12, INK, 14);
  ctx.save();
  roundRectPath(ctx, x, y, size, size, 10);
  ctx.clip();
  drawMapContents(ctx, game, x, y, size, true);
  ctx.restore();
  label(ctx, 'Press M or Esc to close', w / 2, y + size + 26, '#ffffff', 'center', 14);
}

// Phase, what the zone is doing, a big countdown, a progress bar and how many players are left.
function drawZonePanel(ctx, game, x, y, width) {
  const zone = game.zone;
  const closing = zone.state === 'shrinking';
  const phase = ZONE_PHASES[zone.phase];
  panel(ctx, x - 4, y, width + 8, 104, PANEL_FILL, 10);
  label(ctx, `PHASE ${zone.phase + 1} / ${ZONE_PHASES.length}`, x + 8, y + 16, '#ffffff');
  label(ctx, `${zone.dps} DMG/S`, x + width - 6, y + 16, game.theme.storm.edge, 'right');
  label(ctx, zone.label().toUpperCase(), x + 8, y + 36, closing ? game.theme.storm.edge : '#d8d4e6');
  if (zone.state !== 'done') {
    drawOutlinedText(ctx, formatTime(zone.timeLeft()), x + width - 6, y + 40, 24, closing ? '#ffffff' : '#ffd23f', 'right');
    const total = closing ? phase.shrink : phase.wait;
    const k = clamp(1 - zone.timer / total, 0, 1);
    roundRectPath(ctx, x + 8, y + 58, width - 14, 10, 5);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.15)';
    ctx.fill();
    roundRectPath(ctx, x + 8, y + 58, Math.max(10, (width - 14) * k), 10, 5);
    ctx.fillStyle = closing ? game.theme.storm.edge : '#ffd23f';
    ctx.fill();
  }
  const alive = game.aliveCount();
  const fast = zone.speed > 1.05 && zone.state !== 'done';
  // When the storm is sped up the count shortens so both fit on one line.
  label(ctx, fast ? `${alive} LEFT` : `${alive} PLAYERS LEFT`, x + 8, y + 86, alive <= ENDGAME.players ? '#ff8a3d' : '#ffffff');
  if (fast) label(ctx, `STORM x${zone.speed.toFixed(1)}`, x + width - 6, y + 86, '#ff8a8a', 'right');
  let below = y + 110;
  const p = game.player;
  if (p.isGrounded() && !zone.isInsideNext(p.x, p.y)) {
    const target = zone.next || zone.current;
    const distance = Math.max(0, dist(p.x, p.y, target.x, target.y) - target.r);
    panel(ctx, x - 4, below, width + 8, 28, 'rgba(255, 90, 95, 0.9)', 8);
    label(ctx, `${Math.round(distance / 10)}m to the safe zone`, x + width / 2, below + 15, '#ffffff', 'center', 14);
    below += 34;
  }
  drawUltimatePanel(ctx, game, x, below, width);
}

// Countdown to the Ultimate Supply Drop, then how far away it is.
function drawUltimatePanel(ctx, game, x, y, width) {
  const drop = activeUltimateDrop(game);
  if (!drop) return;
  const color = tierColor(MYTHIC);
  panel(ctx, x - 4, y, width + 8, 46, 'rgba(40, 12, 30, 0.92)', 8);
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.5;
  roundRectPath(ctx, x - 1, y + 3, width + 2, 40, 6);
  ctx.stroke();
  label(ctx, 'ULTIMATE DROP', x + 8, y + 15, color);
  const p = game.focus;
  const meters = `${Math.round(dist(p.x, p.y, drop.x, drop.y) / 10)}m away`;
  if (!drop.landed) {
    drawOutlinedText(ctx, formatTime(drop.timer), x + width - 6, y + 22, 20, '#ffffff', 'right');
    label(ctx, meters, x + 8, y + 33, '#d8d4e6', 'left', 12);
  } else {
    label(ctx, 'LANDED', x + width - 6, y + 15, '#ffffff', 'right');
    label(ctx, `${meters}, follow the beam`, x + 8, y + 33, '#d8d4e6', 'left', 12);
  }
}

function drawDropHud(ctx, game, w, h) {
  const p = game.player;
  const bob = Math.sin(game.time * 4) * 3;
  panel(ctx, w / 2 - 210, h - 150, 420, 64, UI.panel, UI.radius);
  drawOutlinedText(ctx, game.theme.name, w / 2, h - 128, UI.size.title + 2, UI.accent, 'center');
  label(ctx, game.theme.label.toUpperCase(), w / 2, h - 104, UI.muted, 'center', UI.size.small);
  if (p.dropState === 'bus') {
    const text = 'Jump out when you like the spot';
    ctx.font = `900 ${UI.size.body}px ${FONT_BODY}`;
    const left = w / 2 - (ctx.measureText(text).width + 88) / 2;
    roundRectPath(ctx, left, h - 72 + bob, 76, 30, UI.radiusSmall);
    fillStroke(ctx, UI.accent, UI.outline);
    label(ctx, 'SPACE', left + 38, h - 56 + bob, INK, 'center', UI.size.body);
    label(ctx, text, left + 88, h - 56, UI.text, 'left', UI.size.body);
    const remaining = Math.max(0, (1 - game.flight.t) * game.flight.duration);
    label(ctx, `Auto-jump in ${Math.ceil(remaining)}s`, w / 2, h - 24, UI.text, 'center', UI.size.small);
  } else {
    drawKeyHint(ctx, w / 2, h - 58, [['W A S D', 'Steer'], ['SHIFT', p.diving ? 'Diving!' : 'Hold to dive']], p.diving);
    drawAltitudeMeter(ctx, game, p, 30, h * 0.22, Math.min(320, h * 0.5));
  }
}

// A row of key caps with captions, centred on cx.
function drawKeyHint(ctx, cx, y, pairs, highlightLast) {
  ctx.font = `900 ${UI.size.small}px ${FONT_BODY}`;
  const parts = pairs.map(([key, text]) => {
    const keyW = ctx.measureText(key).width + 18;
    return { key, text, keyW, w: keyW + 8 + ctx.measureText(text).width };
  });
  const total = parts.reduce((s, part) => s + part.w, 0) + (parts.length - 1) * 24;
  let x = cx - total / 2;
  parts.forEach((part, i) => {
    const hot = highlightLast && i === parts.length - 1;
    roundRectPath(ctx, x, y - 13, part.keyW, 26, UI.radiusSmall);
    fillStroke(ctx, hot ? UI.danger : UI.accent, UI.outline);
    label(ctx, part.key, x + part.keyW / 2, y + 1, INK, 'center', UI.size.small);
    label(ctx, part.text, x + part.keyW + 8, y + 1, hot ? UI.accent : UI.text, 'left', UI.size.small);
    x += part.w + 24;
  });
}

// Vertical altitude gauge: height in metres, the auto-deploy line and fall speed.
function drawAltitudeMeter(ctx, game, p, x, y, height) {
  const width = 76;
  const top = y + 30;
  const trackH = height - 70;
  panel(ctx, x, y, width, height, UI.panel, UI.radius);
  label(ctx, 'ALTITUDE', x + width / 2, y + 16, UI.muted, 'center', UI.size.tiny);
  const trackX = x + 14;
  roundRectPath(ctx, trackX, top, 14, trackH, 7);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
  ctx.fill();
  const alt = clamp(p.altitude, 0, 1);
  const fillH = trackH * alt;
  roundRectPath(ctx, trackX, top + trackH - fillH, 14, Math.max(7, fillH), 7);
  ctx.fillStyle = p.diving ? '#ff8a3d' : UI.shield;
  ctx.fill();
  // Tick marks every 50 m.
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
  ctx.lineWidth = 2;
  for (let m = 0; m <= 300; m += 50) {
    const ty = top + trackH * (1 - m / 300);
    ctx.beginPath();
    ctx.moveTo(trackX + 18, ty);
    ctx.lineTo(trackX + (m % 100 === 0 ? 28 : 24), ty);
    ctx.stroke();
  }
  // The height where the glider opens by itself.
  const deployY = top + trackH * (1 - DROP.deployAltitude);
  ctx.strokeStyle = UI.accent;
  ctx.setLineDash([4, 3]);
  ctx.beginPath();
  ctx.moveTo(trackX - 4, deployY);
  ctx.lineTo(trackX + 30, deployY);
  ctx.stroke();
  ctx.setLineDash([]);
  label(ctx, 'AUTO', trackX + 34, deployY, UI.accent, 'left', 9);
  // Marker.
  const my = top + trackH * (1 - alt);
  ctx.beginPath();
  ctx.moveTo(trackX + 18, my);
  ctx.lineTo(trackX + 28, my - 7);
  ctx.lineTo(trackX + 28, my + 7);
  ctx.closePath();
  fillStroke(ctx, UI.text, 2);
  const metres = Math.round(alt * 300);
  drawOutlinedText(ctx, `${metres}m`, x + width / 2, y + height - 28, 18, UI.text, 'center');
  const speed = Math.round((300 / DROP.glideTime) * (p.diving ? DROP.diveFall : 1));
  label(ctx, `${speed} m/s`, x + width / 2, y + height - 10, p.diving ? '#ff8a3d' : UI.muted, 'center', UI.size.tiny);
}

function drawBanners(ctx, game, w) {
  const b = game.banner;
  if (!b) return;
  const age = game.time - b.time;
  if (age > 3.2) return;
  const alpha = clamp(Math.min(age * 4, (3.2 - age) * 2), 0, 1);
  const pop = age < 0.2 ? 1 + (0.2 - age) * 2 : 1;
  ctx.globalAlpha = alpha;
  drawOutlinedText(ctx, b.text, w / 2, 96, Math.round(40 * pop), b.color, 'center');
  if (b.sub) drawOutlinedText(ctx, b.sub, w / 2, 134, 18, '#ffffff', 'center', FONT_BODY);
  ctx.globalAlpha = 1;
}

function drawElimBanner(ctx, game, w, h) {
  const e = game.elimBanner;
  if (!e) return;
  const age = game.time - e.time;
  if (age > 2.6) return;
  const alpha = clamp(Math.min(age * 6, (2.6 - age) * 2), 0, 1);
  const pop = age < 0.25 ? 1.5 - age * 2 : 1;
  const y = h * 0.3;
  ctx.globalAlpha = alpha;
  ctx.save();
  ctx.translate(w / 2, y);
  ctx.scale(pop, pop);
  ctx.font = `30px ${FONT_DISPLAY}`;
  const text = `You eliminated ${e.name}`;
  const width = ctx.measureText(text).width + 60;
  panel(ctx, -width / 2, -30, width, 60, 'rgba(255, 90, 95, 0.95)', 16);
  drawOutlinedText(ctx, text, 0, 1, 30, '#ffffff', 'center');
  ctx.restore();
  label(ctx, `${e.left} players left`, w / 2, y + 50, '#ffffff', 'center', 16);
  ctx.globalAlpha = 1;
}

function drawVitals(ctx, game, x, y) {
  const width = 364;
  const hud = game.hud;
  const player = game.player;
  panel(ctx, x, y, width, 42, UI.panel, UI.radiusSmall + 2);
  bar(ctx, x + 8, y + 7, width - 16, 11, hud.shield / maxShieldOf(player), hud.shieldTrail / maxShieldOf(player), UI.shield, String(Math.ceil(player.shield)));
  const low = player.health < 30 ? 0.5 + Math.sin(game.time * 8) * 0.5 : 0;
  bar(ctx, x + 8, y + 22, width - 16, 13, hud.health / maxHealthOf(player), hud.healthTrail / maxHealthOf(player), low > 0.5 ? '#ff6b6b' : UI.health, String(Math.ceil(player.health)));
}

// What your character's ability is doing right now, in a chip left of the health bars.
function abilityStatus(player) {
  if (player.commandBoost) return { text: player.character === 'commander' ? 'Commanding' : 'Commander boost', color: CHARACTERS.commander.color };
  if (player.ghostFade >= 1) return { text: 'Faded', color: CHARACTERS.ghost.color };
  if (player.regenerating) return { text: 'Regenerating', color: CHARACTERS.survivor.color };
  if (player.stormGrace > 0) return { text: `Storm grace ${player.stormGrace}s`, color: CHARACTERS.jumper.color };
  return null;
}

function drawAbilityChip(ctx, game, right, y) {
  const status = abilityStatus(game.player);
  if (!status) return;
  ctx.font = `900 ${UI.size.small}px ${FONT_BODY}`;
  const w = ctx.measureText(status.text).width + 26;
  panel(ctx, right - w, y, w, 26, UI.panel, 13);
  ctx.fillStyle = status.color;
  circlePath(ctx, right - w + 12, y + 13, 4.5);
  ctx.fill();
  label(ctx, status.text, right - w + 21, y + 13, '#ffffff', 'left', UI.size.small);
}

// A rounded bar that eases to its value; recent damage shows as a pale chunk that drains away.
function bar(ctx, x, y, w, h, k, trail, color, text) {
  const r = h / 2;
  roundRectPath(ctx, x, y, w, h, r);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
  ctx.fill();
  ctx.save();
  roundRectPath(ctx, x, y, w, h, r);
  ctx.clip();
  if (trail > k) {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.75)';
    ctx.fillRect(x, y, w * clamp(trail, 0, 1), h);
  }
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w * clamp(k, 0, 1), h);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.3)';
  ctx.fillRect(x, y, w * clamp(k, 0, 1), h * 0.38);
  ctx.restore();
  label(ctx, text, x + w - 6, y + h / 2 + 1, UI.text, 'right', h);
}

// Melee (Q), the five gun slots and the throwable (G), left to right. The selection frame
// slides between slots and the selected slot rises smoothly.
function drawHotbar(ctx, game, player, x, y) {
  const inv = player.inventory;
  const held = inv.held();
  // In Duos and Squads Q pings, so the melee weapon is on V.
  const slots = [{ key: isTeamMode(game) ? 'V' : 'Q', item: inv.melee }];
  inv.weapons.forEach((item, i) => slots.push({ key: String(i + 1), item }));
  slots.push({ key: 'G', item: inv.throwable });
  const size = 64;
  const gap = 11;
  const popAge = performance.now() / 1000 - player.slotChangeTime;
  const hud = game.hud;
  const dt = game.hudDt || 1 / 60;
  const activeIndex = Math.max(0, slots.findIndex(s => s.item && s.item === held));
  hud.slot = approach(hud.slot, activeIndex, dt, 18);
  // The sliding selection glow behind the slots.
  const selX = x + hud.slot * (size + gap);
  roundRectPath(ctx, selX - 5, y - 13, size + 10, size + 10, UI.radius + 2);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
  ctx.fill();
  slots.forEach((slot, i) => {
    const item = slot.item;
    const active = item && item === held;
    hud.lift[i] = approach(hud.lift[i] || 0, active ? 1 : 0, dt, 16);
    const pop = active && popAge < 0.25 ? 1 + Math.sin((popAge / 0.25) * Math.PI) * 0.12 : 1;
    const sx = x + i * (size + gap);
    const sy = y - hud.lift[i] * 8;
    const tiered = item && (item.kind === 'weapon' || item.kind === 'throwable');
    const border = tiered ? RARITIES[item.tier].color : item ? '#d8d4e6' : '#5a5668';
    ctx.save();
    ctx.translate(sx + size / 2, sy + size / 2);
    ctx.scale(pop, pop);
    ctx.translate(-size / 2, -size / 2);
    roundRectPath(ctx, 0, 4, size, size, UI.radius);
    ctx.fillStyle = UI.shadow;
    ctx.fill();
    roundRectPath(ctx, 0, 0, size, size, UI.radius);
    ctx.fillStyle = item ? shade(border, -0.55) : UI.panel;
    ctx.fill();
    ctx.lineWidth = active ? 5 : UI.outline;
    ctx.strokeStyle = active ? '#ffffff' : tiered ? tierColor(item.tier) : border;
    ctx.stroke();
    if (item) {
      ctx.fillStyle = withAlpha(border, 0.35);
      ctx.fillRect(4, size - 16, size - 8, 12);
      drawItemIcon(ctx, item, size / 2, size / 2 - 6, 50);
      let text;
      let color = '#ffffff';
      if (item.kind === 'weapon') {
        text = `${item.ammoInMag} / ${inv.spareAmmo(item)}`;
        if (item.ammoInMag === 0) color = '#ff8a8a';
      } else if (item.kind === 'throwable') {
        text = `x${item.amount}`;
      } else {
        text = MELEE[item.meleeId].name;
      }
      label(ctx, text, size / 2, size - 10, color, 'center', item.kind === 'melee' ? 10 : 12);
    }
    drawOutlinedText(ctx, slot.key, 8, 10, 14, slot.key === 'G' || slot.key === 'Q' || slot.key === 'V' ? '#ffd23f' : '#ffffff');
    ctx.restore();
  });
}

function drawConsumables(ctx, player, x, y) {
  const inv = player.inventory;
  const best = inv.bestHeal(player.health, player.shield, player);
  const size = 52;
  const gap = 8;
  CONSUMABLE_ORDER.forEach((id, i) => {
    const sx = x + i * (size + gap);
    const count = inv.consumables[id];
    const highlighted = id === best;
    roundRectPath(ctx, sx, y, size, size, UI.radius);
    ctx.fillStyle = UI.panel;
    ctx.fill();
    ctx.lineWidth = highlighted ? 4 : UI.outline;
    ctx.strokeStyle = highlighted ? '#ffd23f' : INK;
    ctx.stroke();
    ctx.globalAlpha = count ? 1 : 0.3;
    drawItemIcon(ctx, { kind: 'consumable', id }, sx + size / 2, y + size / 2 - 2, 34);
    ctx.globalAlpha = 1;
    drawOutlinedText(ctx, String(count), sx + size - 8, y + size - 10, 15, '#ffffff', 'right');
    // The Self Revive Kit sits just above the heals while you carry one.
    if (i === CONSUMABLE_ORDER.length - 1 && inv.selfRevives > 0) {
      const ky = y - size - 10;
      roundRectPath(ctx, sx, ky, size, size, UI.radius);
      ctx.fillStyle = shade(tierColor(SELF_REVIVE.tier), -0.55);
      ctx.fill();
      ctx.lineWidth = UI.outline;
      ctx.strokeStyle = tierColor(SELF_REVIVE.tier);
      ctx.stroke();
      drawItemIcon(ctx, createSelfReviveItem(), sx + size / 2, ky + size / 2, 36);
    }
    if (highlighted) {
      roundRectPath(ctx, sx + size / 2 - 11, y - 14, 22, 22, 6);
      fillStroke(ctx, '#ffd23f', 3);
      drawOutlinedText(ctx, 'F', sx + size / 2, y - 3, 14, INK, 'center');
    }
  });
}

function keyCap(ctx, x, y, key) {
  roundRectPath(ctx, x, y, 30, 30, 7);
  fillStroke(ctx, '#ffd23f', 3);
  ctx.font = `20px ${FONT_DISPLAY}`;
  ctx.fillStyle = INK;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(key, x + 15, y + 16);
}

function drawPrompt(ctx, game, cx, y) {
  const found = game.interactable;
  if (!found || game.state !== 'playing') return;
  const target = found.target;
  let text;
  let color = '#ffd23f';
  if (found.type === 'chest') {
    text = chestLabel(game, target);
    if (target.ultimate) color = tierColor(MYTHIC);
    else if (!target.supply) color = CHEST_LOOK[target.tier].glow;
  } else if (found.type === 'door') {
    text = target.open ? 'Close door' : 'Open door';
    color = '#e8c39a';
  } else if (found.type === 'lootbox') {
    text = `Loot ${target.owner}`;
    const best = lootBoxBestTier(target);
    color = best >= 0 ? RARITIES[best].color : '#ffffff';
  } else {
    text = `Pick up ${itemName(target.item)}`;
    color = itemColor(target.item);
  }
  ctx.font = `800 17px ${FONT_BODY}`;
  const width = ctx.measureText(text).width + 62;
  panel(ctx, cx - width / 2, y, width, 40, PANEL_FILL, 10);
  keyCap(ctx, cx - width / 2 + 6, y + 5, 'E');
  ctx.fillStyle = color;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, cx - width / 2 + 46, y + 21);
}

function drawUseLabel(ctx, player, cx, y) {
  if (player.opening) {
    const left = Math.max(0, openTimeOf(player) - player.opening.time);
    drawOutlinedText(ctx, `Opening Ultimate Drop  ${left.toFixed(1)}s`, cx, y, 20, tierColor(MYTHIC), 'center', FONT_BODY);
    return;
  }
  if (!player.healing) return;
  const info = CONSUMABLES[player.healing.id];
  const left = Math.max(0, player.healing.total - player.healing.time);
  drawOutlinedText(ctx, `Using ${info.name}  ${left.toFixed(1)}s`, cx, y, 20, '#ffffff', 'center', FONT_BODY);
}

// Pickup popups slide in with the item's icon, then fade away.
function drawToasts(ctx, game, x, y) {
  let row = 0;
  for (let i = game.toasts.length - 1; i >= 0; i--) {
    const t = game.toasts[i];
    const age = game.time - t.time;
    const slide = Math.max(0, 0.18 - age) / 0.18;
    const pop = age < 0.25 ? 1 + Math.sin((age / 0.25) * Math.PI) * 0.08 : 1;
    ctx.globalAlpha = clamp((2.6 - age) * 2, 0, 1);
    ctx.font = `800 16px ${FONT_BODY}`;
    const width = ctx.measureText(t.text).width + (t.item ? 64 : 24);
    const ty = y - row * 46;
    ctx.save();
    ctx.translate(x - slide * 260, ty);
    ctx.scale(pop, pop);
    panel(ctx, 0, -18, width, 38, PANEL_FILL, 10);
    ctx.fillStyle = t.color;
    ctx.fillRect(3, -14, 5, 30);
    if (t.item) drawItemIcon(ctx, t.item, 30, 1, 30);
    label(ctx, t.text, t.item ? 52 : 14, 1, t.color, 'left', 16);
    ctx.restore();
    row++;
  }
  ctx.globalAlpha = 1;
}

function drawSpectating(ctx, game, w, h) {
  const p = game.player;
  const y = h - 190;
  panel(ctx, w / 2 - 240, y, 480, 104, PANEL_FILL, 14);
  drawOutlinedText(ctx, `Eliminated  -  #${p.placement} of ${game.characters.length}`, w / 2, y + 24, 24, '#ff6b6b', 'center');
  const focus = game.focus;
  if (focus && focus !== p && focus.alive) {
    const kills = `${focus.kills} kill${focus.kills === 1 ? '' : 's'}`;
    drawOutlinedText(ctx, `Spectating ${focus.name}`, w / 2, y + 54, 22, '#ffffff', 'center');
    label(ctx, kills.toUpperCase(), w / 2, y + 76, '#ffd23f', 'center', 14);
  } else {
    label(ctx, 'The storm got you', w / 2, y + 60, '#ffffff', 'center', 16);
  }
  // Duos and Squads: whether a teammate can still bring you back.
  const reboot = rebootSpectateLine(game);
  if (reboot) drawOutlinedText(ctx, reboot.text, w / 2, y - 18, 18, reboot.color, 'center', FONT_BODY);
  const hintAlpha = game.spectateHint ? 1 : 0.6;
  ctx.globalAlpha = hintAlpha;
  label(ctx, 'LEFT / RIGHT or CLICK to switch player', w / 2, y + 94, '#d8d4e6', 'center', 11);
  ctx.globalAlpha = 1;
}

// Shows weapon spread, turns grey and spins while reloading, and flashes on hits.
function drawCrosshair(ctx, game) {
  const x = Input.mouseX;
  const y = Input.mouseY;
  const p = game.player;
  const item = p.inventory.current();
  const stats = item ? getWeaponStats(item.weaponId, item.tier) : null;
  const moving = Math.hypot(p.vx, p.vy) > 40 ? 1.35 : 1;
  const spread = stats ? stats.spread * moving : 0.02;
  const reloading = p.isReloading();
  let gap = 6 + spread * 70 + p.recoil * 6;
  if (stats && stats.drawTime) gap = 6 + (1 - p.charge) * 16;
  if (!item) gap = 10 + (p.swingTime > 0 ? 8 : 0);
  const spin = reloading ? game.time * 6 : 0;
  ctx.lineCap = 'round';
  for (const [color, width] of [[INK, 6], [reloading ? '#b7bcc6' : '#ffffff', 2.5]]) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    for (let i = 0; i < 4; i++) {
      const a = spin + (i * Math.PI) / 2;
      ctx.moveTo(x + Math.cos(a) * gap, y + Math.sin(a) * gap);
      ctx.lineTo(x + Math.cos(a) * (gap + 9), y + Math.sin(a) * (gap + 9));
    }
    ctx.stroke();
  }
  ctx.fillStyle = '#ffffff';
  circlePath(ctx, x, y, 2);
  ctx.fill();
  // Reload progress, bow draw and minigun spin-up all show as a ring around the crosshair.
  let ring = 0;
  let ringColor = '#ffd23f';
  if (p.opening) {
    ring = p.opening.time / openTimeOf(p);
    ringColor = tierColor(MYTHIC);
  } else if (reloading) ring = p.reloadProgress();
  else if (p.charging) {
    ring = p.charge;
    ringColor = p.charge >= 1 ? '#5fd25b' : '#ffffff';
  } else if (stats && stats.spinUp && p.spin > 0 && p.spin < 1) {
    ring = p.spin;
    ringColor = '#ff8a3d';
  }
  if (ring > 0) {
    ctx.strokeStyle = INK;
    ctx.lineWidth = 7;
    circlePath(ctx, x, y, 28);
    ctx.stroke();
    ctx.strokeStyle = ringColor;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(x, y, 28, -Math.PI / 2, -Math.PI / 2 + ring * TAU);
    ctx.stroke();
  }
  const hitAge = game.time - game.hitMarker.time;
  if (hitAge < 0.2) {
    ctx.strokeStyle = game.hitMarker.kill ? '#ff4d4d' : '#ffffff';
    ctx.lineWidth = 3.5;
    const s = 8 + hitAge * 30;
    ctx.beginPath();
    for (const [dx, dy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
      ctx.moveTo(x + dx * s, y + dy * s);
      ctx.lineTo(x + dx * (s + 7), y + dy * (s + 7));
    }
    ctx.stroke();
  }
  ctx.lineCap = 'butt';
}

// ---- Screen-space lighting ----

function drawColorGrade(ctx, themeId, w, h) {
  const grade = MAP_LIGHTING[themeId];
  if (!grade) return;
  ctx.globalCompositeOperation = grade.mode;
  ctx.globalAlpha = grade.alpha;
  ctx.fillStyle = grade.color;
  ctx.fillRect(0, 0, w, h);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
}

// A soft dark edge around the screen, cached until the window changes size.
let vignetteCache = null;

function drawVignette(ctx, w, h) {
  if (!vignetteCache || vignetteCache.w !== w || vignetteCache.h !== h) {
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w / 2));
    c.height = Math.max(1, Math.round(h / 2));
    const g = c.getContext('2d');
    const cx = c.width / 2;
    const cy = c.height / 2;
    const grad = g.createRadialGradient(cx, cy, Math.min(cx, cy) * 0.55, cx, cy, Math.hypot(cx, cy));
    grad.addColorStop(0, 'rgba(20, 14, 30, 0)');
    grad.addColorStop(1, 'rgba(20, 14, 30, 0.38)');
    g.fillStyle = grad;
    g.fillRect(0, 0, c.width, c.height);
    vignetteCache = { w, h, canvas: c };
  }
  ctx.drawImage(vignetteCache.canvas, 0, 0, w, h);
}

// Streaks rushing out from the middle of the screen while diving.
const SPEED_LINES = Array.from({ length: 34 }, (_, i) => ({ angle: (i / 34) * TAU + Math.random() * 0.15, speed: 0.8 + Math.random() * 0.8, offset: Math.random() }));

function drawSpeedLines(ctx, w, h, time) {
  const cx = w / 2;
  const cy = h / 2;
  const reach = Math.hypot(cx, cy);
  ctx.lineCap = 'round';
  for (const line of SPEED_LINES) {
    const k = (time * line.speed + line.offset) % 1;
    const r0 = reach * (0.3 + k * 0.7);
    const len = 70 + k * 160;
    const x0 = cx + Math.cos(line.angle) * r0;
    const y0 = cy + Math.sin(line.angle) * r0;
    const x1 = cx + Math.cos(line.angle) * (r0 + len);
    const y1 = cy + Math.sin(line.angle) * (r0 + len);
    ctx.globalAlpha = Math.sin(k * Math.PI) * 0.9;
    // A dark edge under each white streak keeps it visible on snow and sand.
    ctx.strokeStyle = 'rgba(31, 29, 43, 0.35)';
    ctx.lineWidth = 5 + k * 4;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.5 + k * 2.5;
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  ctx.lineCap = 'butt';
}
