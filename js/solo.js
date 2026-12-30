// Einzelne echte Stimmen für die Synths „Happy-Stimme“, „Solo-Aaah“, „Solo-Oooh“ und „Pitch-Mann“: kurze Aufnahmen, ein gesungener Ton nach dem anderen.
// Piepsig werden sie wie früher auf den Rave-Platten: tiefer gesungen, dann schneller abgespielt.
// Woher sie kommen, steht in samples/voice/QUELLE.txt. Sie sind CC0, man muss also niemanden nennen.

import { ringOut } from './tune.js';
import { seededNoise } from './dsp.js';

const RATE = 44100;
const MARK = 2000;   // hier steht in jeder Datei ein Knacks. Daran sieht man, wie weit MP3 alles verschoben hat
const AFTER = 5000;  // so viele Werte gehen nach der Schleife noch weiter
const RELEASE = 0.09; // Sekunden. So schnell verstummt ein Ton, wenn er losgelassen wird
const HALL = 0.33;    // Sekunden, siehe hallOf()
const EDGE = 2000;   // Die Schleife fängt etwas später an, damit sie sicher hinter der Überblendung liegt
// Je Aufnahme: [gesungener Ton als MIDI-Nummer, so viel daneben in Hundertstel Halbtönen, Anfang in der Datei, Anfang der Schleife darin, Länge der Schleife].
const TAKES = {
  // Frau, „Aaah“
  ah: [
    [55, 5, 8000, 30869, 85888], [57, -30, 132049, 30869, 75784], [59, -20, 245994, 46304, 79896], [60, -47, 379486, 48509, 73900],
    [62, 0, 509187, 44099, 78544], [64, -10, 639122, 48509, 75884], [65, 0, 770807, 41894, 81736], [67, 5, 901729, 35279, 77468],
    [69, -15, 1021768, 41894, 85264], [71, -25, 1156218, 46304, 77904], [72, -20, 1287718, 39689, 75000], [74, -25, 1409699, 46304, 79852],
    [76, 15, 1543147, 48509, 79276], [77, 18, 1678224, 41894, 80196], [79, 10, 1807606, 48509, 81516],
  ],
  // Dieselbe Frau, „Oooh“
  oh: [
    [55, 35, 8000, 46304, 75952], [57, 13, 137548, 48509, 81584], [59, -55, 274933, 30869, 84228], [60, -15, 397322, 30869, 84212],
    [62, -20, 519695, 30869, 74540], [64, -7, 632396, 30869, 81588], [65, 25, 752145, 48509, 83956], [67, 15, 891902, 48509, 85908],
    [69, -7, 1033611, 30869, 80736], [71, 3, 1152508, 33074, 79508], [72, -15, 1272382, 41894, 73016], [74, 15, 1394584, 48509, 80472],
    [76, 5, 1530857, 30869, 71520], [77, 15, 1640538, 39689, 77120], [79, 15, 1764639, 41894, 85344],
  ],
  // Mann, „Aaah“
  mann: [
    [48, 90, 8000, 44099, 80540], [49, 43, 139931, 46304, 77488], [50, 13, 271015, 30869, 85196], [51, 3, 394372, 39689, 82800],
    [52, -5, 524153, 33074, 83116], [53, 5, 647635, 48509, 79076], [54, -5, 782512, 30869, 73596], [55, -7, 894269, 35279, 78588],
    [56, 18, 1015428, 48509, 79704], [57, -20, 1150933, 48509, 72584], [58, -37, 1279318, 33074, 78768], [59, -45, 1398452, 44099, 72216],
    [60, -22, 1522059, 39689, 72452], [61, -37, 1641492, 35279, 73524], [62, -50, 1757587, 30869, 77764], [63, -40, 1873512, 46304, 85888],
    [64, -62, 2012996, 48509, 83692], [65, -22, 2152489, 41894, 70644], [66, -45, 2272319, 39689, 80664], [67, -25, 2399964, 35279, 79200],
    [68, -20, 2521735, 39689, 81716], [69, -42, 2650432, 30869, 85680], [70, -45, 2774273, 35279, 76728],
  ],
};

const loaded = new Map(); // 'ah' -> [{ midi, data, length, end }]

async function load(name) {
  const res = await fetch(new URL(`../samples/voice/solo-${name}.mp3`, import.meta.url));
  if (!res.ok) throw new Error(`solo-${name}: ${res.status}`);
  const all = (await new OfflineAudioContext(1, 1, RATE).decodeAudioData(await res.arrayBuffer())).getChannelData(0);
  const moved = all.slice(0, 6000).reduce((top, v, i, d) => (Math.abs(v) > Math.abs(d[top]) ? i : top), 0) - MARK;
  loaded.set(name, TAKES[name].map(([midi, off, from, start, length]) => {
    const data = all.slice(from + moved, from + moved + start + length + AFTER);
    return { midi: midi + off / 100, at: midi, data, swell: swellOf(data), length, end: start + EDGE + length };
  }));
}

// Wie laut eine Aufnahme wann ist: ein Wert alle HOP Werte, über jeweils 60 Millisekunden gemittelt.
const HOP = 441;
function swellOf(data) {
  const out = new Float32Array(Math.ceil(data.length / HOP) + 1);
  for (let k = 0; k < out.length; k++) {
    const from = Math.max(0, k * HOP - 3 * HOP), to = Math.min(data.length, k * HOP + 3 * HOP);
    let sum = 0;
    for (let i = from; i < to; i++) sum += data[i] * data[i];
    out[k] = Math.sqrt(sum / Math.max(1, to - from)) + 1e-3;
  }
  return out;
}
function swellAt(swell, pos) {
  const k = Math.floor(pos / HOP), f = pos / HOP - k;
  return swell[k] + f * (swell[k + 1] - swell[k]);
}

// Fertig, sobald die Aufnahmen da sind. Fehlt eine (offline), singt dafür die berechnete Stimme.
export const soloLoaded = globalThis.OfflineAudioContext
  ? Promise.all(Object.keys(TAKES).map((name) => load(name).catch((err) => console.warn('Eine Solo-Stimme fehlt:', err)))) : Promise.resolve();
export const haveSolo = (name) => loaded.has(name);

// Einen Ton singen, gibt [links, rechts] zurück. pitch, stretch, dur und pace wie bei renderKit() in kits.js.
// layers: die Stimmen, je [so viele Halbtöne höher als gesungen, die wievielt-nächste Aufnahme, verstimmt in Hundertstel, von links -1 bis rechts 1, Lautstärke, Sekunden später].
export function singSolo({ singer, layers, hall, gain }, rate, pitch, stretch, dur, pace) {
  const midi = 69 + 12 * Math.log2(pitch), hold = Math.max(0.05, dur * stretch), room = dur * (pace - stretch);
  const release = ringOut(RELEASE, pace, room), space = hallOf(rate, ringOut(HALL, pace, room));
  const n = Math.ceil((hold + release) * rate);
  const send = new Float32Array(n), dry = [new Float32Array(n), new Float32Array(n)];
  for (const [up, nth, cents, pan, level, late] of layers) {
    const sung = midi - up, away = (x) => Math.abs(x.at - sung);
    const { midi: is, at, data, swell, length, end } = [...loaded.get(singer)].sort((a, b) => away(a) - away(b))[nth];
    const speed = (Math.pow(2, (midi - is + cents / 100) / 12) * RATE) / rate;
    const left = level * gain * (1 - pan), right = level * gain * (1 + pan);
    const first = Math.round(late * pace * rate), count = n - first, attack = 0.006 * rate, leave = release * rate;
    // Eine Aufnahme läuft immer gleich schnell. Damit gestauchte und gezogene Töne trotzdem so an- und abschwellen wie das Original,
    // wird sie dort so laut gemacht, wie sie im Original an dieser Stelle (then) wäre.
    let pos = 0, step = speed, then = 0, louder = 1, more = 0;
    for (let i = 0; i < count; i++) {
      if (i % 16 === 0) {
        // Von knapp darunter in den Ton rutschen, wie beim Singen. Zittern kommt erst nach einer Viertelsekunde, bei jeder Stimme an einer anderen Stelle.
        const t = i / rate / pace;
        const bend = -0.35 * Math.exp(-t / 0.03) + 0.18 * Math.max(0, Math.min(1, (t - 0.25) / 0.3)) * Math.sin(2 * Math.PI * 6.2 * t + at);
        step = speed * Math.pow(2, bend / 12);
        if (pace !== 1) {
          const next = Math.max(0.2, Math.min(5, swellAt(swell, then) / swellAt(swell, pos)));
          if (!i) louder = next;
          more = (next - louder) / 16;
          then += (16 * speed) / pace;
          while (then >= end) then -= length;
        }
      }
      const k = pos | 0, f = pos - k;
      // Weiche Kurve durch vier Werte, damit hohe Töne nicht kratzen.
      const x0 = data[k ? k - 1 : 0], x1 = data[k], x2 = data[k + 1], x3 = data[k + 2];
      let v = x1 + 0.5 * f * (x2 - x0 + f * (2 * x0 - 5 * x1 + 4 * x2 - x3 + f * (3 * (x1 - x2) + x3 - x0)));
      if (i < attack) v *= i / attack;
      if (count - i < leave) v *= Math.pow((count - i) / leave, 1.5);
      if (pace !== 1) v *= louder += more;
      send[first + i] += level * gain * hall * v;
      dry[0][first + i] += left * v;
      dry[1][first + i] += right * v;
      pos += step;
      while (pos >= end) pos -= length;
    }
  }
  const out = inHall(send, space);
  for (let c = 0; c < 2; c++) for (let i = 0; i < n; i++) out[c][i] += dry[c][i];
  return out;
}

// ---------- Hall ----------
// Rauschen, links und rechts verschieden, das nach sec Sekunden auf gut ein Drittel gefallen ist. Jeder Wert des Klangs stößt es einmal an.
// Das sind zu viele Rechnungen, deshalb geht es über Frequenzen (FFT). Links steht im Realteil und rechts im Imaginärteil, so reicht ein Durchgang für beide.

const halls = new Map();

function hallOf(rate, sec) {
  sec = Math.min(2, Math.max(0.02, Math.round(sec * 50) / 50)); // länger dauert zu lange
  const key = `${rate} ${sec}`;
  if (halls.has(key)) return halls.get(key);
  const length = Math.ceil(sec * 5.2 * rate), size = 2 ** Math.ceil(Math.log2(length * 1.4)), noise = seededNoise();
  const sides = [new Float64Array(size), new Float64Array(size)];
  for (const d of sides) {
    const last = [0, 0, 0, 0, 0], fall = Math.exp(-1 / rate / sec), from = Math.round(0.055 * sec * rate);
    let sum = 0, power = 0, level = 1;
    for (let i = from; i < length; i++) {
      const v = noise() * (level *= fall);
      sum += v - last[i % 5]; // Mittel aus fünf Werten macht es weicher
      last[i % 5] = v;
      d[i] = sum;
      power += sum * sum;
    }
    const to = 1 / Math.sqrt(power);
    for (let i = from; i < length; i++) d[i] *= to * Math.min(1, (length - i) / 2000);
  }
  fft(...sides);
  const hall = { size, length, re: sides[0], im: sides[1] };
  if (halls.size >= 12) halls.delete(halls.keys().next().value);
  halls.set(key, hall);
  return hall;
}

function inHall(send, hall) {
  const { size } = hall;
  const total = send.length + hall.length, out = [new Float32Array(total), new Float32Array(total)];
  const block = size - hall.length, re = new Float64Array(size), im = new Float64Array(size);
  for (let at = 0; at < send.length; at += block) {
    re.fill(0);
    im.fill(0);
    re.set(send.subarray(at, at + block));
    fft(re, im);
    // Rückwärts geht es mit derselben FFT, wenn man vorher und nachher die Seiten tauscht.
    for (let i = 0; i < size; i++) {
      const a = re[i], b = im[i], c = hall.re[i], d = hall.im[i];
      re[i] = a * d + b * c;
      im[i] = a * c - b * d;
    }
    fft(re, im);
    const count = Math.min(size, total - at);
    for (let i = 0; i < count; i++) {
      out[0][at + i] += im[i] / size;
      out[1][at + i] += re[i] / size;
    }
  }
  return out;
}

const tables = new Map(); // je Größe einmal ausgerechnet

function fft(re, im) {
  const size = re.length;
  if (!tables.has(size)) {
    const cos = new Float64Array(size / 2), sin = new Float64Array(size / 2), swap = new Uint32Array(size);
    for (let i = 0; i < size / 2; i++) { cos[i] = Math.cos((2 * Math.PI * i) / size); sin[i] = -Math.sin((2 * Math.PI * i) / size); }
    for (let i = 1; i < size; i++) swap[i] = (swap[i >> 1] >> 1) | (i & 1 ? size >> 1 : 0);
    tables.set(size, { cos, sin, swap });
  }
  const { cos, sin, swap } = tables.get(size);
  for (let i = 0; i < size; i++) {
    const j = swap[i];
    if (j > i) { let x = re[i]; re[i] = re[j]; re[j] = x; x = im[i]; im[i] = im[j]; im[j] = x; }
  }
  for (let half = 1; half < size; half *= 2) {
    const jump = size / 2 / half;
    for (let from = 0; from < size; from += 2 * half) {
      for (let k = 0, w = 0; k < half; k++, w += jump) {
        const a = from + k, b = a + half, x = re[b] * cos[w] - im[b] * sin[w], y = re[b] * sin[w] + im[b] * cos[w];
        re[b] = re[a] - x;
        im[b] = im[a] - y;
        re[a] += x;
        im[a] += y;
      }
    }
  }
}
