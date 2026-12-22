// Läuft im Klang-Thread und schickt das, was vom Mikrofon kommt, in Stücken an recorder.js.
const SIZE = 1024;

registerProcessor('mic', class extends AudioWorkletProcessor {
  constructor() {
    super();
    this.chunk = new Float32Array(SIZE);
    this.n = 0;
  }

  process([input]) {
    if (!input.length) return true;
    for (let i = 0; i < input[0].length; i++) {
      let v = 0;
      for (const side of input) v += side[i];
      this.chunk[this.n++] = v / input.length;
      if (this.n === SIZE) {
        this.port.postMessage(this.chunk);
        this.chunk = new Float32Array(SIZE);
        this.n = 0;
      }
    }
    return true;
  }
});
