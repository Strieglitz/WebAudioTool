// Eigene Effekt-Mischungen für Aufnahmen und Klang-Dateien: unter einem Namen gemerkt, für alle Songs.
// Beim Auswählen werden die Werte in den Sound kopiert. Wird eine Mischung später ersetzt oder gelöscht, klingen fertige Sounds also weiter wie vorher.
// Zuschnitt und Fades gehören zur einzelnen Aufnahme und sind nicht dabei.

import { cleanFx } from './fx.js';

const MIXES_KEY = 'webaudiotool.fxMixes.v1';

// Nur die Effekte und ihre Regler, geprüft.
export function mixOf(fx) {
  const { from, to, fadeIn, fadeOut, file, ...mix } = cleanFx(fx);
  return mix;
}

// [{ name, fx }] in der Reihenfolge des Anlegens.
export function listMixes() {
  try {
    const list = JSON.parse(localStorage.getItem(MIXES_KEY));
    if (Array.isArray(list)) return list.filter((m) => m && typeof m.name === 'string' && m.fx).map((m) => ({ name: m.name, fx: mixOf(m.fx) }));
  } catch { /* noch keine */ }
  return [];
}

function writeMixes(list) { localStorage.setItem(MIXES_KEY, JSON.stringify(list)); }

// Gibt es den Namen schon, wird die alte Mischung an ihrem Platz ersetzt.
export function saveMix(name, fx) {
  const list = listMixes(), mix = { name, fx: mixOf(fx) };
  const at = list.findIndex((m) => m.name === name);
  if (at < 0) list.push(mix); else list[at] = mix;
  writeMixes(list);
}

export function removeMix(name) { writeMixes(listMixes().filter((m) => m.name !== name)); }
