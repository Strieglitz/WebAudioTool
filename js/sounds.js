// Synthetische Drum-, Bass- und Synth-Klänge mit der Web Audio API. Keine Samples, alles wird live erzeugt.

import { SYNTH_BY_ID } from './instruments.js';

export class Sound {
  constructor() {
    this.ctx = null;
    this.volumes = {};  // Lautstärke pro Sound (1 = normal), kommt aus dem Song
    this.muted = {};    // stummgeschaltete Sounds
    this.buses = {};
    this.sampleBuffers = {};
  }

  // Jeder Sound hat einen eigenen Lautstärke-Regler (GainNode) vor der Summe.
  bus(id) {
    if (!this.buses[id]) {
      const g = this.ctx.createGain();
      g.gain.value = this.level(id);
      g.connect(this.out);
      this.buses[id] = g;
    }
    return this.buses[id];
  }

  level(id) {
    if (this.muted[id]) return 0;
    const v = this.volumes[id];
    return Number.isFinite(v) ? v : 1;
  }

  // Lautstärken übernehmen (z. B. nach dem Ziehen eines Reglers oder beim Song-Wechsel).
  setVolumes(volumes, muted) {
    this.volumes = volumes || {};
    this.muted = muted || {};
    if (!this.ctx) return;
    for (const [id, g] of Object.entries(this.buses)) g.gain.setTargetAtTime(this.level(id), this.ctx.currentTime, 0.015);
    if (this.master) this.master.gain.setTargetAtTime(this.level('master'), this.ctx.currentTime, 0.015);
  }

  // Der Browser erlaubt Klang erst nach einem Klick. Deshalb wird alles beim ersten Abspielen erzeugt.
  ensure() {
    this.create();
    if (this.ctx.state === 'suspended') this.ctx.resume();
    return this.ctx;
  }

  // Audio-System anlegen, ohne es zu starten (das geht auch ohne Klick, z. B. um Samples vorzubereiten).
  create() {
    if (!this.ctx) {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      this.ctx = ctx;
      // Summe aller Klänge -> Kompressor, damit nichts übersteuert.
      this.out = ctx.createGain();
      this.out.gain.value = 0.8;
      this.master = ctx.createGain(); // Gesamtlautstärke, ganz am Ende
      this.master.gain.value = this.level('master');
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -8;
      comp.knee.value = 6;
      comp.ratio.value = 10;
      comp.attack.value = 0.002;
      comp.release.value = 0.12;
      this.out.connect(comp).connect(this.master).connect(ctx.destination);

      // Rauschen für Clap, Snare und Klick des Kicks.
      const len = ctx.sampleRate * 2;
      this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;

      this.softClip = makeDrive(2.5);
      this.hardClip = makeDrive(20);
      this.openHat = null;
    }
    return this.ctx;
  }

  // Eigenes Sample aus den Bytes einer Klang-Datei vorbereiten. Gibt den AudioBuffer zurück (wirft bei kaputter Datei).
  async loadSample(id, bytes) {
    const ctx = this.create();
    const buf = await ctx.decodeAudioData(bytes.slice(0));
    this.sampleBuffers[id] = buf;
    return buf;
  }

  get now() { return this.ensure().currentTime; }

  // Ziel für einen einzelnen Schlag: der Regler des Sounds, bei gain != 1 mit eigenem Lautstärke-Glied davor.
  _target(id, gain) {
    const bus = this.bus(id);
    if (gain === undefined || gain === 1) return bus;
    const g = this.ctx.createGain();
    g.gain.value = gain;
    g.connect(bus);
    return g;
  }

  // gain: Lautstärke dieses Schlags (aus der Lautstärke des Bausteins), 1 = normal.
  play(id, time, gain = 1) {
    const ctx = this.ensure();
    const t = Math.max(time ?? ctx.currentTime, ctx.currentTime);
    const smp = this.sampleBuffers[id];
    if (smp) {
      const src = ctx.createBufferSource();
      src.buffer = smp;
      src.connect(this._target(id, gain));
      src.start(t);
      return;
    }
    if (id.startsWith('smp_')) return; // Sample noch nicht geladen
    const fn = this[id];
    if (typeof fn !== 'function') return;
    this.dest = this._target(id, gain);
    fn.call(this, ctx, t);
  }

  // Einen Ton einer Bass/Synth-Klangfarbe spielen. p = höher/tiefer (0 = Grundton), dur in Sekunden.
  playNote(soundId, p, dur, time, gain = 1) {
    const ctx = this.ensure();
    const syn = SYNTH_BY_ID[soundId];
    if (!syn) return;
    const t = Math.max(time ?? ctx.currentTime, ctx.currentTime);
    const f = syn.root * Math.pow(2, p / 12);
    this.dest = this._target(soundId, gain);
    this['_syn_' + soundId](ctx, t, f, Math.max(0.05, dur));
  }

  // ---------- Bass und Synth ----------

  // Grollen: Sinus mit kurzem Pitch-Fall, stark verzerrt, dann dumpf gefiltert. Schwillt leicht an und ab.
  _syn_rumble(ctx, t, f, dur) {
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(f * 1.6, t);
    o.frequency.exponentialRampToValueAtTime(f, t + 0.04);
    const o2 = ctx.createOscillator();
    o2.type = 'triangle';
    o2.frequency.value = f * 1.003;
    const mix = ctx.createGain();
    mix.gain.value = 0.7;
    o.connect(mix);
    o2.connect(mix);
    const sh = ctx.createWaveShaper();
    sh.curve = this.rumbleDrive || (this.rumbleDrive = makeDrive(6));
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 260;
    lp.Q.value = 2;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.45, t + 0.012);
    g.gain.setTargetAtTime(0.24, t + 0.02, dur * 0.4);
    g.gain.setTargetAtTime(0, t + dur, 0.03);
    mix.connect(sh).connect(lp).connect(g).connect(this.dest);
    for (const x of [o, o2]) { x.start(t); x.stop(t + dur + 0.2); }
  }

  // Der harte: Schlag mit schnellem Pitch-Fall, zweimal verzerrt, dazu ein sauberer tiefer Sinus für den Druck.
  _syn_hardbass(ctx, t, f, dur) {
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.6, t + 0.003);
    g.gain.setTargetAtTime(0.42, t + 0.05, 0.05);
    g.gain.setTargetAtTime(0, t + dur, 0.02);
    g.connect(this.dest);

    const pre = ctx.createGain();
    pre.gain.value = 0.6;
    const drive1 = ctx.createWaveShaper();
    drive1.curve = this.hardClip;
    drive1.oversample = '4x';
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = 5;
    lp.frequency.setValueAtTime(5200, t);
    lp.frequency.exponentialRampToValueAtTime(1100, t + 0.13);
    const drive2 = ctx.createWaveShaper();
    drive2.curve = this.softClip;
    drive2.oversample = '4x';
    const dirt = ctx.createGain();
    dirt.gain.value = 0.55;
    // Die Tiefen kommen nur vom Sinus, sonst löschen sich beide je nach Tonhöhe gegenseitig aus.
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = f * 1.8;
    pre.connect(drive1).connect(lp).connect(drive2).connect(hp).connect(dirt).connect(g);

    const sub = ctx.createGain();
    sub.gain.value = 0.7;
    sub.connect(g);

    const osc = (type, mul, detune, out) => {
      const o = ctx.createOscillator();
      o.type = type;
      o.detune.value = detune;
      o.frequency.setValueAtTime(f * mul * 5, t);
      o.frequency.exponentialRampToValueAtTime(f * mul, t + 0.055);
      o.connect(out);
      o.start(t);
      o.stop(t + dur + 0.2);
    };
    osc('sawtooth', 1, -8, pre);
    osc('sawtooth', 1, 8, pre);
    osc('sine', 1, 0, sub);
    this._click(ctx, t, 0.5);
  }

  // Reiner, weicher Sinus.
  _syn_sub(ctx, t, f, dur) {
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.value = f;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.55, t + 0.008);
    g.gain.setValueAtTime(0.55, t + dur);
    g.gain.setTargetAtTime(0, t + dur, 0.02);
    o.connect(g).connect(this.dest);
    o.start(t);
    o.stop(t + dur + 0.15);
  }

  // Sägezahn durch einen Filter, der bei jedem Ton auf- und wieder zugeht und dabei pfeift.
  _syn_acid(ctx, t, f, dur) {
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.value = f;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = 14;
    lp.frequency.setValueAtTime(2600, t);
    lp.frequency.exponentialRampToValueAtTime(320, t + 0.16 + dur * 0.3);
    const sh = ctx.createWaveShaper();
    sh.curve = this.softClip;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.28, t + 0.004);
    g.gain.setValueAtTime(0.26, t + dur);
    g.gain.setTargetAtTime(0, t + dur, 0.015);
    o.connect(lp).connect(sh).connect(g).connect(this.dest);
    o.start(t);
    o.stop(t + dur + 0.12);
  }

  // Mehrere leicht verstimmte Sägezähne, die von unten in den Ton hineinrutschen.
  _syn_hoover(ctx, t, f, dur) {
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(1200, t);
    lp.frequency.linearRampToValueAtTime(3800, t + 0.12);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.14, t + 0.03);
    g.gain.setValueAtTime(0.13, t + dur);
    g.gain.setTargetAtTime(0, t + dur, 0.06);
    lp.connect(g).connect(this.dest);
    for (const [mul, detune] of [[1, -22], [1, 0], [1, 19], [0.5, 7], [2, -9]]) {
      const o = ctx.createOscillator();
      o.type = mul === 0.5 ? 'square' : 'sawtooth';
      o.detune.value = detune;
      o.frequency.setValueAtTime(f * mul * 0.7, t);
      o.frequency.exponentialRampToValueAtTime(f * mul * 1.03, t + 0.09);
      o.frequency.exponentialRampToValueAtTime(f * mul, t + 0.16);
      o.connect(lp);
      o.start(t);
      o.stop(t + dur + 0.4);
    }
  }

  // Kurzer Akkord (Grundton, dunkle Terz, Quinte) mit schnell schließendem Filter.
  _syn_stab(ctx, t, f, dur) {
    const len = Math.min(0.45, Math.max(0.18, dur));
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = 4;
    lp.frequency.setValueAtTime(5000, t);
    lp.frequency.exponentialRampToValueAtTime(500, t + len);
    const g = env(ctx, t, 0.13, len);
    lp.connect(g).connect(this.dest);
    for (const semi of [0, 3, 7, 12]) {
      for (const detune of [-12, 12]) {
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
        o.frequency.value = f * Math.pow(2, semi / 12);
        o.detune.value = detune;
        o.connect(lp);
        o.start(t);
        o.stop(t + len + 0.05);
      }
    }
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
    o.connect(g).connect(sh).connect(this.dest);
    o.start(t);
    o.stop(t + 0.5);
    this._click(ctx, t, 0.45);
  }

  // Harte Techno-Kick: kurzer, verzerrter Schlag, danach rollt ein tiefes Grollen bis zum nächsten Beat.
  hardkick(ctx, t) {
    // Der neue Schlag schneidet das Grollen des vorigen ab, sonst wird es matschig.
    if (this.kickTail && this.kickTail.end > t) {
      this.kickTail.gain.gain.cancelScheduledValues(t);
      this.kickTail.gain.gain.setTargetAtTime(0, t, 0.006);
    }
    // Schlag
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(420, t);
    o.frequency.exponentialRampToValueAtTime(52, t + 0.075);
    const body = ctx.createGain();
    body.gain.setValueAtTime(0, t);
    body.gain.linearRampToValueAtTime(1, t + 0.002);
    body.gain.setValueAtTime(1, t + 0.09);
    body.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
    const drive = ctx.createWaveShaper();
    drive.curve = this.kickDrive || (this.kickDrive = makeDrive(8));
    drive.oversample = '4x';
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(7000, t);
    lp.frequency.exponentialRampToValueAtTime(700, t + 0.12);
    const punch = ctx.createGain();
    punch.gain.value = 0.85;
    o.connect(body).connect(drive).connect(lp).connect(punch).connect(this.dest);
    o.start(t);
    o.stop(t + 0.32);
    this._click(ctx, t, 0.7);

    // Grollen: tiefer Ton und dumpfes Rauschen, zusammen verzerrt. Kommt erst nach dem Schlag hoch.
    const end = t + 0.6;
    const low = ctx.createOscillator();
    low.type = 'sine';
    low.frequency.value = 52;
    const dull = ctx.createBiquadFilter();
    dull.type = 'lowpass';
    dull.frequency.value = 110;
    const air = ctx.createGain();
    air.gain.value = 3;
    const tailDrive = ctx.createWaveShaper();
    tailDrive.curve = this.softClip;
    const dark = ctx.createBiquadFilter();
    dark.type = 'lowpass';
    dark.frequency.value = 180;
    const tail = ctx.createGain();
    tail.gain.setValueAtTime(0, t);
    tail.gain.setValueAtTime(0, t + 0.1);
    tail.gain.linearRampToValueAtTime(0.45, t + 0.2);
    tail.gain.setValueAtTime(0.45, t + 0.34);
    tail.gain.exponentialRampToValueAtTime(0.001, end);
    low.connect(tailDrive);
    this._noise(ctx, t, 0.6).connect(dull).connect(air).connect(tailDrive);
    tailDrive.connect(dark).connect(tail).connect(this.dest);
    low.start(t);
    low.stop(end);
    this.kickTail = { gain: tail, end };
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
    o.connect(g).connect(sh).connect(lp).connect(post).connect(this.dest);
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
    src.connect(bp).connect(g).connect(this.dest);
  }

  snare(ctx, t) {
    const o = ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.setValueAtTime(200, t);
    o.frequency.exponentialRampToValueAtTime(160, t + 0.08);
    const og = env(ctx, t, 0.5, 0.12);
    o.connect(og).connect(this.dest);
    o.start(t);
    o.stop(t + 0.15);
    const src = this._noise(ctx, t, 0.22);
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 1500;
    const ng = env(ctx, t, 0.6, 0.19);
    src.connect(hp).connect(ng).connect(this.dest);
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
    src.connect(hp).connect(env(ctx, t, level, 0.012)).connect(this.dest);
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
    bp.connect(hp).connect(g).connect(this.dest);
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
