// Synthetische Drum-Klänge mit der Web Audio API. Keine Samples, alles wird live erzeugt.

export class Sound {
  constructor() {
    this.ctx = null;
  }

  // Der Browser erlaubt Klang erst nach einem Klick. Deshalb wird alles beim ersten Abspielen erzeugt.
  ensure() {
    if (!this.ctx) {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      this.ctx = ctx;
      // Summe aller Klänge -> Kompressor, damit nichts übersteuert.
      this.out = ctx.createGain();
      this.out.gain.value = 0.8;
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -8;
      comp.knee.value = 6;
      comp.ratio.value = 10;
      comp.attack.value = 0.002;
      comp.release.value = 0.12;
      this.out.connect(comp).connect(ctx.destination);

      // Rauschen für Clap, Snare und Klick des Kicks.
      const len = ctx.sampleRate * 2;
      this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;

      this.softClip = makeDrive(2.5);
      this.hardClip = makeDrive(20);
      this.openHat = null;
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
    return this.ctx;
  }

  get now() { return this.ensure().currentTime; }

  play(id, time) {
    const ctx = this.ensure();
    const t = Math.max(time ?? ctx.currentTime, ctx.currentTime);
    const fn = this[id];
    if (fn) fn.call(this, ctx, t);
  }

  // ---------- Klänge ----------

  kick(ctx, t) {
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(190, t);
    o.frequency.exponentialRampToValueAtTime(48, t + 0.11);
    const g = env(ctx, t, 1, 0.42);
    const sh = ctx.createWaveShaper();
    sh.curve = this.softClip;
    o.connect(g).connect(sh).connect(this.out);
    o.start(t);
    o.stop(t + 0.5);
    this._click(ctx, t, 0.45);
  }

  // Sehr stark verzerrter, langer Kick, typisch für Gabber und Hardcore.
  gabber(ctx, t) {
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(320, t);
    o.frequency.exponentialRampToValueAtTime(58, t + 0.07);
    o.frequency.exponentialRampToValueAtTime(50, t + 0.5);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(1, t + 0.002);
    g.gain.setValueAtTime(1, t + 0.18);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.55);
    const sh = ctx.createWaveShaper();
    sh.curve = this.hardClip;
    sh.oversample = '2x';
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 5000;
    const post = ctx.createGain();
    post.gain.value = 0.5;
    o.connect(g).connect(sh).connect(lp).connect(post).connect(this.out);
    o.start(t);
    o.stop(t + 0.6);
  }

  clap(ctx, t) {
    const src = this._noise(ctx, t, 0.35);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1300;
    bp.Q.value = 1.1;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    // Drei schnelle Schläge hintereinander, dann ein kurzer Hall-Schwanz: so klingt ein Klatschen.
    for (let k = 0; k < 3; k++) {
      const tt = t + k * 0.011;
      g.gain.setValueAtTime(1.3, tt);
      g.gain.exponentialRampToValueAtTime(0.12, tt + 0.01);
    }
    g.gain.setValueAtTime(1.1, t + 0.033);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.26);
    src.connect(bp).connect(g).connect(this.out);
  }

  snare(ctx, t) {
    const o = ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.setValueAtTime(200, t);
    o.frequency.exponentialRampToValueAtTime(160, t + 0.08);
    const og = env(ctx, t, 0.5, 0.12);
    o.connect(og).connect(this.out);
    o.start(t);
    o.stop(t + 0.15);
    const src = this._noise(ctx, t, 0.22);
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 1500;
    const ng = env(ctx, t, 0.6, 0.19);
    src.connect(hp).connect(ng).connect(this.out);
  }

  hat(ctx, t) {
    // Eine geschlossene Hi-Hat schneidet eine noch klingende offene ab.
    if (this.openHat && this.openHat.end > t) {
      this.openHat.gain.gain.cancelScheduledValues(t);
      this.openHat.gain.gain.setTargetAtTime(0, t, 0.008);
      this.openHat = null;
    }
    this._metal(ctx, t, 0.055, 0.7);
  }

  openhat(ctx, t) {
    const g = this._metal(ctx, t, 0.32, 0.55);
    this.openHat = { gain: g, end: t + 0.32 };
  }

  // ---------- Bausteine der Klänge ----------

  _noise(ctx, t, dur) {
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.start(t, Math.random() * 1.5);
    src.stop(t + dur);
    return src;
  }

  _click(ctx, t, level) {
    const src = this._noise(ctx, t, 0.02);
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 3000;
    src.connect(hp).connect(env(ctx, t, level, 0.012)).connect(this.out);
  }

  // Metallischer Klang aus sechs Rechteck-Tönen (wie bei klassischen Drumcomputern).
  _metal(ctx, t, dur, level) {
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 10000;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 7000;
    const g = env(ctx, t, level, dur);
    bp.connect(hp).connect(g).connect(this.out);
    for (const r of [2, 3, 4.16, 5.43, 6.79, 8.21]) {
      const o = ctx.createOscillator();
      o.type = 'square';
      o.frequency.value = 40 * r;
      o.connect(bp);
      o.start(t);
      o.stop(t + dur + 0.02);
    }
    return g;
  }
}

function env(ctx, t, level, dur) {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(level, t + 0.002);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  return g;
}

function makeDrive(k) {
  const n = 2048;
  const curve = new Float32Array(n);
  const norm = Math.tanh(k);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    curve[i] = Math.tanh(k * x) / norm;
  }
  return curve;
}
