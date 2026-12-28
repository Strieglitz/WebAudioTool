// Inhalt vom Techno-Guide in der Referenz (reference.js): wie Techno funktioniert, in kleinen Kapiteln zum Anhören.
//
// Ein Kapitel ist aufgebaut wie ein Stil in reference-data.js (rows, sections), dazu kommen:
//   takes = Fassungen desselben Loops zum Vergleichen, mark: 'yes' = so klappt es, 'no' = so eher nicht.
//   wide = alle vier Takte nebeneinander zeigen, todo = was man davon im eigenen Song ausprobieren kann.

const ROLL = ['x...x...x...x...', 'x...x...x...x...', 'x.x.x.x.x.x.x.x.', 'xxxxxxxxxxxxxxxx'];
const KICK = 'x...x...x...x...', OFF = '..x...x...x...x.', NONE = '................';
const EMPTY_4 = [KICK, KICK, KICK, NONE], OFF_4 = [OFF, OFF, OFF, NONE];

export const CHAPTERS = [
  {
    id: 'start', name: 'Klein anfangen', color: '#7ee0a1', bpm: 145,
    text: 'Techno braucht wenig. Drei Sounds reichen für einen Anfang, der schon tanzt. Klick dich durch und hör, was jeder dazutut.',
    rows: [
      { id: 'kick_punch', p: KICK, v: 1, tip: 'Vier Schläge pro Takt. Daran hält sich alles andere fest.' },
      { id: 'openhat', p: OFF, v: 0.8, tip: 'Genau zwischen zwei Kicks. Macht aus Stampfen ein Wippen.' },
      { id: 'bass_offbeat', p: OFF, m: [0], v: 0.85, tip: 'Ein einziger Ton. Mehr braucht der Bass am Anfang nicht.' },
    ],
    takes: [
      { name: '1. Kick', rows: ['kick_punch'], text: 'Such zuerst nur die Kick aus. Sie muss dir schon allein gefallen, denn sie läuft fast den ganzen Song.' },
      { name: '2. Hi-Hat dazu', rows: ['kick_punch', 'openhat'], text: 'Kick und Hi-Hat wechseln sich ab: bumm, zisch, bumm, zisch. Das allein reicht schon als Intro.' },
      { name: '3. Bass dazu', rows: ['kick_punch', 'openhat', 'bass_offbeat'], text: 'Jetzt schiebt es. Hier darfst du aufhören: Drei Sounds, ein Loop, fertig ist der Anfang.' },
    ],
    todo: ['Bau einen Baustein mit genau diesen drei Sounds.', 'Lass ihn eine Minute laufen, ohne etwas zu ändern.', 'Nickt dein Kopf mit? Dann lass den Anfang so. Wenn nicht, tausch einen Sound aus, statt einen vierten dazuzunehmen.'],
  },
  {
    id: 'space', name: 'Platz lassen', color: '#4cc9f0', bpm: 145,
    text: 'Druck entsteht durch Lücken. Wenn jeder Sound seinen eigenen Platz im Takt hat, hörst du alle. Liegen sie aufeinander, hörst du Matsch.',
    rows: [
      { id: 'kick_punch', p: KICK, v: 1, tip: 'Hat die Beats 1, 2, 3 und 4 für sich.' },
      { id: 'bass_offbeat', p: OFF, m: [0], v: 0.85, tip: 'Kick und Bass sind beide tief. Deshalb nie gleichzeitig, sondern abwechselnd.' },
      { id: 'hat', p: 'x.x.x.x.x.x.x.x.', v: 0.65, tip: 'Hoch und kurz. Darf auch mal mit der Kick zusammen kommen.' },
      { id: 'clap_909', p: '....x.......x...', v: 0.8, tip: 'Nur auf Beat 2 und 4. Zwei Schläge pro Takt genügen.' },
    ],
    takes: [
      { name: 'Alles auf dem Schlag', mark: 'no', rows: ['kick_punch', 'bass_offbeat', 'hat', 'clap_909'], fill: { bass_offbeat: KICK, hat: KICK, clap_909: KICK }, text: 'Alle treffen dieselben vier Felder. Dazwischen passiert nichts, und Kick und Bass drücken sich gegenseitig weg.' },
      { name: 'Alles voll', mark: 'no', rows: ['kick_punch', 'bass_offbeat', 'hat', 'clap_909'], fill: { bass_offbeat: 'xxxxxxxxxxxxxxxx', hat: 'xxxxxxxxxxxxxxxx', clap_909: 'x.x.x.x.x.x.x.x.' }, text: 'Jedes Feld belegt. Es ist viel los, aber nichts sticht mehr heraus.' },
      { name: 'Jeder in seiner Lücke', mark: 'yes', rows: ['kick_punch', 'bass_offbeat', 'hat', 'clap_909'], text: 'Dieselben vier Sounds mit viel weniger Schlägen. Trotzdem klingt es größer.' },
    ],
    todo: ['Schau im Raster von oben nach unten: Wo liegen Kick und Bass im selben Feld? Schieb den Bass dort weg.', 'Nimm jeden zweiten Schlag von einem Sound weg und hör, ob er dir fehlt.'],
  },
  {
    id: 'notes', name: 'Weniger Töne', color: '#ffe14d', bpm: 145, wide: true,
    text: 'Eine gute Techno-Figur ist kurz und hat Pausen. Zwei oder drei Töne, die immer wiederkommen, bleiben besser im Ohr als acht verschiedene.',
    rows: [
      { id: 'kick_punch', p: KICK, v: 1, tip: 'Läuft einfach durch.' },
      { id: 'openhat', p: OFF, v: 0.7, tip: 'Läuft einfach durch.' },
      { id: 'stab', p: 'x..x..x.........', m: [0, 0, 3], v: 0.85, tip: 'Die Figur. Sie macht am Taktende Pause, damit man sie wiedererkennt.' },
    ],
    takes: [
      { name: 'Ton an Ton', mark: 'no', rows: ['kick_punch', 'openhat', 'stab'], fill: { stab: 'x.x.x.x.x.x.x.x.' }, tones: { stab: [[5, 7, 3, 5, 7, 3, 5, 5], [0, 2, -2, 0, 2, -2, 0, 0], [3, 5, 2, 3, 5, 2, 3, 3], [10, 12, 8, 10, 12, 8, 10, 10]] }, text: 'Acht Töne pro Takt, und jeder Takt ist anders. Versuch mal, das nachzusummen.' },
      { name: 'Drei Töne', mark: 'yes', rows: ['kick_punch', 'openhat', 'stab'], text: 'Dreimal anschlagen, dann Pause. Nach zwei Takten kannst du es mitsummen.' },
      { name: 'Frage und Antwort', mark: 'yes', rows: ['kick_punch', 'openhat', 'stab'], tones: { stab: [[0, 0, 3], [0, 0, -2], [0, 0, 3], [0, 0, 5]] }, text: 'Gleicher Rhythmus, nur der letzte Ton ändert sich: mal hoch, mal runter. Mehr Melodie braucht ein Drop oft nicht.' },
    ],
    todo: ['Nimm deine vollste Figur und dupliziere den Baustein.', 'Lösch in der Kopie Töne, bis nur drei oder vier pro Takt übrig sind.', 'Nimm die dünne Fassung für den Anfang und die volle erst im Drop. So hast du gleich zwei Teile.'],
  },
  {
    id: 'loop', name: 'Loop lebendig halten', color: '#a4e22e', bpm: 145, wide: true,
    text: 'Techno wiederholt sich, damit man hineinfällt. Spannend bleibt ein Loop durch eine einzige kleine Änderung, meistens am Ende von vier Takten.',
    rows: [
      { id: 'kick_punch', p: KICK, v: 1, tip: 'Trägt den Loop.' },
      { id: 'bass_offbeat', p: OFF, m: [0], v: 0.8, tip: 'Bleibt stur.' },
      { id: 'hat', p: 'x.x.x.x.x.x.x.x.', v: 0.6, tip: 'Treibt.' },
      { id: 'clap_909', p: '....x.......x...', v: 0.8, tip: 'Beat 2 und 4.' },
      { id: 'syn_metal', p: 'x.......x.......', m: [0, 7], v: 0.4, tip: 'Farbe obendrauf.' },
      { id: 'snare_rim', p: 'x..x..x.x..x..x.', v: 0.35, tip: 'Ein kurzes Tock gegen den geraden Beat, bei der Fassung „Drei, drei, zwei“.' },
    ],
    takes: [
      { name: 'Viermal gleich', rows: ['kick_punch', 'bass_offbeat', 'hat', 'clap_909', 'syn_metal'], text: 'Gut als Unterbau. Nach einer Weile hört man aber nicht mehr hin.' },
      { name: 'Takt 4 anders', mark: 'yes', rows: ['kick_punch', 'bass_offbeat', 'hat', 'clap_909', 'syn_metal'], fill: { kick_punch: [KICK, KICK, KICK, 'x...x...x.......'], clap_909: ['....x.......x...', '....x.......x...', '....x.......x...', '....x.......x.xx'] }, text: 'Drei Takte gleich, dann fehlt eine Kick und der Clap stolpert. Das Ohr merkt: Gleich geht es von vorn los.' },
      { name: 'Drei, drei, zwei', mark: 'yes', rows: ['kick_punch', 'bass_offbeat', 'hat', 'clap_909', 'snare_rim'], text: 'Der Rimshot zählt drei Felder, drei Felder, zwei Felder und fängt dann von vorn an. Er zieht gegen die gerade Kick und trifft sie trotzdem bei Beat 1 und 3 wieder. So bekommt ein Loop Schwung, ohne auseinanderzufallen.' },
      { name: 'Jeder Takt anders', mark: 'no', rows: ['kick_punch', 'bass_offbeat', 'hat', 'clap_909', 'syn_metal'], fill: { kick_punch: [KICK, 'x..x..x...x.x...', 'x...x.x.x..x..x.', 'x.x...x.x...xx..'], bass_offbeat: [OFF, 'x..x.x...x..x.x.', '.xx...x.xx....xx', 'x...xx.x..x.x...'], clap_909: ['....x.......x...', '..x...x....x....', 'x.....x...x..x..', '...x.x......x.x.'], syn_metal: ['x.......x.......', '..x.xx....x..x..', 'xx....x.x....x.x', '.x.x..x...xx....'] }, text: 'Zu viele Ideen auf einmal. Man findet keinen Halt, und keine Änderung fällt mehr auf.' },
    ],
    todo: ['Mach aus einem 1-Takt-Loop vier Takte: dreimal gleich, im vierten eine Kleinigkeit anders.', 'Was fast immer geht: im letzten Takt eine Kick weglassen.'],
  },
  {
    id: 'clean', name: 'Zu voll? Aufräumen', color: '#f15bb5', bpm: 145,
    text: 'Alles vollzuhauen ist ein guter Weg, Ideen zu sammeln. Danach sortierst du: Jeder Sound hat eine Aufgabe, und jede Aufgabe macht nur einer gleichzeitig.',
    rows: [
      { id: 'kick_punch', p: KICK, v: 1, tip: 'Aufgabe: Druck. Nur eine Kick.' },
      { id: 'bass_offbeat', p: OFF, m: [0], v: 0.8, tip: 'Aufgabe: Bauch. Nur ein Bass.' },
      { id: 'rumble', p: '.x--.x--.x--.x--', m: [0], v: 0.6, tip: 'Auch Bauch, streitet also mit dem Offbeat-Bass.' },
      { id: 'openhat', p: OFF, v: 0.75, tip: 'Aufgabe: Antrieb.' },
      { id: 'hat', p: 'xx.xxx.xxx.xxx.x', v: 0.6, tip: 'Hilft beim Antrieb und füllt die Felder daneben.' },
      { id: 'clap_909', p: '....x.......x...', v: 0.8, tip: 'Aufgabe: Akzent auf Beat 2 und 4.' },
      { id: 'stab', p: 'x..x..x.........', m: [[0, 0, 3], [0, 0, -2]], v: 0.8, tip: 'Aufgabe: Hauptfigur. Das ist der Sound, den man mitsummt.' },
      { id: 'acid', p: 'x.xx.xx.x.xx.x.x', m: [0, 12, 0, 3, 0, 0, 12, 7, 0, -2], v: 0.5, tip: 'Will auch Hauptfigur sein.' },
      { id: 'hoover', p: 'x--x--x---x-x---', m: [0, 0, 3, 5, -2], v: 0.7, tip: 'Will auch Hauptfigur sein.' },
      { id: 'syn_dark', p: 'x---------------', m: [0], v: 0.35, tip: 'Aufgabe: Hintergrund. Leise, macht nur den Raum.' },
    ],
    takes: [
      { name: 'Alle zehn', mark: 'no', rows: ['kick_punch', 'bass_offbeat', 'rumble', 'openhat', 'hat', 'clap_909', 'stab', 'acid', 'hoover', 'syn_dark'], text: 'Drei Hauptfiguren reden gleichzeitig, zwei Bässe drücken gegeneinander. Laut, aber nicht hart.' },
      { name: 'Einer pro Aufgabe', mark: 'yes', rows: ['kick_punch', 'bass_offbeat', 'openhat', 'hat', 'clap_909', 'stab', 'syn_dark'], text: 'Drei Sounds weniger, und jeder ist wieder zu hören. So voll darf ein Drop sein.' },
      { name: 'Nacheinander', mark: 'yes', rows: ['kick_punch', 'bass_offbeat', 'openhat', 'hat', 'clap_909', 'stab', 'acid'], fill: { stab: ['x..x..x.........', 'x..x..x.........', NONE, NONE], acid: [NONE, NONE, 'x.xx.xx.x.xx.x.x', 'x.xx.xx.x.xx.x.x'] }, text: 'Zwei Takte Stab, zwei Takte Acid. Beide Ideen bleiben, sie wechseln sich nur ab.' },
    ],
    todo: ['Schreib zu jedem Sound seine Aufgabe auf: Druck, Bauch, Antrieb, Akzent, Hauptfigur, Hintergrund.', 'Gibt es eine Aufgabe doppelt, mach einen davon stumm. Das geht im Mixer mit einem Klick.', 'Wirf nichts weg. Was hier zu viel ist, ist später dein zweiter Drop.'],
  },
  {
    id: 'song', name: 'Vom Loop zum Song', color: '#ffd166', bpm: 150,
    text: 'Fang nicht vorn an, sondern beim vollsten Moment. Bau erst den Drop, kopiere ihn über den ganzen Song und nimm dann überall etwas weg. So entsteht der leere Anfang von selbst.',
    rows: [
      { id: 'kick_tek', p: KICK, v: 1, tip: 'Fast immer da. Wenn sie fehlt, ist Pause.' },
      { id: 'hat_tight', p: 'xx.xxx.xxx.xxx.x', v: 0.65, tip: 'Von Anfang an dabei.' },
      { id: 'bass_offbeat', p: OFF, m: [0, 0, 0, 3], v: 0.9, tip: 'Kommt als Erstes dazu. Ab jetzt hüpft es.' },
      { id: 'openhat', p: OFF, v: 0.8, tip: 'Hebt die Energie, ohne etwas Neues zu erzählen.' },
      { id: 'clap_hard', p: '....x.......x...', v: 0.9, tip: 'Das letzte Teil vor dem Drop.' },
      { id: 'stab', p: 'x..x..x...x..x..', m: [0, 0, 3, -2, -4], v: 0.85, tip: 'Die Hauptfigur. Bleibt bis zum Drop geheim.' },
      { id: 'syn_dark', p: 'x---------------', m: [0], v: 0.35, tip: 'Füllt die Pause und kommt erst im letzten Drop zum Beat dazu.' },
    ],
    sections: [
      { name: 'Intro', bars: 8, energy: 0.3, rows: ['kick_tek', 'hat_tight'], text: 'Vom Drop bleiben nur zwei Sounds übrig. Das ist dein minimalistischer Anfang.' },
      { name: 'Bass', color: '#ffd166', bars: 8, energy: 0.45, rows: ['kick_tek', 'hat_tight', 'bass_offbeat'], text: 'Nach 8 Takten kommt genau eine Sache dazu.' },
      { name: 'Hi-Hat', color: '#ffd166', bars: 8, energy: 0.55, rows: ['kick_tek', 'hat_tight', 'bass_offbeat', 'openhat'], text: 'Wieder 8 Takte, wieder eine Sache.' },
      { name: 'Clap', color: '#ffd166', bars: 8, energy: 0.65, rows: ['kick_tek', 'hat_tight', 'bass_offbeat', 'openhat', 'clap_hard'], text: 'Jetzt fehlt nur noch die Hauptfigur. Man wartet schon darauf.' },
      { name: 'Drop 1', bars: 16, energy: 0.9, rows: ['kick_tek', 'hat_tight', 'bass_offbeat', 'openhat', 'clap_hard', 'stab'], text: 'Hier ist sie. Weil sie neu ist, wirkt der Drop groß, obwohl nur ein Sound dazukam.' },
      { name: 'Pause', bars: 8, energy: 0.25, rows: ['stab', 'syn_dark'], text: 'Der einzige Moment, in dem viel auf einmal verschwindet. Die Hauptfigur bleibt als roter Faden.' },
      { name: 'Drop 2', bars: 16, energy: 1, rows: ['kick_tek', 'hat_tight', 'bass_offbeat', 'openhat', 'clap_hard', 'stab', 'syn_dark'], text: 'Alles zurück und eine Schicht mehr als beim ersten Mal.' },
      { name: 'Outro', bars: 8, energy: 0.3, rows: ['kick_tek', 'hat_tight', 'bass_offbeat'], text: 'Rückwärts abbauen. Fertig ist ein kleiner Track.' },
    ],
    todo: ['Nimm deinen vollsten Loop und leg ihn 32 Takte lang hin.', 'Mach für die ersten 8 Takte alles stumm außer Kick und Hi-Hat.', 'Hol dann alle 8 Takte einen Sound zurück. Du musst nichts Neues erfinden, nur entscheiden, wann etwas anfängt.'],
  },
  {
    id: 'next', name: 'Was kommt als Nächstes?', color: '#ff8c42', bpm: 150,
    text: 'Wenn du nicht weiterweißt, nimm einen dieser fünf Züge. Alle 8 Takte einer, und nur einer. Klick dich durch und vergleiche mit „Vorher“.',
    rows: [
      { id: 'kick_tek', p: KICK, v: 1, tip: 'Bleibt meistens, wie sie ist.' },
      { id: 'bass_offbeat', p: OFF, m: [0], v: 0.9, tip: 'Beim Zug „Muster ändern“ ist er dran.' },
      { id: 'openhat', p: OFF, v: 0.8, tip: 'Beim Zug „Tauschen“ geht sie raus.' },
      { id: 'hat_ride', p: KICK, v: 0.7, tip: 'Beim Zug „Tauschen“ kommt es rein.' },
      { id: 'stab', p: 'x..x..x.........', m: [0, 0, 3], v: 0.85, tip: 'Die Hauptfigur.' },
      { id: 'clap_hard', p: '....x.......x...', v: 0.9, tip: 'Beim Zug „Etwas dazu“ kommt er rein.' },
    ],
    takes: [
      { name: 'Vorher', rows: ['kick_tek', 'bass_offbeat', 'openhat', 'stab'], text: 'Der Loop, der gerade läuft. Merk ihn dir.' },
      { name: 'Etwas dazu', rows: ['kick_tek', 'bass_offbeat', 'openhat', 'stab', 'clap_hard'], text: 'Ein Clap mehr. Das macht jeder zuerst. Geht aber nur ein paar Mal, dann ist es voll.' },
      { name: 'Etwas weg', rows: ['kick_tek', 'openhat', 'stab'], text: 'Der Bass fehlt. Klingt wie ein Rückschritt, ist aber Anlauf: Wenn er nach 8 Takten zurückkommt, knallt es.' },
      { name: 'Tauschen', rows: ['kick_tek', 'bass_offbeat', 'hat_ride', 'stab'], text: 'Offene Hi-Hat raus, Ride rein. Gleich voll, aber eine andere Farbe.' },
      { name: 'Muster ändern', rows: ['kick_tek', 'bass_offbeat', 'openhat', 'stab'], fill: { bass_offbeat: '.xxx.xxx.xxx.xxx' }, text: 'Derselbe Bass, aber er galoppiert. Es fühlt sich schneller an, obwohl das Tempo gleich bleibt.' },
      { name: 'Höher oder tiefer', rows: ['kick_tek', 'bass_offbeat', 'openhat', 'stab'], tones: { stab: [5, 5, 8] }, text: 'Dieselbe Figur, nur höher. Im Baustein alle Töne markieren und nach oben ziehen.' },
    ],
    todo: ['Kopiere deinen letzten Teil dahinter und mach darin genau einen Zug.', 'Hör beide Teile hintereinander. Merkst du den Wechsel, reicht das.', 'Nach drei oder vier Zügen ist Zeit für eine Pause.'],
  },
  {
    id: 'breaks', name: 'Pausen', color: '#06d6a0', bpm: 150, wide: true,
    text: 'Eine Pause macht das, was danach kommt, härter. Nicht die Kick ist der Knaller, sondern ihre Rückkehr. Es gibt kleine und große Pausen.',
    rows: [
      { id: 'kick_tek', p: KICK, v: 1, tip: 'Ihr Fehlen ist die Pause.' },
      { id: 'bass_offbeat', p: OFF, m: [0, 0, 0, 3], v: 0.9, tip: 'Geht meistens zusammen mit der Kick.' },
      { id: 'openhat', p: OFF, v: 0.8, tip: 'Darf weiterlaufen, damit man das Tempo spürt.' },
      { id: 'clap_hard', p: '....x.......x...', v: 0.9, tip: 'Darf weiterlaufen.' },
      { id: 'stab', p: 'x..x..x.........', m: [0, 0, 3], v: 0.85, tip: 'Trägt durch die Pause.' },
      { id: 'syn_dark', p: 'x---------------', m: [0], v: 0.4, tip: 'Füllt die große Pause.' },
      { id: 'hat_crash', p: ['x...............', NONE, NONE, NONE], v: 0.6, tip: 'Sagt: Jetzt geht es wieder los.' },
    ],
    takes: [
      { name: 'Ohne Pause', mark: 'no', rows: ['kick_tek', 'bass_offbeat', 'openhat', 'clap_hard', 'stab'], text: 'Läuft durch. Auf Dauer wird auch die härteste Kick zur Tapete.' },
      { name: 'Ein Beat Stille', mark: 'yes', rows: ['kick_tek', 'bass_offbeat', 'openhat', 'clap_hard', 'stab', 'hat_crash'], gap: true, text: 'Der letzte Beat ist leer. Kurz stockt der Atem. Passt vor jeden Wechsel.' },
      { name: 'Ein Takt ohne Kick', mark: 'yes', rows: ['kick_tek', 'bass_offbeat', 'openhat', 'clap_hard', 'stab', 'hat_crash'], fill: { kick_tek: EMPTY_4, bass_offbeat: OFF_4 }, text: 'Kick und Bass setzen einen Takt aus, der Rest läuft weiter. Gut am Ende von 8 oder 16 Takten.' },
      { name: 'Große Pause', mark: 'yes', rows: ['kick_tek', 'bass_offbeat', 'openhat', 'clap_hard', 'stab', 'syn_dark'], fill: { kick_tek: [NONE, NONE, KICK, KICK], bass_offbeat: [NONE, NONE, OFF, OFF], openhat: [NONE, NONE, OFF, OFF], clap_hard: [NONE, NONE, '....x.......x...', '....x.......x...'] }, text: 'Nur ein oder zwei Sounds, sonst nichts. Hier sind es zum Zeigen zwei Takte, im Song 8 bis 16. Halt es aus und füll sie nicht auf.' },
    ],
    todo: ['Such die Stelle vor deinem Drop und lösch dort den letzten Beat. Komplett, in allen Ebenen.', 'Eine große Pause pro Song reicht für den Anfang. Leg sie ungefähr in die Mitte.', 'In der Pause ist Platz für deine Stimme. Da stört sie keine Kick.'],
  },
  {
    id: 'drop', name: 'Build-up und Drop', color: '#ff4d6d', bpm: 150,
    text: 'Ein Drop ist ein eingelöstes Versprechen. Erst wegnehmen, dann Spannung aufbauen, kurz Stille, dann alles zurück. Hör dir die vier Teile hintereinander an.',
    rows: [
      { id: 'kick_tek', p: KICK, v: 1, tip: 'Fehlt in Pause und Build-up. Deshalb wirkt ihre Rückkehr.' },
      { id: 'bass_offbeat', p: OFF, m: [0, 0, 0, 3], v: 0.9, tip: 'Geht und kommt mit der Kick.' },
      { id: 'openhat', p: OFF, v: 0.8, tip: 'Nur in den Drops.' },
      { id: 'clap_hard', p: '....x.......x...', v: 0.9, tip: 'Im Build-up wird daraus der Wirbel: erst langsam, dann doppelt so schnell, dann noch einmal.' },
      { id: 'stab', p: 'x..x..x...x..x..', m: [0, 0, 3, -2, -4], v: 0.85, tip: 'Läuft durch alle Teile. So gehört alles zusammen.' },
      { id: 'syn_siren', p: 'x-------x-------', m: [[0, 0], [3, 3], [5, 5], [7, 7]], v: 0.3, tip: 'Steigt jeden Takt etwas höher. Alles, was steigt, macht Spannung.' },
      { id: 'syn_dark', p: 'x---------------', m: [0], v: 0.4, tip: 'Hintergrund für die Pause.' },
      { id: 'hat_ride', p: KICK, v: 0.7, tip: 'Nur in Drop 2. Damit er größer ist als der erste.' },
    ],
    sections: [
      { name: 'Drop 1', bars: 16, energy: 0.88, rows: ['kick_tek', 'bass_offbeat', 'openhat', 'clap_hard', 'stab'], text: 'Es läuft. Jetzt weiß man, was man gleich vermissen wird.' },
      { name: 'Pause', bars: 8, energy: 0.22, rows: ['stab', 'syn_dark'], text: 'Wegnehmen. Je leerer es hier ist, desto größer wird der Drop.' },
      { name: 'Build-up', bars: 8, energy: 0.6, rows: ['clap_hard', 'stab', 'syn_siren'], fill: { clap_hard: ROLL }, gap: true, text: 'Der Wirbel wird schneller, die Sirene steigt. Am Ende ein Beat Stille, der darf nicht fehlen.' },
      { name: 'Drop 2', bars: 16, energy: 1, rows: ['kick_tek', 'bass_offbeat', 'openhat', 'clap_hard', 'stab', 'hat_ride'], text: 'Kick und Bass kommen genau auf den ersten Schlag. Dazu ein Sound, der im ersten Drop noch nicht da war.' },
    ],
    todo: ['Bau die vier Teile einmal nur mit Sounds, die du schon im Song hast.', 'Für den Wirbel: Clap oder Snare erst auf jeden Beat, dann doppelt so oft, dann auf jedes Feld.', 'Wirkt der Drop schwach? Mach nicht den Drop voller, sondern den Teil davor leerer.'],
  },
];
