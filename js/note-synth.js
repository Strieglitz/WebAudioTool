// Klang des Synth-Baukastens: ein Ton von bestimmter Länge. Wellen, auf Wunsch gesungen (voice.js), dann Filter, dann Verzerrung.
// pitch ist hier Tonhöhe im Raster und Klang-Regler zusammen, als Faktor zum Grundton.

import { beating, ringOut } from './tune.js';
import { biquad, corner, loudest, peakOf } from './dsp.js';
import { haveSingers, singReal } from './singers.js';
import { HALL_SEC, addHall, mouthFilter, sing } from './voice.js';

const ROOT = 220;           // Grundton in Hz, wie bei allen Synths (siehe instruments.js)
const LOUD = 0.2;           // so laut ist die lauteste Stelle im Schnitt (passt zu den eingebauten Synths)
const OVER = 2;             // doppelt so fein gerechnet, sonst entstehen beim Verzerren schrille Nebentöne
const RELEASE = 0.025;      // Sekunden. So schnell verstummt der Ton, wenn er losgelassen wird
const HOLD_MAX = 2000;      // ganz rechts am Regler „Länge“ wird der Ton gehalten
const BLOCK = 16;           // Filter und Tonhöhe bewegen sich in so kleinen Schritten
const TWO_PI = 2 * Math.PI;

export function renderNote(p, rate, pitch = 1, stretch = 1, dur = 0.5, pace = 1) {
  const { data, seconds } = tone(p, rate, pitch, stretch, dur, pace);
  // Der Mund macht manche Töne viel lauter als andere. Je mehr Stimme, desto mehr wird jeder Ton für sich ausgeglichen.
  const voice = p.voice / 100;
  const gain = Math.pow(levelOf(p, rate, 1), 1 - voice) * (voice ? Math.pow(levelOf(p, rate, pitch), voice) : 1);
  for (let i = 0; i < data.length; i++) data[i] *= gain;
  return { data, parts: {}, seconds };
}

// Lautstärke wird immer am selben Ton gemessen (Grundton, eine Viertelsekunde): so sind alle Synths gleich laut,
// und die Töne eines Synths passen untereinander zusammen.
const levels = new Map();
function levelOf(p, rate, pitch) {
  const key = JSON.stringify([p.shape, p.fat, p.chord, p.len, p.bright, p.acid, p.slide, p.wobble, p.speed, p.drive, p.crush, p.voice, p.high, p.mouth, p.hall, p.real, haveSingers(), rate, pitch]);
  if (!levels.has(key)) {
    const { data } = tone(p.hall ? { ...p, hall: 0 } : p, rate, pitch, 1, 0.25);
    if (levels.size > 100) levels.clear();
    levels.set(key, Math.min(LOUD / loudest(data, rate), 1 / peakOf(data)));
  }
  return levels.get(key);
}

// Alle Töne, die zusammen klingen: [Tonhöhe mal, Lautstärke]. Gesungen fehlt der tiefe Ton von „Fett“, sonst brummt ein Mann mit.
function voicesOf(p, sung, pace) {
  const cents = (c, chord = 0) => Math.pow(2, (chord + c * beating(pace)) / 1200);
  const fat = p.fat / 100, chord = p.chord / 100;
  const out = [[1, 1]];
  if (fat) for (const [c, level] of [[-23, 0.7], [-11, 0.8], [12, 0.8], [25, 0.7]]) out.push([cents(c * (0.4 + 0.6 * fat)), level * fat]);
  if (fat && !sung) out.push([0.5 * cents(5), 0.6 * fat]);
  // Dunkler Akkord, wie beim eingebauten Rave-Stab.
  if (chord) for (const semi of [3, 7, 12]) for (const c of fat ? [-9, 9] : [0]) out.push([cents(c, semi * 100), (fat ? 0.5 : 0.8) * chord]);
  const power = Math.sqrt(out.reduce((sum, [, level]) => sum + level * level, 0));
  return out.map(([mul, level]) => [mul, level / power]);
}

function tone(p, rate, pitch, stretch, dur, pace = 1) {
  const hold = dur * stretch;
  // Lautstärke: fällt in „Länge“ ab. Je weiter rechts der Regler, desto mehr bleibt stehen.
  const stay = Math.pow(Math.log(p.len / 60) / Math.log(HOLD_MAX / 60), 5);
  const tau = ((p.len / 1000) * stretch) / 3;
  const end = stay < 0.002 ? Math.min(hold, tau * 7) : hold;
  const voice = p.voice / 100, hall = p.hall / 100;
  const attack = (0.003 + 0.022 * voice) * pace, release = ringOut(RELEASE * (1 + voice), pace, dur * (pace - stretch)); // Stimmen kommen und gehen weicher
  const dry = end + release * 6;
  // Auch der Hall wird mitgestaucht. Hinter dem Ende im Raster (gridEnd) klingt er höchstens so lange nach wie sonst.
  const gridEnd = pace > 1 ? Math.max(dry, dur * pace) : Infinity;
  const seconds = hall ? Math.min(dry + HALL_SEC * pace, gridEnd + HALL_SEC) : dry;
  const n = Math.ceil(seconds * rate), fine = rate * OVER, m = Math.ceil(dry * rate) * OVER;

  // Bewegung: Tonhöhe und Filter pro kleinem Block.
  const slide = p.slide / 100, wobble = p.wobble / 100, acid = p.acid / 100;
  const bendAt = (t) => Math.pow(2, -slide * Math.exp(-t / (0.045 * pace)) + wobble * 0.045 * Math.sin((TWO_PI * p.speed * t) / pace));
  const base = 160 * Math.pow(80, p.bright / 100) * Math.sqrt(pitch);
  const cutAt = (t) => Math.min(fine * 0.2, base * Math.pow(2,
    3.5 * acid * Math.exp(-t / (0.08 * stretch)) - 1.3 * wobble * (1 - Math.cos((TWO_PI * p.speed * t) / pace))));

  // Wellen: von rund (Sinus) über hohl (Rechteck) bis scharf (Sägezahn).
  const s = p.shape / 100;
  const sine = Math.max(0, 1 - 2 * s), saw = Math.max(0, 2 * s - 1), square = 1 - sine - saw;
  const bends = new Float32Array(Math.ceil(m / BLOCK));
  for (let b = 0; b < bends.length; b++) bends[b] = bendAt((b * BLOCK) / fine);
  // Gesungen wird nur in normaler Feinheit gerechnet: lange Töne müssen fertig sein, bevor der Beat ins Stolpern kommt.
  const waves = (sung) => {
    const over = sung ? 1 : OVER, count = (m / OVER) * over, speed = rate * over, block = (BLOCK / OVER) * over;
    const mix = new Float32Array(count);
    voicesOf(p, sung, pace).forEach(([mul, level], v) => {
      let ph = v ? (v * 0.618) % 1 : 0;
      const f = Math.min(rate * 0.4, ROOT * pitch * mul * (sung ? 2 : 1)) / speed;
      let dt = 0;
      for (let i = 0; i < count; i++) {
        if (i % block === 0) dt = f * bends[i / block] * (sung ? sing(i / speed / pace, v) : 1);
        ph += dt;
        if (ph >= 1) ph -= 1;
        let x = 0;
        if (sine) x += sine * 1.2 * Math.sin(TWO_PI * ph);
        if (saw || square) {
          const a = 2 * ph - 1 - corner(ph, dt);
          x += saw * a;
          if (square) {
            const ph2 = ph < 0.5 ? ph + 0.5 : ph - 0.5;
            x += square * 0.7 * (a - (2 * ph2 - 1 - corner(ph2, dt)));
          }
        }
        mix[i] += level * x;
      }
    });
    return mix;
  };
  // Stimmen singen eine Etage höher als der Synth. „Stärke“ blendet vom Synth zu ihnen über.
  const mix = voice < 1 ? waves(false) : new Float32Array(m);
  if (voice) {
    const how = { note: 2 * ROOT * pitch, high: p.high / 100, mouth: p.mouth / 100, block: BLOCK / OVER };
    const real = haveSingers() ? p.real / 100 : 0;
    const sung = real < 1 ? mouthFilter(waves(true), rate, { ...how, pitch }) : new Float32Array(m / OVER);
    if (real) {
      // „Fett“ braucht hier nur zwei weitere Stimmen, in den Aufnahmen singen schon mehrere zusammen.
      const voices = voicesOf({ ...p, fat: 0 }, true, pace);
      if (p.fat) for (const c of [-13, 14]) voices.push([Math.pow(2, (c * beating(pace)) / 1200), 0.6 * (p.fat / 100)]);
      const people = singReal(m / OVER, rate, { ...how, voices, bends });
      for (let i = 0; i < sung.length; i++) sung[i] += real * (2 * people[i] - sung[i]);
    }
    for (let i = 0; i < m; i++) {
      const at = i >> 1, x = i & 1 ? (sung[at] + (sung[at + 1] ?? 0)) / 2 : sung[at]; // OVER = 2: dazwischen die Mitte
      mix[i] += voice * (x - mix[i]);
    }
  }

  // Zwei Tiefpässe hintereinander. Der erste pfeift, wenn „Zwitschern“ aufgedreht ist.
  const damp = [1 / (0.7 + 8 * acid * acid + 1.5 * acid), 1.4];
  const state = [0, 0, 0, 0];
  const drive = 0.6 * Math.pow(40, p.drive / 100);
  const guard = [0.54, 1.31].map((q) => biquad('lowpass', Math.min(17000, rate * 0.42), q, fine));
  const data = new Float32Array(n);
  let g = 0;
  for (let i = 0; i < m; i++) {
    if (i % BLOCK === 0) g = Math.tan((Math.PI * cutAt(i / fine)) / fine);
    let x = mix[i];
    for (let k = 0; k < 2; k++) {
      const a1 = 1 / (1 + g * (g + damp[k])), a2 = g * a1;
      const v3 = x - state[2 * k + 1];
      const v1 = a1 * state[2 * k] + a2 * v3;
      const v2 = state[2 * k + 1] + a2 * state[2 * k] + g * a2 * v3;
      state[2 * k] = 2 * v1 - state[2 * k];
      state[2 * k + 1] = 2 * v2 - state[2 * k + 1];
      x = v2;
    }
    x = guard[1](guard[0](Math.tanh(drive * x)));
    if (i % OVER === 0) data[i / OVER] = x;
  }
  if (p.crush) crumble(data, p.crush / 100, rate);
  const last = m / OVER;
  for (let i = 0; i < last; i++) {
    const t = i / rate;
    let amp = Math.min(1, t / attack) * (stay + (1 - stay) * Math.exp(-t / tau));
    if (t > end) amp *= Math.exp(-(t - end) / release);
    data[i] *= amp * Math.min(1, (last - 1 - i) / (0.004 * rate)); // sauberes Ende ohne Knacksen
  }
  if (hall) {
    addHall(data, rate, hall, HALL_SEC * pace);
    for (let i = Math.ceil(gridEnd * rate); i < n; i++) data[i] *= Math.pow(0.001, (i / rate - gridEnd) / HALL_SEC);
  }
  return { data, seconds };
}

// Zerbröseln: nur noch wenige, grobe Werte pro Sekunde, wie bei einem uralten Computer.
function crumble(data, amount, rate) {
  const hold = rate / (16000 * Math.pow(0.08, amount)), steps = 64 * Math.pow(0.06, amount);
  for (let i = 0, next = 0, v = 0; i < data.length; i++) {
    if (i >= next) { v = Math.round(data[i] * steps) / steps; next += hold; }
    data[i] += Math.min(1, amount * 4) * (v - data[i]);
  }
}
