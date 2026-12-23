// Varianten eines gebauten Sounds: viele zufällige Abwandlungen ausrechnen und nur die behalten, die sich wirklich verschieden anhören.
// So findet man durch Anhören und Aussuchen zu einem Sound, ohne alle Regler-Kombinationen durchzuprobieren.

import { biquad } from './dsp.js';
import { KITS, cleanParams, fromPos, knobsOf, renderKit, toPos } from './kits.js';

export const COUNT = 8;
const TRIES = 24;           // so viele werden ausgerechnet, COUNT davon bleiben
const RATE = 22050;
const NOTE = 0.4;           // Sekunden, so lang ist der Ton bei Bässen und Synths

// Wie weit weg vom Ausgangspunkt? knobs: Anteil der Regler, die sich bewegen, far: wie weit (Anteil vom ganzen Regler),
// mix: so stark zieht ein zufälliger Startpunkt derselben Sorte daran.
export const SPREADS = [
  { id: 'near', name: 'Ein bisschen', knobs: 0.45, far: 0.12, mix: 0 },
  { id: 'mid', name: 'Deutlich', knobs: 0.6, far: 0.25, mix: 0.25 },
  { id: 'wild', name: 'Wild', knobs: 0.75, far: 0.4, mix: 0.7 },
];

function vary(kitId, params, spread) {
  const kit = KITS[kitId];
  const other = cleanParams(kitId, kit.presets[Math.floor(Math.random() * kit.presets.length)].params);
  const pull = Math.random() * spread.mix;
  const out = { ...params };
  for (const g of kit.groups) {
    if (params.off?.includes(g.id)) continue; // ausgeschaltet bleibt ausgeschaltet
    for (const k of g.knobs) {
      if (k.needs && !out[k.needs]) continue;
      const from = toPos(k, params[k.key]);
      let pos = from + (toPos(k, other[k.key]) - from) * pull;
      // Seltene Regler, die nichts tun, bleiben meistens so. Sonst wird alles nur noch Krach.
      const idle = (k.more || k.rare) && params[k.key] === k.def;
      if (Math.random() < spread.knobs * (idle ? 0.4 : 1)) {
        const step = (0.35 + 0.65 * Math.random()) * spread.far * (Math.random() < 0.5 ? -1 : 1);
        // Am Anschlag geht es nur in die andere Richtung.
        pos += pos + step < 0 || pos + step > 1 ? -step : step;
      }
      if (pos !== from) out[k.key] = fromPos(k, pos);
    }
  }
  return cleanParams(kitId, out);
}

// Wie klingt er? Lautstärke in sechs Höhen zu fünf Zeitpunkten, in Dezibel.
const BANDS = [60, 180, 500, 1300, 3200, 7500];
const TIMES = [0, 0.03, 0.09, 0.18, 0.32, 1];
function fingerprint(data) {
  const print = [];
  for (const hz of BANDS) {
    const band = biquad('bandpass', hz, 0.8, RATE);
    const sums = new Array(TIMES.length - 1).fill(0);
    for (let i = 0, slot = 0; i < data.length; i++) {
      while (slot < sums.length - 1 && i >= TIMES[slot + 1] * RATE) slot++;
      sums[slot] += band(data[i]) ** 2;
    }
    for (const [slot, sum] of sums.entries()) print.push(Math.max(-50, 10 * Math.log10(sum / ((TIMES[slot + 1] - TIMES[slot]) * RATE) + 1e-9)));
  }
  return print;
}
const distance = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));

// Was ist anders als vorher? Die zwei Regler, die sich am meisten bewegt haben, z. B. „↑ Verzerrung“.
function changes(kitId, from, to) {
  return KITS[kitId].groups.filter((g) => !to.off?.includes(g.id))
    .flatMap((g) => g.knobs.filter((k) => !k.needs || to[k.needs]).map((k) => ({ name: k.name === 'Stärke' ? g.name : k.name, by: toPos(k, to[k.key]) - toPos(k, from[k.key]) })))
    .filter((c) => Math.abs(c.by) >= 0.03)
    .sort((a, b) => Math.abs(b.by) - Math.abs(a.by)).slice(0, 2)
    .map((c) => `${c.by > 0 ? '↑' : '↓'}\u00a0${c.name}`);
}

const soundOf = (kitId, params) => {
  const { data } = renderKit(kitId, params, RATE, 1, 1, NOTE);
  return { params, data, print: fingerprint(data) };
};

// Gibt [Ausgangspunkt, Variante 1 … COUNT] zurück, je { params, data, changes }. data ist die Welle fürs Bild.
// Rechnet in kleinen Stücken, damit eine laufende Schleife nicht stolpert. Mit stopped() lässt es sich abbrechen, dann kommt null.
export async function makeVariants(kitId, params, spreadId, stopped = () => false) {
  const spread = SPREADS.find((s) => s.id === spreadId);
  const chosen = [soundOf(kitId, params)];
  const pool = [];
  for (let i = 0; i < TRIES; i++) {
    await new Promise((r) => setTimeout(r));
    if (stopped()) return null;
    pool.push(soundOf(kitId, vary(kitId, params, spread)));
  }
  // Immer den nehmen, der von allen schon gewählten am weitesten weg klingt.
  while (chosen.length <= COUNT) {
    const far = pool.map((c) => Math.min(...chosen.map((x) => distance(x.print, c.print))));
    chosen.push(...pool.splice(far.indexOf(Math.max(...far)), 1));
  }
  return chosen.map((c) => ({ params: c.params, data: c.data, changes: changes(kitId, params, c.params) }));
}
