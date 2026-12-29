// Zuschneiden und Faden direkt auf der Welle: zwei Griffe für Anfang und Ende, zwei Punkte für Fade-in und Fade-out.
// Bei Aufnahmen und im Sound-Labor. Ein Zuschnitt ist { from, to, fadeIn, fadeOut } in ms, was fehlt, ist nicht verändert (siehe fx.js).

import { fadeCurve } from './dsp.js';
import { fxCut, fxFades } from './fx.js';

export const PAD = 24;     // px links und rechts neben der Kurve, damit man die Griffe auch ganz am Rand gut trifft
const DOT_GAP = 16;        // px
const GAP = 30;            // ms, so weit bleiben die Griffe auseinander

// view: Kasten mit der Welle. get(): Zuschnitt. seconds(): Länge des Klangs. span(): so viele Sekunden zeigt das Bild.
// set(Änderung): beim Ziehen. commit(): losgelassen. reset(key): Doppelklick.
export function cutGrips({ view, get, seconds, span, set, commit, reset }) {
  // dir: −1, wenn der Wert beim Ziehen nach links wächst.
  const make = (cls, label, key, change, dir = 1) => {
    const el = document.createElement('div');
    el.className = cls;
    el.tabIndex = 0;
    el.setAttribute('role', 'slider');
    el.setAttribute('aria-label', label);
    el.setAttribute('aria-valuemin', '0');
    el.title = `${label}: ziehen. Doppelklick: zurücksetzen`;
    const tag = cls.includes('rec-fade') && el.appendChild(document.createElement('span'));
    let grab = null;
    const grip = {
      el, dir, ms: 0,
      move: (ms) => set(change(ms, seconds() * 1000)),
      place: (x, ms) => {
        grip.ms = ms;
        el.style.left = PAD + x + 'px';
        el.setAttribute('aria-valuemax', String(Math.round(seconds() * 1000)));
        el.setAttribute('aria-valuenow', String(Math.round(ms)));
        el.setAttribute('aria-valuetext', `${Math.round(ms)} ms`);
        if (tag) tag.textContent = ms ? `${label} ${Math.round(ms)} ms` : label;
      },
    };
    el.addEventListener('pointerdown', (e) => {
      if (e.button) return;
      e.preventDefault();
      el.focus(); // danach geht es mit den Pfeiltasten genau weiter
      el.setPointerCapture(e.pointerId);
      grab = { x: e.clientX, ms: grip.ms, moved: false };
    });
    el.addEventListener('pointermove', (e) => {
      if (!grab || (!grab.moved && e.clientX === grab.x)) return;
      grab.moved = true;
      grip.move(grab.ms + dir * ((e.clientX - grab.x) / (view.clientWidth - 2 * PAD)) * span() * 1000);
    });
    const drop = () => { const { moved } = grab || {}; grab = null; if (moved) commit(); };
    el.addEventListener('pointerup', drop);
    el.addEventListener('pointercancel', drop);
    el.addEventListener('dblclick', () => reset(key));
    view.appendChild(el);
    return grip;
  };
  const room = () => { const { from, to } = fxCut(get(), seconds()); return (to - from) * 1000; };
  return [
    make('kit-grip start', 'Anfang', 'from', (ms, all) => ({ from: Math.max(0, Math.min(ms, (get().to ?? all) - GAP, all - GAP)) })),
    make('kit-grip end', 'Ende', 'to', (ms, all) => ({ to: ms >= all ? undefined : Math.max(ms, (get().from || 0) + GAP) })),
    // Ein Fade reicht höchstens bis zum anderen.
    make('kit-handle rec-fade', 'Fade-in', 'fadeIn', (ms) => ({ fadeIn: Math.min(ms, room() - (get().fadeOut || 0)) })),
    make('kit-handle rec-fade end', 'Fade-out', 'fadeOut', (ms) => ({ fadeOut: Math.min(ms, room() - (get().fadeIn || 0)) }), -1),
  ];
}

// Über die gezeichnete Welle: Was wegfällt, ist dunkel, außerhalb der Griffe ganz, im Fade je nach Lautstärke. Setzt auch die Griffe.
// at(Sekunde): Stelle im Bild in px. w, h: Größe der Welle.
export function drawCut(ctx, grips, cutout, seconds, at, w, h) {
  const cut = fxCut(cutout, seconds), fades = fxFades(cutout, cut.to - cut.from);
  const a = at(cut.from), b = at(cut.to), inEnd = at(cut.from + fades.in), outStart = at(cut.to - fades.out);
  ctx.fillStyle = 'rgba(14, 16, 21, 0.78)';
  for (let x = 0; x < w; x++) {
    const level = x < a || (x > b && cut.to < seconds) ? 0 : x < inEnd ? fadeCurve((x - a) / (inEnd - a)) : x > outStart && x <= b ? fadeCurve((b - x) / (b - outStart)) : 1;
    const dark = level ? ((1 - level) * h) / 2 : h;
    ctx.fillRect(x, 0, 1, dark);
    if (level) ctx.fillRect(x, h - dark, 1, dark);
  }
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1.5;
  for (const [edge, full] of [[a, inEnd], [b, outStart]]) {
    if (edge === full) continue;
    ctx.beginPath();
    for (let k = 0; k <= 40; k++) ctx.lineTo(edge + (full - edge) * (k / 40), 1 + ((1 - fadeCurve(k / 40)) * h) / 2);
    ctx.stroke();
  }
  const [start, end, fadeIn, fadeOut] = grips;
  start.place(a, cut.from * 1000);
  end.place(b, cut.to * 1000);
  // Ohne Fade liegen die Punkte ein Stück innen, damit man Griff und Punkt einzeln trifft.
  fadeIn.place(Math.max(inEnd, a + DOT_GAP), fades.in * 1000);
  fadeOut.place(Math.min(outStart, b - DOT_GAP), fades.out * 1000);
}
