// Baukästen: Sounds, die man aus Zutaten selbst baut. Es gibt einen für Kicks, Claps, Snares und Synths.
// Ein gebauter Sound besteht nur aus Regler-Werten (params) und dem Baukasten, aus dem er kommt (kit).
// Er wird in einem Rutsch ausgerechnet (render) und dann wie eine Klang-Datei abgespielt.
//
// Ein neuer Baukasten ist ein neuer Eintrag in KITS mit eigenen Zutaten, Reglern, Startpunkten und eigener
// render-Funktion. Speichern, Abspielen und das Fenster (kit-panel.js) lesen alles von hier. Nur die Anfasser im Bild
// (handles) sind auf Sounds zugeschnitten, deren Tonhöhe fällt; ohne handles gibt es nur die Regler.
//
// Gespeicherte Sounds stehen mit ihren Werten in Songs: Schlüssel der Regler nie ändern, und an render nur etwas ändern,
// wenn alle gebauten Sounds danach auch anders klingen sollen.

import { renderClap } from './clap-synth.js';
import { renderKick } from './kick-synth.js';
import { renderNote } from './note-synth.js';
import { renderSnare } from './snare-synth.js';

// Zuschnitt: nur der Bereich von from bis to (in ms) erklingt. Fehlt einer der Werte, gilt dort der ganze Sound.
const MIN_CUT = 10;       // so viel bleibt mindestens übrig
const FADE_IN = 0.001;    // Sekunden. Ganz kurz, damit es an der Schnittkante nicht knackst, der Anschlag aber hart bleibt
const FADE_OUT = 0.005;

// Regler: key, name, tip, min, max, step, unit. log: am unteren Ende feiner, wie man Tonhöhen und Zeiten hört.
// top: Text statt der Zahl, wenn der Regler ganz rechts steht.
// Zutat mit off: lässt sich ausschalten. off sind die Werte, mit denen sie nichts mehr tut.
// Die Welle im Bild hat die Farbe der ersten Zutat, darüber liegen die Zutaten, die render einzeln zurückgibt (parts).
//
// cat: Fach in der Bibliothek. 'synth' wird mit Tönen gespielt, render bekommt dann zusätzlich die Länge des Tons.
// view: so viele Millisekunden zeigt das Bild. fit: leise Wellen im Bild groß zeichnen. peak: Höhe in der Mini-Vorschau.
// loop: die Schleifen im Fenster, in Steps (16 = ein Takt). alone: nur der Sound, beat: der Sound im Beat, dazu with: [Sound, Steps, Lautstärke].
// Bei Synths sind es Töne: [Step, höher/tiefer, Länge].
const BEATS = [0, 4, 8, 12], OFFBEATS = [2, 6, 10, 14], BACKBEATS = [4, 12];
const DRUM_LOOP = { alone: BEATS, beat: BACKBEATS, with: [['kick', BEATS, 1], ['openhat', OFFBEATS, 0.5]], withText: 'Kick und Hi-Hat' };
const RIFF = [[0, 0, 3], [3, 0, 3], [6, 3, 2], [8, 0, 3], [11, 7, 3], [14, 5, 2]];

export const KITS = {
  kick: {
    name: 'Kick',
    myName: 'Meine Kick',
    cat: 'kick',
    render: renderKick,
    handles: true,
    view: 650,
    peak: 1,
    loop: { alone: BEATS, beat: BEATS, with: [['openhat', OFFBEATS, 0.6], ['clap', BACKBEATS, 0.7]], withText: 'Clap und Hi-Hat' },
    groups: [
      { id: 'body', name: 'Schlag', color: '#ff6b85', tip: 'Ein tiefer Ton, der von oben herunterfällt.', knobs: [
        { key: 'start', name: 'Starthöhe', tip: 'Weit oben: knallt und zappt. Weit unten: weich.', min: 80, max: 1600, step: 1, unit: 'Hz', log: true },
        { key: 'fall', name: 'Fallzeit', tip: 'Kurz: trockener Punch. Lang: „Piuu“.', min: 15, max: 250, step: 1, unit: 'ms', log: true },
        { key: 'tone', name: 'Tiefe', tip: 'Wo der Ton landet. Links wummert, rechts drückt.', min: 35, max: 90, step: 1, unit: 'Hz' },
        { key: 'len', name: 'Länge', tip: 'Kurz lässt Platz für den Bass, lang macht Druck.', min: 80, max: 600, step: 5, unit: 'ms' },
      ] },
      { id: 'click', name: 'Klick', color: '#ffe14d', tip: 'Das kurze „Tk“ ganz am Anfang.', off: { click: 0 }, knobs: [
        { key: 'click', name: 'Stärke', tip: 'Mehr Klick setzt sich in vollen Beats besser durch.', min: 0, max: 100, step: 1, unit: '%' },
      ] },
      { id: 'dirt', name: 'Dreck', color: '#b48cff', tip: 'Verzerrung. Macht aus Techno Gabber.', off: { drive: 0, bite: 0, bright: 100 }, knobs: [
        { key: 'drive', name: 'Verzerrung', tip: 'Links sauber, Mitte Hardtech, rechts Gabber.', min: 0, max: 100, step: 1, unit: '%' },
        { key: 'bite', name: 'Biss', tip: 'Knurrt und bellt. Hört man auch auf kleinen Boxen.', min: 0, max: 100, step: 1, unit: '%' },
        { key: 'bright', name: 'Dumpf / hell', tip: 'Links wie durch die Wand, rechts voll ins Gesicht.', min: 0, max: 100, step: 1, unit: '%' },
      ] },
      { id: 'rumble', name: 'Nachgrollen', color: '#ff9d4a', tip: 'Tiefes Rollen hinter dem Schlag, wie im Hardtechno.', off: { rumble: 0 }, knobs: [
        { key: 'rumble', name: 'Stärke', tip: 'Füllt die Lücke bis zur nächsten Kick.', min: 0, max: 100, step: 1, unit: '%' },
      ] },
    ],
    presets: [
      { name: 'Techno', params: { start: 260, fall: 70, tone: 50, len: 330, click: 40, drive: 22, bite: 0, bright: 70, rumble: 0 } },
      { name: 'Deep', params: { start: 140, fall: 90, tone: 44, len: 420, click: 8, drive: 6, bite: 0, bright: 45, rumble: 0 } },
      { name: 'Rumble', params: { start: 380, fall: 70, tone: 48, len: 230, click: 45, drive: 40, bite: 10, bright: 55, rumble: 70 } },
      { name: 'Hardtech', params: { start: 900, fall: 80, tone: 60, len: 260, click: 50, drive: 55, bite: 25, bright: 75, rumble: 0 } },
      { name: 'Schranz', params: { start: 320, fall: 65, tone: 50, len: 320, click: 40, drive: 62, bite: 35, bright: 38, rumble: 35 } },
      { name: 'Rawstyle', params: { start: 750, fall: 140, tone: 55, len: 400, click: 40, drive: 72, bite: 75, bright: 65, rumble: 0 } },
      { name: 'Gabber', params: { start: 500, fall: 60, tone: 62, len: 340, click: 55, drive: 92, bite: 55, bright: 85, rumble: 0 } },
    ],
  },
  clap: {
    name: 'Clap',
    myName: 'Mein Clap',
    cat: 'clap',
    render: renderClap,
    view: 400,
    fit: true,
    peak: 0.7,
    loop: DRUM_LOOP,
    groups: [
      { id: 'hands', name: 'Klatschen', color: '#f15bb5', tip: 'Mehrere Hände ganz kurz hintereinander.', knobs: [
        { key: 'hands', name: 'Hände', tip: 'Eine Hand ist ein Schnipsen, viele sind eine Gruppe.', min: 1, max: 6, step: 1, unit: '×' },
        { key: 'gap', name: 'Abstand', tip: 'Links alle fast gleichzeitig, rechts hört man es rattern.', min: 4, max: 16, step: 0.5, unit: 'ms' },
        { key: 'tone', name: 'Dunkel / hell', tip: 'Links hohle, große Hände, rechts ein heller Knall.', min: 600, max: 3200, step: 10, unit: 'Hz', log: true },
        { key: 'len', name: 'Ausklang', tip: 'Links trocken, rechts zischt der letzte Schlag kurz nach.', min: 40, max: 220, step: 5, unit: 'ms' },
      ] },
      { id: 'dirt', name: 'Dreck', color: '#b48cff', tip: 'Verzerrung. Kratzt und beißt, für Hardtech.', off: { drive: 0 }, knobs: [
        { key: 'drive', name: 'Verzerrung', tip: 'Links sauber, rechts wie durch einen kaputten Lautsprecher.', min: 0, max: 100, step: 1, unit: '%' },
      ] },
      { id: 'room', name: 'Raum', color: '#4aa8ff', tip: 'Leiser Hall dahinter. Der Schlag bleibt knackig.', off: { room: 0 }, knobs: [
        { key: 'room', name: 'Stärke', tip: 'Links direkt am Ohr, rechts in einer Halle.', min: 0, max: 100, step: 1, unit: '%' },
      ] },
    ],
    presets: [
      { name: '909', params: { hands: 4, gap: 9.5, tone: 1100, len: 160, drive: 0, room: 20 } },
      { name: 'Tight', params: { hands: 2, gap: 8, tone: 1700, len: 70, drive: 0, room: 0 } },
      { name: 'Crowd', params: { hands: 6, gap: 6, tone: 1500, len: 100, drive: 10, room: 55 } },
      { name: 'Big', params: { hands: 3, gap: 11, tone: 850, len: 120, drive: 15, room: 85 } },
      { name: 'Schnips', params: { hands: 1, gap: 6, tone: 2500, len: 55, drive: 0, room: 35 } },
      { name: 'Hardtech', params: { hands: 3, gap: 10, tone: 1500, len: 130, drive: 65, room: 15 } },
      { name: 'Gabber', params: { hands: 2, gap: 12, tone: 1250, len: 170, drive: 100, room: 30 } },
    ],
  },
  snare: {
    name: 'Snare',
    myName: 'Meine Snare',
    cat: 'snare',
    render: renderSnare,
    view: 500,
    fit: true,
    peak: 0.7,
    loop: DRUM_LOOP,
    groups: [
      { id: 'noise', name: 'Rauschen', color: '#f78c6b', tip: 'Das „Tschh“, das eine Snare zur Snare macht.', knobs: [
        { key: 'len', name: 'Länge', tip: 'Kurz für schnelle Wirbel, lang zischt nach.', min: 30, max: 400, step: 5, unit: 'ms', log: true },
        { key: 'bright', name: 'Dumpf / hell', tip: 'Links pappig, rechts zischend.', min: 0, max: 100, step: 1, unit: '%' },
      ] },
      { id: 'tone', name: 'Trommel', color: '#ffe14d', tip: 'Der Ton vom Fell. Gibt der Snare Bauch.', off: { tone: 0 }, knobs: [
        { key: 'tone', name: 'Stärke', tip: 'Links nur Rauschen, rechts vor allem Trommel.', min: 0, max: 100, step: 1, unit: '%' },
        { key: 'pitch', name: 'Tonhöhe', tip: 'Links dick und tief, rechts wie auf Holz.', min: 100, max: 900, step: 5, unit: 'Hz', log: true },
        { key: 'zap', name: 'Peng', tip: 'Der Ton fällt von oben herunter, wie ein Laser.', min: 0, max: 100, step: 1, unit: '%' },
      ] },
      { id: 'snap', name: 'Knack', color: '#7ee0a1', tip: 'Der Stock ganz am Anfang.', off: { snap: 0 }, knobs: [
        { key: 'snap', name: 'Stärke', tip: 'Mehr Knack setzt sich gegen harte Kicks durch.', min: 0, max: 100, step: 1, unit: '%' },
      ] },
      { id: 'dirt', name: 'Dreck', color: '#b48cff', tip: 'Verzerrung. Macht sie breit und böse.', off: { drive: 0 }, knobs: [
        { key: 'drive', name: 'Verzerrung', tip: 'Links sauber, rechts Hardcore.', min: 0, max: 100, step: 1, unit: '%' },
      ] },
    ],
    presets: [
      { name: '909', params: { len: 190, bright: 60, tone: 50, pitch: 190, zap: 25, snap: 30, drive: 10 } },
      { name: 'Tight', params: { len: 85, bright: 75, tone: 40, pitch: 230, zap: 15, snap: 50, drive: 5 } },
      { name: 'Fat', params: { len: 240, bright: 35, tone: 85, pitch: 140, zap: 30, snap: 20, drive: 35 } },
      { name: 'Noise', params: { len: 360, bright: 85, tone: 8, pitch: 200, zap: 0, snap: 10, drive: 0 } },
      { name: 'Rimshot', params: { len: 35, bright: 80, tone: 90, pitch: 780, zap: 20, snap: 60, drive: 25 } },
      { name: 'Zap', params: { len: 130, bright: 55, tone: 90, pitch: 170, zap: 95, snap: 20, drive: 30 } },
      { name: 'Hardcore', params: { len: 230, bright: 55, tone: 75, pitch: 210, zap: 50, snap: 60, drive: 85 } },
    ],
  },
  synth: {
    name: 'Synth',
    myName: 'Mein Synth',
    cat: 'synth',
    render: renderNote,
    view: 750,
    fit: true,
    peak: 0.8,
    loop: { alone: RIFF, beat: RIFF, with: [['kick', BEATS, 1], ['openhat', OFFBEATS, 0.5]], withText: 'Kick und Hi-Hat' },
    groups: [
      { id: 'body', name: 'Klang', color: '#5ad1ff', tip: 'Woraus der Ton gemacht ist.', knobs: [
        { key: 'shape', name: 'Rund / scharf', tip: 'Links weich, Mitte hohl, rechts sägend.', min: 0, max: 100, step: 1, unit: '%' },
        { key: 'fat', name: 'Fett', tip: 'Viele leicht schiefe Töne gleichzeitig, wie beim Hoover.', min: 0, max: 100, step: 1, unit: '%' },
        { key: 'chord', name: 'Akkord', tip: 'Ein Klick klingt nach mehreren Tönen: der Rave-Stab.', min: 0, max: 100, step: 1, unit: '%' },
        { key: 'len', name: 'Länge', tip: 'Links kurz gezupft, rechts so lang wie der Ton im Raster.', min: 60, max: 2000, step: 10, unit: 'ms', log: true, top: 'gehalten' },
      ] },
      { id: 'filter', name: 'Filter', color: '#a4e22e', tip: 'Nimmt die Höhen weg, wie eine Tür zum Club.', off: { bright: 100, acid: 0 }, knobs: [
        { key: 'bright', name: 'Dumpf / hell', tip: 'Links Tür zu, rechts Tür auf.', min: 0, max: 100, step: 1, unit: '%' },
        { key: 'acid', name: 'Zwitschern', tip: 'Die Tür geht bei jedem Ton auf und zu. Rechts quietscht es wie Acid.', min: 0, max: 100, step: 1, unit: '%' },
      ] },
      { id: 'move', name: 'Bewegung', color: '#ff9d4a', tip: 'Damit der Ton nicht stillsteht.', off: { slide: 0, wobble: 0 }, knobs: [
        { key: 'slide', name: 'Reinrutschen', tip: 'Der Ton kommt von unten hochgezogen.', min: 0, max: 100, step: 1, unit: '%' },
        { key: 'wobble', name: 'Wackeln', tip: 'Eiert und wabert. Hört man bei langen Tönen.', min: 0, max: 100, step: 1, unit: '%' },
      ] },
      { id: 'dirt', name: 'Dreck', color: '#b48cff', tip: 'Verzerrung. Macht aus Trance Hardcore.', off: { drive: 0 }, knobs: [
        { key: 'drive', name: 'Verzerrung', tip: 'Links sauber, rechts schreit er.', min: 0, max: 100, step: 1, unit: '%' },
      ] },
    ],
    presets: [
      { name: 'Rave-Stab', params: { shape: 100, fat: 45, chord: 90, len: 330, bright: 45, acid: 35, slide: 0, wobble: 0, drive: 10 } },
      { name: 'Hoover', params: { shape: 90, fat: 100, chord: 0, len: 2000, bright: 75, acid: 0, slide: 55, wobble: 12, drive: 20 } },
      { name: 'Acid', params: { shape: 100, fat: 0, chord: 0, len: 420, bright: 22, acid: 90, slide: 0, wobble: 0, drive: 45 } },
      { name: 'Pluck', params: { shape: 75, fat: 25, chord: 0, len: 200, bright: 40, acid: 45, slide: 0, wobble: 0, drive: 0 } },
      { name: 'Supersaw', params: { shape: 100, fat: 85, chord: 30, len: 2000, bright: 90, acid: 0, slide: 0, wobble: 0, drive: 0 } },
      { name: 'Screech', params: { shape: 80, fat: 20, chord: 0, len: 1200, bright: 55, acid: 75, slide: 45, wobble: 35, drive: 90 } },
      { name: 'Orgel', params: { shape: 30, fat: 15, chord: 60, len: 260, bright: 60, acid: 0, slide: 0, wobble: 0, drive: 25 } },
      { name: 'Sirene', params: { shape: 50, fat: 10, chord: 0, len: 2000, bright: 65, acid: 20, slide: 90, wobble: 90, drive: 30 } },
    ],
  },
};

const knobsOf = (kit) => kit.groups.flatMap((g) => g.knobs);

// Werte prüfen und Fehlendes ergänzen. off: Liste der ausgeschalteten Zutaten, ihre Regler-Werte bleiben gemerkt.
export function cleanParams(kitId, params) {
  const kit = KITS[kitId];
  const out = {};
  for (const { key, min, max } of knobsOf(kit)) {
    const v = params?.[key];
    out[key] = Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : kit.presets[0].params[key];
  }
  const off = kit.groups.filter((g) => g.off && Array.isArray(params?.off) && params.off.includes(g.id)).map((g) => g.id);
  if (off.length) out.off = off;
  const from = Number.isFinite(params?.from) ? Math.max(0, params.from) : 0;
  if (from) out.from = from;
  if (Number.isFinite(params?.to)) out.to = Math.max(from + MIN_CUT, params.to);
  return out;
}

// Klang ausrechnen, fertig zugeschnitten: { data, seconds }.
// dur: Länge des Tons in Sekunden, nur bei Synths.
export function renderKit(kitId, params, rate, pitch = 1, len = 1, dur = undefined) {
  const { data, seconds } = renderWhole(kitId, params, rate, pitch, len, dur);
  const cut = cutOf(params, seconds, len);
  if (!cut.from && cut.to === seconds) return { data, seconds };
  const out = data.slice(Math.round(cut.from * rate), Math.round(cut.to * rate));
  const ramp = (sec, at) => {
    const n = Math.min(out.length, Math.round(sec * rate));
    for (let i = 0; i < n; i++) out[at(i)] *= i / n;
  };
  if (cut.from) ramp(FADE_IN, (i) => i);
  if (cut.to < seconds) ramp(FADE_OUT, (i) => out.length - 1 - i);
  return { data: out, seconds: cut.to - cut.from };
}

// Zuschnitt in Sekunden für einen Sound, der ganz `seconds` lang ist. Wird er kürzer oder länger gestellt (len), wandert das Ende mit.
export function cutOf({ from = 0, to = Infinity }, seconds, len = 1) {
  const min = MIN_CUT / 1000;
  const start = Math.max(0, Math.min(from / 1000, seconds - min));
  return { from: start, to: Math.min(seconds, Math.max(start + min, (to / 1000) * len)) };
}

// Ohne Zuschnitt: { data: der ganze Sound, parts: einzelne Zutaten daraus fürs Bild, seconds }.
// pitch und len: Klang-Regler tiefer/höher und kürzer/länger (siehe tune.js), beide als Faktor.
export function renderWhole(kitId, params, rate, pitch = 1, len = 1, dur = undefined) {
  const kit = KITS[kitId];
  const p = { ...params };
  for (const g of kit.groups) if (params.off?.includes(g.id)) Object.assign(p, g.off);
  return kit.render(p, rate, pitch, len, dur);
}

// Zufall, der trotzdem nach der Sorte klingt: irgendwo zwischen zwei Startpunkten, dazu jeder Regler ein bisschen verdreht.
export function randomParams(kitId) {
  const kit = KITS[kitId];
  const pick = () => kit.presets[Math.floor(Math.random() * kit.presets.length)].params;
  const a = pick(), b = pick(), out = {};
  for (const k of knobsOf(kit)) {
    const pos = toPos(k, a[k.key]) + (toPos(k, b[k.key]) - toPos(k, a[k.key])) * Math.random();
    // Regler, die in beiden auf 0 stehen, bleiben meistens dort.
    const jitter = pos === 0 && Math.random() < 0.7 ? 0 : (Math.random() - 0.5) * 0.24;
    out[k.key] = fromPos(k, pos + jitter);
  }
  return cleanParams(kitId, out);
}

// Stellung des Schiebereglers (0 bis 1) und zurück.
export const toPos = (k, v) => (k.log ? Math.log(v / k.min) / Math.log(k.max / k.min) : (v - k.min) / (k.max - k.min));
export function fromPos(k, pos) {
  const x = Math.max(0, Math.min(1, pos));
  const v = k.log ? k.min * Math.pow(k.max / k.min, x) : k.min + (k.max - k.min) * x;
  return Math.round(v / k.step) * k.step;
}

// Wird der Baukasten mit Tönen gespielt statt als Drum-Schlag?
export const playsNotes = (kitId) => KITS[kitId]?.cat === 'synth';
