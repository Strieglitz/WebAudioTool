// Läuft in der Seite, bevor das Tool startet: hört mit, was wirklich bei den Lautsprechern ankommt.
// window.heard = lautester Ausschlag seit dem letzten Zurücksetzen.
export function listenIn() {
  window.heard = 0;
  const connect = AudioNode.prototype.connect;
  const ears = new Map();
  AudioNode.prototype.connect = function (to, ...rest) {
    if (to instanceof AudioDestinationNode && !(this.context instanceof OfflineAudioContext)) {
      if (!ears.has(this.context)) ears.set(this.context, { ear: this.context.createAnalyser(), last: 0 });
      ears.get(this.context).ear.fftSize = 32768;
      connect.call(this, ears.get(this.context).ear);
    }
    return connect.call(this, to, ...rest);
  };
  setInterval(() => {
    // Alles seit dem letzten Mal, mindestens 2048 Werte. Rechnet die Seite gerade länger, gehen kurze Klänge sonst verloren.
    for (const [ctx, e] of ears) {
      const d = new Float32Array(e.ear.fftSize), now = ctx.currentTime;
      e.ear.getFloatTimeDomainData(d);
      const fresh = Math.min(d.length, 2048 + Math.ceil((now - e.last) * ctx.sampleRate));
      e.last = now;
      for (const v of d.subarray(d.length - fresh)) window.heard = Math.max(window.heard, Math.abs(v));
    }
  }, 20);
}
