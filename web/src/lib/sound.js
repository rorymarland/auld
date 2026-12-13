// "Listen to the city": the live network as generative music (Web Audio, no
// samples). Each vehicle that moves plays a note in its own slot of the
// 20-second update window: pitch from how far north it is, stereo position
// from east to west, brightness from speed. Trams get their own voice and
// bunched buses play as an uneasy pair. Each style changes the scale, the
// voices, the bed underneath and, for the rhythmic ones, adds a beat whose
// energy follows how busy the network is.

export const STYLES = {
  drift: {
    label: 'Drift', blurb: 'Soft plucks over a slow, breathing drone',
    scale: [0, 3, 5, 7, 10], root: 146.83, drone: { gain: 0.05, type: 'sawtooth', voices: [[0.5, -7], [0.5, 6], [0.75, 0]] },
    wow: [0.27, 9], voice: 'pluck', tram: 'bell', wet: 0.55, delay: [0.42, 0.38, 0.3],
  },
  tape: {
    label: 'Faded tape', blurb: 'Warped, nostalgic pads on a worn cassette',
    scale: [0, 2, 3, 7, 9], root: 130.81, drone: { gain: 0.045, type: 'triangle', voices: [[0.5, -12], [0.75, 8], [1, -4]] },
    wow: [0.16, 30], voice: 'tapepad', tram: 'bell', wet: 0.6, delay: [0.55, 0.42, 0.28], crackle: 0.06, lp: 1500,
  },
  clockwork: {
    label: 'Clockwork', blurb: 'Glitchy blips locked to a ticking groove',
    scale: [0, 1, 5, 7, 8], root: 110, drone: { gain: 0.018, type: 'square', voices: [[0.5, 0], [0.5, 5]] },
    wow: [0.5, 3], voice: 'blip', tram: 'metal', wet: 0.3, delay: [0.351, 0.3, 0.22], bpm: 128, beat: 'clockwork',
  },
  musicbox: {
    label: 'Music box', blurb: 'A tinkling wind-up box, light and bright',
    scale: [0, 2, 4, 7, 9], root: 523.25, drone: null,
    wow: [0.3, 2], voice: 'box', tram: 'boxlow', wet: 0.45, delay: [0.5, 0.25, 0.18],
  },
  glass: {
    label: 'Glass', blurb: 'Shimmering bells that bloom and hang in the air',
    scale: [0, 2, 4, 7, 11], root: 196, drone: { gain: 0.03, type: 'sine', voices: [[0.5, 0], [0.75, 3], [1.5, -3]] },
    wow: [0.12, 6], voice: 'glass', tram: 'bell', wet: 0.85, delay: [0.62, 0.5, 0.35],
  },
  nightbus: {
    label: 'Night bus', blurb: 'Rolling drum & bass with a deep sub',
    scale: [0, 3, 7, 10], root: 73.42, drone: { gain: 0.03, type: 'sawtooth', voices: [[1, -9], [1, 9]] },
    wow: [0.2, 6], voice: 'sub', tram: 'stab', wet: 0.4, delay: [0.261, 0.35, 0.2], bpm: 172, beat: 'dnb',
  },
};

// one bar of sixteenth steps: k kick, s snare, h hat, g ghost snare, o open hat
const PATTERNS = {
  clockwork: ['k', 'h', 'h', 'g', 'kh', 'h', 'oh', 'h', 'k', 'h', 'hg', 'h', 'kh', 'g', 'oh', 'h'],
  dnb: ['k', 'h', 'h', '', 'sh', 'h', '', 'g', 'h', 'h', 'k', 'h', 'sh', 'h', 'g', 'h'],
};

function noiseBuffer(ctx, seconds, decay = null) {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let b0 = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.97 * b0 + 0.03 * white; // pinkish
      const env = decay ? Math.pow(1 - i / len, decay) : 1;
      d[i] = (decay ? white : b0 * 6) * env;
    }
  }
  return buf;
}

// sparse vinyl/tape crackle
function crackleBuffer(ctx, seconds) {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * 0.012;
    for (let k = 0; k < seconds * 40; k++) {
      const at = Math.floor(Math.random() * len);
      const amp = Math.random() ** 3 * 0.9;
      for (let j = 0; j < 30 && at + j < len; j++) d[at + j] += amp * (Math.random() * 2 - 1) * (1 - j / 30);
    }
  }
  return buf;
}

export class Soundscape {
  constructor() {
    this.ctx = null;
    this.on = false;
    this.volume = 0.6;
    this.raining = false;
    this.night = 0;
    this.styleKey = 'drift';
    this.energy = 0.5; // 0..1, how busy the network is
    this.droneOscs = [];
  }

  get style() {
    return STYLES[this.styleKey] || STYLES.drift;
  }

  async start() {
    if (!this.ctx) this.build();
    await this.ctx.resume();
    this.on = true;
    this.master.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.8);
    this.startBeat();
  }

  stop() {
    if (!this.ctx) return;
    this.on = false;
    this.master.gain.setTargetAtTime(0, this.ctx.currentTime, 0.4);
    this.stopBeat();
    // forget anything booked, so pressing play again doesn't double up
    setTimeout(() => !this.on && this.newGeneration(), 450);
  }

  setVolume(v) {
    this.volume = v;
    if (this.on) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.2);
  }

  setWeather({ raining, night }) {
    this.raining = !!raining;
    this.night = night || 0;
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.rainGain.gain.setTargetAtTime(this.raining ? 0.05 : 0, t, 3);
    this.droneFilter.frequency.setTargetAtTime((this.style.lp || 520) - this.night * 260, t, 4);
  }

  setStyle(key) {
    if (!STYLES[key]) return;
    this.styleKey = key;
    if (!this.ctx) return;
    this.applyStyle();
  }

  build() {
    const ctx = (this.ctx = new (window.AudioContext || window.webkitAudioContext)());
    this.master = ctx.createGain();
    this.master.gain.value = 0;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18;
    comp.ratio.value = 3;
    this.master.connect(comp).connect(ctx.destination);

    // space: a long generated reverb and a filtered delay
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = noiseBuffer(ctx, 3.6, 2.6);
    this.wet = ctx.createGain();
    this.reverb.connect(this.wet).connect(this.master);

    this.delay = ctx.createDelay(2);
    this.fb = ctx.createGain();
    const dlp = ctx.createBiquadFilter();
    dlp.type = 'lowpass';
    dlp.frequency.value = 1600;
    this.delay.connect(dlp).connect(this.fb).connect(this.delay);
    this.dwet = ctx.createGain();
    dlp.connect(this.dwet).connect(this.master);
    dlp.connect(this.reverb);

    // wobbly tape: one slow LFO bends every voice a few cents
    this.wow = ctx.createOscillator();
    this.wowDepth = ctx.createGain();
    this.wow.connect(this.wowDepth);
    this.wow.start();

    // drone bed, breathing low-pass
    this.droneFilter = ctx.createBiquadFilter();
    this.droneFilter.type = 'lowpass';
    this.droneFilter.frequency.value = 520;
    this.droneFilter.Q.value = 2;
    const breath = ctx.createOscillator();
    breath.frequency.value = 0.05;
    const breathDepth = ctx.createGain();
    breathDepth.gain.value = 180;
    breath.connect(breathDepth).connect(this.droneFilter.frequency);
    breath.start();
    this.droneGain = ctx.createGain();
    this.droneGain.gain.value = 0;
    this.droneFilter.connect(this.droneGain).connect(this.master);
    this.droneGain.connect(this.reverb);

    // rain: band-passed noise, only when it's actually raining
    const rain = ctx.createBufferSource();
    rain.buffer = noiseBuffer(ctx, 4);
    rain.loop = true;
    const rbp = ctx.createBiquadFilter();
    rbp.type = 'bandpass';
    rbp.frequency.value = 2400;
    rbp.Q.value = 0.6;
    this.rainGain = ctx.createGain();
    this.rainGain.gain.value = 0;
    rain.connect(rbp).connect(this.rainGain).connect(this.master);
    rain.start();

    // tape crackle
    const crackle = ctx.createBufferSource();
    crackle.buffer = crackleBuffer(ctx, 5);
    crackle.loop = true;
    const chp = ctx.createBiquadFilter();
    chp.type = 'highpass';
    chp.frequency.value = 900;
    this.crackleGain = ctx.createGain();
    this.crackleGain.gain.value = 0;
    crackle.connect(chp).connect(this.crackleGain).connect(this.master);
    crackle.start();

    // drums go through their own bus so the beat can duck under the notes
    this.drums = ctx.createGain();
    this.drums.gain.value = 0;
    this.drums.connect(this.master);
    this.hatNoise = noiseBuffer(ctx, 0.3, 1);

    this.applyStyle();
  }

  applyStyle() {
    const ctx = this.ctx;
    const st = this.style;
    const t = ctx.currentTime;
    this.wet.gain.setTargetAtTime(st.wet, t, 0.5);
    const [dt, fb, dw] = st.delay;
    this.delay.delayTime.setTargetAtTime(dt, t, 0.3);
    this.fb.gain.setTargetAtTime(fb, t, 0.3);
    this.dwet.gain.setTargetAtTime(dw, t, 0.3);
    this.wow.frequency.setTargetAtTime(st.wow[0], t, 0.5);
    this.wowDepth.gain.setTargetAtTime(st.wow[1], t, 0.5);
    this.crackleGain.gain.setTargetAtTime(st.crackle || 0, t, 1);
    this.droneFilter.frequency.setTargetAtTime((st.lp || 520) - this.night * 260, t, 1);

    // cut whatever the previous style had booked, then swap the drone
    this.newGeneration();
    const old = this.droneOscs;
    this.droneGain.gain.cancelScheduledValues(t);
    this.droneGain.gain.setValueAtTime(this.droneGain.gain.value, t);
    this.droneGain.gain.linearRampToValueAtTime(0, t + 0.3);
    for (const o of old) {
      try {
        o.stop(t + 0.35);
      } catch {
        /* already stopped */
      }
    }
    this.droneOscs = [];
    if (st.drone) {
      for (const [mul, det] of st.drone.voices) {
        const o = ctx.createOscillator();
        o.type = st.drone.type;
        o.frequency.value = st.root * mul;
        o.detune.value = det;
        this.wowDepth.connect(o.detune);
        o.connect(this.droneFilter);
        o.start(t + 0.8);
        this.droneOscs.push(o);
      }
      this.droneGain.gain.setTargetAtTime(st.drone.gain, t + 0.8, 1.2);
    }
    this.stopBeat();
    if (this.on) this.startBeat();
  }

  noteFreq(degree) {
    const sc = this.style.scale;
    const oct = Math.floor(degree / sc.length);
    const step = sc[((degree % sc.length) + sc.length) % sc.length];
    return this.style.root * 2 ** (oct + step / 12);
  }

  // ------------------------------------------------------------ voices

  out(when, pan, { reverb = true, delay = true } = {}) {
    const p = this.ctx.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, pan));
    const g = this.gen;
    p.connect(g.dry);
    if (reverb) p.connect(g.rev);
    if (delay) p.connect(g.del);
    return p;
  }

  // Notes are booked up to 20 s ahead. Each style plays through its own
  // little set of gains, so switching style can silence everything the old
  // style still had booked, at once.
  newGeneration() {
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const old = this.gen;
    if (old) {
      for (const n of [old.dry, old.rev, old.del]) {
        n.gain.cancelScheduledValues(t);
        n.gain.setValueAtTime(n.gain.value, t);
        n.gain.linearRampToValueAtTime(0, t + 0.15);
      }
      setTimeout(() => [old.dry, old.rev, old.del].forEach((n) => n.disconnect()), 400);
    }
    const mk = (dest) => {
      const g = ctx.createGain();
      g.connect(dest);
      return g;
    };
    this.gen = { dry: mk(this.master), rev: mk(this.reverb), del: mk(this.delay) };
  }

  osc(type, freq, when, stop, dest, det = 0, wobble = true) {
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    o.detune.value = det;
    if (wobble) this.wowDepth.connect(o.detune);
    o.connect(dest);
    o.start(when);
    o.stop(stop);
    return o;
  }

  env(when, attack, peak, decay) {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0, when);
    g.gain.linearRampToValueAtTime(peak, when + attack);
    g.gain.exponentialRampToValueAtTime(0.0008, when + attack + decay);
    return g;
  }

  pluck(when, freq, pan, bright, gain = 0.18) {
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 900 + bright * 2600;
    const g = this.env(when, 0.012, gain, 1.8);
    for (const [type, mul, det] of [['triangle', 1, -4], ['sine', 2, 5], ['sine', 1, 0]]) this.osc(type, freq * mul, when, when + 2, lp, det);
    lp.connect(g).connect(this.out(when, pan));
  }

  tapepad(when, freq, pan, bright, gain = 0.1) {
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 700 + bright * 900;
    const g = this.env(when, 0.35, gain, 3.2);
    for (const det of [-14, 0, 11]) this.osc('sawtooth', freq, when, when + 3.8, lp, det);
    this.osc('sine', freq / 2, when, when + 3.8, lp);
    lp.connect(g).connect(this.out(when, pan));
  }

  blip(when, freq, pan, bright, gain = 0.12) {
    // two-operator FM blip, short and plasticky
    const ctx = this.ctx;
    const car = ctx.createOscillator();
    const mod = ctx.createOscillator();
    const mg = ctx.createGain();
    car.frequency.value = freq * 2;
    mod.frequency.value = freq * 2 * (1 + Math.round(bright * 3));
    mg.gain.setValueAtTime(freq * (2 + bright * 6), when);
    mg.gain.exponentialRampToValueAtTime(1, when + 0.18);
    mod.connect(mg).connect(car.frequency);
    const g = this.env(when, 0.003, gain, 0.22);
    car.connect(g).connect(this.out(when, pan, { reverb: false }));
    car.start(when);
    mod.start(when);
    car.stop(when + 0.3);
    mod.stop(when + 0.3);
  }

  box(when, freq, pan, bright, gain = 0.11) {
    // music box tine: sine plus inharmonic partials, quick decay
    const g = this.env(when, 0.002, gain, 1.4 + bright * 0.6);
    const mix = this.ctx.createGain();
    for (const [mul, a] of [[1, 1], [2.756, 0.35], [5.404, 0.12]]) {
      const pg = this.ctx.createGain();
      pg.gain.value = a;
      pg.connect(mix);
      this.osc('sine', freq * mul, when, when + 2.2, pg, 0, false);
    }
    mix.connect(g).connect(this.out(when, pan));
  }

  glass(when, freq, pan, bright, gain = 0.08) {
    const g = this.env(when, 0.06, gain, 4.5);
    const mix = this.ctx.createGain();
    for (const [mul, a, det] of [[1, 1, 0], [2, 0.5, 4], [3.01, 0.25, -3], [4.2, 0.12, 0]]) {
      const pg = this.ctx.createGain();
      pg.gain.value = a;
      pg.connect(mix);
      this.osc('sine', freq * 2 * mul, when, when + 5, pg, det);
    }
    mix.connect(g).connect(this.out(when, pan));
  }

  sub(when, freq, pan, bright, gain = 0.2) {
    // deep rounded bass note with a touch of grit
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(300 + bright * 900, when);
    lp.frequency.exponentialRampToValueAtTime(120, when + 0.6);
    const g = this.env(when, 0.01, gain, 0.9);
    this.osc('sine', freq, when, when + 1.1, lp, 0, false);
    this.osc('sawtooth', freq, when, when + 1.1, lp, 7, false);
    lp.connect(g).connect(this.out(when, pan * 0.4, { reverb: false }));
  }

  bell(when, freq, pan, gain = 0.12) {
    const ctx = this.ctx;
    const carrier = ctx.createOscillator();
    const mod = ctx.createOscillator();
    const modGain = ctx.createGain();
    carrier.frequency.value = freq * 2;
    mod.frequency.value = freq * 2 * 3.5;
    modGain.gain.setValueAtTime(freq * 4, when);
    modGain.gain.exponentialRampToValueAtTime(1, when + 2.5);
    mod.connect(modGain).connect(carrier.frequency);
    const g = this.env(when, 0.005, gain, 3.2);
    carrier.connect(g).connect(this.out(when, pan, { delay: false }));
    carrier.start(when);
    mod.start(when);
    carrier.stop(when + 3.4);
    mod.stop(when + 3.4);
  }

  metal(when, freq, pan) {
    const g = this.env(when, 0.001, 0.09, 0.6);
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = freq * 6;
    bp.Q.value = 8;
    for (const mul of [1, 1.47, 2.09, 2.83]) this.osc('square', freq * 2 * mul, when, when + 0.7, bp, 0, false);
    bp.connect(g).connect(this.out(when, pan));
  }

  stab(when, freq, pan) {
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(2600, when);
    lp.frequency.exponentialRampToValueAtTime(400, when + 0.4);
    const g = this.env(when, 0.004, 0.07, 0.5);
    for (const [mul, det] of [[4, -8], [4 * 1.5, 6], [4 * 1.189, 0]]) this.osc('sawtooth', freq * mul, when, when + 0.6, lp, det, false);
    lp.connect(g).connect(this.out(when, pan));
  }

  playNote(kind, when, freq, pan, bright, gain) {
    switch (kind) {
      case 'tapepad': return this.tapepad(when, freq, pan, bright, gain && gain * 0.6);
      case 'blip': return this.blip(when, freq, pan, bright, gain && gain * 0.7);
      case 'box': return this.box(when, freq, pan, bright, gain && gain * 0.6);
      case 'boxlow': return this.box(when, freq / 2, pan, bright, 0.13);
      case 'glass': return this.glass(when, freq, pan, bright, gain && gain * 0.5);
      case 'sub': return this.sub(when, freq, pan, bright, gain);
      case 'bell': return this.bell(when, freq, pan);
      case 'metal': return this.metal(when, freq, pan);
      case 'stab': return this.stab(when, freq, pan);
      default: return this.pluck(when, freq, pan, bright, gain);
    }
  }

  // ------------------------------------------------------------ drums

  kick(when, gain = 0.9) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.frequency.setValueAtTime(140, when);
    o.frequency.exponentialRampToValueAtTime(42, when + 0.13);
    const g = this.env(when, 0.002, gain, 0.32);
    o.connect(g).connect(this.drums);
    o.start(when);
    o.stop(when + 0.4);
  }

  noiseHit(when, { hp = 7000, bp = null, gain = 0.25, decay = 0.05 }) {
    const ctx = this.ctx;
    const s = ctx.createBufferSource();
    s.buffer = this.hatNoise;
    const f = ctx.createBiquadFilter();
    f.type = bp ? 'bandpass' : 'highpass';
    f.frequency.value = bp || hp;
    if (bp) f.Q.value = 0.9;
    const g = this.env(when, 0.001, gain, decay);
    s.connect(f).connect(g).connect(this.drums);
    s.start(when);
    s.stop(when + decay + 0.05);
  }

  snare(when, gain = 0.5) {
    this.noiseHit(when, { bp: 1800, gain, decay: 0.16 });
    const o = this.ctx.createOscillator();
    o.frequency.setValueAtTime(220, when);
    o.frequency.exponentialRampToValueAtTime(160, when + 0.08);
    const g = this.env(when, 0.001, gain * 0.5, 0.1);
    o.connect(g).connect(this.drums);
    o.start(when);
    o.stop(when + 0.15);
  }

  startBeat() {
    const st = this.style;
    if (!st.beat || !this.ctx || this.beatTimer) return;
    const step = 60 / st.bpm / 4;
    this.gridT0 = this.ctx.currentTime + 0.1;
    this.nextStep = 0;
    this.drums.gain.setTargetAtTime(0.32, this.ctx.currentTime, 1.5);
    const pat = PATTERNS[st.beat];
    this.beatTimer = setInterval(() => {
      const until = this.ctx.currentTime + 0.25;
      for (;;) {
        const when = this.gridT0 + this.nextStep * step;
        if (when > until) break;
        const i = this.nextStep % 16;
        const hits = pat[i];
        const e = this.energy;
        const swing = i % 2 ? step * 0.12 : 0;
        if (hits.includes('k')) this.kick(when, 0.8);
        if (hits.includes('s')) this.snare(when, 0.42);
        if (hits.includes('g') && Math.random() < 0.25 + e * 0.6) this.snare(when + swing, 0.1);
        if (hits.includes('h') && Math.random() < 0.45 + e * 0.55) this.noiseHit(when + swing, { gain: 0.07 + e * 0.07, decay: 0.035 });
        if (hits.includes('o')) this.noiseHit(when + swing, { gain: 0.07, decay: 0.22 });
        this.nextStep += 1;
      }
    }, 80);
  }

  stopBeat() {
    clearInterval(this.beatTimer);
    this.beatTimer = null;
    if (!this.drums) return;
    // hits are queued a moment ahead: give the old beat its own bus and drop it
    const t = this.ctx.currentTime;
    const old = this.drums;
    old.gain.cancelScheduledValues(t);
    old.gain.setValueAtTime(old.gain.value, t);
    old.gain.linearRampToValueAtTime(0, t + 0.1);
    setTimeout(() => old.disconnect(), 500);
    this.drums = this.ctx.createGain();
    this.drums.gain.value = 0;
    this.drums.connect(this.master);
  }

  // snap to the next sixteenth of the beat, for the rhythmic styles
  quantise(when) {
    const st = this.style;
    if (!st.bpm || this.gridT0 == null) return when;
    const step = 60 / st.bpm / 4;
    return this.gridT0 + Math.ceil((when - this.gridT0) / step) * step;
  }

  // Called with each vehicle update and the current map view.
  play({ vehicles, bunches = [], interval = 20 }, view) {
    if (!this.on || !this.ctx || !view) return;
    const st = this.style;
    const [w, s, e, n] = view.bbox;
    const moving = vehicles.filter((v) => v.lon > w && v.lon < e && v.lat > s && v.lat < n && (v.speedKmh == null || v.speedKmh > 2));
    this.energy = Math.min(1, moving.length / 60);
    // a gentle density, a little busier for the rhythmic styles
    const cap = st.beat ? 34 : st.voice === 'tapepad' || st.voice === 'glass' ? 16 : 26;
    const chosen = moving.sort(() => Math.random() - 0.5).slice(0, cap);
    const bunched = new Set(bunches.flatMap((b) => [b.a, b.b]));
    const t0 = this.ctx.currentTime + 0.1;
    const span = interval * 0.92;
    const range = st.voice === 'sub' ? 7 : 11;
    chosen.forEach((v, i) => {
      const when = this.quantise(t0 + (span * (i + Math.random() * 0.8)) / chosen.length);
      const y = (v.lat - s) / (n - s);
      const x = (v.lon - w) / (e - w);
      const degree = Math.round(y * range) + (v.mode === 'tram' ? 5 : 0);
      const pan = (x - 0.5) * 1.6;
      const bright = Math.min(1, (v.speedKmh ?? 15) / 35);
      if (v.mode === 'tram') this.playNote(st.tram, when, this.noteFreq(degree), pan, bright);
      else {
        this.playNote(st.voice, when, this.noteFreq(degree), pan, bright, 0.18);
        // bunched: a close, slightly uneasy second voice
        if (bunched.has(v.id)) this.playNote(st.voice, when + 0.03, this.noteFreq(degree + 1), pan, bright, 0.1);
      }
    });
  }
}

export const soundscape = new Soundscape();
