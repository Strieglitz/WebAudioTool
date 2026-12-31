// Klang vom Sound-Labor: eine Kette von Effekten in beliebiger Reihenfolge, auch derselbe mehrmals.
// Wie bei Aufnahmen bleibt die Klang-Datei das Original. Gespeichert wird nur die Kette (lab), daraus wird der Klang ausgerechnet (renderLab).
//
// lab: { from: Name des Ausgangs-Sounds, chain: [Glied, …] }
// Glied: { id: Effekt, a, b: seine zwei Regler (0 bis 1), off: 1 wenn ausgeschaltet,
//          curve: [[Stelle, Wert], …] Verlauf der Stärke (mal Regler a), curveB: Verlauf vom Regler b (gilt statt b),
//          oder part: [von, bis] nur dieses Stück }
// Stellen zählen von 0 bis SPOTS über die Länge des Klangs, der in den Effekt hineingeht.
//
// Dieselbe Kette liegt auch über ganzen Bausteinen (b.chain, siehe prints.js). Dort steht die Länge fest, sonst käme das Raster
// durcheinander: Was ein Effekt länger macht, wird passend gerafft (fit) oder abgeschnitten, und Stellen zählen über den Baustein.
//
// Welche Effekte haben eine Kurve, welche ein Stück? Was die Länge ändert oder den Klang umstellt (cuts), kann man nicht halb
// dazumischen. Dort wird das Stück herausgeschnitten, bearbeitet und wieder eingesetzt, der Rest rückt nach.
//
// Gespeicherte Sounds stehen mit ihren Werten in Songs: Kennungen nie ändern, und an run nur etwas ändern,
// wenn alle Labor-Sounds danach auch anders klingen sollen.

import { biquad, fadeCurve, foldWave, loudest, peakOf, seededNoise } from './dsp.js';
import { cleanCut, cleanFx, fade, fxCut, fxFades, renderFx, shift, stutter, usesTempo } from './fx.js';
import { curveAt } from './live-fx.js';
import { VOICE_FX, polishValues } from './voice-fx.js';

export const SPOTS = 64;
const MAX_LINKS = 24;
const MAX_SECONDS = 40;     // so lang darf der Klang mit allen Effekten höchstens werden
const FINE = 16;            // so genau sitzen Punkte zwischen zwei Stellen, damit sie auch in langen Bausteinen auf Steps liegen
const MIN_PART = 1 / FINE;  // Stellen, so breit bleibt ein Stück mindestens
const LOUD = 0.4;           // auf diese Lautstärke kommt der Klang zwischen zwei Effekten
const KEEP = 25e6;          // so viele Werte merkt sich die Kette höchstens (rund 100 MB)

const percent = (v) => Math.round(v * 100) + ' %';
const comma = (v, digits) => v.toFixed(digits).replace('.', ',');
const stepsOf = (b) => 1 + Math.round(b * 3);
const beatText = (b) => ['¼ Beat', '½ Beat', '¾ Beat', '1 Beat'][stepsOf(b) - 1];
const semis = (a) => Math.round(a * 24 - 12);
const timesOf = (a) => 1 + Math.round(a * 7);
const eqHz = (b) => 50 * Math.pow(200, b);
const eqDb = (a) => (a - 0.5) * 36;
const paceOf = (b) => Math.pow(2, b * 2 - 1);
const holdSec = (a) => 0.2 + 1.8 * a;
const fastOf = (a) => 1.5 * Math.pow(8, a);
const VOWELS = [['U', 300, 870, 2240], ['O', 570, 840, 2410], ['A', 730, 1090, 2440], ['E', 530, 1840, 2480], ['I', 270, 2290, 3010]];

// Für jede Seite eine eigene Rechnung: make() gibt (Wert, Stelle) -> Wert zurück.
const each = (sides, make) => sides.map((d, c) => { const f = make(c), out = new Float32Array(d.length); for (let i = 0; i < d.length; i++) out[i] = f(d[i], i); return out; });

// Wie biquad('peaking', …), aber die Stelle wandert: hz(Stelle).
function sweptPeak(hz, q, gain, rate) {
  const A = Math.pow(10, gain / 40);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0, b0 = 1, b1 = 0, b2 = 0, a1 = 0, a2 = 0;
  return (x, i) => {
    if (i % 16 === 0) {
      const w = 2 * Math.PI * Math.min(0.45, hz(i) / rate), al = Math.sin(w) / (2 * q), a0 = 1 + al / A;
      b0 = (1 + al * A) / a0; b1 = a1 = (-2 * Math.cos(w)) / a0; b2 = (1 - al * A) / a0; a2 = (1 - al / A) / a0;
    }
    const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1; x1 = x; y2 = y1; y1 = y;
    return y;
  };
}

// Hinten Platz für Hall und Echo.
function longer(sides, seconds, rate, most = MAX_SECONDS) {
  const n = Math.max(sides[0].length, Math.min(most * rate, sides[0].length + Math.ceil(seconds * rate)));
  return sides.map((d) => { const out = new Float32Array(n); out.set(d); return out; });
}

// Zwei Filterstufen hintereinander, deren Grenze sich bewegen darf. hz(Stelle), damp: klein = pfeift. pick: 'low', 'high' oder 'band'.
function moving(sides, rate, hz, damps, pick) {
  return each(sides, () => {
    const state = damps.map(() => [0, 0]);
    let g = 0;
    return (x, i) => {
      if (i % 16 === 0) g = Math.tan(Math.PI * Math.min(0.45, hz(i) / rate));
      for (let k = 0; k < damps.length; k++) {
        const s = state[k], a = 1 / (1 + g * (g + damps[k])), v3 = x - s[1], v1 = a * s[0] + g * a * v3, v2 = s[1] + g * v1;
        s[0] = 2 * v1 - s[0];
        s[1] = 2 * v2 - s[1];
        x = pick === 'low' ? v2 : pick === 'high' ? x - damps[k] * v1 - v2 : v1 * damps[k];
      }
      return x;
    };
  });
}

// Den Klang wie eine Platte abspielen: at(Stelle hinten) ist die Stelle vorne, die gerade unter der Nadel liegt.
// Läuft sie schneller als normal, wird über alles gemittelt, was vorbeikommt. Sonst zischt und pfeift es.
function spin(sides, length, at) {
  return sides.map((d) => {
    const n = d.length, sum = new Float64Array(n + 1), out = new Float32Array(Math.max(1, length));
    for (let i = 0; i < n; i++) sum[i + 1] = sum[i] + d[i];
    const total = (x) => { const p = Math.max(0, Math.min(n, x)), k = Math.min(n - 1, Math.floor(p)); return sum[k] + d[k] * (p - k); };
    for (let i = 0, x = at(0); i < out.length; i++) {
      const next = at(i + 1), way = Math.abs(next - x);
      if (way > 1.01) out[i] = (total(next) - total(x)) / (next - x);
      else if (x >= 0 && x < n) { const k = Math.floor(x); out[i] = d[k] + ((k + 1 < n ? d[k + 1] : 0) - d[k]) * (x - k); }
      x = next;
    }
    return out;
  });
}

// a und b: [Name, Startwert, Anzeige]. run(sides, a, b, { rate, step: Sekunden pro Step, at }) gibt neue Seiten zurück.
// self: rechnet die Kurve selbst ein, at(Stelle) ist ihr Wert. Bei allen anderen wird zwischen vorher und nachher übergeblendet.
// glide: rechnet auch die Kurve vom Regler b selbst ein, turn(Stelle) ist ihr Wert (fehlt ohne Kurve). Bei allen anderen siehe mixB().
// fit: Über einem Baustein wird vom Klang nur so viel genommen, dass das Ergebnis genau passt, 'start' vom Anfang, 'end' vom Ende.
// spares: Über einem Baustein bleiben Kick, Snare und Clap davon verschont.
// tail: klingt nach, das zählt nicht zur Länge vom Klang. beat: hängt vom Tempo ab. isNew: zuletzt dazugekommen, trägt im Regal ein „neu“.
export const LAB_FX = [
  ...VOICE_FX,
  { group: 'Härter', id: 'drive', name: 'Verzerrung', color: '#ff6b85', tip: 'Hart und dreckig', a: ['Stärke', 0.6], b: ['Dumpf / hell', 0.7],
    run(s, a, b, { rate }) {
      const k = Math.pow(30, a) + 0.5;
      return each(s, () => { const hp = biquad('highpass', 30, 0.7, rate), lp = biquad('lowpass', 900 * Math.pow(18, b), 0.7, rate); return (x) => lp(Math.tanh(k * hp(x) * 1.5)); });
    } },
  { group: 'Härter', id: 'crush', name: 'Bitcrush', color: '#d08c60', tip: 'Körnig wie eine alte Konsole', a: ['Stärke', 0.75], b: ['Körnung', 0.6],
    run(s, a, b, { rate }) {
      const q = Math.pow(2, 7 - 6 * a), hold = Math.round((1 + 40 * b * b) * (rate / 44100));
      return each(s, () => { let v = 0; return (x, i) => { if (i % hold === 0) v = Math.round(x * q) / q; return v; }; });
    } },
  { group: 'Härter', id: 'fold', name: 'Falten', color: '#ff4fd8', tip: 'Klappt die Welle um, kreischt', a: ['Stärke', 0.5], b: ['Schief', 0.2],
    run: (s, a, b, { rate }) => each(s, () => { const dc = biquad('highpass', 25, 0.7, rate), lp = biquad('lowpass', 13000, 0.7, rate); return (x) => lp(dc(foldWave(x * (1 + a) + b * 0.8 * Math.abs(x), a))); }) },
  { group: 'Härter', id: 'punch', name: 'Punch', color: '#ffd166', tip: 'Der Anschlag knallt mehr', a: ['Stärke', 0.7], b: ['Länge', 0.3],
    run(s, a, b, { rate }) {
      const speed = (sec) => 1 - Math.exp(-1 / (sec * rate)), up = speed(0.0006), down = speed(0.03), slow = speed(0.012 + 0.12 * b);
      return each(s, () => {
        let fast = 0, mean = 0;
        return (x) => {
          const v = Math.abs(x);
          fast += (v - fast) * (v > fast ? up : down);
          mean += (v - mean) * slow;
          return x * (1 - 0.75 * a + (3.5 * a * Math.max(0, fast - mean * 1.4)) / (fast + 1e-4));
        };
      });
    } },

  { group: 'Klangfarbe', id: 'filter', name: 'Filter', color: '#a4e22e', self: 1, glide: 1, tip: 'Dumpf durch die Wand oder dünn', a: ['Stärke', 0.7], b: ['Dumpf / dünn', 0],
    run(s, a, b, { rate, at, turn }) {
      if (turn) {
        // Von dumpf nach dünn und zurück: beide Filter laufen mit, der gerade nicht gebrauchte steht offen.
        const dir = (i) => (turn(i) * 2 - 1) * a * at(i);
        const low = moving(s, rate, (i) => 18000 * Math.pow(150 / 18000, Math.max(0, -dir(i))), [1.1, 1.4], 'low');
        const out = moving(low, rate, (i) => 20 * Math.pow(120, Math.max(0, dir(i))), [1.1, 1.4], 'high');
        return s.map((d, c) => d.map((x, i) => x + (out[c][i] - x) * Math.min(1, Math.abs(dir(i)) * 10)));
      }
      const dir = b * 2 - 1;
      if (Math.abs(dir * a) < 0.02) return s;
      const out = dir < 0 ? moving(s, rate, (i) => 18000 * Math.pow(150 / 18000, -dir * a * at(i)), [1.1, 1.4], 'low')
        : moving(s, rate, (i) => 20 * Math.pow(120, dir * a * at(i)), [1.1, 1.4], 'high');
      // Auch ganz offen verschiebt ein Filter die Welle ein wenig. Wo die Kurve unten ist, kommt deshalb der Klang selbst.
      return s.map((d, c) => d.map((x, i) => { const v = Math.min(1, at(i) * 10); return x + (out[c][i] - x) * v; }));
    } },
  { group: 'Klangfarbe', id: 'eq', name: 'EQ', color: '#7bdff2', glide: 1, tip: 'Eine Stelle lauter oder leiser',
    a: ['Weg / mehr', 0.85, (v) => { const db = Math.round(eqDb(v)); return `${db > 0 ? '+' : db < 0 ? '−' : ''}${Math.abs(db)} dB`; }], b: ['Tief / hoch', 0.55, (v) => { const hz = eqHz(v); return hz < 1000 ? `${Math.round(hz / 10) * 10} Hz` : `${comma(hz / 1000, 1)} kHz`; }],
    run: (s, a, b, { rate, turn }) => each(s, () => (turn ? sweptPeak((i) => eqHz(turn(i)), 0.9, eqDb(a), rate) : biquad('peaking', eqHz(b), 0.9, rate, eqDb(a)))) },
  { group: 'Klangfarbe', id: 'screech', name: 'Screech', color: '#f9f871', tip: 'Pfeifender Filter, der durchfährt', a: ['Stärke', 0.7], b: ['Runter / hoch', 1],
    run(s, a, b, { rate }) {
      const n = s[0].length, lo = Math.log(250), hi = Math.log(5500), from = hi + (lo - hi) * b, to = lo + (hi - lo) * b;
      const band = moving(s, rate, (i) => Math.exp(from + (to - from) * (i / n)), [0.35 - 0.27 * a], 'band');
      return s.map((d, c) => d.map((x, i) => x * (1 - a) + a * Math.tanh(9 * band[c][i])));
    } },
  { group: 'Klangfarbe', id: 'vowel', name: 'Vokal', color: '#ff9d4a', tip: 'Der Sound sagt U, O, A, E oder I', a: ['Stärke', 0.85], b: ['U – O – A – E – I', 0.5, (v) => VOWELS[Math.round(v * 4)][0]],
    run(s, a, b, { rate }) {
      const at = b * 4, i = Math.min(3, Math.floor(at)), f = at - i;
      const hz = [1, 2, 3].map((k) => VOWELS[i][k] + (VOWELS[i + 1][k] - VOWELS[i][k]) * f);
      return each(s, () => {
        const [f1, f2, f3] = hz.map((h) => biquad('bandpass', h, 7, rate));
        return (x) => { const y = Math.tanh(4 * x); return x * (1 - a) + a * 2.2 * (f1(y) + 0.8 * f2(y) + 0.5 * f3(y)); };
      });
    } },
  { group: 'Klangfarbe', id: 'robot', name: 'Roboter', color: '#b48cff', glide: 1, tip: 'Ringmodulator, metallisch', a: ['Stärke', 0.8], b: ['Schnarren', 0.5],
    run(s, a, b, { rate, turn }) {
      if (turn) return each(s, () => { let p = 0; return (x, i) => { const y = Math.sin(p); p += (2 * Math.PI * 25 * Math.pow(30, turn(i))) / rate; return x * (1 - a) + a * 1.4 * x * y; }; });
      const w = (2 * Math.PI * 25 * Math.pow(30, b)) / rate;
      return each(s, () => (x, i) => x * (1 - a) + a * 1.4 * x * Math.sin(w * i));
    } },

  { group: 'Raum und Breite', id: 'room', name: 'Hall', color: '#4aa8ff', self: 1, tail: 1, tip: 'Vom Keller bis zur Kathedrale', a: ['Stärke', 0.5], b: ['Größe', 0.45],
    run(s, a, b, { rate, at, most }) {
      const seconds = 0.35 * Math.pow(10, b), dry = longer(s, seconds, rate, most), n = dry[0].length;
      const wet = dry.map((d, c) => {
        const out = new Float32Array(n);
        for (const ms of [29.7, 37.1, 41.1, 43.7, 31.3, 47.9]) {
          const len = Math.round((ms / 1000) * rate) + c * 23, line = new Float32Array(len), back = Math.pow(10, (-3 * len) / rate / seconds);
          for (let i = 0, k = 0, dull = 0; i < n; i++) {
            const y = line[k];
            dull += (y - dull) * 0.55;
            line[k] = d[i] * at(i) + dull * back;
            out[i] += y;
            if (++k === len) k = 0;
          }
        }
        for (const len of [225 + c * 11, 556 + c * 11, 341 + c * 7]) {
          const line = new Float32Array(len);
          for (let i = 0, k = 0; i < n; i++) {
            const y = line[k], x = out[i];
            line[k] = x + y * 0.5;
            out[i] = y - x * 0.5;
            if (++k === len) k = 0;
          }
        }
        return out;
      });
      const level = (a * 1.3 * loudSides(dry, rate)) / Math.max(loudSides(wet, rate), 1e-6);
      return dry.map((d, c) => d.map((x, i) => x * (1 - 0.45 * a * at(i)) + wet[c][i] * level));
    } },
  { group: 'Raum und Breite', id: 'echo', name: 'Echo', color: '#7ee0a1', self: 1, tail: 1, beat: 1, tip: 'Wiederholt sich im Beat', a: ['Stärke', 0.5], b: ['Abstand', 0.67, beatText],
    run(s, a, b, { rate, step, at, most }) {
      const back = 0.2 + 0.55 * a, gap = stepsOf(b) * step, len = Math.max(1, Math.round(gap * rate));
      return longer(s, Math.min(4, gap * Math.ceil(Math.log(0.03) / Math.log(back))), rate, most).map((d) => {
        const line = new Float32Array(len), out = new Float32Array(d.length);
        for (let i = 0, k = 0, dull = 0; i < d.length; i++) {
          dull += (line[k] - dull) * 0.5;
          line[k] = d[i] * at(i) + dull * back;
          out[i] = d[i] + dull * (0.3 + 0.6 * a);
          if (++k === len) k = 0;
        }
        return out;
      });
    } },
  { group: 'Raum und Breite', id: 'choir', name: 'Chor', color: '#e6d3a3', tip: 'Aus einem werden viele', a: ['Stärke', 0.7], b: ['Schweben', 0.4],
    run: (s, a, b, { rate }) => s.map((d, c) => {
      const voices = [[0.011, 0.7], [0.017, 0.9], [0.023, 1.1], [0.029, 1.3]].filter((_, k) => k % 2 === c), deep = 0.0005 + 0.003 * b;
      return d.map((x, i) => {
        let y = 0;
        for (const [late, hz] of voices) {
          const p = i - (late + deep * Math.sin((2 * Math.PI * hz * i) / rate)) * rate, k = Math.floor(p);
          if (k >= 0) y += d[k] + (d[k + 1] - d[k]) * (p - k);
        }
        return x * (1 - 0.4 * a) + y * a * 0.75;
      });
    }) },
  { group: 'Raum und Breite', id: 'flanger', name: 'Flanger', color: '#5ad1ff', glide: 1, tip: 'Zieht durch wie ein Düsenjet', a: ['Stärke', 0.7], b: ['Tempo', 0.4],
    run(s, a, b, { rate, turn }) {
      const len = 1024, w = (2 * Math.PI * 0.15 * Math.pow(20, b)) / rate, wide = rate / 44100;
      return each(s, (c) => {
        const line = new Float32Array(len);
        let way = 0;
        return (x, i) => {
          if (turn) way += (2 * Math.PI * 0.15 * Math.pow(20, turn(i))) / rate; else way = w * i;
          const p = i - (20 + 170 * (1 + Math.sin(way + c * 0.6 - 1))) * wide + len * 4, k = Math.floor(p), f = p - k;
          const y = line[k % len] * (1 - f) + line[(k + 1) % len] * f;
          line[i % len] = x + y * 0.75 * a;
          return x + y * a;
        };
      });
    } },

  { group: 'Zeit und Bewegung', id: 'pitch', name: 'Höhe und Tempo', color: '#8ea2ff', cuts: 1, tip: 'Von Monster bis Micky Maus',
    a: ['Höhe', 7 / 24, (v) => { const n = semis(v); return n ? (n > 0 ? '+' : '−') + Math.abs(n) : 'normal'; }], b: ['Tempo', 0.5, (v) => '×' + comma(paceOf(v), 2)],
    run: (s, a, b, { rate }) => shift(s, Math.pow(2, semis(a) / 12), paceOf(b), rate) },
  { group: 'Zeit und Bewegung', id: 'reverse', name: 'Rückwärts', color: '#f15bb5', cuts: 1, fit: 'end', tip: 'Von hinten nach vorne, saugt an', a: ['Stärke', 1], b: ['Original danach', 0],
    run: (s, a, b) => s.map((d) => {
      const n = d.length, out = new Float32Array(b > 0.02 ? n * 2 : n);
      for (let i = 0; i < n; i++) out[i] = d[n - 1 - i] * a + d[i] * (1 - a);
      for (let i = n; i < out.length; i++) out[i] = d[i - n] * b;
      return out;
    }) },
  { group: 'Zeit und Bewegung', id: 'stutter', name: 'Stottern', color: '#ffb347', cuts: 1, beat: 1, tip: 'Der Anfang wiederholt sich', a: ['Wie oft', 0.3, (v) => timesOf(v) + '×'], b: ['Abstand', 0, beatText],
    run: (s, a, b, { rate, step }) => s.map((d) => stutter(d, timesOf(a), Math.round(stepsOf(b) * step * rate), rate)) },
  { group: 'Zeit und Bewegung', id: 'gate', name: 'Zerhacken', color: '#2ec4b6', beat: 1, tip: 'Schneidet im Takt in Stücke', a: ['Stärke', 0.9], b: ['Stücke', 0.5, (v) => ['grob', 'mittel', 'fein'][Math.round(v * 2)]],
    run(s, a, b, { rate, step }) {
      const len = step * rate * [2, 1, 0.5][Math.round(b * 2)], edge = 0.003 * rate;
      return each(s, () => (x, i) => { const p = i % len; return x * (1 - a + a * Math.min(1, p / edge, Math.max(0, (len * 0.55 - p) / edge))); });
    } },
  { group: 'Zeit und Bewegung', id: 'pump', name: 'Pumpen', color: '#e08cff', beat: 1, spares: 1, tip: 'Duckt sich auf jedem Beat weg', a: ['Stärke', 0.9], b: ['Länge', 0.5],
    run(s, a, b, { rate, step }) {
      const len = 4 * step * rate;
      return each(s, () => (x, i) => x * (1 - a + a * Math.min(1, Math.pow((i % len) / len / (0.3 + 0.7 * b), 1.6))));
    } },
  { group: 'Zeit und Bewegung', id: 'freeze', name: 'Einfrieren', color: '#b8f2e6', cuts: 1, tip: 'Bleibt an einer Stelle hängen', a: ['Wie lange', 0.5, (v) => comma(holdSec(v), 1) + ' s'], b: ['Stelle', 0.15],
    run(s, a, b, { rate }) {
      // Kurze Körner von derselben Stelle überlappen sich, jedes ein klein wenig verschoben, sonst brummt es.
      const n = s[0].length, grain = Math.max(2, Math.min(Math.round(0.08 * rate), n)), half = grain >> 1, at = Math.floor(b * (n - grain)), hold = Math.round(holdSec(a) * rate);
      const noise = seededNoise(), moved = Array.from({ length: Math.ceil(hold / half) + 2 }, () => Math.round(noise() * grain * 0.12));
      return s.map((d) => {
        const out = new Float32Array(at + hold);
        for (let g = 0; (g - 1) * half < hold; g++) {
          const start = at + (g - 1) * half, from = Math.max(0, Math.min(n - grain, at + (g ? moved[g] || 0 : 0)));
          for (let i = 0; i < grain; i++) { const k = start + i; if (k >= at && k < out.length) out[k] += d[from + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / grain)); }
        }
        for (let i = at; i < out.length; i++) out[i] *= fadeCurve((out.length - i) / hold);
        out.set(d.subarray(0, at));
        const join = Math.min(hold, Math.round(0.004 * rate));
        for (let i = 0; i < join; i++) out[at + i] = out[at + i] * (i / join) + (d[at + i] || 0) * (1 - i / join);
        return out;
      });
    } },

  { group: 'Platte und Band', id: 'tape', name: 'Tape-Stop', color: '#ff7f50', cuts: 1, fit: 'start', tip: 'Bremst ab wie eine Platte', a: ['Bremsweg', 0.7], b: ['Hart / weich', 0.4],
    run(s, a, b) {
      const n = s[0].length, way = n * a, bend = 0.4 + 1.6 * b, time = way * (bend + 1), length = Math.max(1, Math.ceil(n - way + time));
      return s.map((d) => {
        const out = new Float32Array(length);
        for (let i = 0; i < length; i++) {
          const t = i - (n - way);
          const x = t < 0 ? i : n - way + way * (1 - Math.pow(Math.max(0, 1 - t / time), bend + 1)), k = Math.floor(x), v = d[k] || 0;
          out[i] = v + ((d[k + 1] || 0) - v) * (x - k);
        }
        return out;
      });
    } },
  { group: 'Platte und Band', id: 'spinup', name: 'Anlaufen', color: '#c3e88d', isNew: 1, cuts: 1, fit: 'end', tip: 'Kommt aus dem Stand auf Tempo', a: ['Anlaufweg', 0.5], b: ['Hart / weich', 0.4],
    run(s, a, b) {
      const n = s[0].length, way = n * a, bend = 0.4 + 1.6 * b, time = way * (bend + 1);
      return spin(s, Math.ceil(n - way + time), (t) => (t < time ? way * Math.pow(t / time, bend + 1) : t - time + way));
    } },
  { group: 'Platte und Band', id: 'forward', name: 'Vorspulen', color: '#64dfdf', isNew: 1, cuts: 1, tip: 'Wird immer schneller und höher', a: ['Wie schnell', 0.4, (v) => 'bis ×' + comma(fastOf(v), 1)], b: ['Sofort / allmählich', 0.8],
    run(s, a, b) {
      const n = s[0].length, way = n * (0.05 + 0.95 * b), top = Math.log(fastOf(a)), path = [];
      for (let x = 0; x < n; x += Math.exp(top * Math.min(1, x / way))) path.push(x);
      return spin(s, path.length, (t) => path[t] ?? n);
    } },
  { group: 'Platte und Band', id: 'rewind', name: 'Zurückspulen', color: '#ff9ebb', isNew: 1, cuts: 1, fit: 'start', tip: 'Spielt, dann saust es zurück', a: ['Wie schnell', 0.5, (v) => '×' + comma(fastOf(v), 1)], b: ['Original danach', 0],
    run(s, a, b, { rate }) {
      // Die Hand greift die Platte, reißt sie zurück und bremst sie am Anfang wieder ab.
      const n = s[0].length, top = fastOf(a), path = [];
      for (let x = n; x > 0; x -= top * (0.2 + 0.8 * Math.sin((Math.PI * x) / n))) path.push(x);
      const back = spin(s, path.length, (t) => path[t] ?? 0), edge = Math.min(path.length >> 1, Math.round(0.004 * rate));
      return s.map((d, c) => {
        const out = new Float32Array(n + path.length + (b > 0.02 ? n : 0));
        out.set(d);
        for (let i = 0; i < path.length; i++) out[n + i] = back[c][i] * Math.min(1, i / edge, (path.length - i) / edge);
        for (let i = n + path.length; i < out.length; i++) out[i] = d[i - n - path.length] * b;
        return out;
      });
    } },
  { group: 'Platte und Band', id: 'scratch', name: 'Scratch', color: '#f4a261', isNew: 1, cuts: 1, fit: 'end', beat: 1, tip: 'Platte von Hand vor und zurück', a: ['Wie oft', 0.3, (v) => timesOf(v) + '×'], b: ['Hin und zurück', 0.34, beatText],
    run(s, a, b, { rate, step }) {
      const n = s[0].length, one = Math.max(8, Math.round(stepsOf(b) * step * rate)), times = timesOf(a), head = one * times;
      const wide = (k) => Math.min(n * 0.9, one * 0.8) * [1, 0.7, 0.9, 0.55][k % 4]; // nicht jedes Mal gleich weit, sonst klingt es nach Maschine
      const out = spin(s, head + n, (t) => (t < head ? wide(Math.floor(t / one)) * (0.5 - 0.5 * Math.cos((2 * Math.PI * (t % one)) / one)) : t - head));
      // Steht die Platte still, hört man nichts.
      for (const d of out) for (let i = 0; i < head; i++) d[i] *= Math.min(1, 1.6 * Math.abs(Math.sin((2 * Math.PI * (i % one)) / one)));
      return out;
    } },
  { group: 'Platte und Band', id: 'vinyl', name: 'Knistern', color: '#bfa58a', isNew: 1, tip: 'Staub und Kratzer einer alten Platte', a: ['Stärke', 0.5], b: ['Staub / Kratzer', 0.4],
    run(s, a, b, { rate }) {
      return each(s, (c) => {
        const noise = seededNoise(), hiss = biquad('bandpass', 5000, 0.4, rate), body = biquad('bandpass', 1400 + 1800 * (1 - b), 0.9, rate);
        for (let k = 0; k < c * 999; k++) noise(); // links und rechts knistert es verschieden
        const often = (70 - 45 * b) / rate, fall = Math.exp(-1 / ((0.0004 + 0.0012 * b) * rate));
        let pop = 0;
        return (x) => {
          if ((noise() + 1) / 2 < often) pop = noise() * (0.35 + 1.3 * b * Math.abs(noise()));
          pop *= fall;
          return x + a * (0.06 * hiss(noise()) + 1.6 * body(pop * (1 + noise())));
        };
      });
    } },
];
export const LAB_BY_ID = Object.fromEntries(LAB_FX.map((e) => [e.id, e]));

// Die Glieder, die an sind.
export const activeLinks = (chain) => (chain || []).filter((l) => !l.off);

export const newLink = (id, a = LAB_BY_ID[id].a[1], b = LAB_BY_ID[id].b[1], more = {}) => ({ id, a, b, ...more });
export const knobValue = (link, key) => (LAB_BY_ID[link.id][key][2] || percent)(link[key]);

// Fertige Mischungen zum Anfangen.
export const LAB_PRESETS = [
  { name: 'Rave-Vocal', chain: () => [newLink('clean'), newLink('comp', 0.75, 0.5), newLink('tune', 0.75, 1 / 3), newLink('double', 0.6, 0.8), newLink('echo', 0.35, 0.67), newLink('room', 0.35, 0.5)] },
  { name: 'Roboter-Pop', chain: () => [newLink('clean'), newLink('comp', 0.75, 0.5), newLink('tune', 1, 2 / 3), newLink('double', 0.5, 0.6)] },
  { name: 'Gabber', chain: () => [newLink('drive', 0.75, 0.8), newLink('eq', 0.8, 0.58), newLink('drive', 0.6, 0.75)] },
  { name: 'Screech', chain: () => [newLink('fold', 0.6, 0.3), newLink('screech', 0.8, 1), newLink('drive', 0.5, 0.85), newLink('echo', 0.3, 0.67)] },
  { name: 'Monster', chain: () => [newLink('pitch', 4 / 24, 0.5), newLink('vowel', 0.7, 0.25), newLink('drive', 0.5, 0.6), newLink('room', 0.35, 0.5)] },
  { name: 'Vor dem Drop', chain: () => [newLink('stutter', 0.45, 0), newLink('tape', 0.6, 0.5), newLink('room', 0.4, 0.6)] },
  { name: 'Einsaugen', chain: () => [newLink('room', 0.7, 0.5), newLink('reverse', 1, 0), newLink('flanger', 0.6, 0.3)] },
  { name: 'Plattenspieler', chain: () => [newLink('scratch', 0.43, 0.34), newLink('tape', 0.5, 0.4), newLink('vinyl', 0.5, 0.4)] },
  { name: 'Hinten kaputt', chain: () => [newLink('crush', 0.85, 0.7, { curve: [[0, 0], [24, 0], [SPOTS, 1]] }), newLink('room', 0.5, 0.4, { curve: [[0, 0], [32, 0], [SPOTS, 1]] })] },
];
export function randomChain() {
  const ids = LAB_FX.filter((e) => !e.voice).map((e) => e.id).sort(() => Math.random() - 0.5).slice(0, 2 + Math.floor(Math.random() * 2));
  const round = (v) => Math.round(v * 100) / 100;
  return ids.map((id) => newLink(id, round(0.3 + Math.random() * 0.6), round(Math.random())));
}

// „Stimme aufpolieren“: Rauschen weg und Kompressor ganz vorne, passend zum Klang eingestellt. Stehen sie dort schon, bekommen sie neue Werte.
export function polished(chain, sides) {
  const { clean, comp } = polishValues(sides), rest = [...chain];
  for (const id of ['clean', 'comp']) if (rest[0]?.id === id) rest.shift();
  return [newLink('clean', clean), newLink('comp', comp), ...rest];
}

export const chainText = (chain) => activeLinks(chain).map((l) => LAB_BY_ID[l.id].name).join(' · ');

// Die einfachen Regler eines Bausteins (siehe live-fx.js) als Kette, in der Reihenfolge, in der sie dort wirken. steps: seine Länge, darin zählen die Kurven.
export function chainFromFx(fx, curves, steps) {
  const chain = [];
  for (const id of ['drive', 'crush', 'filter', 'pump', 'gate', 'flanger', 'choir', 'robot', 'echo', 'room']) {
    const points = curves?.[id]?.map(([s, v]) => [(s / steps) * SPOTS, v]), v = fx?.[id] || 0;
    if (!points && !v) continue;
    const most = points ? Math.max(...points.map((p) => Math.abs(p[1]))) : Math.abs(v), more = {};
    if (!most) continue;
    if (points) more.curve = points.map(([x, y]) => [x, Math.abs(y) / most]);
    const both = points || [[0, v]], link = newLink(id, most);
    if (id === 'filter') link.b = both.some((p) => p[1] > 0) ? 1 : 0;
    // Geht der Filter von dumpf bis dünn, dreht sich dafür der Regler in der Mitte durch.
    if (id === 'filter' && link.b && both.some((p) => p[1] < 0)) { delete more.curve; more.curveB = points.map(([x, y]) => [x, (y / most + 1) / 2]); }
    chain.push({ ...link, ...more });
  }
  return chain;
}

// Werte prüfen und Fehlendes ergänzen (auch aus importierten Dateien).
export function cleanLab(lab) {
  const chain = [];
  for (const l of Array.isArray(lab?.chain) ? lab.chain.slice(0, MAX_LINKS) : []) {
    if (!l || !Object.hasOwn(LAB_BY_ID, l.id)) continue;
    const e = LAB_BY_ID[l.id], out = { id: l.id };
    for (const key of ['a', 'b']) out[key] = Number.isFinite(l[key]) ? Math.max(0, Math.min(1, l[key])) : e[key][1];
    if (l.off) out.off = 1;
    if (e.cuts) { const part = cleanPart(l.part); if (part) out.part = part; }
    else for (const key of ['curve', 'curveB']) { const curve = cleanCurve(l[key]); if (curve) out[key] = curve; }
    chain.push(out);
  }
  const cut = cleanCut(lab?.cut);
  return { from: String(lab?.from || '').slice(0, 40), chain, ...(cut && { cut }) };
}

function cleanPart(part) {
  if (!Array.isArray(part) || !part.every(Number.isFinite)) return undefined;
  const from = Math.max(0, Math.min(SPOTS - MIN_PART, part[0])), to = Math.max(from + MIN_PART, Math.min(SPOTS, part[1]));
  return from > 0 || to < SPOTS ? [from, to] : undefined;
}

function cleanCurve(curve) {
  const at = new Map();
  for (const p of Array.isArray(curve) ? curve : []) {
    if (Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1])) at.set(Math.max(0, Math.min(SPOTS, Math.round(p[0] * FINE) / FINE)), Math.round(Math.max(0, Math.min(1, p[1])) * 100) / 100);
  }
  if (!at.size) return undefined;
  const points = [...at].sort((x, y) => x[0] - y[0]);
  if (points[0][0] > 0) points.unshift([0, points[0][1]]);
  if (points.at(-1)[0] < SPOTS) points.push([SPOTS, points.at(-1)[1]]);
  return points;
}

export const labUsesTempo = (lab) => lab.chain.some((l) => !l.off && LAB_BY_ID[l.id].beat);

const loudSides = (sides, rate) => Math.max(...sides.map((d) => loudest(d, rate)));

// ---------- Rechnen ----------
// Ein Klang unterwegs: { sides: [links, rechts], body: Länge ohne das, was Echo und Hall anhängen, in Werten }.

// Über einem Baustein (block) ist die Länge fest: { span: so viele Werte lang, most: höchstens so viele Sekunden mit allem, was nachklingt }.

function applyLink(stage, link, rate, step, block, spare) {
  const n = stage.sides[0].length, { cuts } = LAB_BY_ID[link.id], out = runLink(stage.sides, link, rate, step, block, spare);
  const long = out[0].length, grown = link.part ? stage.body + long - n : (stage.body * long) / n;
  return level({ sides: out, body: cuts ? Math.max(1, Math.min(long, Math.round(grown))) : stage.body }, rate, block?.span);
}

// spare: Kick, Snare und Clap allein, genauso weit bearbeitet. Beim Pumpen bleiben sie stehen.
function runLink(sides, link, rate, step, block, spare) {
  const e = LAB_BY_ID[link.id], n = sides[0].length, span = block ? block.span : n;
  const env = { rate, step, at: () => 1, most: block?.most };
  if (e.cuts) {
    const [from, to] = (link.part || [0, SPOTS]).map((x) => Math.round((x / SPOTS) * span));
    if (block) return inPlace(sides, e, link, from, Math.max(from + 1, to), span, env);
    const piece = e.run(sides.map((d) => d.slice(from, Math.max(from + 1, to))), link.a, link.b, env);
    const out = link.part ? sides.map((d, c) => splice(d, piece[c], from, to, rate)) : piece;
    return out.map((d) => (d.length > MAX_SECONDS * rate ? d.slice(0, MAX_SECONDS * rate) : d));
  }
  const { curve, curveB } = link;
  if (curve) env.at = follow(curve, n, span);
  if (curveB && e.glide) env.turn = follow(curveB, n, span);
  const run = (s) => (curveB && !e.glide ? mixB(e, s, link, env, follow(curveB, n, span)) : e.run(s, link.a, link.b, env));
  let out = run(sides);
  if (e.spares && spare) {
    const ducked = run(spare);
    out = out.map((d, c) => d.map((x, i) => x + (spare[c][i] || 0) - (ducked[c][i] || 0)));
  }
  if (!curve || e.self) return out;
  // Gleich laut übergeblendet, sonst springt die Lautstärke dort, wo der Effekt anfängt.
  const same = loudSides(sides, rate) / Math.max(1e-6, loudSides(out, rate));
  return out.map((d, c) => d.map((x, i) => { const v = env.at(i); return sides[c][i] * (1 - v) + x * same * v; }));
}

// Wert einer Kurve an jeder Stelle. Einmal pro 32 Werte nachsehen reicht, dazwischen eine gerade Linie.
function follow(curve, n, span) {
  const grid = Float32Array.from({ length: Math.ceil(n / 32) + 2 }, (_, k) => curveAt(curve, ((k * 32) / span) * SPOTS));
  return (i) => { const k = i >> 5, f = (i & 31) / 32; return k + 1 < grid.length ? grid[k] + (grid[k + 1] - grid[k]) * f : grid[grid.length - 1]; };
}

// Kurve für den Regler b: den Effekt mit mehreren festen Werten rechnen und an jeder Stelle zwischen den beiden nächsten überblenden.
function mixB(e, sides, link, env, turn) {
  const values = link.curveB.map((p) => p[1]), lo = Math.min(...values), wide = Math.max(...values) - lo;
  if (wide < 0.005) return e.run(sides, link.a, lo, env);
  const last = Math.max(1, Math.min(8, Math.ceil(wide / 0.125 - 1e-6)));
  let out = null, loud = 0;
  for (let k = 0; k <= last; k++) {
    const now = e.run(sides, link.a, lo + (wide * k) / last, env), level = loudSides(now, env.rate);
    loud ||= level;
    const gain = e.self ? 1 : loud / Math.max(1e-6, level); // hell oder dumpf, aber nicht lauter oder leiser
    out ||= now.map((d) => new Float32Array(d.length));
    now.forEach((d, c) => {
      if (d.length > out[c].length) { const more = new Float32Array(d.length); more.set(out[c]); out[c] = more; }
      for (let i = 0; i < d.length; i++) { const v = 1 - Math.abs(((turn(i) - lo) / wide) * last - k); if (v > 0) out[c][i] += d[i] * v * gain; }
    });
  }
  return out;
}

// Ein Stück vom Baustein bearbeiten, ohne dass dahinter etwas verrutscht: Das Ergebnis ist genauso lang wie das Stück.
// Reicht es bis zum Ende, fällt weg, was dahinter noch nachklingen würde.
function inPlace(sides, e, link, from, to, span, env) {
  const want = to - from, piece = (m) => e.run(sides.map((d) => (e.fit === 'end' ? d.slice(to - m, to) : d.slice(from, from + m))), link.a, link.b, env);
  let done = piece(want);
  if (e.fit && done[0].length > want + 1) {
    // Wie viel vom Klang passt hinein? Zwei Längen ausprobieren, dazwischen wächst es gleichmäßig.
    const half = Math.max(1, want >> 1), grow = (done[0].length - piece(half)[0].length) / Math.max(1, want - half);
    done = piece(Math.max(Math.ceil(want * 0.1), Math.min(want, Math.round(want - (done[0].length - want) / Math.max(1e-3, grow)))));
  }
  const over = want - done[0].length, late = e.fit === 'end' && Math.abs(over) < 0.02 * env.rate ? over : 0;
  const join = Math.min(Math.round(0.004 * env.rate), want >> 1);
  return sides.map((d, c) => {
    const out = d.slice(0, to < span ? d.length : span);
    for (let i = 0; i < want; i++) out[from + i] = done[c][i - late] || 0;
    for (let i = 0; i < join; i++) {
      const v = i / join;
      if (from) out[from + i] = out[from + i] * v + d[from + i] * (1 - v);
      if (to < span) out[to - 1 - i] = out[to - 1 - i] * v + d[to - 1 - i] * (1 - v);
    }
    return out;
  });
}

// Bearbeitetes Stück wieder einsetzen, an den Nähten ganz kurz übergeblendet, damit es nicht knackt.
function splice(d, piece, from, to, rate) {
  const out = new Float32Array(from + piece.length + d.length - to);
  out.set(d.subarray(0, from));
  out.set(piece, from);
  out.set(d.subarray(to), from + piece.length);
  const join = Math.min(Math.round(0.004 * rate), piece.length >> 1), end = from + piece.length;
  for (let i = 0; i < join; i++) {
    const v = i / join;
    if (from) out[from + i] = out[from + i] * v + (d[from + i] || 0) * (1 - v);
    if (to < d.length) out[end - 1 - i] = out[end - 1 - i] * v + (d[to - 1 - i] || 0) * (1 - v);
  }
  return out;
}

// Zwischen zwei Effekten immer gleich laut: So greift jeder gleich stark, und lauter wird nicht mit besser verwechselt.
// keep: so viele Werte lang bleibt er mindestens.
function level({ sides, body }, rate, keep = 200) {
  const peak = Math.max(...sides.map(peakOf));
  let end = sides[0].length;
  while (end > keep && sides.every((d) => Math.abs(d[end - 1]) < peak * 0.003)) end--;
  const gain = Math.min(0.95 / peak, LOUD / Math.max(1e-6, loudSides(sides, rate))), fade = Math.min(end, Math.round(0.004 * rate));
  return {
    sides: sides.map((d) => { const out = d.slice(0, end); for (let i = 0; i < end; i++) out[i] = (Number.isFinite(out[i]) ? out[i] : 0) * gain * Math.min(1, (end - i) / fade); return out; }),
    body: Math.min(body, end), gain,
  };
}

// Rechnet Ketten zu einer Klang-Datei und merkt sich die Zwischenstände: Nach einer Änderung kommt nur das dran, was dahinter liegt.
// raw: AudioBuffer oder etwas, das genauso aussieht. block: für einen Baustein (siehe applyLink), dazu spare: Kick, Snare und Clap allein.
export class LabRun {
  constructor(raw, tempo, block) {
    this.raw = raw;
    this.block = block;
    this.rate = raw.sampleRate;
    this.step = 60 / tempo / 4;
    const sides = [0, 1].map((c) => raw.getChannelData(Math.min(c, raw.numberOfChannels - 1)));
    this.loud = loudSides(sides, this.rate);
    this.most = block ? Math.max(1, ...sides.map(peakOf)) : 1; // Bausteine dürfen lauter sein als eine Datei, dahinter kommt noch der Kompressor
    this.start = level({ sides, body: raw.length }, this.rate, block?.span);
    this.known = new Map();
  }

  // Der Klang nach jedem Glied, an erster Stelle der Anfang. Ausgeschaltete geben weiter, was hineinkam. stopped(): true bricht ab (dann null).
  async stages(chain, stopped = () => false) {
    const out = [this.start];
    let key = '';
    for (const link of chain) {
      const before = out.at(-1);
      if (link.off) { out.push(before); continue; }
      key += JSON.stringify([link.id, link.a, link.b, link.curve, link.part, link.curveB]);
      let stage = this.known.get(key);
      if (!stage) {
        await new Promise((r) => setTimeout(r)); // damit das Fenster dabei nicht stehen bleibt
        if (stopped()) return null;
        stage = applyLink(before, link, this.rate, this.step, this.block, LAB_BY_ID[link.id].spares && this._spare(before));
        if (this.block?.spare) Object.assign(stage, { before, link });
      }
      this.known.delete(key);
      this.known.set(key, stage);
      out.push(stage);
    }
    let size = [...this.known.values()].reduce((sum, s) => sum + 2 * s.sides[0].length, 0);
    for (const [k, s] of this.known) {
      if (size <= KEEP) break;
      this.known.delete(k);
      size -= 2 * s.sides[0].length;
    }
    return out;
  }

  // Kick, Snare und Clap allein, so wie sie an dieser Stelle der Kette klingen.
  _spare({ before, link, gain, sides }) {
    const from = this.block?.spare;
    if (!from) return undefined;
    const out = before ? runLink(this._spare(before), link, this.rate, this.step, this.block, LAB_BY_ID[link.id].spares && this._spare(before)) : from;
    return out.map((d) => { const own = new Float32Array(sides[0].length); for (let i = 0; i < Math.min(d.length, own.length); i++) own[i] = (Number.isFinite(d[i]) ? d[i] : 0) * gain; return own; });
  }

  // Kurzer Ausschnitt durch einen Effekt, für die kleinen Bilder.
  peek({ sides, body }, link, seconds) {
    const n = Math.min(sides[0].length, Math.round(seconds * this.rate));
    return applyLink({ sides: sides.map((d) => d.subarray(0, n)), body: Math.min(body, n) }, link, this.rate, this.step, this.block && { ...this.block, span: Math.min(n, this.block.span) });
  }

  // Fertig als AudioBuffer, so laut wie die Klang-Datei. Ohne Effekte ist es genau sie.
  finish(stage) {
    if (stage === this.start) return { buffer: this.raw, body: this.raw.duration };
    const sides = this.mixed(stage), buffer = new AudioBuffer({ numberOfChannels: 2, length: sides[0].length, sampleRate: this.rate });
    sides.forEach((d, c) => buffer.copyToChannel(d, c));
    return { buffer, body: stage.body / this.rate };
  }

  mixed({ sides }) {
    const gain = Math.min(this.most / Math.max(...sides.map(peakOf)), this.loud / Math.max(1e-6, loudSides(sides, this.rate)));
    return sides.map((d) => d.map((x) => x * gain));
  }
}

export async function renderLab(raw, lab, tempo) {
  const run = new LabRun(raw, tempo);
  return cutLab(run.finish((await run.stages(lab.chain)).at(-1)), lab.cut);
}

// Das fertige Ergebnis zuschneiden und faden, nach allen Effekten. done: aus finish(). from: so viele Sekunden fehlen vorne.
export function cutLab(done, cut) {
  if (!cut) return { ...done, from: 0 };
  const { buffer: all, body } = done, rate = all.sampleRate, { from, to } = fxCut(cut, all.duration), fades = fxFades(cut, to - from);
  const first = Math.round(from * rate), length = Math.max(1, Math.round(to * rate) - first);
  const buffer = new AudioBuffer({ numberOfChannels: all.numberOfChannels, length, sampleRate: rate });
  for (let c = 0; c < all.numberOfChannels; c++) {
    const d = all.getChannelData(c).slice(first, first + length);
    fade(d, rate, first ? 0.002 : 0, to < all.duration ? 0.008 : 0); // damit der Schnitt nicht knackt
    fade(d, rate, fades.in, fades.out, fadeCurve);
    buffer.copyToChannel(d, c);
  }
  return { buffer, body: Math.max(0.01, Math.min(body, to) - from), from };
}

// ---------- Aufnahmen und Labor-Sounds gemeinsam ----------
// Eine Klang-Datei hat entweder Effekte einer Aufnahme (fx) oder eine Labor-Kette (lab), beides heißt hier „Einstellungen“.

export const takeOf = (meta) => (meta.lab ? cleanLab(meta.lab) : meta.fx && cleanFx(meta.fx));
export const isLab = (settings) => !!settings?.chain;
export const renderTake = (raw, settings, tempo) => (isLab(settings) ? renderLab : renderFx)(raw, settings, tempo);
export const takeUsesTempo = (settings) => (isLab(settings) ? labUsesTempo : usesTempo)(settings);
