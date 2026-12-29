// Der Beispiel-Track aus der Referenz: ein ganzer Song von Intro bis Outro, mit einer Erklärung zu jedem Abschnitt (LESSONS).
// Er benutzt nur eingebaute Sounds. So kommt beim Öffnen als eigener Song nichts in die Sound-Bibliothek.
// Ändert sich etwas an seinem Ablauf, müssen die Texte in LESSONS noch dazu passen.

import { DRUM_BY_ID } from './instruments.js';

export const EXAMPLE_NAME = 'Beispiel-Track zum Lernen';

// Zu jedem Abschnitt, in derselben Reihenfolge wie sections: was passiert, warum, und was man damit ausprobieren kann.
export const LESSONS = [
  {
    what: 'Kick und ein dunkles Brummen. Ab Takt 5 tickt eine Hi-Hat, ab Takt 9 spielt eine Glocke vier Töne. Die Kick klingt erst dumpf und wird langsam heller.',
    why: 'Der Anfang verrät noch wenig. Die vier Töne sind aber schon der Anfang der Melodie, die später groß kommt. Dein Ohr kennt sie dann bereits.',
    tryIt: 'Unter der Ebene „Kick“ ist die Filter-Kurve schon aufgeklappt. Verschieb ihre Punkte, dann öffnet sich die Kick früher oder später.',
  },
  {
    what: 'Bass und offene Hi-Hat hüpfen zwischen den Kicks, ab Takt 25 kommt der Clap dazu, darunter schon leise der Rave-Stab. Am Ende fallen Bass und Kick weg.',
    why: 'Etwa alle acht Takte kommt etwas Neues, so wird es ständig voller. Die Lücke am Schluss macht den Drop hart: Nach fast nichts wirkt alles doppelt so laut.',
    tryIt: 'Schieb in den letzten beiden Takten eine Kick in die Lücke. Der Drop verliert sofort Kraft.',
  },
  {
    what: 'Voller Beat und der Rave-Stab als Hook. Ab Takt 41 antwortet der Hoover, immer am Ende einer Zeile.',
    why: 'Erst wird das Riff allein gezeigt, damit es hängen bleibt. Dann kommt eine zweite Stimme als Antwort. So sind 16 Takte kein Loop.',
    tryIt: 'Ebene „Hoover/Acid“ stumm schalten und hören, wie schnell es langweilig wird.',
  },
  {
    what: 'Der Bass bleibt nicht mehr auf einem Ton, sondern wandert jeden Takt weiter. Acid öffnet sich, dazu kommen kleine Rim-Schläge.',
    why: 'Derselbe Beat fühlt sich neu an, weil sich der Boden darunter bewegt. Diese vier Bass-Töne sind schon die der Pause.',
    tryIt: 'Die Bausteine „Bass hüpft“ und „Bass wandert“ nacheinander anhören.',
  },
  {
    what: 'Kick, Bass und Drums sind weg. Das Klavier spielt zum ersten Mal die ganze Melodie über einer dunklen Fläche. Nach acht Takten kommen Stimmen dazu.',
    why: 'Hier darf das Ohr ausruhen und die Melodie lernen. Sie dauert acht Takte: vier Takte Frage, vier Takte Antwort.',
    tryIt: 'Baustein „Melodie Klavier“ öffnen und einzelne Töne verschieben. Mit „Nur passende Töne“ bleibt es stimmig.',
  },
  {
    what: 'Der Snare-Wirbel wird doppelt so schnell und noch einmal doppelt so schnell und rutscht dabei höher. Der Filter geht auf, Rauschen und Sirene steigen. Dann ein Beat Luft.',
    why: 'Alles steigt gleichzeitig: Tempo der Schläge, Tonhöhe, Helligkeit, Lautstärke. Das spannt an, und der Moment ohne Schläge hält die Spannung kurz fest.',
    tryIt: 'Im Baustein „Snare-Wirbel“ die Volume-Kurve umdrehen und vergleichen.',
  },
  {
    what: 'Die Melodie kommt zurück, jetzt verzerrt über vollem Beat. Ab Takt 97 kommen Ride und einzelne Stabs dazu.',
    why: 'Das ist die Belohnung. Du kennst die Melodie aus der Pause, darum zündet sie sofort. Die Melodie ist neu im Beat, das Gerüst ist das alte.',
    tryIt: 'Baustein „Melodie Lead“ kürzer oder mit anderem Synth probieren.',
  },
  {
    what: 'Der Bass rollt mit zwei Tönen pro Lücke. Supersaw, Akkorde und Acid machen alles breiter. Die Flächen ducken sich bei jeder Kick weg.',
    why: 'Lauter geht kaum noch, also wird es breiter und schneller. Das Wegducken („Pumpen“) lässt der Kick Platz und bringt Bewegung.',
    tryIt: 'Auf der Ebene „Fläche“ die Kurve „Pumpen“ löschen und auf die Kick achten.',
  },
  {
    what: 'Bass und Melodie weg. Nur die Gabber-Kick mit Wirbeln, dazu ruft der Hoover.',
    why: 'Nach viel Melodie braucht es einen Schock. Weniger Spuren, aber die härteste Kick im Song. Typisch Gabber.',
    tryIt: 'Im Baustein „Gabber Solo“ eigene Wirbel klicken.',
  },
  {
    what: 'Gabber-Kick, Melodie, Stimmen und Akkorde zusammen. Zur zweiten Hälfte kommt Acid dazu.',
    why: 'Der Höhepunkt: Alles, was du einzeln kennengelernt hast, läuft gleichzeitig. Der Bass ist leiser, weil die Gabber-Kick selbst schon Bass ist.',
    tryIt: 'Den Bass im Finale lauter stellen und hören, wie Kick und Bass sich streiten.',
  },
  {
    what: 'Zurück zur ersten Kick. Alle vier Takte verschwindet etwas, die Glocke spielt noch einmal ihre vier Töne, dann verhallt ein letzter Stab.',
    why: 'Der Song endet, wie er angefangen hat. Das rundet ihn ab, und ein DJ könnte hier den nächsten Track hineinmischen.',
    tryIt: 'Kopier das Outro ans Ende von deinem eigenen Song-Entwurf und tausche die Sounds.',
  },
];

// Gespeicherte Form wie in data.js. Takte zählen hier ab 0, Tonhöhen ab dem Grundton.
export function exampleSong() {
  const B = {}, clips = [];
  const C = { kick:'#ff4d6d', drums:'#06d6a0', bass:'#f78c6b', hook:'#ffd166', acid:'#ffe8a3', mel:'#f15bb5', pad:'#9b8cff', trans:'#4cc9f0', acc:'#e6e9f0' };
  const row = (s) => [...s.replace(/[\s|]/g, '')].map((c) => (c === 'x' ? 1 : 0));
  // d: Drums { sound: Muster }, Muster werden bis zum Ende wiederholt. notes: Töne
  const bau = (id, name, color, bars, { d = {}, notes, ...more } = {}) => {
    const steps = bars * 16, pattern = {};
    for (const [k, s] of Object.entries(d)) { const r = row(s); pattern[k] = Array.from({ length: steps }, (_, i) => r[i % r.length]); }
    if (pattern.kick_tek) more.tunes = { kick_tek: { pitch: -2 } }; // auf den Grundton gestimmt
    B[id] = { name, color, steps, instruments: Object.keys(pattern), ...(Object.keys(d).length && { pattern }), ...(notes && { notes }), ...more };
  };
  const put = (track, id, from, to, extra = {}) => {
    const len = B[id].steps / 16; to ??= from + len;
    for (let b = from; b + len <= to + 1e-9; b += len) clips.push({ track, baustein: id, start: b * 4, ...extra });
  };
  const seq = (sound, list, at = 0, v) => list.map(([s, p, len]) => ({ s: s + at, p, len, sound, ...(v && { v }) }));
  const S = (bar) => bar * 16;

  // ---------- Harmonie: vier Takte, vier Grundtöne ----------
  const ROOT = [0, -4, 5, -5];
  const CHORD = [[0, 3, 7], [0, 3, 8], [0, 5, 8], [-2, 2, 7]];

  // ---------- Kick ----------
  const TEK = 'kick_tek', GAB = 'gabber';
  bau('k1', 'Kick gerade', C.kick, 1, { d: { [TEK]: 'x...x...x...x...' } });
  bau('k2', 'Kick mit Lücke', C.kick, 1, { d: { [TEK]: 'x...x...x.......' } });
  bau('k3', 'Kick stolpert', C.kick, 1, { d: { [TEK]: 'x...x...x.x.x.xx' } });
  bau('k4', 'Kick Schluss', C.kick, 1, { d: { [TEK]: 'x...............' } });
  bau('g1', 'Gabber gerade', '#ff2e4d', 1, { d: { [GAB]: 'x...x...x...x...' } });
  bau('g2', 'Gabber Wirbel', '#ff2e4d', 1, { d: { [GAB]: 'x...x...x.x.xxxx' } });
  bau('g3', 'Gabber Solo', '#ff2e4d', 4, { d: { [GAB]: 'x...x.x.x...x.x. x...x.x.x.x.x.xx x..x..x.x..x..x. x.x.x.x.xxxx....' } });

  // ---------- Drums ----------
  bau('h1', 'Hi-Hat Ticken', C.drums, 1, { d: { hat_tight: 'x.xxx.xxx.xxx.xx' }, volume: 1 });
  bau('h2', 'Offbeat-Hat', C.drums, 1, { d: { hat_open909: '..x...x...x...x.' }, volume: 1.2 });
  bau('c1', 'Clap', C.drums, 4, { d: { clap_hard: '....x.......x... ....x.......x... ....x.......x... ....x.......x..x' } });
  bau('p1', 'Rim-Groove', C.drums, 2, { d: { snare_rim: '...x..x....x..x. ...x..x...x..x.x' }, volume: 0.6, fx: { room: 0.15 } });
  bau('r1', 'Ride', C.drums, 1, { d: { hat_ride: 'x...x...x...x...' }, volume: 1 });
  bau('dr1', 'Drums Aufbau', C.drums, 4, { children: [0, 4, 8, 12].flatMap((s) => [{ baustein: 'h1', start: s, lane: 0 }, { baustein: 'h2', start: s, lane: 1 }]) });
  bau('dr2', 'Drums voll', C.drums, 4, { children: [...B.dr1.children, { baustein: 'c1', start: 0, lane: 2 }] });
  bau('dr3', 'Drums mit Rim', C.drums, 4, { children: [...B.dr2.children, { baustein: 'p1', start: 0, lane: 3 }, { baustein: 'p1', start: 8, lane: 3 }] });
  bau('dr4', 'Drums mit Ride', C.drums, 4, { children: [...B.dr3.children, ...[0, 4, 8, 12].map((s) => ({ baustein: 'r1', start: s, lane: 4 }))] });

  // ---------- Bass ----------
  const off = [2, 6, 10, 14];
  bau('b1', 'Bass hüpft', C.bass, 4, { notes: [0, 1, 2, 3].flatMap((b) => off.map((s) => ({ s: S(b) + s, p: b % 2 && s === 14 ? 3 : 0, len: 1.7, sound: 'bass_offbeat' }))) });
  bau('b2', 'Bass wandert', C.bass, 4, { notes: ROOT.flatMap((p, b) => [...off.map((s) => ({ s: S(b) + s, p, len: 1.7, sound: 'bass_offbeat' })), ...(b === 3 ? [{ s: S(b) + 15, p: -2, len: 0.9, sound: 'bass_offbeat' }] : [])]) });
  bau('b3', 'Bass rollt', C.bass, 4, { notes: ROOT.flatMap((p, b) => [0, 4, 8, 12].flatMap((s) => [{ s: S(b) + s + 2, p, len: 0.95, sound: 'bass_offbeat' }, { s: S(b) + s + 3, p, len: 0.95, v: 0.7, sound: 'bass_offbeat' }])) });

  // ---------- Hook: Rave-Stab, Hoover-Antwort, Acid ----------
  const RH = [[0, 2], [3, 2], [6, 2], [10, 2], [13, 2]];
  const stab = (rows) => rows.flatMap((ps, b) => seq('stab', RH.map(([s, l], i) => [s, ps[i], l]), S(b)));
  bau('s1', 'Stab Riff', C.hook, 4, { volume: 1.5, notes: stab([[0, 0, 3, 0, -2], [0, 0, 3, 0, -2], [0, 0, 3, 0, -2], [0, 0, 3, 5, 3]]), fx: { room: 0.12 } });
  bau('s2', 'Stab wandert', C.hook, 4, { volume: 1.5, notes: stab([[0, 0, 3, 0, -2], [0, 0, 0, 0, -5], [5, 5, 5, 5, 0], [-5, -5, -5, -5, 0]]), fx: { room: 0.12 } });
  bau('s3', 'Stab Akzente', C.hook, 4, { volume: 1.3, notes: [0, 0, 5, -5].flatMap((p, b) => seq('stab', [[6, p, 2], [14, p, 1.5]], S(b))), fx: { echo: 0.2 } });
  bau('hv', 'Hoover Antwort', '#c77dff', 4, { notes: [...seq('hoover', [[8, 0, 3], [11, 3, 3], [14, 1, 2]], S(1)), ...seq('hoover', [[4, 0, 4], [8, 7, 3], [11, 5, 3], [14, 3, 2]], S(3))], fx: { room: 0.15 } });
  const AC = 'x.xx.xx.x.xx.x.x', acP = [0, 12, 0, 3, 0, 0, 12, 7, 0, -2];
  const acid = (roots) => roots.flatMap((r, b) => { let i = 0; return row(AC).flatMap((on, s) => { if (!on) return []; let p = acP[i++ % acP.length] + (r === 5 ? -7 : r); if (p > 12) p -= 12; if (p < -12) p += 12; if (![0, 2, 3, 5, 7, 8, 10].includes((p + 24) % 12)) p++; return [{ s: S(b) + s, p, len: 0.9, sound: 'acid' }]; }); });
  bau('a1', 'Acid', C.acid, 4, { notes: acid([0, 0, 0, 0]), fx: { echo: 0.15 }, fxCurves: { filter: [[0, -0.45], [64, 0]] } });
  bau('a2', 'Acid wandert', C.acid, 4, { notes: acid(ROOT), fx: { echo: 0.15 } });

  // ---------- Melodie: acht Takte, erst Frage, dann Antwort ----------
  const MEL = [
    [[0, 0, 3], [3, 7, 3], [6, 5, 2], [8, 7, 4], [12, 3, 2], [14, 5, 2]],
    [[0, 3, 3], [3, 0, 3], [6, 3, 2], [8, 8, 4], [12, 7, 2], [14, 3, 2]],
    [[0, 5, 3], [3, 12, 3], [6, 10, 2], [8, 8, 4], [12, 7, 2], [14, 8, 2]],
    [[0, 7, 3], [3, 10, 3], [6, 7, 2], [8, 2, 4], [12, 5, 2], [14, 2, 2]],
    [[0, 0, 3], [3, 7, 3], [6, 5, 2], [8, 7, 4], [12, 3, 2], [14, 5, 2]],
    [[0, 3, 3], [3, 0, 3], [6, 3, 2], [8, 12, 4], [12, 10, 2], [14, 8, 2]],
    [[0, 8, 3], [3, 12, 3], [6, 10, 2], [8, 8, 2], [10, 7, 2], [12, 5, 2], [14, 3, 2]],
    [[0, 7, 6], [6, 5, 2], [8, 7, 8]],
  ];
  const mel = (sound, bars = MEL, v) => bars.flatMap((m, b) => seq(sound, m, S(b), v));
  bau('motiv', 'Motiv Glocke', C.mel, 4, { notes: seq('syn_bell', [[0, 0, 3], [3, 7, 3], [6, 5, 2], [8, 7, 12]]), fx: { echo: 0.45, room: 0.5 } });
  bau('m1', 'Melodie Klavier', C.mel, 8, { notes: mel('syn_piano'), fx: { room: 0.35, echo: 0.15 } });
  bau('m2', 'Melodie Lead', '#ff4f9a', 8, { notes: mel('syn_gabberlead'), fx: { room: 0.12 } });
  bau('m3', 'Melodie Supersaw', '#ffb3e6', 8, { notes: mel('syn_supersaw'), fx: { room: 0.2 } });
  bau('m4', 'Melodie steigt', '#ffb3e6', 8, { notes: [...mel('syn_supersaw', [MEL[0], MEL[1], MEL[0], MEL[1]]),
    ...[4, 5].flatMap((b) => seq('syn_supersaw', [[0, 0, 3], [3, 7, 3], [6, 5, 2], [8, 7, 3], [11, 3, 3], [14, 5, 2]], S(b))),
    ...seq('syn_supersaw', [0, 2, 4, 6, 8, 10, 12, 14].map((s) => [s, s % 4 ? 7 : 5, 1.6]), S(6)),
    ...seq('syn_supersaw', Array.from({ length: 12 }, (_, s) => [s, s % 2 ? 10 : 7, 0.9]), S(7))],
    fx: { room: 0.25 }, fxCurves: { filter: [[0, -0.7], [96, -0.1], [128, 0.25]] } });

  // ---------- Fläche ----------
  bau('f1', 'Dunkle Fläche', C.pad, 4, { notes: [0, -4, 5, -5].map((p, b) => ({ s: S(b), p, len: 16, sound: 'syn_dark' })), fx: { room: 0.3 } });
  bau('f0', 'Brummen', C.pad, 4, { notes: [{ s: 0, p: 0, len: 64, sound: 'syn_dark' }], fx: { room: 0.3 } });
  bau('f2', 'Akkorde', C.pad, 4, { notes: CHORD.flatMap((c, b) => c.map((p) => ({ s: S(b), p, len: 15.5, sound: 'syn_supersaw', v: 0.5 }))), fx: { room: 0.25, filter: -0.35 } });
  bau('f3', 'Stimmen', '#ff8fd0', 4, { notes: [[0, 7], [1, 8], [2, 5], [3, 7]].map(([b, p]) => ({ s: S(b), p, len: 15.5, sound: 'syn_rave_ah' })), fx: { room: 0.35 } });

  // ---------- Übergänge ----------
  bau('u1', 'Snare-Fill', C.trans, 1, { d: { snare_tight: '....x..x..x.xxxx' }, volume: 0.85, fx: { room: 0.15 } });
  const pitchUp = (steps, from, to) => Object.fromEntries(Array.from({ length: steps }, (_, s) => [s, { pitch: Math.round(from + ((to - from) * s) / steps) }]));
  bau('u2', 'Snare-Wirbel', C.trans, 8, { d: { snare_tight: 'x...x...x...x...'.repeat(4) + 'x.x.x.x.x.x.x.x.'.repeat(2) + 'xxxxxxxxxxxxxxxx' + 'xxxxxxxxxxxx....' },
    hitTunes: { snare_tight: pitchUp(128, 0, 9) }, fxCurves: { volume: [[0, 0.2], [124, 0.6], [128, 0.6]] }, fx: { room: 0.2 } });
  bau('u3', 'Rauschen hoch', C.trans, 4, { d: { hat_noise: 'x'.repeat(60) + '....' }, fxCurves: { volume: [[0, 0], [60, 1], [64, 0]], filter: [[0, -0.8], [60, 0.2], [64, 0.2]] }, fx: { room: 0.4 } });
  bau('u4', 'Sirene', C.trans, 4, { notes: [{ s: 0, p: 0, len: 60, sound: 'syn_siren' }], fxCurves: { volume: [[0, 0], [60, 0.8], [64, 0]], filter: [[0, -0.7], [60, 0], [64, 0]] }, fx: { echo: 0.2 } });

  // ---------- Akzente ----------
  bau('x1', 'Crash', C.acc, 4, { d: { hat_crash: 'x' + '.'.repeat(63) }, fx: { room: 0.25 } });
  bau('x2', 'Einschlag', C.acc, 4, { d: { hat_crash: 'x' + '.'.repeat(63), kick_boom: 'x' + '.'.repeat(63) }, fx: { room: 0.5 } });
  bau('x3', 'Laser', '#4dfff0', 4, { notes: [{ s: 44, p: 7, len: 1, sound: 'syn_laser' }, { s: 60, p: 0, len: 1, sound: 'syn_laser' }], fx: { echo: 0.5, room: 0.3 } });
  bau('x4', 'Schlussakkord', C.acc, 4, { d: { hat_crash: 'x' + '.'.repeat(63) }, notes: [{ s: 0, p: 0, len: 3, sound: 'stab' }], fx: { echo: 0.6, room: 0.5 } });

  // ---------- Der Song ----------
  // Kick. Achter-Gruppen enden fast immer mit einer Lücke oder einem Stolperer.
  const kick = (from, to, end = 'k2') => { put('e1', 'k1', from, to - 1); put('e1', end, to - 1); };
  kick(0, 8); kick(8, 16, 'k3');
  kick(16, 24); put('e1', 'k1', 24, 30); put('e1', 'k4', 30);
  kick(32, 40); kick(40, 48, 'k3'); kick(48, 56); put('e1', 'k1', 56, 63); put('e1', 'k4', 63);
  kick(88, 96, 'k3'); kick(96, 104); kick(104, 112, 'k3'); kick(112, 120);
  put('e1', 'g3', 120, 128);
  for (const b of [128, 136]) { put('e1', 'g1', b, b + 3); put('e1', 'g2', b + 3); put('e1', 'g1', b + 4, b + 7); put('e1', 'g2', b + 7); }
  kick(144, 152); put('e1', 'k1', 152, 159); put('e1', 'k4', 159);

  put('e2', 'h1', 4, 16); put('e2', 'h2', 12, 16);
  put('e2', 'dr1', 16, 24); put('e2', 'dr2', 24, 28); put('e2', 'dr1', 28);
  put('e2', 'dr2', 32, 48); put('e2', 'dr3', 48, 64);
  put('e2', 'dr2', 88, 96); put('e2', 'dr4', 96, 120);
  put('e2', 'h2', 124, 128);
  put('e2', 'dr4', 128, 144); put('e2', 'dr2', 144, 148); put('e2', 'dr1', 148, 152); put('e2', 'h1', 152, 156);

  put('e3', 'b1', 16, 28); put('e3', 'b1', 32, 48); put('e3', 'b2', 48, 64);
  put('e3', 'b2', 88, 104); put('e3', 'b3', 104, 120); put('e3', 'b2', 128, 144, { volume: 0.7 }); put('e3', 'b1', 144, 152);

  put('e4', 's1', 24, 28, { volume: 0.6 });
  put('e4', 's1', 32, 48); put('e4', 's2', 48, 64);
  put('e4', 's3', 96, 120); put('e4', 's3', 128, 144);
  put('e5', 'hv', 40, 48); put('e5', 'a1', 48); put('e5', 'a2', 52, 64); put('e5', 'a2', 104, 120); put('e5', 'hv', 120, 128); put('e5', 'a2', 136, 144); put('e5', 'a1', 144, 152, { volume: 0.7 });

  put('e6', 'motiv', 8, 16); put('e6', 'motiv', 20);
  put('e6', 'm1', 64, 80); put('e6', 'm4', 80);
  put('e6', 'm2', 88, 104); put('e6', 'm2', 104, 120); put('e6', 'm2', 128, 144);
  put('e6', 'motiv', 148); put('e6', 'motiv', 152);

  put('e7', 'f0', 0, 28); put('e7', 'f1', 64, 88);
  put('e7', 'f2', 104, 120); put('e7', 'f2', 128, 144); put('e7', 'f0', 144, 156);
  put('e8', 'f3', 72, 88); put('e8', 'm3', 104, 120); put('e8', 'f3', 128, 144);

  put('e9', 'u1', 15); put('e9', 'u1', 31); put('e9', 'u3', 28); put('e9', 'u1', 47); put('e9', 'u3', 60, 64, { volume: 0.7 });
  put('e9', 'u2', 80); put('e9', 'u3', 84); put('e9', 'u4', 84); put('e9', 'u1', 95); put('e9', 'u3', 100, 104, { volume: 0.6 }); put('e9', 'u1', 111); put('e9', 'u3', 116, 120, { volume: 0.7 }); put('e9', 'u3', 124); put('e9', 'u1', 135);

  for (const b of [16, 32, 48, 88, 104, 128, 136, 144]) put('e10', 'x1', b);
  put('e10', 'x2', 64); put('e10', 'x3', 36, 40); put('e10', 'x3', 52, 56); put('e10', 'x3', 92, 96); put('e10', 'x3', 108, 112); put('e10', 'x3', 120, 124); put('e10', 'x4', 156);

  const cut = (...p) => p.map(([bar, v]) => [bar * 16, v]);
  const step = (list) => list.flatMap(([bar, v], i) => (i ? [[bar * 16 - 1, list[i - 1][1]], [bar * 16, v]] : [[0, v]]));
  const tracks = [
    { name: 'Kick', fxLane: 'filter', fxCurves: { filter: cut([0, -0.5], [14, 0], [152, 0], [160, -0.35]), volume: cut([0, 0.55], [12, 0.75], [16, 0.75], [17, 0.85], [31, 0.85], [32, 0.92], [87, 0.92], [88, 1], [144, 1], [145, 0.85], [160, 0.75]) } },
    { name: 'Drums', fxCurves: { filter: cut([0, -0.5], [16, 0], [148, 0], [156, -0.6]) } },
    { name: 'Bass', fxCurves: { filter: cut([0, -0.6], [16, -0.6], [28, 0], [144, 0], [152, -0.6]) } },
    { name: 'Hook', fxCurves: { filter: cut([0, -0.6], [24, -0.6], [28, -0.2], [30, 0]) } },
    { name: 'Hoover/Acid', fxCurves: { filter: cut([0, 0], [143, 0], [144, -0.2], [152, -0.7]) } },
    { name: 'Melodie', fxCurves: { pump: step([[0, 0], [88, 0.35], [144, 0]]) } },
    { name: 'Fläche', fxCurves: { pump: step([[0, 0.7], [64, 0], [104, 0.8]]), filter: cut([0, -0.6], [28, -0.1], [64, -0.3], [88, 0]) } },
    { name: 'Stimmen', fxCurves: { pump: step([[0, 0], [104, 0.6]]) } },
    { name: 'Übergänge' }, { name: 'Akzente' },
  ].map((t, i) => ({ id: 'e' + (i + 1), ...t }));

  const sections = [
    ['Intro', 0, 16], ['Aufbau', 16, 32], ['Drop 1: Riff', 32, 48], ['Drop 1: Acid', 48, 64], ['Pause: Melodie', 64, 80], ['Build-up', 80, 88, '#f78c6b'],
    ['Drop 2: Melodie', 88, 104], ['Drop 2: Volle Breite', 104, 120], ['Kick-Solo', 120, 128, '#ffd166'], ['Finale', 128, 144, '#ff4d6d'], ['Outro', 144, 160],
  ].map(([name, from, to, color]) => ({ name, from, to, ...(color && { color }) }));

  const volumes = {
    master: 0.85, kick_tek: 0.72, gabber: 0.55, bass_offbeat: 0.9,
    hat_tight: 1.5, hat_open909: 1.5, hat_ride: 1.4, hat_crash: 1.5, hat_noise: 0.9, clap_hard: 1.4, snare_tight: 1.1, snare_rim: 1.3,
    stab: 1.5, hoover: 1.1, acid: 0.85, syn_gabberlead: 1.1, syn_laser: 1.2, syn_bell: 0.8, syn_dark: 0.8, syn_siren: 0.7,
  };

  const used = new Set(Object.values(B).flatMap((b) => Object.keys(b.pattern || {})));
  for (const b of Object.values(B)) if (b.notes) b.instruments = [...new Set([...b.instruments, ...b.notes.map((n) => n.sound)])];
  return { tempo: 150, songBars: 160, nextId: 1, bausteine: B, tracks, sections, clips, free: {}, volumes, muted: {}, sounds: [...used].filter((s) => !DRUM_BY_ID[s].core), samples: [] };
}
