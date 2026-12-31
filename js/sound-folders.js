// Ordner für die eigenen Sounds: die Liste aller Ordner, immer zu sehen, und welcher gerade offen ist.
// Jeder Sound liegt in genau einem Ordner. Wer in keinem selbst angelegten liegt, steht unter „Unsortiert“.
// Ordner gehören wie die Sounds zur Bibliothek und gelten für alle Songs. In welchem ein Sound liegt, steht in seinem Eintrag (folder).
// Songs wissen nichts davon, sie klingen also immer gleich, egal wie man aufräumt.

import { COLORS } from './data.js';
import { listLibrary, moveToFolder, NAME_MAX } from './samples.js';

const FOLDERS_KEY = 'webaudiotool.soundFolders.v1';
const OPEN_KEY = 'webaudiotool.soundFolder';
export const LOOSE = 'none'; // steht für „Unsortiert“
export const UNSORTED = { id: LOOSE, name: 'Unsortiert', color: '#aab2c5' };

// [{ id, name, color }] in der Reihenfolge des Anlegens.
export function listFolders() {
  try {
    const list = JSON.parse(localStorage.getItem(FOLDERS_KEY));
    if (Array.isArray(list)) return list.filter((f) => f && typeof f.id === 'string' && typeof f.name === 'string');
  } catch { /* noch keine */ }
  return [];
}

function writeFolders(list) { localStorage.setItem(FOLDERS_KEY, JSON.stringify(list)); }

// Der Ordner, der unter „Eigene Sounds“ offen ist. Neues landet darin. null = „Unsortiert“.
export const openFolder = () => listFolders().find((f) => f.id === localStorage.getItem(OPEN_KEY)) || null;

export function addFolder(name) {
  const list = listFolders(), used = new Set(list.map((f) => f.color));
  const folder = {
    id: 'fld_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
    name, color: COLORS.find((c) => !used.has(c)) || COLORS[list.length % COLORS.length],
  };
  writeFolders([...list, folder]);
  return folder;
}

// Merkt sich, welche Ordner es gibt und was darin liegt. Die Funktion, die zurückkommt, stellt das wieder her.
function remember() {
  const folders = listFolders(), before = new Map();
  for (const s of listLibrary()) before.set(s.folder, [...(before.get(s.folder) || []), s.id]);
  return () => {
    writeFolders(folders);
    for (const [folder, ids] of before) moveToFolder(ids, folder || null);
  };
}

// Eigene Sounds nach Ordnern: [{ folder, sounds }], leere fehlen. „Unsortiert“ steht vorn.
export function byFolder(sounds) {
  const folders = listFolders(), known = new Set(folders.map((f) => f.id));
  return [{ folder: UNSORTED, sounds: sounds.filter((s) => !known.has(s.folder)) },
    ...folders.map((folder) => ({ folder, sounds: sounds.filter((s) => s.folder === folder.id) }))].filter((g) => g.sounds.length);
}

export function folderIcon(folder) {
  const icon = document.createElement('span');
  icon.className = 'folder-icon';
  icon.style.setProperty('--fc', folder.color);
  return icon;
}

// root: Liste der Ordner. Ein Klick öffnet einen, Karten lassen sich darauf ziehen. path: Name des offenen Ordners.
// onOpen: ein anderer Ordner ist offen. onChange: ein Ordner heißt anders. onDissolve(Ordner, undo): einer ist aufgelöst.
// onPut(Kennung): die gezogenen Sounds sollen dorthin. onPutNew: in einen neuen, der noch keinen Namen hat.
// onNew(Ordner, undo): ein neuer ist da. suggest() gibt einen Namen dafür. dragging(): wird gerade ein eigener Sound oder eine Mischung gezogen?
// others(): was außer den Sounds noch in Ordnern liegt, für die Zahlen dahinter.
export function soundFolders({ others, root, path, onOpen, onChange, onDissolve, onPut, onPutNew, onNew, suggest, dragging }) {
  let open = localStorage.getItem(OPEN_KEY) || LOOSE;
  let active = false, searching = false, naming = null; // naming: Eingabefeld für einen Namen, solange es offen ist

  const all = () => [UNSORTED, ...listFolders()];
  const current = () => (listFolders().some((f) => f.id === open) ? open : LOOSE);
  const folderOf = (meta) => (listFolders().some((f) => f.id === meta.folder) ? meta.folder : null);

  function button(label, title, onClick, className = 'btn small ghost') {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = className;
    b.append(label);
    b.title = title;
    b.addEventListener('click', onClick);
    return b;
  }

  // Feld für den Namen, an der Stelle von `at`. Enter oder daneben klicken übernimmt, Escape verwirft.
  function askName(at, value, onName) {
    const input = document.createElement('input');
    input.className = 'folder-name';
    input.value = value;
    input.maxLength = NAME_MAX;
    input.setAttribute('aria-label', 'Name des Ordners');
    naming = input;
    at.replaceWith(input);
    input.focus({ preventScroll: true });
    input.select();
    const finish = (save) => {
      if (naming !== input) return;
      naming = null;
      const name = input.value.trim();
      if (save && name) onName(name);
      render();
    };
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') finish(true);
      else if (e.key === 'Escape') finish(false);
    });
    input.addEventListener('blur', () => finish(true));
  }

  const askNew = () => askName(root.querySelector('.folder-add'), suggest(listFolders()), (name) => {
    const undo = remember();
    onNew(addFolder(name), undo);
  });

  function render() {
    if (naming) return; // nicht mitten im Tippen neu zeichnen
    root.hidden = !active;
    renderPath();
    renderList();
    showDrag();
  }

  function renderPath() {
    const title = document.createElement('strong'), f = all().find((x) => x.id === current());
    title.textContent = searching ? 'Suche' : f.name;
    if (searching) { path.replaceChildren(title); return; }
    path.replaceChildren(folderIcon(f), title);
    if (f === UNSORTED) return;
    const pen = button('✎', 'Ordner umbenennen', () => askName(title, f.name, (name) => {
      writeFolders(listFolders().map((x) => (x.id === f.id ? { ...x, name } : x)));
      onChange();
    }), 'mini-btn folder-pen');
    pen.setAttribute('aria-label', `Ordner ${f.name} umbenennen`);
    const del = button('✕', 'Ordner auflösen. Was darin liegt, bleibt und kommt nach „Unsortiert“.', () => {
      const undo = remember();
      moveToFolder(listLibrary().filter((s) => s.folder === f.id).map((s) => s.id), null);
      writeFolders(listFolders().filter((x) => x.id !== f.id));
      show(LOOSE);
      onDissolve(f, undo);
    }, 'mini-btn folder-del');
    del.setAttribute('aria-label', `Ordner ${f.name} auflösen`);
    path.append(pen, del);
  }

  function renderList() {
    const own = [...listLibrary(), ...others()];
    root.replaceChildren(...all().map((f) => {
      const name = document.createElement('b'), count = document.createElement('span');
      const on = !searching && f.id === current();
      name.textContent = f.name;
      count.textContent = String(own.filter((s) => (folderOf(s) ?? LOOSE) === f.id).length);
      const b = button(folderIcon(f), `${f.name} öffnen · Karten hierher ziehen: hineinlegen`, () => show(f.id), 'folder');
      b.style.setProperty('--fc', f.color);
      b.dataset.folder = f.id;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', String(on));
      b.append(name, ' ', count);
      if (!on) takesSounds(b, () => onPut(f.id));
      return b;
    }));
    const add = button('＋ Neuer Ordner', 'Ordner für eigene Sounds und Mischungen anlegen, zum Beispiel einen pro Track', askNew, 'folder folder-add');
    takesSounds(add, onPutNew);
    root.append(add);
  }

  // Beim Ziehen zeigen die Ordner, dass sie Karten annehmen.
  function showDrag() { root.classList.toggle('dropping', !!dragging()); }

  function takesSounds(b, put) {
    b.addEventListener('dragover', (e) => {
      if (!dragging()) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      b.classList.add('drop');
    });
    b.addEventListener('dragleave', () => b.classList.remove('drop'));
    b.addEventListener('drop', (e) => {
      b.classList.remove('drop');
      if (!dragging()) return;
      e.preventDefault();
      put();
    });
  }

  // keep: auch nach dem Neuladen noch offen.
  function show(id, keep = true) {
    open = id;
    if (keep) localStorage.setItem(OPEN_KEY, id);
    onOpen();
    render();
  }

  return {
    render, showDrag, show, folderOf, askNew,
    // Der offene Ordner, null bei „Unsortiert“. Neue Sounds landen darin.
    get target() { const id = current(); return id === LOOSE ? null : id; },
    has(meta) { return (folderOf(meta) ?? LOOSE) === current(); },
    // Der Tab „Eigene Sounds“ ist offen.
    set active(on) { active = on; },
    // Beim Suchen zählen alle Ordner.
    set searching(on) { if (on !== searching) { searching = on; render(); } },
  };
}
