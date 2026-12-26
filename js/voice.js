// Stimme für den Synth-Baukasten: macht aus einem scharfen Ton einen gesungenen, und einen Hall dazu.
// Ein Mund verstärkt immer dieselben paar Höhen (Formanten), egal welchen Ton man singt. Daran erkennt man „Uuh“, „Aah“ oder „Iih“.

import { seededNoise } from './dsp.js';

// Mundstellungen von links nach rechts: vier Formanten als [Höhe in Hz, Lautstärke]. Werte einer hohen Frauenstimme,
// oben etwas lauter als in echt, damit sie sich gegen Kicks durchsetzt.
const MOUTHS = [
  [[370, 1], [800, 0.3], [2700, 0.07], [3800, 0.04]],      // Uuh
  [[500, 1], [950, 0.55], [2800, 0.12], [3800, 0.08]],     // Ooh
  [[900, 1], [1400, 0.75], [2900, 0.35], [4000, 0.22]],    // Aah
  [[520, 1], [2050, 0.55], [2850, 0.4], [4000, 0.22]],     // Ääh
  [[330, 1], [2500, 0.5], [3200, 0.4], [4100, 0.25]],      // Iih
];
const WIDTH = [0.16, 0.13, 0.08, 0.08]; // wie breit jeder Formant ist, im Verhältnis zu seiner Höhe
const TWO_PI = 2 * Math.PI;

// Tonhöhe einer singenden Stimme: rutscht kurz von unten hinein und zittert dann leicht. Jede Stimme (v) macht es etwas anders.
export function sing(t, v) {
  const shake = Math.min(1, t / 0.35) * Math.sin(TWO_PI * (5.4 + 0.23 * (v % 5)) * t + v * 2.4);
  return Math.pow(2, (-1.2 * Math.exp(-t / (0.028 + 0.006 * (v % 3))) + 0.2 * shake) / 12);
}

// Den Ton durch den Mund schicken. note: Tonhöhe in Hz, high: „Piepsig“ 0 bis 1, mouth: „Uuh / Aah / Iih“ 0 bis 1.
// block: so viele Werte lang bleibt der Mund stehen, bevor er sich weiterbewegt.
export function mouthFilter(data, rate, { note, pitch, high, mouth, block }) {
  const out = new Float32Array(data.length);
  const air = seededNoise();
  const at = mouth * (MOUTHS.length - 1), a = Math.min(MOUTHS.length - 2, Math.floor(at)), mix = at - a;
  // Piepsig: der ganze Kopf wird kleiner, wie bei einer schneller abgespielten Aufnahme. Höhere Töne machen ihn auch etwas kleiner.
  const size = 0.95 * Math.pow(2, high) * Math.pow(pitch, 0.3);
  const formants = MOUTHS[a].map(([hz, level], k) => {
    const [hz2, level2] = MOUTHS[a + 1][k];
    // Unter dem gesungenen Ton gäbe es nichts zu verstärken. Dann geht der Mund weiter auf, wie bei echten hohen Stimmen.
    return { hz: Math.max(hz * Math.pow(hz2 / hz, mix) * size, k ? 0 : note * 1.05), level: level + (level2 - level) * mix, damp: WIDTH[k], s1: 0, s2: 0 };
  });
  for (let i = 0; i < data.length; i++) {
    if (i % block === 0) {
      const open = 1 - 0.35 * Math.exp(-i / rate / 0.035); // der Mund geht am Anfang erst auf
      for (const [k, f] of formants.entries()) {
        f.g = Math.tan(Math.PI * Math.min(0.2, (f.hz * (k < 2 ? open : 1)) / rate));
        f.a = 1 / (1 + f.g * (f.g + f.damp));
      }
    }
    const breath = air(); // ein bisschen Atem
    const x = data[i] * (1 + 0.12 * breath) + 0.03 * breath;
    let y = 0;
    for (const f of formants) {
      const v1 = f.a * (f.s1 + f.g * (x - f.s2));
      const v2 = f.s2 + f.g * v1;
      f.s1 = 2 * v1 - f.s1;
      f.s2 = 2 * v2 - f.s2;
      y += f.level * f.damp * v1;
    }
    out[i] = 2.2 * y;
  }
  return out;
}

export const HALL_SEC = 1.2; // so lange klingt der Hall nach dem Ton noch aus
const ECHOES = [0.0297, 0.0371, 0.0411, 0.0437, 0.0533, 0.0617];

// Weicher Hall hinter dem Ton. data muss am Ende schon Platz dafür haben. amount: 0 bis 1.
// seconds: so lange klingt er nach.
export function addHall(data, rate, amount, seconds = HALL_SEC) {
  const wet = new Float32Array(data.length);
  const soft = Math.pow(0.6, HALL_SEC / seconds); // so viel Helles bleibt bei jeder Runde übrig
  for (const sec of ECHOES) {
    const line = new Float32Array(Math.round(sec * rate)), keep = Math.pow(0.001, sec / seconds);
    let dull = 0;
    for (let i = 0, at = 0; i < data.length; i++) {
      const v = line[at];
      dull += soft * (v - dull);
      line[at] = data[i] + keep * dull;
      wet[i] += v / ECHOES.length;
      if (++at === line.length) at = 0;
    }
  }
  // Verwischen, sonst hört man einzelne Echos flattern.
  for (const sec of [0.0113, 0.0051, 0.0017]) {
    const line = new Float32Array(Math.round(sec * rate));
    for (let i = 0, at = 0; i < wet.length; i++) {
      const v = line[at], x = wet[i] + 0.6 * v;
      line[at] = x;
      wet[i] = v - 0.6 * x;
      if (++at === line.length) at = 0;
    }
  }
  const fade = 0.3 * rate;
  for (let i = 0; i < data.length; i++) data[i] += 1.6 * amount * wet[i] * Math.min(1, (data.length - 1 - i) / fade);
}
