// Der Song: Bausteine, Ebenen, Abschnitte und Clips. Wird im Browser gespeichert.
//
// Zeit wird in Schlägen gemessen. 4 Schläge sind 1 Takt, ein Schlag hat 4 Schritte im Raster.
// Ein Baustein ist ein Drum-Raster mit Name, Farbe und Symbol.
// Ein Clip ist eine Referenz auf einen Baustein an einer Stelle in einer Ebene.
// Ändert man den Baustein, ändern sich alle Clips mit, weil sie nur auf ihn zeigen.

import { INSTRUMENTS } from './instruments.js';

export const BEATS_PER_BAR = 4;
export const STEPS_PER_BEAT = 4;
export const STEPS_PER_BAR = BEATS_PER_BAR * STEPS_PER_BEAT;

const STORE_KEY = 'webaudiotool.song.v2';
const OLD_NAMES_KEY = 'webaudiotool.ebenen';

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
  repeat('e1', 'gabber', 80, 112);
  repeat('e2', 'groove', 80, 112);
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
  return song;
}

export function resetSong() {
  localStorage.removeItem(STORE_KEY);
  return loadSong();
}

export function saveSong(song) {
  const bausteine = {};
  for (const [id, b] of Object.entries(song.bausteine)) {
    bausteine[id] = { name: b.name, symbol: b.symbol, color: b.color, steps: b.steps, pattern: b.pattern };
  }
  const data = {
    tempo: song.tempo, songBars: song.songBars, nextId: song.nextId,
    bausteine, tracks: song.tracks, sections: song.sections,
    clips: song.clips.map(({ track, baustein, start }) => ({ track, baustein, start })),
  };
  localStorage.setItem(STORE_KEY, JSON.stringify(data));
}

// Fehlende Zeilen ergänzen und abgeleitete Werte (Länge in Takten, Vorschau-Kurve) berechnen.
export function normalize(b) {
  b.steps = [16, 32, 64].includes(b.steps) ? b.steps : 16;
  b.pattern = b.pattern || {};
  for (const inst of INSTRUMENTS) {
    const row = b.pattern[inst.id] || [];
    b.pattern[inst.id] = Array.from({ length: b.steps }, (_, i) => (row[i] ? 1 : 0));
  }
  b.bars = b.steps / STEPS_PER_BAR;
  b.curve = curveOf(b);
  return b;
}

// Länge ändern: beim Verlängern wird das Vorhandene wiederholt, beim Kürzen abgeschnitten.
export function setLength(b, steps) {
  for (const inst of INSTRUMENTS) {
    const row = b.pattern[inst.id];
    b.pattern[inst.id] = Array.from({ length: steps }, (_, i) => row[i % row.length]);
  }
  b.steps = steps;
  normalize(b);
}

export function newBaustein(song, from) {
  let id;
  do { id = 'b' + song.nextId++; } while (song.bausteine[id]);
  const count = Object.keys(song.bausteine).length + 1;
  const b = from
    ? { name: from.name + ' Kopie', symbol: from.symbol, color: from.color, steps: from.steps, pattern: structuredClone(from.pattern) }
    : { name: 'Baustein ' + count, symbol: SYMBOLS[count % SYMBOLS.length], color: COLORS[count % COLORS.length], steps: 16, pattern: {} };
  song.bausteine[id] = normalize(b);
  return id;
}

// Lautstärke-Kurve für die Vorschau: jeder Schlag ist ein kurzer Ausschlag, der abklingt.
const RES_PER_STEP = 4;
function curveOf(b) {
  const n = b.steps * RES_PER_STEP;
  const curve = new Array(n).fill(0);
  for (const inst of INSTRUMENTS) {
    const row = b.pattern[inst.id];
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
