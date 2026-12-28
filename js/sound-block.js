// Bild eines Sounds im Raster: seine Audio-Kurve, wie lang er ist, und links und rechts die Griffe zum Kürzen und Längerziehen.
// Es liegt genau über seinen Kästchen und endet auch mitten in einem. Klicks gehen durch bis aufs Kästchen.

import { STEPS_PER_BAR } from './data.js';
import { BAR_GAP, COL_GAP, stepColumn } from './step-columns.js';

const NS = 'http://www.w3.org/2000/svg';
const PER_STEP = 24, MAX_POINTS = 480;

export const secondsText = (sec) => (sec < 9.995 ? sec.toFixed(2) : sec.toFixed(1)).replace('.', ',') + ' s';
export const paceText = (pace) => '×' + (pace < 0.095 ? pace.toFixed(3) : pace < 0.95 ? pace.toFixed(2) : pace < 9.95 ? pace.toFixed(1) : String(Math.round(pace))).replace('.', ',');

// Wie viele Werte braucht die Kurve eines so langen Sounds?
export const pointsFor = (len) => Math.max(16, Math.min(MAX_POINTS, Math.ceil(len * PER_STEP)));

// s, len: Anfang und Länge in Steps. steps: Länge des Bausteins, dort hört das Bild auf. text: steht rechts darauf.
// Gibt { el, draw(Werte von 0 bis 1 über die ganze Länge) } zurück.
export function soundBlock({ s, len, steps, text, level = 1 }) {
  const end = Math.min(steps, s + len), last = Math.max(s, Math.ceil(end - 1e-6) - 1);
  const el = document.createElement('div');
  el.className = 'sound-block';
  el.classList.toggle('over', s + len > steps + 1e-6);
  el.style.gridColumn = `${stepColumn(s)} / ${stepColumn(last) + 1}`;
  // Fehlt vom letzten Kästchen ein Stück, endet das Bild genau so viel früher.
  const cells = last - s + 1, bars = Math.floor(last / STEPS_PER_BAR) - Math.floor(s / STEPS_PER_BAR);
  const gaps = (cells - 1 + bars) * COL_GAP + bars * BAR_GAP;
  el.style.right = `calc((100% - ${gaps}px) * ${(last + 1 - end) / cells})`;
  el.style.setProperty('--step', `${100 / (end - s)}%`); // Breite eines Kästchens darin
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.setAttribute('aria-hidden', 'true');
  const path = svg.appendChild(document.createElementNS(NS, 'path'));
  const label = document.createElement('span');
  label.className = 'sound-block-len';
  label.textContent = text;
  const start = document.createElement('i');
  start.className = 'sound-block-start';
  el.append(svg, start, label);
  const draw = (levels) => {
    const n = Math.max(1, Math.round((levels.length * (end - s)) / len));
    svg.setAttribute('viewBox', `0 0 ${n} 100`);
    const y = (i) => Math.max(2, Math.min(1, levels[i] * level) * 46);
    const line = (side) => Array.from({ length: n }, (_, i) => `${i + 0.5} ${(50 + side * y(i)).toFixed(1)}`);
    path.setAttribute('d', `M0 50L${line(-1).join('L')}L${n} 50L${line(1).reverse().join('L')}Z`);
  };
  return { el, draw };
}
