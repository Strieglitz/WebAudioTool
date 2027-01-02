// Klang des Bass-Baukastens: ein Ton von bestimmter Länge. Wellen, Filter und Verzerrung machen den Dreck,
// darunter liegt ein sauberer tiefer Sinus (Druck). Beide bekommen getrennte Höhen, sonst löschen sie sich je nach Ton gegenseitig aus.
// pitch ist Tonhöhe im Raster und Klang-Regler zusammen, als Faktor zum Grundton.

import { beating, ringOut } from './tune.js';
import { biquad, corner, foldWave, loudest, peakOf } from './dsp.js';

const ROOT = 55;            // Grundton in Hz, wie bei den eingebauten Bässen (siehe instruments.js)
const LOUD = 0.3;           // so laut ist die lauteste Stelle im Schnitt (passt zu den eingebauten Bässen)
const OVER = 2;             // doppelt so fein gerechnet, sonst entstehen beim Verzerren schrille Nebentöne
const RELEASE = 0.02;       // Sekunden. So schnell verstummt der Ton, wenn er losgelassen wird
const HOLD_MAX = 2000;      // ganz rechts am Regler „Länge“ wird der Ton gehalten
const BLOCK = 16;           // Filter und Tonhöhe bewegen sich in so kleinen Schritten
const TWO_PI = 2 * Math.PI;

export function renderBass(p, rate, pitch = 1, stretch = 1, dur = 0.5, pace = 1) {
  const { data, sub, seconds } = tone(p, rate, pitch, stretch, dur, pace);
  const gain = levelOf(p, rate);
  for (let i = 0; i < data.length; i++) { data[i] *= gain; sub[i] *= gain; }
  return { data, parts: p.sub ? { sub } : {}, seconds };
}

// Wie beim Synth: Lautstärke am Grundton messen, damit alle Bässe gleich laut sind und ihre Töne zusammenpassen.
const levels = new Map();
function levelOf(p, rate) {
  const key = JSON.stringify([p.shape, p.fat, p.len, p.sub, p.punch, p.bright, p.acid, p.swell, p.wobble, p.speed, p.drive, p.bite, p.fold, p.metal, rate]);
  if (!levels.has(key)) {
    const { data } = tone(p, rate, 1, 1, 0.25);
    if (levels.size > 100) levels.clear();
    levels.set(key, Math.min(LOUD / loudest(data, rate), 1 / peakOf(data)));
  }
  return levels.get(key);
}

function tone(p, rate, pitch, stretch, dur, pace = 1) {
  const hold = dur * stretch, release = ringOut(RELEASE, pace, dur * (pace - stretch));
  // Lautstärke: fällt in „Länge“ ab. Je weiter rechts der Regler, desto mehr bleibt stehen.
  const stay = Math.pow(Math.log(p.len / 60) / Math.log(HOLD_MAX / 60), 5);
  const tau = ((p.len / 1000) * stretch) / 3;
  const end = stay < 0.002 ? Math.min(hold, tau * 7) : hold;
  const seconds = end + release * 6;
  const n = Math.ceil(seconds * rate), fine = rate * OVER;
  const data = new Float32Array(n), subOut = new Float32Array(n);

  const wobble = p.wobble / 100, acid = p.acid / 100, punch = p.punch / 100, fat = p.fat / 100, fold = p.fold / 100, metal = p.metal / 100;
  const swell = p.swell / 100, bite = p.bite / 100, sub = p.sub / 100;
  const base = 90 * Math.pow(100, p.bright / 100) * Math.sqrt(pitch);
  const cutAt = (t) => Math.min(fine * 0.2, base * Math.pow(2,
    3.5 * acid * Math.exp(-t / (0.08 * stretch)) + 1.5 * punch * Math.exp(-t / (0.03 * pace)) - 1.3 * wobble * (1 - Math.cos((TWO_PI * p.speed * t) / pace))));

  // Wellen: von rund (Sinus) über hohl (Rechteck) bis scharf (Sägezahn). Breit: dazu zwei leicht schiefe, die gegeneinander schweben.
  const s = p.shape / 100;
  const sine = Math.max(0, 1 - 2 * s), saw = Math.max(0, 2 * s - 1), square = 1 - sine - saw;
  const f0 = Math.min(rate * 0.2, ROOT * pitch) / fine;
  const voices = fat ? [[1, 1], [Math.pow(2, (-22 * beating(pace) * (0.3 + 0.7 * fat)) / 1200), fat], [Math.pow(2, (24 * beating(pace) * (0.3 + 0.7 * fat)) / 1200), fat]] : [[1, 1]];
  const power = Math.sqrt(voices.reduce((sum, [, level]) => sum + level * level, 0));
  const phases = voices.map((_, v) => (v * 0.618) % 1);
  let subPhase = 0;

  const damp = [1 / (0.7 + 7 * acid * acid + 1.5 * acid), 1.4];
  const state = [0, 0, 0, 0];
  const drive = 0.7 * Math.pow(45, p.drive / 100);
  const mids = biquad('peaking', 900, 0.9, fine, 20 * bite);
  const drive2 = 1 + 3 * bite, drive2Top = Math.tanh(drive2);
  const rest = biquad('highpass', Math.min(rate * 0.3, ROOT * pitch * 1.8), 0.7, fine);
  const guard = [0.54, 1.31].map((q) => biquad('lowpass', Math.min(17000, rate * 0.42), q, fine));

  let g = 0, bend = 1;
  for (let i = 0; i < n * OVER; i++) {
    const t = i / fine;
    if (i % BLOCK === 0) {
      g = Math.tan((Math.PI * cutAt(t)) / fine);
      bend = Math.pow(2, 2.3 * punch * Math.exp(-t / (0.018 * pace)));
    }
    let x = 0;
    for (let v = 0; v < voices.length; v++) {
      const dt = f0 * voices[v][0] * bend;
      let ph = phases[v] + dt;
      if (ph >= 1) ph -= 1;
      phases[v] = ph;
      let w = sine ? sine * 1.2 * Math.sin(TWO_PI * ph) : 0;
      if (saw || square) {
        const a = 2 * ph - 1 - corner(ph, dt);
        w += saw * a;
        if (square) {
          const ph2 = ph < 0.5 ? ph + 0.5 : ph - 0.5;
          w += square * 0.7 * (a - (2 * ph2 - 1 - corner(ph2, dt)));
        }
      }
      x += (w * voices[v][1]) / power;
    }
    // Metall: ein Ton, der vom eigenen dritten Oberton durchgeschüttelt wird. Am Anfang stark, danach ruhiger, wie eine angeschlagene Saite.
    if (metal) {
      const turn = TWO_PI * phases[0];
      x += metal * (1.1 * Math.sin(turn + (1 + 4 * Math.exp(-t / (0.12 * pace))) * metal * Math.sin(3 * turn)) - x);
    }
    if (fold) x = foldWave(x, fold);
    // Zwei Tiefpässe hintereinander. Der erste pfeift, wenn „Zwitschern“ aufgedreht ist.
    for (let k = 0; k < 2; k++) {
      const a1 = 1 / (1 + g * (g + damp[k])), a2 = g * a1;
      const v3 = x - state[2 * k + 1];
      const v1 = a1 * state[2 * k] + a2 * v3;
      const v2 = state[2 * k + 1] + a2 * state[2 * k] + g * a2 * v3;
      state[2 * k] = 2 * v1 - state[2 * k];
      state[2 * k + 1] = 2 * v2 - state[2 * k + 1];
      x = v2;
    }
    x = Math.tanh(drive * x);
    if (bite) x += bite * (Math.tanh(drive2 * mids(x)) / drive2Top - x);
    if (sub) x += sub * (rest(x) - x);
    x = guard[1](guard[0](x));
    subPhase += f0 * bend;
    if (i % OVER === 0) {
      data[i / OVER] = 0.7 * x;
      subOut[i / OVER] = sub * Math.sin(TWO_PI * subPhase);
    }
  }
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    let amp = Math.min(1, t / (0.002 * pace)) * (stay + (1 - stay) * Math.exp(-t / tau));
    if (swell) amp *= 1 - swell + swell * Math.pow(Math.min(1, t / (0.85 * end)), 1.5);
    if (t > end) amp *= Math.exp(-(t - end) / release);
    amp *= Math.min(1, (n - 1 - i) / (0.004 * rate)); // sauberes Ende ohne Knacksen
    subOut[i] *= amp;
    data[i] = data[i] * amp + subOut[i];
  }
  return { data, sub: subOut, seconds };
}
