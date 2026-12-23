// Effekte im Baustein: Verzerrung, Filter, Echo und Hall. Sie klingen live mit, die Sounds selbst bleiben, wie sie sind.
// (Effekte, die fest zu einer Aufnahme gehören, stehen in fx.js.)
//
// Ein „fx“ ist ein kleines Objekt mit nur den benutzten Effekten, z. B. { room: 0.4, filter: -0.5 }. Fehlt es, klingt alles wie immer.
// Effekte gibt es am ganzen Baustein (b.fx) und am einzelnen Schlag oder Ton. Liegen mehrere übereinander, verstärken sie sich (combineFx).
//
// Gespeicherte Songs benutzen die Schlüssel: nie ändern.

import { EFFECTS, filter, roomSound } from './fx.js';

const look = (id) => { const { name, color } = EFFECTS.find((e) => e.id === id); return { name, color }; };

// both: geht in zwei Richtungen, die Mitte ist aus.
export const LIVE_FX = [
  { key: 'drive', ...look('drive'), tip: 'Hart und dreckig. Weiter oben oder rechts = mehr.' },
  { key: 'filter', ...look('filter'), both: ['dumpf', 'dünn'], tip: 'Nach unten oder links dumpf wie durch die Wand, nach oben oder rechts dünn wie am Telefon. Mitte = aus.' },
  { key: 'echo', ...look('echo'), tip: 'Wiederholt sich im Beat und wird dabei leiser.' },
  { key: 'room', ...look('room'), tip: 'Wie in einer großen Halle.' },
];

export function cleanLiveFx(fx) {
  const out = {};
  for (const { key, both } of LIVE_FX) {
    const v = fx && Number.isFinite(fx[key]) ? Math.round(Math.max(both ? -1 : 0, Math.min(1, fx[key])) * 100) / 100 : 0;
    if (v) out[key] = v;
  }
  return Object.keys(out).length ? out : undefined;
}

export function combineFx(a, b) {
  if (!a || !b) return a || b;
  return cleanLiveFx(Object.fromEntries(LIVE_FX.map(({ key, both }) => {
    const x = a[key] || 0, y = b[key] || 0;
    return [key, both ? x + y : 1 - (1 - x) * (1 - y)];
  })));
}

// Gleiche Effekte haben denselben Text, ohne Effekte ist er ''.
export const fxKey = (fx) => (fx ? LIVE_FX.map(({ key }) => fx[key] || 0).join('/') : '');

export function fxValue({ both }, v) {
  if (!v) return 'aus';
  const n = Math.round(Math.abs(v) * 100) + ' %';
  return both ? `${both[v > 0 ? 1 : 0]} ${n}` : n;
}

export const fxText = (fx) => LIVE_FX.filter(({ key }) => fx?.[key]).map((e) => `${e.name} ${fxValue(e, fx[e.key])}`).join(' · ');

// Farben der benutzten Effekte als Streifen.
export function fxStripes(fx) {
  const used = LIVE_FX.filter(({ key }) => fx?.[key]), w = 100 / used.length;
  return `linear-gradient(to right, ${used.map((e, i) => `${e.color} ${i * w}% ${(i + 1) * w}%`).join(', ')})`;
}

// ---------- Klang ----------

const ECHO_STEPS = 3;     // ¾ Beat, hüpft gegen den geraden Kick
const ECHO_AGAIN = 0.5;   // so laut kommt jede Wiederholung im Vergleich zur vorigen
const ROOM_SECONDS = 1.8;

export { filter };

export const echoSeconds = (tempo) => (60 / tempo / 4) * ECHO_STEPS;

// Echo und Hall gibt es je einmal für alle Sounds. Jeder Schlag schickt so viel hinein, wie sein Regler sagt.
// Beide geben nur den Nachklang aus, der Schlag selbst läuft daneben. Gibt den Eingang zurück, beim Echo mit delay.
export function makeEcho(ctx, out, tempo) {
  const input = ctx.createGain();
  const delay = ctx.createDelay(2);
  delay.delayTime.value = echoSeconds(tempo);
  const dull = ctx.createBiquadFilter();
  dull.type = 'lowpass';
  dull.frequency.value = 4500;
  dull.Q.value = 0.5;
  const back = ctx.createGain();
  back.gain.value = ECHO_AGAIN;
  const level = ctx.createGain();
  level.gain.value = 0.8;
  input.connect(delay).connect(dull).connect(level).connect(out);
  dull.connect(back).connect(delay);
  return { input, delay };
}

export function makeRoom(ctx, out) {
  // Ganz tiefe Töne bleiben draußen, sonst wird es unter dem Kick matschig.
  const input = ctx.createBiquadFilter();
  input.type = 'highpass';
  input.frequency.value = 120;
  const hall = ctx.createConvolver();
  hall.buffer = roomSound(ctx, ROOM_SECONDS);
  const level = ctx.createGain();
  level.gain.value = 2;
  input.connect(hall).connect(level).connect(out);
  return { input };
}
