// Die Klänge, die es im Drum-Raster gibt. Eine Zeile im Raster = ein Klang.
// peak und decay beschreiben nur, wie der Klang in der Mini-Vorschau aussieht
// (wie laut er anfängt und wie schnell er abklingt).

export const INSTRUMENTS = [
  { id: 'kick',    name: 'Kick',          peak: 1.0,  decay: 7 },
  { id: 'gabber',  name: 'Gabber-Kick',   peak: 1.0,  decay: 11 },
  { id: 'clap',    name: 'Clap',          peak: 0.7,  decay: 3 },
  { id: 'snare',   name: 'Snare',         peak: 0.65, decay: 3 },
  { id: 'hat',     name: 'Hi-Hat',        peak: 0.4,  decay: 1.2 },
  { id: 'openhat', name: 'Offene Hi-Hat', peak: 0.5,  decay: 5 },
];
