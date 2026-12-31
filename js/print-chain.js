// Eine Kette über einem Baustein ausrechnen, ohne Browser drumherum. Läuft im Hintergrund (print-worker.js) oder, wenn das nicht geht, direkt.

import { LabRun, newLink } from './lab-fx.js';

const POINTS = 600;    // so fein sind die Bilder der Wellen
const PEEK_SEC = 2.5;  // so viel vom Klang zeigen die kleinen Bilder im Regal
const PEEK_POINTS = 72;

// Kleines Bild vom Anfang eines Klangs: für jeden Punkt das Tiefste und das Höchste. drawWave() malt es wie einen ganzen Klang.
function sketch(d, length, points) {
  const out = new Float32Array(points * 2);
  for (let k = 0; k < points; k++) {
    let lo = 0, hi = 0;
    for (let i = Math.floor((k * length) / points), to = Math.min(d.length, Math.ceil(((k + 1) * length) / points)); i < to; i++) { if (d[i] < lo) lo = d[i]; else if (d[i] > hi) hi = d[i]; }
    out[k * 2] = lo;
    out[k * 2 + 1] = hi;
  }
  return out;
}

// source: LabRun von vorhin oder { sides, spare, rate, tempo, span }. Gibt den LabRun zum Merken zurück und das Ergebnis:
// { sides, waves: ein Bild pro Stelle in der Kette, an erster Stelle ohne Effekte }.
export async function chainOf(source, chain) {
  let run = source;
  if (!(source instanceof LabRun)) {
    const { sides, spare, rate, tempo, span } = source, { length } = sides[0];
    run = new LabRun({ sampleRate: rate, length, duration: length / rate, numberOfChannels: 2, getChannelData: (c) => sides[c] }, tempo, { span, spare, most: length / rate + 40 });
  }
  const stages = await run.stages(chain);
  return { run, done: { sides: run.mixed(stages.at(-1)), waves: stages.map(({ sides: [d] }) => sketch(d, run.block.span, POINTS)) } };
}

// So klänge jeder dieser Effekte dahinter: one({ id, before, after }) kommt für jeden einzeln.
export async function peeksOf(run, chain, ids, one, stopped = () => false) {
  const stage = (await run.stages(chain)).at(-1), length = Math.min(run.block.span, Math.round(PEEK_SEC * run.rate));
  const before = sketch(stage.sides[0], length, PEEK_POINTS);
  for (const id of ids) {
    await new Promise((r) => setTimeout(r));
    if (stopped()) return;
    one({ id, before, after: sketch(run.peek(stage, newLink(id), PEEK_SEC).sides[0], length, PEEK_POINTS) });
  }
}
