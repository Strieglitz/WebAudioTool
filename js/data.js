// Der Song: Bausteine, Ebenen, Abschnitte und Clips. Wird im Browser gespeichert.
//
// Zeit wird in Schlägen gemessen. 4 Schläge sind 1 Takt, ein Schlag hat 4 Schritte im Raster.
// Ein Baustein hat Name, Farbe und Symbol und ist entweder
//   - ein Drum-Raster (kind 'drum'), oder
//   - ein Kombi-Baustein (kind 'kombi'): eine kleine Zeitleiste aus anderen Bausteinen.
//     Seine Teile (children) sind wieder nur Referenzen, er kann also auch andere Kombis enthalten.
// Ein Clip ist eine Referenz auf einen Baustein an einer Stelle in einer Ebene.
// Ändert man den Baustein, ändern sich alle Clips (und alle Kombis) mit, weil sie nur auf ihn zeigen.
// b.resolved ist das fertig zusammengerechnete Raster eines Bausteins, egal welcher Art.

import { INSTRUMENTS } from './instruments.js';

export const BEATS_PER_BAR = 4;
export const STEPS_PER_BEAT = 4;
export const STEPS_PER_BAR = BEATS_PER_BAR * STEPS_PER_BEAT;

const STORE_KEY = 'webaudiotool.song.v2';
const OLD_NAMES_KEY = 'webaudiotool.ebenen';

// Einrasten beim Ziehen: normal auf ganze Takte, mit Shift auf Beats, mit Strg/Alt/Cmd auf einzelne Steps.
export function snapOf(e) {
  if (e && (e.ctrlKey || e.altKey || e.metaKey)) return 1 / STEPS_PER_BEAT;
  if (e && e.shiftKey) return 1;
  return BEATS_PER_BAR;
}

export const DRUM_LENGTHS = [16, 32, 64];
export const KOMBI_LENGTHS = [16, 32, 64, 128, 256];

export const COLORS = ['#ff4d6d', '#f78c6b', '#ffd166', '#ffe8a3', '#06d6a0', '#4cc9f0', '#4895ef', '#9b8cff', '#c77dff', '#f15bb5', '#e6e9f0'];
export const SYMBOLS = ['🥁', '👊', '💥', '✨', '🔥', '⚡', '🌀', '💣', '🔨', '🚀', '🌋', '☁️', '🎤', '⭐', '🖤', '🎯'];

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
    bumm:   { name: 'Bumm',    symbol: '🥁', color: '#ff4d6d', ...rows({ kick: 'x... x... x... x...' }) },
    hihat:  { name: 'Hi-Hat',  symbol: '✨', color: '#ffd166', ...rows({ hat: '..x. ..x. ..x. ..xx', openhat: '' }) },
    groove: { name: 'Groove',  symbol: '👊', color: '#f78c6b', ...rows({
      kick:    'x... x... x... x...',
      clap:    '.... x... .... x...',
      hat:     '..x. ..x. ..x. ..x.',
      openhat: '.... .... .... ...x',
    }) },
    gabber: { name: 'Gabber',  symbol: '🔨', color: '#06d6a0', ...rows({
      gabber:  'x... x... x... x.x.',
      hat:     '..x. ..x. ..x. ..x.',
    }) },
    wirbel: { name: 'Wirbel',  symbol: '🌀', color: '#c77dff', ...rows({
      snare: 'x.x. x.x. x.x. x.x. xxxx xxxx xxxx xxxx',
      kick:  'x... .... x... .... x... .... x... ....',
    }, 2) },
    crash:  { name: 'Anlauf',  symbol: '🚀', color: '#4cc9f0', ...rows({
      kick:    'x... .... .... ....',
      openhat: 'x... .... x... ....',
      clap:    '.... .... .... x.xx',
    }) },
    drop:   { name: 'Drop-Paket', symbol: '💣', color: '#9b8cff', kind: 'kombi', steps: 64, children: [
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
  repeat('e1', 'bumm', 112, 124);
  repeat('e2', 'hihat', 112, 120);

  return { tempo: 150, songBars: 128, bausteine, tracks, sections, clips, nextId: 1 };
}

// ---------- Laden und Speichern ----------

export function loadSong() {
  let song = null;
  try {
    const raw = JSON.parse(localStorage.getItem(STORE_KEY));
    if (raw && raw.bausteine && Array.isArray(raw.clips) && Array.isArray(raw.tracks)) song = raw;
  } catch { /* kaputter Speicher: Beispiel laden */ }
  if (!song) {
    song = demoSong();
    // Ebenen-Namen aus Schritt 1 übernehmen.
    try {
      const names = JSON.parse(localStorage.getItem(OLD_NAMES_KEY) || '{}');
      for (const t of song.tracks) if (names[t.id]) t.name = names[t.id];
    } catch { /* egal */ }
  }
  song.BEATS_PER_BAR = BEATS_PER_BAR;
  for (const b of Object.values(song.bausteine)) normalize(b);
  song.clips = song.clips.filter((c) => song.bausteine[c.baustein]);
  // Sound-Ebene: einzelne Schläge direkt im Song, ohne Baustein. Gespeichert als Liste der Schritte.
  const total = song.songBars * STEPS_PER_BAR;
  const free = song.free || {};
  song.free = {};
  for (const inst of INSTRUMENTS) {
    const row = new Uint8Array(total);
    for (const s of free[inst.id] || []) if (s >= 0 && s < total) row[s] = 1;
    song.free[inst.id] = row;
  }
  song.soundLane = { pos: 'bottom', big: false, ...(song.soundLane || {}) };
  resolveAll(song);
  return song;
}

export function resetSong() {
  localStorage.removeItem(STORE_KEY);
  return loadSong();
}

export function saveSong(song) {
  const bausteine = {};
  for (const [id, b] of Object.entries(song.bausteine)) {
    bausteine[id] = b.kind === 'kombi'
      ? { name: b.name, symbol: b.symbol, color: b.color, kind: 'kombi', steps: b.steps, children: b.children }
      : { name: b.name, symbol: b.symbol, color: b.color, steps: b.steps, pattern: b.pattern };
  }
  const data = {
    tempo: song.tempo, songBars: song.songBars, nextId: song.nextId,
    bausteine, tracks: song.tracks, sections: song.sections,
    clips: song.clips.map(({ track, baustein, start }) => ({ track, baustein, start })),
    free: Object.fromEntries(Object.entries(song.free).map(([id, row]) => [id, [...row.keys()].filter((i) => row[i])])),
    soundLane: song.soundLane,
  };
  localStorage.setItem(STORE_KEY, JSON.stringify(data));
}

// Fehlende Zeilen ergänzen und abgeleitete Werte (Länge in Takten) berechnen.
// Das zusammengerechnete Raster und die Vorschau-Kurve macht resolveAll().
export function normalize(b) {
  if (b.kind === 'kombi') {
    b.steps = KOMBI_LENGTHS.includes(b.steps) ? b.steps : 64;
    b.children = (b.children || []).map(({ baustein, start, lane }) => ({ baustein, start: start || 0, lane: lane || 0 }));
    delete b.pattern;
  } else {
    b.kind = 'drum';
    b.steps = DRUM_LENGTHS.includes(b.steps) ? b.steps : 16;
    b.pattern = b.pattern || {};
    for (const inst of INSTRUMENTS) {
      const row = b.pattern[inst.id] || [];
      b.pattern[inst.id] = Array.from({ length: b.steps }, (_, i) => (row[i] ? 1 : 0));
    }
  }
  b.bars = b.steps / STEPS_PER_BAR;
  return b;
}

// Länge ändern. Drum-Raster: beim Verlängern wird das Vorhandene wiederholt, beim Kürzen abgeschnitten.
// Kombi: Teile hinter dem Ende bleiben gespeichert, klingen aber nicht (bis man wieder verlängert).
export function setLength(b, steps) {
  if (b.kind !== 'kombi') {
    for (const inst of INSTRUMENTS) {
      const row = b.pattern[inst.id];
      b.pattern[inst.id] = Array.from({ length: steps }, (_, i) => row[i % row.length]);
    }
  }
  b.steps = steps;
  normalize(b);
}

export function newBaustein(song, from, kind = 'drum') {
  let id;
  do { id = 'b' + song.nextId++; } while (song.bausteine[id]);
  const count = Object.keys(song.bausteine).length + 1;
  let b;
  if (from) {
    b = { name: from.name + ' Kopie', symbol: from.symbol, color: from.color, kind: from.kind, steps: from.steps,
      pattern: structuredClone(from.pattern), children: structuredClone(from.children) };
  } else if (kind === 'kombi') {
    b = { name: 'Kombi ' + count, symbol: '📦', color: COLORS[count % COLORS.length], kind: 'kombi', steps: 64, children: [] };
  } else {
    b = { name: 'Baustein ' + count, symbol: SYMBOLS[count % SYMBOLS.length], color: COLORS[count % COLORS.length], steps: 16, pattern: {} };
  }
  song.bausteine[id] = normalize(b);
  resolveAll(song);
  return id;
}

// Baustein löschen: auch alle Clips im Song und alle Stellen in Kombis verschwinden.
export function deleteBaustein(song, id) {
  delete song.bausteine[id];
  song.clips = song.clips.filter((c) => c.baustein !== id);
  for (const b of Object.values(song.bausteine)) {
    if (b.kind === 'kombi') b.children = b.children.filter((c) => c.baustein !== id);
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
  if (!b || b.kind !== 'kombi') return false;
  return b.children.some((c) => contains(song, c.baustein, inner, seen));
}

// In wie vielen Kombis steckt ein Baustein direkt?
export function kombiUses(song, id) {
  let n = 0;
  for (const b of Object.values(song.bausteine)) {
    if (b.kind === 'kombi' && b.children.some((c) => c.baustein === id)) n++;
  }
  return n;
}

// Für alle Bausteine das zusammengerechnete Raster (b.resolved) und die Vorschau-Kurve berechnen.
// Wird nach jeder Änderung aufgerufen; das geht schnell genug.
export function resolveAll(song) {
  const done = new Map();
  const resolve = (id, stack) => {
    if (done.has(id)) return done.get(id);
    const b = song.bausteine[id];
    let res;
    if (b.kind !== 'kombi') {
      res = b.pattern;
    } else {
      res = {};
      for (const inst of INSTRUMENTS) res[inst.id] = new Array(b.steps).fill(0);
      stack.add(id);
      for (const c of b.children) {
        const cb = song.bausteine[c.baustein];
        if (!cb || stack.has(c.baustein)) continue;
        const r = resolve(c.baustein, stack);
        const off = c.start * STEPS_PER_BEAT;
        for (const inst of INSTRUMENTS) {
          const src = r[inst.id], dst = res[inst.id];
          for (let s = 0; s < cb.steps && off + s < b.steps; s++) if (src[s]) dst[off + s] = 1;
        }
      }
      stack.delete(id);
    }
    done.set(id, res);
    return res;
  };
  for (const [id, b] of Object.entries(song.bausteine)) {
    b.resolved = resolve(id, new Set());
    b.curve = curveOf(b);
  }
}

// Lautstärke-Kurve für die Vorschau: jeder Schlag ist ein kurzer Ausschlag, der abklingt.
const RES_PER_STEP = 4;
function curveOf(b) {
  const n = b.steps * RES_PER_STEP;
  const curve = new Array(n).fill(0);
  for (const inst of INSTRUMENTS) {
    const row = b.resolved[inst.id];
    for (let s = 0; s < b.steps; s++) {
      if (!row[s]) continue;
      const start = s * RES_PER_STEP;
      for (let i = start; i < n; i++) {
        const v = inst.peak * Math.exp(-(i - start) / inst.decay);
        if (v < 0.01) break;
        if (v > curve[i]) curve[i] = v;
      }
    }
  }
  return curve;
}
