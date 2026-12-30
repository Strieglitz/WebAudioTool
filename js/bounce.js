// Den ganzen Song als Klang ausrechnen, schneller als er dauert. So wird daraus eine Audiodatei („Bounce“).
//
// Der Player liefert dieselben Schläge und Töne wie beim Abspielen. Sie werden stückweise ausgerechnet, sonst wären es
// bei langen Songs zu viele Klänge auf einmal. Jedes Stück klingt über sein Ende hinaus aus und wird auf die anderen addiert,
// deshalb sind keine Nähte zu hören. Erst das Ergebnis läuft durch den gemeinsamen Kompressor und die Gesamtlautstärke.

import { Player } from './player.js';
import { singersLoaded } from './singers.js';
import { soloLoaded } from './solo.js';
import { Sound, RING_SEC } from './sounds.js';

const PIECE_SEC = 12;
const BLOCK = 128; // so viele Werte rechnet der Browser am Stück. Chrome klingt je nach Lage darin minimal anders, deshalb fangen Stücke dort an
const SILENT = 1e-4; // leiser zählt am Ende des Songs als Stille

// sound: von ihm kommen Klang-Dateien, Lautstärken und Tempo.
// onProgress(0 bis 1), stopped(): true bricht ab, dann kommt null zurück.
// Sonst { sides: [links, rechts], dry: dasselbe vor dem Kompressor, rate, seconds } oder { silent: true }, wenn gar nichts zu hören ist.
export async function bounceSong(song, sound, { onProgress = () => {}, stopped = () => false } = {}) {
  await singersLoaded;
  await soloLoaded;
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

  const events = songEvents(song, newSound());
  if (!events.length) return { silent: true };
  const waiting = pieces(events), count = waiting.length;
  const total = Math.ceil(Math.max(...waiting.map((p) => p.end)) * rate);
  const mix = new AudioBuffer({ numberOfChannels: 2, length: total, sampleRate: rate });
  let done = 0;
  const work = async () => {
    while (waiting.length && !stopped()) {
      const piece = waiting.shift();
      const first = Math.floor((piece.start * rate) / BLOCK) * BLOCK, start = first / rate;
      const ctx = new OfflineAudioContext(2, Math.min(total - first, Math.ceil((piece.end - start) * rate)), rate);
      const s = newSound();
      s.setupDry(ctx);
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
    playNote(id, p, dur, time, gain, tune, fx, until, fit, skip) { add({ time, until, end: sound.noteEnd(id, dur, time, tune, fx, until, fit, skip), note: { id, p, dur, gain, tune, fx, fit, skip } }); },
  };
  const player = new Player(score, song);
  player.mode = 'song';
  player.firstStep = 0;
  const sec = player.secPerStep;
  for (let step = 0; step < player.lastStep; step++) player._schedule(step, step * sec);
  return events;
}

function playEvent(s, { time, until, beat, hit, note }, start) {
  s.beat = { ...beat, at: beat.at - start };
  if (hit) s.play(hit.id, time - start, hit.gain, hit.tune, hit.fx, until - start, hit.skip, hit.fit, hit.head);
  else s.playNote(note.id, note.p, note.dur, time - start, note.gain, note.tune, note.fx, until - start, note.fit, note.skip);
}

function pieces(events) {
  const all = new Map();
  for (const e of events) {
    const k = Math.floor(e.time / PIECE_SEC);
    if (!all.has(k)) all.set(k, { start: k * PIECE_SEC, end: 0, events: [], next: [] });
    const piece = all.get(k);
    piece.events.push(e);
    piece.end = Math.max(piece.end, e.end);
  }
  for (const [k, piece] of all) {
    const until = Math.min(piece.end, (k + 1) * PIECE_SEC + RING_SEC);
    piece.next = (all.get(k + 1)?.events || []).filter((e) => e.time < until);
  }
  return [...all.values()];
}
