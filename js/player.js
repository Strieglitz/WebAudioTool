// Abspielen: plant die Schläge ein kleines Stück im Voraus, damit das Timing exakt bleibt.
// Vier Arten: den ganzen Song ab einer Stelle, einen einzelnen Baustein in Schleife, ausgewählte Clips in Schleife,
// oder eine freie Schleife (Baukasten).

import { INSTRUMENTS } from './instruments.js';
import { STEPS_PER_BEAT } from './data.js';
import { cutOf, placeSteps, speedOf, volumeOf } from './placement.js';
import { tuneKey } from './tune.js';
import { fxKey, paceFx, skipFx } from './live-fx.js';

const LOOKAHEAD = 0.12; // Sekunden im Voraus planen
const TICK_MS = 25;
const CLIPS = Symbol('clips'); // daran erkennt sound.silence() die Klänge der Clip-Schleife

// Daran erkennt sound.silence() die Klänge einer Ebene, wenn man sie mitten im Song stummschaltet.
export const trackOwner = (id) => `ebene:${id}`;

export class Player {
  constructor(sound, song) {
    this.sound = sound;
    this.song = song;
    this.mode = null;       // null | 'song' | 'baustein' | 'clips' | 'loop'
    this.bausteinId = null;
    this.queue = [];        // geplante Schritte { step, time }
    this.along = () => [];  // Bausteine, die beim Anhören von diesem mitlaufen (siehe along.js)
    this.onStart = () => {};
    this.onStop = () => {};
  }

  get playing() { return this.mode !== null; }
  get secPerStep() { return 60 / this.song.tempo / STEPS_PER_BEAT; }

  playSong(fromBeat = 0) {
    this._start('song', Math.round(fromBeat * STEPS_PER_BEAT));
  }

  playBaustein(id) {
    this.bausteinId = id;
    this._start('baustein', 0);
  }

  // Clips so, wie sie in der Zeitleiste liegen, mit ihrem Tempo, ihrer Lautstärke und Länge. Die Pause davor fällt weg.
  playClips(clips) {
    this.clipLoop = this._clipLoop(clips);
    this._start('clips', 0);
  }

  // Die Clips haben sich geändert. Eine neue Lautstärke gilt ab dem nächsten Schlag.
  // Gibt false zurück, wenn sich am Ablauf etwas geändert hat: Dann muss die Schleife neu anfangen.
  updateClips(clips) {
    const loop = this._clipLoop(clips);
    if (loop.key !== this.clipLoop.key) return false;
    this.clipLoop = loop;
    return true;
  }

  // start: wo der erste Clip anfängt, len: Länge der Schleife, beides in Steps.
  _clipLoop(clips) {
    const start = Math.min(...clips.map((c) => c.start * STEPS_PER_BEAT));
    const items = clips.map((c) => ({ ...c, at: c.start * STEPS_PER_BEAT - start, steps: placeSteps(this.song, c) }));
    const round = (v) => Math.round(v * 1e4) / 1e4;
    return {
      items,
      len: Math.max(...items.map((c) => c.at + c.steps)),
      key: items.map((c) => [c.baustein, round(c.at), speedOf(c), c.from, c.to, round(c.steps)].join()).sort().join('|'),
    };
  }

  // play(step, time) wird für jeden Step aufgerufen und spielt selbst.
  playLoop(play) {
    this.loop = play;
    this._start('loop', 0);
  }

  stop() {
    if (!this.mode) return;
    clearInterval(this._timer);
    // Bei langsamem Tempo können Töne sehr lang sein. Sie sollen nicht in die nächste Runde hineinklingen.
    if (this.mode === 'clips') this.sound.silence(CLIPS);
    this.mode = null;
    this.queue = [];
    this.onStop();
  }

  _start(mode, step) {
    this.stop();
    const ctx = this.sound.ensure();
    this.mode = mode;
    this.step = step;
    this.firstStep = step;
    this.nextTime = ctx.currentTime + 0.05;
    this.endTime = Infinity;
    this._tick();
    this._timer = setInterval(() => this._tick(), TICK_MS);
    this.onStart();
  }

  // Ende vom Song. Wer dahinter im freien Platz startet, hört bis zum Ende der Zeitleiste.
  _lastStep() {
    const { songBars, roomBars, BEATS_PER_BAR } = this.song;
    const end = songBars * BEATS_PER_BAR * STEPS_PER_BEAT;
    return this.firstStep < end ? end : roomBars * BEATS_PER_BAR * STEPS_PER_BEAT;
  }

  _tick() {
    const ctx = this.sound.ctx;
    if (ctx.currentTime >= this.endTime) { this.stop(); return; }
    while (this.nextTime < ctx.currentTime + LOOKAHEAD && this.endTime === Infinity) {
      if (this.mode === 'song' && this.step >= this._lastStep()) {
        this.endTime = this.nextTime; // Song zu Ende
        break;
      }
      this._schedule(this.step, this.nextTime);
      this.queue.push({ step: this.step, time: this.nextTime });
      this.nextTime += this.secPerStep;
      this.step++;
    }
    while (this.queue.length > 2 && this.queue[1].time <= ctx.currentTime) this.queue.shift();
  }

  _schedule(step, time) {
    if (this.mode === 'loop') { this.loop(step, time); return; }
    const { bausteine, clips } = this.song;
    // Jeder Klang höchstens einmal pro Zeitpunkt (der lauteste zählt), auch wenn er mehrfach vorkommt.
    // at = Position innerhalb dieses Steps (0 bis 1); durch das Tempo einer Stelle auch zwischen den Steps.
    const hits = new Map();
    let owner = null; // mitgehörter Baustein oder Ebene, von dem der Klang kommt. So lässt er sich mitten im Ton stummschalten.
    // Derselbe Klang mit anderen Klang-Reglern oder Effekten zählt als eigener.
    // until: hier wird er abgeschnitten, skip: so viel von seinem Anfang fehlt (beides in Steps, nur bei gekürzten Clips).
    const hitAt = (id, at, v, tune, fx, until = Infinity, skip = 0) => {
      const key = `${id}|${at}|${tuneKey(tune)}|${fxKey(fx)}|${skip}`;
      const old = hits.get(key);
      if (v > (old?.v || 0) || (v === old?.v && until > old.until)) hits.set(key, { id, at, v, tune, fx, until, skip, owner });
    };
    const notes = new Map(); // Bass/Synth-Töne, die hier anfangen (doppelte nur einmal)
    // Alles spielen, was von diesem Baustein in den aktuellen Step fällt. local = Steps seit seinem Start.
    // cut: der gespielte Ausschnitt { from, to }, in Steps des Bausteins.
    const add = (b, local, speed, vol, cut = { from: 0, to: b.steps }) => {
      // Eine Stelle kann auch mitten in einem Step anfangen (z. B. hinter einer mit Tempo 3), dann ist local erst negativ.
      // Die Grenzen liegen einen Hauch früher, damit Rundungsfehler keinen Schlag verschlucken oder verdoppeln.
      const start = cut.from + local * speed, from = Math.max(start, cut.from) - 1e-5, to = Math.min(start + speed, cut.to) - 1e-5;
      if (to <= from) return;
      const until = cut.to < b.steps ? (cut.to - start) / speed : Infinity;
      const atOf = (s) => Math.max(0, Math.round(((s - start) / speed) * 1e4) / 1e4);
      const noteAt = (n, gone) => {
        const note = { sound: n.sound, p: n.p, len: (n.len - gone) / speed, vol: n.vol * vol, at: atOf(n.s + gone), tune: n.tune, fx: paceFx(skipFx(n.fx, gone), speed), until, owner };
        const key = `${note.sound}|${note.p}|${note.len}|${note.vol}|${note.at}|${tuneKey(note.tune)}|${fxKey(note.fx)}`;
        if (note.vol > 0 && !(notes.get(key)?.until >= until)) notes.set(key, note);
      };
      for (let i = Math.max(0, Math.floor(from)); i < to && i < b.steps; i++) {
        for (const h of b.hitsAt[i] || []) {
          if (h.s >= from && h.s < to) hitAt(h.id, atOf(h.s), h.v * vol, h.tune, paceFx(h.fx, speed), until);
        }
        for (const n of b.notesAt[i] || []) {
          if (n.s >= from && n.s < to) noteAt(n, 0);
        }
      }
      // Fehlt der Anfang, klingt am Schnitt weiter, was davor angefangen hat: lange Töne und Aufnahmen.
      if (!cut.from || start > cut.from + 1e-5) return;
      for (const h of b.hits) {
        if (h.s >= from) break;
        const gone = cut.from - h.s;
        hitAt(h.id, atOf(cut.from), h.v * vol, h.tune, paceFx(skipFx(h.fx, gone), speed), until, gone / speed);
      }
      for (const n of b.resolvedNotes) if (n.s < from && n.s + n.len > cut.from + 1e-5) noteAt(n, cut.from - n.s);
    };
    if (this.mode === 'baustein') {
      const b = bausteine[this.bausteinId];
      if (b) add(b, step % b.steps, 1, 1);
      // Jeder in seiner eigenen Länge, alle vom selben Anfang aus gezählt. So bleiben sie im Takt.
      for (owner of this.along(this.bausteinId)) add(bausteine[owner], step % bausteine[owner].steps, 1, 1);
    } else if (this.mode === 'clips') {
      const { items, len } = this.clipLoop;
      owner = CLIPS;
      // Die Schleife kann auch mitten in einem Step enden (z. B. bei Tempo 3), dann fängt in ihm schon die nächste Runde an.
      for (let at = step % len; at > -1; at -= len) {
        for (const c of items) if (bausteine[c.baustein]) add(bausteine[c.baustein], at - c.at, speedOf(c), volumeOf(c), cutOf(this.song, c));
      }
    } else {
      const muted = new Set(this.song.tracks.filter((t) => t.muted).map((t) => t.id));
      for (const clip of clips) {
        if (muted.has(clip.track)) continue;
        owner = trackOwner(clip.track);
        add(bausteine[clip.baustein], step - clip.start * STEPS_PER_BEAT, speedOf(clip), volumeOf(clip), cutOf(this.song, clip));
      }
      owner = null;
      // Sound-Ebene: einzelne Schläge direkt im Song.
      for (const inst of INSTRUMENTS) if (this.song.free[inst.id][step]) hitAt(inst.id, 0, 1);
    }
    const sec = this.secPerStep;
    const inBeat = (this.mode === 'clips' ? step % this.clipLoop.len : step) % STEPS_PER_BEAT;
    this.sound.beat = { at: time - inBeat * sec, sec: sec * STEPS_PER_BEAT };
    for (const h of hits.values()) {
      this.sound.owner = h.owner;
      this.sound.play(h.id, time + h.at * sec, h.v, h.tune, paceFx(h.fx, 1 / sec), time + h.until * sec, h.skip * sec);
    }
    for (const n of notes.values()) {
      this.sound.owner = n.owner;
      this.sound.playNote(n.sound, n.p, n.len * sec, time + n.at * sec, n.vol, n.tune, paceFx(n.fx, 1 / sec), time + n.until * sec);
    }
    this.sound.owner = null;
    this.sound.beat = null;
  }

  // Aktueller Schritt (mit Bruchteil), so wie er gerade zu hören ist.
  currentStep() {
    if (!this.mode || !this.queue.length) return null;
    const now = this.sound.ctx.currentTime;
    let e = this.queue[0];
    for (const q of this.queue) if (q.time <= now) e = q;
    if (e.time > now) return e.step;
    return e.step + Math.min(1, (now - e.time) / this.secPerStep);
  }
}
