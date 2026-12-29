// Eine Aufnahme in Stücke zerschneiden, meistens ein Wort pro Stück, und die Stücke auf Steps verteilen.
// Schnitte sind Sekunden im Klang. Ein Stück reicht von einem Schnitt bis zum nächsten, die Stille am Ende fällt weg.

import { loudest } from './dsp.js';
import { fade } from './fx.js';

export const MAX_SLICES = 16;
export const MIN_SLICE = 0.05;   // Sekunden
const HOP = 0.005;
const CLEAR = 8;                 // dB, so tief muss es zwischen zwei Wörtern leiser werden
const LENGTHS = [16, 32, 64, 128, 256];

// Mögliche Schnitte zwischen Wörtern und Silben, die deutlichsten zuerst: [{ at, depth }]. depth: so viele dB leiser ist es dort als in den Wörtern daneben.
export function findCuts(d, rate) {
  const hop = Math.round(HOP * rate), loud = loudest(d, rate), low = loud * 0.01, raw = [];
  for (let i = 0; i < d.length; i += hop) { let sum = 0; const end = Math.min(d.length, i + hop); for (let k = i; k < end; k++) sum += d[k] * d[k]; raw.push(Math.sqrt(sum / (end - i))); }
  // Über 25 ms geglättet, sonst zählt jede Schwingung einer tiefen Stimme.
  const env = raw.map((_, k) => { let sum = 0, n = 0; for (let j = Math.max(0, k - 2); j <= k + 2 && j < raw.length; j++) { sum += raw[j]; n++; } return Math.max(low, sum / n); });
  const db = env.map((v) => 20 * Math.log10(v));
  // Tal für Tal: Wie weit ginge es auf der niedrigeren der beiden Seiten wieder hinauf? Dafür wachsen die Berge zusammen, der leiseste zuerst.
  const hills = [], valleys = [];
  let up = true, from = 0;
  for (let k = 1; k <= db.length; k++) {
    const dir = k === db.length ? -Infinity : db[k] - db[k - 1];
    if (up && dir < 0) { hills.push(db[k - 1]); up = false; from = k; }
    else if (!up && dir > 0) { valleys.push({ top: db[k - 1], from, to: k - 1 }); up = true; }
    else if (!up && dir < 0) from = k;
  }
  const cuts = [];
  while (valleys.length) {
    let best = 0, depth = Infinity;
    valleys.forEach((v, i) => { const x = Math.min(hills[i], hills[i + 1]) - v.top; if (x < depth) { depth = x; best = i; } });
    const [{ to }] = valleys.splice(best, 1);
    hills.splice(best, 2, Math.max(hills[best], hills[best + 1]));
    // Kurz vor dem nächsten Wort, damit sein Anfang ganz bleibt.
    cuts.push({ at: Math.max(0, to * HOP - 0.01), depth });
  }
  return cuts.reverse().filter((c) => c.depth > 1.5);
}

// Die besten Schnitte für so viele Stücke. count fehlt: so viele, wie deutlich zu hören sind.
export function wordCuts(found, seconds, start, count) {
  const cuts = [start];
  for (const { at, depth } of found) {
    if (cuts.length >= Math.min(MAX_SLICES, count ?? MAX_SLICES) || (count === undefined && depth < CLEAR)) break;
    if (at < seconds - MIN_SLICE && at > start && cuts.every((c) => Math.abs(c - at) >= MIN_SLICE)) cuts.push(at);
  }
  return cuts.sort((x, y) => x - y);
}

// Ein Schnitt pro Beat.
export function beatCuts(seconds, start, beat) {
  const cuts = [];
  for (let at = start; at < seconds - MIN_SLICE && cuts.length < MAX_SLICES; at += beat) cuts.push(at);
  return cuts;
}

// Hier fängt der Klang an, die Stille davor zählt nicht.
export function firstSound(d, rate) {
  const limit = loudest(d, rate) * 0.05;
  const i = d.findIndex((v) => Math.abs(v) > limit);
  return i < 0 ? 0 : Math.max(0, i / rate - 0.01);
}

// Die Stücke als eigene Klänge: [{ at, sides, seconds }].
export function cutSlices(sides, rate, cuts) {
  const limit = Math.max(...sides.map((d) => loudest(d, rate))) * 0.01;
  return cuts.map((at, k) => {
    const from = Math.round(at * rate), next = k + 1 < cuts.length ? Math.round(cuts[k + 1] * rate) : sides[0].length;
    let to = next;
    while (to > from + MIN_SLICE * rate && sides.every((d) => Math.abs(d[to - 1]) < limit)) to--;
    to = Math.min(next, to + Math.round(0.02 * rate));
    const piece = sides.map((d) => { const x = d.slice(from, to); fade(x, rate, 0.002, 0.008); return x; });
    return { at, sides: piece, seconds: (to - from) / rate };
  });
}

// ---------- Auf Steps verteilen ----------
// hits: [{ slice, s, len? }], len: so viele Steps lang, fehlt = ganz ausklingen.

export const LAYOUTS = [
  { id: 'sung', name: 'Wie gesungen', tip: 'Dieselbe Reihenfolge, jedes Stück rutscht auf den nächsten Step' },
  { id: 'beats', name: 'Auf die Beats', tip: 'Auf jedem Beat ein Stück, der Reihe nach. Was länger ist, wird dort abgeschnitten' },
  { id: 'stutter', name: 'Stottern', tip: 'Jedes Stück setzt dreimal an: „Ha-Ha-Hardcore“' },
  { id: 'random', name: 'Zufall', tip: 'Durcheinander. Noch einmal klicken: neu gewürfelt' },
];

const fit = (steps) => LENGTHS.find((l) => l >= steps) || LENGTHS.at(-1);

// step: Sekunden pro Step.
export function arrange(id, slices, step, random = Math.random) {
  const long = (k, room) => (slices[k].seconds > room * step ? { len: room } : {});
  let hits = [], steps = 16;
  if (id === 'sung') {
    let last = -1;
    for (const [slice, { at }] of slices.entries()) hits.push({ slice, s: last = Math.max(last + 1, Math.round((at - slices[0].at) / step)) });
    steps = last + slices.at(-1).seconds / step;
  } else if (id === 'beats') {
    steps = fit(slices.length * 4);
    for (let s = 0, k = 0; s < steps; s += 4, k++) { const slice = k % slices.length; hits.push({ slice, s, ...long(slice, 4) }); }
  } else if (id === 'stutter') {
    steps = fit(slices.length * 8);
    for (let s = 0, k = 0; s < steps; s += 8, k++) { const slice = k % slices.length; hits.push({ slice, s, len: 2 }, { slice, s: s + 2, len: 2 }, { slice, s: s + 4, ...long(slice, 4) }); }
  } else {
    steps = 32;
    const at = [];
    for (let s = 0; s < steps; s++) if (!s || random() < (s % 4 === 0 ? 0.8 : s % 2 ? 0.12 : 0.5)) at.push(s);
    at.forEach((s, i) => { const slice = Math.floor(random() * slices.length); hits.push({ slice, s, ...long(slice, (at[i + 1] ?? steps) - s) }); });
  }
  steps = fit(steps);
  return { steps, hits: hits.filter((h) => h.s < steps) };
}
