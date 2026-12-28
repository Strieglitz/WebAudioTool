// Referenz: Übersicht zum Nachschauen, wie Tracks in verschiedenen Stilen gebaut sind.
// Der Inhalt steht in reference-data.js. Die Bedienung vom Tool erklärt dagegen der Guide (guide.js).
//
// Sie hat ihren eigenen Klang und ihr eigenes Tempo. So ändert sie nichts am offenen Song,
// und dessen Mixer (z. B. ein stummer Kick) wirkt hier nicht.

import { Sound } from './sounds.js';
import { Player } from './player.js';
import { DRUM_BY_ID, SYNTH_BY_ID } from './instruments.js';
import { CATEGORIES } from './library.js';
import { sectionColor } from './sections.js';
import { STYLES } from './reference-data.js';
import { RefSong } from './ref-song.js';

const STEPS = 16;
const BARS = 4; // so viele Takte laufen im Kreis
const GAP_FROM = 12; // ab diesem Step ist im letzten Takt vom Build-up Stille

const el = (tag, className, text) => {
  const n = document.createElement(tag);
  if (className) n.className = className;
  if (text != null) n.textContent = text;
  return n;
};
const button = (className, text, onClick) => {
  const b = el('button', className, text);
  b.type = 'button';
  b.addEventListener('click', onClick);
  return b;
};

// Eingebauter Sound mit Farbe und seinem Fach in der Bibliothek.
export function soundOf(id) {
  const def = DRUM_BY_ID[id] || SYNTH_BY_ID[id];
  const cat = CATEGORIES.find((c) => c.id === (def.cat || def.type));
  return { name: def.name, color: def.color || cat.color, cat: cat.name, tonal: !!def.type };
}

// Ein Takt einer Zeile als Liste: [{ s: Step, len, p: Tonhöhe }].
export function notesOf(row, bar, section) {
  const at = (x) => (Array.isArray(x) ? x[bar % x.length] : x);
  const steps = at(section?.fill?.[row.id] || row.p);
  const pitches = Array.isArray(row.m?.[0]) ? at(row.m) : row.m;
  const end = section?.gap && bar === BARS - 1 ? GAP_FROM : STEPS;
  const out = [];
  for (let s = 0; s < end; s++) {
    if (steps[s] !== 'x') continue;
    let len = 1;
    while (s + len < end && steps[s + len] === '-') len++;
    out.push({ s, len, p: pitches?.[out.length % pitches.length] ?? 0 });
  }
  return out;
}

export class Reference {
  // onOpen: der Song soll anhalten. onOwnSong: den Beispiel-Track als eigenen Song öffnen.
  constructor({ button: openButton, dialog, onOpen, onOwnSong }) {
    Object.assign(this, { openButton, dialog, onOpen });
    this.sound = new Sound();
    this.player = new Player(this.sound, { tempo: 0 });
    this.example = new RefSong({ onBack: () => this._show(this.style), onOwnSong: () => { dialog.close(); onOwnSong(); } });
    this.player.onStart = this.player.onStop = () => this._paint();
    openButton.addEventListener('click', () => this.toggle());
    dialog.addEventListener('close', () => { this.player.stop(); this.example.stop(); });
    // Klick neben das Fenster schließt es.
    dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });
  }

  get open() { return this.dialog.open; }

  toggle() {
    if (this.open) { this.dialog.close(); return; }
    this.onOpen();
    if (!this.style) this._show(STYLES[0]);
    this.dialog.showModal();
    this.dialog.scrollTop = 0;
  }

  // Gleich bei einem bestimmten Teil öffnen und ihn abspielen.
  openAt(style, section) {
    this.onOpen();
    this._show(style);
    this._setSection(section);
    this.dialog.showModal();
    this.dialog.scrollTop = 0;
    this._play();
  }

  // Tasten, solange die Referenz offen ist. Esc schließt sie von selbst.
  key(e) {
    if (e.key === ' ') { e.preventDefault(); (this.example.el.isConnected ? this.example : this)._togglePlay(); }
    else if ((e.key === 'r' || e.key === 'R') && !e.ctrlKey && !e.metaKey) this.toggle();
  }

  // ---------- Klang ----------

  _togglePlay() {
    if (this.player.playing) this.player.stop();
    else this._play();
  }

  _play() {
    this.player.playLoop((step, time) => {
      if (this.tour && step && step % (STEPS * BARS) === 0) this._nextSection();
      const bar = Math.floor(step / STEPS) % BARS, at = step % STEPS;
      for (const row of this.style.rows) {
        if (!this.on.has(row.id)) continue;
        for (const n of notesOf(row, bar, this.section)) if (n.s === at) this._hit(row, n, time);
      }
    });
    this._frame();
  }

  _hit(row, { p, len }, time) {
    if (soundOf(row.id).tonal) this.sound.playNote(row.id, p, len * this.player.secPerStep * 0.95, time, row.v, undefined, row.fx);
    else this.sound.play(row.id, time, row.v, undefined, row.fx);
  }

  _nextSection() {
    const i = this.style.sections.indexOf(this.section) + 1;
    if (i < this.style.sections.length) this._setSection(this.style.sections[i], true);
    else {
      this.tour = false;
      this.on = new Set(); // nichts Neues mehr planen, das Stoppen kommt erst nach diesem Durchgang
      setTimeout(() => { this.player.stop(); this._setSection(null); });
    }
  }

  // ---------- Auswahl ----------

  _showExample() {
    this.player.stop();
    this.dialog.style.setProperty('--c', '#e6e9f0');
    this.dialog.replaceChildren(this._head(), this.example.el);
    this.dialog.scrollTop = 0;
    this.example.show();
  }

  _show(style) {
    this.player.stop();
    this.example.stop();
    this.style = style;
    this.player.song.tempo = style.bpm;
    this.sound.setTempo(style.bpm);
    this.section = null;
    this.tour = false;
    this.bar = 0;
    this.on = new Set(style.rows.map((r) => r.id));
    this._build();
  }

  // Ohne Abschnitt spielt alles zusammen.
  _setSection(section, tour = false) {
    this.section = section;
    this.tour = tour;
    this.on = new Set(section ? section.rows : this.style.rows.map((r) => r.id));
    this._paint();
  }

  // ---------- Anzeige ----------

  _head() {
    const head = el('div', 'kit-head');
    const close = button('btn ghost small', '✕', () => this.dialog.close());
    close.title = 'Schließen (Esc)';
    close.setAttribute('aria-label', 'Referenz schließen');
    head.append(el('h2', '', 'Referenz: So sind Tracks gebaut'), close);
    return head;
  }

  _build() {
    const { style, dialog } = this;
    dialog.style.setProperty('--c', style.color);
    const example = button('ref-example', '', () => this._showExample());
    example.append(el('strong', '', 'Ganzer Beispiel-Track'), el('span', '', 'Von Intro bis Outro, jeder Abschnitt erklärt. Zum Anhören und Umbauen.'));
    const top = el('div', 'ref-top');
    top.append(example);

    const tabs = el('div', 'ref-tabs');
    for (const s of STYLES) {
      const tab = button('ref-tab', '', () => { this._show(s); this.dialog.querySelector('.ref-tab.on').focus(); });
      tab.append(el('strong', '', s.name), el('span', '', s.range));
      tab.style.setProperty('--c', s.color);
      tab.classList.toggle('on', s === style);
      tab.setAttribute('aria-pressed', String(s === style));
      tabs.append(tab);
    }

    const bar = el('div', 'ref-bar');
    this.playBtn = button('btn play', '', () => this._togglePlay());
    this.playBtn.title = 'Leertaste';
    this.allBtn = button('btn small', 'Alles zusammen', () => this._setSection(null));
    this.kickBtn = button('btn small', 'Nur Kick', () => { this._setSection(null); this.on = new Set([style.rows[0].id]); this._paint(); });
    this.kickBtn.title = 'Dann die Sounds unten einzeln dazuschalten und hören, was jeder beiträgt';
    this.barLabel = el('span', 'ref-now muted');
    bar.append(this.playBtn, this.kickBtn, this.allBtn, this.barLabel);

    dialog.replaceChildren(this._head(), top, tabs, el('p', 'ref-text', style.text), bar, this._grid(), this._structure(), this._infos());
    this._paint();
  }

  _grid() {
    const box = el('section');
    box.append(el('h3', '', 'Pattern'), el('p', 'ref-hint muted', 'Ein Takt, 16 Steps. Name anklicken: im Loop an oder aus. ►: Sound einzeln hören. Höher im Kästchen = höherer Ton.'));
    const grid = el('div', 'ref-grid');
    const count = el('div', 'ref-row ref-count');
    count.append(el('span'), el('div', 'ref-cells'));
    for (let s = 0; s < STEPS; s++) count.lastChild.append(el('i', '', s % 4 ? '' : `${s / 4 + 1}`));
    grid.append(count);
    this.rows = this.style.rows.map((row) => {
      const { name, color, cat, tonal } = soundOf(row.id);
      const line = el('div', 'ref-row');
      line.dataset.id = row.id;
      line.style.setProperty('--rc', color);
      const label = el('div', 'ref-name');
      const listen = button('ref-listen', '►', () => {
        const first = [0, 1, 2, 3].flatMap((bar) => notesOf(row, bar))[0]; // der erste Takt kann leer sein
        this._hit(row, { ...first, len: Math.max(3, first.len) });
      });
      listen.title = `${name} einzeln anhören`;
      listen.setAttribute('aria-label', listen.title);
      const toggle = button('ref-toggle', name, () => {
        if (!this.on.delete(row.id)) this.on.add(row.id);
        this.tour = false;
        this._paint();
      });
      toggle.title = `Im Loop an / aus. Im Tool unter Sounds → ${cat}`;
      label.append(listen, toggle);
      const cells = el('div', 'ref-cells');
      for (let s = 0; s < STEPS; s++) cells.append(el('i'));
      line.append(label, cells, el('p', 'ref-tip', row.tip));
      grid.append(line);
      return { row, line, toggle, cells: [...cells.children], tonal };
    });
    box.append(grid);
    return box;
  }

  _structure() {
    const { sections, bpm } = this.style;
    const time = (bars) => { const s = Math.round((bars * 4 * 60) / bpm); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
    const box = el('section');
    const head = el('div', 'ref-head');
    this.tourBtn = button('btn small', '', () => {
      if (this.tour && this.player.playing) { this.player.stop(); return; }
      this.player.stop();
      this._setSection(sections[0], true);
      this._play();
    });
    this.tourBtn.title = `Von jedem Teil ${BARS} Takte hintereinander`;
    head.append(el('h3', '', 'Aufbau vom ganzen Track'), this.tourBtn);
    const total = sections.reduce((sum, s) => sum + s.bars, 0);
    box.append(head, el('p', 'ref-hint muted', `Höhe = Energie, Breite = Länge. Anklicken: hören, was in dem Teil spielt. Zusammen ${total} Takte, etwa ${time(total)} Minuten.`));
    const blocks = el('div', 'ref-blocks');
    let from = 0;
    this.blocks = sections.map((section) => {
      const b = button('ref-block', '', () => { this._setSection(section); this.player.stop(); this._play(); });
      b.style.setProperty('--sc', sectionColor(section));
      b.style.flexGrow = section.bars;
      b.style.height = `${35 + section.energy * 65}%`;
      b.append(el('strong', '', section.name), el('span', '', `${section.bars} Takte`));
      b.title = `${section.name}: ab ${time(from)}`;
      from += section.bars;
      blocks.append(b);
      return { section, b };
    });
    this.sectionText = el('p', 'ref-section');
    this.sectionText.setAttribute('aria-live', 'polite');
    box.append(blocks, this.sectionText);
    return box;
  }

  _infos() {
    const box = el('section', 'ref-infos');
    const fits = el('div');
    const list = el('dl');
    for (const [what, text] of this.style.fits) list.append(el('dt', '', what), el('dd', '', text));
    fits.append(el('h3', '', 'Passt gut dazu'), list);
    const listen = el('div');
    listen.append(el('h3', '', 'Zum Reinhören (sucht auf YouTube)'));
    for (const name of this.style.listen) {
      const a = el('a', '', name);
      a.href = `https://www.youtube.com/results?search_query=${encodeURIComponent(name)}`;
      a.target = '_blank';
      a.rel = 'noopener';
      listen.append(a);
    }
    box.append(fits, listen);
    return box;
  }

  _paint() {
    if (!this.style) return;
    const playing = this.player.playing, { section, style, on } = this;
    if (!playing) this.bar = 0;
    this.playBtn.textContent = playing ? '■ Stopp' : '► Anhören';
    this.playBtn.classList.toggle('active', playing);
    this.tourBtn.textContent = playing && this.tour ? '■ Stopp' : '► Im Schnelldurchlauf';
    this.allBtn.classList.toggle('active', !section && on.size === style.rows.length);
    this.kickBtn.classList.toggle('active', !section && on.size === 1 && on.has(style.rows[0].id));
    this.sectionText.textContent = section ? `${section.name}: ${section.text}` : 'Noch kein Teil ausgewählt. Oben spielt alles zusammen, so voll klingt es sonst nur im letzten Drop.';
    for (const { section: s, b } of this.blocks) {
      b.classList.toggle('on', s === section);
      b.setAttribute('aria-pressed', String(s === section));
    }
    for (const { row, line, toggle } of this.rows) {
      line.classList.toggle('off', !on.has(row.id));
      toggle.setAttribute('aria-pressed', String(on.has(row.id)));
    }
    this._paintBar();
    this._paintStep(-1);
  }

  // Manche Zeilen sind in jedem der vier Takte anders. Zu sehen ist der Takt, der gerade läuft.
  _paintBar() {
    this.barLabel.textContent = `${this.style.bpm} BPM · Takt ${this.bar + 1} von ${BARS}`;
    for (const { row, cells, tonal } of this.rows) {
      for (const c of cells) { c.className = ''; c.style.removeProperty('--y'); }
      for (const n of notesOf(row, this.bar, this.section)) {
        for (let k = 0; k < n.len; k++) {
          const c = cells[n.s + k];
          c.className = `${tonal ? 'tone' : 'hit'}${k ? ' hold' : ''}`;
          c.style.setProperty('--y', (12 - n.p) / 24); // 0 = ganz oben, 1 = ganz unten
        }
      }
    }
  }

  _paintStep(step) {
    if (step === this.step) return;
    for (const { cells } of this.rows) {
      cells[this.step]?.classList.remove('now');
      cells[step]?.classList.add('now');
    }
    this.step = step;
  }

  _frame() {
    if (!this.player.playing) return;
    requestAnimationFrame(() => this._frame());
    const step = Math.floor(this.player.currentStep() ?? 0);
    const bar = Math.floor(step / STEPS) % BARS;
    if (bar !== this.bar) { this.bar = bar; this.step = -1; this._paintBar(); }
    this._paintStep(step % STEPS);
  }
}
