// Aufnehmen, während ein Teil vom Song läuft: welcher Teil es ist, das Einzählen davor und wo die Stimme danach im Song hingehört.
// Der Teil ist { from, to } in ganzen Takten ab 0, wie bei den Abschnitten. Die gewählten Einstellungen gelten für alle Songs und liegen im Browser.

import { MAX_SECONDS } from './samples.js';

export const SHIFT_MAX = 300; // ms, so weit lässt sich die Stimme von Hand verschieben
const BEATS_PER_BAR = 4, NEW_BARS = 8;
const LEAD_MIN = 0.6;         // Sekunden, so viel läuft das Mikrofon mindestens vor dem Teil
const MIC_DELAY = 0.02;       // Sekunden vom Mikrofon bis ins Tool, wenn der Browser es nicht verrät
const KEY = 'webaudiotool.rectrack';

export function recSettings() {
  let s = {};
  try { s = JSON.parse(localStorage.getItem(KEY)) || {}; } catch { /* neu */ }
  return { on: !!s.on, count: s.count !== false, shift: Number.isFinite(s.shift) ? Math.max(-SHIFT_MAX, Math.min(SHIFT_MAX, Math.round(s.shift))) : 0 };
}
export function keepSettings(change) {
  try { localStorage.setItem(KEY, JSON.stringify({ ...recSettings(), ...change })); } catch { /* dann gilt es nur jetzt */ }
}

const barSeconds = (tempo) => (BEATS_PER_BAR * 60) / tempo;
export const partSeconds = (part, tempo) => (part.to - part.from) * barSeconds(tempo);

// Der Teil in ganzen Takten, innerhalb vom Song und höchstens so lang, wie eine Aufnahme sein darf.
export function cleanPart({ from, to }, { tempo, bars }) {
  const start = Math.max(0, Math.min(bars - 1, Math.round(from) || 0));
  const most = Math.max(1, Math.floor(MAX_SECONDS / barSeconds(tempo) + 1e-6));
  return { from: start, to: Math.max(start + 1, Math.min(bars, start + most, Math.round(to) || start + NEW_BARS)) };
}

export const partText = ({ from, to }) => (to - from === 1 ? `Takt ${to}` : `Takt ${from + 1} bis ${to}`);

// So viele Sekunden vor dem Teil geht es los.
export const leadSeconds = (count, tempo) => (count ? Math.max(LEAD_MIN, barSeconds(tempo)) : LEAD_MIN);

// Vier Klicks vor `start`, der erste höher. Gibt eine Funktion zurück, die die restlichen abstellt.
export function countIn(ctx, start, tempo) {
  const beat = 60 / tempo;
  const clicks = Array.from({ length: BEATS_PER_BAR }, (_, i) => {
    const t = start - (BEATS_PER_BAR - i) * beat;
    const osc = new OscillatorNode(ctx, { frequency: i ? 1000 : 1500 }), gain = new GainNode(ctx, { gain: 0 });
    gain.gain.setValueAtTime(0.35, Math.max(0, t));
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.06);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.07);
    return osc;
  });
  return () => clicks.forEach((osc) => osc.stop());
}

// So viel später, als der Song im Tool läuft, kommt die Stimme dazu im Tool an: erst muss der Ton aus dem Kopfhörer heraus, dann die Stimme durchs Mikrofon hinein.
export function voiceDelay(ctx, micDelay) {
  const out = ctx.outputLatency || ctx.baseLatency || 0;
  return Math.min(0.5, out + (micDelay > 0 ? micDelay : MIC_DELAY));
}

// Zu einer Aufnahme mit Track gehört sync: { part, tempo, song, at }. at: hier in der Aufnahme fängt der Teil an, in ms, ohne die Verschiebung von Hand.
// Ab dieser Stelle in der Aufnahme fängt der Teil an, mit der Verschiebung. Eine frühere Stimme fängt weiter hinten in der Aufnahme an.
export const partStart = (sync, shift) => Math.max(0, Math.round(sync.at - shift));

// So viele Beats nach dem Anfang vom Teil setzt die zugeschnittene Aufnahme ein. Negativ: davor.
export const beatsIn = (sync, shift, from = 0) => ((from - partStart(sync, shift)) / 1000) * (sync.tempo / 60);
