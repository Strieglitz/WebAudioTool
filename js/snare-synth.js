// Klang des Snare-Baukastens: Rauschen (Teppich), ein kurzer fallender Ton (Fell), Blech, ein Knack vom Stock und eine Halle, zusammen verzerrt.

import { biquad, loudest, peakOf, seededNoise } from './dsp.js';

const HALL_LEN = 0.3;       // Sekunden. Die Halle bricht danach hart ab, so bleibt Platz für den nächsten Schlag
const PLATES = [2.76, 3.97, 5.4, 8.93]; // Blech: Töne, die absichtlich nicht zusammenpassen
const LOUD = 0.13; // so laut ist die lauteste Stelle im Schnitt (passt zu den eingebauten Snares)

export function renderSnare(p, rate, pitch = 1, stretch = 1) {
  const len = (p.len / 1000) * stretch;
  const drumLen = 0.05 * stretch + len * 0.6; // das Fell klingt mit dem Rauschen mit, aber nie ewig
  const hallLen = HALL_LEN * stretch;
  const seconds = Math.max(len, p.tone || p.metal ? drumLen : 0, p.room ? hallLen : 0, 0.02) + p.flam / 1000;
  const n = Math.ceil(seconds * rate);
  const data = new Float32Array(n), tone = new Float32Array(n), room = new Float32Array(n);
  const noise = seededNoise();

  // Rauschen wird beim Höherstellen nur halb so weit verschoben, wie bei den eingebauten Snares.
  const top = rate * 0.45, up = Math.sqrt(pitch), bright = p.bright / 100;
  const hp = biquad('highpass', Math.min(top, 350 * Math.pow(12, bright) * up), 0.7, rate);
  const lp = biquad('lowpass', Math.min(top, 2800 * Math.pow(6, bright) * up), 0.7, rate);
  const tick = biquad('highpass', 3000, 0.7, rate);
  const drive = 0.8 * Math.pow(18, p.drive / 100);
  const shape = (x) => Math.tanh(drive * x);
  const drum = p.tone / 100, hiss = 1.7 * (1 - 0.6 * drum);
  const metal = p.metal / 100, hall = p.room / 100;
  const echo = seededNoise(), wall = biquad('bandpass', Math.min(top, 1500 * up), 0.4, rate);
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    const attack = Math.min(1, t / 0.0007);
    const white = noise();
    const rest = t < len ? attack * Math.pow(0.001, t / len) * hiss * lp(hp(white)) : 0;
    phase += (p.pitch * pitch * (1 + (0.35 + 7 * p.zap / 100) * Math.exp(-t / 0.014))) / rate;
    const fell = t < drumLen ? attack * Math.pow(0.001, t / drumLen) * drum
      * (Math.sin(2 * Math.PI * phase) + 0.35 * Math.sin(2 * Math.PI * phase * 1.59)) : 0;
    const snap = (p.snap / 100) * 1.1 * tick(white) * Math.exp(-t / 0.0025);
    let clang = 0, air = 0;
    if (metal && t < drumLen) {
      for (const m of PLATES) clang += Math.sin(2 * Math.PI * p.pitch * pitch * m * t);
      clang *= attack * Math.pow(0.003, t / drumLen) * metal * 0.45;
    }
    if (hall && t < hallLen) air = Math.min(1, t / 0.012) * (1 - 0.55 * t / hallLen) * Math.min(1, (hallLen - t) / 0.012) * hall * 0.5 * wall(echo());
    data[i] = shape(rest + fell + snap + clang + air);
    tone[i] = shape(fell + clang);
    room[i] = shape(air);
  }

  // Doppelschlag: derselbe Schlag noch einmal kurz danach, der erste etwas leiser.
  const late = Math.round((p.flam / 1000) * rate);
  if (late) for (const d of [data, tone, room]) for (let i = n - 1; i >= 0; i--) d[i] = 0.55 * d[i] + (i >= late ? d[i - late] : 0);

  const fade = Math.min(n, Math.round(0.003 * rate));
  const gain = Math.min(LOUD / loudest(data, rate), 1 / peakOf(data));
  for (let i = 0; i < n; i++) {
    const f = gain * Math.min(1, (n - 1 - i) / fade); // sauberes Ende ohne Knacksen
    data[i] *= f;
    tone[i] *= f;
    room[i] *= f;
  }
  return { data, parts: { room, tone }, seconds };
}
