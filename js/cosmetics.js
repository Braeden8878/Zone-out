// Cosmetics: hats, backpacks, glider skins, melee skins and emotes. Pure looks, no gameplay effect.
// Everything is drawn in code in the same thick ink outline style as the rest of the game.

const COSMETIC_TYPES = {
  skin: { label: 'Skins', single: 'Skin' },
  hat: { label: 'Hats', single: 'Hat' },
  backpack: { label: 'Backpacks', single: 'Backpack' },
  glider: { label: 'Gliders', single: 'Glider' },
  melee: { label: 'Melee', single: 'Melee skin' },
  emote: { label: 'Emotes', single: 'Emote' },
};

// rarity indexes into RARITIES for the card colour. price 0 means it only comes from the reward track.
const COSMETICS = [
  { id: 'beanie', type: 'hat', name: 'Cozy Beanie', rarity: 1, price: 300 },
  { id: 'party', type: 'hat', name: 'Party Hat', rarity: 1, price: 300 },
  { id: 'tophat', type: 'hat', name: 'Top Hat', rarity: 2, price: 500 },
  { id: 'cowboy', type: 'hat', name: 'Cowboy Hat', rarity: 2, price: 500 },
  { id: 'propeller', type: 'hat', name: 'Propeller Cap', rarity: 3, price: 700 },
  { id: 'pirate', type: 'hat', name: 'Pirate Hat', rarity: 3, price: 700 },
  { id: 'viking', type: 'hat', name: 'Viking Helmet', rarity: 3, price: 800 },
  { id: 'santa', type: 'hat', name: 'Santa Hat', rarity: 2, price: 0 },
  { id: 'crown', type: 'hat', name: 'Royal Crown', rarity: 4, price: 0 },
  { id: 'satchel', type: 'backpack', name: 'Satchel', rarity: 1, price: 350 },
  { id: 'turtle', type: 'backpack', name: 'Turtle Shell', rarity: 2, price: 550 },
  { id: 'teddy', type: 'backpack', name: 'Teddy Pal', rarity: 2, price: 600 },
  { id: 'jetpack', type: 'backpack', name: 'Jetpack', rarity: 3, price: 900 },
  { id: 'giftSack', type: 'backpack', name: 'Gift Sack', rarity: 2, price: 0 },
  { id: 'wings', type: 'backpack', name: 'Angel Wings', rarity: 4, price: 0 },
  { id: 'leaf', type: 'glider', name: 'Big Leaf', rarity: 1, price: 400 },
  { id: 'rainbow', type: 'glider', name: 'Rainbow', rarity: 2, price: 600 },
  { id: 'umbrella', type: 'glider', name: 'Umbrella', rarity: 2, price: 600 },
  { id: 'bat', type: 'glider', name: 'Bat Wings', rarity: 3, price: 800 },
  { id: 'candy', type: 'glider', name: 'Candy Stripe', rarity: 2, price: 0 },
  { id: 'flame', type: 'glider', name: 'Inferno', rarity: 3, price: 0 },
  { id: 'wrench', type: 'melee', name: 'Big Wrench', rarity: 1, price: 500 },
  { id: 'frypan', type: 'melee', name: 'Frying Pan', rarity: 2, price: 700 },
  { id: 'toySword', type: 'melee', name: 'Toy Sword', rarity: 3, price: 900 },
  { id: 'lollipop', type: 'melee', name: 'Giant Lollipop', rarity: 2, price: 0 },
  { id: 'guitar', type: 'melee', name: 'Air Guitar', rarity: 4, price: 0 },
  { id: 'wave', type: 'emote', name: 'Wave', rarity: 0, price: 0, starter: true },
  { id: 'laugh', type: 'emote', name: 'Laugh', rarity: 1, price: 250 },
  { id: 'heart', type: 'emote', name: 'Love', rarity: 1, price: 250 },
  { id: 'dance', type: 'emote', name: 'Spin Dance', rarity: 2, price: 400 },
  { id: 'cool', type: 'emote', name: 'Too Cool', rarity: 3, price: 500 },
  { id: 'gg', type: 'emote', name: 'GG', rarity: 2, price: 0 },
  { id: 'confetti', type: 'emote', name: 'Confetti', rarity: 3, price: 0 },
];
const COSMETIC_BY_ID = Object.fromEntries(COSMETICS.map(c => [c.id, c]));

const EMOTE_TIME = 2.4;

// ---- Hats (top-down, drawn on the head) ----

const HAT_DRAW = {
  beanie(ctx, r) {
    circlePath(ctx, 0, 0, r * 0.78);
    fillStroke(ctx, '#e94f6a', 3);
    ctx.strokeStyle = shade('#e94f6a', -0.25);
    ctx.lineWidth = 2;
    for (const k of [0.55, 0.32]) {
      circlePath(ctx, 0, 0, r * k);
      ctx.stroke();
    }
    circlePath(ctx, 0, 0, r * 0.2);
    fillStroke(ctx, '#ffffff', 2.5);
  },
  party(ctx, r) {
    const colors = ['#ffd23f', '#3aa0ff', '#ff6fa5', '#5fd25b'];
    for (let i = 0; i < 8; i++) {
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, r * 0.6, (i / 8) * TAU, ((i + 1) / 8) * TAU);
      ctx.closePath();
      ctx.fillStyle = colors[i % 4];
      ctx.fill();
    }
    circlePath(ctx, 0, 0, r * 0.6);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    ctx.stroke();
    circlePath(ctx, 0, 0, r * 0.17);
    fillStroke(ctx, '#ffffff', 2);
  },
  tophat(ctx, r) {
    circlePath(ctx, 0, 0, r * 0.92);
    fillStroke(ctx, '#2d3039', 3);
    circlePath(ctx, 0, 0, r * 0.58);
    fillStroke(ctx, '#3b3f4a', 3);
    ctx.strokeStyle = '#d6334a';
    ctx.lineWidth = 4;
    circlePath(ctx, 0, 0, r * 0.5);
    ctx.stroke();
    if (ctx.isToon) return;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.25)';
    ctx.beginPath();
    ctx.ellipse(-r * 0.2, -r * 0.2, r * 0.18, r * 0.1, -0.6, 0, TAU);
    ctx.fill();
  },
  cowboy(ctx, r, aim) {
    ctx.save();
    ctx.rotate(aim);
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 0.95, r * 1.12, 0, 0, TAU);
    fillStroke(ctx, '#b07a41', 3);
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 0.52, r * 0.62, 0, 0, TAU);
    fillStroke(ctx, '#c48b4f', 3);
    ctx.strokeStyle = '#7a4a26';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(-r * 0.3, 0);
    ctx.lineTo(r * 0.3, 0);
    ctx.stroke();
    ctx.restore();
  },
  propeller(ctx, r, aim, time) {
    const colors = ['#e94f6a', '#3aa0ff', '#ffd23f', '#5fd25b'];
    for (let i = 0; i < 4; i++) {
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, r * 0.66, (i / 4) * TAU, ((i + 1) / 4) * TAU);
      ctx.closePath();
      ctx.fillStyle = colors[i];
      ctx.fill();
    }
    circlePath(ctx, 0, 0, r * 0.66);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.save();
    ctx.rotate(time * 14);
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.ellipse(s * r * 0.55, 0, r * 0.5, r * 0.14, 0, 0, TAU);
      fillStroke(ctx, '#ffd23f', 2);
    }
    ctx.restore();
    circlePath(ctx, 0, 0, r * 0.14);
    fillStroke(ctx, '#e94f6a', 2);
  },
  pirate(ctx, r, aim) {
    ctx.save();
    ctx.rotate(aim);
    ctx.beginPath();
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * TAU;
      const b = a + TAU / 6;
      ctx.lineTo(Math.cos(a) * r * 0.95, Math.sin(a) * r * 0.95);
      ctx.quadraticCurveTo(Math.cos(b) * r * 0.45, Math.sin(b) * r * 0.45, Math.cos(a + TAU / 3) * r * 0.95, Math.sin(a + TAU / 3) * r * 0.95);
    }
    ctx.closePath();
    fillStroke(ctx, '#2d3039', 3);
    ctx.strokeStyle = '#ffc531';
    ctx.lineWidth = 2;
    ctx.stroke();
    circlePath(ctx, 0, 0, r * 0.2);
    fillStroke(ctx, '#ffffff', 2);
    ctx.restore();
  },
  viking(ctx, r, aim) {
    ctx.save();
    ctx.rotate(aim);
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(-r * 0.1, s * r * 0.55);
      ctx.quadraticCurveTo(r * 0.1, s * r * 1.3, r * 0.6, s * r * 1.25);
      ctx.quadraticCurveTo(r * 0.2, s * r * 1.0, r * 0.15, s * r * 0.5);
      ctx.closePath();
      fillStroke(ctx, '#fff1c9', 2.5);
    }
    circlePath(ctx, 0, 0, r * 0.7);
    fillStroke(ctx, '#9aa3b3', 3);
    ctx.fillStyle = '#7d8696';
    ctx.fillRect(-r * 0.7, -r * 0.08, r * 1.4, r * 0.16);
    ctx.restore();
  },
  santa(ctx, r, aim) {
    circlePath(ctx, 0, 0, r * 0.72);
    fillStroke(ctx, '#d6334a', 3);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 6;
    circlePath(ctx, 0, 0, r * 0.68);
    ctx.stroke();
    const a = aim + Math.PI * 0.8;
    circlePath(ctx, Math.cos(a) * r * 0.75, Math.sin(a) * r * 0.75, r * 0.24);
    fillStroke(ctx, '#ffffff', 2.5);
  },
  crown(ctx, r, aim, time) {
    ctx.lineJoin = 'round';
    starPath(ctx, 0, 0, 6, r * 0.78, r * 0.5);
    fillStroke(ctx, '#ffc531', 3);
    circlePath(ctx, 0, 0, r * 0.38);
    fillStroke(ctx, '#e0a100', 2);
    const gems = ['#e94f6a', '#3aa0ff', '#5fd25b'];
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU;
      circlePath(ctx, Math.cos(a) * r * 0.62, Math.sin(a) * r * 0.62, 2.6);
      ctx.fillStyle = gems[i % 3];
      ctx.fill();
    }
    if (Math.sin(time * 4) > 0.7) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(-r * 0.25 - 1, -r * 0.25 - 5, 2, 10);
      ctx.fillRect(-r * 0.25 - 5, -r * 0.25 - 1, 10, 2);
    }
  },
};

// ---- Backpacks (drawn behind the body, facing away from the aim) ----

const BACKPACK_DRAW = {
  satchel(ctx, r) {
    roundRectPath(ctx, r * 0.35, -r * 0.72, r * 0.8, r * 1.44, 8);
    fillStroke(ctx, '#9c6532', 3);
    roundRectPath(ctx, r * 0.35, -r * 0.72, r * 0.45, r * 1.44, 6);
    fillStroke(ctx, '#b07a45', 2.5);
    ctx.fillStyle = '#ffc531';
    ctx.fillRect(r * 0.72, -r * 0.12, r * 0.14, r * 0.24);
  },
  turtle(ctx, r) {
    ctx.beginPath();
    ctx.ellipse(r * 0.55, 0, r * 0.75, r * 0.95, 0, 0, TAU);
    fillStroke(ctx, '#3a9b46', 3);
    ctx.strokeStyle = '#26702f';
    ctx.lineWidth = 2;
    const hex = (cx, cy, s) => {
      ctx.beginPath();
      for (let i = 0; i < 6; i++) ctx.lineTo(cx + Math.cos(i * TAU / 6) * s, cy + Math.sin(i * TAU / 6) * s);
      ctx.closePath();
      ctx.stroke();
    };
    hex(r * 0.6, 0, r * 0.3);
    hex(r * 0.6, -r * 0.55, r * 0.22);
    hex(r * 0.6, r * 0.55, r * 0.22);
  },
  teddy(ctx, r) {
    for (const s of [-1, 1]) {
      circlePath(ctx, r * 1.0, s * r * 0.5, r * 0.24);
      fillStroke(ctx, '#a0663a', 2.5);
    }
    circlePath(ctx, r * 0.75, 0, r * 0.6);
    fillStroke(ctx, '#b07a45', 3);
    circlePath(ctx, r * 0.6, 0, r * 0.22);
    fillStroke(ctx, '#e8c79a', 2);
    ctx.fillStyle = INK;
    for (const s of [-1, 1]) {
      circlePath(ctx, r * 0.9, s * r * 0.22, 2.4);
      ctx.fill();
    }
  },
  jetpack(ctx, r, time, moving) {
    for (const s of [-1, 1]) {
      if (moving) {
        const f = r * (0.5 + Math.sin(time * 30 + s) * 0.18);
        ctx.fillStyle = '#ff8a3d';
        ctx.beginPath();
        ctx.ellipse(r * 1.25 + f * 0.6, s * r * 0.38, f, r * 0.16, 0, 0, TAU);
        ctx.fill();
        ctx.fillStyle = '#ffd23f';
        ctx.beginPath();
        ctx.ellipse(r * 1.2 + f * 0.3, s * r * 0.38, f * 0.5, r * 0.09, 0, 0, TAU);
        ctx.fill();
      }
      roundRectPath(ctx, r * 0.35, s * r * 0.38 - r * 0.28, r * 0.95, r * 0.56, 8);
      fillStroke(ctx, '#9aa3b3', 3);
      ctx.fillStyle = '#d6334a';
      ctx.fillRect(r * 0.55, s * r * 0.38 - r * 0.28, r * 0.12, r * 0.56);
    }
  },
  giftSack(ctx, r) {
    ctx.beginPath();
    ctx.ellipse(r * 0.75, 0, r * 0.62, r * 0.85, 0, 0, TAU);
    fillStroke(ctx, '#d6334a', 3);
    ctx.fillStyle = '#ffffff';
    for (let i = 0; i < 3; i++) {
      circlePath(ctx, r * (0.55 + (i % 2) * 0.35), (i - 1) * r * 0.45, 3);
      ctx.fill();
    }
    roundRectPath(ctx, r * 0.25, -r * 0.2, r * 0.25, r * 0.4, 3);
    fillStroke(ctx, '#ffc531', 2);
  },
  wings(ctx, r, time) {
    const flap = Math.sin(time * 4) * 0.15;
    for (const s of [-1, 1]) {
      ctx.save();
      ctx.translate(r * 0.5, s * r * 0.3);
      ctx.rotate(s * (0.5 + flap));
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(r * 0.6, s * r * 1.5, r * 0.2, s * r * 1.9);
      ctx.quadraticCurveTo(r * 0.9, s * r * 1.1, r * 0.9, 0);
      ctx.closePath();
      fillStroke(ctx, '#ffffff', 3);
      ctx.strokeStyle = '#cfe3f5';
      ctx.lineWidth = 2;
      for (const k of [0.5, 0.9, 1.3]) {
        ctx.beginPath();
        ctx.moveTo(r * 0.3, s * r * k);
        ctx.lineTo(r * 0.75, s * r * (k - 0.2));
        ctx.stroke();
      }
      ctx.restore();
    }
  },
};

// ---- Glider canopies ----

function gliderCanopyPath(ctx) {
  ctx.beginPath();
  ctx.moveTo(-50, -40);
  ctx.quadraticCurveTo(0, -84, 50, -40);
  ctx.quadraticCurveTo(0, -56, -50, -40);
  ctx.closePath();
}

function drawGliderCanopy(ctx, id, color, time) {
  if (id === 'bat') {
    ctx.beginPath();
    ctx.moveTo(-54, -44);
    ctx.quadraticCurveTo(-28, -82, 0, -70);
    ctx.quadraticCurveTo(28, -82, 54, -44);
    for (let i = 0; i < 4; i++) ctx.quadraticCurveTo(54 - i * 27 - 13, -56, 54 - (i + 1) * 27, -48 - (i % 2) * 4);
    ctx.closePath();
    fillStroke(ctx, '#3b2a5a', 3);
    ctx.fillStyle = '#ffd23f';
    for (const s of [-1, 1]) {
      circlePath(ctx, s * 7, -66, 2.5);
      ctx.fill();
    }
    return;
  }
  if (id === 'umbrella') {
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, -60);
    ctx.lineTo(0, -24);
    ctx.arc(-5, -24, 5, 0, Math.PI);
    ctx.stroke();
  }
  gliderCanopyPath(ctx);
  const fills = { leaf: '#5fb84a', flame: '#ff6a1a', candy: '#ffffff', rainbow: '#ffffff', umbrella: '#ff6fa5' };
  fillStroke(ctx, fills[id] || color, 3);
  ctx.save();
  gliderCanopyPath(ctx);
  ctx.clip();
  if (id === 'rainbow') {
    const bands = ['#ff4d4d', '#ff8a3d', '#ffd23f', '#5fd25b', '#3aa0ff', '#7a5cff'];
    bands.forEach((c, i) => {
      ctx.fillStyle = c;
      ctx.fillRect(-50 + i * (100 / 6), -90, 100 / 6 + 0.5, 60);
    });
  } else if (id === 'candy') {
    ctx.strokeStyle = '#e0313f';
    ctx.lineWidth = 7;
    ctx.beginPath();
    for (let i = -80; i < 80; i += 18) {
      ctx.moveTo(i, -30);
      ctx.lineTo(i + 40, -90);
    }
    ctx.stroke();
  } else if (id === 'leaf') {
    ctx.strokeStyle = '#3a8a32';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(0, -48);
    ctx.lineTo(0, -80);
    for (const s of [-1, 1]) {
      for (const k of [0.3, 0.6]) {
        ctx.moveTo(0, -55 - k * 15);
        ctx.lineTo(s * 40 * k + s * 8, -50 - k * 10);
      }
    }
    ctx.stroke();
  } else if (id === 'flame') {
    ctx.fillStyle = '#ffd23f';
    for (let i = 0; i < 5; i++) {
      const x = -36 + i * 18;
      const h = 14 + Math.sin(time * 9 + i * 1.7) * 5;
      ctx.beginPath();
      ctx.moveTo(x - 7, -46);
      ctx.quadraticCurveTo(x, -46 - h * 1.6, x + 7, -46);
      ctx.fill();
    }
  } else if (id === 'umbrella') {
    ctx.fillStyle = '#ffffff';
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.moveTo(0, -48);
      ctx.lineTo(-40 + i * 30, -90);
      ctx.lineTo(-28 + i * 30, -90);
      ctx.closePath();
      ctx.fill();
    }
  } else {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.beginPath();
    ctx.moveTo(-18, -58);
    ctx.quadraticCurveTo(0, -66, 18, -58);
    ctx.quadraticCurveTo(0, -60, -18, -58);
    ctx.fill();
  }
  ctx.restore();
  gliderCanopyPath(ctx);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 3;
  ctx.stroke();
}

// ---- Emotes ----

// How the body moves during an emote: a little hop, a spin or a shake.
function emoteMotion(ch, time) {
  const e = ch.emote;
  if (!e) return null;
  const t = time - e.start;
  if (t < 0 || t > EMOTE_TIME) return null;
  const k = t / EMOTE_TIME;
  const fade = Math.min(1, t * 6, (EMOTE_TIME - t) * 6);
  switch (e.id) {
    case 'dance': return { t, k, fade, rot: Math.sin(t * 9) * 0.5, dy: Math.abs(Math.sin(t * 9)) * 6 };
    case 'laugh': return { t, k, fade, rot: 0, dy: 0, dx: Math.sin(t * 40) * 2.5 };
    case 'gg':
    case 'confetti': return { t, k, fade, rot: 0, dy: Math.abs(Math.sin(t * 6)) * 9 };
    default: return { t, k, fade, rot: 0, dy: Math.abs(Math.sin(t * 5)) * 3 };
  }
}

// The speech bubble above the head, plus a few effects drawn around the character.
function drawEmoteBubble(ctx, ch, motion, time) {
  const id = ch.emote.id;
  const r = ch.radius;
  const y = -r - 46 - Math.sin(motion.k * Math.PI) * 4;
  ctx.save();
  ctx.globalAlpha *= motion.fade;
  const pop = motion.t < 0.2 ? 0.6 + motion.t * 2 : 1;
  ctx.translate(0, y);
  ctx.scale(pop, pop);
  roundRectPath(ctx, -24, -20, 48, 38, 12);
  fillStroke(ctx, '#ffffff', 3);
  ctx.beginPath();
  ctx.moveTo(-7, 17);
  ctx.lineTo(0, 28);
  ctx.lineTo(7, 17);
  ctx.closePath();
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(-7, 18);
  ctx.lineTo(0, 28);
  ctx.lineTo(7, 18);
  ctx.stroke();
  drawEmoteIcon(ctx, id, time);
  ctx.restore();
  if (id === 'heart') {
    for (let i = 0; i < 3; i++) {
      const k = (motion.t * 0.8 + i / 3) % 1;
      ctx.globalAlpha = (1 - k) * motion.fade;
      ctx.save();
      ctx.translate(Math.sin(k * 6 + i * 2) * 20 + (i - 1) * 16, -r - k * 50);
      heartPath(ctx, 6);
      fillStroke(ctx, '#ff4f7a', 2);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  } else if (id === 'confetti') {
    const colors = ['#ff4d4d', '#ffd23f', '#3aa0ff', '#5fd25b', '#ff7ad9'];
    for (let i = 0; i < 14; i++) {
      const a = i * 0.9;
      const k = Math.min(1, motion.t * 1.4);
      const px = Math.cos(a) * (20 + k * 50);
      const py = Math.sin(a) * (20 + k * 50) - k * 20 + k * k * 30;
      ctx.globalAlpha = (1 - motion.k) * motion.fade;
      ctx.fillStyle = colors[i % colors.length];
      ctx.fillRect(px - 3, py - 2, 6, 4);
    }
    ctx.globalAlpha = 1;
  }
}

function heartPath(ctx, s) {
  ctx.beginPath();
  ctx.moveTo(0, s * 0.9);
  ctx.bezierCurveTo(-s * 1.6, -s * 0.2, -s * 0.8, -s * 1.4, 0, -s * 0.5);
  ctx.bezierCurveTo(s * 0.8, -s * 1.4, s * 1.6, -s * 0.2, 0, s * 0.9);
  ctx.closePath();
}

// The picture inside the bubble, centred on (0, 0). Also used for shop and locker icons.
function drawEmoteIcon(ctx, id, time) {
  ctx.lineJoin = 'round';
  if (id === 'wave') {
    ctx.save();
    ctx.rotate(Math.sin(time * 10) * 0.35);
    roundRectPath(ctx, -8, -4, 16, 16, 6);
    fillStroke(ctx, '#ffd23f', 2.5);
    for (let i = 0; i < 4; i++) {
      roundRectPath(ctx, -8 + i * 4.2, -15, 3.6, 13, 2);
      fillStroke(ctx, '#ffd23f', 1.5);
    }
    ctx.restore();
  } else if (id === 'heart') {
    heartPath(ctx, 11);
    fillStroke(ctx, '#ff4f7a', 2.5);
  } else if (id === 'laugh' || id === 'gg') {
    drawOutlinedText(ctx, id === 'gg' ? 'GG' : 'HA!', 0, 1, id === 'gg' ? 22 : 18, id === 'gg' ? '#5fd25b' : '#ffd23f', 'center');
  } else if (id === 'dance') {
    ctx.fillStyle = INK;
    for (const [x, y] of [[-7, 6], [7, 2]]) {
      circlePath(ctx, x, y, 4);
      ctx.fill();
      ctx.fillRect(x + 2.5, y - 14, 2.5, 14);
    }
    ctx.fillRect(-4.5, -12, 14, 3);
  } else if (id === 'cool') {
    ctx.fillStyle = INK;
    roundRectPath(ctx, -16, -5, 13, 9, 3);
    ctx.fill();
    roundRectPath(ctx, 3, -5, 13, 9, 3);
    ctx.fill();
    ctx.fillRect(-4, -4, 8, 2.5);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.6)';
    ctx.fillRect(-13, -3, 4, 2);
    ctx.fillRect(6, -3, 4, 2);
  } else if (id === 'confetti') {
    poly(ctx, [[-10, 12], [2, -2], [8, 4]], '#ffd23f');
    const colors = ['#ff4d4d', '#3aa0ff', '#5fd25b', '#ff7ad9'];
    for (let i = 0; i < 6; i++) {
      ctx.fillStyle = colors[i % 4];
      ctx.fillRect(4 + Math.cos(i) * 9, -6 + Math.sin(i * 1.7) * 7, 4, 3);
    }
  }
}

// Sunglasses on the face while the "Too Cool" emote plays.
function drawCoolShades(ctx, ch) {
  const r = ch.radius;
  const side = { x: -Math.sin(ch.aim) * r * 0.32, y: Math.cos(ch.aim) * r * 0.32 };
  const lx = Math.cos(ch.aim) * r * 0.3;
  const ly = Math.sin(ch.aim) * r * 0.3;
  ctx.fillStyle = INK;
  for (const s of [-1, 1]) {
    circlePath(ctx, lx + side.x * s, ly + side.y * s, 6.5);
    ctx.fill();
  }
  ctx.strokeStyle = INK;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(lx - side.x, ly - side.y);
  ctx.lineTo(lx + side.x, ly + side.y);
  ctx.stroke();
}

// ---- Icons for the shop, locker and reward track ----

function drawCosmeticIcon(ctx, item, size, time = performance.now() / 1000) {
  const s = size / 100;
  ctx.save();
  ctx.scale(s, s);
  ctx.lineJoin = 'round';
  if (item.type === 'hat' || item.type === 'backpack') {
    // A little character wearing it, so the size reads right.
    const r = 22;
    ctx.translate(item.type === 'backpack' ? -8 : 0, 0);
    ctx.scale(1.6, 1.6);
    const toon = toonOn(ctx, 'live', 1);
    if (item.type === 'backpack') BACKPACK_DRAW[item.id](toon, r, time, true);
    drawCharacterBody(toon, r, '#ffd23f', null, time);
    if (item.type === 'hat') HAT_DRAW[item.id](toon, r, -0.6, time);
  } else if (item.type === 'glider') {
    ctx.translate(0, 58);
    ctx.scale(1.15, 1.15);
    drawGliderCanopy(ctx, item.id, '#ffd23f', time);
  } else if (item.type === 'melee') {
    drawModelIcon(ctx, { kind: 'melee', meleeId: item.id, tier: 0 }, 88);
  } else if (item.type === 'emote') {
    ctx.scale(2, 2);
    drawEmoteIcon(ctx, item.id, time);
  } else if (item.type === 'skin') {
    const skin = SKINS.find(k => k.id === item.id);
    drawCharacterBody(ctx, 34, skin.color, skin.pattern, time);
  }
  ctx.restore();
}
