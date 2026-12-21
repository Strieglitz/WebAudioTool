// Die Klänge, die es im Drum-Raster gibt. Eine Zeile im Raster = ein Klang.
// peak und decay beschreiben nur, wie der Klang in der Mini-Vorschau aussieht
// (wie laut er anfängt und wie schnell er abklingt).

export const INSTRUMENTS = [
  { id: 'kick',    name: 'Kick',          peak: 1.0,  decay: 7 },
  { id: 'hardkick', name: 'Hard-Kick',    peak: 1.0,  decay: 9 },
  { id: 'gabber',  name: 'Gabber-Kick',   peak: 1.0,  decay: 11 },
  { id: 'clap',    name: 'Clap',          peak: 0.7,  decay: 3 },
  { id: 'snare',   name: 'Snare',         peak: 0.65, decay: 3 },
  { id: 'hat',     name: 'Hi-Hat',        peak: 0.4,  decay: 1.2 },
  { id: 'openhat', name: 'Offene Hi-Hat', peak: 0.5,  decay: 5 },
];

// Klangfarben für Bass- und Synth-Bausteine. Statt Noten gibt es nur "höher" und "tiefer":
// 0 ist der Grundton, +12 ist derselbe Ton eine Etage höher, −12 eine Etage tiefer.
// root = Frequenz des Grundtons in Hz. Alle Klangfarben haben denselben Grundton (A),
// nur in einer anderen Lage, damit Bass und Synth immer zusammenpassen.
// color = Farbe der Klangfarbe im Ton-Raster, damit man mehrere in einem Baustein auseinanderhält.
export const SYNTHS = [
  { id: 'rumble', type: 'bass',  name: 'Rumble-Bass', symbol: '🌋', color: '#ff8c42', root: 55,  tip: 'Tiefes, verzerrtes Grollen zwischen den Kicks. Typisch für Hardtechno.' },
  { id: 'hardbass', type: 'bass', name: 'Hard-Bass',  symbol: '💥', color: '#ff3d6e', root: 55,  tip: 'Voll auf die Zwölf: harter Schlag am Anfang, dann brutal verzerrter Bass mit viel Druck.' },
  { id: 'sub',    type: 'bass',  name: 'Sub-Bass',    symbol: '🌊', color: '#4aa8ff', root: 55,  tip: 'Ganz weicher, tiefer Bass. Man spürt ihn mehr, als man ihn hört.' },
  { id: 'acid',   type: 'bass',  name: 'Acid',        symbol: '🧪', color: '#a4e22e', root: 110, tip: 'Quietschender, zwitschernder Synth-Bass. Klingt am besten mit vielen kurzen Tönen.' },
  { id: 'hoover', type: 'synth', name: 'Hoover',      symbol: '🌀', color: '#b48cff', root: 220, tip: 'Der fette, schräge Rave-Sound aus Gabber und Hardcore. Gut mit langen Tönen.' },
  { id: 'stab',   type: 'synth', name: 'Rave-Stab',   symbol: '⚡', color: '#ffe14d', root: 220, tip: 'Kurzer, harter Akkord-Schlag. Ein Klick klingt gleich nach mehreren Tönen.' },
];
export const SYNTH_BY_ID = Object.fromEntries(SYNTHS.map((s) => [s.id, s]));

export const PITCH_MIN = -12;
export const PITCH_MAX = 12;
// Töne, die immer gut zusammen klingen (eine dunkle Tonleiter, passt zu Techno).
// Wird im Editor als "Nur passende Töne" angeboten, damit man nichts über Musiktheorie wissen muss.
const GOOD = [0, 2, 3, 5, 7, 8, 10];
export function isGoodPitch(p) { return GOOD.includes(((p % 12) + 12) % 12); }

// Eigene Samples eines Songs stehen hinter den festen Klängen und können im Drum-Raster eine Zeile bekommen.
// INSTRUMENTS wird dafür beim Laden eines Songs angepasst; alles, was über INSTRUMENTS läuft
// (Raster, Sound-Ebene, Mixer, Abspielen), kennt die Samples dadurch automatisch.
export function setSampleSounds(samples) {
  for (let i = INSTRUMENTS.length - 1; i >= 0; i--) if (INSTRUMENTS[i].sample) INSTRUMENTS.splice(i, 1);
  for (const s of samples || []) INSTRUMENTS.push({ id: s.id, name: s.name, peak: s.peak, decay: s.decay, sample: true });
}

export function currentSamples() {
  return INSTRUMENTS.filter((i) => i.sample).map(({ id, name, peak, decay }) => ({ id, name, peak, decay }));
}
