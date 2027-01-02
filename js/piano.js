// Das Klavier: echte Aufnahmen eines Steinway-Flügels, jeder vierte Halbton. Die Töne dazwischen werden aus dem nächsten schneller oder langsamer abgespielt.
// Woher sie kommen, steht in samples/piano/QUELLE.txt. Sie sind CC0, man muss also niemanden nennen.

import { soloLoaded } from './solo.js';
import { openTakes, playTakes } from './takes.js';

const RELEASE = 0.22; // Sekunden. So schnell verstummt ein Ton, wenn die Taste losgelassen wird
const GAIN = 1.8;     // so laut wie die anderen Synths
// Je Aufnahme: [Ton als MIDI-Nummer, so viel daneben in Hundertstel Halbtönen, Anfang in der Datei, Länge].
const TAKES = [
  [32, -21, 8000, 308700], [36, -11, 319700, 308700], [40, -5, 631400, 308700], [44, -10, 943100, 308700], [48, 1, 1254800, 308700],
  [52, 2, 1566500, 286650], [56, -2, 1856150, 286650], [60, -1, 2145800, 264600], [64, -4, 2413400, 264600], [68, -2, 2681000, 264600],
  [72, -3, 2948600, 220500], [76, 3, 3172100, 198450], [80, -2, 3373550, 176400], [84, -3, 3552950, 132300], [88, 6, 3688250, 110250],
  [92, 3, 3801500, 97020], [96, 14, 3901520, 88200], [100, 5, 3992720, 70560], [104, 9, 4066280, 61739],
];

let takes = null; // [{ midi, at, sides: [links, rechts] }], siehe playTakes()

async function load() {
  await soloLoaded; // nacheinander, sonst kommen beim Start alle Sounds später
  const cut = await openTakes('piano/piano');
  takes = TAKES.map(([at, off, from, length]) => ({ midi: at + off / 100, at, sides: cut(from, length) }));
}

// Fertig, sobald die Aufnahmen da sind. Fehlen sie (offline), spielt dafür das Rave-Piano.
export const pianoLoaded = globalThis.OfflineAudioContext
  ? load().catch((err) => console.warn('Die Klavier-Aufnahmen fehlen:', err)) : Promise.resolve();
export const havePiano = () => !!takes;

// Einen Ton spielen, gibt [links, rechts] zurück. pitch, stretch, dur und pace wie bei renderKit() in kits.js.
export const playPiano = (rate, pitch, stretch, dur, pace) => playTakes({ takes, release: RELEASE, gain: GAIN }, rate, 220 * pitch, stretch, dur, pace);
