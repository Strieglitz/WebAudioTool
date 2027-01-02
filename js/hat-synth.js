// Klang des Hi-Hat-Baukastens: Rauschen (Zischen) und sechs schiefe Töne (Blech), ein Tick vom Stock und ein Raum, zusammen verzerrt.

import { biquad, corner, peakOf, seededNoise } from './dsp.js';

// Tonhöhen der Blech-Töne im Verhältnis zueinander, wie bei den eingebauten Hi-Hats. Zusammen klingt das nach Metall.
const METAL = [2, 3, 4.16, 5.43, 6.79, 8.21];
const BEND = [-0.16, 0.21, -0.09, 0.27, -0.22, 0.13]; // „Kaputt“ verbiegt jeden Ton anders
const ROOM_LEN = 0.3;       // Sekunden
const LOUD = 0.055;         // so laut ist die lauteste Stelle im Schnitt (passt zu den eingebauten Hi-Hats)
const WINDOW = 0.06;        // Sekunden, über die gemittelt wird

export function renderHat(p, rate, pitch = 1, stretch = 1) {
  const len = (p.len / 1000) * stretch, roomLen = ROOM_LEN * stretch;
  const seconds = Math.max(len, p.room ? roomLen : 0);
  const n = Math.ceil(seconds * rate);
  const data = new Float32Array(n), metal = new Float32Array(n), room = new Float32Array(n);

  // Rauschen wird beim Höherstellen nur halb so weit verschoben, wie bei den eingebauten Hi-Hats.
  const top = rate * 0.45, up = Math.sqrt(pitch), bright = p.bright / 100;
  const filter = (type, hz, q = 0.7) => biquad(type, Math.min(top, hz * up), q, rate);
  const low = 1800 * Math.pow(5, bright), high = 5500 * Math.pow(3.2, bright);
  const hissHp = filter('highpass', low), hissLp = filter('lowpass', high);
  const tinHp = filter('highpass', low * 0.8), tinBand = filter('bandpass', 3800 * Math.pow(3, bright), 0.8);
  const tickHp = filter('highpass', 3000), wall = filter('bandpass', 2500 * Math.pow(3, bright), 0.5);

  const tin = p.metal / 100, broken = p.broken / 100;
  const tones = METAL.map((r, i) => ({ step: Math.min(0.45, (p.pitch * r * (1 + BEND[i] * broken) * pitch) / rate), at: 0 }));
  const attack = Math.max(0.0005, Math.min((p.soft / 1000) * stretch, len * 0.4));
  const drive = Math.pow(30, p.drive / 100), dirt = Math.min(1, p.drive / 20);
  const shape = (x) => x + dirt * (Math.tanh(drive * x) - x);
  // Zerbröseln: der Klang bleibt immer kurz stehen, statt sich fließend zu bewegen.
  const hold = p.crush ? 1 / (16000 * Math.pow(0.12, p.crush / 100)) : 0;
  // Abgehackt: bleibt laut stehen und bricht am Ende hart ab, statt auszuklingen. Stottern: in gleich lange Stücke mit Lücken dazwischen zerlegt.
  // Anschwellen: wird bis kurz vor dem Ende immer lauter, wie ein Becken rückwärts.
  const cut = p.cut / 100, swell = p.swell / 100, piece = len / p.chop, edge = Math.min(0.0015, piece * 0.1);
  const chopped = (t) => {
    let gate = cut || swell ? Math.min(1, (len - t) / edge) : 1;
    if (p.chop > 1) {
      const at = t % piece, on = piece * 0.55;
      gate *= at < on ? Math.min(1, (t < piece ? edge : at) / edge, (on - at) / edge) : 0; // der allererste Anschlag bleibt hart
    }
    return Math.pow(0.001, (t / len) * (1 - 0.95 * Math.max(cut, swell))) * gate * (swell ? 1 - swell + swell * Math.pow(t / len, 2) : 1);
  };
  const noise = seededNoise(), echo = seededNoise();
  let next = 0, held = [0, 0, 0];
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    const white = noise();
    let clang = 0;
    if (tin) {
      let first = 0;
      for (const [k, o] of tones.entries()) {
        o.at = (o.at + o.step) % 1;
        const square = (o.at < 0.5 ? 1 : -1) + corner(o.at, o.step) - corner((o.at + 0.5) % 1, o.step);
        if (!k) first = square;
        clang += square;
      }
      clang = tinHp(tinBand((clang / 6) * (1 + broken * (first - 1) * 0.5))) * tin * 1.5;
    }
    const amp = t < len ? Math.min(1, t / attack) * chopped(t) : 0;
    const hiss = hissLp(hissHp(white)) * (1 - tin) * amp;
    const tick = (p.tick / 100) * tickHp(white) * Math.exp(-t / 0.0018);
    let air = 0;
    if (p.room && t < roomLen) {
      const x = t / roomLen;
      air = (p.room / 100) * 0.35 * wall(echo()) * Math.min(1, t / 0.006) * Math.pow(0.03, x) * (1 - x);
    }
    clang *= amp;
    if (!hold || t >= next) {
      const out = shape(hiss + clang + tick + air);
      // Fürs Bild: jede Zutat bekommt von der fertigen Welle so viel, wie sie beiträgt.
      const all = Math.abs(hiss) + Math.abs(clang) + Math.abs(tick) + Math.abs(air) + 1e-9;
      held = [out, (out * Math.abs(clang)) / all, (out * Math.abs(air)) / all];
      next += hold;
    }
    [data[i], metal[i], room[i]] = held;
  }

  // Kurze Hi-Hats zählen über dieselbe Zeit wie lange. Sonst wäre ein winziger Tick lauter als alles andere.
  const w = Math.round(WINDOW * rate);
  let sum = 0, best = 1e-9;
  for (let i = 0; i < n; i++) {
    sum += data[i] ** 2 - (i >= w ? data[i - w] ** 2 : 0);
    best = Math.max(best, sum);
  }
  const fade = Math.min(n, Math.round(0.002 * rate));
  const gain = Math.min(LOUD / Math.sqrt(best / w), 0.6 / peakOf(data));
  for (let i = 0; i < n; i++) {
    const f = gain * Math.min(1, (n - 1 - i) / fade); // sauberes Ende ohne Knacksen
    data[i] *= f;
    metal[i] *= f;
    room[i] *= f;
  }
  return { data, parts: { room, metal }, seconds };
}
