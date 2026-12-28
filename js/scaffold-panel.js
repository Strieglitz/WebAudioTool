// Song-Gerüst, die Anzeige: das Fenster zum Einfügen und die Leiste unter der Zeitleiste mit den Hinweisen.

import { STYLES } from './reference-data.js';
import { sectionAt, sectionColor } from './sections.js';
import { barBehind, hasScaffold, isEmpty, partsOf, planOf, planSounds, planStep } from './scaffold.js';

const el = (tag, className, text) => {
  const n = document.createElement(tag);
  if (className) n.className = className;
  if (text != null) n.textContent = text;
  return n;
};
const button = (className, text, title, onClick) => {
  const b = el('button', className, text);
  b.type = 'button';
  if (title) b.title = title;
  b.addEventListener('click', onClick);
  return b;
};
const minutes = (bars, tempo) => {
  const s = Math.round((bars * 4 * 60) / tempo);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

// onInsert(style, { short, from }), onRemove(): alle Abschnitte aus dem Gerüst weg.
export class ScaffoldPanel {
  constructor({ dialog, getSong, onInsert, onRemove }) {
    Object.assign(this, { dialog, getSong, onInsert, onRemove });
    this.style = STYLES.find((s) => s.id === 'hardtech') || STYLES[0];
    this.short = true;
    dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });
  }

  open() {
    const song = this.getSong();
    // Eigene Abschnitte bleiben von allein: Dann geht es dahinter los.
    this.behind = song.sections.length > 0 && !hasScaffold(song);
    this._build();
    this.dialog.showModal();
  }

  _build() {
    const { dialog, style, short } = this, song = this.getSong();
    const again = (change, sel) => () => { Object.assign(this, change); this._build(); dialog.querySelector(sel)?.focus(); };
    dialog.style.setProperty('--c', style.color);

    const head = el('div', 'kit-head');
    const close = button('btn ghost small', '✕', 'Schließen (Esc)', () => dialog.close());
    close.setAttribute('aria-label', 'Song-Gerüst schließen');
    head.append(el('h2', '', 'Song-Gerüst'), close);

    const tabs = el('div', 'plan-tabs');
    for (const s of STYLES) {
      const tab = button('btn plan-tab', s.name, s.text, again({ style: s }, '.plan-tab.on'));
      tab.style.setProperty('--c', s.color);
      tab.classList.toggle('on', s === style);
      tab.setAttribute('aria-pressed', String(s === style));
      tabs.append(tab);
    }

    const parts = partsOf(style, short), empty = isEmpty(song), tempo = empty ? style.bpm : song.tempo;
    const blocks = el('div', 'ref-blocks');
    for (const { part, bars } of parts) {
      const b = el('div', 'ref-block');
      b.style.setProperty('--sc', sectionColor(part));
      b.style.flexGrow = bars;
      b.style.height = `${35 + part.energy * 65}%`;
      b.title = part.text;
      b.append(el('strong', '', part.name), el('span', '', `${bars} Takte`));
      blocks.append(b);
    }

    const choice = (label, options) => {
      const row = el('div', 'plan-choice');
      row.setAttribute('role', 'group');
      row.setAttribute('aria-label', label);
      row.append(el('span', 'muted', label), ...options.map(([key, value, text]) => {
        const b = button('btn small', text, '', again({ [key]: value }, `[data-pick="${key}-${value}"]`));
        b.dataset.pick = `${key}-${value}`;
        b.classList.toggle('active', this[key] === value);
        b.setAttribute('aria-pressed', String(this[key] === value));
        return b;
      }));
      return row;
    };
    const length = (half) => minutes(partsOf(style, half).reduce((sum, p) => sum + p.bars, 0), tempo);
    const rows = [choice('Länge', [['short', true, `Kurz · ${length(true)}`], ['short', false, `Lang · ${length(false)}`]])];
    const behind = barBehind(song);
    if (behind) rows.push(choice('Wohin', [['behind', false, 'Ab Takt 1'], ['behind', true, `Dahinter, ab Takt ${behind + 1}`]]));
    const from = behind && this.behind ? behind : 0;

    const lost = song.sections.filter((s) => s.from >= from).length;
    const notes = [empty ? `Das Tempo wird auf ${style.bpm} BPM gestellt.` : `Deine Bausteine und dein Tempo (${song.tempo} BPM) bleiben, wie sie sind.`];
    if (lost) notes.push(lost === 1 ? 'Der Abschnitt, der jetzt dort liegt, wird ersetzt.' : `Die ${lost} Abschnitte, die jetzt dort liegen, werden ersetzt.`);

    const foot = el('div', 'plan-foot');
    foot.append(button('btn play plan-insert', 'Einfügen', '', () => { dialog.close(); this.onInsert(style, { short, from }); }));
    if (hasScaffold(song)) foot.append(button('btn danger', 'Gerüst entfernen', 'Alle Abschnitte aus dem Gerüst löschen. Bausteine und eigene Abschnitte bleiben.', () => { dialog.close(); this.onRemove(); }));

    dialog.replaceChildren(head,
      el('p', 'muted', 'Leere Abschnitte als Starthilfe. In jedem steht, was dort typischerweise spielt. Du kannst alles verschieben, umbenennen und löschen.'),
      tabs, blocks, ...rows, el('p', 'plan-note', notes.join(' ')), foot);
  }
}

// Leiste mit den Hinweisen zu dem Abschnitt, in dem der Startpunkt steht oder der gerade läuft.
// onListen(id): Sound anspielen, onReference(plan): dort nachhören, onHide(): keine Hinweise mehr.
export class PlanBar {
  constructor({ root, getSong, onListen, onReference, onHide }) {
    Object.assign(this, { root, getSong, onListen, onReference, onHide });
  }

  // Wird beim Abspielen in jedem Bild gerufen und baut deshalb nur neu, wenn sich etwas geändert hat.
  show(bar) {
    const { sections } = this.getSong();
    const here = sectionAt(this.getSong(), bar), next = here && sections[sections.indexOf(here) + 1];
    const key = sections.some((s) => s.plan) && JSON.stringify([here, next].map((s) => s && [s.name, s.color, s.plan]));
    if (key === this.key) return;
    this.key = key;
    this.root.hidden = !key || !hasScaffold(this.getSong());
    if (!this.root.hidden) this._build(here, next);
  }

  _build(here, next) {
    const plan = planOf(here);
    const hide = button('mini-btn', '✕', 'Hinweise ausblenden, die Abschnitte bleiben. Strg+Z holt sie zurück.', this.onHide);
    hide.setAttribute('aria-label', 'Hinweise ausblenden');
    const top = el('div', 'plan-top');
    this.root.style.setProperty('--sc', here ? sectionColor(here) : '#3a4152');
    if (!plan) {
      top.append(el('span', 'muted', 'Zu dieser Stelle gibt es keinen Hinweis. Klick ins Lineal über einem Abschnitt aus dem Gerüst.'), hide);
      this.root.replaceChildren(top);
      return;
    }
    const listen = button('btn small', 'In der Referenz anhören', `Öffnet ${plan.style.name} in der Referenz und spielt dort „${plan.part.name}“`, () => this.onReference(plan));
    top.append(el('strong', 'plan-name', here.name), el('span', 'plan-text', plan.part.text), listen, hide);

    const sounds = planSounds(plan), chips = el('div', 'plan-chips');
    const group = (label, list, className, title) => {
      if (!list.length) return;
      chips.append(el('span', 'muted', label), ...list.map((s) => {
        const chip = button(`plan-chip ${className}`, s.name, title, () => this.onListen(s.id));
        chip.dataset.id = s.id;
        chip.draggable = true;
        chip.style.setProperty('--c', s.color);
        return chip;
      }));
    };
    group('Spielt', sounds.filter((s) => s.on), 'on', 'Klicken: anhören · In die Zeitleiste ziehen: einsetzen');
    group('Bleibt weg', sounds.filter((s) => !s.on), 'off', 'Hier eher weglassen. Klicken: anhören');
    this.root.replaceChildren(top, chips);

    const after = planOf(next);
    if (!after) return;
    const { add, drop } = planStep(plan, after);
    const line = el('div', 'plan-next');
    const name = el('strong', '', next.name);
    name.style.color = sectionColor(next);
    line.append(el('span', 'muted', 'Als Nächstes'), name,
      el('span', '', [add.length && `dazu: ${add.join(', ')}`, drop.length && `raus: ${drop.join(', ')}`].filter(Boolean).join(' · ') || 'gleiche Sounds'));
    this.root.append(line);
  }
}
