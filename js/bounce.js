// Den ganzen Song als Klang ausrechnen, schneller als er dauert. So wird daraus eine Audiodatei („Bounce“).
//
// Der Player liefert dieselben Schläge und Töne wie beim Abspielen. Sie werden stückweise ausgerechnet, sonst wären es
// bei langen Songs zu viele Klänge auf einmal. Jedes Stück klingt über sein Ende hinaus aus und wird auf die anderen addiert,
// deshalb sind keine Nähte zu hören. Erst das Ergebnis läuft durch den gemeinsamen Kompressor und die Gesamtlautstärke.

import { Player } from './player.js';
import { singersLoaded } from './singers.js';
import { soloLoaded } from './solo.js';
import { pianoLoaded } from './piano.js';
import { Sound, RING_SEC, soundsLoaded } from './sounds.js';

const PIECE_SEC = 12;
const BLOCK = 128; // so viele Werte rechnet der Browser am Stück. Chrome klingt je nach Lage darin minimal anders, deshalb fangen Stücke dort an
const SILENT = 1e-4; // leiser zählt am Ende des Songs als Stille

// sound: von ihm kommen Klang-Dateien, Lautstärken und Tempo.
// onProgress(0 bis 1), stopped(): true bricht ab, dann kommt null zurück.
// Sonst { sides: [links, rechts], dry: dasselbe vor dem Kompressor, rate, seconds } oder { silent: true }, wenn gar nichts zu hören ist.
// span: nur für die Effekt-Ketten der Bausteine (siehe prints.js). Dann kommt { sides, rate } ohne Kompressor zurück, mindestens so viele Sekunden lang,
// und was erst danach anfängt, ist nicht zu hören. only(Sound): davon nur diese Schläge.
export async function bounceSong(song, sound, { onProgress = () => {}, stopped = () => false, span = 0, only = null } = {}) {
  await singersLoaded;
  await soloLoaded;
  await pianoLoaded;
  if (!span) await sound.prints?.ready(song);
  const live = sound.create().sampleRate;
  const rate = live === 48000 ? live : 44100;
  // Ausgerechnete Baukasten-Sounds passen nur zu ihrer Abtastrate.
  const kitBuffers = live === rate ? sound.kitBuffers : new Map();
  const tails = new Map();
  const newSound = () => {
    const s = new Sound();
    s.setVolumes(song.volumes, song.muted);
    s.tempo = song.tempo;
    s.sampleBuffers = sound.sampleBuffers;
    s.kitBuffers = kitBuffers;
    s.tails = tails;
    return s;
  };

  const all = songEvents(song, newSound());
  await soundsLoaded(all.flatMap((e) => (e.note || e.hit ? [(e.note || e.hit).id] : [])));
  if (!span) sound.prints?.sync(); // für einen anderen Stand gerechnet als der offene Song: gleich wieder zurück
  const wanted = (e) => !only || (e.hit ? only(e.hit.id) : e.print?.drums);
  const events = span ? all.filter((e) => e.time < span - 1e-6 && wanted(e)) : all;
  if (!events.length) return { silent: true };
  const waiting = pieces(events, all), count = waiting.length;
  const total = Math.ceil(Math.max(span, ...waiting.map((p) => p.end)) * rate);
  const mix = new AudioBuffer({ numberOfChannels: 2, length: total, sampleRate: rate });
  let done = 0;
  const work = async () => {
    while (waiting.length && !stopped()) {
      const piece = waiting.shift();
      const first = Math.floor((piece.start * rate) / BLOCK) * BLOCK, start = first / rate;
      const ctx = new OfflineAudioContext(2, Math.min(total - first, Math.ceil((piece.end - start) * rate)), rate);
      const s = newSound();
      s.setupDry(ctx);
      if (span) s.out.gain.value = 1; // leiser wird es erst beim Abspielen
      s.out.connect(ctx.destination);
      await Promise.all(piece.events.map(({ note: n }) => n && s.prepareNote(n.id, n.p, n.dur, n.tune, n.fit, n.skip)));
      for (const e of piece.events) playEvent(s, e, start);
      // Was danach kommt, ist in diesem Stück nicht zu hören, schneidet aber wie beim Abspielen lange Kicks und offene Hi-Hats ab.
      s.unheard = true;
      for (const e of piece.next) playEvent(s, e, start);
      const out = await ctx.startRendering();
      for (let c = 0; c < 2; c++) {
        const from = out.getChannelData(c), to = mix.getChannelData(c);
        for (let i = 0; i < from.length; i++) to[first + i] += from[i];
      }
      onProgress((++done / count) * 0.95);
    }
  };
  // Mehrere Stücke gleichzeitig, jedes rechnet auf einem eigenen Kern.
  await Promise.all(Array.from({ length: Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1)) }, work));
  if (stopped()) return null;
  if (span) return { sides: [0, 1].map((c) => mix.getChannelData(c)), rate };

  // Etwas Stille vorweg: Der Kompressor ist am Anfang noch nicht eingeschwungen und macht den ersten Schlag zu leise.
  const lead = Math.ceil((0.5 * rate) / BLOCK) * BLOCK;
  const ctx = new OfflineAudioContext(2, lead + total, rate);
  const src = ctx.createBufferSource();
  src.buffer = mix;
  newSound().connectMaster(ctx, src);
  src.start(lead / rate);
  const out = await ctx.startRendering();
  if (stopped()) return null;
  const sides = [0, 1].map((c) => out.getChannelData(c).subarray(lead));
  let end = total;
  while (end && sides.every((d) => Math.abs(d[end - 1]) < SILENT)) end--;
  if (!end) return { silent: true };
  end = Math.min(total, end + Math.round(0.05 * rate));
  onProgress(1);
  return { sides: sides.map((d) => d.subarray(0, end)), dry: [0, 1].map((c) => mix.getChannelData(c).subarray(0, end)), rate, seconds: end / rate };
}

// Alle Schläge und Töne des Songs in der Reihenfolge, in der sie gespielt werden: { play | playNote: Parameter, time, end, beat }.
function songEvents(song, sound) {
  const events = [];
  const add = (event) => { if (event.end > event.time) events.push({ ...event, beat: score.beat }); };
  const score = {
    play(id, time, gain, tune, fx, until, skip, fit, head) { add({ time, until, end: sound.hitEnd(id, time, tune, fx, until, skip, fit, head), hit: { id, gain, tune, fx, skip, fit, head } }); },
    playPrint(print, time, gain, fx, until, skip) { add({ time, until, end: sound.printEnd(print, time, fx, until, skip), print, gain, fx, skip }); },
    silence() {}, // hier ändert sich mittendrin nichts
    playNote(id, p, dur, time, gain, tune, fx, until, fit, skip) { add({ time, until, end: sound.noteEnd(id, dur, time, tune, fx, until, fit, skip, p), note: { id, p, dur, gain, tune, fx, fit, skip } }); },
  };
  const player = new Player(score, song);
  player.mode = 'song';
  player.firstStep = 0;
  const sec = player.secPerStep;
  for (let step = 0; step < player.lastStep; step++) player._schedule(step, step * sec);
  return events;
}

function playEvent(s, { time, until, beat, hit, note, print, gain, fx, skip }, start) {
  s.beat = { ...beat, at: beat.at - start };
  if (print) s.playPrint(print, time - start, gain, fx, until - start, skip);
  else if (hit) s.play(hit.id, time - start, hit.gain, hit.tune, hit.fx, until - start, hit.skip, hit.fit, hit.head);
  else s.playNote(note.id, note.p, note.dur, time - start, note.gain, note.tune, note.fx, until - start, note.fit, note.skip);
}

// heard: alles, was wirklich zu hören sein soll. events: dazu, was nur anderes abschneidet.
function pieces(heard, events) {
  const all = new Map(), ring = new Set(heard);
  for (const e of heard) {
    const k = Math.floor(e.time / PIECE_SEC);
    if (!all.has(k)) all.set(k, { start: k * PIECE_SEC, end: 0, events: [], next: [] });
    const piece = all.get(k);
    piece.events.push(e);
    piece.end = Math.max(piece.end, e.end);
  }
  for (const [k, piece] of all) {
    const until = Math.min(piece.end, (k + 1) * PIECE_SEC + RING_SEC);
    piece.next = events.filter((e) => e.time < until && (ring.has(e) ? Math.floor(e.time / PIECE_SEC) === k + 1 : e.time >= piece.start && !e.print));
  }
  return [...all.values()];
}
