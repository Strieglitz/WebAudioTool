// Misst einen Song im Hintergrund aus (siehe analyze.js), damit die Seite dabei nicht stehen bleibt.
// Den ersten, langen Durchgang merkt er sich. Ein anderes Tempo von Hand geht danach schnell.

import { listen, onRaster } from './analyze.js';

let heard = null;

onmessage = ({ data: { job, song, fix } }) => {
  const report = (from, to) => (x) => postMessage({ job, progress: from + x * (to - from) });
  try {
    if (song) heard = listen(song, report(0, 0.7));
    postMessage({ job, done: onRaster(heard, fix, song ? report(0.7, 1) : report(0, 1)) });
  } catch (err) { postMessage({ job, error: String(err?.message || err) }); }
};
