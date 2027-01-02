// Zeitleiste: zeichnet Spuren, Takt-Lineal, Abschnitte und Clips auf ein Canvas.
// Zoom mit Strg + Mausrad, Verschieben mit Shift + Mausrad, seitlichem Scrollen oder der Übersicht unten.
// Das Mausrad allein scrollt die Seite, damit man überall zuverlässig hoch und runter kommt.
// Clips lassen sich auswählen (Klick, Kästchen ziehen, Doppelklick = alle vom selben Baustein),
// ziehen (verschieben, auch mehrere auf einmal) und per Rechtsklick oder Entf entfernen.
// Unter jeder Ebene lässt sich eine Spur für ihre Effekte aufklappen, dort malt man Kurven (siehe track-fx.js).
// Dieselbe Spur gibt es über allen Ebenen für den ganzen Track.
// Oben: im Lineal mit gedrückter Maus durch den Song wandern, darüber Abschnitte aufziehen und benennen.

import { BEATS_PER_BAR, STEPS_PER_BEAT, snapOf, dragStart, isSolo, soundCounts } from './data.js';
import { INSTRUMENTS, SYNTHS } from './instruments.js';
import { drawSteps } from './preview.js';
import { planOf, planSounds } from './scaffold.js';
import { addSectionAt, clipsIn, gapAt, insertSection, moveEdge, moveSection, moveWithClips, sectionAt, sectionColor } from './sections.js';
import { closePointMenu, pointMenu } from './curve-menu.js';
import { levelOf, marksOf, valueOf } from './fx-curve.js';
import { curveAt, fxValue } from './live-fx.js';
import { LAYER_FX } from './layer-fx.js';
import { LANE_H, laneEffect, laneOpen, lanePoints, movedPoint, paintedCurve, removePoint, setTrackCurve, usedFx } from './track-fx.js';
import { badgesOf, cutOf, edgeOf, placeBeats, pullEdge, pullFill, speedOf, startEdge, startFill, twinOf, volumeOf } from './placement.js';

const RULER_H = 54;       // Höhe von Abschnitten + Lineal, in style.css steht sie bei .head-spacer noch einmal
const START_COLOR = '#7ee0a1'; // Startpunkt fürs Abspielen
const END_COLOR = '#5b6478';   // Ende vom Song
const SECTION_H = 24;    // Streifen ganz oben mit Intro, Aufbau, Drop …
const TIME_H = 16;       // Lineal, obere Zeile: Minuten und Sekunden
const BAR_Y = SECTION_H + TIME_H; // untere Zeile: Takte, kleiner. Hier hängen auch die Fähnchen, damit die Zeit frei bleibt
const FLAG_H = RULER_H - BAR_Y;   // Fähnchen „Start“ und „Ende“
// Abstand der Zeiten im Lineal in Sekunden, und wie fein die Striche dazwischen sind.
const TIME_STEPS = [[0.1, 0.1], [0.2, 0.1], [0.5, 0.1], [1, 0.5], [2, 1], [5, 1], [10, 5], [15, 5], [30, 10], [60, 10], [120, 60], [300, 60], [600, 60]];
const TIME_PX = 64;      // so weit liegen zwei Zeiten mindestens auseinander
const EDGE_PX = 7;       // so breit ist der Rand eines Abschnitts zum Anfassen
const SNAP_PX = 6;       // so nah springt ein gezogener Rand auf ganze Bausteine
const CUT_PX = 60;       // ab dieser Breite kann man auch mitten in einer Reihe den linken Rand anfassen
const SCROLL_PX = 16;    // so nah am Rand läuft die Ansicht beim Ziehen mit
const MIN_PX_PER_BEAT_LIMIT = 0.1;
const MAX_PX_PER_BEAT = 480; // so nah, dass man einzelne Sechzehntel sieht
const MIN_CELL_PX = 7;       // ab dieser Breite pro Schritt kann man in der Sound-Ebene klicken
const SOUND_PAD = 5;
const SOUND_MIN_ROW = 16;     // minimierte Sound-Ebene: eine einzige Zeile für alle Sounds
const SOUND_OPEN_H = 62;      // so hoch ist sie aufgeklappt mindestens, damit links die Knöpfe hineinpassen
export const SOUND_FOOT = 16; // Zeile „3 hidden“ unter den Sounds, wenn welche ausgeblendet sind
export const CLOSED_ROW_H = 28; // eingeklappte Ebene: nur noch Farbe und Name der Bausteine
const EDGE_SCROLL_PX = 40;      // so nah am Fensterrand scrollt die Seite beim Ziehen eines Clips mit
const LANE_PAD = 9;             // Luft oben und unten in der Effekt-Spur
const GRAB_PX = 11;             // so nah greift man einen Punkt der Kurve
export const SONG_ROW_H = 28; // Zeile „Ganzer Track“ zwischen Lineal und Ebenen, darunter klappt ihre Effekt-Spur auf
export const ADD_ROW_H = 30; // Streifen unter der letzten Ebene, links steht dort „+ Ebene“

export class Timeline {
  constructor({ canvas, minimap, song, rowHeight = 76, onViewChange, onHover, onSeek, onOpen, onChange, onPreview, onSelect, onPick, onSeekEnd, onSection, onSectionHover, onLane, onSongRow, canCarry, onCarry, onCarryEnd, carryBottom }) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.minimap = minimap;
    this.mctx = minimap.getContext('2d');
    this.song = song;
    this.rowHeight = rowHeight;
    this.onViewChange = onViewChange || (() => {});
    this.onHover = onHover || (() => {});
    this.onSeek = onSeek || (() => {});
    this.onSeekEnd = onSeekEnd || (() => {});
    this.loopSection = () => null;                      // Abschnitt, der gerade im Loop läuft
    this.onSection = onSection || (() => {});           // Abschnitt angeklickt oder neu angelegt
    this.onSectionHover = onSectionHover || (() => {}); // { section (oder null), clientX, clientY, dragging }
    this.onLane = onLane || (() => {}); // Effekt-Kurve einer Ebene fertig geändert
    this.onSongRow = onSongRow || (() => {}); // Zeile „Ganzer Track“ angeklickt
    this.canCarry = canCarry || (() => false);    // Lassen sich Clips gerade unten herausziehen?
    this.onCarry = onCarry || (() => {});         // (clip, clientX, clientY): herausgezogen, bei jeder Bewegung
    this.onCarryEnd = onCarryEnd || (() => {});   // (clip, clientX, clientY): draußen losgelassen, (null): zurück oder abgebrochen
    this.carryBottom = carryBottom || (() => 0);  // bis hierher scrollt die Seite dabei (Unterkante im Fenster)
    this.onOpen = onOpen || (() => {});
    this.onChange = onChange || (() => {});
    this.onPreview = onPreview || (() => {});
    this.onSelect = onSelect || (() => {});
    this.onPick = onPick || (() => {}); // Clips mit der Maus ausgewählt und losgelassen, anders als onSelect nicht schon beim Drücken
    this.soundEdit = false;     // Sound-Ebene bearbeiten: Nur dann setzen und löschen Klicks dort Schläge
    this.sounds = [];           // Zeilen der Sound-Ebene, siehe updateSounds
    this.hiddenSounds = [];     // ausgeblendete Sounds, die sonst auch dort stünden
    this.showHidden = false;    // die ausgeblendeten blass darunter zeigen
    this.selection = new Set(); // ausgewählte Clips
    this.box = null;            // Auswahl-Kästchen beim Ziehen { x0, y0, x1, y1 }

    this.startBeat = 0;     // linker Rand der Ansicht
    this.pxPerBeat = 10;
    this.hover = null;      // Clip unter der Maus
    this.ghost = null;      // Vorschau beim Hineinziehen { baustein, track, start }, bei Sounds { steps, color, track, start }
    this.playBeat = null;   // Abspielposition
    this.edge = null;       // Clip, der gerade am Rand gezogen wird { …startEdge(), offset }
    this.top = null;        // Ziehen oben im Lineal oder bei den Abschnitten
    this.lane = null;       // Ziehen in einer Effekt-Spur, siehe _startLane
    this.laneTip = null;    // Wert neben der Maus { track, step, v }
    this.view = 'curve';    // 'curve' = Lautstärke-Kurve, 'steps' = Mini-Raster in den Bausteinen
    this.cursorBeat = 0;    // Startpunkt fürs Abspielen
    this.trackIndex = new Map(song.tracks.map((t, i) => [t.id, i]));

    this._raf = 0;
    this._bindEvents();
    this.resize();
    this.fit();
  }

  // ---------- Ansicht ----------

  get useCount() {
    const n = {};
    for (const c of this.song.clips) n[c.baustein] = (n[c.baustein] || 0) + 1;
    return n;
  }

  // Nach dem Anlegen oder Löschen einer Ebene: Reihenfolge neu merken.
  tracksChanged() {
    this.trackIndex = new Map(this.song.tracks.map((t, i) => [t.id, i]));
    this._setHover(null);
  }

  setSong(song) {
    this.song = song;
    this.trackIndex = new Map(song.tracks.map((t, i) => [t.id, i]));
    this.hover = null;
    this.selection.clear();
    this.onSelect();
    this._changed();
  }

  // ---------- Auswahl ----------

  select(clips, add = false) {
    if (!add) this.selection.clear();
    for (const c of clips) this.selection.add(c);
    this.onSelect();
    this.requestDraw();
  }

  clearSelection() {
    if (!this.selection.size) return;
    this.selection.clear();
    this.onSelect();
    this.requestDraw();
  }

  // Alle Clips vom selben Baustein wie `clip`.
  selectSameType(clip, add = false) {
    this.select(this.song.clips.filter((c) => c.baustein === clip.baustein), add);
  }

  // Ausgewählte Clips entfernen, die es nicht mehr gibt (z. B. nach Löschen eines Bausteins).
  pruneSelection() {
    const alive = new Set(this.song.clips);
    let gone = false;
    for (const c of this.selection) if (!alive.has(c)) { this.selection.delete(c); gone = true; }
    if (gone) this.onSelect();
  }

  removeSelected() {
    if (!this.selection.size) return;
    this.song.clips = this.song.clips.filter((c) => !this.selection.has(c));
    this.selection.clear();
    this._setHover(null);
    this.onSelect();
    this.onChange();
    this.requestDraw();
  }

  // Clips, die das Kästchen (in Canvas-Pixeln) berührt.
  clipsInBox(x0, y0, x1, y1) {
    const [xa, xb] = [Math.min(x0, x1), Math.max(x0, x1)];
    const [ya, yb] = [Math.min(y0, y1), Math.max(y0, y1)];
    const ba = this.startBeat + xa / this.pxPerBeat;
    const bb = this.startBeat + xb / this.pxPerBeat;
    return this.song.clips.filter((c) => {
      const row = this.trackIndex.get(c.track);
      if (row == null) return false;
      const pad = this.rowPad(row);
      const top = this.trackY(row) + pad;
      const bottom = this.trackY(row) + this.clipRowH(row) - pad;
      const len = placeBeats(this.song, c);
      return c.start < bb && c.start + len > ba && top < yb && bottom > ya;
    });
  }

  get width() { return this.canvas.clientWidth; }
  get songBeats() { return this.song.roomBars * BEATS_PER_BAR; } // ganze Zeitleiste, mit dem freien Platz hinter dem Song
  get endBeat() { return this.song.songBars * BEATS_PER_BAR; }   // Ende vom Song

  // ---------- Aufteilung: Lineal, Ebenen und Sound-Ebene (oben oder unten) ----------

  get soundMin() { return !this.song.soundLane.open; }
  get shownHidden() { return this.showHidden ? this.hiddenSounds : []; }
  get soundRowH() { return this.soundMin ? SOUND_MIN_ROW : this.song.soundLane.big ? 16 : 10; }
  get soundH() {
    if (this.soundMin) return SOUND_MIN_ROW + SOUND_PAD * 2;
    const rows = this.sounds.length + this.shownHidden.length;
    return Math.max(SOUND_OPEN_H, rows * this.soundRowH + (this.hiddenSounds.length ? SOUND_FOOT : 0) + SOUND_PAD * 2);
  }
  get bodyTop() { return RULER_H + SONG_ROW_H + (laneOpen(this.song.songFx) ? LANE_H : 0); } // unter Lineal und „Ganzer Track“
  inSongRow(y) { return y >= RULER_H && y < RULER_H + SONG_ROW_H; }
  get soundTop() { return this.song.soundLane.pos === 'top' ? this.bodyTop : this.bodyTop + this.tracksH; }
  get rowsH() { return this.song.tracks.reduce((h, _, i) => h + this.rowH(i), 0); }
  get tracksH() { return this.rowsH + ADD_ROW_H; }
  get tracksTop() { return this.song.soundLane.pos === 'top' ? this.bodyTop + this.soundH : this.bodyTop; }
  get stepPx() { return this.pxPerBeat / STEPS_PER_BEAT; }
  clipRowH(i) { return this.song.tracks[i].closed ? CLOSED_ROW_H : this.rowHeight; }
  rowH(i) { return this.clipRowH(i) + (laneOpen(this.song.tracks[i]) ? LANE_H : 0); } // mit der Effekt-Spur darunter
  rowPad(i) { return this.song.tracks[i].closed ? 4 : 6; } // Abstand der Bausteine zum Rand ihrer Ebene
  trackY(i) {
    let y = this.tracksTop;
    for (let k = 0; k < i; k++) y += this.rowH(k);
    return y;
  }
  // Nummer der Ebene auf dieser Höhe. Darüber -1, unter der letzten so viele, wie es Ebenen gibt.
  rowAt(y) {
    let bottom = this.tracksTop;
    if (y < bottom) return -1;
    const i = this.song.tracks.findIndex((_, k) => y < (bottom += this.rowH(k)));
    return i < 0 ? this.song.tracks.length : i;
  }
  // Ebene (oder songFx), deren Effekt-Spur auf dieser Höhe liegt, sonst null.
  laneAt(y) {
    if (y >= RULER_H + SONG_ROW_H && y < this.bodyTop) return this.song.songFx;
    const t = this.song.tracks[this.rowAt(y)];
    return t && y >= this.laneTop(t) ? t : null;
  }
  // Hier fängt ihre Effekt-Spur an, direkt unter ihrer Zeile.
  laneTop(t) {
    if (t === this.song.songFx) return RULER_H + SONG_ROW_H;
    const i = this.trackIndex.get(t.id);
    return this.trackY(i) + this.clipRowH(i);
  }
  inSound(y) { return y >= this.soundTop && y < this.soundTop + this.soundH; }

  // Welche Sounds eine Zeile haben: alle, die im Song zu hören sind, ohne die ausgeblendeten.
  // Beim Bearbeiten stehen die übrigen Drums darunter, damit man auch neue setzen kann. Dann springt keine Zeile um.
  // Gibt zurück, ob sich etwas geändert hat.
  updateSounds() {
    const counts = soundCounts(this.song);
    const hidden = new Set(this.song.soundLane.hidden);
    const pool = [...INSTRUMENTS, ...SYNTHS].filter((i) => counts.has(i.id) || (this.soundEdit && this.song.free[i.id]));
    let sounds = pool.filter((i) => !hidden.has(i.id));
    if (this.soundEdit) {
      const before = this.sounds.map((i) => sounds.find((x) => x.id === i.id)).filter(Boolean);
      sounds = [...before, ...sounds.filter((i) => !before.includes(i))];
    }
    const key = () => [this.sounds, this.hiddenSounds].map((list) => list.map((i) => i.id).join()).join('|');
    const old = key();
    this.sounds = sounds;
    this.hiddenSounds = pool.filter((i) => hidden.has(i.id));
    if (!this.hiddenSounds.length) this.showHidden = false;
    return key() !== old;
  }

  // Welches Kästchen der Sound-Ebene liegt hier? { inst, step } oder null.
  soundCell(x, y) {
    if (!this.inSound(y)) return null;
    const inst = this.sounds[Math.max(0, Math.floor((y - this.soundTop - SOUND_PAD) / this.soundRowH))];
    if (!inst || !this.song.free[inst.id]) return null; // Bass und Synth setzt man nur in Bausteinen
    const step = Math.floor((this.startBeat + x / this.pxPerBeat) * STEPS_PER_BEAT);
    if (step < 0 || step >= this.songBeats * STEPS_PER_BEAT) return null;
    return { inst, step };
  }
  get visibleBeats() { return this.width / this.pxPerBeat; }
  get minPxPerBeat() { return Math.max(MIN_PX_PER_BEAT_LIMIT, this.width / this.songBeats); }

  // Den Song zeigen, ohne den freien Platz dahinter. Weiter herauszoomen geht trotzdem.
  fit() {
    this.pxPerBeat = this.width / this.endBeat;
    this.startBeat = 0;
    this._changed();
  }

  zoomAt(factor, x) {
    const beatAtCursor = this.startBeat + x / this.pxPerBeat;
    this.pxPerBeat = clamp(this.pxPerBeat * factor, this.minPxPerBeat, MAX_PX_PER_BEAT);
    this.startBeat = beatAtCursor - x / this.pxPerBeat;
    this._changed();
  }

  panBy(beats) {
    this.startBeat += beats;
    this._changed();
  }

  centerOn(beat) {
    this.startBeat = beat - this.visibleBeats / 2;
    this._changed();
  }

  _clampView() {
    this.pxPerBeat = clamp(this.pxPerBeat, this.minPxPerBeat, MAX_PX_PER_BEAT);
    this.startBeat = clamp(this.startBeat, 0, Math.max(0, this.songBeats - this.visibleBeats));
  }

  _changed() {
    this._clampView();
    this.onViewChange(this.viewInfo());
    this.requestDraw();
  }

  viewInfo() {
    const fromBar = this.startBeat / BEATS_PER_BAR;
    const toBar = Math.min(this.song.roomBars, (this.startBeat + this.visibleBeats) / BEATS_PER_BAR);
    return { fromBar, toBar, pxPerBeat: this.pxPerBeat };
  }

  resize() {
    this.updateSounds();
    const dpr = window.devicePixelRatio || 1;
    const h = this.bodyTop + this.tracksH + this.soundH;
    for (const [c, height] of [[this.canvas, h], [this.minimap, this.minimap.clientHeight || 56]]) {
      c.style.height = height + 'px';
      c.width = Math.round(c.clientWidth * dpr);
      c.height = Math.round(height * dpr);
    }
    this.dpr = dpr;
    this._changed();
  }

  requestDraw() {
    if (this._raf) return;
    this._raf = requestAnimationFrame(() => {
      this._raf = 0;
      this.draw();
      this.drawMinimap();
    });
  }

  // ---------- Eingabe ----------

  _bindEvents() {
    const c = this.canvas;

    // Mausrad und Touchpad, auf der Zeitleiste und auf der Übersicht darunter.
    // Strg (oder Cmd) + Rad = zoomen, Shift + Rad oder seitlich scrollen = verschieben.
    // Alles andere bleibt beim Browser: Der scrollt die Seite hoch und runter.
    // Pinch auf dem Touchpad meldet der Browser als Strg + Rad in kleinen Schritten,
    // eine Raste am Mausrad als einen großen. Die Grenze hält die Raste auf einem sanften Schritt.
    const onWheel = (e, zoomX) => {
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? this.width : 1;
      const dx = e.deltaX * unit;
      const dy = e.deltaY * unit;
      if (e.ctrlKey || e.metaKey) this.zoomAt(Math.exp(clamp(-dy * 0.01, -0.2, 0.2)), zoomX);
      else if (e.shiftKey) this.panBy((dy || dx) / this.pxPerBeat);
      else if (Math.abs(dx) > Math.abs(dy)) this.panBy(dx / this.pxPerBeat);
      else return;
      e.preventDefault();
    };
    c.addEventListener('wheel', (e) => onWheel(e, e.offsetX), { passive: false });

    // Ziehen zum Verschieben, zwei Finger zum Zoomen (Touchscreen).
    const pointers = new Map();
    let lastPinch = null;
    let move = null; // Clip(s), die gerade gezogen werden
    let fill = null; // Clip mit Alt aufziehen: füllt mit Wiederholungen
    let paint = null; // Malen in der Sound-Ebene { value, pointerId }
    let pull = null; // Wird schon gezogen oder nur geklickt? Siehe dragStart.
    let boxing = null; // Auswahl-Kästchen { pointerId, add, base }
    // Alle ausgewählten Clips anfassen, `clip` ist der unter der Maus.
    const startMove = (clip, x, y0, more) => ({
      clip, offset: this.startBeat + x / this.pxPerBeat - clip.start, start: clip.start, row: this.trackIndex.get(clip.track),
      group: [...this.selection].map((cl) => ({ clip: cl, start: cl.start, row: this.trackIndex.get(cl.track) })),
      moved: false, y0, out: false, ...more,
    });
    // Die angefassten Clips dorthin setzen, wo die Maus gerade steht. Nach unten aus der Zeitleiste heraus liegen sie
    // wieder an ihrem alten Platz, und in der Hand ist nur noch ein Verweis auf den Baustein (siehe onCarry). Zurück hinein geht es normal weiter.
    const dragClips = () => {
      const { last } = move, r = c.getBoundingClientRect();
      const x = last.clientX - r.left, y = last.clientY - r.top;
      const pulled = pull(x, y);
      if (!pulled.x && !pulled.y) return;
      const carry = pulled.y && this.canCarry(), out = carry && y > r.height;
      if (out) {
        if (!move.out) {
          for (const g of move.group) Object.assign(g.clip, { start: g.start, track: this.song.tracks[g.row].id });
          move.moved = false;
          this.requestDraw();
        }
        move.out = true;
        this.onCarry(move.clip, last.clientX, last.clientY);
        scrollAlong();
        return;
      }
      if (move.out) { move.out = false; this.onCarryEnd(null); }
      if (carry) scrollAlong();
      const pos = this.positionAt(x, y, placeBeats(this.song, move.clip), move.offset, snapOf(last));
      // Alle ausgewählten Clips um denselben Abstand verschieben, ohne dass einer aus dem Song rutscht.
      let dBeat = pulled.x ? pos.start - move.start : 0;
      let dRow = pulled.y ? this.trackIndex.get(pos.track) - move.row : 0;
      const rows = this.song.tracks.length;
      for (const g of move.group) {
        const len = placeBeats(this.song, g.clip);
        dBeat = clamp(dBeat, -g.start, Math.max(0, this.songBeats - len - g.start));
        dRow = clamp(dRow, -g.row, rows - 1 - g.row);
      }
      if (move.clip.start !== move.start + dBeat || this.trackIndex.get(move.clip.track) !== move.row + dRow) {
        for (const g of move.group) {
          g.clip.start = g.start + dBeat;
          g.clip.track = this.song.tracks[g.row + dRow].id;
        }
        move.moved = true;
        this.requestDraw();
      }
    };
    // Am oberen und unteren Fensterrand scrollt die Seite mit, solange die Maus dort bleibt. Wer schon dicht am Rand
    // anfasst, muss erst ein Stück weiter zu ihm hin.
    const scrollAlong = () => {
      if (move.scrolling) return;
      const { clientY } = move.last, r = c.getBoundingClientRect();
      const down = clientY > Math.max(window.innerHeight - EDGE_SCROLL_PX, move.y0 + 16);
      const up = clientY < Math.min(EDGE_SCROLL_PX, move.y0 - 16);
      const left = down ? Math.max(r.bottom + 1, this.carryBottom()) - window.innerHeight : up ? r.top : 0;
      if (down ? left <= 0 : left >= 0) return;
      const mine = move;
      mine.scrolling = true;
      requestAnimationFrame(() => {
        mine.scrolling = false;
        if (move !== mine) return;
        const before = window.scrollY;
        window.scrollBy(0, clamp(Math.trunc(left) || Math.sign(left), -12, 12));
        if (window.scrollY !== before) dragClips();
      });
    };
    c.addEventListener('pointerdown', (e) => {
      if (this.top || this.lane) return;
      const isMouse = e.pointerType === 'mouse';
      if (isMouse && e.button !== 0 && e.button !== 1) return;
      if (isMouse && e.button === 1) e.preventDefault(); // mittlere Taste: verschieben
      // Sound-Ebene: Kästchen an/aus, aber nur beim Bearbeiten. Zu weit herausgezoomt? Dann erst hineinzoomen.
      if (this.inSound(e.offsetY) && !pointers.size) {
        if (!this.soundEdit) return;
        if (this.stepPx < MIN_CELL_PX) {
          this.zoomAt((MIN_CELL_PX * 2.2) / this.stepPx, e.offsetX);
          return;
        }
        const cell = this.soundCell(e.offsetX, e.offsetY);
        if (!cell) return;
        c.setPointerCapture(e.pointerId);
        const row = this.song.free[cell.inst.id];
        paint = { value: row[cell.step] ? 0 : 1, pointerId: e.pointerId };
        row[cell.step] = paint.value;
        if (paint.value) this.onPreview(cell.inst.id);
        this.requestDraw();
        return;
      }
      // Lineal und Abschnitte: klicken oder mit gedrückter Maus ziehen.
      if (e.offsetY < RULER_H && !pointers.size && e.button === 0) {
        c.setPointerCapture(e.pointerId);
        this._startTop(e);
        return;
      }
      if (this.inSongRow(e.offsetY) && !pointers.size) {
        if (e.button === 0) this.onSongRow();
        return;
      }
      if (!pointers.size && e.button === 0 && this.laneAt(e.offsetY)) {
        c.setPointerCapture(e.pointerId);
        this._startLane(e);
        return;
      }
      c.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
      pull = dragStart(e.offsetX, e.offsetY);
      const clip = pointers.size === 1 && e.button === 0 ? this.clipAt(e.offsetX, e.offsetY) : null;
      const dir = !clip || e.altKey ? 0 : this.atLeftEdge(clip, e.offsetX) ? -1 : this.atRightEdge(clip, e.offsetX) ? 1 : 0;
      if (dir) {
        // Am Rand: nach innen ziehen kürzt, nach außen dupliziert.
        const offset = edgeOf(this.song, clip, dir) - (this.startBeat + e.offsetX / this.pxPerBeat);
        this.edge = { ...startEdge(this.song, this.song.clips, clip, dir), offset, from: { clip, x: e.offsetX, y: e.clientY } };
        move = null;
        this.select([clip]);
        this.onHover(null);
      } else if (clip && e.altKey) {
        // Mit Alt irgendwo anfassen und aufziehen. Bei einem einzelnen Clip entscheidet die Maus, ob es nach links oder rechts geht.
        fill = startFill(this.song, this.song.clips, clip, 1, true);
        move = null;
        this.select([clip]);
        this.onHover(null);
      } else if (clip) {
        // Klick auf einen nicht ausgewählten Clip: nur ihn auswählen (mit Shift: dazunehmen).
        const wasSelected = this.selection.has(clip);
        if (!wasSelected) this.select([clip], e.shiftKey);
        move = startMove(clip, e.offsetX, e.clientY, { wasSelected, shift: e.shiftKey });
        this.onHover(null);
      } else if (pointers.size === 1 && isMouse && e.button === 0) {
        // Freie Fläche mit der Maus: Kästchen ziehen zum Auswählen.
        move = null;
        boxing = { pointerId: e.pointerId, add: e.shiftKey, base: e.shiftKey ? new Set(this.selection) : new Set() };
        this.box = { x0: e.offsetX, y0: e.offsetY, x1: e.offsetX, y1: e.offsetY };
      } else {
        move = null;
        boxing = null;
        this.box = null;
        c.classList.add('dragging');
      }
    });
    c.addEventListener('pointermove', (e) => {
      if (this.top) {
        if (this.top.pointerId === e.pointerId) this._moveTop(e);
        return;
      }
      if (this.lane) {
        if (this.lane.pointerId === e.pointerId) this._moveLane(e);
        return;
      }
      if (paint) {
        const cell = this.soundCell(e.offsetX, clamp(e.offsetY, this.soundTop, this.soundTop + this.soundH - 1));
        if (cell && this.song.free[cell.inst.id][cell.step] !== paint.value) {
          this.song.free[cell.inst.id][cell.step] = paint.value;
          this.requestDraw();
        }
        return;
      }
      const prev = pointers.get(e.pointerId);
      if (!prev) {
        this.mouse = { x: e.offsetX, y: e.offsetY };
        this._updateHover(e.offsetX, e.offsetY, e.clientX, e.clientY);
        return;
      }
      const cur = { x: e.offsetX, y: e.offsetY };
      pointers.set(e.pointerId, cur);
      // Schmale Clips erwischt man leicht am Rand. Geht es ohne Kürzen oder Duplizieren unten hinaus, ist der ganze Clip gemeint.
      if (this.edge && pointers.size === 1 && this.edge.state === this.edge.first && e.offsetY > c.clientHeight && this.canCarry()) {
        const { clip, x, y } = this.edge.from;
        this.edge = null;
        this.select([clip]);
        move = startMove(clip, x, y);
      }
      if (this.edge && pointers.size === 1) {
        const { edge } = this;
        if (!pull(e.offsetX, e.offsetY).x) return;
        const beat = this.startBeat + e.offsetX / this.pxPerBeat + edge.offset;
        if (pullEdge(this.song, this.song.clips, edge, beat, this.songBeats, Math.min(snapOf(e), 1), SNAP_PX / this.pxPerBeat)) {
          this.selection = new Set(edge.shown);
          this.onSelect();
          this.requestDraw();
        }
      } else if (fill && pointers.size === 1) {
        if (!pull(e.offsetX, e.offsetY).x) return;
        // Höchstens bis Anfang oder Ende vom Song.
        if (pullFill(this.song.clips, fill, this.startBeat + e.offsetX / this.pxPerBeat, this.songBeats)) {
          this.selection = new Set([fill.first, ...fill.copies]);
          this.onSelect();
          this.requestDraw();
        }
      } else if (boxing && pointers.size === 1) {
        this.box.x1 = e.offsetX;
        this.box.y1 = e.offsetY;
        const { x0, y0, x1, y1 } = this.box;
        if (Math.hypot(x1 - x0, y1 - y0) > 4) {
          this.selection = new Set([...boxing.base, ...this.clipsInBox(x0, y0, x1, y1)]);
          this.onSelect();
        }
        this.requestDraw();
      } else if (move && pointers.size === 1) {
        move.last = { clientX: e.clientX, clientY: e.clientY, shiftKey: e.shiftKey, ctrlKey: e.ctrlKey, altKey: e.altKey, metaKey: e.metaKey };
        dragClips();
      } else if (pointers.size === 1) {
        this.panBy(-(cur.x - prev.x) / this.pxPerBeat);
      } else if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        const dist = Math.hypot(a.x - b.x, a.y - b.y);
        const mid = (a.x + b.x) / 2;
        if (lastPinch) this.zoomAt(dist / lastPinch, mid);
        lastPinch = dist;
      }
    });
    const end = (e) => {
      if (this.top) {
        if (this.top.pointerId === e.pointerId) this._endTop(e);
        return;
      }
      if (this.lane) {
        if (this.lane.pointerId === e.pointerId) this._endLane(e.type === 'pointerup');
        return;
      }
      if (paint && paint.pointerId === e.pointerId) {
        paint = null;
        this.onChange();
        return;
      }
      if (!pointers.has(e.pointerId)) return;
      pointers.delete(e.pointerId);
      if (pointers.size < 2) lastPinch = null;
      if (pointers.size === 0) {
        c.classList.remove('dragging');
        // Nach unten zum Mithören gezogen zählt nicht: Dabei soll der offene Baustein offen bleiben.
        const picked = e.type === 'pointerup' && (boxing || this.edge || fill || (move && !move.out));
        if (boxing) {
          const { x0, y0, x1, y1 } = this.box;
          // Nur geklickt, nicht gezogen: Auswahl aufheben.
          if (Math.hypot(x1 - x0, y1 - y0) <= 4 && !boxing.add) this.clearSelection();
          boxing = null;
          this.box = null;
          this.requestDraw();
        }
        if (this.edge) {
          const { state, first } = this.edge;
          this.edge = null;
          this.requestDraw();
          if (state !== first) this.onChange();
        }
        if (fill) {
          if (fill.changed) this.onChange();
          fill = null;
        }
        if (move?.out) {
          const { clip, last } = move;
          move = null; // zuerst, damit nichts mehr mitscrollt
          if (e.type === 'pointerup') this.onCarryEnd(clip, last.clientX, last.clientY);
          else this.onCarryEnd(null);
        } else if (move && move.moved) this.onChange();
        else if (move && move.wasSelected && e.type === 'pointerup') {
          // Klick ohne Ziehen auf einen ausgewählten Clip: mit Shift abwählen, sonst nur ihn auswählen.
          if (move.shift) { this.selection.delete(move.clip); this.onSelect(); this.requestDraw(); }
          else this.select([move.clip]);
        }
        move = null;
        if (picked) this.onPick();
      }
    };
    c.addEventListener('mousedown', (e) => { if (e.button === 1) e.preventDefault(); }); // kein Auto-Scroll
    c.addEventListener('pointerup', end);
    c.addEventListener('pointercancel', end);
    c.addEventListener('pointerleave', () => { this.mouse = null; if (!this.lane) this._setTip(null); if (!pointers.size) this._setHover(null); });
    // Scrollt die Seite unter der Maus weg, bliebe sonst das Infofenster stehen und Entf träfe einen Clip, der dort nicht mehr liegt.
    window.addEventListener('scroll', () => {
      if (move?.last && pointers.size === 1) { dragClips(); return; } // mit gedrückter Maus gescrollt
      if (pointers.size || this.top || !this.hover) return;
      this.mouse = null;
      this._setHover(null);
    }, { passive: true });

    // Doppelklick: auf einen Clip = alle Clips vom selben Baustein auswählen, sonst hineinzoomen.
    c.addEventListener('dblclick', (e) => {
      if (this.laneAt(e.offsetY)) { this._removeDot(e.offsetX, e.offsetY); return; }
      const clip = this.clipAt(e.offsetX, e.offsetY);
      if (clip) this.selectSameType(clip, e.shiftKey);
      else if (e.offsetY >= this.bodyTop && !this.inSound(e.offsetY)) this.zoomAt(2.5, e.offsetX);
    });

    // Rechtsklick auf einen Clip: entfernen. Auf einen Abschnitt: sein Fenster öffnen. Auf einen Punkt einer Kurve: sein Menü.
    c.addEventListener('contextmenu', (e) => {
      const lane = this.laneAt(e.offsetY);
      if (lane) {
        e.preventDefault();
        if (!this.lane) this._openDotMenu(lane, this._dotAt(lane, e.offsetX, e.offsetY));
        return;
      }
      const hit = e.offsetY < SECTION_H && this.sectionHit(e.offsetX);
      if (hit) { e.preventDefault(); this.onSection(hit.section); return; }
      const clip = this.clipAt(e.offsetX, e.offsetY);
      if (!clip) return;
      e.preventDefault();
      this.removeClip(clip);
    });

    // Übersicht unten: klicken oder ziehen zeigt die Stelle. Ein Klick setzt dort auch den Startpunkt, Ziehen nicht.
    const m = this.minimap;
    let mDrag = null; // { x0, moved }
    const jump = (e) => this.centerOn((e.offsetX / m.clientWidth) * this.songBeats);
    m.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      mDrag = { x0: e.offsetX, moved: false };
      m.setPointerCapture(e.pointerId);
      jump(e);
    });
    m.addEventListener('pointermove', (e) => {
      if (!mDrag || (!mDrag.moved && Math.abs(e.offsetX - mDrag.x0) <= 3)) return;
      mDrag.moved = true;
      jump(e);
    });
    m.addEventListener('pointerup', (e) => {
      if (mDrag && !mDrag.moved) this.setStart(this._snapStart((e.offsetX / m.clientWidth) * this.songBeats, BEATS_PER_BAR));
      mDrag = null;
    });
    m.addEventListener('pointercancel', () => { mDrag = null; });
    m.addEventListener('wheel', (e) => onWheel(e, this.width / 2), { passive: false });

    window.addEventListener('resize', () => this.resize());
  }

  // ---------- Lineal und Abschnitte ----------

  // Welcher Abschnitt liegt hier, und wo hat man ihn angefasst? { section, part: 'from' | 'to' | 'move' } oder null.
  sectionHit(x) {
    const section = sectionAt(this.song, (this.startBeat + x / this.pxPerBeat) / BEATS_PER_BAR);
    if (!section) {
      // Knapp daneben gegriffen zählt auch als Rand.
      const near = (bar) => Math.abs(this._x(bar * BEATS_PER_BAR) - x) <= EDGE_PX / 2;
      for (const s of this.song.sections) {
        if (near(s.to)) return { section: s, part: 'to' };
        if (near(s.from)) return { section: s, part: 'from' };
      }
      return null;
    }
    const x0 = this._x(section.from * BEATS_PER_BAR), x1 = this._x(section.to * BEATS_PER_BAR);
    const edge = Math.min(EDGE_PX, (x1 - x0) / 4);
    return { section, part: x - x0 < edge ? 'from' : x1 - x < edge ? 'to' : 'move' };
  }

  _startTop(e) {
    const bar = (this.startBeat + e.offsetX / this.pxPerBeat) / BEATS_PER_BAR;
    const top = { pointerId: e.pointerId, pull: dragStart(e.offsetX, e.offsetY), moved: false, changed: false };
    if (e.offsetY >= SECTION_H) top.kind = 'seek';
    else {
      const hit = this.sectionHit(e.offsetX);
      if (hit) Object.assign(top, { kind: hit.part, section: hit.section, offset: bar - hit.section.from, home: hit.section.from, clips: clipsIn(this.song, hit.section) });
      else Object.assign(top, { kind: 'new', bar: Math.floor(bar), gap: gapAt(this.song, bar) });
    }
    this.top = top;
    this._setHover(null);
    if (top.kind === 'seek') this._seekTo(e, false);
  }

  _moveTop(e) {
    const { top } = this;
    if (!top.pull(e.offsetX, e.offsetY).x) return;
    top.moved = true;
    top.last = { offsetX: e.offsetX, clientX: e.clientX, clientY: e.clientY, shiftKey: e.shiftKey, ctrlKey: e.ctrlKey, altKey: e.altKey, metaKey: e.metaKey };
    this._applyTop();
    this._scrollTop();
  }

  // Den gezogenen Startpunkt oder Abschnitt dorthin setzen, wo die Maus gerade steht.
  _applyTop() {
    const { top } = this;
    const e = top.last;
    if (top.kind === 'seek') { this._seekTo(e, true); return; }
    const bar = (this.startBeat + e.offsetX / this.pxPerBeat) / BEATS_PER_BAR;
    if (top.kind === 'new') {
      const at = clamp(Math.floor(bar), top.gap.from, top.gap.to - 1);
      top.section ||= insertSection(this.song, top.bar, top.bar + 1);
      top.section.from = Math.min(at, top.bar);
      top.section.to = Math.max(at, top.bar) + 1;
    } else if (top.kind === 'move') {
      // Mit Strg gehen die Bausteine mit. Einmal gedrückt gilt es bis zum Loslassen der Maus, egal was man zuerst loslässt.
      top.carry ||= e.ctrlKey || e.metaKey;
      const from = Math.round(bar - top.offset);
      if (top.carry) moveWithClips(this.song, top.section, from, top.clips, top.home);
      else moveSection(this.song, top.section, from);
    } else moveEdge(this.song, top.section, top.kind, Math.round(bar));
    top.changed = true;
    this.onSectionHover({ section: top.section, clientX: e.clientX, clientY: e.clientY, dragging: true, moving: top.kind === 'move', carried: top.carry ? top.clips.length : null });
    this.requestDraw();
  }

  // Am linken oder rechten Rand läuft die Ansicht weiter, solange die Maus dort gedrückt bleibt.
  _scrollTop() {
    const { top } = this;
    if (!top || top.scrolling) return;
    const x = top.last.offsetX;
    const past = x < SCROLL_PX ? x - SCROLL_PX : Math.max(0, x - (this.width - SCROLL_PX));
    if (!past) return;
    top.scrolling = true;
    requestAnimationFrame(() => {
      top.scrolling = false;
      if (this.top !== top) return;
      const before = this.startBeat;
      this.panBy(clamp(past * 0.4, -24, 24) / this.pxPerBeat);
      if (this.startBeat === before) return; // Anfang oder Ende vom Song
      this._applyTop();
      this._scrollTop();
    });
  }

  _endTop(e) {
    const { top } = this;
    const released = e.type === 'pointerup';
    // Strg erst gedrückt, als die Maus schon still stand.
    if (released && top.kind === 'move' && top.moved && !top.carry && (e.ctrlKey || e.metaKey)) { top.last.ctrlKey = true; this._applyTop(); }
    this.top = null;
    if (top.kind === 'seek') { this.onSeekEnd(); return; }
    this.onSectionHover(null);
    if (!released) { if (top.changed) this.onChange(); return; }
    // Nur geklickt: vorhandenen Abschnitt öffnen oder einen neuen anlegen.
    const isNew = top.kind === 'new';
    if (isNew && !top.section) { top.section = addSectionAt(this.song, top.bar); top.changed = true; }
    if (top.changed) this.onChange();
    this.requestDraw();
    if (isNew || !top.moved) this.onSection(top.section);
  }

  // Startpunkt unter die Maus setzen. Er rastet auf Takte ein, weit hineingezoomt auf Beats.
  _seekTo(e, dragging) {
    const snap = Math.min(snapOf(e), this.pxPerBeat >= 40 ? 1 : BEATS_PER_BAR);
    const next = this._snapStart(this.startBeat + e.offsetX / this.pxPerBeat, snap);
    if (dragging && next === this.cursorBeat) return;
    this.setStart(next, dragging);
  }

  _snapStart(beat, snap) { return clamp(Math.floor(beat / snap) * snap, 0, this.songBeats - snap); }

  // Ab hier spielt der Song, auch nach dem Stoppen wieder.
  setStart(beat, dragging = false) {
    this.cursorBeat = beat;
    this.onSeek(beat, dragging);
    this.requestDraw();
  }

  // Wo steht die Maus gerade über den Ebenen? { beat (auf Takte eingerastet), row } oder null.
  mouseSpot() {
    const m = this.mouse;
    if (!m || m.y < this.tracksTop || this.inSound(m.y)) return null;
    const row = this.rowAt(m.y);
    if (row < 0 || row >= this.song.tracks.length) return null;
    const beat = Math.floor((this.startBeat + m.x / this.pxPerBeat) / BEATS_PER_BAR) * BEATS_PER_BAR;
    return { beat, row };
  }

  removeClip(clip) {
    const i = this.song.clips.indexOf(clip);
    if (i < 0) return;
    this.song.clips.splice(i, 1);
    if (this.selection.delete(clip)) this.onSelect();
    this._setHover(null);
    this.onChange();
    this.requestDraw();
  }

  // Wo würde ein Baustein landen, wenn man ihn hier ablegt?
  // len: seine Länge in Beats. offset: an welcher Stelle (in Beats) man den Baustein festhält.
  // snap: Raster in Beats (4 = ganzer Takt, 1 = Beat, 0.25 = Step).
  positionAt(x, y, len, offset = 0, snap = BEATS_PER_BAR) {
    const row = clamp(this.rowAt(y), 0, this.song.tracks.length - 1);
    const beat = this.startBeat + x / this.pxPerBeat - offset;
    const snapped = Math.round(beat / snap) * snap;
    return { track: this.song.tracks[row].id, start: clamp(snapped, 0, Math.max(0, this.songBeats - len)) };
  }

  clipAt(x, y) {
    const track = this.song.tracks[this.rowAt(y)];
    if (!track || this.laneAt(y)) return null;
    const beat = this.startBeat + x / this.pxPerBeat;
    for (let i = this.song.clips.length - 1; i >= 0; i--) {
      const clip = this.song.clips[i];
      if (clip.track !== track.id) continue;
      const len = placeBeats(this.song, clip);
      if (beat >= clip.start && beat < clip.start + len) return clip;
    }
    return null;
  }

  // Ist die Maus am rechten Rand eines Clips (dort kann man ihn kürzen und aufziehen)?
  atRightEdge(clip, x) {
    const len = placeBeats(this.song, clip);
    const x1 = this._x(clip.start + len);
    const w = x1 - this._x(clip.start);
    return x >= x1 - Math.min(10, Math.max(4, w * 0.35)) && x <= x1 + 1;
  }

  // Dasselbe am linken Rand. Innerhalb einer Reihe gleicher Clips zählt bei schmalen nur der ganz linke,
  // sonst bliebe zwischen beiden Rändern kaum Platz zum Verschieben.
  atLeftEdge(clip, x) {
    const x0 = this._x(clip.start);
    const w = placeBeats(this.song, clip) * this.pxPerBeat;
    return x <= x0 + Math.min(10, w * 0.25) && (w >= CUT_PX || !twinOf(this.song, this.song.clips, clip, -1));
  }

  _updateHover(x, y, clientX, clientY) {
    const lane = this.laneAt(y);
    if (lane) {
      const { points } = this._laneOf(lane), i = this._dotAt(lane, x, y);
      this.canvas.style.cursor = i >= 0 ? 'grab' : 'crosshair';
      this.canvas.title = '';
      this._setHover(null);
      this._setTip(i >= 0 ? { track: lane, step: points[i][0], v: points[i][1] } : null);
      return;
    }
    this._setTip(null);
    const clip = this.clipAt(x, y);
    const sound = this.inSound(y);
    const strip = y < SECTION_H;
    const hit = strip ? this.sectionHit(x) : null;
    this.canvas.style.cursor = hit ? (hit.part === 'move' ? 'pointer' : 'ew-resize') : strip ? 'copy' : y < RULER_H || this.inSongRow(y) ? 'pointer' : clip ? (this.atLeftEdge(clip, x) || this.atRightEdge(clip, x) ? 'ew-resize' : 'move') : sound ? (!this.soundEdit ? 'default' : this.stepPx < MIN_CELL_PX ? 'zoom-in' : this.soundCell(x, y) ? 'cell' : 'default') : 'crosshair';
    this.canvas.title = sound && this.soundEdit && this.stepPx < MIN_CELL_PX ? 'Klicken zum Hineinzoomen, dann kannst du einzelne Kästchen setzen' : '';
    this._setHover(clip, clientX, clientY);
    if (strip) this.onSectionHover({ section: hit?.section || null, clientX, clientY, dragging: false });
  }

  _setHover(clip, clientX, clientY) {
    const changed = clip !== this.hover;
    this.hover = clip;
    if (changed) this.requestDraw();
    this.onHover(clip ? {
      clip,
      baustein: this.song.bausteine[clip.baustein],
      uses: this.useCount[clip.baustein] || 0,
      clientX, clientY,
    } : null);
  }

  // ---------- Effekt-Spur unter einer Ebene ----------
  // Bedient sich wie die Kurven im Baustein: malen, klicken für einen Punkt, Punkte ziehen, Klick auf einen öffnet sein Menü, Doppelklick löscht ihn.

  // Die offene Spur einer Ebene (oder vom ganzen Track): ihr Effekt, die Punkte und der Platz zum Malen.
  _laneOf(track) {
    const effect = laneEffect(track);
    return {
      effect, points: lanePoints(track, effect, this.endBeat * STEPS_PER_BEAT),
      top: this.laneTop(track) + LANE_PAD, height: LANE_H - LANE_PAD * 2,
    };
  }

  _dotAt(track, x, y) {
    const { effect, points, top, height } = this._laneOf(track);
    if (!track.fxCurves?.[effect.key]) return -1;
    let best = -1, near = GRAB_PX;
    points.forEach(([s, v], k) => {
      const d = Math.hypot(this._x(s / STEPS_PER_BEAT) - x, top + (1 - levelOf(effect, v)) * height - y);
      if (d < near) { near = d; best = k; }
    });
    return best;
  }

  // Step unter der Maus. Je weiter herausgezoomt, desto gröber, damit man Beats und Takte trifft: mindestens px Pixel pro Raster.
  _laneStep(x, px) {
    let grid = 1;
    while (grid * this.stepPx < px) grid *= 2;
    const at = (this.startBeat + x / this.pxPerBeat) * STEPS_PER_BEAT;
    return { grid, step: clamp(Math.round(at / grid) * grid, 0, this.songBeats * STEPS_PER_BEAT) };
  }

  _startLane(e) {
    const track = this.laneAt(e.offsetY), { points } = this._laneOf(track);
    const dot = this._dotAt(track, e.offsetX, e.offsetY);
    this._setHover(null);
    this.lane = { pointerId: e.pointerId, track, dot, base: points.map((p) => [...p]), from: { x: e.offsetX, y: e.offsetY }, moved: false, changed: false };
    // Auf freier Fläche sitzt der Punkt sofort, gemalt wird erst beim Ziehen.
    if (dot < 0) this._paintLane(e.offsetX, e.offsetY);
  }

  _moveLane(e) {
    const { lane } = this;
    if (!(lane.moved ||= Math.hypot(e.offsetX - lane.from.x, e.offsetY - lane.from.y) > 3)) return;
    if (lane.dot < 0) { this._paintLane(e.offsetX, e.offsetY); return; }
    const { track } = lane, { effect, top, height } = this._laneOf(track);
    const v = valueOf(effect, 1 - (e.offsetY - top) / height);
    const { step } = this._laneStep(e.offsetX, snapOf(e) < 1 ? 0 : 6);
    const { at, points } = movedPoint(lane.base, lane.dot, step, v, this.songBeats * STEPS_PER_BEAT);
    this._setLane(track, effect, points, at, v);
  }

  _paintLane(x, y) {
    const { lane } = this;
    const { track } = lane, { effect, top, height } = this._laneOf(track);
    const v = valueOf(effect, 1 - (y - top) / height);
    // Der erste Punkt rastet gröber ein. Wird daraus ein Strich, zählt die genaue Stelle, an der er angefangen hat.
    const { grid, step } = this._laneStep(x, lane.moved ? 3 : 6);
    if (!lane.moved) { this._setLane(track, effect, paintedCurve(lane.base, new Map([[step, v]])), step, v); lane.first = v; return; }
    if (!lane.raw) {
      const start = this._laneStep(lane.from.x, 3).step;
      lane.raw = new Map([[start, lane.first]]);
      lane.last = [start, lane.first];
    }
    // Schnelle Bewegungen überspringen Stellen: die Lücke gerade füllen.
    const [s0, v0] = lane.last, dir = Math.sign(step - s0) * grid;
    for (let s = s0 + dir; dir && (step - s) * dir > 0; s += dir) lane.raw.set(s, v0 + (v - v0) * ((s - s0) / (step - s0)));
    lane.raw.set(step, v);
    lane.last = [step, v];
    this._setLane(track, effect, paintedCurve(lane.base, lane.raw), step, v);
  }

  _setLane(track, effect, points, step, v) {
    setTrackCurve(track, effect.key, points);
    this.lane.changed = true;
    this._setTip({ track, step, v });
    this.requestDraw();
  }

  _endLane(released) {
    const { changed, moved, track, dot } = this.lane;
    this.lane = null;
    this._setTip(null);
    if (changed) this.onLane();
    else if (released && !moved) this._openDotMenu(track, dot);
  }

  _openDotMenu(track, i) {
    const { effect, points } = this._laneOf(track);
    if (i < 0 || !track.fxCurves?.[effect.key]) return;
    const [step, v] = points[i];
    this._setTip(null);
    pointMenu({
      host: this.canvas, color: effect.color, points, i, end: Infinity, show: (x) => fxValue(effect, x), marks: marksOf(effect), bar: BEATS_PER_BAR * STEPS_PER_BEAT,
      title: `${effect.name} ${fxValue(effect, v)} · Takt ${barLabel(step / STEPS_PER_BEAT)}`,
      at: () => {
        const r = this.canvas.getBoundingClientRect(), x = this._x(step / STEPS_PER_BEAT), { top, height } = this._laneOf(track);
        return x < 0 || x > this.width ? null : { x: r.left + x, y: r.top + top + (1 - levelOf(effect, v)) * height };
      },
      set: (next) => { setTrackCurve(track, effect.key, next); this.onLane(); },
      remove: i > 0 ? () => { if (removePoint(track, effect, i)) this.onLane(); } : null,
    });
  }

  _removeDot(x, y) {
    closePointMenu(); // der erste Klick hat es geöffnet
    const track = this.laneAt(y), { effect } = this._laneOf(track);
    if (!removePoint(track, effect, this._dotAt(track, x, y))) return;
    this._setTip(null);
    this.onLane();
  }

  _setTip(tip) {
    if (!tip && !this.laneTip) return;
    this.laneTip = tip;
    this.requestDraw();
  }

  // ---------- Zeichnen ----------

  draw() {
    const { ctx, dpr } = this;
    const w = this.width;
    const h = this.canvas.height / dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    // Spurhintergründe
    ctx.fillStyle = '#222735';
    ctx.fillRect(0, RULER_H, w, SONG_ROW_H);
    ctx.fillStyle = '#12151b';
    ctx.fillRect(0, RULER_H + SONG_ROW_H, w, this.bodyTop - RULER_H - SONG_ROW_H);
    this.song.tracks.forEach((t, i) => {
      ctx.fillStyle = i % 2 ? '#181b22' : '#1c2029';
      ctx.fillRect(0, this.trackY(i), w, this.rowH(i));
      if (!laneOpen(t)) return;
      ctx.fillStyle = '#12151b';
      ctx.fillRect(0, this.trackY(i) + this.clipRowH(i), w, LANE_H);
    });

    this._drawSectionTint(w);
    this._drawSound(w);
    this._drawGrid(w, h);
    this._drawEnd(w, h);
    this._drawPlans(w);
    this._drawClips(w);
    this._drawTrackFx(w);
    this._drawBox();
    this._drawGhost();
    this._drawSections(w);
    this._drawRuler(w);
    this._drawPlayhead(h);
  }

  // Effekt-Kurven der Ebenen: in der offenen Spur groß, sonst als feine Linien über den Bausteinen, nur zum Ansehen.
  _drawTrackFx(w) {
    const { ctx } = this, { songFx } = this.song;
    if (!laneOpen(songFx) && !usedFx(songFx).length) this._drawSongHint();
    [songFx, ...this.song.tracks].forEach((t, n) => {
      const i = n - 1; // -1 = ganzer Track
      if (t.closed || (!laneOpen(t) && !t.fxCurves)) return;
      const laneTop = this.laneTop(t);
      const quiet = i < 0 ? false : this.solo ? this.solo !== t.id : t.muted;
      const curves = LAYER_FX.filter(({ key }) => t.fxCurves?.[key]);
      ctx.save();
      ctx.lineJoin = 'round';
      if (!laneOpen(t)) {
        // Über den Bausteinen bleibt deren Name frei, die Zeile vom ganzen Track ist sonst leer.
        const rowH = i < 0 ? SONG_ROW_H : this.clipRowH(i), pad = i < 0 ? 5 : this.rowPad(i);
        const top = laneTop - rowH + pad + (i < 0 ? 0 : 21), height = rowH - pad * 2 - (i < 0 ? 0 : 24);
        for (const effect of curves) {
          this._traceCurve(effect, t.fxCurves[effect.key], top, height, w);
          ctx.globalAlpha = quiet ? 0.25 : 0.9;
          ctx.strokeStyle = '#10121a';
          ctx.lineWidth = 4;
          ctx.stroke();
          ctx.strokeStyle = effect.color;
          ctx.lineWidth = 2;
          ctx.stroke();
        }
        ctx.restore();
        return;
      }
      const { effect, points, top, height } = this._laneOf(t);
      const y = (v) => top + (1 - levelOf(effect, v)) * height;
      ctx.beginPath();
      ctx.rect(0, laneTop, w, LANE_H);
      ctx.clip();
      ctx.fillStyle = '#2b3040';
      ctx.fillRect(0, laneTop, w, 1);
      ctx.fillRect(0, Math.round(y(0)), w, 1);
      // Die anderen Kurven dieser Ebene blass dahinter.
      ctx.lineWidth = 1.5;
      for (const other of curves) {
        if (other === effect) continue;
        this._traceCurve(other, t.fxCurves[other.key], top, height, w);
        ctx.globalAlpha = 0.35;
        ctx.strokeStyle = other.color;
        ctx.stroke();
      }
      const some = curves.includes(effect);
      ctx.globalAlpha = quiet ? 0.4 : 1;
      this._traceCurve(effect, points, top, height, w);
      ctx.strokeStyle = effect.color;
      ctx.lineWidth = 2.5;
      if (!some) ctx.setLineDash([6, 6]);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.lineTo(w, y(0));
      ctx.lineTo(0, y(0));
      ctx.closePath();
      ctx.fillStyle = withAlpha(effect.color, 0.22);
      ctx.fill();
      if (some) {
        ctx.fillStyle = '#ffffff';
        for (const [s, v] of points) {
          const x = this._x(s / STEPS_PER_BEAT);
          if (x < -6 || x > w + 6) continue;
          ctx.beginPath();
          ctx.arc(x, y(v), 4, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
      }
      ctx.globalAlpha = 1;
      ctx.font = '11px system-ui, sans-serif';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#8a93a8';
      for (const [v, label] of marksOf(effect)) ctx.fillText(label, 8, clamp(y(v) - (v ? 0 : 9), top + 5, top + height - 7));
      if (!some) {
        ctx.textAlign = 'center';
        ctx.fillText('Hier malen oder klicken, z. B. langsam ansteigend bis zum Drop', w / 2, top + height / 2 - 12);
        ctx.textAlign = 'left';
      }
      if (this.laneTip?.track === t) this._drawLaneTip(fxValue(effect, this.laneTip.v), this._x(this.laneTip.step / STEPS_PER_BEAT), y(this.laneTip.v), top, w);
      ctx.restore();
    });
  }

  _drawSongHint() {
    const { ctx } = this;
    ctx.font = '12px system-ui, sans-serif';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#8a93a8';
    ctx.fillText('Effekte mit Kurve über den ganzen Track: hier klicken', 12, RULER_H + SONG_ROW_H / 2 + 1);
  }

  // Legt die Linie einer Kurve als Pfad an, vom linken bis zum rechten Rand der Ansicht.
  _traceCurve(effect, points, top, height, w) {
    const { ctx } = this;
    const from = this.startBeat * STEPS_PER_BEAT, to = from + w / this.stepPx;
    const y = (v) => top + (1 - levelOf(effect, v)) * height;
    ctx.beginPath();
    ctx.moveTo(0, y(curveAt(points, from)));
    for (const [s, v] of points) if (s > from && s < to) ctx.lineTo(this._x(s / STEPS_PER_BEAT), y(v));
    ctx.lineTo(w, y(curveAt(points, to)));
  }

  _drawLaneTip(value, x, y, top, w) {
    const { ctx } = this;
    const text = `${value} · Takt ${barLabel(this.laneTip.step / STEPS_PER_BEAT)}`;
    ctx.font = '600 12px system-ui, sans-serif';
    const tw = ctx.measureText(text).width + 12;
    const left = clamp(x - tw / 2, 4, w - tw - 4), above = y - top > 28 ? y - 28 : y + 10;
    roundRect(ctx, left, above, tw, 18, 4);
    ctx.fillStyle = '#e6e9f0';
    ctx.fill();
    ctx.fillStyle = '#10121a';
    ctx.fillText(text, left + 6, above + 9.5);
  }

  _drawBox() {
    const b = this.box;
    if (!b || Math.hypot(b.x1 - b.x0, b.y1 - b.y0) <= 4) return;
    const { ctx } = this;
    const x = Math.min(b.x0, b.x1), y = Math.min(b.y0, b.y1);
    const w = Math.abs(b.x1 - b.x0), h = Math.abs(b.y1 - b.y0);
    ctx.save();
    ctx.fillStyle = 'rgba(126,224,161,0.12)';
    ctx.fillRect(x, y, w, h);
    ctx.setLineDash([5, 3]);
    ctx.strokeStyle = '#7ee0a1';
    ctx.lineWidth = 1;
    ctx.strokeRect(Math.round(x) + 0.5, Math.round(y) + 0.5, Math.round(w), Math.round(h));
    ctx.restore();
  }

  _drawGhost() {
    const g = this.ghost;
    if (!g) return;
    const { ctx } = this;
    // Ein Sound aus der Bibliothek hat noch keinen Baustein, dafür stehen Länge (in Steps) und Farbe direkt dabei.
    const { steps, color } = this.song.bausteine[g.baustein] || g;
    const x0 = this._x(g.start);
    const bw = Math.max(4, (steps / STEPS_PER_BEAT) * this.pxPerBeat);
    const row = this.trackIndex.get(g.track), pad = this.rowPad(row);
    const y = this.trackY(row) + pad;
    const h = this.clipRowH(row) - pad * 2;
    ctx.save();
    roundRect(ctx, x0 + 1, y + 1, bw - 2, h - 2, Math.min(6, bw / 2));
    ctx.fillStyle = withAlpha(color, 0.3);
    ctx.fill();
    ctx.setLineDash([5, 4]);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
  }

  _drawPlayhead(h) {
    const { ctx } = this;
    // Startpunkt: Fähnchen im Lineal und eine Linie durch alle Ebenen, auch während der Song läuft.
    const cx = Math.round(this._x(this.cursorBeat));
    ctx.save();
    ctx.fillStyle = START_COLOR;
    ctx.fillRect(cx - 1, SECTION_H, 2, h - SECTION_H);
    ctx.font = '600 11px system-ui, sans-serif';
    ctx.textBaseline = 'middle';
    const fw = Math.ceil(ctx.measureText('Start').width) + 10;
    const fx = cx + fw > this.width ? cx - fw : cx; // am rechten Rand nach links
    ctx.fillRect(fx, BAR_Y, fw, FLAG_H);
    ctx.fillStyle = '#10121a';
    ctx.fillText('Start', fx + 5, BAR_Y + FLAG_H / 2 + 0.5);
    if (this.playBeat != null) {
      const x = Math.round(this._x(this.playBeat)) + 0.5;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(x - 1, SECTION_H, 2, h - SECTION_H);
    }
    ctx.restore();
  }

  // Sound-Ebene: die Klänge aus dem Song gestaucht übereinander, ein Kästchen pro Schritt.
  // Schläge aus den Bausteinen erscheinen gedämpft in deren Farbe, eigene Schläge hell.
  // Minimiert liegen alle in einer einzigen Zeile. Ausgeblendete fehlen, oder stehen blass unter der Zeile „3 hidden“.
  _drawSound(w) {
    const { ctx } = this;
    const top = this.soundTop;
    const rh = this.soundRowH;
    const sp = this.stepPx;
    const total = this.songBeats * STEPS_PER_BEAT;
    const first = Math.max(0, Math.floor(this.startBeat * STEPS_PER_BEAT));
    const last = Math.min(total - 1, Math.ceil((this.startBeat + this.visibleBeats) * STEPS_PER_BEAT));
    const gap = sp >= 4 ? 1 : 0;
    const cw = Math.max(1, sp - gap);
    const shown = this.sounds.length;
    const rows = this.soundMin ? this.sounds : [...this.sounds, ...this.shownHidden];
    const rowY = (r) => top + SOUND_PAD + r * rh + (r >= shown && !this.soundMin ? SOUND_FOOT : 0);

    ctx.save();
    ctx.fillStyle = '#101218';
    ctx.fillRect(0, top, w, this.soundH);
    ctx.fillStyle = '#2b3040';
    ctx.fillRect(0, top, w, 1);
    ctx.fillRect(0, top + this.soundH - 1, w, 1);
    for (let r = 0; r < (this.soundMin ? 1 : rows.length); r++) {
      ctx.fillStyle = r % 2 ? '#14171e' : '#181b23';
      ctx.fillRect(0, rowY(r), w, rh);
    }

    // Leere Kästchen nur, wenn man sie auch anklicken kann: beim Bearbeiten und nah genug dran.
    if (sp >= MIN_CELL_PX && this.soundEdit) {
      for (let s = first; s <= last; s++) {
        const x = this._x(s / STEPS_PER_BEAT);
        ctx.fillStyle = Math.floor(s / STEPS_PER_BEAT) % 2 ? 'rgba(255,255,255,0.06)' : 'rgba(255,255,255,0.035)';
        for (let r = 0; r < shown; r++) if (this.song.free[rows[r].id]) ctx.fillRect(x, rowY(r) + 1, cw, rh - 2);
      }
    }

    // Schläge und Töne aus den Bausteinen
    const rowOf = new Map(rows.map((inst, r) => [inst.id, this.soundMin ? 0 : r]));
    for (const clip of this.song.clips) {
      const b = this.song.bausteine[clip.baustein];
      const cs = clip.start * STEPS_PER_BEAT;
      const speed = speedOf(clip);
      const { from, to } = cutOf(this.song, clip);
      if (cs > last || cs + (to - from) / speed < first) continue;
      const alpha = this._muted(clip) ? 0.15 : 0.55;
      const mark = (id, at, steps) => {
        const r = rowOf.get(id);
        if (r == null || at < from - 1e-5 || at >= to - 1e-5) return;
        const s = cs + (at - from) / speed;
        if (s + steps < first || s > last) return;
        ctx.fillStyle = withAlpha(b.color, r >= shown ? alpha / 2 : alpha);
        ctx.fillRect(this._x(s / STEPS_PER_BEAT), rowY(r) + 1, Math.max(1, steps * sp - gap), rh - 2);
      };
      for (const hit of b.hits) mark(hit.id, hit.s, Math.min(1, hit.w / speed));
      // Töne so lang, wie sie klingen. In der einen minimierten Zeile nur ihr Anfang, sonst wäre sie durchgehend voll.
      for (const n of b.resolvedNotes) {
        const len = Math.min(n.len, to - n.s) / speed;
        mark(n.sound, n.s, this.soundMin ? Math.min(1, len) : len);
      }
    }

    // Eigene Schläge der Sound-Ebene
    rows.forEach((inst, r) => {
      const row = this.song.free[inst.id];
      if (!row) return;
      ctx.fillStyle = r >= shown ? 'rgba(255,255,255,0.4)' : '#ffffff';
      for (let s = first; s <= last; s++) if (row[s]) ctx.fillRect(this._x(s / STEPS_PER_BEAT), rowY(rowOf.get(inst.id)) + 1, cw, rh - 2);
    });
    ctx.restore();
  }

  // Wie fein das Raster ist, hängt vom Zoom ab.
  _steps() {
    const ppb = this.pxPerBeat;
    const candidates = [0.25, 0.5, 1, 2, 4, 8, 16, 32, 64, 128, 256, 512, 1024];
    const label = candidates.find((s) => s * ppb >= 56 && (s >= 4 ? s % 4 === 0 : true)) || 1024;
    const minor = candidates.find((s) => s * ppb >= 10) || 1024;
    return { label, minor };
  }

  _x(beat) { return (beat - this.startBeat) * this.pxPerBeat; }

  _drawGrid(w, h) {
    const { ctx } = this;
    const { minor } = this._steps();
    const first = Math.floor(this.startBeat / minor) * minor;
    const last = this.startBeat + this.visibleBeats;
    for (let b = first; b <= last; b += minor) {
      const x = Math.round(this._x(b)) + 0.5;
      const isBar = b % BEATS_PER_BAR === 0;
      const isPhrase = b % (BEATS_PER_BAR * 4) === 0; // alle 4 Takte
      ctx.strokeStyle = isPhrase ? 'rgba(255,255,255,0.14)' : isBar ? 'rgba(255,255,255,0.07)' : 'rgba(255,255,255,0.03)';
      ctx.beginPath();
      ctx.moveTo(x, RULER_H);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
  }

  // Hinter dem Song ist es dunkler. Dort ist Platz zum Weiterbauen, abgespielt wird nur bis zur Linie.
  _drawEnd(w, h) {
    const x = Math.round(this._x(this.endBeat));
    if (x >= w) return;
    const { ctx } = this;
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.fillRect(Math.max(0, x), RULER_H, w, h - RULER_H);
    ctx.fillStyle = END_COLOR;
    ctx.fillRect(x, RULER_H, 1, h - RULER_H);
  }

  // Abschnitte zart hinter den Ebenen, damit man sieht, was zu welchem gehört.
  _drawSectionTint(w) {
    const { ctx } = this;
    const h = this.rowsH;
    for (const s of this.song.sections) {
      const x0 = this._x(s.from * BEATS_PER_BAR), x1 = this._x(s.to * BEATS_PER_BAR);
      if (x1 < 0 || x0 > w) continue;
      const color = sectionColor(s);
      ctx.fillStyle = withAlpha(color, 0.06);
      ctx.fillRect(x0, this.tracksTop, x1 - x0, h);
      ctx.fillStyle = withAlpha(color, 0.45);
      ctx.fillRect(Math.round(x0), this.tracksTop, 1, h);
    }
  }

  // Leere Abschnitte aus dem Song-Gerüst: blasse Balken zeigen, was dort spielen könnte. Jeder Sound hat überall dieselbe Zeile,
  // eine Lücke heißt also: bleibt hier weg. Liegt der erste Baustein im Abschnitt, verschwinden sie dort.
  _drawPlans(w) {
    const { ctx } = this;
    ctx.save();
    ctx.font = '600 12px system-ui, sans-serif';
    ctx.textBaseline = 'middle';
    for (const s of this.song.sections) {
      const x0 = this._x(s.from * BEATS_PER_BAR), x1 = this._x(s.to * BEATS_PER_BAR);
      const plan = x1 >= 0 && x0 <= w && planOf(s);
      if (!plan || clipsIn(this.song, s).length) continue;
      const sounds = planSounds(plan), rowH = Math.min(30, (this.rowsH - 12) / sounds.length);
      sounds.forEach(({ name, color, on }, i) => {
        if (!on) return;
        const y = this.tracksTop + 6 + i * rowH, h = rowH - 4;
        ctx.fillStyle = withAlpha(color, 0.14);
        ctx.fillRect(x0 + 4, y, x1 - x0 - 8, h);
        ctx.fillStyle = withAlpha(color, 0.5);
        ctx.fillRect(x0 + 4, y, 3, h);
        const textX = Math.max(x0, 0) + 13;
        if (h < 12 || x1 - 6 - textX < ctx.measureText(name).width) return;
        ctx.fillStyle = withAlpha(color, 0.75);
        ctx.fillText(name, textX, y + h / 2 + 1);
      });
    }
    ctx.restore();
  }

  _drawSections(w) {
    const { ctx } = this;
    const loop = this.loopSection();
    ctx.save();
    ctx.fillStyle = '#171a22';
    ctx.fillRect(0, 0, w, SECTION_H);
    ctx.font = '600 12px system-ui, sans-serif';
    ctx.textBaseline = 'middle';
    if (!this.song.sections.length) {
      ctx.fillStyle = '#8a93a8';
      ctx.fillText('Hier ziehen, um Intro, Aufbau oder Drop zu markieren', 8, SECTION_H / 2 + 1);
    }
    for (const s of this.song.sections) {
      const x0 = this._x(s.from * BEATS_PER_BAR);
      const x1 = this._x(s.to * BEATS_PER_BAR);
      if (x1 < 0 || x0 > w) continue;
      const color = sectionColor(s);
      const name = s === loop ? `⟳ ${s.name}` : s.name;
      ctx.fillStyle = withAlpha(color, s === loop ? 0.75 : 0.4);
      ctx.fillRect(x0, 0, x1 - x0 - 1, SECTION_H - 1);
      ctx.fillStyle = color;
      ctx.fillRect(x0, 0, Math.min(3, x1 - x0), SECTION_H - 1);
      const textX = Math.max(x0, 0) + 8;
      if (x1 - textX > ctx.measureText(name).width + 4) {
        ctx.fillStyle = '#ffffff';
        ctx.fillText(name, textX, SECTION_H / 2 + 1);
      }
    }
    ctx.restore();
  }

  _drawRuler(w) {
    const { ctx } = this;
    const { label, minor } = this._steps();
    ctx.save();
    ctx.fillStyle = '#12141a';
    ctx.fillRect(0, SECTION_H, w, RULER_H - SECTION_H);
    ctx.fillStyle = '#2b3040';
    ctx.fillRect(0, RULER_H - 1, w, 1);
    // Abschnitt im Loop: ein Balken in seiner Farbe durch das Lineal, so weit läuft er.
    const loop = this.loopSection();
    if (loop) {
      const x0 = this._x(loop.from * BEATS_PER_BAR), x1 = this._x(loop.to * BEATS_PER_BAR);
      ctx.fillStyle = withAlpha(sectionColor(loop), 0.25);
      ctx.fillRect(x0, SECTION_H, x1 - x0, RULER_H - SECTION_H);
      ctx.fillStyle = sectionColor(loop);
      ctx.fillRect(x0, RULER_H - 3, x1 - x0, 3);
    }

    this._drawTimes();
    ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textBaseline = 'middle';
    const first = Math.floor(this.startBeat / minor) * minor;
    const last = this.startBeat + this.visibleBeats;
    for (let b = first; b <= last; b += minor) {
      const x = Math.round(this._x(b)) + 0.5;
      const isLabel = Math.abs(b / label - Math.round(b / label)) < 1e-6;
      ctx.fillStyle = isLabel ? '#8a93a8' : '#3a4052';
      ctx.fillRect(x - 0.5, RULER_H - (isLabel ? 10 : 4), 1, isLabel ? 10 : 4);
      if (isLabel) {
        ctx.fillText(barLabel(b), x + 3, BAR_Y + FLAG_H / 2);
      }
    }
    const end = Math.round(this._x(this.endBeat));
    if (end < w) {
      ctx.font = '600 11px system-ui, sans-serif';
      ctx.fillStyle = END_COLOR;
      ctx.fillRect(end, BAR_Y, Math.ceil(ctx.measureText('Ende').width) + 10, FLAG_H);
      ctx.fillStyle = '#ffffff';
      ctx.fillText('Ende', end + 5, BAR_Y + FLAG_H / 2 + 0.5);
    }
    ctx.restore();
  }

  // Obere Zeile im Lineal: runde Zeiten, groß. Sie liegen meist neben den Takt-Strichen, wo genau, hängt vom Tempo ab.
  _drawTimes() {
    const { ctx } = this;
    const beatsPerSec = this.song.tempo / 60, pxPerSec = this.pxPerBeat * beatsPerSec;
    const [label, minor] = TIME_STEPS.find(([s]) => s * pxPerSec >= TIME_PX) || TIME_STEPS.at(-1);
    const every = Math.round(label / minor);
    const last = (this.startBeat + this.visibleBeats) / beatsPerSec / minor;
    ctx.font = '600 13px system-ui, sans-serif';
    ctx.textBaseline = 'middle';
    // Eine Zeit weiter links anfangen: Ihre Zahl kann noch ins Bild ragen.
    for (let i = Math.max(0, Math.floor(this.startBeat / beatsPerSec / minor) - every); i <= last; i++) {
      const x = Math.round(this._x(i * minor * beatsPerSec));
      const isLabel = i % every === 0;
      ctx.fillStyle = isLabel ? '#8a93a8' : '#3a4052';
      ctx.fillRect(x, SECTION_H, 1, isLabel ? TIME_H - 2 : 4);
      if (!isLabel) continue;
      ctx.fillStyle = '#ffffff';
      ctx.fillText(timeLabel(i * minor, label), x + 4, SECTION_H + TIME_H / 2 + 0.5);
    }
  }

  // Gerade nicht zu hören: stumme Ebene, oder eine andere läuft allein (solo).
  _muted(clip) { return this.solo ? clip.track !== this.solo : !!this.song.tracks[this.trackIndex.get(clip.track)]?.muted; }

  _drawClips(w) {
    const { ctx } = this;
    const hoverId = this.hover && this.hover.baustein;
    for (const clip of this.song.clips) {
      const b = this.song.bausteine[clip.baustein];
      const len = placeBeats(this.song, clip);
      const x0 = this._x(clip.start);
      const x1 = this._x(clip.start + len);
      if (x1 < 0 || x0 > w) continue;
      const row = this.trackIndex.get(clip.track);
      const { closed } = this.song.tracks[row], pad = this.rowPad(row);
      const y = this.trackY(row) + pad;
      const h = this.clipRowH(row) - pad * 2;
      const gap = x1 - x0 > 6 ? 1 : 0;
      const bw = Math.max(1, x1 - x0 - gap);
      const sel = this.selection.has(clip) || (this.top?.carry && this.top.clips.some((c) => c.clip === clip)); // geht gerade mit seinem Abschnitt mit
      const dim = hoverId && hoverId !== clip.baustein && !sel;
      const isHover = hoverId === clip.baustein;
      const alpha = this._muted(clip) ? 0.25 : dim ? 0.35 : 1; // stumme Ebenen sind blass
      // Gekürzt: der ganze Baustein wird an seiner Stelle gezeichnet, zu sehen ist nur der Ausschnitt.
      const { from, to } = cutOf(this.song, clip);
      const stepW = bw / (to - from), fullX = x0 - from * stepW, fullW = b.steps * stepW;

      if (this.edge && sel && fullW > bw + 1) {
        // Beim Ziehen am Rand sieht man, was ausgeblendet ist.
        ctx.save();
        roundRect(ctx, fullX + 0.5, y + 0.5, fullW - 1, h - 1, Math.min(6, fullW / 2));
        ctx.fillStyle = withAlpha(b.color, 0.08);
        ctx.fill();
        ctx.setLineDash([4, 4]);
        ctx.strokeStyle = withAlpha(b.color, 0.6);
        ctx.stroke();
        ctx.restore();
      }
      ctx.save();
      ctx.globalAlpha = alpha;
      roundRect(ctx, x0, y, bw, h, Math.min(6, bw / 2));
      ctx.fillStyle = withAlpha(b.color, isHover || sel ? 0.42 : 0.26);
      ctx.fill();
      ctx.clip();

      if (closed && bw > 18) {
        // Eingeklappt füllt die Kopfzeile mit dem Namen fast alles aus.
      } else if (this.view === 'steps' && !isSolo(b)) {
        // Mini-Raster: was im Baustein angeklickt ist
        const top = bw > 18 ? y + 21 : y + 3;
        drawSteps(ctx, this.song, b, fullX + 1, top, fullW - 2, y + h - 3 - top);
      } else {
        // Lautstärke-Kurve
        this._drawCurve(b, fullX, y, fullW, h, isHover, volumeOf(clip));
        if (b.children.length && !closed) this._drawKombiParts(b, fullX, y, fullW, h);
      }

      // Kopfzeile mit dem Namen, nur wenn Platz ist
      if (bw > 18) {
        ctx.fillStyle = withAlpha(b.color, 0.85);
        ctx.fillRect(x0, y, bw, 18);
      }
      const used = this._drawBadges(clip, x0, y, bw, w);
      if (bw > 18) {
        ctx.fillStyle = '#10121a';
        ctx.font = '600 11px system-ui, sans-serif';
        ctx.textBaseline = 'middle';
        // Name bleibt am linken Rand sichtbar, auch wenn der Anfang des Clips außerhalb liegt.
        const visibleW = Math.min(x0 + bw, w) - Math.max(x0, 0) - used;
        if (visibleW > 30) ctx.fillText(b.name, Math.max(x0, 0) + used + 5, y + 9.5);
      }
      // Schnittkante: gestrichelte helle Linie dort, wo etwas ausgeblendet ist.
      if (bw > 8) {
        ctx.fillStyle = '#ffffff';
        for (let cy = y + 2; cy < y + h; cy += 7) {
          if (from > 0) ctx.fillRect(x0 + 1, cy, 2, 4);
          if (to < b.steps) ctx.fillRect(x0 + bw - 3, cy, 2, 4);
        }
      }
      ctx.restore();

      // Rahmen
      ctx.save();
      ctx.globalAlpha = alpha;
      roundRect(ctx, x0 + 0.5, y + 0.5, bw - 1, h - 1, Math.min(6, bw / 2));
      ctx.strokeStyle = isHover || sel ? '#ffffff' : withAlpha(b.color, 0.9);
      ctx.lineWidth = isHover ? 2 : 1;
      ctx.stroke();
      if (sel) {
        // Ausgewählt: zusätzlicher heller Rahmen außen herum.
        roundRect(ctx, x0 - 1.5, y - 1.5, bw + 3, h + 3, Math.min(7, bw / 2 + 1.5));
        ctx.strokeStyle = '#7ee0a1';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  // Zeichen für veränderte Stellen vorn in der Kopfzeile, z. B. "2×  60 %".
  // Wird es eng, bleibt erst nur das erste Zeichen, dann eine weiße Ecke.
  // Gibt zurück, wie viel Platz (in Pixeln) links belegt ist.
  _drawBadges(clip, x0, y, bw, w) {
    const badges = badgesOf(clip);
    if (!badges.length) return 0;
    const { ctx } = this;
    const left = Math.max(x0, 0);
    const visibleW = Math.min(x0 + bw, w) - left;
    ctx.font = '700 11px system-ui, sans-serif';
    ctx.textBaseline = 'middle';
    for (const text of [badges.join('  '), badges[0]]) {
      const tw = ctx.measureText(text).width + 8;
      if (visibleW < tw + 4) continue;
      roundRect(ctx, left + 2, y + 2, tw, 14, 4);
      ctx.fillStyle = '#10121a';
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.fillText(text, left + 6, y + 9.5);
      return tw + 1;
    }
    const size = Math.min(10, bw);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(x0 + bw - size, y);
    ctx.lineTo(x0 + bw, y);
    ctx.lineTo(x0 + bw, y + size);
    ctx.closePath();
    ctx.fill();
    return 0;
  }

  // Bei einer Kombi: unten schmale Streifen in den Farben ihrer Teile, damit man sieht, was drin wohnt.
  _drawKombiParts(b, x0, y, bw, h) {
    const { ctx } = this;
    const lenBeats = b.bars * BEATS_PER_BAR;
    const lanes = Math.max(1, ...b.children.map((c) => c.lane + 1));
    const stripH = Math.max(2, Math.min(5, (h - 24) / 2 / lanes));
    const bottom = y + h - 2;
    for (const c of b.children) {
      const cb = this.song.bausteine[c.baustein];
      if (!cb || c.start >= lenBeats) continue;
      const cx = x0 + (c.start / lenBeats) * bw;
      const cw = (Math.min(placeBeats(this.song, c), lenBeats - c.start) / lenBeats) * bw;
      ctx.fillStyle = cb.color;
      ctx.fillRect(cx + 0.5, bottom - (lanes - c.lane) * (stripH + 1), Math.max(1, cw - 1), stripH);
    }
  }

  _drawCurve(b, x0, y, bw, h, isHover, vol) {
    const { ctx } = this;
    const top = bw > 18 ? y + 20 : y + 2;
    const bottom = y + h - 2;
    const ch = bottom - top;
    if (ch < 4) return;
    const pts = b.curve;
    const n = pts.length;
    // Höchstens ein Punkt pro Pixel, beim Herauszoomen wird die Kurve zusammengefasst (Maximum).
    const steps = Math.max(2, Math.min(n, Math.floor(bw)));
    ctx.beginPath();
    ctx.moveTo(x0, bottom);
    for (let i = 0; i < steps; i++) {
      const a = Math.floor((i / steps) * n);
      const e = Math.max(a + 1, Math.floor(((i + 1) / steps) * n));
      let v = 0;
      for (let k = a; k < e; k++) v = Math.max(v, pts[k]);
      const x = x0 + ((i + 0.5) / steps) * bw;
      ctx.lineTo(x, bottom - Math.min(1, v * vol) * ch);
    }
    ctx.lineTo(x0 + bw, bottom);
    ctx.closePath();
    ctx.fillStyle = withAlpha(b.color, isHover ? 0.95 : 0.75);
    ctx.fill();
  }

  drawMinimap() {
    const { mctx: ctx, dpr, minimap: m } = this;
    const w = m.clientWidth;
    const h = m.height / dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#12141a';
    ctx.fillRect(0, 0, w, h);
    const scale = w / this.songBeats;
    // Abschnitte als farbiger Streifen oben, mit Namen, wo Platz ist
    const band = this.song.sections.length ? 13 : 0;
    ctx.font = '600 10px system-ui, sans-serif';
    ctx.textBaseline = 'middle';
    for (const s of this.song.sections) {
      const x0 = s.from * BEATS_PER_BAR * scale, sw = (s.to - s.from) * BEATS_PER_BAR * scale;
      ctx.fillStyle = withAlpha(sectionColor(s), 0.55);
      ctx.fillRect(x0, 0, sw - 1, band - 1);
      if (sw > ctx.measureText(s.name).width + 8) {
        ctx.fillStyle = '#ffffff';
        ctx.fillText(s.name, x0 + 4, band / 2);
      }
    }
    const rowH = (h - 4 - band) / this.song.tracks.length;
    const hoverId = this.hover && this.hover.baustein;
    for (const clip of this.song.clips) {
      const b = this.song.bausteine[clip.baustein];
      const row = this.trackIndex.get(clip.track);
      ctx.fillStyle = this._muted(clip) || (hoverId && hoverId !== clip.baustein) ? withAlpha(b.color, 0.25) : b.color;
      ctx.fillRect(clip.start * scale, 2 + band + row * rowH, Math.max(1, placeBeats(this.song, clip) * scale - 0.5), rowH - 1);
    }
    ctx.fillStyle = END_COLOR;
    ctx.fillRect(Math.round(this.endBeat * scale), 0, 1, h);
    // sichtbarer Bereich
    const vx = this.startBeat * scale;
    const vw = Math.max(4, this.visibleBeats * scale);
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.fillRect(0, 0, vx, h);
    ctx.fillRect(vx + vw, 0, w - vx - vw, h);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(vx + 0.75, 0.75, vw - 1.5, h - 1.5);
    ctx.fillStyle = START_COLOR;
    ctx.fillRect(this.cursorBeat * scale - 1, 0, 2, h);
    if (this.playBeat != null) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(this.playBeat * scale - 1, 0, 2, h);
    }
  }
}

// ---------- Hilfsfunktionen ----------

// 75 -> „1:15“. Liegen die Zeiten enger als eine Sekunde, mit Zehnteln: „1:15,5“.
function timeLabel(sec, step) {
  const tenths = Math.round(sec * 10), whole = Math.floor(tenths / 10);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}${step < 1 ? `,${tenths % 10}` : ''}`;
}

function barLabel(beat) {
  const bar = Math.floor(beat / BEATS_PER_BAR) + 1;
  const inBar = beat - (bar - 1) * BEATS_PER_BAR;
  if (Math.abs(inBar) < 1e-6) return String(bar);
  const beatNo = Math.floor(inBar) + 1;
  const sixteenth = Math.round((inBar - Math.floor(inBar)) * 4) + 1;
  return sixteenth === 1 ? `${bar}.${beatNo}` : `${bar}.${beatNo}.${sixteenth}`;
}

function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }

function withAlpha(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
