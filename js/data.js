// Beispiel-Song für Schritt 1.
// Noch kein Klang: nur Daten, damit die Zeitleiste etwas zum Anzeigen hat.
//
// Zeit wird in Schlägen gemessen. 4 Schläge sind 1 Takt.
// Ein Baustein ist eine wiederverwendbare Einheit mit Name, Farbe, Symbol,
// Länge und einer Lautstärke-Kurve (Werte von 0 bis 1, gleichmäßig über die Länge verteilt).
// Ein Clip ist eine Referenz auf einen Baustein an einer Stelle in einer Spur.

export const BEATS_PER_BAR = 4;

// Hilfsfunktionen, um Lautstärke-Kurven zu erzeugen.
const RES = 64; // Punkte pro Takt

function hits(bars, perBar, decay, peak = 1) {
  // Kurze Schläge, z. B. Kick oder Hi-Hat: schnell laut, dann abklingend.
  const n = bars * RES;
  const step = RES / perBar;
  return Array.from({ length: n }, (_, i) => peak * Math.exp(-(i % step) / decay));
}

function offbeat(bars, peak = 0.6) {
  // Schläge genau zwischen den Kicks.
  const n = bars * RES;
  const step = RES / 4;
  return Array.from({ length: n }, (_, i) => {
    const p = (i + step / 2) % step;
    return peak * Math.exp(-p / 1.5);
  });
}

function swell(bars, shape = 'hill') {
  // Flächen: leise, dann laut, dann wieder leise (oder nur ansteigend).
  const n = bars * RES;
  return Array.from({ length: n }, (_, i) => {
    const t = i / (n - 1);
    if (shape === 'rise') return 0.08 + 0.92 * t * t;
    if (shape === 'fall') return Math.pow(1 - t, 1.6);
    return Math.sin(Math.PI * t) ** 1.3;
  });
}

function pulse(bars, perBar, sustain) {
  // Töne, die eine Weile gehalten werden, z. B. Bass oder Lead.
  const n = bars * RES;
  const step = RES / perBar;
  return Array.from({ length: n }, (_, i) => {
    const p = (i % step) / step;
    return p < sustain ? 0.95 - 0.35 * (p / sustain) : 0.05;
  });
}

function roll(bars) {
  // Trommelwirbel, der immer dichter und lauter wird.
  const n = bars * RES;
  return Array.from({ length: n }, (_, i) => {
    const t = i / n;
    const perBar = 4 + Math.floor(t * 4) * 4; // 4, 8, 12, 16 pro Takt
    const step = RES / perBar;
    return (0.25 + 0.75 * t) * Math.exp(-(i % step) / 1.2);
  });
}

function voice(bars) {
  const n = bars * RES;
  return Array.from({ length: n }, (_, i) => {
    const t = i / n;
    if (t > 0.55) return 0.02;
    return 0.85 * Math.sin(Math.PI * (t / 0.55)) * (0.75 + 0.25 * Math.sin(t * 60));
  });
}

export const bausteine = {
  bumm:   { name: 'Bumm',        symbol: '🥁', color: '#ff4d6d', bars: 1, curve: hits(1, 4, 6) },
  hihat:  { name: 'Hi-Hat',      symbol: '✨', color: '#ffd166', bars: 1, curve: offbeat(1) },
  rolle:  { name: 'Wirbel',      symbol: '🌀', color: '#f78c6b', bars: 4, curve: roll(4) },
  crash:  { name: 'Crash',       symbol: '💥', color: '#ffe8a3', bars: 2, curve: swell(2, 'fall') },
  grollen:{ name: 'Bass-Grollen',symbol: '🌋', color: '#06d6a0', bars: 2, curve: pulse(2, 8, 0.7) },
  hoover: { name: 'Hoover',      symbol: '🚀', color: '#4cc9f0', bars: 4, curve: pulse(4, 2, 0.85) },
  pad:    { name: 'Nebel',       symbol: '☁️', color: '#9b8cff', bars: 8, curve: swell(8) },
  anlauf: { name: 'Anlauf',      symbol: '📈', color: '#c77dff', bars: 8, curve: swell(8, 'rise') },
  hey:    { name: 'Hey!',        symbol: '🎤', color: '#f15bb5', bars: 1, curve: voice(1) },
};

export const tracks = [
  { id: 'drums', name: 'Drums',  symbol: '🥁' },
  { id: 'perc',  name: 'Extras', symbol: '✨' },
  { id: 'bass',  name: 'Bass',   symbol: '🌋' },
  { id: 'synth', name: 'Synth',  symbol: '🎹' },
  { id: 'voice', name: 'Stimme', symbol: '🎤' },
];

// Abschnitte des Songs, in Takten. Nur zur Orientierung oben in der Zeitleiste.
export const sections = [
  { name: 'Intro',   from: 0,  to: 16 },
  { name: 'Aufbau',  from: 16, to: 32 },
  { name: 'Drop',    from: 32, to: 64 },
  { name: 'Pause',   from: 64, to: 80 },
  { name: 'Drop 2',  from: 80, to: 112 },
  { name: 'Outro',   from: 112, to: 128 },
];

export const songBars = 128;

// Clips erzeugen: "wiederhole Baustein X in Spur Y von Takt a bis Takt b".
const clips = [];
function repeat(track, baustein, fromBar, toBar) {
  const len = bausteine[baustein].bars;
  for (let bar = fromBar; bar + len <= toBar; bar += len) {
    clips.push({ track, baustein, start: bar * BEATS_PER_BAR });
  }
}
function once(track, baustein, bar) {
  clips.push({ track, baustein, start: bar * BEATS_PER_BAR });
}

// Intro
repeat('drums', 'bumm', 0, 28);
repeat('perc', 'hihat', 8, 28);
repeat('synth', 'pad', 0, 16);
// Aufbau
repeat('bass', 'grollen', 16, 30);
once('synth', 'anlauf', 24);
once('perc', 'rolle', 28);
once('voice', 'hey', 31);
// Drop
once('perc', 'crash', 32);
repeat('drums', 'bumm', 32, 64);
repeat('perc', 'hihat', 34, 64);
repeat('bass', 'grollen', 32, 64);
repeat('synth', 'hoover', 32, 64);
once('voice', 'hey', 47);
once('voice', 'hey', 63);
// Pause
repeat('synth', 'pad', 64, 72);
repeat('perc', 'hihat', 72, 76);
once('synth', 'anlauf', 72);
once('perc', 'rolle', 76);
once('voice', 'hey', 79);
// Drop 2
once('perc', 'crash', 80);
repeat('drums', 'bumm', 80, 112);
repeat('perc', 'hihat', 82, 112);
repeat('bass', 'grollen', 80, 112);
repeat('synth', 'hoover', 80, 112);
once('voice', 'hey', 95);
once('voice', 'hey', 111);
// Outro
repeat('drums', 'bumm', 112, 124);
repeat('perc', 'hihat', 112, 120);
repeat('synth', 'pad', 112, 128);

export { clips };
