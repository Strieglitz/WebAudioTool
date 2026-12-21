// Baustein bearbeiten: Name, Farbe, Symbol, Länge, Lautstärke und drei Bereiche, die man nach Bedarf zeigt:
//   🥁 Drums: das Drum-Raster,
//   🎹 Töne: das Ton-Raster (höher/tiefer statt Noten) mit Klangfarben wie Rumble oder Acid,
//   📦 Bausteine darin: eine kleine Zeitleiste mit anderen Bausteinen.
// Alles wirkt sofort auf jede Stelle im Song, an der der Baustein vorkommt.

import { INSTRUMENTS, SYNTHS, SYNTH_BY_ID, PITCH_MIN, PITCH_MAX, isGoodPitch } from './instruments.js';
import {
  COLORS, SYMBOLS, STEPS_PER_BAR, STEPS_PER_BEAT, BEATS_PER_BAR, LENGTHS,
  snapOf, lengthText, lengthFull, posText, distText, normalize, cleanNotes, setLength, newBaustein, deleteBaustein, contains, kombiUses, resolveAll,
  replaceBaustein, replaceCandidates,
} from './data.js';
import { drawPreview } from './preview.js';
import { listLibrary } from './samples.js';
import { badgesOf, placeBeats, placementControls, placeSteps, speedOf, volumeOf } from './placement.js';

export const SOUND_DRAG_TYPE = 'application/x-webaudiotool-sound';

const LANE_H = 58;
const GOOD_KEY = 'webaudiotool.onlyGoodPitches';

export class Editor {
  constructor({ root, song, sound, player, onChange, onOpen, onClose, useCount, onAddSample, onUseSound, onRemoveSample, onRenameSample }) {
    Object.assign(this, { root, song, sound, player, onChange, onOpen, onClose, useCount, onAddSample, onUseSound, onRemoveSample, onRenameSample });
    this.id = null;
    this.drumCells = [];
    this.noteCells = [];
    this.lastStep = -1;
    this.view = 'curve';  // wie Teile einer Kombi gezeigt werden: 'curve' oder 'steps'
    this.back = [];       // Kombis, aus denen man per Doppelklick in ein Teil gesprungen ist
    this._build();
  }

  get baustein() { return this.song.bausteine[this.id]; }

  open(id, keepBack = false) {
    if (!keepBack) this.back = [];
    this.flash = '';
    if (this.player.mode === 'baustein' && this.player.bausteinId !== id) this.player.stop();
    this.id = id;
    this.root.hidden = false;
    this.render();
  }

  // Cursor ins Namensfeld, alter Name markiert: man kann direkt lostippen.
  focusName() {
    this.nameInput.focus({ preventScroll: true });
    this.nameInput.select();
  }

  close() {
    if (this.player.mode === 'baustein') this.player.stop();
    this.id = null;
    this.back = [];
    this.root.hidden = true;
    this.onClose();
  }

  _build() {
    const r = this.root;
    r.innerHTML = `
      <div class="ed-head">
        <button class="ed-back btn ghost small" type="button" hidden></button>
        <span class="ed-badge"></span>
        <input class="ed-name" maxlength="40" aria-label="Name" title="Name des Bausteins">
        <label class="ed-len" title="1 Kästchen im Raster = 1 Step · 4 Steps = 1 Beat · 4 Beats = 1 Takt (16 Steps)">Länge
          <select></select>
        </label>
        <label class="ed-vol" title="Lautstärke dieses Bausteins, an jeder Stelle, an der er vorkommt. Nur an einer Stelle leiser oder lauter: dort anklicken und die Lautstärke der Stelle ändern. Doppelklick: zurück auf 100 %.">🔊
          <input type="range" min="0" max="150" step="1">
          <span class="ed-vol-val"></span>
        </label>
        <button class="ed-play btn" type="button">▶ Anhören</button>
        <span class="ed-spacer"></span>
        <select class="ed-replace btn ghost" title="Jedes Vorkommen dieses Bausteins (im Song und in allen anderen Bausteinen) durch einen anderen ersetzen"></select>
        <button class="ed-dup btn ghost" type="button" title="Eigenständige Kopie anlegen, die man getrennt ändern kann">Kopie anlegen</button>
        <button class="ed-del btn ghost" type="button">Löschen</button>
        <button class="ed-close btn ghost" type="button" title="Schließen (Esc)">✕</button>
      </div>
      <div class="ed-looks">
        <div class="ed-colors"></div>
        <div class="ed-symbols"></div>
      </div>
      <div class="ed-sec ed-sec-drums">
        <div class="ed-sec-head"><span class="ed-sec-title">🥁 Drums</span><button class="mini-btn ed-sec-hide" type="button" title="Bereich ausblenden (geht nur, wenn er leer ist)">✕</button></div>
        <div class="ed-grid-wrap"><div class="ed-grid ed-drums"></div></div>
      </div>
      <div class="ed-sec ed-sec-notes">
        <div class="ed-sec-head">
          <span class="ed-sec-title">🎹 Töne</span>
          <div class="ed-sounds"></div>
          <label class="ed-good" title="Zeigt nur Töne, die immer gut zusammen klingen. Ausschalten, um alle Töne zu sehen.">
            <input type="checkbox"> Nur passende Töne
          </label>
          <button class="mini-btn ed-sec-hide" type="button" title="Bereich ausblenden (geht nur, wenn er leer ist)">✕</button>
        </div>
        <div class="ed-grid-wrap"><div class="ed-grid synth ed-notes"></div></div>
      </div>
      <div class="ed-sec ed-sec-parts">
        <div class="ed-sec-head"><span class="ed-sec-title">📦 Bausteine darin</span><span class="muted ed-sec-tip">Bausteine aus der Bibliothek hier hineinziehen · Klick: Lautstärke und Tempo dieser Stelle (mit Shift mehrere) · Ziehen: verschieben (rastet auf Beats ein = 4 Steps, mit Strg/Alt auf einzelne Steps) · darf übers Ende ragen, der Rest wird abgeschnitten · Doppelklick: bearbeiten · Rechtsklick: entfernen</span><button class="mini-btn ed-sec-hide" type="button" title="Bereich ausblenden (geht nur, wenn er leer ist)">✕</button></div>
        <div class="ed-kombi">
          <div class="kb-ruler"></div>
          <div class="kb-lanes"></div>
          <div class="kb-props" hidden><span class="kb-props-name"></span></div>
        </div>
      </div>
      <div class="ed-adds"><span class="muted">Dazunehmen:</span></div>
      <p class="ed-info"></p>`;

    this.badge = r.querySelector('.ed-badge');
    this.nameInput = r.querySelector('.ed-name');
    this.lenSelect = r.querySelector('.ed-len select');
    this.playBtn = r.querySelector('.ed-play');
    this.volInput = r.querySelector('.ed-vol input');
    this.volVal = r.querySelector('.ed-vol-val');
    const setVol = (v) => {
      this.baustein.volume = v;
      this.volVal.textContent = Math.round(v * 100) + ' %';
      this.volInput.value = String(Math.round(v * 100));
      resolveAll(this.song);
      this.onChange();
    };
    this.volInput.addEventListener('input', () => setVol(Number(this.volInput.value) / 100));
    this.volInput.addEventListener('dblclick', () => setVol(1));
    this.delBtn = r.querySelector('.ed-del');
    this.drumGrid = r.querySelector('.ed-drums');
    this.noteGrid = r.querySelector('.ed-notes');
    this.info = r.querySelector('.ed-info');
    this.kombi = r.querySelector('.ed-kombi');
    // Die drei Bereiche. Gezeigt wird, was Inhalt hat, plus was man selbst dazugenommen hat.
    this.secs = {
      drums: { el: r.querySelector('.ed-sec-drums'), label: '🥁 Drums', tip: 'Drum-Schläge in diesem Baustein' },
      notes: { el: r.querySelector('.ed-sec-notes'), label: '🎹 Töne', tip: 'Bass- und Synth-Töne in diesem Baustein' },
      parts: { el: r.querySelector('.ed-sec-parts'), label: '📦 Bausteine darin', tip: 'Andere Bausteine in diesen hineinlegen' },
    };
    this.addsBox = r.querySelector('.ed-adds');
    for (const [key, sec] of Object.entries(this.secs)) {
      sec.add = document.createElement('button');
      sec.add.type = 'button';
      sec.add.className = 'btn small ghost';
      sec.add.textContent = '+ ' + sec.label;
      sec.add.title = sec.tip;
      sec.add.addEventListener('click', () => { this.show[key] = true; this.render(); });
      this.addsBox.appendChild(sec.add);
      sec.el.querySelector('.ed-sec-hide').addEventListener('click', () => { this.show[key] = false; this.render(); });
    }
    this.show = {};
    this.curSound = SYNTHS[0].id;
    this.kbRuler = r.querySelector('.kb-ruler');
    this.kbLanes = r.querySelector('.kb-lanes');
    this.backBtn = r.querySelector('.ed-back');
    this.sampleInput = document.createElement('input');
    this.sampleInput.type = 'file';
    this.sampleInput.accept = 'audio/*,.wav,.mp3,.ogg,.flac,.m4a,.aif,.aiff';
    this.sampleInput.hidden = true;
    r.appendChild(this.sampleInput);
    this.sampleInput.addEventListener('change', () => {
      const f = this.sampleInput.files[0];
      this.sampleInput.value = '';
      if (f) this.onAddSample(f);
    });
    // Klang-Datei oder Sound aus der Bibliothek auf den Editor ziehen: wird eine Drum-Zeile.
    const isFileDrag = (e) => {
      const types = [...(e.dataTransfer?.types || [])];
      return (types.includes('Files') || types.includes(SOUND_DRAG_TYPE)) && !!this.baustein;
    };
    r.addEventListener('dragover', (e) => {
      if (!isFileDrag(e)) return;
      e.preventDefault();
      r.classList.add('file-over');
    });
    r.addEventListener('dragleave', (e) => { if (!r.contains(e.relatedTarget)) r.classList.remove('file-over'); });
    r.addEventListener('drop', (e) => {
      r.classList.remove('file-over');
      if (!isFileDrag(e)) return;
      e.preventDefault();
      const sid = e.dataTransfer.getData(SOUND_DRAG_TYPE);
      this.show.drums = true;
      if (sid) { this.onUseSound(sid); return; }
      const f = e.dataTransfer.files[0];
      if (f) this.onAddSample(f);
    });
    this.goodBox = r.querySelector('.ed-good input');
    this.onlyGood = localStorage.getItem(GOOD_KEY) !== '0';
    this.goodBox.checked = this.onlyGood;
    this.goodBox.addEventListener('change', () => {
      this.onlyGood = this.goodBox.checked;
      localStorage.setItem(GOOD_KEY, this.onlyGood ? '1' : '0');
      this._renderNotes();
    });
    const sounds = r.querySelector('.ed-sounds');
    for (const syn of SYNTHS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn small ed-sound';
      btn.dataset.sound = syn.id;
      btn.textContent = `${syn.symbol} ${syn.name}`;
      btn.title = syn.tip + ' Klicken: diese Klangfarbe bearbeiten (die anderen sieht man blass dahinter).';
      btn.addEventListener('click', () => {
        this.curSound = syn.id;
        if (!this.player.playing) this._previewNote(0, 4);
        this._renderNotes();
      });
      sounds.appendChild(btn);
    }
    this.backBtn.addEventListener('click', () => {
      const stack = this.back.slice(0, -1);
      const id = this.back[this.back.length - 1];
      if (id && this.song.bausteine[id]) this._goto(id, stack);
    });
    this.childSel = new Set(); // ausgewählte Bausteine darin
    this.kbProps = r.querySelector('.kb-props');
    this.kbPropsName = r.querySelector('.kb-props-name');
    this.childProps = placementControls({
      getSong: () => this.song,
      getPlaces: () => [...this.childSel],
      onChange: () => this.onChange(),
    });
    this.kbProps.appendChild(this.childProps.el);
    this._bindKombi();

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
    this.replaceSelect = r.querySelector('.ed-replace');
    this.replaceSelect.addEventListener('change', () => this._replace(this.replaceSelect.value));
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
    window.addEventListener('pointerup', () => {
      this.paint = null;
      this.noteDrag = null;
    });
  }

  // Was hat der Baustein schon? Danach richtet sich, welche Bereiche zu sehen sind.
  _content() {
    const b = this.baustein;
    return {
      drums: Object.values(b.pattern).some((row) => row.some((v) => v)),
      notes: b.notes.length > 0,
      parts: b.children.length > 0,
    };
  }

  render() {
    const b = this.baustein;
    if (!b) { this.close(); return; }
    if (this.showFor !== this.id) {
      // Neu geöffnet: zeigen, was Inhalt hat. Ein leerer Baustein startet mit dem Drum-Raster.
      const c = this._content();
      this.show = { ...c };
      if (!c.drums && !c.notes && !c.parts) this.show.drums = true;
      this.showFor = this.id;
      this.childSel.clear();
      if (b.notes.length && !b.notes.some((n) => n.sound === this.curSound)) this.curSound = b.notes[0].sound;
    }
    const content = this._content();
    for (const [key, sec] of Object.entries(this.secs)) {
      const visible = !!(this.show[key] || content[key]);
      sec.el.hidden = !visible;
      sec.add.hidden = visible;
      sec.el.querySelector('.ed-sec-hide').hidden = content[key];
    }
    this.addsBox.hidden = Object.values(this.secs).every((sec) => sec.add.hidden);
    this.root.style.setProperty('--c', b.color);
    this.nameInput.value = b.name;
    this.lenSelect.innerHTML = '';
    for (const steps of LENGTHS) {
      this.lenSelect.add(new Option(lengthFull(steps), String(steps)));
    }
    this.lenSelect.value = String(b.steps);
    this.volInput.value = String(Math.round(b.volume * 100));
    this.volVal.textContent = Math.round(b.volume * 100) + ' %';
    const prev = this.back.length && this.song.bausteine[this.back[this.back.length - 1]];
    this.backBtn.hidden = !prev;
    if (prev) this.backBtn.textContent = `← ${prev.symbol} ${prev.name}`;
    this.picker.value = b.color;
    this.symOwn.value = SYMBOLS.includes(b.symbol) ? '' : b.symbol;
    for (const sw of this.root.querySelectorAll('.swatch')) sw.classList.toggle('on', sw.dataset.color === b.color);
    for (const s of this.root.querySelectorAll('.sym')) s.classList.toggle('on', s.textContent === b.symbol);
    this._renderHeader();
    const cell = b.steps <= 16 ? '30px' : b.steps === 32 ? '20px' : b.steps === 64 ? '13px' : '9px';
    for (const g of [this.drumGrid, this.noteGrid]) {
      g.style.setProperty('--steps', b.steps);
      g.style.setProperty('--cell', cell);
    }
    this.lastStep = -1;
    this.drumCells = [];
    this.noteCells = [];
    if (!this.secs.drums.el.hidden) this._renderDrums(); else this.drumGrid.innerHTML = '';
    if (!this.secs.notes.el.hidden) this._renderNotes(); else this.noteGrid.innerHTML = '';
    if (!this.secs.parts.el.hidden) this._renderKombi();
    this.updatePlayButton();
  }

  // Nach Änderungen von außen (z. B. etwas hineingezogen).
  refresh() {
    if (!this.baustein) return;
    const c = this._content();
    if (Object.keys(c).some((k) => c[k] && this.secs[k].el.hidden)) { this.render(); return; }
    this._renderHeader();
    if (!this.secs.parts.el.hidden && !this.moving) this._renderKombi();
  }

  _renderHeader() {
    const b = this.baustein;
    this.badge.textContent = b.symbol;
    this.root.style.setProperty('--c', b.color);
    const uses = this.useCount()[this.id] || 0;
    const inKombis = kombiUses(this.song, this.id);
    const kombiText = inKombis ? ` Steckt außerdem in ${inKombis} ${inKombis === 1 ? 'anderem Baustein' : 'anderen Bausteinen'}.` : '';
    let text = uses
      ? `Kommt ${uses}× im Song vor. Jede Änderung hier wirkt an allen ${uses} Stellen.${kombiText}`
      : `Noch nicht im Song. Zieh den Baustein aus der Bibliothek in die Zeitleiste.${kombiText}`;
    if (this.notice) text = this.notice + ' ' + text;
    if (this.flash) text = this.flash + ' ' + text;
    this.info.textContent = text;
    this._renderReplace();
    this.info.classList.toggle('warn', !!this.notice);
    const where = uses + inKombis;
    this.delBtn.textContent = this.confirmDelete ? (where ? `Wirklich? (überall ${where}× weg)` : 'Wirklich löschen?') : 'Löschen';
    this.delBtn.classList.toggle('danger', !!this.confirmDelete);
  }

  // Kopfzeile mit Takt- und Schlagnummern
  _numbers(g) {
    const b = this.baustein;
    const head = document.createElement('div');
    head.className = 'ed-row ed-numbers';
    const legend = document.createElement('span');
    legend.className = 'ed-num-legend';
    legend.textContent = 'Takt.Beat';
    legend.title = '1 Kästchen = 1 Step · 4 Steps = 1 Beat · 4 Beats = 1 Takt (16 Steps)';
    head.appendChild(legend);
    const roomy = b.steps <= 4 * STEPS_PER_BAR;
    for (let s = 0; s < b.steps; s++) {
      const n = document.createElement('span');
      n.className = 'ed-num';
      n.title = posText(s / STEPS_PER_BEAT);
      if (s % STEPS_PER_BEAT === 0) {
        const bar = Math.floor(s / STEPS_PER_BAR) + 1;
        const beat = (s % STEPS_PER_BAR) / STEPS_PER_BEAT + 1;
        n.textContent = beat === 1 ? String(bar) : roomy ? `${bar}.${beat}` : '·';
        n.classList.add(beat === 1 ? 'bar' : 'beat');
      }
      head.appendChild(n);
    }
    g.appendChild(head);
  }

  _renderDrums() {
    const b = this.baustein;
    const g = this.drumGrid;
    g.innerHTML = '';
    this.drumCells = [];
    this._numbers(g);
    for (const inst of INSTRUMENTS) {
      const row = document.createElement('div');
      row.className = 'ed-row';
      const label = document.createElement('button');
      label.type = 'button';
      label.className = 'ed-label';
      label.textContent = inst.name;
      label.title = 'Klicken zum Anhören';
      label.addEventListener('click', () => this.sound.play(inst.id));
      if (inst.sample) row.appendChild(this._sampleLabel(inst, label));
      else row.appendChild(label);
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
      this.drumCells.push(rowCells);
      g.appendChild(row);
    }
    // Eigene Sounds als Zeile dazunehmen: aus der Sound-Bibliothek oder eine neue Datei hochladen.
    const addRow = document.createElement('div');
    addRow.className = 'ed-add-sample';
    const inSong = new Set(this.song.samples.map((x) => x.id));
    const free = listLibrary().filter((x) => !inSong.has(x.id));
    const pick = document.createElement('select');
    pick.className = 'btn small ghost';
    pick.title = 'Einen Sound aus deiner Sound-Bibliothek als neue Zeile ins Raster nehmen (für alle Bausteine dieses Songs)';
    pick.add(new Option(free.length ? '＋ Sound aus der Bibliothek…' : '＋ Sound aus der Bibliothek (alle schon drin)', ''));
    for (const x of free) pick.add(new Option('◆ ' + x.name, x.id));
    pick.disabled = !free.length;
    pick.addEventListener('change', () => { if (pick.value) this.onUseSound(pick.value); });
    const add = document.createElement('button');
    add.type = 'button';
    add.className = 'btn small ghost';
    add.textContent = '⬆ Neue Datei hochladen';
    add.title = 'Eine Klang-Datei (WAV, MP3, OGG …) in die Sound-Bibliothek legen und gleich als Zeile ins Raster nehmen. Du kannst sie auch hierher ziehen.';
    add.addEventListener('click', () => this.sampleInput.click());
    this.sampleMsg = document.createElement('span');
    this.sampleMsg.className = 'muted ed-sample-msg';
    this.sampleMsg.textContent = this.sampleText || 'oder Sounds/Dateien hierher ziehen';
    addRow.append(pick, add, this.sampleMsg);
    g.appendChild(addRow);
  }

  // Zeilen-Name eines eigenen Samples: Klick = anhören, Doppelklick = umbenennen, ✕ = aus dem Song nehmen.
  _sampleLabel(inst, label) {
    const wrap = document.createElement('div');
    wrap.className = 'ed-label-wrap';
    label.classList.add('sample');
    label.textContent = '◆ ' + inst.name;
    label.title = 'Eigener Sound aus der Bibliothek · Klicken: anhören · Doppelklick: umbenennen';
    label.addEventListener('dblclick', () => {
      const input = document.createElement('input');
      input.className = 'ed-label-edit';
      input.value = inst.name;
      input.maxLength = 24;
      wrap.replaceChild(input, label);
      input.focus();
      input.select();
      let done = false;
      const finish = (save) => {
        if (done) return;
        done = true;
        const v = input.value.trim();
        if (save && v && v !== inst.name) this.onRenameSample(inst.id, v);
        else this.render();
      };
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') finish(true);
        else if (e.key === 'Escape') { e.stopPropagation(); finish(false); }
      });
      input.addEventListener('blur', () => finish(true));
    });
    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'mini-btn ed-sample-del';
    del.textContent = '✕';
    del.title = 'Aus diesem Song nehmen (bleibt in der Sound-Bibliothek)';
    let armed = false;
    del.addEventListener('click', () => {
      if (!armed) {
        armed = true;
        del.textContent = 'weg?';
        del.classList.add('danger');
        del.title = 'Nochmal klicken: Zeile und alle ihre Schläge in allen Bausteinen dieses Songs entfernen. Der Sound bleibt in der Bibliothek.';
        setTimeout(() => { armed = false; if (del.isConnected) { del.textContent = '✕'; del.classList.remove('danger'); } }, 3000);
        return;
      }
      this.onRemoveSample(inst.id);
    });
    wrap.append(label, del);
    return wrap;
  }

  // Rückmeldung nach dem Laden eines Samples (bleibt stehen, bis der Editor neu gezeichnet wird).
  sampleNote(text) {
    this.sampleText = text;
    if (this.sampleMsg) this.sampleMsg.textContent = text;
    clearTimeout(this._sampleTimer);
    this._sampleTimer = setTimeout(() => { this.sampleText = ''; }, 6000);
  }

  // ---------- Bass/Synth: Ton-Raster ----------
  // Eine Zeile pro Tonhöhe, oben hoch, unten tief. 0 ist der Grundton.
  // Klick auf ein leeres Feld setzt einen Ton, weiterziehen macht ihn länger (oder höher/tiefer).
  // Klick auf einen Ton entfernt ihn. Es klingt immer nur ein Ton gleichzeitig.

  _renderNotes() {
    const b = this.baustein;
    const g = this.noteGrid;
    g.innerHTML = '';
    this.noteCells = [];
    this._numbers(g);
    for (const btn of this.root.querySelectorAll('.ed-sound')) {
      btn.classList.toggle('on', btn.dataset.sound === this.curSound);
      btn.classList.toggle('used', b.notes.some((n) => n.sound === btn.dataset.sound));
    }
    const used = new Set(b.notes.map((n) => n.p));
    this.pitches = [];
    for (let p = PITCH_MAX; p >= PITCH_MIN; p--) if (!this.onlyGood || isGoodPitch(p) || used.has(p)) this.pitches.push(p);
    for (const p of this.pitches) {
      const row = document.createElement('div');
      row.className = 'ed-row';
      if (p % 12 === 0) row.classList.add('root');
      const label = document.createElement('button');
      label.type = 'button';
      label.className = 'ed-label';
      label.textContent = p === 0 ? '● Grundton' : p === 12 ? '+12 Grundton ↑' : p === -12 ? '−12 Grundton ↓' : (p > 0 ? '+' + p : '−' + -p);
      label.title = 'Klicken zum Anhören. Je weiter oben, desto höher.';
      label.addEventListener('click', () => this._previewNote(p, 2));
      row.appendChild(label);
      const rowCells = [];
      for (let s = 0; s < b.steps; s++) {
        const cell = document.createElement('button');
        cell.type = 'button';
        cell.className = 'cell';
        if (Math.floor(s / STEPS_PER_BEAT) % 2) cell.classList.add('alt');
        if (s % STEPS_PER_BAR === 0 && s > 0) cell.classList.add('bar-start');
        cell.addEventListener('pointerdown', (e) => {
          e.preventDefault();
          cell.releasePointerCapture?.(e.pointerId);
          this._notePress(p, s);
        });
        cell.addEventListener('pointerenter', () => this._noteDragTo(p, s));
        row.appendChild(cell);
        rowCells.push(cell);
      }
      this.noteCells.push(rowCells);
      g.appendChild(row);
    }
    this._paintNotes();
  }

  // Töne der gewählten Klangfarbe kräftig, die der anderen Klangfarben blass dahinter.
  _paintNotes() {
    const b = this.baustein;
    this.noteCells.forEach((rowCells) => {
      for (const c of rowCells) c.classList.remove('on', 'tie', 'end', 'ghost');
    });
    const mine = (n) => n.sound === this.curSound;
    for (const n of [...b.notes.filter((x) => !mine(x)), ...b.notes.filter(mine)]) {
      const r = this.pitches.indexOf(n.p);
      if (r < 0) continue;
      for (let s = n.s; s < n.s + n.len; s++) {
        const c = this.noteCells[r][s];
        if (!c) continue;
        if (!mine(n)) { if (!c.classList.contains('on')) c.classList.add('ghost'); continue; }
        c.classList.remove('ghost', 'tie', 'end');
        c.classList.add('on');
        if (s > n.s) c.classList.add('tie');
        if (s < n.s + n.len - 1) c.classList.add('end');
      }
    }
  }

  _notePress(p, s) {
    const b = this.baustein;
    const snd = this.curSound;
    const hit = b.notes.find((n) => n.sound === snd && s >= n.s && s < n.s + n.len);
    if (hit && hit.p === p) {
      b.notes.splice(b.notes.indexOf(hit), 1);
      this._notesChanged();
      return;
    }
    // Neuer Ton: was in dieser Klangfarbe an dieser Stelle schon klingt, wird hier abgeschnitten.
    b.notes = b.notes.filter((n) => n.sound !== snd || n.s !== s);
    for (const n of b.notes) if (n.sound === snd && n.s < s && n.s + n.len > s) n.len = s - n.s;
    const note = { s, p, len: 1, sound: snd };
    b.notes.push(note);
    this.noteDrag = { note };
    this._notesChanged();
    if (!this.player.playing) this._previewNote(p, 1);
  }

  _noteDragTo(p, s) {
    const d = this.noteDrag;
    if (!d) return;
    const b = this.baustein;
    const note = d.note;
    const next = b.notes.filter((n) => n !== note && n.sound === note.sound && n.s > note.s).reduce((m, n) => Math.min(m, n.s), b.steps);
    const len = Math.max(1, Math.min(s, next - 1) - note.s + 1);
    if (len === note.len && p === note.p) return;
    const newPitch = p !== note.p;
    note.len = len;
    note.p = p;
    this._notesChanged();
    if (newPitch && !this.player.playing) this._previewNote(p, 1);
  }

  _notesChanged() {
    const b = this.baustein;
    const keep = this.noteDrag && this.noteDrag.note;
    b.notes = cleanNotes(b.notes, b.steps);
    // Das Objekt des gerade gezogenen Tons beibehalten, damit das Weiterziehen klappt.
    if (keep) {
      const same = b.notes.find((n) => n.s === keep.s && n.sound === keep.sound);
      if (same) { Object.assign(keep, same); b.notes[b.notes.indexOf(same)] = keep; }
    }
    resolveAll(this.song);
    this._paintNotes();
    for (const btn of this.root.querySelectorAll('.ed-sound')) btn.classList.toggle('used', b.notes.some((n) => n.sound === btn.dataset.sound));
    this._renderHeader();
    this.onChange();
  }

  _previewNote(p, steps) {
    const sec = 60 / this.song.tempo / STEPS_PER_BEAT;
    this.sound.playNote(this.curSound, p, steps * sec);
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

  // Auswahlliste "Überall ersetzen durch…". Bausteine, die diesen enthalten, fehlen,
  // sonst würde ein Baustein sich selbst enthalten.
  _renderReplace() {
    const sel = this.replaceSelect;
    if (document.activeElement === sel) return;
    sel.innerHTML = '';
    sel.add(new Option('⇄ Überall ersetzen durch…', ''));
    for (const id of replaceCandidates(this.song, this.id)) {
      const b = this.song.bausteine[id];
      sel.add(new Option(`${b.symbol} ${b.name}`, id));
    }
    sel.value = '';
  }

  _replace(newId) {
    if (!newId) return;
    const n = replaceBaustein(this.song, this.id, newId);
    const nb = this.song.bausteine[newId];
    this.flash = n
      ? `✔ ${n} ${n === 1 ? 'Stelle nutzt' : 'Stellen nutzen'} jetzt ${nb.symbol} ${nb.name}.`
      : 'Dieser Baustein kam nirgends vor, es gab nichts zu ersetzen.';
    this.replaceSelect.blur();
    this.onChange();
    this._renderHeader();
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
    deleteBaustein(this.song, id);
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
    if (this.kbHead && this.baustein && !this.secs.parts.el.hidden) {
      this.kbHead.hidden = step < 0;
      this.kbHead.style.left = (step / this.baustein.steps) * 100 + '%';
    }
    for (const row of [...this.drumCells, ...this.noteCells]) {
      if (this.lastStep >= 0 && row[this.lastStep]) row[this.lastStep].classList.remove('now');
      if (step >= 0 && row[step]) row[step].classList.add('now');
    }
    this.lastStep = step;
  }

  // ---------- Kombi: kleine Zeitleiste aus anderen Bausteinen ----------

  _renderKombi() {
    const b = this.baustein;
    const bars = b.bars;
    const lenBeats = b.steps / STEPS_PER_BEAT;
    const lanes = Math.max(2, ...b.children.map((c) => c.lane + 2));
    this.kombi.style.setProperty('--bars', bars);
    this.kombi.style.setProperty('--beats', lenBeats);

    this.kbRuler.innerHTML = '';
    // Takte groß, Beats als Takt.Beat (solange Platz ist)
    const showBeats = bars <= 4;
    for (let beat = 0; beat < lenBeats; beat++) {
      const isBar = beat % BEATS_PER_BAR === 0;
      if (!isBar && !showBeats) continue;
      const n = document.createElement('span');
      const bar = Math.floor(beat / BEATS_PER_BAR) + 1;
      n.textContent = isBar ? (beat === 0 ? `Takt ${bar}` : String(bar)) : `${bar}.${(beat % BEATS_PER_BAR) + 1}`;
      n.className = isBar ? 'bar' : 'beat';
      n.title = posText(beat);
      n.style.left = (beat / lenBeats) * 100 + '%';
      this.kbRuler.appendChild(n);
    }

    const L = this.kbLanes;
    L.innerHTML = '';
    L.style.height = lanes * LANE_H + 'px';
    for (let i = 0; i < lanes; i++) {
      const lane = document.createElement('div');
      lane.className = 'kb-lane';
      lane.style.top = i * LANE_H + 'px';
      L.appendChild(lane);
    }
    const width = L.clientWidth;
    this.childEls = new Map();
    b.children.forEach((c) => {
      const cb = this.song.bausteine[c.baustein];
      if (!cb) return;
      const el = document.createElement('div');
      el.className = 'kb-child';
      el.style.setProperty('--c', cb.color);
      el.title = this._childTitle(c, cb);
      this._placeChild(el, c, cb, lenBeats);
      const label = document.createElement('span');
      label.className = 'kb-label';
      this._fillLabel(label, c, cb);
      const canvas = document.createElement('canvas');
      el.append(label, canvas);
      const w = Math.max(1, (placeBeats(this.song, c) / lenBeats) * width - 2);
      if (width) drawPreview(canvas, this.song, cb, w, LANE_H - 26, this.view, volumeOf(c));
      this.childEls.set(c, el);
      el.addEventListener('pointerdown', (e) => this._startMove(e, c, el));
      el.addEventListener('dblclick', () => this._goto(c.baustein, [...this.back, this.id]));
      el.addEventListener('contextmenu', (e) => { e.preventDefault(); this._removeChild(c); });
      el.addEventListener('pointerenter', () => { this.hoverChild = c; });
      el.addEventListener('pointerleave', () => { if (this.hoverChild === c) this.hoverChild = null; });
      L.appendChild(el);
    });

    this.kbGhost = document.createElement('div');
    this.kbGhost.className = 'kb-ghost';
    this.kbGhost.hidden = true;
    this.kbHead = document.createElement('div');
    this.kbHead.className = 'kb-head';
    this.kbHead.hidden = this.lastStep < 0;
    if (this.lastStep >= 0) this.kbHead.style.left = (this.lastStep / b.steps) * 100 + '%';
    L.append(this.kbGhost, this.kbHead);
    this._paintChildSel();
  }

  // Auswahl zeigen, ohne die Teile neu zu bauen (sonst würde der Doppelklick nicht mehr ankommen).
  _paintChildSel() {
    for (const c of this.childSel) if (!this.childEls.has(c)) this.childSel.delete(c);
    for (const [c, el] of this.childEls) el.classList.toggle('sel', this.childSel.has(c));
    const sel = [...this.childSel];
    this.kbProps.hidden = !sel.length;
    if (!sel.length) return;
    const cb = this.song.bausteine[sel[0].baustein];
    this.kbPropsName.textContent = sel.length === 1 ? `${cb.symbol} ${cb.name}, nur diese Stelle:` : `${sel.length} Stellen:`;
    this.childProps.update();
  }

  _selectChild(c, add) {
    const had = this.childSel.has(c);
    if (!add) this.childSel.clear();
    if (add && had) this.childSel.delete(c); else this.childSel.add(c);
    this._paintChildSel();
  }

  // Anderen Baustein öffnen und dabei merken, wie man zurückkommt.
  _goto(id, stack) {
    this.onOpen(id);
    this.back = stack;
    this.render();
  }

  _childLabel(c, cb) {
    return `${cb.symbol} ${cb.name} · ${lengthText(cb.steps / speedOf(c))} · ab ${posText(c.start)}`;
  }

  // Zeichen für veränderte Werte stehen ganz vorn, damit man sie auch bei kurzen Teilen sieht.
  _fillLabel(label, c, cb) {
    label.textContent = this._childLabel(c, cb);
    const badges = badgesOf(c);
    if (!badges.length) return;
    const tag = document.createElement('span');
    tag.className = 'kb-badge';
    // Zu schmal für alle Zeichen? Dann nur das erste, statt mitten in der Zahl abzuschneiden.
    const w = placeBeats(this.song, c) / (this.baustein.steps / STEPS_PER_BEAT) * this.kbLanes.clientWidth;
    tag.textContent = w < 100 ? badges[0] : badges.join('  ');
    label.prepend(tag);
  }

  _childTitle(c, cb) {
    const lenBeats = this.baustein.steps / STEPS_PER_BEAT;
    const end = c.start + placeBeats(this.song, c);
    const props = badgesOf(c).length ? `\nNur hier: ${badgesOf(c).join(' · ')}` : '';
    const cut = end > lenBeats
      ? `\nRagt ${distText(end - lenBeats)} über das Ende hinaus, das wird abgeschnitten.` : '';
    return `${cb.symbol} ${cb.name}\nLänge: ${lengthFull(placeSteps(this.song, c))}${props}\nStart: ${posText(c.start)}${cut}\nKlick: Lautstärke und Tempo · Ziehen: verschieben · Doppelklick: bearbeiten · Rechtsklick: entfernen`;
  }

  _placeChild(el, c, cb, lenBeats) {
    el.style.left = (c.start / lenBeats) * 100 + '%';
    // Was über das Ende des Bausteins hinausragt, wird abgeschnitten (klingt auch nicht).
    const beats = cb.steps / speedOf(c) / STEPS_PER_BEAT;
    const shown = Math.min(beats, lenBeats - c.start);
    el.style.width = `calc(${(shown / lenBeats) * 100}% - 2px)`;
    el.classList.toggle('cut', shown < beats);
    el.style.top = c.lane * LANE_H + 4 + 'px';
    el.style.height = LANE_H - 8 + 'px';
  }

  _bindKombi() {
    // Klick auf die freie Fläche: Auswahl aufheben.
    this.kbLanes.addEventListener('pointerdown', (e) => {
      if (e.target.closest('.kb-child')) return;
      this.childSel.clear();
      this._paintChildSel();
    });
    window.addEventListener('resize', () => { if (this.baustein && !this.secs.parts.el.hidden) this._renderKombi(); });
    window.addEventListener('keydown', (e) => {
      if ((e.key === 'Delete' || e.key === 'Backspace') && this.hoverChild && !e.target.closest('input, [contenteditable]')) {
        e.preventDefault();
        this._removeChild(this.hoverChild);
      }
    });
  }

  // Wohin käme ein Teil, wenn man es an dieser Bildschirmstelle loslässt? null = außerhalb.
  // childBeats: Länge des Teils. offset: an welcher Stelle (in Schlägen) man das Teil festhält.
  // Innerhalb eines Bausteins rastet man ohne Zusatztaste auf Beats ein (mit Strg/Alt auf Steps),
  // damit auch kurze Teile in einem kurzen Baustein frei verschiebbar sind.
  _kombiPos(clientX, clientY, childBeats, offset = 0, snap = BEATS_PER_BAR) {
    snap = Math.min(snap, 1);
    const b = this.baustein;
    if (!b || this.secs.parts.el.hidden || this.root.hidden) return null;
    const r = this.kbLanes.getBoundingClientRect();
    if (clientX < r.left - 10 || clientX > r.right + 10 || clientY < r.top - 10 || clientY > r.bottom + 10) return null;
    const lenBeats = b.steps / STEPS_PER_BEAT;
    const beat = ((clientX - r.left) / r.width) * lenBeats - offset;
    const snapped = Math.round(beat / snap) * snap;
    const lanes = Math.round(r.height / LANE_H);
    return {
      // Darf über das Ende hinausragen (wird dort abgeschnitten), muss aber im Baustein anfangen.
      start: Math.max(0, Math.min(snapped, lenBeats - Math.min(snap, childBeats))),
      lane: Math.max(0, Math.min(lanes - 1, Math.floor((clientY - r.top) / LANE_H))),
    };
  }

  // Vorschau beim Hineinziehen aus der Bibliothek. id = null blendet sie aus.
  showGhost(id, clientX, clientY, snap) {
    if (!this.kbGhost) return;
    const pos = id ? this._kombiPos(clientX, clientY, placeBeats(this.song, { baustein: id }), 0, snap) : null;
    if (!pos) { this.kbGhost.hidden = true; return; }
    const cb = this.song.bausteine[id];
    const bad = contains(this.song, id, this.id);
    this.kbGhost.hidden = false;
    this.kbGhost.classList.toggle('bad', bad);
    this.kbGhost.textContent = bad ? 'Geht nicht: würde sich selbst enthalten' : this._childLabel(pos, cb);
    this._placeChild(this.kbGhost, pos, cb, this.baustein.steps / STEPS_PER_BEAT);
  }

  // Baustein aus der Bibliothek in die Kombi fallen lassen. true, wenn er dort gelandet ist.
  dropAt(id, clientX, clientY, snap) {
    let pos = this._kombiPos(clientX, clientY, placeBeats(this.song, { baustein: id }), 0, snap);
    if (!pos && this.baustein && !this.root.hidden && this.secs.parts.el.hidden) {
      // Bereich "Bausteine darin" ist noch zu: irgendwo auf den Editor fallen lassen reicht, dann an den Anfang.
      const r = this.root.getBoundingClientRect();
      if (clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom) pos = { start: 0, lane: 0 };
    }
    if (!pos) return false;
    if (contains(this.song, id, this.id)) {
      const cb = this.song.bausteine[id];
      this._notice(id === this.id
        ? 'Ein Baustein kann sich nicht selbst enthalten.'
        : `${cb.name} enthält schon diesen Baustein, deshalb geht das nicht (sonst gäbe es eine Endlosschleife).`);
      return true; // trotzdem "verbraucht", damit nichts in der Zeitleiste landet
    }
    this.baustein.children.push({ baustein: id, ...pos });
    this.show.parts = true;
    this.notice = null;
    return true;
  }

  _notice(text) {
    this.notice = text;
    this._renderHeader();
    clearTimeout(this._noticeTimer);
    this._noticeTimer = setTimeout(() => { this.notice = null; if (this.id) this._renderHeader(); }, 5000);
  }

  _removeChild(c) {
    const b = this.baustein;
    const i = b.children.indexOf(c);
    if (i < 0) return;
    b.children.splice(i, 1);
    this.hoverChild = null;
    resolveAll(this.song);
    this.onChange();
  }

  _startMove(e, c, el) {
    if (e.button !== 0) return;
    e.preventDefault();
    el.setPointerCapture(e.pointerId);
    const b = this.baustein;
    const lenBeats = b.steps / STEPS_PER_BEAT;
    const r = this.kbLanes.getBoundingClientRect();
    const offset = ((e.clientX - r.left) / r.width) * lenBeats - c.start;
    const cb = this.song.bausteine[c.baustein];
    this.moving = { moved: false };
    el.classList.add('moving');
    const move = (ev) => {
      const pos = this._kombiPos(ev.clientX, ev.clientY, placeBeats(this.song, c), offset, snapOf(ev));
      if (!pos || (pos.start === c.start && pos.lane === c.lane)) return;
      Object.assign(c, pos);
      this.moving.moved = true;
      this._placeChild(el, c, cb, lenBeats);
      this._fillLabel(el.querySelector('.kb-label'), c, cb);
      el.title = this._childTitle(c, cb);
    };
    const up = (ev) => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      el.classList.remove('moving');
      const moved = this.moving.moved;
      this.moving = null;
      if (moved) this.onChange();
      else if (ev.type === 'pointerup') this._selectChild(c, ev.shiftKey);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  }
}
