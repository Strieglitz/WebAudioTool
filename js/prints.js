// Effekt-Ketten über ganzen Bausteinen (b.chain). Im Baustein bleiben alle Schläge und Töne, wie sie sind. Im Hintergrund wird er einmal
// ohne Kette ausgerechnet (bounce.js), läuft durch dieselbe Kette wie im Sound-Labor (lab-fx.js), und das Ergebnis wird abgespielt.
//
// Ein fertiger Klang heißt hier Abdruck. Er liegt am Baustein selbst (b.printed: Tempo der Stelle -> Abdruck), der Player holt ihn dort ab.
// Solange er fehlt, klingen die Schläge ohne Kette, und während neu gerechnet wird, der vorige. Zu jedem gehört ein Schlüssel aus allem,
// was man darin hört. Ändert sich nichts davon, wird auch nichts gerechnet.

import { bounceSong } from './bounce.js';
import { STEPS_PER_BAR, STEPS_PER_BEAT, heardChain, pace, resolveAll, stepSeconds } from './data.js';
import { DRUM_BY_ID, sourceOf } from './instruments.js';
import { KITS } from './kits.js';
import { activeLinks } from './lab-fx.js';
import { LIVE_FX, VOLUME } from './live-fx.js';
import { chainOf, peeksOf } from './print-chain.js';

const SPARE_SECONDS = 240;  // so viel Klang bleibt gemerkt, der gerade nirgends gebraucht wird (für Strg+Z und Ausprobieren)
const SOURCES = 3;          // so viele Bausteine ohne Kette bleiben gemerkt
const SPARED = LIVE_FX.find((e) => e.key === 'pump').spares;

const spared = (id) => { const src = sourceOf(id); return SPARED.includes(src.kit ? KITS[src.kit].cat : DRUM_BY_ID[src.id]?.cat); };

const numbers = new WeakMap();
let lastNumber = 0;
const numberOf = (buffer) => { if (!buffer) return 0; if (!numbers.has(buffer)) numbers.set(buffer, ++lastNumber); return numbers.get(buffer); };

export class Prints {
  constructor(sound) {
    this.sound = sound;
    this.known = new Map();     // Schlüssel -> Abdruck, der zuletzt benutzte hinten
    this.sources = new Map();   // dasselbe ohne Kette
    this.jobs = new Map();
    this.lastJob = 0;
    this.song = null;           // der offene Song
    this.first = () => null;    // Kennung vom Baustein, der zuerst drankommt (der gerade offene)
    this.look = () => null;     // Kennung vom Baustein, dessen Regal mit Effekten offen ist. Er wird auch ohne Kette ausgerechnet, für die Bilder und damit Probehören sofort geht
    this.onPrint = () => {};    // (Baustein): ein Abdruck ist fertig oder ausgetauscht
    this.onBusy = () => {};     // fängt an oder hört auf zu rechnen, siehe busy
    this.busy = false;
    this.turn = Promise.resolve();
  }

  // Nach jeder Änderung am offenen Song. Das Promise ist fertig, wenn alles zum neuesten Stand passt.
  sync(song = this.song) {
    this.song = song;
    if (!song) return Promise.resolve();
    return (this.syncing ||= this._run(song, () => { this.syncing = null; }));
  }

  // Alles für diesen Song bereitlegen, auch für einen anderen als den offenen (z. B. nur ein Baustein davon).
  ready(song) { return this._run(song); }

  _run(song, last = () => {}) {
    return (this.turn = this.turn.then(async () => {
      for (;;) {
        const job = this._next(song);
        if (!job) { last(); break; }
        if (!this.busy) { this.busy = true; this.onBusy(); }
        await this._make(job);
      }
      if (this.busy) { this.busy = false; this.onBusy(); }
      this._forget();
    }).catch((err) => { last(); console.error(err); }));
  }

  // ---------- Was fehlt noch? ----------

  _next(song) {
    this.used = new Set();
    this.keys = new Map();
    const { bausteine } = song, all = Object.keys(bausteine).filter((id) => bausteine[id].prints.length), look = this.look();
    if (song === this.song && bausteine[look] && !heardChain(bausteine[look]).length) { const job = this._want(song, look, bausteine[look], 1); if (job) return job; }
    if (!all.length) return null;
    const first = this.first(), rank = (id) => (id === first ? 0 : song.clips.some((c) => c.baustein === id) ? 1 : 2);
    for (const id of all.sort((x, y) => rank(x) - rank(y))) {
      const speeds = new Set([1, ...song.clips.filter((c) => c.baustein === id).map((c) => c.speed ?? 1)]);
      for (const speed of speeds) for (const p of bausteine[id].prints) {
        const job = this._want(song, p.id, p.b, p.speed * speed);
        if (job) return job;
      }
    }
    return null;
  }

  // null, wenn alles da ist. Sonst der erste Abdruck, der dafür gerechnet werden muss: Enthaltene Bausteine kommen vor denen, in denen sie stecken.
  _want(song, id, b, speed) {
    const s = pace(speed), memo = `${id}|${s}`;
    if (this.keys.has(memo)) return null;
    const job = this._plan(song, id, b, speed);
    for (const p of job.root.prints) { const inner = this._want(song, p.id, song.bausteine[p.id], p.speed * speed); if (inner) return inner; }
    job.source = JSON.stringify([job.heard, job.root.prints.map((p) => [this.keys.get(`${p.id}|${pace(p.speed * speed)}`), p.s, p.v, p.fx])]);
    job.key = `${job.source}#${JSON.stringify(job.chain)}`;
    this.keys.set(memo, job.key);
    this.used.add(job.key);
    const now = b.printed.get(s), known = this.known.get(job.key);
    if (now?.key === job.key) return null;
    if (!known) return job;
    this.known.delete(job.key);
    this.known.set(job.key, known);
    this._put(b, s, known);
    return null;
  }

  // Der Baustein allein in einem kleinen Song, zweimal hintereinander: Der zweite ist nicht zu hören, schneidet aber wie im Loop lange Kicks ab.
  // Seine eigene Lautstärke und Volume-Kurve kommen erst beim Abspielen dazu, damit sie sofort gelten.
  _plan(song, id, b, speed) {
    b.printed ||= new Map();
    const bausteine = {};
    const take = (key) => {
      const from = song.bausteine[key];
      if (bausteine[key] || !from) return;
      from.printed ||= new Map();
      bausteine[key] = { ...from };
      for (const c of from.children) take(c.baustein);
    };
    take(id);
    const root = bausteine[id], { [VOLUME.key]: _, ...curves } = b.fxCurves || {}, beats = b.steps / STEPS_PER_BEAT / speed;
    Object.assign(root, { volume: 1, chain: undefined, trial: undefined, fxCurves: Object.keys(curves).length ? curves : undefined });
    const clip = { track: 'e1', baustein: id, start: 0, speed };
    const part = {
      ...song, bausteine, tracks: [{ id: 'e1', name: 'Ebene 1' }], songFx: undefined, sections: [], free: {},
      clips: [clip, { ...clip, start: beats }], songBars: Math.ceil((beats * 2 * STEPS_PER_BEAT) / STEPS_PER_BAR),
    };
    resolveAll(part);
    const { sound } = this, ids = [...new Set([...root.hits.map((h) => h.id), ...root.resolvedNotes.map((n) => n.sound)])];
    const heard = [song.tempo, speed, b.steps, root.hits.filter((h) => !h.print).map((h) => [h.id, h.s, h.v, h.tune, h.fx, h.size]),
      root.resolvedNotes.filter((n) => !n.print).map((n) => [n.sound, n.s, n.p, n.len, n.fit, n.skip, n.ring, n.vol, n.tune, n.fx]),
      ids.map((x) => { const src = sourceOf(x); return [x, song.muted[x] ? 0 : song.volumes[x] ?? 1, src, numberOf(sound.sampleBuffers[src.id])]; })];
    return { b, id, speed, part, root, heard, chain: heardChain(b), seconds: (b.steps * stepSeconds(song)) / speed };
  }

  _put(b, speed, print) {
    b.printed.set(speed, print);
    if (speed === 1 && print.curve && heardChain(b).length) b.curve = print.curve;
    this.onPrint(b);
  }

  // ---------- Rechnen ----------

  async _make(job) {
    const { b, key, speed, chain, seconds } = job, print = { key, seconds, buffer: null };
    try {
      const source = await this._source(job);
      if (source) {
        const { sides, waves } = await this._chain(source, chain), { rate, span } = source;
        print.buffer = new AudioBuffer({ numberOfChannels: 2, length: sides[0].length, sampleRate: rate });
        sides.forEach((d, c) => print.buffer.copyToChannel(d, c));
        Object.assign(print, { waves, source: job.source, drums: source.drums, curve: curveOf(sides, span, b) });
      }
    } catch (err) { console.error('Effekte vom Baustein:', err); } // dann klingt er ohne Kette
    this.known.set(key, print);
    this._put(b, pace(speed), print);
  }

  // Der Baustein ohne Kette. null, wenn nichts darin zu hören ist.
  async _source({ source: key, part, root, chain, seconds }) {
    const drums = root.hits.some((h) => (h.print ? h.print.b.printed?.get(pace(h.print.speed))?.drums : spared(h.id)));
    const spare = drums && chain.some((l) => l.id === 'pump');
    let source = this.sources.get(key);
    if (!source || (spare && !source.spare)) {
      const all = await bounceSong(part, this.sound, { span: seconds });
      if (all.silent) return null;
      const only = spare && await bounceSong(part, this.sound, { span: seconds, only: spared });
      source = { key, sides: all.sides, spare: only && !only.silent ? only.sides : null, rate: all.rate, tempo: part.tempo, span: Math.round(seconds * all.rate), drums };
    }
    this.sources.delete(key);
    this.sources.set(key, source);
    for (const old of this.sources.keys()) { if (this.sources.size <= SOURCES) break; this.sources.delete(old); }
    return source;
  }

  async _chain(source, chain) {
    const id = source.key + (source.spare ? '+' : ''), { key, ...data } = source;
    try {
      const done = await this._ask({ key: id, chain });
      if (done) return done;
      return await this._ask({ key: id, chain, source: data });
    } catch (err) {
      if (this.worker) throw err;
      return (await chainOf(data, chain)).done; // Hintergrund geht in diesem Browser nicht
    }
  }

  // Bilder für das Regal: So klänge jeder Effekt hinter der Kette von diesem Baustein. one({ id, before, after }) kommt für jeden einzeln.
  peeks(id, ids, one) {
    const mine = this.peeking = (this.peeking || 0) + 1, { song } = this;
    this.turn = this.turn.then(async () => {
      const b = song?.bausteine[id], print = b?.printed?.get(1);
      if (mine !== this.peeking || !print?.buffer) return;
      const chain = activeLinks(b.chain), source = await this._source({ ...this._plan(song, id, b, 1), source: print.source, chain });
      if (!source) return;
      await this._chain(source, chain); // damit der Hintergrund ihn kennt
      const key = source.key + (source.spare ? '+' : ''), { key: _, ...data } = source, fresh = (x) => { if (mine === this.peeking) one(x); };
      if (this.worker) this._ask({ key, chain, peek: ids }, fresh).catch(() => {});
      else chainOf(data, chain).then(({ run }) => peeksOf(run, chain, ids, fresh, () => mine !== this.peeking));
    }).catch((err) => console.error(err));
  }

  _ask(message, one) {
    if (this.worker === undefined) this._hire();
    if (!this.worker) return Promise.reject(new Error('kein Hintergrund'));
    const job = ++this.lastJob;
    return new Promise((done, fail) => {
      this.jobs.set(job, { done, fail, one });
      this.worker.postMessage({ job, ...message });
    });
  }

  _hire() {
    const quit = () => { this.worker = null; for (const { fail } of this.jobs.values()) fail(new Error('kein Hintergrund')); this.jobs.clear(); };
    try { this.worker = new Worker(new URL('./print-worker.js', import.meta.url), { type: 'module' }); } catch { quit(); return; }
    this.worker.onerror = (e) => { e.preventDefault?.(); quit(); };
    this.worker.onmessage = ({ data }) => {
      const job = this.jobs.get(data.job);
      if (!job) return;
      if (data.one) { job.one(data.one); return; }
      this.jobs.delete(data.job);
      if (data.error) job.fail(new Error(data.error)); else job.done(data.lost ? null : data.done);
    };
  }

  // Alte Abdrücke wegräumen, damit der Speicher nicht vollläuft.
  _forget() {
    const spare = [...this.known].filter(([key]) => !this.used?.has(key)), size = ([, p]) => p.buffer?.duration || 0;
    let seconds = spare.reduce((sum, x) => sum + size(x), 0);
    for (const x of spare) {
      if (seconds <= SPARE_SECONDS) break;
      this.known.delete(x[0]);
      seconds -= size(x);
    }
  }
}

// Lautstärke-Kurve für die kleinen Bilder (siehe curveOf in data.js), aus dem fertigen Klang.
function curveOf(sides, span, b) {
  const n = b.steps * 4, out = new Array(n).fill(0), most = Math.max(0.01, ...(b.curve || [])), per = span / n;
  for (const d of sides) for (let k = 0; k < n; k++) for (let i = Math.floor(k * per), to = Math.min(d.length, Math.ceil((k + 1) * per)); i < to; i++) out[k] = Math.max(out[k], Math.abs(d[i]));
  const top = Math.max(1e-6, ...out);
  return out.map((v) => Math.pow(v / top, 0.7) * Math.min(1, most));
}
