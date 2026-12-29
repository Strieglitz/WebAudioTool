// Effekte und Zuschnitt für Aufnahmen und hochgeladene Klang-Dateien. Die Aufnahme selbst bleibt immer, wie sie ist: gespeichert werden nur die Einstellungen (fx),
// und daraus wird der fertige Klang ausgerechnet (renderFx). Deshalb lassen sich Effekte jederzeit ändern oder ausschalten.
//
// fx: { on: [eingeschaltete Effekte], ein Wert pro Regler, from, to: Zuschnitt in ms (fehlt = ganze Aufnahme),
//       fadeIn, fadeOut: so viele ms ein- und ausfaden (fehlt = gar nicht),
//       file: 1 bei hochgeladenen Dateien. Die behalten ihre Lautstärke und beide Seiten (links und rechts). }
//
// Es gibt zwei Sorten Effekte:
//   - prepare(): braucht die ganze Aufnahme am Stück (rückwärts, höher/tiefer, stottern),
//   - connectFx(): Kette aus Web-Audio-Bausteinen (Verzerrung, Filter, Echo, Hall …).
// Effekte auf Bausteinen, Schlägen und Tönen stehen in live-fx.js.
//
// Gespeicherte Aufnahmen stehen mit ihren Werten in Songs: Kennungen und Schlüssel nie ändern.

import { biquad, fadeCurve, loudest, peakOf, seededNoise } from './dsp.js';

const MIN_CUT = 30;        // ms, so viel bleibt mindestens übrig
const MAX_SECONDS = 45;    // so lang darf es mit Echo, Hall und Stottern höchstens werden
const MAX_TAIL = 8;

const steps = (v) => ({ 1: '¼ Beat', 2: '½ Beat', 3: '¾ Beat', 4: '1 Beat' }[v]);
const signed = (v) => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v);

// Regler wie in kits.js. start: Wert, wenn man den Effekt zum ersten Mal einschaltet. text: Anzeige statt „Zahl Einheit“.
export const EFFECTS = [
  { id: 'pitch', name: 'Höhe und Tempo', color: '#5ad1ff', tip: 'Von Monster bis Micky Maus.', knobs: [
    { key: 'pitch', name: 'Stimme', tip: 'Links Monster, rechts ganz piepsig.', min: -12, max: 24, step: 1, start: -5, text: (v) => (v ? signed(v) : 'normal') },
    { key: 'fast', name: 'Tempo', tip: 'Links langsamer, rechts schneller. Die Höhe bleibt dabei gleich.', min: 50, max: 300, step: 5, start: 100, text: (v) => '×' + (v / 100).toFixed(2).replace(/0$/, '').replace('.', ',') },
  ] },
  { id: 'drive', name: 'Verzerrung', color: '#ff6b85', tip: 'Hart und dreckig, der Gabber-Klassiker.', knobs: [
    { key: 'drive', name: 'Stärke', tip: 'Links angeraut, rechts zerlegt.', min: 0, max: 100, step: 1, start: 50, unit: '%' },
  ] },
  { id: 'room', name: 'Hall', color: '#4aa8ff', tip: 'Wie in einer großen Halle.', knobs: [
    { key: 'room', name: 'Stärke', tip: 'Links direkt am Ohr, rechts weit weg.', min: 0, max: 100, step: 1, start: 40, unit: '%' },
    { key: 'size', name: 'Größe', tip: 'Links Keller, rechts Kathedrale.', min: 0, max: 100, step: 1, start: 55, unit: '%' },
  ] },
  { id: 'echo', name: 'Echo', color: '#7ee0a1', tip: 'Wiederholt sich im Beat und wird leiser.', knobs: [
    { key: 'echo', name: 'Stärke', tip: 'Rechts kommt es öfter und lauter zurück.', min: 0, max: 100, step: 1, start: 50, unit: '%' },
    { key: 'gap', name: 'Abstand', tip: 'Passt sich dem Tempo vom Song an.', min: 1, max: 4, step: 1, start: 3, text: steps },
  ] },
  { id: 'filter', name: 'Filter', color: '#a4e22e', tip: 'Dumpf wie durch die Wand oder dünn wie am Telefon.', knobs: [
    { key: 'filter', name: 'Dumpf / dünn', tip: 'Links dumpf, Mitte normal, rechts Telefon.', min: -100, max: 100, step: 1, start: 60, text: (v) => (v ? signed(v) : 'normal') },
    { key: 'shine', name: 'Glanz', tip: 'Rechts hell und glitzernd, sticht durch den Beat.', min: 0, max: 100, step: 1, start: 0, unit: '%' },
  ] },
  { id: 'choir', name: 'Chor', color: '#ffd166', tip: 'Aus einer Stimme werden viele.', knobs: [
    { key: 'choir', name: 'Stärke', tip: 'Rechts klingt es breit, wie mehrere Leute.', min: 0, max: 100, step: 1, start: 60, unit: '%' },
    { key: 'octave', name: 'Piepsen', tip: 'Mischt eine zweite, noch viel höhere Stimme dazu.', min: 0, max: 100, step: 1, start: 30, unit: '%' },
  ] },
  { id: 'robot', name: 'Roboter', color: '#b48cff', tip: 'Blechern und schnarrend.', knobs: [
    { key: 'robot', name: 'Stärke', tip: 'Links ein Hauch, rechts nur noch Maschine.', min: 0, max: 100, step: 1, start: 80, unit: '%' },
    { key: 'buzz', name: 'Schnarren', tip: 'Links tief und langsam, rechts hell und blechern.', min: 0, max: 100, step: 1, start: 40, unit: '%' },
  ] },
  { id: 'stutter', name: 'Stottern', color: '#ff9d4a', tip: 'Der Anfang wiederholt sich: „Ha-Ha-Ha-Hardcore“.', knobs: [
    { key: 'times', name: 'Wie oft', tip: 'So oft kommt der Anfang extra.', min: 1, max: 8, step: 1, start: 3, unit: '×' },
    { key: 'chop', name: 'Abstand', tip: 'Kurz rattert, lang hüpft. Passt sich dem Tempo an.', min: 1, max: 4, step: 1, start: 2, text: steps },
  ] },
  { id: 'reverse', name: 'Rückwärts', color: '#f15bb5', tip: 'Läuft von hinten nach vorne. Gut vor dem Drop.', knobs: [] },
];

const KNOBS = EFFECTS.flatMap((e) => e.knobs);
const START = Object.fromEntries(KNOBS.map((k) => [k.key, k.start]));

export const FX_PRESETS = [
  { name: 'Ohne', fx: { on: [] } },
  { name: 'Gabber-Shout', fx: { on: ['drive', 'pitch', 'room'], drive: 80, pitch: -2, fast: 100, room: 25, size: 45 } },
  { name: 'Halle', fx: { on: ['room', 'echo'], room: 60, size: 75, echo: 35, gap: 3 } },
  { name: 'Megafon', fx: { on: ['filter', 'drive'], filter: 65, shine: 0, drive: 60 } },
  { name: 'Monster', fx: { on: ['pitch', 'drive', 'room'], pitch: -9, fast: 100, drive: 35, room: 30, size: 60 } },
  { name: 'Helium', fx: { on: ['pitch'], pitch: 8, fast: 100 } },
  // Schneller abgespielter Gesang, ohne Tiefen und mit viel Raum, damit er hinter Kick und Bass Platz hat.
  { name: 'Happy Hardcore', fx: { on: ['pitch', 'filter', 'choir', 'echo', 'room'], pitch: 15, fast: 240, filter: 30, shine: 50, choir: 50, octave: 25, echo: 30, gap: 3, room: 35, size: 50 } },
  { name: 'Roboter', fx: { on: ['robot', 'drive'], robot: 90, buzz: 35, drive: 25 } },
  { name: 'Stotter-Rave', fx: { on: ['stutter', 'echo', 'drive'], times: 3, chop: 2, echo: 40, gap: 2, drive: 40 } },
];

// Werte prüfen und Fehlendes ergänzen (auch aus importierten Dateien).
export function cleanFx(fx) {
  const out = { on: EFFECTS.map((e) => e.id).filter((id) => Array.isArray(fx?.on) && fx.on.includes(id)) };
  for (const { key, min, max, step } of KNOBS) {
    const v = fx?.[key];
    out[key] = Number.isFinite(v) ? Math.max(min, Math.min(max, Math.round(v / step) * step)) : START[key];
  }
  // Früher gab es statt „fast“ nur den Schalter „speed“: das Tempo läuft mit der Höhe mit.
  if (fx?.speed === 1 && !Number.isFinite(fx.fast)) out.fast = pitchFactor(out) * 100;
  const from = Number.isFinite(fx?.from) ? Math.max(0, Math.round(fx.from)) : 0;
  if (from) out.from = from;
  if (Number.isFinite(fx?.to)) out.to = Math.max(from + MIN_CUT, Math.round(fx.to));
  for (const key of ['fadeIn', 'fadeOut']) {
    const v = Number.isFinite(fx?.[key]) ? Math.min(MAX_SECONDS * 1000, Math.round(fx[key])) : 0;
    if (v > 0) out[key] = v;
  }
  if (fx?.file) out.file = 1;
  return out;
}

const pitchFactor = (fx) => Math.pow(2, fx.pitch / 12);

// Zwei bis drei zufällige Effekte mit zufälligen Werten. Zuschnitt und Fades bleiben.
export function randomFx({ from, to, fadeIn, fadeOut, file }) {
  const on = EFFECTS.map((e) => e.id).sort(() => Math.random() - 0.5).slice(0, 2 + Math.floor(Math.random() * 2));
  const out = { on, from, to, fadeIn, fadeOut, file };
  // Nicht ganz an die Ränder, dort klingt vieles nach gar nichts oder nur noch nach Krach.
  for (const { key, min, max } of KNOBS) out[key] = min + (max - min) * (0.15 + Math.random() * 0.7);
  return cleanFx(out);
}

// Hängt der Klang vom Tempo des Songs ab?
export const usesTempo = (fx) => fx.on.includes('echo') || fx.on.includes('stutter');

// Nur der Zuschnitt und die Fades, geprüft. Ohne beides undefined.
export function cleanCut(cut) {
  const { from, to, fadeIn, fadeOut } = cleanFx(cut);
  const out = Object.fromEntries(Object.entries({ from, to, fadeIn, fadeOut }).filter(([, v]) => v !== undefined));
  return Object.keys(out).length ? out : undefined;
}

// Zuschnitt in Sekunden für eine Aufnahme, die `seconds` lang ist.
export function fxCut({ from = 0, to = Infinity }, seconds) {
  const min = Math.min(seconds, MIN_CUT / 1000);
  const start = Math.max(0, Math.min(from / 1000, seconds - min));
  return { from: start, to: Math.min(seconds, Math.max(start + min, to / 1000)) };
}

// Fades in Sekunden für einen Klang, der nach dem Zuschneiden `seconds` lang ist. Sie überlappen sich nie.
export function fxFades({ fadeIn = 0, fadeOut = 0 }, seconds) {
  const out = Math.min(fadeOut / 1000, seconds);
  return { in: Math.min(fadeIn / 1000, seconds - out), out };
}

// Fertigen Klang ausrechnen. raw: AudioBuffer der Aufnahme. Gibt { buffer, body } zurück,
// body = Länge in Sekunden ohne das, was Echo und Hall hinten anhängen.
export async function renderFx(raw, fx, tempo) {
  const rate = raw.sampleRate;
  const secPerStep = 60 / tempo / 4;
  const cut = cutOut(raw, fx);
  const sides = prepare(cut, fx, secPerStep, rate);
  const length = sides[0].length, body = length / rate;
  // Hochgeladene Datei ohne Effekte: nur zugeschnitten, sonst genau wie das Original.
  if (fx.file && !fx.on.length) {
    const buffer = new AudioBuffer({ numberOfChannels: sides.length, length, sampleRate: rate });
    sides.forEach((d, c) => buffer.copyToChannel(d, c));
    return { buffer, body };
  }
  // Hall und Chor klingen erst mit zwei verschiedenen Seiten breit.
  const channels = sides.length > 1 || fx.on.includes('room') || fx.on.includes('choir') ? 2 : 1;
  const seconds = Math.min(Math.max(MAX_SECONDS, body), body + fxTail(fx, secPerStep));
  const ctx = new OfflineAudioContext(channels, Math.max(1, Math.ceil(seconds * rate)), rate);
  // Erst füllen, dann zuweisen: Firefox übernimmt den Inhalt beim Zuweisen, was danach kommt, bleibt stumm.
  const dry = ctx.createBuffer(sides.length, length, rate);
  sides.forEach((d, c) => dry.copyToChannel(d, c));
  const src = ctx.createBufferSource();
  src.buffer = dry;
  connectFx(ctx, src, fx, secPerStep).connect(ctx.destination);
  src.start(0);
  return { buffer: finish(await ctx.startRendering(), fx.file && loudestSide(cut, rate)), body };
}

// ---------- Effekte, die die ganze Aufnahme brauchen ----------

// Zugeschnitten und mit Fades, ein Feld pro Seite: eins bei Aufnahmen, bei Dateien auch zwei.
function cutOut(raw, fx) {
  const rate = raw.sampleRate;
  const { from, to } = fxCut(fx, raw.duration);
  const sides = Array.from({ length: fx.file ? Math.min(2, raw.numberOfChannels) : 1 }, (_, c) => raw.getChannelData(c)
    .slice(Math.round(from * rate), Math.max(1, Math.round(to * rate))));
  // Ganz kurz abrunden, damit der Schnitt nicht knackt. Unberührte Ränder einer Datei bleiben, wie sie sind.
  const secIn = fx.file && !from ? 0 : 0.002, secOut = fx.file && to >= raw.duration ? 0 : 0.008;
  const fades = fxFades(fx, to - from);
  for (const d of sides) {
    if (fx.on.includes('drive') || fx.on.includes('robot')) quietGaps(d, rate);
    fade(d, rate, secIn, secOut);
    fade(d, rate, fades.in, fades.out, fadeCurve);
  }
  return sides;
}

function prepare(cut, fx, secPerStep, rate) {
  let sides = cut;
  if (fx.on.includes('reverse')) sides = sides.map((d) => d.slice().reverse());
  if (fx.on.includes('pitch')) sides = shift(sides, pitchFactor(fx), fx.fast / 100, rate);
  if (fx.on.includes('choir') && fx.octave) {
    const high = shift(sides, 2, 1, rate), amount = (fx.octave / 100) * 0.9;
    sides = sides.map((d, c) => d.map((v, i) => v + (high[c][i] || 0) * amount));
  }
  if (fx.on.includes('stutter')) sides = sides.map((d) => stutter(d, fx.times, Math.round(fx.chop * secPerStep * rate), rate));
  return sides;
}

export function fade(d, rate, secIn, secOut, curve = (x) => x) {
  const a = Math.min(d.length, Math.round(secIn * rate)), b = Math.min(d.length, Math.round(secOut * rate));
  for (let i = 0; i < a; i++) d[i] *= curve(i / a);
  for (let i = 0; i < b; i++) d[d.length - 1 - i] *= curve(i / b);
}

// Verzerrung macht auch das Zimmer-Rauschen laut. Deshalb wird es in den Pausen vorher leise gedreht.
function quietGaps(d, rate) {
  const limit = peakOf(d) * 0.04;
  const up = Math.exp(-1 / (0.001 * rate)), down = Math.exp(-1 / (0.05 * rate));
  let level = 0;
  for (let i = 0; i < d.length; i++) {
    const v = Math.abs(d[i]);
    level = v + (level - v) * (v > level ? up : down);
    if (level < limit) d[i] *= (level / limit) ** 2;
  }
}

// Höhe und Tempo unabhängig voneinander: erst in die Länge ziehen (oder stauchen), dann schneller (oder langsamer) abspielen.
// Passen beide zusammen, reicht das Abspielen. Das klingt am saubersten.
export function shift(sides, pitch, fast, rate) {
  const long = pitch / fast;
  if (Math.abs(long - 1) > 0.02) sides = stretch(sides, long, rate);
  return pitch === 1 ? sides : sides.map((d) => playFaster(d, pitch, rate));
}

// Schneller abspielen macht höher und kürzer, langsamer (factor < 1) tiefer und länger, wie bei einer Schallplatte.
function playFaster(d, factor, rate) {
  if (factor > 1) {
    // Was danach zu hoch wäre, muss vorher weg, sonst zischt es. Bei großen Sprüngen gründlicher.
    for (let n = factor > 2 ? 2 : 1; n > 0; n--) {
      const lp = biquad('lowpass', (rate / 2 / factor) * 0.9, 0.7, rate);
      d = d.map((v) => lp(v));
    }
  }
  const out = new Float32Array(Math.max(1, Math.round(d.length / factor)));
  for (let i = 0; i < out.length; i++) {
    const x = i * factor, a = Math.floor(x), f = x - a;
    out[i] = (d[a] || 0) * (1 - f) + (d[a + 1] || 0) * f;
  }
  return out;
}

// Länger oder kürzer bei gleicher Tonhöhe: kurze Stücke überlappend neu aneinanderlegen.
// Jedes Stück wird ein wenig verschoben, bis seine Welle an die vorige passt, links und rechts gleich weit.
function stretch(sides, factor, rate) {
  const d = sides.length > 1 ? sides[0].map((v, i) => (v + sides[1][i]) / 2) : sides[0];
  const hop = Math.round(0.02 * rate), size = hop * 2, search = Math.round(0.01 * rate);
  const length = Math.ceil(d.length * factor), out = sides.map(() => new Float32Array(length));
  const win = Float32Array.from({ length: size }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size));
  const match = (pos, next, jump) => {
    let sum = 0, energy = 1e-9;
    for (let i = 0; i < hop; i += jump) {
      const v = d[pos + i] || 0;
      sum += v * (d[next + i] || 0);
      energy += v * v;
    }
    return sum / Math.sqrt(energy);
  };
  let pos = -hop;
  for (let at = -hop; at < length; at += hop) {
    if (at >= 0) {
      const next = pos + hop, middle = Math.round(at / factor);
      const best = (from, to, by, jump) => {
        let top = -Infinity, where = from;
        for (let p = from; p <= to; p += by) {
          const m = match(p, next, jump);
          if (m > top) { top = m; where = p; }
        }
        return where;
      };
      // Am Anfang genau bleiben, damit der erste Laut knackig ist.
      if (at > 0) {
        const rough = best(middle - search, middle + search, 6, 6);
        pos = best(rough - 5, rough + 5, 1, 3);
      } else pos = 0;
    }
    sides.forEach((side, c) => {
      for (let i = Math.max(0, -at); i < size && at + i < length; i++) out[c][at + i] += (side[pos + i] || 0) * win[i];
    });
  }
  return out;
}

export function stutter(d, times, gap, rate) {
  const extra = Math.min(times, Math.max(0, Math.floor((MAX_SECONDS * rate - d.length) / gap)));
  const piece = d.slice(0, gap);
  fade(piece, rate, 0, 0.004);
  const out = new Float32Array(extra * gap + d.length);
  for (let n = 0; n < extra; n++) out.set(piece, n * gap);
  out.set(d, extra * gap);
  return out;
}

// ---------- Effekte als Kette ----------

const echoBack = (fx) => 0.2 + 0.55 * (fx.echo / 100);
const roomSeconds = (fx) => 0.4 * Math.pow(12, fx.size / 100);

// So lange klingt es hinten nach.
export function fxTail(fx, secPerStep) {
  let tail = 0.05;
  if (fx.on.includes('echo') && fx.echo) tail += fx.gap * secPerStep * Math.ceil(Math.log(0.01) / Math.log(echoBack(fx)));
  if (fx.on.includes('room') && fx.room) tail += roomSeconds(fx);
  return Math.min(MAX_TAIL, tail);
}

// Hängt die eingeschalteten Effekte hinter `node` und gibt das letzte Glied zurück.
export function connectFx(ctx, node, fx, secPerStep) {
  const on = (id) => fx.on.includes(id);
  if (on('robot') && fx.robot) node = robot(ctx, node, fx.robot / 100, 25 * Math.pow(10, fx.buzz / 100));
  if (on('drive') && fx.drive) node = drive(ctx, node, fx.drive / 100);
  if (on('filter') && fx.filter) node = filter(ctx, node, fx.filter / 100);
  if (on('filter') && fx.shine) node = shine(ctx, node, fx.shine / 100);
  if (on('choir') && fx.choir) node = choir(ctx, node, fx.choir / 100);
  if (on('echo') && fx.echo) node = echo(ctx, node, fx.gap * secPerStep, fx.echo / 100, echoBack(fx));
  if (on('room') && fx.room) node = room(ctx, node, fx.room / 100, roomSeconds(fx));
  return node;
}

function gain(ctx, value) {
  const g = ctx.createGain();
  g.gain.value = value;
  return g;
}

function eq(ctx, type, freq, q) {
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = Math.min(freq, ctx.sampleRate * 0.45);
  f.Q.value = q;
  return f;
}

// Schnelles An- und Abschwellen, dahinter ein ganz kurzes, blechernes Echo.
function robot(ctx, from, amount, hz) {
  const out = gain(ctx, 1);
  from.connect(gain(ctx, 1 - amount)).connect(out);
  metal(ctx, from, hz, gain(ctx, amount)).connect(out);
  return out;
}

// Nur der blecherne Anteil davon, läuft durch wet. Gibt wet zurück.
export function metal(ctx, from, hz, wet) {
  const ring = gain(ctx, 0);
  const osc = ctx.createOscillator();
  osc.frequency.value = hz;
  osc.connect(ring.gain);
  osc.start();
  const pipe = ctx.createDelay(0.05);
  pipe.delayTime.value = 0.009;
  const back = gain(ctx, 0.6);
  from.connect(ring).connect(wet);
  ring.connect(pipe).connect(wet);
  pipe.connect(back).connect(pipe);
  return wet;
}

function drive(ctx, from, amount) {
  const k = Math.pow(30, amount) + 0.5;
  const n = 4096;
  const curve = new Float32Array(n);
  for (let i = 0; i < n; i++) curve[i] = Math.tanh(k * ((i / (n - 1)) * 2 - 1)) / Math.tanh(k);
  // Tiefes Wummern vorher raus und Kratzen hinterher, dann bleibt die Stimme verständlich.
  const low = eq(ctx, 'highpass', 110, 0.7);
  const shaper = ctx.createWaveShaper();
  shaper.curve = curve;
  shaper.oversample = '4x';
  const high = eq(ctx, 'lowpass', 12000 - 5000 * amount, 0.7);
  return from.connect(low).connect(shaper).connect(high);
}

export function filter(ctx, from, v) {
  if (v < 0) {
    const hz = 9000 * Math.pow(250 / 9000, -v);
    return from.connect(eq(ctx, 'lowpass', hz, 0.9)).connect(eq(ctx, 'lowpass', hz, 0.7));
  }
  // Rechts fehlen erst die Tiefen, dann auch die ganz hellen Höhen: so klingt ein Telefon.
  const hz = 80 * Math.pow(12, v);
  return from.connect(eq(ctx, 'highpass', hz, 0.9)).connect(eq(ctx, 'highpass', hz, 0.7)).connect(eq(ctx, 'lowpass', 16000 * Math.pow(0.22, v), 0.8));
}

function shine(ctx, from, amount) {
  const high = eq(ctx, 'highshelf', 4000, 0);
  high.gain.value = 14 * amount;
  return from.connect(high);
}

// Vier Kopien, jede ein bisschen später, leicht verstimmt und an einer anderen Stelle zwischen links und rechts.
function choir(ctx, from, amount) {
  const out = gain(ctx, 1);
  from.connect(gain(ctx, 1 - 0.4 * amount)).connect(out);
  voices(ctx, from, gain(ctx, 0.6 * amount)).connect(out);
  return out;
}

// Nur die Kopien, sie laufen durch wet. Gibt wet zurück.
export function voices(ctx, from, wet) {
  [[0.011, 0.7, -1], [0.017, 0.9, 1], [0.023, 1.1, -0.5], [0.029, 1.3, 0.5]].forEach(([sec, hz, side]) => {
    const late = ctx.createDelay(0.1);
    late.delayTime.value = sec;
    const wobble = ctx.createOscillator();
    wobble.frequency.value = hz;
    wobble.connect(gain(ctx, 0.0018)).connect(late.delayTime);
    wobble.start();
    const pan = ctx.createStereoPanner();
    pan.pan.value = side;
    from.connect(late).connect(pan).connect(wet);
  });
  return wet;
}

function echo(ctx, from, sec, amount, again) {
  const out = gain(ctx, 1);
  const delay = ctx.createDelay(Math.max(1, sec));
  delay.delayTime.value = sec;
  const dull = eq(ctx, 'lowpass', 4500, 0.5);
  const back = gain(ctx, again);
  from.connect(out);
  from.connect(delay).connect(dull).connect(gain(ctx, 0.25 + 0.65 * amount)).connect(out);
  dull.connect(back).connect(delay);
  return out;
}

function room(ctx, from, amount, seconds) {
  const out = gain(ctx, 1);
  const hall = ctx.createConvolver();
  hall.buffer = roomSound(ctx, seconds);
  from.connect(gain(ctx, 1 - 0.5 * amount)).connect(out);
  from.connect(hall).connect(gain(ctx, 2.2 * amount)).connect(out);
  return out;
}

// So klingt ein Händeklatschen im Raum: Rauschen, das ausklingt und dabei dumpfer wird.
export function roomSound(ctx, seconds) {
  const rate = ctx.sampleRate, n = Math.ceil(seconds * rate), first = Math.round(0.012 * rate);
  const buffer = ctx.createBuffer(2, n, rate);
  const noise = seededNoise();
  for (let c = 0; c < 2; c++) {
    const d = buffer.getChannelData(c);
    let y = 0;
    for (let i = first; i < n; i++) {
      const x = i / n;
      y += (noise() - y) * (0.6 - 0.5 * x);
      d[i] = y * Math.exp(-6.9 * x);
    }
  }
  return buffer;
}

const loudestSide = (sides, rate) => Math.max(...sides.map((d) => loudest(d, rate)));

// Stille am Ende weg und auf eine gute Lautstärke bringen. Verzerrtes klingt lauter, deshalb zählt nicht nur der höchste Ausschlag.
// loud: so laut war die hochgeladene Datei, dann bleibt es dabei.
function finish(buffer, loud = 0) {
  const rate = buffer.sampleRate;
  const sides = Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c));
  const peak = Math.max(...sides.map(peakOf));
  let end = buffer.length;
  while (end > 1 && sides.every((d) => Math.abs(d[end - 1]) < peak * 0.003)) end--;
  const level = peak < 1e-4 ? 1 : Math.min((loud ? 1 : 0.9) / peak, (loud || 0.35) / loudestSide(sides, rate));
  const out = new AudioBuffer({ numberOfChannels: sides.length, length: end, sampleRate: rate });
  sides.forEach((d, c) => {
    const o = out.getChannelData(c);
    for (let i = 0; i < end; i++) o[i] = d[i] * level;
    fade(o, rate, 0, 0.005);
  });
  return out;
}
