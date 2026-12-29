// Effekte für Stimmen im Sound-Labor: erst sauber und gleich laut, dann auf den Ton gezogen, gedoppelt oder als Synth.
// Aufbau der Einträge wie in lab-fx.js, dort hängen sie im Regal. Gespeicherte Sounds hängen davon ab: Kennungen und Klang nicht ändern.
// voice: 1 hilft nur Stimmen und Aufnahmen, eine Kick bleibt damit fast, wie sie ist.

import { biquad, corner, loudest, seededNoise } from './dsp.js';
import { isGoodPitch } from './instruments.js';

const GROUP = 'Stimme';
const ROOT = 110;         // Grundton des Tools (A). Alle Bässe und Synths haben ihn, deshalb passt die Stimme danach zum Song.
const MIDDLE = 0.5;       // so viele Halbtöne muss ein anderer Ton näher sein, bevor Auto-Tune wechselt. Sonst flattert es dazwischen
const loudSides = (sides, rate) => Math.max(...sides.map((d) => loudest(d, rate)));
const monoOf = ([l, r]) => (r ? l.map((x, i) => (x + r[i]) / 2) : l);
const pick = (list, b) => list[Math.round(b * (list.length - 1))];

// Welche Töne darf Auto-Tune nehmen? Halbtöne über dem Grundton.
const TONES = [
  ['alle', () => true],
  ['passende', isGoodPitch],
  ['wenige', (p) => [0, 3, 7, 10].includes(((p % 12) + 12) % 12)],
  ['nur einer', (p) => p % 12 === 0],
];
const SYNTHS = ['Bass', 'Akkord', 'Hoover', 'folgt dir', 'Flüstern'];

// ---------- Rauschen weg ----------

// Fourier-Transformation an Ort und Stelle, Länge eine Zweierpotenz.
function fft(re, im, back) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len *= 2) {
    const half = len / 2, w = ((back ? 2 : -2) * Math.PI) / len;
    for (let k = 0; k < half; k++) {
      const c = Math.cos(w * k), s = Math.sin(w * k);
      for (let i = k; i < n; i += len) {
        const j = i + half, x = re[j] * c - im[j] * s, y = re[j] * s + im[j] * c;
        re[j] = re[i] - x; im[j] = im[i] - y;
        re[i] += x; im[i] += y;
      }
    }
  }
  if (back) for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n; }
}

const FRAME = 2048, HOP = FRAME / 4;

// Wie laut ist es wo? Pro Fenster ein Wert, dazu die lauten Stellen und die leisesten, in denen nur noch das Zimmer rauscht.
function quietParts(sides) {
  const n = sides[0].length, levels = [];
  for (let at = -FRAME + HOP; at < n; at += HOP) {
    let sum = 0;
    const from = Math.max(0, at), to = Math.min(n, at + FRAME);
    for (const d of sides) for (let i = from; i < to; i++) sum += d[i] * d[i];
    levels.push(Math.sqrt(sum / (to - from) / sides.length));
  }
  // Ganz stille Fenster zählen nicht mit, die sagen nichts über das Rauschen. Am Rand sind die Fenster nur halb voll.
  const heard = levels.map((v, k) => [v, k]).filter(([v, k]) => v > 1e-5 && k > 2 && k < levels.length - 3).sort((x, y) => x[0] - y[0]);
  const loud = heard.length ? heard[Math.floor(heard.length * 0.95)][0] : 0;
  const quiet = heard.slice(0, Math.max(3, Math.round(heard.length * 0.1)));
  const noise = heard.length > 8 ? quiet[quiet.length >> 1][0] : 0;
  // Ohne Pausen ist auch die leiseste Stelle noch Klang und kein Rauschen.
  return { levels, loud, noise, quiet: noise < loud * 0.2 ? quiet.map(([, k]) => k) : [] };
}

function clean(sides, a, b, rate) {
  const n = sides[0].length, right = sides[1] || sides[0], { levels, loud, noise, quiet } = quietParts(sides);
  const win = Float64Array.from({ length: FRAME }, (_, i) => Math.sin((Math.PI * (i + 0.5)) / FRAME));
  const re = new Float64Array(FRAME), im = new Float64Array(FRAME), half = FRAME / 2;
  // Links und rechts in einem Durchgang: eine Seite steht im reellen Teil, die andere im imaginären.
  const load = (k) => {
    const at = k * HOP - FRAME + HOP;
    for (let i = 0; i < FRAME; i++) { re[i] = (sides[0][at + i] || 0) * win[i]; im[i] = (right[at + i] || 0) * win[i]; }
    fft(re, im);
    return at;
  };
  const power = (k) => { const m = (FRAME - k) % FRAME; return (re[k] ** 2 + im[k] ** 2 + re[m] ** 2 + im[m] ** 2) / 2; };
  const print = new Float64Array(half + 1); // Fingerabdruck vom Rauschen: so laut ist es in jeder Höhe
  for (const q of quiet) { load(q); for (let k = 0; k <= half; k++) print[k] += power(k) / quiet.length; }

  const least = Math.pow(10, (-36 * a) / 20), limit = Math.max(noise * (quiet.length ? 1.6 : 0), loud * 0.005 * Math.pow(30, b));
  const out = [new Float32Array(n), new Float32Array(n)];
  const raw = new Float64Array(half + 1), mask = new Float64Array(half + 1).fill(least);
  let gate = least;
  for (let f = 0; f < levels.length; f++) {
    const at = load(f);
    for (let k = 0; k <= half; k++) raw[k] = Math.max(least, 1 - Math.min(1, ((1 + 5 * a) * print[k]) / (power(k) + 1e-12)));
    // Ruhig nach unten und mit den Nachbarn gemittelt, sonst zwitschert der Rest.
    for (let k = 0; k <= half; k++) {
      const v = (raw[Math.max(0, k - 1)] + 2 * raw[k] + raw[Math.min(half, k + 1)]) / 4;
      mask[k] = v > mask[k] ? v : v + (mask[k] - v) * 0.6;
    }
    const open = Math.max(least, Math.min(1, levels[f] / limit) ** 3);
    gate = open > gate ? open : open + (gate - open) * 0.65;
    for (let k = 0; k < FRAME; k++) { const g = mask[k <= half ? k : FRAME - k] * gate; re[k] *= g; im[k] *= g; }
    fft(re, im, true);
    for (let i = Math.max(0, -at); i < FRAME && at + i < n; i++) { const w = win[i] / 2; out[0][at + i] += re[i] * w; out[1][at + i] += im[i] * w; }
  }
  return out;
}

// ---------- Kompressor ----------

// Leises hoch, Lautes runter. Er schaut ein paar Millisekunden voraus, deshalb rutscht ihm kein Anschlag durch.
function compress(sides, a, b, rate) {
  const n = sides[0].length, aim = loudSides(sides, rate), floor = aim * 0.015, most = Math.pow(10, (6 + 18 * a) / 20), ahead = Math.round(0.004 * rate);
  const up = 1 - Math.exp(-1 / (0.002 * rate)), down = 1 - Math.exp(-1 / ((0.3 * Math.pow(0.1, b)) * rate));
  const turn = new Float32Array(n);
  let level = 0;
  for (let i = 0; i < n + ahead; i++) {
    let v = 0;
    if (i < n) for (const d of sides) v = Math.max(v, d[i] * d[i]);
    level += (v * 2 - level) * (v * 2 > level ? up : down);
    if (i < ahead) continue;
    const now = Math.sqrt(level) + 1e-7;
    // Unter dem Boden ist nur noch Rauschen, das soll nicht mit hochkommen.
    turn[i - ahead] = Math.min(most, Math.pow(aim / now, 0.9 * a)) * Math.min(1, (now / floor) ** 2);
  }
  const top = aim * (4 - 2.2 * a);
  return sides.map((d) => d.map((x, i) => top * Math.tanh((x * turn[i]) / top)));
}

// ---------- Auto-Tune ----------

// Tonhöhe alle 5 ms in Hz, 0 = kein Ton (S, T, Atmer, Pause).
export function findPitch(mono, rate) {
  const jump = Math.max(1, Math.round(rate / 11025)), low = rate / jump;
  const f1 = biquad('lowpass', 1800, 0.6, rate), f2 = biquad('lowpass', 1800, 0.6, rate);
  const d = new Float32Array(Math.ceil(mono.length / jump));
  for (let i = 0; i < mono.length; i++) { const v = f2(f1(mono[i])); if (i % jump === 0) d[i / jump] = v; }
  const hop = 0.005 * low, most = Math.ceil(low / 65), least = Math.floor(low / 1000), size = Math.round(0.026 * low);
  const count = Math.ceil(d.length / hop), out = new Float32Array(count), like = new Float32Array(most + 2), quiet = (loudest(d, low) * 0.04) ** 2 * size * 2;
  for (let k = 0; k < count; k++) {
    const mid = Math.round(k * hop);
    let top = 0;
    for (let lag = least - 1; lag <= most + 1; lag++) {
      const from = mid - ((size + lag) >> 1);
      let same = 0, all = 0;
      for (let i = Math.max(0, from), end = Math.min(d.length - lag, from + size); i < end; i++) { const x = d[i], y = d[i + lag]; same += x * y; all += x * x + y * y; }
      like[lag] = all > quiet ? (2 * same) / all : 0;
      if (lag >= least && lag <= most && like[lag] >= like[lag - 1]) top = Math.max(top, like[lag]);
    }
    if (top < 0.7) continue;
    // Die erste gute Stelle ist der Ton, spätere sind Vielfache davon.
    for (let lag = least; lag <= most; lag++) {
      const y = like[lag], l = like[lag - 1], r = like[lag + 1];
      if (y < top * 0.9 || y < l || y < r) continue;
      const bend = l - 2 * y + r;
      out[k] = low / (lag + (bend ? (0.5 * (l - r)) / bend : 0));
      break;
    }
  }
  // Einzelne Ausreißer weg.
  return out.map((v, k) => {
    const near = [...out.subarray(Math.max(0, k - 2), k + 3)].filter(Boolean).sort((x, y) => x - y);
    return near.length < 3 ? 0 : v && Math.abs(Math.log2(v / near[near.length >> 1])) < 0.15 ? v : near[near.length >> 1];
  });
}

const semi = (hz) => 12 * Math.log2(hz / ROOT);
// Nächster erlaubter Ton. last: der von eben, der darf etwas länger bleiben.
function nearest(p, allowed, last) {
  let best = null, way = Infinity;
  for (let q = Math.floor(p) - 12; q <= p + 13; q++) {
    const far = Math.abs(p - q) - (q === last ? MIDDLE : 0);
    if (allowed(q) && far < way) { best = q; way = far; }
  }
  return best;
}

// Stellen, an denen sich die Welle wiederholt. Ohne Ton alle 5 ms eine.
function periods(mono, pitch, rate) {
  const n = mono.length, hop = 0.005 * rate, free = Math.round(hop), marks = [0];
  const hzAt = (i) => pitch[Math.min(pitch.length - 1, Math.round(i / hop))] || 0;
  let sung = false;
  while (marks.at(-1) < n) {
    const last = marks.at(-1), hz = hzAt(last), len = hz ? rate / hz : free;
    let next = Math.round(last + len);
    if (hz && !sung) {
      // Anfang vom Ton: auf die höchste Stelle der Welle.
      let top = -1;
      for (let i = last + 1; i <= last + len && i < n; i++) if (Math.abs(mono[i]) > top) { top = Math.abs(mono[i]); next = i; }
    } else if (hz) {
      const half = Math.round(len / 2), wide = Math.round(len * 0.15), start = next;
      const like = (at, by) => { let s = 0, e = 1e-9; for (let i = -half; i < half; i += by) { const y = mono[at + i] || 0; s += (mono[last + i] || 0) * y; e += y * y; } return s / Math.sqrt(e); };
      const seek = (from, to, by, jump) => { let top = -Infinity; for (let p = from; p <= to; p += by) { const v = like(p, jump); if (v > top) { top = v; next = p; } } };
      seek(start - wide, start + wide, 3, 4);
      seek(next - 2, next + 2, 1, 2);
    }
    sung = !!hz;
    marks.push(Math.max(last + 8, next));
  }
  return marks;
}

// Andere Tonhöhe bei gleicher Länge und gleichem Mund: Die Welle wird Runde für Runde enger oder weiter gelegt. factor(Stelle).
function retune(sides, marks, factor) {
  const n = sides[0].length, out = sides.map(() => new Float32Array(n));
  for (let t = 0, k = 0; t < n;) {
    while (k < marks.length - 1 && Math.abs(marks[k + 1] - t) <= Math.abs(marks[k] - t)) k++;
    const m = marks[k], right = (marks[k + 1] ?? m + 200) - m, left = k ? m - marks[k - 1] : right, at = Math.round(t);
    sides.forEach((d, c) => {
      for (let i = -left; i < right; i++) {
        const to = at + i;
        if (to >= 0 && to < n) out[c][to] += (d[m + i] || 0) * (0.5 + 0.5 * Math.cos((Math.PI * i) / (i < 0 ? left : right)));
      }
    });
    if (!k) for (let i = 0; i < right && i < n; i++) sides.forEach((d, c) => { out[c][i] = d[i] * (0.5 + 0.5 * Math.cos((Math.PI * i) / right)); });
    t += Math.max(8, right / factor(at));
  }
  return out;
}

function autotune(sides, a, b, rate, at) {
  const mono = monoOf(sides), pitch = findPitch(mono, rate), allowed = pick(TONES, b)[1];
  const much = Math.min(1, a * 1.6), slow = Math.exp(-0.005 / (0.0005 + 0.15 * (1 - a) ** 2));
  let note = null, move = 0, rest = 0;
  // Welcher Ton gemeint ist, entscheidet der Durchschnitt drumherum. Sonst springt es bei jedem Zittern der Stimme.
  const meant = (k) => { let sum = 0, count = 0; for (let i = Math.max(0, k - 14); i <= k + 14 && i < pitch.length; i++) if (pitch[i]) { sum += semi(pitch[i]); count++; } return sum / count; };
  const moves = pitch.map((hz, k) => {
    if (!hz) { if (++rest > 10) { note = null; move = 0; } return move; }
    rest = 0;
    const p = semi(hz);
    note = nearest(meant(k), allowed, note);
    move = (note - p) + (move - (note - p)) * slow;
    return move;
  });
  if (!pitch.some(Boolean)) return sides;
  return retune(sides, periods(mono, pitch, rate), (i) => {
    const x = i / rate / 0.005, k = Math.min(pitch.length - 1, Math.round(x));
    return pitch[k] ? Math.pow(2, (moves[k] * much * at(i)) / 12) : 1;
  });
}

// ---------- Doppeln ----------

// Vier weitere Male gesungen: jede Kopie kommt etwas später, schwankt in Zeit und Höhe wie ein Mensch und steht an einer anderen Stelle.
function double(sides, a, b, rate, at) {
  const n = sides[0].length + Math.ceil(0.08 * rate), noise = seededNoise(), mono = monoOf(sides);
  const dry = sides.map((d) => { const out = new Float32Array(n); out.set(d); return out; });
  const wide = 0.35 + 0.65 * b;
  [[0.013, -1], [0.019, 1], [0.031, -0.6], [0.037, 0.6]].forEach(([late, side]) => {
    // Alle 0,4 s ein neues zufälliges Ziel, dazwischen weich.
    const spots = Array.from({ length: Math.ceil(n / rate / 0.4) + 2 }, () => noise());
    const [l, r] = [Math.sqrt((1 - side * wide) / 2), Math.sqrt((1 + side * wide) / 2)], much = a * 0.8;
    for (let i = 0; i < n; i++) {
      const x = i / rate / 0.4, k = Math.floor(x), f = x - k, soft = f * f * (3 - 2 * f);
      const p = i - (late * (0.8 + 0.6 * b) + 0.0035 * (spots[k] + (spots[k + 1] - spots[k]) * soft)) * rate, j = Math.floor(p);
      if (j < 0) continue;
      const v = ((mono[j] || 0) * (1 - (p - j)) + (mono[j + 1] || 0) * (p - j)) * much * at(i);
      dry[0][i] += v * l;
      if (dry[1]) dry[1][i] += v * r;
    }
  });
  return dry;
}

// ---------- Vocoder ----------

// Der Synth, der sprechen soll, links und rechts.
function talker(kind, n, rate, mono) {
  const noise = seededNoise(), out = [new Float32Array(n), new Float32Array(n)];
  if (kind === 'Flüstern') { for (let i = 0; i < n; i++) { out[0][i] = noise(); out[1][i] = noise(); } return out; }
  let follow = null;
  if (kind === 'folgt dir') {
    const pitch = findPitch(mono, rate);
    let hz = pitch.find(Boolean) || ROOT, note = null;
    follow = pitch.map((v) => { if (v) { note = nearest(semi(v), isGoodPitch, note); hz = ROOT * Math.pow(2, note / 12); } return hz; });
  }
  const notes = { Bass: [0, 0, 12], Akkord: [0, 12, 15, 19, 24], Hoover: [0, 0, 12, 12, 19], 'folgt dir': [0, 0, 12] }[kind];
  const base = kind === 'Bass' ? ROOT / 2 : ROOT, off = kind === 'Hoover' ? 0.22 : 0.07;
  notes.forEach((p, v) => out.forEach((d, c) => {
    const tone = Math.pow(2, (p + off * (((v * 2 + c) % 5) - 2)) / 12);
    let ph = (v * 0.37 + c * 0.21) % 1, hz = follow ? follow[0] : base;
    for (let i = 0; i < n; i++) {
      if (follow) hz += (follow[Math.min(follow.length - 1, Math.floor(i / rate / 0.005))] - hz) * 0.002;
      const wob = kind === 'Hoover' ? 1 + 0.006 * Math.sin((2 * Math.PI * (4.5 + v * 0.3) * i) / rate) : 1, dt = (hz * tone * wob) / rate;
      ph += dt;
      if (ph >= 1) ph -= 1;
      d[i] += 2 * ph - 1 - corner(ph, dt);
    }
  }));
  // Etwas Rauschen dazu, sonst fehlen S, T und K.
  out.forEach((d) => { for (let i = 0; i < n; i++) d[i] += 0.25 * noise(); });
  return out;
}

const BANDS = 22;
// Zweimal derselbe Bandpass wie in dsp.js, in einer Schleife, weil hier Hunderte Millionen Werte durchlaufen.
function narrow(from, to, hz, rate) {
  const w = (2 * Math.PI * hz) / rate, alpha = Math.sin(w) / 10, a0 = 1 + alpha, b = alpha / a0, a1 = (-2 * Math.cos(w)) / a0, a2 = (1 - alpha) / a0;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0, z1 = 0, z2 = 0;
  for (let i = 0; i < from.length; i++) {
    const x = from[i] + 1e-12, y = b * (x - x2) - a1 * y1 - a2 * y2, z = b * (y - y2) - a1 * z1 - a2 * z2;
    x2 = x1; x1 = x; y2 = y1; y1 = y; z2 = z1; z1 = z;
    to[i] = z;
  }
}

function vocode(sides, a, b, rate) {
  const n = sides[0].length, mono = monoOf(sides), synth = talker(pick(SYNTHS, b), n, rate, mono);
  const wet = [new Float32Array(n), new Float32Array(n)], soft = 1 - Math.exp(-1 / (0.006 * rate)), high = Math.min(9000, rate * 0.4);
  const level = new Float32Array(n), tone = new Float32Array(n);
  for (let k = 0; k < BANDS; k++) {
    // Jede Höhe einzeln: So laut die Stimme dort gerade ist, so laut wird dort der Synth.
    const hz = 110 * Math.pow(high / 110, k / (BANDS - 1));
    narrow(mono, tone, hz, rate);
    let v = 0, w = 0;
    for (let i = 0; i < n; i++) { v += (Math.abs(tone[i]) - v) * soft; w += (v - w) * soft; level[i] = w; }
    synth.forEach((d, c) => {
      narrow(d, tone, hz, rate);
      let sum = 1e-9;
      for (let i = 0; i < n; i++) { sum += tone[i] * tone[i]; }
      const same = 1 / Math.sqrt(sum / n);
      for (let i = 0; i < n; i++) wet[c][i] += tone[i] * level[i] * same;
    });
  }
  const same = loudSides(sides, rate) / Math.max(1e-6, loudSides(wet, rate));
  return sides.map((d, c) => d.map((x, i) => x * (1 - a) + wet[c][i] * same * a));
}

export const VOICE_FX = [
  { group: GROUP, id: 'clean', name: 'Rauschen weg', color: '#9be7c4', isNew: 1, voice: 1, tip: 'Macht die Pausen still', a: ['Stärke', 0.7], b: ['Atmer bleiben / weg', 0.55],
    run: (s, a, b, { rate }) => clean(s, a, b, rate) },
  { group: GROUP, id: 'comp', name: 'Kompressor', color: '#ffb3a7', isNew: 1, tip: 'Alles gleich laut und nah dran', a: ['Stärke', 0.65], b: ['Ruhig / pumpt', 0.45],
    run: (s, a, b, { rate }) => compress(s, a, b, rate) },
  { group: GROUP, id: 'tune', name: 'Auto-Tune', color: '#6fb1ff', isNew: 1, voice: 1, self: 1, tip: 'Zieht dich auf den richtigen Ton', a: ['Natürlich / Roboter', 0.75], b: ['Töne', 1 / 3, (v) => pick(TONES, v)[0]],
    run: (s, a, b, { rate, at }) => autotune(s, a, b, rate, at) },
  { group: GROUP, id: 'double', name: 'Doppeln', color: '#e3a8ff', isNew: 1, self: 1, tail: 1, tip: 'Mehrmals gesungen, breit', a: ['Stärke', 0.7], b: ['Breite', 0.7],
    run: (s, a, b, { rate, at }) => double(s, a, b, rate, at) },
  { group: GROUP, id: 'vocoder', name: 'Vocoder', color: '#ffe08a', isNew: 1, tip: 'Ein Synth spricht deinen Text', a: ['Stärke', 1], b: ['Synth', 0.25, (v) => pick(SYNTHS, v)],
    run: (s, a, b, { rate }) => vocode(s, a, b, rate) },
];

// „Stimme aufpolieren“: Werte für Rauschen weg und Kompressor, passend zur Aufnahme.
export function polishValues(sides) {
  const { levels, loud, noise, quiet } = quietParts(sides);
  if (!loud) return { clean: 0.7, comp: 0.65 };
  const db = (x) => 20 * Math.log10(Math.max(1e-6, x)), limit = (x, from, to) => Math.round(Math.max(from, Math.min(to, x)) * 100) / 100;
  // Je näher das Rauschen an der Stimme ist, desto kräftiger muss es weg.
  const gap = db(loud) - db(noise || loud * 1e-3);
  // Wie verschieden laut sind die Stellen, an denen gesungen wird?
  const sung = levels.filter((v) => v > Math.max(loud * 0.05, noise * 2)).sort((x, y) => x - y);
  const spread = sung.length ? db(loud) - db(sung[Math.floor(sung.length * 0.2)]) : 10;
  return { clean: quiet.length ? limit(1.15 - gap / 90, 0.4, 0.95) : 0.4, comp: limit(0.35 + spread / 40, 0.45, 0.9) };
}
