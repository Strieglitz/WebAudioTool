// Rechen-Helfer für die Klänge der Baukästen (kick-synth.js, clap-synth.js, snare-synth.js, hat-synth.js, drum-synth.js, note-synth.js, bass-synth.js).
// Gebaute Sounds in Songs hängen davon ab: hier nichts ändern, was den Klang verändert.

// Lautstärke im Fade, x läuft von 0 (Rand) bis 1. Oben und unten rund, damit man keinen Knick hört.
export const fadeCurve = (x) => 0.5 - 0.5 * Math.cos(Math.PI * x);

export function peakOf(d) {
  let peak = 1e-6;
  for (let i = 0; i < d.length; i++) peak = Math.max(peak, Math.abs(d[i]));
  return peak;
}

// Durchschnittliche Lautstärke der lautesten 60 Millisekunden.
export function loudest(d, rate) {
  const w = Math.min(d.length, Math.round(0.06 * rate));
  let sum = 0, best = 1e-9;
  for (let i = 0; i < d.length; i++) {
    sum += d[i] * d[i];
    if (i >= w) sum -= d[i - w] * d[i - w];
    best = Math.max(best, sum);
  }
  return Math.sqrt(best / w);
}

// Rauschen, das jedes Mal gleich ist: dieselben Regler ergeben immer denselben Sound.
export function seededNoise() {
  let s = 1234567;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2147483648 - 1;
  };
}

// Filter wie die der Web Audio API (gleiche Formeln), aber für einzelne Zahlen.
export function biquad(type, freq, q, rate, gainDb = 0) {
  const w = (2 * Math.PI * freq) / rate, cos = Math.cos(w), alpha = Math.sin(w) / (2 * q), A = Math.pow(10, gainDb / 40);
  let b0, b1, b2, a0 = 1 + alpha, a1 = -2 * cos, a2 = 1 - alpha;
  if (type === 'lowpass') { b1 = 1 - cos; b0 = b2 = b1 / 2; }
  else if (type === 'highpass') { b1 = -(1 + cos); b0 = b2 = -b1 / 2; }
  else if (type === 'bandpass') { b0 = alpha; b1 = 0; b2 = -alpha; }
  else { b0 = 1 + alpha * A; b1 = a1; b2 = 1 - alpha * A; a0 = 1 + alpha / A; a2 = 1 - alpha / A; }
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  return (x) => {
    const y = (b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0;
    x2 = x1; x1 = x; y2 = y1; y1 = y;
    return y;
  };
}

// Rundet die Ecke einer Welle ab, damit hohe Töne nicht schräg pfeifen (PolyBLEP).
export function corner(ph, dt) {
  if (ph < dt) { const x = ph / dt; return x + x - x * x - 1; }
  if (ph > 1 - dt) { const x = (ph - 1) / dt; return x * x + x + x + 1; }
  return 0;
}

// Welle umklappen: was über den Rand hinausgeht, kommt gespiegelt zurück. Macht aus einem runden Ton ein zerhacktes Kreischen.
// amount: 0 (nichts) bis 1.
export function foldWave(x, amount) {
  return x + Math.min(1, amount * 4) * (Math.sin((Math.PI / 2) * x * (1 + 5 * amount)) - x);
}
