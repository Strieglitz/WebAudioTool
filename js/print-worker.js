// Rechnet Effekt-Ketten von Bausteinen neben dem Rest vom Tool (siehe prints.js). So bleibt beim Drehen an einem Regler nichts stehen
// und das Abspielen kommt nie aus dem Takt. Der Klang ohne Kette wird mitgeschickt und die letzten paar gemerkt.

import { chainOf, peeksOf } from './print-chain.js';

const KEEP = 3; // so viele Bausteine bleiben mit ihren Zwischenständen im Speicher
const known = new Map(); // Kennung vom Klang ohne Kette -> LabRun
let peeking = 0;

onmessage = async ({ data: { job, source, key, chain, peek } }) => {
  try {
    if (peek) {
      const mine = ++peeking, run = known.get(key);
      if (run) await peeksOf(run, chain, peek, (one) => postMessage({ job, one }), () => mine !== peeking);
      postMessage({ job, done: null });
      return;
    }
    if (!source && !known.has(key)) { postMessage({ job, lost: true }); return; }
    const { run, done } = await chainOf(known.get(key) || source, chain);
    known.delete(key);
    known.set(key, run);
    for (const old of known.keys()) { if (known.size <= KEEP) break; known.delete(old); }
    postMessage({ job, done }, done.sides.map((d) => d.buffer));
  } catch (err) { postMessage({ job, error: String(err?.message || err) }); }
};
