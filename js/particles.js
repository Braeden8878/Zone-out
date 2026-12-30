// Visual feedback: particles, muzzle flashes, shock rings, damage numbers and falling snow.

class Effects {
  constructor() {
    this.particles = [];
    this.flashes = [];
    this.rings = [];
    this.numbers = [];
    this.slashes = [];
    this.bolts = [];
    this.snow = [];
    // Fading bullet streaks, footprints, glowing lights and death animations.
    this.tracers = [];
    this.prints = [];
    this.lights = [];
    this.deaths = [];
    // Heavier effects (lights, prints, extra smoke) are skipped on Low quality.
    this.high = true;
    // Area around the camera. Effects outside it are skipped since nobody would see them.
    this.cull = null;
  }

  isCulled(x, y) {
    const c = this.cull;
    return c && (x < c.x0 || x > c.x1 || y < c.y0 || y > c.y1);
  }

  // Generic burst. Particles get a little upward "z" pop so debris bounces on the ground.
  burst(x, y, opts) {
    if (this.isCulled(x, y)) return;
    const count = opts.count || 10;
    for (let i = 0; i < count; i++) {
      if (this.particles.length >= CONFIG.maxParticles) return;
      const angle = opts.angle !== undefined ? opts.angle + rand(-opts.spread, opts.spread) : rand(0, TAU);
      const speed = rand(opts.speed[0], opts.speed[1]);
      const life = rand(opts.life[0], opts.life[1]);
      this.particles.push({
        x, y, z: 0,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        vz: opts.pop ? rand(opts.pop * 0.5, opts.pop) : 0,
        life, max: life,
        size: rand(opts.size[0], opts.size[1]),
        color: pick(opts.colors),
        shape: opts.shape || 'circle',
        vyLift: opts.lift || 0,
        rot: rand(0, TAU),
        spin: rand(-8, 8),
        drag: opts.drag || 3,
      });
    }
  }

  sparks(x, y, angle) {
    this.burst(x, y, { count: 6, angle, spread: 0.9, speed: [150, 380], life: [0.12, 0.25], size: [2, 4], colors: ['#fff6c2', '#ffd23f', '#ffffff'], drag: 6 });
  }

  blood(x, y, angle, color) {
    this.burst(x, y, { count: 8, angle, spread: 0.7, speed: [80, 260], life: [0.25, 0.5], size: [3, 6], colors: [color, shade(color, -0.3), '#ffffff'], drag: 5 });
  }

  debris(x, y, colors, count = 14) {
    this.burst(x, y, { count, speed: [60, 260], life: [0.5, 1.0], size: [4, 9], colors, shape: 'square', pop: 320, drag: 3 });
  }

  leaves(x, y, colors) {
    this.burst(x, y, { count: 6, speed: [30, 120], life: [0.6, 1.1], size: [4, 7], colors, shape: 'leaf', drag: 2 });
  }

  sparkle(x, y, colors, count = 18) {
    this.burst(x, y, { count, speed: [60, 240], life: [0.4, 0.9], size: [3, 6], colors, shape: 'star', pop: 200, drag: 3 });
  }

  smoke(x, y, count = 8) {
    this.burst(x, y, { count, speed: [20, 90], life: [0.6, 1.3], size: [12, 24], colors: ['#6b6672', '#857f8c', '#5a5560'], shape: 'smoke', drag: 1.5 });
  }

  explosion(x, y, radius) {
    this.ring(x, y, radius, '#fff1b8', 0.35);
    this.ring(x, y, radius * 0.6, '#ff8a3d', 0.5);
    this.flashes.push({ x, y, angle: 0, size: radius * 0.9, life: 0.12, max: 0.12, round: true });
    this.burst(x, y, { count: 30, speed: [120, 520], life: [0.3, 0.7], size: [6, 14], colors: ['#ffd23f', '#ff8a3d', '#ff5a3d', '#fff1b8'], drag: 4 });
    this.burst(x, y, { count: 10, speed: [200, 600], life: [0.5, 0.9], size: [2, 4], colors: ['#fff6c2', '#ffd23f'], pop: 400, drag: 2 });
    this.smoke(x, y, 10);
    // Smoke that hangs around and drifts for a few seconds after the blast.
    this.burst(x, y, { count: this.high ? 16 : 6, speed: [20, 110], life: [2.4, 4.2], size: [20, 38], colors: ['#5f5a66', '#6f6a76', '#4f4a55'], shape: 'smoke', drag: 1.2, lift: 10 });
    this.debris(x, y, ['#3b3540', '#5a5160'], 10);
    this.light(x, y, radius * 2.6, '#ffb35c', 0.45, 1.2);
  }

  // A soft additive glow that fades: muzzle flashes, explosions, sparks.
  light(x, y, radius, color, life, intensity = 1) {
    if (!this.high || this.isCulled(x, y)) return;
    this.lights.push({ x, y, radius, color, life, max: life, intensity });
  }

  // When a bullet stops, its streak lingers for a moment and fades out.
  tracerFade(b) {
    if (this.isCulled(b.x, b.y)) return;
    const long = publicWeaponId(b.weaponId) === 'sniper' || b.weaponId === 'revolver';
    const tail = Math.min(b.travelled, long ? 220 : 90) / b.speed;
    this.tracers.push({ x0: b.x - b.vx * tail, y0: b.y - b.vy * tail, x1: b.x, y1: b.y, color: RARITIES[b.tier].color, width: long ? 6 : 4, life: 0.16, max: 0.16 });
  }

  // Bits that match what was hit: splinters, stone chips and dust, metal sparks, snow, leaves.
  impact(x, y, angle, material) {
    if (this.isCulled(x, y)) return;
    if (material === 'metal') {
      this.burst(x, y, { count: 9, angle, spread: 1.0, speed: [200, 480], life: [0.12, 0.3], size: [2, 3.5], colors: ['#fff6c2', '#ffd23f', '#ffffff', '#ffb35c'], drag: 5 });
      this.light(x, y, 60, '#ffd27a', 0.08, 0.8);
    } else if (material === 'stone') {
      this.burst(x, y, { count: 6, angle, spread: 0.9, speed: [100, 300], life: [0.3, 0.6], size: [2.5, 4.5], colors: ['#8f8a94', '#b9b4bd', '#6f6a74'], shape: 'square', pop: 180, drag: 4 });
      this.burst(x, y, { count: 3, angle, spread: 0.6, speed: [30, 90], life: [0.5, 0.9], size: [7, 12], colors: ['#c9c4cc', '#a8a3ad'], shape: 'smoke', drag: 2 });
    } else if (material === 'snow') {
      this.burst(x, y, { count: 10, angle, spread: 1.1, speed: [60, 220], life: [0.3, 0.6], size: [3, 6], colors: ['#ffffff', '#e6f3ff'], drag: 4 });
    } else if (material === 'plant') {
      this.burst(x, y, { count: 6, angle, spread: 1.0, speed: [60, 200], life: [0.4, 0.8], size: [3, 5], colors: ['#4fa45a', '#7cc96f', '#3b8a47'], shape: 'leaf', drag: 3 });
    } else {
      this.burst(x, y, { count: 7, angle, spread: 0.9, speed: [100, 280], life: [0.35, 0.7], size: [2.5, 5], colors: ['#b07a41', '#d6a26a', '#7b4a2a'], shape: 'square', pop: 160, drag: 4 });
      this.burst(x, y, { count: 2, angle, spread: 0.5, speed: [20, 70], life: [0.4, 0.7], size: [6, 10], colors: ['#d9c3a0'], shape: 'smoke', drag: 2 });
    }
  }

  // Footprints in snow and sand, small dust puffs elsewhere.
  footstep(x, y, angle, surface, theme, speed) {
    if (this.isCulled(x, y)) return;
    if ((surface === 'snow' || surface === 'sand') && this.high) {
      if (this.prints.length > 160) this.prints.shift();
      this.prints.push({ x, y, angle, color: surface === 'snow' ? 'rgba(120, 150, 190, 0.28)' : 'rgba(110, 80, 40, 0.22)', life: 7, max: 7 });
    }
    if (speed > 150 && surface !== 'water' && surface !== 'metal' && surface !== 'wood') {
      const colors = surface === 'snow' ? ['#ffffff', '#e6f0fa'] : [theme.groundDark || '#b9a37a', theme.speck || '#d9c39a'];
      this.burst(x, y, { count: 2, angle: angle + Math.PI, spread: 0.8, speed: [15, 50], life: [0.3, 0.55], size: [4, 7], colors, shape: 'smoke', drag: 3 });
    }
    if (surface === 'water') this.ring(x, y, 16, 'rgba(255, 255, 255, 0.7)', 0.35);
  }

  hitStop(target, attacker) {
    CharFx.hitStop(target, attacker);
  }

  // The knocked-out character squashes, spins and pops before their loot box lands.
  death(ch, time) {
    if (this.isCulled(ch.x, ch.y)) return;
    this.deaths.push({ x: ch.x, y: ch.y, life: 0.55, max: 0.55, poofed: false, ...eliminationSnapshot(ch) });
  }

  // A rising plume, used to mark supply drops.
  smokeColumn(x, y, colors) {
    this.burst(x + rand(-10, 10), y, { count: 1, angle: -Math.PI / 2, spread: 0.3, speed: [40, 80], life: [2.4, 3.4], size: [14, 26], colors, shape: 'smoke', drag: 0.3, lift: 60 });
  }

  shieldBreak(x, y) {
    this.burst(x, y, { count: 18, speed: [160, 420], life: [0.3, 0.6], size: [4, 8], colors: ['#7cc4ff', '#bfe6ff', '#ffffff'], shape: 'square', drag: 4 });
    this.ring(x, y, 70, '#7cc4ff', 0.35);
  }

  // Spent brass (or a red shotgun shell) flicked out of the side of the gun. It bounces,
  // settles on the ground and fades.
  casing(x, y, angle, kind) {
    const colors = kind === 'shell' ? ['#d94a3a'] : ['#e0b04a'];
    this.burst(x, y, { count: 1, angle, spread: 0.35, speed: [110, 200], life: this.high ? [1.6, 2.4] : [0.8, 1.2], size: [kind === 'shell' ? 7 : 5, kind === 'shell' ? 8 : 6], colors, shape: 'casing', pop: 260, drag: 3.5 });
  }

  // The swoosh left by a melee swing.
  slash(x, y, angle, reach, color) {
    if (this.isCulled(x, y)) return;
    this.slashes.push({ x, y, angle, reach, color, life: 0.18, max: 0.18 });
  }

  frost(x, y) {
    this.burst(x, y, { count: 2, speed: [10, 40], life: [0.4, 0.7], size: [2, 4], colors: ['#ffffff', '#bfe6ff'], shape: 'star', drag: 2 });
  }

  poisonPuff(x, y) {
    this.burst(x, y, { count: 1, angle: -Math.PI / 2, spread: 0.6, speed: [20, 50], life: [0.5, 0.9], size: [3, 5], colors: ['#8fcf4a', '#c6f08a'], drag: 1 });
  }

  muzzleFlash(x, y, angle, size, tint) {
    if (this.isCulled(x, y)) return;
    this.flashes.push({ x, y, angle, size, life: 0.06, max: 0.06, tint, seed: Math.random() });
    this.light(x, y, size * 7, tint || '#ffcf70', 0.08, 0.9);
  }

  ring(x, y, radius, color, life = 0.4) {
    if (this.isCulled(x, y)) return;
    this.rings.push({ x, y, radius, color, life, max: life });
  }

  // A jagged electric arc through the given points.
  lightning(points, color) {
    const path = [points[0]];
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1];
      const b = points[i];
      const steps = Math.max(2, Math.round(dist(a.x, a.y, b.x, b.y) / 40));
      for (let s = 1; s <= steps; s++) {
        const k = s / steps;
        const jitter = s === steps ? 0 : 16;
        path.push({ x: lerp(a.x, b.x, k) + rand(-jitter, jitter), y: lerp(a.y, b.y, k) + rand(-jitter, jitter) });
      }
    }
    this.bolts.push({ path, color, width: 5, life: 0.22, max: 0.22 });
  }

  // A straight glowing beam, for the railgun.
  beam(points, color, width, life) {
    this.bolts.push({ path: points, color, width, life, max: life });
  }

  damageNumber(x, y, text, color, size = 26) {
    this.numbers.push({ x: x + rand(-14, 14), y: y - 20, text, color, size, life: 0.9, max: 0.9, vx: rand(-30, 30) });
  }

  update(dt) {
    const alive = [];
    for (const p of this.particles) {
      p.life -= dt;
      if (p.life <= 0) continue;
      const drag = Math.max(0, 1 - p.drag * dt);
      p.vx *= drag;
      p.vy = p.vy * drag - p.vyLift * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.spin * dt;
      if (p.vz || p.z > 0) {
        p.vz -= 1100 * dt;
        p.z += p.vz * dt;
        if (p.z < 0) {
          p.z = 0;
          p.vz = Math.abs(p.vz) > 80 ? -p.vz * 0.35 : 0;
        }
      }
      alive.push(p);
    }
    this.particles = alive;
    this.flashes = this.flashes.filter(f => (f.life -= dt) > 0);
    this.rings = this.rings.filter(r => (r.life -= dt) > 0);
    this.slashes = this.slashes.filter(sl => (sl.life -= dt) > 0);
    this.bolts = this.bolts.filter(b => (b.life -= dt) > 0);
    this.tracers = this.tracers.filter(tr => (tr.life -= dt) > 0);
    this.lights = this.lights.filter(l => (l.life -= dt) > 0);
    this.deaths = this.deaths.filter(d => (d.life -= dt) > 0);
    // The body vanishes in a puff of smoke and confetti just as the loot box lands.
    for (const d of this.deaths) {
      if (d.poofed || 1 - d.life / d.max < 0.74) continue;
      d.poofed = true;
      this.burst(d.x, d.y - 10, { count: 12, speed: [60, 200], life: [0.3, 0.6], size: [6, 12], colors: ['#ffffff', '#e8e4f0', d.color], drag: 4 });
      this.ring(d.x, d.y, 50, '#ffffff', 0.4);
    }
    if (this.prints.length) this.prints = this.prints.filter(pr => (pr.life -= dt) > 0);
    for (const n of this.numbers) {
      n.life -= dt;
      n.y -= 50 * dt;
      n.x += n.vx * dt;
    }
    this.numbers = this.numbers.filter(n => n.life > 0);
  }

  // Drawn on the ground, under everything else.
  drawGround(ctx, view) {
    for (const pr of this.prints) {
      if (pr.x < view.x0 || pr.x > view.x1 || pr.y < view.y0 || pr.y > view.y1) continue;
      ctx.globalAlpha = Math.min(1, pr.life / 2);
      ctx.fillStyle = pr.color;
      ctx.beginPath();
      ctx.ellipse(pr.x, pr.y, 6, 3.6, pr.angle, 0, TAU);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  // Additive glows, drawn over the world: brightens what's around muzzle flashes and blasts.
  drawLights(ctx, view) {
    if (!this.lights.length) return;
    ctx.globalCompositeOperation = 'lighter';
    for (const l of this.lights) {
      if (l.x < view.x0 - l.radius || l.x > view.x1 + l.radius || l.y < view.y0 - l.radius || l.y > view.y1 + l.radius) continue;
      const k = l.life / l.max;
      ctx.globalAlpha = Math.min(1, k * l.intensity * (0.8 + Math.random() * 0.2));
      ctx.drawImage(lightSprite(l.color), l.x - l.radius, l.y - l.radius, l.radius * 2, l.radius * 2);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  drawDeaths(ctx) {
    const time = performance.now() / 1000;
    for (const d of this.deaths) drawEliminationModel(ctx, d, 1 - d.life / d.max, time);
  }

  drawWorld(ctx, view) {
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const tr of this.tracers) {
      const k = tr.life / tr.max;
      ctx.globalAlpha = k * 0.6;
      ctx.strokeStyle = tr.color;
      ctx.lineWidth = tr.width * k;
      ctx.beginPath();
      ctx.moveTo(lerp(tr.x0, tr.x1, 1 - k), lerp(tr.y0, tr.y1, 1 - k));
      ctx.lineTo(tr.x1, tr.y1);
      ctx.stroke();
      ctx.globalAlpha = k;
      ctx.strokeStyle = '#fffbe6';
      ctx.lineWidth = 2 * k;
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    this.drawDeaths(ctx);
    for (const b of this.bolts) {
      const k = b.life / b.max;
      ctx.beginPath();
      for (const p of b.path) ctx.lineTo(p.x, p.y);
      ctx.globalAlpha = k * 0.45;
      ctx.strokeStyle = b.color;
      ctx.lineWidth = b.width * 3;
      ctx.stroke();
      ctx.globalAlpha = k;
      ctx.lineWidth = b.width;
      ctx.stroke();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = b.width * 0.4;
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    for (const p of this.particles) {
      if (p.x < view.x0 || p.x > view.x1 || p.y < view.y0 || p.y > view.y1) continue;
      const k = p.life / p.max;
      ctx.globalAlpha = p.shape === 'smoke' ? k * 0.45 : Math.min(1, k * 2);
      ctx.fillStyle = p.color;
      const y = p.y - p.z;
      if (p.shape === 'casing') {
        ctx.save();
        ctx.translate(p.x, y);
        ctx.rotate(p.rot);
        ctx.fillRect(-p.size / 2, -p.size * 0.22, p.size, p.size * 0.44);
        ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
        ctx.fillRect(p.size / 2 - 1.5, -p.size * 0.22, 1.5, p.size * 0.44);
        ctx.restore();
      } else if (p.shape === 'square') {
        ctx.save();
        ctx.translate(p.x, y);
        ctx.rotate(p.rot);
        ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size);
        ctx.restore();
      } else if (p.shape === 'leaf') {
        ctx.beginPath();
        ctx.ellipse(p.x, y, p.size, p.size * 0.5, p.rot, 0, TAU);
        ctx.fill();
      } else if (p.shape === 'star') {
        const s = p.size * (0.5 + k * 0.5);
        ctx.fillRect(p.x - s, y - s * 0.25, s * 2, s * 0.5);
        ctx.fillRect(p.x - s * 0.25, y - s, s * 0.5, s * 2);
      } else {
        const size = p.shape === 'smoke' ? p.size * (1.6 - k * 0.6) : p.size * (0.4 + k * 0.6);
        circlePath(ctx, p.x, y, size);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;

    for (const f of this.flashes) {
      const k = f.life / f.max;
      ctx.save();
      ctx.translate(f.x, f.y);
      ctx.rotate(f.angle);
      ctx.globalAlpha = k;
      if (f.round) {
        ctx.fillStyle = '#fff6d0';
        circlePath(ctx, 0, 0, f.size * (1.2 - k * 0.4));
        ctx.fill();
      } else {
        // A star-shaped flash that changes shape every frame, so it flickers.
        const len = f.size * (1.2 + Math.random() * 0.5);
        const w = f.size * (0.35 + Math.random() * 0.2);
        ctx.fillStyle = f.tint || '#ffb43a';
        ctx.beginPath();
        ctx.moveTo(-f.size * 0.1, 0);
        ctx.lineTo(f.size * 0.3, -w * 1.3);
        ctx.lineTo(f.size * 0.45, -w * 0.3);
        ctx.lineTo(len, 0);
        ctx.lineTo(f.size * 0.45, w * 0.3);
        ctx.lineTo(f.size * 0.3, w * 1.3);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#ffe680';
        ctx.beginPath();
        ctx.ellipse(f.size * 0.35, 0, len * 0.4, w * 0.7, 0, 0, TAU);
        ctx.fill();
        ctx.fillStyle = '#fffbe6';
        circlePath(ctx, f.size * 0.25, 0, f.size * 0.32);
        ctx.fill();
      }
      ctx.restore();
    }
    ctx.globalAlpha = 1;

    ctx.lineCap = 'round';
    for (const sl of this.slashes) {
      const k = sl.life / sl.max;
      ctx.globalAlpha = k * 0.8;
      ctx.strokeStyle = sl.color;
      ctx.lineWidth = 10 * k + 2;
      ctx.beginPath();
      ctx.arc(sl.x, sl.y, sl.reach, sl.angle - 0.9, sl.angle + 0.9 - (1 - k) * 0.6);
      ctx.stroke();
    }
    ctx.lineCap = 'butt';
    ctx.globalAlpha = 1;

    for (const r of this.rings) {
      const k = r.life / r.max;
      ctx.globalAlpha = k;
      ctx.strokeStyle = r.color;
      ctx.lineWidth = 8 * k + 2;
      circlePath(ctx, r.x, r.y, r.radius * (1.1 - k * 0.7));
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  drawNumbers(ctx) {
    for (const n of this.numbers) {
      const k = n.life / n.max;
      const pop = k > 0.8 ? 1 + (k - 0.8) * 2.5 : 1;
      ctx.globalAlpha = Math.min(1, k * 2.5);
      drawOutlinedText(ctx, n.text, n.x, n.y, Math.round(n.size * pop), n.color, 'center');
    }
    ctx.globalAlpha = 1;
  }

  // Screen-space weather for each theme: snow, volcanic ash with rising embers, drifting petals or city dust.
  drawAmbient(ctx, kind, width, height, dt) {
    if (!kind) return;
    if (kind === 'snow') {
      this.drawSnow(ctx, width, height, dt, -12);
      return;
    }
    const style = AMBIENT_STYLES[kind];
    const target = Math.round((width * height) / style.density);
    while (this.snow.length < target) {
      const ember = style.ember && Math.random() < style.ember;
      this.snow.push({
        x: rand(0, width), y: rand(-height, height), size: rand(...style.size), phase: rand(0, TAU),
        speed: ember ? -rand(30, 70) : rand(...style.speed), rot: rand(0, TAU),
        color: ember ? '#ff8a3d' : pick(style.colors), ember,
      });
    }
    for (const f of this.snow) {
      f.phase += dt;
      f.rot += dt * 2;
      f.y += f.speed * dt;
      f.x += (Math.sin(f.phase) * style.sway + style.wind) * dt;
      if (f.y > height + 8) {
        f.y = -8;
        f.x = rand(0, width);
      } else if (f.y < -8) {
        f.y = height + 8;
        f.x = rand(0, width);
      }
      if (f.x < -8) f.x += width + 16;
      if (f.x > width + 8) f.x -= width + 16;
      ctx.globalAlpha = f.ember ? 0.5 + Math.sin(f.phase * 6) * 0.4 : style.alpha;
      ctx.fillStyle = f.color;
      if (style.shape === 'petal') {
        ctx.save();
        ctx.translate(f.x, f.y);
        ctx.rotate(f.rot);
        ctx.beginPath();
        ctx.ellipse(0, 0, f.size * 1.6, f.size * 0.8, 0, 0, TAU);
        ctx.fill();
        ctx.restore();
      } else {
        circlePath(ctx, f.x, f.y, f.size);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }

  // Screen-space snowfall for the winter maps.
  drawSnow(ctx, width, height, dt, windX) {
    const target = Math.round((width * height) / 9000);
    while (this.snow.length < target) {
      this.snow.push({ x: rand(0, width), y: rand(-height, height), speed: rand(30, 90), size: rand(1.2, 3.4), phase: rand(0, TAU) });
    }
    ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
    for (const f of this.snow) {
      f.phase += dt;
      f.y += f.speed * dt;
      f.x += (Math.sin(f.phase) * 18 + windX) * dt;
      if (f.y > height + 5) {
        f.y = -5;
        f.x = rand(0, width);
      }
      if (f.x < -5) f.x += width + 10;
      if (f.x > width + 5) f.x -= width + 10;
      circlePath(ctx, f.x, f.y, f.size);
      ctx.fill();
    }
  }
}

const AMBIENT_STYLES = {
  ash: { density: 7000, size: [1.2, 3], speed: [20, 55], sway: 14, wind: 8, alpha: 0.7, colors: ['#9a9090', '#7a7272', '#c9c0bb'], ember: 0.18 },
  petals: { density: 26000, size: [2.5, 4], speed: [25, 45], sway: 30, wind: 22, alpha: 0.85, colors: ['#ff8fb1', '#ffffff', '#ffd1e3'], shape: 'petal' },
  dust: { density: 15000, size: [1, 2.2], speed: [4, 14], sway: 10, wind: 26, alpha: 0.45, colors: ['#e8e4da', '#c9c4b8'] },
};

// Soft round glow sprites, one per colour, used additively for lights.
const lightCache = new Map();

function lightSprite(color) {
  if (!lightCache.has(color)) {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d');
    const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    grad.addColorStop(0, withAlpha(color, 0.55));
    grad.addColorStop(0.35, withAlpha(color, 0.25));
    grad.addColorStop(1, withAlpha(color, 0));
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
    lightCache.set(color, c);
  }
  return lightCache.get(color);
}
