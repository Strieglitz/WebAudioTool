// Die eingebauten Varianten der Sound-Bibliothek. Ein Sound ist hier nur ein Rezept:
//   engine = welcher Klang-Bauplan aus sounds.js (kick, snare, clap, hat oder synth),
//   params = seine Werte (Tonhöhe, Länge, Härte …).
// Ein neuer Sound ist deshalb nur ein neuer Eintrag. Die ids stehen in gespeicherten Songs:
// eine id nie ändern oder löschen, und params nur ändern, wenn Songs damit auch anders klingen sollen.
//
// Die ersten, fest eingebauten Sounds (Kick, Clap, Acid …) stehen in instruments.js und haben eigene Funktionen in sounds.js.

import { AAAH, SINGERS_AH, SINGERS_UH, REAL_DRUMS, cleanParams } from './kits.js';

// Fächer der Bibliothek. Bass, Synth und Instrumente haben pro Klangfarbe eine eigene Farbe.
export const CATEGORIES = [
  { id: 'kick',  name: 'Kicks', color: '#ff6b85' },
  { id: 'snare', name: 'Snares', color: '#f78c6b' },
  { id: 'clap',  name: 'Claps', color: '#f15bb5' },
  { id: 'hat',   name: 'Hi-Hats & Becken', color: '#06d6a0' },
  { id: 'perc',  name: 'Percussion', color: '#e29578' },
  { id: 'bass',  name: 'Bässe' },
  { id: 'synth', name: 'Synths' },
  { id: 'inst',  name: 'Instrumente' },
];

// Zwischenüberschriften in den Fächern „Synths“ und „Instrumente“. Jeder Synth und jedes Instrument steht mit group in einer davon.
export const SYNTH_GROUPS = [
  { id: 'melody', name: 'Melodien' },
  { id: 'chord',  name: 'Stabs & Akkorde' },
  { id: 'long',   name: 'Lange Töne' },
  { id: 'fx',     name: 'Effekte & Krach' },
  { id: 'keys',    name: 'Tasten' },
  { id: 'guitar',  name: 'Gitarren & Gezupftes' },
  { id: 'strings', name: 'Streicher' },
  { id: 'winds',   name: 'Bläser' },
  { id: 'bells',   name: 'Glocken & Schlagwerk' },
];

// peak und decay: Form in der Mini-Vorschau, wie in instruments.js.
export const DRUM_VARIANTS = [
  // kit: statt mit einem Bauplan im Baukasten gemacht (kits.js), params sind dann dessen Regler.
  // from -> to: der Ton fällt in sweep Sekunden von from auf to Hz. hold: so lange bleibt er voll, len: dann ist er weg.
  // drive: Härte. dirtyTail: bleibt bis zum Ende verzerrt (sonst wird der Ausklang sauber). lp: Filter von, bis, in Sekunden.
  { id: 'kick_punch', cat: 'kick', name: 'Punch-Kick', tip: 'Kurz und trocken, viel Knack. Lässt Platz für den Bass.', peak: 1, decay: 4,
    engine: 'kick', params: { from: 260, to: 55, sweep: 0.06, hold: 0.02, len: 0.2, drive: 3, click: 0.8, gain: 1.08 } },
  { id: 'kick_deep', cat: 'kick', name: 'Deep-Kick', tip: 'Weich, rund und tief. Für ruhigeren Techno oder das Intro.', peak: 0.9, decay: 8,
    engine: 'kick', params: { from: 130, to: 44, sweep: 0.09, hold: 0.06, len: 0.5, drive: 1.2, click: 0.08, gain: 0.90 } },
  { id: 'kick_909', cat: 'kick', name: '909-Kick', tip: 'Der Klassiker aus dem Drumcomputer. Passt fast immer.', peak: 1, decay: 6,
    engine: 'kick', params: { from: 230, to: 50, sweep: 0.08, hold: 0.05, len: 0.36, drive: 1.8, click: 0.55, gain: 0.91 } },
  { id: 'kick_boom', cat: 'kick', name: 'Boom-Kick', tip: 'Langer, tiefer Bauch, der nachschwingt. Am besten mit viel Abstand setzen.', peak: 1, decay: 16,
    engine: 'kick', params: { from: 150, to: 41, sweep: 0.05, hold: 0.2, len: 1.1, drive: 1.5, click: 0.2, gain: 0.84 } },
  { id: 'kick_tek', cat: 'kick', name: 'Tek-Kick', tip: 'Schnell, hell und knallig, wie auf dem Teknival. Für Hardtech.', peak: 1, decay: 5,
    engine: 'kick', params: { from: 900, to: 62, sweep: 0.075, hold: 0.09, len: 0.24, drive: 6, lp: [9000, 1800, 0.1], click: 0.5, gain: 0.75 } },
  { id: 'kick_schranz', cat: 'kick', name: 'Schranz-Kick', tip: 'Dumpf, dreckig und mit Rauschen drin. Für harten, dunklen Techno.', peak: 1, decay: 6,
    engine: 'kick', params: { from: 300, to: 50, sweep: 0.07, hold: 0.1, len: 0.34, drive: 9, dirtyTail: true, noise: 0.35, lp: [3500, 500, 0.12], click: 0.5, gain: 0.76 } },
  { id: 'kick_raw', cat: 'kick', name: 'Raw-Kick', tip: 'Harter Schlag mit knurrendem Schwanz, wie im Rawstyle.', peak: 1, decay: 8,
    engine: 'kick', params: { from: 700, to: 55, sweep: 0.12, hold: 0.24, len: 0.42, drive: 14, dirtyTail: true, lp: [8000, 1300, 0.3], mid: [900, 9], click: 0.4, gain: 0.54 } },
  { id: 'kick_hardcore', cat: 'kick', name: 'Hardcore-Kick', tip: 'Der brutalste: komplett verzerrt und mit klarem Ton. Für Gabber ab 170 BPM.', peak: 1, decay: 7,
    engine: 'kick', params: { from: 480, to: 65, sweep: 0.05, hold: 0.22, len: 0.36, drive: 30, dirtyTail: true, lp: [9000, 4200, 0.2], mid: [1600, 6], click: 0.6, gain: 0.65 } },
  { id: 'kick_warm', cat: 'kick', name: 'Warm-Kick', tip: 'Rund und voll, fast ohne Klick. Für Techno, der nicht zischen soll.', peak: 1, decay: 8,
    kit: 'kick', params: cleanParams('kick', REAL_DRUMS.kick_warm) },
  { id: 'kick_druck', cat: 'kick', name: 'Druck-Kick', tip: 'Angezerrt und lang, schiebt von unten. Hart, aber nicht schrill.', peak: 1, decay: 9,
    kit: 'kick', params: cleanParams('kick', REAL_DRUMS.kick_druck) },

  // tone: Fell der Trommel (Ton von, bis in Hz, Länge, Lautstärke). hp/lp: Rauschen nur zwischen diesen Höhen. len, level: das Rauschen.
  { id: 'snare_tight', cat: 'snare', name: 'Tight-Snare', tip: 'Ganz kurz und trocken. Gut für schnelle Wirbel.', peak: 0.6, decay: 1.6,
    engine: 'snare', params: { tone: [260, 200, 0.06, 0.5], hp: 2200, len: 0.09, level: 0.7, gain: 1.07 } },
  { id: 'snare_909', cat: 'snare', name: '909-Snare', tip: 'Der Klassiker: knackig, mit hellem Rauschen.', peak: 0.65, decay: 3.2,
    engine: 'snare', params: { tone: [330, 185, 0.11, 0.6], hp: 1100, lp: 9000, len: 0.2, level: 0.6, gain: 1.12 } },
  { id: 'snare_fat', cat: 'snare', name: 'Fat-Snare', tip: 'Tief und dick, mit viel Bauch.', peak: 0.75, decay: 4.5,
    engine: 'snare', params: { tone: [240, 130, 0.2, 0.9], hp: 600, lp: 6500, len: 0.28, level: 0.55, drive: 2.5, gain: 0.61 } },
  { id: 'snare_noise', cat: 'snare', name: 'Noise-Snare', tip: 'Fast nur Rauschen, lang und zischend. Gut vor dem Drop.', peak: 0.6, decay: 6,
    engine: 'snare', params: { tone: [220, 180, 0.05, 0.2], hp: 2600, len: 0.42, level: 0.7, gain: 0.64 } },
  { id: 'snare_hard', cat: 'snare', name: 'Hardcore-Snare', tip: 'Verzerrt und laut, setzt sich gegen harte Kicks durch.', peak: 0.75, decay: 4,
    engine: 'snare', params: { tone: [420, 190, 0.16, 1], hp: 900, lp: 8000, len: 0.24, level: 0.9, drive: 9, gain: 0.36 } },
  { id: 'snare_rim', cat: 'snare', name: 'Rimshot', tip: 'Ein kurzes, hölzernes „Tock“. Gut für kleine Zwischenschläge.', peak: 0.5, decay: 1,
    engine: 'snare', params: { tone: [1750, 820, 0.045, 0.9], hp: 3000, len: 0.02, level: 0.4, drive: 2.5, gain: 0.81 } },
  { id: 'snare_warm', cat: 'snare', name: 'Warm-Snare', tip: 'Mehr Trommel, wenig Zischen. Nah an echten Snares.', peak: 0.65, decay: 3.4,
    kit: 'snare', params: cleanParams('snare', REAL_DRUMS.snare_warm) },
  { id: 'snare_punch', cat: 'snare', name: 'Punch-Snare', tip: 'Angezerrt mit Bauch. Kommt gegen harte Kicks an, ohne zu zischen.', peak: 0.7, decay: 4.2,
    kit: 'snare', params: cleanParams('snare', REAL_DRUMS.snare_punch) },

  // hits: so viele schnelle Schläge im Abstand gap. freq, q: Klangfarbe des Rauschens. len: Ausklang.
  // tail: [Lautstärke, Sekunden] fällt erst schnell auf diese Lautstärke, erst dann kommt der leise Ausklang. So bleibt der Schlag knackig.
  { id: 'clap_tight', cat: 'clap', name: 'Tight-Clap', tip: 'Kurz und trocken, ohne Nachklang.', peak: 0.6, decay: 1.8,
    engine: 'clap', params: { hits: 2, gap: 0.009, freq: 1700, q: 1.4, len: 0.1, gain: 1.38 } },
  { id: 'clap_909', cat: 'clap', name: '909-Clap', tip: 'Der klassische Techno-Clap.', peak: 0.7, decay: 3.5,
    engine: 'clap', params: { hits: 4, gap: 0.0095, freq: 1050, q: 1.8, len: 0.24, gain: 1.57 } },
  { id: 'clap_big', cat: 'clap', name: 'Big-Clap', tip: 'Kräftiger, tiefer Schlag mit leisem Raum dahinter.', peak: 0.7, decay: 3.5,
    engine: 'clap', params: { hits: 3, gap: 0.01, freq: 1000, q: 0.8, tail: [0.1, 0.07], len: 0.4, gain: 1.17 } },
  { id: 'clap_crowd', cat: 'clap', name: 'Crowd-Clap', tip: 'Mehrere Hände dicht hintereinander, breit und hell.', peak: 0.65, decay: 2.5,
    engine: 'clap', params: { hits: 5, gap: 0.006, freq: 1600, q: 0.6, tail: [0.12, 0.05], len: 0.2, gain: 0.81 } },
  { id: 'clap_hard', cat: 'clap', name: 'Hard-Clap', tip: 'Verzerrt und aggressiv. Für Hardtech und Gabber.', peak: 0.8, decay: 4,
    engine: 'clap', params: { hits: 3, gap: 0.011, freq: 1400, q: 1, len: 0.26, drive: 10, gain: 0.23 } },
  { id: 'clap_warm', cat: 'clap', name: 'Warm-Clap', tip: 'Vier Hände mit etwas Raum dahinter. Passt fast immer.', peak: 0.7, decay: 3.5,
    kit: 'clap', params: cleanParams('clap', REAL_DRUMS.clap_warm) },
  { id: 'clap_hall', cat: 'clap', name: 'Hall-Clap', tip: 'Klingt in einem großen Raum nach. Schön auf Beat 2 und 4.', peak: 0.7, decay: 4.5,
    kit: 'clap', params: cleanParams('clap', REAL_DRUMS.clap_hall) },

  // source: 'metal' (Drumcomputer) oder 'noise' (Rauschen). base: Tonhöhe des Metalls. bp/hp: wie hell.
  // choke: 'closed' schneidet eine offene Hi-Hat ab, 'open' lässt sich abschneiden.
  { id: 'hat_tight', cat: 'hat', name: 'Tight-Hat', tip: 'Extrem kurz und fein. Für schnelle Sechzehntel.', peak: 0.35, decay: 0.8,
    engine: 'hat', params: { source: 'metal', base: 52, bp: 11500, hp: 9000, len: 0.028, choke: 'closed', gain: 0.98 } },
  { id: 'hat_noise', cat: 'hat', name: 'Noise-Hat', tip: 'Zischt statt zu klingeln. Rau und hell.', peak: 0.4, decay: 1.2,
    engine: 'hat', params: { source: 'noise', hp: 8000, len: 0.06, choke: 'closed', gain: 0.27 } },
  { id: 'hat_dirty', cat: 'hat', name: 'Dirty-Hat', tip: 'Tiefer, blechern und verzerrt. Für dreckige Beats.', peak: 0.45, decay: 1.6,
    engine: 'hat', params: { source: 'metal', base: 33, bp: 5500, hp: 3500, len: 0.08, drive: 8, choke: 'closed', gain: 0.17 } },
  { id: 'hat_shaker', cat: 'hat', name: 'Shaker', tip: 'Weich geschüttelt, ohne harten Anfang. Macht Beats lockerer.', peak: 0.35, decay: 1.8,
    engine: 'hat', params: { source: 'noise', bp: 6500, hp: 4000, len: 0.11, attack: 0.03, gain: 0.22 } },
  { id: 'hat_open909', cat: 'hat', name: 'Offene 909-Hat', tip: 'Lang und zischend, für den Offbeat zwischen den Kicks.', peak: 0.5, decay: 6,
    engine: 'hat', params: { source: 'noise', metal: 0.5, base: 46, bp: 9500, hp: 6500, len: 0.38, choke: 'open', gain: 0.24 } },
  { id: 'hat_ride', cat: 'hat', name: 'Ride', tip: 'Klingelndes Becken, das durchläuft. Treibt den Drop an.', peak: 0.45, decay: 9,
    engine: 'hat', params: { source: 'metal', base: 74, bp: 7500, hp: 5200, len: 0.6, gain: 0.23 } },
  { id: 'hat_crash', cat: 'hat', name: 'Crash', tip: 'Großes Becken, klingt lange aus. Einmal auf den ersten Schlag vom Drop.', peak: 0.6, decay: 26,
    engine: 'hat', params: { source: 'noise', metal: 0.35, base: 61, bp: 6000, hp: 2800, len: 1.8, gain: 0.26 } },
  { id: 'hat_classic', cat: 'hat', name: 'Classic-Hat', tip: 'Etwas länger und voller, wie aus einem echten Drumcomputer.', peak: 0.4, decay: 2,
    kit: 'hat', params: cleanParams('hat', REAL_DRUMS.hat_classic) },
  { id: 'hat_crisp', cat: 'hat', name: 'Crisp-Hat', tip: 'Heller Tick mit Metall. Setzt sich im vollen Beat durch.', peak: 0.4, decay: 1.8,
    kit: 'hat', params: cleanParams('hat', REAL_DRUMS.hat_crisp) },
  { id: 'hat_openclassic', cat: 'hat', name: 'Classic offen', tip: 'Gehört zur Classic-Hat, klingt länger aus als die normale offene.', peak: 0.5, decay: 7,
    kit: 'hat', params: cleanParams('hat', REAL_DRUMS.hat_openclassic) },
  { id: 'hat_openlong', cat: 'hat', name: 'Lange offene Hat', tip: 'Metallisch und lang, zieht sich bis zur nächsten geschlossenen.', peak: 0.5, decay: 8.5,
    kit: 'hat', params: cleanParams('hat', REAL_DRUMS.hat_openlong) },

  // take: eine echte Aufnahme, siehe takes.js.
  { id: 'perc_conga_hi', cat: 'perc', take: 'conga_hi', name: 'Conga hoch', tip: 'Mit der Hand geschlagen, hell und trocken. Zusammen mit der tiefen wird daraus ein Groove.', peak: 0.6, decay: 3 },
  { id: 'perc_conga_lo', cat: 'perc', take: 'conga_lo', name: 'Conga tief', tip: 'Runder Bauch, gut zwischen den Kicks.', peak: 0.6, decay: 4 },
  { id: 'perc_bongo_hi', cat: 'perc', take: 'bongo_hi', name: 'Bongo hoch', tip: 'Klein, hell und schnell. Viele leise Schläge machen den Beat lebendig.', peak: 0.55, decay: 2 },
  { id: 'perc_bongo_lo', cat: 'perc', take: 'bongo_lo', name: 'Bongo tief', tip: 'Die größere der beiden. Im Wechsel mit der hohen spielen.', peak: 0.55, decay: 2.5 },
  { id: 'perc_tom_hi', cat: 'perc', take: 'tom_hi', name: 'Tom hoch', tip: 'Trommel aus dem Schlagzeug. Für Wirbel und Übergänge.', peak: 0.8, decay: 5 },
  { id: 'perc_tom_lo', cat: 'perc', take: 'tom_lo', name: 'Tom tief', tip: 'Dunkler und dicker. Am Ende vom Wirbel.', peak: 0.85, decay: 6 },
  { id: 'perc_frame', cat: 'perc', take: 'frame', name: 'Rahmentrommel', tip: 'Große flache Trommel, wummert dumpf nach. Klingt nach Ritual.', peak: 0.8, decay: 8 },
  { id: 'perc_darbuka', cat: 'perc', take: 'darbuka', name: 'Darbuka', tip: 'Bechertrommel aus Nordafrika und dem Nahen Osten, mit klarem „Dum“.', peak: 0.7, decay: 4 },
  { id: 'perc_cajon', cat: 'perc', take: 'cajon', name: 'Cajon', tip: 'Holzkiste, auf der man sitzt. Trocken und erdig.', peak: 0.8, decay: 2 },
  { id: 'perc_cowbell', cat: 'perc', take: 'cowbell', name: 'Cowbell', tip: 'Kuhglocke. Mehr davon schadet nie.', peak: 0.6, decay: 2.5 },
  { id: 'perc_agogo', cat: 'perc', take: 'agogo', name: 'Agogo', tip: 'Kleine Doppelglocke aus dem Samba, hell und schneidend.', peak: 0.5, decay: 2.5 },
  { id: 'perc_claves', cat: 'perc', take: 'claves', name: 'Claves', tip: 'Zwei Hölzer, ein hartes „Tack“. Setzt sich überall durch.', peak: 0.5, decay: 1.2 },
  { id: 'perc_wood', cat: 'perc', take: 'wood', name: 'Woodblock', tip: 'Hohler Holzklotz. Gut für kleine Zwischenschläge.', peak: 0.5, decay: 1 },
  { id: 'perc_tamb', cat: 'perc', take: 'tamb', name: 'Tamburin', tip: 'Schellenkranz. Auf Beat 2 und 4 über den Clap legen.', peak: 0.45, decay: 3 },
  { id: 'perc_triangle', cat: 'perc', take: 'triangle', name: 'Triangel', tip: 'Fein und lang. Macht oben Glanz, ohne zu stören.', peak: 0.35, decay: 16 },
  { id: 'perc_gong', cat: 'perc', take: 'gong', name: 'Gong', tip: 'Riesig, schwillt an und klingt fünf Sekunden. Einmal auf den ersten Schlag vom Drop.', peak: 0.8, decay: 30 },
  { id: 'perc_anvil', cat: 'perc', take: 'anvil', name: 'Amboss', tip: 'Hammer auf Eisen. Für Industrial, statt der Snare.', peak: 0.8, decay: 3 },
  { id: 'perc_vibraslap', cat: 'perc', take: 'vibraslap', name: 'Vibraslap', tip: 'Klappert wie ein Gebiss. Als Gag vor einer Pause.', peak: 0.45, decay: 14 },
  { id: 'perc_ratchet', cat: 'perc', take: 'ratchet', name: 'Ratsche', tip: 'Schnarrt wie beim Karneval. Kurz vor dem nächsten Teil.', peak: 0.5, decay: 5 },
  { id: 'perc_bells', cat: 'perc', take: 'bells', name: 'Schellen', tip: 'Schlittenglöckchen. Durchgehend im Achtel-Takt, und es schneit.', peak: 0.45, decay: 8 },
];

// osc: [Wellenform, Tonhöhe mal, Verstimmung, Lautstärke]. drive: Härte. lp: Filter von, bis, in Sekunden, q: wie sehr er pfeift.
// glide: rutscht in Sekunden aus dieser Tonhöhe (mal) in den Ton. wobble: Filter wackelt [mal pro Sekunde, wie stark].
// kit: statt mit einem Bauplan im Baukasten gemacht (kits.js), params sind dann dessen Regler.
// max: länger klingt ein Ton nie (für kurze Schläge). sub: sauberer tiefer Sinus dazu.
// decay: klingt ab dem Anschlag von selbst aus, egal wie lang der Ton ist, wie bei Klavier und Glocke (kleiner = kürzer).
// fm: macht den Ton metallisch [Tonhöhe des Störtons mal, wie stark, in Sekunden weg].
// siren: Tonhöhe heult auf und ab [mal pro Sekunde, wie weit in Hundertstel Halbtönen].
// arp: springt schnell reihum durch Tonhöhen [[Halbtöne …], Sekunden pro Sprung].
export const SYNTH_VARIANTS = [
  { id: 'bass_reese', type: 'bass', name: 'Reese-Bass', color: '#2fd6c3', root: 55, tip: 'Breit und schwebend, brummt in sich. Gut mit langen Tönen.',
    engine: 'synth', params: { osc: [['sawtooth', 1, -14, 0.5], ['sawtooth', 1, 14, 0.5]], drive: 2, lp: [900, 650, 0.3], q: 1, sub: 0.5, attack: 0.01, release: 0.04, gain: 0.38 } },
  { id: 'bass_donk', type: 'bass', name: 'Donk-Bass', color: '#e0a15a', root: 110, tip: 'Kurzes, hohles „Donk“. Zwischen die Kicks setzen.',
    engine: 'synth', params: { osc: [['sine', 1, 0, 1], ['square', 2, 0, 0.18]], drive: 2.5, glide: [3.5, 0.03], lp: [3000, 500, 0.09], q: 3, attack: 0.002, release: 0.03, max: 0.2, fade: true, gain: 0.59 } },
  { id: 'bass_offbeat', type: 'bass', name: 'Offbeat-Bass', color: '#ff7ad9', root: 55, tip: 'Knackig und kurz, hüpft zwischen den Kicks. Für Hardtech und Hardstyle.',
    engine: 'synth', params: { osc: [['sawtooth', 1, -6, 0.5], ['square', 1, 6, 0.4]], drive: 4, lp: [2600, 350, 0.12], q: 4, sub: 0.6, attack: 0.003, release: 0.03, max: 0.28, fade: true, gain: 0.40 } },
  { id: 'bass_growl', type: 'bass', name: 'Growl-Bass', color: '#c98b6b', root: 55, tip: 'Knurrt und wackelt. Je länger der Ton, desto mehr hört man es.',
    engine: 'synth', params: { osc: [['sawtooth', 1, 0, 0.6], ['square', 0.5, 5, 0.4]], drive: 6, lp: [900, 900, 0.1], q: 7, wobble: [9, 650], sub: 0.4, attack: 0.008, release: 0.03, gain: 0.38 } },
  { id: 'bass_acidhard', type: 'bass', name: 'Hard-Acid', color: '#d8ff3e', root: 110, tip: 'Acid, aber richtig verzerrt: schreit und kratzt.',
    engine: 'synth', params: { osc: [['square', 1, 0, 0.8]], drive: 14, lp: [4200, 380, 0.22], q: 16, attack: 0.003, release: 0.02, gain: 0.20 } },
  { id: 'bass_zap', type: 'bass', name: 'Acid-Zap', color: '#5dff9e', root: 110, tip: 'Pfeift bei jedem Ton von oben nach unten, fast wie ein Laser. Auf einem einzigen Ton lassen und mit dem Rhythmus spielen.',
    engine: 'synth', params: { osc: [['sawtooth', 1, 0, 0.5]], lp: [1450, 370, 0.27], q: 28, attack: 0.003, release: 0.03, max: 0.4, gain: 0.48 } },

  { id: 'syn_screech', type: 'synth', group: 'fx', name: 'Screech', color: '#ff6b57', root: 220, tip: 'Schriller, kreischender Ton aus dem Hardstyle. Sparsam einsetzen.',
    engine: 'synth', params: { osc: [['sawtooth', 1, -9, 0.5], ['square', 1.5, 9, 0.35]], drive: 12, glide: [0.6, 0.06], lp: [1200, 5200, 0.18], q: 9, attack: 0.004, release: 0.04, gain: 0.16 } },
  { id: 'syn_supersaw', type: 'synth', group: 'long', name: 'Supersaw', color: '#ffb3e6', root: 220, tip: 'Breiter, heller Trance-Teppich. Gut mit langen Tönen vor dem Drop.',
    engine: 'synth', params: { osc: [['sawtooth', 1, -24, 0.2], ['sawtooth', 1, -13, 0.2], ['sawtooth', 1, 0, 0.25], ['sawtooth', 1, 12, 0.2], ['sawtooth', 1, 25, 0.2], ['sawtooth', 2, 6, 0.1]], lp: [6500, 5000, 0.4], q: 0.7, attack: 0.02, release: 0.09, gain: 0.65 } },
  { id: 'syn_pluck', type: 'synth', group: 'melody', name: 'Pluck', color: '#7fd0ff', root: 220, tip: 'Kurz gezupft und klar. Für schnelle kleine Melodien.',
    engine: 'synth', params: { osc: [['sawtooth', 1, -5, 0.5], ['sawtooth', 1, 6, 0.5]], lp: [5200, 420, 0.16], q: 3, attack: 0.002, release: 0.05, max: 0.32, fade: true, gain: 0.50 } },
  // Einzelne echte Stimmen, die Werte stehen in solo.js erklärt.
  { id: 'syn_solo_happy', type: 'synth', group: 'long', name: 'Happy-Stimme', color: '#ff3df0', root: 220, tip: 'Eine Sängerin dreifach und richtig piepsig, wie im Happy Hardcore. Lange Töne oder schnelle Melodien.',
    solo: { singer: 'ah', layers: [[9, 0, 0, 0, 1, 0], [9, 1, -9, -0.6, 0.55, 0.012], [9, 2, 8, 0.6, 0.55, 0.017]], hall: 0.56, gain: 0.7 } },
  { id: 'syn_solo_ah', type: 'synth', group: 'long', name: 'Solo-Aaah', color: '#ffc2a8', root: 220, tip: 'Eine einzelne Sängerin mit „Aaah“, nur leicht hochgepitcht. Schlicht und nah, auch für langsame Melodien.',
    solo: { singer: 'ah', layers: [[5, 0, 0, 0, 1, 0]], hall: 0.56, gain: 0.85 } },
  { id: 'syn_solo_oh', type: 'synth', group: 'long', name: 'Solo-Oooh', color: '#9ff0d8', root: 220, tip: 'Dieselbe Sängerin mit rundem „Oooh“. Weicher, gut hinter einer Melodie.',
    solo: { singer: 'oh', layers: [[7, 0, 0, 0, 1, 0], [7, 1, -8, -0.5, 0.5, 0.012]], hall: 0.56, gain: 0.7 } },
  { id: 'syn_solo_mann', type: 'synth', group: 'long', name: 'Pitch-Mann', color: '#c6f06a', root: 220, tip: 'Ein Sänger, eine ganze Oktave hochgepitcht. Bekommt dadurch den frechen Micky-Maus-Klang.',
    solo: { singer: 'mann', layers: [[12, 0, 0, 0, 1, 0], [12, 1, 7, 0.5, 0.4, 0.014]], hall: 0.56, gain: 0.85 } },
  { id: 'syn_rave_ah', type: 'synth', group: 'long', name: 'Rave-Aaah', color: '#ff5fc0', root: 220, tip: 'Echte Sängerinnen, hochgepitcht wie im Happy Hardcore. Lange Töne oder schnelle Melodien.',
    kit: 'synth', params: cleanParams('synth', SINGERS_AH) },
  { id: 'syn_rave_uh', type: 'synth', group: 'long', name: 'Rave-Uuuh', color: '#c79bff', root: 220, tip: 'Echte Sängerinnen mit rundem „Uuuh“. Weicher, gut hinter einer Melodie.',
    kit: 'synth', params: cleanParams('synth', SINGERS_UH) },
  { id: 'syn_aaah', type: 'synth', group: 'long', name: 'Aaah-Stimmen', color: '#ff8fd0', root: 220, tip: 'Hohe Computerstimmen, klingen nach Synth. Lange Töne in den Hintergrund legen.',
    kit: 'synth', params: cleanParams('synth', AAAH) },

  { id: 'syn_gabberlead', type: 'synth', group: 'melody', name: 'Gabber-Lead', color: '#ff4f4f', root: 220, tip: 'Verzerrt und schneidend, bleibt laut stehen. Für einfache, böse Melodien.',
    engine: 'synth', params: { osc: [['sawtooth', 1, -7, 0.5], ['sawtooth', 1, 7, 0.5], ['square', 0.5, 0, 0.35]], drive: 9, glide: [0.84, 0.03], lp: [7000, 3200, 0.15], q: 2, attack: 0.002, release: 0.02, gain: 0.2 } },
  { id: 'syn_chip', type: 'synth', group: 'melody', name: '8-Bit', color: '#7dff6b', root: 440, tip: 'Dudelt wie ein alter Gameboy und flattert dabei schnell durch drei Höhen.',
    engine: 'synth', params: { osc: [['square', 1, 0, 1]], arp: [[0, 7, 12], 0.035], lp: [9000, 9000, 0.1], q: 0.7, attack: 0.001, release: 0.008, gain: 0.2 } },
  { id: 'syn_bell', type: 'synth', group: 'melody', name: 'Glocke', color: '#ffe9a8', root: 440, tip: 'Klar und kalt, klingt lange nach. Wenige einzelne Töne reichen, gut fürs Intro.',
    engine: 'synth', params: { osc: [['sine', 1, 0, 0.8], ['sine', 2, 4, 0.2]], fm: [3.5, 5, 0.8], decay: 0.4, lp: [12000, 12000, 0.1], q: 0.7, attack: 0.002, release: 0.35, gain: 0.4 } },

  // Das Klavier hat keine Terz im Akkord. So passt es zu fröhlichen und zu düsteren Melodien.
  { id: 'syn_piano', type: 'synth', group: 'chord', name: 'Rave-Piano', color: '#fff3d6', root: 220, tip: 'Das helle, hämmernde Klavier aus Rave und Happy Hardcore. Kurze Töne im Wechsel zur Kick.',
    engine: 'synth', params: { osc: [['triangle', 1, -3, 0.2], ['sawtooth', 1, 3, 0.4], ['triangle', 1.5, 2, 0.25], ['triangle', 2, -3, 0.35], ['sawtooth', 2, 4, 0.3], ['triangle', 4, 2, 0.2]], fm: [1, 2, 0.35], decay: 0.28, lp: [10000, 2800, 0.4], q: 0.7, attack: 0.002, release: 0.05, gain: 0.6 } },
  { id: 'syn_organ', type: 'synth', group: 'chord', name: 'Rave-Orgel', color: '#ffa552', root: 220, tip: 'Rund, hohl und hüpfend. Kurz zwischen die Kicks setzen, macht sofort Laune.',
    engine: 'synth', params: { osc: [['sine', 0.5, 0, 0.45], ['sine', 1, 0, 0.6], ['sine', 1.5, 0, 0.3], ['sine', 2, 0, 0.35], ['sine', 4, 0, 0.18]], drive: 1.2, lp: [4000, 4000, 0.1], q: 0.7, attack: 0.002, release: 0.015, max: 0.22, gain: 0.3 } },
  { id: 'syn_dub', type: 'synth', group: 'chord', name: 'Dub-Chord', color: '#8fb3c9', root: 220, tip: 'Dumpfer Akkord, der in einer großen Halle verschwindet. Für dunklen Techno, mit viel Abstand setzen.',
    kit: 'synth', params: cleanParams('synth', { shape: 85, fat: 40, chord: 100, len: 220, bright: 28, acid: 35, slide: 0, wobble: 0, drive: 15, hall: 100 }) },

  { id: 'syn_dark', type: 'synth', group: 'long', name: 'Dark-Pad', color: '#7c83d6', root: 110, tip: 'Düstere Fläche, die langsam aufgeht. Lange Töne unter Intro oder Break legen.',
    engine: 'synth', params: { osc: [['sawtooth', 1, -11, 0.35], ['sawtooth', 1, 11, 0.35], ['sawtooth', 1.5, 5, 0.2], ['square', 2, -6, 0.12]], lp: [350, 1900, 1.4], q: 2.5, wobble: [0.4, 90], attack: 0.18, release: 0.16, gain: 0.5 } },

  { id: 'syn_siren', type: 'synth', group: 'fx', name: 'Sirene', color: '#ff5fa2', root: 440, tip: 'Heult auf und ab wie ein Alarm. Ein langer Ton vor dem Drop genügt.',
    engine: 'synth', params: { osc: [['square', 1, 0, 0.6], ['sine', 1, 0, 0.5]], siren: [2.2, 500], drive: 2, lp: [3200, 3200, 0.1], q: 1.5, attack: 0.01, release: 0.04, gain: 0.2 } },
  { id: 'syn_laser', type: 'synth', group: 'fx', name: 'Laser', color: '#4dfff0', root: 220, tip: '„Piu!“ Saust in einem Augenblick von ganz oben nach unten. Als Akzent zwischendurch.',
    engine: 'synth', params: { osc: [['sawtooth', 1, 0, 0.6], ['square', 1, 8, 0.3]], drive: 2, glide: [14, 0.2], lp: [9000, 2500, 0.2], q: 3, attack: 0.001, release: 0.03, max: 0.26, fade: true, gain: 0.5 } },
  { id: 'syn_metal', type: 'synth', group: 'fx', name: 'Metall', color: '#b8c0cc', root: 220, tip: 'Schlag auf ein Stahlrohr in der Fabrik. Kurz, schief und verzerrt, für Industrial.',
    engine: 'synth', params: { osc: [['sine', 1, 0, 0.6], ['sine', 2.76, 0, 0.45], ['sine', 5.4, 0, 0.25]], fm: [1.41, 5, 0.3], drive: 6, decay: 0.11, lp: [9000, 2500, 0.3], q: 1, attack: 0.001, release: 0.08, gain: 0.42 } },
];

// Echte Instrumente, gespielt aus Aufnahmen (take, siehe takes.js). Bedient werden sie wie ein Bass oder Synth (type),
// in der Bibliothek haben sie ein eigenes Fach (cat).
export const PLAYED_INSTRUMENTS = [
  { id: 'ins_epiano', cat: 'inst', type: 'synth', group: 'keys', take: 'epiano', name: 'E-Piano', color: '#8fa8ff', root: 220, tip: 'Weich und glockig, wie aus den Achtzigern. Für ruhige Melodien und Akkorde im Break.' },
  { id: 'ins_orgel', cat: 'inst', type: 'synth', group: 'keys', take: 'orgel', name: 'Kirchenorgel', color: '#a06bd6', root: 220, tip: 'Groß und düster. Lange Töne im Intro, dann die Kick dazu.' },
  { id: 'ins_cembalo', cat: 'inst', type: 'synth', group: 'keys', take: 'cembalo', name: 'Cembalo', color: '#e6b8ff', root: 220, tip: 'Altmodisches Zupfklavier, hell und rasselnd. Schnelle Melodien klingen damit sofort nach Gruselschloss.' },
  { id: 'ins_gitarre', cat: 'inst', type: 'synth', group: 'guitar', take: 'gitarre', name: 'Gitarre', color: '#e0b070', root: 220, tip: 'Gezupfte Saiten, warm und nah. Für kleine Melodien im Break.' },
  { id: 'ins_egitarre', cat: 'inst', type: 'synth', group: 'guitar', take: 'egitarre', name: 'E-Gitarre', color: '#f7b58a', root: 220, tip: 'Sauberer, heller Ton ohne Verzerrung. Im Labor oder mit Effekten wird sie schmutzig.' },
  { id: 'ins_zerrgitarre', cat: 'inst', type: 'synth', group: 'guitar', take: 'zerrgitarre', name: 'Zerr-Gitarre', color: '#ff5a36', root: 220, tip: 'Voll aufgedreht wie im Metal. Tief und kurz über der Kick, für Industrial und Gabber.' },
  { id: 'ins_ebass', cat: 'inst', type: 'bass', group: 'guitar', take: 'ebass', name: 'E-Bass', color: '#d9773f', root: 55, tip: 'Gezupfter Bass mit Saitenklang. Läuft gut zwischen den Kicks.' },
  { id: 'ins_banjo', cat: 'inst', type: 'synth', group: 'guitar', take: 'banjo', name: 'Banjo', color: '#ffcf7a', root: 220, tip: 'Kurz und blechern. Schnelle Töne hintereinander, für Quatsch und Hillbilly-Techno.' },
  { id: 'ins_harfe', cat: 'inst', type: 'synth', group: 'guitar', take: 'harfe', name: 'Harfe', color: '#d8b894', root: 220, tip: 'Perlt und klingt nach. Viele Töne von unten nach oben machen einen Märchen-Übergang.' },
  { id: 'ins_zither', cat: 'inst', type: 'synth', group: 'guitar', take: 'zither', name: 'Dan Tranh', color: '#e8d27a', root: 220, tip: 'Zither aus Vietnam, hell und drahtig. Klingt weit weg und geheimnisvoll.' },
  { id: 'ins_geige', cat: 'inst', type: 'synth', group: 'strings', take: 'geige', name: 'Geige', color: '#ff7f8e', root: 220, tip: 'Eine einzelne Geige, gestrichen. Lange Töne oder eine traurige Melodie.' },
  { id: 'ins_cello', cat: 'inst', type: 'synth', group: 'strings', take: 'cello', name: 'Celli', color: '#c75c6a', root: 220, tip: 'Mehrere Celli zusammen, tief und dunkel. Gut unter einem Break.' },
  { id: 'ins_streicher', cat: 'inst', type: 'synth', group: 'strings', take: 'streicher', name: 'Streicher', color: '#ff9eb0', root: 220, tip: 'Ein ganzes Orchester-Register, von tief bis hoch. Lange Akkorde wie im Film.' },
  { id: 'ins_pizzicato', cat: 'inst', type: 'synth', group: 'strings', take: 'pizzicato', name: 'Streicher gezupft', color: '#ffc4cc', root: 220, tip: 'Kurz mit den Fingern gezupft. Hüpft leise durch eine Melodie.' },
  { id: 'ins_kontrabass', cat: 'inst', type: 'bass', group: 'strings', take: 'kontrabass', name: 'Kontrabass', color: '#a8485a', root: 55, tip: 'Großer Holzbass, gezupft. Rund und weich, wie im Jazz.' },
  { id: 'ins_trompete', cat: 'inst', type: 'synth', group: 'winds', take: 'trompete', name: 'Trompete', color: '#ffd23f', root: 220, tip: 'Strahlend und laut. Für Fanfaren vor dem Drop.' },
  { id: 'ins_posaune', cat: 'inst', type: 'synth', group: 'winds', take: 'posaune', name: 'Posaune', color: '#e0a100', root: 220, tip: 'Breit und kräftig, eine Etage unter der Trompete. Kurze tiefe Töne drücken.' },
  { id: 'ins_horn', cat: 'inst', type: 'synth', group: 'winds', take: 'horn', name: 'Horn', color: '#c9b458', root: 220, tip: 'Rund und edel, wie in Filmmusik. Lange Töne in der Mitte.' },
  { id: 'ins_tuba', cat: 'inst', type: 'bass', group: 'winds', take: 'tuba', name: 'Tuba', color: '#9c8a3c', root: 55, tip: 'Der dicke Blechbass. Kurze Töne im Wechsel zur Kick, und es wird ein Umzug.' },
  { id: 'ins_saxophon', cat: 'inst', type: 'synth', group: 'winds', take: 'saxophon', name: 'Saxophon', color: '#e8a838', root: 220, tip: 'Rau und gefühlvoll. Für eine Melodie, die sich in den Vordergrund drängt.' },
  { id: 'ins_klarinette', cat: 'inst', type: 'synth', group: 'winds', take: 'klarinette', name: 'Klarinette', color: '#7fc8a9', root: 220, tip: 'Weich und hohl. Tief dunkel, oben klar.' },
  { id: 'ins_oboe', cat: 'inst', type: 'synth', group: 'winds', take: 'oboe', name: 'Oboe', color: '#5fb58c', root: 220, tip: 'Näselnd wie beim Schlangenbeschwörer. Schön über einem dunklen Pad.' },
  { id: 'ins_fagott', cat: 'inst', type: 'synth', group: 'winds', take: 'fagott', name: 'Fagott', color: '#4a9474', root: 220, tip: 'Tief und knarzig, ein bisschen albern. Für schleichende Melodien.' },
  { id: 'ins_floete', cat: 'inst', type: 'synth', group: 'winds', take: 'floete', name: 'Querflöte', color: '#b0e8a8', root: 220, tip: 'Luftig und hell. Einzelne lange Töne oder schnelles Trillern.' },
  { id: 'ins_okarina', cat: 'inst', type: 'synth', group: 'winds', take: 'okarina', name: 'Okarina', color: '#c8f2e0', root: 220, tip: 'Kleine Tonflöte, rund und einsam. Klingt nach Videospiel.' },
  { id: 'ins_mundharmonika', cat: 'inst', type: 'synth', group: 'winds', take: 'mundharmonika', name: 'Mundharmonika', color: '#8ecae6', root: 220, tip: 'Wie im Western. Lange Töne mit viel Hall.' },
  { id: 'ins_didgeridoo', cat: 'inst', type: 'bass', group: 'winds', take: 'didgeridoo', name: 'Didgeridoo', color: '#8a6f4e', root: 55, tip: 'Brummt tief und lebendig. Ein einziger langer Ton unter dem Beat reicht.' },
  { id: 'ins_marimba', cat: 'inst', type: 'synth', group: 'bells', take: 'marimba', name: 'Marimba', color: '#9ad36a', root: 220, tip: 'Warmes Holz, weich angeschlagen. Kleine Muster, die sich ständig wiederholen.' },
  { id: 'ins_xylophon', cat: 'inst', type: 'synth', group: 'bells', take: 'xylophon', name: 'Xylophon', color: '#e3ff8f', root: 220, tip: 'Hartes, helles Holz. Kurz und klappernd, wie tanzende Skelette.' },
  { id: 'ins_vibraphon', cat: 'inst', type: 'synth', group: 'bells', take: 'vibraphon', name: 'Vibraphon', color: '#7ad7d0', root: 220, tip: 'Metallplatten, weich und schwebend. Für ruhige Stellen.' },
  { id: 'ins_glockenspiel', cat: 'inst', type: 'synth', group: 'bells', take: 'glockenspiel', name: 'Glockenspiel', color: '#d6f5ff', root: 220, tip: 'Winzig und glitzernd. Ein paar hohe Töne über der Melodie.' },
  { id: 'ins_roehrenglocken', cat: 'inst', type: 'synth', group: 'bells', take: 'roehrenglocken', name: 'Röhrenglocken', color: '#6f8fa6', root: 220, tip: 'Kirchturm um Mitternacht. Ein Schlag am Anfang vom Drop genügt.' },
  { id: 'ins_steeldrum', cat: 'inst', type: 'synth', group: 'bells', take: 'steeldrum', name: 'Steel Drum', color: '#4fd1ff', root: 220, tip: 'Karibik aus dem Ölfass. Macht jede Melodie nach Sommer.' },
  { id: 'ins_kalimba', cat: 'inst', type: 'synth', group: 'bells', take: 'kalimba', name: 'Kalimba', color: '#b6e3a1', root: 220, tip: 'Metallzungen, mit dem Daumen gezupft. Zart und etwas schief, die Aufnahme ist aus Tansania.' },
  { id: 'ins_pauke', cat: 'inst', type: 'synth', group: 'bells', take: 'pauke', name: 'Pauke', color: '#b07d62', root: 220, tip: 'Tiefe Orchestertrommel mit Ton. Einzelne Schläge oder ein Wirbel vor dem Drop.' },
];

// Lassen sich die Aufnahmen nicht laden (offline), springt je nach Gruppe ein berechneter Synth ein.
export const SPARE_SYNTHS = { keys: 'syn_piano', guitar: 'syn_pluck', strings: 'syn_supersaw', winds: 'syn_organ', bells: 'syn_bell' };
