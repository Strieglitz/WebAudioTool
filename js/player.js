// Abspielen: plant die Schläge ein kleines Stück im Voraus, damit das Timing exakt bleibt.
// Zwei Arten: den ganzen Song ab einer Stelle, oder einen einzelnen Baustein in Schleife.

import { INSTRUMENTS } from './instruments.js';
import { STEPS_PER_BEAT } from './data.js';

const LOOKAHEAD = 0.12; // Sekunden im Voraus planen
const TICK_MS = 25;

export class Player {
  constructor(sound, song) {
    this.sound = sound;
    this.song = song;
    this.mode = null;       // null | 'song' | 'baustein'
    this.bausteinId = null;
    this.queue = [];        // geplante Schritte { step, time }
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

  stop() {
    if (!this.mode) return;
    clearInterval(this._timer);
    this.mode = null;
    this.queue = [];
    this.onStop();
  }

  _start(mode, step) {
    this.stop();
    const ctx = this.sound.ensure();
    this.mode = mode;
    this.step = step;
    this.nextTime = ctx.currentTime + 0.05;
    this.endTime = Infinity;
    this._tick();
    this._timer = setInterval(() => this._tick(), TICK_MS);
  }

  _tick() {
    const ctx = this.sound.ctx;
    if (ctx.currentTime >= this.endTime) { this.stop(); return; }
    while (this.nextTime < ctx.currentTime + LOOKAHEAD && this.endTime === Infinity) {
      if (this.mode === 'song' && this.step >= this.song.songBars * this.song.BEATS_PER_BAR * STEPS_PER_BEAT) {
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
    const { bausteine, clips } = this.song;
    const hits = new Map(); // jeder Klang höchstens einmal pro Schritt (der lauteste zählt), auch wenn er mehrfach vorkommt
    const hitAt = (id, v) => { if (v > (hits.get(id) || 0)) hits.set(id, v); };
    const notes = new Map(); // Bass/Synth-Töne, die hier anfangen (doppelte nur einmal)
    const add = (b, local) => {
      for (const inst of INSTRUMENTS) { const v = b.resolved[inst.id][local]; if (v) hitAt(inst.id, v); }
      for (const n of b.notesAt[local] || []) notes.set(`${n.sound}|${n.p}|${n.len}|${n.vol}`, n);
    };
    if (this.mode === 'baustein') {
      const b = bausteine[this.bausteinId];
      if (b) add(b, step % b.steps);
    } else {
      for (const clip of clips) {
        const b = bausteine[clip.baustein];
        const local = step - clip.start * STEPS_PER_BEAT;
        if (local >= 0 && local < b.steps) add(b, local);
      }
      // Sound-Ebene: einzelne Schläge direkt im Song.
      for (const inst of INSTRUMENTS) if (this.song.free[inst.id][step]) hitAt(inst.id, 1);
    }
    for (const [id, v] of hits) this.sound.play(id, time, v);
    for (const n of notes.values()) this.sound.playNote(n.sound, n.p, n.len * this.secPerStep, time, n.vol);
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
