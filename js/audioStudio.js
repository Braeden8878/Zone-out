// The upgraded sounds. Each one replaces a recipe from audio.js and keeps the old recipe as its
// fallback: if a new one ever fails to render, the old one plays instead. To go back to an old
// sound on purpose, add its name to CLASSIC_SOUNDS.
//
// Everything here is still made in code, so there are no sound files to download.

const CLASSIC_SOUNDS = [];

// A smooth tape-like curve: louder and thicker without the harsh edge of hard clipping.
function warmCurve(amount) {
  const n = 2048;
  const curve = new Float32Array(n);
  const top = Math.tanh(amount);
  for (let i = 0; i < n; i++) curve[i] = Math.tanh(((i / (n - 1)) * 2 - 1) * amount) / top;
  return curve;
}

// The sound of a place: a few separate echoes, then a tail that gets duller as it fades, the way
// air and trees soak up the high end.
function makeSpace(ctx, { time = 0.6, bright = 0.5, echoes = 4, spread = 0.09 }, channels) {
  const rate = ctx.sampleRate;
  const len = Math.max(1, Math.floor(time * rate));
  const buf = ctx.createBuffer(channels, len, rate);
  for (let c = 0; c < channels; c++) {
    const d = buf.getChannelData(c);
    let low = 0;
    for (let i = 0; i < len; i++) {
      const k = i / len;
      const open = Math.max(0.03, bright * Math.pow(1 - k, 2.2));
      low += ((Math.random() * 2 - 1) - low) * open;
      d[i] = low * Math.pow(1 - k, 2.6) * Math.min(1, i / (0.012 * rate)) * 0.5;
    }
    for (let e = 0; e < echoes; e++) {
      const at = Math.floor((0.011 + spread * (e + Math.random() * 0.6) / echoes) * rate);
      const size = 0.55 * Math.pow(0.72, e) * (e % 2 ? -1 : 1);
      // Each echo is smeared over a few samples so it thuds instead of clicking.
      for (let i = 0; i < 24 && at + i < len; i++) d[at + i] += size * Math.exp(-i / 6) * 0.35;
    }
  }
  return buf;
}

// Adds layers aimed at realism on top of the basic Synth.
class Studio extends Synth {
  constructor(ctx, def) {
    super(ctx);
    this.out.disconnect();
    this.main = this.out;
    const cut = ctx.createBiquadFilter();
    cut.type = 'highpass';
    cut.frequency.value = 30;
    let end = this.main.connect(cut);
    if (def.space) {
      const conv = ctx.createConvolver();
      conv.normalize = true;
      conv.buffer = makeSpace(ctx, def.space, def.stereo ? 2 : 1);
      const wet = ctx.createGain();
      wet.gain.value = def.space.wet || 0.3;
      cut.connect(conv).connect(wet);
      this.wet = wet;
    }
    const sum = ctx.createGain();
    end.connect(sum);
    if (this.wet) this.wet.connect(sum);
    this.dry = sum;
    if (def.warm) {
      const shaper = ctx.createWaveShaper();
      shaper.curve = warmCurve(def.warm);
      shaper.oversample = '4x';
      sum.connect(shaper).connect(ctx.destination);
    } else sum.connect(ctx.destination);
  }

  // Songs are drawn in short slices: `slice` is the [from, to) this pass should play, and
  // everything else is skipped. Without it a long song has thousands of notes waiting at once.
  skips(t) {
    return this.slice && (t < this.slice[0] - 1e-6 || t >= this.slice[1] - 1e-6);
  }

  noise(o) {
    const t = o.t || 0;
    if (!this.skips(t)) super.noise(this.slice ? { ...o, t: t - this.slice[0] } : o);
  }

  tone(o) {
    const t = o.t || 0;
    if (!this.skips(t)) super.tone(this.slice ? { ...o, t: t - this.slice[0] } : o);
  }

  // Slightly different every time, so no two variants match.
  vary(value, amount = 0.06) {
    return value * (1 + (Math.random() * 2 - 1) * amount);
  }

  // The pressure wave of a real blast: a sharp push, then a longer pull.
  blast({ t = 0, ms = 0.6, peak = 1 }) {
    const push = (ms / 1000) * this.rate;
    const len = Math.ceil(push * 9);
    const buf = this.ctx.createBuffer(1, len, this.rate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (1 - i / push) * Math.exp(-i / push) * Math.min(1, (i + 1) / 3);
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const g = this.ctx.createGain();
    g.gain.value = peak;
    src.connect(g).connect(this.out);
    src.start(t);
  }

  // Metal parts knocking together: a tick, a few clashing high tones and a small thud.
  clack(t, { f = 2400, peak = 0.3, dur = 0.05, thud = 260 } = {}) {
    this.noise({ t, dur: 0.012, peak: peak * 1.2, type: 'bandpass', f0: this.vary(f * 1.5), q: 1.2 });
    this.noise({ t: t + 0.004, dur: dur * 0.8, peak: peak * 0.5, type: 'bandpass', f0: this.vary(f * 0.7), q: 2.5 });
    for (const r of [1, 1.47, 2.09, 2.83]) this.tone({ t, dur: dur * (1.5 - r * 0.3), f0: this.vary(f * r, 0.03), peak: peak * 0.28 / r, attack: 0.0008 });
    if (thud) this.tone({ t, dur: 0.04, f0: thud, f1: thud * 0.55, peak: peak * 0.9, attack: 0.001 });
  }

  // Something sliding along a rail.
  scrape(t, dur, f0, f1, peak) {
    this.noise({ t, dur: dur * 0.6, hold: dur * 0.3, peak, type: 'bandpass', f0, f1, q: 1.8, attack: dur * 0.15 });
  }

  // A musical voice: two slightly detuned oscillators through a filter that closes as it plays.
  synth({ t, note, dur, peak, wave = 'sawtooth', open = 3000, close = 600, q = 1, attack = 0.005, spread = 8, hold = 0 }) {
    if (this.skips(t)) return;
    if (this.slice) t -= this.slice[0];
    const ctx = this.ctx;
    const f = midiFreq(note);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = q;
    filter.frequency.setValueAtTime(open, t);
    filter.frequency.exponentialRampToValueAtTime(close, t + attack + hold + dur * 0.7);
    const g = ctx.createGain();
    this.env(g.gain, t, peak, attack, dur, hold);
    for (const side of spread ? [-1, 1] : [0]) {
      const osc = ctx.createOscillator();
      osc.type = wave;
      osc.frequency.value = f;
      osc.detune.value = side * spread;
      osc.connect(filter);
      osc.start(t);
      osc.stop(t + attack + hold + dur + 0.03);
    }
    filter.connect(g).connect(this.out);
  }

  // Runs `draw` with everything it plays going to its own place in the stereo field, with an
  // optional tempo echo.
  track({ pan = 0, gain = 1, echo = 0, echoTime = 0.3, dry = false }, draw) {
    const ctx = this.ctx;
    const strip = ctx.createGain();
    strip.gain.value = gain;
    const p = ctx.createStereoPanner();
    p.pan.value = pan;
    // Steady sounds go around the room echo: it adds nothing to them and is slow to render.
    strip.connect(p).connect(dry ? this.dry : this.main);
    if (echo) {
      const delay = ctx.createDelay(1);
      delay.delayTime.value = echoTime;
      const back = ctx.createGain();
      back.gain.value = echo;
      const soft = ctx.createBiquadFilter();
      soft.type = 'lowpass';
      soft.frequency.value = 2400;
      const other = ctx.createStereoPanner();
      other.pan.value = pan > 0 ? -0.5 : 0.5;
      strip.connect(delay).connect(soft).connect(back);
      back.connect(delay);
      back.connect(other).connect(this.main);
    }
    this.out = strip;
    draw();
    this.out = this.main;
  }

  kick(t, peak = 0.7) {
    this.tone({ t, dur: 0.24, f0: 165, f1: 46, peak, attack: 0.001, sweep: 0.35 });
    this.noise({ t, dur: 0.012, peak: peak * 0.3, type: 'bandpass', f0: 3200, q: 0.8 });
  }

  snare(t, peak = 0.35) {
    this.noise({ t, dur: 0.16, peak, type: 'bandpass', f0: 2300, f1: 1500, q: 0.6 });
    this.noise({ t, dur: 0.07, peak: peak * 0.5, type: 'highpass', f0: 5000 });
    this.tone({ t, dur: 0.09, f0: 235, f1: 170, peak: peak * 0.8, attack: 0.001 });
  }

  hat(t, peak = 0.08, dur = 0.035) {
    this.noise({ t, dur, peak, type: 'highpass', f0: 7500 });
  }

  // A sparkle of bell notes running up a chord.
  sparkle(t, notes, { step = 0.055, dur = 0.7, peak = 0.12 } = {}) {
    notes.forEach((n, i) => {
      const f = midiFreq(n);
      const at = t + i * step;
      this.tone({ t: at, dur, f0: f, peak, attack: 0.002 });
      this.tone({ t: at, dur: dur * 0.45, f0: f * 2.003, peak: peak * 0.4, attack: 0.001 });
      this.tone({ t: at, dur: dur * 0.16, f0: f * 4.1, peak: peak * 0.3, attack: 0.001 });
    });
  }
}

// Replaces a sound's recipe but keeps its range, voice limit and priority.
function upgradeSound(name, changes, render) {
  const classic = SOUND_DEFS[name];
  if (CLASSIC_SOUNDS.includes(name)) return;
  SOUND_DEFS[name] = { ...classic, drive: 0, room: null, studio: true, classic, ...changes, name, render };
}

// ---- Guns ----

// The shared shape of a gunshot, in the order the ear hears it: the pressure wave, the crack, a
// mid punch (the part small speakers can play), the burning gas, the low weight, then the air.
function gunBlast(s, o) {
  const k = o.size || 1;
  const v = x => s.vary(x, 0.07);
  s.blast({ ms: v(o.ms || 0.5), peak: 0.85 });
  s.noise({ dur: v(o.crackDur || 0.014), peak: 0.75, type: 'highpass', f0: v(o.crack || 3200), q: 0.6 });
  s.tone({ dur: v(o.punchDur || 0.07), f0: v(o.punch || 420), f1: (o.punch || 420) * 0.32, wave: 'triangle', peak: 0.75 * k, attack: 0.0008, sweep: 0.5 });
  s.noise({ dur: v(o.gasDur || 0.1), peak: 0.85, type: 'lowpass', f0: v(o.gas || 5200), f1: o.gasEnd || 500, q: 0.9, sweep: 0.55 });
  s.noise({ dur: v((o.gasDur || 0.1) * 1.6), peak: 0.4 * k, type: 'bandpass', f0: v(o.body || 900), f1: (o.body || 900) * 0.45, q: 0.8, color: 'pink' });
  s.tone({ dur: v(o.lowDur || 0.13), f0: v(o.low || 130), f1: (o.low || 130) * 0.36, peak: 0.85 * k, attack: 0.0015, sweep: 0.5 });
  if (o.air) s.noise({ t: 0.03, dur: o.air, peak: 0.13 * k, type: 'lowpass', f0: 2200, f1: 180, attack: 0.02, color: 'pink', sweep: 0.8 });
}

upgradeSound('pistol', { push: 2.4, gain: 0.7, dur: 0.6, warm: 2.2, space: { time: 0.5, bright: 0.45, wet: 0.35 } }, s => {
  gunBlast(s, { ms: 0.42, crack: 3600, punch: 520, punchDur: 0.055, gas: 6000, gasDur: 0.075, body: 1150, low: 150, lowDur: 0.09, air: 0.22 });
  s.clack(0.062, { f: 3100, peak: 0.13, dur: 0.035, thud: 0 });
});
upgradeSound('revolver', { push: 2.0, gain: 0.78, dur: 1.0, warm: 2.8, space: { time: 0.85, bright: 0.42, wet: 0.42 } }, s => {
  gunBlast(s, { size: 1.25, ms: 0.8, crack: 2500, crackDur: 0.02, punch: 360, punchDur: 0.11, gas: 4600, gasDur: 0.15, body: 720, low: 112, lowDur: 0.22, air: 0.5 });
  s.tone({ t: 0.004, dur: 0.22, f0: s.vary(1180, 0.02), peak: 0.05 });
});
upgradeSound('smg', { push: 2.6, gain: 0.52, dur: 0.36, warm: 2, space: { time: 0.28, bright: 0.5, wet: 0.24, spread: 0.05 } }, s => {
  gunBlast(s, { size: 0.85, ms: 0.3, crack: 4400, crackDur: 0.009, punch: 640, punchDur: 0.036, gas: 7200, gasEnd: 900, gasDur: 0.045, body: 1500, low: 185, lowDur: 0.05, air: 0.1 });
  s.clack(0.03, { f: 3600, peak: 0.1, dur: 0.02, thud: 0 });
});
upgradeSound('burstRifle', { push: 2.4, gain: 0.6, dur: 0.5, warm: 2.4, space: { time: 0.45, bright: 0.5, wet: 0.32 } }, s => {
  gunBlast(s, { ms: 0.4, crack: 4000, punch: 560, punchDur: 0.05, gas: 6800, gasEnd: 700, gasDur: 0.065, body: 1250, low: 155, lowDur: 0.075, air: 0.2 });
  s.clack(0.045, { f: 2900, peak: 0.1, dur: 0.025, thud: 0 });
});
upgradeSound('rifle', { push: 2.4, gain: 0.6, dur: 0.7, warm: 2.6, space: { time: 0.65, bright: 0.45, wet: 0.36 } }, s => {
  gunBlast(s, { size: 1.12, ms: 0.6, crack: 3300, crackDur: 0.016, punch: 430, punchDur: 0.08, gas: 5600, gasDur: 0.1, body: 900, low: 128, lowDur: 0.13, air: 0.32 });
  s.clack(0.055, { f: 2300, peak: 0.13, dur: 0.035, thud: 200 });
});
upgradeSound('shotgun', { push: 1.9, dur: 1.1, warm: 3.4, space: { time: 0.85, bright: 0.38, wet: 0.36 } }, s => {
  gunBlast(s, { size: 1.6, ms: 1.1, crack: 2100, crackDur: 0.03, punch: 290, punchDur: 0.16, gas: 4200, gasEnd: 260, gasDur: 0.26, body: 560, low: 96, lowDur: 0.34, air: 0.5 });
  // The pump: back, then forward and locked.
  s.scrape(0.44, 0.08, 1500, 2300, 0.13);
  s.clack(0.51, { f: 1700, peak: 0.17, dur: 0.05, thud: 220 });
  s.scrape(0.6, 0.07, 2100, 1300, 0.13);
  s.clack(0.67, { f: 1450, peak: 0.24, dur: 0.06, thud: 250 });
});
upgradeSound('doubleBarrel', { push: 1.8, dur: 1.3, warm: 4, space: { time: 1.15, bright: 0.34, wet: 0.42 } }, s => {
  const barrel = { size: 1.6, ms: 1.3, crack: 1900, crackDur: 0.035, punch: 260, punchDur: 0.18, gas: 3800, gasEnd: 220, gasDur: 0.3, body: 480, low: 88, lowDur: 0.4, air: 0.7 };
  gunBlast(s, barrel);
  // The second barrel, a hair later.
  s.blast({ t: 0.022, ms: 1.4, peak: 0.9 });
  s.noise({ t: 0.022, dur: 0.24, peak: 0.6, type: 'lowpass', f0: 3400, f1: 260, sweep: 0.6 });
  s.tone({ t: 0.022, dur: 0.42, f0: 78, f1: 30, peak: 0.9, sweep: 0.6 });
});
upgradeSound('sniper', { push: 2.2, dur: 1.9, warm: 3, space: { time: 1.6, bright: 0.4, echoes: 6, spread: 0.32, wet: 0.5 } }, s => {
  // The supersonic snap, then the boom.
  s.blast({ ms: 0.18, peak: 1.2 });
  s.noise({ dur: 0.01, peak: 0.9, type: 'highpass', f0: 5200 });
  gunBlast(s, { size: 1.4, ms: 0.9, crack: 3800, crackDur: 0.022, punch: 340, punchDur: 0.12, gas: 5200, gasEnd: 300, gasDur: 0.2, body: 640, low: 92, lowDur: 0.38, air: 0.9 });
  // Working the bolt.
  s.clack(0.92, { f: 2500, peak: 0.1, dur: 0.04, thud: 0 });
  s.scrape(0.95, 0.08, 1700, 2600, 0.05);
  s.clack(1.13, { f: 1900, peak: 0.14, dur: 0.05, thud: 280 });
});
upgradeSound('minigun', { push: 2.6, gain: 0.4, dur: 0.22, warm: 2.2, space: { time: 0.16, bright: 0.5, wet: 0.18, echoes: 2, spread: 0.03 } }, s => {
  gunBlast(s, { size: 0.9, ms: 0.35, crack: 3900, crackDur: 0.007, punch: 520, punchDur: 0.032, gas: 6200, gasEnd: 900, gasDur: 0.036, body: 1200, low: 170, lowDur: 0.045 });
});
upgradeSound('bow', { dur: 0.55, warm: 1.2, space: { time: 0.25, bright: 0.5, wet: 0.12 } }, s => {
  const f = s.vary(172, 0.05);
  s.clack(0, { f: 1500, peak: 0.16, dur: 0.03, thud: 320 });
  s.tone({ dur: 0.3, f0: f, f1: f * 0.82, wave: 'triangle', peak: 0.6, attack: 0.002, vib: 12, vibRate: 34 });
  s.tone({ dur: 0.18, f0: f * 2.02, f1: f * 1.7, peak: 0.28, vib: 18, vibRate: 34 });
  s.tone({ dur: 0.09, f0: f * 3.05, peak: 0.14 });
  // The arrow leaving.
  s.noise({ t: 0.012, dur: 0.26, peak: 0.34, type: 'bandpass', f0: 2600, f1: 900, q: 1.1, attack: 0.03 });
});
upgradeSound('crossbow', { gain: 0.28, dur: 0.5, warm: 1.8, space: { time: 0.25, bright: 0.5, wet: 0.14 } }, s => {
  s.clack(0, { f: 1900, peak: 0.42, dur: 0.05, thud: 240 });
  const f = s.vary(122, 0.05);
  s.tone({ t: 0.004, dur: 0.2, f0: f, f1: f * 0.8, wave: 'triangle', peak: 0.6, vib: 9, vibRate: 42 });
  s.tone({ t: 0.004, dur: 0.1, f0: f * 2.7, f1: f * 2, peak: 0.22 });
  s.noise({ t: 0.012, dur: 0.2, peak: 0.34, type: 'bandpass', f0: 3400, f1: 1100, q: 1.2, attack: 0.02 });
});
upgradeSound('rocket', { dur: 1.4, warm: 2.4, space: { time: 0.9, bright: 0.4, wet: 0.3 } }, s => {
  // The tube's thump, then the motor lighting and flying off.
  s.blast({ ms: 1.2, peak: 0.9 });
  s.tone({ dur: 0.3, f0: 150, f1: 42, peak: 1, sweep: 0.5 });
  s.tone({ dur: 0.1, f0: 330, f1: 120, wave: 'triangle', peak: 0.5 });
  s.noise({ dur: 0.16, peak: 0.6, type: 'lowpass', f0: 3000, f1: 500 });
  s.noise({ t: 0.05, dur: 1.1, peak: 0.55, type: 'bandpass', f0: 2600, f1: 600, q: 0.8, attack: 0.06, color: 'pink' });
  s.noise({ t: 0.05, dur: 1.15, peak: 0.6, type: 'lowpass', f0: 900, f1: 160, attack: 0.05, color: 'brown' });
  s.crackle({ t: 0.08, dur: 0.8, density: 90, peak: 0.25, f: 2200, decayMs: 3 });
});

// ---- Explosions and melee ----

upgradeSound('explosion', { push: 1.7, dur: 1.95, warm: 4, space: { time: 1.5, bright: 0.3, echoes: 6, spread: 0.25, wet: 0.4 } }, s => {
  s.blast({ ms: 2.2, peak: 1.3 });
  s.noise({ dur: 0.05, peak: 0.8, type: 'highpass', f0: 1800 });
  s.tone({ dur: 0.22, f0: 260, f1: 60, wave: 'triangle', peak: 0.9, sweep: 0.5 });
  s.tone({ dur: 1.0, f0: s.vary(78), f1: 27, peak: 1.2, attack: 0.003, sweep: 0.6 });
  // The fireball: bright at first, quickly choking down to a rumble.
  s.noise({ dur: 0.55, peak: 0.95, type: 'lowpass', f0: 5000, f1: 260, sweep: 0.5 });
  s.noise({ t: 0.03, dur: 1.5, peak: 0.9, type: 'lowpass', f0: 700, f1: 90, attack: 0.04, color: 'brown' });
  // Bits of debris landing.
  s.crackle({ t: 0.28, dur: 1.1, density: 34, peak: 0.3, f: 1500, decayMs: 7 });
  s.crackle({ t: 0.4, dur: 0.9, density: 16, peak: 0.2, f: 3600, decayMs: 3 });
});
upgradeSound('swing', { dur: 0.32, warm: 1.2 }, s => {
  const f = s.vary(1, 0.12);
  s.noise({ dur: 0.13, peak: 0.7, type: 'bandpass', f0: 700 * f, f1: 2500 * f, q: 1.8, attack: 0.075, sweep: 0.3 });
  s.noise({ t: 0.06, dur: 0.14, peak: 0.35, type: 'bandpass', f0: 3200 * f, f1: 1100 * f, q: 1.2, attack: 0.03 });
  s.tone({ dur: 0.12, f0: 130, f1: 80, peak: 0.12, attack: 0.07 });
});
upgradeSound('meleeHit', { gain: 0.38, dur: 0.35, warm: 2.6, space: { time: 0.2, bright: 0.4, wet: 0.12 } }, s => {
  s.blast({ ms: 1, peak: 0.8 });
  s.tone({ dur: 0.13, f0: s.vary(230), f1: 62, peak: 1, attack: 0.001, sweep: 0.5 });
  s.tone({ dur: 0.05, f0: s.vary(560), f1: 210, wave: 'triangle', peak: 0.45, attack: 0.001 });
  s.noise({ dur: 0.07, peak: 0.6, type: 'lowpass', f0: 3000, f1: 400 });
});
upgradeSound('bounce', { dur: 0.22, space: { time: 0.15, bright: 0.5, wet: 0.1 } }, s => {
  s.clack(0, { f: s.vary(1250, 0.12), peak: 0.5, dur: 0.12, thud: 330 });
});

// ---- Reloading ----

const MECH_SPACE = { time: 0.14, bright: 0.6, echoes: 2, spread: 0.02, wet: 0.14 };
upgradeSound('magOut', { dur: 0.28, space: MECH_SPACE }, s => {
  s.clack(0, { f: 3000, peak: 0.4, dur: 0.03, thud: 0 });
  s.scrape(0.025, 0.11, 1300, 2700, 0.28);
  s.clack(0.14, { f: 1700, peak: 0.16, dur: 0.04, thud: 180 });
});
upgradeSound('magIn', { dur: 0.28, space: MECH_SPACE }, s => {
  s.scrape(0, 0.06, 2400, 1500, 0.22);
  s.clack(0.06, { f: 1900, peak: 0.55, dur: 0.055, thud: 230 });
  s.clack(0.1, { f: 3300, peak: 0.16, dur: 0.025, thud: 0 });
});
upgradeSound('slide', { dur: 0.32, space: MECH_SPACE }, s => {
  s.clack(0, { f: 2700, peak: 0.26, dur: 0.03, thud: 0 });
  s.scrape(0.01, 0.08, 1700, 3000, 0.24);
  s.clack(0.12, { f: 2200, peak: 0.55, dur: 0.06, thud: 260 });
});
upgradeSound('bolt', { dur: 0.36, space: MECH_SPACE }, s => {
  s.clack(0, { f: 2100, peak: 0.34, dur: 0.045, thud: 200 });
  s.scrape(0.02, 0.09, 1300, 2300, 0.24);
  s.clack(0.15, { f: 1650, peak: 0.6, dur: 0.07, thud: 230 });
});
upgradeSound('shellIn', { dur: 0.22, space: MECH_SPACE }, s => {
  s.scrape(0, 0.05, 1000, 1700, 0.22);
  s.clack(0.05, { f: 1350, peak: 0.42, dur: 0.045, thud: 340 });
  s.clack(0.085, { f: 2700, peak: 0.13, dur: 0.02, thud: 0 });
});
upgradeSound('pump', { dur: 0.4, space: MECH_SPACE }, s => {
  s.scrape(0, 0.08, 1400, 2300, 0.32);
  s.clack(0.07, { f: 1700, peak: 0.42, dur: 0.05, thud: 210 });
  s.scrape(0.15, 0.07, 2200, 1300, 0.32);
  s.clack(0.22, { f: 1450, peak: 0.62, dur: 0.07, thud: 240 });
});
upgradeSound('breakOpen', { gain: 0.7, dur: 0.36, space: MECH_SPACE }, s => {
  s.clack(0, { f: 1500, peak: 0.45, dur: 0.06, thud: 190 });
  s.scrape(0.03, 0.12, 700, 1300, 0.18);
  s.clack(0.17, { f: 1100, peak: 0.3, dur: 0.07, thud: 150 });
});
upgradeSound('breakClose', { dur: 0.3, space: MECH_SPACE }, s => {
  s.scrape(0, 0.05, 1300, 800, 0.16);
  s.clack(0.05, { f: 1300, peak: 0.65, dur: 0.09, thud: 170 });
});
upgradeSound('cylinderOut', { dur: 0.42, space: MECH_SPACE }, s => {
  s.clack(0, { f: 2100, peak: 0.35, dur: 0.045, thud: 210 });
  for (let i = 0; i < 7; i++) s.clack(0.08 + i * (0.026 + i * 0.002), { f: 3300, peak: 0.17 - i * 0.012, dur: 0.018, thud: 0 });
});
upgradeSound('cylinderIn', { dur: 0.26, space: MECH_SPACE }, s => {
  s.clack(0, { f: 3200, peak: 0.16, dur: 0.02, thud: 0 });
  s.clack(0.035, { f: 1900, peak: 0.6, dur: 0.06, thud: 260 });
});

// ---- Chests, loot and shields ----

upgradeSound('chest', { dur: 1.5, warm: 1.3, space: { time: 0.9, bright: 0.6, wet: 0.25 } }, s => {
  // Latch, creak, lid, then the glow.
  s.clack(0, { f: 1800, peak: 0.4, dur: 0.05, thud: 230 });
  for (let i = 0; i < 9; i++) s.noise({ t: 0.06 + i * 0.02, dur: 0.014, peak: 0.14, type: 'bandpass', f0: 520 + i * 55, q: 9 });
  s.tone({ t: 0.26, dur: 0.12, f0: 210, f1: 95, peak: 0.55 });
  s.noise({ t: 0.26, dur: 0.06, peak: 0.25, type: 'lowpass', f0: 1200, f1: 400 });
  s.sparkle(0.29, [72, 76, 79, 84, 88], { step: 0.06, dur: 0.75, peak: 0.16 });
  s.noise({ t: 0.3, dur: 0.7, peak: 0.05, type: 'highpass', f0: 6500, attack: 0.12 });
});
upgradeSound('lootbox', { dur: 0.8, warm: 1.5, space: { time: 0.4, bright: 0.6, wet: 0.18 } }, s => {
  // Tape ripping, cardboard popping open, a cheerful blip.
  s.noise({ dur: 0.2, peak: 0.3, type: 'bandpass', f0: 1500, f1: 4200, q: 1.4, attack: 0.02, sweep: 1 });
  s.crackle({ dur: 0.2, density: 260, peak: 0.45, f: 2800, decayMs: 1.5 });
  s.tone({ t: 0.21, dur: 0.1, f0: 190, f1: 420, peak: 0.6, attack: 0.002 });
  s.noise({ t: 0.21, dur: 0.05, peak: 0.4, type: 'lowpass', f0: 1800, f1: 500 });
  s.sparkle(0.27, [79, 84, 91], { step: 0.05, dur: 0.38, peak: 0.16 });
});
upgradeSound('pickup', { gain: 0.34, dur: 0.35 }, s => {
  s.tone({ dur: 0.035, f0: 240, f1: 420, peak: 0.4 });
  s.noise({ dur: 0.03, peak: 0.16, type: 'bandpass', f0: 1800, q: 1 });
  s.sparkle(0.025, [79, 84], { step: 0.055, dur: 0.2, peak: 0.3 });
});
upgradeSound('pickupLegendary', { dur: 1.7, warm: 1.4, space: { time: 1.1, bright: 0.6, wet: 0.3 } }, s => {
  s.tone({ dur: 0.4, f0: 98, f1: 65, peak: 0.45 });
  s.noise({ dur: 0.22, peak: 0.12, type: 'bandpass', f0: 800, f1: 5000, q: 1.2, attack: 0.12 });
  // A brass-like lift from G up to a bright C chord.
  for (const n of [55, 62, 67]) s.synth({ t: 0, note: n, dur: 0.16, peak: 0.1, open: 2600, close: 900, attack: 0.012 });
  for (const n of [60, 64, 67, 72]) s.synth({ t: 0.17, note: n, dur: 0.75, peak: 0.1, open: 3400, close: 700, attack: 0.015, hold: 0.1 });
  s.sparkle(0.2, [84, 88, 91, 96], { step: 0.06, dur: 0.8, peak: 0.13 });
});
upgradeSound('pickupMythic', { gain: 0.46, dur: 1.98, warm: 1.6, space: { time: 1.5, bright: 0.65, wet: 0.36 } }, s => {
  // A pull inward, a hit, then a wide shining chord.
  s.noise({ dur: 0.05, peak: 0.28, type: 'bandpass', f0: 400, f1: 5200, q: 1.5, attack: 0.3 });
  s.tone({ dur: 0.05, f0: 150, f1: 900, peak: 0.2, attack: 0.3 });
  s.tone({ t: 0.34, dur: 0.7, f0: 110, f1: 40, peak: 0.8 });
  s.blast({ t: 0.34, ms: 1.5, peak: 0.35 });
  for (const n of [50, 57, 62, 66, 69, 74]) s.synth({ t: 0.34, note: n, dur: 1.0, peak: 0.075, open: 4600, close: 800, attack: 0.02, hold: 0.15, spread: 12 });
  s.sparkle(0.38, [86, 90, 93, 98, 102, 98, 105], { step: 0.075, dur: 0.75, peak: 0.095 });
});
upgradeSound('shieldBreak', { gain: 0.34, dur: 1.1, warm: 1.8, space: { time: 0.6, bright: 0.75, wet: 0.24 } }, s => {
  s.blast({ ms: 0.5, peak: 0.7 });
  s.noise({ dur: 0.09, peak: 0.6, type: 'highpass', f0: 3000 });
  s.tone({ dur: 0.25, f0: 900, f1: 130, wave: 'triangle', peak: 0.5, sweep: 0.7 });
  // Shards: lots of small glass notes, thinning out.
  for (let i = 0; i < 20; i++) {
    const t = Math.pow(Math.random(), 1.8) * 0.5;
    const f = 1900 + Math.random() * 4600;
    s.tone({ t, dur: 0.08 + Math.random() * 0.2, f0: f, peak: 0.13 * (1 - t), attack: 0.0008 });
    s.tone({ t, dur: 0.05, f0: f * 1.53, peak: 0.06 * (1 - t), attack: 0.0008 });
  }
  s.crackle({ t: 0.02, dur: 0.45, density: 90, peak: 0.3, type: 'highpass', f: 4000, decayMs: 1.5 });
});
upgradeSound('revived', { dur: 1.7, warm: 1.3, space: { time: 1.1, bright: 0.55, wet: 0.3 } }, s => {
  // Two heartbeats, a breath in, then warmth.
  for (const [t, p] of [[0, 0.8], [0.15, 0.55]]) s.tone({ t, dur: 0.14, f0: 105, f1: 48, peak: p, attack: 0.004 });
  s.noise({ t: 0.18, dur: 0.12, peak: 0.12, type: 'bandpass', f0: 600, f1: 3500, q: 1, attack: 0.18 });
  for (const n of [53, 60, 65, 69]) s.synth({ t: 0.4, note: n, dur: 0.85, peak: 0.09, wave: 'triangle', open: 3000, close: 900, attack: 0.05, hold: 0.1 });
  s.sparkle(0.4, [77, 81, 84, 89], { step: 0.09, dur: 0.75, peak: 0.13 });
});

// ---- Warnings, UI and match end ----

upgradeSound('zone', { gain: 0.44, dur: 1.95, warm: 1.8, space: { time: 1.2, bright: 0.35, wet: 0.3 } }, s => {
  // Two low horn calls over a distant roll of thunder.
  s.noise({ dur: 1.5, peak: 0.55, type: 'lowpass', f0: 420, f1: 90, attack: 0.1, color: 'brown' });
  for (const [t, dur, notes] of [[0, 0.4, [38, 45, 50]], [0.55, 0.85, [36, 43, 48, 51]]]) {
    for (const n of notes) s.synth({ t, note: n + 12, dur, peak: 0.13, open: 500, close: 1500, attack: 0.06, hold: 0.15, spread: 10 });
    s.tone({ t, dur: 0.4, f0: 88, f1: 42, peak: 0.55 });
  }
});
upgradeSound('siren', { dur: 1.95, warm: 1.8, space: { time: 0.9, bright: 0.4, wet: 0.32 } }, s => {
  // An air-raid style wail: up, hold, down.
  const ctx = s.ctx;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, 0);
  g.gain.linearRampToValueAtTime(0.32, 0.18);
  g.gain.setValueAtTime(0.32, 1.25);
  g.gain.linearRampToValueAtTime(0, 1.85);
  const soft = ctx.createBiquadFilter();
  soft.type = 'lowpass';
  soft.frequency.value = 2100;
  for (const [ratio, wave, peak] of [[1, 'sawtooth', 0.5], [1.2, 'sawtooth', 0.35], [0.5, 'triangle', 0.5]]) {
    const osc = ctx.createOscillator();
    osc.type = wave;
    osc.frequency.setValueAtTime(260 * ratio, 0);
    osc.frequency.exponentialRampToValueAtTime(620 * ratio, 0.7);
    osc.frequency.setValueAtTime(620 * ratio, 1.1);
    osc.frequency.exponentialRampToValueAtTime(330 * ratio, 1.85);
    const mix = ctx.createGain();
    mix.gain.value = peak;
    osc.connect(mix).connect(soft);
    osc.start(0);
    osc.stop(1.9);
  }
  soft.connect(g).connect(s.out);
});
upgradeSound('click', { gain: 0.42, dur: 0.1 }, s => {
  s.tone({ dur: 0.03, f0: 1050, f1: 620, peak: 0.55, attack: 0.001 });
  s.tone({ dur: 0.045, f0: 310, f1: 210, peak: 0.4, attack: 0.001 });
  s.noise({ dur: 0.006, peak: 0.25, type: 'bandpass', f0: 4200, q: 1 });
});
upgradeSound('hover', { dur: 0.06 }, s => {
  s.tone({ dur: 0.028, f0: 1500, f1: 1250, peak: 0.4, attack: 0.002 });
});
upgradeSound('victory', { dur: 3.4, warm: 1.5, stereo: true, space: { time: 1.6, bright: 0.55, wet: 0.28 } }, s => {
  // Da-da-da daaa: three pickup notes into a full chord, with a drum roll underneath.
  const hits = [[0, [60, 64, 67]], [0.16, [60, 64, 67]], [0.32, [62, 65, 69]], [0.52, [64, 67, 72]], [0.88, [65, 69, 74]], [1.12, [60, 67, 72, 76, 79]]];
  hits.forEach(([t, notes], i) => {
    const last = i === hits.length - 1;
    for (const n of notes) s.synth({ t, note: n, dur: last ? 1.7 : 0.17, hold: last ? 0.25 : 0.03, peak: 0.11, open: 3800, close: last ? 700 : 1500, attack: 0.012, spread: 9 });
    s.synth({ t, note: notes[0] - 24, dur: last ? 1.3 : 0.18, peak: 0.24, open: 900, close: 250, spread: 0 });
    s.kick(t, last ? 0.8 : 0.45);
    s.snare(t, last ? 0.4 : 0.18);
  });
  for (let i = 0; i < 7; i++) s.snare(0.9 + i * 0.031, 0.05 + i * 0.022);
  s.noise({ t: 1.12, dur: 1.6, peak: 0.16, type: 'highpass', f0: 4500 });
  s.sparkle(1.16, [84, 88, 91, 96, 100, 103], { step: 0.085, dur: 0.9, peak: 0.075 });
});

// ---- Map backgrounds ----
//
// Soft, dark and mostly empty, so footsteps and gunfire stay clear. No steady hiss or hum: air
// comes and goes in gusts, and a few far-off details sit in a big echo. `gain` sets each map's level.

const PLACE = { studio: true, stereo: true, drive: 0, room: null, dur: 24, fade: 3 };

// Noise that swells and fades by itself. `points` are [seconds, loudness 0-1] along the loop.
function airSwell(s, { points, peak, f, open = f * 1.6, color = 'pink', type = 'lowpass', q = 0.5 }) {
  const ctx = s.ctx;
  const src = s.noiseSource(7, color);
  src.loop = true;
  // A dark layer, plus a brighter one that only joins in on the stronger gusts, like real wind.
  // (Two fixed filters blended together are far quicker to render than one that keeps moving.)
  for (const [freq, level] of [[f, v => v], [open, v => v * v * 0.6]]) {
    const soft = ctx.createBiquadFilter();
    soft.type = type;
    soft.Q.value = q;
    soft.frequency.value = freq;
    const second = ctx.createBiquadFilter();
    second.type = 'lowpass';
    second.frequency.value = freq * 1.8;
    const g = ctx.createGain();
    g.gain.setValueAtTime(level(points[0][1]) * peak, 0);
    for (const [t, v] of points) g.gain.linearRampToValueAtTime(level(v) * peak, t);
    src.connect(soft).connect(second).connect(g).connect(s.out);
  }
  src.start(0, Math.random() * 6);
}

// Two different airs, one on each side, that never swell at the same moment.
function breeze(s, { peak, f, open, color }) {
  const wave = shift => Array.from({ length: 10 }, (_, i) => [i * 3, 0.35 + 0.3 * Math.sin((i + shift) * 1.7) + Math.random() * 0.3]);
  s.track({ pan: -0.7, dry: true }, () => airSwell(s, { points: wave(0), peak, f, open, color }));
  s.track({ pan: 0.7, dry: true }, () => airSwell(s, { points: wave(2.4), peak, f, open, color }));
}

function farBird(s, t, pan, base) {
  s.track({ pan }, () => {
    const calls = 2 + Math.floor(Math.random() * 3);
    for (let i = 0; i < calls; i++) {
      const f = base * (1 + (i % 2) * 0.12);
      s.tone({ t: t + i * 0.19, dur: 0.13, f0: f * 1.08, f1: f * 0.9, peak: 0.02, attack: 0.025 });
    }
  });
}

const PLACES = {
  amb_forest: [{ gain: 0.2, space: { time: 2.2, bright: 0.3, wet: 0.9 } }, s => {
    breeze(s, { peak: 0.2, f: 260, open: 700 });
    farBird(s, 3.5, -0.6, 2300);
    farBird(s, 11, 0.7, 2750);
    farBird(s, 18.5, 0.1, 2050);
  }],
  amb_desert: [{ gain: 0.2, space: { time: 1.5, bright: 0.25, wet: 0.5 } }, s => {
    breeze(s, { peak: 0.26, f: 200, open: 620 });
    s.track({ pan: 0.4, dry: true }, () => airSwell(s, { points: [[0, 0], [8, 0], [11, 1], [15, 0], [27, 0]], peak: 0.05, f: 520, open: 760, type: 'bandpass', q: 5 }));
  }],
  amb_village: [{ gain: 0.18, space: { time: 3, bright: 0.3, wet: 1 } }, s => {
    breeze(s, { peak: 0.18, f: 240, open: 560 });
    // One church bell, a long way off.
    s.track({ pan: -0.5 }, () => { for (const t of [6, 9]) s.bell({ t, f: 330, dur: 3.2, peak: 0.028, ratios: [1, 2, 2.4, 3.01], decays: [1, 0.6, 0.5, 0.3] }); });
  }],
  amb_workshop: [{ gain: 0.18, space: { time: 2, bright: 0.25, wet: 0.9 } }, s => {
    breeze(s, { peak: 0.2, f: 140, open: 300, color: 'brown' });
    // Muffled hammering somewhere in the back.
    s.track({ pan: 0.6 }, () => { for (const t of [4, 4.9, 5.8, 15.5, 16.4]) s.bell({ t, f: 520, dur: 0.35, peak: 0.016, ratios: [1, 1.8], decays: [1, 0.4] }); });
    s.track({ pan: -0.5, dry: true }, () => airSwell(s, { points: [[0, 0], [10, 0], [10.4, 1], [12, 0], [27, 0]], peak: 0.03, f: 1200, open: 1700 }));
  }],
  amb_island: [{ gain: 0.22, space: { time: 1.4, bright: 0.35, wet: 0.35 } }, s => {
    // Slow waves: build, break, and drain away. Each one is a little different.
    [[-0.5, 0, 0.8], [0.4, 8, 1], [-0.1, 16, 0.7]].forEach(([pan, t, size]) => s.track({ pan, dry: true }, () => {
      const swell = [[0, 0], [t + 0.01, 0], [t + 3, size * 0.45], [t + 3.8, size], [t + 7.5, 0.06], [Math.max(27, t + 9), 0]];
      airSwell(s, { points: swell, peak: 0.24, f: 260, open: 1100 });
    }));
    breeze(s, { peak: 0.07, f: 220, open: 450 });
    farBird(s, 13, 0.7, 1500);
  }],
  amb_city: [{ gain: 0.18, space: { time: 2, bright: 0.2, wet: 0.7 } }, s => {
    breeze(s, { peak: 0.16, f: 130, open: 260, color: 'brown' });
    // Cars passing a few streets over.
    for (const [t, pan] of [[2, -0.7], [10, 0.6], [17, -0.2]]) s.track({ pan, dry: true }, () => airSwell(s, { points: [[0, 0], [t, 0], [t + 2.4, 1], [t + 5.5, 0], [Math.max(27, t + 6), 0]], peak: 0.1, f: 220, open: 560 }));
  }],
  amb_volcano: [{ gain: 0.2, space: { time: 1.8, bright: 0.25, wet: 0.5 } }, s => {
    breeze(s, { peak: 0.5, f: 70, open: 150, color: 'brown' });
    // A few embers and slow bubbles.
    for (let i = 0; i < 9; i++) s.track({ pan: Math.random() * 1.6 - 0.8 }, () => s.noise({ t: 1 + i * 2.6 + Math.random(), dur: 0.02, peak: 0.03, type: 'bandpass', f0: 1500, q: 1.5 }));
    for (const t of [5, 5.35, 13.2, 20, 20.4]) s.tone({ t, dur: 0.18, f0: 85, f1: 150, peak: 0.06, attack: 0.03 });
  }],
  amb_gingerbread: [{ gain: 0.18, space: { time: 3, bright: 0.4, wet: 1 } }, s => {
    breeze(s, { peak: 0.14, f: 240, open: 560 });
    // A slow music box that only plays a few notes.
    [[2, 79], [3.1, 84], [4.6, 83], [12, 76], [13.1, 79], [14.6, 84]].forEach(([t, n], i) => s.track({ pan: i % 2 ? 0.4 : -0.4 }, () => s.sparkle(t, [n], { dur: 1.6, peak: 0.02 })));
  }],
};
for (const [name, [changes, render]] of Object.entries(PLACES)) upgradeSound(name, { ...PLACE, ...changes }, render);

// ---- Music ----

const beatsLong = (bars, bpm) => bars * 4 * (60 / bpm);
// Drawn one bar at a time. `ring` is how many seconds a note and its echoes may last.
const SONG = { slices: 16, ring: 5.5,  bus: 'music', studio: true, stereo: true, loop: true, lazy: true, max: 1, pitchVar: 0, volVar: 0, foldTail: true, fade: 1.6 };

// The menu theme: sixteen bars at 116 bpm in C. Bars 1-8 set the bounce, 9-16 lift it.
upgradeSound('music_menu', { ...SONG, dur: beatsLong(16, 116), warm: 1.5, space: { time: 1.1, bright: 0.55, wet: 0.14 } }, s => {
  const beat = 60 / 116;
  const at = (bar, b) => (bar * 4 + b) * beat;
  // Offbeats land a touch late for swing.
  const swing = b => (b % 1 === 0.25 || b % 1 === 0.75 ? b + 0.045 : b);
  const chords = {
    C: [48, [60, 64, 67, 72]], Am: [45, [57, 60, 64, 69]], F: [41, [57, 60, 65, 69]], G: [43, [59, 62, 67, 71]],
    Em: [40, [59, 64, 67, 71]], Dm: [38, [57, 62, 65, 69]],
  };
  const order = ['C', 'Am', 'F', 'G', 'C', 'Em', 'F', 'G', 'F', 'G', 'Em', 'Am', 'Dm', 'F', 'G', 'G'];
  const tune = [
    [[0, 76], [0.75, 79], [1.5, 84], [2.5, 83], [3, 79]], [[0, 81], [0.75, 79], [1.5, 76], [3, 72], [3.5, 74]],
    [[0, 77], [0.75, 76], [1.5, 72], [2.5, 74], [3, 77]], [[0, 74], [1, 79], [1.75, 77], [2.5, 74]],
    [[0, 76], [0.75, 79], [1.5, 84], [2.5, 86], [3, 88]], [[0, 83], [0.75, 79], [1.5, 76], [3, 79], [3.5, 83]],
    [[0, 84], [0.75, 81], [1.5, 77], [2.5, 76], [3, 74]], [[0, 79], [1, 74], [1.5, 77], [2, 83], [3, 86]],
    [[0, 84], [1, 81], [1.5, 84], [2.5, 89]], [[0, 86], [1, 83], [1.5, 86], [2.5, 91]],
    [[0, 88], [0.75, 86], [1.5, 83], [2.5, 79], [3, 83]], [[0, 84], [0.75, 83], [1.5, 81], [2.5, 76]],
    [[0, 77], [0.5, 81], [1, 84], [2, 86], [3, 84]], [[0, 81], [0.75, 84], [1.5, 89], [2.5, 88], [3, 84]],
    [[0, 83], [1, 86], [2, 83], [3, 79]], [[0, 86], [0.5, 83], [1, 79], [1.5, 83], [2, 86], [2.5, 88], [3, 91]],
  ];
  s.track({ gain: 0.85 }, () => {
    for (let b = 0; b < 16; b++) {
      for (const k of b % 4 === 3 ? [0, 1.5, 2.5, 3.5] : [0, 1.5, 2.5]) s.kick(at(b, k), 0.62);
      for (const k of [1, 3]) s.snare(at(b, k), 0.3);
    }
    // Little fills into bar nine and back to the top.
    for (const b of [7, 15]) [3.25, 3.5, 3.75].forEach((k, i) => s.snare(at(b, k), 0.14 + i * 0.05));
  });
  s.track({ pan: 0.3, gain: 0.8 }, () => {
    for (let b = 0; b < 16; b++) for (let i = 0; i < 16; i++) s.hat(at(b, swing(i / 4)), i % 4 === 2 ? 0.1 : i % 2 ? 0.03 : 0.055, i % 4 === 2 ? 0.07 : 0.025);
  });
  s.track({ gain: 1 }, () => {
    order.forEach((name, b) => {
      const root = chords[name][0];
      for (const [k, up, len] of [[0, 0, 0.5], [0.75, 0, 0.22], [1.5, 12, 0.3], [2, 0, 0.3], [2.5, 7, 0.3], [3.5, 12, 0.25]]) {
        s.synth({ t: at(b, swing(k)), note: root + up, dur: len * beat * 1.5, peak: 0.24, open: 1500, close: 220, q: 4, spread: 5 });
        s.tone({ t: at(b, swing(k)), dur: len * beat * 1.5, f0: midiFreq(root + up - (root > 42 ? 12 : 0)), peak: 0.2, attack: 0.005 });
      }
    });
  });
  s.track({ pan: -0.35, gain: 1 }, () => {
    order.forEach((name, b) => {
      for (const k of [0.5, 1.5, 2.25, 3.5]) for (const n of chords[name][1]) s.synth({ t: at(b, swing(k)), note: n, dur: 0.2, peak: 0.048, open: 3200, close: 700, spread: 9 });
    });
  });
  s.track({ gain: 1 }, () => {
    order.forEach((name, b) => {
      if (b >= 8) for (const n of chords[name][1]) s.synth({ t: at(b, 0), note: n, dur: beat * 1.6, hold: beat * 2.2, peak: 0.026, open: 1100, close: 1500, attack: 0.15, spread: 14 });
    });
  });
  s.track({ pan: 0.12, gain: 1, echo: 0.28, echoTime: beat * 0.75 }, () => {
    tune.forEach((notes, b) => notes.forEach(([k, n], i) => {
      const next = i + 1 < notes.length ? notes[i + 1][0] : 4;
      const dur = Math.min(1.4, next - k) * beat * 1.1;
      s.synth({ t: at(b, swing(k)), note: n, dur, peak: 0.085, wave: 'square', open: 4200, close: 1100, spread: 6 });
      s.tone({ t: at(b, swing(k)), dur: dur * 0.8, f0: midiFreq(n), peak: 0.09, wave: 'triangle' });
    }));
  });
  s.track({ pan: 0.5, gain: 0.8, echo: 0.3, echoTime: beat * 0.5 }, () => {
    order.forEach((name, b) => {
      const notes = chords[name][1];
      if (b % 2 || b >= 8) for (let i = 0; i < 4; i++) s.sparkle(at(b, 2 + i * 0.5), [notes[(i * 3) % 4] + 24], { dur: 0.3, peak: 0.035 });
    });
  });
});

// The last five players: a driving, uneasy loop in D minor at 128 bpm.
defSound('music_endgame', { ...SONG, gain: 0.6, dur: beatsLong(16, 128), warm: 1.8, space: { time: 1.5, bright: 0.4, wet: 0.2 } }, s => {
  const beat = 60 / 128;
  const at = (bar, b) => (bar * 4 + b) * beat;
  const roots = [38, 38, 38, 38, 34, 34, 36, 36, 38, 38, 38, 38, 34, 34, 33, 33];
  s.track({}, () => {
    roots.forEach((root, b) => {
      for (let i = 0; i < 8; i++) {
        const up = i === 3 || i === 6 ? 12 : 0;
        s.synth({ t: at(b, i / 2), note: root + up, dur: 0.2, peak: i % 4 ? 0.17 : 0.25, open: 500 + b * 70, close: 170, q: 6, spread: 6 });
      }
      s.tone({ t: at(b, 0), dur: beat * 3.4, f0: midiFreq(root), peak: 0.16, attack: 0.02 });
    });
  });
  s.track({ gain: 0.95 }, () => {
    for (let b = 0; b < 16; b++) {
      for (const [k, p] of [[0, 0.75], [0.75, 0.4], [2, 0.6], [2.75, 0.35]]) s.tone({ t: at(b, k), dur: 0.36, f0: 125, f1: 43, peak: p, attack: 0.002, sweep: 0.4 });
      if (b >= 8) for (const k of [1, 3]) s.snare(at(b, k), 0.2);
    }
    for (const b of [7, 15]) for (let i = 0; i < 8; i++) s.tone({ t: at(b, 2 + i / 4), dur: 0.2, f0: 150 + i * 9, f1: 60, peak: 0.16 + i * 0.05, attack: 0.002 });
  });
  // A clock running out.
  s.track({ pan: -0.4 }, () => {
    for (let i = 0; i < 128; i++) s.hat(i * beat / 2, i % 2 ? 0.035 : 0.07, 0.02);
    for (let i = 0; i < 64; i++) s.tone({ t: i * beat, dur: 0.03, f0: i % 2 ? 1750 : 2100, peak: 0.035, attack: 0.001 });
  });
  // Strings creeping up a half step at a time.
  s.track({ pan: 0.3 }, () => {
    const pads = [[62, 65, 69], [62, 65, 70], [58, 62, 65], [60, 64, 67], [62, 65, 69], [62, 65, 70], [58, 62, 65], [57, 61, 64]];
    pads.forEach((notes, i) => {
      for (const n of notes) s.synth({ t: at(i * 2, 0), note: n, dur: beat * 1.5, hold: beat * 5.5, peak: 0.032, open: 700, close: 1900, attack: beat, spread: 14 });
    });
  });
  s.track({ pan: 0.15, echo: 0.4, echoTime: beat * 0.75 }, () => {
    const riff = [[0, 74], [0.5, 77], [1.5, 76], [2.5, 74]];
    for (const b of [1, 3, 8, 9, 10, 11, 12]) for (const [k, n] of riff) s.synth({ t: at(b, k), note: n + (b === 12 ? -4 : 0), dur: 0.22, peak: 0.075, wave: 'square', open: 2600, close: 600, spread: 7 });
    [[14, 0, 73], [14, 1, 76], [14, 2, 79], [15, 0, 81], [15, 1, 79], [15, 2, 76], [15, 3, 73]].forEach(([b, k, n]) => s.synth({ t: at(b, k), note: n, dur: 0.3, peak: 0.075, wave: 'square', open: 2800, close: 600, spread: 7 }));
  });
});
