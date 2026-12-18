// Character models: everything that draws a player or a bot, in the game, the lobby and the Locker.
// Same thick ink outline cartoon style as the rest of the game: a round shaded body, eyes that
// follow the aim and blink, two hands that hold each weapon properly, cosmetics layered in order,
// and the animations (walk bob and squash, lean, recoil, reload, hurt flinch, healing, elimination).

const CHARACTER_MODEL = {
  outline: 4,
  // A soft ground shadow and a pale rim keep characters readable on every map, light or dark.
  shadow: 'rgba(0, 0, 0, 0.28)',
  rim: 'rgba(255, 255, 255, 0.32)',
  hand: 6.5,
  // Seconds between blinks (each character gets its own rhythm in this range).
  blink: [2.6, 5.4],
  flinchTime: 0.25,
  // How far back on the head hats sit (in body radii) and how big they are.
  hatBack: 0.45,
  hatScale: 0.8,
};

// Guns held in one hand; the free hand swings at the side.
const ONE_HANDED = new Set(['pistol', 'revolver']);

// ---- The whole character ----

// A number, or a fallback when it's missing or broken. One NaN in a canvas transform silently
// hides everything drawn after it, so the drawing never trusts a value it didn't make itself.
function finiteOr(v, fallback) {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

// Fills in anything the drawing needs that a character might be missing (for example one that
// arrived from the server, which doesn't send knockback or the walk cycle).
function characterDrawDefaults(ch) {
  ch.kbx = finiteOr(ch.kbx, 0);
  ch.kby = finiteOr(ch.kby, 0);
  ch.vx = finiteOr(ch.vx, 0);
  ch.vy = finiteOr(ch.vy, 0);
  ch.lean = finiteOr(ch.lean, 0);
  ch.walkPhase = finiteOr(ch.walkPhase, 0);
  ch.squash = finiteOr(ch.squash, 0);
  ch.recoil = finiteOr(ch.recoil, 0);
  ch.swingTime = finiteOr(ch.swingTime, 0);
  ch.lastHurt = finiteOr(ch.lastHurt, -9);
  ch.aim = finiteOr(ch.aim, 0);
  ch.radius = finiteOr(ch.radius, 22);
  ch.spinAngle = finiteOr(ch.spinAngle, 0);
  ch.charge = finiteOr(ch.charge, 0);
  if (!ch.color) ch.color = '#ffd23f';
  if (!ch.inventory) ch.inventory = new Inventory();
}

// Draws a character, and if anything in the drawing still goes wrong, puts the canvas back the
// way it was and draws a plain body instead, so one bad character never breaks the frame.
function drawCharacterSafely(ctx, ch, time) {
  let depth = 0;
  const save = ctx.save;
  const restore = ctx.restore;
  ctx.save = function () {
    depth++;
    save.call(this);
  };
  ctx.restore = function () {
    depth--;
    restore.call(this);
  };
  try {
    characterDrawDefaults(ch);
    drawCharacterModel(ctx, ch, time);
  } catch (err) {
    while (depth > 0) ctx.restore();
    if (!drawCharacterSafely.warned) {
      drawCharacterSafely.warned = true;
      console.warn('Character drawing fell back to a plain body:', err);
    }
    try {
      save.call(ctx);
      ctx.translate(finiteOr(ch.x, 0), finiteOr(ch.y, 0));
      drawCharacterBody(ctx, 22, ch.color || '#ffd23f', null, time);
      restore.call(ctx);
    } catch (e) {
      // Nothing more to try.
    }
  } finally {
    delete ctx.save;
    delete ctx.restore;
  }
}

function drawCharacterModel(ctx, ch, time) {
  const item = ch.currentWeapon();
  const r = ch.radius;
  const moving = Math.hypot(ch.vx, ch.vy) > 30;
  if (ch.blinkSeed === undefined) ch.blinkSeed = Math.random();
  // Walking: a bob up at mid-stride and a small squash each time a foot lands.
  const stride = moving ? Math.abs(Math.sin(ch.walkPhase)) : 0;
  const bob = moving ? stride * 4 : Math.sin(time * 2 + ch.blinkSeed * 9) * 1;
  const plant = moving ? (1 - stride) * 0.07 : 0;
  // Getting hit: a quick shrink and a shove away from the shot.
  const hurtAge = time - ch.lastHurt;
  const flinch = hurtAge < CHARACTER_MODEL.flinchTime ? 1 - hurtAge / CHARACTER_MODEL.flinchTime : 0;
  const kb = Math.hypot(ch.kbx, ch.kby) || 1;
  const shoveX = flinch * 4 * (ch.kbx / kb);
  const shoveY = flinch * 4 * (ch.kby / kb);
  const landing = Math.sin(ch.squash * 12) * ch.squash * 0.18;
  const firing = ch.recoil * 0.05;
  const sq = landing + plant + firing;
  const shrink = 1 - flinch * 0.08;
  // Shrink Ray: the whole character (shadow and all) scales down around their feet.
  const mini = shrinkScale(ch, time);
  ctx.save();
  if (mini !== 1) {
    ctx.translate(ch.x, ch.y + r * 0.75);
    ctx.scale(mini, mini);
    ctx.translate(-ch.x, -ch.y - r * 0.75);
  }

  // Shadow and rim first, so the outline stands out on any ground.
  const shadowK = 1 - bob * 0.025;
  ctx.fillStyle = CHARACTER_MODEL.shadow;
  ctx.beginPath();
  ctx.ellipse(ch.x + 3, ch.y + r * 0.75, r * 0.98 * shadowK, r * 0.46 * shadowK, 0, 0, TAU);
  ctx.fill();
  drawCharacterFeet(ctx, ch, moving);

  const motion = emoteMotion(ch, time);
  const cos = ch.cosmetics;
  ctx.save();
  ctx.translate(ch.x + shoveX + (motion && motion.dx ? motion.dx : 0), ch.y + shoveY - bob - (motion ? motion.dy : 0));
  if (motion && motion.rot) ctx.rotate(motion.rot);
  else ctx.rotate(ch.lean);
  ctx.scale((1 + sq) * shrink, (1 - sq) * shrink);

  circlePath(ctx, 0, 0, r + 3.5);
  ctx.fillStyle = CHARACTER_MODEL.rim;
  ctx.fill();

  // Back layer: backpacks (the Looter's brown pack, or a cosmetic one).
  const backpack = cos && cos.backpack && BACKPACK_DRAW[cos.backpack] ? cos.backpack : null;
  if (ch.botType === 'looter' && !backpack) drawLooterPack(ctx, ch);
  if (backpack) {
    ctx.save();
    ctx.rotate(ch.aim + Math.PI);
    BACKPACK_DRAW[backpack](ctx, r, time, moving);
    ctx.restore();
  }

  // Knocked down: lying on their side, no weapon.
  if (ch.downed) {
    ctx.rotate(1.25);
    ctx.scale(1.08, 0.82);
  }
  // Held item under the body, so the grip tucks in; the healing pose draws over it instead.
  const busy = ch.healing || ch.opening || ch.downed;
  if (!busy) drawHeldWeapon(ctx, ch, item, time, moving);

  drawCharacterBody(ctx, r, ch.color, ch.pattern, time);
  drawCharacterFace(ctx, ch, time, flinch);
  if (motion && ch.emote.id === 'cool') drawCoolShades(ctx, ch);

  // Head layer: the Rusher's headband sits under any hat; Campers always wear their leaf hat.
  // Hats sit toward the back of the head and a little smaller, so the eyes always show.
  if (ch.botType === 'rusher') drawRusherHeadband(ctx, ch);
  const hat = ch.botType === 'camper' ? 'leaf' : cos && cos.hat && HAT_DRAW[cos.hat] ? cos.hat : null;
  if (hat) {
    ctx.save();
    ctx.translate(-Math.cos(ch.aim) * r * CHARACTER_MODEL.hatBack, -Math.sin(ch.aim) * r * CHARACTER_MODEL.hatBack);
    ctx.scale(CHARACTER_MODEL.hatScale, CHARACTER_MODEL.hatScale);
    if (hat === 'leaf') drawCamperLeafHat(ctx, ch);
    else HAT_DRAW[hat](ctx, r, ch.aim, time);
    ctx.restore();
  }

  if (busy && !ch.downed) drawUsePose(ctx, ch, time);
  if (ch.aimingThrow && ch.inventory.throwable) drawThrowPose(ctx, ch);
  if (ch.isPlayer && !motion) drawPlayerMarker(ctx, r);
  if (motion) drawEmoteBubble(ctx, ch, motion, time);

  const slowed = ch.slowUntil > time;
  if (slowed || ch.poison) {
    circlePath(ctx, 0, 0, r);
    ctx.fillStyle = slowed ? 'rgba(191, 230, 255, 0.45)' : 'rgba(143, 207, 74, 0.35)';
    ctx.fill();
  }
  // Hit flash: bright white that fades over a few frames.
  if (hurtAge < 0.16) {
    circlePath(ctx, 0, 0, r);
    ctx.fillStyle = `rgba(255, 255, 255, ${0.75 * (1 - hurtAge / 0.16)})`;
    ctx.fill();
  }
  if (time < (ch.frozenUntil || 0)) drawFrozenOverlay(ctx, r, time, ch.frozenUntil - time);
  ctx.restore();
  ctx.restore();
  if (ch.healing) drawUseRing(ctx, ch);
  if (ch.isPlayer && ch.isReloading()) drawReloadBar(ctx, ch);
}

// ---- Body ----

// A round body lit from the top left: a darker base with the outline, the lit colour on top,
// the skin pattern, then a soft highlight and a glint.
function drawCharacterBody(ctx, r, color, pattern, time) {
  circlePath(ctx, 0, 0, r);
  fillStroke(ctx, shade(color, -0.22), CHARACTER_MODEL.outline);
  ctx.fillStyle = color;
  circlePath(ctx, -r * 0.07, -r * 0.09, r * 0.86);
  ctx.fill();
  if (pattern) drawSkinPattern(ctx, r, pattern, time);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.4)';
  ctx.beginPath();
  ctx.ellipse(-r * 0.36, -r * 0.42, r * 0.34, r * 0.2, -0.6, 0, TAU);
  ctx.fill();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
  circlePath(ctx, -r * 0.55, -r * 0.22, r * 0.07);
  ctx.fill();
}

function drawSkinPattern(ctx, r, pattern, time) {
  ctx.save();
  circlePath(ctx, 0, 0, r - 2);
  ctx.clip();
  if (pattern === 'stripes') {
    ctx.strokeStyle = '#e0313f';
    ctx.lineWidth = r * 0.27;
    ctx.beginPath();
    for (let i = -3; i <= 3; i++) {
      ctx.moveTo(i * r * 0.6 - r, r);
      ctx.lineTo(i * r * 0.6 + r, -r);
    }
    ctx.stroke();
  } else if (pattern === 'sparkle') {
    ctx.fillStyle = '#ffffff';
    for (let i = 0; i < 4; i++) {
      const a = i * 1.7 + time * 0.8;
      const s = (2 + Math.abs(Math.sin(time * 3 + i)) * 3) * r / 22;
      const x = Math.cos(a) * r * 0.55;
      const y = Math.sin(a * 1.3) * r * 0.55;
      ctx.fillRect(x - s, y - 1, s * 2, 2);
      ctx.fillRect(x - 1, y - s, 2, s * 2);
    }
  }
  ctx.restore();
}

// ---- Face ----

// Eyes that look where you aim and blink now and then, with brows and a mouth that change with
// the moment: squeezed shut when hit, worried when low, angry on Rushers, focused on Campers.
function drawCharacterFace(ctx, ch, time, flinch) {
  const r = ch.radius;
  const [lo, hi] = CHARACTER_MODEL.blink;
  const period = lo + ch.blinkSeed * (hi - lo);
  const blink = (time + ch.blinkSeed * 7) % period < 0.13;
  const hurt = flinch > 0.3;
  const low = ch.health < 35 && ch.alive;
  ctx.save();
  ctx.rotate(ch.aim);
  ctx.strokeStyle = INK;
  ctx.lineCap = 'round';
  const ex = r * 0.3;
  for (const s of [-1, 1]) {
    const ey = r * 0.32 * s;
    if (hurt) {
      // > <
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(ex - 4, ey - 4 * s);
      ctx.lineTo(ex + 3, ey);
      ctx.lineTo(ex - 4, ey + 4 * s);
      ctx.stroke();
      continue;
    }
    if (blink) {
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(ex, ey - 4.5);
      ctx.lineTo(ex, ey + 4.5);
      ctx.stroke();
      continue;
    }
    circlePath(ctx, ex, ey, 5.5);
    fillStroke(ctx, '#ffffff', 2);
    ctx.fillStyle = INK;
    circlePath(ctx, ex + 2.2, ey, 2.8);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    circlePath(ctx, ex + 3, ey - 1, 0.9);
    ctx.fill();
    // Campers squint down their sights: a heavy upper lid.
    if (ch.botType === 'camper') {
      ctx.fillStyle = shade(ch.color, -0.1);
      ctx.beginPath();
      ctx.arc(ex, ey, 5.5, Math.PI / 2, Math.PI * 1.5);
      ctx.closePath();
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(ex, ey - 5.5);
      ctx.lineTo(ex, ey + 5.5);
      ctx.stroke();
    }
  }
  // Brows sit behind the eyes (top-down, "above" is toward the back of the head).
  if (!hurt && (ch.botType === 'rusher' || low)) {
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    for (const s of [-1, 1]) {
      const ey = r * 0.32 * s;
      const angry = ch.botType === 'rusher' && !low;
      ctx.moveTo(ex - (angry ? 5 : 10), ey - 4.5 * s);
      ctx.lineTo(ex - (angry ? 10 : 6), ey + 4.5 * s);
    }
    ctx.stroke();
  }
  // Mouth: a small smile, a grin on Rushers, an "o" when hit.
  const mx = r * 0.66;
  ctx.lineWidth = 2.5;
  if (hurt) {
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.ellipse(mx, 0, 2.5, 3.5, 0, 0, TAU);
    ctx.fill();
  } else {
    ctx.beginPath();
    if (ch.botType === 'rusher') {
      ctx.moveTo(mx, -5);
      ctx.lineTo(mx + 1.5, 0);
      ctx.lineTo(mx, 5);
    } else {
      ctx.arc(mx - 4, 0, 5, low ? Math.PI * 0.7 : -0.8, low ? Math.PI * 1.3 : 0.8);
    }
    ctx.stroke();
  }
  // A sweat drop when low on health.
  if (low && !hurt) {
    ctx.fillStyle = '#7cc4ff';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(-r * 0.1, -r * 0.78);
    ctx.quadraticCurveTo(-r * 0.32, -r * 0.6, -r * 0.1, -r * 0.5);
    ctx.quadraticCurveTo(r * 0.06, -r * 0.62, -r * 0.1, -r * 0.78);
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}

// ---- Feet ----

// Two little feet that step in turn along the direction of travel and rest side by side.
function drawCharacterFeet(ctx, ch, moving) {
  const r = ch.radius;
  const dir = moving ? Math.atan2(ch.vy, ch.vx) : ch.aim;
  const c = Math.cos(dir);
  const s = Math.sin(dir);
  const stride = moving ? Math.sin(ch.walkPhase) * 8 : 0;
  const color = shade(ch.color, -0.3);
  for (const side of [-1, 1]) {
    const along = stride * side;
    const across = r * 0.5 * side;
    const fx = ch.x + c * along - s * across;
    const fy = ch.y + r * 0.8 + s * along * 0.55 + c * across * 0.3;
    const lift = moving ? Math.max(0, Math.cos(ch.walkPhase) * side) * 3 : 0;
    ctx.beginPath();
    ctx.ellipse(fx, fy - lift, 7.5, 5.5, dir, 0, TAU);
    fillStroke(ctx, color, 2.5);
  }
}

// ---- Hands and held weapons ----

function drawHand(ctx, ch, x, y, size = CHARACTER_MODEL.hand) {
  circlePath(ctx, x, y, size);
  fillStroke(ctx, ch.color, 3);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.35)';
  circlePath(ctx, x - size * 0.3, y - size * 0.3, size * 0.35);
  ctx.fill();
}

// Melee weapons rest raised to one side and sweep across during a swing.
function meleeSwingAngle(ch, flip) {
  if (ch.swingTime <= 0) return -1.05 * flip;
  const p = 1 - ch.swingTime / MELEE_STATS.swingTime;
  const ease = 1 - (1 - p) * (1 - p);
  return lerp(-1.4, 1.25, ease) * flip;
}

// Guns: two hands for long guns, one for pistols. Recoil pushes the gun and hands back, a reload
// tips the gun up while the support hand swaps the magazine, and a bow's string hand pulls back.
// Melee weapons are held at the end of the handle and leave a swoosh when swung.
// A steady pulsing halo in the Mythic's own colour behind the gun.
function drawMythicGlow(ctx, modelId, weaponId, time) {
  const info = MODEL_INFO[modelId];
  const color = mythicStyle(weaponId).color;
  const len = info ? info.length : 40;
  const pulse = 0.5 + Math.sin(time * 5) * 0.5;
  ctx.save();
  ctx.globalAlpha = 0.22 + pulse * 0.18;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.ellipse(len * 0.45, 0, len * 0.62 + pulse * 4, 13 + pulse * 4, 0, 0, TAU);
  ctx.fill();
  ctx.globalAlpha = 0.5;
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1.5;
  ctx.setLineDash([4, 7]);
  ctx.lineDashOffset = -time * 40;
  ctx.stroke();
  ctx.restore();
}

function drawHeldWeapon(ctx, ch, item, time, moving) {
  const r = ch.radius;
  const id = modelIdOf(item);
  const info = MODEL_INFO[id];
  const flip = Math.cos(ch.aim) < 0 ? -1 : 1;
  const stats = item.kind === 'weapon' ? WEAPONS[item.weaponId] : null;
  const kick = stats ? stats.kick * ch.recoil : 0;
  const reloading = stats && ch.isReloading();
  const p = reloading ? ch.reloadProgress() : 0;
  const tilt = reloading ? -0.55 * Math.sin(Math.PI * Math.min(1, p * 1.15)) : 0;
  const angle = stats ? ch.aim + (-kick * 0.012 + tilt) * flip : ch.aim + meleeSwingAngle(ch, flip);

  if (!stats && ch.swingTime > 0) drawSwingTrail(ctx, ch, info, flip);

  ctx.save();
  ctx.rotate(angle);
  ctx.translate(stats ? r * 0.55 - kick : r * 0.35, 0);
  ctx.scale(1, flip);
  const anim = {
    reload: reloading ? p : -1,
    pump: ch.recoil,
    charge: ch.charge,
    spin: ch.spinAngle,
    loaded: stats ? item.ammoInMag > 0 : true,
    tier: item.tier,
    time,
  };
  if (item.tier === MYTHIC && stats) drawMythicGlow(ctx, id, item.weaponId, time);
  drawWeaponModel(ctx, id, item.tier, anim);

  let hands = info.hands;
  if (id === 'bow') {
    hands = [info.hands[0], [5 - ch.charge * 14, 0]];
  } else if (stats && ONE_HANDED.has(id)) {
    // Grip hand on the gun; the free hand rests by the body and swings a little while walking.
    const swing = moving ? Math.sin(ch.walkPhase) * 4 : 0;
    hands = [info.hands[0], [-r * 0.55 - 2 + swing, -r * 0.72]];
  }
  if (reloading && hands.length > 1 && id !== 'bow') {
    // Support hand: down to the magazine, away for a fresh one, and back.
    const [gx, gy] = info.hands[0];
    const mag = [gx + 8, gy + 12];
    const away = [gx + 2, gy + 26];
    const home = ONE_HANDED.has(id) ? hands[1] : info.hands[1];
    let hand;
    if (p < 0.35) hand = [lerp(home[0], mag[0], p / 0.35), lerp(home[1], mag[1], p / 0.35)];
    else if (p < 0.6) hand = [lerp(mag[0], away[0], (p - 0.35) / 0.25), lerp(mag[1], away[1], (p - 0.35) / 0.25)];
    else if (p < 0.8) hand = [lerp(away[0], mag[0], (p - 0.6) / 0.2), lerp(away[1], mag[1], (p - 0.6) / 0.2)];
    else hand = [lerp(mag[0], home[0], (p - 0.8) / 0.2), lerp(mag[1], home[1], (p - 0.8) / 0.2)];
    hands = [hands[0], hand];
  }
  for (const [hx, hy] of hands) drawHand(ctx, ch, hx, hy);
  ctx.restore();
}

function drawSwingTrail(ctx, ch, info, flip) {
  const r = ch.radius;
  const p = 1 - ch.swingTime / MELEE_STATS.swingTime;
  const from = ch.aim + lerp(-1.4, 1.25, 0) * flip;
  const to = ch.aim + meleeSwingAngle(ch, flip);
  const reach = r * 0.35 + info.length * 0.85;
  ctx.save();
  ctx.globalAlpha = 0.5 * (1 - p);
  ctx.strokeStyle = '#ffffff';
  ctx.lineCap = 'round';
  ctx.lineWidth = 12;
  ctx.beginPath();
  ctx.arc(0, 0, reach, Math.min(from, to), Math.max(from, to));
  ctx.stroke();
  ctx.restore();
}

// Healing and opening: both hands out front. Healing holds the item and brings it in and out.
function drawUsePose(ctx, ch, time) {
  const r = ch.radius;
  ctx.save();
  ctx.rotate(ch.aim);
  const pulse = Math.sin(time * 9) * 3;
  if (ch.healing) {
    ctx.save();
    ctx.translate(r * 0.95 + pulse, 0);
    ctx.rotate(-ch.aim);
    ctx.scale(0.55, 0.55);
    drawConsumableIcon(ctx, ch.healing.id);
    ctx.restore();
    drawHand(ctx, ch, r * 0.85 + pulse, -10);
    drawHand(ctx, ch, r * 0.85 + pulse, 10);
  } else {
    drawHand(ctx, ch, r * 1.05 + pulse, -11);
    drawHand(ctx, ch, r * 1.05 - pulse, 11);
  }
  ctx.restore();
}

// Holding a grenade up and back, ready to throw.
function drawThrowPose(ctx, ch) {
  const r = ch.radius;
  const t = ch.inventory.throwable;
  const hx = -Math.sin(ch.aim) * r * 0.9 - Math.cos(ch.aim) * 4;
  const hy = Math.cos(ch.aim) * r * 0.9 - Math.sin(ch.aim) * 4;
  ctx.save();
  ctx.translate(hx, hy);
  ctx.scale(1.2, 1.2);
  drawWeaponModel(ctx, t.throwId, t.tier);
  ctx.restore();
  drawHand(ctx, ch, hx - Math.cos(ch.aim) * 6, hy - Math.sin(ch.aim) * 6);
}

// ---- Personality hints ----

function drawRusherHeadband(ctx, ch) {
  const r = ch.radius;
  const back = ch.aim + Math.PI;
  const color = BOT_TYPES.rusher.color;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 9;
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.82, back - 1.3, back + 1.3);
  ctx.stroke();
  ctx.strokeStyle = color;
  ctx.lineWidth = 5;
  ctx.stroke();
  const tx = Math.cos(back) * r;
  const ty = Math.sin(back) * r;
  ctx.fillStyle = color;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2;
  for (const s of [-0.35, 0.35]) {
    ctx.beginPath();
    ctx.moveTo(tx, ty);
    ctx.lineTo(tx + Math.cos(back + s) * 14, ty + Math.sin(back + s) * 14);
    ctx.lineTo(tx + Math.cos(back + s * 2) * 10, ty + Math.sin(back + s * 2) * 10);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
}

function drawLooterPack(ctx, ch) {
  const r = ch.radius;
  const color = BOT_TYPES.looter.color;
  ctx.save();
  ctx.rotate(ch.aim + Math.PI);
  roundRectPath(ctx, r * 0.35, -r * 0.7, r * 0.75, r * 1.4, 7);
  fillStroke(ctx, color, 3);
  ctx.fillStyle = shade(color, -0.3);
  ctx.fillRect(r * 0.6, -r * 0.45, r * 0.32, r * 0.9);
  ctx.restore();
}

function drawCamperLeafHat(ctx, ch) {
  const r = ch.radius;
  const color = BOT_TYPES.camper.color;
  circlePath(ctx, 0, 0, r * 0.62);
  fillStroke(ctx, color, 3);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * TAU + 0.4;
    ctx.beginPath();
    ctx.ellipse(Math.cos(a) * r * 0.55, Math.sin(a) * r * 0.55, r * 0.32, r * 0.16, a, 0, TAU);
    fillStroke(ctx, shade(color, i % 2 ? 0.2 : -0.1), 2);
  }
  circlePath(ctx, 0, 0, r * 0.25);
  ctx.fillStyle = shade(color, 0.3);
  ctx.fill();
}

// ---- Overlays ----

function drawPlayerMarker(ctx, r) {
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = INK;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(-7, -r - 16);
  ctx.lineTo(7, -r - 16);
  ctx.lineTo(0, -r - 7);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
}

function drawUseRing(ctx, ch) {
  const k = ch.healing.time / ch.healing.total;
  const color = CONSUMABLES[ch.healing.id].stat === 'health' ? '#7ee081' : '#4aa8ff';
  const y = ch.y - ch.radius - 26;
  circlePath(ctx, ch.x, y, 11);
  fillStroke(ctx, 'rgba(31, 29, 43, 0.75)', 3);
  ctx.strokeStyle = color;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(ch.x, y, 7, -Math.PI / 2, -Math.PI / 2 + k * TAU);
  ctx.stroke();
}

function drawReloadBar(ctx, ch) {
  const w = 52;
  const x = ch.x - w / 2;
  const y = ch.y + ch.radius + 12;
  roundRectPath(ctx, x - 3, y - 3, w + 6, 12, 6);
  ctx.fillStyle = INK;
  ctx.fill();
  ctx.fillStyle = '#ffd23f';
  ctx.fillRect(x, y, w * ch.reloadProgress(), 6);
}

function drawCharacterHealthBar(ctx, ch) {
  const w = 46;
  const x = ch.x - w / 2;
  const y = ch.y - ch.radius - 20;
  roundRectPath(ctx, x - 2, y - 2, w + 4, 12, 4);
  ctx.fillStyle = INK;
  ctx.fill();
  ctx.fillStyle = '#5fd25b';
  ctx.fillRect(x, y, w * (ch.health / CONFIG.maxHealth), 4);
  ctx.fillStyle = '#4aa8ff';
  ctx.fillRect(x, y + 4, w * (ch.shield / CONFIG.maxShield), 4);
}

// ---- Elimination ----

// Snapshot of what the knocked-out character looked like, for the elimination animation.
function eliminationSnapshot(ch) {
  return {
    color: ch.color, pattern: ch.pattern, r: ch.radius, aim: ch.aim,
    hat: ch.botType === 'camper' ? 'leaf' : ch.cosmetics && ch.cosmetics.hat,
    spin: Math.random() < 0.5 ? 1 : -1,
    hatDir: ch.aim + Math.PI + (Math.random() - 0.5) * 1.4,
  };
}

// The hit pops them (white flash), then they spin up with X eyes and dizzy stars while their
// hat flies off, shrink, and vanish in a puff just as their loot box lands (see particles.js).
function drawEliminationModel(ctx, d, k, time) {
  const r = d.r;
  const pop = k < 0.18 ? Math.sin((k / 0.18) * Math.PI) : 0;
  const shrink = k < 0.45 ? 1 : 1 - smoothstep((k - 0.45) / 0.55);
  const rise = Math.sin(Math.min(1, k * 1.3) * Math.PI) * 22;
  ctx.save();
  ctx.translate(d.x, d.y - rise);
  ctx.rotate(d.spin * smoothstep(clamp((k - 0.1) / 0.9, 0, 1)) * 3.2);
  const squash = 1 + pop * 0.25;
  ctx.scale(shrink * squash, shrink / squash);
  ctx.globalAlpha = 1 - k * 0.3;
  drawCharacterBody(ctx, r, d.color, d.pattern, time);
  // X eyes.
  ctx.save();
  ctx.rotate(d.aim);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  ctx.beginPath();
  for (const s of [-1, 1]) {
    const ex = r * 0.3;
    const ey = r * 0.32 * s;
    ctx.moveTo(ex - 4, ey - 4);
    ctx.lineTo(ex + 4, ey + 4);
    ctx.moveTo(ex + 4, ey - 4);
    ctx.lineTo(ex - 4, ey + 4);
  }
  ctx.stroke();
  ctx.fillStyle = INK;
  ctx.beginPath();
  ctx.ellipse(r * 0.66, 0, 2.5, 4, 0, 0, TAU);
  ctx.fill();
  ctx.restore();
  if (pop > 0) {
    circlePath(ctx, 0, 0, r);
    ctx.fillStyle = `rgba(255, 255, 255, ${pop * 0.8})`;
    ctx.fill();
  }
  ctx.restore();
  // Dizzy stars circling overhead.
  if (k > 0.08 && k < 0.85) {
    ctx.save();
    ctx.globalAlpha = Math.min(1, (0.85 - k) * 5);
    for (let i = 0; i < 3; i++) {
      const a = time * 7 + (i / 3) * TAU;
      drawStar(ctx, d.x + Math.cos(a) * r * 0.9, d.y - rise - r * 1.1 + Math.sin(a) * r * 0.35, 5);
    }
    ctx.restore();
  }
  // The hat flies off in an arc.
  if (d.hat) {
    const fly = Math.min(1, k * 1.4);
    const hx = d.x + Math.cos(d.hatDir) * fly * 70;
    const hy = d.y + Math.sin(d.hatDir) * fly * 70 - Math.sin(fly * Math.PI) * 50;
    ctx.save();
    ctx.translate(hx, hy);
    ctx.rotate(d.spin * fly * 5);
    ctx.globalAlpha = 1 - Math.max(0, k - 0.7) / 0.3;
    if (d.hat === 'leaf') drawCamperLeafHat(ctx, { radius: r * 0.8 });
    else if (HAT_DRAW[d.hat]) HAT_DRAW[d.hat](ctx, r * 0.8, -Math.PI / 2, time);
    ctx.restore();
  }
}

function drawStar(ctx, x, y, s) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i / 10) * TAU;
    const rr = i % 2 ? s * 0.45 : s;
    ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  ctx.closePath();
  fillStroke(ctx, '#ffd23f', 1.5);
}

// ---- Bot looks ----

// Random skins and cosmetics for bots, so a lobby of 39 looks varied. Personality hints always
// win: Campers keep their leaf hat (no other hat) and Looters their brown pack (no other backpack).
const BOT_LOOKS = { skinChance: 0.6, hatChance: 0.55, backpackChance: 0.35, gliderChance: 0.6 };

function randomBotLooks(botType, fallbackColor) {
  const looks = { color: fallbackColor, pattern: null, cosmetics: { hat: null, backpack: null, glider: null, emote: null } };
  if (chance(BOT_LOOKS.skinChance)) {
    const skin = pick(SKINS);
    looks.color = skin.color;
    looks.pattern = skin.pattern || null;
  }
  const ofType = type => COSMETICS.filter(c => c.type === type).map(c => c.id);
  if (botType !== 'camper' && chance(BOT_LOOKS.hatChance)) looks.cosmetics.hat = pick(ofType('hat').filter(id => HAT_DRAW[id]));
  if (botType !== 'looter' && chance(BOT_LOOKS.backpackChance)) looks.cosmetics.backpack = pick(ofType('backpack').filter(id => BACKPACK_DRAW[id]));
  if (chance(BOT_LOOKS.gliderChance)) looks.cosmetics.glider = pick(ofType('glider'));
  return looks;
}
