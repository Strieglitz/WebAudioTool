// Effekte als Kette von Karten, überall dieselbe Bedienung: im Sound-Labor (lab-panel.js) und im Baustein (editor.js).
// Drei Teile: das Regal mit allen Effekten, die Kette, und groß für einen Effekt sein Verlauf. Wo sie stehen, bestimmt das Fenster.
// Was sich ändert und wie es klingt, regelt der Gastgeber (host):
//   chain(): die Glieder, set(chain): neue Kette als eigener Schritt, tweak(i, Werte): ein Glied ändern, während gezogen wird, commit(): losgelassen,
//   try(id): probehören, hover(id oder null): Maus über einem Effekt im Regal,
//   wave(i): Bild vom Klang nach so vielen Gliedern, 0 = ganz vorne, null = noch nicht gerechnet. Gibt { data, length } für drawWave(),
//   trial(): was gerade nur probegehört wird: { id, name, color, whole: eine ganze Mischung statt der Kette, take(): behalten, quit(): beenden },
//   tryMix(mix): eine eigene Mischung probehören.

import { curveLane, miniCurve } from './fx-curve.js';
import { LAB_BY_ID, LAB_FX, SPOTS, cleanLab, knobValue, newLink } from './lab-fx.js';
import { drawWave } from './preview.js';
import { listMixes, mixStripes, sameChain, saveMix } from './chain-mixes.js';
import { UNSORTED, byFolder, folderIcon, openFolder } from './sound-folders.js';
import { NAME_MAX } from './samples.js';

const RAW_COLOR = '#4a5268', BEFORE_COLOR = '#8a93a8';
const LANE_H = 96, SHELF_W = 72, SHELF_H = 30;

// Wo wirkt der Effekt? Fertige Verläufe zum Anklicken, Stellen als Anteil vom Klang.
const SHAPES = [
  ['Erste Hälfte', 'Nur vorne', [[0, 1], [0.5, 1], [0.53, 0], [1, 0]]],
  ['Zweite Hälfte', 'Nur hinten', [[0, 0], [0.47, 0], [0.5, 1], [1, 1]]],
  ['Wird mehr', 'Von aus bis ganz stark', [[0, 0], [1, 1]]],
  ['Wird weniger', 'Von ganz stark bis aus', [[0, 1], [1, 0]]],
];
const TURNS = [
  ['Rauf', 'Der Regler dreht sich von ganz links nach ganz rechts', [[0, 0], [1, 1]]],
  ['Runter', 'Der Regler dreht sich von ganz rechts nach ganz links', [[0, 1], [1, 0]]],
  ['Rauf + runter', 'Hin und wieder zurück', [[0, 0], [0.5, 1], [1, 0]]],
];
const PARTS = [['Erste Hälfte', [0, SPOTS / 2]], ['Mitte', [SPOTS / 4, (SPOTS * 3) / 4]], ['Zweite Hälfte', [SPOTS / 2, SPOTS]], ['Letztes Viertel', [(SPOTS * 3) / 4, SPOTS]]];
const CURVES = { a: 'curve', b: 'curveB' };

export const el = (tag, className = '', text = '') => {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text) e.textContent = text;
  return e;
};
export const button = (className, text, title, onClick) => {
  const b = el('button', className, text);
  b.type = 'button';
  b.title = title;
  b.addEventListener('click', onClick);
  return b;
};

export class ChainView {
  // box: hier stehen die Karten, lane: hier geht der Verlauf auf. grid: im Baustein { row: Platz unter dem Raster, get(): { steps, vars } }, damit er genau darunter steht.
  constructor({ box, lane, grid = null, host }) {
    Object.assign(this, { box, laneBox: lane, grid, host });
    this.lane = null; // offener Verlauf: { i: Glied, key: 'a', 'b' oder 'part' }
    this.shelf = [];
    this.laneCells = []; // Spalten vom offenen Verlauf im Baustein, eine pro Step
    this.laneSize = new ResizeObserver(() => this.drawLane());
    this._listenDrag();
  }

  // ---------- Regal ----------

  buildShelf(root) {
    let group = null, name = '';
    this.shelf = LAB_FX.map((e) => {
      if (e.group !== name) { group = el('div', 'lab-group'); group.append(el('h4', '', name = e.group)); root.append(group); }
      const row = el('div', 'lab-fx');
      row.dataset.id = e.id;
      row.draggable = true;
      row.style.setProperty('--kc', e.color);
      const add = button('lab-add', '', `${e.tip}.\nKlicken: an die Kette hängen. Oder an eine Stelle in der Kette ziehen`, () => this.add(e.id));
      const title = el('strong', '', e.name);
      add.append(title, el('small', '', e.tip));
      if (e.isNew) title.after(el('span', 'lab-new', 'neu'));
      const canvas = el('canvas');
      canvas.addEventListener('click', () => this.add(e.id));
      const listen = button('lab-try', '►', 'Probehören, ohne ihn zu nehmen', () => this.host.try(e.id));
      listen.setAttribute('aria-label', `${e.name} probehören`);
      row.append(listen, add, canvas);
      row.addEventListener('pointerenter', (ev) => { if (ev.pointerType === 'mouse' && !ev.buttons) this.host.hover?.(e.id); });
      row.addEventListener('pointerleave', () => this.host.hover?.(null));
      row.addEventListener('dragstart', (ev) => { this.dragged = { id: e.id }; ev.dataTransfer.setData('text/plain', e.name); ev.dataTransfer.effectAllowed = 'copy'; });
      row.addEventListener('dragend', () => this._dropDone());
      group.append(row);
      return { e, canvas, listen };
    });
  }

  // Kleines Bild im Regal: grau ist vorher, Farbe nachher.
  drawPeek({ e, canvas }, before, after) {
    const size = { w: SHELF_W, h: SHELF_H, length: Math.max(before.length, after.length), peak: 1 };
    drawWave(canvas, before, RAW_COLOR, size);
    drawWave(canvas, after, e.color, { ...size, keep: true });
  }

  // ---------- Eigene Mischungen ----------

  // Zeile mit allen gespeicherten Mischungen und dem Knopf zum Speichern der jetzigen Kette.
  buildMixes(root) {
    this.mixes = [];
    this.mixList = el('span', 'mix-list');
    this.keepBtn = button('btn small ghost mix-keep', '＋ Mischung speichern', 'Alle Effekte, die hier liegen, unter einem Namen speichern und woanders wieder benutzen', () => this._mixForm(true));
    const form = this.mixForm = el('form', 'fxmix-form mix-form');
    form.hidden = true;
    form.innerHTML = `<input class="fxmix-name" type="text" maxlength="${NAME_MAX}" spellcheck="false" autocomplete="off" aria-label="Name der Mischung" placeholder="Name der Mischung">
      <button class="btn small" type="submit">Speichern</button> <button class="btn small ghost" type="button">Abbrechen</button>`;
    const [input, ok, cancel] = form.elements, name = () => input.value.trim();
    this.mixNote = el('span', 'mix-note');
    this.mixNote.setAttribute('role', 'status');
    input.addEventListener('input', () => {
      const known = listMixes().some((m) => m.name === name());
      ok.textContent = known ? 'Ersetzen' : 'Speichern';
      ok.title = known ? 'Diese Mischung gibt es schon. Sie bekommt die neuen Effekte. Wo du sie schon benutzt, ändert sich nichts' : '';
    });
    form.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Escape') { e.preventDefault(); this._mixForm(false); }
    });
    cancel.addEventListener('click', () => this._mixForm(false));
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      if (!name()) { input.focus(); return; }
      try {
        const mix = saveMix(name(), this.host.chain(), openFolder()?.id);
        this._mixForm(false);
        this.paintMixes();
        this.mixNote.textContent = `✓ Liegt unter „Eigene Sounds“ in „${(byFolder([mix])[0]?.folder || UNSORTED).name}“.`;
      } catch { this.mixNote.textContent = 'Der Browser hat keinen Platz mehr.'; }
    });
    root.append(el('span', 'muted', 'Deine Mischungen'), this.mixList, this.keepBtn, form, this.mixNote);
    this.paintMixes();
  }

  _mixForm(open) {
    this.mixForm.reset();
    this.mixForm.elements[1].textContent = 'Speichern';
    this.mixForm.hidden = !open;
    this.keepBtn.hidden = open;
    this.mixNote.textContent = '';
    if (open) this.mixForm.elements[0].focus(); else this.keepBtn.focus({ preventScroll: true });
  }

  paintMixes() {
    if (!this.mixList) return;
    const groups = byFolder(listMixes());
    this.mixes = [];
    this.mixList.replaceChildren(...groups.flatMap(({ folder, sounds }) => {
      const head = el('span', 'mix-folder', folder.name);
      head.prepend(folderIcon(folder));
      return [...(groups.length > 1 || folder !== UNSORTED ? [head] : []), ...sounds.map((mix) => this._mixChip(mix))];
    }));
    this._markMixes();
  }

  _mixChip(mix) {
    const chip = el('span', 'mix-chip'), names = mix.chain.map((l) => LAB_BY_ID[l.id].name).join(', ');
    chip.style.setProperty('--mix', mixStripes(mix.chain));
    const listen = button('lab-try', '►', 'Probehören, ohne sie zu nehmen', () => this.host.tryMix(mix));
    listen.setAttribute('aria-label', `Mischung ${mix.name} probehören`);
    const take = button('mix-take', mix.name, `${names}.\nKlicken: Diese Mischung nehmen. Sie ersetzt die Effekte, die hier liegen. Umbenennen, löschen und in Ordner legen kannst du sie unter „Eigene Sounds“`,
      () => this.host.set(structuredClone(mix.chain)));
    chip.append(listen, take);
    this.mixes.push({ mix, chip, listen, take });
    return chip;
  }

  _markMixes() {
    if (!this.mixList) return;
    const chain = this.host.chain();
    this.keepBtn.disabled = !chain.length;
    for (const { mix, chip, take } of this.mixes) {
      const on = sameChain(mix.chain, chain);
      chip.classList.toggle('active', on);
      take.setAttribute('aria-pressed', String(on));
    }
  }

  // Was wird gerade probegehört, ein Effekt oder eine Mischung? Der Knopf davor hält es an.
  _markTrial(id) {
    for (const { key, listen } of [...this.shelf.map(({ e, listen }) => ({ key: e.id, listen })), ...(this.mixes || []).map(({ mix, listen }) => ({ key: mix.id, listen }))]) {
      const on = key === id;
      listen.textContent = on ? '■' : '►';
      listen.classList.toggle('on', on);
      listen.title = on ? 'Probehören beenden' : 'Probehören, ohne ihn zu nehmen';
    }
  }

  // ---------- Kette ----------

  add(id, at = this.host.chain().length) {
    const chain = this.host.chain();
    this.host.set([...chain.slice(0, at), newLink(id), ...chain.slice(at)]);
  }

  // Alles neu hinstellen, nach jeder neuen Kette.
  render() {
    const chain = this.host.chain(), trial = this.host.trial?.();
    if (this.lane && !chain[this.lane.i]) this.lane = null;
    this.box.replaceChildren(...chain.map((l, i) => this._card(l, i)));
    if (trial) this.box.append(this._trialCard(trial));
    else if (!chain.length) this.box.append(el('p', 'lab-empty', 'Noch kein Effekt. Klick im Regal auf einen Namen oder zieh ihn hierher.'));
    this.openLane();
    this.mark();
    this.paintMixes();
    this._markTrial(trial?.id);
  }

  _card(link, i) {
    const e = LAB_BY_ID[link.id], { host } = this;
    const card = el('section', 'kit-group lab-card');
    card.dataset.i = i;
    card.classList.toggle('off', !!link.off);
    card.style.setProperty('--kc', e.color);
    const head = el('div', 'kit-group-head');
    head.draggable = true;
    head.title = 'Ziehen, um die Reihenfolge zu ändern';
    const sw = el('input');
    sw.type = 'checkbox';
    sw.checked = !link.off;
    sw.setAttribute('aria-label', `${e.name} an oder aus`);
    sw.addEventListener('change', () => host.set(host.chain().map((l, k) => (k === i ? { ...l, off: sw.checked ? undefined : 1 } : l))));
    head.append(sw, el('strong', '', `${i + 1}. ${e.name}`));
    const view = el('div', 'lab-mini');
    view.append(el('canvas'));
    card.append(head, view);
    for (const key of ['a', 'b']) card.append(this._knob(link, e, key, i));
    if (e.cuts) card.append(button('btn small ghost lab-where', '', 'Nur einen Teil vom Sound treffen', () => this.toggleLane(i, 'part')));
    const tools = el('div', 'lab-tools');
    const tool = (text, title, off, chain) => {
      const b = button('mini-btn', text, title, () => host.set(chain()));
      b.setAttribute('aria-label', `${e.name}: ${title}`);
      b.disabled = off;
      tools.append(b);
    };
    const chain = host.chain(), now = () => host.chain(), without = () => now().filter((_, k) => k !== i);
    const move = (to) => () => { const rest = without(); rest.splice(to, 0, now()[i]); return rest; };
    tool('←', 'Nach links', !i, move(i - 1));
    tool('→', 'Nach rechts', i === chain.length - 1, move(i + 1));
    tool('⧉', 'Noch einmal dahinter', false, () => [...now().slice(0, i + 1), { ...now()[i] }, ...now().slice(i + 1)]);
    tool('✕', 'Entfernen', false, without);
    card.append(tools);
    return card;
  }

  // Ein Regler. Daneben „Kurve“, damit er sich im Verlauf bewegt. Bei Effekten, die den Klang umstellen, geht das nicht, dort wählt man ein Stück.
  _knob(link, e, key, i) {
    const { host } = this, [name, first] = e[key];
    const row = el('div', 'kit-knob'), value = el('output', '', knobValue(link, key)), input = el('input');
    row.dataset.key = key;
    input.type = 'range';
    [input.min, input.max, input.value] = ['0', key === 'a' && e.id === 'pitch' ? '24' : '100', '0'];
    const scale = Number(input.max);
    input.value = String(Math.round(link[key] * scale));
    input.setAttribute('aria-label', `${e.name}: ${name}`);
    input.addEventListener('input', () => {
      const v = Number(input.value) / scale;
      host.tweak(i, { [key]: v });
      value.textContent = knobValue(host.chain()[i], key);
      input.setAttribute('aria-valuetext', value.textContent);
    });
    input.addEventListener('change', () => host.commit());
    input.addEventListener('dblclick', () => { input.value = String(Math.round(first * scale)); input.dispatchEvent(new Event('input')); host.commit(); });
    input.addEventListener('pointerup', () => input.blur()); // damit die Leertaste wieder abspielt
    input.title = 'Doppelklick: zurück auf den Startwert';
    row.append(el('span', '', name), value);
    if (!e.cuts) {
      const curve = button('lab-curve', 'Kurve', `${name} im Verlauf ändern`, () => this.toggleLane(i, key));
      curve.dataset.key = key;
      curve.setAttribute('aria-label', `${e.name}: Kurve für ${name}`);
      row.append(curve);
    }
    row.append(input);
    if (key === 'b' && !e.cuts) row.append(button('fx-mini lab-turn', '', 'Kurve bearbeiten', () => this.toggleLane(i, key, true)));
    return row;
  }

  _trialCard({ name, color, whole, take, quit }) {
    const card = el('section', 'kit-group lab-trial');
    card.style.setProperty('--kc', color);
    card.setAttribute('role', 'status');
    card.append(el('strong', '', `Nur zur Probe: ${name}`), el('p', 'kit-tip', whole ? 'Du hörst gerade nur diese Mischung, ohne deine Effekte. Behalten ersetzt sie.' : 'Du hörst ihn gerade mit, er gehört aber noch nicht dazu.'),
      button('btn small lab-take', whole ? 'Behalten' : '＋ Dazunehmen', whole ? 'Diese Mischung nehmen' : 'Effekt behalten', take), button('btn small ghost lab-untake', 'Wieder weg', 'Nicht behalten', quit));
    return card;
  }

  // Was an den Karten steht, sofort und nicht erst, wenn der Klang gerechnet ist.
  mark() {
    const chain = this.host.chain();
    this._markMixes();
    this.box.querySelectorAll('.lab-card').forEach((card, i) => {
      const link = chain[i], open = (key) => this.lane?.i === i && this.lane.key === key;
      const where = card.querySelector('.lab-where');
      if (where) {
        where.textContent = link.part ? 'Wirkt: nur zum Teil' : 'Wirkt: überall';
        where.classList.toggle('some', !!link.part);
        where.setAttribute('aria-expanded', String(open('part')));
      }
      for (const btn of card.querySelectorAll('.lab-curve')) {
        const { key } = btn.dataset, points = link[CURVES[key]];
        btn.classList.toggle('some', !!points);
        btn.setAttribute('aria-expanded', String(open(key)));
        if (key === 'a') continue;
        const row = btn.parentNode, turn = row.querySelector('.lab-turn');
        row.classList.toggle('turning', !!points);
        row.querySelector('output').textContent = points ? '' : knobValue(link, key);
        turn.replaceChildren(...(points ? [miniCurve({}, points)] : []));
      }
      card.classList.toggle('picked', this.lane?.i === i);
    });
  }

  // Die Wellen auf den Karten: der Klang nach diesem Effekt, darüber der Verlauf seiner Stärke.
  drawCards() {
    this.mark();
    const chain = this.host.chain();
    this.box.querySelectorAll('.lab-card').forEach((card, i) => {
      const link = chain[i], view = card.querySelector('.lab-mini'), wave = this.host.wave(i + 1);
      view.querySelector('svg')?.remove();
      if (link.curve) view.append(miniCurve({}, link.curve));
      if (wave) drawWave(view.querySelector('canvas'), wave.data, LAB_BY_ID[link.id].color, { w: view.clientWidth, h: 32, length: wave.length, peak: 1 });
    });
  }

  // Ziehen: aus dem Regal an eine Stelle oder innerhalb der Kette.
  _listenDrag() {
    const { box, host } = this;
    const clear = () => { for (const x of box.querySelectorAll('.before, .after')) x.classList.remove('before', 'after'); box.classList.remove('over'); };
    this._dropDone = () => { this.dragged = null; clear(); box.querySelector('.dragging')?.classList.remove('dragging'); };
    const spot = (e) => {
      const card = e.target.closest?.('.lab-card');
      if (!card) return { at: host.chain().length };
      const r = card.getBoundingClientRect(), late = e.clientX > r.left + r.width / 2;
      return { card, late, at: Number(card.dataset.i) + late };
    };
    box.addEventListener('dragstart', (e) => {
      const card = (e.target.closest ? e.target : e.target.parentElement)?.closest('.lab-card');
      if (!card) return;
      this.dragged = { i: Number(card.dataset.i) };
      e.dataTransfer.setData('text/plain', card.querySelector('strong').textContent); // ohne Inhalt fängt Firefox nicht an zu ziehen
      e.dataTransfer.effectAllowed = 'move';
      setTimeout(() => card.classList.add('dragging'));
    });
    box.addEventListener('dragend', () => this._dropDone());
    box.addEventListener('dragover', (e) => {
      if (!this.dragged) return;
      e.preventDefault();
      clear();
      const { card, late } = spot(e);
      if (card) card.classList.add(late ? 'after' : 'before'); else box.classList.add('over');
    });
    box.addEventListener('dragleave', (e) => { if (!box.contains(e.relatedTarget)) clear(); });
    box.addEventListener('drop', (e) => {
      const { dragged } = this;
      if (!dragged) return;
      e.preventDefault();
      const { at } = spot(e);
      this._dropDone();
      if (dragged.id) { this.add(dragged.id, at); return; }
      const { i } = dragged;
      if (at === i || at === i + 1) return;
      const chain = host.chain().filter((_, k) => k !== i);
      chain.splice(at > i ? at - 1 : at, 0, host.chain()[i]);
      host.set(chain);
    });
  }

  // ---------- Verlauf: wo wirkt der Effekt, und wie dreht sich ein Regler? ----------

  toggleLane(i, key, stay = false) {
    this.lane = !stay && this.lane?.i === i && this.lane.key === key ? null : { i, key };
    this.openLane();
    this.drawCards();
    if (this.lane) this.host.onLane?.();
  }

  openLane() {
    const { laneBox: box, grid } = this, link = this.lane && this.host.chain()[this.lane.i];
    box.hidden = !link;
    box.replaceChildren();
    this.laneSize.disconnect();
    grid?.row.replaceChildren();
    this.laneCanvas = null;
    this.laneCells = [];
    if (!link) return;
    const e = LAB_BY_ID[link.id], { i } = this.lane;
    // Hat sich die Reihenfolge geändert, steht hier vielleicht eine andere Sorte Effekt.
    const key = this.lane.key = e.cuts ? 'part' : this.lane.key === 'b' ? 'b' : 'a';
    box.style.setProperty('--kc', e.color);
    const head = el('div', 'kit-starts');
    head.append(el('strong', '', key === 'b' ? `${i + 1}. ${e.name}: ${e.b[0]} im Verlauf` : `Wo wirkt ${i + 1}. ${e.name}?`));
    if (key === 'part') this._partLane(head, i, e); else this._curveLane(head, i, e, key);
    head.append(button('btn small ghost lab-lane-close', '✕', 'Verlauf zuklappen', () => this.toggleLane(i, key)));
    box.prepend(head);
    box.append(el('p', 'kit-tip', key === 'part'
      ? `Grüne Griffe ziehen: Nur das Stück dazwischen ändert sich. ${grid ? 'Alles andere bleibt genau im Raster.' : 'Wird es länger oder kürzer, rückt der Rest nach.'}`
      : `${key === 'b' ? 'Oben ist der Regler ganz rechts, unten ganz links.' : 'Oben wirkt der Effekt so stark wie sein Regler, unten gar nicht.'} Klicken setzt einen Punkt, Ziehen malt, Doppelklick löscht einen Punkt.`));
    this.laneSize.observe(this.laneCanvas.parentNode); // malt die Welle, sobald ihr Platz feststeht
  }

  // Im Baustein zählt der Verlauf in Steps, damit Punkte auf dem Raster liegen, gespeichert wird er in Stellen (siehe lab-fx.js).
  _curveLane(head, i, e, key) {
    const { host, grid } = this, field = CURVES[key], { steps, vars } = grid ? grid.get() : { steps: SPOTS, vars: {} };
    const scaled = (points, by) => points?.map(([x, v]) => [Math.round(x * by * 1e4) / 1e4, v]);
    const link = () => host.chain()[i];
    const set = (points) => {
      host.tweak(i, { [field]: points ? cleanLab({ chain: [{ ...link(), [field]: scaled(points, SPOTS / steps) }] }).chain[0][field] : undefined });
      lane.paint();
      this.mark();
      if (!points) host.commit();
    };
    const lane = curveLane({
      effect: { key: 'lab', color: e.color, ...(key === 'b' && { marks: [1, 0].map((v) => [v, knobValue({ ...link(), b: v }, 'b')]), show: (v) => knobValue({ ...link(), b: v }, 'b') }) },
      steps, vars, shapes: key === 'b' ? TURNS : SHAPES, plain: !grid,
      get: () => scaled(link()?.[field], steps / SPOTS) || null, start: () => (key === 'b' ? link().b : 1), set, done: () => host.commit(),
    });
    const side = lane.el.querySelector('.fx-curve-side'), remove = side.querySelector('.fx-curve-del');
    if (key === 'a') remove.textContent = grid ? 'Ganzer Baustein' : 'Ganzer Sound';
    remove.title = key === 'a' ? 'Überall gleich stark' : 'Zurück zum festen Regler';
    head.append(el('span', 'muted', 'Fertige Kurven'), ...side.children);
    this.laneCanvas = el('canvas');
    if (grid) {
      side.append(el('strong', '', e.name), el('span', '', e[key][0]));
      side.classList.add('lab-side');
      lane.el.querySelector('.fx-curve-plot').prepend(this.laneCanvas);
      grid.row.append(lane.el);
      this.laneCells = lane.cells;
    } else {
      side.remove();
      const view = el('div', 'lab-lane-view');
      view.append(this.laneCanvas, lane.el);
      this.laneBox.append(view);
    }
  }

  _partLane(head, i, e) {
    const { host, grid } = this, { steps, vars } = grid ? grid.get() : { steps: SPOTS, vars: {} }, unit = SPOTS / steps;
    const view = el('div', 'lab-lane-view'), part = () => host.chain()[i]?.part || [0, SPOTS];
    const place = () => {
      const [from, to] = part();
      grips[0].style.left = `${(from / SPOTS) * 100}%`;
      grips[1].style.left = `${(to / SPOTS) * 100}%`;
      shade.style.cssText = `left: ${(from / SPOTS) * 100}%; right: ${100 - (to / SPOTS) * 100}%`;
      grips.forEach((g, k) => { g.setAttribute('aria-valuenow', part()[k]); });
    };
    const set = (from, to) => {
      const whole = from <= 0 && to >= SPOTS;
      host.tweak(i, { part: whole ? undefined : [Math.max(0, from), Math.min(SPOTS, to)] });
      place();
    };
    head.append(el('span', 'muted', 'Fertige Stücke'));
    for (const [name, [from, to]] of PARTS) head.append(button('btn small ghost', name, 'Nur dieses Stück', () => { set(from, to); host.commit(); }));
    head.append(button('btn small ghost', grid ? 'Ganzer Baustein' : 'Ganzer Sound', 'Überall', () => { set(0, SPOTS); host.commit(); }));
    const shade = el('div', 'lab-part');
    const grips = ['start', 'end'].map((side, k) => {
      const grip = el('div', `kit-grip ${side}`);
      grip.tabIndex = 0;
      grip.setAttribute('role', 'slider');
      grip.setAttribute('aria-label', k ? 'Ende vom Stück' : 'Anfang vom Stück');
      grip.setAttribute('aria-valuemin', '0');
      grip.setAttribute('aria-valuemax', SPOTS);
      const move = (to) => {
        const now = part(), at = Math.round(to / unit) * unit;
        if (k) set(now[0], Math.max(now[0] + unit, Math.min(SPOTS, at))); else set(Math.max(0, Math.min(now[1] - unit, at)), now[1]);
      };
      let held = false;
      grip.addEventListener('pointerdown', (ev) => { if (ev.button) return; ev.preventDefault(); grip.focus(); grip.setPointerCapture(ev.pointerId); held = true; });
      grip.addEventListener('pointermove', (ev) => { if (held) { const r = view.getBoundingClientRect(); move(((ev.clientX - r.left) / r.width) * SPOTS); } });
      const drop = () => { if (held) { held = false; host.commit(); } };
      grip.addEventListener('pointerup', drop);
      grip.addEventListener('pointercancel', drop);
      grip.addEventListener('keydown', (ev) => {
        if (ev.key !== 'ArrowLeft' && ev.key !== 'ArrowRight') return;
        ev.preventDefault();
        ev.stopPropagation();
        move(part()[k] + (ev.key === 'ArrowLeft' ? -unit : unit));
        host.commit();
      });
      return grip;
    });
    this.laneCanvas = el('canvas');
    view.append(this.laneCanvas, shade, ...grips);
    place();
    if (!grid) { this.laneBox.append(view); return; }
    const row = el('div', 'ed-row lab-part-row'), side = el('div', 'fx-curve-side lab-side');
    row.style.setProperty('--kc', e.color);
    for (const [name, v] of Object.entries(vars)) row.style.setProperty(name, v);
    side.append(el('strong', '', e.name), el('span', '', 'Nur dieses Stück'));
    row.append(side, view);
    grid.row.append(row);
  }

  // Die Welle dahinter: der Klang, bevor er in den Effekt hineingeht.
  drawLane() {
    const canvas = this.laneCanvas, wave = this.lane && this.host.wave(this.lane.i), w = canvas?.parentNode.clientWidth;
    if (canvas && wave && w) drawWave(canvas, wave.data, BEFORE_COLOR, { w, h: LANE_H, length: wave.length, peak: 1 });
  }
}
