// Song-Gerüst: legt den typischen Aufbau eines Stils als leere Abschnitte in den Song. Was darin spielt, steht in der Referenz.
// So ein Abschnitt merkt sich nur, woher er kommt: plan = { style: id, part: Name } aus reference-data.js.
// Gibt es das dort nicht mehr, ist er ein ganz normaler Abschnitt ohne Hinweise. An Bausteinen ändert das Gerüst nie etwas.

import { MAX_BARS, contentBars } from './data.js';
import { soundOf } from './reference.js';
import { STYLES } from './reference-data.js';

// { style, part } mit den ganzen Einträgen aus der Referenz, oder null.
export function planOf(section) {
  const style = section?.plan && STYLES.find((s) => s.id === section.plan.style);
  const part = style?.sections.find((p) => p.name === section.plan.part);
  return part ? { style, part } : null;
}

// Alle Sounds des Stils, immer in derselben Reihenfolge: [{ id, name, color, on: spielt in diesem Teil }].
export const planSounds = ({ style, part }) => style.rows.map(({ id }) => {
  const { name, color } = soundOf(id);
  return { id, name, color, on: part.rows.includes(id) };
});

// Was sich von einem Teil zum nächsten ändert, als Namen: { add, drop }.
export function planStep(plan, next) {
  const names = (p) => planSounds(p).filter((s) => s.on).map((s) => s.name);
  const a = names(plan), b = names(next);
  return { add: b.filter((n) => !a.includes(n)), drop: a.filter((n) => !b.includes(n)) };
}

// Die Teile eines Stils mit ihrer Länge. short: halb so lang.
export const partsOf = (style, short) => style.sections.map((part) => ({ part, bars: short ? Math.max(1, Math.round(part.bars / 2)) : part.bars }));

// Erster freier Takt hinter allem, was im Song liegt, auf 4 Takte gerundet.
export const barBehind = (song) => Math.ceil(contentBars(song) / 4) * 4;

export const isEmpty = (song) => !contentBars(song) && !Object.keys(song.bausteine).length;

// Abschnitte ab Takt `from` anlegen. Welche schon dort liegen, werden ersetzt, davor bleibt alles.
export function insertScaffold(song, style, { short, from }) {
  const kept = song.sections.filter((s) => s.from < from);
  if (kept.length) kept.at(-1).to = Math.min(kept.at(-1).to, from);
  let at = from;
  for (const { part, bars } of partsOf(style, short)) {
    const to = Math.min(MAX_BARS, at + bars);
    if (to <= at) break;
    kept.push({ name: part.name, from: at, to, ...(part.color && { color: part.color }), plan: { style: style.id, part: part.name } });
    at = to;
  }
  song.sections = kept;
}

export const hasScaffold = (song) => song.sections.some(planOf);

// Alle Abschnitte aus dem Gerüst weg, selbst angelegte bleiben.
export function removeScaffold(song) { song.sections = song.sections.filter((s) => !s.plan); }

// Nur die Hinweise weg, die Abschnitte bleiben.
export function dropPlans(song) { for (const s of song.sections) delete s.plan; }

// Der Abschnitt wurde zu einem anderen Teil umbenannt („Pause“): Die Hinweise passen sich an.
export function replan(section, name) {
  const style = section.plan && STYLES.find((s) => s.id === section.plan.style);
  if (!style) return;
  const part = style.sections.find((p) => p.name === name) || style.sections.find((p) => p.name.startsWith(name));
  if (part) section.plan = { style: style.id, part: part.name }; else delete section.plan;
}
