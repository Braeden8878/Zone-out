// Every weapon model, drawn from parts with the game's thick outline style. One function per weapon.
// Models point along +x with the grip at the origin; +y is "down" (grips, magazines).
// The same code draws weapons in hand, on the hotbar, in the inventory and on the ground.

const WM = {
  metal: '#4f5563',
  dark: '#2d3039',
  steel: '#7d8696',
  polymer: '#3b3f4a',
  wood: '#a0663a',
  woodDark: '#7a4a26',
  brass: '#e0b04a',
};

// Animation state. reload is -1 when not reloading, otherwise 0..1.
// pump is the recoil (1 right after a shot), charge is the bow draw, spin the minigun barrel angle.
const IDLE_ANIM = { reload: -1, pump: 0, charge: 0, spin: 0, loaded: true, tier: 0 };

// length runs from the grip to the muzzle. bounds is [x0, y0, x1, y1] for fitting icons.
// hands are where the two hands hold it, eject is where casings fly out.
const MODEL_INFO = {
  pistol: { length: 30, muzzle: [31, -6], hands: [[3, 7], [10, 4]], eject: [14, -9], bounds: [-2, -11, 30, 15] },
  revolver: { length: 38, muzzle: [39, -4], hands: [[3, 7], [9, 5]], eject: null, bounds: [-3, -11, 38, 13] },
  smg: { length: 44, muzzle: [45, -2.5], hands: [[5, 6], [24, 4]], eject: [18, -8], bounds: [-17, -10, 44, 21] },
  shotgun: { length: 60, muzzle: [61, -4], hands: [[0, 5], [33, 3]], eject: [10, -6], bounds: [-18, -8, 60, 9] },
  doubleBarrel: { length: 56, muzzle: [57, -2], hands: [[0, 5], [26, 4]], eject: null, bounds: [-18, -8, 56, 9] },
  rifle: { length: 62, muzzle: [63, -1], hands: [[5, 6], [37, 3]], eject: [18, -7], bounds: [-18, -12, 62, 19] },
  burstRifle: { length: 60, muzzle: [61, -1], hands: [[16, 6], [34, 2]], eject: [4, -7], bounds: [-16, -13, 60, 17] },
  minigun: { length: 66, muzzle: [60, 0], hands: [[2, 11], [32, 13]], eject: [8, 4], bounds: [-18, -18, 56, 19] },
  sniper: { length: 78, muzzle: [81, -1], hands: [[3, 5], [40, 2]], eject: [18, -6], bounds: [-18, -17, 80, 11] },
  bow: { length: 30, muzzle: [32, 0], hands: [[12, 0], [4, 0]], eject: null, bounds: [-10, -27, 40, 27] },
  crossbow: { length: 48, muzzle: [44, 0], hands: [[0, 5], [22, 3]], eject: null, bounds: [-14, -21, 44, 21] },
  rocket: { length: 66, muzzle: [66, -1], hands: [[6, 10], [26, 9]], eject: null, bounds: [-22, -15, 70, 13] },
  giftLauncher: { length: 56, muzzle: [57, 0], hands: [[6, 12], [30, 10]], eject: null, bounds: [-4, -16, 58, 16] },
  snowballLauncher: { length: 54, muzzle: [55, 0], hands: [[4, 10], [30, 8]], eject: null, bounds: [-6, -24, 54, 16] },
  hiveLauncher: { length: 54, muzzle: [56, 0], hands: [[4, 10], [28, 8]], eject: null, bounds: [-6, -10, 56, 16] },
  stinger: { length: 48, muzzle: [49, 0], hands: [[4, 8], [24, 5]], eject: null, bounds: [-6, -22, 48, 16] },
  stormCaller: { length: 54, muzzle: [57, -2], hands: [[2, 7], [30, 3]], eject: null, bounds: [-17, -22, 58, 16] },
  singularity: { length: 56, muzzle: [57, -1], hands: [[2, 10], [36, 8]], eject: null, bounds: [-12, -18, 57, 19] },
  devSniper: { length: 84, muzzle: [88, 0], hands: [[3, 6], [40, 4]], eject: [20, -7], bounds: [-22, -19, 88, 15] },
  railgun: { length: 70, muzzle: [72, -0.5], hands: [[2, 7], [40, 5]], eject: null, bounds: [-20, -18, 72, 16] },
  hatchet: { length: 46, muzzle: [46, 0], hands: [[4, 0], [14, 0]], eject: null, bounds: [0, -15, 49, 8] },
  shovel: { length: 52, muzzle: [52, 0], hands: [[2, 0], [20, 0]], eject: null, bounds: [-9, -10, 55, 10] },
  candyCane: { length: 48, muzzle: [48, 0], hands: [[4, 0], [16, 0]], eject: null, bounds: [-2, -18, 50, 5] },
  mallet: { length: 50, muzzle: [50, 0], hands: [[4, 0], [16, 0]], eject: null, bounds: [-2, -14, 51, 14] },
  paddle: { length: 54, muzzle: [54, 0], hands: [[3, 0], [16, 0]], eject: null, bounds: [-4, -11, 57, 11] },
  crowbar: { length: 50, muzzle: [50, 0], hands: [[4, 0], [16, 0]], eject: null, bounds: [-6, -4, 52, 13] },
  pickaxe: { length: 48, muzzle: [48, 0], hands: [[4, 0], [16, 0]], eject: null, bounds: [-2, -20, 50, 20] },
  rollingPin: { length: 50, muzzle: [50, 0], hands: [[4, 0], [16, 0]], eject: null, bounds: [-8, -8, 55, 8] },
  frypan: { length: 48, muzzle: [48, 0], hands: [[3, 0], [14, 0]], eject: null, bounds: [-2, -17, 56, 17] },
  lollipop: { length: 50, muzzle: [50, 0], hands: [[4, 0], [16, 0]], eject: null, bounds: [-2, -17, 58, 17] },
  toySword: { length: 54, muzzle: [54, 0], hands: [[2, 0], [10, 0]], eject: null, bounds: [-6, -12, 58, 12] },
  wrench: { length: 50, muzzle: [50, 0], hands: [[4, 0], [16, 0]], eject: null, bounds: [-2, -13, 54, 13] },
  guitar: { length: 54, muzzle: [54, 0], hands: [[18, 0], [30, 0]], eject: null, bounds: [-2, -18, 60, 18] },
  frag: { length: 10, muzzle: [8, 0], hands: [[0, 0], [0, 0]], eject: null, bounds: [-10, -14, 9, 11] },
  smoke: { length: 10, muzzle: [8, 0], hands: [[0, 0], [0, 0]], eject: null, bounds: [-8, -13, 8, 11] },
};

// A rounded part with shading on its lower side and a highlight line on top.
function piece(ctx, x, y, w, h, color, r = 2) {
  roundRectPath(ctx, x, y, w, h, Math.min(r, w / 2, h / 2));
  ctx.fillStyle = color;
  ctx.fill();
  ctx.fillStyle = 'rgba(0, 0, 0, 0.2)';
  ctx.fillRect(x + 1, y + h * 0.62, w - 2, h * 0.38 - 1);
  if (h > 3 && w > 3) {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.3)';
    ctx.fillRect(x + Math.min(3, w * 0.2), y + 1.4, w - Math.min(6, w * 0.4), Math.max(1.2, h * 0.16));
  }
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = INK;
  ctx.stroke();
}

function poly(ctx, points, color) {
  ctx.beginPath();
  ctx.moveTo(points[0][0], points[0][1]);
  for (let i = 1; i < points.length; i++) ctx.lineTo(points[i][0], points[i][1]);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = INK;
  ctx.stroke();
}

// A thick outlined line, for wire stocks, limbs and handles.
function rod(ctx, x0, y0, x1, y1, width, color) {
  ctx.lineCap = 'round';
  ctx.strokeStyle = INK;
  ctx.lineWidth = width + 3;
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.stroke();
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke();
  ctx.lineCap = 'butt';
}

// Rarity accent. Epic and Legendary parts glow softly.
function accentPiece(ctx, x, y, w, h, c, r = 1) {
  if (c.tier >= 3) {
    ctx.save();
    ctx.shadowColor = c.accent;
    ctx.shadowBlur = 9;
    roundRectPath(ctx, x, y, w, h, r);
    ctx.fillStyle = c.accent;
    ctx.fill();
    ctx.restore();
  }
  piece(ctx, x, y, w, h, c.accent, r);
}

// Magazine reload: it drops out, is gone for a moment, then slides back in.
// `dir` -1 pulls the part out upwards instead (energy cells on top).
function withMagazine(ctx, a, draw, dir = 1) {
  let y = 0;
  let alpha = 1;
  const r = a.reload;
  if (r >= 0 && r < 0.35) {
    y = (r / 0.35) * 16;
    alpha = 1 - r / 0.35;
  } else if (r >= 0.35 && r < 0.55) {
    alpha = 0;
  } else if (r >= 0.55) {
    const k = (r - 0.55) / 0.45;
    y = (1 - k) * 14;
    alpha = Math.min(1, k * 2);
  }
  if (alpha <= 0) return;
  const before = ctx.globalAlpha;
  ctx.globalAlpha = before * alpha;
  ctx.save();
  ctx.translate(0, y * dir);
  draw();
  ctx.restore();
  ctx.globalAlpha = before;
}

// Mythic specials glow and shimmer; this is their slow pulse, 0..1.
function mythicPulse() {
  return 0.5 + Math.sin(performance.now() / 180) * 0.5;
}

function triggerGuard(ctx, x, y, r) {
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(x, y, r, 0.1, Math.PI - 0.1);
  ctx.stroke();
}

const WEAPON_MODELS = {
  pistol(ctx, c, a) {
    withMagazine(ctx, a, () => {
      piece(ctx, 1.5, 2, 5.5, 11, WM.dark);
      accentPiece(ctx, 0.5, 12, 7.5, 3, c);
    });
    poly(ctx, [[1, -1], [9, -1], [7, 12.5], [-1, 12]], WM.polymer);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
    ctx.lineWidth = 1;
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.moveTo(1.5 + i * 0.3, 3 + i * 3);
      ctx.lineTo(7 - i * 0.3, 3 + i * 3);
      ctx.stroke();
    }
    triggerGuard(ctx, 12, 1, 3.5);
    piece(ctx, -1, -4.5, 24, 6, WM.metal);
    const slide = -a.pump * 4;
    piece(ctx, -2 + slide, -10, 31, 6.5, WM.dark);
    ctx.fillStyle = c.accent;
    ctx.fillRect(10 + slide, -8, 9, 2);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.3)';
    ctx.lineWidth = 1;
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.moveTo(1 + slide + i * 2, -9);
      ctx.lineTo(1 + slide + i * 2, -5);
      ctx.stroke();
    }
    piece(ctx, 25 + slide, -12, 2.5, 3, WM.dark, 1);
    piece(ctx, 0 + slide, -12, 3, 3, WM.dark, 1);
  },

  revolver(ctx, c, a) {
    poly(ctx, [[0, -1], [8, -1], [7, 6], [5, 12.5], [-2.5, 12], [-1, 5]], WM.wood);
    circlePath(ctx, 3, 6, 2);
    ctx.fillStyle = c.accent;
    ctx.fill();
    triggerGuard(ctx, 10, 1, 3.5);
    poly(ctx, [[-2, -5], [0, -10.5], [3, -10], [3, -5]], WM.dark);
    piece(ctx, -1, -7, 18, 8, WM.metal);
    piece(ctx, 16, -7.5, 22, 6, WM.metal);
    piece(ctx, 16, -10, 21, 3, WM.dark, 1);
    piece(ctx, 33, -12, 2.5, 3, WM.dark, 1);
    // The cylinder swings out during a reload and fresh rounds go in.
    const out = a.reload >= 0 ? Math.sin(a.reload * Math.PI) * 7 : 0;
    piece(ctx, 6, -8.5 + out, 11, 11, WM.steel, 3);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.5;
    for (const fy of [-5.5, -2.5, 0.5]) {
      ctx.beginPath();
      ctx.moveTo(8, fy + out);
      ctx.lineTo(15, fy + out);
      ctx.stroke();
    }
    if (a.reload >= 0) {
      const shown = Math.floor(a.reload * 4);
      ctx.fillStyle = WM.brass;
      for (let i = 0; i < Math.min(3, shown); i++) {
        circlePath(ctx, 8.5 + i * 3, -3 + out, 1.4);
        ctx.fill();
      }
    }
    ctx.fillStyle = c.accent;
    ctx.fillRect(20, -6, 12, 1.8);
  },

  smg(ctx, c, a) {
    rod(ctx, -15, -5, 0, -5, 2, WM.steel);
    rod(ctx, -15, 4, 0, 1, 2, WM.steel);
    piece(ctx, -18, -7, 4, 13, WM.dark, 1);
    withMagazine(ctx, a, () => {
      piece(ctx, 15, 3, 6, 16, WM.dark);
      accentPiece(ctx, 14, 17.5, 8, 3, c);
    });
    poly(ctx, [[3, 2], [9, 2], [7, 13], [1, 12]], WM.polymer);
    triggerGuard(ctx, 11.5, 3, 3);
    piece(ctx, -1, -7, 30, 11, WM.metal, 3);
    ctx.fillStyle = c.accent;
    ctx.fillRect(4, -2.5, 10, 2);
    piece(ctx, 3, -10.5, 22, 3.5, WM.dark, 1);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.25)';
    for (let i = 0; i < 5; i++) ctx.fillRect(5 + i * 4, -10, 1.5, 2);
    ctx.fillStyle = INK;
    ctx.fillRect(16, -6, 6, 2);
    piece(ctx, 28, -5, 11, 5, WM.dark);
    piece(ctx, 37, -6.5, 7, 8, WM.dark, 2);
  },

  shotgun(ctx, c, a) {
    poly(ctx, [[-16, -4], [2, -5], [2, 5], [-4, 6], [-16, 8.5]], WM.wood);
    piece(ctx, -19, -5.5, 3.5, 14.5, WM.dark, 1);
    piece(ctx, -9, -4.5, 3, 12, c.accent, 1);
    triggerGuard(ctx, 6, 4, 3);
    piece(ctx, 1, -6, 18, 10, WM.metal, 2);
    ctx.fillStyle = INK;
    ctx.fillRect(7, -4, 7, 2.5);
    piece(ctx, 18, -2, 32, 4.5, WM.metal, 2);
    piece(ctx, 18, -6.5, 42, 4.5, WM.dark, 1);
    circlePath(ctx, 58, -7.5, 1.5);
    ctx.fillStyle = WM.brass;
    ctx.fill();
    // The pump racks back after every shot.
    const pump = a.pump * 7;
    piece(ctx, 27 - pump, -3.5, 16, 7.5, WM.wood, 3);
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.35)';
    ctx.lineWidth = 1;
    for (let i = 0; i < 4; i++) {
      ctx.beginPath();
      ctx.moveTo(30 - pump + i * 3, -2.5);
      ctx.lineTo(30 - pump + i * 3, 3);
      ctx.stroke();
    }
    if (a.reload >= 0) {
      const k = (a.reload * 5) % 1;
      piece(ctx, 8, lerp(15, 3, k), 7, 4, '#d94a3a', 1);
      ctx.fillStyle = WM.brass;
      ctx.fillRect(8, lerp(15, 3, k), 2, 4);
    }
  },

  doubleBarrel(ctx, c, a) {
    poly(ctx, [[-16, -3], [4, -4], [4, 5], [-2, 5.5], [-16, 8.5]], WM.wood);
    piece(ctx, -19, -4.5, 3.5, 14, WM.dark, 1);
    triggerGuard(ctx, 7, 4, 3);
    piece(ctx, 3, -6, 14, 10, WM.steel, 2);
    ctx.strokeStyle = c.accent;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(5, -1);
    ctx.quadraticCurveTo(10, -5, 14, -1);
    ctx.quadraticCurveTo(10, 3, 5, -1);
    ctx.stroke();
    // Breaks open at the hinge for the reload, shells go in, then it snaps shut.
    const open = a.reload >= 0 ? Math.sin(Math.min(1, a.reload * 1.1) * Math.PI) * 0.4 : 0;
    ctx.save();
    ctx.translate(16, 3);
    ctx.rotate(open);
    ctx.translate(-16, -3);
    piece(ctx, 18, -1, 16, 6.5, WM.wood, 2);
    piece(ctx, 16, -7.5, 40, 5, WM.dark, 1);
    piece(ctx, 16, -2.5, 40, 5, WM.dark, 1);
    piece(ctx, 44, -8.5, 3, 11.5, c.accent, 1);
    if (a.reload > 0.45) {
      ctx.fillStyle = '#d94a3a';
      circlePath(ctx, 17.5, -5, 2);
      ctx.fill();
      circlePath(ctx, 17.5, 0, 2);
      ctx.fill();
    }
    ctx.restore();
  },

  rifle(ctx, c, a) {
    piece(ctx, -17, -5, 16, 10, WM.polymer, 2);
    piece(ctx, -19, -6, 3.5, 12, WM.dark, 1);
    piece(ctx, -2, -3, 4, 5, WM.dark, 1);
    withMagazine(ctx, a, () => {
      poly(ctx, [[14, 3], [21, 3], [24.5, 17], [17.5, 18]], WM.dark);
      accentPiece(ctx, 16.5, 16, 9, 3, c);
    });
    poly(ctx, [[4, 3], [10, 3], [8, 13], [2, 12]], WM.polymer);
    triggerGuard(ctx, 12.5, 3.5, 3);
    piece(ctx, 0, -7, 30, 11, WM.metal, 2);
    ctx.fillStyle = c.accent;
    ctx.fillRect(21, -5, 6, 2);
    ctx.fillStyle = INK;
    ctx.fillRect(15, -5, 6, 2.5);
    piece(ctx, 6, -12, 14, 4.5, WM.dark, 1);
    piece(ctx, 29, -6, 19, 9, WM.dark, 2);
    ctx.fillStyle = '#5a6070';
    for (let i = 0; i < 3; i++) {
      circlePath(ctx, 33 + i * 5, -1.5, 1.3);
      ctx.fill();
    }
    piece(ctx, 44, -11, 3, 5, WM.dark, 1);
    piece(ctx, 47, -3.5, 11, 4, WM.dark, 1);
    piece(ctx, 56, -4.5, 6, 6, WM.dark, 1);
  },

  burstRifle(ctx, c, a) {
    withMagazine(ctx, a, () => {
      piece(ctx, -4, 3, 8, 13, WM.dark);
      accentPiece(ctx, -5, 14.5, 10, 3, c);
    });
    poly(ctx, [[14, 3], [20, 3], [18, 14], [12, 13]], WM.polymer);
    poly(ctx, [[-15, -6], [36, -7.5], [41, -3], [41, 4], [-10, 6], [-16, 2]], '#6c7585');
    ctx.fillStyle = 'rgba(255, 255, 255, 0.28)';
    ctx.fillRect(-12, -5, 46, 1.5);
    ctx.fillStyle = c.accent;
    ctx.fillRect(-6, 0, 32, 2);
    for (let i = 0; i < 3; i++) {
      circlePath(ctx, 2 + i * 4.5, -3.5, 1.6);
      ctx.fillStyle = a.loaded ? '#ffffff' : '#555a66';
      ctx.fill();
    }
    piece(ctx, 13, -13, 12, 6, WM.dark, 1);
    ctx.fillStyle = '#ff4d4d';
    ctx.fillRect(23, -11.5, 1.8, 3);
    piece(ctx, 40, -3, 16, 4, WM.dark, 1);
    piece(ctx, 54, -4.5, 6, 7, WM.dark, 1);
  },

  minigun(ctx, c, a) {
    piece(ctx, -6, 9, 18, 10, WM.metal, 2);
    ctx.fillStyle = c.accent;
    ctx.fillRect(-4, 12, 14, 2.5);
    ctx.fillStyle = WM.brass;
    for (let i = 0; i < 4; i++) ctx.fillRect(2 + i * 3.5, 4 + Math.sin(i + a.spin) * 0.6, 2, 5);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 5.5;
    ctx.beginPath();
    ctx.moveTo(-6, -10);
    ctx.quadraticCurveTo(1, -22, 8, -10);
    ctx.stroke();
    ctx.strokeStyle = WM.steel;
    ctx.lineWidth = 3;
    ctx.stroke();
    piece(ctx, -18, -7, 5, 14, WM.metal, 1);
    piece(ctx, -14, -10, 24, 20, WM.dark, 4);
    ctx.fillStyle = c.accent;
    ctx.fillRect(-10, -2, 16, 2.5);
    // Three barrels rotating: they swap height and the one at the back is drawn first.
    const barrels = [0, 1, 2].map(i => {
      const ang = a.spin + (i * TAU) / 3;
      return { y: Math.sin(ang) * 6.5, depth: Math.cos(ang) };
    }).sort((p, q) => p.depth - q.depth);
    for (const b of barrels) piece(ctx, 10, b.y - 2.5, 46, 5, shade(WM.steel, (b.depth - 1) * 0.25), 1);
    piece(ctx, 25, -11, 4.5, 22, WM.dark, 1);
    piece(ctx, 50, -10.5, 6, 21, WM.dark, 1);
    piece(ctx, 30, 9, 5, 10, WM.polymer, 1);
  },

  sniper(ctx, c, a) {
    poly(ctx, [[-18, -5], [10, -5], [10, 4], [4, 4], [0, 10], [-6, 10], [-10, 4], [-18, 6.5]], WM.wood);
    piece(ctx, -20, -6, 3.5, 13, WM.dark, 1);
    withMagazine(ctx, a, () => {
      piece(ctx, 16, 3, 8, 6, WM.dark, 1);
      accentPiece(ctx, 15.5, 7.5, 9, 2.5, c);
    });
    triggerGuard(ctx, 9, 4, 3);
    piece(ctx, 8, -6, 23, 9, WM.metal, 2);
    piece(ctx, 30, -3.5, 46, 4.5, WM.dark, 1);
    piece(ctx, 74, -5.5, 7, 9, WM.dark, 1);
    rod(ctx, 50, 1, 64, 4, 1.5, WM.steel);
    const bolt = -a.pump * 6;
    rod(ctx, 15 + bolt, -2, 13 + bolt, 6, 1.5, WM.steel);
    circlePath(ctx, 13 + bolt, 7, 2.5);
    fillStroke(ctx, WM.dark, 2);
    piece(ctx, 12, -11, 3, 6, WM.dark, 1);
    piece(ctx, 25, -11, 3, 6, WM.dark, 1);
    piece(ctx, 6, -16.5, 28, 7, WM.dark, 3);
    piece(ctx, 32, -17.5, 6, 9, WM.dark, 2);
    accentPiece(ctx, 18, -17, 3, 8, c);
    ctx.fillStyle = '#7cd3ff';
    ctx.fillRect(36, -15.5, 1.6, 5);
  },

  bow(ctx, c, a) {
    const pull = a.charge * 14;
    const nock = 5 - pull;
    for (const s of [-1, 1]) {
      ctx.strokeStyle = INK;
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.moveTo(12, s * 5);
      ctx.quadraticCurveTo(19, s * 17, 5 - pull * 0.3, s * 26);
      ctx.stroke();
      ctx.strokeStyle = WM.wood;
      ctx.lineWidth = 4;
      ctx.stroke();
    }
    ctx.strokeStyle = '#f2ead8';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(5 - pull * 0.3, -26);
    ctx.lineTo(nock, 0);
    ctx.lineTo(5 - pull * 0.3, 26);
    ctx.stroke();
    piece(ctx, 9.5, -7, 6, 14, WM.woodDark, 2);
    piece(ctx, 9.5, -3, 6, 6, c.accent, 1);
    // The arrow is nocked during the reload, then rides back with the string.
    const showArrow = a.loaded || a.reload >= 0;
    if (!showArrow) return;
    const k = a.reload >= 0 ? a.reload : 1;
    const before = ctx.globalAlpha;
    ctx.globalAlpha = before * Math.min(1, k * 1.6);
    ctx.save();
    ctx.translate(0, (1 - k) * 10);
    rod(ctx, nock, 0, nock + 32, 0, 1.8, WM.wood);
    poly(ctx, [[nock + 31, -3.2], [nock + 38, 0], [nock + 31, 3.2]], WM.steel);
    poly(ctx, [[nock + 1, 0], [nock + 6, -4], [nock + 8, -0.5]], c.accent);
    poly(ctx, [[nock + 1, 0], [nock + 6, 4], [nock + 8, 0.5]], c.accent);
    ctx.restore();
    ctx.globalAlpha = before;
  },

  crossbow(ctx, c, a) {
    piece(ctx, -13, -4, 31, 8, WM.wood, 2);
    piece(ctx, -15, -5, 3.5, 10, WM.dark, 1);
    poly(ctx, [[0, 3], [6, 3], [4, 12], [-2, 11]], WM.woodDark);
    triggerGuard(ctx, 8, 3.5, 2.5);
    piece(ctx, 14, -3, 23, 4.5, WM.dark, 1);
    piece(ctx, 6, -10, 12, 5, WM.dark, 1);
    // The string is cranked back during the reload and stays cocked while loaded.
    const cocked = a.reload >= 0 ? a.reload : a.loaded ? 1 : 0;
    const latch = lerp(29, 14, cocked);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(30, -20);
    ctx.quadraticCurveTo(38, 0, 30, 20);
    ctx.stroke();
    ctx.strokeStyle = WM.steel;
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.strokeStyle = '#f2ead8';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(30, -20);
    ctx.lineTo(latch, 0);
    ctx.lineTo(30, 20);
    ctx.stroke();
    circlePath(ctx, -4, 6, 3.5);
    fillStroke(ctx, WM.steel, 2);
    ctx.save();
    ctx.translate(-4, 6);
    ctx.rotate((a.reload >= 0 ? a.reload : 0) * TAU * 2);
    ctx.fillStyle = INK;
    ctx.fillRect(-3.5, -0.6, 7, 1.2);
    ctx.restore();
    if (cocked >= 0.98) {
      rod(ctx, 14, -1, 40, -1, 1.8, WM.steel);
      poly(ctx, [[39, -3.5], [45, -1], [39, 1.5]], WM.dark);
      poly(ctx, [[15, -1], [19, -4.5], [21, -1]], c.accent);
    }
  },

  rocket(ctx, c, a) {
    poly(ctx, [[-16, -8], [-23, -11.5], [-23, 10.5], [-16, 6]], WM.dark);
    poly(ctx, [[5, 6], [11, 6], [9, 13], [3, 12.5]], WM.polymer);
    poly(ctx, [[24, 6], [30, 6], [28, 12], [22, 11.5]], WM.polymer);
    piece(ctx, -17, -8, 74, 14, '#5f6f3c', 4);
    piece(ctx, -2, -8.5, 3, 15, WM.dark, 1);
    piece(ctx, 40, -8.5, 3, 15, WM.dark, 1);
    ctx.fillStyle = c.accent;
    ctx.fillRect(10, -5.5, 22, 2.2);
    ctx.fillStyle = '#ffd23f';
    for (let i = 0; i < 3; i++) ctx.fillRect(46 + i * 3, -7, 1.5, 12);
    piece(ctx, 8, -15, 11, 7, WM.dark, 1);
    ctx.fillStyle = '#7cd3ff';
    ctx.fillRect(17, -13.5, 1.6, 4);
    // The warhead pokes out of the front when loaded and slides in during the reload.
    const showRocket = a.reload > 0.4 || (a.reload < 0 && a.loaded);
    if (showRocket) {
      const slide = a.reload > 0.4 ? (1 - (a.reload - 0.4) / 0.6) * 18 : 0;
      piece(ctx, 55 + slide, -5.5, 7, 9, shade(c.accent, -0.2), 1);
      poly(ctx, [[61 + slide, -5.5], [70 + slide, -1], [61 + slide, 3.5]], c.accent);
    }
    piece(ctx, 54, -10, 6, 18, WM.dark, 1);
  },

  giftLauncher(ctx, c, a) {
    poly(ctx, [[6, 8], [12, 8], [10, 16], [4, 15]], WM.polymer);
    poly(ctx, [[27, 8], [33, 8], [31, 14], [25, 13.5]], WM.polymer);
    piece(ctx, -4, -9, 52, 18, '#d6334a', 5);
    piece(ctx, 18, -9.5, 6, 19, '#ffd23f', 1);
    piece(ctx, 2, -9.5, 4, 19, c.accent, 1);
    ctx.fillStyle = '#ffd23f';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.ellipse(21 + s * 5, -12, 5, 3.5, s * 0.5, 0, TAU);
      ctx.fill();
      ctx.stroke();
    }
    if (a.loaded || a.reload > 0.5) {
      const slide = a.reload > 0.5 ? (1 - (a.reload - 0.5) * 2) * 10 : 0;
      piece(ctx, 50 + slide, -5.5, 9, 11, '#2f7a55', 2);
      ctx.fillStyle = '#ffd23f';
      ctx.fillRect(53.5 + slide, -5.5, 2, 11);
    }
    piece(ctx, 46, -11, 8, 22, WM.dark, 2);
  },

  snowballLauncher(ctx, c, a) {
    poly(ctx, [[4, 6], [10, 6], [8, 15], [2, 14]], WM.polymer);
    piece(ctx, -6, -6, 40, 12, '#7fb4e0', 4);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.fillRect(0, -3, 3, 2);
    ctx.fillRect(14, 1, 5, 1.5);
    piece(ctx, 26, -6.5, 3, 13, c.accent, 1);
    piece(ctx, 32, -7, 18, 14, '#a7d3f2', 4);
    piece(ctx, 48, -8, 5, 16, WM.dark, 2);
    // A clear hopper of snowballs that refills during the reload.
    circlePath(ctx, 12, -14, 9);
    fillStroke(ctx, 'rgba(231, 244, 255, 0.9)', 2.5);
    const fill = a.reload >= 0 ? a.reload : a.loaded ? 1 : 0.2;
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#9cc4e4';
    ctx.lineWidth = 1;
    const balls = [[9, -11], [15, -11], [12, -16], [8, -17], [16, -17]];
    balls.slice(0, Math.ceil(fill * balls.length)).forEach(([bx, by]) => {
      circlePath(ctx, bx, by, 2.8);
      ctx.fill();
      ctx.stroke();
    });
  },

  hiveLauncher(ctx, c, a) {
    poly(ctx, [[4, 6], [10, 6], [8, 15], [2, 14]], WM.woodDark);
    piece(ctx, -6, -7, 44, 14, '#8a5a2b', 5);
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.3)';
    ctx.lineWidth = 1.2;
    for (let i = 0; i < 4; i++) {
      ctx.beginPath();
      ctx.moveTo(i * 9, -5);
      ctx.quadraticCurveTo(i * 9 + 3, 0, i * 9, 5);
      ctx.stroke();
    }
    piece(ctx, 10, -7.5, 3, 15, c.accent, 1);
    ctx.fillStyle = '#f2b632';
    for (const [dx, dy] of [[20, 8], [27, 9.5], [6, 8.5]]) {
      ctx.beginPath();
      ctx.ellipse(dx, dy, 1.6, 2.4, 0, 0, TAU);
      ctx.fill();
    }
    if (a.loaded || a.reload > 0.5) {
      const slide = a.reload > 0.5 ? (1 - (a.reload - 0.5) * 2) * 12 : 0;
      ctx.beginPath();
      ctx.ellipse(45 + slide, 0, 10, 9, 0, 0, TAU);
      fillStroke(ctx, '#f2b632', 2.5);
      ctx.strokeStyle = '#8a5a2b';
      ctx.lineWidth = 2;
      for (const bx of [-5, 0, 5]) {
        ctx.beginPath();
        ctx.moveTo(45 + slide + bx, -8 + Math.abs(bx) * 0.3);
        ctx.lineTo(45 + slide + bx, 8 - Math.abs(bx) * 0.3);
        ctx.stroke();
      }
    }
    piece(ctx, 36, -9, 5, 18, WM.dark, 2);
  },

  stinger(ctx, c, a) {
    withMagazine(ctx, a, () => {
      piece(ctx, 8, 3, 6, 11, WM.dark, 1);
      accentPiece(ctx, 7, 12.5, 8, 3, c);
    });
    poly(ctx, [[2, 3], [8, 3], [6, 13], [0, 12]], '#b8873e');
    piece(ctx, -5, -5, 34, 10, '#d9b26a', 4);
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.28)';
    ctx.lineWidth = 1.2;
    for (let i = 0; i < 4; i++) {
      ctx.beginPath();
      ctx.moveTo(6 + i * 5, -4);
      ctx.lineTo(6 + i * 5, 4);
      ctx.stroke();
    }
    // The curled scorpion tail arches over the top and points its stinger forward.
    const tail = [[-2, -6], [-3, -12], [1, -17], [7, -20], [14, -20], [19, -17]];
    tail.forEach(([tx, ty], i) => {
      circlePath(ctx, tx, ty, 4 - i * 0.35);
      fillStroke(ctx, '#b8873e', 2);
    });
    poly(ctx, [[19, -20], [27, -16], [19, -13.5]], '#3b2a1e');
    circlePath(ctx, 3, -1, 2);
    ctx.fillStyle = c.accent;
    ctx.fill();
    piece(ctx, 28, -2.5, 20, 5, WM.dark, 1);
    ctx.fillStyle = '#8fcf4a';
    ctx.fillRect(45, -1.2, 3, 2.4);
  },

  // Tesla coils wrapped round the barrel and a glowing energy cell on top.
  stormCaller(ctx, c, a) {
    poly(ctx, [[-1, 4], [7, 4], [5, 14], [-3, 14]], WM.dark);
    triggerGuard(ctx, 8, 5, 3);
    piece(ctx, -16, -6, 13, 9, WM.dark, 3);
    piece(ctx, -4, -8, 34, 14, '#3a3550', 4);
    accentPiece(ctx, -2, 1, 30, 3, c);
    piece(ctx, 28, -4.5, 22, 7, WM.steel, 2);
    for (let i = 0; i < 4; i++) piece(ctx, 30 + i * 5, -8, 3.2, 14, '#d98a3a', 1.5);
    rod(ctx, 49, -4, 56, -8, 2.5, WM.dark);
    rod(ctx, 49, 1, 56, 5, 2.5, WM.dark);
    const glow = a.pump > 0.2 ? 1 : mythicPulse() * 0.6;
    ctx.save();
    ctx.shadowColor = '#9fe8ff';
    ctx.shadowBlur = 10 * glow;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(56, -8);
    ctx.lineTo(53, -4);
    ctx.lineTo(57, -2);
    ctx.lineTo(54, 1.5);
    ctx.lineTo(56, 5);
    ctx.globalAlpha = 0.4 + glow * 0.6;
    ctx.stroke();
    ctx.restore();
    withMagazine(ctx, a, () => {
      piece(ctx, 4, -16, 16, 8, WM.dark, 2);
      ctx.save();
      ctx.shadowColor = '#9fe8ff';
      ctx.shadowBlur = 8;
      ctx.fillStyle = `rgba(159, 232, 255, ${0.6 + mythicPulse() * 0.4})`;
      ctx.fillRect(6.5, -14, 11, 4);
      ctx.restore();
    }, -1);
  },

  // A round chamber with a tiny black hole spinning inside it.
  singularity(ctx, c, a) {
    poly(ctx, [[-1, 6], [7, 6], [5, 17], [-3, 17]], WM.dark);
    poly(ctx, [[30, 6], [36, 6], [35, 15], [30, 15]], WM.dark);
    piece(ctx, -11, -8, 26, 16, '#2b2340', 5);
    accentPiece(ctx, -8, -3, 20, 3, c);
    piece(ctx, 30, -7, 22, 12, '#3b3150', 3);
    piece(ctx, 50, -9, 7, 16, WM.dark, 2);
    circlePath(ctx, 22, -1, 13);
    fillStroke(ctx, '#1a1026', 3);
    const spin = performance.now() / 250;
    const core = a.reload >= 0 ? 6 * a.reload : 6;
    ctx.save();
    ctx.shadowColor = '#b77dff';
    ctx.shadowBlur = 10;
    ctx.strokeStyle = '#b77dff';
    ctx.lineWidth = 2;
    for (let i = 0; i < 2; i++) {
      ctx.beginPath();
      ctx.arc(22, -1, 9, spin + i * Math.PI, spin + i * Math.PI + 1.8);
      ctx.stroke();
    }
    ctx.restore();
    if (core > 0.5) {
      circlePath(ctx, 22, -1, core);
      ctx.fillStyle = '#0c0614';
      ctx.fill();
      ctx.strokeStyle = '#d9b8ff';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
    ctx.strokeStyle = c.accent;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(22, -1, 15.5, -2.4, -0.7);
    ctx.stroke();
  },

  // Twin rails with a charged strip between them, a scope and a battery underneath.
  railgun(ctx, c, a) {
    poly(ctx, [[-20, -6], [-4, -7], [-4, 5], [-12, 5], [-20, 8]], WM.dark);
    poly(ctx, [[-1, 5], [7, 5], [5, 15], [-3, 15]], WM.dark);
    triggerGuard(ctx, 9, 6, 3);
    withMagazine(ctx, a, () => {
      piece(ctx, 12, 4, 11, 8, WM.dark, 2);
      accentPiece(ctx, 13, 9, 9, 2.5, c);
    });
    piece(ctx, -5, -8, 33, 14, '#dfe3ec', 4);
    accentPiece(ctx, -2, -2, 26, 3, c);
    const charge = a.pump > 0.1 ? 1 : 0.35 + mythicPulse() * 0.4;
    ctx.save();
    ctx.shadowColor = '#7cf3ff';
    ctx.shadowBlur = 12 * charge;
    ctx.fillStyle = `rgba(124, 243, 255, ${charge})`;
    ctx.fillRect(28, -3.5, 42, 5);
    ctx.restore();
    piece(ctx, 26, -9, 46, 5, WM.steel, 1.5);
    piece(ctx, 26, 2, 46, 5, WM.steel, 1.5);
    piece(ctx, 38, -11, 4, 20, WM.dark, 1);
    piece(ctx, 56, -11, 4, 20, WM.dark, 1);
    piece(ctx, 3, -16, 22, 6, WM.dark, 3);
    piece(ctx, 23, -17, 5, 8, WM.dark, 2);
    ctx.fillStyle = '#7cf3ff';
    ctx.fillRect(25.5, -15.5, 1.6, 5);
  },

  hatchet(ctx) {
    piece(ctx, 0, -2.5, 42, 5, WM.wood, 2);
    piece(ctx, 0, -3, 12, 6, '#3b3f4a', 2);
    poly(ctx, [[34, -4], [42, -14], [48, -12.5], [46, 5], [42, 7], [34, 3]], WM.steel);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.7)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(46.5, -11);
    ctx.lineTo(45, 4);
    ctx.stroke();
  },

  shovel(ctx) {
    ctx.strokeStyle = INK;
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.ellipse(-4, 0, 5, 7, 0, 0, TAU);
    ctx.stroke();
    ctx.strokeStyle = WM.woodDark;
    ctx.lineWidth = 3;
    ctx.stroke();
    piece(ctx, 0, -2.5, 40, 5, WM.wood, 2);
    piece(ctx, 34, -3.5, 6, 7, WM.steel, 1);
    poly(ctx, [[38, -8], [47, -9.5], [55, 0], [47, 9.5], [38, 8]], WM.steel);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.6)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(41, -6);
    ctx.lineTo(51, -1);
    ctx.stroke();
  },

  candyCane(ctx) {
    const path = () => {
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(38, 0);
      ctx.arc(38, -8, 8, Math.PI / 2, -Math.PI / 2, true);
      ctx.lineTo(34, -16);
    };
    ctx.lineCap = 'round';
    path();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 11;
    ctx.stroke();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 7;
    ctx.stroke();
    // Butt caps on the dashes so the red stripes don't merge into a solid line.
    ctx.lineCap = 'butt';
    ctx.setLineDash([5, 5]);
    ctx.strokeStyle = '#e0313f';
    ctx.stroke();
    ctx.setLineDash([]);
  },

  mallet(ctx) {
    piece(ctx, 0, -2.5, 40, 5, WM.wood, 2);
    ctx.fillStyle = '#ffffff';
    for (let i = 0; i < 4; i++) ctx.fillRect(4 + i * 8, -2, 3, 4);
    piece(ctx, 36, -12, 12, 24, '#e04a5a', 3);
    piece(ctx, 34.5, -12, 3, 24, '#ffd23f', 1);
    piece(ctx, 46.5, -12, 3, 24, '#ffd23f', 1);
  },

  paddle(ctx) {
    piece(ctx, 0, -2.5, 36, 5, '#c08a4a', 2);
    piece(ctx, -4, -3.5, 7, 7, '#3aa0ff', 2);
    ctx.beginPath();
    ctx.ellipse(46, 0, 11, 10, 0, 0, TAU);
    fillStroke(ctx, '#ff8a3d', 2.5);
    ctx.fillStyle = '#ffd23f';
    ctx.fillRect(38, -1.5, 18, 3);
  },

  crowbar(ctx) {
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(42, 0);
    ctx.quadraticCurveTo(52, 0, 50, 9);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 8;
    ctx.stroke();
    ctx.strokeStyle = '#c0392b';
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.strokeStyle = '#7d8696';
    ctx.beginPath();
    ctx.moveTo(-4, 0);
    ctx.lineTo(4, 0);
    ctx.stroke();
    ctx.lineCap = 'butt';
  },

  pickaxe(ctx) {
    piece(ctx, 0, -2.5, 42, 5, WM.wood, 2);
    ctx.beginPath();
    ctx.moveTo(44, -19);
    ctx.quadraticCurveTo(34, 0, 44, 19);
    ctx.lineTo(48, 19);
    ctx.quadraticCurveTo(40, 0, 48, -19);
    ctx.closePath();
    fillStroke(ctx, '#5a4a46', 2.5);
    ctx.fillStyle = '#ff7a1a';
    ctx.fillRect(40, -3, 5, 6);
  },

  rollingPin(ctx) {
    piece(ctx, -7, -3, 9, 6, '#c4844a', 3);
    piece(ctx, 4, -7, 42, 14, '#e9c79a', 6);
    piece(ctx, 46, -3, 8, 6, '#c4844a', 3);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(10, -2, 30, 3);
  },

  frypan(ctx) {
    piece(ctx, 0, -2.5, 30, 5, WM.dark, 2);
    circlePath(ctx, 42, 0, 15);
    fillStroke(ctx, '#4f5563', 2.5);
    circlePath(ctx, 42, 0, 11);
    ctx.fillStyle = '#2d3039';
    ctx.fill();
    ctx.fillStyle = '#ffd23f';
    circlePath(ctx, 44, -2, 4.5);
    ctx.fill();
  },

  lollipop(ctx) {
    piece(ctx, 0, -2, 38, 4, '#ffffff', 2);
    circlePath(ctx, 44, 0, 14);
    fillStroke(ctx, '#ff6fa5', 2.5);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (let k = 0; k < 30; k++) {
      const a = k * 0.42;
      const r = (k / 30) * 12;
      if (k === 0) ctx.moveTo(44, 0);
      else ctx.lineTo(44 + Math.cos(a) * r, Math.sin(a) * r);
    }
    ctx.stroke();
  },

  toySword(ctx) {
    piece(ctx, -4, -3, 14, 6, '#7a5cff', 2);
    piece(ctx, 10, -11, 5, 22, '#ffd23f', 2);
    poly(ctx, [[15, -5], [52, -5], [58, 0], [52, 5], [15, 5]], '#bfe6ff');
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.8)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(18, -2);
    ctx.lineTo(50, -2);
    ctx.stroke();
  },

  wrench(ctx) {
    piece(ctx, 0, -3, 40, 6, '#7d8696', 2);
    ctx.beginPath();
    ctx.moveTo(38, -12);
    ctx.lineTo(54, -12);
    ctx.lineTo(54, -4);
    ctx.lineTo(46, -4);
    ctx.lineTo(46, 4);
    ctx.lineTo(54, 4);
    ctx.lineTo(54, 12);
    ctx.lineTo(38, 12);
    ctx.closePath();
    fillStroke(ctx, '#9aa3b3', 2.5);
    piece(ctx, 4, -3.5, 14, 7, '#d6334a', 2);
  },

  guitar(ctx) {
    piece(ctx, 0, -2.5, 30, 5, '#7a4a26', 1);
    piece(ctx, -2, -4, 7, 8, '#2d3039', 2);
    ctx.beginPath();
    ctx.ellipse(40, 0, 12, 15, 0, 0, TAU);
    ctx.ellipse(52, 0, 9, 12, 0, 0, TAU);
    fillStroke(ctx, '#e0603a', 2.5);
    circlePath(ctx, 42, 0, 4);
    ctx.fillStyle = INK;
    ctx.fill();
  },

  frag(ctx, c) {
    ctx.beginPath();
    ctx.ellipse(0, 2, 7.5, 8.5, 0, 0, TAU);
    fillStroke(ctx, '#5f7a3a', 2.5);
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.3)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(-7, 2);
    ctx.lineTo(7, 2);
    ctx.moveTo(0, -6);
    ctx.lineTo(0, 10);
    ctx.stroke();
    ctx.fillStyle = c.accent;
    ctx.fillRect(-7, 5, 14, 2.5);
    piece(ctx, -3, -9, 6, 4, WM.steel, 1);
    poly(ctx, [[2, -8], [8, -7], [7, 4], [5, 4], [5, -5]], WM.steel);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    circlePath(ctx, -6, -10, 3);
    ctx.stroke();
  },

  smoke(ctx, c) {
    piece(ctx, -6, -8, 12, 18, '#8b93a1', 3);
    piece(ctx, -6, 1, 12, 3, c.accent, 1);
    piece(ctx, -5, -12, 10, 4, WM.dark, 1);
    ctx.fillStyle = INK;
    for (const hx of [-3, 0, 3]) ctx.fillRect(hx - 0.7, -6, 1.4, 4);
  },
};

// Draws a model with the given rarity tier and animation state.
function drawWeaponModel(ctx, id, tier = 0, anim = IDLE_ANIM) {
  const fn = WEAPON_MODELS[id];
  if (!fn) return;
  ctx.lineJoin = 'round';
  fn(ctx, { accent: tierColor(tier), tier }, anim);
  if (tier === MYTHIC && WEAPONS[id] && typeof mythicStyle === 'function') drawMythicOverlay(ctx, id, anim);
}

// Model id for any item that has one (guns, melee weapons, throwables).
function modelIdOf(item) {
  if (item.kind === 'weapon') return item.weaponId;
  if (item.kind === 'melee') return item.meleeId;
  if (item.kind === 'throwable') return item.throwId;
  return null;
}

// Icons (hotbar, ground items, loot) are drawn once into a small picture and reused, since the
// models are many shapes each, with soft glows on Epic and up. Models that move by themselves
// (Mythic overlays, spinning or blinking parts) are always drawn live.
const iconSprites = new Map();
const animatedModels = new Map();

function modelAnimates(id, tier) {
  if (tier === MYTHIC) return true;
  if (!animatedModels.has(id)) {
    const fn = WEAPON_MODELS[id];
    animatedModels.set(id, !fn || /performance\.now|mythicPulse/.test(String(fn)));
  }
  return animatedModels.get(id);
}

function drawModelIcon(ctx, item, size) {
  const id = modelIdOf(item);
  const tier = item.tier || 0;
  if (!ctx.getTransform || !MODEL_INFO[id] || modelAnimates(id, tier)) return drawModelIconLive(ctx, item, size);
  // Match the picture's pixels to how big it really ends up on screen.
  const m = ctx.getTransform();
  const scale = Math.min(4, Math.max(0.25, Math.round(Math.hypot(m.a, m.b) * 4) / 4));
  // Sizes are rounded so icons growing in (pickups popping up) reuse a few pictures.
  const step = Math.max(1, Math.round(size));
  const key = `${id}|${tier}|${item.kind}|${step}|${scale}`;
  let sprite = iconSprites.get(key);
  if (!sprite) {
    if (iconSprites.size > 400) iconSprites.clear();
    const box = step * 1.6;
    const px = Math.max(1, Math.ceil(box * scale));
    sprite = document.createElement('canvas');
    sprite.width = sprite.height = px;
    const g = sprite.getContext('2d');
    g.setTransform(scale, 0, 0, scale, px / 2, px / 2);
    g.lineJoin = 'round';
    drawModelIconLive(g, item, step);
    iconSprites.set(key, sprite);
  }
  const box = size * 1.6;
  ctx.drawImage(sprite, -box / 2, -box / 2, box, box);
}

// Fits a model inside a size x size box centred on the current origin, tilted like a pickup.
function drawModelIconLive(ctx, item, size) {
  const id = modelIdOf(item);
  const [x0, y0, x1, y1] = MODEL_INFO[id].bounds;
  const tilt = item.kind === 'throwable' ? 0 : -0.35;
  const w = x1 - x0;
  const h = y1 - y0;
  const span = Math.max(w * Math.cos(tilt) + h * Math.abs(Math.sin(tilt)), h * Math.cos(tilt) + w * Math.abs(Math.sin(tilt)));
  const scale = size / span;
  ctx.scale(scale, scale);
  ctx.rotate(tilt);
  ctx.translate(-(x0 + x1) / 2, -(y0 + y1) / 2);
  const anim = item.kind === 'weapon' ? { ...IDLE_ANIM, loaded: true } : IDLE_ANIM;
  drawWeaponModel(ctx, id, item.tier || 0, anim);
}

// ---- The six newer Mythic specials ----

Object.assign(MODEL_INFO, {
  frostStaff: { length: 60, muzzle: [62, 0], hands: [[4, 0], [26, 0]], eject: null, bounds: [-14, -16, 66, 16] },
  gravityGun: { length: 56, muzzle: [58, 0], hands: [[2, 9], [32, 8]], eject: null, bounds: [-14, -18, 60, 18] },
  meteorMarker: { length: 26, muzzle: [24, -4], hands: [[3, 6], [10, 4]], eject: null, bounds: [-4, -26, 24, 16] },
  discLauncher: { length: 54, muzzle: [56, 0], hands: [[2, 8], [30, 7]], eject: null, bounds: [-14, -20, 58, 16] },
  droneLauncher: { length: 52, muzzle: [54, 0], hands: [[4, 10], [28, 9]], eject: null, bounds: [-10, -20, 56, 16] },
  shrinkRay: { length: 44, muzzle: [48, -1], hands: [[3, 7], [16, 5]], eject: null, bounds: [-10, -16, 50, 15] },
});

Object.assign(WEAPON_MODELS, {
  // The dev-only Minigun Sniper: a sniper with a spinning three-barrel cluster and a drum magazine.
  // Only its holder sees it; everyone else sees a plain sniper.
  devSniper(ctx, c, a) {
    poly(ctx, [[-20, -5], [8, -6], [8, 5], [2, 5], [-2, 11], [-8, 11], [-11, 5], [-20, 7]], '#2a2440');
    piece(ctx, -22, -6, 3.5, 13, WM.dark, 1);
    withMagazine(ctx, a, () => {
      circlePath(ctx, 21, 8, 6.5);
      fillStroke(ctx, WM.dark, 2.5);
      accentPiece(ctx, 17, 6.5, 8, 3, c);
    });
    triggerGuard(ctx, 8, 4, 3);
    piece(ctx, 6, -7, 30, 12, '#3a3352', 3);
    ctx.fillStyle = c.accent;
    ctx.fillRect(10, -1, 22, 2);
    // Three barrels rotating, the one at the back drawn first (like the minigun).
    const barrels = [0, 1, 2].map(i => {
      const ang = a.spin + (i * TAU) / 3;
      return { y: Math.sin(ang) * 4, depth: Math.cos(ang) };
    }).sort((p, q) => p.depth - q.depth);
    for (const b of barrels) piece(ctx, 34, b.y - 2, 50, 4, shade(WM.steel, (b.depth - 1) * 0.25), 1);
    piece(ctx, 44, -7, 4, 14, WM.dark, 1);
    piece(ctx, 64, -7, 4, 14, WM.dark, 1);
    piece(ctx, 82, -6.5, 6, 13, WM.dark, 1);
    piece(ctx, 13, -11, 3, 5, WM.dark, 1);
    piece(ctx, 28, -11, 3, 5, WM.dark, 1);
    piece(ctx, 8, -17.5, 30, 7.5, WM.dark, 3);
    piece(ctx, 36, -18.5, 6, 9.5, WM.dark, 2);
    piece(ctx, 4, -17, 5, 6.5, WM.dark, 2);
    accentPiece(ctx, 20, -17, 3, 8, c);
    ctx.fillStyle = '#ff5ad1';
    ctx.fillRect(40, -16.5, 1.6, 5.5);
  },

  // A twisted staff with an ice crystal that turns slowly in a cage of frost.
  frostStaff(ctx, c, a) {
    rod(ctx, -12, 0, 44, 0, 5, '#5b7fa6');
    for (let i = 0; i < 4; i++) rod(ctx, -6 + i * 12, -2.5, 0 + i * 12, 2.5, 1.5, '#bfe6ff');
    accentPiece(ctx, 10, -3, 8, 6, c);
    const t = performance.now() / 600;
    const pulse = a.pump > 0.2 ? 1 : mythicPulse();
    ctx.save();
    ctx.translate(54, 0);
    ctx.save();
    ctx.shadowColor = '#bfe6ff';
    ctx.shadowBlur = 8 + pulse * 10;
    ctx.rotate(t);
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * TAU;
      ctx.lineTo(Math.cos(ang) * 9, Math.sin(ang) * 9);
    }
    ctx.closePath();
    ctx.fillStyle = `rgba(223, 241, 255, ${0.75 + pulse * 0.25})`;
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = INK;
    ctx.stroke();
    ctx.restore();
    // The prongs that hold the crystal.
    for (const s of [-1, 1]) {
      rod(ctx, -10, s * 3, -2, s * 12, 2.5, '#7cc4ff');
      rod(ctx, -2, s * 12, 6, s * 13, 2.5, '#7cc4ff');
    }
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(-2, -3, 3, 3);
    ctx.restore();
  },

  // A chunky emitter with three prongs and a swirling violet core.
  gravityGun(ctx, c, a) {
    poly(ctx, [[-1, 6], [7, 6], [5, 17], [-3, 17]], WM.dark);
    poly(ctx, [[28, 6], [35, 6], [34, 15], [28, 15]], WM.dark);
    piece(ctx, -14, -6, 14, 11, WM.polymer, 3);
    piece(ctx, -2, -9, 34, 17, '#40367a', 5);
    accentPiece(ctx, 1, 3, 26, 3, c);
    const spin = performance.now() / 180;
    const open = a.pump * 4;
    for (const s of [-1, 0, 1]) {
      ctx.save();
      ctx.translate(32, s * 6);
      ctx.rotate(s * (0.25 + open * 0.05));
      piece(ctx, 0, -2.5, 22, 5, WM.steel, 2);
      ctx.restore();
    }
    ctx.save();
    ctx.shadowColor = '#7a6bff';
    ctx.shadowBlur = 12;
    circlePath(ctx, 16, -1, 7);
    ctx.fillStyle = '#1a1438';
    ctx.fill();
    ctx.strokeStyle = '#c3b8ff';
    ctx.lineWidth = 2;
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.arc(16, -1, 5, spin + (i * TAU) / 3, spin + (i * TAU) / 3 + 1.3);
      ctx.stroke();
    }
    ctx.restore();
    ctx.save();
    ctx.globalAlpha = 0.5 + mythicPulse() * 0.5;
    ctx.fillStyle = '#c3b8ff';
    circlePath(ctx, 52, 0, 3 + mythicPulse() * 2);
    ctx.fill();
    ctx.restore();
  },

  // A hand-held beacon with a blinking light and a spinning antenna dish.
  meteorMarker(ctx, c, a) {
    if (!a.loaded) return;
    piece(ctx, -2, -10, 20, 24, '#3b3f4a', 4);
    accentPiece(ctx, 0, 6, 16, 3, c);
    piece(ctx, 2, -6, 12, 8, '#1f1d2b', 2);
    const blink = Math.sin(performance.now() / 90) > 0;
    ctx.fillStyle = blink ? '#ff3b2f' : '#7a1a14';
    ctx.fillRect(4, -4, 8, 4);
    rod(ctx, 9, -10, 14, -20, 2, WM.steel);
    const dish = Math.cos(performance.now() / 200);
    ctx.save();
    ctx.translate(14, -21);
    ctx.scale(dish, 1);
    ctx.beginPath();
    ctx.ellipse(0, 0, 6, 3, 0, 0, TAU);
    ctx.fillStyle = '#dfe3ec';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = INK;
    ctx.stroke();
    ctx.restore();
    if (blink) {
      ctx.save();
      ctx.globalAlpha = 0.4;
      ctx.fillStyle = '#ff7a2f';
      circlePath(ctx, 8, -2, 11);
      ctx.fill();
      ctx.restore();
    }
  },

  // A wide launcher with a saw disc spinning in the open chamber.
  discLauncher(ctx, c, a) {
    poly(ctx, [[-1, 5], [7, 5], [5, 15], [-3, 15]], WM.dark);
    triggerGuard(ctx, 9, 6, 3);
    piece(ctx, -14, -5, 14, 10, WM.dark, 3);
    piece(ctx, -2, -9, 26, 15, '#c46a1f', 4);
    accentPiece(ctx, 0, 2, 22, 3, c);
    piece(ctx, 22, -11, 34, 4, WM.steel, 1.5);
    piece(ctx, 22, 5, 34, 4, WM.steel, 1.5);
    piece(ctx, 52, -11, 5, 20, WM.dark, 1.5);
    if (a.loaded) {
      const spin = performance.now() / 40;
      ctx.save();
      ctx.translate(38, -1);
      ctx.rotate(spin);
      ctx.beginPath();
      for (let i = 0; i < 12; i++) {
        const r = i % 2 ? 6 : 9;
        ctx.lineTo(Math.cos((i / 12) * TAU) * r, Math.sin((i / 12) * TAU) * r);
      }
      ctx.closePath();
      ctx.fillStyle = '#dfe3ec';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = INK;
      ctx.stroke();
      circlePath(ctx, 0, 0, 3);
      ctx.fillStyle = '#ffe066';
      ctx.fill();
      ctx.restore();
    }
  },

  // A launch tube with a folded drone on top whose rotors tick round while it waits.
  droneLauncher(ctx, c, a) {
    poly(ctx, [[2, 8], [9, 8], [7, 18], [0, 18]], WM.dark);
    piece(ctx, -10, -4, 58, 12, '#2f6b4a', 5);
    accentPiece(ctx, -6, 4, 50, 3, c);
    piece(ctx, 46, -6, 8, 16, WM.dark, 2);
    if (a.loaded) {
      ctx.save();
      ctx.translate(22, -11);
      const spin = performance.now() / 120;
      for (const ax of [-10, 10]) {
        rod(ctx, 0, 0, ax, -2, 2, WM.polymer);
        ctx.strokeStyle = '#dfe3ec';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(ax - Math.cos(spin) * 6, -2 - Math.sin(spin) * 1.5);
        ctx.lineTo(ax + Math.cos(spin) * 6, -2 + Math.sin(spin) * 1.5);
        ctx.stroke();
      }
      circlePath(ctx, 0, 0, 6);
      fillStroke(ctx, '#2d3039', 2.5);
      ctx.fillStyle = Math.sin(performance.now() / 150) > 0 ? '#5dff9b' : '#1f9e5a';
      circlePath(ctx, 1.5, 0, 2.2);
      ctx.fill();
      ctx.restore();
    }
  },

  // A retro ray gun: bulb tank, ringed barrel and a dish emitter.
  shrinkRay(ctx, c, a) {
    poly(ctx, [[-1, 5], [7, 5], [5, 15], [-3, 15]], '#c23fa0');
    triggerGuard(ctx, 9, 6, 3);
    piece(ctx, -8, -8, 22, 14, '#e8e0f0', 6);
    accentPiece(ctx, -6, 1, 18, 3, c);
    piece(ctx, 12, -5, 22, 8, WM.steel, 3);
    const pump = a.pump;
    for (let i = 0; i < 3; i++) {
      const k = (performance.now() / 300 + i / 3) % 1;
      piece(ctx, 15 + i * 6, -7 - k * 1.5, 3, 12 + k * 3, i % 2 ? '#ff6bd6' : '#ffd1f3', 1.5);
    }
    poly(ctx, [[34, -4], [44, -10 - pump * 2], [44, 9 + pump * 2], [34, 3]], '#c23fa0');
    ctx.save();
    ctx.shadowColor = '#ff6bd6';
    ctx.shadowBlur = 8 + mythicPulse() * 8;
    circlePath(ctx, 2, -12, 5);
    ctx.fillStyle = `rgba(255, 107, 214, ${0.6 + mythicPulse() * 0.4})`;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = INK;
    ctx.stroke();
    ctx.restore();
    rod(ctx, 2, -7, 2, -8, 2, WM.steel);
  },
});

// Every Mythic gun also gets moving extras on top of its model: energy rings that slide down
// the barrel, sparks that orbit the body and a shimmering rainbow edge.
function drawMythicOverlay(ctx, id, anim) {
  const info = MODEL_INFO[id];
  if (!info) return;
  const t = performance.now() / 1000;
  const [mx, my] = info.muzzle;
  const color = mythicStyle(id).color;
  ctx.save();
  ctx.lineCap = 'round';
  // Rings that travel from the body to the muzzle (long guns only; they crowd a hand-held beacon).
  for (let i = 0; i < (info.length >= 35 ? 3 : 0); i++) {
    const k = (t * 0.9 + i / 3) % 1;
    const x = lerp(info.length * 0.35, mx, k);
    ctx.globalAlpha = Math.sin(k * Math.PI) * 0.8;
    ctx.strokeStyle = i % 2 ? '#ffffff' : color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(x, my, 2.5, 7 + anim.pump * 5, 0, 0, TAU);
    ctx.stroke();
  }
  // Two sparks orbiting the body.
  for (let i = 0; i < 2; i++) {
    const ang = t * 4 + i * Math.PI;
    ctx.globalAlpha = 0.9;
    ctx.fillStyle = `hsl(${(t * 200 + i * 180) % 360}, 95%, 65%)`;
    circlePath(ctx, info.length * 0.3 + Math.cos(ang) * info.length * 0.35, Math.sin(ang) * 10, 2.2);
    ctx.fill();
  }
  ctx.restore();
}
