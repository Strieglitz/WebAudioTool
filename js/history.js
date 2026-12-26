// Rückgängig und Wiederherstellen (Strg+Z, Strg+Y).
// Gemerkt wird nicht, was getan wurde, sondern der ganze Song nach jedem Schritt, als Text. So geht es bei jeder Änderung,
// auch bei allem, was noch dazukommt. Ein Schritt ist, was zwischen zwei Klicks oder Tastendrücken passiert:
// Einmal ziehen oder mehrere Kästchen in einem Zug malen ist also ein Schritt.

const MAX_STEPS = 200;

export class History {
  // take: gibt den aktuellen Song als Text zurück.
  constructor(take) {
    this.take = take;
    this.reset();
  }

  // Neu anfangen, z. B. mit einem anderen Song.
  reset() {
    this.past = [];
    this.future = [];
    this.now = this.take();
    this.touched = false;
  }

  // Am Song wurde etwas geändert. Der Schritt läuft noch, bis commit() ihn abschließt.
  touch() { this.touched = true; }

  commit() {
    if (!this.touched) return;
    this.touched = false;
    const text = this.take();
    if (text === this.now) return;
    this.past.push(this.now);
    if (this.past.length > MAX_STEPS) this.past.shift();
    this.future = [];
    this.now = text;
  }

  // Der Song sieht anders aus, ohne dass das ein Schritt ist, z. B. weil ein eigener Sound eine andere Farbe hat.
  rebase() {
    this.now = this.take();
    this.touched = false;
  }

  // Was gerade geht, auch mitten in einem Schritt.
  get state() {
    const open = this.touched && this.take() !== this.now;
    return { undo: open || this.past.length > 0, redo: !open && this.future.length > 0 };
  }

  undo(show) { this._move(this.past, this.future, show); }
  redo(show) { this._move(this.future, this.past, show); }

  // show: zeigt den Stand zu diesem Text an.
  _move(from, to, show) {
    this.commit();
    if (!from.length) return;
    to.push(this.now);
    show(from.pop());
    this.now = this.take();
    this.touched = false;
  }
}

// Felder, in die man Text oder Zahlen tippt. Regler, Häkchen und Farbwahl gehören nicht dazu.
const isTextField = (el) => !!el?.closest?.('textarea, [contenteditable], input:not([type=range], [type=checkbox], [type=color], [type=file])');

// Tasten und Schritt-Grenzen. onUndo und onRedo werden nur gerufen, wenn gerade nichts gezogen wird und kein Fenster offen ist.
export function bindHistory(history, { onUndo, onRedo }) {
  let held = false;  // Maustaste oder Finger unten
  let typed = null;  // Feld, in dem gerade getippt wird: Strg+Z gehört dann dem Feld
  let last = { time: -Infinity, x: 0, y: 0 };

  const track = (e) => { held = e.type !== 'pointercancel' && e.buttons > 0; };
  for (const type of ['pointermove', 'pointerup', 'pointercancel']) window.addEventListener(type, track, true);
  window.addEventListener('pointerdown', (e) => {
    track(e);
    // Ein Doppelklick auf einen Regler oder eine Kurve ist ein Schritt. Auf Knöpfen zählt jeder Klick.
    const twice = e.timeStamp - last.time < 400 && Math.hypot(e.clientX - last.x, e.clientY - last.y) < 5 && !e.target.closest('button');
    last = { time: e.timeStamp, x: e.clientX, y: e.clientY };
    if (!twice) history.commit();
  }, true);

  window.addEventListener('input', (e) => { typed = isTextField(e.target) ? e.target : null; }, true);
  window.addEventListener('change', () => { typed = null; }, true);
  window.addEventListener('focusout', (e) => {
    typed = null;
    if (isTextField(e.target)) history.commit(); // was beim Verlassen übernommen wurde, ist ein eigener Schritt
  });

  window.addEventListener('keydown', (e) => {
    const key = e.key.toLowerCase();
    const undo = key === 'z' && !e.shiftKey, redo = key === 'y' || (key === 'z' && e.shiftKey);
    if (!(e.ctrlKey || e.metaKey) || e.altKey || !(undo || redo)) {
      if (!e.repeat && !held && !isTextField(e.target)) history.commit(); // beim Ziehen eine Taste drücken fängt keinen neuen Schritt an
      return;
    }
    if (typed || document.querySelector('dialog[open]')) return;
    e.preventDefault();
    if (held) return;
    if (isTextField(document.activeElement)) document.activeElement.blur();
    (undo ? onUndo : onRedo)();
  }, true);
}
