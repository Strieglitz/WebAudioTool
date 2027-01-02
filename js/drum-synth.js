// Klang des Trommel-Baukastens: das Fell schwingt tief und sinkt dabei etwas ab, darüber klingt das Material mit (Fell, Holz oder Blech),
// dazu der Schlag mit Hand oder Schlägel und ein Raum, zusammen verzerrt.

import { biquad, loudest, peakOf, seededNoise } from './dsp.js';

// So viel mal höher als der Grundton schwingt das Material mit: links ein Fell, rechts ein Stück Blech. Dazwischen klingt es nach Holz.
const SKIN = [1.59, 2.14, 2.65, 3.5], TIN = [1.83, 2.76, 4.07, 6.3];
const LEVELS = [0.5, 0.35, 0.25, 0.18];
const ROOM_LEN = 0.45;      // Sekunden
const LOUD = 0.27;          // so laut ist die lauteste Stelle im Schnitt. Tiefes braucht etwas mehr als die aufgenommenen Trommeln

export function renderDrum(p, rate, pitch = 1, stretch = 1) {
  // Tiefer klingt auch länger, wie bei den aufgenommenen Trommeln.
  const ring = stretch / Math.sqrt(pitch);
  const len = (p.len / 1000) * ring, hitLen = (p.hitLen / 1000) * Math.min(1, ring), roomLen = ROOM_LEN * ring;
  const seconds = Math.max(len, p.hit ? hitLen : 0, p.room ? roomLen : 0);
  const n = Math.ceil(seconds * rate);
  const data = new Float32Array(n), shell = new Float32Array(n), room = new Float32Array(n);

  const top = rate * 0.45, up = Math.sqrt(pitch), tin = p.tin / 100;
  const noise = seededNoise(), echo = seededNoise();
  const thud = [biquad('lowpass', Math.min(top, p.hitHz * up), 0.7, rate), biquad('lowpass', Math.min(top, p.hitHz * up), 0.7, rate)];
  // Dumpfer Schlag hat weniger Kraft im Rauschen übrig, deshalb lauter gestellt.
  const hit = (p.hit / 100) * 1.1 * Math.min(6, Math.sqrt(8000 / p.hitHz));
  const wall = biquad('bandpass', Math.min(top, 500 * up), 0.5, rate);
  const over = SKIN.map((r, i) => ({ step: r + (TIN[i] - r) * tin, level: LEVELS[i] * (p.shell / 100), part: (0.55 - 0.1 * i) * (1 + 0.8 * tin), at: 0 }));
  const drive = Math.pow(20, p.drive / 100), dirt = Math.min(1, p.drive / 15);
  const shape = (x) => x + dirt * (Math.tanh(drive * x) - x);
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / rate, attack = Math.min(1, t / 0.0015);
    const step = (p.pitch * pitch * (1 + 2.5 * (p.drop / 100) * Math.exp((-3 * t * 1000) / p.fall))) / rate;
    phase += step;
    const skin = t < len ? attack * Math.pow(0.001, t / len) * Math.sin(2 * Math.PI * phase) : 0;
    let clang = 0;
    for (const o of over) {
      o.at += step * o.step;
      const long = len * o.part;
      if (o.level && t < long && step * o.step < 0.45) clang += attack * o.level * Math.pow(0.001, t / long) * Math.sin(2 * Math.PI * o.at);
    }
    const knock = t < hitLen ? hit * Math.min(1, t / 0.0008) * Math.pow(0.001, t / hitLen) * thud[1](thud[0](noise())) : 0;
    let air = 0;
    if (p.room && t < roomLen) {
      const x = t / roomLen;
      air = (p.room / 100) * 0.9 * wall(echo()) * Math.min(1, t / 0.015) * Math.pow(0.03, x) * (1 - x);
    }
    data[i] = shape(skin + clang + knock + air);
    shell[i] = shape(clang);
    room[i] = shape(air);
  }

  const fade = Math.min(n, Math.round(0.004 * rate));
  const gain = Math.min(LOUD / loudest(data, rate), 0.8 / peakOf(data));
  for (let i = 0; i < n; i++) {
    const f = gain * Math.min(1, (n - 1 - i) / fade); // sauberes Ende ohne Knacksen
    data[i] *= f;
    shell[i] *= f;
    room[i] *= f;
  }
  return { data, parts: { room, shell }, seconds };
}
