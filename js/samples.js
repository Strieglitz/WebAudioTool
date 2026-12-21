// Eigene Samples: die Klang-Dateien liegen in der Browser-Datenbank (IndexedDB),
// weil sie für den normalen Speicher zu groß sind. Im Song steht nur Name und Kennung.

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
