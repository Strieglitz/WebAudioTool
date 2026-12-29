// Mikrofon aufnehmen: unverändert und ohne Verlust, damit alle Browser die Aufnahme später lesen können (WAV).

import { MAX_SECONDS } from './samples.js';
import { peakOf } from './dsp.js';

const START_WAIT = 10; // Sekunden, so lange darf das Anlaufen dauern
const QUIET = 0.008; // leiser als das: vermutlich falsches oder stummes Mikrofon

// Startet die Aufnahme, sobald der Browser das Mikrofon freigibt. Fertig ist sie erst, wenn wirklich etwas ankommt:
// Mikrofon und Lautsprecher brauchen zum Anlaufen manchmal über eine Sekunde, und wer da schon spricht, dem fehlt der Anfang. Wirft einen Fehler mit verständlicher Meldung.
// onLevel(Lautstärke, Sekunden) kommt laufend, onFull() wenn die Höchstlänge erreicht ist.
// Gibt { stop(), delay } zurück. stop() liefert { data, rate, at }, at = Zeit im Audio-System, zu der die Aufnahme anfängt.
// delay: so viele Sekunden braucht das Mikrofon, falls der Browser es weiß. seconds: Höchstlänge.
export async function startRecording(ctx, deviceId, { onLevel, onFull, seconds = MAX_SECONDS }) {
  if (!navigator.mediaDevices?.getUserMedia || !ctx.audioWorklet) throw new Error('Dieser Browser kann hier nicht aufnehmen. Mit einem aktuellen Chrome, Edge, Firefox oder Safari klappt es.');
  let stream;
  try {
    // Die Sprach-Verbesserer der Browser machen Geschrei und Gesang kaputt, deshalb aus.
    stream = await navigator.mediaDevices.getUserMedia({ audio: {
      echoCancellation: false, noiseSuppression: false, autoGainControl: false,
      ...(deviceId && { deviceId: { ideal: deviceId } }),
    } });
  } catch (err) { throw new Error(micProblem(err)); }
  const release = () => stream.getTracks().forEach((t) => t.stop());
  let source, node;
  const chunks = [];
  const most = Math.ceil(seconds * ctx.sampleRate);
  let length = 0, at = 0;
  try {
    await ctx.audioWorklet.addModule(new URL('./mic-worklet.js', import.meta.url));
    source = ctx.createMediaStreamSource(stream);
    node = new AudioWorkletNode(ctx, 'mic');
  } catch {
    release();
    throw new Error('Das Mikrofon lässt sich gerade nicht aufnehmen. Lade die Seite neu und versuch es noch einmal.');
  }
  let begin;
  const running = new Promise((resolve) => { begin = resolve; });
  node.port.onmessage = ({ data: { data, at: began } }) => {
    if (length >= most) return;
    at = began;
    chunks.push(data);
    length += data.length;
    if (begin) { begin(true); begin = null; return; }
    onLevel(peakOf(data), length / ctx.sampleRate);
    if (length >= most) onFull();
  };
  // Der Ausgang ist stumm, aber ohne Verbindung würde der Browser den Knoten nicht laufen lassen.
  source.connect(node).connect(ctx.destination);
  const timer = setTimeout(() => begin?.(false), START_WAIT * 1000);
  const ok = await running;
  clearTimeout(timer);
  if (!ok) {
    node.port.onmessage = null;
    source.disconnect();
    node.disconnect();
    release();
    throw new Error('Vom Mikrofon kommt nichts an. Prüf, ob Mikrofon und Kopfhörer richtig angeschlossen sind, und versuch es noch einmal.');
  }
  return {
    delay: stream.getAudioTracks()[0]?.getSettings?.().latency,
    stop() {
      node.port.onmessage = null;
      source.disconnect();
      node.disconnect();
      release(); // damit das Aufnahme-Zeichen im Browser wieder ausgeht
      const data = new Float32Array(Math.min(length, most));
      let n = 0;
      for (const c of chunks) {
        data.set(c.subarray(0, data.length - n), n);
        n += c.length;
        if (n >= data.length) break;
      }
      return { data, rate: ctx.sampleRate, at };
    },
  };
}

function micProblem(err) {
  if (err.name === 'NotAllowedError' || err.name === 'SecurityError') return 'Der Browser darf das Mikrofon noch nicht benutzen. Klick oben in der Adresszeile auf das Symbol neben der Adresse, erlaube das Mikrofon und versuch es noch einmal.';
  if (err.name === 'NotFoundError' || err.name === 'OverconstrainedError') return 'Kein Mikrofon gefunden. Steck eins ein und versuch es noch einmal.';
  if (err.name === 'NotReadableError') return 'Das Mikrofon ist gerade belegt oder ausgeschaltet. Schließ andere Programme, die es benutzen, und versuch es noch einmal.';
  return 'Das Mikrofon lässt sich gerade nicht öffnen. Versuch es noch einmal.';
}

// Alle Mikrofone. Ihre Namen verrät der Browser erst, wenn man das Mikrofon einmal erlaubt hat.
export async function listMics() {
  try {
    const all = await navigator.mediaDevices.enumerateDevices();
    return all.filter((d) => d.kind === 'audioinput' && d.deviceId && d.label);
  } catch { return []; }
}

export const isSilent = ({ data }) => !data.length || peakOf(data) < QUIET;

// Leise Aufnahmen lauter machen, ohne dass etwas übersteuert.
export function normalizeTake({ data }) {
  const level = 0.9 / peakOf(data);
  for (let i = 0; i < data.length; i++) data[i] *= level;
}

// Wo fängt die Stimme an, wo hört sie auf? In ms, { from, to }. Damit sitzt die Aufnahme gleich auf dem Beat.
export function findVoice({ data, rate }) {
  const w = Math.round(0.01 * rate);
  // Das letzte bisschen zählt nicht mit: dort ist oft der Klick auf „Stopp“ zu hören.
  const n = Math.floor((data.length - 0.1 * rate) / w);
  if (n < 5) return {};
  const level = Array.from({ length: n }, (_, k) => {
    let sum = 0;
    for (let i = k * w; i < (k + 1) * w; i++) sum += data[i] * data[i];
    return Math.sqrt(sum / w);
  });
  const sorted = [...level].sort((a, b) => a - b);
  const top = sorted[n - 1], room = sorted[Math.floor(n * 0.1)];
  const limit = Math.min(top * 0.25, Math.max(top * 0.08, room * 3));
  // Ein einzelnes Knacken (Mausklick, Atmer) ist noch keine Stimme: rundherum muss es ein paar Hundertstel laut bleiben.
  const loud = level.map((v) => v > limit);
  const voice = loud.map((on, k) => on && loud.slice(Math.max(0, k - 5), k + 6).filter(Boolean).length >= 5);
  if (!voice.includes(true)) return {};
  const first = voice.indexOf(true), last = voice.lastIndexOf(true);
  return { from: Math.max(0, first * 10 - 10), to: Math.min(Math.round((data.length / rate) * 1000), (last + 1) * 10 + 120) };
}

// Als WAV-Datei (16 Bit). data: eine Spur oder mehrere gleich lange als Liste, z. B. [links, rechts].
export function encodeWav(data, rate) {
  const sides = Array.isArray(data) ? data : [data], n = sides.length, length = sides[0].length, bytes = length * n * 2;
  const view = new DataView(new ArrayBuffer(44 + bytes));
  const text = (at, s) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  text(0, 'RIFF'); view.setUint32(4, 36 + bytes, true); text(8, 'WAVEfmt ');
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, n, true);
  view.setUint32(24, rate, true); view.setUint32(28, rate * n * 2, true); view.setUint16(32, n * 2, true); view.setUint16(34, 16, true);
  text(36, 'data'); view.setUint32(40, bytes, true);
  sides.forEach((d, c) => {
    for (let i = 0; i < length; i++) view.setInt16(44 + (i * n + c) * 2, Math.round(Math.max(-1, Math.min(1, d[i])) * 32767), true);
  });
  return view.buffer;
}
