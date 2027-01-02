// Der Song: Bausteine, Ebenen, Abschnitte und Clips. Wird im Browser gespeichert.
//
// Zeit wird in Schlägen gemessen. 4 Schläge sind 1 Takt, ein Schlag hat 4 Schritte im Raster.
// Es gibt nur eine Sorte Baustein. Er hat Name, Farbe, Länge und Lautstärke und kann gleichzeitig enthalten:
//   - Drum-Schläge (pattern: eine Zeile pro Sound),
//   - Töne (notes: [{ s: Start-Step, p: höher/tiefer, len: Länge in Steps, sound: Klangfarbe, v: Lautstärke (fehlt = 1) }]),
//     Töne dürfen sich überlappen und über das Ende des Bausteins hinaus klingen,
//     len darf krumm sein (z. B. 1.37). fit: Der Ton ist gestaucht. So viele Sekunden wäre er sonst lang, jetzt läuft er so schnell, dass er in len passt,
//     skip: So viele Sekunden seines Anfangs fehlen, gezählt in seinem eigenen Tempo (ungestaucht),
//     ring: nur bei Klang-Dateien auf Tönen. 1 = derselbe Ton noch einmal schneidet ihn nicht ab, 2 = er klingt dazu immer ganz aus, egal wie lang len ist.
//     So klingen Schläge von früher, die jetzt Töne sind (siehe drumsToNotes), genau wie vorher,
//   - hitSizes: eigene Länge einzelner Klang-Dateien ({ smp_1: { 4: { len: 2.5 } } }, in Steps). Dort wird abgeschnitten, mit fit: 1 stattdessen gestaucht.
//     fit unter 1: Nur so viel vom Anfang der Datei ist gestaucht, der Rest ist abgeschnitten (0.5 = die erste Hälfte).
//     skip: Dieser Anteil fehlt am Anfang der Datei,
//   - soundVolumes: Lautstärke pro Drum oder Klangfarbe nur in diesem Baustein ({ kick: 0.6 }, fehlt = 1),
//   - tunes: Klang-Regler pro Sound nur in diesem Baustein ({ kick: { pitch: 3 } }, siehe tune.js),
//   - hitTunes: dasselbe für einzelne Schläge ({ kick: { 4: { hard: 0.5 } } }, die Zahl ist der Step). Ein Ton hat seine Regler direkt dabei (tune),
//   - fx: Effekte über dem ganzen Baustein ({ room: 0.4 }, siehe live-fx.js),
//   - fxCurves: Effekte, die sich im Verlauf des Bausteins ändern ({ filter: [[0, -0.8], [16, 0]] }: Step und Wert). Auch die Lautstärke (volume). Eine Kurve gilt statt des festen Werts in fx,
//   - chain: Kette von Effekten über dem ganzen Baustein, dieselben Glieder wie im Sound-Labor (siehe lab-fx.js). Gerechnet wird sie in prints.js,
//   - hitFx: Effekte einzelner Schläge ({ kick: { 4: { echo: 0.5 } } }). Ein Ton hat seine direkt dabei (fx),
//   - hitVolumes: Lautstärke einzelner Schläge ({ kick: { 4: 0.6 } }, fehlt = 1). Ein Ton hat seine direkt dabei (v),
//   - instruments: welche Instrumente im Editor zu sehen sind (Drum-Zeilen, eigene Sounds und Bass/Synth-Klangfarben),
//   - solo: Kennung eines Sounds. Der Baustein ist entstanden, weil dieser Sound direkt in die Zeitleiste gezogen wurde (siehe soundBaustein).
//     fixed: seine Länge ist selbst gewählt und richtet sich nicht mehr nach dem Sound,
//   - painted: true, wenn ein solcher Baustein eine eigene Farbe hat. Sonst übernimmt er die, die man dem Sound gegeben hat (siehe tintSolos),
//   - andere Bausteine (children: [{ baustein, start in Beats, lane }]). Das sind nur Referenzen,
//     ein Baustein kann also auch Bausteine enthalten, die wieder Bausteine enthalten.
// Alte Songs mit getrennten Sorten (kind 'drum', 'synth', 'kombi') werden beim Laden umgewandelt.
// Eine Ebene ist { id, name }, dazu muted (stumm), closed (eingeklappt) und ihre Effekte (siehe track-fx.js).
// songFx: Effekte über dem ganzen Track, mit denselben Feldern wie an einer Ebene (siehe track-fx.js). Fehlt in gespeicherten Songs, wenn es keine gibt.
// Ein Clip ist eine Referenz auf einen Baustein an einer Stelle in einer Ebene.
// Ändert man den Baustein, ändern sich alle Clips (und alle Kombis) mit, weil sie nur auf ihn zeigen.
// Clips und enthaltene Bausteine dürfen eigene Werte für Lautstärke und Tempo haben (siehe placement.js).
//
// Zusammengerechnet (auch aus allen enthaltenen Bausteinen, mit deren Lautstärke und Tempo):
//   b.hits: alle Drum-Schläge [{ id: Sound, s: Position in Steps, v: Lautstärke, w: Breite im Raster in Steps, tune: Klang-Regler, fx: Effekte, size: eigene Länge { len, fit } }],
//   b.prints: Bausteine darin (oder er selbst), die eine Kette haben: [{ b, id, s, speed, v, fx, len }]. Was von ihnen kommt, trägt sie als `print`.
//     Ist der Klang mit Kette fertig ausgerechnet, wird er statt dieser Schläge und Töne gespielt (siehe player.js),
//   b.resolvedNotes: alle Töne, b.hitsAt und b.notesAt: dieselben, sortiert nach ganzem Step.
// Durch das Tempo können Positionen zwischen zwei Steps liegen (z. B. s = 2.5).

import { EXAMPLE_NAME, exampleSong } from './example-song.js';
import { REMAKE_NAME, superiorMachine } from './superior-machine.js';
import { cleanSections } from './sections.js';
import { PITCH_MIN, PITCH_MAX, cleanTune, combineTunes, farTune, isTuned, lengthFactor, tuneKey } from './tune.js';
import { VOLUME, blockFx, cleanCurves, cleanLiveFx, combineFx, curveVolume, fxKey, paceFx } from './live-fx.js';
import { cleanTrackFx, savedSongFx, songFxFrom } from './track-fx.js';
import { activeLinks, cleanLab } from './lab-fx.js';
import { isNewer, listLibrary, noteTypeOf, soundMeta, waveOf } from './samples.js';
import { KITS, cleanParams } from './kits.js';
import { cleanFx } from './fx.js';
import { cleanProps, clipProps, cutOf, placeBeats, speedOf, volumeOf } from './placement.js';
import { INSTRUMENTS, DRUM_BY_ID, SYNTHS, SYNTH_BY_ID, currentSongSounds, isOpenHat, isSynth, setSongSounds } from './instruments.js';

export const BEATS_PER_BAR = 4;
export const STEPS_PER_BEAT = 4;
export const STEPS_PER_BAR = BEATS_PER_BAR * STEPS_PER_BEAT;

// Länge vom Song. Einstellen muss man sie nirgends, beides rechnet fitLength() aus:
//   songBars: so weit geht der Song, dort hört das Abspielen auf. Ein neuer hat 64 Takte und wächst mit dem, was darin liegt.
//   roomBars: so weit geht die Zeitleiste. Hinter dem Song ist immer Platz zum Weiterbauen. Wird nicht gespeichert.
const EMPTY_BARS = 64;
const SPARE_BARS = 64;
export const MAX_BARS = 2048; // fast eine Stunde bei 150 BPM

const STORE_KEY = 'webaudiotool.song.v2';
const OLD_NAMES_KEY = 'webaudiotool.ebenen';

// Einrasten beim Ziehen: normal auf ganze Takte, mit Shift auf Beats, mit Strg/Alt/Cmd auf einzelne Steps.
export function snapOf(e) {
  if (e && (e.ctrlKey || e.altKey || e.metaKey)) return 1 / STEPS_PER_BEAT;
  if (e && e.shiftKey) return 1;
  return BEATS_PER_BAR;
}

// Beim Klicken wackelt die Hand. Erst ab so vielen Pixeln mit gedrückter Maus gilt es als Ziehen.
const DRAG_PX = 8;

// Beim Anfassen aufrufen, danach bei jeder Bewegung die Funktion, die zurückkommt: { x, y } sagt, in welche Richtung
// schon gezogen wird. Jede zählt für sich, damit etwas beim Ziehen zur Seite nicht in die nächste Ebene rutscht und umgekehrt.
// Einmal losgezogen, folgt es der Maus genau, auch zurück bis zum Anfang.
export function dragStart(x0, y0) {
  const pulled = { x: false, y: false };
  return (x, y) => {
    pulled.x ||= Math.abs(x - x0) >= DRAG_PX;
    pulled.y ||= Math.abs(y - y0) >= DRAG_PX;
    return pulled;
  };
}

// Mögliche Längen in Steps: ab einem Beat bis 16 Takte.
export const LENGTHS = [4, 8, 12, 16, 32, 64, 128, 256];
// Dazu kommt die Länge der Klang-Dateien im Baustein, auf ganze Beats (siehe fitSteps). Mehr geht nicht (30 Sekunden bei 260 BPM passen noch).
const MAX_STEPS = 1024;

// Länge als Text: "1 Beat", "3 Beats", "1 Takt", "4 Takte".
// Bei krummem Tempo (z. B. 3×) sind es keine ganzen Steps: "5,33 Steps".
export function lengthText(steps) {
  steps = tidySteps(steps);
  const beats = steps / STEPS_PER_BEAT;
  if (!Number.isInteger(beats)) return stepsText(steps);
  const bars = steps / STEPS_PER_BAR;
  if (!Number.isInteger(bars)) return `${beats} ${beats === 1 ? 'Beat' : 'Beats'}`;
  return `${bars} ${bars === 1 ? 'Takt' : 'Takte'}`;
}

const tidySteps = (steps) => Math.round(steps * 100) / 100;
const stepsText = (steps) => `${String(steps).replace('.', ',')} ${steps === 1 ? 'Step' : 'Steps'}`;

// Länge mit allen Einheiten: "2 Beats = 8 Steps", "1 Takt = 4 Beats = 16 Steps".
export function lengthFull(steps) {
  steps = tidySteps(steps);
  const beats = steps / STEPS_PER_BEAT;
  const st = stepsText(steps);
  if (!Number.isInteger(beats)) return st;
  const bt = `${beats} ${beats === 1 ? 'Beat' : 'Beats'}`;
  if (beats % BEATS_PER_BAR) return `${bt} = ${st}`;
  return `${lengthText(steps)} = ${bt} = ${st}`;
}

// Position (in Beats ab 0) als Text: "Takt 1", "Takt 1 · Beat 4", "Takt 2 · Beat 1 · Step 3".
export function posText(beat) {
  beat = Math.round(beat * STEPS_PER_BEAT) / STEPS_PER_BEAT; // auf den nächsten Step
  const bar = Math.floor(beat / BEATS_PER_BAR + 1e-9) + 1;
  const inBar = beat - (bar - 1) * BEATS_PER_BAR;
  const beatNo = Math.floor(inBar + 1e-9) + 1;
  const stepNo = Math.round((inBar - (beatNo - 1)) * STEPS_PER_BEAT) + 1;
  if (beatNo === 1 && stepNo === 1) return `Takt ${bar}`;
  return `Takt ${bar} · Beat ${beatNo}${stepNo > 1 ? ` · Step ${stepNo}` : ''}`;
}

// Abstand in Beats als Text: "1 Beat = 4 Steps", "3 Steps", "1 Takt = 4 Beats = 16 Steps".
export function distText(beats) {
  return lengthFull(Math.round(beats * STEPS_PER_BEAT));
}

export const COLORS = ['#ff4d6d', '#f78c6b', '#ffd166', '#ffe8a3', '#06d6a0', '#4cc9f0', '#4895ef', '#9b8cff', '#c77dff', '#f15bb5', '#e6e9f0'];

// ---------- Beispiel-Song ----------

// Raster in Textform: x = Schlag an, . = aus. Leerzeichen dienen nur der Lesbarkeit.
function rows(spec, bars = 1) {
  const steps = bars * STEPS_PER_BAR;
  const pattern = {};
  for (const inst of INSTRUMENTS) {
    const s = (spec[inst.id] || '').replace(/\s/g, '');
    pattern[inst.id] = Array.from({ length: steps }, (_, i) => (s[i % Math.max(1, s.length)] === 'x' ? 1 : 0));
    if (!s) pattern[inst.id].fill(0);
  }
  return { steps, pattern };
}

function demoSong() {
  const bausteine = {
    bumm:   { name: 'Bumm',    color: '#ff4d6d', ...rows({ kick: 'x... x... x... x...' }) },
    hihat:  { name: 'Hi-Hat',  color: '#ffd166', ...rows({ hat: '..x. ..x. ..x. ..xx', openhat: '' }) },
    groove: { name: 'Groove',  color: '#f78c6b', ...rows({
      kick:    'x... x... x... x...',
      clap:    '.... x... .... x...',
      hat:     '..x. ..x. ..x. ..x.',
      openhat: '.... .... .... ...x',
    }) },
    gabber: { name: 'Gabber',  color: '#06d6a0', ...rows({
      gabber:  'x... x... x... x.x.',
      hat:     '..x. ..x. ..x. ..x.',
    }) },
    wirbel: { name: 'Wirbel',  color: '#c77dff', ...rows({
      snare: 'x.x. x.x. x.x. x.x. xxxx xxxx xxxx xxxx',
      kick:  'x... .... x... .... x... .... x... ....',
    }, 2) },
    crash:  { name: 'Anlauf',  color: '#4cc9f0', ...rows({
      kick:    'x... .... .... ....',
      openhat: 'x... .... x... ....',
      clap:    '.... .... .... x.xx',
    }) },
    rumble: { name: 'Rumble', color: '#f15bb5', kind: 'synth', sound: 'rumble', steps: 16, notes: [
      { s: 1, p: 0, len: 3 }, { s: 5, p: 0, len: 3 }, { s: 9, p: 0, len: 3 }, { s: 13, p: 3, len: 3 },
    ] },
    acid:   { name: 'Acid-Linie', color: '#ffe8a3', kind: 'synth', sound: 'acid', steps: 16, notes: [
      { s: 0, p: 0, len: 1 }, { s: 2, p: 12, len: 1 }, { s: 3, p: 0, len: 1 }, { s: 6, p: 3, len: 1 },
      { s: 8, p: 0, len: 2 }, { s: 10, p: 7, len: 1 }, { s: 11, p: 0, len: 1 }, { s: 14, p: 10, len: 1 }, { s: 15, p: 12, len: 1 },
    ] },
    drop:   { name: 'Drop-Paket', color: '#9b8cff', steps: 64, children: [
      { baustein: 'gabber', start: 0, lane: 0 }, { baustein: 'gabber', start: 4, lane: 0 },
      { baustein: 'gabber', start: 8, lane: 0 }, { baustein: 'gabber', start: 12, lane: 0 },
      { baustein: 'groove', start: 0, lane: 1 }, { baustein: 'groove', start: 4, lane: 1 },
      { baustein: 'groove', start: 8, lane: 1 }, { baustein: 'groove', start: 12, lane: 1 },
    ] },
  };

  const tracks = [1, 2, 3, 4, 5].map((n) => ({ id: 'e' + n, name: 'Ebene ' + n }));
  const sections = [
    { name: 'Intro',  from: 0,   to: 16 },
    { name: 'Aufbau', from: 16,  to: 32 },
    { name: 'Drop',   from: 32,  to: 64 },
    { name: 'Pause',  from: 64,  to: 80 },
    { name: 'Drop 2', from: 80,  to: 112 },
    { name: 'Outro',  from: 112, to: 128 },
  ];

  const clips = [];
  const bars = (id) => bausteine[id].steps / STEPS_PER_BAR;
  const repeat = (track, id, from, to) => {
    for (let bar = from; bar + bars(id) <= to; bar += bars(id)) clips.push({ track, baustein: id, start: bar * BEATS_PER_BAR });
  };
  const once = (track, id, bar) => clips.push({ track, baustein: id, start: bar * BEATS_PER_BAR });

  repeat('e1', 'bumm', 0, 16);
  repeat('e2', 'hihat', 8, 16);
  repeat('e1', 'groove', 16, 30);
  once('e3', 'wirbel', 30);
  once('e3', 'crash', 32);
  repeat('e1', 'gabber', 32, 64);
  repeat('e2', 'groove', 40, 64);
  repeat('e2', 'hihat', 64, 76);
  once('e3', 'wirbel', 78);
  once('e3', 'crash', 80);
  repeat('e1', 'drop', 80, 112);
  repeat('e4', 'rumble', 32, 64);
  repeat('e4', 'rumble', 80, 112);
  repeat('e5', 'acid', 48, 64);
  repeat('e5', 'acid', 96, 112);
  repeat('e1', 'bumm', 112, 124);
  repeat('e2', 'hihat', 112, 120);

  return { tempo: 150, songBars: 128, bausteine, tracks, sections, clips, nextId: 1 };
}

// ---------- Laden und Speichern ----------
//
// Mehrere Songs im Browser: eine Liste (Name, zuletzt geändert) unter INDEX_KEY,
// jeder Song selbst unter SONG_PREFIX + id. Der alte Einzel-Song (STORE_KEY) wird beim
// ersten Start automatisch als "Mein Song" übernommen und bleibt als Sicherheitskopie liegen.

const INDEX_KEY = 'webaudiotool.songs.v1';
const SONG_PREFIX = 'webaudiotool.song.';
export const FILE_FORMAT = 'webaudiotool-song';

function readIndex() {
  try {
    const idx = JSON.parse(localStorage.getItem(INDEX_KEY));
    if (idx && Array.isArray(idx.songs)) return idx;
  } catch { /* neu anlegen */ }
  return null;
}
function writeIndex(idx) { localStorage.setItem(INDEX_KEY, JSON.stringify(idx)); }

function songKey(id) { return SONG_PREFIX + id; }

function validData(raw) {
  return !!(raw && typeof raw === 'object' && raw.bausteine && typeof raw.bausteine === 'object'
    && Array.isArray(raw.clips) && Array.isArray(raw.tracks));
}

// Beim ersten Start: Liste anlegen und den bisherigen Song übernehmen (oder den Beispiel-Song).
function ensureIndex() {
  let idx = readIndex();
  if (idx && idx.songs.length) return idx;
  idx = { current: null, songs: [], nextId: 1 };
  let data = null, name = 'Beispiel-Song';
  try {
    const old = JSON.parse(localStorage.getItem(STORE_KEY));
    if (validData(old)) { data = old; name = 'Mein Song'; }
  } catch { /* kaputt: Beispiel */ }
  if (!data) {
    data = demoSong();
    try {
      const names = JSON.parse(localStorage.getItem(OLD_NAMES_KEY) || '{}');
      for (const t of data.tracks) if (names[t.id]) t.name = names[t.id];
    } catch { /* egal */ }
  }
  const id = addToIndex(idx, name, data);
  idx.current = id;
  writeIndex(idx);
  return idx;
}

function addToIndex(idx, name, data) {
  let id;
  do { id = 's' + idx.nextId++; } while (idx.songs.some((s) => s.id === id));
  localStorage.setItem(songKey(id), JSON.stringify(data));
  idx.songs.push({ id, name, updated: Date.now() });
  return id;
}

// Alle Songs, zuletzt geänderter zuerst.
export function listSongs() {
  const idx = ensureIndex();
  return [...idx.songs].sort((a, b) => b.updated - a.updated);
}

export function uniqueName(name) {
  const names = new Set(ensureIndex().songs.map((s) => s.name));
  if (!names.has(name)) return name;
  for (let n = 2; ; n++) if (!names.has(`${name} ${n}`)) return `${name} ${n}`;
}

// Einen Song laden (ohne id: den zuletzt offenen).
export function loadSong(id) {
  const idx = ensureIndex();
  let entry = idx.songs.find((s) => s.id === (id || idx.current)) || idx.songs[0];
  let raw = null;
  try { raw = JSON.parse(localStorage.getItem(songKey(entry.id))); } catch { /* unten */ }
  if (!validData(raw)) raw = demoSong();
  if (idx.current !== entry.id) { idx.current = entry.id; writeIndex(idx); }
  const song = hydrate(raw);
  song.id = entry.id;
  song.name = entry.name;
  return song;
}

// Gespeicherte Form in den Arbeits-Song umwandeln (fehlende Teile ergänzen, Raster ausrechnen).
function hydrate(raw) {
  const song = structuredClone(raw);
  song.tempo = Number.isFinite(song.tempo) ? song.tempo : 150;
  song.songBars = Number.isFinite(song.songBars) && song.songBars > 0 ? song.songBars : 128;
  song.nextId = Number.isFinite(song.nextId) ? song.nextId : 1;
  song.sections = cleanSections(song.sections, song.songBars);
  song.BEATS_PER_BAR = BEATS_PER_BAR;
  // Sounds aus der Bibliothek und eigene Samples zuerst, damit ihre Zeilen in allen Rastern ergänzt werden.
  song.sounds = usedVariants(song);
  song.samples = cleanSamples(song.samples);
  // Liegt so ein Sound in diesem Song noch bei den Drums, bleibt er es, bis drumsToNotes() ihn umziehen kann.
  for (const s of song.samples) if (s.note && hasHits(song, s.id)) delete s.note;
  setSongSounds(song.sounds, song.samples);
  for (const b of Object.values(song.bausteine)) normalize(b);
  tintSolos(song);
  song.clips = song.clips.filter((c) => song.bausteine[c.baustein]).map(cleanProps);
  song.tracks.forEach(cleanTrackFx);
  song.songFx = songFxFrom(song.songFx);
  growSong(song);
  // Sound-Ebene: einzelne Schläge direkt im Song, ohne Baustein. Gespeichert als Liste der Schritte.
  const total = song.roomBars * STEPS_PER_BAR;
  const free = song.free || {};
  song.free = {};
  for (const inst of INSTRUMENTS) {
    const row = new Uint8Array(total);
    for (const s of free[inst.id] || []) if (s >= 0 && s < total) row[s] = 1;
    song.free[inst.id] = row;
  }
  // Eingeklappt, solange man sie nicht selbst aufklappt. Das galt früher umgekehrt (min), deshalb zählt nur open.
  // hidden: Sounds, die man dort ausgeblendet hat. Sie klingen weiter.
  const { pos = 'bottom', big = false, open = false, hidden } = song.soundLane || {};
  song.soundLane = { pos, big, open, hidden: Array.isArray(hidden) ? hidden.filter((id) => typeof id === 'string') : [] };
  // Mixer: Lautstärke pro Sound (1 = normal, 0 bis 1.5) und stummgeschaltete Sounds.
  const vol = song.volumes && typeof song.volumes === 'object' ? song.volumes : {};
  song.volumes = {};
  for (const [id, v] of Object.entries(vol)) if (Number.isFinite(v)) song.volumes[id] = Math.max(0, Math.min(1.5, v));
  const muted = song.muted && typeof song.muted === 'object' ? song.muted : {};
  song.muted = {};
  for (const [id, m] of Object.entries(muted)) if (m) song.muted[id] = true;
  drumsToNotes(song);
  resolveAll(song);
  return song;
}

// Hat ein Sound Schläge im Song, in einem Baustein oder in der Sound-Ebene? Geht mit der gespeicherten Form und dem Arbeits-Song.
function hasHits(song, id) {
  const free = song.free?.[id];
  return Object.values(song.bausteine).some((b) => b.pattern?.[id]?.some((v) => v)) || !!(free instanceof Uint8Array ? free.includes(1) : free?.length);
}

// Labor-Sounds aus einem Bass oder Synth standen früher als Zeile bei den Drums. Jetzt gehören sie ins Ton-Raster: Aus jedem Schlag wird
// ein Ton auf derselben Höhe, der genauso klingt. Wie lang er ist, sagt erst die geladene Klang-Datei. Solange sie fehlt, bleibt alles, wie es ist.
// Gibt true zurück, wenn sich etwas geändert hat.
export function drumsToNotes(song) {
  const library = listLibrary(), moved = [], sec = stepSeconds(song);
  song.samples = song.samples.map((s) => {
    const note = !s.note && noteTypeOf(s, library);
    if (!note || (hasHits(song, s.id) && !waveOf(s.id))) return s;
    moved.push(s.id);
    return { ...s, note };
  });
  if (!moved.length) return false;
  const free = [];
  for (const id of moved) {
    for (const b of Object.values(song.bausteine)) {
      (b.pattern[id] || []).forEach((on, s) => {
        if (!on) return;
        const { pitch = 0, ...rest } = b.hitTunes[id]?.[s] || {}, size = b.hitSizes[id]?.[s];
        const p = Math.max(PITCH_MIN, Math.min(PITCH_MAX, Math.round(pitch))), whole = waveOf(id, hitTune(b, id, s)).seconds;
        b.notes.push({
          s, p, sound: id, len: size ? size.len : whole / sec, ring: size ? 1 : 2,
          ...(size?.fit && { fit: whole * size.fit }), ...(size?.skip && { skip: whole * size.skip }),
          v: b.hitVolumes[id]?.[s], tune: cleanTune({ ...rest, pitch: pitch - p }), fx: b.hitFx[id]?.[s],
        });
      });
      for (const all of [b.pattern, ...HIT_KEYS.map((key) => b[key])]) delete all[id];
    }
    const steps = [...(song.free[id] || [])].flatMap((on, s) => (on ? [s] : []));
    if (steps.length) free.push({ id, steps });
    delete song.free[id];
  }
  setSongSounds(song.sounds, song.samples);
  for (const b of Object.values(song.bausteine)) normalize(b);
  // Töne gibt es in der Sound-Ebene nicht. Was dort lag, kommt als Baustein auf eine eigene Ebene.
  for (const { id, steps } of free) {
    resolveAll(song);
    const key = newBaustein(song, null), b = song.bausteine[key], track = addTrack(song), len = soloSteps(song, id);
    Object.assign(b, { name: SYNTH_BY_ID[id].name, solo: id, steps: len, instruments: [id], notes: [{ s: 0, p: 0, len, sound: id, ring: 2 }] });
    normalize(b);
    for (const s of steps) song.clips.push({ track: track.id, baustein: key, start: s / STEPS_PER_BEAT });
  }
  tintSolos(song);
  resolveAll(song);
  return true;
}

// Arbeits-Song neben dem offenen, z. B. zum Anhören. hydrate() stellt die Sounds auf ihn um, danach geht es zurück auf den offenen Song.
export function hydrateAside(raw) {
  const open = currentSongSounds();
  try { return hydrate(raw); } finally { setSongSounds(...open); }
}

// Takt, an dem der letzte Baustein, Abschnitt oder Schlag der Sound-Ebene aufhört.
export function contentBars(song) {
  let beats = 0;
  for (const c of song.clips) beats = Math.max(beats, c.start + placeBeats(song, c));
  for (const row of Object.values(song.free || {})) {
    // Beim Laden ist es noch die gespeicherte Liste der Schritte. Die liegen alle schon innerhalb von songBars.
    if (row instanceof Uint8Array) beats = Math.max(beats, (row.lastIndexOf(1) + 1) / STEPS_PER_BEAT);
  }
  return Math.max(Math.ceil(beats / BEATS_PER_BAR - 1e-6), song.sections.at(-1)?.to ?? 0);
}

// Reicht der Inhalt über das Ende hinaus, geht der Song bis dorthin (auf 8 Takte gerundet). Dahinter kommt der freie Platz.
function growSong(song) {
  const content = contentBars(song);
  if (content > song.songBars) song.songBars = Math.ceil(content / 8) * 8;
  song.songBars = Math.min(MAX_BARS, song.songBars);
  song.roomBars = Math.min(MAX_BARS, Math.max(song.roomBars || 0, song.songBars + SPARE_BARS));
}

// Nach jeder Änderung: Song und Zeitleiste an den Inhalt anpassen. Ist hinten etwas weggefallen, wird der Song wieder kürzer.
export function fitLength(song) {
  song.songBars = Math.min(song.songBars, EMPTY_BARS);
  growSong(song);
  const total = song.roomBars * STEPS_PER_BAR;
  for (const [id, row] of Object.entries(song.free)) {
    if (row.length >= total) continue;
    song.free[id] = new Uint8Array(total);
    song.free[id].set(row);
  }
}

const isVariant = (id) => Object.hasOwn(DRUM_BY_ID, id) && !DRUM_BY_ID[id].core;

// Drum-Varianten aus der Sound-Bibliothek, die zum Song gehören: die gemerkten und alle, die irgendwo vorkommen.
function usedVariants(song) {
  const ids = new Set(Array.isArray(song.sounds) ? song.sounds : []);
  for (const b of Object.values(song.bausteine)) {
    for (const id of [...(Array.isArray(b.instruments) ? b.instruments : []), ...Object.keys(b.pattern || {})]) ids.add(id);
  }
  for (const id of Object.keys(song.free || {})) ids.add(id);
  return [...ids].filter(isVariant);
}

const isBuiltIn = (id) => Object.hasOwn(DRUM_BY_ID, id) || (Object.hasOwn(SYNTH_BY_ID, id) && !SYNTH_BY_ID[id].custom);

function cleanSamples(list) {
  const seen = new Set();
  const out = [];
  const library = listLibrary();
  for (let s of Array.isArray(list) ? list : []) {
    if (!s || typeof s.id !== 'string' || !/^smp_[a-z0-9]+$/.test(s.id) || seen.has(s.id)) continue;
    seen.add(s.id);
    // Im Baukasten oder als Aufnahme geändert, während ein anderer Song offen war.
    const latest = library.find((x) => x.id === s.id);
    if (latest && isNewer(latest, s)) s = latest;
    const kit = Object.hasOwn(KITS, s.kit) ? s.kit : undefined;
    const edited = Number.isFinite(s.edited) ? s.edited : 0;
    out.push(soundMeta({
      id: s.id,
      name: String(s.name || 'Sample').slice(0, 24),
      peak: Number.isFinite(s.peak) ? s.peak : 0.85,
      decay: Number.isFinite(s.decay) ? s.decay : 8,
      color: latest?.color || s.color, // gilt in allen Songs, also zählt die Bibliothek
      base: isBuiltIn(s.base) ? s.base : undefined,
      tune: cleanTune(s.tune),
      ...(kit && { kit, params: cleanParams(kit, s.params), edited }),
      ...(!kit && !s.lab && s.fx && { fx: cleanFx(s.fx), edited }),
      ...(!kit && s.lab && { lab: cleanLab(s.lab), note: s.note, edited }),
    }));
  }
  return out;
}

// ---------- Sounds im Song: eigene Samples und Drum-Varianten aus der Bibliothek ----------

// Neues Sample in den Song nehmen. In einen Baustein kommt es erst mit addInstrument().
export function addSampleSound(song, meta) {
  song.samples.push(meta);
  soundAdded(song, meta.id);
}

// Dasselbe für eine Drum-Variante. Feste Drums sind immer da, Bass und Synth braucht man nicht anzumelden.
export function addVariant(song, id) {
  if (!isVariant(id) || song.sounds.includes(id)) return;
  song.sounds.push(id);
  soundAdded(song, id);
}

function soundAdded(song, id) {
  setSongSounds(song.sounds, song.samples);
  for (const b of Object.values(song.bausteine)) normalize(b);
  if (!isSynth(id)) song.free[id] = new Uint8Array(song.roomBars * STEPS_PER_BAR);
  resolveAll(song);
}

// Im Baukasten geänderten Sound auch im Song auf den neuen Stand bringen.
export function updateSampleSound(song, meta) {
  const i = song.samples.findIndex((x) => x.id === meta.id);
  if (i < 0) return;
  song.samples[i] = meta;
  setSongSounds(song.sounds, song.samples);
  resolveAll(song);
}

export function renameSampleSound(song, id, name) {
  const s = song.samples.find((x) => x.id === id);
  if (!s) return;
  const old = s.name;
  s.name = name.slice(0, 24);
  for (const b of Object.values(song.bausteine)) if (b.solo === id && b.name === old) b.name = s.name;
  setSongSounds(song.sounds, song.samples);
}

export function colorSampleSound(song, id, color) {
  const s = song.samples.find((x) => x.id === id);
  if (!s) return;
  s.color = color;
  setSongSounds(song.sounds, song.samples);
  tintSolos(song);
}

// Ein Sound direkt in der Zeitleiste hat dort die Farbe, die man dem Sound gegeben hat.
function tintSolos(song) {
  const colors = new Map(song.samples.map((s) => [s.id, s.color]));
  for (const b of Object.values(song.bausteine)) if (!b.painted && isSolo(b)) b.color = colors.get(b.solo) || b.color;
}

// Einem Baustein selbst eine Farbe geben.
export function paintBaustein(b, color) {
  b.color = color;
  if (b.solo) b.painted = true;
}

// Sample oder Variante aus dem Song nehmen: auch alle Schläge in allen Bausteinen und in der Sound-Ebene.
export function removeSongSound(song, id) {
  // Bausteine, die nur aus diesem Sound bestehen, wären danach leer.
  for (const [key, b] of Object.entries(song.bausteine)) if (b.solo === id && isSolo(b)) deleteBaustein(song, key);
  song.samples = song.samples.filter((x) => x.id !== id);
  song.sounds = song.sounds.filter((x) => x !== id);
  setSongSounds(song.sounds, song.samples);
  for (const b of Object.values(song.bausteine)) {
    delete b.pattern[id];
    delete b.soundVolumes[id];
    delete b.tunes[id];
    delete b.hitTunes[id];
    delete b.hitFx[id];
    delete b.hitSizes[id];
    delete b.hitVolumes[id];
    b.notes = b.notes.filter((n) => n.sound !== id);
    b.instruments = b.instruments.filter((x) => x !== id);
  }
  delete song.free[id];
  delete song.volumes[id];
  delete song.muted[id];
  resolveAll(song);
}

// Ist ein Sound in diesem Song? Bass und Synth, sobald ein Baustein sie hat.
export function inSong(song, id) {
  if (SYNTH_BY_ID[id]) return Object.values(song.bausteine).some((b) => b.instruments.includes(id));
  return INSTRUMENTS.some((i) => i.id === id);
}

// Wie oft kommt jeder Sound im Song dran? Map id -> Anzahl der Schläge und Töne in der ganzen Zeitleiste.
// Bausteine zählen so oft, wie sie dort liegen, gekürzte nur mit ihrem Ausschnitt. Braucht das zusammengerechnete Raster (resolveAll).
export function soundCounts(song) {
  const counts = new Map();
  const add = (id) => counts.set(id, (counts.get(id) || 0) + 1);
  for (const clip of song.clips) {
    const b = song.bausteine[clip.baustein];
    if (!b) continue;
    const { from, to } = cutOf(song, clip);
    const inside = (x) => x.s >= from && x.s < to;
    for (const h of b.hits) if (inside(h)) add(h.id);
    for (const n of b.resolvedNotes) if (inside(n)) add(n.sound);
  }
  for (const [id, row] of Object.entries(song.free)) for (const on of row) if (on) add(id);
  return counts;
}

// Arbeits-Song in die speicherbare Form bringen (ohne ausgerechnete Werte).
function serialize(song) {
  const bausteine = {};
  for (const [id, b] of Object.entries(song.bausteine)) {
    // symbol: Emoji aus alten Songs. Wird nicht mehr angezeigt, bleibt aber in den Daten.
    const base = { name: b.name, symbol: b.symbol, color: b.color };
    if (b.volume !== 1) base.volume = b.volume;
    if (b.solo) base.solo = b.solo;
    if (b.fixed) base.fixed = true;
    if (b.solo && b.painted) base.painted = true;
    bausteine[id] = { ...base, steps: b.steps, instruments: b.instruments };
    // Nur gespeicherte Drum-Zeilen, in denen etwas angeklickt ist.
    const pattern = {};
    for (const [k, row] of Object.entries(b.pattern)) if (row.some((v) => v)) pattern[k] = row;
    if (Object.keys(pattern).length) bausteine[id].pattern = pattern;
    if (b.notes.length) bausteine[id].notes = b.notes;
    if (Object.keys(b.soundVolumes).length) bausteine[id].soundVolumes = b.soundVolumes;
    if (Object.keys(b.tunes).length) bausteine[id].tunes = b.tunes;
    if (Object.keys(b.hitTunes).length) bausteine[id].hitTunes = b.hitTunes;
    if (b.fx) bausteine[id].fx = b.fx;
    if (b.fxCurves) bausteine[id].fxCurves = b.fxCurves;
    if (b.chain) bausteine[id].chain = b.chain;
    if (Object.keys(b.hitFx).length) bausteine[id].hitFx = b.hitFx;
    if (Object.keys(b.hitSizes).length) bausteine[id].hitSizes = b.hitSizes;
    if (Object.keys(b.hitVolumes).length) bausteine[id].hitVolumes = b.hitVolumes;
    if (b.children.length) bausteine[id].children = b.children;
  }
  return {
    tempo: song.tempo, songBars: song.songBars, nextId: song.nextId,
    bausteine, tracks: song.tracks, songFx: savedSongFx(song.songFx), sections: song.sections,
    clips: song.clips.map((c) => ({ track: c.track, baustein: c.baustein, start: c.start, ...clipProps(c) })),
    free: Object.fromEntries(Object.entries(song.free).map(([id, row]) => [id, [...row.keys()].filter((i) => row[i])])),
    soundLane: song.soundLane,
    volumes: song.volumes, muted: song.muted,
    sounds: song.sounds, samples: song.samples,
  };
}

// Stand des Songs als Text, zum Rückgängig machen. Von eigenen Sounds steht nur die id darin: Wie sie klingen und heißen,
// gehört zur Sound-Bibliothek und gilt für alle Songs.
export function snapshot(song) {
  return JSON.stringify({ name: song.name, ...serialize(song), samples: song.samples.map((s) => s.id) });
}

// Zurück zum Arbeits-Song. samples: Map mit allen eigenen Sounds, id -> Eintrag.
export function fromSnapshot(text, id, samples) {
  const { name, ...raw } = JSON.parse(text);
  raw.samples = raw.samples.map((sid) => samples.get(sid)).filter(Boolean);
  return Object.assign(hydrate(raw), { id, name });
}

export function saveSong(song) {
  const idx = ensureIndex();
  const entry = idx.songs.find((s) => s.id === song.id);
  if (!entry) return; // Song wurde inzwischen gelöscht
  localStorage.setItem(songKey(song.id), JSON.stringify(serialize(song)));
  entry.updated = Date.now();
  entry.name = song.name;
  idx.current = song.id;
  writeIndex(idx);
}

function emptySong() {
  return {
    tempo: 150, songBars: EMPTY_BARS, nextId: 1, bausteine: {}, clips: [], sections: [],
    tracks: [1, 2, 3, 4, 5].map((n) => ({ id: 'e' + n, name: 'Ebene ' + n })),
  };
}

// Neuen Song anlegen: 'empty', 'demo', 'example' (der Beispiel-Track aus der Referenz), 'remake' (der nachgebaute echte Track) oder eine Kopie von `from` (Arbeits-Song). Gibt die id zurück.
export function createSong(kind, from) {
  const idx = ensureIndex();
  let data, name;
  if (kind === 'copy') { data = serialize(from); name = uniqueName(from.name + ' Kopie'); }
  else if (kind === 'demo') { data = demoSong(); name = uniqueName('Beispiel-Song'); }
  else if (kind === 'example') { data = exampleSong(); name = uniqueName(EXAMPLE_NAME); }
  else if (kind === 'remake') { data = superiorMachine(); name = uniqueName(REMAKE_NAME); }
  else { data = emptySong(); name = uniqueName('Neuer Song'); }
  const id = addToIndex(idx, name, data);
  writeIndex(idx);
  return id;
}

// Song löschen. Gibt die id des Songs zurück, der danach offen sein soll.
export function deleteSong(id) {
  const idx = ensureIndex();
  idx.songs = idx.songs.filter((s) => s.id !== id);
  localStorage.removeItem(songKey(id));
  if (!idx.songs.length) {
    const nid = addToIndex(idx, 'Neuer Song', emptySong());
    idx.current = nid;
  } else if (idx.current === id) {
    idx.current = [...idx.songs].sort((a, b) => b.updated - a.updated)[0].id;
  }
  writeIndex(idx);
  return idx.current;
}

// ---------- Export und Import als Datei ----------

// sampleData: { id: Base64 } mit den Klang-Dateien der eigenen Samples, damit die Datei vollständig ist.
export const exportSong = (song, sampleData) => JSON.stringify(songFile(song, sampleData), null, 1);

export function songFile(song, sampleData = {}) {
  return {
    format: FILE_FORMAT, version: 1, app: 'WebAudioTool',
    name: song.name, exported: new Date().toISOString(),
    song: serialize(song),
    sampleData,
  };
}

// Inhalt einer Song-Datei lesen. Auch aus einem Feedback-Export (feedback.js), dort steckt der Song in einem JSON-Block.
export function parseSongFile(text) {
  const block = text.match(/^```json\r?\n(.*)\r?\n```/m);
  return JSON.parse(block ? block[1] : text);
}

// Datei-Inhalt prüfen und als neuen Song anlegen. Wirft einen Fehler mit verständlicher Meldung.
export function importSong(text, fallbackName = 'Import') {
  let file;
  try { file = parseSongFile(text); } catch { throw new Error('Die Datei ist kein gültiger Song (kein JSON).'); }
  // Auch einen "nackten" Song ohne Hülle akzeptieren.
  const data = file && file.format === FILE_FORMAT ? file.song : file;
  if (!validData(data)) throw new Error('In der Datei steckt kein Song von diesem Tool.');
  try { hydrateAside(data); } catch { throw new Error('Der Song in der Datei ist beschädigt.'); }
  const name = uniqueName(String((file && file.format === FILE_FORMAT && file.name) || fallbackName).trim().slice(0, 80) || 'Import');
  const idx = ensureIndex();
  const id = addToIndex(idx, name, data);
  writeIndex(idx);
  return id;
}

// Fehlende Zeilen ergänzen und abgeleitete Werte (Länge in Takten) berechnen.
// Das zusammengerechnete Raster und die Vorschau-Kurve macht resolveAll().
export function normalize(b) {
  // Alte Sorten umwandeln: ein Synth-Baustein hatte eine Klangfarbe für alle Töne.
  if (b.kind === 'synth' && Array.isArray(b.notes)) b.notes = b.notes.map((n) => ({ ...n, sound: n.sound || b.sound }));
  const old = b.kind;
  delete b.kind;
  delete b.sound;
  if (typeof b.solo !== 'string') delete b.solo;
  if (!(Number.isInteger(b.steps) && b.steps >= 4 && b.steps <= MAX_STEPS)) b.steps = old === 'kombi' ? 64 : 16;
  if (b.steps % STEPS_PER_BEAT) b.steps = LENGTHS.reduce((best, l) => (Math.abs(l - b.steps) < Math.abs(best - b.steps) ? l : best), LENGTHS[0]);
  b.pattern = b.pattern || {};
  for (const inst of INSTRUMENTS) {
    const row = b.pattern[inst.id] || [];
    b.pattern[inst.id] = Array.from({ length: b.steps }, (_, i) => (row[i] ? 1 : 0));
  }
  b.notes = cleanNotes(b.notes, b.steps);
  b.children = b.children || [];
  for (const c of b.children) {
    c.start = c.start || 0;
    c.lane = c.lane || 0;
    cleanProps(c);
  }
  b.instruments = cleanInstruments(b);
  const levels = b.soundVolumes && typeof b.soundVolumes === 'object' ? b.soundVolumes : {};
  b.soundVolumes = {};
  for (const id of b.instruments) {
    const v = cleanLevel(levels[id]);
    if (v !== 1) b.soundVolumes[id] = v;
  }
  const tunes = b.tunes || {}, hitTunes = b.hitTunes || {}, hitFx = b.hitFx || {}, hitSizes = b.hitSizes || {}, hitVolumes = b.hitVolumes || {};
  b.tunes = {};
  b.hitTunes = {};
  b.hitFx = {};
  b.hitSizes = {};
  b.hitVolumes = {};
  b.fx = cleanLiveFx(b.fx);
  if (!b.fx) delete b.fx;
  b.fxCurves = cleanCurves(b.fxCurves, b.steps);
  if (!b.fxCurves) delete b.fxCurves;
  setChain(b, b.chain);
  for (const id of b.instruments) {
    const t = cleanTune(tunes[id]);
    if (t) b.tunes[id] = t;
    if (SYNTH_BY_ID[id]) continue;
    // Regler, Effekte und Längen einzelner Schläge verschwinden mit dem Schlag.
    const single = (all, clean) => Object.entries(all[id] || {}).filter(([s]) => b.pattern[id][s]).map(([s, x]) => [s, clean(x)]).filter(([, x]) => x);
    const levels = single(hitVolumes, (v) => [cleanLevel(v)]).filter(([, [v]]) => v !== 1).map(([s, [v]]) => [s, v]);
    if (levels.length) b.hitVolumes[id] = Object.fromEntries(levels);
    const own = single(hitTunes, cleanTune), ownFx = single(hitFx, cleanLiveFx), sizes = single(hitSizes, cleanSize);
    if (own.length) b.hitTunes[id] = Object.fromEntries(own);
    if (ownFx.length) b.hitFx[id] = Object.fromEntries(ownFx);
    if (sizes.length) b.hitSizes[id] = Object.fromEntries(sizes);
  }
  // Lautstärke des Bausteins (1 = normal, 0 bis 1.5). Gilt für alles darin und an jeder Stelle, an der er vorkommt.
  b.volume = Number.isFinite(b.volume) ? Math.max(0, Math.min(1.5, b.volume)) : 1;
  b.bars = b.steps / STEPS_PER_BAR;
  return b;
}

// Kette des ganzen Bausteins setzen. Ohne Glieder steht nichts davon im Song.
export function setChain(b, chain) {
  const { chain: clean } = cleanLab({ chain });
  if (clean.length) b.chain = clean; else delete b.chain;
}

// Die Glieder, die gerade zu hören sind. trial: Kette zum Probehören, sie wird nirgends gespeichert.
export const heardChain = (b) => activeLinks(b.trial || b.chain);

// Der fertige Klang eines Bausteins mit Kette in diesem Tempo, oder undefined (siehe prints.js).
// Einer mit anderer Länge (anderes Tempo vom Song) passt nicht mehr ins Raster.
export const pace = (speed) => Math.round(speed * 1e6) / 1e6;
export function printOf(b, speed, stepSec) {
  const print = b.printed?.get(pace(speed));
  return printFits(print, b, speed, stepSec) ? print : undefined;
}
export const printFits = (print, b, speed, stepSec) => !!print?.buffer && Math.abs(print.seconds - (b.steps * stepSec) / speed) < 1e-3;

// Ein Baustein als Ganzes fertig ausgerechnet (ein Eintrag von b.prints). Seine Lautstärke und Volume-Kurve kommen erst beim Abspielen dazu.
export function ownPrint(b, id) {
  const volume = b.fxCurves?.[VOLUME.key];
  return { b, id, s: 0, speed: 1, v: b.volume, len: b.steps, fx: volume && { curves: [{ key: VOLUME.key, points: volume, at: 0, rate: 1 }] } };
}

// Lautstärke eines Tons, einer Drum oder einer Klangfarbe: 0 bis 1.5, alles Ungültige ist normal laut (1).
export const MAX_LEVEL = 1.5;
function cleanLevel(v) { return Number.isFinite(v) ? Math.max(0, Math.min(MAX_LEVEL, v)) : 1; }

// Längen dürfen krumm sein. Tausendstel Steps sind feiner, als man hören kann.
const MIN_LEN = 0.05;
const cleanLen = (len) => Math.max(MIN_LEN, Math.round(len * 1000) / 1000);
const cleanPart = (v) => (v > 0 && v < 0.9999 ? Math.max(1e-6, Math.round(v * 1e6) / 1e6) : 1);
function cleanSize(size) {
  if (!(size?.len > 0)) return undefined;
  const skip = size.skip > 1e-4 && size.skip < 1 ? cleanPart(size.skip) : 0;
  return { len: Math.min(MAX_STEPS, cleanLen(size.len)), ...(size.fit && { fit: cleanPart(size.fit) }), ...(skip && { skip }) };
}

// Einen Ton früher enden lassen. Ein gestauchter bleibt dabei so schnell, wie er war.
function shorten(n, len) {
  if (len >= n.len) return n;
  return { ...n, len, ...(n.fit && { fit: (n.fit * len) / n.len }) };
}

export const noteLevel = (n) => n.v ?? 1;
export const soundLevel = (b, id) => b.soundVolumes[id] ?? 1;

// Klang-Regler, wie ein Schlag oder Ton wirklich klingt: die der Spur und seine eigenen zusammen.
export const hitTune = (b, id, s) => combineTunes(b.tunes[id], farTune(b.hitTunes[id]?.[s]));
export const noteTune = (b, n) => combineTunes(b.tunes[n.sound], n.tune);

// Lautstärke eines einzelnen Schlags.
export const hitLevel = (b, id, s) => b.hitVolumes[id]?.[s] ?? 1;

// Was einzelne Schläge für sich haben können: { Sound: { Step: … } }. Zieht ein Schlag um, zieht das alles mit.
export const HIT_KEYS = ['hitTunes', 'hitFx', 'hitSizes', 'hitVolumes'];

// Höhe eines einzelnen Schlags, 0 = Grundton. Sie steht bei seinen Klang-Reglern (höher/tiefer).
export const hitPitch = (b, id, s) => b.hitTunes[id]?.[s]?.pitch ?? 0;

// Klang-Regler eines einzelnen Schlags setzen (undefined = Original). Bei einer gestauchten Klang-Datei bestimmt ihre Länge, wie hoch sie klingt.
// Wird so ein Schlag höher, wird er deshalb auch kürzer, wie bei einer Schallplatte.
export function setHitTune(b, id, s, tune) {
  const old = hitPitch(b, id, s), own = (b.hitTunes[id] ||= {}), size = b.hitSizes[id]?.[s];
  if (tune) own[s] = tune; else delete own[s];
  if (size?.fit) size.len *= Math.pow(2, (old - (tune?.pitch || 0)) / 12);
  if (!Object.keys(own).length) delete b.hitTunes[id];
}

// Dasselbe für Effekte: die des ganzen Bausteins und die eigenen zusammen.
export const hitFx = (b, id, s) => combineFx(blockFx(b, s), b.hitFx[id]?.[s]);
export const noteFx = (b, n) => combineFx(blockFx(b, n.s), n.fx);

// Welche Instrumente zeigt der Editor? Alles, was benutzt wird, ist immer dabei, dazu das selbst Hinzugefügte.
// Neue Bausteine haben eine leere Liste. Alte Songs (ohne Liste) bekommen die festen Drums, außer ein Baustein besteht nur aus Tönen oder Bausteinen.
function cleanInstruments(b) {
  const used = usedInstruments(b);
  let listed = b.instruments;
  if (!Array.isArray(listed)) {
    const drums = INSTRUMENTS.some((i) => used.has(i.id)) || (!b.notes.length && !b.children.length);
    listed = drums ? INSTRUMENTS.filter((i) => i.core).map((i) => i.id) : [];
  }
  const keep = new Set([...listed, ...used]);
  return [...INSTRUMENTS, ...SYNTHS].map((i) => i.id).filter((id) => keep.has(id));
}

function usedInstruments(b) {
  const used = new Set(b.notes.map((n) => n.sound));
  for (const inst of INSTRUMENTS) if (b.pattern[inst.id].some((v) => v)) used.add(inst.id);
  return used;
}

// Wie viele Schläge oder Töne hat ein Instrument in diesem Baustein?
export function instrumentUses(b, id) {
  if (SYNTH_BY_ID[id]) return b.notes.filter((n) => n.sound === id).length;
  return (b.pattern[id] || []).filter((v) => v).length;
}

// Neue offene Hi-Hats klingen aus. Nur beim Hinzufügen, damit die in gespeicherten Songs bleiben, wie sie sind.
function ringOut(b, id) {
  if (isOpenHat(id)) b.tunes = { ...b.tunes, [id]: { ring: true } };
}

export function addInstrument(b, id) {
  if (!b.instruments.includes(id)) {
    b.instruments.push(id);
    ringOut(b, id);
  }
  normalize(b);
}

// Instrument aus einem Baustein nehmen, mit allen seinen Schlägen oder Tönen darin. Andere Bausteine bleiben, wie sie sind.
// Ein eigener Sound oder eine Variante, die danach nichts mehr im Song benutzt, verschwindet auch aus dem Song (nicht aus der Bibliothek).
export function removeInstrument(song, b, id) {
  b.instruments = b.instruments.filter((x) => x !== id);
  b.notes = b.notes.filter((n) => n.sound !== id);
  delete b.pattern[id];
  normalize(b);
  // Auch bei Bass und Synth aus der Bibliothek bleibt keine unsichtbare Mixer-Einstellung zurück.
  if (SYNTH_BY_ID[id] && !SYNTH_BY_ID[id].core && !inSong(song, id)) {
    delete song.volumes[id];
    delete song.muted[id];
  }
  if (isOrphan(song, id)) removeSongSound(song, id);
  else resolveAll(song);
}

// Gehört der Sound zum Song, ohne dass ihn ein Baustein oder die Sound-Ebene hat?
const isOrphan = (song, id) => (song.sounds.includes(id) || song.samples.some((s) => s.id === id))
  && !Object.values(song.bausteine).some((b) => b.instruments.includes(id))
  && !song.free[id]?.some((v) => v);

// Leere Zeilen eines Sounds aus allen Bausteinen nehmen. Wo er Schläge oder Töne hat, bleibt alles, wie es ist.
// Gibt zurück, ob sich am Song etwas geändert hat.
export function removeEmptyRows(song, id) {
  const empty = Object.values(song.bausteine).filter((b) => b.instruments.includes(id) && !instrumentUses(b, id));
  for (const b of empty) removeInstrument(song, b, id);
  if (!isOrphan(song, id)) return empty.length > 0;
  removeSongSound(song, id); // stand nur noch in der Sound-Ebene, ohne Schläge
  return true;
}

// Töne aufräumen: nur gültige, nach Start sortiert. Verschiedene Töne dürfen sich überlappen und übers Ende hinaus klingen.
// Nur derselbe Ton (gleiche Klangfarbe, gleiche Höhe) endet, wo er neu angeschlagen wird, wie eine Taste am Klavier.
const MAX_NOTE = LENGTHS.at(-1);
export function cleanNotes(notes, steps) {
  const byStart = new Map();
  for (const n of Array.isArray(notes) ? notes : []) {
    const s = Math.round(n && n.s), p = Math.round(n && n.p), len = n?.len > 0 ? n.len : 1;
    const sound = n && SYNTH_BY_ID[n.sound] ? n.sound : SYNTHS[0].id;
    if (!(s >= 0 && s < steps) || !(p >= PITCH_MIN && p <= PITCH_MAX)) continue;
    const note = { s, p, len: cleanLen(len), sound };
    if (n.fit > 0 && n.fit < Infinity) note.fit = Math.round(n.fit * 1e4) / 1e4;
    if (n.skip >= 5e-4 && n.skip < Infinity) note.skip = Math.round(n.skip * 1e4) / 1e4;
    if ((n.ring === 1 || n.ring === 2) && SYNTH_BY_ID[sound].file) note.ring = n.ring;
    const v = cleanLevel(n.v);
    if (v !== 1) note.v = v;
    const tune = cleanTune(n.tune);
    if (tune) note.tune = tune;
    const fx = cleanLiveFx(n.fx);
    if (fx) note.fx = fx;
    byStart.set(`${sound}|${p}|${s}`, note);
  }
  const out = [...byStart.values()].sort((a, b) => a.s - b.s);
  out.forEach((n, i) => {
    const next = out.slice(i + 1).find((m) => m.sound === n.sound && m.p === n.p);
    Object.assign(n, shorten(n, next && !n.ring ? next.s - n.s : MAX_NOTE));
  });
  return out;
}

// Länge ändern. Drum-Raster: beim Verlängern wird das Vorhandene wiederholt, beim Kürzen abgeschnitten.
// Kombi: Teile hinter dem Ende bleiben gespeichert, klingen aber nicht (bis man wieder verlängert).
// Länge ändern. Schläge und Töne: beim Verlängern wird das Vorhandene wiederholt, beim Kürzen abgeschnitten.
// Effekt-Kurven ziehen sich mit in die Länge, damit ein Verlauf weiter über den ganzen Baustein geht.
// Enthaltene Bausteine hinter dem Ende bleiben gespeichert, klingen aber nicht (bis man wieder verlängert).
// once(id, s, Ton): true für Schläge und Töne, die sich beim Verlängern nicht wiederholen.
export function setLength(b, steps, once = () => false) {
  const old = b.steps;
  const notes = [];
  for (let off = 0; off < steps; off += old) {
    for (const n of b.notes) if (off + n.s < steps && !(off && once(n.sound, n.s, n))) notes.push({ ...(steps < old ? shorten(n, steps - n.s) : n), s: off + n.s });
  }
  b.notes = notes;
  for (const inst of INSTRUMENTS) {
    const row = b.pattern[inst.id];
    b.pattern[inst.id] = Array.from({ length: steps }, (_, i) => (i >= old && once(inst.id, i % old) ? 0 : row[i % old]));
  }
  for (const all of HIT_KEYS.map((key) => b[key])) {
    for (const [id, single] of Object.entries(all)) {
      all[id] = Object.fromEntries(Array.from({ length: steps }, (_, i) => [i, single[i % old]]).filter(([, t]) => t !== undefined));
    }
  }
  for (const points of Object.values(b.fxCurves || {})) for (const p of points) p[0] *= steps / old;
  b.steps = steps;
  if (b.solo) b.fixed = true;
  normalize(b);
}

export const stepSeconds = (song) => 60 / song.tempo / STEPS_PER_BEAT;

// Kurve eines Schlags, so lang, wie er wirklich klingt (siehe waveOf). speed: so viel mal so schnell läuft er, wenn er gestaucht ist. null, wenn er keine geladene Klang-Datei ist.
export function hitWave(song, { id, tune, size }) {
  const wave = waveOf(id, tune);
  if (!wave || !size) return wave;
  const seconds = size.len * stepSeconds(song), gone = wave.seconds * (size.skip || 0);
  if (!size.fit) return { ...wave, seconds: Math.min(wave.seconds - gone, seconds), level: (from, to) => wave.level(gone + from, gone + to) };
  const speed = (wave.seconds * size.fit) / seconds;
  return { seconds, speed, level: (from, to) => wave.level(gone + from * speed, gone + to * speed) };
}

// Dasselbe für einen Ton mit einer Klang-Datei. Höher heißt schneller, gestaucht auch.
export function noteWave(song, n) {
  const wave = SYNTH_BY_ID[n.sound]?.file && waveOf(n.sound, combineTunes(n.tune, { pitch: n.p, far: true }));
  if (!wave) return null;
  const dur = n.len * stepSeconds(song), speed = n.fit ? n.fit / dur : 1, gone = n.skip || 0;
  const rest = Math.max(0, wave.seconds - gone) / speed;
  return { seconds: n.ring === 2 ? rest : Math.min(rest, dur), level: (from, to) => wave.level(gone + from * speed, gone + to * speed) };
}

// So lang müsste der Baustein sein, damit alle Klang-Dateien darin ausklingen, auf ganze Beats aufgerundet. null, wenn keine darin ist.
// Zählt auch die aus enthaltenen Bausteinen mit. Braucht das zusammengerechnete Raster (resolveAll).
export function fitSteps(song, b) {
  let beats = 0;
  for (const h of [...b.hits, ...b.resolvedNotes]) {
    const wave = h.sound ? noteWave(song, h) : hitWave(song, h);
    if (!wave) continue;
    const end = h.s + wave.seconds / stepSeconds(song);
    beats = Math.max(beats, Math.floor(h.s / STEPS_PER_BEAT) + 1, Math.ceil(end / STEPS_PER_BEAT - 0.05));
  }
  return beats ? Math.min(MAX_STEPS, beats * STEPS_PER_BEAT) : null;
}

// Den Baustein so lang machen wie die Klang-Dateien darin. Drums und Töne füllen die neue Länge wie bei setLength.
// Gesprochenes und andere längere Dateien fangen dabei nicht noch einmal von vorn an.
export function fitToAudio(song, b) {
  const steps = fitSteps(song, b);
  if (!steps) return;
  const long = Math.min(b.steps, 2 * STEPS_PER_BEAT) * stepSeconds(song);
  setLength(b, steps, (id, s, n) => (n ? noteWave(song, { ...n, tune: noteTune(b, n) }) : hitWave(song, { id, tune: hitTune(b, id, s), size: b.hitSizes[id]?.[s] }))?.seconds > long);
  if (isSolo(b) && steps === soloSteps(song, b.solo)) delete b.fixed; // richtet sich wieder nach dem Sound, auch bei neuem Tempo
}

// ---------- Ein Sound direkt in der Zeitleiste ----------
// Auch das ist ein ganz normaler Baustein, mit einem Schlag (oder Ton) am Anfang. So geht alles damit, was mit Bausteinen geht.

// Besteht der Baustein noch aus nichts anderem als seinem Sound?
export function isSolo(b) {
  if (!b.solo || b.children.length) return false;
  if (SYNTH_BY_ID[b.solo]) {
    return b.notes.length === 1 && b.notes[0].sound === b.solo && b.notes[0].s === 0 && !Object.values(b.pattern).some((row) => row.some((v) => v));
  }
  return !b.notes.length && !!b.pattern[b.solo]?.[0] && Object.entries(b.pattern).every(([id, row]) => row.every((v, s) => !v || (id === b.solo && !s)));
}

// So lang wird er: Klang-Dateien ganz, auf ganze Beats aufgerundet. Alles andere bekommt einen Beat, damit z. B. Kicks aneinandergereiht einen Beat ergeben.
export function soloSteps(song, id) {
  const wave = waveOf(id);
  if (!wave) return STEPS_PER_BEAT;
  const beats = Math.ceil((wave.seconds * song.tempo) / 60 - 0.05);
  return Math.max(1, Math.min(MAX_STEPS / STEPS_PER_BEAT, beats)) * STEPS_PER_BEAT;
}

// Kommt der Baustein irgendwo vor, im Song oder in einem anderen Baustein?
const isUsed = (song, id) => song.clips.some((c) => c.baustein === id) || kombiUses(song, id) > 0;

// Wurde am Baustein eines einzelnen Sounds etwas verändert (Name, Volume, Effekte, Klang, Länge)?
function isTouched(song, b) {
  const { name } = DRUM_BY_ID[b.solo] || SYNTH_BY_ID[b.solo] || song.samples.find((s) => s.id === b.solo) || {};
  const own = Object.values(b.tunes).some(isTuned) || [b.soundVolumes, ...HIT_KEYS.map((key) => b[key])].some((x) => Object.keys(x).length);
  return b.name !== name || b.volume !== 1 || !!b.fixed || !!b.fx || !!b.fxCurves || !!b.chain || own || b.notes.some((n) => n.p || n.v != null || n.tune || n.fx || n.fit || n.skip);
}

// Steht der Baustein in der Bibliothek? Ein einzelner Sound nicht, er wohnt in der Zeitleiste.
// Nur wenn er nirgends mehr vorkommt und etwas an ihm verändert wurde, taucht er auf. Sonst käme man an die Arbeit daran nicht mehr heran.
export function inLibrary(song, id) {
  const b = song.bausteine[id];
  return !isSolo(b) || (!isUsed(song, id) && isTouched(song, b));
}

// Der Baustein für diesen Sound. Es gibt ihn nur einmal, auch wenn man den Sound mehrmals hineinzieht. Der Sound muss schon im Song sein.
export function soundBaustein(song, id, name) {
  const have = Object.keys(song.bausteine).find((key) => song.bausteine[key].solo === id && !inLibrary(song, key));
  if (have) return have;
  const key = newBaustein(song, null), b = song.bausteine[key], steps = soloSteps(song, id);
  Object.assign(b, { name, solo: id, steps, instruments: [id] });
  if (SYNTH_BY_ID[id]) b.notes = [{ s: 0, p: 0, len: steps, sound: id, ring: 2 }]; // ring gilt nur bei Klang-Dateien
  else b.pattern = { [id]: [1] };
  ringOut(b, id);
  normalize(b);
  tintSolos(song);
  resolveAll(song);
  return key;
}

// Anderes Tempo oder ein neu zugeschnittener Sound: die Länge zieht mit.
export function fitSolos(song) {
  for (const b of Object.values(song.bausteine)) {
    for (const n of b.notes) {
      const wave = n.ring === 2 && noteWave(song, { ...n, tune: noteTune(b, n) });
      if (wave) n.len = cleanLen(Math.min(MAX_NOTE, wave.seconds / stepSeconds(song)));
    }
    if (b.fixed || !isSolo(b) || !waveOf(b.solo)) continue;
    const steps = soloSteps(song, b.solo);
    if (steps === b.steps) continue;
    for (const points of Object.values(b.fxCurves || {})) for (const p of points) p[0] *= steps / b.steps;
    b.steps = steps;
    normalize(b);
  }
}

// Neue leere Ebene ganz unten anlegen. Gibt die Ebene zurück.
export function addTrack(song) {
  const free = (n) => !song.tracks.some((t) => t.id === 'e' + n || t.name === 'Ebene ' + n);
  let n = song.tracks.length + 1;
  while (!free(n)) n++;
  const track = { id: 'e' + n, name: 'Ebene ' + n };
  song.tracks.push(track);
  return track;
}

// Ebene mit allem, was darauf liegt, aus dem Song nehmen. Eine Ebene bleibt immer übrig.
export function removeTrack(song, id) {
  if (song.tracks.length < 2) return;
  song.tracks = song.tracks.filter((t) => t.id !== id);
  song.clips = song.clips.filter((c) => c.track !== id);
}

// Die Farbe, die im Song am seltensten vorkommt, damit man neue Bausteine gut unterscheiden kann.
function freshColor(song) {
  const used = (color) => Object.values(song.bausteine).filter((b) => b.color === color).length;
  return COLORS.reduce((best, c) => (used(c) < used(best) ? c : best));
}

// „Kick“ -> „Kick Kopie“ -> „Kick Kopie 2“, auch wenn man eine Kopie kopiert. others: alle mit Namen, max: so lang darf er höchstens sein.
export function copyName(name, others, max = Infinity) {
  const root = name.replace(/ Kopie( \d+)?$/, ''), names = new Set(others.map((x) => x.name));
  for (let n = 1; ; n++) {
    const end = n > 1 ? ` Kopie ${n}` : ' Kopie', next = root.slice(0, max - end.length).trimEnd() + end;
    if (!names.has(next)) return next;
  }
}

// Neuer leerer Baustein ganz hinten, oder eine eigenständige Kopie von `from` direkt dahinter. Gibt die id zurück.
export function newBaustein(song, from) {
  let id;
  do { id = 'b' + song.nextId++; } while (song.bausteine[id]);
  const count = Object.keys(song.bausteine).length + 1;
  let b;
  if (from) {
    b = { name: copyName(from.name, Object.values(song.bausteine)), color: freshColor(song), steps: from.steps,
      instruments: [...from.instruments], pattern: structuredClone(from.pattern), children: structuredClone(from.children),
      notes: structuredClone(from.notes), soundVolumes: { ...from.soundVolumes }, tunes: structuredClone(from.tunes), hitTunes: structuredClone(from.hitTunes), fx: structuredClone(from.fx), fxCurves: structuredClone(from.fxCurves), chain: structuredClone(from.chain), hitFx: structuredClone(from.hitFx), hitSizes: structuredClone(from.hitSizes), hitVolumes: structuredClone(from.hitVolumes), volume: from.volume, solo: from.solo, fixed: from.fixed, painted: !!from.solo };
  } else {
    b = { name: 'Baustein ' + count, color: freshColor(song), steps: 16, instruments: [] };
  }
  const all = Object.entries(song.bausteine);
  const behind = from ? all.slice(all.findIndex(([, x]) => x === from) + 1) : [];
  song.bausteine[id] = normalize(b);
  // Die Reihenfolge der Karten ist die der Einträge: was hinter dem Original kam, rückt hinter die Kopie.
  for (const [key, x] of behind) { delete song.bausteine[key]; song.bausteine[key] = x; }
  resolveAll(song);
  return id;
}

// Baustein löschen: auch alle Clips im Song und alle Stellen in Kombis verschwinden.
export function deleteBaustein(song, id) {
  delete song.bausteine[id];
  song.clips = song.clips.filter((c) => c.baustein !== id);
  for (const b of Object.values(song.bausteine)) {
    b.children = b.children.filter((c) => c.baustein !== id);
  }
  resolveAll(song);
}

// Steckt `inner` (auch über mehrere Ebenen) in `outer`? Ein Baustein "enthält" auch sich selbst.
// Damit wird verhindert, dass eine Kombi sich selbst enthält (das wäre eine Endlosschleife).
export function contains(song, outer, inner, seen = new Set()) {
  if (outer === inner) return true;
  if (seen.has(outer)) return false;
  seen.add(outer);
  const b = song.bausteine[outer];
  if (!b) return false;
  return b.children.some((c) => contains(song, c.baustein, inner, seen));
}

// In wie vielen Kombis steckt ein Baustein direkt?
export function kombiUses(song, id) {
  let n = 0;
  for (const b of Object.values(song.bausteine)) {
    if (b.children.some((c) => c.baustein === id)) n++;
  }
  return n;
}

// Für alle Bausteine die zusammengerechneten Schläge und Töne (b.hits, b.resolvedNotes) und die Vorschau-Kurve berechnen.
// Wird nach jeder Änderung aufgerufen; das geht schnell genug.
export function resolveAll(song) {
  const done = new Map();
  const resolve = (id, stack) => {
    if (done.has(id)) return done.get(id);
    const b = song.bausteine[id];
    const vol = b.volume;
    // Jeder Sound zählt pro Zeitpunkt nur einmal, der lauteste gewinnt.
    // Ganz leise gestellte Schläge behalten einen winzigen Wert, damit man sie im Raster noch sieht.
    const byKey = new Map();
    // Hat er selbst eine Kette, gehört alles darin dazu. Sonst zählen die Ketten der enthaltenen Bausteine.
    const own = heardChain(b).length ? ownPrint(b, id) : undefined;
    const prints = own ? [own] : [];
    const addPrint = (p) => {
      const same = prints.find((x) => x.b === p.b && x.s === p.s && x.speed === p.speed && fxKey(x.fx) === fxKey(p.fx));
      if (same) same.v = Math.max(same.v, p.v); else prints.push(p);
      return same || p;
    };
    const addHit = (sound, s, v, w, tune, fx, size, print) => {
      const key = `${sound}|${s}|${tuneKey(tune)}|${fxKey(fx)}|${size ? [size.len, size.fit, size.skip] : ''}|${print ? prints.indexOf(print) : ''}`;
      const old = byKey.get(key);
      const loud = Math.max(0.001, v * vol);
      if (!old || loud > old.v) byKey.set(key, { id: sound, s, v: loud, w, tune, fx, ...(size && { size }), ...(print && { print }) });
    };
    // Eigene Schläge und Töne …
    for (const inst of INSTRUMENTS) b.pattern[inst.id].forEach((on, s) => { if (on) addHit(inst.id, s, hitLevel(b, inst.id, s) * soundLevel(b, inst.id), 1, hitTune(b, inst.id, s), hitFx(b, inst.id, s), b.hitSizes[inst.id]?.[s], own); });
    const notes = b.notes.map((n) => ({ ...n, ...(own && { print: own }), vol: vol * noteLevel(n) * soundLevel(b, n.sound), tune: noteTune(b, n), fx: noteFx(b, n) }));
    // … und alles aus den enthaltenen Bausteinen, mit der Lautstärke und dem Tempo ihrer Stelle.
    stack.add(id);
    for (const c of b.children) {
      if (!song.bausteine[c.baustein] || stack.has(c.baustein)) continue;
      const inner = resolve(c.baustein, stack);
      const off = c.start * STEPS_PER_BEAT;
      const speed = speedOf(c), cvol = volumeOf(c);
      // Gerundet, damit gleichzeitige Schläge auch bei krummem Tempo als gleichzeitig zählen.
      const at = (s) => Math.round((off + s / speed) * 1e6) / 1e6;
      const taken = new Map(own ? [] : inner.prints.filter((p) => at(p.s) < b.steps).map((p) => {
        const s = at(p.s);
        return [p, addPrint({ ...p, s, speed: p.speed * speed, v: p.v * cvol * vol, len: p.len / speed, fx: combineFx(blockFx(b, s), paceFx(p.fx, speed)) })];
      }));
      const printOf = (x) => own || taken.get(x.print);
      for (const h of inner.hits) {
        const s = at(h.s);
        if (s < b.steps) addHit(h.id, s, h.v * cvol, h.w / speed, h.tune, combineFx(blockFx(b, s), paceFx(h.fx, speed)), h.size && { ...h.size, len: h.size.len / speed }, printOf(h));
      }
      for (const n of inner.notes) {
        const s = at(n.s);
        if (s >= b.steps) continue;
        // Ragt der enthaltene Baustein selbst über das Ende, wird dort abgeschnitten. Sonst klingen seine Töne ganz aus.
        const inside = Math.min(n.len, song.bausteine[c.baustein].steps - n.s) / speed;
        const out = { ...n, len: n.len / speed, print: printOf(n) };
        notes.push({ ...(s + inside > b.steps + 1e-5 && !n.ring ? shorten(out, b.steps - s) : out), s, vol: n.vol * cvol * vol, fx: combineFx(blockFx(b, s), paceFx(n.fx, speed)) });
      }
    }
    stack.delete(id);
    const res = { hits: [...byKey.values()].sort((x, y) => x.s - y.s), notes, prints };
    done.set(id, res);
    return res;
  };
  const byStep = (list, steps) => {
    const at = new Array(steps);
    for (const x of list) (at[Math.floor(x.s)] ||= []).push(x);
    return at;
  };
  for (const [id, b] of Object.entries(song.bausteine)) {
    const { hits, notes, prints } = resolve(id, new Set());
    b.hits = hits;
    b.hitsAt = byStep(hits, b.steps);
    b.resolvedNotes = notes;
    b.notesAt = byStep(notes, b.steps);
    b.prints = prints;
    // Mit Kette zeigt das Bild den fertigen Klang, sobald er da ist.
    b.curve = (heardChain(b).length && b.printed?.get(1)?.curve?.length === b.steps * RES_PER_STEP && b.printed.get(1).curve) || curveOf(song, b);
  }
}

// Lautstärke-Kurve für die Vorschau: jeder Schlag ist ein kurzer Ausschlag, der abklingt. Klang-Dateien zeigen ihre echte Kurve.
const RES_PER_STEP = 4;
function curveOf(song, b) {
  const n = b.steps * RES_PER_STEP;
  const curve = new Array(n).fill(0);
  const sounds = Object.fromEntries(INSTRUMENTS.map((inst) => [inst.id, inst]));
  for (const h of b.hits) {
    const inst = sounds[h.id];
    const decay = inst.decay * lengthFactor(h.tune);
    const start = Math.floor(h.s * RES_PER_STEP);
    const wave = hitWave(song, h), sec = stepSeconds(song) / RES_PER_STEP;
    if (wave) {
      for (let i = start; i < n && (i - start) * sec < wave.seconds; i++) {
        const v = Math.min(1, inst.peak * h.v) * wave.level((i - start) * sec, (i - start + 1) * sec);
        curve[i] = Math.max(curve[i], v * curveVolume(h.fx, (i - start) / RES_PER_STEP));
      }
      continue;
    }
    for (let i = start; i < n; i++) {
      const v = Math.min(1, inst.peak * h.v) * Math.exp(-(i - start) / decay);
      if (v < 0.01) break;
      curve[i] = Math.max(curve[i], v * curveVolume(h.fx, (i - start) / RES_PER_STEP));
    }
  }
  // Töne: ein Block, so lang wie der Ton, der leicht abfällt.
  for (const note of b.resolvedNotes) {
    const start = Math.floor(note.s * RES_PER_STEP);
    const end = Math.min(n, Math.max(start + 1, (note.s + note.len) * RES_PER_STEP));
    const wave = noteWave(song, note), sec = stepSeconds(song) / RES_PER_STEP;
    if (wave) {
      for (let i = start; i < n && (i - start) * sec < wave.seconds; i++) {
        const v = Math.min(1, 0.85 * note.vol) * wave.level((i - start) * sec, (i - start + 1) * sec);
        curve[i] = Math.max(curve[i], v * curveVolume(note.fx, (i - start) / RES_PER_STEP));
      }
      continue;
    }
    for (let i = start; i < end; i++) {
      const v = (0.55 - 0.15 * ((i - start) / Math.max(1, end - start)) + (i === start ? 0.1 : 0)) * Math.min(1.5, note.vol);
      curve[i] = Math.max(curve[i], v * curveVolume(note.fx, (i - start) / RES_PER_STEP));
    }
  }
  return curve;
}

// ---------- Ersetzen ----------

// Durch welche Bausteine darf `oldId` überall ersetzt werden?
// Nicht durch sich selbst und nicht durch einen, der `oldId` (auch über Umwege) enthält,
// sonst würde eine Kombi am Ende sich selbst enthalten.
export function replaceCandidates(song, oldId) {
  return Object.keys(song.bausteine).filter((id) => id !== oldId && !contains(song, id, oldId));
}

// Clip auf einen anderen Baustein umstellen.
export function setClipBaustein(song, clip, newId) {
  clip.baustein = newId;
  const len = placeBeats(song, clip);
  clip.start = Math.max(0, Math.min(clip.start, MAX_BARS * BEATS_PER_BAR - len));
}

// Jedes Vorkommen von `oldId` durch `newId` ersetzen: im Song und in allen Kombis.
// Gibt zurück, wie viele Stellen geändert wurden.
export function replaceBaustein(song, oldId, newId) {
  if (oldId === newId || !song.bausteine[newId] || contains(song, newId, oldId)) return 0;
  let n = 0;
  for (const c of song.clips) if (c.baustein === oldId) { setClipBaustein(song, c, newId); n++; }
  for (const b of Object.values(song.bausteine)) {
    for (const c of b.children) if (c.baustein === oldId) { c.baustein = newId; n++; }
  }
  resolveAll(song);
  return n;
}
