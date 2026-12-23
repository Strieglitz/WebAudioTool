// Inhalt der Referenz (reference.js): wie Techno, Hardtech, Gabber und Happy Hardcore typischerweise gebaut sind.
// Alle Sounds sind eingebaute aus instruments.js und library.js, man findet sie also genauso in der Sound-Bibliothek.
//
// Eine Zeile: id = Sound, p = ein Takt mit 16 Steps (x = Schlag oder Ton, - = Ton hält an, . = Pause), v = Lautstärke,
//   m = Tonhöhen der Reihe nach (0 = Grundton). m und p dürfen auch eine Liste mit 4 Takten sein, sonst ist jeder Takt gleich.
// Ein Abschnitt: rows = was darin spielt, bars = Länge in Takten, energy = 0 bis 1.
//   fill = eigene Muster nur für diesen Abschnitt, gap = am Ende eine Viertel Stille.

const ROLL = ['x...x...x...x...', 'x...x...x...x...', 'x.x.x.x.x.x.x.x.', 'xxxxxxxxxxxxxxxx'];

export const STYLES = [
  {
    id: 'techno', name: 'Techno', color: '#4895ef', bpm: 140, range: '130 bis 150 BPM',
    text: 'Hypnotisch und rollend. Zwischen den Kicks grollt der Bass, das nennt man Rumble. Wenig Melodie, viel Sog.',
    rows: [
      { id: 'kick_909', p: 'x...x...x...x...', v: 1, tip: 'Vier Schläge pro Takt, immer gerade durch. Alles andere ordnet sich ihr unter.' },
      { id: 'rumble', p: '.x--.x--.x--.x--', v: 0.65, tip: 'Dunkles Grollen in den Lücken. Auf dem Schlag selbst ist Platz für die Kick.' },
      { id: 'openhat', p: '..x...x...x...x.', v: 0.8, tip: 'Zischt genau zwischen zwei Kicks. Sie macht den Groove.' },
      { id: 'hat', p: 'x..xx..xx..xx..x', v: 0.65, tip: 'Kurze, leise Schläge drumherum. Sie sollen nur treiben.' },
      { id: 'clap_909', p: '....x.......x...', v: 0.8, tip: 'Klatscht auf Beat 2 und 4. Gibt dem Takt ein Gesicht.' },
      { id: 'syn_metal', p: '...x..x....x..x.', m: [0, 0, 0, -5], v: 0.35, tip: 'Industrieller Klang auf krummen Stellen. Hält einen langen Loop spannend.' },
      { id: 'acid', p: 'x.xx.xx.x.xx.x.x', m: [0, 12, 0, 3, 0, 0, 12, 1, 0, -2], v: 0.5, tip: 'Blubbernde Linie aus wenigen Tönen, die sich ständig wiederholen.' },
      { id: 'syn_dark', p: 'x---------------', m: [0], v: 0.4, tip: 'Ein langer Ton unter allem. Macht aus einem Beat einen Raum.' },
    ],
    sections: [
      { name: 'Intro', bars: 32, energy: 0.35, rows: ['kick_909', 'hat', 'syn_metal'], text: 'Fast nur Drums. So kann ein DJ deinen Track sauber in den vorigen mischen.' },
      { name: 'Aufbau', bars: 16, energy: 0.55, rows: ['kick_909', 'rumble', 'hat', 'syn_metal', 'syn_dark'], text: 'Alle 8 Takte kommt etwas dazu. Jetzt schiebt der Rumble von unten.' },
      { name: 'Drop 1', bars: 32, energy: 0.88, rows: ['kick_909', 'rumble', 'openhat', 'hat', 'clap_909', 'syn_metal', 'acid'], text: 'Fast alles da. Die offene Hi-Hat steigt ein, und jetzt wird getanzt.' },
      { name: 'Pause', bars: 16, energy: 0.28, rows: ['syn_metal', 'acid', 'syn_dark'], text: 'Kick raus, Luft holen. Ohne Pause wirkt der nächste Drop nur halb so hart.' },
      { name: 'Build-up', bars: 8, energy: 0.6, rows: ['clap_909', 'acid', 'syn_dark'], fill: { clap_909: ROLL }, gap: true, text: 'Der Clap-Wirbel wird immer dichter. Kurz vor dem Drop: ein Beat Stille.' },
      { name: 'Drop 2', bars: 32, energy: 1, rows: ['kick_909', 'rumble', 'openhat', 'hat', 'clap_909', 'syn_metal', 'acid', 'syn_dark'], text: 'Der Höhepunkt. Wie Drop 1, nur mit einer Schicht mehr.' },
      { name: 'Outro', bars: 32, energy: 0.3, rows: ['kick_909', 'rumble', 'hat'], text: 'Ein Teil nach dem anderen verschwindet. Platz für den nächsten Track.' },
    ],
    fits: [
      ['Kicks', '909-Kick oder Deep-Kick. Mit Hard-Kick brauchst du keinen eigenen Rumble, das Grollen steckt schon drin.'],
      ['Synths', 'Dub-Chord mit viel Abstand, Metall, Dark-Pad.'],
      ['Effekte', 'Hall auf den Clap, Echo auf Acid und Metall. Filter „dumpf“ im Intro, dann langsam öffnen.'],
      ['Finger weg von', 'zu vielen Melodien. Lieber einen Loop lange laufen lassen und nur Kleinigkeiten ändern.'],
    ],
    listen: ['Jeff Mills The Bells', 'I Hate Models Daydream', 'Rebekah hard techno set'],
  },
  {
    id: 'hardtech', name: 'Hardtech', color: '#ffd166', bpm: 160, range: '150 bis 170 BPM, Hardtekk auch schneller',
    text: 'Stampfend und hüpfend. Kurze, verzerrte Kick auf den Schlag, Bass genau dazwischen. Dazu Rave-Akkorde und Rufe.',
    rows: [
      { id: 'kick_tek', p: 'x...x...x...x...', v: 1, tip: 'Kurz, trocken, verzerrt. Kurz muss sie sein, damit der Bass Platz hat.' },
      { id: 'bass_offbeat', p: '..x...x...x...x.', m: [0, 0, 0, 3], v: 0.9, tip: 'Sitzt genau zwischen den Kicks. Dieses Hüpfen ist das Herz von Hardtech.' },
      { id: 'openhat', p: '..x...x...x...x.', v: 0.8, tip: 'Auf denselben Feldern wie der Bass. Zusammen hüpft es doppelt so stark.' },
      { id: 'hat_tight', p: 'xx.xxx.xxx.xxx.x', v: 0.65, tip: 'Schnelle, kurze Schläge füllen den Rest.' },
      { id: 'clap_hard', p: '....x.......x...', v: 1, tip: 'Knallt auf Beat 2 und 4, leicht verzerrt.' },
      { id: 'stab', p: 'x..x..x...x..x..', m: [0, 0, 3, -2, -4], v: 0.85, tip: 'Drei Felder Abstand statt vier. So läuft er gegen den geraden Beat und bleibt im Ohr.' },
      { id: 'syn_dark', p: 'x---------------', m: [0], v: 0.35, tip: 'Dunkler Teppich, vor allem für die Pausen.' },
    ],
    sections: [
      { name: 'Intro', bars: 16, energy: 0.4, rows: ['kick_tek', 'hat_tight'], text: 'Kick und Hi-Hat. Kurz und mischbar, dann geht es schnell zur Sache.' },
      { name: 'Aufbau', bars: 16, energy: 0.6, rows: ['kick_tek', 'bass_offbeat', 'openhat', 'hat_tight'], text: 'Der Offbeat-Bass kommt rein. Ab hier hüpft es.' },
      { name: 'Drop 1', bars: 32, energy: 0.9, rows: ['kick_tek', 'bass_offbeat', 'openhat', 'hat_tight', 'clap_hard', 'stab'], text: 'Der Rave-Stab setzt ein. Das ist der Teil, den man mitsummt.' },
      { name: 'Pause', bars: 8, energy: 0.3, rows: ['stab', 'syn_dark'], text: 'Kurz bleiben. Lange Pausen nehmen Hardtech den Druck. Guter Platz für einen Ruf oder ein Zitat.' },
      { name: 'Build-up', bars: 8, energy: 0.65, rows: ['clap_hard', 'stab'], fill: { clap_hard: ROLL }, gap: true, text: 'Wirbel, Ruf, dann ein Beat Stille.' },
      { name: 'Drop 2', bars: 32, energy: 1, rows: ['kick_tek', 'bass_offbeat', 'openhat', 'hat_tight', 'clap_hard', 'stab', 'syn_dark'], text: 'Alles auf einmal. Ändere die Melodie vom Stab, damit es sich neu anfühlt.' },
      { name: 'Outro', bars: 16, energy: 0.35, rows: ['kick_tek', 'bass_offbeat', 'hat_tight'], text: 'Zurück auf das Gerüst, damit der nächste Track andocken kann.' },
    ],
    fits: [
      ['Kicks', 'Tek-Kick oder Punch-Kick. Für dreckiger: Schranz-Kick.'],
      ['Synths', 'Rave-Orgel, Rave-Stab, 8-Bit, Hard-Acid.'],
      ['Stimme', 'Ein kurzer Ruf oder ein Film-Zitat kurz vor dem Taktende. Unter „Sounds aufnehmen“ kannst du ihn selbst einsprechen.'],
      ['Finger weg von', 'langen Bässen. Der Bass muss weg sein, bevor die nächste Kick kommt.'],
    ],
    listen: ['Billx hardtek', 'Floxytek hardtek', 'Die Gebrüder Brett Moshpit'],
  },
  {
    id: 'gabber', name: 'Gabber', color: '#ff4d6d', bpm: 175, range: '160 bis 190 BPM',
    text: 'Maximal übersteuert. Die Kick ist so verzerrt, dass sie gleichzeitig der Bass ist. Dazu Hoover und Gebrüll.',
    rows: [
      { id: 'gabber', p: 'x...x...x...x...', v: 1, tip: 'Füllt den ganzen Beat und ist gleichzeitig der Bass. Einen eigenen brauchst du nicht.' },
      { id: 'hat_open909', p: '..x...x...x...x.', v: 1, tip: 'Schneidet durch die Verzerrung und hält das Tempo spürbar. Ruhig laut.' },
      { id: 'hat', p: 'xx.xxx.xxx.xxx.x', v: 0.65, tip: 'Alle anderen Felder voll. Bei diesem Tempo wird daraus ein Rattern.' },
      { id: 'snare_hard', p: '....x.......x...', v: 0.8, tip: 'Beat 2 und 4. Im Build-up wird daraus der Trommelwirbel.' },
      { id: 'hoover', p: 'x--x--x---x-x---', m: [0, 0, 3, 1, -2], v: 0.9, tip: 'Der Staubsauger-Sound der 90er. Er jault von allein, die Melodie darf stumpf sein.' },
      { id: 'stab', p: '..x...x...x...x.', m: [0, 0, 3, 1], v: 0.85, tip: 'Akkord-Stiche in den Lücken, dann verdeckt die Kick sie nicht.' },
      { id: 'syn_dark', p: 'x---------------', m: [0], v: 0.45, tip: 'Düstere Fläche für die Pausen, oft wie aus einem Horrorfilm.' },
    ],
    sections: [
      { name: 'Intro', bars: 16, energy: 0.45, rows: ['gabber', 'hat'], text: 'Die Kick sofort zeigen. Bei Gabber ist sie die Hauptfigur.' },
      { name: 'Drop 1', bars: 32, energy: 0.88, rows: ['gabber', 'hat_open909', 'hat', 'snare_hard', 'hoover'], text: 'Der Hoover übernimmt die Melodie. Kein langes Vorspiel.' },
      { name: 'Pause', bars: 16, energy: 0.25, rows: ['stab', 'syn_dark'], text: 'Dramatische Pause mit Akkorden und Stimme. Der Kontrast macht die Kick brutal.' },
      { name: 'Build-up', bars: 8, energy: 0.6, rows: ['snare_hard', 'stab'], fill: { snare_hard: ROLL }, gap: true, text: 'Snare-Wirbel bis zum Anschlag, ein Beat Stille, und dann …' },
      { name: 'Drop 2', bars: 32, energy: 0.95, rows: ['gabber', 'hat_open909', 'hat', 'snare_hard', 'hoover', 'stab'], text: 'Voll drauf. Rufe und Hoover wechseln sich ab.' },
      { name: 'Kick-Solo', bars: 8, energy: 0.75, rows: ['gabber'], fill: { gabber: ['x...x.x.x...xxxx', 'x.x.x.x.xxxxxxxx', 'x...x.x.x...xxxx', 'x.x.x.x.xxxxxxxx'] }, text: 'Nur die Kick, dafür mit schnellen Wirbeln. Typisch Gabber.' },
      { name: 'Finale', bars: 16, energy: 1, rows: ['gabber', 'hat_open909', 'hat', 'snare_hard', 'hoover', 'stab', 'syn_dark'], text: 'Alles, was du hast, noch einmal gleichzeitig.' },
      { name: 'Outro', bars: 16, energy: 0.4, rows: ['gabber', 'hat'], text: 'Kick und Hi-Hat zum Rausmischen. Oder einfach hart abbrechen.' },
    ],
    fits: [
      ['Kicks', 'Gabber-Kick, Hardcore-Kick oder Raw-Kick. Hier lohnt sich die meiste Zeit, auch im Baukasten.'],
      ['Synths', 'Hoover, Gabber-Lead, Screech, Sirene vor dem Drop.'],
      ['Stimme', 'Gebrüllte Parolen am Taktende. Unter „Sounds aufnehmen“ selbst einbrüllen, dann Verzerrung drauf.'],
      ['Finger weg von', 'einem extra Bass unter der Kick. Beide zusammen werden nur Matsch.'],
    ],
    listen: ['Rotterdam Termination Source Poing', 'Neophyte Braincracking', '3 Steps Ahead gabber'],
  },
  {
    id: 'happy', name: 'Happy Hardcore', color: '#f15bb5', bpm: 170, range: '165 bis 180 BPM',
    text: 'So schnell wie Gabber, aber fröhlich. Hämmerndes Klavier, hohe Stimmen und eine Melodie zum Mitsingen über einem hüpfenden Beat.',
    rows: [
      { id: 'kick_punch', p: 'x...x...x...x...', v: 1, tip: 'Gerade durch, aber kurz und sauberer als bei Gabber. Die Melodie braucht Platz.' },
      { id: 'bass_offbeat', p: '..x...x...x...x.', m: [[0, 0, 0, 0], [-4, -4, -4, -4], [3, 3, 3, 3], [-2, -2, -2, -2]], v: 0.85, tip: 'Hüpft zwischen den Kicks und wandert jeden Takt mit dem Klavier mit.' },
      { id: 'openhat', p: '..x...x...x...x.', v: 0.8, tip: 'Zusammen mit dem Bass. Macht das Hüpfen heller.' },
      { id: 'clap', p: '....x.......x...', v: 0.8, tip: 'Beat 2 und 4, hell und knackig.' },
      { id: 'snare_tight', p: '.......x.x.....x', v: 0.45, tip: 'Krumme Schläge aus dem Breakbeat, wie im frühen Happy Hardcore aus England. Leise darunter.' },
      { id: 'syn_piano', p: 'x..x..x...x..x..', m: [[0, 0, 0, 0, 0], [-4, -4, -4, -4, -4], [3, 3, 3, 3, 3], [-2, -2, -2, -2, -2]], v: 0.75, tip: 'Das Herz. Vier Takte, vier Höhen, dann von vorn. Diese Folge steckt in unzähligen Rave-Hymnen.' },
      { id: 'syn_supersaw', p: 'x-.x-.x-x-.x--x-', m: [[12, 10, 7, 3, 5, 7], [8, 7, 3, 0, 3, 5], [7, 7, 10, 12, 10, 7], [5, 5, 7, 10, 7, 5]], v: 0.5, tip: 'Die Melodie zum Mitsingen. Darf kitschig sein.' },
      { id: 'syn_aaah', p: 'x---------------', m: [[7], [8], [7], [5]], v: 0.5, tip: 'Hohe Stimmen, pro Takt ein langer Ton.' },
    ],
    sections: [
      { name: 'Intro', bars: 16, energy: 0.4, rows: ['kick_punch', 'openhat', 'snare_tight'], text: 'Kick, Hi-Hat und Breakbeat. Zum Reinmischen.' },
      { name: 'Aufbau', bars: 16, energy: 0.6, rows: ['kick_punch', 'bass_offbeat', 'openhat', 'clap', 'snare_tight'], text: 'Der Bass fängt an zu hüpfen. Noch keine Melodie verraten.' },
      { name: 'Pause', bars: 16, energy: 0.3, rows: ['syn_piano', 'syn_aaah'], text: 'Der wichtigste Teil: Beat raus, nur Klavier und Gesang. Hier gehen die Hände hoch.' },
      { name: 'Build-up', bars: 8, energy: 0.65, rows: ['snare_tight', 'syn_piano', 'syn_aaah'], fill: { snare_tight: ROLL }, gap: true, text: 'Snare-Wirbel unter dem Klavier, immer schneller, dann ein Beat Stille.' },
      { name: 'Drop 1', bars: 32, energy: 0.95, rows: ['kick_punch', 'bass_offbeat', 'openhat', 'clap', 'syn_piano', 'syn_supersaw'], text: 'Dieselbe Melodie wie in der Pause, jetzt mit vollem Beat.' },
      { name: 'Pause 2', bars: 16, energy: 0.35, rows: ['syn_supersaw', 'syn_aaah'], text: 'Noch einmal durchatmen, gern mit einer zweiten Strophe.' },
      { name: 'Drop 2', bars: 32, energy: 1, rows: ['kick_punch', 'bass_offbeat', 'openhat', 'clap', 'snare_tight', 'syn_piano', 'syn_supersaw', 'syn_aaah'], text: 'Alles zusammen, mit Stimmen obendrauf.' },
      { name: 'Outro', bars: 16, energy: 0.4, rows: ['kick_punch', 'bass_offbeat', 'openhat'], text: 'Melodie weg, Beat bleibt zum Rausmischen.' },
    ],
    fits: [
      ['Kicks', 'Punch-Kick oder 909-Kick. Wer es härter mag, nimmt die Gabber-Kick etwas leiser.'],
      ['Synths', 'Rave-Piano, Rave-Orgel, Supersaw, Pluck, Aaah-Stimmen.'],
      ['Stimme', 'Langsam und lang gezogen singen, dann unter „Sounds aufnehmen“ den Startpunkt „Happy Hardcore“ wählen. Das macht sie hoch und schnell.'],
      ['Finger weg von', 'düsteren, krummen Tönen. „Nur passende Töne“ im Baustein anlassen.'],
    ],
    listen: ['Charly Lownoise & Mental Theo Wonderful Days', 'DJ Paul Elstak Rainbow in the Sky', 'Dune Hardcore Vibes'],
  },
];
