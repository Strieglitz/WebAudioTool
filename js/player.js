// Abspielen: plant die Schläge ein kleines Stück im Voraus, damit das Timing exakt bleibt.
// Drei Arten: den ganzen Song ab einer Stelle, einen einzelnen Baustein in Schleife, oder eine freie Schleife (Baukasten).

import { INSTRUMENTS } from './instruments.js';
import { STEPS_PER_BEAT } from './data.js';
import { speedOf, volumeOf } from './placement.js';
import { tuneKey } from './tune.js';
import { fxKey } from './live-fx.js';
import { NOTE_SEC, ringSec, stretchOf } from './sounds.js';

const LOOKAHEAD = 0.12; // Sekunden im Voraus planen
const TICK_MS = 25;

export class Player {
  constructor(sound, song) {
    this.sound = sound;
    this.song = song;
    this.mode = null;       // null | 'song' | 'baustein' | 'loop'
    this.bausteinId = null;
    this.queue = [];        // geplante Schritte { step, time }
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

  // play(step, time) wird für jeden Step aufgerufen und spielt selbst.
  playLoop(play) {
    this.loop = play;
    this._start('loop', 0);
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
    this.onStart();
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
    if (this.mode === 'loop') { this.loop(step, time); return; }
    const { hits, notes } = this._at(step);
    const sec = this.secPerStep;
    for (const h of hits) this.sound.play(h.id, time + h.at * sec, h.v, h.tune, h.fx);
    for (const n of notes) {
      const dur = n.ring ? ringSec(n.sound, n.tune, n.len * sec, this._gap(n, step, notes)) : n.len * sec;
      this.sound.playNote(n.sound, n.p, dur, time + n.at * sec, n.vol, n.tune, n.fx);
    }
  }

  // Sekunden bis zum nächsten Ton derselben Klangfarbe, auch über das Ende des Bausteins hinweg. Sucht nur so weit, wie der Ton klingen kann.
  _gap(note, step, here) {
    const sec = this.secPerStep;
    const max = (NOTE_SEC * stretchOf(note.sound, note.tune)) / sec + note.at;
    for (let k = 0; k < max; k++) {
      const next = (k ? this._at(step + k).notes : here).filter((n) => n.sound === note.sound && k + n.at > note.at).map((n) => k + n.at);
      if (next.length) return (Math.min(...next) - note.at) * sec;
    }
    return Infinity;
  }

  // Alle Schläge und Töne, die in diesem Step anfangen.
  _at(step) {
    const { bausteine, clips } = this.song;
    // Jeder Klang höchstens einmal pro Zeitpunkt (der lauteste zählt), auch wenn er mehrfach vorkommt.
    // at = Position innerhalb dieses Steps (0 bis 1); durch das Tempo einer Stelle auch zwischen den Steps.
    const hits = new Map();
    // Derselbe Klang mit anderen Klang-Reglern oder Effekten zählt als eigener.
    const hitAt = (id, at, v, tune, fx) => {
      const key = `${id}|${at}|${tuneKey(tune)}|${fxKey(fx)}`;
      if (v > (hits.get(key)?.v || 0)) hits.set(key, { id, at, v, tune, fx });
    };
    const notes = new Map(); // Bass/Synth-Töne, die hier anfangen (doppelte nur einmal)
    // Alles spielen, was von diesem Baustein in den aktuellen Step fällt. local = Steps seit seinem Start.
    const add = (b, local, speed, vol) => {
      const from = local * speed, to = from + speed;
      if (from < 0) return;
      for (let i = Math.floor(from); i < to && i < b.steps; i++) {
        for (const h of b.hitsAt[i] || []) {
          if (h.s >= from && h.s < to) hitAt(h.id, (h.s - from) / speed, h.v * vol, h.tune, h.fx);
        }
        for (const n of b.notesAt[i] || []) {
          if (n.s < from || n.s >= to) continue;
          const note = { sound: n.sound, p: n.p, len: n.len / speed, vol: n.vol * vol, at: (n.s - from) / speed, tune: n.tune, fx: n.fx, ring: n.ring };
          if (note.vol > 0) notes.set(`${note.sound}|${note.p}|${note.len}|${note.vol}|${note.at}|${tuneKey(note.tune)}|${fxKey(note.fx)}|${note.ring}`, note);
        }
      }
    };
    if (this.mode === 'baustein') {
      const b = bausteine[this.bausteinId];
      if (b) add(b, step % b.steps, 1, 1);
    } else {
      for (const clip of clips) add(bausteine[clip.baustein], step - clip.start * STEPS_PER_BEAT, speedOf(clip), volumeOf(clip));
      // Sound-Ebene: einzelne Schläge direkt im Song.
      for (const inst of INSTRUMENTS) if (this.song.free[inst.id][step]) hitAt(inst.id, 0, 1);
    }
    return { hits: [...hits.values()], notes: [...notes.values()] };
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
