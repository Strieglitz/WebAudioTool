// Abspielen: plant die Schläge ein kleines Stück im Voraus, damit das Timing exakt bleibt.
// Vier Arten: den ganzen Song ab einer Stelle (auch einen Abschnitt davon im Loop oder einen Teil zum Aufnehmen), einen einzelnen Baustein in Schleife, ausgewählte Clips in Schleife,
// oder eine freie Schleife (Baukasten).

import { INSTRUMENTS, isFileNote } from './instruments.js';
import { STEPS_PER_BAR, STEPS_PER_BEAT, ownPrint, printFits, printOf } from './data.js';
import { cutOf, placeSteps, speedOf, volumeOf } from './placement.js';
import { tuneKey } from './tune.js';
import { combineFx, fxKey, paceFx, skipFx } from './live-fx.js';
import { trackFxAt } from './track-fx.js';
import { barClip, hasPrinted, slotOf } from './layer-fx.js';

const LOOKAHEAD = 0.12; // Sekunden im Voraus planen
const TICK_MS = 25;
const CLIPS = Symbol('clips'); // daran erkennt sound.silence() die Klänge der Clip-Schleife
const BAR = { steps: STEPS_PER_BAR, volume: 1, hits: [], hitsAt: [], resolvedNotes: [], notesAt: [] }; // ein Takt der Sound-Ebene, zu hören ist nur sein fertiger Klang
const BAUSTEIN = Symbol('baustein'); // und daran die vom Baustein, den man gerade anhört

// Daran erkennt sound.silence() die Klänge einer Ebene, wenn man sie mitten im Song stummschaltet.
export const trackOwner = (id) => `ebene:${id}`;

// Über einem fertigen Baustein kann Pumpen den Kick nicht mehr auslassen. Dann lieber gar nicht, sonst wäre er weg.
const withoutPump = (fx) => (fx ? { ...fx, pump: 0, ...(fx.curves && { curves: fx.curves.filter((c) => c.key !== 'pump') }) } : fx);

export class Player {
  constructor(sound, song) {
    this.sound = sound;
    this.song = song;
    this.mode = null;       // null | 'song' | 'baustein' | 'clips' | 'loop'
    this.bausteinId = null;
    this.once = false;      // der Baustein wird nur einmal vorgespielt
    this.solo = null;       // id der Ebene, wenn nur sie allein läuft (mode ist dann 'song')
    this.part = null;       // Teil vom Song, der gerade zum Aufnehmen läuft (siehe playPart)
    this.queue = [];        // geplante Schritte { step, time }
    this.running = new Map(); // fertig ausgerechnete Bausteine, die gerade klingen (siehe _playPrints)
    this.repeat = () => null; // Abschnitt, der beim Abspielen vom Song immer wieder läuft: { from, to } in Takten, null = keiner
    this.bausteinLoop = () => null; // Takte, die beim Anhören von diesem Baustein immer wieder laufen: { from, to } in seinen Steps, null = ganz
    this.along = () => [];  // Bausteine, die beim Anhören von diesem mitlaufen (siehe along.js)
    this.onStart = () => {};
    this.onStop = () => {};
  }

  get playing() { return this.mode !== null; }
  get secPerStep() { return 60 / this.song.tempo / STEPS_PER_BEAT; }

  playSong(fromBeat = 0) {
    this._start('song', this._into(this._range(null), Math.round(fromBeat * STEPS_PER_BEAT)));
  }

  // Nur diesen Teil { from, to } in Takten, erst nach `lead` Sekunden. once: einmal, sonst immer wieder.
  // each(step, time) kommt für jeden Step dazu. Gibt zurück, zu welcher Zeit der Teil anfängt.
  playPart({ from, to }, { lead = 0, once = false, each = null } = {}) {
    const steps = this.song.BEATS_PER_BAR * STEPS_PER_BEAT, part = { from: from * steps, to: to * steps, once, each };
    this._start('song', part.from, null, { part, lead });
    return this.startTime;
  }

  // Der Abschnitt im Loop in Steps, { from, to } oder null. Läuft nur eine Ebene (solo) und liegt darin nichts von ihr, wäre es still: dann gilt er nicht.
  _range(solo = this.solo) {
    if (this.part) return this.part;
    const s = this.repeat();
    if (!s) return null;
    const steps = this.song.BEATS_PER_BAR * STEPS_PER_BEAT, range = { from: s.from * steps, to: s.to * steps };
    return !solo || this.song.clips.some((c) => c.track === solo && this._within(c, range)) ? range : null;
  }

  // Dasselbe für die geloopten Takte im Baustein. Gezählt ab dem Start der Schleife, denn mitgehörte längere Bausteine sind vielleicht schon weiter.
  // Die Runde bleibt so lange dieselbe. So hört man auch von ihnen immer dieselben Takte.
  _barRange() {
    const loop = this.bausteinLoop(this.bausteinId), steps = this.song.bausteine[this.bausteinId]?.steps;
    return loop && steps ? { from: this.round * steps + loop.from, to: this.round * steps + loop.to } : null;
  }

  _loopRange() { return this.mode === 'song' ? this._range() : this.mode === 'baustein' ? this._barRange() : null; }

  _into(range, step) { return range && (step < range.from || step >= range.to) ? range.from : step; }

  // Was von einem Clip gespielt wird: { clip, cut }. Im Loop nur das, was im Abschnitt liegt, null = nichts.
  // Ragt er über den Rand, ist er dort gekürzt. So klingt nichts vom nächsten Abschnitt in die neue Runde hinein.
  _within(clip, range) {
    const { from, to } = cutOf(this.song, clip);
    if (!range) return { clip, cut: { from, to } };
    const start = clip.start * STEPS_PER_BEAT, end = this._endOf(clip), speed = speedOf(clip);
    if (end <= range.from + 1e-5 || start >= range.to - 1e-5) return null;
    const early = Math.max(0, range.from - start), late = Math.max(0, end - range.to);
    return { clip: early ? { ...clip, start: range.from / STEPS_PER_BEAT } : clip, cut: { from: from + early * speed, to: to - late * speed } };
  }

  // Nur diese Ebene, einmal bis zu ihrem letzten Baustein, auch wenn sie stumm ist. Pausen am Anfang fallen weg:
  // Es geht mit dem ersten Baustein ab fromBeat los. Kommt danach nichts mehr, fängt die Ebene von vorn an.
  playTrack(id, fromBeat = 0) {
    const clips = this.song.clips.filter((c) => c.track === id);
    if (!clips.length) { this.stop(); return; }
    // Was vom ganzen Song noch lange klingt, soll nicht in die Ebene hineinklingen.
    if (this.mode === 'song') for (const t of this.song.tracks) this.sound.silence(trackOwner(t.id));
    const from = fromBeat * STEPS_PER_BEAT, range = this._range(id);
    if (range) { this._start('song', this._into(range, Math.round(from)), id); return; }
    const starts = (list) => Math.min(...list.map((c) => c.start * STEPS_PER_BEAT));
    const rest = clips.filter((c) => this._endOf(c) > from + 1e-5);
    this._start('song', Math.floor((rest.length ? Math.max(from, starts(rest)) : starts(clips)) + 1e-5), id);
  }

  _endOf(clip) { return clip.start * STEPS_PER_BEAT + placeSteps(this.song, clip); }

  // Bei diesem Step ist Schluss: am Ende des Songs oder hinter dem letzten Baustein der einzelnen Ebene.
  get lastStep() {
    const { songBars, roomBars, BEATS_PER_BAR } = this.song;
    const all = songBars * BEATS_PER_BAR * STEPS_PER_BEAT;
    // Wer hinter dem Song im freien Platz startet, hört bis zum Ende der Zeitleiste.
    if (!this.solo) return this.firstStep < all ? all : roomBars * BEATS_PER_BAR * STEPS_PER_BEAT;
    return Math.min(all, Math.max(0, ...this.song.clips.filter((c) => c.track === this.solo).map((c) => this._endOf(c))) - 1e-5);
  }

  // from: ab diesem Step. Am Ende geht es immer ganz von vorn weiter, mit once ist dann Schluss, und er klingt aus.
  playBaustein(id, from = 0, once = false) {
    this.stop();
    this.bausteinId = id;
    this.once = once;
    this._start('baustein', from);
  }

  // Der laufende Baustein springt zu diesem Step. Was noch klingt, hört auf, sonst läge es doppelt übereinander.
  // Die Runde bleibt dieselbe, damit mitgehörte längere Bausteine nicht an ihren Anfang zurückfallen.
  jumpBaustein(to) {
    if (this.mode !== 'baustein') return;
    const { steps } = this.song.bausteine[this.bausteinId];
    const round = this.looped ? this.round : Math.floor((this.currentStep() ?? 0) / steps);
    for (const owner of [BAUSTEIN, ...this.along(this.bausteinId)]) this.sound.silence(owner);
    this._start('baustein', round * steps + to);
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

  // ended: von selbst zu Ende, dann darf der letzte Ton ausklingen.
  stop(ended = false) {
    if (!this.mode) return;
    clearInterval(this._timer);
    // Bei langsamem Tempo können Töne sehr lang sein. Sie sollen nicht in die nächste Runde hineinklingen.
    if (this.mode === 'clips') this.sound.silence(CLIPS);
    if (this.solo && !ended) this.sound.silence(trackOwner(this.solo));
    // Ein Baustein mit Effekt-Kette ist ein einziger langer Klang. Ohne ihn anzuhalten, liefe er bis zu seinem Ende weiter.
    if (!ended) for (const x of this.running.values()) if (x.end > this.step - LOOKAHEAD / this.secPerStep) this.sound.silence(x.tag);
    this.running = new Map();
    this.solo = null;
    this.part = null;
    this.mode = null;
    this.queue = [];
    this.onStop();
  }

  _start(mode, step, solo = null, { part = null, lead = 0 } = {}) {
    this.stop();
    const ctx = this.sound.ensure();
    this.mode = mode;
    this.solo = solo;
    this.part = part;
    if (mode === 'baustein') {
      this.round = this._roundOf(step);
      step = this._into(this._barRange(), step);
    }
    this.looped = null; // die geloopten Takte vom letzten Mal, siehe _tick
    this.step = step;
    this.firstStep = step;
    // Töne ohne Anfang werden vorher ausgerechnet, damit sie pünktlich da sind.
    this._prepare();
    this.nextTime = this.startTime = ctx.currentTime + 0.05 + lead;
    this.endTime = Infinity;
    this._tick();
    this._timer = setInterval(() => this._tick(), TICK_MS);
    this.onStart();
  }

  _roundOf(step) { return Math.floor(step / (this.song.bausteine[this.bausteinId]?.steps || 1)); }

  _prepare(range = this._loopRange()) {
    this.prepared = range && `${range.from}-${range.to}`;
    const { bausteine, clips } = this.song;
    const prepare = (n, gone, speed) => {
      const { len, fit, skip } = this._restOf(n, gone, speed);
      if (skip) this.sound.prepareNote(n.sound, n.p, len * this.secPerStep, n.tune, fit, skip);
    };
    for (const b of Object.values(bausteine ?? {})) for (const n of b.resolvedNotes) prepare(n, 0, 1);
    if (this.mode === 'baustein') {
      for (const id of [this.bausteinId, ...this.along(this.bausteinId)]) {
        const b = bausteine[id];
        for (const step of new Set([this.firstStep, range?.from ?? 0])) {
          const from = b ? step % b.steps : 0;
          if (from) for (const n of b.resolvedNotes) if (n.s < from && n.s + n.len > from) prepare(n, from - n.s, 1);
        }
      }
    }
    for (const c of clips ?? []) {
      const played = this._within(c, this.mode === 'song' ? range : null);
      if (!played) continue;
      const { clip, cut: { from } } = played;
      if (from) for (const n of bausteine[clip.baustein].resolvedNotes) if (n.s < from && n.s + n.len > from) prepare(n, from - n.s, speedOf(clip));
    }
  }

  // Was von einem Ton übrig ist, wenn die ersten `gone` Steps fehlen. Er klingt dort weiter und schlägt nicht neu an.
  _restOf(n, gone, speed) {
    const skip = (n.skip || 0) + (n.fit ? (n.fit * gone) / n.len : (gone / speed) * this.secPerStep);
    if (n.ring === 2) return { len: Infinity, fit: undefined, skip: skip || undefined }; // klingt immer ganz aus
    return { len: (n.len - gone) / speed, fit: n.fit && n.fit * (1 - gone / n.len), skip: skip || undefined };
  }

  _tick() {
    const ctx = this.sound.ctx;
    if (ctx.currentTime >= this.endTime) { this.stop(true); return; }
    while (this.nextTime < ctx.currentTime + LOOKAHEAD && this.endTime === Infinity) {
      const range = this._loopRange();
      if (this.mode === 'baustein') {
        // Loop mittendrin ausgeschaltet: Lange Töne hören noch am Ende der Takte auf und klingen von dort aus weiter.
        if (!range && this.looped) { this.firstStep = this.looped.to; this._prepare(null); }
        this.looped = range;
        if (!range) this.round = this._roundOf(this.step);
        // Ab der zweiten Runde gilt als Anfang der erste geloopte Takt und nicht mehr die Stelle, an der es losging.
        else if (this._into(range, this.step) !== this.step) this.firstStep = range.from;
      }
      if ((range?.once || (range && this.mode === 'baustein' && this.once)) && this.step >= range.to) {
        this.endTime = this.nextTime; // Teil zu Ende
        break;
      } else if (range) {
        // Abschnitt zu Ende: nahtlos wieder von vorn. Wurde er gerade erst gewählt oder verschoben, geht es ab hier in ihm weiter.
        this.step = this._into(range, this.step);
        if (this.prepared !== `${range.from}-${range.to}`) this._prepare(range);
      } else if (this.mode === 'baustein' && this.once && this.step >= (this.song.bausteine[this.bausteinId]?.steps || 0)) {
        this.endTime = this.nextTime; // eine Runde vorgespielt
        break;
      } else if (this.mode === 'song' && this.step >= this.lastStep) {
        this.endTime = this.nextTime; // Song zu Ende
        break;
      }
      this.sound.line = 'song';
      this._schedule(this.step, this.nextTime);
      this.sound.line = 'own';
      this.part?.each?.(this.step, this.nextTime);
      this.queue.push({ step: this.step, time: this.nextTime });
      this.nextTime += this.secPerStep;
      this.step++;
    }
    while (this.queue.length > 2 && this.queue[1].time <= ctx.currentTime) this.queue.shift();
  }

  // Fertiger Klang mit den Effekten der Ebene und vom ganzen Track, die nicht live gehen (siehe layer-fx.js). undefined, wenn es keinen gibt.
  _layerPrint(b, clip, from) {
    const { song } = this;
    if (!song.layered?.size || !(hasPrinted(song.songFx) || hasPrinted(song.tracks.find((t) => t.id === clip.track)))) return undefined;
    const print = song.layered.get(slotOf(clip, from));
    return printFits(print, b, speedOf(clip), this.secPerStep) ? print : undefined;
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
    // size: eigene Länge { len, fit } in Steps. Dort wird abgeschnitten. Mit fit läuft der Klang so schnell, dass bis dahin dieser Anteil von ihm vorbei ist (1 = alles).
    // Mit skip fehlt dieser Anteil am Anfang.
    const hitAt = (id, at, v, tune, fx, until = Infinity, skip = 0, size = null) => {
      if (size && size.fit !== 1) until = Math.min(until, at + size.len - skip);
      const fit = size?.fit ? size.len / size.fit : 0;
      const key = `${id}|${at}|${tuneKey(tune)}|${fxKey(fx)}|${skip}|${size?.len ?? ''}|${fit}|${size?.skip ?? ''}`;
      const old = hits.get(key);
      if (v > (old?.v || 0) || (v === old?.v && until > old.until)) hits.set(key, { id, at, v, tune, fx, until, skip, fit, head: size?.skip || 0, owner });
    };
    const notes = new Map(); // Bass/Synth-Töne, die hier anfangen (doppelte nur einmal)
    const prints = new Map(); // fertig ausgerechnete Bausteine, die jetzt klingen sollen, auch wenn sie schon früher angefangen haben
    const { secPerStep } = this;
    // Alles spielen, was von diesem Baustein in den aktuellen Step fällt. local = Steps seit seinem Start.
    // cut: der gespielte Ausschnitt { from, to }, in Steps des Bausteins. clip: liegt er auf einer Ebene, kommen deren Effekte und die vom ganzen Track dazu.
    const add = (b, local, speed, vol, cut = { from: 0, to: b.steps }, clip = null) => {
      // Eine Stelle kann auch mitten in einem Step anfangen (z. B. hinter einer mit Tempo 3), dann ist local erst negativ.
      // Die Grenzen liegen einen Hauch früher, damit Rundungsfehler keinen Schlag verschlucken oder verdoppeln.
      const start = cut.from + local * speed, from = Math.max(start, cut.from) - 1e-5, to = Math.min(start + speed, cut.to) - 1e-5;
      if (to <= from) return;
      const until = cut.to < b.steps ? (cut.to - start) / speed : Infinity;
      const atOf = (s) => Math.max(0, Math.round(((s - start) / speed) * 1e4) / 1e4);
      // Die Kurven der Ebene und die vom ganzen Track zählen ab dem Anfang vom Song. at: Stelle in diesem Step.
      const track = clip && this.song.tracks.find((t) => t.id === clip.track);
      // Gerundet, damit derselbe Klang auf zwei Ebenen trotz Rechenfehlern dieselben Effekte hat und nur einmal zählt.
      const onTrack = (fx, at) => {
        if (!clip) return fx;
        const s = Math.round((clip.start * STEPS_PER_BEAT + local + at) * 1e3) / 1e3;
        return combineFx(combineFx(fx, trackFxAt(track, s)), trackFxAt(this.song.songFx, s));
      };
      const noteAt = (n, gone) => {
        const note = { sound: n.sound, p: n.p, ...this._restOf(n, gone, speed), vol: n.vol * vol, at: atOf(n.s + gone), tune: n.tune, fx: onTrack(paceFx(skipFx(n.fx, gone), speed), atOf(n.s + gone)), until, owner };
        // Klang-Dateien zählen wie Schläge nur einmal, die lauteste gewinnt.
        const file = isFileNote(n.sound), key = `${note.sound}|${note.p}|${note.len}|${note.fit}|${note.skip}|${file ? '' : note.vol}|${note.at}|${tuneKey(note.tune)}|${fxKey(note.fx)}`;
        const old = notes.get(key);
        if (note.vol > 0 && !(old && (old.vol > note.vol || (old.vol === note.vol && old.until >= until)))) notes.set(key, note);
      };
      const sizeOf = (h) => h.size && { ...h.size, len: h.size.len / speed };
      // Bausteine mit Effekt-Kette, deren Klang fertig ist. Ihre Schläge und Töne sind darin schon zu hören.
      const done = new Set(), layer = clip && this._layerPrint(b, clip, cut.from);
      const isDone = (x) => !!layer || done.has(x.print);
      for (const p of layer ? [ownPrint(b, clip.baustein)] : b.prints || []) {
        const print = layer || printOf(p.b, p.speed * speed, secPerStep);
        if (!print) continue;
        done.add(p);
        const end = Math.min(p.s + p.len, cut.to);
        if (p.s >= to || from >= end - 2e-5 || !(p.v * vol > 0)) continue;
        // Alles ab seinem eigenen Anfang gezählt, damit es in jedem Step dasselbe ergibt. gone: so viel von ihm ist schon vorbei.
        const at = (p.s - start) / speed, gone = Math.max(0, Math.max(start, cut.from) - p.s) / speed;
        const round = (v) => Math.round(v * 1e3) / 1e3, fx = onTrack(paceFx(p.fx, speed), at);
        const x = { print, v: p.v * vol, fx: print.drums ? withoutPump(fx) : fx, owner, begin: round(step + at), end: round(step + (end - start) / speed), gone, at: Math.max(0, at, (cut.from - start) / speed),
          until: p.s + p.len > b.steps + 1e-5 ? Math.min(until, (b.steps - start) / speed) : until };
        const key = `${print.key}|${x.begin}|${fxKey(x.fx)}`;
        if (!(prints.get(key)?.v >= x.v)) prints.set(key, x);
      }
      for (let i = Math.max(0, Math.floor(from)); i < to && i < b.steps; i++) {
        for (const h of b.hitsAt[i] || []) {
          if (h.s >= from && h.s < to && !isDone(h)) hitAt(h.id, atOf(h.s), h.v * vol, h.tune, onTrack(paceFx(h.fx, speed), atOf(h.s)), until, 0, sizeOf(h));
        }
        for (const n of b.notesAt[i] || []) {
          if (n.s >= from && n.s < to && !isDone(n)) noteAt(n, 0);
        }
      }
      // Fehlt der Anfang, klingt am Schnitt weiter, was davor angefangen hat: lange Töne und Aufnahmen.
      if (!cut.from || start > cut.from + 1e-5) return;
      for (const h of b.hits) {
        if (h.s >= from) break;
        const gone = cut.from - h.s;
        if (isDone(h)) continue;
        if (h.size?.len <= gone + 1e-5) continue;
        hitAt(h.id, atOf(cut.from), h.v * vol, h.tune, onTrack(paceFx(skipFx(h.fx, gone), speed), atOf(cut.from)), until, gone / speed, sizeOf(h));
      }
      for (const n of b.resolvedNotes) if (n.s < from && (n.ring === 2 || n.s + n.len > cut.from + 1e-5) && !isDone(n)) noteAt(n, cut.from - n.s);
    };
    if (this.mode === 'baustein') {
      const range = this._barRange();
      // Geht es mittendrin los, fehlt der Anfang: Lange Töne und Aufnahmen von davor klingen dort weiter.
      const play = (b) => {
        const at = step % b.steps, start = step - at;
        const from = step === this.firstStep ? at : range ? Math.max(0, range.from - start) : 0;
        add(b, at - from, 1, 1, { from, to: range ? Math.min(b.steps, range.to - start) : b.steps });
      };
      owner = BAUSTEIN;
      if (bausteine[this.bausteinId]) play(bausteine[this.bausteinId]);
      // Jeder in seiner eigenen Länge, alle vom selben Anfang aus gezählt. So bleiben sie im Takt.
      for (owner of this.along(this.bausteinId)) play(bausteine[owner]);
    } else if (this.mode === 'clips') {
      const { items, len } = this.clipLoop;
      owner = CLIPS;
      // Die Schleife kann auch mitten in einem Step enden (z. B. bei Tempo 3), dann fängt in ihm schon die nächste Runde an.
      for (let at = step % len; at > -1; at -= len) {
        for (const c of items) if (bausteine[c.baustein]) add(bausteine[c.baustein], at - c.at, speedOf(c), volumeOf(c), cutOf(this.song, c), c);
      }
    } else {
      const range = this._range(), muted = new Set(this.song.tracks.filter((t) => t.muted).map((t) => t.id));
      for (const c of clips) {
        const played = this._within(c, range);
        if (!played) continue;
        const { clip, cut } = played;
        if (this.solo ? clip.track !== this.solo : muted.has(clip.track)) continue;
        owner = trackOwner(clip.track);
        add(bausteine[clip.baustein], step - clip.start * STEPS_PER_BEAT, speedOf(clip), volumeOf(clip), cut, clip);
      }
      owner = null;
      // Sound-Ebene: einzelne Schläge direkt im Song. Der Beispiel-Track in der Referenz kennt die eigenen Sounds des offenen Songs nicht.
      const at = step % STEPS_PER_BAR, bar = barClip((step - at) / STEPS_PER_BAR);
      if (!this.solo && this._layerPrint(BAR, bar, 0)) add(BAR, at, 1, 1, undefined, bar);
      else if (!this.solo) for (const inst of INSTRUMENTS) if (this.song.free[inst.id]?.[step]) hitAt(inst.id, 0, 1, undefined, trackFxAt(this.song.songFx, step));
    }
    const sec = this.secPerStep;
    const inBeat = (this.mode === 'clips' ? step % this.clipLoop.len : step) % STEPS_PER_BEAT;
    this.sound.beat = { at: time - inBeat * sec, sec: sec * STEPS_PER_BEAT };
    for (const h of hits.values()) {
      this.sound.owner = h.owner;
      this.sound.play(h.id, time + h.at * sec, h.v, h.tune, paceFx(h.fx, 1 / sec), time + h.until * sec, h.skip * sec, h.fit * sec, h.head);
    }
    for (const n of notes.values()) {
      this.sound.owner = n.owner;
      this.sound.playNote(n.sound, n.p, n.len * sec, time + n.at * sec, n.vol, n.tune, paceFx(n.fx, 1 / sec), time + n.until * sec, n.fit, n.skip);
    }
    this._playPrints(prints, step, time);
    this.sound.owner = null;
    this.sound.beat = null;
  }

  // Fertig ausgerechnete Bausteine sind ein langer Klang. Deshalb wird in jedem Step verglichen, was klingen soll und was schon klingt:
  // Neues fängt an, auch mittendrin (Start mitten im Song, Ebene wieder laut). Was geändert, verschoben oder gelöscht wurde, hört auf
  // und geht an derselben Stelle mit dem neuen Klang weiter.
  _playPrints(prints, step, time) {
    const sec = this.secPerStep, before = this.running, next = this.lastPlanned + 1;
    this.lastPlanned = step;
    if (!prints.size && !before.size) return;
    this.running = new Map();
    for (const [key, x] of prints) {
      const old = before.get(key), sound = [x.v, x.owner, Math.round((step + x.until) * 100), x.end].map(String).join('|');
      if (old && old.sound === sound && step === next) { this.running.set(key, old); before.delete(key); continue; }
      const tag = Symbol('baustein');
      this.sound.owner = x.owner;
      this.sound.playPrint(x.print, time + x.at * sec, x.v, paceFx(skipFx(x.fx, x.gone), 1 / sec), time + x.until * sec, x.gone * sec, tag);
      this.running.set(key, { sound, tag, end: x.end });
    }
    // Was ohnehin zu Ende ist, darf ausklingen.
    for (const x of before.values()) if (x.end > next + 1e-3) this.sound.silence(x.tag, time);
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
