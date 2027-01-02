// Klang des Clap-Baukastens: ein paar kurze Rausch-Schläge hintereinander, der letzte klingt aus.
// Damit ein Clap nie in die Länge gezogen klingt, wird nur das Rauschen verzerrt und nicht der Ausklang
// (Verzerrung macht leise Stellen laut), und der Raum dahinter bleibt immer deutlich leiser als der Schlag.

import { biquad, loudest, peakOf, seededNoise } from './dsp.js';

const LOUD = 0.1;           // so laut ist die lauteste Stelle im Schnitt (passt zu den eingebauten Claps)
const ROOM_LEN = 0.3;       // Sekunden
const ROOM_LEVEL = 0.13;
const BODY_LEN = 0.11, BODY_HZ = 170;
// Echte Hände treffen nie genau gleichmäßig und gleich fest.
const GAPS = [1, 0.88, 1.14, 0.93, 1.08];
const LEVELS = [0.85, 1, 0.8, 0.95, 0.75, 0.9];

export function renderClap(p, rate, pitch = 1, stretch = 1) {
  const starts = [0];
  for (let i = 1; i < p.hands; i++) starts.push(starts[i - 1] + (p.gap / 1000) * GAPS[i - 1]);
  const last = starts.at(-1);
  const len = (p.len / 1000) * stretch, roomLen = ROOM_LEN * stretch;
  const seconds = last + (p.room ? Math.max(len, roomLen) : len);
  const n = Math.ceil((p.body ? Math.max(seconds, last + BODY_LEN) : seconds) * rate);
  const data = new Float32Array(n), room = new Float32Array(n);

  const top = rate * 0.45;
  const freq = Math.min(top, p.tone * pitch);
  const noise = seededNoise();
  const band = biquad('bandpass', freq, 1.1, rate);
  // Verzerrung: das Rauschen kippt immer mehr in ein hartes Kratzen mit viel Biss in den Mitten.
  const dirt = p.drive / 100;
  const drive = 1.5 * Math.pow(20, dirt);
  const bite = biquad('peaking', Math.min(top, freq * 1.8), 0.8, rate, 9);
  const air = biquad('lowpass', Math.min(top, 11000), 0.7, rate);
  let hand = 0;
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    while (hand < starts.length - 1 && t >= starts[hand + 1]) hand++;
    const at = t - starts[hand];
    const isLast = hand === starts.length - 1;
    const fall = isLast ? Math.pow(0.001, at / len) : LEVELS[hand] * Math.pow(0.1, at / (starts[hand + 1] - starts[hand]));
    const amp = at < 0.0005 ? fall * (at / 0.0005) : fall;
    const x = band(noise()) * 2;
    const y = x + dirt * (air(bite(Math.tanh(drive * x))) - x);
    data[i] = isLast && at > len ? 0 : y * amp;
  }

  if (p.room) {
    const hiss = seededNoise();
    const wall = biquad('bandpass', Math.min(top, freq * 0.8), 0.5, rate);
    for (let i = 0; i < n; i++) {
      const x = (i / rate - last - 0.008) / (roomLen - 0.008);
      const v = wall(hiss());
      if (x <= 0 || x >= 1) continue;
      room[i] = (p.room / 100) * ROOM_LEVEL * v * 2 * Math.min(1, x / 0.03) * Math.pow(0.02, x) * (1 - x);
      data[i] += room[i];
    }
  }

  // Bauch: ein kurzer, tiefer Ton unter dem letzten Schlag.
  if (p.body) {
    for (let i = Math.ceil(last * rate); i < n; i++) {
      const t = i / rate - last;
      if (t >= BODY_LEN) break;
      const turns = BODY_HZ * pitch * (t + 0.008 * (1 - Math.exp(-t / 0.01)));
      data[i] += (p.body / 100) * 0.9 * Math.min(1, t / 0.001) * Math.pow(0.001, t / BODY_LEN) * Math.sin(2 * Math.PI * turns);
    }
  }

  const gain = Math.min(LOUD / loudest(data, rate), 1 / peakOf(data));
  for (let i = 0; i < n; i++) { data[i] *= gain; room[i] *= gain; }
  return { data, parts: { room }, seconds: n / rate };
}
