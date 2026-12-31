// Mithören: andere Bausteine, die beim Anhören des offenen Bausteins mitlaufen. Liegt zwischen den Sounds und dem Editor.
// Das ist nur eine Hörhilfe: Am Baustein und am Song ändert sich nichts, und gespeichert wird es auch nicht.
// Schließen wirft alles wieder heraus. Beim Wechsel zu einem anderen Baustein bleibt die Auswahl liegen.

import { STEPS_PER_BAR, lengthText } from './data.js';
import { coloredOption } from './editor.js';
import { drawSteps } from './preview.js';
import { INSTRUMENTS } from './instruments.js';

const LANE_H = 36;
const HINT = 'Bausteine aus der Bibliothek oder der Zeitleiste hierher ziehen oder auswählen. Sie laufen beim Anhören im Takt mit.';

export class Along {
  // getGrid: wo die Kästchen im Raster des Editors liegen (siehe Editor.gridAt), null = kein Raster zu sehen.
  constructor({ root, button, song, getId, getGrid, onSilence }) {
    Object.assign(this, { root, button, song, getId, getGrid, onSilence });
    this.items = [];        // { id, muted }
    this.opened = false;
    this.dragging = false;  // eine Karte wird gerade gezogen, dann ist die Fläche immer zu sehen
    this.step = null;       // läuft gerade hier, in Steps seit dem Start der Schleife
    this.rows = [];
    root.innerHTML = `
      <div class="along-head">
        <strong title="Nur zum Hören: Der Baustein unten und der Song bleiben, wie sie sind.">Mithören</strong>
        <select class="btn small ghost along-add" title="Einen Baustein auswählen, der mitlaufen soll"></select>
        <span class="muted along-msg" role="status"></span>
        <button class="mini-btn along-close" type="button" title="Schließen. Alle Bausteine hier sind dann wieder weg." aria-label="Mithören schließen">✕</button>
      </div>
      <div class="along-rows"></div>`;
    this.select = root.querySelector('.along-add');
    this.msg = root.querySelector('.along-msg');
    this.list = root.querySelector('.along-rows');
    this.select.addEventListener('change', () => { const id = this.select.value; this.select.blur(); if (id) this.add([id]); });
    root.querySelector('.along-close').addEventListener('click', () => this.close());
    button.addEventListener('click', () => { if (this.opened) this.close(); else this.open(); });
  }

  // Die Bausteine, die zu diesem gerade zu hören sein sollen.
  audible(id) {
    if (!this.opened || id !== this.getId()) return [];
    return this._shown().filter((x) => !x.muted).map((x) => x.id);
  }

  // Der offene Baustein selbst läuft ohnehin. Liegt er hier, taucht er erst beim Bearbeiten eines anderen wieder auf.
  _shown() { return this.items.filter((x) => x.id !== this.getId() && this.song.bausteine[x.id]); }

  open() {
    this.opened = true;
    this.render();
    this.root.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  close() {
    this.opened = false;
    for (const x of this.items) this.onSilence(x.id);
    this.items = [];
    this.render();
  }

  // Was schon mitläuft, bleibt, wie es ist, auch stumm.
  add(ids) {
    this.opened = true;
    const others = ids.filter((id) => id !== this.getId());
    const fresh = others.filter((id) => !this.items.some((x) => x.id === id));
    for (const id of fresh) this.items.push({ id, muted: false });
    let note = '';
    if (!others.length) note = 'Diesen Baustein bearbeitest du gerade, er ist sowieso zu hören.';
    else if (!fresh.length) note = others.length > 1 ? 'Die laufen alle schon mit.' : `„${this.song.bausteine[others[0]].name}“ läuft schon mit.`;
    this.render(note);
  }

  _remove(item) {
    this.items = this.items.filter((x) => x !== item);
    this.onSilence(item.id);
    this.render();
  }

  // Karte wird gezogen (an = Fläche zeigen, aus = wieder verstecken, wenn sie vorher zu war).
  // count: so viele Bausteine kämen beim Loslassen dazu.
  setDragging(on, count = 1) {
    this.dragging = on;
    this.root.classList.remove('over');
    this.render(on && count > 1 ? `Hier loslassen: Alle ${count} ausgewählten Bausteine laufen mit.` : '');
  }

  dragOver(x, y) {
    const r = this.root.getBoundingClientRect();
    const over = !this.root.hidden && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
    this.root.classList.toggle('over', over);
    return over;
  }

  render(note = '') {
    const open = !!this.getId();
    this.items = this.items.filter((x) => this.song.bausteine[x.id]);
    this.root.hidden = !open || !(this.opened || this.dragging);
    this.button.setAttribute('aria-expanded', String(this.opened));
    this.button.classList.toggle('active', this.opened);
    this.rows = [];
    this.list.innerHTML = '';
    if (this.root.hidden) return;
    const shown = this._shown();
    this.msg.textContent = note || (shown.length ? '' : HINT);
    this.select.innerHTML = '';
    this.select.add(new Option('＋ Baustein…', ''));
    for (const [id, b] of Object.entries(this.song.bausteine)) {
      if (id !== this.getId() && !shown.some((x) => x.id === id)) this.select.add(coloredOption(b, id));
    }
    for (const item of shown) this._addRow(item);
    this.layout();
  }

  _addRow(item) {
    const b = this.song.bausteine[item.id];
    const el = document.createElement('div');
    el.className = 'along-row';
    el.classList.toggle('muted-row', item.muted);
    el.dataset.id = item.id;
    el.style.setProperty('--c', b.color);
    const label = document.createElement('div');
    label.className = 'along-label';
    const name = document.createElement('span');
    name.className = 'along-name';
    name.textContent = name.title = b.name;
    const mute = document.createElement('button');
    mute.type = 'button';
    mute.className = 'mini-btn along-mute';
    mute.textContent = 'Mute';
    mute.title = item.muted ? 'Wieder mithören' : 'Stummschalten';
    mute.setAttribute('aria-pressed', String(item.muted));
    mute.setAttribute('aria-label', `${b.name} stummschalten`);
    mute.addEventListener('click', () => {
      item.muted = !item.muted;
      if (item.muted) this.onSilence(item.id);
      this.render();
    });
    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'mini-btn along-del';
    del.textContent = '✕';
    del.title = 'Nicht mehr mithören';
    del.setAttribute('aria-label', `${b.name} nicht mehr mithören`);
    del.addEventListener('click', () => this._remove(item));
    const part = document.createElement('span');
    part.className = 'along-part';
    label.append(name, mute, del, part);
    const lane = document.createElement('div');
    lane.className = 'along-lane';
    const canvas = document.createElement('canvas');
    const head = document.createElement('div');
    head.className = 'along-line';
    lane.append(canvas, head);
    el.append(label, lane);
    this.list.appendChild(el);
    const used = new Set(b.hits.map((h) => h.id));
    this.rows.push({ b, lane, canvas, head, part, insts: INSTRUMENTS.filter((i) => used.has(i.id)), drawn: '' });
  }

  // Die Bilder genau über die Kästchen im Raster legen. Auch nach seitlichem Scrollen und neuer Fensterbreite.
  layout() {
    if (this.root.hidden || !this.rows.length) return;
    const { steps } = this.song.bausteine[this.getId()];
    const lane = this.rows[0].lane.getBoundingClientRect();
    const grid = this.getGrid();
    this.pitch = grid ? grid.pitch : lane.width / steps;
    this.barGap = grid ? grid.barGap : 0;
    this.left = grid ? grid.left - lane.left : 0;
    for (const row of this.rows) row.canvas.style.left = this.left + 'px';
    this._paint();
  }

  // step: Steps seit dem Start der Schleife, null = steht.
  setStep(step) {
    if (step === this.step) return;
    this.step = step;
    if (!this.root.hidden) this._paint();
  }

  // Jeder Baustein läuft in seiner eigenen Länge weiter. Zu sehen ist der Teil, der in diesem Durchgang dran ist.
  _paint() {
    const steps = this.song.bausteine[this.getId()]?.steps;
    if (!steps) return;
    const round = this.step === null ? 0 : Math.floor(this.step / steps) * steps;
    const { pitch, barGap } = this;
    const width = pitch * steps + barGap * Math.floor((steps - 1) / STEPS_PER_BAR);
    for (const row of this.rows) {
      const { b, canvas, head } = row;
      head.hidden = this.step === null;
      if (!head.hidden) {
        const at = this.step - round;
        head.style.left = this.left + at * pitch + Math.floor(at / STEPS_PER_BAR) * barGap + 'px';
      }
      const from = round % b.steps;
      const key = `${from}|${width}|${barGap}|${window.devicePixelRatio}`;
      if (row.drawn === key) continue;
      row.drawn = key;
      const bar = (s) => Math.floor(s / STEPS_PER_BAR) + 1;
      const first = bar(from), last = bar(Math.min(from + steps, b.steps) - 1);
      row.part.textContent = b.steps > steps ? `Takt ${first === last ? first : `${first}–${last}`} von ${bar(b.steps - 1)}` : lengthText(b.steps);
      const dpr = window.devicePixelRatio || 1;
      canvas.style.width = width + 'px';
      canvas.style.height = LANE_H + 'px';
      canvas.width = Math.max(1, Math.round(width * dpr));
      canvas.height = Math.round(LANE_H * dpr);
      const ctx = canvas.getContext('2d');
      ctx.scale(dpr, dpr);
      // Mit Luft zwischen den Takten: Takt für Takt zeichnen, jeden ein Stück weiter rechts.
      const part = barGap ? STEPS_PER_BAR : steps;
      for (let start = 0; start < steps; start += part) {
        ctx.save();
        ctx.translate((start / part) * barGap, 0);
        ctx.beginPath();
        ctx.rect(start * pitch, 0, part * pitch, LANE_H);
        ctx.clip();
        for (let s = -from; s < steps; s += b.steps) {
          if (s < start + part && s + b.steps > start) drawSteps(ctx, this.song, b, s * pitch, 2, b.steps * pitch, LANE_H - 4, { outlines: false, rows: row.insts });
        }
        ctx.restore();
      }
    }
  }
}
