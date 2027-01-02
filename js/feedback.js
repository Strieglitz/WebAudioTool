// Feedback-Export: ein Song, ein Baustein oder ein einzelner Sound als Text, den man Claude in den Chat schickt.
// Claude sieht darin genau, was eingestellt ist, statt es von einem Screenshot abzulesen. Erst zum Lesen, dann Messwerte vom Klang,
// am Ende die genauen Daten als JSON. Der Block eines Songs oder Bausteins lässt sich im Tool wieder importieren (siehe parseSongFile).
//
// Kommt im Tool etwas dazu, das man hört, gehört es hier in den Text. In den Daten steht es von selbst.

import { singersLoaded } from './singers.js';
import { soloLoaded } from './solo.js';
import { pianoLoaded } from './piano.js';
import { planOf } from './scaffold.js';
import { bounceSong } from './bounce.js';
import { BEATS_PER_BAR, STEPS_PER_BAR, STEPS_PER_BEAT, lengthFull, soundCounts, songFile } from './data.js';
import { EFFECTS, cleanFx } from './fx.js';
import { DRUM_BY_ID, INSTRUMENTS, SYNTH_BY_ID, isFileNote, isSynth } from './instruments.js';
import { KITS, cleanParams } from './kits.js';
import { LAB_BY_ID, SPOTS, cleanLab, knobValue } from './lab-fx.js';
import { CURVE_FX, fxText, fxValue } from './live-fx.js';
import { LAYER_FX, PRINTED_FX, isUsed, secondKnob } from './layer-fx.js';
import { HIGH, LOW, measure, measureSound } from './measure.js';
import { badgesOf, cutOf, placeBeats } from './placement.js';
import { NOTE_SEC, Sound, soundsLoaded } from './sounds.js';
import { tuneText } from './tune.js';

const MAX_ROWS = 64; // so viele Zeilen hat die Messung vom Song höchstens, bei langen Songs gelten sie für mehrere Takte
const SLICES = 12;

const num = (v, digits = 2) => String(Number(v.toFixed(digits)));
const db = (v) => (v > -90 ? v.toFixed(1) : 'still');
const pct = (v) => `${Math.round(v * 100)} %`;
const clock = (sec) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;
const list = (parts) => parts.filter(Boolean).join(' · ');

// Stelle in Beats ab 0 als Takt.Beat.Step, alles ab 1 gezählt. Hinten fällt weg, was 1 ist: „7“ ist der Anfang von Takt 7.
function pos(beat) {
  const steps = Math.round(beat * STEPS_PER_BEAT * 100) / 100;
  const parts = [Math.floor(steps / STEPS_PER_BAR) + 1, Math.floor((steps % STEPS_PER_BAR) / STEPS_PER_BEAT) + 1, Number(((steps % STEPS_PER_BEAT) + 1).toFixed(2))];
  while (parts.length > 1 && parts.at(-1) === 1) parts.pop();
  return parts.join('.');
}
const stepPos = (step) => pos(step / STEPS_PER_BEAT);

// ---------- Teile vom Text ----------

const curveText = (curves, list = CURVE_FX) => list.filter(({ key }) => curves?.[key])
  .map((e) => `${e.name}-Kurve: ${curves[e.key].map(([s, v]) => `${stepPos(s)} = ${fxValue(e, v)}`).join(', ')}`);

// Effekte einer Ebene oder vom ganzen Track. Manche werden für jeden Baustein einzeln ausgerechnet (siehe layer-fx.js).
function layerText(t) {
  const printed = PRINTED_FX.filter((e) => t && isUsed(t, e)), cuts = printed.filter((e) => e.cuts && t.fxCurves?.[e.key]);
  return [...(t?.fx ? [`Effekte: ${fxText(t.fx, LAYER_FX)}`] : []), ...curveText(t?.fxCurves, LAYER_FX),
    ...(printed.length ? [`Zweite Regler: ${printed.map((e) => `${e.name}: ${e.b[0]} ${e.b[2] ? e.b[2](secondKnob(t, e)) : pct(secondKnob(t, e))}`).join(' · ')}`,
      `${printed.map((e) => e.name).join(', ')}: für jeden Baustein einzeln und vor den anderen Effekten${cuts.length ? `. Bei ${cuts.map((e) => e.name).join(', ')} zählt der Kurvenwert am Anfang vom Baustein` : ''}`] : [])];
}

const soundOf = (song, id) => song.samples.find((s) => s.id === id) || SYNTH_BY_ID[id] || DRUM_BY_ID[id] || { id, name: id };

// Namen können doppelt sein („Meine Aufnahme“). Dann steht die Kennung dabei.
function namer(all) {
  const seen = new Map();
  for (const { name } of all) seen.set(name, (seen.get(name) || 0) + 1);
  return ({ id, name }) => (seen.get(name) > 1 ? `${name} [${id}]` : name);
}

function names(song) {
  const sounds = namer([...INSTRUMENTS, ...Object.values(SYNTH_BY_ID)]);
  const bausteine = namer(Object.entries(song.bausteine).map(([id, b]) => ({ id, name: b.name })));
  return { sound: (id) => sounds(soundOf(song, id)), baustein: (id) => bausteine({ id, name: song.bausteine[id].name }) };
}

// x = Schlag. Leerzeichen trennt Beats, | trennt Takte.
function gridText(row) {
  let out = '';
  row.forEach((on, i) => {
    if (i) out += i % STEPS_PER_BAR ? (i % STEPS_PER_BEAT ? '' : ' ') : ' | ';
    out += on ? 'x' : '.';
  });
  return out;
}

const sizeText = (z) => z && `Länge ${num(z.len)} Steps${z.fit ? ' gestaucht' : ''}${z.fit < 1 ? ` (nur die ersten ${pct(z.fit)} der Datei)` : ''}${z.skip ? `, Anfang fehlt (${pct(z.skip)})` : ''}`;

function bausteinText(song, id, name) {
  const b = song.bausteine[id];
  const lines = [`### ${name.baustein(id)} [${id}]`, list([lengthFull(b.steps), `Volume ${pct(b.volume)}`, b.fx && `Effekte: ${fxText(b.fx)}`]), ...curveText(b.fxCurves)];
  if (b.chain) lines.push('Effekt-Kette über dem ganzen Baustein, der Reihe nach (dieselben Effekte wie im Sound-Labor, Stellen als Takt.Beat.Step in diesem Baustein):', ...chainLines(b.chain, (x) => stepPos((x / SPOTS) * b.steps)));
  const setting = (sound) => list([tuneText(b.tunes[sound]), b.soundVolumes[sound] !== undefined && `Volume ${pct(b.soundVolumes[sound])}`]);
  for (const { id: sound } of INSTRUMENTS) {
    const row = b.pattern[sound];
    if (!row?.some((v) => v)) continue;
    lines.push(`- ${name.sound(sound)}${setting(sound) && ` (${setting(sound)})`}: \`${gridText(row)}\``);
    row.forEach((on, s) => {
      const own = on && list([b.hitVolumes[sound]?.[s] !== undefined && `Volume ${pct(b.hitVolumes[sound][s])}`, tuneText(b.hitTunes[sound]?.[s]), fxText(b.hitFx[sound]?.[s]), sizeText(b.hitSizes[sound]?.[s])]);
      if (own) lines.push(`  - Schlag ${stepPos(s)}: ${own}`);
    });
  }
  for (const sound of new Set(b.notes.map((n) => n.sound))) {
    lines.push(`- ${name.sound(sound)}${setting(sound) && ` (${setting(sound)})`}, Töne (Stelle: Höhe, Länge in Steps):`);
    for (const n of b.notes) {
      if (n.sound !== sound) continue;
      lines.push(`  - ${stepPos(n.s)}: ${list([`${n.p > 0 ? '+' : ''}${n.p}, ${num(n.len)}`, n.v !== undefined && `Volume ${pct(n.v)}`, tuneText(n.tune), fxText(n.fx),
        n.fit && `gestaucht, wäre sonst ${num(n.fit)} s lang`, n.skip && `die ersten ${num(n.skip)} s fehlen`, n.ring === 2 && 'klingt ganz aus'])}`);
    }
  }
  for (const c of [...b.children].sort((x, y) => x.start - y.start)) {
    if (song.bausteine[c.baustein]) lines.push(`- Baustein „${name.baustein(c.baustein)}“: ${list([`${pos(c.start)} → ${pos(c.start + placeBeats(song, c))}`, ...badgesOf(c)])}`);
  }
  if (lines.length < 3 && !b.fxCurves && !b.chain) lines.push('- leer');
  return lines;
}

// Was auf einer Ebene liegt. Gleiche Clips direkt hintereinander stehen in einer Zeile.
function clipLines(song, clips, name) {
  const lines = [];
  let last = null, end = 0;
  const flush = () => { if (last) lines.push(`- ${pos(last.from)} → ${pos(last.to)}: ${last.text}${last.count > 1 ? ` ×${last.count}` : ''}${last.over ? ' (überlappt mit dem davor)' : ''}`); };
  for (const c of [...clips].sort((a, b) => a.start - b.start)) {
    const { steps } = song.bausteine[c.baustein], { from, to } = cutOf(song, c);
    const text = list([name.baustein(c.baustein), ...badgesOf(c), (from || to < steps) && `gekürzt: nur Steps ${num(from + 1)} bis ${num(to)} von ${steps}`]);
    const till = c.start + placeBeats(song, c);
    if (last?.text === text && Math.abs(last.to - c.start) < 1e-6) { last.to = till; last.count++; }
    else { flush(); last = { from: c.start, to: till, text, count: 1, over: c.start < end - 1e-6 }; }
    end = Math.max(end, till);
  }
  flush();
  return lines;
}

function levelText(song, id) {
  return list([song.muted[id] && 'stumm im Mixer', (song.volumes[id] ?? 1) !== 1 && `im Mixer auf ${pct(song.volumes[id])}`]);
}

// Kette vom Sound-Labor oder über einem Baustein, ein Effekt pro Zeile. at(Stelle): wo das ist, als Text.
function chainLines(chain, at) {
  return chain.map((l, i) => {
    const e = LAB_BY_ID[l.id], way = (points, value) => points.map(([x, v]) => `bei ${at(x)} = ${value(v)}`).join(', ');
    return `- ${i + 1}. ${e.name}${l.off ? ' (ausgeschaltet)' : ''}: ${list([`${e.a[0]} ${knobValue(l, 'a')}`, !l.curveB && `${e.b[0]} ${knobValue(l, 'b')}`, l.part && `nur von ${at(l.part[0])} bis ${at(l.part[1])}`,
      l.curve && `Verlauf von „${e.a[0]}“ (mal Regler): ${way(l.curve, pct)}`, l.curveB && `Verlauf von „${e.b[0]}“: ${way(l.curveB, (b) => knobValue({ ...l, b }, 'b'))}`])}`;
  });
}

// Woraus ein Sound besteht, mit allen Reglern. s: Eintrag eines eigenen Sounds (siehe soundMeta) oder ein eingebauter.
function recipe(s) {
  const lines = [];
  if (s.kit) {
    const p = cleanParams(s.kit, s.params);
    lines.push(`Selbst gebaut im Baukasten „${KITS[s.kit].name}“ (in Klammern: so weit geht der Regler)`);
    for (const g of KITS[s.kit].groups) {
      lines.push(`- ${g.name}${p.off?.includes(g.id) ? ' (ausgeschaltet)' : ''}: ${g.knobs.map((k) => `${k.name} ${k.top && p[k.key] >= k.max ? k.top : `${num(p[k.key])} ${k.unit}`} (${k.min}–${k.max})`).join(', ')}`);
    }
    if (p.from || p.to !== undefined) lines.push(`- Zugeschnitten: ${list([`von ${num(p.from || 0, 0)} ms bis ${p.to === undefined ? 'zum Ende' : `${num(p.to, 0)} ms`}`, `Fade-out ${num(p.fadeOut || 0, 0)} ms`])}`);
  } else if (s.lab) {
    const { from, chain, cut } = cleanLab(s.lab), at = (x) => pct(x / SPOTS);
    lines.push(`Aus dem Sound-Labor${from ? `, gemacht aus „${from}“` : ''}. Effekte der Reihe nach:`);
    lines.push(...chainLines(chain, at));
    if (s.note) lines.push('- Wird auf Tönen gespielt. Höher heißt schneller und kürzer, es ist eine Klang-Datei.');
    if (!chain.length) lines.push('- keine');
    if (cut) lines.push(`- Danach zugeschnitten: ${list([`von ${cut.from || 0} ms bis ${cut.to === undefined ? 'zum Ende' : `${cut.to} ms`}`, `Fade-in ${cut.fadeIn || 0} ms`, `Fade-out ${cut.fadeOut || 0} ms`])}`);
  } else if (s.fx || (!s.base && s.id.startsWith('smp_'))) {
    const fx = cleanFx(s.fx);
    lines.push(!s.fx || fx.file ? 'Hochgeladene Klang-Datei' : 'Eigene Aufnahme');
    for (const e of EFFECTS) if (fx.on.includes(e.id)) lines.push(`- ${e.name}${e.knobs.length ? `: ${e.knobs.map((k) => `${k.name} ${k.text ? k.text(fx[k.key]) : `${fx[k.key]} ${k.unit}`}`).join(', ')}` : ''}`);
    if (fx.from || fx.to !== undefined) lines.push(`- Zugeschnitten: von ${fx.from || 0} ms bis ${fx.to === undefined ? 'zum Ende' : `${fx.to} ms`}`);
    if (fx.fadeIn || fx.fadeOut) lines.push(`- Fade-in ${fx.fadeIn || 0} ms, Fade-out ${fx.fadeOut || 0} ms`);
  } else {
    const from = s.base && (SYNTH_BY_ID[s.base] || DRUM_BY_ID[s.base]);
    const { take, piano } = from || s;
    lines.push(`Eingebauter Sound${from ? ` „${from.name}“` : ''}${take || piano ? ', gespielt aus echten Aufnahmen' : ''}. ${(from || s).tip || ''}`.trim());
  }
  if (tuneText(s.tune)) lines.push(`- Klang-Regler: ${tuneText(s.tune)}`);
  return lines;
}

function soundMeasure(m, id) {
  if (!m) return ['- Gemessen: nichts zu hören, oder die Klang-Datei fehlt in diesem Browser'];
  const lines = [`- Allein gemessen${isSynth(id) && !isFileNote(id) ? ` (Ton auf Höhe 0, ${num(NOTE_SEC)} s gehalten)` : ''}: ${num(m.seconds * 1000, 0)} ms hörbar · Spitze ${db(m.peak)} dB · lauteste 60 ms ${db(m.loud)} dB · tief ${db(m.low)}, mittel ${db(m.mid)}, hoch ${db(m.high)} dB · stärkste Frequenz ${num(m.hz, 0)} Hz`,
    `- Ende: ${m.end > -20 ? `bricht ab, kurz davor noch ${db(m.end)} dB gegenüber der lautesten Stelle` : 'klingt aus'}`];
  if (m.parts.length) lines.push('', 'Verlauf (Lautstärken in dB):', '', '| ab ms | laut | tief | mittel | hoch | stärkste Hz |', '|---|---|---|---|---|---|',
    ...m.parts.map((p) => `| ${num(p.ms, 0)} | ${db(p.rms)} | ${db(p.low)} | ${db(p.mid)} | ${db(p.high)} | ${num(p.hz, 0)} |`));
  return lines;
}

// Messung vom fertigen Klang, eine Zeile pro Takt (oder Beat, bei langen Songs pro mehrere Takte).
function mixTable(song, out) {
  if (!out) return ['Die Messung hat nicht geklappt, der Rest stimmt trotzdem.'];
  if (out.silent) return ['Es ist nichts zu hören.'];
  const beatSec = 60 / song.tempo, beats = out.seconds / beatSec;
  const unit = beats <= 5 * BEATS_PER_BAR ? 1 : BEATS_PER_BAR * Math.max(1, Math.ceil(beats / BEATS_PER_BAR / MAX_ROWS));
  const lines = ['„Vor Kompressor“ ist die Spitze der Summe, bevor der Kompressor am Ende sie zusammendrückt. Er greift ab −8 dB ein (10:1). Je weiter die Spitze darüber liegt, desto platter wird der Klang.', '',
    `| Stelle | laut | Spitze | tief | mittel | hoch | vor Kompressor |`, '|---|---|---|---|---|---|---|'];
  for (let at = 0; at < beats - 1e-6; at += unit) {
    const from = Math.round(at * beatSec * out.rate), to = Math.min(out.sides[0].length, Math.round((at + unit) * beatSec * out.rate));
    if (to <= from) break;
    const m = measure(out.sides, out.rate, from, to);
    let dry = 0;
    for (const d of out.dry) for (let i = from; i < to; i++) dry = Math.max(dry, Math.abs(d[i]));
    lines.push(`| ${pos(at)} | ${db(m.rms)} | ${db(m.peak)} | ${db(m.low)} | ${db(m.mid)} | ${db(m.high)} | ${db(20 * Math.log10(dry))} |`);
  }
  return lines;
}

const LEGEND = [
  'Diesen Text hat das WebAudioTool für Claude geschrieben. So liest man ihn:',
  '- Stellen sind Takt.Beat.Step, alles ab 1 gezählt. 1 Takt = 4 Beats = 16 Steps. „7“ ist der Anfang von Takt 7, „7.3“ dessen dritter Beat. „7 → 15“ endet genau dort, wo Takt 15 anfängt.',
  '- In Rastern ist x ein Schlag, jedes Zeichen ein Step. Höhen von Tönen sind Halbtöne über (+) oder unter (−) dem Grundton A.',
  `- Gemessen wird in dB, 0 ist das Maximum. „laut“ ist der Durchschnitt (RMS), tief unter ${LOW} Hz, hoch über ${HIGH} Hz, mittel dazwischen.`,
];

const head = (title, what) => [`# ${title}`, '', `Feedback-Export aus dem WebAudioTool (Format 1, ${what}), ${new Date().toLocaleString('de-DE')}`, '', ...LEGEND];
const dataBlock = (note, data) => ['', '## Daten', '', note, '', '```json', JSON.stringify(data), '```', ''];

// ---------- Vermessen ----------

// Einen Sound für sich allein ausrechnen, ohne Mixer und ohne Kompressor. from: das Sound-Objekt mit den Klang-Dateien.
async function measureOne(from, id, slices, tune) {
  await singersLoaded;
  await soloLoaded;
  await pianoLoaded;
  await soundsLoaded([id]);
  const rate = 44100, s = new Sound(), synth = isSynth(id) && !isFileNote(id);
  s.tempo = from.tempo;
  s.sampleBuffers = from.sampleBuffers;
  const seconds = synth ? s.noteEnd(id, NOTE_SEC, 0, tune) : s.hitEnd(id, 0, tune);
  if (!(seconds > 0)) return null;
  s.setupDry(new OfflineAudioContext(1, Math.ceil(seconds * rate), rate));
  s.out.connect(s.ctx.destination);
  if (synth) s.playNote(id, 0, NOTE_SEC, 0, 1, tune); else s.play(id, 0, 1, tune);
  return measureSound((await s.ctx.startRendering()).getChannelData(0), rate, slices);
}

// Song ausrechnen und alle Sounds darin vermessen. Kommt null zurück, wurde abgebrochen.
async function measureAll(song, sound, ids, { onProgress, stopped }) {
  let mix = null;
  try {
    mix = await bounceSong(song, sound, { onProgress: (p) => onProgress(p * 0.8), stopped });
  } catch (err) { console.warn('Messung vom Mix:', err); }
  const sounds = new Map();
  for (const id of ids) {
    if (stopped()) return null;
    sounds.set(id, await measureOne(sound, id, 0));
    onProgress(0.8 + (0.2 * sounds.size) / ids.length);
  }
  return stopped() ? null : { mix, sounds };
}

// ---------- Die drei Exporte ----------
// Alle geben { title, text } zurück oder null, wenn abgebrochen wurde.

// Alles, was in den Bausteinen dieses Songs und in seiner Sound-Ebene vorkommt.
function usedSounds(song) {
  const counts = soundCounts(song);
  const ids = new Set(counts.keys());
  for (const b of Object.values(song.bausteine)) {
    for (const [id, row] of Object.entries(b.pattern)) if (row.some((v) => v)) ids.add(id);
    for (const n of b.notes) ids.add(n.sound);
  }
  return { ids: [...ids], counts };
}

function soundLines(song, { ids, counts }, name, measured) {
  return ids.flatMap((id) => ['', `### ${name.sound(id)} [${id}]`, list([`${counts.get(id) || 0}× zu hören`, levelText(song, id)]), ...recipe(soundOf(song, id)), ...soundMeasure(measured.sounds.get(id), id)]);
}

export async function songFeedback(song, sound, options) {
  const used = usedSounds(song), name = names(song);
  const measured = await measureAll(song, sound, used.ids, options);
  if (!measured) return null;
  const ends = [...song.clips.map((c) => c.start + placeBeats(song, c)), ...Object.values(song.free).map((row) => (row.lastIndexOf(1) + 1) / STEPS_PER_BEAT)];
  const beats = Math.max(0, ...ends);
  const lines = [...head(`Song „${song.name}“`, 'ganzer Song'), '', '## Überblick', '',
    `${song.tempo} BPM · Inhalt bis ${pos(beats)} (${clock((beats * 60) / song.tempo)} Minuten) · ${song.clips.length} Clips · ${Object.keys(song.bausteine).length} Bausteine`];
  if (levelText(song, 'master')) lines.push(`Gesamtlautstärke: ${levelText(song, 'master')}`);
  if (song.sections.length) lines.push(`Abschnitte: ${song.sections.map((s) => `${s.name} ${s.from + 1} → ${s.to + 1}`).join(', ')}`);
  const planned = [...new Set(song.sections.map((s) => planOf(s)?.style.name).filter(Boolean))];
  if (planned.length) lines.push(`Abschnitte aus dem Song-Gerüst: ${planned.join(', ')} (Starthilfe aus der Referenz, sie können noch leer sein)`);
  lines.push('', '## Zeitleiste');
  const whole = layerText(song.songFx);
  if (whole.length) lines.push('', '### Ganzer Track (gilt für alles, zusätzlich zu den Effekten der Ebenen)', ...whole);
  for (const t of song.tracks) {
    const clips = clipLines(song, song.clips.filter((c) => c.track === t.id), name);
    lines.push('', `### ${t.name}${t.muted ? ' (stumm)' : ''}`, ...layerText(t), ...(clips.length ? clips : ['- leer']));
  }
  const free = Object.entries(song.free).filter(([, row]) => row.includes(1));
  if (free.length) lines.push('', '### Sound-Ebene (einzelne Schläge ohne Baustein)', ...free.map(([id, row]) => `- ${name.sound(id)}: ${[...row.keys()].filter((i) => row[i]).map(stepPos).join(', ')}`));
  lines.push('', '## Bausteine', ...Object.keys(song.bausteine).flatMap((id) => ['', ...bausteinText(song, id, name)]));
  lines.push('', '## Sounds', ...soundLines(song, used, name, measured));
  lines.push('', '## So klingt der ganze Song (gemessen)', '', ...mixTable(song, measured.mix));
  lines.push(...dataBlock('Der ganze Song. Diese Datei lässt sich im Tool importieren. Eigene Aufnahmen und Klang-Dateien selbst sind nicht dabei, die stecken nur im normalen Export. Eigene Sounds und solche aus der Bibliothek ohne einen einzigen Schlag oder Ton fehlen auch.', usedOnly(songFile(song))));
  return { title: song.name, text: lines.join('\n') };
}

// Die Daten ohne eigene Sounds und Sounds aus der Bibliothek, die nirgends einen Schlag oder Ton haben. Die festen (Kick, Clap …) bleiben. Löscht man einen Sound aus der Bibliothek, bleibt er im Song als leere Zeile stehen,
// und Claude hielte ihn sonst für einen, der noch da ist. Nur für diesen Text: Der Song selbst und der normale Export behalten die leeren Zeilen.
function usedOnly(file) {
  const { song } = file, all = new Set(Object.entries(song.free).filter(([, row]) => row.length).map(([id]) => id));
  const core = (id) => !!(DRUM_BY_ID[id] || SYNTH_BY_ID[id])?.core;
  const only = (entries, keep) => Object.fromEntries(Object.entries(entries).filter(([id]) => keep(id)));
  const bausteine = Object.fromEntries(Object.entries(song.bausteine).map(([key, b]) => {
    const used = new Set([...Object.keys(b.pattern || {}), ...(b.notes || []).map((n) => n.sound)]); // im Muster stehen nur Zeilen mit Schlägen
    for (const id of used) all.add(id);
    const out = { ...b, instruments: b.instruments.filter((id) => used.has(id) || core(id)) };
    for (const part of ['soundVolumes', 'tunes']) {
      if (!b[part]) continue;
      out[part] = only(b[part], (id) => used.has(id) || core(id));
      if (!Object.keys(out[part]).length) delete out[part];
    }
    return [key, out];
  }));
  const inMixer = (id) => id === 'master' || all.has(id) || core(id);
  return { ...file, song: { ...song, bausteine, free: only(song.free, (id) => all.has(id) || core(id)), volumes: only(song.volumes, inMixer), muted: only(song.muted, inMixer),
    sounds: song.sounds.filter((id) => all.has(id)), samples: song.samples.filter((s) => all.has(s.id)) } };
}

// Ein Song, in dem nur dieser Baustein liegt, mit allem, was er enthält. Zeigt auf dieselben Bausteine, ändert also nichts daran.
export function onlyBaustein(song, id) {
  const bausteine = {};
  const take = (key) => {
    if (bausteine[key] || !song.bausteine[key]) return;
    bausteine[key] = song.bausteine[key];
    for (const c of bausteine[key].children) take(c.baustein);
  };
  take(id);
  const needs = new Set(Object.values(bausteine).flatMap((b) => b.instruments));
  const own = (all) => Object.fromEntries(Object.entries(all).filter(([key]) => key === 'master' || needs.has(key)));
  return {
    ...song, name: song.bausteine[id].name, bausteine, songBars: Math.ceil(song.bausteine[id].steps / STEPS_PER_BAR),
    tracks: [{ id: 'e1', name: 'Ebene 1' }], clips: [{ track: 'e1', baustein: id, start: 0 }], songFx: undefined, sections: [],
    free: Object.fromEntries(Object.entries(song.free).map(([key, row]) => [key, new Uint8Array(row.length)])), // die Sound-Ebene bleibt leer
    samples: song.samples.filter((s) => needs.has(s.id)), sounds: song.sounds.filter((s) => needs.has(s)), volumes: own(song.volumes), muted: own(song.muted),
  };
}

export async function bausteinFeedback(song, id, sound, options) {
  const part = onlyBaustein(song, id), used = usedSounds(part), name = names(song);
  const measured = await measureAll(part, sound, used.ids, options);
  if (!measured) return null;
  const lines = [...head(`Baustein „${part.name}“`, 'ein Baustein'), '', `Aus dem Song „${song.name}“, ${song.tempo} BPM.`, '', '## Wo er liegt', ''];
  for (const t of song.tracks) {
    const clips = clipLines(song, song.clips.filter((c) => c.track === t.id && c.baustein === id), name);
    if (clips.length) lines.push(list([`${t.name}${t.muted ? ' (stumm)' : ''}`, ...layerText(t)]), ...clips);
  }
  const inside = Object.entries(song.bausteine).filter(([, b]) => b.children.some((c) => c.baustein === id)).map(([key]) => name.baustein(key));
  if (inside.length) lines.push(`Steckt in: ${inside.join(', ')}`);
  if (lines.at(-1) === '') lines.push('Liegt noch nicht im Song.');
  const whole = layerText(song.songFx);
  if (whole.length) lines.push(`Über dem ganzen Track liegt außerdem: ${list(whole)}`);
  lines.push('', '## Was darin ist', ...Object.keys(part.bausteine).flatMap((key) => ['', ...bausteinText(part, key, name)]));
  lines.push('', '## Sounds', ...soundLines(part, used, name, measured));
  lines.push('', '## So klingt er allein (gemessen)', '', ...mixTable(part, measured.mix));
  lines.push(...dataBlock('Der Baustein als kleiner Song. Diese Datei lässt sich im Tool importieren. Eigene Aufnahmen und Klang-Dateien selbst sind nicht dabei, unbenutzte Sounds auch nicht.', usedOnly(songFile({ ...part, free: {} }))));
  return { title: part.name, text: lines.join('\n') };
}

// Ein Sound, so wie er gerade in einem Fenster eingestellt ist, auch ungespeichert.
// meta: Eintrag wie in der Bibliothek, id fehlt bei neuen. playId: unter dieser Kennung klingt er gerade, tune: Klang-Regler, die dort noch nicht drin sind.
export async function soundFeedback(song, meta, sound, { playId, tune, unsaved, onProgress, stopped }) {
  const m = await measureOne(sound, playId, SLICES, tune);
  if (stopped()) return null;
  onProgress(1);
  const lines = [...head(`Sound „${meta.name}“`, 'ein Sound'), '', `Aus dem Song „${song.name}“, ${song.tempo} BPM (ein Beat dauert ${num(60000 / song.tempo, 0)} ms).`];
  if (unsaved) lines.push('Das ist der Stand im offenen Fenster, er ist noch nicht gespeichert.');
  lines.push('', '## Einstellungen', '', ...recipe({ ...meta, id: meta.id || playId }), '', '## Klang', '', ...soundMeasure(m, playId), '', '## Im Song', '');
  const name = names(song), id = meta.id;
  const uses = id ? Object.entries(song.bausteine).filter(([, b]) => b.pattern[id]?.some((v) => v) || b.notes.some((n) => n.sound === id)) : [];
  if (uses.length) lines.push(list([`${soundCounts(song).get(id) || 0}× zu hören`, levelText(song, id)]), ...uses.flatMap(([key]) => ['', ...bausteinText(song, key, name)]));
  else lines.push('Wird in diesem Song noch nicht benutzt.');
  const { name: title, kit, params, fx, lab, base } = meta;
  lines.push(...dataBlock('Die genauen Werte.', { format: 'webaudiotool-sound', version: 1, id, name: title, kit, params, fx, lab, base, tune: meta.tune, tempo: song.tempo }));
  return { title, text: lines.join('\n') };
}
