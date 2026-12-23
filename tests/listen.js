// Läuft in der Seite, bevor das Tool startet: hört mit, was wirklich bei den Lautsprechern ankommt.
// window.heard = lautester Ausschlag seit dem letzten Zurücksetzen.
export function listenIn() {
  window.heard = 0;
  const connect = AudioNode.prototype.connect;
  const ears = new Map();
  AudioNode.prototype.connect = function (to, ...rest) {
    if (to instanceof AudioDestinationNode && !(this.context instanceof OfflineAudioContext)) {
      if (!ears.has(this.context)) ears.set(this.context, this.context.createAnalyser());
      connect.call(this, ears.get(this.context));
    }
    return connect.call(this, to, ...rest);
  };
  setInterval(() => {
    for (const ear of ears.values()) {
      const d = new Float32Array(ear.fftSize);
      ear.getFloatTimeDomainData(d);
      for (const v of d) window.heard = Math.max(window.heard, Math.abs(v));
    }
  }, 20);
}
