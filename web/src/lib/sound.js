// "Listen to the city": the live network as generative music (Web Audio, no
// samples). Each vehicle that moves plays a soft note in its own little slot
// of the 20-second update window: pitch from how far north it is, stereo
// position from east to west, brightness from speed. Trams ring an FM bell.
// Underneath: a detuned, slowly breathing drone with a wobbly-tape vibrato,
// plus filtered rain when it's raining. Bunched buses play as a pair.

const SCALE = [0, 3, 5, 7, 10]; // minor pentatonic
const ROOT = 146.83; // D3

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

export class Soundscape {
  constructor() {
    this.ctx = null;
    this.on = false;
    this.volume = 0.6;
    this.raining = false;
    this.night = 0;
  }

  async start() {
    if (!this.ctx) this.build();
    await this.ctx.resume();
    this.on = true;
    this.master.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.8);
  }

  stop() {
    if (!this.ctx) return;
    this.on = false;
    this.master.gain.setTargetAtTime(0, this.ctx.currentTime, 0.4);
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
    // darker, lower drone after dark
    this.droneFilter.frequency.setTargetAtTime(520 - this.night * 260, t, 4);
  }

  build() {
    const ctx = (this.ctx = new (window.AudioContext || window.webkitAudioContext)());
    this.master = ctx.createGain();
    this.master.gain.value = 0;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18;
    comp.ratio.value = 3;
    this.master.connect(comp).connect(ctx.destination);

    // space: a long generated reverb and a filtered dotted-eighth delay
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = noiseBuffer(ctx, 3.2, 2.6);
    const wet = ctx.createGain();
    wet.gain.value = 0.55;
    this.reverb.connect(wet).connect(this.master);

    this.delay = ctx.createDelay(2);
    this.delay.delayTime.value = 0.42;
    const fb = ctx.createGain();
    fb.gain.value = 0.38;
    const dlp = ctx.createBiquadFilter();
    dlp.type = 'lowpass';
    dlp.frequency.value = 1600;
    this.delay.connect(dlp).connect(fb).connect(this.delay);
    const dwet = ctx.createGain();
    dwet.gain.value = 0.3;
    dlp.connect(dwet).connect(this.master);
    dlp.connect(this.reverb);

    // wobbly tape: one slow LFO bends every voice a few cents
    this.wow = ctx.createOscillator();
    this.wow.frequency.value = 0.27;
    this.wowDepth = ctx.createGain();
    this.wowDepth.gain.value = 9;
    this.wow.connect(this.wowDepth);
    this.wow.start();

    // drone: two detuned saws, breathing low-pass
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
    const droneGain = ctx.createGain();
    droneGain.gain.value = 0.05;
    for (const [f, d] of [[ROOT / 2, -7], [ROOT / 2, 6], [(ROOT / 2) * 1.5, 0]]) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = f;
      o.detune.value = d;
      this.wowDepth.connect(o.detune);
      o.connect(this.droneFilter);
      o.start();
    }
    this.droneFilter.connect(droneGain).connect(this.master);
    droneGain.connect(this.reverb);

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
  }

  noteFreq(degree) {
    const oct = Math.floor(degree / SCALE.length);
    const step = SCALE[((degree % SCALE.length) + SCALE.length) % SCALE.length];
    return ROOT * 2 ** (oct + step / 12);
  }

  pluck(when, freq, pan, bright, gain = 0.18) {
    const ctx = this.ctx;
    const out = ctx.createGain();
    const p = ctx.createStereoPanner();
    p.pan.value = pan;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 900 + bright * 2600;
    out.gain.setValueAtTime(0, when);
    out.gain.linearRampToValueAtTime(gain, when + 0.012);
    out.gain.exponentialRampToValueAtTime(0.0008, when + 1.8);
    for (const [type, mul, det] of [['triangle', 1, -4], ['sine', 2, 5], ['sine', 1, 0]]) {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = freq * mul;
      o.detune.value = det;
      this.wowDepth.connect(o.detune);
      o.connect(lp);
      o.start(when);
      o.stop(when + 2);
    }
    lp.connect(out).connect(p);
    p.connect(this.master);
    p.connect(this.reverb);
    p.connect(this.delay);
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
    const out = ctx.createGain();
    out.gain.setValueAtTime(0, when);
    out.gain.linearRampToValueAtTime(gain, when + 0.005);
    out.gain.exponentialRampToValueAtTime(0.0008, when + 3.2);
    const p = ctx.createStereoPanner();
    p.pan.value = pan;
    carrier.connect(out).connect(p);
    p.connect(this.master);
    p.connect(this.reverb);
    carrier.start(when);
    mod.start(when);
    carrier.stop(when + 3.4);
    mod.stop(when + 3.4);
  }

  // Called with each vehicle update and the current map view.
  play({ vehicles, bunches = [], interval = 20 }, view) {
    if (!this.on || !this.ctx || !view) return;
    const [w, s, e, n] = view.bbox;
    const inView = vehicles.filter((v) => v.lon > w && v.lon < e && v.lat > s && v.lat < n && (v.speedKmh == null || v.speedKmh > 2));
    // a gentle density: never more than ~26 notes per window
    const chosen = inView.sort(() => Math.random() - 0.5).slice(0, 26);
    const bunched = new Set(bunches.flatMap((b) => [b.a, b.b]));
    const t0 = this.ctx.currentTime + 0.1;
    const span = interval * 0.92;
    chosen.forEach((v, i) => {
      const when = t0 + (span * (i + Math.random() * 0.8)) / chosen.length;
      const y = (v.lat - s) / (n - s);
      const x = (v.lon - w) / (e - w);
      const degree = Math.round(y * 11) + (v.mode === 'tram' ? 5 : 0);
      const pan = (x - 0.5) * 1.6;
      const bright = Math.min(1, (v.speedKmh ?? 15) / 35);
      if (v.mode === 'tram') this.bell(when, this.noteFreq(degree), pan);
      else {
        this.pluck(when, this.noteFreq(degree), pan, bright);
        // bunched: a close, slightly uneasy second voice
        if (bunched.has(v.id)) this.pluck(when + 0.03, this.noteFreq(degree + 1), pan, bright, 0.1);
      }
    });
  }
}

export const soundscape = new Soundscape();
