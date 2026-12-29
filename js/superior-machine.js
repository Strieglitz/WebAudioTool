// „Superior Machine“ von PP_RhuM, nachgebaut mit den eingebauten Sounds. Takte, Kick-Muster und Töne sind am Original ausgemessen,
// Takt für Takt an derselben Stelle. Die Klänge sind nur ähnlich, und die gesprochene Stimme aus der Pause fehlt.
// Das Original steht unter CC BY 4.0: Der Name und der Link in CREDIT müssen überall dabeistehen, wo der Nachbau zu hören ist.
// Takte zählen hier ab 0, Tonhöhen ab A wie im ganzen Tool. Der Track steht fest auf Fis, das ist −3.

import { DRUM_BY_ID } from './instruments.js';

export const REMAKE_NAME = 'Superior Machine (Nachbau, PP_RhuM, CC BY 4.0)';

export const CREDIT = {
  title: 'Superior Machine', artist: 'PP_RhuM', license: 'CC BY 4.0',
  url: 'https://pprhum.bandcamp.com/track/superior-machine-aside-303',
  licenseUrl: 'https://creativecommons.org/licenses/by/4.0/deed.de',
};

// Zu jedem Abschnitt, in derselben Reihenfolge wie sections, wie in example-song.js.
export const REMAKE_LESSONS = [
  {
    what: 'Ein Ticken auf jedem Beat, Rauschen kommt langsam hoch, dazu dumpfe Schläge. Ab Takt 9 brummt ein tiefer Ton, der leicht eiert.',
    why: 'Es gibt noch keine Kick, aber das Ticken verrät schon das Tempo. Der eiernde Bass macht unruhig, weil er nicht auf einem Ton stehen bleibt.',
    tryIt: 'Im Baustein „Bass eiert“ alle Töne auf dieselbe Höhe ziehen und hören, wie die Spannung verschwindet.',
  },
  {
    what: 'Kick, Bass, offene Hi-Hat und Clap sind auf einen Schlag da. Ab Takt 25 kommen schnelle Hi-Hats dazu.',
    why: 'Der Bass spielt nur einen einzigen Ton, immer in der Lücke nach der Kick. Zusammen klingen beide wie ein rollender Motor. Dieser Ton bleibt den ganzen Track gleich.',
    tryIt: 'Ebene „Bass“ stumm schalten. Die Kick wirkt sofort dünn und allein.',
  },
  {
    what: 'Zwei Sirenen steigen einen Takt lang nach oben und fangen dann wieder unten an. Im vierten Takt fällt eine herunter.',
    why: 'Der Beat ändert sich kaum. Allein die Bewegung nach oben macht Druck, und der vierte Takt sagt dem Ohr: Jetzt geht es von vorne los.',
    tryIt: 'Baustein „Sirenen steigen“ öffnen. Die Töne liegen da wie eine Treppe, die kannst du steiler oder flacher machen.',
  },
  {
    what: 'Acid kommt dazu. Es spielt nur einen Ton, aber der Filter saust bei jedem Anschlag von oben nach unten.',
    why: 'Die Anschläge kommen meist alle sechs Steps, die Kick alle vier. Beide laufen gegeneinander, und das klingt viel komplizierter, als es ist.',
    tryIt: 'Im Baustein „Acid Dreier“ einen Ton um zwei Steps verschieben und hören, wie der Groove kippt.',
  },
  {
    what: 'Das Acid wird dichter: kurze Zwitscherer zwischen den langen. Die Kick stolpert jetzt fast in jedem zweiten Takt.',
    why: 'Neue Töne gibt es keine, nur mehr Schläge. So steigt die Energie, ohne dass ein neues Instrument nötig ist.',
    tryIt: 'Die Bausteine „Kick gerade“ und „Kick-Fill 1“ nacheinander anhören. Der Unterschied ist ein einziger Schlag.',
  },
  {
    what: 'Kick und Bass sind weg. Nach dem Einschlag bleiben Sirenen, eine steigt ganz langsam, andere kippen nach unten. Am Ende stolpert die Kick zurück.',
    why: 'Acht Takte ohne Boden reichen, damit der nächste Drop wieder groß wirkt. Die langsame Sirene zieht dich dorthin.',
    tryIt: 'Den Baustein „Sirene lang“ löschen. Die Pause steht dann still.',
  },
  {
    what: 'Ein schneller Puls auf jedem Step ersetzt das Acid. Der Clap sitzt zuerst schräg, ab Takt 121 wieder normal.',
    why: 'Nach der Pause kommt etwas Neues statt einer Wiederholung. Der Puls lässt den Track schneller wirken, obwohl das Tempo gleich bleibt.',
    tryIt: 'Im Baustein „Acid pulsiert“ einzelne Töne löschen. Schon zwei Lücken geben dem Puls einen eigenen Rhythmus.',
  },
  {
    what: 'Derselbe Beat, darüber liegt ein hoher, schimmernder Klang.',
    why: 'Oben war noch Platz. Ein leiser langer Ton macht den Raum größer, ohne dem Beat etwas wegzunehmen.',
    tryIt: 'Baustein „Schimmer“ lauter und leiser stellen. Er soll kaum auffallen, aber fehlen, wenn er weg ist.',
  },
  {
    what: 'Zwanzig Takte ohne Kick. Der Puls läuft weiter, darunter wechseln drei lange Töne. In der Mitte kracht ein Einschlag. Im Original ist danach vermutlich eine Stimme zu hören, die fehlt hier.',
    why: 'Der Puls hält den Track am Laufen, während sich alles andere ausruht. Hier wechseln zum ersten Mal die Töne, darum fühlt es sich nach Melodie an.',
    tryIt: 'Sprich selbst etwas ein und leg es in die Takte 184 bis 188.',
  },
  {
    what: 'Alles kommt zurück, mit dem dichtesten Acid im ganzen Track. Dreimal rattert die Kick doppelt so schnell.',
    why: 'Der Höhepunkt mischt nur, was du schon kennst. Nach der langen Pause reicht das völlig.',
    tryIt: 'Baustein „Kick rattert“ öffnen und an eine andere Stelle in der Zeitleiste ziehen.',
  },
  {
    what: 'Das Acid spielt jetzt immer paarweise: ein heller Ton, direkt danach ein dumpfer. Am Ende ein letzter Schlag, der ausklingt.',
    why: 'Das Muster wird einfacher und wiederholt sich jeden Takt. So merkt man, dass der Track zu Ende geht.',
    tryIt: 'Baustein „Acid doppelt“ kopieren und die Abstände ändern.',
  },
];

// Kick in jedem Takt, der nicht einfach gerade durchläuft.
const STRAIGHT = 'x...x...x...x...';
const KICKS = {
  'x...x...x...x..x': [43, 58, 78, 80, 83, 86, 90, 91, 98, 102],
  'x...x...x..x..x.': [57, 73, 77, 81, 89, 97],
  'x...x...x...x.x.': [85, 93, 101, 163, 194, 223],
  'x...x...x.x.....': [131, 139, 147, 191],
  'x..xx...x...x...': [53, 59, 62],
  'x...x...x...xx..': [95, 103, 155],
  'x...x...x.x.x...': [47, 118],
  'x...x...........': [55, 79],
  'x...........x...': [119, 195],
  'x.......x.......': [150, 243],
  'x.x.x.....x.x...': [151, 235],
  'x...x...x.......': [23, 39],
  'x..xx...x.x.x...': [35],
  'x..xx...x...x..x': [51],
  'x.x.x.x...x.....': [54],
  'x...x...x..xx...': [61],
  'x..xx...x..x..x.': [65],
  'x..xx...x...x.x.': [69],
  'x...x.......x...': [70],
  'x...x.....x.x...': [71],
  'x.x.x...x...x...': [74],
  'x...x...x...x.xx': [84],
  'x...x...x.x....x': [87],
  'x.x.x...x...x..x': [88],
  'x...x.x.......x.': [111],
  'x.x.x...x...x.x.': [143],
  'x...x.x..x.x..x.': [159],
  'x...x.x.x...x...': [225],
  'x...............': [168, 210, 244],
  '................': [104, 105, 106, 107, 108, 109, 110, 211, 227],
};
const ROLLS = [199, 207, 215]; // hier rattert die Kick doppelt so schnell

export function superiorMachine() {
  const B = {}, clips = [];
  const C = { kick: '#ff4d6d', drums: '#06d6a0', bass: '#f78c6b', acid: '#ffe8a3', zap: '#a4e22e', siren: '#4cc9f0', pad: '#9b8cff', air: '#f15bb5', acc: '#e6e9f0' };
  const F = -3;
  const bau = (id, name, color, bars, { d = {}, notes, ...more } = {}) => {
    const steps = bars * 16, pattern = {};
    for (const [k, s] of Object.entries(d)) { const r = [...s.replaceAll(' ', '')]; pattern[k] = Array.from({ length: steps }, (_, i) => (r[i % r.length] === 'x' ? 1 : 0)); }
    B[id] = { name, color, steps, instruments: [...new Set([...Object.keys(pattern), ...(notes || []).map((n) => n.sound)])],
      ...(Object.keys(d).length && { pattern }), ...(notes && { notes }), ...more };
  };
  const put = (track, id, from, to, extra = {}) => {
    const len = B[id].steps / 16;
    for (let b = from; b + len <= (to ?? from + len) + 1e-9; b += len) clips.push({ track, baustein: id, start: b * 4, ...extra });
  };
  const tone = (sound, s, p, len, v) => ({ s, p, len, sound, ...(v != null && { v }) });

  // ---------- Kick ----------
  const tunes = { kick_deep: { pitch: 5, hard: 0.7 } }; // fällt wie im Original bis auf 58 Hz
  bau('k0', 'Kick gerade', C.kick, 1, { d: { kick_deep: STRAIGHT }, tunes });
  const kickIn = new Map();
  Object.entries(KICKS).forEach(([p, bars], i) => {
    if (!p.includes('x')) { for (const b of bars) kickIn.set(b, null); return; }
    bau('k' + (i + 1), `Kick-Fill ${i + 1}`, C.kick, 1, { d: { kick_deep: p }, tunes });
    for (const b of bars) kickIn.set(b, 'k' + (i + 1));
  });
  bau('kr0', 'Rattern', C.kick, 1, { d: { kick_deep: 'xxxxxxxxxxxx....' }, tunes: { kick_deep: { pitch: 5, len: -0.6, hard: 0.7 } }, volume: 0.8 });
  bau('kr', 'Kick rattert', C.kick, 1, { d: { kick_deep: 'x...x...........' }, tunes, children: [{ baustein: 'kr0', start: 2, lane: 0, speed: 2 }] });
  for (const b of ROLLS) kickIn.set(b, 'kr');
  for (let b = 16; b < 245; b++) {
    if (b > 168 && b < 188) continue;
    const id = kickIn.has(b) ? kickIn.get(b) : 'k0';
    if (id) put('e1', id, b);
  }

  // ---------- Drums ----------
  bau('h1', 'Offbeat-Hat', C.drums, 1, { d: { hat_open909: '..x...x...x...x.', hat_dirty: '..x...x...x...x.' } });
  bau('h2', 'Hi-Hat Ticken', C.drums, 1, { d: { hat_tight: 'xx.x.x.xxx.x.x.x' } });
  bau('c1', 'Clap', C.drums, 1, { d: { clap_909: '....x.......x...', snare_noise: '....x.......x...' }, volume: 1.5 });
  bau('c2', 'Clap verschoben', C.drums, 1, { d: { clap_909: 'x...........x...', snare_noise: 'x...........x...' }, volume: 1.5 });
  bau('d1', 'Drums Anfang', C.drums, 1, { children: [{ baustein: 'h1', start: 0, lane: 0 }, { baustein: 'c1', start: 0, lane: 1 }] });
  bau('d2', 'Drums voll', C.drums, 1, { children: [...B.d1.children, { baustein: 'h2', start: 0, lane: 2 }] });
  bau('d3', 'Drums schräg', C.drums, 1, { children: [{ baustein: 'h1', start: 0, lane: 0 }, { baustein: 'c2', start: 0, lane: 1 }] });
  put('e2', 'd1', 16, 24);
  for (const [a, b] of [[24, 104], [120, 168], [188, 243]]) put('e2', 'd2', a, b);
  put('e2', 'd3', 112, 120);
  bau('t1', 'Ticken', C.drums, 1, { d: { snare_rim: STRAIGHT }, volume: 0.5 });
  put('e2', 't1', 0, 16);

  // ---------- Bass: ein einziger Ton, der in den Lücken der Kick brummt ----------
  const beats = [0, 4, 8, 12];
  bau('b1', 'Bass brummt', C.bass, 1, { notes: beats.flatMap((s) => [tone('sub', s + 1.9, 9, 2), { ...tone('bass_reese', s + 2, 9, 1.8, 0.5), fx: { filter: -0.35 } }]) });
  for (const [a, b] of [[16, 23], [24, 39], [40, 55], [56, 70], [72, 79], [80, 104], [112, 119], [120, 150], [152, 168], [188, 195], [196, 210], [212, 227], [228, 243]]) put('e3', 'b1', a, b);
  bau('b2', 'Bass eiert', C.bass, 4, { notes: [8, 7, 7, 8, 8, 7, 7, 6, 7, 8, 8, 7, 6, 6, 7, 7].map((p, i) => tone('bass_reese', i * 4, p, 4.2)), fxCurves: { filter: [[0, -0.4], [64, -0.2]] } });
  put('e3', 'b2', 8, 16);

  // ---------- Acid: immer derselbe Ton, nur der Filter saust nach unten ----------
  const long = (s, v) => ({ ...tone('bass_zap', s, F, 2.6, v) });
  const short = (s, v = 0.8) => ({ ...tone('bass_zap', s, F, 0.9, v), tune: { len: -0.3 }, fx: { filter: -0.12 } });
  const low = (s, v = 0.8) => ({ ...tone('bass_zap', s, F, 1.2, v), fx: { filter: -0.35 } });
  const S = (bar, list, make) => list.map((s) => make(bar * 16 + s));
  bau('a1', 'Acid Dreier', C.acid, 4, { notes: [2, 10, 16, 22, 30, 36, 42, 48, 54, 62].map((s) => long(s)) });
  bau('a2', 'Acid zwitschert', C.acid, 2, { notes: [...S(0, [2, 10], long), ...S(0, [1, 5, 9, 13, 14, 15], short), ...S(1, [2, 9], long), ...S(1, [1, 5, 11, 13, 14, 15], short), ...S(1, [12], low)] });
  bau('a3', 'Acid stolpert', C.acid, 2, { notes: [...S(0, [2, 10, 14], long), ...S(0, [5, 12], low), ...S(1, [2, 9, 14], long), ...S(1, [5, 11, 12], low)] });
  bau('a4', 'Acid dicht', C.acid, 2, { notes: [...S(0, [1, 5], short), ...S(0, [6, 10], long), ...S(0, [12, 14], low), ...S(1, [2, 6, 14], long), ...S(1, [1, 5], short), ...S(1, [8, 10], low)] });
  bau('a5', 'Acid doppelt', C.acid, 1, { notes: [...S(0, [2, 6, 10], (s) => tone('bass_zap', s, F, 1)), ...S(0, [3, 7, 11, 14], low)] });
  bau('a6', 'Acid pulsiert', C.zap, 1, { notes: Array.from({ length: 16 }, (_, s) => [{ ...tone('bass_zap', s, F, 0.8, s % 4 ? 0.4 : 0.25), fx: { filter: -0.42 } }, tone('sub', s, 37, 0.45, 0.32), tone('sub', s + 0.45, 33, 0.5, 0.26)]).flat() });
  put('e4', 'a1', 56, 72); put('e4', 'a2', 72, 78); put('e4', 'a2', 80, 88); put('e4', 'a3', 88, 104);
  put('e4', 'a6', 112, 119); put('e4', 'a6', 120, 150); put('e4', 'a6', 152, 183);
  put('e4', 'a4', 188, 194); put('e4', 'a4', 196, 210); put('e4', 'a4', 212, 226); put('e4', 'a5', 228, 243);

  // ---------- Sirenen: viele kurze Töne, jeder ein Stück höher ----------
  const slide = (from, to, len, at, v) => Array.from({ length: len }, (_, i) => tone('sub', at + i, Math.round(from + ((to - from) * i) / (len - 1)), 1.1, v));
  const up = { tunes: { sub: { pitch: 12 } }, fx: { room: 0.25 } };
  const rise = (at) => [...slide(21, 39, 16, at, 0.24), ...slide(36, 44, 16, at, 0.18)];
  bau('s1', 'Sirenen steigen', C.siren, 4, { ...up, notes: [...rise(0), ...rise(16), ...rise(32), ...slide(36, 21, 16, 48, 0.24)] });
  bau('s2', 'Sirene hoch und runter', C.siren, 4, { ...up, notes: [...rise(0), ...slide(39, 14, 16, 18, 0.24), ...slide(14, 30, 28, 36, 0.24)] });
  bau('s3', 'Sirene lang', C.siren, 4, { ...up, notes: [...slide(12, 44, 64, 0, 0.28)] });
  bau('s4', 'Sirenen kippen', C.siren, 4, { ...up, notes: [0, 8, 16, 24, 32, 40, 48].flatMap((s) => slide(30, 10, 12, s, 0.18)) });
  put('e5', 's1', 40, 72); put('e5', 's2', 72, 108); put('e5', 's4', 108);
  put('e6', 's3', 106);

  // ---------- Flächen und Stimmen ----------
  bau('f1', 'Fläche', C.pad, 4, { notes: [tone('syn_dark', 0, 9, 15), tone('syn_dark', 16, 16, 16), tone('syn_dark', 38, 14, 18)], fx: { room: 0.35, filter: -0.2 } });
  bau('f2', 'Schimmer', C.air, 4, { notes: [tone('syn_aaah', 4, 11, 24), tone('syn_aaah', 12, 12, 10), tone('syn_aaah', 32, 9, 20)], fx: { room: 0.45 }, volume: 0.35 });
  put('e6', 'f1', 168, 184); put('e8', 'f2', 136, 148); put('e8', 'f2', 152, 184); put('e8', 'f2', 196, 208); put('e8', 'f2', 212, 224);

  // ---------- Rauschen, Becken, Einschläge ----------
  const hold = (bars) => 'x'.repeat(bars * 16);
  bau('n1', 'Rauschen kommt', C.acc, 8, { d: { hat_noise: hold(8) }, fxCurves: { volume: [[0, 0], [16, 0.2], [64, 1], [128, 0.8]], filter: [[0, -0.5], [128, -0.2]] }, fx: { room: 0.5 }, volume: 0.35 });
  put('e7', 'n1', 0, 16);
  bau('n2', 'Tür auf', C.acc, 2, { d: { snare_fat: 'x.......x.......' }, fx: { room: 0.6, filter: -0.3 }, volume: 0.35 });
  put('e6', 'n2', 4, 16);
  bau('x1', 'Crash', C.acc, 2, { d: { hat_crash: 'x' + '.'.repeat(31) }, fx: { room: 0.2 } });
  for (const b of [16, 24, 40, 48, 56, 64, 72, 80, 88, 96, 112, 120, 128, 136, 144, 152, 160, 188, 196, 204, 212, 220, 228, 236]) put('e7', 'x1', b);
  bau('x2', 'Einschlag', C.acc, 4, { d: { kick_boom: 'x' + '.'.repeat(63), hat_crash: 'x' + '.'.repeat(63) }, fx: { room: 0.6, filter: -0.3 } });
  for (const b of [104, 168, 176, 244]) put('e7', 'x2', b);
  bau('x3', 'Laser fallen', C.zap, 4, { notes: [[0, 9], [6, 4], [16, 12], [24, 2], [28, 7]].map(([s, p]) => tone('syn_laser', s, p, 1)), fx: { echo: 0.5, room: 0.4 }, volume: 0.4 });
  put('e5', 'x3', 177); put('e5', 'x3', 183);

  const cut = (...p) => p.map(([bar, v]) => [bar * 16, v]);
  const tracks = [
    { name: 'Kick' },
    { name: 'Drums', fxCurves: { volume: cut([0, 0], [8, 0.8], [15, 0.8], [16, 1]) } },
    { name: 'Bass' },
    { name: 'Acid', fxCurves: { filter: cut([0, 0], [167, 0], [168, 0.55], [183, 0.55], [187, 0]) } },
    { name: 'Sirenen' },
    { name: 'Flächen' },
    { name: 'Becken' },
    { name: 'Schimmer' },
  ].map((t, i) => ({ id: 'e' + (i + 1), ...t }));

  const sections = [
    ['Intro', 0, 16], ['Beat', 16, 40, '#ffb84d'], ['Sirenen', 40, 56, '#4cc9f0'], ['Acid', 56, 72, '#c8e05a'], ['Acid dichter', 72, 104, '#a4e22e'], ['Pause', 104, 112],
    ['Puls', 112, 136, '#f78c6b'], ['Puls mit Schimmer', 136, 168, '#f15bb5'], ['Große Pause', 168, 188, '#9b8cff'], ['Finale', 188, 228, '#ff4d6d'], ['Schluss', 228, 246, '#7ea6e0'],
  ].map(([name, from, to, color]) => ({ name, from, to, ...(color && { color }) }));

  const volumes = { master: 0.86, kick_deep: 0.9, sub: 0.45, bass_zap: 0.94, hat_dirty: 1.3, hat_open909: 1.3, hat_tight: 1.4, clap_909: 1.4, snare_noise: 1.5 };
  const used = new Set(Object.values(B).flatMap((b) => Object.keys(b.pattern || {})));
  return { tempo: 165, songBars: 246, nextId: 1, bausteine: B, tracks, sections, clips, free: {}, volumes, muted: {}, sounds: [...used].filter((s) => !DRUM_BY_ID[s].core), samples: [] };
}
