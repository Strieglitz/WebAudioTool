// Fenster „Sound-Labor“: ein Sound hinein, Effekte zu einer Kette stapeln, als neuen Sound speichern. Gerechnet wird in lab-fx.js.
// Links das Regal mit allen Effekten, rechts der Klang, die Kette und für einen Effekt sein Verlauf: wo im Sound er wirkt.
// Gespeicherte Labor-Sounds öffnen mit ihrer Kette, jeder Regler lässt sich weiter ändern.

import { PAD, cutGrips, drawCut } from './cut-grips.js';
import { cleanCut } from './fx.js';
import { curveLane, miniCurve } from './fx-curve.js';
import { LAB_BY_ID, LAB_FX, LAB_PRESETS, LabRun, SPOTS, cleanLab, cutLab, knobValue, newLink, polished, randomChain } from './lab-fx.js';
import { drawWave } from './preview.js';
import { NAME_MAX, freeName } from './samples.js';
import { SlicePanel } from './slice-panel.js';
import { combineTunes } from './tune.js';

const DRAFT = 'lab_draft';  // Kennung, unter der der Klang läuft, solange das Fenster offen ist
const RAW_COLOR = '#4a5268', BEFORE_COLOR = '#8a93a8';
const WAVE_H = 130, LANE_H = 96, SHELF_W = 72;
const PEEK_SEC = 2.5;       // so viel vom Klang zeigen die kleinen Bilder im Regal
const STEPS_PER_BAR = 16;
const TEXT_KEYS = 'input:not([type=range]):not([type=checkbox]), select, textarea'; // hier gehört die Leertaste dem Feld
const SLICES = 'slices';    // so heißt die Schleife mit den zerschnittenen Stücken
const TONES = [[2, '½ Beat'], [4, '1 Beat'], [8, '2 Beats'], [16, '1 Takt']];

// Wo wirkt der Effekt? Fertige Verläufe zum Anklicken, Stellen als Anteil vom Klang.
const SHAPES = [
  ['Erste Hälfte', 'Nur vorne', [[0, 1], [0.5, 1], [0.53, 0], [1, 0]]],
  ['Zweite Hälfte', 'Nur hinten', [[0, 0], [0.47, 0], [0.5, 1], [1, 1]]],
  ['Wird mehr', 'Von aus bis ganz stark', [[0, 0], [1, 1]]],
  ['Wird weniger', 'Von ganz stark bis aus', [[0, 1], [1, 0]]],
];
const PARTS = [['Erste Hälfte', [0, SPOTS / 2]], ['Mitte', [SPOTS / 4, (SPOTS * 3) / 4]], ['Zweite Hälfte', [SPOTS / 2, SPOTS]]];

const el = (tag, className = '', text = '') => {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text) e.textContent = text;
  return e;
};
const button = (className, text, title, onClick) => {
  const b = el('button', className, text);
  b.type = 'button';
  b.title = title;
  b.addEventListener('click', onClick);
  return b;
};
const seconds = (sec) => sec.toFixed(1).replace('.', ',') + ' s';

export class LabPanel {
  // getSources(): [{ group, items: [{ key, name }] }], loadSource(key, Tonlänge in Steps): { key, name, color, raw, tonal } oder wirft einen Fehler.
  constructor({ dialog, sound, player, getTempo, getBaustein, getSources, loadSource, onSave, onSlices, onShare, onLeave }) {
    Object.assign(this, { dialog, sound, player, getTempo, getBaustein, getSources, loadSource, onSave, onSlices, onShare, onLeave });
    this.draft = null;     // angefangen, aber nicht gespeichert: { src, chain, cut }
    this.withBeat = false;
    this.tone = 4;
    this.onKey = (e) => this._key(e);
    dialog.addEventListener('close', () => this._closed());
    dialog.addEventListener('pointerdown', (e) => {
      const r = dialog.getBoundingClientRect();
      if (e.target === dialog && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)) dialog.close();
    });
    window.addEventListener('resize', () => { if (dialog.open && this.stages) { this._draw(); this._drawChain(); this._openLane(); this.slices?.draw(); } });
  }

  // key: Sound oder Baustein, der hinein soll. Fehlt er, geht es mit dem Angefangenen weiter.
  async open(key) {
    this.sound.ensure(); // Das erste Mal braucht der Browser einen Moment, bis Klang kommt.
    this.player.stop();
    const { draft } = this;
    if (draft && (!key || draft.src.key === key)) { this._enter(draft.src, draft.chain, undefined, draft.cut); return; }
    const src = await this.loadSource(key || 'sound:kick', this.tone);
    this._enter(src, []);
  }

  // Gespeicherten Labor-Sound ändern. raw: seine Klang-Datei ohne Effekte.
  edit(meta, raw) {
    this.player.stop();
    const { from, chain, cut } = cleanLab(meta.lab);
    this._enter({ name: from || meta.name, color: meta.color, raw }, chain, meta, cut);
  }

  _enter(src, chain, meta = undefined, cut = undefined) {
    this._silence();
    Object.assign(this, { src, chain, cut, meta, history: [], stages: null, full: null, out: null, lane: null, ghost: null, saving: false, slices: null });
    this.saved = { chain, cut };
    this.opened = JSON.stringify(this.saved);
    this.run = new LabRun(src.raw, this.getTempo());
    this._build();
    if (!this.dialog.open) this.dialog.showModal();
    window.addEventListener('keydown', this.onKey, true);
    this._chainChanged();
  }

  _closed() {
    window.removeEventListener('keydown', this.onKey, true);
    this._silence();
    if (!this.meta && !this.done && (this.chain.length || this.cut)) { this.draft = { src: this.src, chain: this.chain, cut: this.cut }; if (!this.sliced) this.onLeave(); }
    this.done = this.sliced = false;
    this.run = this.stages = this.full = this.out = this.slices = null;
  }

  _silence() {
    if (this.player.mode === 'loop') this.player.stop();
    this.voice?.stop(0);
    this.voice = null;
    cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  // Solange das Fenster offen ist, gelten die Tastenkürzel vom Rest des Tools nicht.
  _key(e) {
    e.stopPropagation();
    if (e.target.closest?.(TEXT_KEYS)) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); this._undo(); return; }
    const grip = this.full && this.grips.find((g) => g.el === e.target);
    if (grip && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      e.preventDefault();
      grip.move(grip.ms + grip.dir * (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 100 : 10));
      this._commit();
      return;
    }
    if (this.slices?.key(e)) return;
    if (e.key !== ' ') return;
    e.preventDefault();
    if (!e.repeat) this._toggleLoop();
  }

  // ---------- Aufbau ----------

  _build() {
    const { dialog, meta, src } = this;
    dialog.innerHTML = `
      <div class="kit-head"><h2></h2>
        <button class="btn ghost small kit-close" type="button" title="Schließen (Esc)" aria-label="Schließen">✕</button></div>
      <div class="lab-body">
        <aside class="lab-shelf" aria-label="Effekte">
          <h3>Effekte</h3>
          <p class="kit-tip">► probehören. Klick auf den Namen: in die Kette. Grau ist vorher, Farbe nachher.</p>
        </aside>
        <div class="lab-main">
          <div class="kit-listen lab-in">
            <label>Rein <select class="btn small lab-src" aria-label="Welcher Sound soll ins Labor?"></select></label>
            <label class="lab-tone">Ton <select class="btn small" title="So lange wird der Ton gehalten"></select></label>
            <span class="muted lab-from"></span>
          </div>
          <div class="kit-view lab-wave"><canvas title="Klicken: anhören"></canvas><span class="rec-label"></span><div class="sound-playhead" hidden></div></div>
          <p class="kit-tip lab-cut-tip">Grüne Griffe: links und rechts abschneiden. Weiße Punkte: ein- und ausfaden. Das passiert ganz am Schluss, nach allen Effekten.
            <button class="btn small ghost lab-uncut" type="button" title="Nichts abschneiden, keine Fades">Ganzer Sound</button></p>
          <div class="kit-listen">
            <button class="btn lab-play" type="button">► Anhören</button>
            <button class="btn ghost lab-plain" type="button" title="Zum Vergleichen: ohne Effekte">► Original</button>
            <button class="btn kit-loop" type="button" title="Läuft im Tempo durch. Änderungen hörst du sofort. (Leertaste)"></button>
            <button class="btn kit-beat" type="button" title="Dasselbe mit Kick und Hi-Hat dazu"></button>
            <button class="btn ghost lab-slice" type="button" aria-expanded="false" title="In Wörter oder Stücke teilen, jedes auf eigene Steps legen und einen Baustein daraus machen">Zerschneiden</button>
          </div>
          <div class="lab-slices" hidden></div>
          <div class="lab-scale"><span>Höher und tiefer vorhören</span><div class="lab-keys" role="group" aria-label="Höher und tiefer vorhören"></div>
            <p class="kit-tip">Nur zum Reinhören, hier stellst du nichts ein. Im Baustein hat der fertige Sound unter „Töne“ seine Tonleiter, dort setzt du die Höhen.</p></div>
          <div class="kit-starts"><span class="muted">Fertige Ketten</span></div>
          <div class="lab-chain"></div>
          <div class="lab-lane" hidden></div>
        </div>
      </div>
      <form class="kit-save">
        <label>Name <input class="kit-name" type="text" maxlength="${NAME_MAX}" spellcheck="false" autocomplete="off"></label>
        <label class="kit-use"><input type="checkbox" checked><span></span></label>
        <button class="btn kit-store" type="submit"></button>
        <button class="btn ghost kit-copy" type="button">Als neuen Sound speichern</button>
        <button class="btn ghost lab-again" type="button" title="Speichern und das Ergebnis gleich als neuen Ausgangs-Sound nehmen, mit leerer Kette">Speichern und noch mal rein</button>
        <button class="btn ghost kit-share" type="button" title="Alle Werte dieses Sounds als Text, um Claude im Chat danach zu fragen">Für Claude</button>
        <span class="rec-problem" role="status"></span>
      </form>`;
    const $ = this.$ = (sel) => dialog.querySelector(sel);
    $('h2').textContent = meta ? `Sound-Labor: „${meta.name}“ ändern` : 'Sound-Labor';
    $('.kit-close').addEventListener('click', () => dialog.close());
    this._buildSource();
    this._buildShelf();

    $('.lab-play').addEventListener('click', () => this._play());
    $('.lab-wave canvas').addEventListener('click', () => this._play());
    this.grips = cutGrips({
      view: $('.lab-wave'),
      get: () => this.cut || {},
      seconds: () => this.full?.buffer.duration || 0,
      span: () => this.shownSeconds,
      set: (change) => this._setCut({ ...this.cut, ...change }),
      commit: () => this._commit(),
      reset: (key) => { this._setCut({ ...this.cut, [key]: undefined }); this._commit(); },
    });
    $('.lab-uncut').addEventListener('click', () => { this._setCut(undefined); this._commit(); });
    $('.lab-plain').addEventListener('click', () => this._playOnce(src.raw, 'plain'));
    this.loopBtns = [
      { btn: $('.kit-loop'), text: '⟳ Loopen', withBeat: false },
      { btn: $('.kit-beat'), text: '⟳ Mit Beat loopen', withBeat: true },
    ];
    for (const { btn, withBeat } of this.loopBtns) btn.addEventListener('click', () => this._toggleLoop(withBeat));
    this._paintLoops();
    $('.lab-slice').addEventListener('click', () => this._toggleSlices());
    for (let p = -12; p <= 12; p++) {
      const text = p ? `${p > 0 ? '+' : '−'}${Math.abs(p)}` : '0';
      const key = button(p % 12 ? '' : 'root', p % 12 ? '' : text, p ? text : 'Grundton', () => this.out && this._playOnce(this.out.buffer, 'key', p, this.out.from));
      key.setAttribute('aria-label', p ? text : 'Grundton');
      $('.lab-keys').append(key);
    }

    const start = (name, title, chain) => $('.kit-starts').append(button('btn small', name, title, () => this._set(chain())));
    $('.kit-starts').append(button('btn small lab-polish', 'Stimme aufpolieren', 'Rauschen weg und Kompressor vorne in die Kette, passend zu deiner Aufnahme eingestellt. Danach greifen die anderen Effekte besser',
      () => this._set(polished(this.chain, this.run.start.sides))));
    start('Leer', 'Alle Effekte weg', () => []);
    for (const p of LAB_PRESETS) start(p.name, `Kette: ${p.chain().map((l) => LAB_BY_ID[l.id].name).join(', ')}`, p.chain);
    start('Zufall', 'Eine zufällige Kette. Einfach öfter klicken, bis etwas Gutes kommt.', randomChain);
    this.undoBtn = button('btn small', '↶ Zurück', 'Letzte Änderung zurücknehmen (Strg+Z)', () => this._undo());
    $('.kit-starts').append(this.undoBtn);
    this._listenChain($('.lab-chain'));

    $('.kit-name').value = meta ? meta.name : freeName(`Labor-${src.name}`.slice(0, NAME_MAX));
    const b = this.getBaustein(), offer = !!b && !(meta && b.instruments.includes(meta.id)) && src.key !== `baustein:${b.id}`;
    $('.kit-use').hidden = !offer;
    if (offer) $('.kit-use span').textContent = `gleich in den Baustein „${b.name}“`;
    const use = () => offer && $('.kit-use input').checked;
    $('.kit-store').textContent = meta ? 'Änderungen speichern' : 'Als neuen Sound speichern';
    $('.kit-store').title = meta ? 'Gilt überall, wo du den Sound benutzt, auch in anderen Songs' : 'Kommt in die Bibliothek unter „Eigene Sounds“';
    $('.kit-copy').hidden = !meta;
    $('.kit-copy').title = `„${meta?.name}“ bleibt, wie er ist`;
    $('.kit-save').addEventListener('submit', (e) => { e.preventDefault(); this._save(meta?.id, use()); });
    $('.kit-copy').addEventListener('click', () => this._save(undefined, use()));
    $('.lab-again').addEventListener('click', () => this._save(meta?.id, false, true));
    $('.kit-share').addEventListener('click', () => this._share());
  }

  _buildSource() {
    const { $, meta, src } = this;
    $('.lab-src').parentNode.hidden = !!meta;
    $('.lab-from').textContent = meta ? `gemacht aus „${src.name}“` : src.key.startsWith('baustein:') ? 'Der ganze Baustein, im Tempo von jetzt' : '';
    if (meta) { $('.lab-tone').hidden = true; return; }
    const select = $('.lab-src');
    const groups = this.getSources();
    if (!groups.some((g) => g.items.some((x) => x.key === src.key))) groups.unshift({ group: 'Gerade drin', items: [src] });
    for (const { group, items } of groups) {
      const box = el('optgroup');
      box.label = group;
      box.append(...items.map((x) => new Option(x.name, x.key, false, x.key === src.key)));
      select.append(box);
    }
    select.addEventListener('change', () => this._swapSource(select.value));
    const tone = $('.lab-tone select');
    $('.lab-tone').hidden = !src.tonal;
    tone.append(...TONES.map(([steps, name]) => new Option(name, steps, false, steps === this.tone)));
    tone.addEventListener('change', () => { this.tone = Number(tone.value); this._swapSource(src.key); });
  }

  // Anderer Sound in dieselbe Kette.
  async _swapSource(key) {
    const { chain, cut } = this, before = this.src.key;
    this.$('.rec-problem').textContent = '';
    try {
      const src = await this.loadSource(key, this.tone);
      if (!this.dialog.open || this.chain !== chain) return;
      this._enter(src, chain, undefined, key === before ? cut : undefined); // andere Länge, anderer Schnitt
      this._hear();
    } catch (err) {
      if (!this.dialog.open) return;
      this.$('.lab-src').value = this.src.key;
      this.$('.rec-problem').textContent = err.message;
    }
  }

  _buildShelf() {
    const shelf = this.$('.lab-shelf');
    let group = '';
    this.shelf = LAB_FX.map((e) => {
      if (e.group !== group) shelf.append(el('h4', '', group = e.group));
      const row = el('div', 'lab-fx');
      row.dataset.id = e.id;
      row.draggable = true;
      row.style.setProperty('--kc', e.color);
      const add = button('lab-add', '', 'An die Kette hängen. Oder an eine Stelle in der Kette ziehen', () => this._add(e.id));
      const name = el('strong', '', e.name);
      add.append(name, el('small', '', e.tip));
      if (e.isNew) name.after(el('span', 'lab-new', 'neu'));
      const canvas = el('canvas');
      canvas.addEventListener('click', () => this._add(e.id));
      const listen = button('lab-try', '►', 'Probehören, ohne ihn zu nehmen', () => this._try(e.id));
      listen.setAttribute('aria-label', `${e.name} probehören`);
      row.append(listen, add, canvas);
      row.addEventListener('pointerenter', (ev) => { if (ev.pointerType === 'mouse' && !ev.buttons) this._showGhost(e.id); });
      row.addEventListener('pointerleave', () => this._showGhost(null));
      row.addEventListener('dragstart', (ev) => { this.dragged = { id: e.id }; ev.dataTransfer.setData('text/plain', e.name); ev.dataTransfer.effectAllowed = 'copy'; });
      row.addEventListener('dragend', () => this._dropDone());
      shelf.append(row);
      return { e, canvas };
    });
  }

  // ---------- Kette ----------

  // Neue Kette, als eigener Schritt für „Zurück“.
  _set(chain) {
    this.history.push(this.saved);
    this.chain = chain;
    this.saved = { chain, cut: this.cut };
    this._chainChanged();
    this._hear();
  }

  _add(id, at = this.chain.length) {
    this.ghost = null;
    this._set([...this.chain.slice(0, at), newLink(id), ...this.chain.slice(at)]);
  }

  _undo() {
    if (!this.history.length) return;
    this.saved = this.history.pop();
    Object.assign(this, this.saved);
    this._chainChanged();
    this._hear();
  }

  // Ein Glied ändern, während noch gezogen wird. Nach dem Loslassen kommt _commit().
  _tweak(i, change) {
    this.chain = this.chain.map((l, k) => (k === i ? { ...l, ...change } : l));
    this._markCards();
    this._render();
  }

  // Schnitt und Fades ändern. Die Effekte bleiben gleich, deshalb geht das sofort.
  _setCut(cut) {
    if (!this.full) return;
    this.cut = cleanCut(cut);
    this._trim();
    this._draw();
  }

  _trim() {
    this.out = cutLab(this.full, this.cut);
    this._swap();
    // Beim Ziehen an einem Regler kommen viele Stände hintereinander, zerschnitten wird der letzte.
    clearTimeout(this.sliceTimer);
    if (this.slices) this.sliceTimer = setTimeout(() => { if (this.slices && this.out) this.slices.load(this.out.buffer); }, 150);
  }

  // ---------- Zerschneiden (siehe slice-panel.js) ----------

  _toggleSlices() {
    const root = this.$('.lab-slices'), open = !this.slices;
    if (open && !this.out) return;
    if (this.player.mode === 'loop' && this.withBeat === SLICES) this.player.stop();
    this.loopBtns = this.loopBtns.filter((x) => x.withBeat !== SLICES);
    root.hidden = !open;
    this.$('.lab-slice').classList.toggle('active', open);
    this.$('.lab-slice').setAttribute('aria-expanded', String(open));
    this.slices = open ? new SlicePanel({
      root, getTempo: this.getTempo,
      play: (buffer) => { if (this.player.mode === 'loop') this.player.stop(); this._piece(buffer, this.sound.now); },
      onMake: (plan) => this._makeSlices(plan),
      onClose: () => this._toggleSlices(),
    }) : null;
    if (!open) { root.replaceChildren(); return; }
    this.loopBtns.push({ btn: this.slices.loop, text: '⟳ Pattern loopen', withBeat: SLICES });
    this.slices.loop.addEventListener('click', () => this._toggleLoop(SLICES));
    this._paintLoops();
    this.slices.load(this.out.buffer);
  }

  // Ein Stück abspielen. Jedes neue löst das vorige ab. len: höchstens so viele Steps.
  _piece(buffer, time, len) {
    this.voice?.stop(time);
    this.playing = 'piece';
    cancelAnimationFrame(this.raf); // der Strich oben gehört zum ganzen Klang
    this.raf = 0;
    this.$('.lab-wave .sound-playhead').hidden = true;
    this.voice = this.sound.playBuffer(DRAFT, buffer, time, 0, this.meta?.tune);
    if (len) this.voice.stop(time + len * this.player.secPerStep);
  }

  async _makeSlices(plan) {
    const problem = this.$('.rec-problem');
    problem.textContent = '';
    if (!await this.rendered) return;
    try {
      const name = this.meta?.name || this.src.name;
      await this.onSlices({ ...plan, name, tune: this.meta?.tune });
      this.sliced = true; // die Meldung über den neuen Baustein soll stehen bleiben
      this.dialog.close();
    } catch (err) { problem.textContent = err.message; }
  }

  _commit() {
    const now = { chain: this.chain, cut: this.cut };
    if (JSON.stringify(now) !== JSON.stringify(this.saved)) this.history.push(this.saved);
    this.saved = now;
    this.undoBtn.disabled = !this.history.length;
    this._hear();
  }

  _chainChanged() {
    const box = this.$('.lab-chain');
    if (this.lane !== null && !this.chain[this.lane]) this.lane = null;
    this.undoBtn.disabled = !this.history.length;
    box.replaceChildren(...this.chain.map((l, i) => this._card(l, i)));
    if (!this.chain.length) box.append(el('p', 'lab-empty', 'Noch kein Effekt. Klick im Regal auf einen Namen oder zieh ihn hierher.'));
    this._openLane();
    this._markCards();
    this._render();
  }

  _card(link, i) {
    const e = LAB_BY_ID[link.id];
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
    sw.addEventListener('change', () => this._set(this.chain.map((l, k) => (k === i ? { ...l, off: sw.checked ? undefined : 1 } : l))));
    head.append(sw, el('strong', '', `${i + 1}. ${e.name}`));
    const view = el('div', 'lab-mini');
    view.append(el('canvas'));
    card.append(head, view);
    for (const key of ['a', 'b']) {
      const row = el('label', 'kit-knob'), value = el('output', '', knobValue(link, key)), input = el('input');
      input.type = 'range';
      [input.min, input.max, input.value] = ['0', key === 'a' && e.id === 'pitch' ? '24' : '100', '0'];
      const scale = Number(input.max);
      input.value = String(Math.round(link[key] * scale));
      input.setAttribute('aria-label', `${e.name}: ${e[key][0]}`);
      input.addEventListener('input', () => {
        const v = Number(input.value) / scale;
        this._tweak(i, { [key]: v });
        value.textContent = knobValue(this.chain[i], key);
        input.setAttribute('aria-valuetext', value.textContent);
      });
      input.addEventListener('change', () => this._commit());
      input.addEventListener('dblclick', () => { input.value = String(Math.round(e[key][1] * scale)); input.dispatchEvent(new Event('input')); this._commit(); });
      input.addEventListener('pointerup', () => input.blur()); // damit die Leertaste wieder abspielt
      row.title = 'Doppelklick: zurück auf den Startwert';
      row.append(el('span', '', e[key][0]), value, input);
      card.append(row);
    }
    const where = button('btn small ghost lab-where', '', 'Nur einen Teil vom Sound treffen', () => { this.lane = this.lane === i ? null : i; this._openLane(); this._drawChain(); });
    card.append(where);
    const tools = el('div', 'lab-tools');
    const tool = (text, title, off, chain) => {
      const b = button('mini-btn', text, title, () => this._set(chain()));
      b.setAttribute('aria-label', `${e.name}: ${title}`);
      b.disabled = off;
      tools.append(b);
    };
    const { chain } = this, without = () => chain.filter((_, k) => k !== i);
    const move = (to) => () => { const rest = without(); rest.splice(to, 0, link); return rest; };
    tool('←', 'Nach links', !i, move(i - 1));
    tool('→', 'Nach rechts', i === chain.length - 1, move(i + 1));
    tool('⧉', 'Noch einmal dahinter', false, () => [...chain.slice(0, i + 1), { ...link }, ...chain.slice(i + 1)]);
    tool('✕', 'Entfernen', false, without);
    card.append(tools);
    return card;
  }

  // Ziehen: aus dem Regal an eine Stelle oder innerhalb der Kette.
  _listenChain(box) {
    const clear = () => { for (const x of box.querySelectorAll('.before, .after')) x.classList.remove('before', 'after'); box.classList.remove('over'); };
    this._dropDone = () => { this.dragged = null; clear(); box.querySelector('.dragging')?.classList.remove('dragging'); };
    const spot = (e) => {
      const card = e.target.closest?.('.lab-card');
      if (!card) return { at: this.chain.length };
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
      if (dragged.id) { this._add(dragged.id, at); return; }
      const { i } = dragged;
      if (at === i || at === i + 1) return;
      const chain = this.chain.filter((_, k) => k !== i);
      chain.splice(at > i ? at - 1 : at, 0, this.chain[i]);
      this._set(chain);
    });
  }

  // ---------- Verlauf: wo im Sound wirkt der Effekt? ----------

  _openLane() {
    const box = this.$('.lab-lane'), i = this.lane, link = this.chain[i];
    box.hidden = !link;
    box.replaceChildren();
    this.laneView = null;
    if (!link) return;
    const e = LAB_BY_ID[link.id];
    box.style.setProperty('--kc', e.color);
    const head = el('div', 'kit-starts');
    head.append(el('strong', '', `Wo wirkt ${i + 1}. ${e.name}?`));
    const view = el('div', 'lab-lane-view'), canvas = el('canvas');
    view.append(canvas);
    if (e.cuts) this._partLane(head, view, i);
    else {
      const lane = curveLane({
        effect: { key: 'lab', color: e.color }, steps: SPOTS, vars: {}, shapes: SHAPES, plain: true,
        get: () => this.chain[i]?.curve || null, start: () => 1,
        set: (curve) => { this._tweak(i, { curve: curve ? cleanLab({ chain: [{ ...link, curve }] }).chain[0].curve : undefined }); lane.paint(); if (!curve) this._commit(); },
        done: () => this._commit(),
      });
      const side = lane.el.querySelector('.fx-curve-side');
      side.querySelector('.fx-curve-del').textContent = 'Ganzer Sound';
      head.append(...side.children);
      side.remove();
      view.append(lane.el);
    }
    head.append(button('btn small ghost lab-lane-close', '✕', 'Verlauf zuklappen', () => { this.lane = null; this._openLane(); this._drawChain(); }));
    box.append(head, view, el('p', 'kit-tip', e.cuts
      ? 'Grüne Griffe ziehen: Nur das Stück dazwischen ändert sich. Wird es länger oder kürzer, rückt der Rest nach.'
      : 'Oben wirkt der Effekt so stark wie sein Regler, unten gar nicht. Klicken setzt einen Punkt, Ziehen malt, Doppelklick löscht einen Punkt.'));
    this.laneView = canvas;
    this._drawLane();
  }

  _partLane(head, view, i) {
    const part = () => this.chain[i]?.part || [0, SPOTS];
    const place = () => {
      const [from, to] = part();
      grips[0].style.left = `${(from / SPOTS) * 100}%`;
      grips[1].style.left = `${(to / SPOTS) * 100}%`;
      shade.style.cssText = `left: ${(from / SPOTS) * 100}%; right: ${100 - (to / SPOTS) * 100}%`;
      grips.forEach((g, k) => { g.setAttribute('aria-valuenow', part()[k]); });
    };
    const set = (from, to) => {
      const whole = from <= 0 && to >= SPOTS;
      this._tweak(i, { part: whole ? undefined : [Math.max(0, from), Math.min(SPOTS, to)] });
      place();
    };
    for (const [name, [from, to]] of PARTS) head.append(button('btn small ghost', name, 'Nur dieses Stück', () => { set(from, to); this._commit(); }));
    head.append(button('btn small ghost', 'Ganzer Sound', 'Überall', () => { set(0, SPOTS); this._commit(); }));
    const shade = el('div', 'lab-part');
    const grips = ['start', 'end'].map((side, k) => {
      const grip = el('div', `kit-grip ${side}`);
      grip.tabIndex = 0;
      grip.setAttribute('role', 'slider');
      grip.setAttribute('aria-label', k ? 'Ende vom Stück' : 'Anfang vom Stück');
      grip.setAttribute('aria-valuemin', '0');
      grip.setAttribute('aria-valuemax', SPOTS);
      const move = (to) => {
        const now = part(), at = Math.round(to);
        if (k) set(now[0], Math.max(now[0] + 1, Math.min(SPOTS, at))); else set(Math.max(0, Math.min(now[1] - 1, at)), now[1]);
      };
      let held = false;
      grip.addEventListener('pointerdown', (e) => { if (e.button) return; e.preventDefault(); grip.focus(); grip.setPointerCapture(e.pointerId); held = true; });
      grip.addEventListener('pointermove', (e) => { if (held) { const r = view.getBoundingClientRect(); move(((e.clientX - r.left) / r.width) * SPOTS); } });
      const drop = () => { if (held) { held = false; this._commit(); } };
      grip.addEventListener('pointerup', drop);
      grip.addEventListener('pointercancel', drop);
      grip.addEventListener('keydown', (e) => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        e.preventDefault();
        move(part()[k] + (e.key === 'ArrowLeft' ? -1 : 1));
        this._commit();
      });
      return grip;
    });
    view.append(shade, ...grips);
    place();
  }

  // ---------- Rechnen ----------

  // Beim Ziehen zählt nur der neueste Stand, der Rest fällt weg. rendered wird true, wenn dieser Stand fertig ist.
  _render() {
    const { run, chain } = this;
    const current = () => this.run === run && this.chain === chain;
    const before = this.working;
    this.rendered = this.working = (async () => {
      await before;
      if (!current()) return false;
      const stages = await run.stages(chain, () => !current());
      if (!stages || !current()) return false;
      this.stages = stages;
      this.full = run.finish(stages.at(-1));
      this._trim();
      this._draw();
      this._drawChain();
      this._drawLane();
      this._drawShelf();
      return true;
    })().catch((err) => { console.error(err); return false; });
  }

  // Nach einer Änderung einmal vorspielen. Läuft schon etwas, hat _swap den neuen Klang längst hineingenommen.
  _hear() {
    if (this.player.playing) return;
    this.rendered.then((ok) => { if (ok && !(this._sounding() && this.playing === 'out')) this._play(); });
  }

  // ---------- Abspielen ----------

  _sounding() { return !!this.voice && this.voice.end > this.sound.now; }

  // from: so viele Sekunden fehlen vorne, damit der Strich an der richtigen Stelle läuft.
  _start(buffer, what, time, pitch, from = 0) {
    this.voice?.stop(time);
    this.playing = what;
    this.voiceFrom = from;
    this.voice = this.sound.playBuffer(DRAFT, buffer, time, 0, combineTunes(this.meta?.tune, pitch ? { pitch } : undefined));
    this._follow(buffer);
  }

  _play(time = this.sound.now) { if (this.out) this._start(this.out.buffer, 'out', time, undefined, this.out.from); }

  _playOnce(buffer, what, pitch, from) {
    if (this.player.mode === 'loop') this.player.stop();
    this._start(buffer, what, this.sound.now, pitch, from);
  }

  async _try(id) {
    const { run, chain } = this;
    const stages = await run.stages([...chain, newLink(id)]);
    if (this.run !== run) return;
    const { buffer, from } = cutLab(run.finish(stages.at(-1)), this.cut);
    this._playOnce(buffer, 'try', undefined, from);
  }

  // Klingt gerade der Sound, geht es an derselben Stelle mit den neuen Effekten weiter.
  _swap() {
    if (!this._sounding() || this.playing !== 'out') return;
    const at = Math.max(this.sound.now, this.voice.start), offset = Math.max(0, (at - this.voice.start) * this.voice.rate + this.voiceFrom - this.out.from);
    this.voice.stop(at);
    this.voiceFrom = this.out.from;
    this.voice = offset < this.out.buffer.duration - 0.02 ? this.sound.playBuffer(DRAFT, this.out.buffer, at, offset, this.meta?.tune) : null;
  }

  // Schleife im Tempo des Songs, auf ganze Takte aufgerundet. Kurze Sounds kommen auf jeden Beat. Hall und Echo klingen in die nächste Runde.
  _toggleLoop(withBeat = this.withBeat) {
    if (this.player.mode === 'loop' && this.withBeat === withBeat) { this.player.stop(); return; }
    this.withBeat = withBeat;
    if (this.player.mode !== 'loop') {
      let next = 0;
      this.player.playLoop((step, time) => {
        if (this.withBeat === SLICES) {
          next = 0;
          this.slices?.step(step, (buffer, len) => this._piece(buffer, time, len));
          if (step % 4 === 0) this.sound.play('kick', time, 0.7);
          return;
        }
        if (step >= next && step % 4 === 0 && this.out) {
          const beats = Math.max(1, Math.ceil(this.out.body / (this.player.secPerStep * 4) - 0.05));
          const every = beats <= 2 ? beats * 4 : Math.ceil(beats / 4) * STEPS_PER_BAR;
          if (step % Math.min(every, STEPS_PER_BAR) === 0) { this._play(time); next = step + every; }
        }
        if (!this.withBeat) return;
        if (step % 4 === 0) this.sound.play('kick', time);
        if (step % 4 === 2) this.sound.play('openhat', time, 0.5);
      });
    }
    this._paintLoops();
  }

  _paintLoops() {
    for (const { btn, text, withBeat } of this.loopBtns) {
      const on = this.player.mode === 'loop' && this.withBeat === withBeat;
      btn.textContent = on ? '■ Stopp' : text;
      btn.classList.toggle('active', on);
    }
  }

  // Wird auch gerufen, wenn das Abspielen woanders angehalten wurde.
  playStopped() {
    if (!this.dialog.open) return;
    this._paintLoops();
    this.voice?.stop(0);
    this.voice = null;
  }

  _follow() {
    if (this.raf) return;
    const head = this.$('.lab-wave .sound-playhead');
    const tick = () => {
      const { voice } = this;
      this.raf = 0;
      if (!voice || this.sound.now >= voice.end || !head.isConnected) { head.hidden = true; return; }
      const f = (this.voiceFrom + (this.sound.now - voice.start) * voice.rate) / this.shownSeconds;
      head.hidden = !(f >= 0 && f <= 1);
      head.style.left = PAD + f * (head.parentNode.clientWidth - 2 * PAD) + 'px';
      this.raf = requestAnimationFrame(tick);
    };
    tick();
  }

  // ---------- Bild ----------

  // Mit der Maus über einem Effekt im Regal: So würde es damit aussehen.
  async _showGhost(id) {
    if (this.ghost === id || !this.stages) return;
    this.ghost = id;
    const { run, chain } = this;
    if (!id) { this.ghostStage = null; this._draw(); return; }
    await new Promise((r) => setTimeout(r, 60)); // nur drübergefahren zählt nicht
    if (this.ghost !== id || this.run !== run) return;
    const stages = await run.stages([...chain, newLink(id)], () => this.ghost !== id || this.run !== run);
    if (!stages || this.ghost !== id || this.run !== run || this.chain !== chain) return;
    this.ghostStage = stages.at(-1);
    this._draw();
  }

  _draw() {
    if (!this.stages) return;
    const { $, run, out, src } = this, canvas = $('.lab-wave canvas'), w = $('.lab-wave').clientWidth - 2 * PAD;
    const ghost = this.ghost && this.ghostStage, e = ghost && LAB_BY_ID[this.ghost];
    const before = run.start.sides[0], after = (ghost || this.stages.at(-1)).sides[0];
    const length = Math.max(before.length, after.length), on = ghost || this.chain.some((l) => !l.off);
    this.shownSeconds = length / run.rate;
    drawWave(canvas, before, on ? RAW_COLOR : src.color || '#ffd166', { w, h: WAVE_H, length, peak: 1 });
    if (on) drawWave(canvas, after, e ? e.color : src.color || '#ffd166', { w, h: WAVE_H, length, peak: 1, keep: true });
    const beat = 60 / this.getTempo(), ctx = canvas.getContext('2d');
    for (let n = 1; n * beat < this.shownSeconds; n++) {
      ctx.fillStyle = n % 4 ? 'rgba(255, 255, 255, 0.13)' : 'rgba(255, 255, 255, 0.4)';
      ctx.fillRect((n * beat / this.shownSeconds) * w, 0, 1, WAVE_H);
    }
    const shown = ghost ? after.length / run.rate : this.full.buffer.duration;
    drawCut(ctx, this.grips, this.cut || {}, shown, (sec) => (sec / this.shownSeconds) * w, w, WAVE_H);
    $('.lab-uncut').style.visibility = this.cut ? '' : 'hidden';
    $('.lab-wave .rec-label').textContent = e ? `So sähe es mit „${e.name}“ aus` : `${on ? 'Mit Effekten, grau ist das Original' : 'Ohne Effekte'} · ${seconds(out.buffer.duration)} · Striche: Beats`;
    $('.lab-plain').disabled = !this.chain.length && !this.cut;
  }

  _drawChain() {
    this._markCards();
    if (!this.stages) return;
    this.$('.lab-chain').querySelectorAll('.lab-card').forEach((card, i) => {
      const link = this.chain[i], e = LAB_BY_ID[link.id], view = card.querySelector('.lab-mini');
      if (!this.stages[i + 1]) return; // gerade erst dazugekommen, wird noch gerechnet
      drawWave(view.querySelector('canvas'), this.stages[i + 1].sides[0], e.color, { w: view.clientWidth, h: 32, peak: 1 });
      view.querySelector('svg')?.remove();
      if (link.curve) view.append(miniCurve({}, link.curve));
    });
  }

  // Was an den Karten steht, sofort und nicht erst, wenn der Klang gerechnet ist.
  _markCards() {
    this.$('.lab-chain').querySelectorAll('.lab-card').forEach((card, i) => {
      const link = this.chain[i];
      const where = card.querySelector('.lab-where'), some = link.curve || link.part;
      where.textContent = some ? 'Wirkt: nur zum Teil' : 'Wirkt: ganzer Sound';
      where.classList.toggle('some', !!some);
      where.setAttribute('aria-expanded', String(this.lane === i));
      card.classList.toggle('picked', this.lane === i);
    });
  }

  _drawLane() {
    const canvas = this.laneView, stage = this.stages?.[this.lane];
    if (canvas && stage) drawWave(canvas, stage.sides[0], BEFORE_COLOR, { w: canvas.parentNode.clientWidth, h: LANE_H, peak: 1 });
  }

  // Die kleinen Bilder im Regal, eins nach dem anderen, damit nichts ruckelt.
  _drawShelf() {
    const { run, stages } = this, rest = [...this.shelf], stage = stages.at(-1);
    clearTimeout(this.shelfTimer);
    const next = () => {
      if (this.run !== run || this.stages !== stages || !rest.length) return;
      const { e, canvas } = rest.shift(), after = run.peek(stage, newLink(e.id), PEEK_SEC).sides[0];
      const before = stage.sides[0].subarray(0, Math.round(PEEK_SEC * run.rate)), size = { w: SHELF_W, h: 30, length: Math.max(before.length, after.length), peak: 1 };
      drawWave(canvas, before, RAW_COLOR, size);
      drawWave(canvas, after, e.color, { ...size, keep: true });
      this.shelfTimer = setTimeout(next, 10);
    };
    this.shelfTimer = setTimeout(next, 250);
  }

  // ---------- Speichern ----------

  _lab() { return cleanLab({ from: this.src.name, chain: this.chain, cut: this.cut }); }

  async _share() {
    if (!await this.rendered) return;
    const { meta } = this;
    this.sound.sampleBuffers[DRAFT] = this.out.buffer;
    this.onShare({ id: meta?.id, name: this.$('.kit-name').value.trim() || 'Labor-Sound', lab: this._lab(), tune: meta?.tune },
      { playId: DRAFT, tune: meta?.tune, unsaved: !meta || JSON.stringify({ chain: this.chain, cut: this.cut }) !== this.opened });
  }

  // again: danach gleich mit dem Ergebnis weitermachen.
  async _save(id, use, again = false) {
    if (this.saving) return;
    this.saving = true;
    const { meta, src } = this;
    let name = this.$('.kit-name').value.trim() || meta?.name || 'Labor-Sound';
    if (!id) name = freeName(name);
    this.$('.rec-problem').textContent = '';
    try {
      const saved = await this.onSave({ id, name, raw: src.raw, lab: this._lab(), use, tune: meta?.tune, copyOf: meta?.id, color: meta?.color || src.color });
      this.draft = null;
      if (again) this._enter(await this.loadSource(`sound:${saved.id}`, this.tone), []);
      else { this.done = true; this.dialog.close(); }
    } catch (err) {
      this.$('.rec-problem').textContent = err.message;
    }
    this.saving = false;
  }
}
