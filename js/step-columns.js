// Spalten für alles, was genau unter den Kästchen im Raster steht (.ed-row): links die Namen, dann ein Step pro Spalte.
// Vor jedem neuen Takt liegt eine eigene schmale Spalte. So ist dort mehr Luft, und die Kästchen bleiben alle gleich breit.

import { STEPS_PER_BAR } from './data.js';

export const COL_GAP = 3; // Abstand der Kästchen (.ed-row in style.css)
export const BAR_GAP = 3; // Breite der Spalte zwischen zwei Takten

// Wert für --cols. Die kleinste Breite eines Kästchens steht in --cell.
export function stepColumns(steps) {
  const bars = [];
  for (let s = 0; s < steps; s += STEPS_PER_BAR) bars.push(`repeat(${Math.min(STEPS_PER_BAR, steps - s)}, minmax(var(--cell, 30px), 1fr))`);
  return `var(--ed-label-w) ${bars.join(` ${BAR_GAP}px `)}`;
}

// Nummer der Spalte, in der ein Step steht.
export const stepColumn = (s) => 2 + s + Math.floor(s / STEPS_PER_BAR);

// Am Taktanfang die schmale Spalte überspringen. Alle anderen Kästchen rücken von selbst nach.
export function placeStep(el, s) {
  if (!s || s % STEPS_PER_BAR) return;
  el.classList.add('bar-start');
  el.style.gridColumnStart = stepColumn(s);
}
