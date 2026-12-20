import { loadSong, saveSong, resetSong, newBaustein, resolveAll, snapOf, BEATS_PER_BAR, STEPS_PER_BEAT } from './data.js';
import { drawPreview } from './preview.js';
import { INSTRUMENTS } from './instruments.js';
import { Timeline } from './timeline.js';
import { Sound } from './sounds.js';
import { Player } from './player.js';
import { Editor } from './editor.js';

const ROW_H = 76;

let song = loadSong();
const sound = new Sound();
const player = new Player(sound, song);

// ---------- Speichern (kurz verzögert, damit nicht bei jedem Klick geschrieben wird) ----------

let saveTimer = 0;
function changed() {
  resolveAll(song);
  timeline.requestDraw();
  if (editor.id) editor.refresh();
  renderLibrary();
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => saveSong(song), 300);
}

// ---------- Ebenen links ----------

const heads = document.getElementById('track-heads');
function renderHeads() {
  heads.innerHTML = '<div class="head-spacer"></div>';
  if (song.soundLane.pos === 'top') heads.appendChild(soundHead());
  for (const t of song.tracks) {
    const head = document.createElement('div');
    head.className = 'track-head';
    head.style.height = ROW_H + 'px';
    const label = document.createElement('span');
    label.className = 'track-name';
    label.contentEditable = 'plaintext-only';
    label.spellcheck = false;
    label.title = 'Klicken zum Umbenennen';
    label.textContent = t.name;
    label.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); label.blur(); }
    });
    label.addEventListener('blur', () => {
      t.name = label.textContent.trim() || t.name;
      label.textContent = t.name;
      changed();
    });
    head.appendChild(label);
    heads.appendChild(head);
  }
  if (song.soundLane.pos !== 'top') heads.appendChild(soundHead());
}

// Kopf der Sound-Ebene: Name, Knöpfe (oben/unten, größer/kleiner) und die Namen der Sounds.
function soundHead() {
  const head = document.createElement('div');
  head.className = 'sound-head';
  head.style.height = timeline.soundH + 'px';
  head.style.setProperty('--row', timeline.soundRowH + 'px');
  const side = document.createElement('div');
  side.className = 'sound-side';
  const name = document.createElement('span');
  name.className = 'sound-title';
  name.textContent = 'Sounds';
  name.title = 'Sound-Ebene: einzelne Schläge direkt im Song, ohne Baustein. Hineinzoomen und Kästchen anklicken.';
  const btn = (text, title, fn) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'mini-btn';
    b.textContent = text;
    b.title = title;
    b.addEventListener('click', fn);
    return b;
  };
  const top = song.soundLane.pos === 'top';
  side.append(name,
    btn(top ? '⤓' : '⤒', top ? 'Sound-Ebene nach unten' : 'Sound-Ebene nach oben', () => {
      song.soundLane.pos = top ? 'bottom' : 'top';
      layoutChanged();
    }),
    btn(song.soundLane.big ? '−' : '+', song.soundLane.big ? 'Sound-Ebene kleiner' : 'Sound-Ebene größer', () => {
      song.soundLane.big = !song.soundLane.big;
      layoutChanged();
    }));
  const names = document.createElement('div');
  names.className = 'sound-names';
  for (const inst of INSTRUMENTS) {
    const n = document.createElement('button');
    n.type = 'button';
    n.textContent = inst.name;
    n.title = `${inst.name} · Klicken zum Anhören`;
    n.addEventListener('click', () => sound.play(inst.id));
    names.appendChild(n);
  }
  head.append(side, names);
  return head;
}

function layoutChanged() {
  timeline.resize();
  renderHeads();
  changed();
}
// ---------- Zeitleiste ----------

const tooltip = document.getElementById('tooltip');
const taktWort = (n) => (n === 1 ? 'Takt' : 'Takte');

const timeline = new Timeline({
  canvas: document.getElementById('timeline'),
  minimap: document.getElementById('minimap'),
  song,
  rowHeight: ROW_H,
  onHover: (info) => {
    if (!info) { tooltip.hidden = true; return; }
    const { baustein: b, uses, clip, clientX, clientY } = info;
    const bar = Math.floor(clip.start / BEATS_PER_BAR) + 1;
    const inBar = clip.start - (bar - 1) * BEATS_PER_BAR;
    const beatNo = Math.floor(inBar) + 1;
    const stepNo = Math.round((inBar - Math.floor(inBar)) * STEPS_PER_BEAT) + 1;
    const startBar = inBar === 0 ? `Takt ${bar}` : `Takt ${bar}, Beat ${beatNo}${stepNo > 1 ? `, Step ${stepNo}` : ''}`;
    tooltip.innerHTML = '';
    const title = document.createElement('strong');
    title.style.color = b.color;
    title.textContent = `${b.symbol} ${b.name}`;
    const kombi = b.kind === 'kombi' ? `Kombi aus ${b.children.length} Teilen · ` : '';
    tooltip.append(title, document.createElement('br'),
      `${kombi}${b.bars} ${taktWort(b.bars)} lang · kommt ${uses}× vor`, document.createElement('br'));
    const muted = document.createElement('span');
    muted.className = 'muted';
    muted.textContent = `startet bei ${startBar} · Doppelklick: bearbeiten`;
    tooltip.append(muted);
    tooltip.hidden = false;
    tooltip.style.left = clientX + 14 + 'px';
    tooltip.style.top = clientY + 14 + 'px';
  },
  onSeek: (beat) => {
    updatePosition(beat);
    if (player.mode === 'song') player.playSong(beat);
  },
  onOpen: (id) => openEditor(id),
  onChange: changed,
  onPreview: (id) => { if (!player.playing) sound.play(id); },
});
renderHeads();

// ---------- Ansicht: Kurve oder Raster ----------

const VIEW_KEY = 'webaudiotool.view';
const viewBtns = [...document.querySelectorAll('.view-toggle button')];
function setView(view) {
  timeline.view = view;
  localStorage.setItem(VIEW_KEY, view);
  for (const b of viewBtns) b.classList.toggle('on', b.dataset.view === view);
  editor.view = view;
  if (editor.id) editor.refresh();
  renderLibrary();
  timeline.requestDraw();
}
for (const b of viewBtns) b.addEventListener('click', () => setView(b.dataset.view));

// ---------- Baustein-Editor ----------

const editor = new Editor({
  root: document.getElementById('editor'),
  song, sound, player,
  onChange: changed,
  onOpen: (id) => openEditor(id),
  onClose: () => renderLibrary(),
  useCount: () => timeline.useCount,
});

function openEditor(id) {
  editor.open(id);
  renderLibrary();
  editor.root.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

// ---------- Abspielen ----------

const playBtn = document.getElementById('play');
const tempoInput = document.getElementById('tempo');
const posLabel = document.getElementById('position');
tempoInput.value = song.tempo;

tempoInput.addEventListener('change', () => {
  const v = Math.round(Number(tempoInput.value));
  song.tempo = Number.isFinite(v) ? Math.min(260, Math.max(60, v)) : song.tempo;
  tempoInput.value = song.tempo;
  changed();
});

function toggleSong() {
  if (player.mode === 'song') player.stop();
  else player.playSong(timeline.cursorBeat);
  updateTransport();
}
playBtn.addEventListener('click', toggleSong);

player.onStop = () => {
  timeline.playBeat = null;
  timeline.requestDraw();
  editor.setPlayStep(-1);
  updatePosition(timeline.cursorBeat);
  updateTransport();
};

function updateTransport() {
  const on = player.mode === 'song';
  playBtn.textContent = on ? '■ Stopp' : '▶ Abspielen';
  playBtn.classList.toggle('active', on);
  if (editor.id) editor.updatePlayButton();
}

function updatePosition(beat) {
  const bar = Math.floor(beat / BEATS_PER_BAR) + 1;
  posLabel.textContent = `Takt ${bar} · ${fmtTime(beat * 60 / song.tempo)}`;
}
const fmtTime = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
updatePosition(0);

// Während des Abspielens: Abspiel-Linie und laufende Spalte im Raster bewegen.
function frame() {
  requestAnimationFrame(frame);
  const step = player.currentStep();
  if (step == null) return;
  if (player.mode === 'song') {
    const beat = step / STEPS_PER_BEAT;
    timeline.playBeat = beat;
    // Ansicht folgt, wenn die Linie rechts herausläuft.
    if (beat > timeline.startBeat + timeline.visibleBeats * 0.95 || beat < timeline.startBeat) {
      timeline.startBeat = beat - timeline.visibleBeats * 0.05;
      timeline._changed();
    }
    timeline.requestDraw();
    updatePosition(beat);
    editor.setPlayStep(editor.id ? localStepInSong(editor.id, Math.floor(step)) : -1);
  } else if (editor.id === player.bausteinId) {
    const b = song.bausteine[editor.id];
    editor.setPlayStep(b ? Math.floor(step) % b.steps : -1);
  }
}
requestAnimationFrame(frame);

function localStepInSong(id, step) {
  const b = song.bausteine[id];
  for (const c of song.clips) {
    if (c.baustein !== id) continue;
    const local = step - c.start * STEPS_PER_BEAT;
    if (local >= 0 && local < b.steps) return local;
  }
  return -1;
}

// ---------- Tasten ----------

const zoomCenter = (f) => timeline.zoomAt(f, timeline.width / 2);
window.addEventListener('keydown', (e) => {
  if (e.target.closest('input, textarea, select, [contenteditable]')) return;
  if (e.key === ' ') {
    e.preventDefault();
    if (player.mode === 'baustein') { player.stop(); updateTransport(); } else toggleSong();
  } else if (e.key === '+' || e.key === '=') zoomCenter(1.6);
  else if (e.key === '-') zoomCenter(1 / 1.6);
  else if (e.key === '0') timeline.fit();
  else if (e.key === 'v' || e.key === 'V') setView(timeline.view === 'steps' ? 'curve' : 'steps');
  else if (e.key === 'ArrowRight') timeline.panBy(timeline.visibleBeats * 0.2);
  else if (e.key === 'ArrowLeft') timeline.panBy(-timeline.visibleBeats * 0.2);
  else if ((e.key === 'Delete' || e.key === 'Backspace') && timeline.hover && timeline.hover.start != null) {
    e.preventDefault();
    timeline.removeClip(timeline.hover);
  } else if (e.key === 'Escape' && editor.id) editor.close();
});
// Leertaste soll keine Knöpfe auslösen, sondern immer Play/Stop sein.
document.addEventListener('keyup', (e) => { if (e.key === ' ' && e.target.tagName === 'BUTTON') e.preventDefault(); });
document.addEventListener('keydown', (e) => {
  if (e.key === ' ' && e.target.tagName === 'BUTTON') { e.preventDefault(); e.target.blur(); }
}, true);

// ---------- Bibliothek ----------

const library = document.getElementById('library');
function renderLibrary() {
  const uses = timeline.useCount;
  library.innerHTML = '';
  for (const [id, b] of Object.entries(song.bausteine)) {
    const card = document.createElement('div');
    card.className = 'card';
    if (id === editor.id) card.classList.add('editing');
    card.style.setProperty('--c', b.color);
    card.title = 'Klicken: bearbeiten · Ziehen: in die Zeitleiste legen';
    const title = document.createElement('div');
    title.className = 'card-title';
    title.textContent = `${b.symbol} ${b.name}`;
    const canvas = document.createElement('canvas');
    canvas.className = 'card-curve';
    canvas.width = 160;
    canvas.height = 36;
    const meta = document.createElement('div');
    meta.className = 'card-meta';
    meta.textContent = `${b.kind === 'kombi' ? 'Kombi · ' : ''}${b.bars} ${taktWort(b.bars)} · ${uses[id] || 0}× im Song`;
    if (b.kind === 'kombi') card.classList.add('kombi-card');
    card.append(title, canvas, meta);
    drawPreview(canvas, song, b, 160, 36, timeline.view);
    card.addEventListener('mouseenter', () => { if (!drag) { timeline.hover = { baustein: id }; timeline.requestDraw(); } });
    card.addEventListener('mouseleave', () => { if (!drag) { timeline.hover = null; timeline.requestDraw(); } });
    card.addEventListener('pointerdown', (e) => startCardDrag(e, id, card));
    library.appendChild(card);
  }
  const adds = document.createElement('div');
  adds.className = 'add-cards';
  for (const [kind, text, tip] of [
    ['drum', '+ Neuer Baustein', 'Ein leeres Drum-Raster'],
    ['kombi', '+ Neue Kombi', 'Ein Baustein, der aus anderen Bausteinen besteht'],
  ]) {
    const add = document.createElement('button');
    add.type = 'button';
    add.className = 'card add-card';
    add.textContent = text;
    add.title = tip;
    add.addEventListener('click', () => {
      const id = newBaustein(song, null, kind);
      changed();
      openEditor(id);
    });
    adds.appendChild(add);
  }
  library.appendChild(adds);
}

// Karte in die Zeitleiste ziehen. Ein Klick ohne Ziehen öffnet den Editor.
let drag = null;
const dragGhost = document.getElementById('drag-ghost');
function startCardDrag(e, id, card) {
  if (e.button !== 0) return;
  e.preventDefault();
  card.setPointerCapture(e.pointerId);
  drag = { id, x: e.clientX, y: e.clientY, active: false };
  const move = (ev) => {
    if (!drag.active && Math.hypot(ev.clientX - drag.x, ev.clientY - drag.y) < 6) return;
    if (!drag.active) {
      drag.active = true;
      const b = song.bausteine[id];
      dragGhost.textContent = `${b.symbol} ${b.name}`;
      dragGhost.style.setProperty('--c', b.color);
      dragGhost.hidden = false;
      document.body.classList.add('drag-card');
      timeline.hover = { baustein: id };
    }
    // Am oberen Fensterrand automatisch hochscrollen, damit die Zeitleiste erreichbar ist.
    if (ev.clientY < 60) window.scrollBy(0, -20);
    else if (ev.clientY > window.innerHeight - 40) window.scrollBy(0, 20);
    dragGhost.style.left = ev.clientX + 'px';
    dragGhost.style.top = ev.clientY + 'px';
    timeline.ghost = ghostAt(ev);
    timeline.requestDraw();
    editor.showGhost(id, ev.clientX, ev.clientY, snapOf(ev));
  };
  const up = (ev) => {
    card.removeEventListener('pointermove', move);
    card.removeEventListener('pointerup', up);
    card.removeEventListener('pointercancel', up);
    const wasActive = drag.active;
    const g = wasActive ? ghostAt(ev) : null;
    const k = wasActive && ev.type === 'pointerup' ? editor.dropAt(id, ev.clientX, ev.clientY, snapOf(ev)) : false;
    editor.showGhost(null);
    drag = null;
    dragGhost.hidden = true;
    document.body.classList.remove('drag-card');
    timeline.ghost = null;
    timeline.hover = null;
    if (k) {
      changed();
    } else if (g && ev.type === 'pointerup') {
      song.clips.push({ track: g.track, baustein: id, start: g.start });
      changed();
    } else if (!wasActive && ev.type === 'pointerup') {
      openEditor(id);
    }
    timeline.requestDraw();
  };
  card.addEventListener('pointermove', move);
  card.addEventListener('pointerup', up);
  card.addEventListener('pointercancel', up);
}

function ghostAt(ev) {
  const r = timeline.canvas.getBoundingClientRect();
  if (ev.clientX < r.left || ev.clientX > r.right || ev.clientY < r.top + 46 || ev.clientY > r.bottom) return null;
  if (timeline.inSound(ev.clientY - r.top)) return null;
  const pos = timeline.positionAt(ev.clientX - r.left, ev.clientY - r.top, song.bausteine[drag.id], 0, snapOf(ev));
  return { baustein: drag.id, ...pos };
}

setView(localStorage.getItem(VIEW_KEY) === 'steps' ? 'steps' : 'curve'); // zeichnet auch die Bibliothek

// Beispiel-Song wiederherstellen (zweimal klicken, damit nichts aus Versehen verloren geht).
const resetBtn = document.getElementById('reset');
let resetArmed = false;
resetBtn.addEventListener('click', () => {
  if (!resetArmed) {
    resetArmed = true;
    resetBtn.textContent = 'Wirklich? Deine Änderungen gehen verloren';
    resetBtn.classList.add('danger');
    setTimeout(() => { resetArmed = false; resetBtn.textContent = 'Beispiel-Song wiederherstellen'; resetBtn.classList.remove('danger'); }, 3000);
    return;
  }
  player.stop();
  editor.close();
  const fresh = resetSong();
  Object.keys(song).forEach((k) => delete song[k]);
  Object.assign(song, fresh);
  tempoInput.value = song.tempo;
  timeline.setSong(song);
  timeline.resize();
  timeline.cursorBeat = 0;
  renderHeads();
  renderLibrary();
  updatePosition(0);
  resetArmed = false;
  resetBtn.textContent = 'Beispiel-Song wiederherstellen';
  resetBtn.classList.remove('danger');
});
