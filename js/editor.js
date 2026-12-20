// Baustein bearbeiten: Name, Farbe, Symbol, Länge und das Drum-Raster.
// Alles wirkt sofort auf jede Stelle im Song, an der der Baustein vorkommt.

import { INSTRUMENTS } from './instruments.js';
import { COLORS, SYMBOLS, STEPS_PER_BAR, STEPS_PER_BEAT, normalize, setLength, newBaustein } from './data.js';

export class Editor {
  constructor({ root, song, sound, player, onChange, onOpen, onClose, useCount }) {
    Object.assign(this, { root, song, sound, player, onChange, onOpen, onClose, useCount });
    this.id = null;
    this.cells = [];
    this.lastStep = -1;
    this._build();
  }

  get baustein() { return this.song.bausteine[this.id]; }

  open(id) {
    this.id = id;
    this.root.hidden = false;
    this.render();
  }

  close() {
    if (this.player.mode === 'baustein') this.player.stop();
    this.id = null;
    this.root.hidden = true;
    this.onClose();
  }

  _build() {
    const r = this.root;
    r.innerHTML = `
      <div class="ed-head">
        <span class="ed-badge"></span>
        <input class="ed-name" maxlength="40" aria-label="Name" title="Name des Bausteins">
        <label class="ed-len">Länge
          <select>
            <option value="16">1 Takt</option>
            <option value="32">2 Takte</option>
            <option value="64">4 Takte</option>
          </select>
        </label>
        <button class="ed-play btn" type="button">▶ Anhören</button>
        <span class="ed-spacer"></span>
        <button class="ed-dup btn ghost" type="button" title="Eigenständige Kopie anlegen, die man getrennt ändern kann">Kopie anlegen</button>
        <button class="ed-del btn ghost" type="button">Löschen</button>
        <button class="ed-close btn ghost" type="button" title="Schließen (Esc)">✕</button>
      </div>
      <div class="ed-looks">
        <div class="ed-colors"></div>
        <div class="ed-symbols"></div>
      </div>
      <div class="ed-grid-wrap"><div class="ed-grid"></div></div>
      <p class="ed-info"></p>`;

    this.badge = r.querySelector('.ed-badge');
    this.nameInput = r.querySelector('.ed-name');
    this.lenSelect = r.querySelector('.ed-len select');
    this.playBtn = r.querySelector('.ed-play');
    this.delBtn = r.querySelector('.ed-del');
    this.grid = r.querySelector('.ed-grid');
    this.info = r.querySelector('.ed-info');

    this.nameInput.addEventListener('input', () => {
      this.baustein.name = this.nameInput.value.trim() || 'Ohne Namen';
      this._changed(false);
    });
    this.nameInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') this.nameInput.blur(); });
    this.lenSelect.addEventListener('change', () => {
      setLength(this.baustein, Number(this.lenSelect.value));
      this._changed(true);
    });
    this.playBtn.addEventListener('click', () => {
      if (this.player.mode === 'baustein' && this.player.bausteinId === this.id) this.player.stop();
      else this.player.playBaustein(this.id);
      this.updatePlayButton();
    });
    r.querySelector('.ed-dup').addEventListener('click', () => {
      const id = newBaustein(this.song, this.baustein);
      this.onChange();
      this.onOpen(id);
    });
    this.delBtn.addEventListener('click', () => this._delete());
    r.querySelector('.ed-close').addEventListener('click', () => this.close());

    // Farben
    const colors = r.querySelector('.ed-colors');
    for (const c of COLORS) {
      const sw = document.createElement('button');
      sw.type = 'button';
      sw.className = 'swatch';
      sw.style.background = c;
      sw.title = 'Farbe';
      sw.dataset.color = c;
      sw.addEventListener('click', () => { this.baustein.color = c; this._changed(false); });
      colors.appendChild(sw);
    }
    const picker = document.createElement('input');
    picker.type = 'color';
    picker.className = 'swatch-picker';
    picker.title = 'Eigene Farbe';
    picker.addEventListener('input', () => { this.baustein.color = picker.value; this._changed(false); });
    colors.appendChild(picker);
    this.picker = picker;

    // Symbole
    const symbols = r.querySelector('.ed-symbols');
    for (const s of SYMBOLS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'sym';
      btn.textContent = s;
      btn.addEventListener('click', () => { this.baustein.symbol = s; this._changed(false); });
      symbols.appendChild(btn);
    }
    const own = document.createElement('input');
    own.className = 'sym-own';
    own.maxLength = 4;
    own.placeholder = 'eigenes';
    own.title = 'Eigenes Symbol, z. B. ein Emoji oder Buchstabe';
    own.addEventListener('input', () => {
      const v = own.value.trim();
      if (v) { this.baustein.symbol = v; this._changed(false); }
    });
    symbols.appendChild(own);
    this.symOwn = own;

    // Malen im Raster: Klicken schaltet um, Ziehen malt weiter mit demselben Wert.
    this.paint = null;
    window.addEventListener('pointerup', () => { this.paint = null; });
  }

  render() {
    const b = this.baustein;
    if (!b) { this.close(); return; }
    this.root.style.setProperty('--c', b.color);
    this.nameInput.value = b.name;
    this.lenSelect.value = String(b.steps);
    this.picker.value = b.color;
    this.symOwn.value = SYMBOLS.includes(b.symbol) ? '' : b.symbol;
    for (const sw of this.root.querySelectorAll('.swatch')) sw.classList.toggle('on', sw.dataset.color === b.color);
    for (const s of this.root.querySelectorAll('.sym')) s.classList.toggle('on', s.textContent === b.symbol);
    this._renderHeader();
    this._renderGrid();
    this.updatePlayButton();
  }

  _renderHeader() {
    const b = this.baustein;
    this.badge.textContent = b.symbol;
    this.root.style.setProperty('--c', b.color);
    const uses = this.useCount()[this.id] || 0;
    this.info.textContent = uses
      ? `Kommt ${uses}× im Song vor. Jede Änderung hier wirkt an allen ${uses} Stellen.`
      : 'Noch nicht im Song. Zieh den Baustein unten aus der Bibliothek in die Zeitleiste.';
    this.delBtn.textContent = this.confirmDelete ? (uses ? `Wirklich? (${uses}× im Song)` : 'Wirklich löschen?') : 'Löschen';
    this.delBtn.classList.toggle('danger', !!this.confirmDelete);
  }

  _renderGrid() {
    const b = this.baustein;
    const g = this.grid;
    g.innerHTML = '';
    g.style.setProperty('--steps', b.steps);
    g.style.setProperty('--cell', b.steps === 16 ? '30px' : b.steps === 32 ? '20px' : '13px');
    this.cells = [];
    this.lastStep = -1;

    // Kopfzeile mit Takt- und Schlagnummern
    const head = document.createElement('div');
    head.className = 'ed-row ed-numbers';
    head.appendChild(document.createElement('span'));
    for (let s = 0; s < b.steps; s++) {
      const n = document.createElement('span');
      n.className = 'ed-num';
      if (s % STEPS_PER_BEAT === 0) {
        const bar = Math.floor(s / STEPS_PER_BAR) + 1;
        const beat = (s % STEPS_PER_BAR) / STEPS_PER_BEAT + 1;
        n.textContent = beat === 1 ? String(bar) : '·';
        if (beat === 1) n.classList.add('bar');
      }
      head.appendChild(n);
    }
    g.appendChild(head);

    for (const inst of INSTRUMENTS) {
      const row = document.createElement('div');
      row.className = 'ed-row';
      const label = document.createElement('button');
      label.type = 'button';
      label.className = 'ed-label';
      label.textContent = inst.name;
      label.title = 'Klicken zum Anhören';
      label.addEventListener('click', () => this.sound.play(inst.id));
      row.appendChild(label);
      const rowCells = [];
      for (let s = 0; s < b.steps; s++) {
        const cell = document.createElement('button');
        cell.type = 'button';
        cell.className = 'cell';
        if (Math.floor(s / STEPS_PER_BEAT) % 2) cell.classList.add('alt');
        if (s % STEPS_PER_BAR === 0 && s > 0) cell.classList.add('bar-start');
        cell.classList.toggle('on', !!b.pattern[inst.id][s]);
        cell.addEventListener('pointerdown', (e) => {
          e.preventDefault();
          cell.releasePointerCapture?.(e.pointerId);
          const v = b.pattern[inst.id][s] ? 0 : 1;
          this.paint = v;
          this._set(inst, s, v, cell, true);
        });
        cell.addEventListener('pointerenter', () => {
          if (this.paint !== null) this._set(inst, s, this.paint, cell, false);
        });
        row.appendChild(cell);
        rowCells.push(cell);
      }
      this.cells.push(rowCells);
      g.appendChild(row);
    }
  }

  _set(inst, s, v, cell, audible) {
    const b = this.baustein;
    if (b.pattern[inst.id][s] === v) return;
    b.pattern[inst.id][s] = v;
    cell.classList.toggle('on', !!v);
    if (v && audible && !this.player.playing) this.sound.play(inst.id);
    normalize(b);
    this.onChange();
  }

  _changed(regrid) {
    normalize(this.baustein);
    if (regrid) this.render();
    else {
      this._renderHeader();
      this.picker.value = this.baustein.color;
      for (const sw of this.root.querySelectorAll('.swatch')) sw.classList.toggle('on', sw.dataset.color === this.baustein.color);
      for (const s of this.root.querySelectorAll('.sym')) s.classList.toggle('on', s.textContent === this.baustein.symbol);
    }
    this.onChange();
  }

  _delete() {
    if (!this.confirmDelete) {
      this.confirmDelete = true;
      this._renderHeader();
      clearTimeout(this._delTimer);
      this._delTimer = setTimeout(() => { this.confirmDelete = false; if (this.id) this._renderHeader(); }, 3000);
      return;
    }
    this.confirmDelete = false;
    const id = this.id;
    this.close();
    delete this.song.bausteine[id];
    this.song.clips = this.song.clips.filter((c) => c.baustein !== id);
    this.onChange();
  }

  updatePlayButton() {
    const on = this.player.mode === 'baustein' && this.player.bausteinId === this.id;
    this.playBtn.textContent = on ? '■ Stopp' : '▶ Anhören';
    this.playBtn.classList.toggle('active', on);
  }

  // Laufende Spalte hervorheben (-1 = keine).
  setPlayStep(step) {
    if (step === this.lastStep) return;
    for (const row of this.cells) {
      if (this.lastStep >= 0 && row[this.lastStep]) row[this.lastStep].classList.remove('now');
      if (step >= 0 && row[step]) row[step].classList.add('now');
    }
    this.lastStep = step;
  }
}
