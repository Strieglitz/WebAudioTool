// Ein Muster nach rechts weiterführen: In welchem Abstand wiederholt es sich, und wo landen die Kopien?

import { STEPS_PER_BEAT } from './data.js';

// items: Schläge und Töne als { s, lane, look, len, own }. lane: welche Drum oder welcher Ton. look: Volume, Klang und Effekte als Text.
// len und own nur bei Tönen: seine Länge, und ob sie selbst eingestellt ist. Gibt den Abstand in Steps zurück.
//   Alles gleich und in gleichen Abständen (Hi-Hat auf 1 und 3): Der Abstand geht einfach weiter.
//   Sonst (eine Kick-Figur) wiederholt sich das Ganze nach 1, 2, 4, 8 … Beats, je nachdem, was zuerst passt.
export function patternStep(items) {
  const steps = [...new Set(items.map((x) => x.s))].sort((a, b) => a - b);
  const first = steps[0], last = steps.at(-1);
  const at = new Map(steps.map((s) => [s, items.filter((x) => x.s === s).sort((a, b) => (a.lane < b.lane ? -1 : 1))]));
  const same = (s, t) => {
    const a = at.get(s) || [], b = at.get(t) || [];
    return a.length === b.length && a.every((x, i) => x.lane === b[i].lane && x.look === b[i].look && sameLen(x, b[i], t - s));
  };
  const gap = steps[1] - first;
  if (steps.length > 1 && steps.every((s, i) => !i || (s - steps[i - 1] === gap && same(steps[i - 1], s)))) return gap;
  // Ein Ton mit eigener Länge soll ganz hineinpassen.
  const end = Math.max(...items.map((x) => x.s + (x.own ? Math.round(x.len) : 1)));
  for (let step = STEPS_PER_BEAT; ; step *= 2) {
    if (step >= end - first) return step;
    let fits = step <= last - first;
    for (let s = first; fits && s + step <= last; s++) fits = same(s, s + step);
    if (fits) return step;
  }
}

// Derselbe Ton endet, wo er neu angeschlagen wird. Dass der letzte länger klingt, macht ihn nicht anders.
const sameLen = (a, b, gap) => a.len === b.len || (a.len === gap && b.len > gap);

// Alle Kopien hinter dem letzten Schlag, bis einschließlich Step `to`: [{ item, s }]
export function patternCopies(items, step, to) {
  const last = Math.max(...items.map((x) => x.s)), copies = [];
  for (const item of items) for (let s = item.s + step; s <= to; s += step) if (s > last) copies.push({ item, s });
  return copies;
}
