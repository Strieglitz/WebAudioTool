// Vorschau eines Bausteins: Lautstärke-Kurve oder Mini-Raster (Bibliothek, Kombi-Editor, Zeitleiste).

import { INSTRUMENTS } from './instruments.js';
import { STEPS_PER_BEAT } from './data.js';

export function drawCurve(canvas, b, w, h) {
  const dpr = window.devicePixelRatio || 1;
  canvas.style.width = w + 'px';
  canvas.style.height = h + 'px';
  canvas.width = Math.max(1, Math.round(w * dpr));
  canvas.height = Math.max(1, Math.round(h * dpr));
  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);
  const pts = b.curve;
  ctx.beginPath();
  ctx.moveTo(0, h);
  for (let i = 0; i < w; i++) {
    const a = Math.floor((i / w) * pts.length);
    const e = Math.max(a + 1, Math.floor(((i + 1) / w) * pts.length));
    let v = 0;
    for (let k = a; k < e; k++) v = Math.max(v, pts[k]);
    ctx.lineTo(i + 0.5, h - v * (h - 2));
  }
  ctx.lineTo(w, h);
  ctx.closePath();
  ctx.fillStyle = b.color;
  ctx.fill();
}

// Mini-Raster: was im Baustein angeklickt ist, eine Zeile pro Sound.
// Bei einer Kombi werden die Schläge jedes Teils in der Farbe dieses Teils gezeigt,
// und jedes Teil bekommt einen dünnen Rahmen. So sieht man, welcher Baustein darin wohnt.
export function drawSteps(ctx, song, b, x, y, w, h, { empty = true, outlines = true } = {}) {
  const n = INSTRUMENTS.length;
  const rh = h / n;
  const sw = w / b.steps;
  const cw = Math.max(1, sw >= 4 ? sw - 1 : sw);
  const ch = Math.max(1, rh >= 4 ? rh - 1 : rh);
  if (empty && sw >= 3 && rh >= 3) {
    ctx.fillStyle = 'rgba(255,255,255,0.07)';
    for (let r = 0; r < n; r++) for (let s = 0; s < b.steps; s++) ctx.fillRect(x + s * sw, y + r * rh, cw, ch);
  }
  const paint = (src, off, color) => {
    ctx.fillStyle = color;
    INSTRUMENTS.forEach((inst, r) => {
      const row = src.resolved[inst.id];
      for (let s = 0; s < src.steps && off + s < b.steps; s++) {
        if (row[s]) ctx.fillRect(x + (off + s) * sw, y + r * rh, cw, ch);
      }
    });
  };
  if (b.kind !== 'kombi') { paint(b, 0, b.color); return; }
  for (const c of b.children) {
    const cb = song.bausteine[c.baustein];
    const off = c.start * STEPS_PER_BEAT;
    if (!cb || off >= b.steps) continue;
    paint(cb, off, cb.color);
    if (outlines && sw * cb.steps > 8) {
      const rx = x + off * sw;
      const rw = Math.min(cb.steps, b.steps - off) * sw;
      ctx.strokeStyle = cb.color;
      ctx.globalAlpha *= 0.6;
      ctx.lineWidth = 1;
      ctx.strokeRect(Math.round(rx) + 0.5, Math.round(y) - 0.5, Math.max(1, Math.round(rw) - 1), Math.round(h) + 1);
      ctx.globalAlpha /= 0.6;
    }
  }
}

// Vorschau auf ein eigenes kleines Canvas, je nach Ansicht als Kurve oder als Mini-Raster.
export function drawPreview(canvas, song, b, w, h, view) {
  if (view !== 'steps') { drawCurve(canvas, b, w, h); return; }
  const dpr = window.devicePixelRatio || 1;
  canvas.style.width = w + 'px';
  canvas.style.height = h + 'px';
  canvas.width = Math.max(1, Math.round(w * dpr));
  canvas.height = Math.max(1, Math.round(h * dpr));
  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);
  drawSteps(ctx, song, b, 0, 0, w, h, { outlines: false });
}
