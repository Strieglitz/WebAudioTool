// „Zerschneiden“ im Sound-Labor: das Ergebnis in Stücke teilen, anhören, auf Steps verteilen und einen Baustein daraus machen.
// Gerechnet wird in slices.js. Jedes Stück wird ein eigener Sound mit eigener Farbe und eigener Zeile im Raster.

import { COLORS } from './data.js';
import { drawWave } from './preview.js';
import { LAYOUTS, MAX_SLICES, MIN_SLICE, arrange, beatCuts, cutSlices, findCuts, firstSound, wordCuts } from './slices.js';

const WAVE_H = 110, GRID_H = 72;
const colorOf = (k) => COLORS[(k * 3) % COLORS.length]; // Nachbarn sollen sich deutlich unterscheiden

const el = (tag, className = '', text = '') => {
  const e = document.createElement(tag);
  e.className = className;
  e.textContent = text;
  return e;
};
const button = (className, text, title, onClick) => {
  const b = el('button', className, text);
  b.type = 'button';
  b.title = title;
  b.addEventListener('click', onClick);
  return b;
};

export class SlicePanel {
  // getTempo(), play(buffer): ein Stück anhören, onMake({ steps, hits, pieces }): Baustein bauen, onClose().
  constructor({ root, getTempo, play, onMake, onClose }) {
    Object.assign(this, { root, getTempo, play });
    this.cuts = [];
    this.own = false;        // Schnitte selbst verschoben: dann bleiben sie auch nach einem neuen Effekt
    this.layout = 'sung';
    const head = el('div', 'kit-starts');
    this.count = el('output');
    this.less = button('btn small', '−', 'Ein Stück weniger', () => this._words(this.cuts.length - 1));
    this.more = button('btn small', '+', 'Ein Stück mehr', () => this._words(this.cuts.length + 1));
    this.less.setAttribute('aria-label', 'Ein Stück weniger');
    this.more.setAttribute('aria-label', 'Ein Stück mehr');
    head.append(el('strong', '', 'Zerschneiden'), this.less, this.count, this.more,
      button('btn small ghost slice-words', 'Nach Wörtern', 'Schneidet in den Pausen zwischen Wörtern und Silben', () => this._words()),
      button('btn small ghost slice-beats', 'Nach Beats', 'Schneidet auf jedem Beat', () => this._set(beatCuts(this.seconds, this.first, 60 / this.getTempo()))),
      button('btn small ghost lab-lane-close', '✕', 'Zerschneiden zuklappen', onClose));
    this.view = el('div', 'slice-view');
    this.canvas = this.view.appendChild(el('canvas'));
    this.canvas.addEventListener('click', (e) => this._listen(e));
    this.canvas.addEventListener('dblclick', (e) => this._add(this._secondsAt(e)));
    this.lines = this.view.appendChild(el('div'));

    const rows = el('div', 'kit-starts slice-layouts');
    rows.append(el('span', 'muted', 'Auf Steps'));
    this.layouts = LAYOUTS.map((l) => {
      const b = button('btn small', l.name, l.tip, () => { this.layout = l.id; this._arrange(); });
      b.dataset.layout = l.id;
      rows.append(b);
      return b;
    });
    this.grid = el('canvas', 'slice-grid');
    this.loop = button('btn slice-loop', '', 'Läuft im Tempo durch, mit Kick dazu', () => {});
    this.make = button('btn kit-store slice-make', '', 'Jedes Stück wird ein eigener Sound mit eigener Zeile. Im Baustein verschiebst du dann jeden Schlag', async () => {
      if (this.busy) return;
      this.busy = true;
      await onMake({ steps: this.plan.steps, hits: this.plan.hits, pieces: this.pieces.map((p, k) => ({ sides: p.sides, color: colorOf(k) })), rate: this.rate });
      this.busy = false;
    });
    const foot = el('div', 'kit-listen');
    foot.append(this.loop, this.make);
    root.replaceChildren(head, this.view, el('p', 'kit-tip', 'Klick auf ein Stück: anhören. Linie ziehen: Schnitt verschieben. Doppelklick: neuer Schnitt, auf einer Linie: Schnitt weg.'), rows, this.grid, foot);
  }

  // Neuer Klang, zum Beispiel nach einem Effekt.
  load(buffer) {
    const { rate } = this;
    this.rate = buffer.sampleRate;
    this.sides = Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c));
    this.seconds = buffer.duration;
    this.first = firstSound(this.sides[0], this.rate);
    this.found = findCuts(this.sides[0], this.rate);
    const kept = this.cuts.filter((at) => at < this.seconds - MIN_SLICE);
    if (rate && this.own && kept.length) this._set(kept, true); else this._words();
  }

  _words(count) {
    if (count < 1 || count > MAX_SLICES) return;
    const cuts = wordCuts(this.found, this.seconds, this.first, count);
    // Ohne Pausen gibt es zu wenige Stellen. Dann wird das längste Stück halbiert.
    while (count && cuts.length < count) {
      const ends = [...cuts.slice(1), this.seconds], long = cuts.reduce((best, at, k) => (ends[k] - at > ends[best] - cuts[best] ? k : best), 0);
      if (ends[long] - cuts[long] < 2 * MIN_SLICE) break;
      cuts.splice(long + 1, 0, (cuts[long] + ends[long]) / 2);
    }
    this._set(cuts);
  }

  _set(cuts, own = false) {
    this.own = own;
    this.cuts = cuts;
    this.pieces = cutSlices(this.sides, this.rate, cuts);
    this.buffers = this.pieces.map(({ sides }) => {
      const b = new AudioBuffer({ numberOfChannels: sides.length, length: sides[0].length, sampleRate: this.rate });
      sides.forEach((d, c) => b.copyToChannel(d, c));
      return b;
    });
    this.count.textContent = `${cuts.length} ${cuts.length === 1 ? 'Stück' : 'Stücke'}`;
    this.less.disabled = cuts.length <= 1;
    this.more.disabled = cuts.length >= MAX_SLICES;
    this._draw();
    this._arrange();
  }

  _add(at) {
    if (this.cuts.length >= MAX_SLICES || at > this.seconds - MIN_SLICE || this.cuts.some((c) => Math.abs(c - at) < MIN_SLICE)) return;
    this._set([...this.cuts, at].sort((x, y) => x - y), true);
  }

  _secondsAt(e) { const r = this.view.getBoundingClientRect(); return ((e.clientX - r.left) / r.width) * this.seconds; }

  _listen(e) {
    const at = this._secondsAt(e), k = this.cuts.findLastIndex((c) => c <= at);
    if (k >= 0) this.play(this.buffers[k]);
  }

  // ---------- Bild ----------

  draw() { if (this.sides) { this._draw(); this._drawGrid(); } }

  _draw() {
    const w = this.view.clientWidth, x = (sec) => (sec / this.seconds) * w;
    drawWave(this.canvas, this.sides[0], '#4a5268', { w, h: WAVE_H, peak: 1 });
    const ctx = this.canvas.getContext('2d');
    ctx.globalCompositeOperation = 'source-atop'; // nur die Welle selbst bekommt die Farbe vom Stück
    this.pieces.forEach(({ at, seconds }, k) => { ctx.fillStyle = colorOf(k); ctx.fillRect(x(at), 0, x(seconds), WAVE_H); });
    ctx.globalCompositeOperation = 'source-over';
    this.lines.replaceChildren(...this.cuts.map((at, k) => this._line(at, k, x)));
  }

  _line(at, k, x) {
    const line = el('div', 'slice-line', String(k + 1));
    line.style.left = `${(at / this.seconds) * 100}%`;
    line.style.setProperty('--kc', colorOf(k));
    line.tabIndex = 0;
    line.setAttribute('role', 'slider');
    line.setAttribute('aria-label', `Schnitt ${k + 1}`);
    line.setAttribute('aria-valuemin', '0');
    line.setAttribute('aria-valuemax', String(Math.round(this.seconds * 1000)));
    line.setAttribute('aria-valuenow', String(Math.round(at * 1000)));
    line.title = 'Ziehen oder Pfeiltasten: verschieben. Doppelklick oder Entf: Schnitt weg';
    const inside = (to) => Math.max(k ? this.cuts[k - 1] + MIN_SLICE : 0, Math.min((this.cuts[k + 1] ?? this.seconds) - MIN_SLICE, to));
    const move = (to) => { this._set(this.cuts.map((c, i) => (i === k ? to : c)), true); };
    const remove = () => { if (this.cuts.length > 1) this._set(this.cuts.filter((_, i) => i !== k), true); };
    let grab = null;
    line.addEventListener('pointerdown', (e) => { if (e.button) return; e.preventDefault(); line.focus(); line.setPointerCapture(e.pointerId); grab = { x: e.clientX, to: at }; });
    line.addEventListener('pointermove', (e) => {
      if (!grab) return;
      grab.to = inside(at + ((e.clientX - grab.x) / x(this.seconds)) * this.seconds);
      line.style.left = `${(grab.to / this.seconds) * 100}%`;
    });
    const drop = () => { const to = grab?.to; grab = null; if (to !== undefined && to !== at) move(to); };
    line.addEventListener('pointerup', drop);
    line.addEventListener('pointercancel', drop);
    line.addEventListener('dblclick', remove);
    line.key = { move: (by) => move(inside(at + by)), remove };
    return line;
  }

  // Tasten auf einer Linie, vom Labor gerufen. true: war dafür.
  key(e) {
    const k = [...this.lines.children].indexOf(e.target), dir = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (k < 0) return false;
    if (dir) e.target.key.move(dir * (e.shiftKey ? 0.05 : 0.005));
    else if (e.key === 'Delete' || e.key === 'Backspace') e.target.key.remove();
    else return false;
    e.preventDefault();
    this.lines.children[Math.min(k, this.cuts.length - 1)].focus();
    return true;
  }

  // ---------- Auf Steps ----------

  _arrange() {
    this.plan = arrange(this.layout, this.pieces, 60 / this.getTempo() / 4);
    for (const b of this.layouts) { b.classList.toggle('active', b.dataset.layout === this.layout); b.setAttribute('aria-pressed', String(b.dataset.layout === this.layout)); }
    this.make.textContent = `Baustein aus ${this.pieces.length} ${this.pieces.length === 1 ? 'Stück' : 'Stücken'} machen`;
    this._drawGrid();
  }

  _drawGrid() {
    const { steps, hits } = this.plan, w = this.root.clientWidth - 26, dpr = window.devicePixelRatio || 1, { grid } = this;
    grid.style.width = `${w}px`;
    grid.style.height = `${GRID_H}px`;
    grid.width = w * dpr;
    grid.height = GRID_H * dpr;
    const ctx = grid.getContext('2d'), sw = w / steps, rh = GRID_H / this.pieces.length, step = 60 / this.getTempo() / 4;
    ctx.scale(dpr, dpr);
    for (let s = 0; s < steps; s += 4) { ctx.fillStyle = s % 16 ? 'rgba(255, 255, 255, 0.13)' : 'rgba(255, 255, 255, 0.4)'; ctx.fillRect(s * sw, 0, 1, GRID_H); }
    for (const { slice, s, len } of hits) {
      ctx.fillStyle = colorOf(slice);
      ctx.fillRect(s * sw + 1, slice * rh + 0.5, Math.max(2, Math.min(steps - s, len ?? this.pieces[slice].seconds / step) * sw - 1), Math.max(1, rh - 1));
    }
  }

  // Ein Step vom Pattern, für die Schleife im Labor. playPiece(Klang, len in Steps oder undefined)
  step(step, playPiece) {
    if (!this.plan) return;
    for (const h of this.plan.hits) if (h.s === step % this.plan.steps) playPiece(this.buffers[h.slice], h.len);
  }
}
