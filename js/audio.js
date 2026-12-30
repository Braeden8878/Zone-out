// The audio manager. The main guns are real recordings (recordedSounds.js); everything else is
// made with Web Audio synthesis, so the game still works from file://. Each made sound is built from layers (a noise burst,
// a low thump, a filtered tail, metal rings and clicks) and rendered once into a buffer with an
// OfflineAudioContext, usually in a few variations. Playing a sound is then just a buffer through
// a pooled voice strip (gain, stereo pan and a low-pass filter for distance), so dozens of sounds
// at once stay cheap. Everything meets in five buses (effects, music, background, UI and master) with a
// compressor on the master output.

const AUDIO_RATE = 44100;
// How much louder the finished mix is made, just before the limiter that stops it distorting.
const MIX_BOOST = 2;

// ---- Small DSP helpers used while rendering ----

function fillNoise(data, color) {
  if (color === 'brown') {
    let last = 0;
    for (let i = 0; i < data.length; i++) {
      last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
      data[i] = last * 3.5;
    }
  } else if (color === 'pink') {
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < data.length; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.99765 * b0 + w * 0.099046;
      b1 = 0.963 * b1 + w * 0.2965164;
      b2 = 0.57 * b2 + w * 1.0526913;
      data[i] = (b0 + b1 + b2 + w * 0.1848) * 0.2;
    }
  } else {
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }
}

// Soft clipping adds punch and grit to gunshots and explosions.
function driveCurve(amount) {
  const n = 1024;
  const curve = new Float32Array(n);
  const k = amount * 9;
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    curve[i] = ((1 + k) * x) / (1 + k * Math.abs(x));
  }
  return curve;
}

// A short decaying noise impulse: the "room" or open-air slap around a sound.
function makeImpulse(ctx, seconds, decay) {
  const len = Math.max(1, Math.floor(seconds * ctx.sampleRate));
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
  return buf;
}

function midiFreq(note) {
  return 440 * Math.pow(2, (note - 69) / 12);
}

// Builds layered sounds inside an (offline) audio context.
class Synth {
  constructor(ctx, opts = {}) {
    this.ctx = ctx;
    this.rate = ctx.sampleRate;
    this.out = ctx.createGain();
    let end = this.out;
    if (opts.drive) {
      const shaper = ctx.createWaveShaper();
      shaper.curve = driveCurve(opts.drive);
      shaper.oversample = '4x';
      end.connect(shaper);
      end = shaper;
    }
    end.connect(ctx.destination);
    if (opts.room) {
      const [time, decay, wet] = opts.room;
      const conv = ctx.createConvolver();
      conv.buffer = makeImpulse(ctx, time, decay);
      const wetGain = ctx.createGain();
      wetGain.gain.value = wet;
      this.out.connect(conv);
      conv.connect(wetGain);
      wetGain.connect(ctx.destination);
    }
  }

  env(param, t, peak, attack, dur, hold = 0) {
    param.setValueAtTime(0, t);
    param.linearRampToValueAtTime(peak, t + attack);
    if (hold) param.setValueAtTime(peak, t + attack + hold);
    param.exponentialRampToValueAtTime(0.0001, t + attack + hold + Math.max(0.004, dur));
  }

  noiseSource(seconds, color) {
    const len = Math.max(1, Math.ceil(seconds * this.rate));
    const buf = this.ctx.createBuffer(1, len, this.rate);
    fillNoise(buf.getChannelData(0), color);
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    return src;
  }

  // A filtered noise burst with an attack/decay envelope and an optional filter sweep.
  noise({ t = 0, dur, peak = 0.5, attack = 0.001, hold = 0, type = 'lowpass', f0 = 8000, f1 = f0, q = 0.7, sweep = 1, color = 'white', hp = 0 }) {
    const total = attack + hold + dur;
    const src = this.noiseSource(total + 0.03, color);
    const filter = this.ctx.createBiquadFilter();
    filter.type = type;
    filter.Q.value = q;
    filter.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) filter.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + attack + hold + dur * sweep);
    let node = src.connect(filter);
    if (hp) {
      const h = this.ctx.createBiquadFilter();
      h.type = 'highpass';
      h.frequency.value = hp;
      node = node.connect(h);
    }
    const g = this.ctx.createGain();
    this.env(g.gain, t, peak, attack, dur, hold);
    node.connect(g).connect(this.out);
    src.start(t);
  }

  // An oscillator with a pitch glide, optional low-pass and vibrato.
  tone({ t = 0, dur, f0, f1 = f0, wave = 'sine', peak = 0.5, attack = 0.002, hold = 0, sweep = 1, lp = 0, vib = 0, vibRate = 6, detune = 0 }) {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    osc.type = wave;
    osc.detune.value = detune;
    osc.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) osc.frequency.exponentialRampToValueAtTime(Math.max(10, f1), t + attack + hold + dur * sweep);
    if (vib) {
      const lfo = ctx.createOscillator();
      const depth = ctx.createGain();
      lfo.frequency.value = vibRate;
      depth.gain.value = vib;
      lfo.connect(depth).connect(osc.frequency);
      lfo.start(t);
      lfo.stop(t + attack + hold + dur + 0.05);
    }
    let node = osc;
    if (lp) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = lp;
      node = node.connect(f);
    }
    const g = ctx.createGain();
    this.env(g.gain, t, peak, attack, dur, hold);
    node.connect(g).connect(this.out);
    osc.start(t);
    osc.stop(t + attack + hold + dur + 0.05);
  }

  // Inharmonic partials: metal pings, bells, coins and ricochets.
  bell({ t = 0, f, dur = 0.6, peak = 0.3, ratios = [1, 2.76, 5.4, 8.93], decays = [1, 0.55, 0.35, 0.2] }) {
    ratios.forEach((r, i) => {
      this.tone({ t, dur: dur * decays[i], f0: f * r, peak: peak / (1 + i * 0.7), attack: 0.001 });
    });
  }

  // Low pitch drop: the body of a gunshot, a footstep or a boom.
  thump({ t = 0, f0 = 150, f1 = 45, dur = 0.15, peak = 0.8 }) {
    this.tone({ t, dur, f0, f1, peak, attack: 0.001, sweep: 0.6 });
  }

  // Sparse random pops written straight into a buffer: crackling fire, debris, electricity.
  crackle({ t = 0, dur, density = 30, peak = 0.4, type = 'bandpass', f = 2500, q = 1, decayMs = 4 }) {
    const len = Math.ceil(dur * this.rate);
    const buf = this.ctx.createBuffer(1, len, this.rate);
    const d = buf.getChannelData(0);
    const pops = Math.round(density * dur);
    const decay = Math.max(1, (decayMs / 1000) * this.rate);
    for (let p = 0; p < pops; p++) {
      const at = Math.floor(Math.random() * len);
      const amp = 0.3 + Math.random() * 0.7;
      const n = Math.min(len - at, Math.floor(decay * 6));
      for (let i = 0; i < n; i++) d[at + i] += (Math.random() * 2 - 1) * amp * Math.exp(-i / decay);
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const filter = this.ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = f;
    filter.Q.value = q;
    const g = this.ctx.createGain();
    g.gain.value = peak;
    src.connect(filter).connect(g).connect(this.out);
    src.start(t);
  }

  // A steady noise bed with slow swells in volume and tone, for ambience and loops.
  bed({ t = 0, dur, peak = 0.3, type = 'lowpass', f = 600, q = 0.7, color = 'pink', lfoRate = 0, lfoDepth = 0, sweepRate = 0, sweepDepth = 0 }) {
    const ctx = this.ctx;
    const src = this.noiseSource(dur + 0.05, color);
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = f;
    filter.Q.value = q;
    const g = ctx.createGain();
    g.gain.value = peak;
    if (lfoRate) {
      const lfo = ctx.createOscillator();
      const depth = ctx.createGain();
      lfo.frequency.value = lfoRate;
      depth.gain.value = peak * lfoDepth;
      lfo.connect(depth).connect(g.gain);
      lfo.start(t);
    }
    if (sweepRate) {
      const lfo = ctx.createOscillator();
      const depth = ctx.createGain();
      lfo.frequency.value = sweepRate;
      lfo.phase = Math.random();
      depth.gain.value = sweepDepth;
      lfo.connect(depth).connect(filter.frequency);
      lfo.start(t);
    }
    src.connect(filter).connect(g).connect(this.out);
    src.start(t);
  }

  // A cluster of tiny bell hits: sleigh bells.
  jingle(t, peak = 0.12, base = 2600) {
    for (let i = 0; i < 7; i++) {
      this.bell({ t: t + i * 0.035 + Math.random() * 0.02, f: base + Math.random() * 1600, dur: 0.25, peak: peak * (1 - i * 0.08), ratios: [1, 2.4, 3.9], decays: [1, 0.5, 0.3] });
    }
  }

  // A plucked note with a little harmonic, for music.
  pluck(t, note, dur, peak, wave = 'triangle', lp = 3200) {
    const f = midiFreq(note);
    this.tone({ t, dur, f0: f, wave, peak, attack: 0.004, lp });
    this.tone({ t, dur: dur * 0.5, f0: f * 2, wave: 'sine', peak: peak * 0.25, attack: 0.004 });
  }
}

// ---- Sound definitions ----
//
// name: { dur, variants, bus, gain, range (how far it carries), max (voices of this sound at
// once), pitchVar, render(s, variant) }. Loops have loop: true and are rendered when first used.

const SOUND_DEFS = {};

function defSound(name, opts, render) {
  SOUND_DEFS[name] = {
    variants: 1, bus: 'sfx', gain: 0.6, range: 1600, max: 4, pitchVar: 0.03, volVar: 0.1, priority: 1,
    ...opts, name, render,
  };
}

// Shared gunshot builder: crack (transient), body (band-passed blast), thump, tail, mechanics.
function gunshot(s, o) {
  const k = o.size || 1;
  s.noise({ dur: o.crackDur || 0.012, peak: 0.9, type: 'highpass', f0: o.crack || 3000, q: 0.5 });
  s.noise({ dur: o.bodyDur || 0.09, peak: 0.8, type: 'bandpass', f0: o.body0 || 1800, f1: o.body1 || 600, q: o.bodyQ || 0.9, sweep: 0.8 });
  s.noise({ dur: o.blastDur || 0.12, peak: 0.6 * k, type: 'lowpass', f0: o.blast0 || 2500, f1: o.blast1 || 300, color: 'pink' });
  s.thump({ f0: o.thump0 || 160, f1: o.thump1 || 50, dur: o.thumpDur || 0.12, peak: 0.9 * k });
  if (o.tail) s.noise({ t: 0.02, dur: o.tail, peak: 0.18 * k, type: 'lowpass', f0: o.tailF || 900, f1: 150, attack: 0.03, color: 'pink' });
  if (o.ring) s.bell({ t: 0.003, f: o.ring, dur: 0.25, peak: 0.08 });
}

const GUN = { bus: 'sfx', max: 6, pitchVar: 0.05, priority: 3 };

defSound('pistol', { ...GUN, dur: 0.5, variants: 4, gain: 0.55, range: 3400, drive: 0.4, room: [0.35, 3, 0.25] }, s => {
  gunshot(s, { body0: 2100, body1: 750, thump0: 175, thump1: 60, tail: 0.3 });
  s.noise({ t: 0.05, dur: 0.025, peak: 0.12, type: 'bandpass', f0: 3800, q: 3 });
});
defSound('revolver', { ...GUN, dur: 0.9, variants: 3, gain: 0.7, range: 4200, drive: 0.5, room: [0.6, 2.5, 0.3] }, s => {
  s.noise({ dur: 0.01, peak: 0.25, type: 'bandpass', f0: 4200, q: 4 });
  gunshot(s, { size: 1.25, crack: 2500, body0: 1300, body1: 380, bodyDur: 0.16, blastDur: 0.22, thump0: 125, thump1: 40, thumpDur: 0.22, tail: 0.6, ring: 1150 });
});
defSound('smg', { ...GUN, dur: 0.3, variants: 4, gain: 0.42, range: 3000, max: 8, drive: 0.35, room: [0.25, 3, 0.2] }, s => {
  gunshot(s, { crack: 4200, crackDur: 0.007, body0: 2700, body1: 1300, bodyDur: 0.05, blastDur: 0.07, thump0: 230, thump1: 85, thumpDur: 0.05, tail: 0.16, tailF: 1400 });
  s.bell({ t: 0.03, f: 2900, dur: 0.05, peak: 0.05 });
});
defSound('burstRifle', { ...GUN, dur: 0.45, variants: 4, gain: 0.5, range: 3800, max: 8, drive: 0.4, room: [0.35, 3, 0.25] }, s => {
  gunshot(s, { crack: 3400, body0: 2200, body1: 850, bodyDur: 0.07, thump0: 185, thump1: 62, thumpDur: 0.08, tail: 0.26, tailF: 1200 });
});
defSound('rifle', { ...GUN, dur: 0.6, variants: 4, gain: 0.55, range: 4200, max: 8, drive: 0.45, room: [0.45, 2.8, 0.28] }, s => {
  gunshot(s, { size: 1.1, crack: 3200, body0: 1600, body1: 600, bodyDur: 0.1, blastDur: 0.14, thump0: 150, thump1: 48, thumpDur: 0.12, tail: 0.42 });
});
defSound('shotgun', { ...GUN, dur: 1.0, variants: 3, gain: 0.75, range: 3800, drive: 0.6, room: [0.6, 2.5, 0.3] }, s => {
  gunshot(s, { size: 1.7, crack: 2200, crackDur: 0.02, body0: 1300, body1: 260, bodyDur: 0.24, blast0: 3000, blast1: 180, blastDur: 0.4, thump0: 100, thump1: 30, thumpDur: 0.38, tail: 0.65 });
  // An extra low punch so it feels heavier than any rifle.
  s.thump({ t: 0.004, f0: 75, f1: 26, dur: 0.35, peak: 0.55 });
  // The pump: back and forward.
  s.noise({ t: 0.42, dur: 0.05, peak: 0.25, type: 'bandpass', f0: 1800, q: 2 });
  s.bell({ t: 0.42, f: 900, dur: 0.06, peak: 0.08 });
  s.noise({ t: 0.56, dur: 0.06, peak: 0.32, type: 'bandpass', f0: 1400, q: 2 });
  s.thump({ t: 0.56, f0: 320, f1: 160, dur: 0.05, peak: 0.25 });
});
defSound('doubleBarrel', { ...GUN, dur: 1.2, variants: 3, gain: 0.85, range: 4200, drive: 0.7, room: [0.8, 2.2, 0.32] }, s => {
  gunshot(s, { size: 1.7, crack: 2000, crackDur: 0.025, body0: 1200, body1: 220, bodyDur: 0.26, blast0: 2800, blast1: 160, blastDur: 0.45, thump0: 95, thump1: 30, thumpDur: 0.38, tail: 0.8, tailF: 700 });
  s.thump({ t: 0.006, f0: 80, f1: 28, dur: 0.4, peak: 0.6 });
  s.thump({ t: 0.02, f0: 60, f1: 22, dur: 0.5, peak: 0.45 });
});
defSound('sniper', { ...GUN, dur: 1.7, variants: 3, gain: 0.85, range: 7000, drive: 0.6, room: [1.2, 2, 0.35] }, s => {
  s.noise({ dur: 0.006, peak: 1, type: 'highpass', f0: 5500 });
  gunshot(s, { size: 1.6, crack: 4500, body0: 1100, body1: 280, bodyDur: 0.18, blast0: 3000, blast1: 200, blastDur: 0.3, thump0: 90, thump1: 30, thumpDur: 0.45, tail: 1.1, tailF: 700 });
  // A distant echo off the hills.
  s.noise({ t: 0.3, dur: 0.4, peak: 0.12, type: 'lowpass', f0: 800, f1: 200, attack: 0.02, color: 'pink' });
  // Working the bolt.
  s.noise({ t: 0.85, dur: 0.04, peak: 0.18, type: 'bandpass', f0: 2600, q: 3 });
  s.bell({ t: 0.85, f: 1400, dur: 0.07, peak: 0.06 });
  s.noise({ t: 1.05, dur: 0.05, peak: 0.22, type: 'bandpass', f0: 2000, q: 3 });
  s.thump({ t: 1.05, f0: 400, f1: 200, dur: 0.04, peak: 0.15 });
});
defSound('minigun', { ...GUN, dur: 0.18, variants: 5, gain: 0.36, range: 3400, max: 6, pitchVar: 0.07, drive: 0.4 }, s => {
  gunshot(s, { crack: 3800, crackDur: 0.006, body0: 2400, body1: 1100, bodyDur: 0.04, blastDur: 0.05, thump0: 210, thump1: 90, thumpDur: 0.04 });
});
// The dev-only Minigun Sniper: a sharp, short sniper crack with an electric zing. Only its holder
// ever hears this one; everyone else hears a normal sniper (server/world.js).
defSound('devSniper', { ...GUN, dur: 0.34, variants: 4, gain: 0.5, range: 5000, max: 8, pitchVar: 0.06, drive: 0.5, room: [0.5, 2, 0.25] }, s => {
  s.noise({ dur: 0.005, peak: 0.9, type: 'highpass', f0: 6000 });
  gunshot(s, { size: 1.2, crack: 4800, crackDur: 0.008, body0: 1800, body1: 500, bodyDur: 0.06, blastDur: 0.08, thump0: 140, thump1: 50, thumpDur: 0.08, tail: 0.22, tailF: 900 });
  s.tone({ dur: 0.16, f0: 2400, f1: 600, wave: 'square', peak: 0.08, attack: 0.002, lp: 3000, sweep: 1 });
});
defSound('spinUp', { dur: 0.9, gain: 0.35, range: 1800, max: 2 }, s => {
  s.tone({ dur: 0.85, f0: 90, f1: 520, wave: 'sawtooth', peak: 0.25, attack: 0.3, lp: 1800, sweep: 1 });
  s.noise({ dur: 0.85, peak: 0.3, type: 'bandpass', f0: 400, f1: 2400, q: 3, attack: 0.3 });
});
defSound('spinDown', { dur: 1.1, gain: 0.3, range: 1800, max: 2 }, s => {
  s.tone({ dur: 1.0, f0: 520, f1: 70, wave: 'sawtooth', peak: 0.25, lp: 1600, sweep: 1 });
  s.noise({ dur: 1.0, peak: 0.25, type: 'bandpass', f0: 2400, f1: 300, q: 3 });
});
defSound('bow', { ...GUN, dur: 0.45, variants: 3, gain: 0.5, range: 1500 }, s => {
  s.tone({ dur: 0.22, f0: 190, f1: 120, wave: 'triangle', peak: 0.6, vib: 14, vibRate: 30 });
  s.tone({ dur: 0.12, f0: 380, f1: 240, wave: 'sine', peak: 0.25 });
  s.noise({ dur: 0.04, peak: 0.4, type: 'bandpass', f0: 1400, q: 1.5 });
  s.noise({ t: 0.02, dur: 0.22, peak: 0.2, type: 'bandpass', f0: 900, f1: 3500, q: 1.2, attack: 0.04 });
});
defSound('bowDraw', { dur: 0.6, gain: 0.3, range: 900, max: 2 }, s => {
  s.tone({ dur: 0.5, f0: 95, f1: 150, wave: 'sawtooth', peak: 0.1, attack: 0.15, lp: 600, vib: 6, vibRate: 22 });
  s.noise({ dur: 0.45, peak: 0.12, type: 'bandpass', f0: 700, f1: 1400, q: 4, attack: 0.15 });
});
defSound('crossbow', { ...GUN, dur: 0.4, variants: 3, gain: 0.55, range: 1300 }, s => {
  s.noise({ dur: 0.012, peak: 0.6, type: 'highpass', f0: 2800 });
  s.tone({ dur: 0.08, f0: 330, f1: 130, wave: 'square', peak: 0.18, lp: 1800 });
  s.tone({ dur: 0.18, f0: 150, f1: 95, wave: 'triangle', peak: 0.45, vib: 10, vibRate: 35 });
  s.thump({ f0: 220, f1: 90, dur: 0.06, peak: 0.4 });
  s.noise({ t: 0.02, dur: 0.15, peak: 0.15, type: 'bandpass', f0: 1200, f1: 4000, q: 1.5 });
});
defSound('rocket', { ...GUN, dur: 1.2, variants: 2, gain: 0.75, range: 5000, drive: 0.4, room: [0.5, 2.5, 0.25] }, s => {
  s.noise({ dur: 0.02, peak: 0.7, type: 'highpass', f0: 2500 });
  s.thump({ f0: 140, f1: 45, dur: 0.25, peak: 0.9 });
  s.noise({ dur: 1.0, peak: 0.55, type: 'bandpass', f0: 500, f1: 2200, q: 1, attack: 0.05, sweep: 0.8 });
  s.noise({ dur: 0.9, peak: 0.3, type: 'lowpass', f0: 1400, f1: 300, color: 'brown', attack: 0.04 });
});
defSound('giftLauncher', { ...GUN, dur: 0.6, variants: 2, gain: 0.6, range: 3200, drive: 0.3 }, s => {
  s.tone({ dur: 0.22, f0: 280, f1: 85, wave: 'triangle', peak: 0.7 });
  s.noise({ dur: 0.2, peak: 0.45, type: 'lowpass', f0: 1100, f1: 200, color: 'pink' });
  s.noise({ dur: 0.02, peak: 0.4, type: 'highpass', f0: 3000 });
  s.jingle(0.03, 0.08, 3000);
});
defSound('snowballLauncher', { ...GUN, dur: 0.4, variants: 3, gain: 0.5, range: 2600 }, s => {
  s.noise({ dur: 0.14, peak: 0.55, type: 'lowpass', f0: 1500, f1: 280, color: 'pink' });
  s.tone({ dur: 0.1, f0: 430, f1: 160, peak: 0.35 });
  s.crackle({ t: 0.01, dur: 0.12, density: 220, peak: 0.25, f: 3500, decayMs: 2 });
});
defSound('hiveLauncher', { ...GUN, dur: 0.6, variants: 2, gain: 0.55, range: 2800 }, s => {
  s.tone({ dur: 0.2, f0: 220, f1: 90, wave: 'triangle', peak: 0.6 });
  s.noise({ dur: 0.14, peak: 0.4, type: 'lowpass', f0: 1000, f1: 300 });
  s.tone({ t: 0.05, dur: 0.45, f0: 230, f1: 210, wave: 'sawtooth', peak: 0.08, lp: 1200, vib: 20, vibRate: 40 });
});
defSound('stinger', { ...GUN, dur: 0.25, variants: 3, gain: 0.45, range: 2200, max: 6 }, s => {
  s.noise({ dur: 0.05, peak: 0.5, type: 'highpass', f0: 3200 });
  s.tone({ dur: 0.06, f0: 950, f1: 420, wave: 'triangle', peak: 0.3 });
  s.noise({ t: 0.01, dur: 0.12, peak: 0.15, type: 'bandpass', f0: 2500, f1: 5000, q: 2 });
});
// Ultimate (Mythic-only) weapons.
defSound('stormCaller', { ...GUN, dur: 0.9, variants: 3, gain: 0.65, range: 4500, drive: 0.5, room: [0.6, 2.2, 0.3] }, s => {
  s.crackle({ dur: 0.25, density: 400, peak: 0.9, type: 'highpass', f: 2500, decayMs: 1.5 });
  s.tone({ dur: 0.14, f0: 1900, f1: 260, wave: 'square', peak: 0.12, lp: 5000 });
  s.thump({ f0: 90, f1: 32, dur: 0.6, peak: 0.6 });
  s.noise({ t: 0.05, dur: 0.6, peak: 0.25, type: 'lowpass', f0: 700, f1: 80, color: 'brown' });
});
defSound('singularity', { ...GUN, dur: 1.2, variants: 2, gain: 0.65, range: 4500, room: [0.8, 2, 0.35] }, s => {
  s.tone({ dur: 0.9, f0: 320, f1: 55, wave: 'sine', peak: 0.7 });
  s.tone({ dur: 0.5, f0: 180, f1: 950, wave: 'triangle', peak: 0.2, vib: 30, vibRate: 12 });
  s.noise({ dur: 0.7, peak: 0.25, type: 'bandpass', f0: 300, f1: 1500, q: 4 });
});
defSound('railgun', { ...GUN, dur: 1.3, variants: 2, gain: 0.75, range: 6000, drive: 0.5, room: [0.9, 2, 0.35] }, s => {
  s.tone({ dur: 0.45, f0: 2600, f1: 110, wave: 'sawtooth', peak: 0.2, lp: 7000 });
  s.noise({ dur: 0.008, peak: 1, type: 'highpass', f0: 5000 });
  s.noise({ dur: 0.35, peak: 0.6, type: 'bandpass', f0: 3200, f1: 500, q: 1.5 });
  s.thump({ f0: 70, f1: 30, dur: 0.6, peak: 0.85 });
  s.bell({ t: 0.01, f: 1800, dur: 0.8, peak: 0.1 });
});
// The six newer Mythic specials.
defSound('frostStaff', { ...GUN, dur: 0.9, variants: 2, gain: 0.6, range: 4000, room: [0.7, 2.2, 0.3] }, s => {
  s.noise({ dur: 0.5, peak: 0.5, type: 'highpass', f0: 3000, f1: 7000, attack: 0.02 });
  [2093, 2637, 3136, 4186].forEach((f, i) => s.bell({ t: i * 0.04, f, dur: 0.6, peak: 0.1, ratios: [1, 2.4], decays: [1, 0.4] }));
  s.tone({ dur: 0.4, f0: 1200, f1: 300, wave: 'triangle', peak: 0.15 });
});
defSound('frostNova', { dur: 1.3, variants: 2, gain: 0.75, range: 4000, max: 3, priority: 3, room: [0.8, 2.4, 0.35] }, s => {
  s.crackle({ dur: 0.6, density: 220, peak: 0.6, type: 'highpass', f: 3500, decayMs: 3 });
  s.noise({ dur: 0.9, peak: 0.5, type: 'bandpass', f0: 5000, f1: 900, q: 1.2 });
  s.thump({ f0: 120, f1: 40, dur: 0.5, peak: 0.6 });
  [1760, 2217, 2794].forEach((f, i) => s.bell({ t: 0.05 + i * 0.05, f, dur: 0.9, peak: 0.1 }));
});
defSound('gravityGun', { ...GUN, dur: 1, variants: 2, gain: 0.65, range: 4000, room: [0.7, 2, 0.3] }, s => {
  s.tone({ dur: 0.7, f0: 90, f1: 420, wave: 'sawtooth', peak: 0.25, lp: 1400, vib: 20, vibRate: 18 });
  s.tone({ dur: 0.5, f0: 60, f1: 40, wave: 'sine', peak: 0.6 });
  s.noise({ dur: 0.4, peak: 0.25, type: 'bandpass', f0: 400, f1: 1800, q: 3 });
});
defSound('gravityPull', { dur: 1.4, gain: 0.6, range: 3500, max: 3, priority: 2 }, s => {
  s.tone({ dur: 1.2, f0: 40, f1: 160, wave: 'sine', peak: 0.7, vib: 8, vibRate: 7, attack: 0.1 });
  s.noise({ dur: 1.2, peak: 0.35, type: 'bandpass', f0: 1800, f1: 250, q: 3, attack: 0.2, color: 'pink' });
});
defSound('gravityLaunch', { dur: 1, variants: 2, gain: 0.8, range: 4500, max: 3, priority: 3, drive: 0.4 }, s => {
  s.thump({ f0: 140, f1: 30, dur: 0.6, peak: 1 });
  s.noise({ dur: 0.6, peak: 0.6, type: 'lowpass', f0: 3000, f1: 200 });
  s.tone({ dur: 0.3, f0: 300, f1: 1400, wave: 'square', peak: 0.1, lp: 4000 });
});
defSound('meteorMarker', { ...GUN, dur: 0.6, gain: 0.5, range: 1500 }, s => {
  [880, 1320, 880].forEach((f, i) => s.tone({ t: i * 0.09, dur: 0.07, f0: f, wave: 'square', peak: 0.12, lp: 3500 }));
  s.noise({ dur: 0.15, peak: 0.3, type: 'bandpass', f0: 900, f1: 2400, q: 1.5 });
});
defSound('meteorWhistle', { dur: 2.4, gain: 0.7, range: 6000, max: 2, priority: 3 }, s => {
  s.tone({ dur: 2.2, f0: 2600, f1: 380, wave: 'sine', peak: 0.3, attack: 0.3, vib: 25, vibRate: 9 });
  s.noise({ t: 1.2, dur: 1, peak: 0.4, type: 'bandpass', f0: 600, f1: 2400, q: 1, attack: 0.6, color: 'pink' });
});
defSound('meteorImpact', { dur: 2.6, variants: 2, gain: 1, range: 9000, max: 2, priority: 4, drive: 0.6, room: [1, 3, 0.4] }, s => {
  s.thump({ f0: 90, f1: 22, dur: 1.4, peak: 1 });
  s.noise({ dur: 1.8, peak: 0.9, type: 'lowpass', f0: 2600, f1: 90, color: 'brown' });
  s.crackle({ t: 0.1, dur: 1.2, density: 60, peak: 0.5, type: 'bandpass', f: 1500, decayMs: 6 });
});
defSound('discLauncher', { ...GUN, dur: 0.5, variants: 3, gain: 0.5, range: 2800 }, s => {
  s.noise({ dur: 0.3, peak: 0.6, type: 'bandpass', f0: 3800, f1: 1600, q: 3 });
  s.tone({ dur: 0.25, f0: 1400, f1: 900, wave: 'sawtooth', peak: 0.1, lp: 5000, vib: 60, vibRate: 40 });
  s.thump({ f0: 160, f1: 70, dur: 0.12, peak: 0.5 });
});
defSound('discBounce', { dur: 0.35, variants: 4, gain: 0.45, range: 1800, max: 5, pitchVar: 0.1 }, s => {
  s.bell({ f: 2400, dur: 0.25, peak: 0.25, ratios: [1, 2.7, 4.1], decays: [1, 0.5, 0.3] });
  s.noise({ dur: 0.05, peak: 0.6, type: 'highpass', f0: 4000 });
});
defSound('discHit', { dur: 0.3, variants: 3, gain: 0.5, range: 1500, max: 4 }, s => {
  s.noise({ dur: 0.18, peak: 0.6, type: 'bandpass', f0: 2600, f1: 700, q: 2 });
  s.thump({ f0: 200, f1: 80, dur: 0.1, peak: 0.6 });
});
defSound('droneLauncher', { ...GUN, dur: 0.5, gain: 0.5, range: 2000 }, s => {
  s.noise({ dur: 0.25, peak: 0.5, type: 'lowpass', f0: 1200, f1: 300 });
  s.tone({ dur: 0.3, f0: 400, f1: 900, wave: 'triangle', peak: 0.2 });
});
defSound('droneDeploy', { dur: 0.9, gain: 0.55, range: 2200, max: 2 }, s => {
  s.tone({ dur: 0.8, f0: 160, f1: 520, wave: 'sawtooth', peak: 0.12, lp: 1800, vib: 30, vibRate: 30, attack: 0.1 });
  [988, 1319].forEach((f, i) => s.tone({ t: 0.35 + i * 0.1, dur: 0.08, f0: f, wave: 'square', peak: 0.1, lp: 4000 }));
});
defSound('droneShot', { ...GUN, dur: 0.25, variants: 3, gain: 0.32, range: 2400, max: 4 }, s => {
  s.noise({ dur: 0.06, peak: 0.8, type: 'bandpass', f0: 3200, f1: 1800, q: 1.4 });
  s.tone({ dur: 0.07, f0: 1800, f1: 600, wave: 'square', peak: 0.12, lp: 6000 });
});
defSound('shrinkRay', { ...GUN, dur: 0.7, variants: 2, gain: 0.55, range: 3000 }, s => {
  s.tone({ dur: 0.45, f0: 300, f1: 2400, wave: 'sine', peak: 0.35, vib: 80, vibRate: 25 });
  s.tone({ dur: 0.45, f0: 310, f1: 2450, wave: 'triangle', peak: 0.15 });
  s.noise({ dur: 0.1, peak: 0.2, type: 'highpass', f0: 5000 });
});
defSound('shrink', { dur: 0.8, gain: 0.5, range: 1800, max: 3 }, s => {
  s.tone({ dur: 0.6, f0: 1600, f1: 3200, wave: 'sine', peak: 0.25, vib: 40, vibRate: 22 });
  [2637, 3520].forEach((f, i) => s.bell({ t: 0.1 + i * 0.08, f, dur: 0.3, peak: 0.08 }));
});
// A Mythic kill: a rising rainbow chime over a deep boom.
defSound('mythicKill', { dur: 1.4, variants: 2, gain: 0.6, range: 3000, max: 2, priority: 3, room: [0.8, 2, 0.3] }, s => {
  s.thump({ f0: 110, f1: 35, dur: 0.5, peak: 0.7 });
  [1047, 1319, 1568, 2093, 2637].forEach((f, i) => s.bell({ t: i * 0.05, f, dur: 0.7, peak: 0.1, ratios: [1, 2.01], decays: [1, 0.4] }));
});
// Boss Mode.
defSound('bossRoar', { dur: 2.2, gain: 0.8, range: 6000, max: 1, priority: 4, room: [1.4, 2, 0.4] }, s => {
  s.tone({ dur: 1.6, f0: 110, f1: 70, wave: 'sawtooth', peak: 0.35, lp: 900, attack: 0.08, vib: 8, vibRate: 7 });
  s.tone({ dur: 1.4, f0: 165, f1: 95, wave: 'square', peak: 0.15, lp: 700, attack: 0.1, vib: 10, vibRate: 9 });
  s.noise({ dur: 1.5, peak: 0.4, type: 'lowpass', f0: 900, f1: 200, color: 'brown', attack: 0.1 });
  s.thump({ f0: 70, f1: 30, dur: 0.8, peak: 0.6 });
});
defSound('bossRumble', { dur: 3, gain: 0.6, bus: 'ui', max: 1 }, s => {
  s.noise({ dur: 2.8, peak: 0.6, type: 'lowpass', f0: 160, f1: 60, color: 'brown', attack: 0.6 });
  s.thump({ t: 0.4, f0: 60, f1: 30, dur: 0.6, peak: 0.5 });
  s.thump({ t: 1.4, f0: 60, f1: 30, dur: 0.6, peak: 0.6 });
});
defSound('bossAlert', { dur: 0.9, gain: 0.45, bus: 'ui', max: 1 }, s => {
  s.tone({ dur: 0.25, f0: 440, wave: 'square', peak: 0.15, lp: 2000 });
  s.tone({ t: 0.3, dur: 0.25, f0: 440, wave: 'square', peak: 0.15, lp: 2000 });
});
defSound('bossWindup', { dur: 1, gain: 0.5, range: 2500, max: 2 }, s => {
  s.tone({ dur: 0.9, f0: 80, f1: 200, wave: 'sawtooth', peak: 0.25, lp: 800, attack: 0.2 });
  s.noise({ dur: 0.8, peak: 0.2, type: 'lowpass', f0: 300, f1: 900, color: 'brown', attack: 0.3 });
});
defSound('bossCharge', { dur: 1, gain: 0.5, range: 2500, max: 1 }, s => {
  s.tone({ dur: 0.9, f0: 300, f1: 1400, wave: 'sawtooth', peak: 0.15, lp: 3000, attack: 0.1, vib: 20, vibRate: 30 });
});
defSound('bossLaser', { dur: 2.7, gain: 0.5, range: 3000, max: 1 }, s => {
  s.tone({ dur: 2.6, f0: 220, f1: 200, wave: 'sawtooth', peak: 0.2, lp: 2400, vib: 15, vibRate: 40 });
  s.noise({ dur: 2.6, peak: 0.25, type: 'bandpass', f0: 2400, q: 2, hold: 2.2 });
});
defSound('bossSlam', { dur: 1.6, gain: 0.9, range: 5000, max: 2, priority: 4, drive: 0.5 }, s => {
  s.thump({ f0: 90, f1: 22, dur: 1, peak: 1 });
  s.noise({ dur: 1.2, peak: 0.7, type: 'lowpass', f0: 900, f1: 60, color: 'brown', sweep: 0.6 });
  s.crackle({ t: 0.05, dur: 0.8, density: 35, peak: 0.3, f: 1200, decayMs: 6 });
});
defSound('bossThrow', { dur: 0.5, gain: 0.5, range: 2500, max: 2 }, s => {
  s.noise({ dur: 0.4, peak: 0.4, type: 'bandpass', f0: 500, f1: 1600, q: 1 });
  s.thump({ f0: 120, f1: 50, dur: 0.2, peak: 0.4 });
});
defSound('bossStep', { dur: 0.6, gain: 0.55, range: 1800, max: 2 }, s => {
  s.thump({ f0: 70, f1: 28, dur: 0.45, peak: 0.9 });
  s.noise({ dur: 0.3, peak: 0.2, type: 'lowpass', f0: 400, f1: 80, color: 'brown' });
});
defSound('bossDefeat', { dur: 3.5, gain: 0.8, bus: 'ui', max: 1 }, s => {
  s.tone({ dur: 1.4, f0: 140, f1: 40, wave: 'sawtooth', peak: 0.3, lp: 800 });
  s.thump({ t: 0.2, f0: 80, f1: 20, dur: 1.2, peak: 0.9 });
  [523, 659, 784, 1047, 1319].forEach((f, i) => s.bell({ t: 1 + i * 0.1, f, dur: 0.9, peak: 0.14, ratios: [1, 2.01], decays: [1, 0.4] }));
});

// Team play: knocked down, revived, and a ping.
defSound('knocked', { dur: 0.9, gain: 0.6, range: 2500, max: 2, priority: 3 }, s => {
  s.thump({ f0: 160, f1: 45, dur: 0.35, peak: 0.8 });
  s.tone({ dur: 0.6, f0: 520, f1: 180, wave: 'triangle', peak: 0.25 });
  s.noise({ dur: 0.2, peak: 0.3, type: 'lowpass', f0: 1800, f1: 300 });
});
defSound('revived', { dur: 1, gain: 0.5, bus: 'ui', max: 1 }, s => {
  [523, 659, 784, 1047].forEach((f, i) => s.bell({ t: i * 0.07, f, dur: 0.5, peak: 0.12, ratios: [1, 2.01], decays: [1, 0.4] }));
});
defSound('ping', { dur: 0.4, gain: 0.45, bus: 'ui', max: 2 }, s => {
  s.tone({ dur: 0.08, f0: 1320, wave: 'sine', peak: 0.35 });
  s.tone({ t: 0.09, dur: 0.18, f0: 1760, wave: 'sine', peak: 0.3 });
});

// Somebody just got a Mythic: an ominous two-note horn everyone hears.
defSound('mythicAlert', { dur: 1.4, gain: 0.45, bus: 'ui', max: 1 }, s => {
  s.tone({ dur: 0.5, f0: 220, wave: 'sawtooth', peak: 0.2, lp: 1500, attack: 0.03 });
  s.tone({ t: 0.45, dur: 0.8, f0: 165, wave: 'sawtooth', peak: 0.22, lp: 1200, attack: 0.03, vib: 6, vibRate: 5 });
  [1568, 2349].forEach((f, i) => s.bell({ t: 0.5 + i * 0.06, f, dur: 0.6, peak: 0.06 }));
});

// Played on top of any Mythic gun: a bright magical shimmer.
defSound('mythicLayer', { dur: 0.6, variants: 3, gain: 0.28, range: 3000, max: 4 }, s => {
  [1568, 2349, 3136].forEach((f, i) => s.bell({ t: i * 0.02, f: f * (0.98 + Math.random() * 0.04), dur: 0.5, peak: 0.12, ratios: [1, 2.01], decays: [1, 0.4] }));
  s.noise({ dur: 0.25, peak: 0.12, type: 'highpass', f0: 6000 });
});

// ---- Melee, throwables, explosions ----

defSound('swing', { dur: 0.3, variants: 4, gain: 0.4, range: 900, max: 4, pitchVar: 0.08 }, s => {
  s.noise({ dur: 0.2, peak: 0.6, type: 'bandpass', f0: 500, f1: 2600, q: 1.6, attack: 0.05, sweep: 0.7 });
  s.noise({ t: 0.02, dur: 0.12, peak: 0.2, type: 'highpass', f0: 3500, attack: 0.03 });
});
defSound('meleeHit', { dur: 0.35, variants: 4, gain: 0.65, range: 1200, max: 4 }, s => {
  s.thump({ f0: 190, f1: 60, dur: 0.14, peak: 0.9 });
  s.noise({ dur: 0.1, peak: 0.6, type: 'lowpass', f0: 2200, f1: 300 });
  s.noise({ dur: 0.012, peak: 0.5, type: 'highpass', f0: 2500 });
});
defSound('throw', { dur: 0.3, variants: 2, gain: 0.35, range: 900 }, s => {
  s.noise({ dur: 0.22, peak: 0.5, type: 'bandpass', f0: 700, f1: 2200, q: 2, attack: 0.04 });
});
defSound('bounce', { dur: 0.15, variants: 3, gain: 0.3, range: 900, max: 3 }, s => {
  s.thump({ f0: 300, f1: 140, dur: 0.05, peak: 0.5 });
  s.bell({ f: 1300 + Math.random() * 300, dur: 0.08, peak: 0.12 });
});
defSound('smokeHiss', { dur: 1.8, gain: 0.35, range: 1200, max: 3 }, s => {
  s.noise({ dur: 1.6, peak: 0.5, type: 'highpass', f0: 3200, f1: 1800, attack: 0.05, hold: 0.3 });
  s.noise({ dur: 0.08, peak: 0.4, type: 'bandpass', f0: 1500, q: 2 });
});
defSound('explosion', { dur: 2.6, variants: 3, gain: 1, range: 8000, max: 4, priority: 4, drive: 0.6, room: [1.4, 2, 0.4] }, s => {
  s.noise({ dur: 0.02, peak: 1, type: 'highpass', f0: 2000 });
  s.thump({ f0: 75, f1: 24, dur: 1.2, peak: 1 });
  s.thump({ f0: 140, f1: 40, dur: 0.35, peak: 0.7 });
  s.noise({ dur: 1.8, peak: 0.9, type: 'lowpass', f0: 1400, f1: 70, color: 'brown', sweep: 0.6 });
  s.noise({ dur: 0.5, peak: 0.45, type: 'lowpass', f0: 4000, f1: 400, color: 'pink' });
  s.crackle({ t: 0.15, dur: 1.2, density: 40, peak: 0.35, f: 1800, decayMs: 6 });
});
defSound('vortex', { dur: 2.8, gain: 0.55, range: 2600, max: 2 }, s => {
  s.tone({ dur: 2.6, f0: 330, f1: 55, wave: 'sawtooth', peak: 0.15, lp: 900, attack: 0.2 });
  s.noise({ dur: 2.6, peak: 0.35, type: 'bandpass', f0: 250, f1: 1400, q: 3, attack: 0.3 });
  s.tone({ dur: 2.5, f0: 60, f1: 38, peak: 0.5, attack: 0.4 });
});
defSound('hive', { dur: 1.2, gain: 0.35, range: 1200, max: 3 }, s => {
  for (let i = 0; i < 4; i++) s.tone({ t: i * 0.03, dur: 1.0, f0: 210 + i * 13, f1: 235 - i * 9, wave: 'sawtooth', peak: 0.07, lp: 1500, vib: 25, vibRate: 30 + i * 7, attack: 0.1 });
});
defSound('siren', { dur: 4, gain: 0.45, bus: 'sfx', range: 99999, max: 1 }, s => {
  for (let i = 0; i < 3; i++) {
    s.tone({ t: i * 1.25, dur: 0.75, f0: 420, f1: 880, wave: 'sawtooth', peak: 0.12, lp: 2400, attack: 0.1 });
    s.tone({ t: i * 1.25 + 0.7, dur: 0.55, f0: 880, f1: 420, wave: 'sawtooth', peak: 0.12, lp: 2400 });
  }
});

// ---- Reloading, switching and dry fire ----

const MECH = { bus: 'sfx', range: 700, max: 3, gain: 0.45, pitchVar: 0.05 };
defSound('magOut', { ...MECH, dur: 0.2, variants: 3 }, s => {
  s.noise({ dur: 0.02, peak: 0.6, type: 'bandpass', f0: 3000, q: 3 });
  s.bell({ f: 1700, dur: 0.05, peak: 0.12 });
  s.noise({ t: 0.03, dur: 0.1, peak: 0.25, type: 'bandpass', f0: 1200, f1: 2400, q: 2 });
});
defSound('magIn', { ...MECH, dur: 0.2, variants: 3, gain: 0.55 }, s => {
  s.noise({ t: 0.03, dur: 0.025, peak: 0.7, type: 'bandpass', f0: 2200, q: 2 });
  s.thump({ t: 0.03, f0: 340, f1: 150, dur: 0.04, peak: 0.5 });
  s.bell({ t: 0.03, f: 2100, dur: 0.05, peak: 0.1 });
});
defSound('slide', { ...MECH, dur: 0.25, variants: 2, gain: 0.5 }, s => {
  s.noise({ dur: 0.03, peak: 0.45, type: 'bandpass', f0: 3200, q: 3 });
  s.noise({ t: 0.09, dur: 0.035, peak: 0.7, type: 'bandpass', f0: 2400, q: 2 });
  s.bell({ t: 0.09, f: 1500, dur: 0.06, peak: 0.12 });
});
defSound('bolt', { ...MECH, dur: 0.3, variants: 2, gain: 0.5 }, s => {
  s.noise({ dur: 0.035, peak: 0.5, type: 'bandpass', f0: 2600, q: 3 });
  s.bell({ f: 1200, dur: 0.06, peak: 0.1 });
  s.noise({ t: 0.12, dur: 0.04, peak: 0.7, type: 'bandpass', f0: 1900, q: 2 });
  s.thump({ t: 0.12, f0: 380, f1: 190, dur: 0.04, peak: 0.35 });
});
defSound('shellIn', { ...MECH, dur: 0.15, variants: 3, gain: 0.45 }, s => {
  s.noise({ dur: 0.04, peak: 0.5, type: 'bandpass', f0: 1500, q: 2 });
  s.thump({ f0: 500, f1: 260, dur: 0.03, peak: 0.3 });
});
defSound('pump', { ...MECH, dur: 0.3, variants: 2, gain: 0.6 }, s => {
  s.noise({ dur: 0.05, peak: 0.5, type: 'bandpass', f0: 1800, q: 2 });
  s.noise({ t: 0.13, dur: 0.06, peak: 0.65, type: 'bandpass', f0: 1300, q: 2 });
  s.thump({ t: 0.13, f0: 300, f1: 150, dur: 0.05, peak: 0.35 });
});
defSound('breakOpen', { ...MECH, dur: 0.3, gain: 0.5 }, s => {
  s.thump({ f0: 260, f1: 120, dur: 0.08, peak: 0.5 });
  s.noise({ dur: 0.06, peak: 0.4, type: 'bandpass', f0: 1100, q: 2 });
  s.tone({ t: 0.03, dur: 0.2, f0: 900, f1: 700, wave: 'triangle', peak: 0.05 });
});
defSound('breakClose', { ...MECH, dur: 0.25, gain: 0.6 }, s => {
  s.thump({ f0: 300, f1: 110, dur: 0.08, peak: 0.6 });
  s.noise({ dur: 0.05, peak: 0.6, type: 'bandpass', f0: 1600, q: 2 });
  s.bell({ f: 1100, dur: 0.08, peak: 0.1 });
});
defSound('cylinderOut', { ...MECH, dur: 0.35, gain: 0.45 }, s => {
  for (let i = 0; i < 6; i++) s.noise({ t: i * 0.035, dur: 0.012, peak: 0.35, type: 'bandpass', f0: 3600, q: 4 });
  s.bell({ t: 0.22, f: 1300, dur: 0.06, peak: 0.08 });
});
defSound('cylinderIn', { ...MECH, dur: 0.2, gain: 0.55 }, s => {
  s.noise({ dur: 0.03, peak: 0.6, type: 'bandpass', f0: 2200, q: 2 });
  s.thump({ f0: 350, f1: 170, dur: 0.04, peak: 0.4 });
  s.bell({ f: 1600, dur: 0.06, peak: 0.1 });
});
defSound('nock', { ...MECH, dur: 0.3, gain: 0.4 }, s => {
  s.noise({ dur: 0.02, peak: 0.4, type: 'bandpass', f0: 2200, q: 3 });
  s.tone({ t: 0.04, dur: 0.18, f0: 140, f1: 120, wave: 'triangle', peak: 0.12, vib: 6, vibRate: 25 });
});
defSound('crank', { ...MECH, dur: 0.55, gain: 0.4 }, s => {
  for (let i = 0; i < 8; i++) s.noise({ t: i * 0.06, dur: 0.015, peak: 0.4, type: 'bandpass', f0: 2600 - i * 60, q: 5 });
});
defSound('rocketLoad', { ...MECH, dur: 0.45, gain: 0.5 }, s => {
  s.noise({ dur: 0.3, peak: 0.35, type: 'lowpass', f0: 600, f1: 1600, attack: 0.05 });
  s.thump({ t: 0.3, f0: 220, f1: 90, dur: 0.1, peak: 0.6 });
  s.bell({ t: 0.3, f: 700, dur: 0.12, peak: 0.08 });
});
defSound('energyCharge', { ...MECH, dur: 0.8, gain: 0.4 }, s => {
  s.tone({ dur: 0.7, f0: 300, f1: 1800, wave: 'sawtooth', peak: 0.12, lp: 3000, attack: 0.3 });
  s.tone({ dur: 0.7, f0: 305, f1: 1830, wave: 'sine', peak: 0.15, attack: 0.3 });
});
defSound('switch', { ...MECH, dur: 0.25, variants: 3, gain: 0.4, range: 600 }, s => {
  s.noise({ dur: 0.12, peak: 0.25, type: 'bandpass', f0: 900, f1: 1800, q: 1.5, attack: 0.02 });
  s.noise({ t: 0.08, dur: 0.02, peak: 0.5, type: 'bandpass', f0: 2800, q: 3 });
  s.bell({ t: 0.08, f: 1900, dur: 0.05, peak: 0.08 });
});
defSound('switchMelee', { ...MECH, dur: 0.25, variants: 2, gain: 0.35, range: 600 }, s => {
  s.noise({ dur: 0.18, peak: 0.4, type: 'bandpass', f0: 600, f1: 2000, q: 1.5, attack: 0.04 });
});
defSound('empty', { ...MECH, dur: 0.12, variants: 2, gain: 0.5, range: 500 }, s => {
  s.noise({ dur: 0.012, peak: 0.6, type: 'bandpass', f0: 3800, q: 4 });
  s.bell({ f: 2400, dur: 0.04, peak: 0.1 });
});

// ---- Footsteps by surface ----

const STEP = { bus: 'sfx', dur: 0.3, variants: 4, gain: 0.32, range: 750, max: 6, pitchVar: 0.08, volVar: 0.25, priority: 0 };
defSound('step_grass', STEP, s => {
  s.noise({ dur: 0.09, peak: 0.5, type: 'bandpass', f0: 1800, f1: 900, q: 0.8, attack: 0.01 });
  s.crackle({ dur: 0.08, density: 300, peak: 0.25, f: 4000, decayMs: 1 });
  s.thump({ f0: 140, f1: 70, dur: 0.05, peak: 0.3 });
});
defSound('step_sand', STEP, s => {
  s.noise({ dur: 0.13, peak: 0.55, type: 'bandpass', f0: 3000, f1: 1500, q: 0.7, attack: 0.02 });
  s.thump({ f0: 120, f1: 60, dur: 0.05, peak: 0.25 });
});
defSound('step_snow', STEP, s => {
  s.crackle({ dur: 0.14, density: 450, peak: 0.6, type: 'bandpass', f: 2200, q: 0.8, decayMs: 1.5 });
  s.noise({ dur: 0.12, peak: 0.25, type: 'lowpass', f0: 1200, f1: 400, attack: 0.02 });
  s.thump({ f0: 110, f1: 60, dur: 0.06, peak: 0.25 });
});
defSound('step_metal', { ...STEP, gain: 0.35 }, s => {
  s.thump({ f0: 220, f1: 110, dur: 0.05, peak: 0.5 });
  s.bell({ f: 520 + Math.random() * 200, dur: 0.18, peak: 0.12, ratios: [1, 2.3, 4.1], decays: [1, 0.5, 0.3] });
  s.noise({ dur: 0.03, peak: 0.25, type: 'bandpass', f0: 2500, q: 2 });
});
defSound('step_wood', STEP, s => {
  s.thump({ f0: 240, f1: 120, dur: 0.07, peak: 0.6 });
  s.noise({ dur: 0.05, peak: 0.3, type: 'bandpass', f0: 900, q: 1.5 });
  s.tone({ dur: 0.08, f0: 380, f1: 330, wave: 'triangle', peak: 0.06 });
});
defSound('step_stone', STEP, s => {
  s.noise({ dur: 0.05, peak: 0.45, type: 'bandpass', f0: 2600, f1: 1800, q: 1.2 });
  s.thump({ f0: 160, f1: 80, dur: 0.04, peak: 0.35 });
  s.crackle({ dur: 0.05, density: 200, peak: 0.15, f: 5000, decayMs: 0.8 });
});
defSound('step_water', STEP, s => {
  s.noise({ dur: 0.2, peak: 0.5, type: 'bandpass', f0: 900, f1: 2400, q: 1.2, attack: 0.02 });
  s.tone({ t: 0.02, dur: 0.08, f0: 600, f1: 1400, peak: 0.08 });
  s.crackle({ t: 0.03, dur: 0.15, density: 150, peak: 0.2, f: 3000, decayMs: 2 });
});

// ---- Bullet impacts and breaking things ----

const IMPACT = { bus: 'sfx', dur: 0.4, variants: 4, gain: 0.4, range: 1400, max: 5, pitchVar: 0.08, priority: 1 };
defSound('impact_wood', IMPACT, s => {
  s.thump({ f0: 280, f1: 120, dur: 0.06, peak: 0.6 });
  s.noise({ dur: 0.06, peak: 0.5, type: 'bandpass', f0: 1100, q: 1.5 });
  s.crackle({ dur: 0.08, density: 200, peak: 0.25, f: 2500, decayMs: 1.5 });
});
defSound('impact_stone', IMPACT, s => {
  s.noise({ dur: 0.008, peak: 0.6, type: 'highpass', f0: 3000 });
  s.noise({ dur: 0.08, peak: 0.45, type: 'bandpass', f0: 2200, f1: 900, q: 1 });
  s.crackle({ t: 0.01, dur: 0.15, density: 120, peak: 0.25, f: 3500, decayMs: 2 });
});
defSound('impact_metal', IMPACT, (s, v) => {
  s.noise({ dur: 0.006, peak: 0.6, type: 'highpass', f0: 3500 });
  s.bell({ f: 900 + Math.random() * 900, dur: 0.3, peak: 0.25 });
  // Some hits whine away as a ricochet.
  if (v % 2) s.tone({ t: 0.01, dur: 0.3, f0: 3200, f1: 1400, wave: 'sine', peak: 0.08, vib: 60, vibRate: 18 });
});
defSound('impact_snow', IMPACT, s => {
  s.noise({ dur: 0.1, peak: 0.5, type: 'lowpass', f0: 1800, f1: 500, color: 'pink' });
  s.crackle({ dur: 0.1, density: 250, peak: 0.2, f: 2500, decayMs: 1 });
});
defSound('impact_plant', IMPACT, s => {
  s.noise({ dur: 0.1, peak: 0.4, type: 'bandpass', f0: 1600, f1: 700, q: 0.9 });
  s.thump({ f0: 180, f1: 90, dur: 0.05, peak: 0.3 });
});
defSound('impact_body', { ...IMPACT, gain: 0.45, max: 5 }, s => {
  s.thump({ f0: 160, f1: 70, dur: 0.09, peak: 0.8 });
  s.noise({ dur: 0.06, peak: 0.35, type: 'lowpass', f0: 1200, f1: 300 });
});
defSound('break', { dur: 0.7, variants: 3, gain: 0.55, range: 2200, max: 4, priority: 2 }, s => {
  s.thump({ f0: 170, f1: 55, dur: 0.18, peak: 0.7 });
  s.noise({ dur: 0.35, peak: 0.6, type: 'bandpass', f0: 1100, f1: 300, q: 1.2 });
  s.crackle({ dur: 0.5, density: 70, peak: 0.45, f: 1600, decayMs: 4 });
});

// Doors: a latch click and a wooden creak opening; a creak and a solid thud closing.
defSound('doorOpen', { dur: 0.6, variants: 3, gain: 0.5, range: 1100, max: 3, pitchVar: 0.06 }, s => {
  s.noise({ dur: 0.03, peak: 0.5, type: 'bandpass', f0: 2600, q: 3 });
  s.bell({ t: 0.01, f: 1800, dur: 0.05, peak: 0.08 });
  s.tone({ t: 0.05, dur: 0.4, f0: 260, f1: 420, wave: 'sawtooth', peak: 0.05, lp: 1400, vib: 25, vibRate: 30 });
  s.noise({ t: 0.05, dur: 0.4, peak: 0.12, type: 'bandpass', f0: 900, f1: 1300, q: 4 });
});
defSound('doorClose', { dur: 0.55, variants: 3, gain: 0.55, range: 1100, max: 3, pitchVar: 0.06 }, s => {
  s.tone({ dur: 0.25, f0: 380, f1: 240, wave: 'sawtooth', peak: 0.04, lp: 1200, vib: 20, vibRate: 28 });
  s.thump({ t: 0.24, f0: 180, f1: 70, dur: 0.12, peak: 0.8 });
  s.noise({ t: 0.24, dur: 0.12, peak: 0.45, type: 'bandpass', f0: 700, q: 1.5 });
  s.noise({ t: 0.25, dur: 0.03, peak: 0.4, type: 'bandpass', f0: 2600, q: 3 });
});

// ---- Loot, heals and shields ----

defSound('chest', { dur: 1.2, gain: 0.55, range: 1800, max: 2, priority: 2 }, s => {
  s.tone({ dur: 0.3, f0: 180, f1: 260, wave: 'sawtooth', peak: 0.07, lp: 900, vib: 8, vibRate: 14 });
  s.noise({ t: 0.04, dur: 0.03, peak: 0.4, type: 'bandpass', f0: 2600, q: 3 });
  s.thump({ t: 0.26, f0: 240, f1: 110, dur: 0.08, peak: 0.45 });
  [784, 988, 1175, 1568].forEach((f, i) => s.bell({ t: 0.3 + i * 0.07, f, dur: 0.5, peak: 0.12, ratios: [1, 2, 3], decays: [1, 0.4, 0.2] }));
  s.noise({ t: 0.3, dur: 0.6, peak: 0.08, type: 'highpass', f0: 7000 });
});
defSound('chestRare', { dur: 1.0, gain: 0.4, range: 1800, max: 2 }, s => {
  [1319, 1661, 1976].forEach((f, i) => s.bell({ t: 0.45 + i * 0.06, f, dur: 0.6, peak: 0.1, ratios: [1, 2], decays: [1, 0.4] }));
});
defSound('chestEpic', { dur: 1.4, gain: 0.45, range: 2000, max: 2 }, s => {
  [1047, 1319, 1568, 2093, 2637].forEach((f, i) => s.bell({ t: 0.42 + i * 0.06, f, dur: 0.8, peak: 0.1, ratios: [1, 2], decays: [1, 0.4] }));
  s.noise({ t: 0.4, dur: 0.8, peak: 0.1, type: 'highpass', f0: 6000, attack: 0.1 });
});
defSound('lootbox', { dur: 0.6, gain: 0.5, range: 1200, max: 2 }, s => {
  s.noise({ dur: 0.28, peak: 0.3, type: 'bandpass', f0: 1800, f1: 3500, q: 3, attack: 0.02 });
  s.crackle({ dur: 0.25, density: 120, peak: 0.25, f: 3000, decayMs: 2 });
  s.tone({ t: 0.25, dur: 0.15, f0: 500, f1: 900, wave: 'triangle', peak: 0.2 });
});
defSound('pickup', { dur: 0.35, gain: 0.45, bus: 'sfx', range: 900, max: 3, pitchVar: 0 }, s => {
  s.noise({ dur: 0.04, peak: 0.3, type: 'bandpass', f0: 1400, q: 1.5 });
  s.tone({ dur: 0.08, f0: 620, f1: 900, wave: 'triangle', peak: 0.35 });
  s.tone({ t: 0.06, dur: 0.12, f0: 930, f1: 1350, wave: 'triangle', peak: 0.3 });
});
defSound('pickupAmmo', { dur: 0.3, gain: 0.4, range: 700, max: 3 }, s => {
  for (let i = 0; i < 4; i++) s.bell({ t: i * 0.035 + Math.random() * 0.01, f: 1800 + Math.random() * 900, dur: 0.06, peak: 0.12 });
  s.noise({ dur: 0.12, peak: 0.2, type: 'bandpass', f0: 2500, q: 1.5 });
});
defSound('pickupLegendary', { dur: 1.3, gain: 0.5, range: 900, max: 2 }, s => {
  [784, 988, 1175, 1568, 1976].forEach((f, i) => s.bell({ t: i * 0.05, f, dur: 0.9, peak: 0.12, ratios: [1, 2, 3], decays: [1, 0.4, 0.2] }));
  s.tone({ dur: 0.9, f0: 392, wave: 'triangle', peak: 0.12, attack: 0.05, vib: 4, vibRate: 5 });
  s.noise({ dur: 0.9, peak: 0.08, type: 'highpass', f0: 7000, attack: 0.05 });
});
// The Self Revive Kit: a heartbeat thump under a rising, hopeful chime.
defSound('pickupRevive', { dur: 1.4, gain: 0.55, range: 900, max: 2 }, s => {
  s.thump({ t: 0, f0: 120, f1: 60, dur: 0.12, peak: 0.6 });
  s.thump({ t: 0.18, f0: 110, f1: 55, dur: 0.12, peak: 0.45 });
  [659, 880, 1109, 1319].forEach((f, i) => s.bell({ t: 0.3 + i * 0.08, f, dur: 0.8, peak: 0.13, ratios: [1, 2, 3], decays: [1, 0.4, 0.2] }));
  s.tone({ t: 0.3, dur: 0.7, f0: 440, f1: 880, wave: 'sine', peak: 0.12, attack: 0.05 });
});
defSound('pickupMythic', { dur: 1.8, gain: 0.55, range: 900, max: 2 }, s => {
  [523, 659, 784, 1047].forEach(f => s.tone({ dur: 1.4, f0: f, wave: 'sawtooth', peak: 0.05, attack: 0.15, lp: 2200, vib: 5, vibRate: 5 }));
  [2093, 2637, 3136, 4186].forEach((f, i) => s.bell({ t: 0.1 + i * 0.07, f, dur: 0.8, peak: 0.08, ratios: [1, 2], decays: [1, 0.4] }));
  s.tone({ dur: 0.5, f0: 200, f1: 1600, wave: 'sine', peak: 0.12 });
});
defSound('healStart', { dur: 0.5, gain: 0.35, range: 800, max: 2 }, s => {
  s.noise({ dur: 0.35, peak: 0.35, type: 'bandpass', f0: 2000, f1: 4000, q: 2, attack: 0.03 });
  s.crackle({ dur: 0.3, density: 120, peak: 0.2, f: 3000, decayMs: 2 });
});
defSound('shieldStart', { dur: 0.6, gain: 0.35, range: 800, max: 2 }, s => {
  for (let i = 0; i < 4; i++) s.tone({ t: i * 0.1, dur: 0.07, f0: 300 + i * 40, f1: 600 + i * 60, peak: 0.25 });
  s.noise({ dur: 0.5, peak: 0.1, type: 'bandpass', f0: 800, q: 3, attack: 0.05 });
});
defSound('heal', { dur: 0.8, gain: 0.45, range: 1000, max: 2 }, s => {
  [523, 659, 784, 1047].forEach((f, i) => s.bell({ t: i * 0.07, f, dur: 0.45, peak: 0.13, ratios: [1, 2], decays: [1, 0.3] }));
  s.tone({ dur: 0.6, f0: 262, wave: 'triangle', peak: 0.1, attack: 0.05 });
});
defSound('shield', { dur: 0.8, gain: 0.45, range: 1000, max: 2 }, s => {
  s.tone({ dur: 0.45, f0: 500, f1: 1500, peak: 0.3, sweep: 0.8 });
  s.tone({ t: 0.1, dur: 0.4, f0: 900, f1: 2000, wave: 'triangle', peak: 0.15 });
  s.noise({ dur: 0.4, peak: 0.12, type: 'highpass', f0: 5000, attack: 0.05 });
});

// ---- Damage ----

defSound('hit', { bus: 'sfx', dur: 0.12, gain: 0.38, max: 3, pitchVar: 0.02, priority: 3 }, s => {
  s.tone({ dur: 0.05, f0: 1900, f1: 1500, wave: 'square', peak: 0.12, lp: 6000 });
  s.noise({ dur: 0.02, peak: 0.3, type: 'highpass', f0: 4000 });
});
defSound('hurt', { dur: 0.3, variants: 3, gain: 0.55, max: 2, priority: 3 }, s => {
  s.thump({ f0: 200, f1: 70, dur: 0.12, peak: 0.8 });
  s.tone({ dur: 0.16, f0: 260, f1: 120, wave: 'sawtooth', peak: 0.12, lp: 1200 });
  s.noise({ dur: 0.08, peak: 0.3, type: 'lowpass', f0: 1500, f1: 300 });
});
defSound('shieldHit', { dur: 0.25, variants: 3, gain: 0.4, max: 2 }, s => {
  s.tone({ dur: 0.12, f0: 1500, f1: 900, wave: 'triangle', peak: 0.3 });
  s.noise({ dur: 0.06, peak: 0.2, type: 'bandpass', f0: 4000, q: 2 });
});
defSound('shieldBreak', { dur: 0.9, variants: 2, gain: 0.55, range: 1400, max: 2, priority: 3 }, s => {
  s.noise({ dur: 0.02, peak: 0.7, type: 'highpass', f0: 4000 });
  for (let i = 0; i < 9; i++) s.bell({ t: Math.random() * 0.25, f: 2200 + Math.random() * 3000, dur: 0.3, peak: 0.08 });
  s.tone({ dur: 0.5, f0: 1600, f1: 300, wave: 'triangle', peak: 0.2 });
  s.noise({ dur: 0.4, peak: 0.2, type: 'highpass', f0: 5000, f1: 2500 });
});
defSound('eliminate', { dur: 0.7, gain: 0.5, max: 2, priority: 4 }, s => {
  s.thump({ f0: 180, f1: 60, dur: 0.15, peak: 0.6 });
  s.bell({ t: 0.02, f: 880, dur: 0.35, peak: 0.2, ratios: [1, 2, 3], decays: [1, 0.4, 0.2] });
  s.bell({ t: 0.12, f: 1320, dur: 0.5, peak: 0.22, ratios: [1, 2, 3], decays: [1, 0.4, 0.2] });
});

// ---- Storm, drop and match flow ----

defSound('zone', { dur: 2.4, gain: 0.5, max: 1, priority: 4 }, s => {
  for (let i = 0; i < 2; i++) {
    [0, 4, 7].forEach(st => s.tone({ t: i * 0.9, dur: 0.7, f0: midiFreq(50 + st), wave: 'sawtooth', peak: 0.08, attack: 0.08, lp: 1400, vib: 3, vibRate: 5 }));
    s.thump({ t: i * 0.9, f0: 90, f1: 45, dur: 0.4, peak: 0.4 });
  }
});
defSound('jump', { dur: 0.7, gain: 0.45, max: 1 }, s => {
  s.noise({ dur: 0.55, peak: 0.5, type: 'bandpass', f0: 500, f1: 2400, q: 1.2, attack: 0.05 });
  s.tone({ dur: 0.25, f0: 300, f1: 700, wave: 'triangle', peak: 0.12 });
});
defSound('deploy', { dur: 0.6, gain: 0.55, max: 2, range: 1400 }, s => {
  s.noise({ dur: 0.18, peak: 0.7, type: 'lowpass', f0: 1800, f1: 400, color: 'pink' });
  s.thump({ f0: 150, f1: 70, dur: 0.12, peak: 0.5 });
  s.noise({ t: 0.05, dur: 0.3, peak: 0.2, type: 'bandpass', f0: 600, f1: 1200, q: 1 });
});
defSound('land', { dur: 0.5, gain: 0.55, max: 2, range: 1400 }, s => {
  s.noise({ dur: 0.25, peak: 0.6, type: 'lowpass', f0: 700, f1: 120 });
  s.thump({ f0: 150, f1: 55, dur: 0.2, peak: 0.7 });
});
defSound('supply', { dur: 1.2, gain: 0.45, bus: 'sfx', max: 1 }, s => {
  [784, 988, 784, 988].forEach((f, i) => s.tone({ t: i * 0.18, dur: 0.16, f0: f, wave: 'square', peak: 0.08, lp: 3000 }));
  s.tone({ dur: 1.0, f0: 120, f1: 110, wave: 'sawtooth', peak: 0.05, lp: 500, attack: 0.2 });
});
defSound('victory', { dur: 2.2, gain: 0.55, bus: 'ui', max: 1 }, s => {
  [523, 659, 784, 1047, 784, 1047].forEach((n, i) => s.tone({ t: i * 0.15, dur: i === 5 ? 1 : 0.18, f0: n, wave: 'square', peak: 0.1, lp: 3500 }));
  [262, 330, 392].forEach(f => s.tone({ t: 0.75, dur: 1.3, f0: f, wave: 'triangle', peak: 0.12, attack: 0.05 }));
});
defSound('defeat', { dur: 1.8, gain: 0.5, bus: 'ui', max: 1 }, s => {
  [392, 330, 262, 196].forEach((f, i) => s.tone({ t: i * 0.25, dur: 0.4, f0: f, f1: f * 0.98, wave: 'triangle', peak: 0.22, lp: 2500 }));
});

// ---- UI ----

defSound('click', { bus: 'ui', dur: 0.1, gain: 0.35, max: 2, pitchVar: 0.02 }, s => {
  s.tone({ dur: 0.05, f0: 720, f1: 860, wave: 'triangle', peak: 0.4 });
  s.noise({ dur: 0.015, peak: 0.25, type: 'bandpass', f0: 3000, q: 2 });
});
defSound('hover', { bus: 'ui', dur: 0.06, gain: 0.14, max: 2, pitchVar: 0.03 }, s => {
  s.tone({ dur: 0.035, f0: 1250, f1: 1350, wave: 'sine', peak: 0.4 });
});
// A soft air swish when a menu screen slides in.
defSound('screen', { bus: 'ui', dur: 0.22, gain: 0.22, max: 1, pitchVar: 0.04 }, s => {
  s.noise({ dur: 0.18, peak: 0.35, attack: 0.04, type: 'bandpass', f0: 900, f1: 2600, q: 1.2, color: 'pink' });
});
// The big Play button: a punchy two-note go.
defSound('playGo', { bus: 'ui', dur: 0.4, gain: 0.4, max: 1 }, s => {
  s.thump({ f0: 180, f1: 70, dur: 0.12, peak: 0.6 });
  s.tone({ dur: 0.09, f0: 523, wave: 'square', peak: 0.18, lp: 2400 });
  s.tone({ t: 0.08, dur: 0.18, f0: 784, f1: 800, wave: 'square', peak: 0.18, lp: 2400 });
});
defSound('emote', { bus: 'ui', dur: 0.35, gain: 0.35, max: 1 }, s => {
  s.tone({ dur: 0.12, f0: 660, f1: 880, wave: 'triangle', peak: 0.3 });
  s.tone({ t: 0.1, dur: 0.14, f0: 990, wave: 'triangle', peak: 0.25 });
});
defSound('merge', { bus: 'ui', dur: 1.4, gain: 0.45, max: 1 }, s => {
  s.tone({ dur: 0.5, f0: 180, f1: 1200, wave: 'sawtooth', peak: 0.1, lp: 2500 });
  s.noise({ dur: 0.5, peak: 0.2, type: 'bandpass', f0: 400, f1: 4000, q: 3 });
  [880, 1109, 1319, 1760].forEach((f, i) => s.bell({ t: 0.45 + i * 0.03, f, dur: 0.7, peak: 0.12, ratios: [1, 2], decays: [1, 0.4] }));
});
defSound('challenge', { bus: 'ui', dur: 0.9, gain: 0.4, max: 1 }, s => {
  [784, 988, 1175, 1568].forEach((f, i) => s.bell({ t: i * 0.09, f, dur: 0.4, peak: 0.14, ratios: [1, 2], decays: [1, 0.3] }));
});
defSound('coin', { bus: 'ui', dur: 0.4, gain: 0.35, max: 3 }, s => {
  s.bell({ f: 1320, dur: 0.12, peak: 0.2, ratios: [1, 2.4], decays: [1, 0.4] });
  s.bell({ t: 0.07, f: 1760, dur: 0.3, peak: 0.22, ratios: [1, 2.4], decays: [1, 0.4] });
});
defSound('levelUp', { bus: 'ui', dur: 1.3, gain: 0.45, max: 1 }, s => {
  [523, 659, 784, 1047, 1319].forEach((f, i) => s.tone({ t: i * 0.1, dur: i === 4 ? 0.6 : 0.14, f0: f, wave: 'square', peak: 0.09, lp: 3500 }));
  [1047, 1319, 1568].forEach(f => s.bell({ t: 0.5, f, dur: 0.7, peak: 0.08, ratios: [1, 2], decays: [1, 0.4] }));
});
defSound('xpTick', { bus: 'ui', dur: 0.06, gain: 0.18, max: 2, pitchVar: 0.04 }, s => {
  s.tone({ dur: 0.03, f0: 1200, f1: 1300, wave: 'triangle', peak: 0.4 });
});

// ---- Loops: ambience, storm, wind, vehicles, minigun and music ----

const LOOP = { loop: true, lazy: true, gain: 1, fade: 1 };

defSound('loop_wind', { ...LOOP, dur: 4 }, s => {
  s.bed({ dur: 5, peak: 0.6, type: 'bandpass', f: 900, q: 0.6, color: 'pink', lfoRate: 0.5, lfoDepth: 0.3 });
  s.bed({ dur: 5, peak: 0.25, type: 'highpass', f: 3000, color: 'white', lfoRate: 0.75, lfoDepth: 0.5 });
});
defSound('loop_storm', { ...LOOP, dur: 6 }, s => {
  s.bed({ dur: 7, peak: 0.7, type: 'lowpass', f: 220, color: 'brown', lfoRate: 1 / 3, lfoDepth: 0.4 });
  s.bed({ dur: 7, peak: 0.3, type: 'bandpass', f: 700, q: 0.8, lfoRate: 0.5, lfoDepth: 0.6, sweepRate: 1 / 6, sweepDepth: 300 });
  s.crackle({ dur: 7, density: 18, peak: 0.35, type: 'highpass', f: 2500, decayMs: 3 });
});
defSound('loop_engine', { ...LOOP, dur: 2 }, s => {
  s.tone({ dur: 3, f0: 72, wave: 'sawtooth', peak: 0.3, attack: 0.01, lp: 380 });
  s.tone({ dur: 3, f0: 144.5, wave: 'square', peak: 0.08, attack: 0.01, lp: 500 });
  s.bed({ dur: 3, peak: 0.3, type: 'lowpass', f: 300, color: 'brown', lfoRate: 9, lfoDepth: 0.3 });
});
defSound('loop_rotor', { ...LOOP, dur: 2 }, s => {
  s.bed({ dur: 3, peak: 0.6, type: 'bandpass', f: 320, q: 0.7, color: 'pink', lfoRate: 6, lfoDepth: 0.9 });
  s.tone({ dur: 3, f0: 90, wave: 'sawtooth', peak: 0.12, attack: 0.01, lp: 300 });
});
defSound('loop_drone', { ...LOOP, dur: 3 }, s => {
  s.tone({ dur: 4, f0: 52, wave: 'sawtooth', peak: 0.25, attack: 0.01, lp: 260 });
  s.tone({ dur: 4, f0: 78.5, wave: 'triangle', peak: 0.12, attack: 0.01 });
  s.bed({ dur: 4, peak: 0.2, type: 'highpass', f: 2500, color: 'white', lfoRate: 1 / 3, lfoDepth: 0.5 });
});
defSound('loop_bells', { ...LOOP, dur: 2 }, s => {
  s.bed({ dur: 3, peak: 0.25, type: 'bandpass', f: 800, q: 0.6, lfoRate: 0.5, lfoDepth: 0.3 });
  for (let i = 0; i < 6; i++) s.jingle(i * 0.5, 0.1);
});
defSound('loop_train', { ...LOOP, dur: 2 }, s => {
  for (let i = 0; i < 12; i++) s.noise({ t: i * 0.25, dur: 0.18, peak: 0.45, type: 'lowpass', f0: 900, f1: 200, color: 'pink' });
  s.tone({ dur: 3, f0: 60, wave: 'sawtooth', peak: 0.12, attack: 0.01, lp: 250 });
  for (let i = 0; i < 4; i++) s.jingle(i * 1 + 0.1, 0.06);
});
defSound('loop_minigun', { ...LOOP, dur: 1 }, s => {
  s.tone({ dur: 2, f0: 160, wave: 'sawtooth', peak: 0.25, attack: 0.01, lp: 1500 });
  s.tone({ dur: 2, f0: 320, wave: 'square', peak: 0.05, attack: 0.01, lp: 2200 });
  s.bed({ dur: 2, peak: 0.3, type: 'bandpass', f: 1200, q: 2, color: 'white', lfoRate: 16, lfoDepth: 0.5 });
});

// Map ambience, about twelve seconds each.
const AMB = { ...LOOP, dur: 12, gain: 0.5 };
function birdChirp(s, t) {
  const base = 2600 + Math.random() * 1400;
  const n = 2 + Math.floor(Math.random() * 3);
  for (let i = 0; i < n; i++) s.tone({ t: t + i * 0.11, dur: 0.07, f0: base, f1: base * 1.3, peak: 0.05 });
}
defSound('amb_forest', AMB, s => {
  s.bed({ dur: 13, peak: 0.3, type: 'lowpass', f: 600, lfoRate: 1 / 6, lfoDepth: 0.5 });
  s.bed({ dur: 13, peak: 0.08, type: 'highpass', f: 3500, lfoRate: 1 / 4, lfoDepth: 0.7 });
  for (let i = 0; i < 7; i++) birdChirp(s, Math.random() * 11.5);
});
defSound('amb_desert', AMB, s => {
  s.bed({ dur: 13, peak: 0.35, type: 'bandpass', f: 900, q: 1.5, lfoRate: 1 / 6, lfoDepth: 0.6, sweepRate: 1 / 4, sweepDepth: 500 });
  s.bed({ dur: 13, peak: 0.1, type: 'highpass', f: 4000, color: 'white', lfoRate: 1 / 3, lfoDepth: 0.6 });
});
defSound('amb_village', AMB, s => {
  s.bed({ dur: 13, peak: 0.25, type: 'lowpass', f: 700, lfoRate: 1 / 6, lfoDepth: 0.5 });
  for (const t of [1.2, 5.5, 9.4]) s.jingle(t, 0.05, 2400);
});
defSound('amb_workshop', AMB, s => {
  s.tone({ dur: 13, f0: 55, wave: 'sawtooth', peak: 0.12, attack: 0.01, lp: 240 });
  s.bed({ dur: 13, peak: 0.18, type: 'lowpass', f: 500, lfoRate: 1 / 3, lfoDepth: 0.3 });
  for (let i = 0; i < 6; i++) s.bell({ t: Math.random() * 11.5, f: 300 + Math.random() * 500, dur: 0.4, peak: 0.06 });
  for (const t of [2.5, 8]) s.jingle(t, 0.035, 2600);
});
defSound('amb_island', AMB, s => {
  // Waves roll in every six seconds.
  s.bed({ dur: 13, peak: 0.45, type: 'lowpass', f: 650, color: 'pink', lfoRate: 1 / 6, lfoDepth: 0.85 });
  s.bed({ dur: 13, peak: 0.15, type: 'highpass', f: 2500, color: 'white', lfoRate: 1 / 6, lfoDepth: 0.9 });
  for (let i = 0; i < 3; i++) birdChirp(s, Math.random() * 11.5);
});
defSound('amb_city', AMB, s => {
  s.tone({ dur: 13, f0: 60, wave: 'sawtooth', peak: 0.06, attack: 0.01, lp: 200 });
  s.tone({ dur: 13, f0: 120, wave: 'sine', peak: 0.04, attack: 0.01 });
  s.bed({ dur: 13, peak: 0.3, type: 'lowpass', f: 380, lfoRate: 1 / 4, lfoDepth: 0.4 });
  for (const t of [3, 8.6]) {
    s.tone({ t, dur: 0.35, f0: 415, wave: 'sawtooth', peak: 0.025, lp: 1100 });
    s.tone({ t, dur: 0.35, f0: 523, wave: 'sawtooth', peak: 0.02, lp: 1100 });
  }
});
defSound('amb_volcano', AMB, s => {
  s.bed({ dur: 13, peak: 0.5, type: 'lowpass', f: 140, color: 'brown', lfoRate: 1 / 4, lfoDepth: 0.4 });
  s.crackle({ dur: 13, density: 22, peak: 0.25, f: 2200, decayMs: 4 });
  for (let i = 0; i < 14; i++) s.tone({ t: Math.random() * 12, dur: 0.12, f0: 110, f1: 260, peak: 0.06 });
});
defSound('amb_gingerbread', AMB, s => {
  s.bed({ dur: 13, peak: 0.2, type: 'lowpass', f: 650, lfoRate: 1 / 6, lfoDepth: 0.5 });
  const notes = [84, 88, 91, 93, 96];
  for (let i = 0; i < 6; i++) s.bell({ t: 0.5 + i * 2, f: midiFreq(notes[i % notes.length]), dur: 0.9, peak: 0.04, ratios: [1, 3], decays: [1, 0.3] });
  s.jingle(6.3, 0.04, 2800);
});

// Upbeat menu loop: eight bars of bass, chords, a pentatonic tune and light drums.
defSound('music_menu', { ...LOOP, bus: 'music', dur: 8 * 4 * (60 / 112), fade: 0.6 }, s => {
  const beat = 60 / 112;
  const bar = beat * 4;
  const chords = [[60, 64, 67], [57, 60, 64], [53, 57, 60], [55, 59, 62]];
  const roots = [48, 45, 41, 43];
  const melody = [
    [[76, 0], [79, 0.5], [84, 1], [81, 2], [79, 2.5], [76, 3]],
    [[81, 0], [79, 1], [76, 1.5], [74, 2], [72, 3]],
    [[72, 0], [74, 0.5], [76, 1], [77, 2], [76, 3]],
    [[74, 0], [79, 1], [74, 2], [71, 3]],
    [[76, 0], [79, 0.5], [84, 1], [86, 2], [84, 3]],
    [[81, 0], [84, 1], [81, 2], [79, 2.5], [76, 3]],
    [[77, 0], [76, 0.5], [74, 1], [72, 2], [74, 3]],
    [[79, 0], [77, 1], [74, 2], [71, 2.5], [67, 3]],
  ];
  for (let b = 0; b < 8; b++) {
    const t0 = b * bar;
    const chord = chords[b % 4];
    chord.forEach(n => s.tone({ t: t0, dur: bar * 0.9, f0: midiFreq(n), wave: 'triangle', peak: 0.05, attack: 0.08 }));
    for (const off of [0.5, 1.5, 2.5, 3.5]) chord.forEach(n => s.pluck(t0 + off * beat, n + 12, beat * 0.3, 0.025, 'square', 2000));
    const root = roots[b % 4];
    [[0, root], [1.5, root], [2, root + 7], [3, root], [3.5, root + 12]].forEach(([at, n]) => s.pluck(t0 + at * beat, n, beat * 0.45, 0.16, 'triangle', 900));
    for (const [n, at] of melody[b]) s.pluck(t0 + at * beat, n, beat * 0.55, 0.09, 'triangle', 4000);
    for (let i = 0; i < 4; i++) {
      const t = t0 + i * beat;
      if (i % 2 === 0) s.thump({ t, f0: 130, f1: 45, dur: 0.22, peak: 0.35 });
      else s.noise({ t, dur: 0.12, peak: 0.12, type: 'bandpass', f0: 1800, q: 0.8 });
      s.noise({ t: t + beat / 2, dur: 0.03, peak: 0.05, type: 'highpass', f0: 7000 });
    }
  }
});

// Reload sounds per weapon: [fraction of the reload, sound].
const RELOAD_CUES = {
  pistol: [[0.12, 'magOut'], [0.55, 'magIn'], [0.85, 'slide']],
  smg: [[0.12, 'magOut'], [0.55, 'magIn'], [0.85, 'slide']],
  rifle: [[0.12, 'magOut'], [0.55, 'magIn'], [0.86, 'bolt']],
  burstRifle: [[0.12, 'magOut'], [0.55, 'magIn'], [0.86, 'bolt']],
  minigun: [[0.1, 'magOut'], [0.5, 'magIn'], [0.85, 'bolt']],
  revolver: [[0.08, 'cylinderOut'], [0.4, 'shellIn'], [0.55, 'shellIn'], [0.85, 'cylinderIn']],
  shotgun: [[0.18, 'shellIn'], [0.42, 'shellIn'], [0.66, 'shellIn'], [0.88, 'pump']],
  doubleBarrel: [[0.08, 'breakOpen'], [0.4, 'shellIn'], [0.6, 'shellIn'], [0.88, 'breakClose']],
  sniper: [[0.08, 'bolt'], [0.3, 'magOut'], [0.62, 'magIn'], [0.88, 'bolt']],
  devSniper: [[0.08, 'bolt'], [0.3, 'magOut'], [0.62, 'magIn'], [0.88, 'bolt']],
  bow: [[0.45, 'nock']],
  crossbow: [[0.15, 'crank'], [0.75, 'nock']],
  rocket: [[0.25, 'rocketLoad'], [0.85, 'magIn']],
  stormCaller: [[0.2, 'energyCharge'], [0.85, 'magIn']],
  singularity: [[0.2, 'energyCharge'], [0.85, 'magIn']],
  railgun: [[0.2, 'energyCharge'], [0.85, 'magIn']],
  default: [[0.2, 'magOut'], [0.7, 'magIn']],
};

const AFTER_SHOT = { shotgun: ['pump', 0.45], sniper: ['bolt', 0.9] };

const VEHICLE_LOOPS = { bus: 'loop_engine', seaplane: 'loop_engine', helicopter: 'loop_rotor', balloon: 'loop_drone', airship: 'loop_drone', sleigh: 'loop_bells', gingerTrain: 'loop_train' };

// ---- The manager ----

const Sound = {
  ctx: null,
  master: null,
  buses: {},
  volumes: { master: 0.7, sfx: 1, music: 0.6, ambient: 0.25, ui: 0.8 },
  buffers: {},
  // Loudness of the sounds that are playing from recordings.
  recorded: {},
  rendering: new Set(),
  queue: [],
  voices: [],
  loops: {},
  listenerX: 0,
  listenerY: 0,
  // Turned down while the menu's background match is playing.
  worldGain: 1,
  // Kept for code that still sets a single volume.
  volume: 0.7,

  // Browsers only allow audio after a user gesture, so this runs on the first click or key.
  unlock() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      const ctx = this.ctx;
      this.master = ctx.createGain();
      this.master.gain.value = this.volumes.master;
      // The compressor keeps big firefights and explosions from clipping.
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -16;
      comp.knee.value = 10;
      comp.ratio.value = 5;
      comp.attack.value = 0.002;
      comp.release.value = 0.18;
      // A soft limiter after it catches anything left.
      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -2;
      limiter.knee.value = 0;
      limiter.ratio.value = 20;
      limiter.attack.value = 0.001;
      limiter.release.value = 0.08;
      this.boost = ctx.createGain();
      this.boost.gain.value = MIX_BOOST;
      // A hair of headroom for spikes too quick for the limiter.
      this.output = ctx.createGain();
      this.output.gain.value = 0.9;
      this.master.connect(comp).connect(this.boost).connect(limiter).connect(this.output).connect(ctx.destination);
      for (const bus of ['sfx', 'music', 'ambient', 'ui']) {
        const g = ctx.createGain();
        g.gain.value = this.volumes[bus];
        g.connect(this.master);
        this.buses[bus] = g;
      }
      // The voice pool: reusable strips of gain, stereo pan and a distance filter.
      for (let i = 0; i < 56; i++) this.voices.push(this.makeVoice());
      // Render every one-shot up front, guns first. Loops render the first time they're used.
      const order = Object.values(SOUND_DEFS).filter(d => !d.lazy).sort((a, b) => b.priority - a.priority);
      for (const def of order) this.request(def.name);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  },

  makeVoice() {
    const ctx = this.ctx;
    const gain = ctx.createGain();
    const pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 20000;
    if (pan) gain.connect(pan).connect(filter);
    else gain.connect(filter);
    return { gain, pan, filter, src: null, end: 0, name: '', bus: null };
  },

  // Queues a sound to be rendered; two render at a time so nothing stalls.
  request(name) {
    if (this.buffers[name] || this.rendering.has(name) || !SOUND_DEFS[name]) return;
    this.rendering.add(name);
    // Loops are asked for when they're needed now, so they jump the queue.
    if (SOUND_DEFS[name].lazy) this.queue.unshift(name);
    else this.queue.push(name);
    this.pump();
  },

  pump() {
    while (this.active < 2 && this.queue.length) {
      const name = this.queue.shift();
      this.active = (this.active || 0) + 1;
      this.renderAll(SOUND_DEFS[name])
        .then(bufs => { this.buffers[name] = bufs; })
        .catch(() => {})
        .finally(() => {
          this.active--;
          this.rendering.delete(name);
          this.pump();
        });
    }
  },
  active: 0,

  // Turns a recorded sound's clips into buffers, or returns null if there are none to use.
  async decodeRecorded(name) {
    const pack = typeof RECORDED_SOUNDS !== 'undefined' && RECORDED_SOUNDS[name];
    if (!pack || CLASSIC_SOUNDS.includes(name)) return null;
    try {
      const out = [];
      for (const clip of pack.clips) {
        const bytes = Uint8Array.from(atob(clip), c => c.charCodeAt(0));
        out.push(this.trimClip(await this.ctx.decodeAudioData(bytes.buffer)));
      }
      this.recorded[name] = pack.gain;
      return out;
    } catch (err) {
      return null;
    }
  },

  // MP3s start with a sliver of silence, which would make every shot feel late.
  trimClip(buf) {
    const from = buf.getChannelData(0);
    let start = 0;
    while (start < from.length && Math.abs(from[start]) < 0.02) start++;
    if (start === from.length) throw new Error('empty clip');
    start = Math.max(0, start - 24);
    const out = this.ctx.createBuffer(1, from.length - start, buf.sampleRate);
    const d = out.getChannelData(0);
    d.set(from.subarray(start));
    const end = Math.min(d.length, 700);
    for (let i = 0; i < end; i++) d[d.length - 1 - i] *= i / end;
    return out;
  },

  async renderAll(def) {
    const clips = await this.decodeRecorded(def.name);
    if (clips) return clips;
    try {
      const out = [];
      for (let v = 0; v < def.variants; v++) out.push(await this.render(def, v));
      return out;
    } catch (err) {
      // An upgraded sound that won't render falls back to its older recipe.
      if (!def.classic) throw err;
      return this.renderAll(def.classic);
    }
  },

  async render(def, variant) {
    const OC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    // Made at the speakers' own rate. Browsers stretch anything else roughly, which sounds gritty.
    const rate = Math.min(48000, this.ctx.sampleRate || AUDIO_RATE);
    const fade = def.loop ? def.fade : 0;
    const len = Math.ceil((def.dur + fade) * rate);
    const ctx = new OC(def.stereo ? 2 : 1, len, rate);
    const synth = def.studio ? new Studio(ctx, def) : new Synth(ctx, def);
    if (def.slices) {
      const src = ctx.createBufferSource();
      src.buffer = await this.renderSlices(def, OC, len, rate);
      src.connect(synth.out);
      src.start(0);
    } else def.render(synth, variant);
    let buf = await ctx.startRendering();
    if (def.loop) buf = this.makeLoop(buf, def.dur, fade, def.foldTail);
    // Normalise so each sound's `gain` sets its loudness.
    let peak = 0;
    for (let c = 0; c < buf.numberOfChannels; c++) {
      const data = buf.getChannelData(c);
      for (let i = 0; i < data.length; i++) peak = Math.max(peak, Math.abs(data[i]));
    }
    if (!(peak > 0) || !isFinite(peak)) throw new Error(`${def.name} rendered silent`);
    // `push` rounds off the tallest spikes so the rest of the sound can be louder.
    const push = def.push || 0;
    const k = push ? push / peak : 0.9 / peak;
    const top = push ? 0.9 / Math.tanh(push) : 1;
    for (let c = 0; c < buf.numberOfChannels; c++) {
      const data = buf.getChannelData(c);
      for (let i = 0; i < data.length; i++) data[i] = push ? Math.tanh(data[i] * k) * top : data[i] * k;
      // A very short fade so nothing clicks when it's cut off at the end.
      const end = def.studio && !def.loop ? Math.min(data.length, Math.floor(rate * 0.02)) : 0;
      for (let i = 0; i < end; i++) data[data.length - 1 - i] *= i / end;
    }
    return buf;
  },

  // Draws a song a slice at a time and adds the slices together. The song's room and warmth go on
  // afterwards, over the whole mix.
  async renderSlices(def, OC, len, rate) {
    const mix = this.ctx.createBuffer(2, len, rate);
    const step = def.dur / def.slices;
    const draw = async i => {
      const ctx = new OC(2, Math.ceil((step + def.ring) * rate), rate);
      const synth = new Studio(ctx, { stereo: true });
      synth.slice = [i * step, (i + 1) * step];
      def.render(synth, 0);
      const part = await ctx.startRendering();
      const at = Math.round(i * step * rate);
      for (let c = 0; c < 2; c++) {
        const from = part.getChannelData(c);
        const to = mix.getChannelData(c);
        const n = Math.min(from.length, len - at);
        for (let k = 0; k < n; k++) to[at + k] += from[k];
      }
    };
    // Four at a time, so slow frames don't hold up the whole song.
    for (let i = 0; i < def.slices; i += 4) {
      await Promise.all([0, 1, 2, 3].filter(k => i + k < def.slices).map(k => draw(i + k)));
    }
    return mix;
  },

  // Folds the extra rendered tail back over the start. Ambience uses an equal-power crossfade.
  // Music keeps its first beat at full strength and just adds the ringing tail (foldTail).
  makeLoop(buf, dur, fade, foldTail) {
    const rate = buf.sampleRate;
    const len = Math.floor(dur * rate);
    const f = Math.min(Math.floor(fade * rate), buf.length - len);
    const out = this.ctx.createBuffer(buf.numberOfChannels, len, rate);
    for (let c = 0; c < buf.numberOfChannels; c++) {
      const src = buf.getChannelData(c);
      const d = out.getChannelData(c);
      d.set(src.subarray(0, len));
      for (let i = 0; i < f; i++) {
        const k = i / f;
        if (foldTail) d[i] = src[i] + src[len + i] * Math.min(1, (1 - k) * 4);
        else d[i] = src[i] * Math.sin(k * Math.PI / 2) + src[len + i] * Math.cos(k * Math.PI / 2);
      }
    }
    return out;
  },

  setVolume(v) {
    this.setBusVolume('master', v);
  },

  setBusVolume(bus, v) {
    this.volumes[bus] = v;
    if (bus === 'master') this.volume = v;
    if (!this.ctx) return;
    const node = bus === 'master' ? this.master : this.buses[bus];
    if (node) node.gain.setTargetAtTime(v, this.ctx.currentTime, 0.03);
  },

  setListener(x, y) {
    this.listenerX = x;
    this.listenerY = y;
  },

  // Distance shaping: quieter with distance, panned to the side it's on, and muffled far away
  // so fights across the map are still heard as distant thuds.
  spatial(def, x, y) {
    const dx = x - this.listenerX;
    const dy = y - this.listenerY;
    const d = Math.hypot(dx, dy);
    if (d > def.range) return null;
    const near = 260;
    let gain = d < near ? 1 : 1 / (1 + Math.pow((d - near) / 520, 1.5));
    const edge = def.range * 0.75;
    if (d > edge) gain *= 1 - (d - edge) / (def.range - edge);
    const cutoff = d < near ? 20000 : clamp(20000 * Math.exp(-(d - near) / 850), 420, 20000);
    const pan = clamp(dx / 650, -1, 1) * 0.85;
    return { gain, cutoff, pan };
  },

  // Finds a free voice, or reuses the oldest one playing the same sound, or the oldest overall.
  voice(name, max, now) {
    let same = 0;
    let oldestSame = null;
    let free = null;
    let oldest = null;
    for (const v of this.voices) {
      if (v.end <= now) {
        if (!free) free = v;
        continue;
      }
      if (v.name === name) {
        same++;
        if (!oldestSame || v.start < oldestSame.start) oldestSame = v;
      }
      if (!oldest || v.start < oldest.start) oldest = v;
    }
    const v = same >= max ? oldestSame : free || oldest;
    if (v.src) {
      try { v.src.stop(); } catch (err) { /* already stopped */ }
      v.src.disconnect();
    }
    return v;
  },

  // Plays a named sound. Passing a world position makes it spatial.
  play(name, x, y, opts = {}) {
    const ctx = this.ctx;
    if (!ctx) return;
    const def = SOUND_DEFS[name];
    if (!def) return;
    const bufs = this.buffers[name];
    if (!bufs) {
      this.request(name);
      return;
    }
    let gain = (this.recorded[name] || def.gain) * (opts.gain || 1);
    let cutoff = 20000;
    let pan = 0;
    if (def.bus === 'sfx') gain *= this.worldGain;
    if (x !== undefined && def.bus === 'sfx') {
      const sp = this.spatial(def, x, y);
      if (!sp) return;
      gain *= sp.gain;
      cutoff = sp.cutoff;
      pan = sp.pan;
    }
    if (gain < 0.004) return;
    const now = ctx.currentTime;
    const v = this.voice(name, def.max, now);
    const bus = this.buses[def.bus];
    if (v.bus !== bus) {
      v.filter.disconnect();
      v.filter.connect(bus);
      v.bus = bus;
    }
    const buf = bufs[Math.floor(Math.random() * bufs.length)];
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const rate = (opts.rate || 1) * (1 + (Math.random() * 2 - 1) * def.pitchVar);
    src.playbackRate.value = rate;
    v.gain.gain.cancelScheduledValues(now);
    v.gain.gain.setValueAtTime(gain * (1 - Math.random() * def.volVar), now);
    if (v.pan) {
      v.pan.pan.cancelScheduledValues(now);
      v.pan.pan.setValueAtTime(pan, now);
    }
    v.filter.frequency.cancelScheduledValues(now);
    v.filter.frequency.setValueAtTime(cutoff, now);
    src.connect(v.gain);
    const start = now + (opts.delay || 0);
    src.start(start);
    v.src = src;
    v.name = name;
    v.start = now;
    v.end = start + buf.duration / rate + 0.02;
  },

  // Gunshots: the gun's own sound, plus a magical layer for Mythic weapons.
  gun(item, x, y) {
    this.play(item.weaponId, x, y);
    // The coded shotgun and sniper include working the action; the recordings are just the shot.
    const action = this.recorded[item.weaponId] && AFTER_SHOT[item.weaponId];
    if (action) this.play(action[0], x, y, { delay: action[1], gain: 0.8 });
    if (isMythicItem(item)) this.play('mythicLayer', x, y);
  },

  // Pickups sound brighter with rarity; Legendary and Mythic get their own fanfare.
  pickup(item) {
    if (item && item.kind === 'ammo') {
      this.play('pickupAmmo');
      return;
    }
    if (item && item.kind === 'revive') {
      this.play('pickupRevive');
      return;
    }
    const tier = item && item.tier !== undefined ? item.tier : 0;
    this.play('pickup', undefined, undefined, { rate: 1 + tier * 0.07 });
    if (tier === MYTHIC) this.play('pickupMythic');
    else if (tier >= 4) this.play('pickupLegendary');
  },

  chest(chest) {
    this.play('chest', chest.x, chest.y);
    if (chest.supply || chest.ultimate || chest.tier === 'epic') this.play('chestEpic', chest.x, chest.y);
    else if (chest.tier === 'rare') this.play('chestRare', chest.x, chest.y);
  },

  // ---- Loops ----

  // Starts (or keeps) a looping sound under an id. Switching the id to a new sound crossfades.
  loop(id, name, bus = 'sfx') {
    if (!this.ctx) return null;
    const current = this.loops[id];
    if (current && current.name === name) return current;
    const bufs = this.buffers[name];
    if (!bufs) {
      this.request(name);
      return null;
    }
    if (current) this.stopLoop(id, 1.2);
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = bufs[0];
    src.loop = true;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 20000;
    src.connect(filter).connect(gain).connect(this.buses[bus]);
    // Music starts from its first beat; ambience can start anywhere.
    src.start(ctx.currentTime, bus === 'music' ? 0 : Math.random() * bufs[0].duration);
    const entry = { name, src, gain, filter, target: 0, rate: 1, cutoff: 20000 };
    this.loops[id] = entry;
    return entry;
  },

  // Eases a loop's volume (and optionally pitch and tone) toward new values.
  setLoop(id, name, gain, opts = {}, bus = 'sfx') {
    let entry = this.loops[id];
    if (gain <= 0.001 && (!entry || entry.name !== name)) {
      if (entry) this.setLoop(id, entry.name, 0, {}, bus);
      return;
    }
    entry = this.loop(id, name, bus);
    if (!entry) return;
    const now = this.ctx.currentTime;
    const smooth = opts.smooth || 0.25;
    if (Math.abs(entry.target - gain) > 0.005) {
      entry.target = gain;
      entry.gain.gain.setTargetAtTime(gain, now, smooth);
    }
    if (opts.rate && Math.abs(entry.rate - opts.rate) > 0.01) {
      entry.rate = opts.rate;
      entry.src.playbackRate.setTargetAtTime(opts.rate, now, 0.08);
    }
    if (opts.cutoff && Math.abs(entry.cutoff - opts.cutoff) > 30) {
      entry.cutoff = opts.cutoff;
      entry.filter.frequency.setTargetAtTime(opts.cutoff, now, 0.15);
    }
  },

  stopLoop(id, fade = 0.5) {
    const entry = this.loops[id];
    if (!entry) return;
    delete this.loops[id];
    const now = this.ctx.currentTime;
    entry.gain.gain.cancelScheduledValues(now);
    entry.gain.gain.setTargetAtTime(0, now, fade / 4);
    entry.src.stop(now + fade + 0.1);
  },
};

// Keeps the loops in step with the game every frame: map ambience, menu music, the storm when
// you're outside the zone, wind while gliding (louder when diving), the drop vehicle and the
// minigun's spin.
// The endgame track plays once this many players (or fewer) are left.
const ENDGAME_MUSIC = 5;

const AudioDirector = {
  endedAt: 0,

  update(game) {
    if (!Sound.ctx) return;
    const menuish = game.demo || game.state === 'loading' || game.state === 'ended';
    Sound.worldGain = game.demo ? 0.3 : 1;
    const paused = game.state === 'paused';
    // Leave room for the victory or defeat sting before the menu theme comes back.
    if (game.state !== 'ended') this.endedAt = 0;
    else if (!this.endedAt) this.endedAt = Sound.ctx.currentTime;
    const sting = this.endedAt && Sound.ctx.currentTime - this.endedAt < 3;
    // The tense track comes in for the last few players. It is rendered a little early.
    const alive = !menuish && game.player && !game.player.dropState && game.characters.length > ENDGAME_MUSIC ? game.aliveCount() : Infinity;
    if (alive <= ENDGAME_MUSIC + 4) Sound.request('music_endgame');
    if (alive <= ENDGAME_MUSIC) Sound.setLoop('music', 'music_endgame', paused ? 0.15 : 0.38, { smooth: 1.4 }, 'music');
    else Sound.setLoop('music', 'music_menu', menuish && !sting ? 0.45 : 0, { smooth: 0.6 }, 'music');
    const theme = game.theme;
    // The background loops (map, storm, wind and vehicle) share the Background volume slider.
    const ambName = theme ? `amb_${game.map.themeId || theme.id}` : null;
    if (ambName && SOUND_DEFS[ambName]) Sound.setLoop('ambience', ambName, SOUND_DEFS[ambName].gain, { smooth: 0.8 }, 'ambient');
    const f = game.focus;
    const live = !game.demo && !paused && game.state !== 'ended' && f && f.alive;
    const outside = live && f.isGrounded() && game.zone && !game.zone.isInside(f.x, f.y);
    Sound.setLoop('storm', 'loop_storm', outside ? 0.75 : 0, { smooth: 0.35 }, 'ambient');
    const gliding = live && f.dropState === 'glide';
    const diving = gliding && f.diving;
    Sound.setLoop('wind', 'loop_wind', gliding ? (diving ? 0.85 : 0.32) : 0, { cutoff: diving ? 5000 : 1400, rate: diving ? 1.25 : 1, smooth: 0.2 }, 'ambient');
    const onBoard = live && f.dropState === 'bus';
    const vehicle = theme && VEHICLE_LOOPS[theme.vehicle];
    if (vehicle) Sound.setLoop('vehicle', vehicle, onBoard ? 0.45 : 0, { smooth: 0.5 }, 'ambient');
    const gun = live && f.isGrounded() ? f.heldStats() : null;
    const spin = gun && gun.spinUp ? f.spin : 0;
    Sound.setLoop('minigun', 'loop_minigun', spin * 0.3, { rate: 0.55 + spin * 0.6, smooth: 0.05 });
  },
};
