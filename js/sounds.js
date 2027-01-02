// Synthetische Drum-, Bass- und Synth-Klänge mit der Web Audio API. Fast alles wird live erzeugt, nur die Stimmen und die echten Instrumente sind Aufnahmen (singers.js, solo.js, piano.js, takes.js).
// Die festen Sounds haben je eine eigene Funktion. Die Varianten der Sound-Bibliothek (library.js)
// sind Rezepte für wenige gemeinsame Baupläne: _engine_kick, _engine_snare, _engine_clap, _engine_hat, _engine_synth.

import { DRUM_BY_ID, HAT_CLOSED, HAT_OPEN, SYNTH_BY_ID, isFileNote, isSynth, sourceOf } from './instruments.js';
import { beating, lengthFactor, pitchFactor, ringOut } from './tune.js';
import { waveOf } from './samples.js';
import { KITS, playsNotes, renderKit } from './kits.js';
import { haveSingers, singersLoaded } from './singers.js';
import { haveSolo, singSolo, soloLoaded } from './solo.js';
import { havePiano, playPiano, pianoLoaded } from './piano.js';
import { haveTakes, loadTakes, percussionHit, playInstrument, takesFailed } from './takes.js';
import { SPARE_SYNTHS } from './library.js';
import { renderTake, takeUsesTempo } from './lab-fx.js';
import { LIVE_FX, SENDS, beatShape, crushCurve, crushLevel, crushMix, driveAmount, dullHz, echoSeconds, filter, fxPath, sendSeconds, thinHz, thinTopHz } from './live-fx.js';

const AUDIBLE = 0.001; // ab diesem Ausschlag (−60 dB) zählt ein Klang als hörbar

export class Sound {
  constructor() {
    this.ctx = null;
    this.volumes = {};  // Lautstärke pro Sound (1 = normal), kommt aus dem Song
    this.muted = {};    // stummgeschaltete Sounds
    this.lines = {};    // zwei Wege zur Summe: 'song' (was der Player abspielt) und 'own' (einzeln Angehörtes), siehe hush()
    this.line = 'own';  // zu welchem die nächsten Klänge gehören
    this.sampleBuffers = {};
    this.onLoaded = () => {}; // (id, buffer): eine Klang-Datei ist geladen oder neu ausgerechnet
    this.takes = {};    // Aufnahmen: { raw: ohne Effekte, fx }. Bei Sounds aus dem Labor ist fx ihre Kette (siehe lab-fx.js). Der fertige Klang liegt bei sampleBuffers.
    this.tempo = 150;   // für Effekte, die im Takt laufen
    this.kitBuffers = new Map(); // ausgerechnete Sounds aus dem Baukasten
    this.tails = new Map();      // ausgerechnete Töne, deren Anfang abgeschnitten ist (siehe _tail)
    this.kitTails = {};          // was von ihnen gerade noch klingt
    this.owner = null;           // mitgehörter Baustein, zu dem die nächsten Klänge gehören (siehe silence)
    this.beat = null;            // Takt für Pumpen und Zerhacken: { at: Zeit eines Beats, sec: Länge }. null = mit dem Klang fängt ein Beat an
    this.beatShapes = {};
    this.owned = [];             // seine Klänge: { owner, gain, t }
  }

  // sends: Wege ins Echo, in den Hall und so weiter (siehe _send), voices: was playBuffer() gestartet hat, ear: misst mit (siehe audible).
  _line() {
    return (this.lines[this.line] ||= (() => {
      const out = this.ctx.createGain();
      out.connect(this.out);
      const ear = this.ctx instanceof OfflineAudioContext ? null : this.ctx.createAnalyser();
      if (ear) out.connect(ear);
      return { out, ear, buses: {}, sends: {}, voices: [] };
    })());
  }

  // Ist auf diesem Weg gerade etwas zu hören, auch nur ein Nachhall?
  audible(name) {
    const ear = this.lines[name]?.ear;
    if (!ear) return false;
    const d = (this.heard ||= new Float32Array(ear.fftSize));
    ear.getFloatTimeDomainData(d);
    return d.some((v) => Math.abs(v) > AUDIBLE);
  }

  // Alles auf diesem Weg sofort still, auch Echo und Hall. Der alte Weg wird ausgeblendet und abgehängt, der nächste Klang bekommt einen neuen.
  hush(name) {
    const line = this.lines[name];
    if (!line) return;
    delete this.lines[name];
    line.hushed = true;
    const now = this.ctx.currentTime;
    for (const voice of line.voices) voice.end = Math.min(voice.end, now);
    line.out.gain.setTargetAtTime(0, now, 0.01);
    setTimeout(() => line.out.disconnect(), 200);
  }

  // Jeder Sound hat einen eigenen Lautstärke-Regler (GainNode) vor der Summe.
  bus(id) {
    const { buses, out } = this._line();
    if (!buses[id]) {
      const g = this.ctx.createGain();
      g.gain.value = this.level(id);
      g.connect(out);
      buses[id] = g;
    }
    return buses[id];
  }

  // Weg eines Sounds in einen der gemeinsamen Effekte ('echo', 'room' …, siehe SENDS), mit derselben Lautstärke wie sein Regler.
  // Die Effekte entstehen erst, wenn sie zum ersten Mal gebraucht werden.
  _send(kind, id) {
    const { sends, out } = this._line();
    const send = (sends[kind] ||= { ...SENDS[kind].make(this.ctx, out, this.tempo), buses: {} });
    if (!send.buses[id]) {
      const g = this.ctx.createGain();
      g.gain.value = this.level(id);
      g.connect(send.input);
      send.buses[id] = g;
    }
    return send.buses[id];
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
    const all = Object.values(this.lines).flatMap((l) => [l.buses, ...Object.values(l.sends).map((s) => s.buses)]);
    for (const buses of all) for (const [id, g] of Object.entries(buses)) g.gain.setTargetAtTime(this.level(id), this.ctx.currentTime, 0.015);
    if (this.master) this.master.gain.setTargetAtTime(this.level('master'), this.ctx.currentTime, 0.015);
  }

  // Der Browser erlaubt Klang erst nach einem Klick. Deshalb wird alles beim ersten Abspielen erzeugt.
  ensure() {
    this.create();
    if (this.ctx.state === 'suspended' && !(this.ctx instanceof OfflineAudioContext)) this.ctx.resume();
    return this.ctx;
  }

  // Audio-System anlegen, ohne es zu starten (das geht auch ohne Klick, z. B. um Samples vorzubereiten).
  create() {
    if (!this.ctx) this._setup(new (window.AudioContext || window.webkitAudioContext)());
    return this.ctx;
  }

  _setup(ctx) {
    this.setupDry(ctx);
    this.connectMaster(ctx, this.out);
  }

  // Summe aller Klänge -> Kompressor, damit nichts übersteuert -> Gesamtlautstärke.
  connectMaster(ctx, from) {
    this.master = ctx.createGain(); // Gesamtlautstärke, ganz am Ende
    this.master.gain.value = this.level('master');
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -8;
    comp.knee.value = 6;
    comp.ratio.value = 10;
    comp.attack.value = 0.002;
    comp.release.value = 0.12;
    comp.channelCountMode = 'explicit'; // immer stereo: Wechselt es, fängt der Kompressor in Firefox von vorn an
    from.connect(comp).connect(this.master).connect(ctx.destination);
    // Firefox hält den Kompressor an, solange nichts hineinläuft, auch bei einem Klang aus lauter Nullen. Dann ist er beim ersten
    // Schlag noch nicht eingeschwungen und macht ihn viel zu leise. Diese Quelle schickt immer Stille hinein und hält ihn wach.
    const awake = ctx.createConstantSource();
    awake.offset.value = 0;
    awake.connect(comp);
    awake.start();
  }

  // Alles bis zur Summe (this.out), noch ohne Kompressor und Gesamtlautstärke. Allein nur für den Export (siehe bounce.js).
  setupDry(ctx) {
    this.ctx = ctx;
    this.out = ctx.createGain();
    this.out.gain.value = 0.8;

    // Rauschen für Clap, Snare und Klick des Kicks.
    const len = ctx.sampleRate * 2;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;

    this.softClip = makeDrive(2.5);
    this.hardClip = makeDrive(20);
    this.openHat = null;
  }

  // Einen Sound ohne Lautsprecher berechnen, für seine Wellenform. Gibt { data, seconds } zurück, ohne die Stille am Ende.
  // tune: Klang-Regler (siehe tune.js), buffers: geladene Klang-Dateien (sampleBuffers).
  static async wave(id, tune, buffers = {}) {
    await singersLoaded;
    await soloLoaded;
    if (isPiano(id)) await pianoLoaded;
    await soundsLoaded([id]);
    const rate = 44100;
    const src = sourceOf(id, tune);
    const file = buffers[src.id], hit = percussionOf(src);
    const seconds = file ? file.duration / pitchFactor(src.tune) : (hit ? hit.duration / pitchFactor(src.tune) : 2 * Math.max(1, lengthFactor(src.tune)));
    const s = new Sound();
    s._setup(new OfflineAudioContext(1, Math.ceil(seconds * rate), rate));
    s.sampleBuffers = buffers;
    if (isSynth(id) && !isFileNote(id)) s.playNote(id, 0, NOTE_SEC, 0, 1, tune); else s.play(id, 0, 1, tune);
    const d = (await s.ctx.startRendering()).getChannelData(0);
    const peak = d.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
    let end = d.length;
    while (end > 1 && Math.abs(d[end - 1]) <= peak * 0.02) end--;
    return { data: d.slice(0, end), seconds: end / rate };
  }

  // Einen Sound so ausrechnen, wie er ohne Kompressor klingt, in Stereo als AudioBuffer. Daraus macht das Labor eine Klang-Datei.
  // sound: von ihm kommen Klang-Dateien und Tempo. dur: Länge des Tons bei Bässen und Synths.
  static async dry(id, sound, dur) {
    await singersLoaded;
    await soloLoaded;
    if (isPiano(id)) await pianoLoaded;
    await soundsLoaded([id]);
    const rate = sound.create().sampleRate, src = sourceOf(id), file = sound.sampleBuffers[src.id], hit = percussionOf(src), note = isSynth(id) && !isFileNote(id);
    const seconds = file ? file.duration / pitchFactor(src.tune) : (note ? dur : 0) + (hit ? hit.duration / pitchFactor(src.tune) : 2 * Math.max(1, lengthFactor(src.tune)));
    const s = new Sound();
    s.setupDry(new OfflineAudioContext(2, Math.ceil(seconds * rate), rate));
    s.out.gain.value = 1;
    s.out.connect(s.ctx.destination);
    s.sampleBuffers = sound.sampleBuffers;
    s.tempo = sound.tempo;
    if (note) s.playNote(id, 0, dur, 0); else s.play(id, 0);
    return s.ctx.startRendering();
  }

  // Wie laut ein Ton wann ist, für das Bild im Raster: `count` Werte von 0 bis 1 vom Anschlag bis zum Ende seiner Länge. Parameter wie bei playNote().
  // Fehlt der Anfang, bleibt die Kurve so hoch, wie sie im ganzen Ton war.
  async noteShape(id, p, dur, tune, fit, count, skip) {
    await singersLoaded;
    await soloLoaded;
    if (isPiano(id)) await pianoLoaded;
    await soundsLoaded([id]);
    const rate = this.ctx?.sampleRate || 44100;
    const all = behind(dur, fit, skip), first = Math.round((count * all.gone) / dur);
    if (skip && this.ctx) this.prepareNote(id, p, dur, tune, fit, skip); // gleich wird er auch zu hören sein
    count += first;
    const s = new Sound();
    s.setupDry(new OfflineAudioContext(1, Math.ceil(all.dur * rate), rate));
    s.out.connect(s.ctx.destination);
    s.tempo = this.tempo;
    s.sampleBuffers = this.sampleBuffers;
    s.kitBuffers = this.kitBuffers; // einmal ausgerechnet, gleich fürs Bild und zum Hören
    s.playNote(id, p, all.dur, 0, 1, tune, undefined, Infinity, all.fit);
    const d = (await s.ctx.startRendering()).getChannelData(0);
    const levels = new Array(count).fill(0);
    for (let i = 0; i < d.length; i++) {
      const k = Math.floor((i / d.length) * count);
      levels[k] = Math.max(levels[k], Math.abs(d[i]));
    }
    const peak = Math.max(...levels) || 1;
    return levels.slice(first).map((v) => v / peak);
  }

  // Eigenes Sample aus den Bytes einer Klang-Datei vorbereiten. Gibt den AudioBuffer zurück (wirft bei kaputter Datei).
  // fx: Effekte, nur bei Aufnahmen und Labor-Sounds (siehe takeOf in lab-fx.js).
  async loadSample(id, bytes, fx) {
    const ctx = this.create();
    const buf = await ctx.decodeAudioData(bytes.slice(0));
    if (fx) return this.setTake(id, buf, fx);
    this.sampleBuffers[id] = buf;
    this.onLoaded(id, buf);
    return buf;
  }

  // Aufnahme oder Labor-Sound mit den Effekten ausrechnen und bereitlegen. Kommt inzwischen ein neuerer Stand, zählt nur der.
  async setTake(id, raw, fx) {
    const take = this.takes[id] = { raw, fx };
    let buffer, tempo;
    do {
      tempo = this.tempo;
      ({ buffer } = await renderTake(raw, fx, tempo));
    } while (takeUsesTempo(fx) && tempo !== this.tempo);
    if (this.takes[id] === take) {
      this.sampleBuffers[id] = buffer;
      this.onLoaded(id, buffer);
    }
    return buffer;
  }

  // Neues Tempo: Aufnahmen mit Echo oder Stottern neu ausrechnen. Gibt die Kennungen der geänderten zurück.
  async setTempo(tempo) {
    if (tempo === this.tempo) return [];
    this.tempo = tempo;
    for (const { sends } of Object.values(this.lines)) if (sends.echo) sends.echo.delay.delayTime.value = echoSeconds(tempo);
    const ids = Object.keys(this.takes).filter((id) => takeUsesTempo(this.takes[id].fx));
    await Promise.all(ids.map((id) => this.setTake(id, this.takes[id].raw, this.takes[id].fx)));
    return ids;
  }

  // Einen fertigen Klang abspielen, auch ab der Mitte (offset in Sekunden). Gibt { start, end, rate, stop(Zeit) } zurück.
  // So kann das Aufnahme-Fenster mitten im Klang auf neue Effekte umschalten.
  playBuffer(id, buffer, time, offset = 0, tune = undefined) {
    const ctx = this.ensure();
    const t = Math.max(time ?? ctx.currentTime, ctx.currentTime);
    const pitch = pitchFactor(tune), len = lengthFactor(tune);
    const fade = ctx.createGain();
    fade.connect(this._target(id, 1, tune?.hard));
    if (offset) {
      fade.gain.setValueAtTime(0, t);
      fade.gain.linearRampToValueAtTime(1, t + 0.02);
    }
    const src = this._sample(ctx, t, buffer, pitch, len, fade, offset);
    const voice = {
      start: t - offset / pitch, end: t + (buffer.duration * Math.min(1, len) - offset) / pitch, rate: pitch,
      stop: (at) => {
        const when = Math.max(at, ctx.currentTime);
        fade.gain.cancelScheduledValues(when);
        fade.gain.setTargetAtTime(0, when, 0.006);
        src.stop(when + 0.05);
      },
    };
    const line = this._line();
    line.voices = line.voices.filter((v) => v.end > ctx.currentTime);
    line.voices.push(voice);
    return voice;
  }

  get now() { return this.ensure().currentTime; }

  // Ziel für einen einzelnen Schlag: der Regler des Sounds, bei gain != 1 mit eigenem Lautstärke-Glied davor.
  // hard: −1 (weich und dumpf) bis 1 (voll verzerrt), kind: Sorte des Sounds (siehe HARDNESS).
  // fx: Effekte für diesen Schlag (siehe live-fx.js). Für Kurven darin: t = wann er anfängt, sec = wie lange er höchstens klingt.
  _target(id, gain, hard = 0, kind = 'sample', fx = undefined, t = 0, sec = 0) {
    if (this.unheard) return (this.nowhere ||= this.ctx.createGain()); // hängt an keinem Ausgang
    if (fx) return this._fxTarget(id, gain, hard, kind, fx, t, sec);
    const bus = this.bus(id);
    const h = HARDNESS[kind];
    const level = (gain ?? 1) * (hard > 0 ? Math.pow(h.louder, -Math.sqrt(hard)) : 1);
    let to = bus;
    if (level !== 1) {
      to = this.ctx.createGain();
      to.gain.value = level;
      to.connect(bus);
    }
    if (!hard) return to;
    const node = hard > 0
      ? this._shaper(this.ctx, Math.round(Math.pow(h.drive, hard) * 100) / 100)
      : fixedFilter(this.ctx, 'lowpass', h.top * Math.pow(h.dull / h.top, -hard), 0.7);
    node.connect(to);
    return node;
  }

  // Dasselbe mit Effekten: verzerren, Bitcrush, filtern, im Takt leiser werden, dann direkt zum Regler
  // und daneben so viel wie gewünscht ins Echo, in den Hall und in die anderen gemeinsamen Effekte.
  // Die Lautstärke kommt nach der Verzerrung, damit leiser gestellte Bausteine genauso verzerrt klingen.
  // Hat ein Effekt eine Kurve, bewegen sich seine Werte ab der Zeit t mit, sec Sekunden lang.
  _fxTarget(id, gain, hard, kind, fx, t, sec) {
    const ctx = this.ctx, h = HARDNESS[kind];
    const path = fxPath(fx, sec), start = path[0];
    const moves = (key) => path.some((p) => p[key] !== start[key]);
    // Einen Wert einstellen, der von den Effekten abhängt. steps: 'linear' oder 'exponential'.
    const set = (param, value, steps = 'linear') => {
      const values = path.map(value);
      if (values.every((v) => v === values[0])) { param.value = values[0]; return; }
      param.setValueAtTime(values[0], t);
      for (let i = 1; i < path.length; i++) param[steps + 'RampToValueAtTime'](values[i], t + path[i].at);
    };
    const volume = (value, steps) => { const g = ctx.createGain(); set(g.gain, value, steps); return g; };
    const moving = (type, hz, q) => {
      const f = fixedFilter(ctx, type, 1000, q);
      set(f.frequency, (p) => Math.min(hz(p), ctx.sampleRate * 0.45), 'exponential');
      return f;
    };
    const input = ctx.createGain();
    let node = input;
    const hot = (p) => 1 - (1 - Math.max(0, hard)) * (1 - p.drive);
    if (moves('drive')) {
      // Die Form der Verzerrung ist fest. Stärker wird sie, wenn der Klang lauter hineingeht.
      const amount = (p) => driveAmount(hot(p), h.drive);
      node = node.connect(volume((p) => amount(p) / h.drive, 'exponential')).connect(this._shaper(ctx, h.drive))
        .connect(volume((p) => Math.tanh(h.drive) / Math.tanh(amount(p)), 'exponential'));
    } else if (hot(start)) node = node.connect(this._shaper(ctx, Math.round(Math.pow(h.drive, hot(start)) * 100) / 100));
    if (path.some((p) => p.crush)) {
      const sum = ctx.createGain(), sh = ctx.createWaveShaper();
      sh.curve = this.crush ||= crushCurve();
      node.connect(volume((p) => 1 - crushMix(p.crush))).connect(sum);
      node.connect(volume((p) => crushLevel(p.crush), 'exponential')).connect(sh)
        .connect(volume((p) => 1 / crushLevel(p.crush), 'exponential')).connect(volume((p) => crushMix(p.crush))).connect(sum);
      node = sum;
    }
    if (hard < 0) node = node.connect(fixedFilter(ctx, 'lowpass', h.top * Math.pow(h.dull / h.top, -hard), 0.7));
    // Dumpf je nach Sorte: eine Hi-Hat wäre sonst ganz weg, ein Kick kaum verändert.
    // Dünn nimmt die Tiefen weg. Kick und Bass bestehen fast nur daraus, deshalb dort nicht ganz so weit.
    const thin = kind === 'kick' || kind === 'bass' ? 0.6 : 1;
    const tone = start.filter;
    if (moves('filter')) {
      if (path.some((p) => p.filter < 0)) for (const q of [0.9, 0.7]) node = node.connect(moving('lowpass', (p) => dullHz(p.filter, h.top, h.dull), q));
      if (path.some((p) => p.filter > 0)) {
        for (const q of [0.9, 0.7]) node = node.connect(moving('highpass', (p) => thinHz(p.filter * thin), q));
        node = node.connect(moving('lowpass', (p) => thinTopHz(p.filter * thin), 0.8));
      }
    } else if (tone < 0) for (const q of [0.9, 0.7]) node = node.connect(fixedFilter(ctx, 'lowpass', h.top * Math.pow(h.dull / h.top, -tone), q));
    else if (tone > 0) node = filter(ctx, node, tone * thin);
    for (const key of ['pump', 'gate']) {
      if (!path.some((p) => p[key]) || LIVE_FX.find((e) => e.key === key).spares?.includes(kind)) continue;
      const beat = this.beat?.sec ?? 60 / this.tempo, late = this.beat ? t - this.beat.at : 0;
      const shape = ctx.createBufferSource(), ducked = ctx.createGain();
      shape.buffer = this._beatShape(key, beat);
      shape.loop = true;
      shape.connect(volume((p) => p[key])).connect(ducked.gain);
      shape.start(t, ((late % beat) + beat) % beat);
      shape.stop(t + sec);
      node = node.connect(ducked);
    }
    const level = (p) => (gain ?? 1) * p.volume * Math.pow(h.louder, -Math.sqrt(hot(p)));
    const to = (bus, v) => node.connect(volume((p) => level(p) * v(p))).connect(bus);
    const sends = Object.entries(SENDS).filter(([key]) => path.some((p) => p[key]));
    to(this.bus(id), (p) => sends.reduce((v, [key, { dry }]) => v * (1 - (1 - dry) * p[key]), 1));
    for (const [key] of sends) to(this._send(key, id), (p) => p[key]);
    return input;
  }

  // Verlauf der Lautstärke über einen Beat, einmal pro Tempo ausgerechnet.
  _beatShape(key, sec) {
    const old = this.beatShapes[key];
    if (old?.sec === sec) return old.buffer;
    const buffer = beatShape(this.ctx, key, sec);
    this.beatShapes[key] = { sec, buffer };
    return buffer;
  }

  // Einen einzelnen Klang zur Zeit until abschneiden, ganz kurz ausgeblendet, damit es nicht knackt. fadeIn: genauso weich anfangen.
  // Echo und Hall liegen dahinter und klingen noch nach.
  // tag: noch ein Name für silence(), sec: so lange klingt er höchstens. Beides gibt es nur bei fertigen Bausteinen (siehe playPrint).
  _cut(to, t, until, fadeIn = false, tag = undefined, sec = 0) {
    if (until === Infinity && !fadeIn && !this.owner && !tag) return to;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(fadeIn ? 0 : 1, t);
    if (fadeIn) g.gain.linearRampToValueAtTime(1, t + (sec ? 0.0015 : 0.005)); // fängt ein Baustein mit einem Kick an, soll der noch knallen
    if (until !== Infinity && sec) { // im fertigen Klang steckt auch, was genau auf dem Schnitt anfängt. Davon soll nichts zu hören sein
      const end = Math.max(until, t + 0.005);
      g.gain.setValueAtTime(1, end - 0.002);
      g.gain.linearRampToValueAtTime(0, end);
    } else if (until !== Infinity) g.gain.setTargetAtTime(0, Math.max(until, t + 0.005), 0.004);
    g.connect(to);
    if (this.owner || tag) {
      const now = this.ctx.currentTime;
      this.owned = this.owned.filter((x) => now - x.t < OWNED_SEC);
      this.owned.push({ owner: this.owner, tag, gain: g.gain, t: t + sec });
    }
    return g;
  }

  // Alles sofort ausblenden, was von diesem mitgehörten Baustein noch klingt oder schon geplant ist.
  // Mit at erst zu dieser Zeit. owner darf auch der tag eines fertigen Bausteins sein.
  silence(owner, at = 0) {
    const mine = (x) => x.owner === owner || x.tag === owner;
    for (const x of this.owned) {
      if (!mine(x)) continue;
      x.gain.cancelScheduledValues(at);
      x.gain.setTargetAtTime(0, Math.max(at, this.ctx.currentTime), at ? 0.004 : 0.01);
    }
    this.owned = this.owned.filter((x) => !mine(x));
  }

  // Einen Baustein mit Effekt-Kette, fertig ausgerechnet (siehe prints.js). skip: ab dieser Sekunde. tag: daran erkennt ihn silence().
  playPrint({ buffer }, time, gain = 1, fx = undefined, until = Infinity, skip = 0, tag = undefined) {
    const ctx = this.ensure(), t = Math.max(time, ctx.currentTime), offset = skip + (skip ? t - time : 0), rest = buffer.duration - offset;
    if (this.unheard || rest <= 0) return;
    this._sample(ctx, t, buffer, 1, 1, this._cut(this._target('print', gain, 0, 'sample', fx, t, rest), t, until, skip > 0, tag, rest), offset);
  }

  // gain: Lautstärke dieses Schlags (aus der Lautstärke des Bausteins), 1 = normal.
  // tune: Klang-Regler für diesen Schlag (siehe tune.js), fehlt = Original. fx: Effekte (siehe live-fx.js).
  // until: zu dieser Zeit abschneiden. skip: die ersten Sekunden weglassen, das geht nur bei Klang-Dateien, alles andere bleibt dann still.
  // fit: die ganze Klang-Datei in so viele Sekunden stauchen (oder ziehen). Sie läuft dann schneller und wird höher, wie bei einer Schallplatte.
  // head: dieser Anteil der Klang-Datei fehlt am Anfang.
  play(id, time, gain = 1, tune = undefined, fx = undefined, until = Infinity, skip = 0, fit = undefined, head = 0) {
    const ctx = this.ensure();
    const t = Math.max(time ?? ctx.currentTime, ctx.currentTime);
    const from = sourceOf(id, tune);
    const smp = this.sampleBuffers[from.id];
    const pitch = pitchFactor(from.tune) * (smp ? this._pace(id, tune, smp, fit) : 1), len = lengthFactor(from.tune), hard = from.tune?.hard, ring = !!from.tune?.ring;
    const offset = skip * pitch + (smp && head ? head * this._natural(id, tune, smp) * pitchFactor(from.tune) : 0);
    if (skip && !smp) return;
    if (offset && !(offset < smp.duration * Math.min(1, len))) return;
    if (smp) { this._sample(ctx, t, smp, pitch, len, this._cut(this._target(id, gain, hard, 'sample', fx, t, smp.duration / pitch), t, until, offset > 0), offset); return; }
    const def = DRUM_BY_ID[from.id], made = from.kit ? from : def; // made: auch manche eingebauten kommen aus dem Baukasten
    if (made?.kit) { this._kit(ctx, t, id, made, pitch, len, this._cut(this._target(id, gain, hard, KITS[made.kit].cat, fx, t, RING_SEC * len), t, until), undefined, undefined, 0, ring); return; }
    if (!def) return; // Sample noch nicht geladen
    if (def.take) {
      const hit = percussionHit(def.take);
      if (hit) this._sample(ctx, t, hit, pitch, len, this._cut(this._target(id, gain, hard, 'perc', fx, t, hit.duration / pitch), t, until));
      else this._whenLoaded('percussion', time, () => this.play(id, time, gain, tune, fx, until, skip, fit, head));
      return;
    }
    this.dest = this._cut(this._target(id, gain, hard, def.cat, fx, t, RING_SEC * len), t, until);
    if (def.engine) this['_engine_' + def.engine](ctx, t, tuneParams(def.engine, def.params, pitch, len), ring);
    else this[from.id](ctx, t, pitch, len, ring);
  }

  // Wie viel schneller muss eine Klang-Datei laufen, damit sie in fit Sekunden passt? Die Stille an ihrem Ende zählt nicht mit.
  _pace(id, tune, smp, fit) {
    return fit ? this._natural(id, tune, smp) / fit : 1;
  }

  // So viele Sekunden dauert eine Klang-Datei ungestaucht, ohne die Stille an ihrem Ende.
  _natural(id, tune, smp) {
    const { tune: all } = sourceOf(id, tune);
    return waveOf(id, tune)?.seconds ?? (smp.duration * Math.min(1, lengthFactor(all))) / pitchFactor(all);
  }

  // Sound aus dem Baukasten. Ein neuer Schlag schneidet den vorigen vom selben Sound ab, sonst werden lange Kicks matschig.
  // dur: Länge des Tons, nur bei Synths. Die klingen natürlich aus. pace: siehe renderKit(). gone: so viele Sekunden vom Anfang weglassen.
  // free: eine offene Hi-Hat klingt aus, geschlossene schneiden sie nicht ab.
  _kit(ctx, t, id, { kit, params }, pitch, len, to, dur, pace, gone = 0, free = false) {
    const before = this.kitTails[id];
    if (!RECORDED.includes(kit) && !playsNotes(kit) && before && before.start < t && before.end > t) before.gain.gain.setTargetAtTime(0, t, 0.004);
    const src = ctx.createBufferSource();
    src.buffer = this._kitBuffer(ctx, kit, params, pitch, len, dur, pace);
    if (gone >= src.buffer.duration) return;
    const gain = ctx.createGain();
    src.connect(gain).connect(to);
    src.start(t, gone);
    const end = t + src.buffer.duration - gone;
    this.kitTails[id] = { gain, start: t, end };
    if (KITS[kit]?.cat !== 'hat') return;
    // Wie bei den eingebauten: Kurze Hi-Hats schneiden offene ab. Noch längere sind Becken, die klingen durch.
    const ring = Math.min((params.len / 1000) * len, src.buffer.duration);
    if (ring <= HAT_CLOSED) this._chokeHat(t);
    else if (ring <= HAT_OPEN && !free) this.openHat = { gain, start: t, end };
  }

  // Einmal ausrechnen und merken. Beim Drehen an den Reglern kommen ständig neue dazu, deshalb fliegen die ältesten wieder raus.
  _kitBuffer(ctx, kit, params, pitch, len, dur, pace) {
    const key = JSON.stringify([kit, params, pitch, len, dur, pace, params.real > 0 && haveSingers()]);
    let buffer = this.kitBuffers.get(key);
    if (buffer) this.kitBuffers.delete(key);
    else {
      const sides = kit === SOLO ? singSolo(params, ctx.sampleRate, pitch, len, dur, pace || 1)
        : kit === TAKE ? playInstrument(params.take, ctx.sampleRate, params.root * pitch, len, dur, pace || 1)
        : kit === PIANO ? playPiano(ctx.sampleRate, pitch, len, dur, pace || 1) : [renderKit(kit, params, ctx.sampleRate, pitch, len, dur, pace).data];
      buffer = ctx.createBuffer(sides.length, sides[0].length, ctx.sampleRate);
      sides.forEach((data, c) => buffer.copyToChannel(data, c));
    }
    this.kitBuffers.set(key, buffer);
    let seconds = 0;
    for (const b of this.kitBuffers.values()) seconds += b.duration;
    for (const [old, b] of this.kitBuffers) {
      if (seconds <= KIT_SECONDS || old === key) break;
      this.kitBuffers.delete(old);
      seconds -= b.duration;
    }
    return buffer;
  }

  // Klang-Datei: höher heißt schneller abgespielt (und dadurch kürzer), wie bei einer Schallplatte.
  // Kürzer blendet früher aus. Länger als die Datei geht nicht.
  _sample(ctx, t, buffer, pitch, len, to, offset = 0) {
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = pitch;
    src.start(t, offset);
    if (len < 1) {
      const end = Math.max(t + 0.01, t + (buffer.duration * len - offset) / pitch);
      const g = ctx.createGain();
      g.gain.setValueAtTime(1, t);
      g.gain.setValueAtTime(1, t + (end - t) * 0.6);
      g.gain.linearRampToValueAtTime(0, end);
      g.connect(to);
      to = g;
      src.stop(end);
    }
    src.connect(to);
    return src;
  }

  // Klang-Datei auf einem Ton: höher heißt schneller, auch beim Stauchen. Nach dur ist Schluss, außer sie ist da ohnehin schon zu Ende. Parameter wie bei playNote().
  _fileNote(id, p, dur, time, gain, tune, fx, until, fit, skip) {
    const ctx = this.ensure(), from = sourceOf(id, tune), smp = this.sampleBuffers[from.id];
    if (!smp) return; // noch nicht geladen
    const t = Math.max(time ?? ctx.currentTime, ctx.currentTime), len = lengthFactor(from.tune);
    const { rate, offset, ends } = this._fileTimes(id, p, dur, tune, fit, skip);
    if (!(offset < smp.duration * Math.min(1, len))) return;
    if (!ends) until = Math.min(until, (time ?? t) + dur);
    this._sample(ctx, t, smp, rate, len, this._cut(this._target(id, gain, from.tune?.hard, 'sample', fx, t, smp.duration / rate), t, until, offset > 0), offset);
  }

  // rate: so schnell läuft die Datei, offset: ab dieser Sekunde in ihr, ends: ist sie bis zum Ende des Tons von selbst vorbei?
  _fileTimes(id, p, dur, tune, fit, skip = 0) {
    const from = sourceOf(id, tune), up = Math.pow(2, p / 12), pitch = up * pitchFactor(from.tune);
    const whole = this._natural(id, tune, this.sampleBuffers[from.id]) / up;
    return { rate: fit ? (pitch * fit) / dur : pitch, offset: skip * pitch, ends: skip + (fit || dur) >= whole - 0.002 };
  }

  // Einen Ton einer Bass/Synth-Klangfarbe spielen. p = höher/tiefer (0 = Grundton), dur in Sekunden. until: siehe play().
  // fit: ein Ton, der sonst so viele Sekunden lang wäre, wird in dur gestaucht (oder gezogen). Alles darin läuft schneller, die Tonhöhe bleibt.
  // skip: so viele Sekunden fehlen am Anfang, gezählt wie bei fit im eigenen Tempo des Tons. dur und fit zählen nur, was davon übrig ist.
  playNote(soundId, p, dur, time, gain = 1, tune = undefined, fx = undefined, until = Infinity, fit = undefined, skip = 0) {
    if (isFileNote(soundId)) { this._fileNote(soundId, p, dur, time, gain, tune, fx, until, fit, skip); return; }
    const ctx = this.ensure();
    const from = recorded(sourceOf(soundId, tune));
    const heard = { dur, fit }, whole = behind(dur, fit, skip), { gone } = whole;
    ({ dur, fit } = whole);
    const { stretch, pace, full, all } = fitted(dur, lengthFactor(from.tune), fit);
    const syn = SYNTH_BY_ID[from.id];
    // Selbst gebaut oder ein eingebauter, der im Baukasten gemacht ist.
    // Solo-Stimmen werden ausgerechnet und gemerkt wie im Baukasten. Fehlen ihre Aufnahmen (noch), singt so lange der Computer.
    const solo = !from.kit && syn?.solo && (haveSolo(syn.solo.singer) ? { kit: SOLO, params: syn.solo } : SYNTH_BY_ID.syn_aaah);
    const taken = solo || (!from.kit && syn?.piano && { kit: PIANO, params: {} }) || (!from.kit && syn?.take && { kit: TAKE, params: { take: syn.take, root: syn.root } });
    if (taken?.kit === TAKE && !haveTakes(syn.take)) {
      this._whenLoaded(syn.take, time, () => this.playNote(soundId, p, heard.dur, time, gain, tune, fx, until, heard.fit, skip));
      return;
    }
    const { kit, params } = taken || (from.kit ? from : syn) || {};
    if (kit) {
      const pitch = Math.pow(2, p / 12) * pitchFactor(from.tune);
      const start = Math.max(time ?? ctx.currentTime, ctx.currentTime);
      // Auf Millisekunden gerundet, damit gleich lange Töne nur einmal ausgerechnet werden.
      const sec = fit ? full : Math.max(0.05, Math.round(dur * 1000) / 1000);
      this._kit(ctx, start, soundId, { kit, params }, pitch, stretch, this._cut(this._target(soundId, gain, from.tune?.hard, taken ? syn.type : KITS[kit].cat, fx, start, (fit ? all : (sec + RING_SEC) * stretch) - gone), start, until, gone > 0), sec, fit && pace, gone);
      return;
    }
    if (!syn) return;
    const t = Math.max(time ?? ctx.currentTime, ctx.currentTime);
    const to = this._cut(this._target(soundId, gain, from.tune?.hard, syn.type, fx, t, all - gone), t, until, gone > 0);
    if (gone) {
      if (this.unheard) return;
      // Ist er noch nicht ausgerechnet, kommt er etwas später dazu, aber an der richtigen Stelle.
      const play = (buffer) => {
        const src = ctx.createBufferSource(), late = Math.max(0, ctx.currentTime - t);
        if (late >= buffer.duration) return;
        src.buffer = buffer;
        src.connect(to);
        src.start(t + late, late);
      };
      const tail = this._tail(from, p, heard.dur, heard.fit, skip);
      if (tail.buffer) play(tail.buffer); else tail.ready.then(play);
      return;
    }
    this._synth(ctx, t, from, p, { stretch, pace, full }, to);
  }

  // Wird etwas gespielt, dessen Aufnahmen noch fehlen, kommt es, sobald sie da sind. Im Takt aber nur, wenn es dann noch pünktlich ist.
  // Beim Rechnen ohne Lautsprecher muss vorher alles geladen sein (siehe soundsLoaded).
  _whenLoaded(name, time, again) {
    const { ctx, owner, beat, line } = this, way = this._line(), asked = ctx.currentTime;
    const ready = loadTakes(name);
    if (takesFailed(name) || this.unheard || ctx instanceof OfflineAudioContext) return;
    ready.then(() => {
      if (takesFailed(name) && name === 'percussion') return;
      if (time === undefined ? ctx.currentTime - asked > PATIENCE : time < ctx.currentTime) return;
      if (way.hushed) return; // inzwischen gestoppt
      const now = { owner: this.owner, beat: this.beat, line: this.line };
      Object.assign(this, { owner, beat, line });
      again();
      Object.assign(this, now);
    });
  }

  // Eingebauter Synth, der live gespielt wird. Die Zeiten kommen aus fitted().
  _synth(ctx, t, from, p, { stretch, pace, full }, to) {
    const syn = SYNTH_BY_ID[from.id];
    const f = syn.root * Math.pow(2, p / 12) * pitchFactor(from.tune);
    this.dest = to;
    const len = Math.max(0.05, full * stretch);
    if (syn.engine) {
      const params = tuneParams('synth', syn.params, 1, stretch);
      this._engine_synth(ctx, t, f, len, pacedSynth(params, pace, full * pace - Math.min(params.max || Infinity, len)));
    } else this['_syn_' + from.id](ctx, t, f, len, pace, full * pace - len, stretch);
  }

  // Ein live gespielter Synth kann nicht mittendrin anfangen. Fehlt sein Anfang, wird er einmal ganz ausgerechnet und nur der Rest behalten.
  // Gibt { buffer, ready } zurück. buffer fehlt, solange noch gerechnet wird.
  _tail(from, p, heard, heardFit, skip) {
    const rate = this.ctx.sampleRate;
    const key = JSON.stringify([from, p, Math.round(heard * 1e4), heardFit, skip, rate]);
    let tail = this.tails.get(key);
    if (tail) { this.tails.delete(key); this.tails.set(key, tail); return tail; }
    const { dur, fit, gone } = behind(heard, heardFit, skip);
    const times = fitted(dur, lengthFactor(from.tune), fit), first = Math.round(gone * rate);
    // Hinter dem Raster klingt auch ein sehr langsamer Ton in normalem Tempo aus.
    const sec = Math.max(gone + 0.05, Math.min(times.all, (dur + RING_SEC) * Math.max(1, times.stretch / times.pace)));
    const s = new Sound(), ctx = new OfflineAudioContext(1, Math.ceil(sec * rate), rate);
    s.setupDry(ctx);
    s._synth(ctx, 0, from, p, times, ctx.destination);
    tail = { seconds: sec - gone };
    tail.ready = ctx.startRendering().then((all) => {
      const buffer = ctx.createBuffer(1, all.length - first, rate);
      buffer.copyToChannel(all.getChannelData(0).subarray(first), 0);
      return (tail.buffer = buffer);
    });
    this.tails.set(key, tail);
    if (!(this.ctx instanceof OfflineAudioContext)) {
      let seconds = 0;
      for (const x of this.tails.values()) seconds += x.seconds;
      for (const [old, x] of this.tails) {
        if (seconds <= KIT_SECONDS || old === key) break;
        this.tails.delete(old);
        seconds -= x.seconds;
      }
    }
    return tail;
  }

  // Einen Ton, dessen Anfang fehlt, schon vor dem Spielen ausrechnen. Fertig, wenn das Promise fertig ist. Parameter wie bei playNote().
  async prepareNote(id, p, dur, tune, fit, skip) {
    const from = recorded(sourceOf(id, tune)), syn = SYNTH_BY_ID[from.id];
    if (skip && syn && !isFileNote(id) && !from.kit && !syn.kit && !syn.solo && !syn.piano && !syn.take) await this._tail(from, p, dur, fit, skip).ready;
  }

  // Bis wann ein Schlag oder Ton mit seinen Effekten höchstens zu hören ist. Parameter wie bei play() und playNote().
  hitEnd(id, time, tune, fx, until = Infinity, skip = 0, fit = undefined, head = 0) {
    const from = sourceOf(id, tune), len = lengthFactor(from.tune), smp = this.sampleBuffers[from.id];
    const sec = smp ? ((smp.duration * Math.min(1, len)) / pitchFactor(from.tune) - head * this._natural(id, tune, smp)) / this._pace(id, tune, smp, fit) - skip : skip ? 0 : RING_SEC * len;
    return sec > 0 ? Math.min(time + sec, until) + CUT_SEC + sendSeconds(fx, this.tempo) : time;
  }

  printEnd({ buffer }, time, fx, until = Infinity, skip = 0) {
    return Math.min(time + buffer.duration - skip, until) + CUT_SEC + sendSeconds(fx, this.tempo);
  }

  noteEnd(id, dur, time, tune, fx, until = Infinity, fit = undefined, skip = 0, p = 0) {
    if (isFileNote(id)) {
      const from = sourceOf(id, tune), smp = this.sampleBuffers[from.id];
      if (!smp) return time;
      const { rate, offset, ends } = this._fileTimes(id, p, dur, tune, fit, skip), sec = (smp.duration * Math.min(1, lengthFactor(from.tune)) - offset) / rate;
      return sec > 0 ? Math.min(time + (ends ? sec : Math.min(sec, dur)), until) + CUT_SEC + sendSeconds(fx, this.tempo) : time;
    }
    const whole = behind(dur, fit, skip);
    const { all } = fitted(whole.dur, lengthFactor(sourceOf(id, tune).tune), whole.fit);
    return Math.min(time + all - whole.gone, until) + CUT_SEC + sendSeconds(fx, this.tempo);
  }

  // ---------- Bass und Synth ----------
  // dur: so lang ist der Ton. pace: so viel mal so lange dauert jede Bewegung darin, z. B. 0,5 = doppelt so schnell (nur bei gestauchten Tönen).
  // room: Platz im Raster hinter dem Ton, in Sekunden (siehe ringOut).

  // Grollen: Sinus mit kurzem Pitch-Fall, stark verzerrt, dann dumpf gefiltert. Schwillt leicht an und ab.
  _syn_rumble(ctx, t, f, dur, pace, room) {
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(f * 1.6, t);
    o.frequency.exponentialRampToValueAtTime(f, t + 0.04 * pace);
    const o2 = ctx.createOscillator();
    o2.type = 'triangle';
    o2.frequency.value = f * (1 + 0.003 * beating(pace));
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
    g.gain.linearRampToValueAtTime(0.45, t + 0.012 * pace);
    g.gain.setTargetAtTime(0.24, t + 0.02 * pace, dur * 0.4);
    g.gain.setTargetAtTime(0, t + dur, ringOut(0.03, pace, room));
    mix.connect(sh).connect(lp).connect(g).connect(this.dest);
    for (const x of [o, o2]) { x.start(t); x.stop(t + dur + 0.2 * Math.max(1, pace)); }
  }

  // Der harte: Schlag mit schnellem Pitch-Fall, zweimal verzerrt, dazu ein sauberer tiefer Sinus für den Druck.
  _syn_hardbass(ctx, t, f, dur, pace, room) {
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.6, t + 0.003 * pace);
    g.gain.setTargetAtTime(0.42, t + 0.05 * pace, 0.05 * pace);
    g.gain.setTargetAtTime(0, t + dur, ringOut(0.02, pace, room));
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
    lp.frequency.exponentialRampToValueAtTime(1100, t + 0.13 * pace);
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
      o.detune.value = detune * beating(pace);
      o.frequency.setValueAtTime(f * mul * 5, t);
      o.frequency.exponentialRampToValueAtTime(f * mul, t + 0.055 * pace);
      o.connect(out);
      o.start(t);
      o.stop(t + dur + 0.2 * Math.max(1, pace));
    };
    osc('sawtooth', 1, -8, pre);
    osc('sawtooth', 1, 8, pre);
    osc('sine', 1, 0, sub);
    this._click(ctx, t, 0.5);
  }

  // Reiner, weicher Sinus.
  _syn_sub(ctx, t, f, dur, pace, room) {
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.value = f;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.55, t + 0.008 * pace);
    g.gain.setValueAtTime(0.55, t + dur);
    g.gain.setTargetAtTime(0, t + dur, ringOut(0.02, pace, room));
    o.connect(g).connect(this.dest);
    o.start(t);
    o.stop(t + dur + 0.15 * Math.max(1, pace));
  }

  // Sägezahn durch einen Filter, der bei jedem Ton auf- und wieder zugeht und dabei pfeift.
  _syn_acid(ctx, t, f, dur, pace, room) {
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.value = f;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = 14;
    lp.frequency.setValueAtTime(2600, t);
    lp.frequency.exponentialRampToValueAtTime(320, t + 0.16 * pace + dur * 0.3);
    const sh = ctx.createWaveShaper();
    sh.curve = this.softClip;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.28, t + 0.004 * pace);
    g.gain.setValueAtTime(0.26, t + dur);
    g.gain.setTargetAtTime(0, t + dur, ringOut(0.015, pace, room));
    o.connect(lp).connect(sh).connect(g).connect(this.dest);
    o.start(t);
    o.stop(t + dur + 0.12 * Math.max(1, pace));
  }

  // Mehrere leicht verstimmte Sägezähne, die von unten in den Ton hineinrutschen.
  _syn_hoover(ctx, t, f, dur, pace, room) {
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(1200, t);
    lp.frequency.linearRampToValueAtTime(3800, t + 0.12 * pace);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.14, t + 0.03 * pace);
    g.gain.setValueAtTime(0.13, t + dur);
    g.gain.setTargetAtTime(0, t + dur, ringOut(0.06, pace, room));
    lp.connect(g).connect(this.dest);
    for (const [mul, detune] of [[1, -22], [1, 0], [1, 19], [0.5, 7], [2, -9]]) {
      const o = ctx.createOscillator();
      o.type = mul === 0.5 ? 'square' : 'sawtooth';
      o.detune.value = detune * beating(pace);
      o.frequency.setValueAtTime(f * mul * 0.7, t);
      o.frequency.exponentialRampToValueAtTime(f * mul * 1.03, t + 0.09 * pace);
      o.frequency.exponentialRampToValueAtTime(f * mul, t + 0.16 * pace);
      o.connect(lp);
      o.start(t);
      o.stop(t + dur + 0.4 * Math.max(1, pace));
    }
  }

  // Kurzer Akkord (Grundton, dunkle Terz, Quinte) mit schnell schließendem Filter.
  _syn_stab(ctx, t, f, dur, pace, room, stretch) {
    const len = Math.min(0.45 * stretch, Math.max(0.18 * stretch, dur));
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
        o.detune.value = detune * beating(pace);
        o.connect(lp);
        o.start(t);
        o.stop(t + len + 0.05);
      }
    }
  }

  // ---------- Klänge ----------
  // pitch: Tonhöhe mal, len: Länge mal (beide 1 = Original). Der Anschlag bleibt gleich schnell, nur der Ausklang ändert sich.

  kick(ctx, t, pitch, len) {
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(190 * pitch, t);
    o.frequency.exponentialRampToValueAtTime(48 * pitch, t + 0.11);
    const g = env(ctx, t, 1, 0.42 * len);
    const sh = ctx.createWaveShaper();
    sh.curve = this.softClip;
    o.connect(g).connect(sh).connect(this.dest);
    o.start(t);
    o.stop(t + 0.42 * len + 0.08);
    this._click(ctx, t, 0.45);
  }

  // Harte Techno-Kick: kurzer, verzerrter Schlag, danach rollt ein tiefes Grollen bis zum nächsten Beat.
  hardkick(ctx, t, pitch, len) {
    // Der neue Schlag schneidet das Grollen des vorigen ab, sonst wird es matschig.
    if (this.kickTail && this.kickTail.end > t) {
      this.kickTail.gain.gain.cancelScheduledValues(t);
      this.kickTail.gain.gain.setTargetAtTime(0, t, 0.006);
    }
    // Schlag
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(420 * pitch, t);
    o.frequency.exponentialRampToValueAtTime(52 * pitch, t + 0.075);
    const body = ctx.createGain();
    body.gain.setValueAtTime(0, t);
    body.gain.linearRampToValueAtTime(1, t + 0.002);
    body.gain.setValueAtTime(1, t + 0.09 * len);
    body.gain.exponentialRampToValueAtTime(0.001, t + 0.3 * len);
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
    o.stop(t + 0.3 * len + 0.02);
    this._click(ctx, t, 0.7);

    // Grollen: tiefer Ton und dumpfes Rauschen, zusammen verzerrt. Kommt erst nach dem Schlag hoch.
    const end = t + 0.6 * len;
    const low = ctx.createOscillator();
    low.type = 'sine';
    low.frequency.value = 52 * pitch;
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
    tail.gain.setValueAtTime(0, t + 0.1 * len);
    tail.gain.linearRampToValueAtTime(0.45, t + 0.2 * len);
    tail.gain.setValueAtTime(0.45, t + 0.34 * len);
    tail.gain.exponentialRampToValueAtTime(0.001, end);
    low.connect(tailDrive);
    this._noise(ctx, t, 0.6 * len).connect(dull).connect(air).connect(tailDrive);
    tailDrive.connect(dark).connect(tail).connect(this.dest);
    low.start(t);
    low.stop(end);
    this.kickTail = { gain: tail, end };
  }

  // Sehr stark verzerrter, langer Kick, typisch für Gabber und Hardcore.
  gabber(ctx, t, pitch, len) {
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(320 * pitch, t);
    o.frequency.exponentialRampToValueAtTime(58 * pitch, t + 0.07);
    o.frequency.exponentialRampToValueAtTime(50 * pitch, t + 0.5 * len);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(1, t + 0.002);
    g.gain.setValueAtTime(1, t + 0.18 * len);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.55 * len);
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
    o.stop(t + 0.55 * len + 0.05);
  }

  clap(ctx, t, pitch, len) {
    const src = this._noise(ctx, t, 0.123 + 0.227 * len);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1300 * pitch;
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
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.033 + 0.227 * len);
    src.connect(bp).connect(g).connect(this.dest);
  }

  snare(ctx, t, pitch, len) {
    const o = ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.setValueAtTime(200 * pitch, t);
    o.frequency.exponentialRampToValueAtTime(160 * pitch, t + 0.08);
    const og = env(ctx, t, 0.5, 0.12 * len);
    o.connect(og).connect(this.dest);
    o.start(t);
    o.stop(t + 0.12 * len + 0.03);
    const src = this._noise(ctx, t, 0.19 * len + 0.03);
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = brighter(1500, pitch);
    const ng = env(ctx, t, 0.6, 0.19 * len);
    src.connect(hp).connect(ng).connect(this.dest);
  }

  // Eine geschlossene Hi-Hat schneidet eine noch klingende offene ab. Fangen beide zusammen an, klingen beide.
  // Sonst wäre die offene gar nicht zu hören, je nachdem, welche zufällig zuerst geplant wird.
  _chokeHat(t) {
    if (!this.openHat || this.openHat.end <= t || t - this.openHat.start < SAME_TIME) return;
    this.openHat.gain.gain.cancelScheduledValues(t);
    this.openHat.gain.gain.setTargetAtTime(0, t, 0.008);
    this.openHat = null;
  }

  hat(ctx, t, pitch, len) {
    this._chokeHat(t);
    this._metal(ctx, t, 0.055 * len, 0.7, pitch);
  }

  openhat(ctx, t, pitch, len, free) {
    const g = this._metal(ctx, t, 0.32 * len, 0.55, pitch);
    if (!free) this.openHat = { gain: g, start: t, end: t + 0.32 * len };
  }

  // ---------- Baupläne für die Varianten der Sound-Bibliothek (Werte: siehe library.js) ----------

  _engine_kick(ctx, t, p) {
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(p.from, t);
    o.frequency.exponentialRampToValueAtTime(p.to, t + p.sweep);
    const amp = ctx.createGain();
    amp.gain.setValueAtTime(0, t);
    amp.gain.linearRampToValueAtTime(1, t + 0.002);
    amp.gain.setValueAtTime(1, t + p.hold);
    amp.gain.exponentialRampToValueAtTime(0.001, t + p.len);
    const drive = this._shaper(ctx, p.drive);
    const out = ctx.createGain();
    out.gain.value = p.gain;
    out.connect(this.dest);
    // Leiser werden vor der Verzerrung macht den Ausklang sauber, danach bleibt er dreckig.
    const tail = [];
    if (p.mid) {
      const mid = ctx.createBiquadFilter();
      mid.type = 'peaking';
      [mid.frequency.value, mid.gain.value] = p.mid;
      tail.push(mid);
    }
    if (p.lp) tail.push(sweepFilter(ctx, t, p.lp, 0.7));
    chain(o, ...(p.dirtyTail ? [drive, ...tail, amp] : [amp, drive, ...tail]), out);
    if (p.noise) {
      const n = ctx.createGain();
      n.gain.value = p.noise;
      chain(this._noise(ctx, t, p.len), n, p.dirtyTail ? drive : amp);
    }
    o.start(t);
    o.stop(t + p.len + 0.02);
    if (p.click) this._click(ctx, t, p.click * p.gain);
  }

  _engine_snare(ctx, t, p) {
    const out = this._output(ctx, p);
    const [from, to, toneLen, toneLevel] = p.tone;
    const o = ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.setValueAtTime(from, t);
    o.frequency.exponentialRampToValueAtTime(to, t + toneLen * 0.6);
    chain(o, env(ctx, t, toneLevel, toneLen), out);
    o.start(t);
    o.stop(t + toneLen + 0.02);
    const filters = [fixedFilter(ctx, 'highpass', p.hp)];
    if (p.lp) filters.push(fixedFilter(ctx, 'lowpass', p.lp));
    chain(this._noise(ctx, t, p.len + 0.02), ...filters, env(ctx, t, p.level, p.len), out);
  }

  _engine_clap(ctx, t, p) {
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    for (let k = 0; k < p.hits; k++) {
      const tt = t + k * p.gap;
      g.gain.setValueAtTime(1.2, tt);
      g.gain.exponentialRampToValueAtTime(0.12, tt + p.gap * 0.92);
    }
    const last = t + p.hits * p.gap;
    g.gain.setValueAtTime(1, last);
    // Der Anschlag bleibt, außer der ganze Sound wird kürzer gestellt (siehe tuneParams).
    if (p.tail) g.gain.exponentialRampToValueAtTime(p.tail[0], last + p.tail[1]);
    g.gain.exponentialRampToValueAtTime(0.001, last + p.len);
    chain(this._noise(ctx, t, last - t + p.len), fixedFilter(ctx, 'bandpass', p.freq, p.q), g, this._output(ctx, p));
  }

  _engine_hat(ctx, t, p, free) {
    if (p.choke === 'closed') this._chokeHat(t);
    const g = ctx.createGain();
    const attack = Math.min(p.attack || 0.002, p.len * 0.4);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(1, t + attack);
    g.gain.exponentialRampToValueAtTime(0.001, t + p.len);
    const input = fixedFilter(ctx, 'highpass', p.hp);
    const end = t + p.len + 0.02;
    const metal = p.source === 'metal' ? 1 : p.metal;
    if (metal) {
      const m = ctx.createGain();
      m.gain.value = metal;
      chain(m, fixedFilter(ctx, 'bandpass', p.bp), input);
      for (const r of METAL) {
        const o = ctx.createOscillator();
        o.type = 'square';
        o.frequency.value = p.base * r;
        o.connect(m);
        o.start(t);
        o.stop(end);
      }
    }
    if (p.source === 'noise') {
      const n = this._noise(ctx, t, p.len + 0.02);
      if (p.bp) chain(n, fixedFilter(ctx, 'bandpass', p.bp, 0.6), input); else n.connect(input);
    }
    chain(input, g, this._output(ctx, p));
    if (p.choke === 'open' && !free) this.openHat = { gain: g, start: t, end };
  }

  _engine_synth(ctx, t, f, dur, p) {
    const len = p.max ? Math.min(p.max, dur) : dur;
    const stop = t + len + p.release * 6;
    const attack = Math.min(p.attack, len * 0.8); // kurze Töne müssen vor dem Loslassen da sein
    const amp = ctx.createGain();
    amp.gain.setValueAtTime(0, t);
    amp.gain.linearRampToValueAtTime(p.gain, t + attack);
    if (p.decay) amp.gain.setTargetAtTime(0, t + attack, p.decay);
    // fade: klingt schon während des Tons ab, wie gezupft.
    else if (p.fade) amp.gain.exponentialRampToValueAtTime(p.gain * 0.15, t + Math.max(len, attack + 0.01));
    else amp.gain.setValueAtTime(p.gain, t + len);
    amp.gain.setTargetAtTime(0, t + len, p.release);
    amp.connect(this.dest);
    const mix = ctx.createGain();
    const lp = sweepFilter(ctx, t, p.lp, p.q);
    chain(mix, ...(p.drive ? [this._shaper(ctx, p.drive)] : []), lp, amp);
    // Bewegt einen Wert hin und her: hz mal pro Sekunde, um depth nach oben und unten.
    const swing = (hz, depth, param) => {
      const lfo = ctx.createOscillator();
      const g = ctx.createGain();
      lfo.frequency.value = hz;
      g.gain.setValueAtTime(depth, t);
      lfo.connect(g).connect(param);
      lfo.start(t);
      lfo.stop(stop);
      return g;
    };
    if (p.wobble) swing(...p.wobble, lp.frequency);
    const osc = (type, mul, detune, level, to) => {
      const o = ctx.createOscillator();
      o.type = type;
      o.detune.value = detune;
      o.frequency.setValueAtTime(f * mul * (p.glide ? p.glide[0] : 1), t);
      if (p.glide) o.frequency.exponentialRampToValueAtTime(f * mul, t + p.glide[1]);
      if (p.arp) {
        const [semis, sec] = p.arp;
        for (let i = 1; i * sec < len; i++) o.frequency.setValueAtTime(f * mul * Math.pow(2, semis[i % semis.length] / 12), t + i * sec);
      }
      if (p.siren) swing(p.siren[0], p.siren[1], o.detune);
      if (p.fm) {
        const [ratio, strength, sec] = p.fm;
        swing(f * mul * ratio, f * mul * strength, o.frequency).gain.setTargetAtTime(0, t, sec / 3);
      }
      const g = ctx.createGain();
      g.gain.value = level;
      o.connect(g).connect(to);
      o.start(t);
      o.stop(stop);
    };
    for (const [type, mul, detune, level] of p.osc) osc(type, mul, detune, level, mix);
    if (p.sub) osc('sine', 1, 0, p.sub, amp);
  }

  // Verzerrung mit der Härte k. Die Kurven werden nur einmal berechnet.
  _shaper(ctx, k) {
    this.drives ||= {};
    const sh = ctx.createWaveShaper();
    sh.curve = this.drives[k] ||= makeDrive(k);
    sh.oversample = '2x';
    return sh;
  }

  // Ausgang einer Drum-Variante: Lautstärke, davor nach Bedarf Verzerrung.
  _output(ctx, p) {
    const out = ctx.createGain();
    out.gain.value = p.gain;
    out.connect(this.dest);
    if (!p.drive) return out;
    const sh = this._shaper(ctx, p.drive);
    sh.connect(out);
    return sh;
  }

  // ---------- Bausteine der Klänge ----------

  _noise(ctx, t, dur) {
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true; // sonst hört langes Rauschen (Crash, verlängerte Sounds) auf, sobald der Puffer zu Ende ist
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
  _metal(ctx, t, dur, level, pitch) {
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = brighter(10000, pitch);
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = brighter(7000, pitch);
    const g = env(ctx, t, level, dur);
    bp.connect(hp).connect(g).connect(this.dest);
    for (const r of METAL) {
      const o = ctx.createOscillator();
      o.type = 'square';
      o.frequency.value = 40 * r * pitch;
      o.connect(bp);
      o.start(t);
      o.stop(t + dur + 0.02);
    }
    return g;
  }
}

// Tonhöhen der sechs Rechteck-Töne im Verhältnis zueinander, zusammen klingt das nach Metall.
const METAL = [2, 3, 4.16, 5.43, 6.79, 8.21];

const SAME_TIME = 0.002; // Sekunden, so nah beieinander gelten zwei Schläge als gleichzeitig

// Steht im Speicher der ausgerechneten Sounds statt eines Baukastens: eine Solo-Stimme (solo.js).
const SOLO = 'solo';
// Genauso das Klavier (piano.js).
const PIANO = 'piano';
// Und die anderen echten Instrumente (takes.js).
const TAKE = 'take';
const RECORDED = [SOLO, PIANO, TAKE];
// So viele Sekunden nach einem Klick darf ein Klang noch kommen, wenn er erst geladen werden muss.
const PATIENCE = 4;
// Auf das Klavier wartet nur, wer es braucht. Sonst kämen beim Start alle Bilder später.
const isPiano = (id) => { const from = sourceOf(id); return !from.kit && !!SYNTH_BY_ID[from.id]?.piano; };
// Fehlen die Aufnahmen vom Klavier (noch), spielt so lange das berechnete Rave-Piano.
// Genauso springt für die anderen Instrumente ein Synth ein, aber erst, wenn das Laden nicht geklappt hat.
function recorded(from) {
  const syn = !from.kit && SYNTH_BY_ID[from.id];
  if (syn?.piano && !havePiano()) return { ...from, id: 'syn_piano' };
  return syn?.take && takesFailed(syn.take) ? { ...from, id: SPARE_SYNTHS[syn.group] } : from;
}

// Die Datei mit Aufnahmen, die dieser Sound braucht (siehe takes.js). undefined, wenn er keine hat.
function takesOf(id) {
  const from = sourceOf(id);
  return from.kit ? undefined : DRUM_BY_ID[from.id]?.take ? 'percussion' : SYNTH_BY_ID[from.id]?.take;
}
const percussionOf = (from) => (from.kit ? undefined : percussionHit(DRUM_BY_ID[from.id]?.take));

// Aufnahmen für diese Sounds laden. Fertig, wenn alle da sind (oder feststeht, dass es nicht geht).
export const soundsLoaded = (ids) => Promise.all([...new Set([...ids].map(takesOf))].filter(Boolean).map(loadTakes));

// So viele Sekunden ausgerechnete Baukasten-Sounds bleiben höchstens im Speicher.
const KIT_SECONDS = 120;

// Länger klingt kein Schlag, und kein Ton nach seinem Ende. So weit laufen Effekt-Kurven mit.
export const RING_SEC = 5;
// So schnell ist ein abgeschnittener Klang ganz weg.
const CUT_SEC = 0.06;
// So lange kann ein mitgehörter Klang höchstens dauern: 16 Takte bei 60 BPM und sein Ausklang.
const OWNED_SEC = 64 + RING_SEC;

// So lang ist ein Ton von Bass und Synth beim Anhören.
export const NOTE_SEC = 0.5;

// Regler weicher/härter, je nach Sorte. drive: Verzerrung ganz rechts, louder: um so viel wird sie dabei leiser gestellt.
// Nach links macht ein Filter dumpfer: von top bis dull (in Hz).
const HARDNESS = {
  kick:   { drive: 12, louder: 1.8, top: 7000, dull: 220 },
  snare:  { drive: 20, louder: 4.5, top: 12000, dull: 2200 },
  clap:   { drive: 20, louder: 6.4, top: 9000, dull: 1300 },
  hat:    { drive: 25, louder: 9, top: 18000, dull: 6500 },
  perc:   { drive: 20, louder: 4, top: 12000, dull: 500 },
  bass:   { drive: 14, louder: 2.4, top: 6000, dull: 160 },
  synth:  { drive: 20, louder: 4, top: 9000, dull: 450 },
  sample: { drive: 14, louder: 3, top: 10000, dull: 500 },
};

// Rauschen wird beim Höherstellen nur halb so weit verschoben, sonst wäre es schnell unhörbar hoch.
const brighter = (freq, pitch) => Math.min(16000, freq * Math.sqrt(pitch));

// So viel mal so lange dauert ein gestauchter Ton (über 1 = langsamer).
const paceOf = (dur, fit) => (fit ? Math.max(1 / 64, Math.min(256, Math.max(0.05, dur) / fit)) : 1);

// Der ganze Ton, von dem am Anfang skip fehlt und dur übrig ist. gone: So viele Sekunden davon sind beim Einsatz schon vorbei.
function behind(dur, fit, skip) {
  if (!skip) return { dur, fit, gone: 0 };
  const gone = skip * paceOf(dur, fit);
  return { dur: dur + gone, fit: fit && fit + skip, gone };
}

// Länge und Geschwindigkeit eines Tons: full Sekunden im Raster, der Ton selbst wird um stretch verlängert. all: so lange klingt er höchstens.
// Gestaucht (fit) wird alles zusammen langsamer oder schneller, auch das Ausklingen hinter dem Ton. So bleibt der Verlauf im Raster derselbe.
function fitted(dur, stretch, fit) {
  if (!fit) return { stretch, pace: 1, full: dur, all: (dur + RING_SEC) * stretch };
  const pace = paceOf(dur, fit), slow = stretch * pace;
  return { stretch: slow, pace, full: fit, all: fit * slow + RING_SEC * Math.max(1, slow) };
}

// Was tuneParams() in Ruhe lässt, muss bei gestauchten Tönen auch schneller werden: Anschlag, Ausklang, Rutschen, Springen, Wackeln und Schweben.
// room: so viel Platz ist im Raster hinter dem Ton (siehe ringOut).
function pacedSynth(p, pace, room) {
  if (pace === 1) return p;
  return { ...p, osc: p.osc.map(([type, mul, detune, level]) => [type, mul, detune * beating(pace), level]), attack: p.attack * pace, release: ringOut(p.release, pace, room), ...(p.glide && { glide: [p.glide[0], p.glide[1] * pace] }), ...(p.arp && { arp: [p.arp[0], p.arp[1] * pace] }),
    ...(p.wobble && { wobble: [p.wobble[0] / pace, p.wobble[1]] }), ...(p.siren && { siren: [p.siren[0] / pace, p.siren[1]] }) };
}

// Rezept eines Bauplans (siehe library.js) höher/tiefer und kürzer/länger machen.
function tuneParams(engine, p, pitch, len) {
  if (pitch === 1 && len === 1) return p;
  switch (engine) {
    case 'kick': return { ...p, from: p.from * pitch, to: p.to * pitch, hold: p.hold * len, len: p.len * len };
    case 'snare': {
      const [from, to, toneLen, level] = p.tone;
      return { ...p, hp: brighter(p.hp, pitch), ...(p.lp && { lp: brighter(p.lp, pitch) }), tone: [from * pitch, to * pitch, toneLen * len, level], len: p.len * len };
    }
    case 'clap': return { ...p, freq: p.freq * pitch, len: p.len * len, ...(p.tail && { tail: [p.tail[0], p.tail[1] * Math.min(1, len)] }) };
    case 'hat': return { ...p, hp: brighter(p.hp, pitch), ...(p.bp && { bp: brighter(p.bp, pitch) }), ...(p.base && { base: p.base * pitch }), len: p.len * len };
    case 'synth': return { ...p, lp: [p.lp[0], p.lp[1], p.lp[2] * len], ...(p.max && { max: p.max * len }), ...(p.decay && { decay: p.decay * len }), ...(p.fm && { fm: [p.fm[0], p.fm[1], p.fm[2] * len] }) };
  }
  return p;
}

function chain(...nodes) { nodes.reduce((a, b) => a.connect(b)); }

function fixedFilter(ctx, type, freq, q = 1) {
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  f.Q.value = q;
  return f;
}

// Tiefpass, der in sec Sekunden von einer Höhe zur anderen wandert.
function sweepFilter(ctx, t, [from, to, sec], q) {
  const f = fixedFilter(ctx, 'lowpass', from, q);
  f.frequency.setValueAtTime(from, t);
  f.frequency.exponentialRampToValueAtTime(to, t + sec);
  return f;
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
