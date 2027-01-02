// Zeichenfläche für den Verlauf eines Effekts über den Baustein, in denselben Spalten wie das Raster.
// Klicken setzt einen Punkt, Ziehen am Punkt verschiebt ihn, Ziehen auf freier Fläche malt, Doppelklick auf einen Punkt löscht ihn.
// Klick oder Rechtsklick auf einen Punkt öffnet sein Menü (curve-menu.js).
// Die Daten: [[Step, Wert], …] mit je einem Punkt am Anfang und am Ende (siehe cleanCurves in live-fx.js).

import { BEATS_PER_BAR, STEPS_PER_BEAT } from './data.js';
import { closePointMenu, pointMenu } from './curve-menu.js';
import { curveAt, fxValue } from './live-fx.js';
import { placeStep } from './step-columns.js';

const GRAB = 12;      // so nah (in Pixeln) greift man einen Punkt
const PAD = 7;        // Luft oben und unten, damit Punkte am Rand ganz zu sehen sind
const ROUGH = 0.03;   // so viel darf eine gemalte Linie vereinfacht werden

const SHAPES = [['Rauf', 'Von wenig zu viel', [0, 1]], ['Runter', 'Von viel zu wenig', [1, 0]], ['Rauf + runter', 'In der Mitte am stärksten', [0, 1, 0]]];

const svgEl = (name, attrs = {}) => {
  const el = document.createElementNS('http://www.w3.org/2000/svg', name);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  return el;
};

export const levelOf = ({ both }, v) => (both ? (v + 1) / 2 : v); // 0 = ganz unten, 1 = ganz oben

// Umgekehrt: Wert auf dieser Höhe. Aus und ganz viel trifft man leicht.
export function valueOf({ both }, level) {
  const part = Math.max(0, Math.min(1, level)), v = both ? part * 2 - 1 : part;
  for (const stop of [0, 1, -1]) if (Math.abs(v - stop) < 0.04) return stop;
  return Math.round(v * 100) / 100;
}

// Beschriftung am Rand: [[Wert, Text], …], von oben nach unten.
export const marksOf = ({ both, rest, marks }) => (marks ? marks : both ? [[1, both[1]], [0, 'aus'], [-1, both[0]]] : rest ? [[1, '100 %'], [0, 'still']] : [[1, 'viel'], [0, 'aus']]);

// Kleines Bild der Kurve, so breit und hoch wie sein Platz.
export function miniCurve(effect, points) {
  const svg = svgEl('svg', { viewBox: '0 0 100 100', preserveAspectRatio: 'none', 'aria-hidden': 'true' });
  const steps = points.at(-1)[0];
  const line = points.map(([x, v]) => `${(x / steps) * 100},${95 - levelOf(effect, v) * 90}`).join(' ');
  svg.append(...drawn(effect, line, 0, 100, 95 - levelOf(effect, 0) * 90));
  return svg;
}

function drawn(effect, line, left, right, zero) {
  return [
    svgEl('polygon', { class: 'fx-curve-fill', points: `${left},${zero} ${line} ${right},${zero}` }),
    svgEl('polyline', { class: 'fx-curve-line', points: line }),
  ];
}

// effect: Eintrag aus CURVE_FX, oder eigene Beschriftung mit marks (siehe marksOf) und show(Wert). get(): Punkte oder null. start(): fester Wert, solange es keine Kurve gibt.
// set(points): Kurve ändern, null = löschen. done(step): fertig gezogen, step = wo.
// shapes: Knöpfe mit fertigen Kurven, Punkte darin auch als [Anteil der Länge, Wert]. plain: Spalten ohne Takte, für das Labor.
// Gibt { el, cells, paint } zurück.
export function curveLane({ effect, steps, vars, get, start, set, done, shapes = SHAPES, plain = false }) {
  const { both, rest } = effect;
  const el = document.createElement('div');
  el.className = 'ed-row fx-curve';
  el.dataset.curve = effect.key;
  el.style.setProperty('--fc', effect.color);
  for (const [name, v] of Object.entries(vars)) el.style.setProperty(name, v);

  const side = document.createElement('div');
  side.className = 'fx-curve-side';
  const button = (label, title, onClick) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn small ghost';
    btn.textContent = label;
    btn.title = title;
    btn.addEventListener('click', onClick);
    side.appendChild(btn);
    return btn;
  };
  for (const [label, title, shape] of shapes) {
    // Beim Filter heißt „rauf“: aus dem Dumpfen heraus aufgehen.
    const points = () => shape.map((v, i) => (Array.isArray(v) ? [Math.round(steps * v[0]), v[1]] : [(steps * i) / (shape.length - 1), both ? (v - 1) * 0.9 : rest ? v : v * 0.8]));
    const names = rest ? { Rauf: 'Von still zu voll', Runter: 'Von voll zu still' } : null;
    button(label, names ? names[label] || title : both ? { Rauf: 'Von dumpf zu offen', Runter: 'Von offen zu dumpf' }[label] || 'Geht auf und wieder zu' : title, () => { set(points()); done(0); });
  }
  const remove = button('Kurve löschen', rest ? 'Zurück zu durchgehend 100 %' : 'Zurück zum festen Regler', () => set(null));
  remove.classList.add('fx-curve-del');
  el.appendChild(side);

  const cells = Array.from({ length: steps }, (_, s) => {
    const cell = document.createElement('div');
    cell.className = 'fx-curve-cell';
    if (Math.floor(s / STEPS_PER_BEAT) % 2) cell.classList.add('alt');
    if (!plain) placeStep(cell, s);
    el.appendChild(cell);
    return cell;
  });

  const plot = document.createElement('div');
  plot.className = 'fx-curve-plot';
  const svg = svgEl('svg');
  const tip = document.createElement('div');
  tip.className = 'fx-curve-tip';
  tip.hidden = true;
  const marks = marksOf(effect).map(([v, label]) => {
    const mark = document.createElement('span');
    mark.className = 'fx-curve-mark';
    mark.textContent = label;
    plot.appendChild(mark);
    return [v, mark];
  });
  plot.append(svg, tip);
  el.appendChild(plot);

  // ---------- Umrechnen zwischen Steps und Pixeln ----------

  let edges = [0], height = 0; // linker Rand jedes Steps und ganz rechts das Ende, in Pixeln der Zeichenfläche
  function measure() {
    const left = cells[0].offsetLeft, last = cells.at(-1);
    edges = [...cells.map((c) => c.offsetLeft - left), last.offsetLeft + last.offsetWidth - left];
    height = cells[0].offsetHeight;
    plot.style.left = left + 'px';
    plot.style.width = edges.at(-1) + 'px';
  }
  const toX = (step) => {
    const i = Math.min(steps - 1, Math.floor(step));
    return edges[i] + (edges[i + 1] - edges[i]) * (step - i);
  };
  const toStep = (x) => {
    const i = Math.max(0, edges.findLastIndex((edge) => edge <= x));
    return i >= steps ? steps : Math.min(steps, i + Math.max(0, x - edges[i]) / (edges[i + 1] - edges[i]));
  };
  const toY = (v) => height - PAD - levelOf(effect, v) * (height - 2 * PAD);
  const toValue = (y) => {
    return valueOf(effect, (height - PAD - y) / (height - 2 * PAD));
  };

  const shown = () => get() || [[0, start()], [steps, start()]];

  function paint() {
    if (!height) return;
    const points = shown(), some = !!get();
    el.classList.toggle('none', !some);
    remove.disabled = !some;
    svg.replaceChildren(...drawn(effect, points.map(([x, v]) => `${toX(x)},${toY(v)}`).join(' '), 0, toX(steps), toY(0)),
      ...points.map(([x, v]) => svgEl('circle', { class: 'fx-curve-dot', cx: dotX(x), cy: toY(v), r: 5 })));
    for (const [v, mark] of marks) mark.style.top = toY(v) + 'px';
  }

  // ---------- Zeichnen ----------

  let drag = null; // { base: Kurve vorher, i: gegriffener Punkt } oder { base, raw: gemalte Werte pro Step, last }
  const spot = (e) => { const r = plot.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const dotAt = ({ x, y }) => {
    let best = -1, near = GRAB;
    shown().forEach(([s, v], i) => { const d = Math.hypot(toX(s) - x, toY(v) - y); if (d < near) { near = d; best = i; } });
    return best;
  };
  const showTip = (step, v) => {
    tip.hidden = false;
    tip.textContent = say(v);
    const x = toX(step), y = toY(v);
    tip.style.left = Math.max(48, Math.min(edges.at(-1) - 48, x)) + 'px';
    tip.style.top = (y < 34 ? y + 12 : y - 30) + 'px';
  };

  function movePoint({ x, y }) {
    const { base, i } = drag, last = base.length - 1;
    // Anfang und Ende bleiben am Rand, alle anderen zwischen ihren Nachbarn.
    let step = base[i][0];
    if (i > 0 && i < last) {
      const to = Math.round(toStep(x)), lo = base[i - 1][0], hi = base[i + 1][0];
      if (to > lo && to < hi) step = to;
      else if (hi - lo > 2) step = to <= lo ? Math.floor(lo) + 1 : Math.ceil(hi) - 1;
    }
    const v = toValue(y);
    drag.at = step;
    set(base.map((p, k) => (k === i ? [step, v] : p)));
    showTip(step, v);
  }

  function draw({ x, y }) {
    const { base, raw, last } = drag;
    const step = Math.round(toStep(x)), v = toValue(y);
    raw.set(step, v);
    // Schnelle Bewegungen überspringen Steps: die Lücke gerade füllen.
    if (last) {
      const dir = Math.sign(step - last[0]);
      for (let s = last[0] + dir; dir && s !== step; s += dir) raw.set(s, last[1] + (v - last[1]) * ((s - last[0]) / (step - last[0])));
    }
    drag.last = [step, v];
    drag.at = Math.min(...raw.keys());
    set(mergePainted(base, raw, steps));
    showTip(step, v);
  }

  const say = (v) => (effect.show ? effect.show(v) : fxValue(effect, v));
  const dotX = (step) => Math.max(6, Math.min(edges.at(-1) - 6, toX(step)));
  const removable = (i, points) => i > 0 && i < points.length - 1;

  function openMenu(i) {
    const points = get();
    if (!points?.[i]) return;
    const [s, v] = points[i], beat = Math.floor(s / STEPS_PER_BEAT);
    const change = (next) => { set(next); done(s); };
    tip.hidden = true;
    pointMenu({
      host: plot, color: effect.color, points, i, end: steps, show: say, marks: marksOf(effect), bar: plain ? 0 : BEATS_PER_BAR * STEPS_PER_BEAT,
      title: `${effect.name ? effect.name + ' ' : ''}${say(v)}${plain ? '' : ` · Takt ${Math.floor(beat / BEATS_PER_BAR) + 1}.${(beat % BEATS_PER_BAR) + 1}`}`,
      at: () => { const r = plot.getBoundingClientRect(); return { x: r.left + dotX(s), y: r.top + toY(v) }; },
      set: change, remove: removable(i, points) ? () => change(points.filter((_, k) => k !== i)) : null,
    });
  }

  plot.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    if (drag) return;
    measure();
    openMenu(dotAt(spot(e)));
  });
  plot.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    plot.setPointerCapture(e.pointerId);
    measure(); // gerade erst aufgeklappt, sind die Spalten vielleicht noch nicht vermessen
    const at = spot(e), i = dotAt(at), base = shown().map((p) => [...p]);
    if (i >= 0) drag = { base, i, from: at };
    else { drag = { base, raw: new Map() }; draw(at); }
  });
  plot.addEventListener('pointermove', (e) => {
    const at = spot(e);
    if (drag?.raw) draw(at);
    // Ein Punkt bewegt sich erst, wenn man wirklich zieht, nicht schon beim Anklicken.
    else if (drag && (drag.moved ||= Math.hypot(at.x - drag.from.x, at.y - drag.from.y) > 3)) movePoint(at);
    else if (!drag) {
      const i = dotAt(at);
      plot.classList.toggle('grab', i >= 0);
      if (i >= 0) showTip(...shown()[i]); else tip.hidden = true;
    }
  });
  plot.addEventListener('pointerup', () => {
    if (!drag) return;
    const { raw, moved, at, i } = drag;
    drag = null;
    tip.hidden = true;
    if (raw || moved) done(at); else openMenu(i);
  });
  plot.addEventListener('pointercancel', () => { drag = null; tip.hidden = true; });
  plot.addEventListener('pointerleave', () => { if (!drag) tip.hidden = true; });
  plot.addEventListener('dblclick', (e) => {
    closePointMenu(); // der erste Klick hat es geöffnet
    const points = shown(), i = dotAt(spot(e));
    if (removable(i, points)) set(points.filter((_, k) => k !== i));
  });

  new ResizeObserver(() => { if (el.isConnected) { measure(); paint(); } }).observe(cells[0]);
  return { el, cells, paint };
}

// Gemaltes (Map: Step -> Wert) in die Kurve setzen. Ein einzelner Punkt biegt sie, ein gemaltes Stück lässt den Rest daneben, wie er war.
// steps: Ende der Kurve, Infinity = ohne festes Ende.
export function mergePainted(base, raw, steps) {
  const painted = simple([...raw].sort((a, b) => a[0] - b[0]));
  const lo = painted[0][0], hi = painted.at(-1)[0];
  const before = base.filter(([x]) => x < lo), after = base.filter(([x]) => x > hi);
  if (hi > lo) {
    if (lo >= 1 && before.at(-1)[0] < lo - 1) before.push([lo - 1, curveAt(base, lo - 1)]);
    if (hi <= steps - 1 && !(after[0]?.[0] <= hi + 1)) after.unshift([hi + 1, curveAt(base, hi + 1)]);
  }
  return [...before, ...painted, ...after];
}

// Gemalte Werte auf wenige Punkte bringen, die man danach gut greifen kann (Douglas-Peucker).
function simple(points) {
  if (points.length < 3) return points;
  const ends = [points[0], points.at(-1)];
  let far = 0, at = 0;
  points.forEach(([x, v], i) => { const d = Math.abs(v - curveAt(ends, x)); if (d > far) { far = d; at = i; } });
  return far <= ROUGH ? ends : [...simple(points.slice(0, at + 1)), ...simple(points.slice(at)).slice(1)];
}
