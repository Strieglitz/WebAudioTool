// Eigene Mischungen: eine ganze Effekt-Kette (siehe lab-fx.js) unter einem Namen, für alle Songs. Sie liegen wie die eigenen Sounds in Ordnern.
// Beim Benutzen wird die Kette kopiert. Wird eine Mischung später ersetzt oder gelöscht, klingen Bausteine und Sounds also weiter wie vorher.
// Die Mischungen für Aufnahmen (fx-mixes.js) haben andere Effekte und sind eine eigene Liste.

import { COLORS } from './data.js';
import { LAB_BY_ID, activeLinks, cleanLab } from './lab-fx.js';

const KEY = 'webaudiotool.chainMixes.v1';
export const MIXES_CHANGED = 'chain-mixes'; // Ereignis am Fenster, nach jeder Änderung

const cleanChain = (chain) => cleanLab({ chain: structuredClone(chain) }).chain;

// [{ id, name, color, chain, folder }] in der Reihenfolge des Anlegens. folder fehlt = „Unsortiert“.
export function listMixes() {
  try {
    const list = JSON.parse(localStorage.getItem(KEY));
    if (Array.isArray(list)) return list.filter((m) => m && typeof m.id === 'string' && typeof m.name === 'string').map((m) => ({ ...m, chain: cleanChain(m.chain) })).filter((m) => m.chain.length);
  } catch { /* noch keine */ }
  return [];
}

export function writeMixes(list) {
  localStorage.setItem(KEY, JSON.stringify(list));
  window.dispatchEvent(new Event(MIXES_CHANGED));
}

// Gibt es den Namen schon, bekommt die alte Mischung die neue Kette. Farbe und Ordner behält sie.
export function saveMix(name, chain, folder) {
  const list = listMixes(), old = list.find((m) => m.name === name), used = new Set(list.map((m) => m.color));
  const mix = old || { id: 'mix_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7), name, color: COLORS.find((c) => !used.has(c)) || COLORS[list.length % COLORS.length], ...(folder && { folder }) };
  mix.chain = cleanChain(chain);
  writeMixes(old ? list : [...list, mix]);
  return mix;
}

export function changeMix(id, change) { writeMixes(listMixes().map((m) => (m.id === id ? { ...m, ...change } : m))); }
export function removeMix(id) { writeMixes(listMixes().filter((m) => m.id !== id)); }

export const sameChain = (a, b) => JSON.stringify(cleanChain(a || [])) === JSON.stringify(cleanChain(b || []));

// Streifen aus den Farben der Effekte, in ihrer Reihenfolge. Daran erkennt man eine Mischung überall wieder.
export function mixStripes(chain) {
  const colors = activeLinks(chain).map((l) => LAB_BY_ID[l.id].color), part = 100 / colors.length;
  return colors.length ? `linear-gradient(90deg, ${colors.map((c, i) => `${c} ${i * part}% ${(i + 1) * part}%`).join(', ')})` : 'none';
}
