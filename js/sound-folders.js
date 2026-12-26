// Ordner für die eigenen Sounds: die Leiste mit den Ordnern über den Karten und was gerade offen ist.
// Ordner gehören wie die Sounds zur Bibliothek und gelten für alle Songs. In welchem ein Sound liegt, steht in seinem Eintrag (folder).
// Songs wissen nichts davon, sie klingen also immer gleich, egal wie man aufräumt.

import { COLORS } from './data.js';
import { listLibrary, moveToFolder, NAME_MAX } from './samples.js';

const FOLDERS_KEY = 'webaudiotool.soundFolders.v1';
const OPEN_KEY = 'webaudiotool.soundFolder';
export const ALL = 'all', LOOSE = 'none'; // alle Sounds, und nur die ohne Ordner

// [{ id, name, color }] in der Reihenfolge des Anlegens.
export function listFolders() {
  try {
    const list = JSON.parse(localStorage.getItem(FOLDERS_KEY));
    if (Array.isArray(list)) return list.filter((f) => f && typeof f.id === 'string' && typeof f.name === 'string');
  } catch { /* noch keine */ }
  return [];
}

function writeFolders(list) { localStorage.setItem(FOLDERS_KEY, JSON.stringify(list)); }

function addFolder(name) {
  const list = listFolders(), used = new Set(list.map((f) => f.color));
  const folder = {
    id: 'fld_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
    name, color: COLORS.find((c) => !used.has(c)) || COLORS[list.length % COLORS.length],
  };
  writeFolders([...list, folder]);
  return folder;
}

// Eigene Sounds nach Ordnern: [{ folder, sounds }], leere fehlen. Die ohne Ordner stehen mit folder = null am Ende.
export function byFolder(sounds) {
  const folders = listFolders(), known = new Set(folders.map((f) => f.id));
  return [...folders.map((folder) => ({ folder, sounds: sounds.filter((s) => s.folder === folder.id) })),
    { folder: null, sounds: sounds.filter((s) => !known.has(s.folder)) }].filter((g) => g.sounds.length);
}

// onOpen: ein anderer Ordner ist offen. onChange: Ordner oder ihr Inhalt haben sich geändert.
// onDropSounds(Ordner oder null), suggest() gibt einen Namen für einen neuen Ordner, onNew(Ordner) meldet ihn.
// dragging(): wird gerade ein eigener Sound gezogen?
export function soundFolders({ root, onOpen, onChange, onDropSounds, onNew, suggest, dragging }) {
  let open = localStorage.getItem(OPEN_KEY) || ALL;
  let searching = false, naming = null; // naming: Eingabefeld für einen Namen, solange es offen ist

  const current = () => {
    const folders = listFolders();
    return folders.length && (open === LOOSE || folders.some((f) => f.id === open)) ? open : ALL;
  };
  const folderOf = (meta) => (listFolders().some((f) => f.id === meta.folder) ? meta.folder : null);

  function button(label, title, onClick, className = 'btn small ghost') {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = className;
    b.textContent = label;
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
    input.focus();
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

  // Karten lassen sich auf den Knopf eines Ordners ziehen. id: der Ordner oder null für „Ohne Ordner“.
  function takesSounds(chip, id) {
    chip.addEventListener('dragover', (e) => {
      if (!dragging()) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      chip.classList.add('drop');
    });
    chip.addEventListener('dragleave', () => chip.classList.remove('drop'));
    chip.addEventListener('drop', (e) => {
      chip.classList.remove('drop');
      if (!dragging()) return;
      e.preventDefault();
      onDropSounds(id);
    });
  }

  function chip(id, name, count, title) {
    const b = button(`${name} ${count}`, title, () => show(id), 'btn small ghost folder');
    const on = id === (searching ? ALL : current());
    b.dataset.folder = id;
    b.classList.toggle('active', on);
    b.setAttribute('aria-pressed', String(on));
    root.appendChild(b);
    return b;
  }

  function render() {
    if (naming) return; // nicht mitten im Tippen neu zeichnen
    const folders = listFolders(), own = listLibrary();
    const count = (id) => own.filter((s) => folderOf(s) === id).length;
    root.innerHTML = '';
    if (folders.length) {
      chip(ALL, 'Alle', own.length, 'Alle eigenen Sounds zeigen');
      for (const f of folders) {
        const b = chip(f.id, f.name, count(f.id), 'Klicken: nur diesen Ordner zeigen · Karten hierher ziehen: hineinlegen');
        b.style.setProperty('--fc', f.color);
        b.classList.add('colored');
        takesSounds(b, f.id);
        if (f.id !== current() || searching) continue;
        const pen = button('✎', 'Ordner umbenennen', () => askName(b, f.name, (name) => {
          writeFolders(listFolders().map((x) => (x.id === f.id ? { ...x, name } : x)));
          onChange();
        }), 'mini-btn folder-pen');
        pen.setAttribute('aria-label', `Ordner ${f.name} umbenennen`);
        root.append(pen, deleteButton(f));
      }
      takesSounds(chip(LOOSE, 'Ohne Ordner', count(null), 'Sounds zeigen, die in keinem Ordner liegen · Karten hierher ziehen: aus dem Ordner nehmen'), null);
    }
    const add = button('＋ Neuer Ordner', 'Ordner für eigene Sounds anlegen, zum Beispiel einen pro Track', () => askName(add, suggest(listFolders()), (name) => {
      onNew(addFolder(name));
    }), 'btn small ghost folder-add');
    root.appendChild(add);
  }

  function deleteButton(f) {
    let armed = false;
    const del = button('✕', 'Ordner auflösen. Die Sounds darin bleiben und liegen dann in keinem Ordner.', () => {
      if (!armed) {
        armed = true;
        del.textContent = 'Ordner auflösen?';
        del.classList.add('danger');
        setTimeout(() => { armed = false; del.textContent = '✕'; del.classList.remove('danger'); }, 3000);
        return;
      }
      moveToFolder(listLibrary().filter((s) => s.folder === f.id).map((s) => s.id), null);
      writeFolders(listFolders().filter((x) => x.id !== f.id));
      show(ALL);
      onChange();
    }, 'mini-btn folder-del');
    del.setAttribute('aria-label', `Ordner ${f.name} auflösen`);
    return del;
  }

  // keep: auch nach dem Neuladen noch offen.
  function show(id, keep = true) {
    open = id;
    if (keep) localStorage.setItem(OPEN_KEY, id);
    onOpen();
    render();
  }

  return {
    render, show, folderOf,
    // Der offene Ordner, null bei „Alle“ und „Ohne Ordner“. Neue Sounds landen darin.
    get target() { const id = current(); return id === ALL || id === LOOSE ? null : id; },
    has(meta) { const id = current(); return id === ALL || (folderOf(meta) ?? LOOSE) === id; },
    // Beim Suchen zählen alle Ordner, deshalb leuchtet dann „Alle“.
    set searching(on) { if (on !== searching) { searching = on; render(); } },
  };
}
