// Effekte im Baustein, von Verzerrung bis Roboter. Sie klingen live mit, die Sounds selbst bleiben, wie sie sind.
// (Effekte, die fest zu einer Aufnahme gehören, stehen in fx.js.)
//
// Ein „fx“ ist ein kleines Objekt mit nur den benutzten Effekten, z. B. { room: 0.4, filter: -0.5 }. Fehlt es, klingt alles wie immer.
// Effekte gibt es am ganzen Baustein (b.fx) und am einzelnen Schlag oder Ton. Liegen mehrere übereinander, verstärken sie sich (combineFx).
//
// Am ganzen Baustein kann ein Effekt statt eines festen Werts eine Kurve haben (b.fxCurves): { filter: [[Step, Wert], …] }, dazwischen gerade Linien.
// Fertig zusammengerechnet hängt sie als „curves“ am fx eines Schlags oder Tons: [{ key, points, at, rate }].
// Volume gibt es nur als Kurve: Sie wird mit allen anderen Lautstärken malgenommen, ohne Kurve bleibt es bei 100 %.
// at: an welcher Stelle der Kurve er anfängt, rate: Steps der Kurve pro Step (nach paceFx(fx, Steps pro Sekunde): pro Sekunde).
//
// Gespeicherte Songs benutzen die Schlüssel: nie ändern.

import { EFFECTS, filter, metal, roomSound, voices } from './fx.js';

const look = (id) => { const { name, color } = EFFECTS.find((e) => e.id === id); return { name, color }; };

// both: geht in zwei Richtungen, die Mitte ist aus.
// extra: Bei einzelnen Schlägen und Tönen erst zu sehen, wenn man ihn dazunimmt, damit das Feld übersichtlich bleibt.
// spares: Sorten Sounds, an denen dieser Effekt nichts ändert.
export const LIVE_FX = [
  { key: 'drive', ...look('drive'), tip: 'Hart und dreckig. Weiter oben oder rechts = mehr.' },
  { key: 'filter', ...look('filter'), both: ['dumpf', 'dünn'], tip: 'Nach unten oder links dumpf wie durch die Wand, nach oben oder rechts dünn wie am Telefon. Mitte = aus.' },
  { key: 'echo', ...look('echo'), tip: 'Wiederholt sich im Beat und wird dabei leiser.' },
  { key: 'room', ...look('room'), tip: 'Wie in einer großen Halle.' },
  { key: 'pump', name: 'Pumpen', color: '#f15bb5', extra: true, spares: ['kick', 'snare', 'clap'],
    tip: 'Alles duckt sich auf jedem Beat kurz weg, wie vom Kick zur Seite gedrückt. Kick, Snare und Clap bleiben, wie sie sind.' },
  { key: 'gate', name: 'Zerhacken', color: '#2ec4b6', extra: true, tip: 'Schneidet den Klang im Takt in kurze Stücke, eins pro Step. Am besten bei langen Tönen.' },
  { key: 'crush', name: 'Bitcrush', color: '#d08c60', extra: true, tip: 'Kaputt und körnig wie eine alte Spielkonsole.' },
  { key: 'flanger', name: 'Flanger', color: '#5ad1ff', extra: true, tip: 'Zieht langsam durch den Klang wie ein Düsenjet.' },
  { key: 'choir', ...look('choir'), extra: true, tip: 'Macht aus einem Klang viele, die links und rechts stehen. Klingt breit.' },
  { key: 'robot', ...look('robot'), extra: true, tip: 'Blechern und schnarrend.' },
];

// rest: Wert, bei dem nichts passiert. Die Lautstärke ist kein Effekt mit festem Wert, dafür gibt es den Regler „Volume“ am Baustein.
export const VOLUME = { key: 'volume', name: 'Volume', color: '#ffb84d', rest: 1, tip: 'Lauter und leiser im Verlauf. 100 % ist so laut, wie „Volume“ oben am Baustein eingestellt ist.' };

// Alles, was am ganzen Baustein eine Kurve haben kann.
export const CURVE_FX = [...LIVE_FX, VOLUME];

// list: welche Effekte es hier gibt, auf Ebenen sind es mehr (siehe layer-fx.js).
export function cleanLiveFx(fx, list = LIVE_FX) {
  const out = {};
  for (const { key, both } of list) {
    const v = fx && Number.isFinite(fx[key]) ? Math.round(Math.max(both ? -1 : 0, Math.min(1, fx[key])) * 100) / 100 : 0;
    if (v) out[key] = v;
  }
  return Object.keys(out).length ? out : undefined;
}

export function combineFx(a, b) {
  if (!a || !b) return a || b;
  const fx = cleanLiveFx(Object.fromEntries(LIVE_FX.map((e) => [e.key, stack(e, a[e.key] || 0, b[e.key] || 0)])));
  const curves = [...(a.curves || []), ...(b.curves || [])];
  return curves.length ? { ...fx, curves } : fx;
}

const stack = ({ both, rest }, x, y) => (rest ? x * y : both ? x + y : 1 - (1 - x) * (1 - y));

// ---------- Kurven ----------

// Aufräumen: sortiert, im erlaubten Bereich, und immer mit einem Punkt ganz am Anfang und ganz am Ende.
// steps: Infinity für Kurven ohne festes Ende (auf Ebenen, der Song wächst ja mit).
export function cleanCurves(curves, steps, list = CURVE_FX) {
  const out = {};
  for (const { key, both } of list) {
    const at = new Map();
    for (const p of Array.isArray(curves?.[key]) ? curves[key] : []) {
      if (!Array.isArray(p) || !Number.isFinite(p[0]) || !Number.isFinite(p[1])) continue;
      const round = (v, lo, hi) => Math.round(Math.max(lo, Math.min(hi, v)) * 100) / 100;
      at.set(round(p[0], 0, steps), round(p[1], both ? -1 : 0, 1));
    }
    if (!at.size) continue;
    const points = [...at].sort((a, b) => a[0] - b[0]);
    if (points[0][0] > 0) points.unshift([0, points[0][1]]);
    if (steps !== Infinity && points.at(-1)[0] < steps) points.push([steps, points.at(-1)[1]]);
    out[key] = points;
  }
  return Object.keys(out).length ? out : undefined;
}

// Wert einer Kurve an einer Stelle. Davor und dahinter bleibt sie stehen: Was übers Ende hinaus klingt, behält den letzten Wert.
export function curveAt(points, x) {
  const i = points.findIndex((p) => p[0] >= x);
  if (i < 0) return points.at(-1)[1];
  if (!i) return points[0][1];
  const [x0, v0] = points[i - 1], [x1, v1] = points[i];
  return v0 + (v1 - v0) * ((x - x0) / (x1 - x0));
}

// Effekte des ganzen Bausteins für etwas, das an Step s anfängt. Eine Kurve ersetzt den festen Wert ihres Effekts.
export function blockFx(b, s) {
  if (!b.fxCurves) return b.fx;
  const fx = { ...b.fx }, curves = [];
  for (const [key, points] of Object.entries(b.fxCurves)) {
    fx[key] = 0;
    if (key !== VOLUME.key && points.every((p) => p[1] === points[0][1])) fx[key] = points[0][1];
    else curves.push({ key, points, at: s, rate: 1 });
  }
  return curves.length ? { ...cleanLiveFx(fx), curves } : cleanLiveFx(fx);
}

// Lautstärke aus den Volume-Kurven, `steps` Steps nach dem Anfang des Schlags oder Tons.
export function curveVolume(fx, steps) {
  return (fx?.curves || []).reduce((v, c) => (c.key === VOLUME.key ? v * curveAt(c.points, c.at + steps * c.rate) : v), 1);
}

// Dieselben Effekte ohne Volume-Kurven.
export const fullVolume = (fx) => (fx?.curves ? { ...fx, curves: fx.curves.filter((c) => c.key !== VOLUME.key) } : fx);

// Kurven schneller oder langsamer ablaufen lassen.
export function paceFx(fx, by) {
  return fx?.curves && by !== 1 ? { ...fx, curves: fx.curves.map((c) => ({ ...c, rate: c.rate * by })) } : fx;
}

// Kurven erst `steps` Steps später anfangen lassen, für einen Klang, dessen Anfang abgeschnitten ist.
export function skipFx(fx, steps) {
  return fx?.curves && steps ? { ...fx, curves: fx.curves.map((c) => ({ ...c, at: c.at + steps * c.rate })) } : fx;
}

// Verlauf aller Effekte während eines Klangs von `sec` Sekunden: [{ at: Sekunden, drive, filter, … , volume }] mit allen Effekten.
// Zwischen zwei Einträgen ändert sich keine Kurve um mehr als SMOOTH. Ohne Kurven ist es genau ein Eintrag.
const SMOOTH = 0.05;
export function fxPath(fx, sec) {
  const curves = fx.curves || [];
  const values = (t) => Object.fromEntries(CURVE_FX.map((e) => {
    let v = e.rest ?? (fx[e.key] || 0);
    for (const c of curves) if (c.key === e.key) v = stack(e, v, curveAt(c.points, c.at + t * c.rate));
    return [e.key, Math.max(-1, Math.min(1, v))];
  }));
  if (!curves.length) return [{ at: 0, ...values(0) }];
  const corners = curves.flatMap((c) => c.points.map(([x]) => (x - c.at) / c.rate)).filter((t) => t > 0 && t < sec);
  const times = [...new Set([0, ...corners, sec])].sort((a, b) => a - b);
  const path = [{ at: 0, ...values(0) }];
  for (let i = 1; i < times.length; i++) {
    const from = times[i - 1], len = times[i] - from;
    const most = Math.max(...curves.map((c) => Math.abs(curveAt(c.points, c.at + times[i] * c.rate) - curveAt(c.points, c.at + from * c.rate))));
    const n = Math.max(1, Math.ceil(most / SMOOTH - 1e-9));
    for (let k = 1; k <= n; k++) path.push({ at: from + (len * k) / n, ...values(from + (len * k) / n) });
  }
  return path;
}

// Gleiche Effekte haben denselben Text, ohne Effekte ist er ''.
export const fxKey = (fx) => (fx ? LIVE_FX.map(({ key }) => fx[key] || 0).join('/')
  + (fx.curves || []).map((c) => `/${c.key}@${c.at}*${c.rate}:${c.points.join(' ')}`).join('') : '');

// show: eigene Anzeige des Effekts, z. B. „3×“.
export function fxValue({ both, rest, show }, v) {
  if (!v && !rest) return 'aus';
  if (show) return show(v);
  const n = Math.round(Math.abs(v) * 100) + ' %';
  return both ? `${both[v > 0 ? 1 : 0]} ${n}` : n;
}

export const fxText = (fx, list = LIVE_FX) => list.filter(({ key }) => fx?.[key]).map((e) => `${e.name} ${fxValue(e, fx[e.key])}`).join(' · ');

// Farben der benutzten Effekte als Streifen.
export function fxStripes(fx) {
  const used = CURVE_FX.filter(({ key }) => fx?.[key]), w = 100 / used.length;
  return `linear-gradient(to right, ${used.map((e, i) => `${e.color} ${i * w}% ${(i + 1) * w}%`).join(', ')})`;
}

// ---------- Klang ----------

const ECHO_STEPS = 3;     // ¾ Beat, hüpft gegen den geraden Kick
const ECHO_AGAIN = 0.5;   // so laut kommt jede Wiederholung im Vergleich zur vorigen
const ROOM_SECONDS = 1.8;

export { filter };

// Die Regler als Zahlen für Filter und Verzerrung, wenn sie sich während des Klangs bewegen. Bei 0 ist nichts davon zu hören,
// und auf dem ersten kleinen Stück (EASE) geht es weich dorthin, damit es beim Ein- und Ausblenden nicht springt.
// Danach gelten dieselben Werte wie bei festen Reglern.
const EASE = 0.1;
const ease = (v, off, value) => (v >= EASE ? value(v) : off * Math.pow(value(EASE) / off, Math.max(0, v) / EASE));
const OPEN = 20000;
export const driveAmount = (v, max) => ease(v, 0.05, (x) => Math.pow(max, x));
export const dullHz = (v, top, dull) => ease(-v, OPEN, (x) => top * Math.pow(dull / top, x));
export const thinHz = (v) => ease(v, 10, (x) => 80 * Math.pow(12, x));       // wie filter() in fx.js
export const thinTopHz = (v) => ease(v, OPEN, (x) => 16000 * Math.pow(0.22, x));

// Bitcrush: Die Welle wird auf wenige Stufen gerundet. Die Stufen sind fest, gröber werden sie, wenn der Klang leiser hineingeht
// (und danach wieder lauter gemacht wird). Darunter blendet sich der saubere Klang aus, damit es beim Aufdrehen nicht springt.
const CRUSH_STEPS = 64;
export const crushMix = (v) => Math.min(1, v / EASE);
export const crushLevel = (v) => Math.pow(0.08, Math.pow(Math.max(0, v - EASE) / (1 - EASE), 0.7));
export function crushCurve() {
  const half = CRUSH_STEPS * 64;
  return Float32Array.from({ length: half * 2 + 1 }, (_, i) => Math.round(((i - half) / half) * CRUSH_STEPS) / CRUSH_STEPS);
}

// Pumpen und Zerhacken: um wie viel es an jeder Stelle eines Beats leiser wird (0 bis −1), als Klang von einem Beat Länge zum Wiederholen.
const DUCK = [[0, 1], [0.12, 1], [0.3, 0.6], [0.5, 0.25], [0.75, 0.04], [0.97, 0], [1, 1]];
const CHOP = [[0, 1], [0.04, 0], [0.5, 0], [0.56, 1], [1, 1]]; // pro Step
export function beatShape(ctx, kind, beatSec) {
  const n = Math.round(beatSec * ctx.sampleRate), d = new Float32Array(n);
  for (let i = 0; i < n; i++) d[i] = -(kind === 'pump' ? curveAt(DUCK, i / n) : curveAt(CHOP, ((i / n) * 4) % 1));
  const buffer = ctx.createBuffer(1, n, ctx.sampleRate);
  buffer.copyToChannel(d, 0);
  return buffer;
}

export const echoSeconds = (tempo) => (60 / tempo / 4) * ECHO_STEPS;

// Echo, Hall, Flanger, Chor und Roboter gibt es je einmal für alle Sounds. Jeder Schlag schickt so viel hinein, wie sein Regler sagt.
// Sie geben nur das aus, was dazukommt, der Schlag selbst läuft daneben. Gibt den Eingang zurück, beim Echo mit delay.
function makeEcho(ctx, out, tempo) {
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

function makeRoom(ctx, out) {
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

// Eine Kopie, deren Abstand langsam hin und her wandert. Zusammen mit dem Klang selbst löschen sich dabei wandernde Teile aus.
function makeFlanger(ctx, out) {
  const input = ctx.createGain();
  const delay = ctx.createDelay(0.05);
  delay.delayTime.value = 0.006;
  const sweep = ctx.createOscillator();
  sweep.frequency.value = 0.25;
  const far = ctx.createGain();
  far.gain.value = 0.0028;
  sweep.connect(far).connect(delay.delayTime);
  sweep.start();
  const back = ctx.createGain();
  back.gain.value = 0.6;
  input.connect(delay).connect(out);
  delay.connect(back).connect(delay);
  return { input };
}

function makeChoir(ctx, out) {
  const input = ctx.createGain(), wet = ctx.createGain();
  wet.gain.value = 0.7;
  voices(ctx, input, wet).connect(out);
  return { input };
}

function makeRobot(ctx, out) {
  const input = ctx.createGain();
  metal(ctx, input, 63, ctx.createGain()).connect(out);
  return { input };
}

// dry: So viel bleibt vom Klang selbst, wenn der Effekt ganz aufgedreht ist.
export const SENDS = {
  echo: { make: makeEcho, dry: 1 },
  room: { make: makeRoom, dry: 0.6 },
  flanger: { make: makeFlanger, dry: 0.8 },
  choir: { make: makeChoir, dry: 0.6 },
  robot: { make: makeRobot, dry: 0 },
};

// So lange klingen die gemeinsamen Effekte höchstens nach, bis nichts mehr davon zu hören ist.
export function sendSeconds(fx, tempo) {
  const on = (key) => fx?.[key] || fx?.curves?.some((c) => c.key === key);
  return Math.max(0, on('echo') ? echoSeconds(tempo) * 14 : 0, on('room') ? ROOM_SECONDS : 0, on('flanger') || on('choir') || on('robot') ? 0.3 : 0);
}
