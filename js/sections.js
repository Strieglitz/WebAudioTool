// Abschnitte im Song: Intro, Aufbau, Drop … Nur Beschriftung, am Klang ändern sie nichts.
// Ein Abschnitt ist { name, from, to, color?, plan? } (plan: aus dem Song-Gerüst, siehe scaffold.js) in ganzen Takten (ab 0, `to` gehört nicht mehr dazu).
// Sie liegen sortiert und ohne Überlappung in song.sections.

import { BEATS_PER_BAR } from './data.js';
import { placeBeats } from './placement.js';

export const MAX_NAME = 24;
const NEW_BARS = 8; // so lang wird ein neuer Abschnitt ohne Ziehen

// Namen zum Anklicken, jeder mit eigener Farbe. Eigene Namen, die so anfangen („Drop 3“), bekommen dieselbe.
export const PRESETS = [
  ['Intro', '#4895ef'], ['Aufbau', '#ffd166'], ['Drop', '#ff4d6d'], ['Pause', '#06d6a0'], ['Drop 2', '#ff4d6d'], ['Outro', '#9b8cff'],
];
const OTHER = '#8a93a8';

export function sectionColor(s) {
  if (s.color) return s.color;
  const name = s.name.toLowerCase();
  return PRESETS.find(([p]) => name.startsWith(p.toLowerCase()))?.[1] || OTHER;
}

// Gespeicherte oder importierte Abschnitte in Ordnung bringen.
export function cleanSections(list, songBars) {
  const out = [];
  const valid = (Array.isArray(list) ? list : []).filter((s) => s && Number.isFinite(s.from) && Number.isFinite(s.to));
  for (const s of valid.sort((a, b) => a.from - b.from)) {
    const from = Math.max(0, Math.round(s.from), out.at(-1)?.to ?? 0);
    const to = Math.min(songBars, Math.round(s.to));
    if (to <= from) continue;
    out.push({
      name: String(s.name || 'Abschnitt').slice(0, MAX_NAME), from, to,
      ...(/^#[0-9a-f]{6}$/i.test(s.color) && { color: s.color }),
      ...(typeof s.plan?.style === 'string' && typeof s.plan.part === 'string' && { plan: { style: s.plan.style, part: s.plan.part } }),
    });
  }
  return out;
}

export const sectionAt = (song, bar) => song.sections.find((s) => bar >= s.from && bar < s.to);

// Freier Platz rund um einen Takt: { from, to }.
export function gapAt(song, bar) {
  return {
    from: Math.max(0, ...song.sections.filter((s) => s.to <= bar).map((s) => s.to)),
    to: Math.min(song.roomBars, ...song.sections.filter((s) => s.from > bar).map((s) => s.from)),
  };
}

// Vorschlag für den Namen: der erste übliche, den es noch nicht gibt. „Intro“ nur ganz am Anfang.
function nextName(song, from) {
  const used = new Set(song.sections.map((s) => s.name));
  return PRESETS.map(([name]) => name).find((name) => !used.has(name) && (name !== 'Intro' || from === 0)) || 'Abschnitt';
}

export function insertSection(song, from, to) {
  const s = { name: nextName(song, from), from, to };
  song.sections.push(s);
  song.sections.sort((a, b) => a.from - b.from);
  return s;
}

// Neuer Abschnitt ab diesem Takt. Liegt dort schon einer, wird er hier geteilt.
// Fängt genau dort einer an, kommt der zurück und es entsteht nichts Neues.
export function addSectionAt(song, bar) {
  const here = sectionAt(song, bar);
  if (!here) return insertSection(song, bar, Math.min(bar + NEW_BARS, gapAt(song, bar).to));
  if (here.from === bar) return here;
  const { to } = here;
  here.to = bar;
  return insertSection(song, bar, to);
}

export function removeSection(song, s) {
  song.sections = song.sections.filter((x) => x !== s);
}

// Anfang ('from') oder Ende ('to') auf einen Takt setzen. Ein Nachbar, der direkt anliegt, geht mit.
export function moveEdge(song, s, edge, bar) {
  const i = song.sections.indexOf(s);
  const [left, right] = edge === 'from' ? [song.sections[i - 1], s] : [s, song.sections[i + 1]];
  const touching = left && right && left.to === right.from;
  const min = !left ? 0 : touching || edge === 'to' ? left.from + 1 : left.to;
  const max = !right ? song.roomBars : touching || edge === 'from' ? right.to - 1 : right.from;
  const at = Math.min(max, Math.max(min, bar));
  if (edge === 'from' || touching) right.from = at;
  if (edge === 'to' || touching) left.to = at;
}

// Bausteine, die im Abschnitt liegen oder hineinragen: [{ clip, start }] mit ihrem jetzigen Anfang.
export function clipsIn(song, s) {
  const from = s.from * BEATS_PER_BAR, to = s.to * BEATS_PER_BAR;
  return song.clips
    .filter((c) => c.start < to - 1e-6 && c.start + placeBeats(song, c) > from + 1e-6)
    .map((clip) => ({ clip, start: clip.start }));
}

// Wie moveSection, aber die Bausteine aus clipsIn() gehen mit. home: Takt, an dem der Abschnitt dabei anfing.
// Es geht nur so weit, dass alle im Song bleiben.
export function moveWithClips(song, s, from, clips, home) {
  const end = song.roomBars * BEATS_PER_BAR;
  const back = Math.min(home, ...clips.map((c) => Math.floor(c.start / BEATS_PER_BAR + 1e-6)));
  const ahead = Math.min(Infinity, ...clips.map((c) => Math.floor((end - c.start - placeBeats(song, c.clip)) / BEATS_PER_BAR + 1e-6)));
  moveSection(song, s, Math.max(home - back, Math.min(home + Math.max(0, ahead), from)));
  for (const c of clips) c.clip.start = c.start + (s.from - home) * BEATS_PER_BAR;
}

// Ganzen Abschnitt verschieben, so weit bis zum Nachbarn Platz ist.
export function moveSection(song, s, from) {
  const i = song.sections.indexOf(s);
  const len = s.to - s.from;
  const min = song.sections[i - 1]?.to ?? 0;
  const max = (song.sections[i + 1]?.from ?? song.roomBars) - len;
  s.from = Math.min(max, Math.max(min, from));
  s.to = s.from + len;
}

// "Takt 1 bis 16 · 0:00 bis 0:25 · 26 s"
export function sectionText(s, tempo) {
  const sec = (bars) => (bars * 4 * 60) / tempo;
  const clock = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
  const bars = s.to - s.from === 1 ? `Takt ${s.to}` : `Takt ${s.from + 1} bis ${s.to}`;
  return `${bars} · ${clock(sec(s.from))} bis ${clock(sec(s.to))} · ${Math.round(sec(s.to - s.from))} s`;
}
