// Effekte auf einer ganzen Ebene. Sie liegen über allem, was dort gerade klingt, zusätzlich zu denen in den Bausteinen (siehe live-fx.js).
//
// Gespeichert direkt an der Ebene, alles darf fehlen:
//   - fx: feste Werte ({ room: 0.4 }),
//   - fxCurves: Verlauf über den Song ({ filter: [[Step ab Songanfang, Wert], …] }). Gilt statt des festen Werts, hinter dem letzten Punkt bleibt der Wert stehen,
//   - fxB: zweiter Regler bei den Effekten, die vorher ausgerechnet werden ({ stutter: 0.5 }),
//   - fxLane: Effekt, dessen Spur unter der Ebene aufgeklappt ist.
// Genauso geht es für den ganzen Track, über allen Ebenen und der Sound-Ebene: song.songFx hat dieselben Felder wie eine Ebene.
// Auch dort wirkt ein Effekt auf jeden Klang einzeln, nicht erst auf die fertige Summe.
// Zur Auswahl steht dasselbe wie im Baustein. Was davon nicht live geht, steht in layer-fx.js.
// Die Spur selbst zeichnet timeline.js, hier steht, was dabei gerechnet wird, und ihr Kopf links.

import { blockFx, cleanCurves, cleanLiveFx, fxValue } from './live-fx.js';
import { LAYER_FX, cleanSecond, hasPrinted, isUsed, liveOnly, secondKnob } from './layer-fx.js';
import { mergePainted } from './fx-curve.js';
import { resetButton } from './reset-button.js';

export const LANE_H = 96;

const cleanFixed = (fx) => cleanLiveFx(fx, LAYER_FX.filter((e) => !e.rest));
const cleanTrackCurves = (curves) => cleanCurves(curves, Infinity, LAYER_FX);

export function cleanTrackFx(t) {
  const fx = cleanFixed(t.fx), curves = cleanTrackCurves(t.fxCurves), second = cleanSecond(t.fxB);
  if (fx) t.fx = fx; else delete t.fx;
  if (curves) t.fxCurves = curves; else delete t.fxCurves;
  if (second) t.fxB = second; else delete t.fxB;
  if (!LAYER_FX.some((e) => e.key === t.fxLane)) delete t.fxLane;
}

// Die Effekte über dem ganzen Track, als wären sie eine Ebene. saved: was im Song gespeichert ist, darf fehlen oder kaputt sein.
export function songFxFrom(saved) {
  const { fx, fxCurves, fxB, fxLane } = saved && typeof saved === 'object' ? saved : {};
  const t = { id: 'song', name: 'Ganzer Track', fx, fxCurves, fxB, fxLane };
  cleanTrackFx(t);
  return t;
}

// Davon gespeichert wird nur, was nicht von selbst feststeht. undefined, wenn nichts an und nichts aufgeklappt ist.
export const savedSongFx = (t) => (t?.fx || t?.fxCurves || t?.fxB || t?.fxLane ? { fx: t.fx, fxCurves: t.fxCurves, fxB: t.fxB, fxLane: t.fxLane } : undefined);

// Live-Effekte der Ebene für etwas, das an diesem Step des Songs anfängt. undefined, wenn sie keine hat.
export const trackFxAt = (t, step) => (t?.fx || t?.fxCurves ? blockFx(hasPrinted(t) ? liveOnly(t) : t, step) : undefined);

export const usedFx = (t) => LAYER_FX.filter((e) => isUsed(t, e));
export const laneOpen = (t) => !!t.fxLane && !t.closed;
export const laneEffect = (t) => LAYER_FX.find((e) => e.key === t.fxLane);
export function trackStripes(t) {
  const used = usedFx(t), w = 100 / used.length;
  return `linear-gradient(to right, ${used.map((e, i) => `${e.color} ${i * w}% ${(i + 1) * w}%`).join(', ')})`;
}

const fixedValue = (t, { key, rest }) => rest ?? (t.fx?.[key] || 0);

// Punkte der Kurve, ohne Kurve eine gerade Linie auf dem festen Wert bis zum Ende vom Song.
export function lanePoints(t, effect, end) {
  const v = fixedValue(t, effect);
  return t.fxCurves?.[effect.key] || [[0, v], [end, v]];
}

// Kurve setzen, null = löschen.
export function setTrackCurve(t, key, points) {
  t.fxCurves = cleanTrackCurves({ ...t.fxCurves, [key]: points });
  if (!t.fxCurves) delete t.fxCurves;
}

// Punkt i verschieben. Der erste bleibt am Anfang vom Song, alle anderen zwischen ihren Nachbarn.
export function movedPoint(base, i, step, v, end) {
  const lo = i ? base[i - 1][0] : 0, hi = i < base.length - 1 ? base[i + 1][0] : end + 1;
  const at = !i ? 0 : hi - lo < 2 ? base[i][0] : Math.max(Math.floor(lo) + 1, Math.min(Math.ceil(hi) - 1, step));
  return { at, points: base.map((p, k) => (k === i ? [at, v] : p)) };
}

// Gemalte Werte (Map: Step -> Wert) in die Kurve setzen.
export const paintedCurve = (base, raw) => mergePainted(base, raw, Infinity);

// Punkt löschen. Bleibt danach nur eine gerade Linie auf dem festen Wert, ist es keine Kurve mehr.
export function removePoint(t, effect, i) {
  const points = t.fxCurves?.[effect.key];
  if (!points || i < 1 || i >= points.length) return false;
  const left = points.filter((_, k) => k !== i);
  setTrackCurve(t, effect.key, left.every(([, v]) => v === fixedValue(t, effect)) ? null : left);
  return true;
}

// Kopf der Spur, links unter dem Kopf der Ebene: Effekt aussuchen, fester Wert oder „Kurve löschen“.
// onEffect(key): anderen Effekt zeigen. onValue(): fester Wert geändert, auch mitten im Ziehen. onDone(): losgelassen. onRemove(): Kurve soll weg.
export function laneHead(t, { onEffect, onValue, onDone, onRemove }) {
  const effect = laneEffect(t), { key, both, rest } = effect;
  const curve = !!t.fxCurves?.[key];
  const head = document.createElement('div');
  head.className = 'track-lane';
  head.dataset.lane = t.id;
  head.style.height = LANE_H + 'px';
  head.style.setProperty('--fc', effect.color);

  const pick = document.createElement('select');
  pick.className = 'lane-pick';
  pick.title = effect.tip;
  pick.setAttribute('aria-label', `Effekt auf ${t.name}`);
  const used = usedFx(t);
  let group = pick;
  for (const e of LAYER_FX) {
    if (e.group && e.group !== group.label) { group = document.createElement('optgroup'); group.label = e.group; pick.append(group); }
    const option = new Option(used.includes(e) ? `● ${e.name}` : e.name, e.key, false, e === effect);
    option.style.color = e.color;
    (e.group ? group : pick).append(option);
  }
  pick.addEventListener('change', () => { pick.blur(); onEffect(pick.value); });
  head.append(pick);
  const second = effect.printed ? secondSlider(t, effect, { onValue, onDone }) : [];

  if (curve) {
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'btn small ghost lane-del';
    remove.textContent = 'Kurve löschen';
    remove.title = rest ? 'Zurück zu durchgehend 100 %' : 'Zurück zum festen Regler';
    remove.addEventListener('click', onRemove);
    head.append(remove, ...second);
    return head;
  }
  const value = document.createElement('output');
  value.className = 'lane-value';
  const foot = document.createElement('div');
  foot.className = 'lane-foot';
  foot.append(value);
  let back = null;
  const show = () => {
    value.textContent = fxValue(effect, fixedValue(t, effect));
    back?.show(fixedValue(t, effect));
  };
  if (!rest) {
    const input = document.createElement('input');
    input.type = 'range';
    input.min = both ? '-100' : '0';
    input.max = '100';
    input.value = String(Math.round(fixedValue(t, effect) * 100));
    input.title = 'Überall gleich stark. Doppelklick: aus. Für einen Verlauf rechts in die Spur malen.';
    input.setAttribute('aria-label', `${effect.name}, überall auf ${t.name}`);
    const change = (v) => {
      t.fx = cleanFixed({ ...t.fx, [key]: both && Math.abs(v) < 5 ? 0 : v / 100 });
      if (!t.fx) delete t.fx;
      show();
      onValue();
    };
    input.addEventListener('input', () => change(Number(input.value)));
    input.addEventListener('change', onDone);
    const off = () => { input.value = '0'; change(0); onDone(); };
    input.addEventListener('dblclick', off);
    back = resetButton(effect.name, fxValue(effect, 0), off);
    foot.append(back.el);
    input.addEventListener('pointerup', () => input.blur()); // damit die Leertaste wieder abspielt
    head.append(input);
  }
  show();
  head.append(foot, ...second);
  return head;
}

// Zweiter Regler der Effekte, die vorher ausgerechnet werden: [Beschriftung mit Wert, Regler].
function secondSlider(t, effect, { onValue, onDone }) {
  const [name, start, text] = effect.b, label = document.createElement('output'), input = document.createElement('input');
  label.className = 'lane-value';
  input.type = 'range';
  input.className = 'lane-second';
  input.min = '0';
  input.max = '100';
  input.title = `${name}. Doppelklick: wie am Anfang.`;
  input.setAttribute('aria-label', `${effect.name}: ${name}, überall auf ${t.name}`);
  const show = () => {
    const v = secondKnob(t, effect);
    input.value = String(Math.round(v * 100));
    label.textContent = `${name}: ${text ? text(v) : `${Math.round(v * 100)} %`}`;
    label.title = label.textContent;
  };
  const change = (v) => {
    t.fxB = cleanSecond({ ...t.fxB, [effect.key]: v });
    if (!t.fxB) delete t.fxB;
    show();
    onValue();
  };
  input.addEventListener('input', () => change(Number(input.value) / 100));
  input.addEventListener('change', onDone);
  input.addEventListener('dblclick', () => { change(start); onDone(); });
  input.addEventListener('pointerup', () => input.blur());
  show();
  return [label, input];
}

