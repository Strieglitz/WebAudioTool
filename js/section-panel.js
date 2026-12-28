// Kleines Fenster unter einem Abschnitt: Name, Farbe, von hier abspielen, loopen, löschen.
// Jede Änderung gilt sofort.

import { COLORS } from './data.js';
import { replan } from './scaffold.js';
import { MAX_NAME, PRESETS, sectionColor, sectionText } from './sections.js';

export class SectionPanel {
  constructor({ root, getSong, getX, onChange, onPlay, onLoop, isLooping, onRemove }) {
    this.root = root;
    this.getSong = getSong;
    this.getX = getX; // Takt -> Pixel in der Zeitleiste
    this.onChange = onChange;
    this.isLooping = isLooping;
    this.section = null;

    const button = (className, text, title, fn) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = className;
      b.textContent = text;
      b.title = title;
      b.addEventListener('click', fn);
      return b;
    };
    const row = (className, ...children) => {
      const d = document.createElement('div');
      d.className = className;
      d.append(...children);
      return d;
    };

    this.input = document.createElement('input');
    this.input.type = 'text';
    this.input.maxLength = MAX_NAME;
    this.input.spellcheck = false;
    this.input.setAttribute('aria-label', 'Name des Abschnitts');
    this.input.addEventListener('input', () => { this.section.name = this.input.value.trim() || this.oldName; this._changed(); });

    this.info = document.createElement('div');
    this.info.className = 'muted section-info';

    this.swatches = COLORS.map((c) => {
      const b = button('swatch', '', 'Farbe', () => { this.section.color = c; this._changed(); });
      b.style.background = c;
      b.dataset.color = c;
      return b;
    });

    this.loopBtn = button('btn small', '', '', () => { const s = this.section; this.close(); onLoop(s); });

    root.append(
      this.input,
      row('section-names', ...PRESETS.map(([name]) => button('btn small', name, `„${name}“ nennen`, () => {
        this.section.name = name;
        replan(this.section, name);
        delete this.section.color; // die übliche Farbe zu diesem Namen
        this.input.value = name;
        this.input.focus();
        this._changed();
      }))),
      row('ed-colors', ...this.swatches),
      this.info,
      row('section-actions',
        button('btn small', '► Ab hier', 'Startpunkt hierher setzen und abspielen', () => { const s = this.section; this.close(); onPlay(s); }),
        this.loopBtn,
        button('btn small danger', 'Löschen', 'Nur die Beschriftung löschen. Die Bausteine bleiben.', () => { const s = this.section; this.close(); onRemove(s); })),
    );
    root.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' && !(e.key === 'Enter' && e.target === this.input)) return;
      e.preventDefault();
      e.stopPropagation(); // Esc soll nicht noch mehr schließen
      this.close();
    });
    document.addEventListener('pointerdown', (e) => { if (!root.contains(e.target)) this.close(); }, true);
  }

  open(section) {
    this.section = section;
    this.oldName = section.name;
    this.input.value = section.name;
    this.root.hidden = false;
    this._show();
    this.place();
    this.input.focus({ preventScroll: true });
    this.input.select();
  }

  close() {
    if (!this.section) return;
    this.section = null;
    this.root.hidden = true;
  }

  // Unter dem Anfang des Abschnitts, aber immer ganz im Bild.
  place() {
    if (!this.section) return;
    const max = this.root.parentElement.clientWidth - this.root.offsetWidth - 8;
    this.root.style.left = `${Math.max(8, Math.min(max, this.getX(this.section.from)))}px`;
  }

  _show() {
    const color = sectionColor(this.section);
    for (const b of this.swatches) b.classList.toggle('on', b.dataset.color === color);
    const on = this.isLooping(this.section);
    this.loopBtn.textContent = on ? '⟳ Loop aus' : '⟳ Loop';
    this.loopBtn.title = on ? 'Nicht mehr wiederholen (Taste L)' : 'Diesen Abschnitt immer wieder abspielen, bis du den Loop ausschaltest (Taste L)';
    this.loopBtn.classList.toggle('active', on);
    this.info.textContent = sectionText(this.section, this.getSong().tempo);
  }

  _changed() {
    this._show();
    this.onChange();
  }
}
