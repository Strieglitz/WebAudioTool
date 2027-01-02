// Die Effekte aus dem Sound-Labor (lab-fx.js) auf einer ganzen Ebene oder dem ganzen Track, soweit es sie nicht schon live gibt (live-fx.js).
//
// Rückwärts, Auto-Tune oder Tape-Stop brauchen den Klang am Stück. Deshalb rechnet prints.js jeden Baustein auf der Ebene einmal
// fertig aus: erst seine eigene Kette, dann diese Effekte in der Reihenfolge des Menüs. Die Live-Effekte kommen beim Abspielen darüber.
// Die Sound-Ebene wird dafür taktweise behandelt, als läge in jedem Takt ein Baustein (siehe barClip).
//
// Gespeichert wie die Live-Effekte in fx und fxCurves (siehe track-fx.js), dazu fxB: Werte vom zweiten Regler, fehlt = wie im Labor.
// Eine Kurve zählt über den Song. Effekte, die den Klang umstellen (cuts), gibt es nur ganz: Da gilt der Wert am Anfang vom Baustein.

import { LAB_BY_ID, LAB_FX, SPOTS, newLink } from './lab-fx.js';
import { CURVE_FX, LIVE_FX, VOLUME, curveAt } from './live-fx.js';
import { STEPS_PER_BAR, STEPS_PER_BEAT, pace } from './data.js';
import { speedOf } from './placement.js';

// Regler, die in der Mitte nichts tun.
const BOTH = { eq: ['leiser', 'lauter'], pitch: ['tiefer', 'höher'] };
const LIVE = Object.fromEntries(LIVE_FX.map((e) => [e.key, e]));

const knobA = (both, v) => (both ? (v + 1) / 2 : v);

const printedOf = ({ id, name, color, tip, group, cuts, a, b }) => {
  const both = BOTH[id];
  return {
    key: id, name, color, both, group, cuts, b, printed: true, a: a[0],
    tip: `${tip}.${cuts ? ' Gilt immer für einen ganzen Baustein: Es zählt der Wert an seinem Anfang.' : ''}`,
    ...(a[2] && { show: (v) => a[2](knobA(both, v)) }),
  };
};

// Alles, was es auf Ebenen gibt, in der Reihenfolge und den Gruppen vom Regal im Baustein.
export const LAYER_FX = [...LAB_FX.map((e) => (LIVE[e.id] ? { ...LIVE[e.id], group: e.group } : printedOf(e))), VOLUME];
export const PRINTED_FX = LAYER_FX.filter((e) => e.printed);

export const secondKnob = (t, { key, b }) => t.fxB?.[key] ?? b[1];

// Höhe und Tempo: Auch wenn die Höhe normal bleibt, kann das Tempo anders sein.
const turned = (t, { key, b }) => key === 'pitch' && secondKnob(t, { key, b }) !== b[1];
export const isUsed = (t, effect) => !!(t.fx?.[effect.key] || t.fxCurves?.[effect.key] || (effect.printed && turned(t, effect)));
export const hasPrinted = (t) => !!(t && (t.fx || t.fxCurves || t.fxB)) && PRINTED_FX.some((e) => isUsed(t, e));

// Nur die Live-Effekte einer Ebene.
export function liveOnly(t) {
  const pick = (all, list) => {
    const out = Object.entries(all || {}).filter(([key]) => list.some((e) => e.key === key));
    return out.length ? Object.fromEntries(out) : undefined;
  };
  return { fx: pick(t.fx, LIVE_FX), fxCurves: pick(t.fxCurves, CURVE_FX) };
}

export function cleanSecond(fxB) {
  const out = {};
  for (const { key, b } of PRINTED_FX) {
    const v = fxB?.[key];
    if (Number.isFinite(v) && Math.abs(v - b[1]) > 0.004) out[key] = Math.round(Math.max(0, Math.min(1, v)) * 100) / 100;
  }
  return Object.keys(out).length ? out : undefined;
}

// Die Effekte von t als Glieder einer Kette für einen Baustein, der von Step from bis to im Song liegt. at: ab hier ist er zu hören.
function linksOf(t, effects, { from, to, at }) {
  const out = [], round = (v) => Math.round(v * 100) / 100;
  for (const effect of effects) {
    const { key, both, cuts } = effect, b = t.fxB?.[key] ?? LAB_BY_ID[key].b[1], points = t.fxCurves?.[key];
    const add = (v, more) => { if (v || (effect.printed && turned(t, effect))) out.push(newLink(key, knobA(both, v), b, more)); };
    if (!points) { add(t.fx?.[key] || 0); continue; }
    if (cuts) { add(round(curveAt(points, at))); continue; }
    const part = [[from, curveAt(points, from)], ...points.filter(([s]) => s > from && s < to), [to, curveAt(points, to)]];
    if (part.every(([, v]) => round(v) === round(part[0][1]))) { add(round(part[0][1])); continue; }
    // Der Verlauf blendet den Effekt ein und aus. Geht er in beide Richtungen, ist jede ein eigenes Glied.
    for (const way of both ? [1, -1] : [1]) {
      const curve = [];
      part.forEach(([s, v], i) => {
        const before = part[i - 1];
        if (before && before[1] * v < 0) curve.push([before[0] + ((s - before[0]) * before[1]) / (before[1] - v), 0]);
        curve.push([s, Math.max(0, v * way)]);
      });
      const most = round(Math.max(...curve.map((p) => p[1])));
      if (most) add(most * way, { curve: curve.map(([s, v]) => [((s - from) / (to - from)) * SPOTS, Math.min(1, v / most)]) });
    }
  }
  return out;
}

// Was Ebene und ganzer Track an diese Stelle vom Song hinter die Kette des Bausteins hängen. drums: Kick, Snare oder Clap sind darin.
// Im fertigen Klang kann das Live-Pumpen sie nicht mehr auslassen (siehe player.js), deshalb wird es hier mitgerechnet.
export function layerLinks(layers, place, drums) {
  const used = layers.filter(Boolean), links = used.flatMap((t) => linksOf(t, PRINTED_FX, place));
  return links.length && drums ? [...links, ...used.flatMap((t) => linksOf(t, [LIVE.pump], place))] : links;
}

// ---------- Wo liegt welcher fertige Klang? ----------
// song.layered: Platz im Song -> Abdruck. Platz ist, wo der Baustein ungekürzt anfinge. So bleibt es derselbe, auch wenn im Loop der Anfang fehlt.

export const originOf = (clip, from) => clip.start * STEPS_PER_BEAT - from / speedOf(clip);
export const slotOf = (clip, from) => `${clip.track}|${clip.baustein}|${Math.round(originOf(clip, from) * 1e3)}|${pace(speedOf(clip))}`;

// Ein Takt der Sound-Ebene als Clip.
export const barClip = (bar) => ({ track: '~', baustein: '~', start: (bar * STEPS_PER_BAR) / STEPS_PER_BEAT });
