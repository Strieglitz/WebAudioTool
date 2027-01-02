// Guide: Bedienungsanleitung mit allen Tastenkürzeln, hinter dem Knopf „? Guide“ oben rechts.
// Sie liegt als Spalte rechts über dem Tool und bleibt offen, damit man beim Lesen gleich ausprobieren kann.
// Kommt eine neue Bedienung oder Taste dazu, gehört sie hier in SECTIONS.
//
// Eine Zeile ist [Auslöser, was passiert]. Im Auslöser wird `so` Markiertes als Taste gezeichnet.

const SECTIONS = [
  { id: 'keys', title: 'Tasten', groups: [
    { name: 'Abspielen & Ansicht', rows: [
      ['`Leertaste`', 'Play / Stopp. Es geht immer an der grünen Start-Linie los'],
      ['`S` oder „■ Sound stoppen“ unten rechts', 'Hält sofort an, was du gerade anhörst, samt Echo und Hall, zum Beispiel einen langen Sound aus der Bibliothek oder das Vorspielen eines Effekts. Der Knopf ist da, solange etwas klingt. Läuft der Song, läuft er weiter. Hörst du nichts extra an, stoppt `S` den Song'],
      ['`Pos1`', 'Startpunkt zurück an den Anfang vom Song'],
      ['`L`', 'Loop: den Abschnitt am Startpunkt immer wieder abspielen, noch einmal: aus'],
      ['`+` `−`', 'Rein- und rauszoomen'],
      ['`0`', 'Ganzen Song zeigen, ohne den freien Platz dahinter'],
      ['`←` `→`', 'Ansicht nach links / rechts schieben'],
      ['`V`', 'Kurve oder Raster in den Bausteinen'],
      ['`M`', 'Mixer auf / zu'],
      ['`R`', 'Referenz auf / zu: wie die Stile gebaut sind. Mit dem Techno-Guide: wie ein Loop, ein Drop und ein ganzer Track funktionieren, einem ganzen Beispiel-Track mit Erklärungen und einem nachgebauten echten Track'],
      ['`A`', 'Analyze auf / zu: einen fertigen Song öffnen und seine BPM, das Kick-Muster und die Bass-Töne sehen'],
      ['`?`', 'Diesen Guide auf / zu'],
    ] },
    { name: 'Rückgängig', rows: [
      ['`Strg` + `Z`', 'Letzten Schritt rückgängig machen, auch mehrmals. Oder oben der Knopf ↶. Geht für alles am offenen Song, bis du die Seite schließt oder den Song wechselst'],
      ['`Strg` + `Y`', 'Doch wiederherstellen (auch `Strg` + `Shift` + `Z`). Oder oben der Knopf ↷'],
      ['Beim Tippen in einem Feld', '`Strg` + `Z` ändert erst einmal nur den Text im Feld'],
      ['Sound-Bibliothek', 'Aufnehmen, bauen, umbenennen und löschen von eigenen Sounds lässt sich nicht rückgängig machen'],
    ] },
    { name: 'Auswahl in der Zeitleiste', rows: [
      ['`Strg` + `A`', 'Alles auswählen'],
      ['`D`', 'Auswahl direkt dahinter wiederholen'],
      ['`Strg` + `C`', 'Kopieren'],
      ['`Strg` + `X`', 'Ausschneiden'],
      ['`Strg` + `V`', 'Einfügen, dort wo die Maus steht'],
      ['`Entf`', 'Auswahl entfernen. Ohne Auswahl: den Baustein unter der Maus'],
      ['`Enter`', 'Ausgewählten Baustein bearbeiten'],
      ['`Esc`', 'Auswahl aufheben, danach Editor schließen'],
    ] },
    { name: 'Beim Ziehen gedrückt halten', rows: [
      ['ohne Taste', 'Rastet auf ganze Takte ein'],
      ['`Shift`', 'Rastet auf Beats ein'],
      ['`Strg` oder `Alt`', 'Rastet auf einzelne Steps ein'],
    ] },
  ], note: 'Auf dem Mac geht überall auch Cmd statt Strg.' },

  { id: 'timeline', title: 'Zeitleiste', groups: [
    { name: 'Bewegen', rows: [
      ['Mausrad', 'Die Seite hoch und runter scrollen, wie überall'],
      ['`Strg` + Mausrad', 'Zoomen, dort wo die Maus steht'],
      ['`Shift` + Mausrad', 'Seitlich verschieben (oder mit dem Touchpad seitlich wischen)'],
      ['Mittlere Maustaste ziehen', 'Seitlich verschieben'],
      ['Zahlen im Lineal', 'Oben groß die Zeit in Minuten und Sekunden, darunter klein die Takte. Zoomst du hinein, werden beide feiner. Änderst du das Tempo, rücken die Zeiten mit'],
      ['Klick ins Lineal', 'Startpunkt setzen (grüne Linie). Er bleibt nach dem Stoppen dort. Läuft der Song, springt er hin'],
      ['Im Lineal ziehen', 'Mit gedrückter Maus durch den Song wandern. Am Rand läuft die Ansicht mit'],
      ['Klick in die Übersicht', 'Stelle zeigen und dort den Startpunkt setzen. Ziehen verschiebt nur die Ansicht'],
      ['Doppelklick auf freie Fläche', 'Hineinzoomen'],
    ] },
    { name: 'Länge vom Song', rows: [
      ['Einfach weiterbauen', 'Der Song wächst von selbst mit, einstellen musst du nichts. Hinter dem Ende sind immer mindestens 64 Takte frei. Dorthin kommst du mit Herauszoomen oder seitlich Verschieben'],
      ['„Ende“ im Lineal', 'Bis hier wird abgespielt. Legst du etwas dahinter, rückt es weiter'],
    ] },
    { name: 'Song als Musik speichern', rows: [
      ['Oben auf den Songnamen, dann „Export WAV“', 'Lädt den ganzen Song als Audiodatei herunter, so wie er beim Abspielen klingt, vom Anfang bis der letzte Ton ausgeklungen ist'],
      ['Nur einen Teil', 'Stumme Ebenen und Sounds fehlen in der Datei. So bekommst du zum Beispiel nur die Drums'],
    ] },
    { name: 'Feedback von Claude holen', rows: [
      ['Oben auf den Songnamen, dann „Für Claude“', 'Der ganze Song als Text: was wo liegt, alle Sounds mit ihren Reglern und wie laut, tief und hell er klingt. Kopieren oder als Datei speichern und mit deiner Frage in den Chat schicken'],
      ['„Für Claude“ oben im Baustein', 'Dasselbe nur für diesen Baustein'],
      ['„Für Claude“ unten im Baukasten, im Sound-Labor oder bei einer Aufnahme', 'Dasselbe nur für diesen Sound, auch wenn er noch nicht gespeichert ist'],
    ] },
    { name: 'Abschnitte (Intro, Aufbau, Drop …)', rows: [
      ['Im Streifen über dem Lineal ziehen', 'Neuen Abschnitt anlegen, dann Namen tippen oder anklicken'],
      ['„+ Abschnitt“', 'Dasselbe ab dem grünen Startpunkt. Liegt dort schon einer, wird er geteilt'],
      ['Klick auf einen Abschnitt', 'Name, Farbe, ab hier abspielen, loopen, löschen'],
      ['„⟳ Loop“ oben oder `L`', 'Den Abschnitt am grünen Startpunkt immer wieder abspielen. Läuft der Song schon, gilt der Abschnitt, den du gerade hörst. Klickst du ins Lineal über einem anderen Abschnitt, läuft der im Loop. Ausschalten: noch einmal klicken, der Song läuft dann weiter'],
      ['Rand ziehen', 'Länger oder kürzer machen. Liegt der nächste direkt an, geht er mit'],
      ['Mitte ziehen', 'Verschieben, wenn daneben Platz ist. Die Bausteine bleiben, wo sie sind'],
      ['`Strg` + Mitte ziehen', 'Verschieben und alle Bausteine mitnehmen, die darin liegen oder hineinragen'],
    ] },
    { name: 'Song-Gerüst (Starthilfe)', rows: [
      ['„+ Song-Gerüst“', 'Stil wählen, dann liegt sein typischer Aufbau als leere Abschnitte im Song. Bausteine werden dabei nie verändert'],
      ['Blasse Balken im leeren Abschnitt', 'Diese Sounds spielen dort typischerweise. Eine Lücke heißt: bleibt hier weg. Sobald ein Baustein im Abschnitt liegt, verschwinden sie'],
      ['Leiste unter der Zeitleiste', 'Hinweise zum Abschnitt am grünen Startpunkt, beim Abspielen zu dem, der gerade läuft. Sounds darin anklicken: anhören, in die Zeitleiste ziehen: einsetzen'],
      ['✕ in dieser Leiste', 'Hinweise ausblenden, die Abschnitte bleiben'],
      ['„Gerüst entfernen“ im Fenster', 'Alle Abschnitte aus dem Gerüst löschen, deine eigenen bleiben'],
    ] },
    { name: 'Auswählen', rows: [
      ['Klick', 'Einen Baustein auswählen. Er ist dann auch unten zum Bearbeiten offen'],
      ['Ausgewählte Bausteine', 'Leuchten unten in der Bibliothek auf. Zieht man dort einen davon auf „Mithören“, kommen alle mit'],
      ['Klick auf einen einzelnen Sound', 'Ist er direkt in die Zeitleiste gezogen, leuchtet er unten in der Sound-Bibliothek auf'],
      ['`Shift` + Klick', 'Dazunehmen oder wieder abwählen'],
      ['Freie Fläche ziehen', 'Kästchen aufziehen, alles darin wird ausgewählt (mit `Shift` dazunehmen)'],
      ['Doppelklick', 'Alle gleichen Bausteine auswählen'],
      ['„⧉ Eigene Kopie“ in der Leiste', 'Nur die ausgewählten Stellen ändern: Sie bekommen eine eigene Kopie, alle anderen bleiben, wie sie sind'],
    ] },
    { name: 'Ändern', rows: [
      ['Baustein ziehen', 'Umsetzen, auch mehrere auf einmal'],
      ['Rand nach innen ziehen', 'Kürzen, nur an dieser Stelle. Rastet auf Beats ein, mit `Strg` oder `Alt` auf Steps. Der Rest ist nur ausgeblendet und kommt beim Rausziehen zurück'],
      ['Rand nach außen ziehen', 'Ab der vollen Länge in diese Richtung duplizieren. Zurück: wieder wegnehmen'],
      ['`Alt` + ziehen', 'Duplizieren, egal wo man den Baustein anfasst'],
      ['Rechtsklick', 'Baustein entfernen'],
      ['Leiste unter der Übersicht', 'Erscheint bei einer Auswahl und bleibt im Bild, solange die Zeitleiste zu sehen ist: Anhören, Lautstärke, Tempo (Knöpfe oder selbst eintippen, z. B. 0,33 oder 3) und Länge (ganz, ½ oder ¼) nur für diese Stellen, Ersetzen, Wiederholen'],
      ['„► Anhören“ in dieser Leiste', 'Nur die Auswahl hören, in Schleife und mit Volume, Tempo und Länge von dieser Stelle. Änderungen sind sofort zu hören. Noch ein Klick oder die Leertaste stoppt'],
    ] },
    { name: 'Ebenen', rows: [
      ['„+ Ebene“', 'Neue Ebene anlegen (links unter der letzten)'],
      ['Klick auf den Namen', 'Ebene umbenennen'],
      ['▼ vor dem Namen', 'Ebene einklappen, ► klappt sie wieder aus. Eingeklappt ist sie nur eine schmale Zeile und klingt wie vorher. Abspielen und Mute erscheinen dann, wenn die Maus darauf steht, zum Löschen erst ausklappen'],
      ['► unter dem Namen', 'Nur diese Ebene einmal abspielen, ab der grünen Start-Linie. Pausen davor werden übersprungen. Geht auch, wenn sie stumm ist. Noch ein Klick oder die Leertaste stoppt'],
      ['„M“ unter dem Namen', 'Mute: Ebene stumm / wieder an, auch während der Song läuft. Stumme Ebenen sind blass'],
      ['✕ unter dem Namen', 'Ebene löschen (erscheint, wenn die Maus darauf steht)'],
    ] },
    { name: 'Effekte auf Ebenen', rows: [
      ['„FX“ unter dem Namen', 'Klappt unter der Ebene eine Spur für Effekte auf und wieder zu. Sie gelten für alles auf dieser Ebene, zusätzlich zu den Effekten in den Bausteinen'],
      ['Dieselbe Auswahl wie im Baustein', 'Was nicht live geht, z. B. Rückwärts oder Auto-Tune, rechnet das Tool kurz aus und legt es auf jeden Baustein einzeln, vor den anderen Effekten. Bei Effekten wie Stottern oder Tape-Stop zählt dafür der Wert der Kurve am Anfang vom Baustein. Auf der Sound-Ebene gilt jeder Takt als Baustein'],
      ['Auswahl links in der Spur', 'Welcher Effekt. ● heißt: ist an. Mehrere gleichzeitig gehen, die anderen Kurven sieht man blass dahinter'],
      ['Regler links in der Spur', 'Überall gleich stark. Doppelklick: aus. Manche Effekte haben darunter einen zweiten Regler, z. B. für den Abstand beim Stottern'],
      ['In die Spur malen', 'Verlauf über den Song. Klicken setzt einen Punkt, Punkte lassen sich ziehen, Doppelklick löscht einen. Punkte rasten ein, je näher herangezoomt, desto feiner, mit Strg auf Sechzehntel'],
      ['Klick oder Rechtsklick auf einen Punkt der Kurve', 'Öffnet sein Menü: links oder rechts davon alles löschen, dann bleibt es dort gleich. Oder zum Nachbarpunkt springen oder im Bogen gehen, die Höhe genau einstellen, den Punkt löschen'],
      ['Linien über den Bausteinen', 'Ist die Spur zu, siehst du dort die Kurven dieser Ebene'],
      ['Bausteine verschieben', 'Die Kurve bleibt an ihrer Stelle im Song. Soll ein Effekt mitwandern, leg ihn in den Baustein'],
    ] },
    { name: 'Effekte auf dem ganzen Track', rows: [
      ['„Ganzer Track“ über den Ebenen', 'Klick in die Zeile oder auf „FX“ klappt eine Spur für Effekte auf, „FX“ klappt sie wieder zu. Sie gelten für alle Ebenen und die Sound-Ebene, zusätzlich zu deren eigenen Effekten'],
      ['Malen, Punkte, Regler', 'Wie bei den Effekten auf Ebenen, z. B. mit Filter alles vor dem Drop dumpf werden lassen oder mit Volume den ganzen Track ausblenden'],
      ['Linien in der Zeile', 'Ist die Spur zu, siehst du dort die Kurven'],
    ] },
    { name: 'Sound-Ebene', rows: [
      ['► Sounds', 'Sound-Ebene aufklappen, ▼ Sounds klappt sie wieder ein'],
      ['✎', 'Bearbeiten an / aus. Nur dann setzen und löschen Klicks einzelne Schläge direkt im Song. Vorher hineinzoomen, Ziehen malt mehrere'],
      ['Welche Sounds dort stehen', 'Automatisch genau die, die im Song vorkommen, auch Bässe und Synths. Beim Bearbeiten mit ✎ kommen die übrigen Drums darunter dazu'],
      ['✕ vor dem Namen', 'Sound hier ausblenden (erscheint, wenn die Maus auf der Zeile steht). Zu hören ist er weiterhin'],
      ['„► 3 hidden“', 'Ausgeblendete Sounds zeigen. Mit + vor dem Namen kommt einer zurück'],
      ['✕ bei den Knöpfen', 'Alle direkt gesetzten Schläge löschen'],
      ['⤒ und +', 'Sound-Ebene nach oben / unten setzen, größer / kleiner machen'],
    ] },
  ] },

  { id: 'blocks', title: 'Bausteine', groups: [
    { name: 'Bibliothek', rows: [
      ['Karte anklicken', 'Baustein bearbeiten'],
      ['Karte ziehen', 'In die Zeitleiste legen oder in einen offenen Baustein hinein'],
      ['►', 'Baustein anhören, in Schleife. Noch ein Klick oder die Leertaste stoppt'],
      ['✎', 'Umbenennen'],
      ['„⧉ Duplicate“', 'Eigenständige Kopie direkt daneben, in einer neuen Farbe. Änderungen daran lassen das Original, wie es ist'],
      ['✕', 'Löschen, mit Nachfrage. Verschwindet dann auch überall aus dem Song'],
    ] },
    { name: 'Länge', rows: [
      ['„Länge“ oben im Baustein', 'Beim Verlängern wiederholen sich Schläge und Töne, Effekt-Kurven ziehen sich mit'],
      ['„So lang wie das Audio“', 'Steht ganz oben in der Auswahl, wenn eine Aufnahme oder Klang-Datei im Baustein liegt. Er endet dann mit ihr, auf den nächsten Beat aufgerundet'],
    ] },
    { name: 'Ab einer Stelle anhören', rows: [
      ['Klick auf die Zahlen über dem Raster', 'Startpunkt setzen (grüne Linie). Er rastet auf Beats ein, mit `Strg` oder `Alt` auf einzelne Steps. Läuft der Baustein, springt er sofort hin. Am Ende geht es ganz von vorn weiter'],
      ['Klick auf die 1', 'Wieder vom Anfang an hören'],
    ] },
    { name: 'Einzelne Takte loopen', rows: [
      ['Takt in der Leiste „⟳ Loop“ anklicken', 'Beim Anhören läuft nur dieser Takt immer wieder. Läuft der Baustein schon, springt er sofort hin. Noch ein Klick oder „Aus“: wieder der ganze Baustein'],
      ['Über mehrere Takte ziehen', 'Alle zusammen loopen, zum Beispiel 1 bis 5. Oder den ersten anklicken und den letzten mit `Shift`'],
      ['Klick auf die Zahlen über dem Raster', 'Innerhalb der geloopten Takte springt er nur dorthin. Außerhalb geht der Loop aus'],
    ] },
    { name: 'Mithören', rows: [
      ['„Mithören“ oben im Baustein', 'Öffnet eine Fläche über dem Baustein. Was darin liegt, läuft beim Anhören im Takt mit. Am Baustein und am Song ändert sich nichts'],
      ['Karte auf die Fläche ziehen', 'Diesen Baustein mithören, auch mehrere. Beim Ziehen erscheint die Fläche von selbst. Oder über „＋ Baustein…“ auswählen'],
      ['Aus der Zeitleiste ziehen', 'Ist ein Baustein offen, kannst du einen anderen unten aus der Zeitleiste heraus auf die Fläche ziehen. Im Song bleibt er, wo er war. Am Fensterrand scrollt die Seite mit. Ziehst du ihn zurück in die Zeitleiste, verschiebst du ihn wieder'],
      ['Mehrere auf einmal', 'In der Zeitleiste auswählen, dann einen davon oder eine der aufleuchtenden Karten auf die Fläche ziehen: Alle ausgewählten laufen mit, jeder einmal. Der Baustein, den du gerade bearbeitest, bleibt draußen'],
      ['„Mute“ und ✕ in der Zeile', 'Kurz stummschalten, oder herausnehmen'],
      ['✕ rechts oben', 'Fläche schließen. Alle Bausteine darin sind dann wieder weg'],
    ] },
    { name: 'Farbe', rows: [
      ['Farbfeld neben dem Namen anklicken', 'Farbe aussuchen, daran erkennst du den Baustein überall wieder. Klick daneben oder `Esc` klappt die Auswahl wieder zu'],
    ] },
    { name: 'Instrumente', rows: [
      ['Karte auf den offenen Baustein ziehen', 'So füllst du einen neuen, leeren Baustein: Drums, Bass, Synths und eigene Sounds aus „Sounds“, andere Bausteine aus der Bausteinbibliothek. Klang-Dateien gehen direkt vom Computer'],
      ['✕ am Instrument', 'Aus diesem Baustein nehmen. Andere Bausteine bleiben, wie sie sind'],
    ] },
    { name: 'Drums', rows: [
      ['Leeres Kästchen anklicken', 'Schlag setzen. Weiterziehen malt mehrere auf einmal'],
      ['Klick auf einen Schlag', 'Auswählen. Unten erscheinen die Klang-Regler nur für ihn. Mit `Shift` mehrere auswählen, `Entf` löscht sie, `Esc` hebt die Auswahl auf'],
      ['`Shift` + ziehen, oder neben dem Raster anfangen', 'Kasten aufziehen, alle Schläge darin auswählen. Geht über Drums und Töne zusammen'],
      ['Schlag ziehen', 'Verschieben, zur Seite oder auf eine andere Drum. Alles Ausgewählte geht mit, auch Töne von Bass und Synth. `↑` `↓` geht auch'],
      ['`Strg` oder `Alt` halten und einen Schlag ziehen', 'Kopie an eine andere Stelle legen. Klang, Effekte und Länge kommen mit. Sind mehrere ausgewählt, werden alle kopiert'],
      ['Schlag auswählen, `Strg` + `C`, Maus auf ein anderes Feld, `Strg` + `V`', 'Kopie genau dorthin, samt Länge, Klang und Effekten. Bei aufgeklappten „Tönen“ auch auf eine andere Höhe. Geht mit mehreren, mit Tönen von Bass und Synth und in andere Bausteine. `Strg` + `X` schneidet aus'],
      ['„Neue Schläge“ bei Aufnahmen und Klang-Dateien', 'Neue Schläge werden so lang wie der, den du zuletzt angeklickt oder gezogen hast. „Volle Länge“ holt die normale zurück'],
      ['Weißer Griff am letzten Schlag, nach rechts ziehen', 'Führt das Muster weiter, z. B. zwei Hi-Hats setzen und den Rest ziehen. Er erscheint, sobald die Maus über der Zeile ist. Gleiche Abstände gehen so weiter, eine Figur wiederholt sich im Takt. Klang, Effekte und Volume kommen mit'],
      ['Schläge oder Töne auswählen, dann am Griff ziehen', 'Ab zwei Ausgewählten: nur diese weiterführen, auch mehrere Drums und Töne zusammen. Ist nur einer ausgewählt, zählt die ganze Zeile'],
      ['Doppelklick auf den Griff', 'Muster bis zum Ende des Bausteins füllen'],
      ['Beim Ziehen an den Rand', 'Lange Bausteine scrollen mit'],
      ['Rechtsklick auf einen Schlag', 'Löschen. Mit gedrückter rechter Taste ziehen löscht mehrere'],
      ['Klick auf den Namen links', 'Sound anhören'],
      ['Regler unter „Volume: …“, links neben den Balken', 'Die ganze Drum lauter / leiser, nur in diesem Baustein. Gilt für die Drum, die du zuletzt angeklickt hast. Derselbe Regler steht auch unter „Edit“. Doppelklick: 100 %'],
      ['Balken „Volume“ unter dem Raster ziehen', 'Einzelnen Schlag lauter / leiser. Die Balken gehören zu der Drum, die du zuletzt angeklickt hast. Seitlich weiterziehen: mehrere. ↺ darunter oder Doppelklick: 100 %, „↺ Alle“: die ganze Zeile'],
    ] },
    { name: 'Tonleiter für Drums und eigene Sounds', rows: [
      ['„Töne“ an der Zeile', 'Klappt die Tonleiter auf, von −12 bis +12 um den Grundton. Geht mit jeder Drum, Aufnahme und Klang-Datei. Noch einmal klicken: zu'],
      ['„Höher bis +24“ und „Tiefer bis −24“', 'Weitere Töne aufklappen, nach oben bis +48. Zeilen, auf denen etwas liegt, bleiben auch nach „Einklappen“ zu sehen'],
      ['Freies Feld anklicken', 'Schlag auf diese Höhe setzen. Gibt es auf dem Step schon einen, wandert er dorthin. Pro Step gibt es einen'],
      ['Von einem freien Feld aus ziehen', 'Eine Melodie malen'],
      ['Schlag ziehen', 'Höher / tiefer oder auf einen anderen Step. Rechtsklick löscht'],
      ['`Strg` oder `Alt` halten und einen Schlag ziehen', 'Kopie auf einen anderen Step und eine andere Höhe legen, samt Länge, Klang und Effekten. Liegt dort schon einer, ersetzt sie ihn'],
      ['Aufnahmen und Klang-Dateien', 'Höher heißt auch schneller und kürzer, wie bei einer Schallplatte'],
    ] },
    { name: 'Bass & Synth', rows: [
      ['Klangfarbe anklicken', 'Diese bearbeiten, die anderen sieht man blasser in ihrer Farbe'],
      ['Regler hinter den Klangfarben', 'Die gewählte Klangfarbe lauter / leiser, nur in diesem Baustein. Doppelklick: 100 %'],
      ['Leeres Feld anklicken', 'Ton setzen. Weiter oben = höher. Mehrere Töne dürfen gleichzeitig klingen'],
      ['„Höher bis +24“ und „Tiefer bis −24“ am Raster', 'Weitere Töne aufklappen, nach oben bis +48. +12, +24 und so weiter sind wieder der Grundton, nur höher. Zeilen mit Tönen bleiben auch nach „Einklappen“ zu sehen'],
      ['„Neue Töne“', 'So lang wird ein Ton beim Anklicken. Stellt sich auch von selbst um: auf den Ton, den du zuletzt angeklickt, gezogen oder eingestellt hast. „Volle Länge“ holt die normale zurück'],
      ['Auf einem leeren Feld anfangen und zur Seite ziehen', 'Ton setzen und seine Länge gleich selbst bestimmen'],
      ['Von einem leeren Feld in eine andere Zeile ziehen, oder neben dem Raster anfangen', 'Kasten: Alle Töne der gewählten Klangfarbe darin auswählen'],
      ['`Shift` + ziehen', 'Kasten von überall aus, auch auf einem Feld oder Ton. Kommt zur Auswahl dazu'],
      ['Klick auf einen Ton', 'Auswählen und anhören. Unten erscheinen Klang-Regler und Länge nur für ihn. Mit `Shift` mehrere auswählen'],
      ['Ton ziehen', 'Verschieben: nach oben und unten höher / tiefer, zur Seite auf einen anderen Step. Alle ausgewählten gehen mit'],
      ['`↑` `↓`', 'Ausgewählte Töne höher / tiefer, du hörst sie gleich'],
      ['`Esc` mit gedrückter Maustaste', 'Bricht ab, was du gerade ziehst. Alles ist wieder wie vorher'],
      ['`Strg` oder `Alt` halten und einen Ton ziehen', 'Kopie an eine andere Stelle legen, das Original bleibt. Länge, Volume und Klang kommen mit. Sind mehrere ausgewählt, werden alle kopiert. Taste unterwegs losgelassen: doch nur verschieben'],
      ['Weißer Griff an ausgewählten Tönen, nach rechts ziehen', 'Führt das Muster weiter, wie bei den Drums. Ist nur ein Ton ausgewählt, zählen alle Töne der Klangfarbe. Doppelklick: bis zum Ende'],
      ['Rechtsklick auf einen Ton', 'Löschen. Mit gedrückter rechter Taste ziehen löscht mehrere'],
      ['`Entf` oder `Esc`', 'Ausgewählte Töne löschen, oder die Auswahl aufheben'],
      ['Rechten Rand eines Tons ziehen', 'Fertigen Ton kürzer / länger machen, auch mitten in einen Step. Nah an einer Step-Grenze rastet er ein, mit Strg oder Alt nie'],
      ['Linken Rand eines Tons ziehen', 'Vorn etwas wegschneiden, von Step zu Step. Der Rest bleibt, wo er ist, und klingt genau wie vorher. Wieder nach links gezogen kommt der Anfang zurück'],
      ['Eigene Klang-Dateien im Drum-Raster', 'Die Linie unter den Steps zeigt, wie lang sie klingen. Klick einen Schlag an: Dann siehst du seine Kurve und seine Länge und kannst beide Ränder ziehen, wie bei einem Ton'],
      ['„Abschneiden / Stauchen“', 'Was beim Ziehen am Rand passiert: Der Sound hört einfach auf, oder das, was du von ihm siehst, passt ganz hinein und läuft dafür schneller oder langsamer. Beides geht nacheinander: Ein gestauchter Sound bleibt beim Abschneiden so schnell, wie er ist. Zurück zum normalen Tempo: Sound anklicken und unten „Abschneiden“ wählen. `Shift` halten: solange gilt der andere Modus'],
      ['Klick auf einen Ton, dann unten „Länge“', 'Die Länge genau in Sekunden eintippen'],
      ['„Clear“', 'Alle Töne der gewählten Klangfarbe löschen'],
      ['„Clear all“', 'Alle Töne von Bass und Synth in diesem Baustein löschen'],
      ['Balken unter dem Raster ziehen', 'Einzelnen Ton lauter / leiser. Töne, die zusammen anfangen, gehen gemeinsam. Nur einen davon: erst den Ton anklicken, dann gilt der Balken nur für ihn. `Esc`: wieder für alle. Seitlich weiterziehen: mehrere. ↺ darunter oder Doppelklick: 100 %, „↺ Alle“: die ganze Zeile'],
    ] },
    { name: 'Sound verändern', rows: [
      ['„Edit“ am Instrument', 'Öffnet unten die Regler: leiser / lauter, tiefer / höher, kürzer / länger, weicher / härter. Gilt für die ganze Spur in diesem Baustein. `Esc` schließt sie'],
      ['„Ausklingen lassen“ bei offenen Hi-Hats', 'Steht unter „Edit“ und ist an, wenn du eine neu hinzufügst. Aus heißt: Die nächste geschlossene Hi-Hat schneidet die offene ab, wie bei einer echten. Geht für die ganze Spur oder nur einen Schlag'],
      ['Schlag in der Leiste bei den Reglern anklicken', 'Regler gelten nur noch für diesen Schlag oder Ton. „Ganze Spur“ schaltet zurück'],
      ['Klick auf einen Schlag oder Ton', 'Dasselbe, direkt im Raster. Fangen mehrere Töne zusammen an, gilt es nur für den angeklickten'],
      ['Punkt im Kästchen', 'Dieser Schlag klingt anders als der Rest der Spur'],
      ['Doppelklick auf einen Regler', 'Zurück in die Mitte'],
      ['„In Bibliothek“', 'Als neuen Sound unter „Eigene Sounds“ speichern. Das Original bleibt'],
    ] },
    { name: 'Effekte', rows: [
      ['„Effekte“ oben im Baustein', '„Ganzer Baustein“ legt eine Kette aus Effekten über alles darin, mit denselben Karten wie im Sound-Labor. Schläge und Töne lassen sich weiter ändern, die Kette rechnet sich im Hintergrund neu'],
      ['► am Effekt', 'Probehören: Der Baustein läuft damit, der Effekt ist aber noch nicht in der Kette. „＋ Dazunehmen“ oder ein Klick auf den Namen behält ihn'],
      ['Karten in der Kette', 'Wirken von links nach rechts. Am Namen ziehen: andere Reihenfolge. ⧉: noch einmal dahinter'],
      ['„Kurve“ neben einem Regler', 'Der Regler bewegt sich im Verlauf des Bausteins, z. B. wird der Hall größer. Malen oder klicken für einen Punkt, Punkte ziehen, Doppelklick löscht einen'],
      ['Klick oder Rechtsklick auf einen Punkt der Kurve', 'Öffnet sein Menü: links oder rechts davon alles löschen, dann bleibt es dort gleich. Oder zum Nachbarpunkt springen oder im Bogen gehen, die Höhe genau einstellen, den Punkt löschen'],
      ['„Wirkt: überall“ bei Rückwärts, Stottern, Tape-Stop und ähnlichen', 'Mit den grünen Griffen ein Stück aussuchen, z. B. nur den letzten Beat. Alles andere bleibt genau im Raster'],
      ['„Pumpen“', 'Alles außer Kick, Snare und Clap duckt sich auf jedem Beat kurz weg. Macht Platz für den Kick'],
      ['„＋ Mischung speichern“', 'Speichert alle Effekte, die gerade da liegen, unter einem Namen. Du findest sie danach in jedem Baustein und im Sound-Labor unter „Deine Mischungen“, und als Karte bei „Eigene Sounds“ in deinen Ordnern'],
      ['Karte einer Mischung auf einen Baustein ziehen', 'In der Bibliothek, in der Zeitleiste oder im offenen Baustein: Er bekommt diese Effekte. Änderst du die Mischung später, bleibt er, wie er ist'],
      ['„Fertige Mischungen“', 'Zum Anfangen. Ersetzt die Kette, die gerade da ist. `Strg` + `Z` holt sie zurück'],
      ['„Kurve“ bei Volume', 'Der Baustein wird im Verlauf lauter und leiser, z. B. ein- oder ausblenden. 100 % ist so laut wie der Regler „Volume“ oben'],
      ['„In die Kette übernehmen“', 'Steht da, wenn ein Baustein noch die einfachen Regler von früher benutzt. Sie klingen weiter wie immer, bis du klickst'],
      ['Bunte Zeilen oben im Baustein', 'Diese Effekte liegen gerade über dem ganzen Baustein, mit Welle und Verlauf. Klicken öffnet sie'],
      ['„Einzelne Sounds …“, dann z. B. Kick', 'Effekte für einzelne Schläge oder Töne: Balken hochziehen, seitlich weiterziehen malt über mehrere. Unter „Mehr Effekte“ kommen weitere Zeilen dazu'],
      ['Doppelklick auf Balken oder Regler', 'Effekt aus'],
      ['Bunter Streifen im Kästchen', 'Dieser Schlag oder Ton hat eigene Effekte'],
    ] },
    { name: 'Bausteine darin', rows: [
      ['„＋ Baustein…“', 'Einen Baustein auswählen, er landet an der ersten freien Stelle. Oder eine Karte aus der Bibliothek hineinziehen'],
      ['Klick auf eine freie Stelle', 'Den zuletzt benutzten Baustein dort noch einmal setzen'],
      ['`Strg` + `C` / `X` / `V`, `D`', 'Kopieren, ausschneiden, einfügen, dahinter wiederholen. Geht auch von der Zeitleiste hierher und zurück'],
      ['Klick auf einen Baustein', 'Lautstärke und Tempo nur für diese Stelle (mit `Shift` mehrere auswählen)'],
      ['Ziehen', 'Verschieben. Rastet auf Beats ein, mit `Strg` oder `Alt` auf Steps'],
      ['Linken oder rechten Rand ziehen', 'Nach außen: in diese Richtung duplizieren. Zurück: wieder wegnehmen'],
      ['Doppelklick', 'Diesen Baustein bearbeiten'],
      ['Übers Ende hinaus', 'Ist erlaubt, der Rest wird abgeschnitten'],
      ['Rechtsklick', 'Herausnehmen. Oder Maus darauf und `Entf`'],
    ] },
  ], note: 'Eine Änderung am Baustein wirkt an jeder Stelle, an der er vorkommt. Soll nur eine Stelle anders sein: Baustein duplizieren und dort ersetzen.' },

  { id: 'sounds', title: 'Sounds & Mixer', groups: [
    { name: 'Sound-Bibliothek', rows: [
      ['Kicks, Snares, Claps …', 'Unter „Sounds“ gibt es von jeder Sorte mehrere Varianten'],
      ['Instrumente', 'Gitarren, Streicher, Bläser, Orgel, Glocken und mehr, alles echte Aufnahmen. Du setzt sie wie einen Synth: für einen Akkord mehrere Töne übereinander. Beim Veröffentlichen musst du niemanden nennen. Beim ersten Anhören lädt das Instrument einen Moment'],
      ['Hi-Hats & Becken', 'Sortiert nach kurzen, offenen, abgehackten und Becken. Die abgehackten brechen plötzlich ab, die Stotter-Sounds zerfallen in schnelle Stücke'],
      ['808 und 909', 'Zwei alte Drumcomputer von Roland, aus denen sehr viele Techno-Drums stammen. Die 808 macht ihre Hi-Hats aus schiefen Tönen und klingelt fein, die 909 spielt echte Becken ab und zischt. Beide gibt es kurz und offen'],
      ['Percussion', 'Oben tiefe Trommeln wie Taiko, Floor-Tom und Ölfass, darunter Congas, Bongos, Cowbell, Gong, Amboss und mehr. Sie kommen als Zeile ins Drum-Raster'],
      ['Synths', 'Sortiert nach Melodien, Stabs & Akkorden, langen Tönen und Effekten. Eine Glocke braucht nur einen kurzen Ton, ein Pad einen langen'],
      ['Klick auf eine Karte', 'Anhören'],
      ['„✓ 12× im Song“ auf der Karte', 'So oft kommt der Sound im ganzen Song dran. „0×“: Er gehört zum Song, ist aber nirgends gesetzt'],
      ['Karte in die Zeitleiste ziehen', 'Sound direkt einsetzen, ohne erst einen Baustein zu bauen. Er liegt dann als eigener kleiner Baustein da, so lang wie der Sound. In der Bausteinbibliothek steht er nicht: zum Ändern anklicken und „✎ Bearbeiten“. Rastet auf Takte ein, mit `Shift` auf Beats, mit `Strg` auf Steps'],
      ['Karte auf den offenen Baustein ziehen', 'Nimmt den Sound als Zeile hinein'],
    ] },
    { name: 'Kick, Clap, Snare, Hi-Hat, Trommel, Bass und Synth selbst bauen', rows: [
      ['Sounds → Kicks, Snares, Claps, Hi-Hats, Percussion, Bässe oder Synths → „… selbst bauen“', 'Öffnet den Baukasten'],
      ['„Klassisch“ und „Hart“', 'Fertige Startpunkte. Such dir den, der am nächsten dran ist'],
      ['„Varianten“', 'Abwandlungen vom Sound zum Durchklicken. Die beste anklicken, davon neue holen, bis es passt. Mit ‹ › blätterst du durch die Runden'],
      ['„Mehr Regler“', 'Seltenere Regler, z. B. Zerhacken und Krach für Industrial'],
      ['„Stimme“ beim Synth', 'Lässt den Ton singen. Fertig gibt es das als „Rave-Aaah“ und „Rave-Uuuh“ bei den Synths und als Startpunkte im Baukasten. Mit „Echt“ singen echte Sängerinnen statt des Computers'],
      ['„Happy-Stimme“, „Solo-Aaah“, „Solo-Oooh“, „Pitch-Mann“', 'Einzelne echte Menschen, hochgepitcht. Du findest sie bei den Synths unter „Lange Töne“ und spielst sie wie jeden Synth als Melodie. Beim Veröffentlichen musst du niemanden nennen'],
      ['Song mit „Rave-Aaah“ oder „Rave-Uuuh“ veröffentlichen', 'Bitte dazuschreiben: „Choir samples derived from VocalSet (Wilkins, Seetharaman, Wahl, Pardo 2018), CC BY 4.0, doi.org/10.5281/zenodo.1442513, epic-choir by thepok“'],
      ['„Warm“, „Druck“, „Punch“, „Hall“, „Classic“, „Crisp“', 'Drums, die nach Messwerten echter Samples eingestellt sind. Fertig stehen sie auch in der Bibliothek, z. B. als „Warm-Kick“'],
      ['„Dreck-Länge“ bei der Kick', 'Wie lange die Verzerrung bleibt. Schnarrt eine lange Kick hinten, zieh den Regler nach links: der Anschlag bleibt hart, der Rest wird sauber'],
      ['„Halten“ bei der Kick', 'So lange bleibt sie voll laut, erst danach wird sie leiser. Macht eine saubere Kick druckvoll, ganz ohne Verzerrung'],
      ['„Klick-Höhe“ und „Klick-Länge“ bei der Kick', 'Nach links wird der Klick ein hohles „Tok“ statt eines Zischens. Zum Ausprobieren: Startpunkt „Bounce“'],
      ['„Abgehackt“, „Stottern“ und „Anschwellen“ bei der Hi-Hat', 'Plötzlich abbrechen, in Stücke zerhacken, oder wie ein Becken rückwärts immer lauter werden. Startpunkte: „Abgehackt“, „Stottern“, „Rückwärts“'],
      ['Trommel-Baukasten', 'Steht unter „Percussion“. Baut tiefe Trommeln, vom Herzschlag bis zum Ölfass. „Material“ bestimmt, ob Fell, Holz oder Blech mitklingt'],
      ['„Bauch“ beim Clap, „Doppelschlag“ bei der Snare, „Metall“ beim Bass', 'Ein tiefer Schlag unter dem Clap, zwei Stöcke kurz nacheinander, und ein kalter Ton wie von einer Stahlsaite'],
      ['Punkte im Bild ziehen', 'Nur bei Kicks: Starthöhe, Fallzeit und Länge direkt in der Welle ändern'],
      ['Grüne Griffe links und rechts', 'Nur den Bereich dazwischen nehmen, z. B. die ersten 5 ms weglassen. Doppelklick auf einen Griff: zurück. Genauer mit `←` `→`'],
      ['Weißer Punkt „Fade-out“', 'Erscheint, sobald das Ende abgeschnitten ist. Knackt es am Schnitt, zieh ihn ein Stück nach links: der Sound wird dann kurz davor leiser. Doppelklick: ohne Fade'],
      ['Schalter an der Zutat', 'Zutat aus- und einschalten, um zu hören, was sie macht'],
      ['„⟳ … loopen“', 'Der Sound läuft durch, allein oder mit Beat. Dabei an den Reglern drehen: du hörst es beim nächsten Schlag'],
      ['`Leertaste`', 'Loop an / aus'],
      ['„Zufall“ und „↶ Zurück“', 'Zufällige Mischung, und wieder zurück'],
      ['„Edit“ am selbst gebauten Sound', 'Gespeicherten Sound umbauen. Ändert ihn überall, wo du ihn benutzt'],
    ] },
    { name: 'Selbst aufnehmen', rows: [
      ['„● Aufnehmen“ unter „Eigene Sounds“', 'Einsprechen oder reinsingen'],
      ['`Leertaste`', 'Aufnahme starten und stoppen, danach Loop an / aus'],
      ['„Track dabei hören“', 'Ein Teil vom Song läuft beim Aufnehmen mit. Takte eintippen oder einen Abschnitt nehmen, vorher zählen vier Klicks ein. Am Ende stoppt die Aufnahme von allein. Am besten mit Kopfhörern'],
      ['„⟳ Mit Track loopen“', 'Deine Aufnahme zusammen mit dem Teil vom Song. Beim Speichern legt sie sich auf Wunsch gleich an die richtige Stelle in der Zeitleiste'],
      ['„Stimme früher / später“', 'Falls die Stimme neben dem Beat liegt: einmal passend schieben, dann gilt es auch für die nächsten Aufnahmen'],
      ['Grüne Griffe', 'Anfang und Ende zuschneiden. Doppelklick: zurück. Genauer mit `←` `→`. Weiße Punkte: ein- und ausfaden'],
      ['„Happy Hardcore“', 'Macht aus deiner Stimme die hohen, schnellen Rave-Stimmen. Am besten langsam und lang gezogen singen'],
      ['Schalter am Effekt', 'Effekt an / aus. Seine Regler erscheinen, wenn er an ist'],
      ['„＋ Mischung merken“', 'Merkt sich deine Effekte unter einem Namen. Bei jeder anderen Aufnahme reicht dann ein Klick unter „Deine Mischungen“. Zuschnitt und Fades bleiben dabei, wie sie sind'],
      ['Beim Anhören an den Reglern drehen', 'Du hörst die Änderung sofort'],
      ['„Verwerfen“', 'Weg damit. „↶ Letzte Aufnahme zurückholen“ holt sie wieder'],
      ['„In Bibliothek speichern“', 'Erst jetzt kommt die Aufnahme zu „Eigene Sounds“'],
      ['„Edit“ an der Aufnahme', 'Effekte später ändern. Die Aufnahme selbst bleibt immer erhalten'],
    ] },
    { name: 'Sound-Labor', rows: [
      ['„Labor“ an einem Sound oder im offenen Baustein, oder „Sound-Labor“ über den Sounds', 'Effekte zu einer Kette stapeln und das Ergebnis als neuen Sound speichern. Das Original bleibt, wie es ist'],
      ['„Rein“', 'Anderer Sound oder ganzer Baustein in dieselbe Kette. Bei Bässen und Synths stellst du daneben ein, wie lang der Ton ist'],
      ['Effekte links', '► spielt nur zur Probe, ein Klick auf den Namen hängt den Effekt an die Kette. Auch zum Hineinziehen, und derselbe geht mehrmals'],
      ['„Stimme aufpolieren“', 'Setzt „Rauschen weg“ und Kompressor vorne in die Kette, passend zu deiner Aufnahme. Danach greifen Verzerrung und Hall besser'],
      ['Auto-Tune', 'Zieht die Stimme auf den nächsten Ton. „passende“ sind dieselben Töne, die im Baustein als passend gelten. „Roboter“ ganz aufgedreht springt hart von Ton zu Ton'],
      ['Doppeln und Vocoder', 'Doppeln legt deine Stimme mehrfach breit übereinander. Beim Vocoder spricht ein Synth deinen Text, bei „folgt dir“ mit deiner Melodie'],
      ['„Zerschneiden“', 'Teilt eine Aufnahme in Wörter oder Beats. Klick auf ein Stück: anhören. Linie ziehen: Schnitt verschieben. Doppelklick: Schnitt dazu oder weg'],
      ['„Auf Steps“ und „Baustein aus … Stücken machen“', 'Verteilt die Stücke auf Steps: wie gesungen, auf die Beats, als Stottern oder zufällig. Im neuen Baustein hat jedes Stück seine Zeile, dort setzt du die Schläge um'],
      ['Effekt in der Kette', 'Am Namen ziehen: andere Reihenfolge. ⧉: noch einmal dahinter. Doppelklick auf einen Regler: zurück'],
      ['„Platte und Band“', 'Tape-Stop, Anlaufen, Vorspulen, Zurückspulen, Scratch und Knistern. Scratch läuft im Tempo vom Song und spielt danach den Sound von vorn'],
      ['„Kurve“ neben einem Regler', 'Öffnet seinen Verlauf. Damit trifft ein Effekt zum Beispiel nur die erste Hälfte, wird immer stärker, oder der Hall wird immer größer. Malen und Punkte ziehen'],
      ['Klick oder Rechtsklick auf einen Punkt der Kurve', 'Öffnet sein Menü: links oder rechts davon alles löschen, dann bleibt es dort gleich. Oder zum Nachbarpunkt springen oder im Bogen gehen, die Höhe genau einstellen, den Punkt löschen'],
      ['„Wirkt: überall“ bei Tempo, Rückwärts, Stottern, Einfrieren und fast allem unter „Platte und Band“', 'Die stellen den Sound um oder ändern seine Länge. Hier wählst du mit den grünen Griffen ein Stück aus, der Rest rückt nach'],
      ['Grüne Griffe und weiße Punkte auf der großen Welle', 'Links und rechts abschneiden, ein- und ausfaden. Das gilt für das fertige Ergebnis nach allen Effekten. Doppelklick: zurück'],
      ['„Höher und tiefer vorhören“', 'Nur zum Reinhören. Im Baustein findest du die Tonleiter beim fertigen Sound unter „Töne“'],
      ['„Speichern und noch mal rein“', 'Das Ergebnis wird zum neuen Ausgangs-Sound. So entstehen viele harte Kicks und Screeches'],
      ['„Als neuen Sound speichern“ ohne eigenen Namen', 'Der neue Sound ist danach in der Bibliothek gleich ausgewählt und wartet auf seinen Namen. Tippen und `Enter`, mit `Esc` bleibt der Vorschlag'],
      ['Aus einem Bass oder Synth gemacht', 'Der neue Sound steht im Baustein als Reiter bei „Bass & Synth“, neben den anderen im selben Ton-Raster. Höher heißt dabei auch kürzer, weil es eine Klang-Datei ist. Aus Drums und Bausteinen gemachte stehen bei den Drums'],
      ['„Edit“ am Labor-Sound', 'Die ganze Kette ist wieder da und lässt sich ändern. Gilt überall, wo du ihn benutzt'],
      ['`Leertaste`, `Strg` + `Z`', 'Loop an / aus, letzte Änderung zurück'],
    ] },
    { name: 'Sounds zuschneiden', rows: [
      ['„Edit“ am hochgeladenen Sound', 'Zeigt die ganze Kurve. Was du änderst, gilt überall, wo du den Sound benutzt. Das Original bleibt erhalten'],
      ['Grüne Griffe', 'Anfang und Ende abschneiden. Doppelklick: zurück'],
      ['Weiße Punkte „Fade-in“ und „Fade-out“', 'Nach innen ziehen: der Sound kommt weich rein oder klingt weich aus. Doppelklick: ohne Fade'],
      ['„Anfang“ und „Ende“ unter der Kurve', 'Nah heran, um winzige Reste an den Rändern zu treffen. „Ganz“ zeigt wieder alles'],
      ['`←` `→`', 'Den zuletzt angefassten Griff oder Punkt genau verschieben, mit `Shift` in großen Schritten'],
      ['„Als neuen Sound speichern“', 'Der alte bleibt, wie er ist'],
    ] },
    { name: 'Eigene Sounds', rows: [
      ['„Edit“ im Baustein, dann „In Bibliothek“', 'Einen veränderten Sound unter eigenem Namen speichern'],
      ['„↑ Hochladen“', 'Klang-Dateien (WAV, MP3, OGG …) dazuholen. Du kannst sie auch auf „Sounds“ ziehen, oder gleich in die Zeitleiste'],
      ['Klick', 'Anhören'],
      ['✎', 'Umbenennen, ohne den Sound abzuspielen'],
      ['✕, dann „weg?“', 'Aus der Bibliothek nehmen. Wo er Schläge oder Töne hat, bleibt er im Song und klingt weiter. Seine leeren Zeilen verschwinden aus allen Bausteinen im offenen Song'],
      ['„⧉ Duplicate“', 'Eigenständige Kopie direkt daneben, in einer neuen Farbe. Änderungen daran lassen das Original, wie es ist'],
      ['„Sortieren:“ Hinzugefügt, Farbe, Name, Länge, Im Song', 'Reihenfolge der Karten. Der Pfeil daneben dreht sie um. Bei „Im Song“ stehen die am häufigsten benutzten vorn'],
      ['„Alle Ordner durchsuchen“', 'Zeigt nur Sounds, in deren Namen der Text vorkommt, nach Ordnern gruppiert. `Escape` oder ✕ zeigt wieder alle'],
      ['Klick auf einen Ordner', 'Zeigt rechts, was darin liegt. Die Ordner bleiben links stehen'],
      ['„Unsortiert“', 'Hier liegt alles, was noch in keinem anderen Ordner ist'],
      ['„＋ Neuer Ordner“', 'Ordner anlegen, zum Beispiel einen pro Track'],
      ['Karte links auf einen Ordner ziehen', 'Legt den Sound hinein. Am Song ändert das nichts'],
      ['Neben den Karten drücken und einen Kasten ziehen', 'Markiert alle Sounds darin. Zieh dann einen davon auf einen Ordner, die anderen kommen mit. Mit `Strg` oder `Shift` kommen sie zu den markierten dazu'],
      ['`Shift` + Klick auf eine Karte', 'Markiert alles vom zuletzt angeklickten Sound bis hier'],
      ['`Strg` + Klick auf eine Karte', 'Einen Sound dazunehmen oder wieder weglassen'],
      ['Klick neben die Karten', 'Markierung aufheben'],
      ['Aufnehmen oder hochladen, während ein Ordner offen ist', 'Der neue Sound landet gleich in diesem Ordner'],
      ['✎ und ✕ am offenen Ordner', 'Umbenennen und auflösen. Beim Auflösen kommen die Sounds nach „Unsortiert“'],
      ['Farbpunkt vor dem Namen', 'Farbe geben. Sie gilt in allen Songs: auf der Karte, als Zeile im Baustein, im Mixer und direkt in der Zeitleiste'],
    ] },
    { name: 'Mixer', rows: [
      ['Regler', 'Grundlautstärke pro Sound für den ganzen Song'],
      ['Doppelklick auf den Regler', 'Zurück auf 100 %'],
      ['„M“', 'Mute: stumm / wieder an'],
    ] },
  ] },

  { id: 'units', title: 'Einheiten', groups: [
    { rows: [
      ['1 Step', 'Ein Kästchen im Raster'],
      ['1 Beat', '4 Steps'],
      ['1 Takt', '4 Beats = 16 Steps'],
      ['3.2 im Lineal', 'Takt 3, Beat 2 (Takt.Beat.Step)'],
      ['BPM', 'Beats pro Minute. Techno ca. 130, Hardtech ca. 150, Gabber ab 170'],
    ] },
  ] },
];

const el = (tag, className, text) => {
  const n = document.createElement(tag);
  if (className) n.className = className;
  if (text != null) n.textContent = text;
  return n;
};

// Text mit `Taste` darin: das Markierte wird als Taste gezeichnet.
function withKeys(node, text) {
  text.split('`').forEach((part, i) => {
    if (part) node.append(i % 2 ? el('kbd', '', part) : part);
  });
  return node;
}

export class Guide {
  constructor({ button, panel }) {
    this.button = button;
    this.panel = panel;
    this._build();
    button.addEventListener('click', () => this.toggle());
  }

  get open() { return !this.panel.hidden; }

  toggle(open = !this.open) {
    this.panel.hidden = !open;
    this.button.setAttribute('aria-expanded', String(open));
    this.button.classList.toggle('active', open);
  }

  _build() {
    const head = el('div', 'guide-head');
    const close = el('button', 'btn ghost small', '✕');
    close.type = 'button';
    close.title = 'Schließen (Esc)';
    close.setAttribute('aria-label', 'Guide schließen');
    close.addEventListener('click', () => this.toggle(false));
    head.append(el('h2', '', 'Guide'), close);

    const tabs = el('div', 'guide-tabs');
    const body = el('div', 'guide-body');
    const show = (id) => {
      for (const t of tabs.children) {
        t.classList.toggle('on', t.dataset.id === id);
        t.setAttribute('aria-pressed', String(t.dataset.id === id));
      }
      for (const s of body.children) s.hidden = s.dataset.id !== id;
      body.scrollTop = 0;
    };
    for (const sec of SECTIONS) {
      const tab = el('button', '', sec.title);
      tab.type = 'button';
      tab.dataset.id = sec.id;
      tab.addEventListener('click', () => show(sec.id));
      tabs.append(tab);

      const box = el('div');
      box.dataset.id = sec.id;
      for (const g of sec.groups) {
        if (g.name) box.append(el('h3', '', g.name));
        const list = el('dl', 'guide-list');
        for (const [trigger, what] of g.rows) {
          list.append(withKeys(el('dt'), trigger), withKeys(el('dd'), what));
        }
        box.append(list);
      }
      if (sec.note) box.append(el('p', 'guide-note', sec.note));
      body.append(box);
    }
    this.panel.append(head, tabs, body);
    show(SECTIONS[0].id);
  }
}
