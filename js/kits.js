// Baukästen: Sounds, die man aus Zutaten selbst baut. Es gibt einen für Kicks, Claps, Snares, Hi-Hats, Trommeln, Bässe und Synths.
// Ein gebauter Sound besteht nur aus Regler-Werten (params) und dem Baukasten, aus dem er kommt (kit).
// Er wird in einem Rutsch ausgerechnet (render) und dann wie eine Klang-Datei abgespielt.
//
// Ein neuer Baukasten ist ein neuer Eintrag in KITS mit eigenen Zutaten, Reglern, Startpunkten und eigener
// render-Funktion. Speichern, Abspielen und das Fenster (kit-panel.js) lesen alles von hier. Nur die Anfasser im Bild
// (handles) sind auf Sounds zugeschnitten, deren Tonhöhe fällt; ohne handles gibt es nur die Regler.
//
// Gespeicherte Sounds stehen mit ihren Werten in Songs: Schlüssel der Regler nie ändern, und an render nur etwas ändern,
// wenn alle gebauten Sounds danach auch anders klingen sollen.

import { renderBass } from './bass-synth.js';
import { renderClap } from './clap-synth.js';
import { fadeCurve } from './dsp.js';
import { renderDrum } from './drum-synth.js';
import { renderHat } from './hat-synth.js';
import { CLICK_BRIGHT, DIRT_ALL, renderKick } from './kick-synth.js';
import { renderNote } from './note-synth.js';
import { renderSnare } from './snare-synth.js';

// Zuschnitt: nur der Bereich von from bis to (in ms) erklingt. Fehlt einer der Werte, gilt dort der ganze Sound.
// fadeOut: so viele ms vor dem Schnitt am Ende wird der Sound leiser. Ohne abgeschnittenes Ende tut der Wert nichts.
const MIN_CUT = 10;       // so viel bleibt mindestens übrig
const FADE_IN = 0.001;    // Sekunden. Ganz kurz, damit es an der Schnittkante nicht knackst, der Anschlag aber hart bleibt
const FADE_OUT = 0.005;

// Regler: key, name, tip, min, max, step, unit. log: am unteren Ende feiner, wie man Tonhöhen und Zeiten hört.
// more: selten gebraucht, steht eingeklappt unter „Mehr Regler“. def: Wert, mit dem der Regler nichts verändert. Startpunkte und
// früher gespeicherte Sounds, denen der Regler fehlt, bekommen ihn. Neue Regler brauchen deshalb immer ein def.
// needs: der Regler wirkt nur, wenn dieser andere aufgedreht ist.
// rare: steht offen da, aber Varianten drehen ihn selten auf, wenn er nichts tut (wie bei more).
// top: Text statt der Zahl, wenn der Regler ganz rechts steht.
// Zutat mit off: lässt sich ausschalten. off sind die Werte, mit denen sie nichts mehr tut.
// Die Welle im Bild hat die Farbe der ersten Zutat, darüber liegen die Zutaten, die render einzeln zurückgibt (parts).
//
// Startpunkte (presets) mit hard stehen in der Reihe „Hart“.
//
// cat: Fach in der Bibliothek. 'bass' und 'synth' werden mit Tönen gespielt, render bekommt dann zusätzlich die Länge des Tons.
// view: so viele Millisekunden zeigt das Bild. fit: leise Wellen im Bild groß zeichnen. peak: Höhe in der Mini-Vorschau.
// loop: die Schleifen im Fenster, in Steps (16 = ein Takt). alone: nur der Sound, beat: der Sound im Beat, dazu with: [Sound, Steps, Lautstärke].
// Bei Bässen und Synths sind es Töne: [Step, höher/tiefer, Länge].
const BEATS = [0, 4, 8, 12], OFFBEATS = [2, 6, 10, 14], BACKBEATS = [4, 12];
const DRUM_LOOP = { alone: BEATS, beat: BACKBEATS, with: [['kick', BEATS, 1], ['openhat', OFFBEATS, 0.5]], withText: 'Kick und Hi-Hat' };
const BASSLINE = [[2, 0, 2], [6, 0, 2], [10, 0, 2], [13, 3, 1], [14, 0, 2]];
const RIFF = [[0, 0, 3], [3, 0, 3], [6, 3, 2], [8, 0, 3], [11, 7, 3], [14, 5, 2]];

// Hohe Rave-Stimmen. Gibt es als Startpunkt im Synth-Baukasten und fertig in der Bibliothek (library.js).
export const AAAH = { shape: 100, fat: 70, chord: 0, len: 2000, bright: 95, acid: 0, slide: 0, wobble: 0, drive: 0, voice: 100, high: 60, mouth: 50, hall: 40 };
// Dasselbe mit echten Sängerinnen (singers.js).
export const SINGERS_AH = { shape: 100, fat: 50, chord: 0, len: 2000, bright: 100, acid: 0, slide: 0, wobble: 0, drive: 12, voice: 100, high: 65, real: 100, mouth: 50, hall: 35 };
export const SINGERS_UH = { ...SINGERS_AH, drive: 5, high: 55, mouth: 0, hall: 45 };

// Drums, abgestimmt auf Messwerte echter Samples (TR-909, TR-808, Sonic Pi, LMMS, Hydrogen). Auch sie gibt es als Startpunkt und
// fertig in der Bibliothek. Songs benutzen sie, die Werte also nicht mehr ändern.
export const REAL_DRUMS = {
  kick_warm: { start: 240, fall: 85, tone: 50, len: 370, click: 6, drive: 18, bite: 0, bright: 42, rumble: 0 },
  kick_druck: { start: 420, fall: 75, tone: 54, len: 420, click: 14, drive: 50, bite: 20, bright: 42, rumble: 0, biteHz: 500 },
  snare_warm: { len: 240, bright: 30, tone: 70, pitch: 180, zap: 12, snap: 12, drive: 8 },
  snare_punch: { len: 300, bright: 40, tone: 60, pitch: 205, zap: 25, snap: 30, drive: 45 },
  clap_warm: { hands: 4, gap: 10.5, tone: 1250, len: 150, drive: 0, room: 45 },
  clap_hall: { hands: 3, gap: 12, tone: 1500, len: 220, drive: 20, room: 100 },
  hat_classic: { len: 120, bright: 48, metal: 35, pitch: 46, tick: 20, drive: 0, room: 12 },
  hat_crisp: { len: 120, bright: 62, metal: 60, pitch: 54, tick: 35, drive: 12, room: 0 },
  hat_openclassic: { len: 480, bright: 48, metal: 35, pitch: 46, tick: 15, drive: 0, room: 0 },
  hat_openlong: { len: 600, bright: 60, metal: 55, pitch: 52, tick: 20, drive: 15, room: 0 },
};

export const KITS = {
  kick: {
    name: 'Kick',
    myName: 'Meine Kick',
    cat: 'kick',
    render: renderKick,
    handles: true,
    view: 650,
    peak: 1,
    loop: { alone: BEATS, beat: BEATS, with: [['openhat', OFFBEATS, 0.6], ['clap', BACKBEATS, 0.7]], withText: 'Clap und Hi-Hat' },
    groups: [
      { id: 'body', name: 'Schlag', color: '#ff6b85', tip: 'Ein tiefer Ton, der von oben herunterfällt.', knobs: [
        { key: 'start', name: 'Starthöhe', tip: 'Weit oben: knallt und zappt. Weit unten: weich.', min: 80, max: 1600, step: 1, unit: 'Hz', log: true },
        { key: 'fall', name: 'Fallzeit', tip: 'Kurz: trockener Punch. Lang: „Piuu“.', min: 15, max: 250, step: 1, unit: 'ms', log: true },
        { key: 'tone', name: 'Tiefe', tip: 'Wo der Ton landet. Links wummert, rechts drückt.', min: 35, max: 120, step: 1, unit: 'Hz' },
        { key: 'len', name: 'Länge', tip: 'Kurz lässt Platz für den Bass, lang macht Druck. Ganz rechts wie eine 808.', min: 80, max: 1200, step: 5, unit: 'ms' },
        { key: 'hold', name: 'Halten', tip: 'So lange bleibt sie voll laut. Macht Druck ohne Dreck.', min: 0, max: 90, step: 1, unit: '%', def: 0, rare: true },
      ] },
      { id: 'click', name: 'Klick', color: '#ffe14d', tip: 'Das kurze „Tk“ ganz am Anfang.', off: { click: 0 }, knobs: [
        { key: 'click', name: 'Stärke', tip: 'Mehr Klick setzt sich in vollen Beats besser durch.', min: 0, max: 100, step: 1, unit: '%' },
        { key: 'clickHz', name: 'Klick-Höhe', tip: 'Links ein hohles „Tok“, rechts ein feines „Ts“.', min: 300, max: 6000, step: 10, unit: 'Hz', log: true, def: CLICK_BRIGHT, needs: 'click', rare: true },
        { key: 'clickLen', name: 'Klick-Länge', tip: 'Links ein kurzer Tick, rechts ein breiter Schlag.', min: 1, max: 12, step: 0.5, unit: 'ms', log: true, def: 3, needs: 'click', rare: true },
      ] },
      { id: 'dirt', name: 'Dreck', color: '#b48cff', tip: 'Verzerrung. Macht aus Techno Gabber.', off: { drive: 0, bite: 0, bright: 100, fold: 0, grit: 0, dirtLen: DIRT_ALL }, knobs: [
        { key: 'drive', name: 'Verzerrung', tip: 'Links sauber, Mitte Hardtech, rechts Gabber.', min: 0, max: 100, step: 1, unit: '%' },
        { key: 'bite', name: 'Biss', tip: 'Knurrt und bellt. Hört man auch auf kleinen Boxen.', min: 0, max: 100, step: 1, unit: '%' },
        { key: 'bright', name: 'Dumpf / hell', tip: 'Links wie durch die Wand, rechts voll ins Gesicht.', min: 0, max: 100, step: 1, unit: '%' },
        { key: 'dirtLen', name: 'Dreck-Länge', tip: 'Links ist nur der Anschlag dreckig und der Rest sauber. Hilft, wenn es hinten schnarrt.', min: 30, max: DIRT_ALL, step: 5, unit: 'ms', log: true, def: DIRT_ALL, top: 'ganze Kick', rare: true },
        { key: 'biteHz', name: 'Biss-Höhe', tip: 'Braucht Biss. Links bellt er tief, rechts kreischt er.', min: 250, max: 4000, step: 10, unit: 'Hz', log: true, more: true, def: 1000, needs: 'bite' },
        { key: 'fold', name: 'Zerhacken', tip: 'Zerlegt den Ton in ein sägendes Kreischen.', min: 0, max: 100, step: 1, unit: '%', more: true, def: 0 },
        { key: 'grit', name: 'Krach', tip: 'Rauschen mit in die Verzerrung. Klingt nach Fabrik.', min: 0, max: 100, step: 1, unit: '%', more: true, def: 0 },
      ] },
      { id: 'rumble', name: 'Nachgrollen', color: '#ff9d4a', tip: 'Tiefes Rollen hinter dem Schlag, wie im Hardtechno.', off: { rumble: 0 }, knobs: [
        { key: 'rumble', name: 'Stärke', tip: 'Füllt die Lücke bis zur nächsten Kick.', min: 0, max: 100, step: 1, unit: '%' },
      ] },
    ],
    presets: [
      { name: 'Techno', params: { start: 260, fall: 70, tone: 50, len: 330, click: 40, drive: 22, bite: 0, bright: 70, rumble: 0 } },
      { name: 'Deep', params: { start: 140, fall: 90, tone: 44, len: 420, click: 8, drive: 6, bite: 0, bright: 45, rumble: 0 } },
      { name: 'Rumble', params: { start: 380, fall: 70, tone: 48, len: 230, click: 45, drive: 40, bite: 10, bright: 55, rumble: 70 } },
      { name: '808', params: { start: 130, fall: 45, tone: 46, len: 950, hold: 15, click: 12, drive: 6, bite: 0, bright: 40, rumble: 0 } },
      { name: 'Warm', params: REAL_DRUMS.kick_warm },
      { name: 'Bounce', hard: true, params: { start: 305, fall: 220, tone: 50, len: 340, hold: 50, click: 95, clickHz: 950, clickLen: 6, drive: 5, bite: 0, bright: 65, rumble: 0 } },
      { name: 'Hardtech', hard: true, params: { start: 900, fall: 80, tone: 60, len: 260, click: 50, drive: 55, bite: 25, bright: 75, rumble: 0 } },
      { name: 'Schranz', hard: true, params: { start: 320, fall: 65, tone: 50, len: 320, click: 40, drive: 62, bite: 35, bright: 38, rumble: 35 } },
      { name: 'Rawstyle', hard: true, params: { start: 750, fall: 140, tone: 55, len: 400, click: 40, drive: 72, bite: 75, bright: 65, rumble: 0 } },
      { name: 'Gabber', hard: true, params: { start: 500, fall: 60, tone: 62, len: 340, click: 55, drive: 92, bite: 55, bright: 85, rumble: 0 } },
      { name: 'Oldschool', hard: true, params: { start: 420, fall: 55, tone: 55, len: 300, click: 30, drive: 100, bite: 20, bright: 58, rumble: 0, biteHz: 600 } },
      { name: 'Happy', hard: true, params: { start: 650, fall: 50, tone: 66, len: 220, click: 65, drive: 68, bite: 15, bright: 75, rumble: 0 } },
      { name: 'Frenchcore', hard: true, params: { start: 1100, fall: 70, tone: 68, len: 200, click: 60, drive: 88, bite: 50, bright: 90, rumble: 0, biteHz: 1300 } },
      { name: 'Uptempo', hard: true, params: { start: 1400, fall: 110, tone: 76, len: 260, click: 50, drive: 95, bite: 90, bright: 95, rumble: 0, biteHz: 2300 } },
      { name: 'Kreisch', hard: true, params: { start: 900, fall: 160, tone: 58, len: 420, click: 40, drive: 88, bite: 100, bright: 85, rumble: 0, biteHz: 1700, fold: 45 } },
      { name: 'Industrial', hard: true, params: { start: 380, fall: 80, tone: 46, len: 420, click: 35, drive: 82, bite: 45, bright: 58, rumble: 40, biteHz: 500, fold: 20, grit: 60 } },
      { name: 'Druck', hard: true, params: REAL_DRUMS.kick_druck },
    ],
  },
  clap: {
    name: 'Clap',
    myName: 'Mein Clap',
    cat: 'clap',
    render: renderClap,
    view: 400,
    fit: true,
    peak: 0.7,
    loop: DRUM_LOOP,
    groups: [
      { id: 'hands', name: 'Klatschen', color: '#f15bb5', tip: 'Mehrere Hände ganz kurz hintereinander.', knobs: [
        { key: 'hands', name: 'Hände', tip: 'Eine Hand ist ein Schnipsen, viele sind eine Gruppe.', min: 1, max: 6, step: 1, unit: '×' },
        { key: 'gap', name: 'Abstand', tip: 'Links alle fast gleichzeitig, rechts hört man es rattern.', min: 4, max: 16, step: 0.5, unit: 'ms' },
        { key: 'tone', name: 'Dunkel / hell', tip: 'Links hohle, große Hände, rechts ein heller Knall.', min: 600, max: 3200, step: 10, unit: 'Hz', log: true },
        { key: 'len', name: 'Ausklang', tip: 'Links trocken, rechts zischt der letzte Schlag kurz nach.', min: 40, max: 220, step: 5, unit: 'ms' },
        { key: 'body', name: 'Bauch', tip: 'Ein tiefer Schlag darunter. Macht aus dem Clap halb eine Snare.', min: 0, max: 100, step: 1, unit: '%', def: 0, rare: true },
      ] },
      { id: 'dirt', name: 'Dreck', color: '#b48cff', tip: 'Verzerrung. Kratzt und beißt, für Hardtech.', off: { drive: 0 }, knobs: [
        { key: 'drive', name: 'Verzerrung', tip: 'Links sauber, rechts wie durch einen kaputten Lautsprecher.', min: 0, max: 100, step: 1, unit: '%' },
      ] },
      { id: 'room', name: 'Raum', color: '#4aa8ff', tip: 'Leiser Hall dahinter. Der Schlag bleibt knackig.', off: { room: 0 }, knobs: [
        { key: 'room', name: 'Stärke', tip: 'Links direkt am Ohr, rechts in einer Halle.', min: 0, max: 100, step: 1, unit: '%' },
      ] },
    ],
    presets: [
      { name: '909', params: { hands: 4, gap: 9.5, tone: 1100, len: 160, drive: 0, room: 20 } },
      { name: 'Tight', params: { hands: 2, gap: 8, tone: 1700, len: 70, drive: 0, room: 0 } },
      { name: 'Crowd', params: { hands: 6, gap: 6, tone: 1500, len: 100, drive: 10, room: 55 } },
      { name: 'Big', params: { hands: 3, gap: 11, tone: 850, len: 120, drive: 15, room: 85 } },
      { name: 'Schnips', params: { hands: 1, gap: 6, tone: 2500, len: 55, drive: 0, room: 35 } },
      { name: 'Bauch', params: { hands: 3, gap: 9, tone: 1000, len: 120, body: 70, drive: 5, room: 20 } },
      { name: 'Warm', params: REAL_DRUMS.clap_warm },
      { name: 'Hall', params: REAL_DRUMS.clap_hall },
      { name: 'Hardtech', hard: true, params: { hands: 3, gap: 10, tone: 1500, len: 130, drive: 65, room: 15 } },
      { name: 'Gabber', hard: true, params: { hands: 2, gap: 12, tone: 1250, len: 170, drive: 100, room: 30 } },
      { name: 'Happy', hard: true, params: { hands: 5, gap: 6.5, tone: 2000, len: 110, drive: 30, room: 45 } },
      { name: 'Peitsche', hard: true, params: { hands: 1, gap: 4, tone: 2300, len: 90, drive: 85, room: 45 } },
      { name: 'Industrial', hard: true, params: { hands: 2, gap: 14, tone: 750, len: 220, drive: 100, room: 80 } },
    ],
  },
  snare: {
    name: 'Snare',
    myName: 'Meine Snare',
    cat: 'snare',
    render: renderSnare,
    view: 500,
    fit: true,
    peak: 0.7,
    loop: DRUM_LOOP,
    groups: [
      { id: 'noise', name: 'Rauschen', color: '#f78c6b', tip: 'Das „Tschh“, das eine Snare zur Snare macht.', knobs: [
        { key: 'len', name: 'Länge', tip: 'Kurz für schnelle Wirbel, lang zischt nach.', min: 30, max: 400, step: 5, unit: 'ms', log: true },
        { key: 'bright', name: 'Dumpf / hell', tip: 'Links pappig, rechts zischend.', min: 0, max: 100, step: 1, unit: '%' },
      ] },
      { id: 'tone', name: 'Trommel', color: '#ffe14d', tip: 'Der Ton vom Fell. Gibt der Snare Bauch.', off: { tone: 0, metal: 0 }, knobs: [
        { key: 'tone', name: 'Stärke', tip: 'Links nur Rauschen, rechts vor allem Trommel.', min: 0, max: 100, step: 1, unit: '%' },
        { key: 'pitch', name: 'Tonhöhe', tip: 'Links dick und tief, rechts wie auf Holz.', min: 100, max: 900, step: 5, unit: 'Hz', log: true },
        { key: 'zap', name: 'Peng', tip: 'Der Ton fällt von oben herunter, wie ein Laser.', min: 0, max: 100, step: 1, unit: '%' },
        { key: 'metal', name: 'Blech', tip: 'Scheppert wie ein Schlag auf ein Ölfass.', min: 0, max: 100, step: 1, unit: '%', more: true, def: 0 },
      ] },
      { id: 'snap', name: 'Knack', color: '#7ee0a1', tip: 'Der Stock ganz am Anfang.', off: { snap: 0, flam: 0 }, knobs: [
        { key: 'snap', name: 'Stärke', tip: 'Mehr Knack setzt sich gegen harte Kicks durch.', min: 0, max: 100, step: 1, unit: '%' },
        { key: 'flam', name: 'Doppelschlag', tip: 'Zwei Stöcke kurz nacheinander. Links nur einer, rechts hört man beide.', min: 0, max: 60, step: 1, unit: 'ms', def: 0, rare: true },
      ] },
      { id: 'dirt', name: 'Dreck', color: '#b48cff', tip: 'Verzerrung. Macht sie breit und böse.', off: { drive: 0 }, knobs: [
        { key: 'drive', name: 'Verzerrung', tip: 'Links sauber, rechts Hardcore.', min: 0, max: 100, step: 1, unit: '%' },
      ] },
      { id: 'room', name: 'Halle', color: '#4aa8ff', tip: 'Riesiger Raum, der hart abbricht. Macht sie groß.', off: { room: 0 }, knobs: [
        { key: 'room', name: 'Stärke', tip: 'Links trocken, rechts leere Fabrikhalle.', min: 0, max: 100, step: 1, unit: '%', def: 0 },
      ] },
    ],
    presets: [
      { name: '909', params: { len: 190, bright: 60, tone: 50, pitch: 190, zap: 25, snap: 30, drive: 10 } },
      { name: 'Tight', params: { len: 85, bright: 75, tone: 40, pitch: 230, zap: 15, snap: 50, drive: 5 } },
      { name: 'Fat', params: { len: 240, bright: 35, tone: 85, pitch: 140, zap: 30, snap: 20, drive: 35 } },
      { name: 'Noise', params: { len: 360, bright: 85, tone: 8, pitch: 200, zap: 0, snap: 10, drive: 0 } },
      { name: 'Rimshot', params: { len: 35, bright: 80, tone: 90, pitch: 780, zap: 20, snap: 60, drive: 25 } },
      { name: 'Doppelschlag', params: { len: 150, bright: 50, tone: 60, pitch: 200, zap: 12, snap: 40, flam: 28, drive: 10 } },
      { name: 'Warm', params: REAL_DRUMS.snare_warm },
      { name: 'Zap', hard: true, params: { len: 130, bright: 55, tone: 90, pitch: 170, zap: 95, snap: 20, drive: 30 } },
      { name: 'Hardcore', hard: true, params: { len: 230, bright: 55, tone: 75, pitch: 210, zap: 50, snap: 60, drive: 85 } },
      { name: 'Hardtech', hard: true, params: { len: 95, bright: 65, tone: 65, pitch: 260, zap: 60, snap: 75, drive: 55 } },
      { name: 'Happy', hard: true, params: { len: 170, bright: 80, tone: 45, pitch: 280, zap: 30, snap: 65, drive: 40, room: 25 } },
      { name: 'Halle', hard: true, params: { len: 120, bright: 50, tone: 75, pitch: 180, zap: 35, snap: 45, drive: 45, room: 90 } },
      { name: 'Krach', hard: true, params: { len: 280, bright: 45, tone: 35, pitch: 240, zap: 70, snap: 40, drive: 100, room: 40 } },
      { name: 'Industrial', hard: true, params: { len: 110, bright: 40, tone: 55, pitch: 150, zap: 20, snap: 60, drive: 85, metal: 80, room: 60 } },
      { name: 'Punch', hard: true, params: REAL_DRUMS.snare_punch },
    ],
  },
  hat: {
    name: 'Hi-Hat',
    myName: 'Meine Hi-Hat',
    cat: 'hat',
    render: renderHat,
    view: 500,
    fit: true,
    peak: 0.45,
    loop: { alone: OFFBEATS, beat: OFFBEATS, with: [['kick', BEATS, 1], ['clap', BACKBEATS, 0.7]], withText: 'Kick und Clap' },
    groups: [
      { id: 'body', name: 'Zischen', color: '#06d6a0', tip: 'Das „Tss“. Hier stellst du auch die Länge ein.', knobs: [
        { key: 'len', name: 'Länge', tip: 'Links tickt sie, Mitte offen, rechts ein Becken. Kurze schneiden offene ab.', min: 15, max: 2500, step: 1, unit: 'ms', log: true },
        { key: 'bright', name: 'Dumpf / hell', tip: 'Links rau und dunkel, rechts fein und spitz.', min: 0, max: 100, step: 1, unit: '%' },
        { key: 'cut', name: 'Abgehackt', tip: 'Links klingt sie aus, rechts bleibt sie laut und bricht plötzlich ab.', min: 0, max: 100, step: 1, unit: '%', def: 0, rare: true },
        { key: 'chop', name: 'Stottern', tip: 'Zerhackt sie in so viele Stücke. Lange Sounds vertragen mehr.', min: 1, max: 8, step: 1, unit: '×', def: 1, rare: true },
        { key: 'swell', name: 'Anschwellen', tip: 'Rechts wird sie immer lauter und reißt dann ab, wie ein Becken rückwärts.', min: 0, max: 100, step: 1, unit: '%', def: 0, rare: true },
      ] },
      { id: 'metal', name: 'Blech', color: '#ffb84d', tip: 'Schiefe Töne, die zusammen nach Metall klingen.', off: { metal: 0 }, knobs: [
        { key: 'metal', name: 'Stärke', tip: 'Links nur Zischen, rechts nur Metall.', min: 0, max: 100, step: 1, unit: '%' },
        { key: 'pitch', name: 'Tonhöhe', tip: 'Braucht Stärke. Links Ölfass, rechts Glöckchen.', min: 20, max: 200, step: 1, unit: 'Hz', log: true, needs: 'metal' },
        { key: 'broken', name: 'Kaputt', tip: 'Braucht Stärke. Verbiegt das Blech, bis es scheppert.', min: 0, max: 100, step: 1, unit: '%', def: 0, rare: true, needs: 'metal' },
      ] },
      { id: 'hit', name: 'Anschlag', color: '#ffe14d', tip: 'Wie der Stock auftrifft.', off: { tick: 0, soft: 0 }, knobs: [
        { key: 'tick', name: 'Tick', tip: 'Mehr Tick setzt sich gegen harte Kicks durch.', min: 0, max: 100, step: 1, unit: '%' },
        { key: 'soft', name: 'Weich', tip: 'Links sofort da, rechts reingeschüttelt wie ein Shaker.', min: 0, max: 60, step: 1, unit: 'ms', def: 0, rare: true },
      ] },
      { id: 'dirt', name: 'Dreck', color: '#b48cff', tip: 'Verzerrung. Macht sie breit und böse.', off: { drive: 0, crush: 0 }, knobs: [
        { key: 'drive', name: 'Verzerrung', tip: 'Links sauber, rechts eine Wand aus Krach.', min: 0, max: 100, step: 1, unit: '%' },
        { key: 'crush', name: 'Zerbröseln', tip: 'Klingt wie ein kaputter Computer.', min: 0, max: 100, step: 1, unit: '%', def: 0, rare: true },
      ] },
      { id: 'room', name: 'Raum', color: '#4aa8ff', tip: 'Kurzer Hall dahinter.', off: { room: 0 }, knobs: [
        { key: 'room', name: 'Stärke', tip: 'Links direkt am Ohr, rechts in einer Fabrikhalle.', min: 0, max: 100, step: 1, unit: '%' },
      ] },
    ],
    presets: [
      { name: '909', params: { len: 70, bright: 70, metal: 45, pitch: 46, tick: 20, drive: 0, room: 0 } },
      { name: 'Tight', params: { len: 28, bright: 90, metal: 70, pitch: 52, tick: 25, drive: 0, room: 0 } },
      { name: 'Offen', params: { len: 380, bright: 65, metal: 40, pitch: 46, tick: 15, drive: 0, room: 0 } },
      { name: 'Shaker', params: { len: 110, bright: 45, metal: 0, pitch: 46, tick: 0, soft: 30, drive: 0, room: 10 } },
      { name: 'Ride', params: { len: 700, bright: 50, metal: 90, pitch: 74, tick: 45, drive: 0, room: 0 } },
      { name: 'Crash', params: { len: 1500, bright: 40, metal: 30, pitch: 61, tick: 20, drive: 10, room: 20 } },
      { name: 'Classic', params: REAL_DRUMS.hat_classic },
      { name: 'Crisp', params: REAL_DRUMS.hat_crisp },
      { name: 'Classic offen', params: REAL_DRUMS.hat_openclassic },
      { name: 'Lang offen', params: REAL_DRUMS.hat_openlong },
      { name: 'Abgehackt', params: { len: 140, bright: 65, metal: 40, pitch: 48, cut: 100, tick: 15, drive: 0, room: 0 } },
      { name: 'Rückwärts', params: { len: 800, bright: 50, metal: 32, pitch: 61, swell: 100, tick: 0, drive: 5, room: 0 } },
      { name: 'Stottern', params: { len: 200, bright: 65, metal: 35, pitch: 50, cut: 85, chop: 4, tick: 20, drive: 10, room: 0 } },
      { name: 'Hardtech', hard: true, params: { len: 60, bright: 75, metal: 50, pitch: 60, tick: 60, drive: 50, room: 0 } },
      { name: 'Gabber', hard: true, params: { len: 260, bright: 55, metal: 35, pitch: 50, tick: 40, drive: 75, room: 0 } },
      { name: 'Schranz', hard: true, params: { len: 130, bright: 30, metal: 60, pitch: 36, tick: 30, drive: 60, room: 25 } },
      { name: 'Blech', hard: true, params: { len: 180, bright: 25, metal: 100, pitch: 95, broken: 60, tick: 50, drive: 35, room: 20 } },
      { name: 'Fabrik', hard: true, params: { len: 240, bright: 15, metal: 95, pitch: 30, broken: 100, tick: 60, drive: 80, room: 80 } },
      { name: 'Industrial', hard: true, params: { len: 90, bright: 35, metal: 70, pitch: 42, broken: 70, tick: 50, drive: 90, crush: 65, room: 45 } },
    ],
  },
  drum: {
    name: 'Trommel',
    myName: 'Meine Trommel',
    cat: 'perc',
    render: renderDrum,
    view: 900,
    fit: true,
    peak: 0.85,
    loop: { alone: [0, 3, 6, 10, 12], beat: [2, 3, 6, 10, 11, 14], with: [['kick', BEATS, 1], ['openhat', OFFBEATS, 0.4]], withText: 'Kick und Hi-Hat' },
    groups: [
      { id: 'skin', name: 'Fell', color: '#e29578', tip: 'Der tiefe Ton der Trommel.', knobs: [
        { key: 'pitch', name: 'Tonhöhe', tip: 'Links eine riesige Trommel, rechts eine kleine.', min: 40, max: 400, step: 1, unit: 'Hz', log: true },
        { key: 'len', name: 'Länge', tip: 'Links trocken, rechts dröhnt sie lange nach.', min: 60, max: 2000, step: 5, unit: 'ms', log: true },
        { key: 'drop', name: 'Absinken', tip: 'Der Ton fällt nach dem Schlag herunter. Rechts fast wie eine Kick.', min: 0, max: 100, step: 1, unit: '%' },
        { key: 'fall', name: 'Fallzeit', tip: 'Braucht Absinken. Links ein kurzer Knall, rechts hört man ihn rutschen.', min: 10, max: 400, step: 1, unit: 'ms', log: true, needs: 'drop' },
      ] },
      { id: 'shell', name: 'Material', color: '#4cc9f0', tip: 'Was außer dem Fell noch mitklingt.', off: { shell: 0 }, knobs: [
        { key: 'shell', name: 'Stärke', tip: 'Links nur der reine Ton, rechts klingt alles mit.', min: 0, max: 100, step: 1, unit: '%' },
        { key: 'tin', name: 'Fell / Blech', tip: 'Braucht Stärke. Links Fell, Mitte Holz, rechts ein Ölfass.', min: 0, max: 100, step: 1, unit: '%', needs: 'shell' },
      ] },
      { id: 'hit', name: 'Schlag', color: '#ffe14d', tip: 'Womit du draufhaust.', off: { hit: 0 }, knobs: [
        { key: 'hit', name: 'Stärke', tip: 'Links weich angetippt, rechts voll draufgehauen.', min: 0, max: 100, step: 1, unit: '%' },
        { key: 'hitHz', name: 'Dumpf / hell', tip: 'Braucht Stärke. Links ein Fuß auf dem Boden, rechts ein Stock.', min: 150, max: 8000, step: 10, unit: 'Hz', log: true, needs: 'hit' },
        { key: 'hitLen', name: 'Schlag-Länge', tip: 'Braucht Stärke. Links ein Tick, rechts rumpelt es nach.', min: 5, max: 900, step: 1, unit: 'ms', log: true, needs: 'hit' },
      ] },
      { id: 'dirt', name: 'Dreck', color: '#b48cff', tip: 'Verzerrung. Macht sie dick und böse.', off: { drive: 0 }, knobs: [
        { key: 'drive', name: 'Verzerrung', tip: 'Links sauber, rechts Industrial.', min: 0, max: 100, step: 1, unit: '%' },
      ] },
      { id: 'room', name: 'Raum', color: '#4aa8ff', tip: 'Dunkler Hall dahinter.', off: { room: 0 }, knobs: [
        { key: 'room', name: 'Stärke', tip: 'Links direkt am Ohr, rechts in einer Höhle.', min: 0, max: 100, step: 1, unit: '%' },
      ] },
    ],
    presets: [
      { name: 'Floor-Tom', params: { pitch: 78, len: 550, drop: 18, fall: 70, shell: 55, tin: 0, hit: 45, hitHz: 2500, hitLen: 30, drive: 12, room: 10 } },
      { name: 'Taiko', params: { pitch: 60, len: 950, drop: 14, fall: 110, shell: 75, tin: 5, hit: 70, hitHz: 1100, hitLen: 60, drive: 25, room: 50 } },
      { name: 'Tribal', params: { pitch: 98, len: 280, drop: 22, fall: 45, shell: 55, tin: 10, hit: 50, hitHz: 1700, hitLen: 20, drive: 30, room: 0 } },
      { name: '808-Tom', params: { pitch: 80, len: 700, drop: 18, fall: 230, shell: 0, tin: 0, hit: 12, hitHz: 1000, hitLen: 50, drive: 0, room: 0 } },
      { name: 'Log-Drum', params: { pitch: 88, len: 450, drop: 45, fall: 28, shell: 40, tin: 45, hit: 20, hitHz: 2600, hitLen: 10, drive: 35, room: 0 } },
      { name: 'Surdo', params: { pitch: 68, len: 650, drop: 7, fall: 60, shell: 20, tin: 0, hit: 30, hitHz: 600, hitLen: 45, drive: 0, room: 0 } },
      { name: 'Holzkiste', params: { pitch: 190, len: 150, drop: 10, fall: 15, shell: 80, tin: 55, hit: 45, hitHz: 2800, hitLen: 10, drive: 15, room: 0 } },
      { name: 'Ölfass', hard: true, params: { pitch: 92, len: 650, drop: 5, fall: 30, shell: 100, tin: 100, hit: 60, hitHz: 3800, hitLen: 20, drive: 30, room: 25 } },
      { name: 'Stampfer', hard: true, params: { pitch: 56, len: 240, drop: 40, fall: 35, shell: 35, tin: 40, hit: 100, hitHz: 420, hitLen: 100, drive: 25, room: 20 } },
      { name: 'Donner', hard: true, params: { pitch: 46, len: 1700, drop: 22, fall: 130, shell: 45, tin: 0, hit: 90, hitHz: 260, hitLen: 900, drive: 40, room: 60 } },
      { name: 'Industrial', hard: true, params: { pitch: 70, len: 420, drop: 30, fall: 60, shell: 90, tin: 80, hit: 80, hitHz: 2500, hitLen: 60, drive: 95, room: 70 } },
    ],
  },
  bass: {
    name: 'Bass',
    myName: 'Mein Bass',
    cat: 'bass',
    render: renderBass,
    view: 750,
    fit: true,
    peak: 0.9,
    loop: { alone: BASSLINE, beat: BASSLINE, with: [['kick', BEATS, 1], ['openhat', OFFBEATS, 0.4]], withText: 'Kick und Hi-Hat' },
    groups: [
      { id: 'body', name: 'Klang', color: '#ff8c42', tip: 'Woraus der Bass gemacht ist.', knobs: [
        { key: 'shape', name: 'Rund / scharf', tip: 'Links weich, Mitte hohl, rechts sägend.', min: 0, max: 100, step: 1, unit: '%' },
        { key: 'fat', name: 'Breit', tip: 'Schiefe Töne dazu, die gegeneinander schweben.', min: 0, max: 100, step: 1, unit: '%' },
        { key: 'len', name: 'Länge', tip: 'Links kurz und hüpfend, rechts so lang wie der Ton im Raster.', min: 60, max: 2000, step: 10, unit: 'ms', log: true, top: 'gehalten' },
        { key: 'punch', name: 'Schlag', tip: 'Fällt am Anfang von oben herunter, wie eine Kick.', min: 0, max: 100, step: 1, unit: '%' },
        { key: 'metal', name: 'Metall', tip: 'Wird kalt und drahtig, wie eine angeschlagene Stahlsaite.', min: 0, max: 100, step: 1, unit: '%', def: 0, rare: true },
      ] },
      { id: 'sub', name: 'Druck', color: '#4aa8ff', tip: 'Sauberer, tiefer Ton darunter. Den spürt man im Bauch.', off: { sub: 0 }, knobs: [
        { key: 'sub', name: 'Stärke', tip: 'Hört man nur auf großen Boxen oder Kopfhörern.', min: 0, max: 100, step: 1, unit: '%' },
      ] },
      { id: 'filter', name: 'Filter', color: '#a4e22e', tip: 'Nimmt die Höhen weg, wie eine Tür zum Club.', off: { bright: 100, acid: 0 }, knobs: [
        { key: 'bright', name: 'Dumpf / hell', tip: 'Links Tür zu, rechts Tür auf.', min: 0, max: 100, step: 1, unit: '%' },
        { key: 'acid', name: 'Zwitschern', tip: 'Die Tür geht bei jedem Ton auf und zu. Rechts Acid.', min: 0, max: 100, step: 1, unit: '%' },
      ] },
      { id: 'move', name: 'Bewegung', color: '#ff9ecb', tip: 'Damit der Bass nicht stillsteht.', off: { swell: 0, wobble: 0 }, knobs: [
        { key: 'swell', name: 'Anschwellen', tip: 'Kommt erst hoch, wenn die Kick vorbei ist.', min: 0, max: 100, step: 1, unit: '%' },
        { key: 'wobble', name: 'Wackeln', tip: 'Wabert und knurrt. Hört man bei langen Tönen.', min: 0, max: 100, step: 1, unit: '%' },
        { key: 'speed', name: 'Wackel-Tempo', tip: 'Braucht Wackeln. Links langsam, rechts Flattern.', min: 1, max: 20, step: 0.5, unit: 'Hz', more: true, def: 6.5, needs: 'wobble' },
      ] },
      { id: 'dirt', name: 'Dreck', color: '#b48cff', tip: 'Verzerrung. Damit hört man ihn auch neben harten Kicks.', off: { drive: 0, bite: 0, fold: 0 }, knobs: [
        { key: 'drive', name: 'Verzerrung', tip: 'Links sauber, Mitte Hardtech, rechts Gabber.', min: 0, max: 100, step: 1, unit: '%' },
        { key: 'bite', name: 'Biss', tip: 'Knurrt und bellt. Hört man auch auf kleinen Boxen.', min: 0, max: 100, step: 1, unit: '%' },
        { key: 'fold', name: 'Zerhacken', tip: 'Zerlegt den Ton in ein sägendes Kreischen.', min: 0, max: 100, step: 1, unit: '%', more: true, def: 0 },
      ] },
    ],
    presets: [
      { name: 'Sub', params: { shape: 0, fat: 0, len: 2000, punch: 5, sub: 80, bright: 25, acid: 0, swell: 0, wobble: 0, drive: 5, bite: 0 } },
      { name: 'Rumble', params: { shape: 20, fat: 25, len: 2000, punch: 10, sub: 60, bright: 28, acid: 0, swell: 65, wobble: 0, drive: 50, bite: 0 } },
      { name: 'Reese', params: { shape: 100, fat: 95, len: 2000, punch: 0, sub: 50, bright: 45, acid: 0, swell: 0, wobble: 0, drive: 25, bite: 0 } },
      { name: 'Acid', params: { shape: 100, fat: 0, len: 450, punch: 0, sub: 20, bright: 35, acid: 85, swell: 0, wobble: 0, drive: 40, bite: 0 } },
      { name: 'Donk', params: { shape: 25, fat: 0, len: 180, punch: 75, sub: 30, bright: 45, acid: 35, swell: 0, wobble: 0, drive: 25, bite: 0 } },
      { name: 'Metall', params: { shape: 0, fat: 0, len: 900, punch: 10, metal: 85, sub: 40, bright: 62, acid: 15, swell: 0, wobble: 0, drive: 20, bite: 0 } },
      { name: 'Hardtech', hard: true, params: { shape: 90, fat: 25, len: 260, punch: 45, sub: 65, bright: 50, acid: 40, swell: 0, wobble: 0, drive: 55, bite: 20 } },
      { name: 'Hard', hard: true, params: { shape: 100, fat: 35, len: 2000, punch: 80, sub: 75, bright: 60, acid: 15, swell: 0, wobble: 0, drive: 85, bite: 40 } },
      { name: 'Reverse', hard: true, params: { shape: 85, fat: 30, len: 2000, punch: 0, sub: 60, bright: 55, acid: 0, swell: 95, wobble: 0, drive: 75, bite: 30 } },
      { name: 'Gabber', hard: true, params: { shape: 60, fat: 20, len: 380, punch: 70, sub: 45, bright: 80, acid: 0, swell: 0, wobble: 0, drive: 100, bite: 65 } },
      { name: 'Knurr', hard: true, params: { shape: 80, fat: 40, len: 2000, punch: 10, sub: 45, bright: 58, acid: 50, swell: 0, wobble: 70, drive: 70, bite: 55, speed: 9 } },
      { name: 'Industrial', hard: true, params: { shape: 45, fat: 70, len: 700, punch: 35, sub: 50, bright: 70, acid: 10, swell: 0, wobble: 25, drive: 80, bite: 80, speed: 14, fold: 55 } },
    ],
  },
  synth: {
    name: 'Synth',
    myName: 'Mein Synth',
    cat: 'synth',
    render: renderNote,
    view: 750,
    fit: true,
    peak: 0.8,
    loop: { alone: RIFF, beat: RIFF, with: [['kick', BEATS, 1], ['openhat', OFFBEATS, 0.5]], withText: 'Kick und Hi-Hat' },
    groups: [
      { id: 'body', name: 'Klang', color: '#5ad1ff', tip: 'Woraus der Ton gemacht ist.', knobs: [
        { key: 'shape', name: 'Rund / scharf', tip: 'Links weich, Mitte hohl, rechts sägend.', min: 0, max: 100, step: 1, unit: '%' },
        { key: 'fat', name: 'Fett', tip: 'Viele leicht schiefe Töne gleichzeitig, wie beim Hoover.', min: 0, max: 100, step: 1, unit: '%' },
        { key: 'chord', name: 'Akkord', tip: 'Ein Klick klingt nach mehreren Tönen: der Rave-Stab.', min: 0, max: 100, step: 1, unit: '%' },
        { key: 'len', name: 'Länge', tip: 'Links kurz gezupft, rechts so lang wie der Ton im Raster.', min: 60, max: 2000, step: 10, unit: 'ms', log: true, top: 'gehalten' },
      ] },
      { id: 'voice', name: 'Stimme', color: '#ff8fd0', tip: 'Lässt den Ton singen, wie die hohen Stimmen im Happy Hardcore.', off: { voice: 0, hall: 0 }, knobs: [
        { key: 'voice', name: 'Stärke', tip: 'Links Synth, rechts nur noch Stimmen.', min: 0, max: 100, step: 1, unit: '%', def: 0, rare: true },
        { key: 'high', name: 'Piepsig', tip: 'Braucht Stärke. Links normale Stimme, rechts Micky Maus.', min: 0, max: 100, step: 1, unit: '%', def: 50, needs: 'voice' },
        { key: 'real', name: 'Echt', tip: 'Braucht Stärke. Links Computerstimme, rechts echte Sängerinnen, hochgepitcht.', min: 0, max: 100, step: 1, unit: '%', more: true, def: 0, needs: 'voice' },
        { key: 'mouth', name: 'Uuh / Aah / Iih', tip: 'Braucht Stärke. Wie weit der Mund offen ist.', min: 0, max: 100, step: 1, unit: '%', more: true, def: 50, needs: 'voice' },
        { key: 'hall', name: 'Hall', tip: 'Schiebt den Ton nach hinten in eine große Halle.', min: 0, max: 100, step: 1, unit: '%', more: true, def: 0 },
      ] },
      { id: 'filter', name: 'Filter', color: '#a4e22e', tip: 'Nimmt die Höhen weg, wie eine Tür zum Club.', off: { bright: 100, acid: 0 }, knobs: [
        { key: 'bright', name: 'Dumpf / hell', tip: 'Links Tür zu, rechts Tür auf.', min: 0, max: 100, step: 1, unit: '%' },
        { key: 'acid', name: 'Zwitschern', tip: 'Die Tür geht bei jedem Ton auf und zu. Rechts quietscht es wie Acid.', min: 0, max: 100, step: 1, unit: '%' },
      ] },
      { id: 'move', name: 'Bewegung', color: '#ff9d4a', tip: 'Damit der Ton nicht stillsteht.', off: { slide: 0, wobble: 0 }, knobs: [
        { key: 'slide', name: 'Reinrutschen', tip: 'Der Ton kommt von unten hochgezogen.', min: 0, max: 100, step: 1, unit: '%' },
        { key: 'wobble', name: 'Wackeln', tip: 'Eiert und wabert. Hört man bei langen Tönen.', min: 0, max: 100, step: 1, unit: '%' },
        { key: 'speed', name: 'Wackel-Tempo', tip: 'Braucht Wackeln. Links Sirene, rechts Flattern.', min: 1, max: 20, step: 0.5, unit: 'Hz', more: true, def: 6.5, needs: 'wobble' },
      ] },
      { id: 'dirt', name: 'Dreck', color: '#b48cff', tip: 'Verzerrung. Macht aus Trance Hardcore.', off: { drive: 0, crush: 0 }, knobs: [
        { key: 'drive', name: 'Verzerrung', tip: 'Links sauber, rechts schreit er.', min: 0, max: 100, step: 1, unit: '%' },
        { key: 'crush', name: 'Zerbröseln', tip: 'Klingt wie ein kaputter Computer.', min: 0, max: 100, step: 1, unit: '%', more: true, def: 0 },
      ] },
    ],
    presets: [
      { name: 'Rave-Stab', hard: true, params: { shape: 100, fat: 45, chord: 90, len: 330, bright: 45, acid: 35, slide: 0, wobble: 0, drive: 10 } },
      { name: 'Hoover', hard: true, params: { shape: 90, fat: 100, chord: 0, len: 2000, bright: 75, acid: 0, slide: 55, wobble: 12, drive: 20 } },
      { name: 'Acid', params: { shape: 100, fat: 0, chord: 0, len: 420, bright: 22, acid: 90, slide: 0, wobble: 0, drive: 45 } },
      { name: 'Pluck', params: { shape: 75, fat: 25, chord: 0, len: 200, bright: 40, acid: 45, slide: 0, wobble: 0, drive: 0 } },
      { name: 'Supersaw', params: { shape: 100, fat: 85, chord: 30, len: 2000, bright: 90, acid: 0, slide: 0, wobble: 0, drive: 0 } },
      { name: 'Screech', hard: true, params: { shape: 80, fat: 20, chord: 0, len: 1200, bright: 55, acid: 75, slide: 45, wobble: 35, drive: 90 } },
      { name: 'Aaah', params: AAAH },
      { name: 'Uuuh', params: { shape: 85, fat: 60, chord: 0, len: 2000, bright: 85, acid: 0, slide: 0, wobble: 0, drive: 0, voice: 100, high: 30, mouth: 8, hall: 55 } },
      { name: 'Rave-Uuuh', params: SINGERS_UH },
      { name: 'Orgel', params: { shape: 30, fat: 15, chord: 60, len: 260, bright: 60, acid: 0, slide: 0, wobble: 0, drive: 25 } },
      { name: 'Sirene', hard: true, params: { shape: 50, fat: 10, chord: 0, len: 2000, bright: 65, acid: 20, slide: 90, wobble: 90, drive: 30 } },
      { name: 'Happy-Stab', hard: true, params: { shape: 100, fat: 80, chord: 60, len: 300, bright: 82, acid: 15, slide: 0, wobble: 0, drive: 5 } },
      { name: 'Happy-Aaah', hard: true, params: { shape: 100, fat: 70, chord: 55, len: 450, bright: 95, acid: 0, slide: 0, wobble: 0, drive: 25, voice: 100, high: 80, mouth: 55, hall: 35 } },
      { name: 'Rave-Aaah', hard: true, params: SINGERS_AH },
      { name: 'Gabber-Lead', hard: true, params: { shape: 75, fat: 60, chord: 0, len: 700, bright: 70, acid: 20, slide: 30, wobble: 0, drive: 85 } },
      { name: 'Alarm', hard: true, params: { shape: 60, fat: 30, chord: 0, len: 2000, bright: 75, acid: 0, slide: 0, wobble: 85, drive: 60, speed: 3 } },
      { name: 'Industrial', hard: true, params: { shape: 50, fat: 45, chord: 20, len: 900, bright: 60, acid: 30, slide: 0, wobble: 40, drive: 90, speed: 12, crush: 65 } },
    ],
  },
};

export const knobsOf = (kit) => kit.groups.flatMap((g) => g.knobs);

// Werte prüfen und Fehlendes ergänzen. off: Liste der ausgeschalteten Zutaten, ihre Regler-Werte bleiben gemerkt.
export function cleanParams(kitId, params) {
  const kit = KITS[kitId];
  const out = {};
  for (const { key, min, max, def } of knobsOf(kit)) {
    const v = params?.[key];
    out[key] = Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : def ?? kit.presets[0].params[key];
  }
  const off = kit.groups.filter((g) => g.off && Array.isArray(params?.off) && params.off.includes(g.id)).map((g) => g.id);
  if (off.length) out.off = off;
  const from = Number.isFinite(params?.from) ? Math.max(0, params.from) : 0;
  if (from) out.from = from;
  if (Number.isFinite(params?.to)) out.to = Math.max(from + MIN_CUT, params.to);
  if (params?.fadeOut > 0 && Number.isFinite(params.fadeOut)) out.fadeOut = params.fadeOut;
  return out;
}

// Klang ausrechnen, fertig zugeschnitten: { data, seconds }.
// dur: Länge des Tons in Sekunden, nur bei Synths. pace: so viel mal so lange dauert jede Bewegung darin (Anschlag, Wackeln …), nur bei gestauchten Tönen.
// Die Länge selbst steckt dann schon in len.
export function renderKit(kitId, params, rate, pitch = 1, len = 1, dur = undefined, pace = 1) {
  const { data, seconds } = renderWhole(kitId, params, rate, pitch, len, dur, pace);
  const cut = cutOf(params, seconds, len);
  if (!cut.from && cut.to === seconds) return { data, seconds };
  const out = data.slice(Math.round(cut.from * rate), Math.round(cut.to * rate));
  const ramp = (sec, at) => {
    const n = Math.min(out.length, Math.round(sec * rate));
    for (let i = 0; i < n; i++) out[at(i)] *= i / n;
  };
  if (cut.from) ramp(FADE_IN, (i) => i);
  if (cut.to < seconds) ramp(FADE_OUT, (i) => out.length - 1 - i);
  fadeEnd(out, cut.fade * rate, out.length);
  return { data: out, seconds: cut.to - cut.from };
}

// Die n Werte vor der Stelle end ausfaden.
export function fadeEnd(d, n, end) {
  for (let i = Math.max(0, Math.ceil(end - n)); i < Math.min(end, d.length); i++) d[i] *= fadeCurve((end - i) / n);
}

// Zuschnitt { from, to, fade } in Sekunden für einen Sound, der ganz `seconds` lang ist. Wird er kürzer oder länger gestellt (len),
// wandern Ende und Fade mit.
export function cutOf({ from = 0, to = Infinity, fadeOut = 0 }, seconds, len = 1) {
  const min = MIN_CUT / 1000;
  const start = Math.max(0, Math.min(from / 1000, seconds - min));
  const end = Math.min(seconds, Math.max(start + min, (to / 1000) * len));
  return { from: start, to: end, fade: end < seconds ? Math.min(end - start, (fadeOut / 1000) * len) : 0 };
}

// Ohne Zuschnitt: { data: der ganze Sound, parts: einzelne Zutaten daraus fürs Bild, seconds }.
// pitch und len: Klang-Regler tiefer/höher und kürzer/länger (siehe tune.js), beide als Faktor.
export function renderWhole(kitId, params, rate, pitch = 1, len = 1, dur = undefined, pace = 1) {
  const kit = KITS[kitId];
  const p = { ...params };
  for (const g of kit.groups) if (params.off?.includes(g.id)) Object.assign(p, g.off);
  return kit.render(p, rate, pitch, len, dur, pace);
}

// Zufall, der trotzdem nach der Sorte klingt: irgendwo zwischen zwei Startpunkten, dazu jeder Regler ein bisschen verdreht.
export function randomParams(kitId) {
  const kit = KITS[kitId];
  const pick = () => cleanParams(kitId, kit.presets[Math.floor(Math.random() * kit.presets.length)].params);
  const a = pick(), b = pick(), out = {};
  for (const k of knobsOf(kit)) {
    const pos = toPos(k, a[k.key]) + (toPos(k, b[k.key]) - toPos(k, a[k.key])) * Math.random();
    // Regler, die in beiden auf 0 stehen, bleiben meistens dort.
    const jitter = pos === 0 && Math.random() < 0.7 ? 0 : (Math.random() - 0.5) * 0.24;
    out[k.key] = fromPos(k, pos + jitter);
  }
  return cleanParams(kitId, out);
}

// Stellung des Schiebereglers (0 bis 1) und zurück.
export const toPos = (k, v) => (k.log ? Math.log(v / k.min) / Math.log(k.max / k.min) : (v - k.min) / (k.max - k.min));
export function fromPos(k, pos) {
  const x = Math.max(0, Math.min(1, pos));
  const v = k.log ? k.min * Math.pow(k.max / k.min, x) : k.min + (k.max - k.min) * x;
  return Math.round(v / k.step) * k.step;
}

// Wird der Baukasten mit Tönen gespielt statt als Drum-Schlag?
export const playsNotes = (kitId) => ['bass', 'synth'].includes(KITS[kitId]?.cat);
