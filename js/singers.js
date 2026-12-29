// Echte Sängerinnen für den Synth-Baukasten (Regler „Echt“): kurze Aufnahmen gesungener Vokale.
// Piepsig werden sie wie früher auf den Rave-Platten: tiefer gesungen, dann schneller abgespielt. Dadurch wird auch das Zittern der Stimme schneller.
// Woher sie kommen und was beim Veröffentlichen gilt, steht in samples/voice/QUELLE.txt.

const RATE = 44100;
const LOOP = 0.75;   // Sekunden. Ab hier ist jede Aufnahme eine nahtlose Schleife, damit Töne beliebig lang werden können
const EDGE = 0.04;   // MP3 verschiebt alles um ein paar Hundertstel. Die Schleife fängt deshalb etwas später an, dahinter ist Platz
// Mundstellungen von links nach rechts: Aufnahmen als [gesungener Ton als MIDI-Nummer,
// so viel daneben in Hundertstel Halbtönen, Länge der Schleife in Werten].
const MOUTHS = [
  ['oo', [[60, 0, 102669], [64, 8, 95592], [68, -13, 107275], [72, 12, 108423], [76, 5, 94332]]],
  ['ah', [[60, -4, 107618], [64, 14, 93877], [68, 0, 98609], [72, 16, 101752], [76, 9, 104076]]],
  ['ee', [[60, 20, 86324], [64, 24, 99057], [68, -15, 96775], [72, 0, 87276], [76, -4, 102137]]],
];

const takes = new Map(); // 'ah60' -> Float32Array

async function load() {
  const ctx = new OfflineAudioContext(1, 1, RATE);
  const files = MOUTHS.flatMap(([name, notes]) => notes.map(([midi]) => name + midi));
  const all = await Promise.all(files.map(async (id) => {
    const res = await fetch(new URL(`../samples/voice/${id}.mp3`, import.meta.url));
    if (!res.ok) throw new Error(`${id}: ${res.status}`);
    return [id, (await ctx.decodeAudioData(await res.arrayBuffer())).getChannelData(0)];
  }));
  for (const [id, data] of all) takes.set(id, data);
}

// Fertig, sobald die Aufnahmen da sind. Fehlen sie (offline), singt weiter die berechnete Stimme.
export const singersLoaded = globalThis.OfflineAudioContext
  ? load().catch((err) => console.warn('Die gesungenen Stimmen fehlen:', err)) : Promise.resolve();
export const haveSingers = () => takes.size > 0;

// Mehrere Töne gleichzeitig singen. voices: [Tonhöhe mal, Lautstärke], note: Grundton in Hz, high: „Piepsig“ und mouth: „Uuh / Aah / Iih“, beide 0 bis 1.
// bends: Tonhöhe mal, ein Wert pro block.
export function singReal(count, rate, { voices, note, high, mouth, bends, block }) {
  const out = new Float32Array(count);
  const at = mouth * (MOUTHS.length - 1), a = Math.min(MOUTHS.length - 2, Math.floor(at)), mix = at - a;
  const mouths = [[MOUTHS[a], Math.cos((mix * Math.PI) / 2)], [MOUTHS[a + 1], Math.sin((mix * Math.PI) / 2)]].filter(([, level]) => level > 0.01);
  voices.forEach(([mul, level], v) => {
    const midi = 69 + 12 * Math.log2((note * mul) / 440), sung = midi - 12 * high;
    for (const [[name, notes], share] of mouths) {
      const [from, off, loop] = notes.reduce((best, n) => (Math.abs(n[0] - sung) < Math.abs(best[0] - sung) ? n : best));
      const d = takes.get(name + from), speed = (Math.pow(2, (midi - from - off / 100) / 12) * RATE) / rate;
      const end = (LOOP + EDGE) * RATE + loop, gain = level * share;
      let pos = v * 0.011 * RATE; // jede Stimme setzt ein bisschen woanders ein, sonst pfeifen gleiche gegeneinander
      for (let i = 0, step = 0; i < count; i++) {
        if (i % block === 0) step = speed * bends[i / block];
        const k = pos | 0, f = pos - k;
        // Weiche Kurve durch vier Werte, damit hohe Töne nicht kratzen.
        const x0 = d[k ? k - 1 : 0], x1 = d[k], x2 = d[k + 1], x3 = d[k + 2];
        out[i] += gain * (x1 + 0.5 * f * (x2 - x0 + f * (2 * x0 - 5 * x1 + 4 * x2 - x3 + f * (3 * (x1 - x2) + x3 - x0))));
        pos += step;
        while (pos >= end) pos -= loop;
      }
    }
  });
  return out;
}
