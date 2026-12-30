// Character models: everything that draws a player or a bot, in the game, the lobby and the Locker.
// Same thick ink outline cartoon style as the rest of the game: a round shaded body, eyes that
// follow the aim and blink, two hands that hold each weapon properly, cosmetics layered in order,
// and the animations (walk bob and squash, lean, recoil, reload, hurt flinch, healing, elimination).
// The cel shading, the baked layers and the springs behind the movement are in characterFx.js.

const CHARACTER_MODEL = {
  outline: 4,
  // A pale ring keeps characters readable on every map, light or dark.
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
  if (ch.blinkSeed === undefined) ch.blinkSeed = Math.random();
  const fx = CharFx.update(ch, time);
  // Hit stop: for a few frames the whole pose is the one from the moment of the hit.
  const held = time < fx.freezeUntil ? fx.held : null;
  if (!held) {
    if (fx.held) {
      // Then ease from where the pose was held to where they really are.
      if (ch !== Gfx.game.focus) {
        fx.ox = clamp(fx.held.x - ch.x, -14, 14);
        fx.oy = clamp(fx.held.y - ch.y, -14, 14);
      }
      fx.held = null;
    }
    drawCharacterPose(ctx, ch, time, fx, fx.ox, fx.oy);
    return;
  }
  const { aim, walkPhase, recoil } = ch;
  // Your own body stays under the camera: only its pose is held.
  const mine = ch === Gfx.game.focus;
  try {
    if (!mine) ch.aim = held.aim;
    ch.walkPhase = held.walkPhase;
    ch.recoil = held.recoil;
    drawCharacterPose(ctx, ch, time, fx, mine ? 0 : clamp(held.x - ch.x, -14, 14), mine ? 0 : clamp(held.y - ch.y, -14, 14));
  } finally {
    ch.aim = aim;
    ch.walkPhase = walkPhase;
    ch.recoil = recoil;
  }
}

function drawCharacterPose(ctx, ch, time, fx, ox, oy) {
  const item = ch.currentWeapon();
  const r = ch.radius;
  const speed = Math.hypot(ch.vx, ch.vy);
  const moving = speed > 30;
  // Walking: a bob up at mid-stride and a small squash each time a foot lands. Standing: breathing.
  const stride = moving ? Math.abs(Math.sin(ch.walkPhase)) : 0;
  const breath = moving || ch.downed ? 0 : Math.sin(time * 2.3 + ch.blinkSeed * 9);
  const bob = moving ? stride * 4 : 0.6 + breath * 0.6;
  const plant = moving ? (1 - stride) * 0.07 : 0;
  // Getting hit: a quick shrink and a shove away from the shot.
  const hurtAge = time - ch.lastHurt;
  const flinch = hurtAge < CHARACTER_MODEL.flinchTime ? 1 - hurtAge / CHARACTER_MODEL.flinchTime : 0;
  const kb = Math.hypot(ch.kbx, ch.kby) || 1;
  const strike = attackPush(ch, time, fx);
  const shoveX = flinch * 4 * (ch.kbx / kb) + Math.cos(ch.aim) * strike;
  const shoveY = flinch * 4 * (ch.kby / kb) + Math.sin(ch.aim) * strike;
  const sq = fx.sq + plant + ch.recoil * 0.05;
  const size = (1 - flinch * 0.08) * (1 + breath * CHAR_FX.breathe);
  // Shrink Ray: the whole character (shadow and all) scales down around their feet.
  const mini = shrinkScale(ch, time);
  ctx.save();
  if (ox || oy) ctx.translate(ox, oy);
  if (mini !== 1) {
    ctx.translate(ch.x, ch.y + r * 0.75);
    ctx.scale(mini, mini);
    ctx.translate(-ch.x, -ch.y - r * 0.75);
  }

  useCharLight(ctx);

  // Shadows first: the plain cast one (when soft sun shadows are off), then the contact shadow.
  const shadowK = 1 - bob * 0.025;
  ctx.fillStyle = plainShadow(0.28);
  ctx.beginPath();
  ctx.ellipse(ch.x + 3, ch.y + r * 0.75, r * 0.98 * shadowK, r * 0.46 * shadowK, 0, 0, TAU);
  ctx.fill();
  drawContactShadow(ctx, ch.x, ch.y, r * (1 + sq * 0.5), 0.72 * shadowK);
  drawCharacterFeet(ctx, ch, moving);

  const motion = emoteMotion(ch, time);
  const cos = ch.cosmetics;
  let turn = motion && motion.rot ? motion.rot : ch.lean;
  ctx.save();
  // Squashing keeps the feet on the ground instead of shrinking toward the middle.
  ctx.translate(ch.x + shoveX + (motion && motion.dx ? motion.dx : 0), ch.y + shoveY - bob - (motion ? motion.dy : 0) + sq * r * 0.6);
  ctx.rotate(turn);
  // Running fast stretches the body along the way it is going.
  const stretch = clamp((speed - 150) / (CONFIG.moveSpeed || 300), 0, 1) * CHAR_FX.stretch;
  if (stretch > 0.004) {
    const way = Math.atan2(ch.vy, ch.vx) - turn;
    ctx.rotate(way);
    ctx.scale(1 + stretch, 1 - stretch * 0.8);
    ctx.rotate(-way);
  }
  ctx.scale((1 + sq) * size, (1 - sq) * size);
  const scale = layerScale(ctx);

  // A pale ring keeps characters readable on every map, light or dark.
  circlePath(ctx, 0, 0, r + 4.5);
  ctx.fillStyle = CHARACTER_MODEL.rim;
  ctx.fill();

  // Back layer: the character's own back gear (scarf tails, cape), then any cosmetic backpack.
  const backpack = cos && cos.backpack && BACKPACK_DRAW[cos.backpack] ? cos.backpack : null;
  if (!ch.downed) drawBackGear(ctx, ch, time, turn, scale, fx);
  if (backpack) {
    ctx.save();
    // It hangs a little behind every move, and swings round after a turn.
    ctx.translate(fx.hx * 0.55, fx.hy * 0.55);
    if (LIVE_COSMETICS.has(backpack)) {
      ctx.rotate(ch.aim + Math.PI - fx.sway * 0.45);
      BACKPACK_DRAW[backpack](toonOn(ctx, 'live', CHAR_FX.outerLine, CharLight.rim), r, time, moving);
    } else {
      ctx.rotate(-fx.sway * 0.45);
      drawLayer(ctx, `pack:${backpack}`, r, ch.aim, turn, scale, (t, angle) => {
        t.rotate(angle + Math.PI);
        BACKPACK_DRAW[backpack](t, r, 0, false);
      }, 'both');
    }
    ctx.restore();
  }

  // Knocked down: lying on their side, no weapon.
  if (ch.downed) {
    ctx.rotate(1.25);
    turn += 1.25;
    ctx.scale(1.08, 0.82);
  }
  // Held item under the body, so the grip tucks in; the healing pose draws over it instead.
  const busy = ch.healing || ch.opening || ch.downed;
  if (!busy) drawHeldWeapon(ctx, ch, item, time, moving);

  // Body, then the character's outfit and default headwear (hair, helmet, hood, cap), then the face
  // on top so the eyes always show. A cosmetic hat replaces the default headwear.
  const hat = cos && cos.hat && HAT_DRAW[cos.hat] ? cos.hat : null;
  const liveHat = hat && LIVE_COSMETICS.has(hat);
  const headKey = hat ? `hat:${hat}` : `head:${ch.character}`;
  const paintHead = (t, angle) => {
    if (hat) {
      // Hats sit toward the back of the head and a little smaller, so the eyes always show.
      t.translate(-Math.cos(angle) * r * CHARACTER_MODEL.hatBack, -Math.sin(angle) * r * CHARACTER_MODEL.hatBack);
      t.scale(CHARACTER_MODEL.hatScale, CHARACTER_MODEL.hatScale);
      HAT_DRAW[hat](t, r, angle, time);
    } else drawCharacterGear(t, gearStandIn(ch, angle), 'head', 0, false);
  };
  // Headwear lags behind on its own spring. Its outline goes under the body, so only the part
  // that sticks out past the head gets the heavy line.
  const loose = hat ? 0.75 : 0.45;
  const headX = fx.hx * loose;
  const headY = fx.hy * loose - fx.sq * 9;
  const hasHead = hat || (CHARACTER_GEAR[ch.character] && CHARACTER_GEAR[ch.character].head);
  if (hasHead && !liveHat) {
    ctx.translate(headX, headY);
    drawLayer(ctx, headKey, r, ch.aim, turn, scale, paintHead, 'outline');
    ctx.translate(-headX, -headY);
  }
  // The body: one flat picture that turns with the aim, then its light on top, which doesn't turn.
  ctx.rotate(ch.aim);
  drawLayer(ctx, `body:${ch.character}:${ch.color}:${ch.pattern || ''}`, r, 0, 0, scale, t => paintFlatBody(t, ch), 'plain', 1);
  ctx.rotate(-ch.aim - turn);
  drawLayer(ctx, 'light', r, 0, 0, scale, t => paintBodyLight(t, r), 'plain', 1);
  ctx.rotate(turn);
  if (ch.pattern === 'sparkle') drawSkinPattern(ctx, r, ch.pattern, time);
  if (Gfx.lights.length && CharLight.key !== 'menu') drawLightRim(ctx, ch, r);
  if (hasHead && !hat) {
    ctx.translate(headX, headY);
    drawLayer(ctx, headKey, r, ch.aim, turn, scale, paintHead);
    ctx.translate(-headX, -headY);
  }
  drawCharacterFace(ctx, ch, time, flinch);
  drawCharacterGear(ctx, ch, 'face', time, moving);
  if (motion && ch.emote.id === 'cool') drawCoolShades(ctx, ch);
  if (hat) {
    ctx.save();
    ctx.translate(headX, headY);
    if (liveHat) paintHead(toonOn(ctx, 'live', 1), ch.aim);
    else drawLayer(ctx, headKey, r, ch.aim, turn, scale, paintHead);
    ctx.restore();
  }
  // Shoulder and hip gear (armour plates, med bag) sits over the body's edge.
  if (CHARACTER_GEAR[ch.character] && CHARACTER_GEAR[ch.character].side) {
    drawLayer(ctx, `side:${ch.character}`, r, ch.aim, turn, scale, (t, angle) => drawCharacterGear(t, gearStandIn(ch, angle), 'side', 0, false), 'both');
  }

  if (busy && !ch.downed) drawUsePose(ctx, ch, time);
  if (ch.aimingThrow && ch.inventory.throwable) drawThrowPose(ctx, ch, fx);
  else if (!busy) drawThrowFollowThrough(ctx, ch, time);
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

// Cosmetics with moving parts of their own, drawn fresh every frame instead of baked.
const LIVE_COSMETICS = new Set(['propeller', 'crown', 'jetpack', 'wings']);

// What the gear drawing needs to know, facing a chosen way (for the baked layers).
function gearStandIn(ch, aim) {
  return { character: ch.character, radius: ch.radius, aim, color: ch.color, blinkSeed: 0 };
}

// How far each character's back gear bends: cloth and tails a lot, metal and packs only a little.
const BACK_FLEX = {
  scout: 1.15, medic: 0.3, engineer: 0.22, marksman: 0.8, brawler: 0.4, ghost: 0.85, trapper: 0.9,
  demolitionist: 0.18, survivor: 0.2, jumper: 0.12, commander: 0.85,
};

// Scarves, capes, tails and packs: one picture, bent sideways by the sway spring (more the further
// out it is) and stretched a little by running.
function drawBackGear(ctx, ch, time, turn, scale, fx) {
  const gear = CHARACTER_GEAR[ch.character];
  if (!gear || !gear.back) return;
  const flex = BACK_FLEX[ch.character] || 0.3;
  const drift = Math.sin(time * 4.5 + ch.blinkSeed * 10) * (0.04 + Math.abs(fx.stream) * 0.06);
  ctx.save();
  ctx.rotate(ch.aim);
  ctx.transform(1 + fx.stream * 0.12 * flex, -(fx.sway + drift) * flex, 0, 1, 0, 0);
  ctx.rotate(-ch.aim);
  drawLayer(ctx, `back:${ch.character}`, ch.radius, ch.aim, turn, scale, (t, angle) => {
    drawCharacterGear(t, gearStandIn(ch, angle), 'back', 0, false);
  }, 'both');
  if (gear.spark) {
    ctx.rotate(ch.aim);
    gear.spark(ctx, ch.radius, time);
  }
  ctx.restore();
}

// A body facing right in flat colours: skin, pattern, outfit and the heavy outline.
function paintFlatBody(t, ch) {
  const c = t.c;
  const r = ch.radius;
  circlePath(c, 0, 0, r);
  c.fillStyle = ch.color;
  c.fill();
  if (ch.pattern && ch.pattern !== 'sparkle') drawSkinPattern(c, r, ch.pattern, 0);
  t.flat = true;
  drawCharacterGear(t, gearStandIn(ch, 0), 'outfit', 0, false);
  t.flat = false;
  circlePath(c, 0, 0, r + CHAR_FX.outline / 2);
  c.lineWidth = CHARACTER_MODEL.outline + CHAR_FX.outline;
  c.strokeStyle = INK;
  c.stroke();
}

// Leaning into an attack: back a touch during the wind up, forward on the strike, then settle.
function attackPush(ch, time, fx) {
  if (fx.windUp > 0) return -3 * smoothstep(fx.windUp);
  const thrown = time - finiteOr(ch.throwTime, -9);
  if (thrown >= 0 && thrown < CHAR_FX.throwTime) return Math.sin((thrown / CHAR_FX.throwTime) * Math.PI) * 4;
  if (fx.swing <= 0) return 0;
  const p = 1 - fx.swing / MELEE_STATS.swingTime;
  return p < 0.25 ? -3.5 * smoothstep(p / 0.25) : lerp(-3.5, 5, smoothstep((p - 0.25) / 0.3)) * (p > 0.6 ? 1 - smoothstep((p - 0.6) / 0.4) : 1);
}

// ---- Body ----

// A round cel-shaded body: base colour and outline, the skin pattern (which turns with the body),
// the outfit, then one hard-edged shadow and highlight over all of it, and a small glint.
function drawCharacterBody(ctx, r, color, pattern, time, aim = 0, outfit = null) {
  const t = toonOn(ctx);
  const c = t.c;
  const disc = new Path2D();
  disc.arc(0, 0, r, 0, TAU);
  c.fillStyle = color;
  c.fill(disc);
  if (pattern) {
    c.save();
    c.rotate(aim);
    drawSkinPattern(c, r, pattern, time);
    c.restore();
  }
  if (outfit) outfit(t);
  t.shadeDisc(r);
  c.lineWidth = CHARACTER_MODEL.outline;
  c.strokeStyle = INK;
  c.stroke(disc);
  const [lx, ly] = t.localLight();
  c.fillStyle = 'rgba(255, 255, 255, 0.85)';
  c.beginPath();
  c.ellipse(lx * r * 0.66, ly * r * 0.66, r * 0.13, r * 0.07, Math.atan2(ly, lx) + Math.PI / 2, 0, TAU);
  c.fill();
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

// Eyes that look where you aim (and get there a moment before the head does), random blinks, and
// brows and a mouth that change with the moment: see CharFx.mood.
function drawCharacterFace(ctx, ch, time, flinch) {
  const r = ch.radius;
  const fx = CharFx.of(ch);
  const mood = CharFx.mood(ch, time, flinch);
  const blink = fx ? time < fx.blinkEnd : false;
  const happy = mood === 'kill' || mood === 'victory';
  const angry = ch.botType === 'rusher' && mood === 'calm';
  ctx.save();
  ctx.rotate(ch.aim);
  ctx.strokeStyle = INK;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const ex = r * 0.3;
  const look = fx ? clamp(fx.turn * 0.28, -1.9, 1.9) : 0;
  for (const s of [-1, 1]) {
    const ey = r * 0.32 * s;
    ctx.lineWidth = 3;
    // White behind the drawn-on eyes, so they show against dark caps and hoods.
    if (mood === 'hurt' || happy || mood === 'healing') {
      circlePath(ctx, ex, ey, 6);
      fillStroke(ctx, '#ffffff', 2);
      ctx.lineWidth = 2.6;
    }
    if (mood === 'hurt') {
      // > <
      ctx.beginPath();
      ctx.moveTo(ex - 2.5, ey - 3.2 * s);
      ctx.lineTo(ex + 2.5, ey);
      ctx.lineTo(ex - 2.5, ey + 3.2 * s);
      ctx.stroke();
      continue;
    }
    if (happy || mood === 'healing') {
      // Eyes shut: curved up with joy, or gently down while healing.
      const up = happy ? 1 : -1;
      ctx.beginPath();
      ctx.moveTo(ex + 1.8 * up, ey - 3.6);
      ctx.quadraticCurveTo(ex - 5 * up, ey, ex + 1.8 * up, ey + 3.6);
      ctx.stroke();
      continue;
    }
    if (mood !== 'knocked' && blink) {
      ctx.beginPath();
      ctx.moveTo(ex, ey - 4.5);
      ctx.lineTo(ex, ey + 4.5);
      ctx.stroke();
      continue;
    }
    circlePath(ctx, ex, ey, 5.5);
    fillStroke(ctx, '#ffffff', 2);
    if (mood === 'knocked') {
      // Dizzy: a slow spiral in each eye.
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      for (let i = 0; i <= 14; i++) {
        const a = i * 0.75 + time * 4 * s;
        const d = i * 0.3;
        ctx.lineTo(ex + Math.cos(a) * d, ey + Math.sin(a) * d);
      }
      ctx.stroke();
      continue;
    }
    const px = ex + 2.2 - Math.abs(look) * 0.35;
    const py = ey + look;
    ctx.fillStyle = INK;
    circlePath(ctx, px, py, 2.8);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    circlePath(ctx, px + 0.8, py - 1, 0.9);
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
  if (angry || mood === 'low' || mood === 'knocked') {
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    for (const s of [-1, 1]) {
      const ey = r * 0.32 * s;
      ctx.moveTo(ex - (angry ? 5 : 10), ey - 4.5 * s);
      ctx.lineTo(ex - (angry ? 10 : 6), ey + 4.5 * s);
    }
    ctx.stroke();
  }
  drawMouth(ctx, r * 0.66, mood, angry, time);
  // Rosy cheeks when things are going well.
  if (happy || mood === 'healing') {
    ctx.fillStyle = 'rgba(255, 90, 120, 0.45)';
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.ellipse(r * 0.55, r * 0.6 * s, 2.4, 3.2, 0, 0, TAU);
      ctx.fill();
    }
  }
  // A sweat drop when low on health.
  if (mood === 'low') {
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

// The mouth, at x in the face's own frame: "down" the face is +x.
function drawMouth(ctx, x, mood, angry, time) {
  ctx.lineWidth = 2.5;
  ctx.fillStyle = INK;
  ctx.beginPath();
  if (mood === 'hurt') {
    ctx.ellipse(x, 0, 2.5, 3.5, 0, 0, TAU);
    ctx.fill();
  } else if (mood === 'kill' || mood === 'victory') {
    // A big open grin with a tongue; on the victory screen it laughs.
    const open = mood === 'victory' ? 5.6 + Math.sin(time * 9) * 1 : 4.6;
    ctx.moveTo(x - 2, -5.5);
    ctx.quadraticCurveTo(x - 1.2, 0, x - 2, 5.5);
    ctx.quadraticCurveTo(x - 2 + open * 1.9, 0, x - 2, -5.5);
    ctx.closePath();
    ctx.fillStyle = '#7a1f3a';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#ff7a93';
    ctx.beginPath();
    ctx.ellipse(x + 0.9, 0, 1.3, 2.2, 0, 0, TAU);
    ctx.fill();
  } else if (mood === 'healing') {
    // Sipping.
    ctx.ellipse(x, 0, 1.6 + Math.sin(time * 9) * 0.5, 2, 0, 0, TAU);
    ctx.fill();
  } else if (mood === 'knocked') {
    for (let i = 0; i <= 8; i++) ctx.lineTo(x + Math.sin(i * 1.57 + time * 3) * 1.5, -6 + i * 1.5);
    ctx.stroke();
  } else if (angry) {
    ctx.moveTo(x, -5);
    ctx.lineTo(x + 1.5, 0);
    ctx.lineTo(x, 5);
    ctx.stroke();
  } else {
    const low = mood === 'low';
    ctx.arc(x - 4 + (low ? 7 : 0), 0, 5, low ? Math.PI * 0.75 : -0.8, low ? Math.PI * 1.25 : 0.8);
    ctx.stroke();
  }
}

// ---- Feet ----

// Two little feet that step in turn along the direction of travel and rest side by side.
function drawCharacterFeet(ctx, ch, moving) {
  const r = ch.radius;
  const dir = moving ? Math.atan2(ch.vy, ch.vx) : ch.aim;
  const c = Math.cos(dir);
  const s = Math.sin(dir);
  const stride = moving ? Math.sin(ch.walkPhase) * 8 : 0;
  const color = bootColor(ch);
  const scale = layerScale(ctx);
  for (const side of [-1, 1]) {
    const along = stride * side;
    const across = r * 0.5 * side;
    const fx = ch.x + c * along - s * across;
    const fy = ch.y + r * 0.8 + s * along * 0.55 + c * across * 0.3;
    const lift = moving ? Math.max(0, Math.cos(ch.walkPhase) * side) * 3 : 0;
    ctx.translate(fx, fy - lift);
    drawLayer(ctx, `boot:${color}`, 7.5, dir, 0, scale, (t, angle) => {
      t.lineScale = 1.15;
      t.beginPath();
      t.ellipse(0, 0, 7.5, 5.5, angle, 0, TAU);
      fillStroke(t, color, 2.5);
    });
    ctx.translate(-fx, lift - fy);
  }
}

// ---- Hands and held weapons ----

// Hands wear the character's gloves (the Brawler's are bigger, striped hand wraps).
function drawHand(ctx, ch, x, y, size = CHARACTER_MODEL.hand) {
  if (ch.character === 'brawler') size *= 1.15;
  drawBakedDisc(ctx, 'hand', x, y, size, gloveColor(ch));
  drawGloveDetail(ctx, ch, x, y, size);
}

// Melee weapons rest raised to one side. A swing first winds up further back, whips across past the
// far side, settles, and then swings back up to rest.
function meleeSwingAngle(ch, flip) {
  const rest = -1.05;
  const fx = CharFx.of(ch);
  if (!fx) return rest * flip;
  if (fx.swing <= 0) {
    const k = (fx.time - fx.swingEnd) / 0.24;
    if (k >= 1) return rest * flip;
    return (lerp(1.2, rest, smoothstep(k)) - Math.sin(k * Math.PI) * k * 0.3) * flip;
  }
  const p = clamp(1 - fx.swing / MELEE_STATS.swingTime, 0, 1);
  let a;
  if (p < 0.25) a = lerp(rest, -1.85, smoothstep(p / 0.25));
  else if (p < 0.65) {
    const k = (p - 0.25) / 0.4;
    a = lerp(-1.85, 1.6, 1 - (1 - k) * (1 - k));
  } else a = lerp(1.6, 1.2, smoothstep((p - 0.65) / 0.35));
  return a * flip;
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

  if (!stats && CharFx.of(ch) && CharFx.of(ch).swing > 0) drawSwingTrail(ctx, ch, info, flip);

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
  const p = 1 - CharFx.of(ch).swing / MELEE_STATS.swingTime;
  // Nothing to trail until the wind up is over.
  if (p < 0.27) return;
  const from = ch.aim - 1.85 * flip;
  const to = ch.aim + meleeSwingAngle(ch, flip);
  const reach = r * 0.35 + info.length * 0.85;
  ctx.save();
  ctx.globalAlpha *= 0.6 * (1 - p);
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

// Where the throwing hand is: `a` is how far round from straight ahead.
function throwHand(ch, a, reach) {
  const side = Math.cos(ch.aim) < 0 ? -1 : 1;
  return [Math.cos(ch.aim + a * side) * ch.radius * reach, Math.sin(ch.aim + a * side) * ch.radius * reach];
}

// Holding a grenade up and back, ready to throw: the hand winds up a little too far, then settles.
function drawThrowPose(ctx, ch, fx) {
  const t = ch.inventory.throwable;
  const k = fx.windUp;
  const back = lerp(0.7, 1.75, smoothstep(k)) + Math.sin(k * Math.PI) * 0.4;
  const [hx, hy] = throwHand(ch, back, 1.0);
  ctx.save();
  ctx.translate(hx, hy);
  ctx.scale(1.2, 1.2);
  drawWeaponModel(ctx, t.throwId, t.tier);
  ctx.restore();
  drawHand(ctx, ch, hx - Math.cos(ch.aim) * 6, hy - Math.sin(ch.aim) * 6);
}

// After the throw the empty hand whips forward past the middle, then drops back.
function drawThrowFollowThrough(ctx, ch, time) {
  const t = time - finiteOr(ch.throwTime, -9);
  if (t < 0 || t >= CHAR_FX.throwTime) return;
  const k = t / CHAR_FX.throwTime;
  const a = k < 0.35 ? lerp(1.9, -0.45, 1 - (1 - k / 0.35) ** 2) : lerp(-0.45, 0.35, smoothstep((k - 0.35) / 0.65));
  const reach = k < 0.35 ? lerp(1.05, 1.5, k / 0.35) : lerp(1.5, 0.95, smoothstep((k - 0.35) / 0.65));
  const [hx, hy] = throwHand(ch, a, reach);
  drawHand(ctx, ch, hx, hy);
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
  ctx.fillRect(x, y, w * clamp(ch.health / maxHealthOf(ch), 0, 1), 4);
  ctx.fillStyle = '#4aa8ff';
  ctx.fillRect(x, y + 4, w * clamp(ch.shield / maxShieldOf(ch), 0, 1), 4);
}

// ---- Elimination ----

// Snapshot of what the knocked-out character looked like, for the elimination animation.
function eliminationSnapshot(ch) {
  return {
    color: ch.color, pattern: ch.pattern, r: ch.radius, aim: ch.aim, character: ch.character,
    hat: ch.cosmetics && ch.cosmetics.hat,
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
  const gear = { character: d.character, radius: r, aim: d.aim, color: d.color, blinkSeed: 0 };
  const toon = toonOn(ctx, 'live', 1);
  drawCharacterBody(toon, r, d.color, d.pattern, time, d.aim, t => drawCharacterGear(t, gear, 'outfit', time, false));
  if (!d.hat) drawCharacterGear(toon, gear, 'head', time, false);
  drawCharacterGear(toon, gear, 'side', time, false);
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
    if (HAT_DRAW[d.hat]) HAT_DRAW[d.hat](toonOn(ctx, 'live', 1), r * 0.8, -Math.PI / 2, time);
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

// Random skins and cosmetics for bots, so a lobby of 39 looks varied. Their character (picked by
// personality, see botCharacter) gives each its outfit.
const BOT_LOOKS = { skinChance: 0.6, hatChance: 0.55, backpackChance: 0.35, gliderChance: 0.6 };

function randomBotLooks(botType, fallbackColor) {
  const looks = { color: fallbackColor, pattern: null, cosmetics: { hat: null, backpack: null, glider: null, emote: null } };
  if (chance(BOT_LOOKS.skinChance)) {
    const skin = pick(SKINS);
    looks.color = skin.color;
    looks.pattern = skin.pattern || null;
  }
  const ofType = type => COSMETICS.filter(c => c.type === type).map(c => c.id);
  if (chance(BOT_LOOKS.hatChance)) looks.cosmetics.hat = pick(ofType('hat').filter(id => HAT_DRAW[id]));
  if (chance(BOT_LOOKS.backpackChance)) looks.cosmetics.backpack = pick(ofType('backpack').filter(id => BACKPACK_DRAW[id]));
  if (chance(BOT_LOOKS.gliderChance)) looks.cosmetics.glider = pick(ofType('glider'));
  return looks;
}
