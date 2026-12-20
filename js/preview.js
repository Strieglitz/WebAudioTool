// Kleine Vorschau-Kurve eines Bausteins (Bibliothek, Kombi-Editor).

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
