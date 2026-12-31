// Das Klavier: echte Aufnahmen eines Steinway-Flügels, jeder vierte Halbton. Die Töne dazwischen werden aus dem nächsten schneller oder langsamer abgespielt.
// Woher sie kommen, steht in samples/piano/QUELLE.txt. Sie sind CC0, man muss also niemanden nennen.

import { soloLoaded } from './solo.js';
import { ringOut } from './tune.js';

const RATE = 44100;
const MARK = 2000;    // hier steht in der Datei ein Knacks. Daran sieht man, wie weit MP3 alles verschoben hat
const RELEASE = 0.22; // Sekunden. So schnell verstummt ein Ton, wenn die Taste losgelassen wird
const GAIN = 1.8;     // so laut wie die anderen Synths
// Je Aufnahme: [Ton als MIDI-Nummer, so viel daneben in Hundertstel Halbtönen, Anfang in der Datei, Länge].
const TAKES = [
  [32, -21, 8000, 308700], [36, -11, 319700, 308700], [40, -5, 631400, 308700], [44, -10, 943100, 308700], [48, 1, 1254800, 308700],
  [52, 2, 1566500, 286650], [56, -2, 1856150, 286650], [60, -1, 2145800, 264600], [64, -4, 2413400, 264600], [68, -2, 2681000, 264600],
  [72, -3, 2948600, 220500], [76, 3, 3172100, 198450], [80, -2, 3373550, 176400], [84, -3, 3552950, 132300], [88, 6, 3688250, 110250],
  [92, 3, 3801500, 97020], [96, 14, 3901520, 88200], [100, 5, 3992720, 70560], [104, 9, 4066280, 61739],
];

let takes = null; // [{ midi, at, sides: [links, rechts] }], swell kommt erst dazu, wenn ein Ton gestaucht wird

async function load() {
  await soloLoaded; // nacheinander, sonst kommen beim Start alle Sounds später
  const res = await fetch(new URL('../samples/piano/piano.mp3', import.meta.url));
  if (!res.ok) throw new Error(`piano: ${res.status}`);
  const file = await new OfflineAudioContext(2, 1, RATE).decodeAudioData(await res.arrayBuffer());
  const all = [0, 1].map((c) => file.getChannelData(Math.min(c, file.numberOfChannels - 1)));
  const moved = all[0].slice(0, 6000).reduce((top, v, i, d) => (Math.abs(v) > Math.abs(d[top]) ? i : top), 0) - MARK;
  takes = TAKES.map(([at, off, from, length]) => {
    return { midi: at + off / 100, at, sides: all.map((d) => d.slice(from + moved, from + moved + length)) };
  });
}

// Fertig, sobald die Aufnahmen da sind. Fehlen sie (offline), spielt dafür das Rave-Piano.
export const pianoLoaded = globalThis.OfflineAudioContext
  ? load().catch((err) => console.warn('Die Klavier-Aufnahmen fehlen:', err)) : Promise.resolve();
export const havePiano = () => !!takes;

// Wie laut eine Aufnahme wann ist: ein Wert alle HOP Werte, über jeweils 40 Millisekunden gemittelt.
const HOP = 441;
function swellOf([l, r]) {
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

// Einen Ton spielen, gibt [links, rechts] zurück. pitch, stretch, dur und pace wie bei renderKit() in kits.js.
export function playPiano(rate, pitch, stretch, dur, pace) {
  const midi = 69 + 12 * Math.log2((220 * pitch) / 440), hold = Math.max(0.05, dur * stretch);
  const release = ringOut(RELEASE, pace, dur * (pace - stretch));
  const take = takes.reduce((best, x) => (Math.abs(x.at - midi) < Math.abs(best.at - midi) ? x : best));
  const { midi: is, sides } = take, swell = pace === 1 ? null : (take.swell ||= swellOf(sides));
  const speed = (Math.pow(2, (midi - is) / 12) * RATE) / rate, length = sides[0].length;
  // Ist die Aufnahme zu Ende, ist auch der Ton verklungen.
  const n = Math.max(1, Math.min(Math.ceil((hold + release) * rate), Math.floor((length - 3) / speed)));
  // Eine Aufnahme läuft immer gleich schnell. Damit gestauchte und gezogene Töne trotzdem so verklingen wie das Original,
  // wird sie dort so laut gemacht, wie sie im Original an dieser Stelle wäre.
  const level = new Float32Array(n), free = hold * rate, off = release * rate;
  const louder = (i) => (pace === 1 ? 1 : Math.max(0.05, Math.min(12, swellAt(swell, (i * speed) / pace) / swellAt(swell, i * speed))));
  for (let from = 0, a = louder(0); from < n; from += 64) {
    const b = louder(from + 64);
    for (let k = 0; k < 64 && from + k < n; k++) level[from + k] = GAIN * (a + ((b - a) * k) / 64);
    a = b;
  }
  for (let i = Math.floor(free); i < n; i++) {
    const x = Math.min(1, (i - free) / off);
    if (x > 0) level[i] *= Math.exp(-5 * x) * (1 - x); // der Dämpfer fällt auf die Saite
  }
  return sides.map((d) => {
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const pos = i * speed, k = Math.floor(pos), f = pos - k;
      // Weiche Kurve durch vier Werte, damit hohe Töne nicht kratzen.
      const x0 = d[k ? k - 1 : 0], x1 = d[k], x2 = d[k + 1], x3 = d[k + 2];
      out[i] = level[i] * (x1 + 0.5 * f * (x2 - x0 + f * (2 * x0 - 5 * x1 + 4 * x2 - x3 + f * (3 * (x1 - x2) + x3 - x0))));
    }
    return out;
  });
}
