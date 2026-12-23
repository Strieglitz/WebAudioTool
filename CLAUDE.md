# WebAudioTool

Web-Tool zum Musikmachen, ohne Build-Schritt: `index.html`, `style.css` und Module in `js/`. GitHub Pages veröffentlicht `main` direkt auf https://strieglitz.github.io/WebAudioTool/.

## Oberfläche

- **Keine Emojis**, auch nicht in neuen Funktionen. Wiedererkennen läuft über Farben: Jeder Baustein, jeder Bass und Synth hat seine eigene und behält sie überall. Knöpfe bekommen Text oder schlichte Zeichen, die auch Windows nicht bunt zeichnet (► ✕ ✎ ● ⟳, nicht ▶ oder ⬇). Der Test „Nirgends Emojis“ prüft das.
- Englische Fachbegriffe (BPM, Kick, Pattern, Volume, Edit) sind erwünscht.

## Testen

Gabor benutzt **Firefox** unter Windows. Die Tests bedienen das Tool in echtem Firefox und in Chrome und messen, ob wirklich Ton herauskommt. Mikrofon und Soundkarte sind simuliert.

```
npm ci && npm run setup    # einmal pro Umgebung: holt Firefox und die virtuelle Soundkarte, unter einer Minute
npm test                   # alles in beiden Browsern, vor jedem Merge nach main
npm test -- --only Effekt  # nur Tests, deren Name den Text enthält
npm test -- --browser firefox --shots /tmp/shots   # nur ein Browser, Bilder von Fehlschlägen
npm test -- --root /pfad   # einen anderen Stand des Tools testen, z. B. den vor einer Korrektur
```

- Die Tests stehen in `tests/checks.js`. Neue Funktionen bekommen dort einen Test.
- Bei einem Fehler, den Gabor meldet: erst einen Test schreiben, der ihn in Firefox zeigt, dann beheben.
- Ohne Soundkarte bleibt `AudioContext` in Firefox stehen (`suspended`). Eigene Skripte brauchen deshalb wie `tests/run.js` die virtuelle.
- Nicht abgedeckt: Windows selbst, echte Mikrofone und wie etwas klingt. Das kann nur Gabor beurteilen.
