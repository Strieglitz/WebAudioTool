// Läuft im Klang-Thread und schickt das, was vom Mikrofon kommt, in Stücken an recorder.js.
// Dazu die Zeit, zu der ein Stück angefangen hat. Setzt das Mikrofon mittendrin aus, kommt Stille, damit danach alles an seiner Stelle bleibt.
const SIZE = 1024;

registerProcessor('mic', class extends AudioWorkletProcessor {
  constructor() {
    super();
    this.chunk = new Float32Array(SIZE);
    this.n = 0;
    this.at = null;
  }

  process([input], [output]) {
    if (!input.length && this.at === null) return true;
    this.at ??= currentTime;
    const size = input.length ? input[0].length : output[0].length;
    for (let i = 0; i < size; i++) {
      let v = 0;
      for (const side of input) v += side[i];
      this.chunk[this.n++] = input.length ? v / input.length : 0;
      if (this.n === SIZE) {
        this.port.postMessage({ data: this.chunk, at: this.at });
        this.chunk = new Float32Array(SIZE);
        this.n = 0;
      }
    }
    return true;
  }
});
