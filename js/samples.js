// Eigene Samples: die Klang-Dateien liegen in der Browser-Datenbank (IndexedDB),
// weil sie für den normalen Speicher zu groß sind. Im Song steht nur Name und Kennung.

import { SYNTHS, isSynth, sourceOf } from './instruments.js';
import { lengthFactor, pitchFactor } from './tune.js';

const DB_NAME = 'webaudiotool';
const STORE = 'samples';

export const MAX_BYTES = 15 * 1024 * 1024;
export const MAX_SECONDS = 30;

let dbPromise = null;
function db() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}

function run(mode, fn) {
  return db().then((d) => new Promise((resolve, reject) => {
    const tx = d.transaction(STORE, mode);
    const req = fn(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(req.result);
    tx.onerror = () => reject(tx.error);
  }));
}

export function putSampleData(id, bytes) { return run('readwrite', (s) => s.put(bytes, id)); }
export function getSampleData(id) { return run('readonly', (s) => s.get(id)); }

export function newSampleId() {
  return 'smp_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

export function toBase64(bytes) {
  const u8 = new Uint8Array(bytes);
  let s = '';
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return btoa(s);
}

export function fromBase64(str) {
  const s = atob(str);
  const u8 = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) u8[i] = s.charCodeAt(i);
  return u8.buffer;
}

// Wie sieht das Sample in der Mini-Vorschau aus? Lautstärke am Anfang und wie schnell es abklingt.
// decay ist in Viertel-Steps (wie die Vorschau-Kurve), grob umgerechnet bei mittlerem Tempo.
export function shapeOf(buffer) {
  const d = buffer.getChannelData(0);
  let peak = 0;
  for (let i = 0; i < d.length; i++) peak = Math.max(peak, Math.abs(d[i]));
  let last = 0;
  for (let i = d.length - 1; i >= 0; i--) if (Math.abs(d[i]) > peak * 0.05) { last = i; break; }
  const seconds = last / buffer.sampleRate;
  return { peak: 0.85, decay: Math.max(1, Math.min(60, seconds / 0.025 / 3)) };
}

// ---------- Echte Lautstärke-Kurven der Klang-Dateien ----------
// Für die Zeitleiste: wie laut die Datei wann ist, alle 10 ms ein Wert von 0 bis 1. Kommt dazu, sobald die Datei geladen ist.

const WAVE_RATE = 100;
const waves = new Map(); // id -> { levels, seconds }, seconds ohne Stille am Ende

export function rememberWave(id, buffer) {
  const d = buffer.getChannelData(0), per = buffer.sampleRate / WAVE_RATE;
  const levels = new Float32Array(Math.ceil(d.length / per));
  let peak = 0;
  for (let i = 0; i < d.length; i++) {
    const v = Math.abs(d[i]), k = Math.floor(i / per);
    if (v > levels[k]) levels[k] = v;
    if (v > peak) peak = v;
  }
  if (peak) for (let k = 0; k < levels.length; k++) levels[k] /= peak;
  let end = levels.length;
  while (end > 1 && levels[end - 1] < 0.02) end--;
  waves.set(id, { levels, seconds: Math.min(end / WAVE_RATE, buffer.duration) });
}

// Kurve eines Sounds mit seinen Klang-Reglern: { seconds, level(von, bis) } in Sekunden. null, wenn er keine geladene Klang-Datei ist.
export function waveOf(id, tune) {
  const src = sourceOf(id, tune), wave = waves.get(src.id);
  if (!wave) return null;
  const pitch = pitchFactor(src.tune);
  const seconds = (wave.seconds * Math.min(1, lengthFactor(src.tune))) / pitch;
  return {
    seconds,
    level: (from, to) => {
      let v = 0;
      const end = Math.min(to, seconds) * pitch * WAVE_RATE;
      for (let k = Math.floor(from * pitch * WAVE_RATE); k < end && k < wave.levels.length; k++) v = Math.max(v, wave.levels[k]);
      return v;
    },
  };
}

// ---------- Sound-Bibliothek ----------
// Alle eigenen Sounds, für alle Songs. Hier stehen nur Name und Form, die Datei liegt in der Datenbank.
// Ein Song merkt sich zusätzlich, welche Sounds er als Zeile im Raster benutzt (song.samples).

const LIB_KEY = 'webaudiotool.sounds.v1';

export function listLibrary() {
  try {
    const list = JSON.parse(localStorage.getItem(LIB_KEY));
    if (Array.isArray(list)) return list.filter((s) => s && typeof s.id === 'string');
  } catch { /* neu */ }
  return [];
}

function writeLibrary(list) { localStorage.setItem(LIB_KEY, JSON.stringify(list)); }

const NOTE_TYPES = ['bass', 'synth'];

// Eintrag eines eigenen Sounds, ohne alles, was nicht dazugehört: { id, name, peak, decay }.
// color: selbst gewählte Farbe, fehlt = die übliche.
// Selbst angepasste haben dazu tune (Klang-Regler) und base (der eingebaute Sound, aus dem sie gemacht sind; fehlt bei Klang-Dateien).
// Im Baukasten gebaute haben kit, params (siehe kits.js) und edited: wann sie zuletzt geändert wurden.
// Aufnahmen vom Mikrofon und bearbeitete Klang-Dateien haben fx (Effekte und Zuschnitt, siehe fx.js) und edited. Ihre Klang-Datei bleibt das Original.
// Sounds aus dem Labor haben stattdessen lab (ihre Effekt-Kette, siehe lab-fx.js) und edited.
// Aus einem Bass oder Synth gemacht, dazu note: 'bass' oder 'synth'. Dann stehen sie im Ton-Raster statt bei den Drums.
export function soundMeta({ id, name, peak, decay, color, base, tune, kit, params, fx, lab, note, edited }) {
  return { id, name, peak, decay, ...(/^#[0-9a-f]{6}$/i.test(color) && { color }), ...(base && { base }), ...(tune && { tune }), ...(kit && { kit, params, edited }), ...(fx && { fx, edited }), ...(lab && { lab, edited, ...(NOTE_TYPES.includes(note) && { note }) }) };
}

// Sound in die Bibliothek aufnehmen, wenn er noch fehlt oder dort ein älterer Stand liegt.
// folder: Ordner, in den ein neuer kommt (siehe sound-folders.js). Ein vorhandener bleibt, wo er ist.
export function addToLibrary(meta, folder) {
  const list = listLibrary();
  const old = list.find((s) => s.id === meta.id);
  if (old && !isNewer(meta, old)) {
    const { color } = soundMeta(meta);
    if (color && !old.color) { old.color = color; writeLibrary(list); } // z. B. aus einem importierten Song
    return;
  }
  if (old) Object.assign(old, soundMeta(meta));
  else list.push({ ...soundMeta(meta), added: Date.now(), ...(folder && { folder }) });
  writeLibrary(list);
}

// Kopie eines Sounds direkt hinter ihn legen, in denselben Ordner.
export function addCopyToLibrary(meta, id) {
  const list = listLibrary(), at = list.findIndex((s) => s.id === id), folder = list[at]?.folder;
  list.splice(at < 0 ? list.length : at + 1, 0, { ...soundMeta(meta), added: Date.now(), ...(folder && { folder }) });
  writeLibrary(list);
}

// Gebaute Sounds, Aufnahmen, Labor-Sounds und Klang-Dateien lassen sich nachträglich ändern, und das gilt dann in allen Songs: der neueste Stand gewinnt.
export const isNewer = (a, b) => !!(a.kit || a.fx || a.lab) && (a.edited || 0) > (b.edited || 0);

// Labor-Sounds von früher wissen nicht, ob sie aus einem Bass oder Synth gemacht sind. Dort steht nur der Name des Sounds, aus dem sie kommen.
// Zerschnittene Stücke („3 Dark-Pad“) bleiben Schläge. Neuere haben note, wenn es passt.
const KNOWS_NOTE = Date.UTC(2027, 0, 4);
export function noteTypeOf(s, library = listLibrary()) {
  if (!s.lab || s.note) return s.note;
  const same = library.find((x) => x.id === s.id);
  if (same?.note) return same.note;
  const from = s.lab.from?.trim();
  if (!from || (s.edited || 0) >= KNOWS_NOTE || (/^\d+ /.test(s.name) && s.name.replace(/^\d+ /, '').startsWith(from.slice(0, 12)))) return undefined;
  const own = library.find((x) => x.id !== s.id && x.name === from);
  const builtIn = SYNTHS.find((x) => !x.custom && x.name === (own?.base ? SYNTHS.find((y) => y.id === own.base)?.name : from));
  return builtIn?.type || own?.note || (own?.kit && isSynth(own.id) ? (own.kit.includes('bass') ? 'bass' : 'synth') : undefined);
}

// Dasselbe einmal für die ganze Bibliothek. Aus einem Labor-Sound kann wieder einer gemacht sein, deshalb mehrmals.
export function markNotes() {
  const list = listLibrary();
  let any = false;
  for (let more = true; more;) {
    more = false;
    for (const s of list) {
      const note = !s.note && noteTypeOf(s, list);
      if (note) { s.note = note; more = any = true; }
    }
  }
  if (any) writeLibrary(list);
}

export function renameInLibrary(id, name) {
  const list = listLibrary();
  const s = list.find((x) => x.id === id);
  if (s) { s.name = name.slice(0, 24); writeLibrary(list); }
}

export function colorInLibrary(id, color) {
  const list = listLibrary();
  const s = list.find((x) => x.id === id);
  if (s) { s.color = color; writeLibrary(list); }
}

// Sounds in einen Ordner legen, null = in keinen.
export function moveToFolder(ids, folder) {
  const list = listLibrary();
  for (const s of list) {
    if (!ids.includes(s.id)) continue;
    if (folder) s.folder = folder; else delete s.folder;
  }
  writeLibrary(list);
}

// Nur aus der Liste nehmen. Die Datei bleibt, damit Songs, die den Sound benutzen, weiter klingen.
export function removeFromLibrary(id) {
  writeLibrary(listLibrary().filter((s) => s.id !== id));
}

export const NAME_MAX = 24;

// Name, den noch kein eigener Sound hat: „Meine Kick“, „Meine Kick 2“ …
export function freeName(name) {
  const taken = new Set(listLibrary().map((s) => s.name));
  if (!taken.has(name)) return name;
  for (let n = 2; ; n++) {
    const next = `${name.slice(0, NAME_MAX - 3)} ${n}`;
    if (!taken.has(next)) return next;
  }
}
