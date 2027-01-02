// Einen fertigen Song ausmessen: Tempo, Kicks, Bass-Töne, helle Schläge. Reine Rechnung ohne Browser drumherum, läuft in analyze-worker.js.
//
// So findet es die Kicks: Ein Kick fällt schnell von hoch nach tief, ein Bass bleibt auf seiner Höhe. Aus den deutlichsten Stellen
// entsteht ein Abdruck vom Kick dieses Songs, und der wird dann überall gesucht. Alles zusammen ist geschätzt,
// deshalb bekommt jede Stelle dazu, wie sicher sie ist (sure, 0 bis 1).

export const RATE = 22050;    // so wird der Song vorher umgerechnet, mono
export const SURE = 0.5;      // darunter gilt eine Stelle als unsicher
const SIZE = 1024, HOP = 128; // ein Messfenster (46 ms) und der Abstand zum nächsten (6 ms)
const FPS = RATE / HOP;
const PRINT = 20;             // so viele Messungen lang ist der Abdruck vom Kick (116 ms)
const ROOT = 55;              // Grundton der Bässe im Tool, ein A
const STEPS_PER_BEAT = 4, STEPS_PER_BAR = 16;
const TEMPO_MIN = 90, TEMPO_MAX = 220;
const FLOOR = 1e-7;

const clamp = (x, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, x));
const median = (list) => (list.length ? [...list].sort((a, b) => a - b)[list.length >> 1] : 0);
const db = (power) => 10 * Math.log10(power + FLOOR);

// Spektrum eines Stücks: gibt eine Funktion zurück, die ab `at` (Mitte des Fensters) die Stärke jeder Frequenz misst.
function spectrometer(d, size) {
  const re = new Float64Array(size), im = new Float64Array(size), power = new Float64Array(size / 2);
  const cos = new Float64Array(size / 2), sin = new Float64Array(size / 2), win = new Float64Array(size), flip = new Uint32Array(size);
  for (let i = 0; i < size / 2; i++) { cos[i] = Math.cos((2 * Math.PI * i) / size); sin[i] = -Math.sin((2 * Math.PI * i) / size); }
  for (let i = 0, j = 0; i < size; i++) {
    win[i] = (0.5 - 0.5 * Math.cos((2 * Math.PI * (i + 0.5)) / size)) * (4 / size);
    flip[i] = j;
    let bit = size >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
  }
  // width: nur so viele Werte um die Mitte, der Rest ist Stille. Damit misst man kurze Töne genau.
  return (middle, width = size) => {
    const from = Math.round(middle - width / 2), skew = size / width;
    re.fill(0);
    im.fill(0);
    for (let i = 0; i < width; i++) re[flip[i]] = (d[from + i] || 0) * win[Math.floor(i * skew)] * skew;
    for (let len = 2; len <= size; len *= 2) {
      const half = len / 2, step = size / len;
      for (let i = 0; i < size; i += len) {
        for (let k = 0, t = 0; k < half; k++, t += step) {
          const a = i + k, b = a + half, x = re[b] * cos[t] - im[b] * sin[t], y = re[b] * sin[t] + im[b] * cos[t];
          re[b] = re[a] - x; im[b] = im[a] - y;
          re[a] += x; im[a] += y;
        }
      }
    }
    for (let k = 0; k < size / 2; k++) power[k] = re[k] * re[k] + im[k] * im[k];
    return power;
  };
}

// Grenzen der Frequenzbänder in Hz. Unten fein, denn dort unterscheiden sich Kick und Bass.
const EDGES = [30, 52, 74, 96, 118, 140, 183, 226, 290, 375, 500, 700, 1000, 1500, 2200, 3200, 4700, 7000, 11000];
const BANDS = EDGES.length - 1;
const bandAt = (hz) => EDGES.findIndex((e) => e >= hz);
const LOW_TO = bandAt(140), MID_TO = bandAt(375), CLICK = bandAt(1500), BRIGHT = bandAt(4700);

// Lautstärke jedes Bandes über die Zeit, in dB.
function loudnessOf(d, report) {
  const frames = Math.max(0, Math.floor(d.length / HOP)), spec = spectrometer(d, SIZE);
  const out = new Float32Array(frames * BANDS), band = new Int8Array(SIZE / 2).fill(-1);
  for (let k = 1; k < SIZE / 2; k++) { const hz = (k * RATE) / SIZE; band[k] = EDGES.findLastIndex((e) => hz >= e); if (band[k] >= BANDS) band[k] = -1; }
  const sum = new Float64Array(BANDS);
  for (let f = 0; f < frames; f++) {
    const p = spec(f * HOP);
    sum.fill(0);
    for (let k = 1; k < p.length; k++) if (band[k] >= 0) sum[band[k]] += p[k];
    for (let b = 0; b < BANDS; b++) out[f * BANDS + b] = db(sum[b]);
    if (f % 2000 === 0) report(f / frames);
  }
  return { frames, out };
}

// Zusammengezählte Stärke mehrerer Bänder in dB.
function group({ frames, out }, from, to) {
  const g = new Float32Array(frames);
  for (let f = 0; f < frames; f++) {
    let sum = 0;
    for (let b = from; b < to; b++) sum += 10 ** (out[f * BANDS + b] / 10);
    g[f] = db(sum);
  }
  return g;
}

// Stellen, die höher liegen als alles im Abstand `gap` davor und danach.
function peaks(curve, gap, min) {
  const found = [];
  for (let f = 1; f < curve.length - 1; f++) {
    if (curve[f] < min) continue;
    let top = true;
    for (let k = Math.max(0, f - gap); top && k <= Math.min(curve.length - 1, f + gap); k++) top = k === f || curve[k] < curve[f] || (curve[k] === curve[f] && k > f);
    if (top) found.push(f);
  }
  return found;
}

// ---------- Kicks ----------

// Abdruck ab Messung f: Stärke aller Bänder über 116 ms, ohne die Lautstärke insgesamt.
function patch({ frames, out }, f, into = new Float32Array(PRINT * BANDS)) {
  if (f < 0 || f + PRINT > frames) return into.fill(0);
  let mean = 0, size = 0;
  const from = f * BANDS, top = out.subarray(from, from + into.length).reduce((a, b) => Math.max(a, b), -99);
  for (let i = 0; i < into.length; i++) { into[i] = Math.max(top - 45, out[from + i]); mean += into[i]; }
  mean /= into.length;
  for (let i = 0; i < into.length; i++) { into[i] -= mean; size += into[i] * into[i]; }
  size = Math.sqrt(size) || 1;
  for (let i = 0; i < into.length; i++) into[i] /= size;
  return into;
}

// Aus diesen Stellen einen Abdruck machen und überall suchen. Gibt für jede Messung zurück, wie gut er dort passt (bis 1).
function matchPrint(loud, chosen, loudEnough, gap) {
  const print = new Float32Array(PRINT * BANDS), match = new Float32Array(loud.frames), one = new Float32Array(PRINT * BANDS);
  for (let round = 0; round < 3; round++) {
    const all = chosen.map((f) => patch(loud, f));
    let size = 0;
    for (let i = 0; i < print.length; i++) { print[i] = median(all.map((p) => p[i])); size += print[i] * print[i]; }
    size = Math.sqrt(size) || 1;
    for (let i = 0; i < print.length; i++) print[i] /= size;
    for (let f = 0; f < loud.frames; f++) {
      match[f] = 0;
      if (f + PRINT > loud.frames || !loudEnough(f)) continue;
      patch(loud, f, one);
      for (let i = 0; i < print.length; i++) match[f] += one[i] * print[i];
    }
    const found = peaks(match, gap, 0.3).sort((a, b) => match[b] - match[a]);
    chosen = found.filter((f) => match[f] > 0.75).slice(0, 200);
    if (chosen.length < 4) chosen = found.slice(0, 8);
  }
  return match;
}

function findKicks(loud) {
  const { frames } = loud, low = group(loud, 0, LOW_TO), sub = group(loud, 0, 3), mid = group(loud, LOW_TO, MID_TO), click = group(loud, CLICK, BANDS);
  const drop = new Float32Array(frames), ms = (x) => Math.round((x / 1000) * FPS);
  const loudest = low.reduce((a, b) => Math.max(a, b), -99);
  for (let f = ms(30); f < frames - PRINT; f++) {
    if (Math.max(low[f + ms(60)], low[f + ms(20)]) < loudest - 20) continue;
    // Wie weit fällt der Klang von hoch nach tief, und wie deutlich setzt er ein?
    const fall = (mid[f + ms(12)] - mid[f + ms(90)]) + (sub[f + ms(90)] - sub[f + ms(12)]);
    const starts = clamp(mid[f + ms(12)] - mid[f - ms(23)], 0, 25) + clamp(click[f + ms(6)] - click[f - ms(23)], 0, 25);
    drop[f] = Math.max(0, fall) * starts;
  }
  const seeds = peaks(drop, ms(60), 1).sort((a, b) => drop[b] - drop[a]);
  if (seeds.length < 4) return [];
  const match = new Float32Array(frames);
  // Manche Songs haben zwei oder drei verschiedene Kicks. Was deutlich fällt und zu keinem Abdruck passt, bekommt einen eigenen.
  const strong = drop[seeds[Math.min(seeds.length - 1, 40)]] * 0.35;
  let left = seeds;
  for (let n = 0; n < 3 && left.length >= (n ? 12 : 4); n++) {
    const one = matchPrint(loud, left.slice(0, Math.max(4, Math.min(120, Math.round(left.length * 0.3)))), (f) => Math.max(low[f + ms(60)] || -99, low[f + ms(20)] || -99) >= loudest - 24, ms(55));
    for (let f = 0; f < frames; f++) match[f] = Math.max(match[f], one[f]);
    left = left.filter((f) => drop[f] > strong && match.subarray(Math.max(0, f - ms(30)), f + ms(30)).every((m) => m < 0.6));
  }
  return peaks(match, ms(55), 0.35).map((f) => {
    // So viel leiser sind die Mitten kurz danach, in dB. Bei einem Bass ist es fast nichts, auch wenn sein Anschlag ähnlich klingt.
    const fall = mid[f + ms(12)] - mid[f + ms(70)];
    // In vollen Stellen passt der Abdruck schlechter. Kommt der Tiefbass erst kurz nach dem Anschlag, während die Mitten
    // schon leiser werden, spricht das trotzdem für einen Kick.
    const late = clamp((sub[f + ms(90)] - sub[f + ms(12)] - 3) / 9) * clamp((mid[f + ms(12)] - mid[f + ms(90)] - 1) / 3);
    return { f, match: Math.min(1, match[f] + 0.15 * late - 0.2 * clamp((6 - fall) / 5)) };
  });
}

// Der Abdruck beginnt nicht genau auf dem Anschlag. Gibt zurück, wie viele Sekunden der Anschlag danach kommt.
function strikeAfter(d, kicks) {
  const block = Math.round(RATE * 0.002), span = 20; // 40 ms davor und danach
  const env = new Float64Array(span * 2);
  for (const { f } of kicks) {
    for (let k = 0; k < env.length; k++) {
      for (let i = 0, at = f * HOP + (k - span) * block; i < block; i++) env[k] += Math.abs((d[at + i] || 0) - (d[at + i - 1] || 0));
    }
  }
  const floor = Math.min(...env), top = Math.max(...env);
  return ((env.findIndex((v) => v > floor + (top - floor) * 0.3) - span) * block) / RATE;
}

// ---------- Tempo ----------

// Wie gut liegen alle Zeiten auf einem Raster mit diesem Abstand? 1 = genau. at: wo das Raster anfängt.
function onGrid(times, period) {
  let x = 0, y = 0;
  for (const t of times) { const a = (2 * Math.PI * t) / period; x += Math.cos(a); y += Math.sin(a); }
  const at = ((Math.atan2(y, x) / (2 * Math.PI)) * period + period) % period;
  return { fit: Math.hypot(x, y) / (times.length || 1), at };
}

// Abstände zwischen nahen Schlägen: Liegen sie alle auf ganzen Beats? Rechnet nur mit Nachbarn, deshalb stören Pausen und Tempowechsel kaum.
function beatScore(times, period, reach = 8) {
  let sum = 0, n = 0;
  for (let i = 0; i < times.length; i++) {
    for (let j = i + 1; j < times.length && times[j] - times[i] < period * reach; j++) { sum += Math.cos((2 * Math.PI * (times[j] - times[i])) / period); n++; }
  }
  return n ? sum / n : 0;
}

// Genaues Tempo rund um `bpm`: erst mit Nachbarn, dann über den ganzen Song. Zählt auf Steps, denn nicht jeder Kick liegt auf einem Beat.
function refineTempo(times, bpm) {
  const step = (x) => 60 / x / STEPS_PER_BEAT;
  const search = (from, to, by, score) => { let best = bpm, top = -2; for (let x = from; x <= to; x += by) { const s = score(x); if (s > top) { top = s; best = x; } } return best; };
  const near = search(bpm * 0.99, bpm * 1.01, bpm / 4000, (x) => beatScore(times, step(x), 64));
  const best = search(near * 0.999, near * 1.001, near / 80000, (x) => onGrid(times, step(x)).fit);
  const even = Math.round(best * 2) / 2; // fast alle Tracks haben ein glattes Tempo
  return Math.abs(best - even) < 0.06 && onGrid(times, step(even)).fit > onGrid(times, step(best)).fit - 0.05 ? even : Math.round(best * 100) / 100;
}

function findTempo(times) {
  const all = [];
  for (let x = TEMPO_MIN; x <= TEMPO_MAX; x += 0.25) all.push({ bpm: x, score: beatScore(times, 60 / x) });
  const top = Math.max(...all.map((a) => a.score));
  // Liegt alles auf einem Raster, dann auch auf dem doppelt so schnellen. Gemeint ist das langsamste, das noch passt.
  const good = all.filter((a, i) => a.score > top * 0.8 && a.score >= (all[i - 1]?.score ?? -2) && a.score >= (all[i + 1]?.score ?? -2));
  return good[0]?.bpm ?? 150;
}

// ---------- Die „1“ ----------

// Auf welchem der vier Beats fängt der Takt an? Hinweise: Neue Teile, neue Bass-Töne und der Beat nach einem Kick-Wirbel liegen fast immer auf der 1.
function findOne({ loud, beats, beatFrame, kickAt, bass }) {
  const votes = [0, 0, 0, 0], vote = (list, weight) => {
    const total = list.reduce((a, [, w]) => a + w, 0);
    if (list.length >= 2) for (const [beat, w] of list) votes[((beat % 4) + 4) % 4] += (w / total) * weight;
  };
  const sums = Array.from({ length: beats + 1 }, () => new Float64Array(BANDS));
  for (let n = 0; n < beats; n++) {
    const from = Math.max(0, beatFrame(n)), to = Math.min(loud.frames, Math.max(from + 1, beatFrame(n + 1)));
    for (let b = 0; b < BANDS; b++) { let s = 0; for (let f = from; f < to; f++) s += Math.max(-60, loud.out[f * BANDS + b]); sums[n + 1][b] = sums[n][b] + s / Math.max(1, to - from); }
  }
  const SPAN = 8, change = new Float32Array(beats);
  for (let n = SPAN; n <= beats - SPAN; n++) for (let b = 0; b < BANDS; b++) change[n] += Math.abs(sums[n + SPAN][b] - 2 * sums[n][b] + sums[n - SPAN][b]) / SPAN / BANDS;
  vote(peaks(change, 6, 1).sort((a, b) => change[b] - change[a]).slice(0, 24).map((n) => [n, change[n]]), 3);
  const plain = [...Array(beats).keys()].filter((n) => kickAt(n * 4));
  vote(plain.filter((n) => n >= 4 && ![1, 2, 3, 4].some((k) => kickAt((n - k) * 4))).map((n) => [n, 1]), 1);
  const roll = (n) => [1, 2, 3].some((k) => kickAt(n * 4 + k));
  vote(plain.filter((n) => n && roll(n - 1) && !roll(n)).map((n) => [n, 1]), 2);
  const moves = [];
  for (let i = 1; i < bass.length; i++) if (bass[i].p !== bass[i - 1].p && bass[i].s - bass[i - 1].s < 8) moves.push([Math.floor(bass[i].s / 4), 1]);
  vote(moves, 2);
  const sum = votes.reduce((a, b) => a + b, 0), one = votes.indexOf(Math.max(...votes)), second = Math.max(...votes.filter((_, i) => i !== one));
  return { one, sure: sum ? clamp(((votes[one] - second) / sum) * 2) : 0 };
}

// ---------- Bass ----------

const LONG = 8192, P_MIN = -12, P_MAX = 24, OVERTONES = [12, 19, 24];

// Wie deutlich klingt ein Ton mit dieser Grundfrequenz? Er hat Obertöne bei 2-, 3-, 4-mal so viel Hz und dazwischen wenig.
function toneScore(power, hz) {
  const amp = (f) => { const k = (f * LONG) / RATE, i = Math.floor(k); return Math.sqrt(power[i] * (1 - k + i) + power[i + 1] * (k - i)); };
  let on = 0, off = 0, all = 0;
  for (let h = 1; h <= 10 && h * hz < 1500; h++) {
    const w = h * hz < 75 ? 0.25 : 1 / Math.sqrt(h); // ganz unten klingt meist noch der Kick nach
    on += w * amp(h * hz);
    off += (w * (amp((h - 0.5) * hz) + amp((h + 0.5) * hz))) / 2;
    all += w;
  }
  return { force: (on - off) / all, clear: on + off ? (on - off) / (on + off) : 0 };
}

function toneAt(power, tune) {
  let best = { force: 0, clear: 0, p: 0 }, all = [];
  for (let p = P_MIN; p <= P_MAX; p++) { const t = { ...toneScore(power, ROOT * 2 ** ((p + tune) / 12)), p }; all.push(t); if (t.force > best.force) best = t; }
  // Passt ein ganz anderer Ton fast genauso gut, spielen dort mehrere zusammen.
  const other = Math.max(0, ...all.filter((t) => Math.abs(t.p - best.p) > 1 && !OVERTONES.includes(Math.abs(t.p - best.p))).map((t) => t.force));
  return { ...best, alone: best.force ? clamp((1 - other / best.force) * 3) : 0 };
}

// Töne zwischen den Kicks: [{ s, len, p, sure }]. Auf einem Kick ist der Bass nicht zu erkennen, dort steht nichts.
function findBass(d, steps, timeOf, kickAt, report) {
  const spec = spectrometer(d, LONG), step = timeOf(1) - timeOf(0), width = Math.min(LONG, Math.round(step * 0.95 * RATE));
  const look = (s) => spec((timeOf(s) + step * 0.55) * RATE, width);
  const free = [];
  for (let s = 0; s < steps; s++) if (!kickAt(s)) free.push(s);
  // Manche Songs sind ein Stück höher oder tiefer gestimmt als der Grundton im Tool.
  const some = free.filter((_, i) => i % Math.ceil(free.length / 240) === 0).map((s) => Float64Array.from(look(s)));
  let tune = 0, top = -1;
  for (let t = -0.5; t < 0.5; t += 0.1) { const sum = some.reduce((a, p) => a + toneAt(p, t).force, 0); if (sum > top) { top = sum; tune = Math.round(t * 10) / 10; } }
  const tones = new Array(steps).fill(null);
  free.forEach((s, i) => { tones[s] = toneAt(look(s), tune); if (i % 200 === 0) report(i / free.length); });
  const forces = free.map((s) => tones[s].force).sort((a, b) => a - b), full = forces[Math.floor(forces.length * 0.9)] || 0;
  const heard = (t) => t && t.force > full * 0.25 && t.force > 1e-4 && t.clear > 0.45;
  const at = (s) => (heard(tones[s]) ? tones[s] : null);
  const notes = [];
  for (let s = 0; s < steps; s++) {
    const t = at(s), next = at(s + 1), last = notes.at(-1);
    // Leise direkt hinter einem Kick und danach derselbe Ton deutlich: Da klingt nur noch etwas nach, der Ton kommt erst.
    if (t && next && kickAt(s - 1) && t.force < next.force * 0.65) continue;
    if (t) {
      // Ein ausklingender Ton springt beim Messen gern auf einen seiner Obertöne. Das ist kein neuer Ton.
      const fades = last && OVERTONES.includes(t.p - last.p) && t.force < last.parts[0].force * 0.8;
      if (last && last.s + last.len === s && (last.p === t.p || fades)) { last.len++; last.parts.push(t); } else notes.push({ s, len: 1, p: t.p, parts: [t] });
    }
  }
  // Ein undeutlicher Step direkt vor einem deutlichen Ton gehört meist schon dazu: dort schwingt der Kick noch mit.
  for (const n of notes) {
    const before = tones[n.s - 1];
    if (before && !at(n.s - 1) && !kickAt(n.s - 1) && kickAt(n.s - 3) && before.force > full * 0.15 && toneScore(look(n.s - 1), ROOT * 2 ** ((n.p + tune) / 12)).clear > 0.1) { n.s--; n.len++; }
  }
  // Wiederholt sich der Ton ein paar Takte weiter, stimmt er eher.
  const pitch = new Map(notes.flatMap((n) => Array.from({ length: n.len }, (_, k) => [n.s + k, n.p])));
  for (const n of notes) {
    const again = [2, 4, 8].some((bars) => [-1, 1].some((way) => pitch.get(n.s + n.len - 1 + way * bars * STEPS_PER_BAR) === n.p));
    const clear = Math.max(...n.parts.map((t) => t.clear)), force = Math.max(...n.parts.map((t) => t.force)) / full;
    n.sure = clamp((clear - 0.4) / 0.35) * clamp(force * 1.4) * (again ? 1 : 0.6) * Math.max(...n.parts.map((t) => t.alone));
    n.sure = Math.round((again && !(n.len === 1 && kickAt(n.s - 1)) ? Math.max(0.3, n.sure) : n.sure) * 100) / 100; // wiederholt er sich, lohnt sich wenigstens ein Fragezeichen
    // Ein einzelner kurzer Ton direkt hinter einem Kick kann auch dessen Ausklang sein.
    if (n.len === 1 && kickAt(n.s - 1)) n.sure = Math.min(n.sure, SURE - 0.05);
    delete n.parts;
  }
  return { notes: notes.filter((n) => n.sure > 0.15), tune };
}

// ---------- Helle Schläge ----------

// Hi-Hat, Clap, Snare: alles, was oben kurz aufblitzt. Auf einem Kick zählt es nicht mit, denn dessen Klick klingt genauso.
function findBright(loud, steps, frameOf, kickAt) {
  const high = group(loud, BRIGHT, BANDS), found = [];
  const loudest = [...high].sort((a, b) => a - b)[Math.floor(high.length * 0.98)] ?? -99;
  for (let s = 0; s < steps; s++) {
    if (kickAt(s)) continue;
    const from = frameOf(s), third = Math.max(2, Math.round((frameOf(s + 1) - from) / 3));
    let top = -99, before = 99;
    for (let f = Math.max(0, from - 2); f < from + third * 2 && f < high.length; f++) top = Math.max(top, high[f]);
    for (let f = Math.max(0, from - third - 2); f < from - 1 && f < high.length; f++) before = Math.min(before, high[f]);
    if (top - before > 5 && top > loudest - 24) found.push({ s, v: Math.round(clamp(1 + (top - loudest) / 24, 0.15) * 100) / 100 });
  }
  return found;
}

// ---------- Alles zusammen ----------

// Nach so vielen Takten fängt das Kick-Muster von vorne an. sure: so gut passt es. null, wenn sich nichts wiederholt.
export function loopOf(kicks, bars) {
  const set = new Set(kicks.filter((k) => k.sure >= SURE).map((k) => k.s)), filled = Array.from({ length: bars }, (_, b) => [...Array(STEPS_PER_BAR).keys()].filter((s) => set.has(b * STEPS_PER_BAR + s)));
  const tries = [1, 2, 4, 8, 16].map((len) => {
    let same = 0, all = 0;
    for (let b = 0; b + len < bars; b++) {
      const x = filled[b], y = filled[b + len];
      if (x.length < 2 || y.length < 2) continue;
      const both = x.filter((s) => y.includes(s)).length;
      same += both;
      all += x.length + y.length - both;
    }
    return { bars: len, sure: all >= 16 ? same / all : 0 };
  });
  const top = Math.max(...tries.map((t) => t.sure));
  return top > 0.7 ? tries.find((t) => t.sure > top - 0.012) : null;
}

// Erster Durchgang: was unabhängig vom Tempo ist. d: der Song, mono mit RATE. report(0 bis 1) für die Anzeige.
export function listen(d, report = () => {}) {
  const loud = loudnessOf(d, (x) => report(x * 0.5)), found = findKicks(loud), strong = found.filter((k) => k.match > 0.55);
  const late = strong.length ? strikeAfter(d, strong.slice(0, 200)) : 0;
  // Ohne Kicks zählt jeder deutliche Anschlag.
  const rise = strong.length >= 12 ? [] : risesOf(loud);
  return { d, loud, kicks: found.map((k) => ({ t: k.f / FPS + late, match: k.match })), rise };
}

function risesOf(loud) {
  const rise = new Float32Array(loud.frames);
  for (let f = 4; f < loud.frames; f++) for (let b = 0; b < BANDS; b++) rise[f] += clamp(loud.out[f * BANDS + b] - Math.max(-60, loud.out[(f - 4) * BANDS + b]), 0, 20) / BANDS;
  return peaks(rise, Math.round(FPS * 0.06), 3).sort((a, b) => rise[b] - rise[a]).slice(0, 800).sort((a, b) => a - b).map((f) => f / FPS);
}

// Zweiter Durchgang: alles auf ein Raster legen. fix: { bpm, one } von Hand. one: bei dieser Sekunde fängt ein Takt an.
export function onRaster({ d, loud, kicks: found, rise }, { bpm: wanted = 0, one = null } = {}, report = () => {}) {
  const strong = found.filter((k) => k.match > 0.55).map((k) => k.t), times = strong.length >= 12 ? strong : rise;
  const bpm = refineTempo(times, wanted || findTempo(times)), beat = 60 / bpm, step = beat / STEPS_PER_BEAT;
  const length = d.length / RATE;
  // Der Beat liegt dort, wo die meisten und deutlichsten Kicks sind.
  const fine = onGrid(times, step), weights = [0, 0, 0, 0], strength = new Map(found.map((k) => [k.t, k.match]));
  for (const t of times) { const s = Math.round((t - fine.at) / step); weights[((s % 4) + 4) % 4] += (strength.get(t) ?? 1) ** 2; }
  const ahead = one === null ? weights.indexOf(Math.max(...weights)) : Math.round((one - fine.at) / step);
  const at = fine.at + (((ahead % 4) + 4) % 4) * step;

  // Erst ab dem ersten Beat zählen, dann die 1 suchen und alles darauf verschieben.
  const lay = (start) => {
    const steps = Math.max(0, Math.floor((length - start) / step)), by = new Map();
    for (const { t, match } of found) {
      const s = Math.round((t - start) / step), off = Math.abs(t - start - s * step);
      const sure = Math.round(clamp((match - 0.4) / 0.3) * (off < 0.018 ? 1 : 0.4) * 100) / 100;
      if (s >= 0 && s < steps && sure > 0.3 && !(by.get(s)?.sure >= sure)) by.set(s, { s, sure });
    }
    return { start, steps, kicks: [...by.values()].sort((a, b) => a.s - b.s), kickAt: (s) => by.get(s)?.sure >= SURE };
  };
  let grid = lay(at);
  const timeOf = (s) => grid.start + s * step, frameOf = (s) => Math.round(timeOf(s) * FPS);
  const bass = findBass(d, grid.steps, timeOf, grid.kickAt, (x) => report(0.5 + x * 0.45));
  const found1 = findOne({ loud, beats: Math.floor(grid.steps / 4), beatFrame: (n) => frameOf(n * 4), kickAt: grid.kickAt, bass: bass.notes });
  const move = one === null ? found1.one : ((Math.round((one - at) / beat) % 4) + 4) % 4; // so viele Beats später ist die erste 1
  // Was vor der ersten 1 liegt, gehört zu einem angefangenen Takt davor. So geht nichts verloren.
  const lead = move ? 4 - move : 0;
  grid = lay(at - lead * beat);
  // Klingt dort deutlich ein Bass, war der vermutete Kick nur dessen Anschlag.
  const clear = new Set(bass.notes.filter((n) => n.sure >= SURE).flatMap((n) => Array.from({ length: n.len }, (_, k) => n.s + k + lead * 4)));
  grid.kicks = grid.kicks.filter((k) => k.sure >= SURE || !clear.has(k.s));
  const notes = bass.notes.map((n) => ({ ...n, s: n.s + lead * 4 })), bars = Math.ceil(grid.steps / STEPS_PER_BAR);
  const loop = loopOf(grid.kicks, bars);
  const firm = grid.kicks.filter((k) => k.sure >= SURE);
  // Die erste Stelle mit dem ganzen Muster: vier Takte hintereinander, in denen der Kick läuft.
  const busy = new Uint8Array(bars + 4);
  for (const k of firm) busy[Math.floor(k.s / STEPS_PER_BAR)]++;
  let first = 0;
  while (first < bars && ![0, 1, 2, 3].every((i) => busy[first + i] >= 3)) first++;
  // Hat der Song kaum Kicks gezeigt oder laufen sie aus dem Raster, stimmt das Tempo vielleicht nicht.
  const tight = fine.fit;
  const tempoSure = times.length < 12 ? 0 : clamp((tight - 0.3) / 0.5) * (strong.length >= 12 ? 1 : 0.5);
  report(1);
  return {
    bpm, tempoSure, steady: tight > 0.5, start: grid.start, step, steps: grid.steps, bars, length,
    oneSure: found1.sure, kicks: grid.kicks, bass: notes, tune: bass.tune,
    bright: findBright(loud, grid.steps, frameOf, grid.kickAt), loop, first: first < bars ? first : 0, map: mapOf(loud),
  };
}

// Der ganze Song als Bild: Tiefen, Mitten und Höhen in 600 Stücken, 0 bis 1.
function mapOf(loud) {
  const N = 600, parts = [[0, LOW_TO], [LOW_TO, CLICK], [CLICK, BANDS]].map(([a, b]) => group(loud, a, b));
  return parts.map((g) => {
    const out = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const from = Math.floor((i * g.length) / N), to = Math.max(from + 1, Math.floor(((i + 1) * g.length) / N));
      for (let f = from; f < to; f++) out[i] += 10 ** ((g[f] ?? -99) / 20) / (to - from);
    }
    const top = Math.max(...out) || 1;
    return out.map((v) => v / top);
  });
}
