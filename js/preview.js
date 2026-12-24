// Vorschau eines Bausteins: Lautstärke-Kurve oder Mini-Raster (Bibliothek, Kombi-Editor, Zeitleiste).

import { INSTRUMENTS } from './instruments.js';
import { STEPS_PER_BEAT, isSolo } from './data.js';
import { placeSteps, speedOf } from './placement.js';

export function drawCurve(canvas, b, w, h, vol = 1) {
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
    ctx.lineTo(i + 0.5, h - Math.min(1, v * vol) * (h - 2));
  }
  ctx.lineTo(w, h);
  ctx.closePath();
  ctx.fillStyle = b.color;
  ctx.fill();
}

// Mini-Raster: was im Baustein steckt. Oben die Drum-Schläge (eine Zeile pro Sound),
// unten die Töne (ein Balken pro Ton, höher = weiter oben). Gibt es nur eins von beiden, nimmt es die ganze Höhe.
// Enthaltene Bausteine werden in ihrer eigenen Farbe gezeigt und bekommen einen dünnen Rahmen.
// rows: die Sounds, die eine Zeile bekommen.
export function drawSteps(ctx, song, b, x, y, w, h, { empty = true, outlines = true, rows = INSTRUMENTS } = {}) {
  const n = rows.length || 1;
  const sw = w / b.steps;
  const cw = Math.max(1, sw >= 4 ? sw - 1 : sw);
  const hasDrums = b.hits.length > 0;
  const all = b.resolvedNotes || [];
  const hasNotes = all.length > 0;
  const drumH = hasNotes ? (hasDrums ? h * 0.55 : 0) : h;
  const noteY = y + drumH + (hasDrums && hasNotes ? 2 : 0);
  const noteH = y + h - noteY;
  const rh = drumH / n;
  const ch = Math.max(1, rh >= 4 ? rh - 1 : rh);

  if (empty && sw >= 3) {
    ctx.fillStyle = 'rgba(255,255,255,0.07)';
    if (drumH && rh >= 3) {
      for (let r = 0; r < n; r++) for (let s = 0; s < b.steps; s++) ctx.fillRect(x + s * sw, y + r * rh, cw, ch);
    }
    if (hasNotes) {
      ctx.fillStyle = 'rgba(255,255,255,0.05)';
      for (let s = 0; s < b.steps; s += STEPS_PER_BEAT) ctx.fillRect(x + s * sw, noteY, Math.max(1, sw * STEPS_PER_BEAT - 1), noteH);
    }
  }
  const rowOf = Object.fromEntries(rows.map((inst, r) => [inst.id, r]));
  const paint = (src, off, color, speed = 1) => {
    if (!drumH) return;
    ctx.fillStyle = color;
    for (const hit of src.hits) {
      const s = off + hit.s / speed;
      if (s < b.steps) ctx.fillRect(x + s * sw, y + rowOf[hit.id] * rh, Math.max(1, cw * Math.min(1, hit.w / speed)), ch);
    }
  };
  // Der Tonbereich passt sich an die Töne an, damit man die Linie auch klein gut sieht.
  let lo = Infinity, hi = -Infinity;
  for (const nt of all) { lo = Math.min(lo, nt.p); hi = Math.max(hi, nt.p); }
  if (hasNotes) { const mid = (lo + hi) / 2, half = Math.max(6, (hi - lo) / 2 + 1); lo = mid - half; hi = mid + half; }
  const nh = Math.max(2, Math.min(noteH / 6, noteH / (hi - lo + 1) * 1.6));
  const paintNotes = (src, off, color, speed = 1) => {
    ctx.fillStyle = color;
    for (const nt of src.resolvedNotes || []) {
      const s = off + nt.s / speed;
      if (s >= b.steps) continue;
      const len = Math.min(nt.len / speed, b.steps - s);
      const ny = noteY + ((hi - nt.p) / (hi - lo)) * (noteH - nh);
      ctx.fillRect(x + s * sw, ny, Math.max(1, len * sw - (sw >= 4 ? 1 : 0)), nh);
    }
  };
  // Erst alles in der Farbe des Bausteins, dann die enthaltenen Bausteine in ihrer Farbe darüber.
  paint(b, 0, b.color);
  paintNotes(b, 0, b.color);
  for (const c of b.children) {
    const cb = song.bausteine[c.baustein];
    const off = c.start * STEPS_PER_BEAT;
    if (!cb || off >= b.steps) continue;
    const len = placeSteps(song, c);
    paint(cb, off, cb.color, speedOf(c));
    paintNotes(cb, off, cb.color, speedOf(c));
    if (outlines && sw * len > 8) {
      const rx = x + off * sw;
      const rw = Math.min(len, b.steps - off) * sw;
      ctx.strokeStyle = cb.color;
      ctx.globalAlpha *= 0.6;
      ctx.lineWidth = 1;
      ctx.strokeRect(Math.round(rx) + 0.5, Math.round(y) - 0.5, Math.max(1, Math.round(rw) - 1), Math.round(h) + 1);
      ctx.globalAlpha /= 0.6;
    }
  }
}

// Vorschau auf ein eigenes kleines Canvas, je nach Ansicht als Kurve oder als Mini-Raster.
// vol: Lautstärke der Stelle, macht die Kurve höher oder flacher.
export function drawPreview(canvas, song, b, w, h, view, vol = 1) {
  if (view !== 'steps' || isSolo(b)) { // ein einzelner Sound wäre im Raster nur ein Punkt
    drawCurve(canvas, b, w, h, vol);
    return;
  }
  const dpr = window.devicePixelRatio || 1;
  canvas.style.width = w + 'px';
  canvas.style.height = h + 'px';
  canvas.width = Math.max(1, Math.round(w * dpr));
  canvas.height = Math.max(1, Math.round(h * dpr));
  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);
  drawSteps(ctx, song, b, 0, 0, w, h, { outlines: false });
}

// Echte Wellenform eines Sounds: pro Pixel der lauteste Ausschlag nach oben und unten.
// length und peak: gemeinsamer Maßstab, um zwei Sounds zu vergleichen. keep: über das schon Gezeichnete legen.
export function drawWave(canvas, d, color, { w = 160, h = 30, length = d.length, peak = 0, keep = false } = {}) {
  const dpr = window.devicePixelRatio || 1;
  const ctx = canvas.getContext('2d');
  if (!keep) {
    canvas.style.width = w + 'px';
    canvas.style.height = h + 'px';
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    ctx.scale(dpr, dpr);
  }
  const per = Math.max(1, length / w);
  if (!peak) for (let i = 0; i < d.length; i += 16) peak = Math.max(peak, Math.abs(d[i]));
  const scale = peak > 0 ? (h / 2 - 1) / peak : 0;
  ctx.fillStyle = color;
  for (let x = 0; x < w; x++) {
    let lo = 0, hi = 0;
    const a = Math.floor(x * per), e = Math.min(d.length, Math.ceil(a + per));
    if (a >= d.length) break;
    for (let i = a; i < e; i++) { const v = d[i]; if (v < lo) lo = v; else if (v > hi) hi = v; }
    const y0 = h / 2 - hi * scale, y1 = h / 2 - lo * scale;
    ctx.fillRect(x, y0, 1, Math.max(1, y1 - y0));
  }
}
