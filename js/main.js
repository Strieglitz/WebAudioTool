import * as song from './data.js';
import { Timeline } from './timeline.js';

const ROW_H = 76;

// Spurköpfe links
const heads = document.getElementById('track-heads');
heads.innerHTML = '<div class="head-spacer"></div>' + song.tracks
  .map((t) => `<div class="track-head" style="height:${ROW_H}px"><span>${t.symbol}</span>${t.name}</div>`)
  .join('');

const tooltip = document.getElementById('tooltip');
const viewInfo = document.getElementById('view-info');

const fmt = (n) => (Math.round(n * 10) / 10).toLocaleString('de-DE');
const taktWort = (n) => (n === 1 ? 'Takt' : 'Takte');

const timeline = new Timeline({
  canvas: document.getElementById('timeline'),
  minimap: document.getElementById('minimap'),
  song,
  rowHeight: ROW_H,
  onViewChange: ({ fromBar, toBar, whole }) => {
    viewInfo.textContent = whole
      ? `Ganzer Song · ${song.songBars} Takte`
      : `Takt ${fmt(fromBar + 1)} bis ${fmt(toBar + 1)} · ${fmt(toBar - fromBar)} Takte sichtbar`;
  },
  onHover: (info) => {
    if (!info) { tooltip.hidden = true; return; }
    const { baustein: b, uses, clip, clientX, clientY } = info;
    const startBar = clip.start / song.BEATS_PER_BAR + 1;
    tooltip.innerHTML = `<strong style="color:${b.color}">${b.symbol} ${b.name}</strong><br>` +
      `${b.bars} ${taktWort(b.bars)} lang · kommt ${uses}× vor<br>` +
      `<span class="muted">startet bei Takt ${startBar}</span>`;
    tooltip.hidden = false;
    tooltip.style.left = clientX + 14 + 'px';
    tooltip.style.top = clientY + 14 + 'px';
  },
});

// Knöpfe und Tasten
const zoomCenter = (f) => timeline.zoomAt(f, timeline.width / 2);
document.getElementById('zoom-in').addEventListener('click', () => zoomCenter(1.6));
document.getElementById('zoom-out').addEventListener('click', () => zoomCenter(1 / 1.6));
document.getElementById('zoom-fit').addEventListener('click', () => timeline.fit());
window.addEventListener('keydown', (e) => {
  if (e.target.closest('input, textarea')) return;
  if (e.key === '+' || e.key === '=') zoomCenter(1.6);
  else if (e.key === '-') zoomCenter(1 / 1.6);
  else if (e.key === '0') timeline.fit();
  else if (e.key === 'ArrowRight') timeline.panBy(timeline.visibleBeats * 0.2);
  else if (e.key === 'ArrowLeft') timeline.panBy(-timeline.visibleBeats * 0.2);
});

// Bausteine-Liste mit Mini-Vorschau. Darüberfahren hebt alle Vorkommen hervor.
const library = document.getElementById('library');
for (const [id, b] of Object.entries(song.bausteine)) {
  const card = document.createElement('div');
  card.className = 'card';
  card.style.setProperty('--c', b.color);
  const uses = timeline.useCount[id] || 0;
  card.innerHTML = `
    <div class="card-title">${b.symbol} ${b.name}</div>
    <canvas class="card-curve" width="160" height="36"></canvas>
    <div class="card-meta">${b.bars} ${taktWort(b.bars)} · ${uses}× im Song</div>`;
  drawPreview(card.querySelector('canvas'), b);
  card.addEventListener('mouseenter', () => { timeline.hover = { baustein: id }; timeline.requestDraw(); });
  card.addEventListener('mouseleave', () => { timeline.hover = null; timeline.requestDraw(); });
  library.appendChild(card);
}

function drawPreview(canvas, b) {
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.width, h = canvas.height;
  canvas.style.width = w + 'px';
  canvas.style.height = h + 'px';
  canvas.width = w * dpr;
  canvas.height = h * dpr;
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
