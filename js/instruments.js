import { DRUM_VARIANTS, PLAYED_INSTRUMENTS, SYNTH_VARIANTS } from './library.js';
import { KITS, playsNotes } from './kits.js';
import { combineTunes, lengthFactor } from './tune.js';

// Alle Klänge, die das Drum-Raster kennt: die festen (core) und die Varianten aus der Sound-Bibliothek.
// Die festen sind in jedem Song da. Eine Variante kommt erst dazu, wenn man sie in den Song nimmt.
// peak und decay beschreiben nur, wie der Klang in der Mini-Vorschau aussieht
// (wie laut er anfängt und wie schnell er abklingt). cat ist das Fach in der Sound-Bibliothek.
const DRUM_ORDER = ['kick', 'clap', 'snare', 'hat', 'perc'];
export const DRUMS = [
  { id: 'kick',    cat: 'kick', core: true, name: 'Kick',          peak: 1.0,  decay: 7, tip: 'Rund und kräftig, der Allrounder.' },
  { id: 'hardkick', cat: 'kick', core: true, name: 'Hard-Kick',    peak: 1.0,  decay: 9, tip: 'Harter Schlag, danach rollt ein tiefes Grollen bis zum nächsten Beat.' },
  { id: 'gabber',  cat: 'kick', core: true, name: 'Gabber-Kick',   peak: 1.0,  decay: 11, tip: 'Stark verzerrt und lang, typisch für Gabber.' },
  { id: 'clap',    cat: 'clap', core: true, name: 'Clap',          peak: 0.7,  decay: 3, tip: 'Klatschen mit kurzem Nachklang.' },
  { id: 'snare',   cat: 'snare', core: true, name: 'Snare',        peak: 0.65, decay: 3, tip: 'Normale Snare, nicht zu hart.' },
  { id: 'hat',     cat: 'hat', group: 'closed', core: true, name: 'Hi-Hat',         peak: 0.4,  decay: 1.2, tip: 'Kurz und metallisch.' },
  { id: 'openhat', cat: 'hat', group: 'open', core: true, name: 'Offene Hi-Hat',  peak: 0.5,  decay: 5, tip: 'Klingt nach. Unter „Edit“ kannst du sie von der nächsten geschlossenen abschneiden lassen.' },
  ...DRUM_VARIANTS,
].sort((a, b) => DRUM_ORDER.indexOf(a.cat) - DRUM_ORDER.indexOf(b.cat));
export const DRUM_BY_ID = Object.fromEntries(DRUMS.map((d) => [d.id, d]));

// Die Klänge, die im offenen Song eine Drum-Zeile haben können. Eine Zeile im Raster = ein Klang.
// Wird beim Laden eines Songs angepasst (siehe setSongSounds).
export const INSTRUMENTS = DRUMS.filter((d) => d.core);

// Klangfarben für Bass- und Synth-Bausteine. Statt Noten gibt es nur "höher" und "tiefer":
// 0 ist der Grundton, +12 ist derselbe Ton eine Etage höher, −12 eine Etage tiefer.
// root = Frequenz des Grundtons in Hz. Alle Klangfarben haben denselben Grundton (A),
// nur in einer anderen Lage, damit Bass und Synth immer zusammenpassen.
// color = Farbe der Klangfarbe im Ton-Raster, damit man mehrere in einem Baustein auseinanderhält.
// core = steht immer in der Auswahl „Hinzufügen“ und im Mixer. Varianten aus der Bibliothek nur, wenn der Song sie benutzt.
// Hinter den eingebauten stehen die selbst gespeicherten (custom) des offenen Songs (siehe setSongSounds).
export const SYNTHS = [
  { id: 'rumble', type: 'bass', core: true,  name: 'Rumble-Bass', color: '#ff8c42', root: 55,  tip: 'Tiefes, verzerrtes Grollen zwischen den Kicks. Typisch für Hardtechno.' },
  { id: 'hardbass', type: 'bass', core: true, name: 'Hard-Bass',  color: '#ff3d6e', root: 55,  tip: 'Voll auf die Zwölf: harter Schlag am Anfang, dann brutal verzerrter Bass mit viel Druck.' },
  { id: 'sub',    type: 'bass', core: true,  name: 'Sub-Bass',    color: '#4aa8ff', root: 55,  tip: 'Ganz weicher, tiefer Bass. Man spürt ihn mehr, als man ihn hört.' },
  { id: 'acid',   type: 'bass', core: true,  name: 'Acid',        color: '#a4e22e', root: 110, tip: 'Quietschender, zwitschernder Synth-Bass. Klingt am besten mit vielen kurzen Tönen.' },
  { id: 'hoover', type: 'synth', group: 'long', core: true, name: 'Hoover',      color: '#b48cff', root: 220, tip: 'Der fette, schräge Rave-Sound aus Gabber und Hardcore. Gut mit langen Tönen.' },
  { id: 'stab',   type: 'synth', group: 'chord', core: true, name: 'Rave-Stab',   color: '#ffe14d', root: 220, tip: 'Kurzer, harter Akkord-Schlag. Ein Klick klingt gleich nach mehreren Tönen.' },
  // Echte Aufnahmen, siehe piano.js.
  { id: 'syn_grand', cat: 'inst', type: 'synth', group: 'keys', core: true, piano: true, name: 'Piano', color: '#5b7cff', root: 220, tip: 'Ein echter Flügel. Für Melodien und Akkorde, im Break ganz allein oder hart über dem Beat.' },
  ...SYNTH_VARIANTS,
  ...PLAYED_INSTRUMENTS,
];
export const SYNTH_BY_ID = Object.fromEntries(SYNTHS.map((s) => [s.id, s]));
const BUILT_IN_SYNTHS = [...SYNTHS];

// Selbst angepasste Sounds: { id, base: eingebauter Sound, tune: Klang-Regler }. Bei Klang-Dateien fehlt base, sie haben eigene Daten.
// Im Baukasten gebaute haben statt base ihren Baukasten (kit) und dessen Werte (params), siehe kits.js.
// note: 'bass' oder 'synth' bei einer Klang-Datei, die wie ein Bass oder Synth auf Tönen gespielt wird (aus einem im Labor gemacht).
const customs = new Map();
export function registerCustom({ id, base, tune, kit, params, note }) { if (base || tune || kit || note) customs.set(id, { base, tune, kit, params, note }); else customs.delete(id); }

// Woraus wird ein Sound gemacht? Gibt den eingebauten Sound (oder die Klang-Datei, oder kit und params) und die zusammengezählten Regler zurück.
export function sourceOf(id, tune) {
  const own = customs.get(id);
  return own ? { id: own.base || id, tune: combineTunes(own.tune, tune), kit: own.kit, params: own.params } : { id, tune };
}

// Ist es eine Klang-Datei, die auf Tönen gespielt wird? Ihre Länge steht fest, höher heißt schneller.
export const isFileNote = (id) => !!customs.get(id)?.note;

// Hi-Hats aus dem Baukasten: bis zu dieser Länge (Sekunden) gelten sie als geschlossen, danach als offen. Noch längere sind Becken.
export const HAT_CLOSED = 0.12, HAT_OPEN = 0.6;

// Ist das eine offene Hi-Hat, die von der nächsten geschlossenen abgeschnitten wird?
export function isOpenHat(id, tune) {
  const src = sourceOf(id, tune), def = DRUM_BY_ID[src.id], made = src.kit ? src : def;
  if (made?.kit) {
    const sec = made.kit === 'hat' ? (made.params.len / 1000) * lengthFactor(src.tune) : 0;
    return sec > HAT_CLOSED && sec <= HAT_OPEN;
  }
  return src.id === 'openhat' || def?.params?.choke === 'open';
}

// Wird der Sound als Ton gespielt (Bass, Synth) und nicht als Drum-Schlag?
export const isSynth = (id) => {
  if (isFileNote(id)) return true;
  const src = sourceOf(id);
  return src.kit ? playsNotes(src.kit) : !!SYNTH_BY_ID[src.id];
};

// Ein Bass oder Synth aus dem Baukasten hat keinen eingebauten als Vorlage. Die Farbe kommt aus der Kennung,
// damit man mehrere im Ton-Raster auseinanderhält und jeder seine behält.
const KIT_COLORS = ['#5ad1ff', '#ff9ecb', '#9dff8a', '#ffc46b', '#c3a6ff', '#ff8a80', '#5fe3b8', '#e8e27a'];
export function kitSynth(id, kit) {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const bass = KITS[kit]?.cat === 'bass';
  return { type: bass ? 'bass' : 'synth', color: KIT_COLORS[h % KIT_COLORS.length], root: bass ? 55 : 220, tip: 'Selbst gebaut.' };
}

// Töne, die immer gut zusammen klingen (eine dunkle Tonleiter, passt zu Techno).
// Wird im Editor als "Nur passende Töne" angeboten, damit man nichts über Musiktheorie wissen muss.
const GOOD = [0, 2, 3, 5, 7, 8, 10];
export function isGoodPitch(p) { return GOOD.includes(((p % 12) + 12) % 12); }

// Bibliotheks-Drums und eigene Samples, die der offene Song benutzt, können im Drum-Raster eine Zeile bekommen.
// INSTRUMENTS wird dafür beim Laden eines Songs angepasst; alles, was über INSTRUMENTS läuft
// (Raster, Sound-Ebene, Mixer, Abspielen), kennt die Sounds dadurch automatisch.
// ids: Varianten aus DRUMS, samples: eigene Sounds, also Klang-Dateien und selbst angepasste (stehen immer hinten).
// Angepasste Bässe und Synths kommen zu SYNTHS statt ins Drum-Raster.
let songSounds = [[], []];
export const currentSongSounds = () => songSounds;
export function setSongSounds(ids, samples) {
  songSounds = [ids, samples];
  for (const s of SYNTHS.splice(BUILT_IN_SYNTHS.length)) delete SYNTH_BY_ID[s.id];
  INSTRUMENTS.length = 0;
  INSTRUMENTS.push(...DRUMS.filter((d) => d.core || ids.includes(d.id)));
  for (const s of samples) {
    registerCustom(s);
    if (isSynth(s.id)) {
      const like = s.note ? { ...kitSynth(s.id), type: s.note, tip: 'Im Labor gemacht.', file: true, lab: s.lab } : s.kit ? kitSynth(s.id, s.kit) : SYNTH_BY_ID[s.base];
      const syn = { ...like, id: s.id, name: s.name, ...(s.color && { color: s.color }), core: false, custom: true };
      SYNTHS.push(syn);
      SYNTH_BY_ID[s.id] = syn;
    } else INSTRUMENTS.push({ id: s.id, name: s.name, peak: s.peak, decay: s.decay, color: s.color, sample: true });
  }
}
