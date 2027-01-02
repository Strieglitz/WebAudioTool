// Effekt-Ketten über ganzen Bausteinen (b.chain). Im Baustein bleiben alle Schläge und Töne, wie sie sind. Im Hintergrund wird er einmal
// ohne Kette ausgerechnet (bounce.js), läuft durch dieselbe Kette wie im Sound-Labor (lab-fx.js), und das Ergebnis wird abgespielt.
//
// Ein fertiger Klang heißt hier Abdruck. Er liegt am Baustein selbst (b.printed: Tempo der Stelle -> Abdruck), der Player holt ihn dort ab.
// Solange er fehlt, klingen die Schläge ohne Kette, und während neu gerechnet wird, der vorige. Zu jedem gehört ein Schlüssel aus allem,
// was man darin hört. Ändert sich nichts davon, wird auch nichts gerechnet.
//
// Genauso geht es mit Effekten auf Ebenen und dem ganzen Track, die nicht live gehen (layer-fx.js). Diese Abdrücke liegen in song.layered.

import { bounceSong } from './bounce.js';
import { STEPS_PER_BAR, STEPS_PER_BEAT, heardChain, normalize, pace, resolveAll, stepSeconds } from './data.js';
import { DRUM_BY_ID, INSTRUMENTS, sourceOf } from './instruments.js';
import { KITS } from './kits.js';
import { activeLinks, cleanLab } from './lab-fx.js';
import { barClip, hasPrinted, layerLinks, originOf, slotOf } from './layer-fx.js';
import { LIVE_FX, VOLUME } from './live-fx.js';
import { cutOf, speedOf } from './placement.js';
import { chainOf, peeksOf } from './print-chain.js';

const SPARE_SECONDS = 240;  // so viel Klang bleibt gemerkt, der gerade nirgends gebraucht wird (für Strg+Z und Ausprobieren)
const SOURCES = 3;          // so viele Bausteine ohne Kette bleiben gemerkt
const SPARED = LIVE_FX.find((e) => e.key === 'pump').spares;

const spared = (id) => { const src = sourceOf(id); return SPARED.includes(src.kit ? KITS[src.kit].cat : DRUM_BY_ID[src.id]?.cat); };

const hasDrums = (root) => root.hits.some((h) => (h.print ? h.print.b.printed?.get(pace(h.print.speed))?.drums : spared(h.id)));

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
    this.plans = new Map();
    const { bausteine } = song, all = Object.keys(bausteine).filter((id) => bausteine[id].prints.length), look = this.look();
    if (song === this.song && bausteine[look] && !heardChain(bausteine[look]).length) { const job = this._want(song, look, bausteine[look], 1); if (job) return job; }
    const first = this.first(), rank = (id) => (id === first ? 0 : song.clips.some((c) => c.baustein === id) ? 1 : 2);
    for (const id of all.sort((x, y) => rank(x) - rank(y))) {
      const speeds = new Set([1, ...song.clips.filter((c) => c.baustein === id).map((c) => c.speed ?? 1)]);
      for (const speed of speeds) for (const p of bausteine[id].prints) {
        const job = this._want(song, p.id, p.b, p.speed * speed);
        if (job) return job;
      }
    }
    return this._nextLayer(song);
  }

  // Dasselbe für alles, was unter einem Effekt der Ebene oder vom ganzen Track liegt. Klingt es an mehreren Stellen gleich, wird es nur einmal gerechnet.
  _nextLayer(song) {
    const whole = hasPrinted(song.songFx) && song.songFx, old = song.layered, now = song.layered = new Map(), places = [];
    const tracks = new Map(song.tracks.map((t) => [t.id, t]));
    for (const c of song.clips) {
      const t = tracks.get(c.track), b = song.bausteine[c.baustein];
      if (!b || !(whole || hasPrinted(t))) continue;
      const { from } = cutOf(song, c), speed = speedOf(c), origin = originOf(c, from);
      places.push({ song, id: c.baustein, b, speed, slot: slotOf(c, from), layers: [t, song.songFx], place: { from: origin, to: origin + b.steps / speed, at: c.start * STEPS_PER_BEAT } });
    }
    if (whole) places.push(...this._bars(song));
    for (const { slot } of places) if (old?.has(slot)) now.set(slot, old.get(slot)); // bis der neue fertig ist, klingt der vorige
    places.sort((x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : x.speed - y.speed)); // derselbe Baustein hintereinander, dann muss er nur einmal in den Hintergrund
    for (const { song: part, id, b, speed, slot, layers, place } of places) {
      const plan = this._base(part, id, b, speed);
      if (plan.wait) return plan.wait;
      const links = layerLinks(layers, place, hasDrums(plan.root));
      if (!links.length) { now.delete(slot); continue; }
      const job = this._settle({ ...plan, chain: cleanLab({ chain: [...plan.chain, ...links] }).chain, now: now.get(slot), put: (print) => { now.set(slot, print); } });
      if (job) return job;
    }
    return null;
  }

  // Jeder Takt der Sound-Ebene, in dem etwas liegt, als eigener kleiner Baustein.
  _bars(song) {
    const rows = INSTRUMENTS.filter(({ id }) => song.free[id]?.includes(1)).map(({ id }) => [id, song.free[id]]), out = [], made = new Map();
    for (let bar = 0; rows.length && bar < song.songBars; bar++) {
      const from = bar * STEPS_PER_BAR, pattern = Object.fromEntries(rows.map(([id, row]) => [id, [...row.slice(from, from + STEPS_PER_BAR)]]).filter(([, row]) => row.includes(1)));
      if (!Object.keys(pattern).length) continue;
      const id = `~${JSON.stringify(pattern)}`;
      if (!made.has(id)) made.set(id, normalize({ name: '', color: '', steps: STEPS_PER_BAR, instruments: Object.keys(pattern), pattern }));
      const b = made.get(id);
      out.push({ song: { ...song, bausteine: { [id]: b } }, id, b, speed: 1, slot: slotOf(barClip(bar), 0), layers: [song.songFx], place: { from, to: from + STEPS_PER_BAR, at: from } });
    }
    return out;
  }

  // null, wenn alles da ist. Sonst der erste Abdruck, der dafür gerechnet werden muss: Enthaltene Bausteine kommen vor denen, in denen sie stecken.
  _want(song, id, b, speed) {
    const s = pace(speed), memo = `${id}|${s}`;
    if (this.keys.has(memo)) return null;
    const plan = this._base(song, id, b, speed);
    if (plan.wait) return plan.wait;
    const job = { ...plan, now: b.printed.get(s), put: (print) => this._put(b, s, print) }, missing = this._settle(job);
    this.keys.set(memo, job.key);
    return missing;
  }

  // Der Baustein ohne Kette und woran man ihn erkennt (source). wait: Das muss vorher gerechnet werden, weil es darin steckt.
  _base(song, id, b, speed) {
    const memo = `${id}|${pace(speed)}`, known = this.plans.get(memo);
    if (known) return known;
    const plan = this._plan(song, id, b, speed);
    for (const p of plan.root.prints) { const wait = this._want(song, p.id, song.bausteine[p.id], p.speed * speed); if (wait) return { wait }; }
    plan.source = JSON.stringify([plan.heard, plan.root.prints.map((p) => [this.keys.get(`${p.id}|${pace(p.speed * speed)}`), p.s, p.v, p.fx])]);
    this.plans.set(memo, plan);
    return plan;
  }

  // Liegt der passende Abdruck schon da oder ist er noch gemerkt? Sonst kommt der Auftrag zurück. now: der jetzige, put(Abdruck): an seinen Platz legen.
  _settle(job) {
    job.key = `${job.source}#${JSON.stringify(job.chain)}`;
    this.used.add(job.key);
    if (job.now?.key === job.key) return null;
    const known = this.known.get(job.key);
    if (!known) return job;
    this.known.delete(job.key);
    this.known.set(job.key, known);
    job.put(known);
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
    const { b, key, chain, seconds } = job, print = { key, seconds, buffer: null };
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
    job.put(print);
  }

  // Der Baustein ohne Kette. null, wenn nichts darin zu hören ist.
  async _source({ source: key, part, root, chain, seconds }) {
    const drums = hasDrums(root);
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
