// Einen Kasten um Karten ziehen, um sie zu markieren. Er beginnt auf einer freien Stelle, Karten selbst lassen sich weiter ziehen.
// Am oberen und unteren Bildrand scrollt die Seite mit.

const EDGE = 40, SPEED = 14; // so nah am Rand wird gescrollt, Pixel pro Bild

// area: hier darf der Kasten beginnen, außer auf Elementen, die zu `not` passen. on(): geht es gerade?
// cards(): die sichtbaren Karten. onStart(add): add = Strg oder Shift ist gedrückt, die bisherigen bleiben markiert.
// onBox(Karten im Kasten), onEnd(true = übernehmen, false = abgebrochen). Ein Klick ohne Ziehen ist ein leerer Kasten.
export function boxSelect({ area, not, on, cards, onStart, onBox, onEnd }) {
  let from = null, mouse = null, box = null, frame = 0;

  area.addEventListener('pointerdown', (e) => {
    if (e.button || e.pointerType === 'touch' || from || !on() || e.target.closest(not)) return;
    from = { x: e.clientX + scrollX, y: e.clientY + scrollY };
    mouse = { x: e.clientX, y: e.clientY };
    onStart(e.ctrlKey || e.metaKey || e.shiftKey);
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
    addEventListener('pointercancel', cancel);
    addEventListener('blur', cancel);
    addEventListener('keydown', key, true);
  });

  function move(e) {
    if (!(e.buttons & 1)) { end(true); return; } // außerhalb des Fensters losgelassen
    mouse = { x: e.clientX, y: e.clientY };
    if (!box) {
      if (Math.hypot(mouse.x + scrollX - from.x, mouse.y + scrollY - from.y) < 5) return;
      box = document.createElement('div');
      box.className = 'note-box';
      document.body.append(box);
      frame = requestAnimationFrame(scroll);
    }
    draw();
  }

  function draw() {
    const x = from.x - scrollX, y = from.y - scrollY;
    const left = Math.min(x, mouse.x), top = Math.min(y, mouse.y), right = Math.max(x, mouse.x), bottom = Math.max(y, mouse.y);
    Object.assign(box.style, { left: `${left}px`, top: `${top}px`, width: `${right - left}px`, height: `${bottom - top}px` });
    onBox(cards().filter((card) => {
      const r = card.getBoundingClientRect();
      return r.left < right && r.right > left && r.top < bottom && r.bottom > top;
    }));
  }

  function scroll() {
    const by = mouse.y < EDGE ? -SPEED : mouse.y > innerHeight - EDGE ? SPEED : 0;
    if (by) { window.scrollBy(0, by); draw(); }
    frame = requestAnimationFrame(scroll);
  }

  const up = () => end(true), cancel = () => end(false);
  function key(e) {
    if (e.key !== 'Escape') return;
    e.stopPropagation(); // sonst ginge auch der offene Baustein zu
    end(false);
  }

  function end(keep) {
    cancelAnimationFrame(frame);
    box?.remove();
    from = box = null;
    removeEventListener('pointermove', move);
    removeEventListener('pointerup', up);
    removeEventListener('pointercancel', cancel);
    removeEventListener('blur', cancel);
    removeEventListener('keydown', key, true);
    onEnd(keep);
  }
}
