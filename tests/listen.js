// Läuft in der Seite, bevor das Tool startet: hört mit, was wirklich bei den Lautsprechern ankommt.
// window.heard = lautester Ausschlag seit dem letzten Zurücksetzen.
export function listenIn() {
  window.heard = 0;
  const connect = AudioNode.prototype.connect;
  const ears = new Map();
  AudioNode.prototype.connect = function (to, ...rest) {
    if (to instanceof AudioDestinationNode && !(this.context instanceof OfflineAudioContext)) {
      if (!ears.has(this.context)) ears.set(this.context, { ear: new AnalyserNode(this.context, { fftSize: size }), last: 0 });
      connect.call(this, ears.get(this.context).ear);
    }
    return connect.call(this, to, ...rest);
  };
  // Alles seit dem letzten Mal, mit reichlich Überlappung. Rechnet die Seite gerade länger, gehen kurze Klänge sonst verloren.
  const size = 32768, d = new Float32Array(size);
  setInterval(() => {
    for (const [ctx, e] of ears) {
      const now = ctx.currentTime, fresh = Math.min(size, 8192 + Math.ceil((now - e.last) * ctx.sampleRate));
      if (now === e.last) continue;
      e.last = now;
      e.ear.getFloatTimeDomainData(d);
      let top = window.heard;
      for (let i = size - fresh; i < size; i++) top = Math.max(top, Math.abs(d[i]));
      window.heard = top;
    }
  }, 20);
}
