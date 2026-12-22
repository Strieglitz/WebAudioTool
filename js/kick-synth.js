// Klang des Kick-Baukastens. Wird als Zahlenreihe ausgerechnet statt live aus Web-Audio-Teilen zusammengesteckt:
// so ist jede Kick gleich laut, egal wie die Regler stehen, und das Bild zeigt genau das, was man hört.

const OVER = 4;             // Verzerrung wird viermal so fein gerechnet, sonst entstehen schrille Nebentöne
const LOUD = 0.5;           // so laut soll die lauteste Stelle im Schnitt sein (passt zu den eingebauten Kicks)
const RUMBLE_FROM = 0.09;   // Nachgrollen: kommt ab hier hoch und ist bei RUMBLE_TO zu Ende (Sekunden)
const RUMBLE_TO = 0.55;

// Tonhöhe in Hz nach t Sekunden: fällt erst schnell, dann immer langsamer. Nach der Fallzeit ist sie fast unten.
export function kickPitch(p, t) {
  return p.tone * Math.pow(p.start / p.tone, Math.exp((-3.5 * t * 1000) / p.fall));
}

export function renderKick(p, rate, pitch = 1, stretch = 1) {
  const len = (p.len / 1000) * stretch;
  const rumbleFrom = RUMBLE_FROM * stretch, rumbleTo = RUMBLE_TO * stretch;
  const seconds = p.rumble ? Math.max(len, rumbleTo) : len;
  const n = Math.ceil(seconds * rate);
  const body = new Float32Array(n), click = new Float32Array(n), rumble = new Float32Array(n);
  const noise = seededNoise();

  // Schlag: Sinus mit fallender Tonhöhe, danach verzerrt. Mit Biss: Mitten anheben und noch einmal verzerren.
  const fine = rate * OVER;
  const drive = 0.7 * Math.pow(60, p.drive / 100);
  const driveTop = Math.tanh(drive);
  const bite = p.bite / 100;
  const mids = biquad('peaking', 1000, 0.9, fine, 20 * bite);
  const drive2 = 1 + 3 * bite;
  const drive2Top = Math.tanh(drive2);
  const dull = biquad('lowpass', 250 * Math.pow(64, p.bright / 100), 0.7, fine);
  const guard = [0.54, 1.31].map((q) => biquad('lowpass', Math.min(17000, rate * 0.42), q, fine));
  const phases = new Float32Array(n);
  let phase = 0;
  const bodyEnd = Math.min(n, Math.ceil((len + 0.02) * rate)); // danach ist der Schlag still, nur die Tonhöhe läuft weiter
  for (let i = 0; i < n; i++) {
    phases[i] = phase % 1;
    if (i >= bodyEnd) { phase += (kickPitch(p, i / rate) * pitch) / rate; continue; }
    for (let k = 0; k < OVER; k++) {
      const t = i / rate + k / fine;
      phase += (kickPitch(p, t) * pitch) / fine;
      const x = t / len;
      const amp = x < 1 ? Math.min(1, t / 0.001) * Math.pow(1 - x, 1.3) : 0;
      let v = Math.tanh(drive * amp * Math.sin(2 * Math.PI * phase)) / driveTop;
      if (bite) v += bite * (Math.tanh(drive2 * mids(v)) / drive2Top - v);
      v = guard[1](guard[0](dull(v)));
      if (k === 0) body[i] = v;
    }
  }

  // Klick: ganz kurzes, helles Rauschen.
  if (p.click) {
    const hp = biquad('highpass', 2500, 0.7, rate);
    const end = Math.min(n, Math.round(0.02 * rate));
    for (let i = 0; i < end; i++) click[i] = (p.click / 100) * 0.9 * hp(noise()) * Math.exp(-i / (0.003 * rate));
  }

  // Nachgrollen: derselbe tiefe Ton und dumpfes Rauschen, zusammen leicht verzerrt. Schwillt erst nach dem Schlag an.
  if (p.rumble) {
    const low = biquad('lowpass', 110, 0.7, rate);
    const dark = biquad('lowpass', 190, 0.7, rate);
    for (let i = 0; i < n; i++) {
      const t = i / rate;
      const rough = low(noise()) * 5;
      const x = (t - rumbleFrom) / (rumbleTo - rumbleFrom);
      const amp = x <= 0 || x >= 1 ? 0 : Math.min(1, x / 0.25) * Math.min(1, (1 - x) / 0.45);
      rumble[i] = (p.rumble / 100) * 0.75 * amp * dark(Math.tanh(1.8 * (Math.sin(2 * Math.PI * phases[i]) + rough)));
    }
  }

  const data = new Float32Array(n);
  const fade = Math.min(n, Math.round(0.004 * rate));
  for (let i = 0; i < n; i++) {
    const f = Math.min(1, (n - 1 - i) / fade); // sauberes Ende ohne Knacksen
    for (const part of [body, click, rumble]) part[i] *= f;
    data[i] = body[i] + click[i] + rumble[i];
  }

  // Auf gleiche Lautstärke bringen.
  const gain = Math.min(LOUD / loudest(body, rate), 1 / peakOf(data));
  for (const part of [data, body, click, rumble]) for (let i = 0; i < n; i++) part[i] *= gain;
  return { data, parts: { click, rumble }, seconds };
}

function peakOf(d) {
  let peak = 1e-6;
  for (let i = 0; i < d.length; i++) peak = Math.max(peak, Math.abs(d[i]));
  return peak;
}

// Durchschnittliche Lautstärke der lautesten 60 Millisekunden.
function loudest(d, rate) {
  const w = Math.min(d.length, Math.round(0.06 * rate));
  let sum = 0, best = 1e-9;
  for (let i = 0; i < d.length; i++) {
    sum += d[i] * d[i];
    if (i >= w) sum -= d[i - w] * d[i - w];
    best = Math.max(best, sum);
  }
  return Math.sqrt(best / w);
}

// Rauschen, das jedes Mal gleich ist: dieselben Regler ergeben immer dieselbe Kick.
function seededNoise() {
  let s = 1234567;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2147483648 - 1;
  };
}

// Filter wie die der Web Audio API (gleiche Formeln), aber für einzelne Zahlen.
function biquad(type, freq, q, rate, gainDb = 0) {
  const w = (2 * Math.PI * freq) / rate, cos = Math.cos(w), alpha = Math.sin(w) / (2 * q), A = Math.pow(10, gainDb / 40);
  let b0, b1, b2, a0 = 1 + alpha, a1 = -2 * cos, a2 = 1 - alpha;
  if (type === 'lowpass') { b1 = 1 - cos; b0 = b2 = b1 / 2; }
  else if (type === 'highpass') { b1 = -(1 + cos); b0 = b2 = -b1 / 2; }
  else { b0 = 1 + alpha * A; b1 = a1; b2 = 1 - alpha * A; a0 = 1 + alpha / A; a2 = 1 - alpha / A; }
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  return (x) => {
    const y = (b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0;
    x2 = x1; x1 = x; y2 = y1; y1 = y;
    return y;
  };
}
