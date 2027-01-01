// Instrumente aus echten Aufnahmen: Gitarren, Streicher, Bläser, Glocken, Percussion und so weiter. Auch das Klavier (piano.js) spielt damit.
// Wo sie herkommen, steht in samples/instrumente/QUELLE.txt. Alle sind gemeinfrei, man muss also niemanden nennen.
// Jedes Instrument ist eine eigene Datei und wird erst geladen, wenn es gebraucht wird.

import { PERCUSSION, TAKES } from './takes-data.js';
import { ringOut } from './tune.js';

const RATE = 44100;
const MARK = 2000;       // hier steht in jeder Datei ein Knacks. Daran sieht man, wie weit MP3 alles verschoben hat
const AGAIN = 10000;     // Millisekunden. Hat das Laden nicht geklappt, wird es frühestens danach wieder versucht
const AFTER = 8;         // so viele Werte hinter der Schleife braucht die weiche Kurve

const ready = new Map();   // Name -> { takes, release, gain } oder bei Percussion { Name: AudioBuffer }
const loading = new Map(); // Name -> Promise, wird immer fertig, auch wenn das Laden nicht klappt
const failed = new Map();  // Name -> wann es nicht geklappt hat

export const haveTakes = (name) => ready.has(name);
export const takesFailed = (name) => failed.has(name);

export function loadTakes(name) {
  if (failed.has(name) && performance.now() - failed.get(name) > AGAIN) { failed.delete(name); loading.delete(name); }
  if (!loading.has(name)) {
    loading.set(name, load(name).then((x) => { ready.set(name, x); }, (err) => {
      failed.set(name, performance.now());
      console.warn(`Die Aufnahmen für „${name}“ fehlen:`, err);
    }));
  }
  return loading.get(name);
}

// Eine Datei mit Aufnahmen holen. Gibt eine Funktion zurück, die daraus ein Stück ausschneidet: (Anfang, Länge) -> [links, rechts] oder [mono].
export async function openTakes(path) {
  const res = await fetch(new URL(`../samples/${path}.mp3`, import.meta.url));
  if (!res.ok) throw new Error(`${path}: ${res.status}`);
  const file = await new OfflineAudioContext(2, 1, RATE).decodeAudioData(await res.arrayBuffer());
  const all = Array.from({ length: file.numberOfChannels }, (_, c) => file.getChannelData(c));
  const moved = all[0].slice(0, 6000).reduce((top, v, i, d) => (Math.abs(v) > Math.abs(d[top]) ? i : top), 0) - MARK;
  return (from, length) => all.map((d) => d.slice(from + moved, from + moved + length));
}

async function load(name) {
  const cut = await openTakes(`instrumente/${name}`);
  if (name === 'percussion') {
    return Object.fromEntries(Object.entries(PERCUSSION).map(([id, { from, length }]) => {
      const buffer = new AudioBuffer({ length, sampleRate: RATE });
      buffer.copyToChannel(cut(from, length)[0], 0);
      return [id, buffer];
    }));
  }
  const { takes, release, gain } = TAKES[name];
  return { release, gain, lasting: true, takes: takes.map(([at, off, from, length, start, loop]) => (
    { at, midi: at + off / 100, sides: cut(from, loop ? start + loop + AFTER : length), loop: loop && [start, loop] })) };
}

// Einen Ton vom Instrument spielen, siehe playTakes(). Es muss schon geladen sein.
export const playInstrument = (name, ...note) => playTakes(ready.get(name), ...note);

// Ein Schlag als fertiger Klang. undefined, solange die Percussion nicht geladen ist.
export const percussionHit = (id) => ready.get('percussion')?.[id];

// Bild für die Karte in der Sound-Bibliothek, ohne dass dafür etwas geladen wird: { data, seconds }.
export function takePicture(name) {
  const { picture, seconds } = PERCUSSION[name] || TAKES[name];
  const data = new Float32Array(picture.length * 32);
  [...picture].forEach((c, i) => data.fill(parseInt(c, 36) / 35, i * 32, i * 32 + 16).fill(-parseInt(c, 36) / 35, i * 32 + 16, i * 32 + 32));
  return { data, seconds };
}

// Wie laut eine Aufnahme wann ist: ein Wert alle HOP Werte, über jeweils 40 Millisekunden gemittelt.
const HOP = 441;
function swellOf([l, r = l]) {
  const out = new Float32Array(Math.ceil(l.length / HOP) + 2);
  for (let k = 0; k < out.length; k++) {
    const from = Math.max(0, (k - 2) * HOP), to = Math.min(l.length, (k + 2) * HOP);
    let sum = 0;
    for (let i = from; i < to; i++) sum += l[i] * l[i] + r[i] * r[i];
    out[k] = Math.sqrt(sum / Math.max(1, to - from)) + 1e-4;
  }
  return out;
}
function swellAt(swell, pos) {
  const x = Math.min(pos / HOP, swell.length - 1.001), k = Math.floor(x);
  return swell[k] + (x - k) * (swell[k + 1] - swell[k]);
}

// Ein gezogener Ton dauert länger als seine Aufnahme. Läuft sie dem Klangverlauf zu weit voraus (LEAD Sekunden), geht es ein Stück weiter vorn weiter,
// weich überblendet und dort, wo die Welle am besten passt. Gibt die Stücke zurück: [{ from: ab diesem Wert im Ton, pos: Stelle in der Aufnahme }].
const LEAD = 0.25, BLEND = 0.04;
function splices(d, n, speed, pace, rate, hz, inside) {
  const out = [{ from: 0, pos: 0 }], lead = LEAD * RATE, least = 0.1 * RATE; // nicht zurück in den Anschlag, sonst klänge er zweimal
  const look = Math.round(0.02 * RATE), reach = Math.min(0.03 * RATE, (2.2 * RATE) / hz);
  const at = (pos) => d[Math.floor(inside(pos))] || 0;
  for (let i = 0; i < n; i += 64) {
    const last = out.at(-1), pos = last.pos + (i - last.from) * speed, goal = Math.max(least, (i * speed) / pace);
    if (pos - goal < lead) continue;
    let best = goal, fits = -Infinity;
    for (let s = 0; s < reach; s += 2) {
      let both = 0, own = 1e-9;
      for (let k = 0; k < look; k += 4) { const v = at(goal + s + k); both += v * at(pos + k); own += v * v; }
      if (both / Math.sqrt(own) > fits) { fits = both / Math.sqrt(own); best = goal + s; }
    }
    out.push({ from: i, pos: best });
  }
  return out;
}

// Einen Ton aus Aufnahmen spielen, gibt jede Seite zurück ([links, rechts] oder [mono]). hz: Tonhöhe. stretch, dur und pace wie bei renderKit() in kits.js.
// takes: [{ at: Ton, midi: genau gemessen, sides, loop: [Anfang, Länge] }]. Mit loop hält der Ton beliebig lang, sonst verklingt er von selbst.
// release: in so vielen Sekunden verstummt er, wenn er losgelassen wird. lasting: gezogen hält er so lange durch, wie er soll (splices()).
export function playTakes({ takes, release: letGo, gain, lasting }, rate, hz, stretch, dur, pace) {
  const midi = 69 + 12 * Math.log2(hz / 440), hold = Math.max(0.05, dur * stretch);
  const release = ringOut(letGo, pace, dur * (pace - stretch));
  const take = takes.reduce((best, x) => (Math.abs(x.at - midi) < Math.abs(best.at - midi) ? x : best));
  const { midi: is, sides, loop } = take, even = pace === 1, long = lasting && pace > 1;
  if (!even) take.swell ||= lasting ? sides.map((d) => swellOf([d])) : [swellOf(sides)];
  const speed = (Math.pow(2, (midi - is) / 12) * RATE) / rate, length = sides[0].length;
  // Ist die Aufnahme zu Ende, ist auch der Ton verklungen.
  const n = Math.max(1, Math.min(Math.ceil((hold + release) * rate), loop ? Infinity : Math.floor(((length - 3) / speed) * (long ? pace : 1))));
  const free = hold * rate, off = release * rate, blend = Math.round(BLEND * rate);
  const inside = (pos) => (loop && pos >= loop[0] + loop[1] ? loop[0] + ((pos - loop[0]) % loop[1]) : pos);
  const parts = long ? splices(sides[0], n, speed, pace, rate, hz, inside) : [{ from: 0, pos: 0 }];
  return sides.map((d, side) => {
    const out = new Float32Array(n), swell = even ? null : take.swell[side] || take.swell[0];
    parts.forEach(({ from, pos: first }, part) => {
      const next = parts[part + 1]?.from ?? Infinity, to = Math.min(n, next + blend);
      // Eine Aufnahme läuft immer gleich schnell. Damit gestauchte und gezogene Töne trotzdem so verklingen wie das Original,
      // wird sie dort so laut gemacht, wie sie im Original an dieser Stelle wäre.
      const louder = (i) => (even ? 1 : Math.max(0.05, Math.min(12, swellAt(swell, inside((i * speed) / pace)) / swellAt(swell, inside(first + (i - from) * speed)))));
      let a = louder(from), b = a;
      for (let i = from; i < to; i++) {
        const step = (i - from) % 64;
        if (!step) { a = i > from ? b : a; b = louder(i + 64); }
        const pos = inside(first + (i - from) * speed), k = Math.floor(pos), f = pos - k;
        if (k + 2 >= length) break;
        let level = gain * (a + ((b - a) * step) / 64);
        if (part && i < from + blend) level *= (i - from) / blend;
        if (i >= next) level *= 1 - (i - next) / blend;
        // Weiche Kurve durch vier Werte, damit hohe Töne nicht kratzen.
        const x0 = d[k ? k - 1 : 0], x1 = d[k], x2 = d[k + 1], x3 = d[k + 2];
        out[i] += level * (x1 + 0.5 * f * (x2 - x0 + f * (2 * x0 - 5 * x1 + 4 * x2 - x3 + f * (3 * (x1 - x2) + x3 - x0))));
      }
    });
    for (let i = Math.floor(free); i < n; i++) {
      const x = Math.min(1, (i - free) / off);
      if (x > 0) out[i] *= Math.exp(-5 * x) * (1 - x); // der Dämpfer fällt auf die Saite, der Bogen geht weg, die Luft ist alle
    }
    return out;
  });
}
