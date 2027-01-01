// Klang des Kick-Baukastens. Wird als Zahlenreihe ausgerechnet statt live aus Web-Audio-Teilen zusammengesteckt:
// so ist jede Kick gleich laut, egal wie die Regler stehen, und das Bild zeigt genau das, was man hört.

import { biquad, fadeCurve, foldWave, loudest, peakOf, seededNoise } from './dsp.js';

const OVER = 4;             // Verzerrung wird viermal so fein gerechnet, sonst entstehen schrille Nebentöne
const LOUD = 0.5;           // so laut soll die lauteste Stelle im Schnitt sein (passt zu den eingebauten Kicks)
const RUMBLE_FROM = 0.09;   // Nachgrollen: kommt ab hier hoch und ist bei RUMBLE_TO zu Ende (Sekunden)
const RUMBLE_TO = 0.55;
export const DIRT_ALL = 600;       // Dreck-Länge in ms, ab der die ganze Kick dreckig bleibt

// Tonhöhe in Hz nach t Sekunden: fällt erst schnell, dann immer langsamer. Nach der Fallzeit ist sie fast unten.
export function kickPitch(p, t) {
  return p.tone * Math.pow(p.start / p.tone, Math.exp((-3.5 * t * 1000) / p.fall));
}

// Klick-Höhe, mit der der Klick nur aus hellem Zischen besteht. Darunter wird er dumpfer, bis zum hohlen „Tok“.
export const CLICK_BRIGHT = 2500;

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
  const fold = p.fold / 100, grit = p.grit / 100;
  const hiss = seededNoise(), crackle = biquad('lowpass', 3500, 0.7, rate);
  const mids = biquad('peaking', p.biteHz, 0.9, fine, 20 * bite);
  const drive2 = 1 + 3 * bite;
  const drive2Top = Math.tanh(drive2);
  const dull = biquad('lowpass', 250 * Math.pow(64, p.bright / 100), 0.7, fine);
  const guard = [0.54, 1.31].map((q) => biquad('lowpass', Math.min(17000, rate * 0.42), q, fine));
  // Dreck-Länge: danach ist nur noch der saubere Ton da, genauso laut. Der Wechsel dauert die halbe Zeit davor.
  // Ein lange nachklingender verzerrter Ton hat viele Obertöne, das schnarrt.
  const dirtEnd = p.dirtLen < DIRT_ALL ? (p.dirtLen / 1000) * stretch : Infinity;
  const hold = p.hold / 100; // so lange bleibt der Schlag voll laut (Anteil der Länge), erst danach wird er leiser
  const phases = new Float32Array(n);
  let phase = 0;
  const bodyEnd = Math.min(n, Math.ceil((len + 0.02) * rate)); // danach ist der Schlag still, nur die Tonhöhe läuft weiter
  for (let i = 0; i < n; i++) {
    phases[i] = phase % 1;
    if (i >= bodyEnd) { phase += (kickPitch(p, i / rate) * pitch) / rate; continue; }
    const rough = grit ? grit * 1.6 * crackle(hiss()) : 0; // Krach kommt vor die Verzerrung, so klebt er am Ton
    for (let k = 0; k < OVER; k++) {
      const t = i / rate + k / fine;
      phase += (kickPitch(p, t) * pitch) / fine;
      const x = Math.max(0, (t / len - hold) / (1 - hold));
      const amp = x < 1 ? Math.min(1, t / 0.001) * Math.pow(1 - x, 1.3) : 0;
      let x0 = amp * Math.sin(2 * Math.PI * phase);
      if (fold) x0 = foldWave(x0, fold);
      let v = Math.tanh(drive * (x0 + amp * rough)) / driveTop;
      if (bite) v += bite * (Math.tanh(drive2 * mids(v)) / drive2Top - v);
      if (t > dirtEnd / 2) {
        let loud = Math.tanh(drive * amp) / driveTop;
        if (bite) loud += bite * (Math.tanh(drive2 * loud) / drive2Top - loud);
        v += fadeCurve(Math.min(1, t / (dirtEnd / 2) - 1)) * (loud * Math.sin(2 * Math.PI * phase) - v);
      }
      v = guard[1](guard[0](dull(v)));
      if (k === 0) body[i] = v;
    }
  }

  // Klick: ganz kurzes Rauschen. Unter CLICK_BRIGHT fehlen ihm auch die Höhen, sonst zischt ein tiefer Klick trotzdem.
  if (p.click) {
    const hp = biquad('highpass', p.clickHz, 0.7, rate);
    const lp = p.clickHz < CLICK_BRIGHT ? biquad('lowpass', Math.min(rate * 0.42, p.clickHz * 3 * Math.pow(2.4, (p.clickHz / CLICK_BRIGHT) ** 2)), 0.7, rate) : (v) => v;
    const fall = p.clickLen / 1000;
    const loud = 0.9 * Math.max(1, CLICK_BRIGHT / p.clickHz); // tiefes Rauschen ist schmaler und sonst leiser
    const end = Math.min(n, Math.round(Math.max(0.02, fall * 6) * rate));
    for (let i = 0; i < end; i++) click[i] = (p.click / 100) * loud * lp(hp(noise())) * Math.exp(-i / (fall * rate));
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
