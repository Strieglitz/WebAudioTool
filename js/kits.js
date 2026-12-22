// Baukästen: Sounds, die man aus Zutaten selbst baut. Bis jetzt gibt es einen, für Kicks.
// Ein gebauter Sound besteht nur aus Regler-Werten (params) und dem Baukasten, aus dem er kommt (kit).
// Er wird in einem Rutsch ausgerechnet (render) und dann wie eine Klang-Datei abgespielt.
//
// Ein neuer Baukasten (Snare, Clap …) ist ein neuer Eintrag in KITS mit eigenen Zutaten, Reglern, Startpunkten und eigener
// render-Funktion. Speichern, Abspielen und das Fenster (kit-panel.js) lesen alles von hier. Nur die Anfasser im Bild
// (handles) sind auf Sounds zugeschnitten, deren Tonhöhe fällt; ohne handles gibt es nur die Regler.
//
// Gespeicherte Sounds stehen mit ihren Werten in Songs: Schlüssel der Regler nie ändern, und an render nur etwas ändern,
// wenn alle gebauten Sounds danach auch anders klingen sollen.

import { renderKick } from './kick-synth.js';

// Zuschnitt: nur der Bereich von from bis to (in ms) erklingt. Fehlt einer der Werte, gilt dort der ganze Sound.
const MIN_CUT = 10;       // so viel bleibt mindestens übrig
const FADE_IN = 0.001;    // Sekunden. Ganz kurz, damit es an der Schnittkante nicht knackst, der Anschlag aber hart bleibt
const FADE_OUT = 0.005;

// Regler: key, name, tip, min, max, step, unit. log: am unteren Ende feiner, wie man Tonhöhen und Zeiten hört.
// Zutat mit off: lässt sich ausschalten. off sind die Werte, mit denen sie nichts mehr tut.
export const KITS = {
  kick: {
    name: 'Kick',
    cat: 'kick',
    render: renderKick,
    handles: true,
    groups: [
      { id: 'body', name: 'Schlag', color: '#ff6b85', tip: 'Ein tiefer Ton, der von oben herunterfällt.', knobs: [
        { key: 'start', name: 'Starthöhe', tip: 'Weit oben: knallt und zappt. Weit unten: weich.', min: 80, max: 1600, step: 1, unit: 'Hz', log: true },
        { key: 'fall', name: 'Fallzeit', tip: 'Kurz: trockener Punch. Lang: „Piuu“.', min: 15, max: 250, step: 1, unit: 'ms', log: true },
        { key: 'tone', name: 'Tiefe', tip: 'Wo der Ton landet. Links wummert, rechts drückt.', min: 35, max: 90, step: 1, unit: 'Hz' },
        { key: 'len', name: 'Länge', tip: 'Kurz lässt Platz für den Bass, lang macht Druck.', min: 80, max: 600, step: 5, unit: 'ms' },
      ] },
      { id: 'click', name: 'Klick', color: '#ffe14d', tip: 'Das kurze „Tk“ ganz am Anfang.', off: { click: 0 }, knobs: [
        { key: 'click', name: 'Stärke', tip: 'Mehr Klick setzt sich in vollen Beats besser durch.', min: 0, max: 100, step: 1, unit: '%' },
      ] },
      { id: 'dirt', name: 'Dreck', color: '#b48cff', tip: 'Verzerrung. Macht aus Techno Gabber.', off: { drive: 0, bite: 0, bright: 100 }, knobs: [
        { key: 'drive', name: 'Verzerrung', tip: 'Links sauber, Mitte Hardtech, rechts Gabber.', min: 0, max: 100, step: 1, unit: '%' },
        { key: 'bite', name: 'Biss', tip: 'Knurrt und bellt. Hört man auch auf kleinen Boxen.', min: 0, max: 100, step: 1, unit: '%' },
        { key: 'bright', name: 'Dumpf / hell', tip: 'Links wie durch die Wand, rechts voll ins Gesicht.', min: 0, max: 100, step: 1, unit: '%' },
      ] },
      { id: 'rumble', name: 'Nachgrollen', color: '#ff9d4a', tip: 'Tiefes Rollen hinter dem Schlag, wie im Hardtechno.', off: { rumble: 0 }, knobs: [
        { key: 'rumble', name: 'Stärke', tip: 'Füllt die Lücke bis zur nächsten Kick.', min: 0, max: 100, step: 1, unit: '%' },
      ] },
    ],
    presets: [
      { name: 'Techno', params: { start: 260, fall: 70, tone: 50, len: 330, click: 40, drive: 22, bite: 0, bright: 70, rumble: 0 } },
      { name: 'Deep', params: { start: 140, fall: 90, tone: 44, len: 420, click: 8, drive: 6, bite: 0, bright: 45, rumble: 0 } },
      { name: 'Rumble', params: { start: 380, fall: 70, tone: 48, len: 230, click: 45, drive: 40, bite: 10, bright: 55, rumble: 70 } },
      { name: 'Hardtech', params: { start: 900, fall: 80, tone: 60, len: 260, click: 50, drive: 55, bite: 25, bright: 75, rumble: 0 } },
      { name: 'Schranz', params: { start: 320, fall: 65, tone: 50, len: 320, click: 40, drive: 62, bite: 35, bright: 38, rumble: 35 } },
      { name: 'Rawstyle', params: { start: 750, fall: 140, tone: 55, len: 400, click: 40, drive: 72, bite: 75, bright: 65, rumble: 0 } },
      { name: 'Gabber', params: { start: 500, fall: 60, tone: 62, len: 340, click: 55, drive: 92, bite: 55, bright: 85, rumble: 0 } },
    ],
  },
};

const knobsOf = (kit) => kit.groups.flatMap((g) => g.knobs);

// Werte prüfen und Fehlendes ergänzen. off: Liste der ausgeschalteten Zutaten, ihre Regler-Werte bleiben gemerkt.
export function cleanParams(kitId, params) {
  const kit = KITS[kitId];
  const out = {};
  for (const { key, min, max } of knobsOf(kit)) {
    const v = params?.[key];
    out[key] = Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : kit.presets[0].params[key];
  }
  const off = kit.groups.filter((g) => g.off && Array.isArray(params?.off) && params.off.includes(g.id)).map((g) => g.id);
  if (off.length) out.off = off;
  const from = Number.isFinite(params?.from) ? Math.max(0, params.from) : 0;
  if (from) out.from = from;
  if (Number.isFinite(params?.to)) out.to = Math.max(from + MIN_CUT, params.to);
  return out;
}

// Klang ausrechnen, fertig zugeschnitten: { data, seconds }.
export function renderKit(kitId, params, rate, pitch = 1, len = 1) {
  const { data, seconds } = renderWhole(kitId, params, rate, pitch, len);
  const cut = cutOf(params, seconds, len);
  if (!cut.from && cut.to === seconds) return { data, seconds };
  const out = data.slice(Math.round(cut.from * rate), Math.round(cut.to * rate));
  const ramp = (sec, at) => {
    const n = Math.min(out.length, Math.round(sec * rate));
    for (let i = 0; i < n; i++) out[at(i)] *= i / n;
  };
  if (cut.from) ramp(FADE_IN, (i) => i);
  if (cut.to < seconds) ramp(FADE_OUT, (i) => out.length - 1 - i);
  return { data: out, seconds: cut.to - cut.from };
}

// Zuschnitt in Sekunden für einen Sound, der ganz `seconds` lang ist. Wird er kürzer oder länger gestellt (len), wandert das Ende mit.
export function cutOf({ from = 0, to = Infinity }, seconds, len = 1) {
  const min = MIN_CUT / 1000;
  const start = Math.min(from / 1000, seconds - min);
  return { from: start, to: Math.min(seconds, Math.max(start + min, (to / 1000) * len)) };
}

// Ohne Zuschnitt: { data: der ganze Sound, parts: einzelne Zutaten daraus fürs Bild, seconds }.
// pitch und len: Klang-Regler tiefer/höher und kürzer/länger (siehe tune.js), beide als Faktor.
export function renderWhole(kitId, params, rate, pitch = 1, len = 1) {
  const kit = KITS[kitId];
  const p = { ...params };
  for (const g of kit.groups) if (params.off?.includes(g.id)) Object.assign(p, g.off);
  return kit.render(p, rate, pitch, len);
}

// Zufall, der trotzdem nach einer Kick klingt: irgendwo zwischen zwei Startpunkten, dazu jeder Regler ein bisschen verdreht.
export function randomParams(kitId) {
  const kit = KITS[kitId];
  const pick = () => kit.presets[Math.floor(Math.random() * kit.presets.length)].params;
  const a = pick(), b = pick(), out = {};
  for (const k of knobsOf(kit)) {
    const pos = toPos(k, a[k.key]) + (toPos(k, b[k.key]) - toPos(k, a[k.key])) * Math.random();
    // Regler, die in beiden auf 0 stehen, bleiben meistens dort.
    const jitter = pos === 0 && Math.random() < 0.7 ? 0 : (Math.random() - 0.5) * 0.24;
    out[k.key] = fromPos(k, pos + jitter);
  }
  return cleanParams(kitId, out);
}

// Stellung des Schiebereglers (0 bis 1) und zurück.
export const toPos = (k, v) => (k.log ? Math.log(v / k.min) / Math.log(k.max / k.min) : (v - k.min) / (k.max - k.min));
export function fromPos(k, pos) {
  const x = Math.max(0, Math.min(1, pos));
  const v = k.log ? k.min * Math.pow(k.max / k.min, x) : k.min + (k.max - k.min) * x;
  return Math.round(v / k.step) * k.step;
}
