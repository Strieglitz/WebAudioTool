// Klang in Zahlen: wie laut, wie tief, wie hell. Für den Feedback-Export (feedback.js), denn Claude kann nichts hören.
// Lautstärken stehen in dB, 0 ist so laut, wie es ohne Übersteuern geht. Stille ist −Infinity.

import { loudest, peakOf } from './dsp.js';

const FFT = 4096;
export const LOW = 150, HIGH = 2500; // Hz, Grenzen zwischen Tiefen, Mitten und Höhen
const SILENT = 1e-4;

export const toDb = (v) => 20 * Math.log10(v);

// Schnelle Fourier-Transformation, rechnet re und im direkt um. Länge muss eine Zweierpotenz sein.
function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len *= 2) {
    const half = len / 2, w = (-2 * Math.PI) / len;
    for (let k = 0; k < half; k++) {
      const c = Math.cos(w * k), s = Math.sin(w * k);
      for (let i = k; i < n; i += len) {
        const j = i + half, x = re[j] * c - im[j] * s, y = re[j] * s + im[j] * c;
        re[j] = re[i] - x; im[j] = im[i] - y;
        re[i] += x; im[i] += y;
      }
    }
  }
}

// Höchste Stelle im Spektrum. Sie liegt meist zwischen zwei Werten, die Nachbarn verraten wo (Parabel durch drei Punkte).
function summit(spectrum) {
  const k = spectrum.indexOf(Math.max(...spectrum));
  const [a, b, c] = [k - 1, k, k + 1].map((i) => Math.log((spectrum[i] || 0) + 1e-20));
  const bend = a - 2 * b + c;
  return k > 1 && bend < 0 ? k + (a - c) / (2 * bend) : k;
}

// Ein Stück Klang: { peak, rms, low, mid, high } in dB und hz, die stärkste Frequenz. sides: eine Spur oder links und rechts.
export function measure(sides, rate, from = 0, to = sides[0].length) {
  to = Math.min(to, sides[0].length);
  let peak = 0, sum = 0;
  for (const d of sides) for (let i = from; i < to; i++) { peak = Math.max(peak, Math.abs(d[i])); sum += d[i] * d[i]; }
  const power = to > from ? sum / (to - from) / sides.length : 0;
  const spectrum = new Float64Array(FFT / 2);
  const frame = Math.min(FFT, to - from);
  if (peak) {
    for (let at = from; at === from || at + frame <= to; at += Math.max(1, frame >> 1)) {
      const re = new Float64Array(FFT), im = new Float64Array(FFT);
      for (let i = 0; i < frame; i++) {
        const fade = 0.5 - 0.5 * Math.cos((2 * Math.PI * (i + 0.5)) / frame);
        for (const d of sides) re[i] += d[at + i] * fade;
      }
      fft(re, im);
      for (let k = 1; k < spectrum.length; k++) spectrum[k] += re[k] * re[k] + im[k] * im[k];
    }
  }
  const all = spectrum.reduce((a, b) => a + b, 0) || 1;
  const band = (lo, hi) => {
    let part = 0;
    for (let k = 1; k < spectrum.length; k++) { const hz = (k * rate) / FFT; if (hz >= lo && hz < hi) part += spectrum[k]; }
    return toDb(Math.sqrt((part / all) * power));
  };
  return {
    peak: toDb(peak), rms: toDb(Math.sqrt(power)),
    low: band(0, LOW), mid: band(LOW, HIGH), high: band(HIGH, Infinity),
    hz: peak ? (summit(spectrum) * rate) / FFT : 0,
  };
}

// Einen einzelnen Sound vermessen: dazu seconds (so lang hört man ihn), loud (die lautesten 60 ms) und
// end: wie laut er kurz vor dem Ende im Vergleich dazu noch ist. Nahe 0 heißt, er bricht ab, statt auszuklingen.
// null, wenn nichts zu hören ist. slices: so viele gleich lange Stücke für den Verlauf.
export function measureSound(d, rate, slices = 0) {
  let end = d.length;
  while (end && Math.abs(d[end - 1]) < SILENT) end--;
  if (!end || peakOf(d) < SILENT) return null;
  const data = d.subarray(0, end), loud = toDb(loudest(data, rate));
  // Ganz am Schluss liegt an jeder Schnittkante ein winziger Fade gegen das Knacken, deshalb etwas davor.
  const near = (ms) => Math.max(0, end - Math.round((ms / 1000) * rate));
  const parts = Array.from({ length: slices }, (_, i) => {
    const from = Math.floor((end * i) / slices);
    return { ms: (from / rate) * 1000, ...measure([data], rate, from, Math.floor((end * (i + 1)) / slices)) };
  });
  return { seconds: end / rate, loud, end: measure([data], rate, near(28), near(8) || end).rms - loud, ...measure([data], rate), parts };
}
