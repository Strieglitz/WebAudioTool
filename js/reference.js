// Referenz: Übersicht zum Nachschauen, wie Tracks in verschiedenen Stilen gebaut sind.
// Dazu der Techno-Guide: Kapitel darüber, wie Techno überhaupt funktioniert. Ein Kapitel ist aufgebaut wie ein Stil.
// Der Inhalt steht in reference-data.js und techno-guide-data.js. Die Bedienung vom Tool erklärt dagegen der Guide (guide.js).
//
// Sie hat ihren eigenen Klang und ihr eigenes Tempo. So ändert sie nichts am offenen Song,
// und dessen Mixer (z. B. ein stummer Kick) wirkt hier nicht.

import { Sound } from './sounds.js';
import { Player } from './player.js';
import { DRUM_BY_ID, SYNTH_BY_ID } from './instruments.js';
import { CATEGORIES } from './library.js';
import { sectionColor } from './sections.js';
import { STYLES } from './reference-data.js';
import { CHAPTERS } from './techno-guide-data.js';
import { RefSong, TRACKS } from './ref-song.js';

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
  const tones = section?.tones?.[row.id] || row.m;
  const pitches = Array.isArray(tones?.[0]) ? at(tones) : tones;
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

// Die Schritte zum Nachbauen: Jeder enthält alles von davor und ein paar neue Sounds.
function stepScenes({ steps }) {
  return steps.map(([added, text], i) => ({
    name: `${i + 1}. ${added.map((id) => soundOf(id).name).join(', ')}`,
    rows: steps.slice(0, i + 1).flatMap(([ids]) => ids), text,
  }));
}

export class Reference {
  // onOpen: der Song soll anhalten. onOwnSong(kind): einen der ganzen Tracks als eigenen Song öffnen, kind wie bei createSong.
  constructor({ button: openButton, dialog, onOpen, onOwnSong }) {
    Object.assign(this, { openButton, dialog, onOpen });
    this.sound = new Sound();
    this.player = new Player(this.sound, { tempo: 0 });
    this.examples = TRACKS.map((track) => new RefSong({ track, onBack: () => this._show(this.last.get(STYLES)), onOwnSong: () => { dialog.close(); onOwnSong(track.kind); } }));
    this.example = this.examples[0];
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
    this.gridBox.scrollIntoView(); // Raster und Aufbau mit dem Teil stehen weiter unten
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

  _showExample(example) {
    this.player.stop();
    this.example = example;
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
    this.section = style.takes?.[0] || null;
    this.tour = false;
    this.bar = 0;
    this.wide = !!style.wide;
    this.on = new Set((this.section || { rows: style.rows.map((r) => r.id) }).rows);
    this._build();
  }

  // Eine Fassung vom Loop anhören. Läuft er schon, geht er im Takt weiter, so hört man den Unterschied am besten.
  _hear(scene) {
    this._setSection(scene);
    if (!this.player.playing) this._play();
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
    const guide = CHAPTERS.includes(style);
    const top = el('div', 'ref-top');
    for (const [name, pages] of [['Techno-Guide', CHAPTERS], ['Stile', STYLES]]) {
      const b = button('btn', name, () => { if (!pages.includes(this.style)) this._go(this.last?.get(pages) || pages[0], '.ref-top .active'); });
      b.classList.toggle('active', pages.includes(style));
      b.setAttribute('aria-pressed', String(pages.includes(style)));
      top.append(b);
    }
    for (const example of this.examples) {
      const b = button('btn ref-example', example.track.button, () => this._showExample(example));
      b.title = example.track.title;
      top.append(b);
    }
    (this.last ||= new Map()).set(guide ? CHAPTERS : STYLES, style);

    const tabs = el('div', guide ? 'ref-chapters' : 'ref-tabs');
    for (const [i, s] of (guide ? CHAPTERS : STYLES).entries()) {
      const tab = button(guide ? 'ref-chapter' : 'ref-tab', '', () => this._go(s, '.ref-tab.on, .ref-chapter.on'));
      if (guide) tab.append(el('span', '', i + 1), el('strong', '', s.name));
      else tab.append(el('strong', '', s.name), el('span', '', s.range.split(',')[0]));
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
    this.wideBtn = button('btn small', '', () => this._setWide(!this.wide));
    this.barLabel = el('span', 'ref-now muted');
    bar.append(this.playBtn, ...(style.takes ? [] : [this.kickBtn, this.allBtn]), this.wideBtn, this.barLabel);

    // Alles, was man anklicken und hören kann, mit seinem Knopf. Der Text dazu steht unter der jeweiligen Gruppe.
    this.scenes = [];
    this.texts = [];
    const page = [this._head(), top, tabs, el('p', 'ref-text', style.text)];
    if (style.origin) page.push(el('p', 'ref-origin muted', `${style.range}. Woher: ${style.origin}`));
    page.push(bar);
    if (style.takes) page.push(this._takes('', style.takes, 'Klick eine Fassung an. Läuft der Loop schon, wechselt sie mittendrin.'));
    // Nebeneinander, damit das Raster darunter noch ins Fenster passt.
    const pair = el('div', 'ref-pair');
    if (style.steps) pair.append(this._takes('Schritt für Schritt nachbauen', stepScenes(style), 'Klick dich von links nach rechts durch. Mit jedem Schritt kommt etwas dazu.', 'steps'));
    if (style.tricks) pair.append(this._takes('Typische Kniffe', style.tricks, 'Kleine Änderungen, die über vier Takte laufen. Unten siehst du alle vier nebeneinander.', 'tricks'));
    if (pair.children.length) page.push(pair);
    page.push(this.gridBox = this._grid());
    if (style.sections) page.push(this._structure());
    page.push(guide ? this._todo() : this._infos());
    dialog.replaceChildren(...page);
    this._paint();
  }

  // Andere Seite zeigen. Die Knöpfe sind danach neu, deshalb bekommt der passende wieder den Fokus.
  _go(style, focus) {
    this._show(style);
    this.dialog.querySelector(focus)?.focus();
  }

  _setWide(wide) {
    if (wide === this.wide) return;
    this.wide = wide;
    const box = this._grid();
    this.gridBox.replaceWith(box);
    this.gridBox = box;
    this._paint();
  }

  // Eine Reihe Knöpfe, jeder spielt eine Fassung vom Loop.
  _takes(title, scenes, idle, kind = 'takes') {
    const box = el('section', `ref-takes ${kind}`);
    if (title) box.append(el('h3', '', title));
    const list = el('div', 'ref-take-list');
    for (const scene of scenes) {
      const b = button('ref-take', '', () => { if (kind === 'tricks') this._setWide(true); this._hear(scene); });
      b.append(el('strong', '', scene.name));
      if (scene.mark) {
        b.classList.add(scene.mark);
        b.append(el('span', '', scene.mark === 'yes' ? 'so klappt es' : 'eher nicht'));
      }
      list.append(b);
      this.scenes.push({ scene, b });
    }
    const text = el('p', 'ref-section');
    text.setAttribute('aria-live', 'polite');
    this.texts.push({ el: text, scenes, idle, bare: true });
    box.append(list, text);
    return box;
  }

  _grid() {
    const box = el('section');
    box.append(el('h3', '', 'Pattern'), el('p', 'ref-hint muted', `${this.wide ? 'Vier Takte nebeneinander, jeder mit 16 Steps.' : 'Ein Takt, 16 Steps.'} Name anklicken: im Loop an oder aus. ►: Sound einzeln hören. Höher im Kästchen = höherer Ton.`));
    const grid = el('div', `ref-grid${this.wide ? ' wide' : ''}`);
    const cellsOf = (label) => {
      const cells = el('div', 'ref-cells');
      for (let s = 0; s < STEPS * (this.wide ? BARS : 1); s++) {
        const cell = el('i', '', label?.(s));
        if (this.wide) cell.style.gridColumn = s + 1 + Math.floor(s / STEPS); // zwischen den Takten ist eine schmale Spalte frei
        cells.append(cell);
      }
      return cells;
    };
    const count = el('div', 'ref-row ref-count');
    count.append(el('span'), cellsOf((s) => {
      if (this.wide) return s % STEPS ? '' : `Takt ${s / STEPS + 1}`;
      return s % 4 ? '' : `${s / 4 + 1}`;
    }));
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
      toggle.title = `${this.wide ? `${row.tip} ` : ''}Im Loop an / aus. Im Tool unter Sounds → ${cat}`;
      label.append(listen, toggle);
      const cells = cellsOf();
      line.append(label, cells);
      if (!this.wide) line.append(el('p', 'ref-tip', row.tip));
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
    box.append(head, el('p', 'ref-hint muted', `Oben: Höhe = Energie, Breite = Länge. Anklicken: hören, was in dem Teil spielt. Zusammen ${total} Takte, etwa ${time(total)} Minuten.`));
    const map = el('div', 'ref-map');
    map.style.gridTemplateColumns = `var(--ref-names) ${sections.map((s) => `minmax(3.9rem, ${s.bars}fr)`).join(' ')}`;
    map.append(el('span', 'ref-map-name muted', 'Energie'));
    let from = 0;
    const columns = sections.map((section) => {
      const b = button('ref-block', '', () => { this._setSection(section); this.player.stop(); this._play(); });
      b.style.setProperty('--sc', sectionColor(section));
      b.style.height = `${35 + section.energy * 65}%`;
      b.append(el('strong', '', section.name), el('span', '', `${section.bars} Takte`));
      b.title = `${section.name}: ab ${time(from)}`;
      from += section.bars;
      map.append(b);
      const cells = [];
      this.scenes.push({ scene: section, b, cells });
      return { section, cells };
    });
    // Darunter jeder Sound als Balken: Wer spielt wann?
    for (const row of this.style.rows) {
      const { name, color } = soundOf(row.id);
      const label = el('span', 'ref-map-name', name);
      label.style.color = color;
      map.append(label);
      for (const { section, cells } of columns) {
        const cell = el('i', 'ref-map-cell'), plays = section.rows.includes(row.id), own = plays && section.fill?.[row.id];
        cell.style.setProperty('--rc', color);
        cell.classList.toggle('plays', plays);
        cell.classList.toggle('own', !!own);
        cell.title = `${section.name}: ${name} ${own ? 'spielt ein eigenes Muster' : plays ? 'spielt' : 'macht Pause'}`;
        cells.push(cell);
        map.append(cell);
      }
    }
    const text = el('p', 'ref-section ref-part');
    text.setAttribute('aria-live', 'polite');
    this.changes = el('p', 'ref-changes');
    this.texts.push({ el: text, scenes: sections, idle: CHAPTERS.includes(this.style)
      ? 'Klick einen Teil an oder hör dir alles im Schnelldurchlauf an.'
      : 'Noch kein Teil ausgewählt. Oben spielt alles zusammen, so voll klingt es sonst nur im letzten Drop.' });
    box.append(map, el('p', 'ref-hint muted', 'Farbiger Balken = der Sound spielt. Gestreift = er spielt dort ein eigenes Muster, zum Beispiel einen Wirbel.'), text, this.changes);
    return box;
  }

  // Was sich gegenüber dem Teil davor ändert: „+ Clap“, „− Kick“.
  _paintChanges() {
    if (!this.changes) return;
    const { sections, rows } = this.style, i = sections ? sections.indexOf(this.section) : -1;
    this.changes.replaceChildren();
    if (i < 1) return;
    const before = sections[i - 1].rows, now = sections[i].rows;
    this.changes.append(el('span', 'muted', `Gegenüber „${sections[i - 1].name}“:`));
    for (const { id } of rows) {
      if (before.includes(id) === now.includes(id)) continue;
      const { name, color } = soundOf(id), added = now.includes(id);
      const chip = el('span', added ? 'ref-change' : 'ref-change gone', `${added ? '+' : '−'} ${name}`);
      chip.style.setProperty('--rc', color);
      this.changes.append(chip);
    }
    if (this.changes.children.length === 1) this.changes.append(el('span', 'muted', 'dieselben Sounds, nur anders gespielt.'));
  }

  // Unter einem Kapitel: was man davon im eigenen Song ausprobieren kann, und weiter zum nächsten.
  _todo() {
    const box = el('section', 'ref-todo');
    const list = el('ol');
    for (const what of this.style.todo) list.append(el('li', '', what));
    const next = CHAPTERS[CHAPTERS.indexOf(this.style) + 1];
    const go = button('btn', next ? `Weiter: ${next.name}` : 'Weiter zu den Stilen', () => {
      this._go(next || STYLES[0], '.ref-tab.on, .ref-chapter.on');
      this.dialog.scrollTop = 0;
    });
    go.classList.add('ref-next');
    box.append(el('h3', '', 'In deinem Song'), list, go);
    return box;
  }

  _infos() {
    const box = el('section', 'ref-infos');
    const fits = el('div');
    const list = el('dl');
    for (const [what, text] of this.style.fits) list.append(el('dt', '', what), el('dd', '', text));
    fits.append(el('h3', '', 'Passt gut dazu'), list);
    const listen = el('div');
    const hear = el('ul');
    for (const what of this.style.hear) hear.append(el('li', '', what));
    listen.append(el('h3', '', 'Darauf kannst du beim Hören achten'), hear);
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
    this.wideBtn.textContent = this.wide ? 'Nur ein Takt' : 'Alle 4 Takte';
    if (style.sections) this.tourBtn.textContent = playing && this.tour ? '■ Stopp' : '► Im Schnelldurchlauf';
    this.allBtn.classList.toggle('active', !section && on.size === style.rows.length);
    this.kickBtn.classList.toggle('active', !section && on.size === 1 && on.has(style.rows[0].id));
    for (const { el: node, scenes, idle, bare } of this.texts) {
      const here = scenes.includes(section);
      node.textContent = here ? (bare ? section.text : `${section.name}: ${section.text}`) : idle;
      node.classList.toggle('idle', !here);
    }
    for (const { scene, b, cells } of this.scenes) {
      b.classList.toggle('on', scene === section);
      b.setAttribute('aria-pressed', String(scene === section));
      for (const c of cells || []) c.classList.toggle('now', scene === section);
    }
    this._paintChanges();
    for (const { row, line, toggle } of this.rows) {
      line.classList.toggle('off', !on.has(row.id));
      toggle.setAttribute('aria-pressed', String(on.has(row.id)));
    }
    this._paintBar();
    this._paintStep(-1);
  }

  // Manche Zeilen sind in jedem der vier Takte anders. Zu sehen ist der Takt, der gerade läuft, oder alle nebeneinander.
  _paintBar() {
    this.barLabel.textContent = `${this.style.bpm} BPM · Takt ${this.bar + 1} von ${BARS}`;
    for (const { row, cells, tonal } of this.rows) {
      for (const c of cells) { c.className = ''; c.style.removeProperty('--y'); }
      for (const [i, bar] of (this.wide ? [0, 1, 2, 3] : [this.bar]).entries()) {
        for (const n of notesOf(row, bar, this.section)) {
          for (let k = 0; k < n.len; k++) {
            const c = cells[i * STEPS + n.s + k];
            c.className = `${tonal ? 'tone' : 'hit'}${k ? ' hold' : ''}`;
            c.style.setProperty('--y', (12 - n.p) / 24); // 0 = ganz oben, 1 = ganz unten
          }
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
    this._paintStep((step % STEPS) + (this.wide ? bar * STEPS : 0));
  }
}
