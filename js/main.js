import { loadSong, saveSong, snapshot, fromSnapshot, listSongs, createSong, deleteSong, exportSong, importSong, parseSongFile, newBaustein, normalize, deleteBaustein, kombiUses, addTrack, removeTrack, addSampleSound, addVariant, removeEmptyRows, inSong, soundCounts, inLibrary, isSolo, soloSteps, soundBaustein, fitSolos, drumsToNotes, renameSampleSound, colorSampleSound, copyName, COLORS, updateSampleSound, resolveAll, snapOf, setChain, setClipBaustein, lengthText, lengthFull, posText, fitLength, BEATS_PER_BAR, MAX_BARS, STEPS_PER_BEAT } from './data.js';
import { drawPreview, drawWave } from './preview.js';
import { stopButton } from './stop-button.js';
import { badgesOf, clipProps, cutOf, placeBeats, placementControls, placeSteps, speedOf } from './placement.js';
import { INSTRUMENTS, DRUMS, DRUM_BY_ID, SYNTHS, SYNTH_BY_ID, isFileNote, isSynth, kitSynth, registerCustom, sourceOf } from './instruments.js';
import { CATEGORIES, SOUND_GROUPS } from './library.js';
import { soundSort } from './sound-sort.js';
import { boxSelect } from './box-select.js';
import { MIXES_CHANGED, changeMix, listMixes, mixStripes, removeMix, writeMixes } from './chain-mixes.js';
import { LOOSE, UNSORTED, addFolder, byFolder, folderIcon, listFolders, soundFolders } from './sound-folders.js';

// Kurzer Hinweis, was im Baustein steckt: Drums, Töne, andere Bausteine.
const kindText = (b) => {
  if (isSolo(b)) return 'Sound';
  const parts = [];
  if (Object.values(b.pattern).some((row) => row.some((v) => v))) parts.push('Drums');
  if (b.notes.length) parts.push('Synth');
  if (b.children.length) parts.push(`${b.children.length} Bausteine`);
  return parts.join(' + ');
};
import { Timeline, ADD_ROW_H, CLOSED_ROW_H, SONG_ROW_H, SOUND_FOOT } from './timeline.js';
import { Sound, NOTE_SEC, soundsLoaded } from './sounds.js';
import { takePicture } from './takes.js';
import { cleanTune, lengthFactor, tuneText } from './tune.js';
import { SectionPanel } from './section-panel.js';
import { addSectionAt, removeSection, sectionAt, sectionColor, sectionText } from './sections.js';
import { Player, trackOwner } from './player.js';
import { laneHead, laneOpen, setTrackCurve, trackStripes, usedFx } from './track-fx.js';
import { AnalyzePanel } from './analyze-panel.js';
import { Guide } from './guide.js';
import { Reference } from './reference.js';
import { PlanBar, ScaffoldPanel } from './scaffold-panel.js';
import { dropPlans, insertScaffold, isEmpty, removeScaffold } from './scaffold.js';
import { KitPanel } from './kit-panel.js';
import { LabPanel } from './lab-panel.js';
import { LAB_BY_ID, isLab, takeOf } from './lab-fx.js';
import { RecPanel } from './rec-panel.js';
import { KITS } from './kits.js';
import { peakOf } from './dsp.js';
import { bounceSong } from './bounce.js';
import { Prints } from './prints.js';
import { bausteinFeedback, onlyBaustein, songFeedback, soundFeedback } from './feedback.js';
import { FeedbackPanel } from './feedback-panel.js';
import { encodeWav } from './recorder.js';
import { Along } from './along.js';
import { History, bindHistory } from './history.js';
import { Editor, SOUND_DRAG_TYPE, coloredOption } from './editor.js';
import {
  putSampleData, getSampleData, newSampleId, shapeOf, toBase64, fromBase64, MAX_BYTES, MAX_SECONDS,
  listLibrary, addToLibrary, addCopyToLibrary, markNotes, soundMeta, renameInLibrary, colorInLibrary, removeFromLibrary, moveToFolder, rememberWave, NAME_MAX,
} from './samples.js';

const OWN_COLOR = '#ffd166'; // eigene Sounds, solange sie keine selbst gewählte Farbe haben
const ROW_H = 76;

let song = loadSong();
const sound = new Sound();
sound.setVolumes(song.volumes, song.muted);
sound.tempo = song.tempo;
const player = new Player(sound, song);
// Bausteine mit Effekt-Kette rechnet er im Hintergrund aus, nach jeder Änderung neu.
const prints = sound.prints = new Prints(sound);
prints.first = () => editor.id;
prints.look = () => (editor.chainOpen ? editor.id : null);
prints.onPrint = (b) => {
  timeline.requestDraw();
  for (const canvas of library.querySelectorAll('.card-curve')) if (song.bausteine[canvas.closest('.card')?.dataset.id] === b) drawCard(canvas);
  editor.printReady(b);
};
prints.onBusy = () => { editor.printReady(); document.getElementById('track-heads').classList.toggle('printing', prints.busy); };
let loadingSounds = 0; // solange noch Klang-Dateien fehlen, lohnt es sich nicht
function syncPrints() { return loadingSounds ? Promise.resolve() : prints.sync(song); }
// Klang-Datei geladen: ihre echte Kurve in den Bausteinen zeigen.
sound.onLoaded = (id, buffer) => {
  rememberWave(id, buffer);
  if (!song.samples.some((s) => s.id === id)) return;
  resolveAll(song);
  editor.soundLoaded();
  editor.paintLengths();
  timeline.requestDraw();
  for (const canvas of library.querySelectorAll('.card-curve')) drawCard(canvas);
  syncPrints();
};

// ---------- Feedback-Export für Claude ----------

// Kommt vor allem, was auf Tasten hört: Solange das Fenster offen ist, soll nichts anderes reagieren.
const feedback = new FeedbackPanel({
  dialog: document.getElementById('feedback'),
  onFile: (text, title) => download(new Blob([text], { type: 'text/plain' }), '.feedback.txt', title),
});
// Erst wenn alle Klang-Dateien da und auf das Tempo gerechnet sind, stimmt die Messung.
const soundsReady = () => Promise.all([loadSongSamples(), tempoReady]);
function shareSong() {
  player.stop();
  feedback.open(async (options) => { await soundsReady(); return songFeedback(song, sound, options); });
}
function shareBaustein(id) {
  player.stop();
  feedback.open(async (options) => { await soundsReady(); return bausteinFeedback(song, id, sound, options); });
}
// meta und playId wie bei soundFeedback()
function shareSound(meta, options) {
  player.stop();
  feedback.open((more) => soundFeedback(song, meta, sound, { ...options, ...more }));
}

// ---------- Speichern (kurz verzögert, damit nicht bei jedem Klick geschrieben wird) ----------

let saveTimer = 0;
function changed() {
  resolveAll(song);
  editor.paintLengths();
  timeline.pruneSelection();
  renderSelection();
  if (timeline.updateSounds()) { timeline.resize(); renderHeads(); }
  timeline.requestDraw();
  if (editor.id) editor.refresh();
  updateStart(); // ein Abschnitt im Loop kann anders heißen oder weg sein
  showPlan();
  along.render();
  updateTrackPlays();
  renderLibrary();
  syncPrints();
  saveSoon();
}

function saveSoon() {
  fitLength(song);
  countSoon();
  history.touch();
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { saveTimer = 0; saveSong(song); updateUndo(); }, 300);
}

// ---------- Rückgängig und Wiederherstellen ----------

const knownSamples = new Map(); // jeder eigene Sound, der seit dem Laden einmal im Song war
const history = new History(() => {
  for (const s of song.samples) knownSamples.set(s.id, s);
  return snapshot(song);
});
const undoBtn = document.getElementById('undo');
const redoBtn = document.getElementById('redo');
const undo = () => history.undo(showStep);
const redo = () => history.redo(showStep);
undoBtn.addEventListener('click', undo);
redoBtn.addEventListener('click', redo);
bindHistory(history, { onUndo: undo, onRedo: redo });

function updateUndo() {
  const can = history.state;
  undoBtn.disabled = !can.undo;
  redoBtn.disabled = !can.redo;
}

// Einen gemerkten Stand zeigen. Ansicht, Startpunkt und der offene Baustein bleiben, der Song läuft weiter.
function showStep(text) {
  const fresh = fromSnapshot(text, song.id, knownSamples);
  // Was ausgewählt war, bleibt es. Beim Verschieben oder Ändern bleibt die Reihenfolge gleich, sonst zählt die Stelle.
  const place = (c) => [c.track, c.lane, c.baustein, c.start].join();
  const keep = (selected, before, after) => {
    if (before.length === after.length) return after.filter((_, i) => selected.has(before[i]));
    const places = new Set([...selected].map(place));
    return after.filter((c) => places.has(place(c)));
  };
  const clips = keep(timeline.selection, song.clips, fresh.clips);
  const parts = fresh.bausteine[editor.id] && keep(editor.childSel, editor.baustein.children, fresh.bausteine[editor.id].children);
  const marks = parts && editor.marksFor(fresh.bausteine[editor.id]);
  if (player.mode === 'baustein' && !fresh.bausteine[player.bausteinId]) player.stop();
  sectionPanel.close();
  fresh.roomBars = Math.max(fresh.roomBars, song.roomBars); // sonst spränge die Ansicht, wenn sie weit hinten steht
  swapSong(fresh);
  editor.back = editor.back.filter((id) => song.bausteine[id]);
  if (parts) {
    editor.childSel = new Set(parts);
    editor.restoreMarks(marks);
    editor.hoverChild = null;
    editor.flash = '';
    editor.render();
  } else if (editor.id) editor.close();
  if (clips.length) timeline.select(clips);
  along.render();
  renderLibrary();
  renderSounds();
  renderSongMenu();
  updatePosition(timeline.cursorBeat);
  saveSoon();
  // Erst nach diesem Schritt steht fest, was noch geht.
  queueMicrotask(updateUndo);
}

// ---------- Ebenen links ----------

const heads = document.getElementById('track-heads');
function renderHeads() {
  heads.innerHTML = '<div class="head-spacer"></div>';
  const addSection = document.createElement('button');
  addSection.type = 'button';
  addSection.className = 'section-add';
  addSection.textContent = '+ Abschnitt';
  addSection.title = 'Ab dem grünen Startpunkt einen Abschnitt wie Intro oder Drop beschriften. Liegt dort schon einer, wird er hier geteilt.';
  addSection.addEventListener('click', () => {
    const bar = Math.floor(timeline.cursorBeat / BEATS_PER_BAR);
    const s = addSectionAt(song, bar);
    changed();
    const x = timeline._x(bar * BEATS_PER_BAR);
    if (x < 0 || x > timeline.width) timeline.centerOn(bar * BEATS_PER_BAR);
    sectionPanel.open(s);
  });
  const scaffold = document.createElement('button');
  scaffold.type = 'button';
  scaffold.className = 'section-add scaffold-btn';
  scaffold.textContent = '+ Song-Gerüst';
  scaffold.title = 'Starthilfe: Intro, Aufbau, Pause und Drop als leere Abschnitte einfügen, passend zum Stil';
  scaffold.addEventListener('click', () => scaffoldPanel.open());
  heads.firstChild.append(addSection, scaffold);
  heads.append(...songFxHead());
  if (song.soundLane.pos === 'top') heads.appendChild(soundHead());
  for (const t of song.tracks) {
    const head = document.createElement('div');
    head.className = 'track-head';
    head.classList.toggle('closed', !!t.closed);
    head.style.height = (t.closed ? CLOSED_ROW_H : ROW_H) + 'px';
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
    head.dataset.id = t.id;
    const title = document.createElement('div');
    title.className = 'track-title';
    title.append(trackFold(t), label);
    head.appendChild(title);
    const tools = document.createElement('div');
    tools.className = 'track-tools';
    tools.append(trackPlay(t), trackMute(t, head), trackFx(t));
    if (song.tracks.length > 1) tools.append(trackDelete(t));
    head.append(tools);
    // Eingeklappt sind die Knöpfe versteckt, dann zeigt ein bunter Streifen unten, dass Effekte an sind.
    heads.append(head, ...fxLaneHead(t, head));
  }
  const add = document.createElement('button');
  add.type = 'button';
  add.className = 'track-add';
  add.style.height = ADD_ROW_H + 'px';
  add.textContent = '+ Ebene';
  add.title = 'Neue leere Ebene anlegen';
  add.addEventListener('click', () => {
    const t = addTrack(song);
    tracksChanged();
    // Name gleich markiert, damit man direkt lostippen kann.
    const label = heads.querySelector(`.track-head[data-id="${CSS.escape(t.id)}"] .track-name`);
    label.focus();
    getSelection().selectAllChildren(label);
  });
  heads.appendChild(add);
  if (song.soundLane.pos !== 'top') heads.appendChild(soundHead());
}

// Zeigt am Kopf einer Ebene, ob Effekte an sind, und gibt den Kopf ihrer Effekt-Spur zurück: [] wenn sie zu ist.
function fxLaneHead(t, head) {
  const show = () => {
    head.classList.toggle('has-fx', usedFx(t).length > 0);
    head.style.setProperty('--fxs', trackStripes(t));
  };
  show();
  return laneOpen(t) ? [laneHead(t, {
    onEffect: (key) => { t.fxLane = key; layoutChanged(); },
    onValue: () => { show(); timeline.requestDraw(); saveSoon(); },
    onDone: syncPrints,
    onRemove: () => { setTrackCurve(t, t.fxLane, null); layoutChanged(); },
  })] : [];
}

// Zeile „Ganzer Track“ über den Ebenen: Effekte, die für alles im Song gelten.
function songFxHead() {
  const t = song.songFx, head = document.createElement('div'), name = document.createElement('span');
  head.className = 'song-fx-head';
  head.style.height = SONG_ROW_H + 'px';
  name.textContent = t.name;
  name.title = 'Effekte hier gelten für alle Ebenen und die Sound-Ebene, zusätzlich zu deren eigenen';
  head.append(name, trackFx(t, 'Effekte auf den ganzen Track legen, auch als Kurve'));
  return [head, ...fxLaneHead(t, head)];
}

// Pfeil vor dem Namen: klappt die Ebene ein und aus. Am Klang ändert das nichts, gespeichert wird es mit dem Song.
function trackFold(t) {
  const fold = document.createElement('button');
  fold.type = 'button';
  fold.className = 'track-fold';
  fold.textContent = t.closed ? '►' : '▼';
  fold.title = t.closed ? 'Ebene ausklappen' : 'Ebene einklappen';
  fold.setAttribute('aria-expanded', String(!t.closed));
  fold.setAttribute('aria-label', `${t.name} ${t.closed ? 'ausklappen' : 'einklappen'}`);
  fold.addEventListener('click', () => {
    if (t.closed) delete t.closed; else t.closed = true;
    layoutChanged();
  });
  return fold;
}

// Play-Knopf einer Ebene: nur sie allein, einmal ab dem Startpunkt.
function trackPlay(t) {
  const play = document.createElement('button');
  play.type = 'button';
  play.className = 'mini-btn track-play';
  play.dataset.track = t.id;
  play.addEventListener('click', () => {
    if (player.solo === t.id) player.stop();
    else player.playTrack(t.id, timeline.cursorBeat);
    updateTransport();
  });
  updateTrackPlay(play);
  return play;
}

function updateTrackPlay(play) {
  const { track } = play.dataset, on = player.solo === track;
  play.textContent = on ? '■' : '►';
  play.classList.toggle('on', on);
  play.disabled = !on && !song.clips.some((c) => c.track === track);
  play.title = on ? 'Stopp (Leertaste)' : play.disabled ? 'Auf dieser Ebene liegt noch nichts' : 'Nur diese Ebene einmal abspielen, ab der grünen Start-Linie';
  play.setAttribute('aria-label', `${song.tracks.find((t) => t.id === track)?.name} ${on ? 'stoppen' : 'allein abspielen'}`);
}

function updateTrackPlays() {
  for (const play of heads.querySelectorAll('.track-play')) updateTrackPlay(play);
}

// Mute-Knopf einer Ebene. Gilt sofort, auch mitten im Ton, und wird mit dem Song gespeichert.
function trackMute(t, head) {
  const mute = document.createElement('button');
  mute.type = 'button';
  mute.className = 'mini-btn track-mute';
  mute.textContent = 'M';
  const show = () => {
    mute.classList.toggle('on', !!t.muted);
    mute.setAttribute('aria-pressed', String(!!t.muted));
    mute.setAttribute('aria-label', `${t.name} stummschalten`);
    mute.title = t.muted ? 'Ebene wieder anschalten' : 'Mute: Ebene stummschalten';
    head.classList.toggle('muted-row', !!t.muted);
  };
  mute.addEventListener('click', () => {
    if (t.muted) delete t.muted; else t.muted = true;
    if (t.muted && player.solo !== t.id) sound.silence(trackOwner(t.id));
    show();
    changed();
    timeline.requestDraw();
  });
  show();
  return mute;
}

// FX-Knopf einer Ebene: klappt darunter die Spur für ihre Effekte auf und zu.
function trackFx(t, tip = 'Effekte auf die ganze Ebene legen, auch als Kurve') {
  const fx = document.createElement('button'), open = laneOpen(t);
  fx.type = 'button';
  fx.className = 'mini-btn track-fx';
  fx.classList.toggle('open', open);
  fx.textContent = 'FX';
  const used = usedFx(t).map((e) => e.name).join(', ');
  fx.title = `${open ? 'Effekt-Spur zuklappen' : tip}${used ? `\nAn: ${used}` : ''}`;
  fx.setAttribute('aria-expanded', String(open));
  fx.setAttribute('aria-label', `Effekte auf ${t.name}`);
  fx.addEventListener('click', () => {
    if (open) { delete t.fxLane; layoutChanged(); } else openFxLane(t);
  });
  return fx;
}

function openFxLane(t) {
  t.fxLane ||= usedFx(t)[0]?.key || 'filter';
  delete t.closed;
  layoutChanged();
}

// Löschen-Knopf einer Ebene. Liegt etwas darauf, muss man zweimal klicken.
function trackDelete(t) {
  const del = document.createElement('button');
  del.type = 'button';
  del.className = 'mini-btn track-del';
  del.textContent = '✕';
  del.title = 'Ebene löschen';
  let armed = false;
  del.addEventListener('click', () => {
    const n = song.clips.filter((c) => c.track === t.id).length;
    if (n && !armed) {
      armed = true;
      del.textContent = 'weg?';
      del.title = `Noch einmal klicken: Ebene löschen, mit ${n === 1 ? 'dem Baustein' : `allen ${n} Bausteinen`} darauf`;
      del.classList.add('danger');
      setTimeout(() => { armed = false; del.textContent = '✕'; del.title = 'Ebene löschen'; del.classList.remove('danger'); }, 3000);
      return;
    }
    removeTrack(song, t.id);
    tracksChanged();
  });
  return del;
}

function tracksChanged() {
  timeline.tracksChanged();
  layoutChanged();
}

function setSoundOpen(open) {
  song.soundLane.open = open;
  timeline.soundEdit = false;
  layoutChanged();
}

// Kopf der Sound-Ebene: Name (klappt auf und zu), Knöpfe (oben/unten, größer/kleiner, bearbeiten, leeren) und die Namen der Sounds.
// Eine Zeile hat jeder Sound, der im Song zu hören ist. Mit ✕ blendet man ihn dort aus, am Klang ändert das nichts.
// Minimiert steht dort nur noch, wie viele Sounds es sind.
function soundHead() {
  const head = document.createElement('div');
  head.className = 'sound-head';
  head.style.height = timeline.soundH + 'px';
  head.style.setProperty('--row', timeline.soundRowH + 'px');
  const side = document.createElement('div');
  side.className = 'sound-side';
  const min = !song.soundLane.open;
  const name = document.createElement('button');
  name.type = 'button';
  name.className = 'sound-title';
  name.textContent = min ? '► Sounds' : '▼ Sounds';
  name.title = min ? 'Sound-Ebene aufklappen'
    : 'Sound-Ebene minimieren. Hier liegen einzelne Schläge direkt im Song, ohne Baustein. Mit ✎ setzt und löschst du sie.';
  name.setAttribute('aria-expanded', String(!min));
  name.addEventListener('click', () => setSoundOpen(min));
  if (min) {
    head.classList.add('min');
    const count = document.createElement('span');
    count.className = 'sound-count';
    const n = timeline.sounds.length;
    count.textContent = n;
    count.title = `${n} ${n === 1 ? 'Sound' : 'Sounds'} im Song${timeline.hiddenSounds.length ? `, dazu ${timeline.hiddenSounds.length} ausgeblendet` : ''}`;
    head.append(name, count);
    return head;
  }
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
  const edit = btn('✎', timeline.soundEdit ? 'Bearbeiten beenden' : 'Schläge bearbeiten: hineinzoomen, dann Kästchen anklicken', () => {
    timeline.soundEdit = !timeline.soundEdit;
    timeline.resize();
    renderHeads();
  });
  edit.classList.add('sound-edit');
  edit.classList.toggle('on', timeline.soundEdit);
  edit.setAttribute('aria-pressed', String(timeline.soundEdit));
  const tools = document.createElement('div');
  tools.className = 'sound-tools';
  tools.append(
    btn(top ? '⤓' : '⤒', top ? 'Sound-Ebene nach unten' : 'Sound-Ebene nach oben', () => {
      song.soundLane.pos = top ? 'bottom' : 'top';
      layoutChanged();
    }),
    btn(song.soundLane.big ? '−' : '+', song.soundLane.big ? 'Sound-Ebene kleiner' : 'Sound-Ebene größer', () => {
      song.soundLane.big = !song.soundLane.big;
      layoutChanged();
    }),
    edit, soundClear());
  side.append(name, tools);
  const names = document.createElement('div');
  names.className = 'sound-names';
  const { sounds, hiddenSounds } = timeline;
  names.append(...sounds.map((inst) => soundRow(inst, false)));
  if (!sounds.length && !hiddenSounds.length) {
    const empty = document.createElement('span');
    empty.className = 'sound-empty';
    empty.textContent = 'Noch keine im Song';
    names.append(empty);
  }
  if (hiddenSounds.length) {
    const open = timeline.showHidden;
    const more = document.createElement('button');
    more.type = 'button';
    more.className = 'sound-more';
    more.style.height = SOUND_FOOT + 'px';
    more.textContent = `${open ? '▼' : '►'} ${hiddenSounds.length} hidden`;
    more.title = open ? 'Ausgeblendete Sounds wieder zuklappen' : 'Ausgeblendete Sounds zeigen, zum Zurückholen';
    more.setAttribute('aria-expanded', String(open));
    more.addEventListener('click', () => {
      timeline.showHidden = !open;
      timeline.resize();
      renderHeads();
    });
    names.append(more, ...timeline.shownHidden.map((inst) => soundRow(inst, true)));
  }
  head.append(side, names);
  return head;
}

// Eine Zeile der Sound-Ebene: Name zum Anhören, davor der Knopf zum Ausblenden oder Zurückholen.
function soundRow(inst, hidden) {
  const row = document.createElement('div');
  row.className = 'sound-row';
  row.classList.toggle('off', hidden);
  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.className = 'sound-hide';
  toggle.textContent = hidden ? '+' : '✕';
  toggle.title = hidden ? `„${inst.name}“ hier wieder zeigen` : `„${inst.name}“ hier ausblenden. Zu hören ist der Sound weiterhin.`;
  toggle.setAttribute('aria-label', `${inst.name} ${hidden ? 'wieder zeigen' : 'ausblenden'}`);
  toggle.addEventListener('click', () => {
    const others = song.soundLane.hidden.filter((id) => id !== inst.id);
    song.soundLane.hidden = hidden ? others : [...others, inst.id];
    layoutChanged();
  });
  const name = document.createElement('button');
  name.type = 'button';
  name.className = 'sound-name';
  name.textContent = inst.name;
  if (inst.color) name.style.color = inst.color;
  name.title = `${inst.name} · Klicken zum Anhören`;
  name.addEventListener('click', () => (isSynth(inst.id) && !isFileNote(inst.id) ? sound.playNote(inst.id, 0, (60 / song.tempo) * 0.75) : sound.play(inst.id)));
  row.append(toggle, name);
  return row;
}

// Alle Schläge der Sound-Ebene auf einmal löschen. Liegen dort welche, muss man zweimal klicken.
function soundClear() {
  const TITLE = 'Alle Schläge löschen, die hier direkt gesetzt sind. Die Bausteine bleiben, wie sie sind.';
  const del = document.createElement('button');
  del.type = 'button';
  del.className = 'mini-btn sound-clear';
  del.textContent = '✕';
  del.title = TITLE;
  let armed = false;
  del.addEventListener('click', () => {
    const rows = Object.values(song.free);
    const n = rows.reduce((sum, row) => sum + row.filter(Boolean).length, 0);
    if (!n) return;
    if (!armed) {
      armed = true;
      del.textContent = `${n} weg?`;
      del.title = `Noch einmal klicken: ${n === 1 ? 'den einen gesetzten Schlag' : `alle ${n} gesetzten Schläge`} löschen`;
      del.classList.add('danger');
      setTimeout(() => { armed = false; del.textContent = '✕'; del.title = TITLE; del.classList.remove('danger'); }, 3000);
      return;
    }
    for (const row of rows) row.fill(0);
    layoutChanged();
  });
  return del;
}

function layoutChanged() {
  timeline.resize();
  renderHeads();
  changed();
}
// ---------- Zeitleiste ----------

const tooltip = document.getElementById('tooltip');
const taktWort = (n) => (n === 1 ? 'Takt' : 'Takte');

let seekTimer = 0;
function jumpSong() {
  clearTimeout(seekTimer);
  seekTimer = 0;
  if (player.mode !== 'song') return;
  if (player.solo) player.playTrack(player.solo, timeline.cursorBeat);
  else player.playSong(timeline.cursorBeat); // hält kurz an und startet neu, deshalb den Knopf wieder auf Stopp stellen
  updateTransport();
}

// ---------- Song-Gerüst: leere Abschnitte mit Hinweisen ----------

const scaffoldPanel = new ScaffoldPanel({
  dialog: document.getElementById('scaffold'),
  getSong: () => song,
  onInsert: (style, options) => {
    if (isEmpty(song)) {
      song.tempo = tempoInput.value = style.bpm;
      tempoChanged();
    }
    insertScaffold(song, style, options);
    fitLength(song);
    timeline.setStart(options.from * BEATS_PER_BAR);
    changed();
    timeline.fit();
  },
  onRemove: () => { removeScaffold(song); changed(); },
});
const planBar = new PlanBar({
  root: document.getElementById('plan-bar'),
  getSong: () => song,
  onListen: (id) => (isSynth(id) && !isFileNote(id) ? sound.playNote(id, 0, NOTE_SEC) : sound.play(id)),
  onReference: ({ style, part }) => reference.openAt(style, part),
  onHide: () => { dropPlans(song); changed(); },
});
function showPlan(beat = player.mode === 'song' && timeline.playBeat != null ? timeline.playBeat : timeline.cursorBeat) {
  planBar.show(Math.floor(beat / BEATS_PER_BAR));
}

let looping = false; // siehe loopSection()
let sectionPanel = null; // kommt gleich nach der Zeitleiste
const timeline = new Timeline({
  canvas: document.getElementById('timeline'),
  minimap: document.getElementById('minimap'),
  song,
  rowHeight: ROW_H,
  onHover: (info) => {
    if (!info) { tooltip.hidden = true; return; }
    const { baustein: b, uses, clip, clientX, clientY } = info;
    const startBar = posText(clip.start);
    tooltip.innerHTML = '';
    const title = document.createElement('strong');
    title.style.color = b.color;
    title.textContent = b.name;
    const kombi = kindText(b);
    tooltip.append(title, document.createElement('br'),
      `${kombi ? kombi + ' · ' : ''}${lengthFull(placeSteps(song, clip))} lang · kommt ${uses}× vor`, document.createElement('br'));
    const badges = badgesOf(clip);
    if (badges.length) tooltip.append(`Nur hier: ${badges.join(' · ')}`, document.createElement('br'));
    if (placeSteps(song, clip) < b.steps / speedOf(clip) - 1e-6) tooltip.append(`Gekürzt, ganz wären es ${lengthFull(b.steps / speedOf(clip))}`, document.createElement('br'));
    const muted = document.createElement('span');
    muted.className = 'muted';
    muted.textContent = `startet bei ${startBar} · Doppelklick: alle ${uses} auswählen · Rand nach innen ziehen: kürzen, nach außen: duplizieren`;
    tooltip.append(muted);
    tooltip.hidden = false;
    tooltip.style.left = clientX + 14 + 'px';
    tooltip.style.top = clientY + 14 + 'px';
  },
  // Läuft der Song, springt er mit. Beim Ziehen erst, wenn die Maus kurz ruht, sonst stottert es.
  onSeek: (beat, dragging) => {
    updatePosition(beat);
    updateStart();
    clearTimeout(seekTimer);
    seekTimer = 0;
    if (dragging) seekTimer = setTimeout(jumpSong, 120);
    else jumpSong();
  },
  onSeekEnd: () => { if (seekTimer) jumpSong(); },
  onSection: (s) => sectionPanel.open(s),
  onSectionHover: (info) => {
    if (!info || (sectionPanel.section && !info.dragging)) { tooltip.hidden = true; return; }
    const { section: s, clientX, clientY, dragging, moving, carried } = info;
    tooltip.innerHTML = '';
    if (s) {
      const title = document.createElement('strong');
      title.style.color = sectionColor(s);
      title.textContent = s.name;
      tooltip.append(title, document.createElement('br'), sectionText(s, song.tempo));
    }
    if (!dragging || moving) {
      const hint = document.createElement('span');
      hint.className = 'muted';
      hint.textContent = moving ? (carried == null ? 'Strg dazu: Bausteine mitnehmen' : `nimmt ${carried} ${carried === 1 ? 'Baustein' : 'Bausteine'} mit`)
        : s ? 'Klick: Name und Farbe · Ziehen: verschieben, mit Strg samt Bausteinen · Rand ziehen: länger / kürzer' : 'Ziehen: neuen Abschnitt anlegen, z. B. Intro oder Drop';
      if (s) tooltip.append(document.createElement('br'));
      tooltip.append(hint);
    }
    tooltip.hidden = false;
    tooltip.style.left = clientX + 14 + 'px';
    tooltip.style.top = clientY + 14 + 'px';
  },
  onViewChange: () => sectionPanel?.place(),
  onOpen: (id) => openEditor(id),
  onChange: changed,
  onLane: () => { renderHeads(); changed(); },
  onSongRow: () => { if (!laneOpen(song.songFx)) openFxLane(song.songFx); },
  onPreview: (id) => { if (!player.playing) sound.play(id); },
  onSelect: () => renderSelection(),
  onPick: () => followSelection(),
  // Clips unten aus der Zeitleiste ziehen: Sie bleiben im Song, wo sie sind, und kommen nur zum Mithören mit.
  canCarry: () => !!editor.id,
  onCarry: carryClip,
  onCarryEnd: endCarry,
  carryBottom: () => along.root.getBoundingClientRect().bottom,
});
sectionPanel = new SectionPanel({
  root: document.getElementById('section-panel'),
  getSong: () => song,
  getX: (bar) => timeline._x(bar * BEATS_PER_BAR),
  onChange: changed,
  onPlay: (s) => {
    timeline.cursorBeat = s.from * BEATS_PER_BAR;
    player.playSong(timeline.cursorBeat);
    updateTransport();
  },
  isLooping: (s) => loopSection() === s,
  onLoop: (s) => {
    if (loopSection() === s) { setLoop(false); return; }
    timeline.setStart(s.from * BEATS_PER_BAR);
    setLoop(true);
    if (player.mode !== 'song') player.playSong(timeline.cursorBeat);
  },
  onRemove: (s) => { removeSection(song, s); changed(); },
});
timeline.loopSection = loopSection;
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
  onClose: () => { along.render(); renderLibrary(); renderSounds(); },
  useCount: () => timeline.useCount,
  onAddSample: (file) => uploadFiles([file], true),
  onUseSound: (id) => useSound(id),
  onSelectParts: () => timeline.clearSelection(), // ausgewählt ist immer nur an einer Stelle etwas, sonst wäre unklar, was die Tasten meinen
  onInstruments: () => soundsChanged(),
  onRenameSample: (id, name) => renameSound(id, name),
  onSaveSound: (id, tune, name) => saveTunedSound(id, tune, name),
  onBuildSound: (id) => {
    const meta = listLibrary().find((x) => x.id === id) || song.samples.find((x) => x.id === id);
    openSound(meta);
  },
  onLab: (id) => openLab(`baustein:${id}`),
  onLayout: () => along.layout(),
  onShare: shareBaustein,
  prints, onChain: syncPrints,
});

// ---------- Mithören: andere Bausteine beim Anhören mitlaufen lassen ----------

const along = new Along({
  root: document.getElementById('along'),
  button: editor.root.querySelector('.ed-along'),
  song,
  getId: () => editor.id,
  getGrid: () => editor.gridAt(),
  onSilence: (id) => sound.silence(id),
});
player.along = (id) => along.audible(id);
player.bausteinLoop = (id) => editor.loopSteps(id);
new ResizeObserver(() => along.layout()).observe(editor.root);

// ---------- Eigene Samples ----------

// Nach Änderungen an den eigenen Sounds alles neu zeichnen, was sie zeigt.
function soundsChanged() {
  layoutChanged();
  if (editor.id) editor.render();
  renderMixer();
  renderSounds();
}

// Klang-Datei prüfen und in die Sound-Bibliothek legen (Datei in die Browser-Datenbank).
// Gibt den Eintrag zurück oder wirft einen Fehler mit verständlicher Meldung.
async function uploadSound(file) {
  if (file.size > MAX_BYTES) throw new Error(`„${file.name}" ist zu groß (höchstens ${MAX_BYTES / 1024 / 1024} MB).`);
  const id = newSampleId();
  let bytes, buf;
  try {
    bytes = await file.arrayBuffer();
    buf = await sound.loadSample(id, bytes);
  } catch {
    throw new Error(`„${file.name}" kann der Browser nicht als Klang lesen. WAV oder MP3 klappt fast immer.`);
  }
  if (buf.duration > MAX_SECONDS) {
    delete sound.sampleBuffers[id];
    throw new Error(`„${file.name}" ist ${Math.round(buf.duration)} Sekunden lang. Höchstens ${MAX_SECONDS} Sekunden gehen.`);
  }
  try { await putSampleData(id, bytes); } catch {
    throw new Error('Der Browser hat keinen Platz mehr für den Sound.');
  }
  const meta = { id, name: file.name.replace(/\.[^.]+$/, '').trim().slice(0, 24) || 'Sound', ...shapeOf(buf) };
  addToLibrary(meta, ownFolders.target);
  return meta;
}

// Mehrere Dateien hochladen. toSong: gleich als Zeile in den offenen Song nehmen (aus dem Editor).
async function uploadFiles(files, toSong) {
  if (!toSong) setSoundTab(OWN_TAB); // damit man die neuen Karten sieht
  const note = (t) => { if (toSong) editor.sampleNote(t); else soundNote(t); };
  const done = [];
  for (const f of files) {
    note(`Lade „${f.name}" …`);
    try {
      const meta = await uploadSound(f);
      done.push(meta.name);
      if (toSong) { addSampleSound(song, { ...meta }); editor.add(meta.id); }
    } catch (err) {
      soundsChanged();
      note(err.message);
      return;
    }
  }
  soundsChanged();
  if (!done.length) return;
  const names = done.map((n) => `„${n}"`).join(', ');
  note(toSong
    ? `✓ ${names} ${done.length > 1 ? 'liegen' : 'liegt'} jetzt in der Sound-Bibliothek und ${done.length > 1 ? 'sind Zeilen' : 'ist eine Zeile'} im Raster.`
    : `✓ ${names} ${done.length > 1 ? 'liegen' : 'liegt'} jetzt in der Sound-Bibliothek. Zuschneiden und ausfaden: „Edit“ auf der Karte.`);
}

const findSound = (id) => DRUM_BY_ID[id] || SYNTH_BY_ID[id] || listLibrary().find((x) => x.id === id) || song.samples.find((x) => x.id === id);

// Braucht er eine Klang-Datei?
const needsFile = (meta) => !DRUM_BY_ID[meta.id] && (!SYNTH_BY_ID[meta.id] || !!SYNTH_BY_ID[meta.id].file) && !meta.base && !meta.kit;

// Sound beim offenen Song anmelden, falls er dort noch fehlt.
function takeSound(id, meta) {
  if (DRUM_BY_ID[id] || SYNTH_BY_ID[id]) addVariant(song, id);
  else if (!song.samples.some((x) => x.id === id)) {
    addSampleSound(song, soundMeta(meta));
    loadSongSamples();
  }
}

// Sound aus der Bibliothek (eingebaut oder eigener) in den offenen Baustein nehmen.
// Ist keiner offen, kommen Drums und eigene Sounds nur in den Song: als Zeile in der Sound-Ebene.
function useSound(id) {
  const meta = findSound(id);
  if (!meta) return;
  takeSound(id, meta);
  if (editor.id) {
    const text = `✓ „${meta.name}" ist jetzt im Baustein „${editor.baustein.name}".`;
    editor.sampleNote(text);
    editor.add(id);
    soundNote(text);
  } else {
    soundsChanged();
    soundNote(`✓ „${meta.name}" ist jetzt im Song. Zum Benutzen: in die Zeitleiste ziehen oder erst einen Baustein öffnen.`);
  }
}

// ---------- Sounds direkt in die Zeitleiste ziehen ----------
// Der Sound bekommt einen Baustein, in dem nur er selbst steckt (siehe soundBaustein). Klang-Dateien vom Computer gehen genauso.

let soundDrag = null; // Kennung des Sounds, der gerade gezogen wird. Beim Ziehen verrät der Browser sie nicht.
const songView = document.getElementById('song-view');
const FILE_GHOST = 16; // Länge einer Datei in Steps, solange sie noch keiner kennt
const dragsFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files');

// Wo würde er landen? null, wenn die Maus nicht über einer Ebene ist.
function soundSpot(e, steps, id) {
  const r = timeline.canvas.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
  if (x < 0 || x > r.width || y < timeline.tracksTop || y > r.height || timeline.inSound(y)) return null;
  return { ...timeline.positionAt(x, y, steps / STEPS_PER_BEAT, 0, snapOf(e)), steps, color: findSound(id)?.color || OWN_COLOR };
}

function setSoundGhost(spot) {
  timeline.ghost = spot;
  timeline.requestDraw();
}

// Setzt den Sound an die Stelle { track, start } und gibt den Clip zurück. Ohne track auf eine neue Ebene.
async function placeSound(id, { track, start }) {
  const meta = findSound(id);
  if (!meta) return null;
  const target = song.id;
  if (needsFile(meta) && !(await soundBuffer(id, takeOf(meta)))) throw new Error(`Die Klang-Datei zu „${meta.name}" fehlt in diesem Browser.`);
  if (song.id !== target || (track && !song.tracks.some((t) => t.id === track))) return null; // inzwischen anderer Song oder Ebene weg
  history.commit(); // jeder Sound ist ein eigener Schritt, auch wenn das Laden gedauert hat
  takeSound(id, meta);
  const clip = { track: track || addTrack(song).id, baustein: soundBaustein(song, id, meta.name), start };
  clip.start = Math.max(0, Math.min(start, MAX_BARS * BEATS_PER_BAR - placeBeats(song, clip)));
  song.clips.push(clip);
  if (!track) tracksChanged();
  soundsChanged();
  return clip;
}

// Dateien vom Computer: in die Bibliothek legen und hintereinander einsetzen, jede ab dem nächsten freien Takt.
async function placeFiles(files, { track, start }) {
  const target = song.id;
  setSoundTab(OWN_TAB);
  for (const f of files) {
    soundNote(`Lade „${f.name}" …`);
    const meta = await uploadSound(f);
    if (song.id !== target) { renderSounds(); return; }
    const clip = await placeSound(meta.id, { track, start });
    if (!clip) return;
    start = Math.ceil((clip.start + placeBeats(song, clip)) / BEATS_PER_BAR) * BEATS_PER_BAR;
    soundNote(`✓ „${meta.name}" liegt in der Zeitleiste und in der Sound-Bibliothek.`);
  }
}

document.addEventListener('dragstart', (e) => {
  soundDrag = (e.target.closest ? e.target : e.target.parentElement)?.closest('.sound-card, .plan-chip')?.dataset.id || null; // ist Text markiert, meldet Firefox den Text statt der Karte
  mixDrag = !soundDrag && listMixes().find((x) => x.id === e.target.closest?.('.mix-card')?.dataset.mix) || null;
  ownFolders.showDrag();
});
document.addEventListener('dragend', () => { soundDrag = null; endMixDrag(); setSoundGhost(null); ownFolders.showDrag(); });
document.addEventListener('dragover', (e) => {
  // Die Sounds stehen weiter unten auf der Seite: am oberen Rand hochscrollen, damit die Zeitleiste erreichbar ist.
  // Über den Ordnern erst ganz am Rand, sonst rutschen sie unter der Maus weg.
  if ((soundDrag || mixDrag) && e.clientY < (e.target.closest?.('.own-folders') ? 8 : 60)) window.scrollBy(0, -20);
});
songView.addEventListener('dragover', (e) => {
  if (!soundDrag && !dragsFiles(e)) return;
  e.preventDefault(); // auch daneben, sonst öffnet der Browser eine Datei statt der Seite
  const spot = soundSpot(e, soundDrag ? soloSteps(song, soundDrag) : FILE_GHOST, soundDrag);
  e.dataTransfer.dropEffect = spot ? 'copy' : 'none';
  setSoundGhost(spot);
});
songView.addEventListener('dragleave', (e) => { if (!songView.contains(e.relatedTarget)) setSoundGhost(null); });
songView.addEventListener('drop', (e) => {
  const id = soundDrag, files = [...e.dataTransfer.files];
  if (!id && !files.length) return;
  e.preventDefault();
  soundDrag = null;
  setSoundGhost(null);
  const spot = soundSpot(e, id ? soloSteps(song, id) : FILE_GHOST);
  if (!spot) return;
  (id ? placeSound(id, spot) : placeFiles(files, spot)).catch((err) => {
    soundsChanged();
    soundNote(err.message);
    soundSection.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  });
});

// ---------- Mischungen auf Bausteine ziehen ----------

let mixDrag = null; // die Mischung, die gerade gezogen wird
let mixOver = null; // Baustein unter der Maus

function endMixDrag() { mixDrag = null; showMixOver(null); }

// Auf welchem Baustein landet sie? In der Bibliothek, in der Zeitleiste oder im offenen.
function mixTarget(e) {
  const card = e.target.closest?.('#library .card[data-id]');
  if (card) return card.dataset.id;
  if (editor.id && e.target.closest?.('#editor')) return editor.id;
  if (!songView.contains(e.target)) return null;
  const r = timeline.canvas.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
  return (x >= 0 && x <= r.width && y >= timeline.tracksTop && y <= r.height && timeline.clipAt(x, y)?.baustein) || null;
}

function showMixOver(id) {
  if (id === mixOver) return;
  mixOver = id;
  timeline.hover = id && { baustein: id };
  timeline.requestDraw();
  for (const card of library.querySelectorAll('.card[data-id]')) card.classList.toggle('mix-over', card.dataset.id === id);
  document.getElementById('editor').classList.toggle('mix-over', !!id && id === editor.id);
}

document.addEventListener('dragover', (e) => {
  if (!mixDrag) return;
  const id = mixTarget(e);
  showMixOver(id);
  if (!id) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = 'copy';
});
document.addEventListener('drop', (e) => {
  const mix = mixDrag, id = mix && mixTarget(e);
  if (!mix) return;
  endMixDrag();
  if (!id) return;
  e.preventDefault();
  applyMix(id, mix);
});

// Die Mischung ersetzt die Effekte, die über dem ganzen Baustein liegen. Danach ist er einmal zu hören.
function applyMix(id, mix) {
  if (editor.id === id) editor.endProbe();
  const target = song.id, before = song.bausteine[id].chain;
  const put = (chain) => {
    const b = song.id === target && song.bausteine[id];
    if (!b) return;
    history.commit();
    setChain(b, structuredClone(chain));
    changed();
    if (editor.id === id) editor.render();
  };
  put(mix.chain);
  ownToast(`„${mix.name}“ liegt jetzt auf „${song.bausteine[id].name}“${before ? ' und ersetzt die Effekte von vorher' : ''}.`, () => put(before));
  syncPrints().then(() => { if (!player.playing && song.id === target && song.bausteine[id]) player.playBaustein(id, 0, true); });
}

function renameSound(id, name) {
  renameInLibrary(id, name);
  renameSampleSound(song, id, name);
  soundsChanged();
}

// Farbe eines eigenen Sounds. Sie gehört wie sein Name zur Bibliothek und gilt in allen Songs, ist also kein Schritt zum Zurücknehmen.
function colorSound(id, color) {
  history.commit();
  colorInLibrary(id, color);
  colorSampleSound(song, id, color);
  soundsChanged();
  history.rebase();
}

// Einen im Baustein veränderten Sound unter eigenem Namen in die Bibliothek legen. Das Original bleibt, wie es ist.
// Gespeichert wird nur, woraus er gemacht ist und wie die Regler stehen. Eine Klang-Datei wird dafür kopiert.
async function saveTunedSound(id, tune, name) {
  const src = sourceOf(id, tune);
  const from = DRUM_BY_ID[src.id] || INSTRUMENTS.find((x) => x.id === id) || { peak: 0.8, decay: 10 };
  const meta = {
    id: newSampleId(), name: name.slice(0, 24), peak: from.peak, decay: from.decay * lengthFactor(DRUM_BY_ID[src.id] ? src.tune : tune),
    base: DRUM_BY_ID[src.id] || (SYNTH_BY_ID[src.id] && !isFileNote(src.id)) ? src.id : undefined, tune: cleanTune({ ...src.tune, ring: undefined }), // ausklingen ist Sache der Spur
    ...(src.kit && { kit: src.kit, params: src.params, edited: Date.now() }),
  };
  if (!meta.base && !meta.kit) {
    const bytes = await getSampleData(src.id);
    if (!bytes) throw new Error('Die Klang-Datei zu diesem Sound fehlt in diesem Browser.');
    try { await putSampleData(meta.id, bytes); } catch { throw new Error('Der Browser hat keinen Platz mehr für den Sound.'); }
    // Kopie einer Aufnahme: ihre Effekte bleiben änderbar.
    const fx = sound.takes[src.id]?.fx;
    if (fx) Object.assign(meta, { [isLab(fx) ? 'lab' : 'fx']: fx, ...(isFileNote(src.id) && { note: SYNTH_BY_ID[src.id].type }), edited: Date.now() });
    await sound.loadSample(meta.id, bytes, fx);
  }
  addToLibrary(meta, ownFolders.target);
  setSoundTab(OWN_TAB);
  return `✓ „${meta.name}" liegt jetzt in der Bibliothek unter „Eigene Sounds“ und geht in jedem Song.`;
}

// ---------- Baukasten: Sounds selbst bauen ----------

const kitPanel = new KitPanel({
  dialog: document.getElementById('kit'), sound, player,
  getTempo: () => song.tempo,
  getBaustein: () => editor.baustein,
  onSave: saveKitSound,
  onShare: shareSound,
});

// meta: ein gebauter Sound zum Umbauen, fehlt = neuer.
function openKit(meta, kit = meta?.kit) {
  kitPanel.open(kit, meta);
  updateTransport();
}

// Gebauten Sound speichern. Mit id: den alten überschreiben, überall wo er benutzt wird. use: gleich in den offenen Baustein nehmen.
function saveKitSound({ id, name, kit, params, tune, peak, decay, use }) {
  const isNew = !id;
  const meta = soundMeta({ id: id || newSampleId(), name, color: findSound(id)?.color, kit, params, tune, peak, decay, edited: Date.now() });
  addToLibrary(meta, ownFolders.target);
  soundSaved(meta, { isNew, use });
}

// Nach dem Speichern aus einem der Fenster: überall den neuen Stand zeigen und den Sound auf Wunsch gleich in den offenen Baustein nehmen.
function soundSaved(meta, { isNew, use }) {
  waves.delete(meta.id);
  registerCustom(meta);
  updateSampleSound(song, meta);
  fitSolos(song);
  setSoundTab(OWN_TAB);
  soundsChanged();
  if (use) useSound(meta.id);
  else {
    soundNote(isNew ? `✓ „${meta.name}" liegt jetzt hier unter „Eigene Sounds“ und geht in jedem Song.` : `✓ „${meta.name}" ist geändert, überall wo du den Sound benutzt.`);
    soundSection.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }
}

// Karte in der Bibliothek, die den Baukasten öffnet.
function buildCard(kit) {
  const add = document.createElement('button');
  add.type = 'button';
  add.className = 'card add-card';
  add.textContent = `${KITS[kit].name} selbst bauen`;
  const parts = KITS[kit].groups.map((g) => g.name);
  add.title = `Aus ${parts.slice(0, -1).join(', ')} und ${parts.at(-1)} einen eigenen Sound bauen`;
  add.addEventListener('click', () => openKit(undefined, kit));
  return add;
}

// ---------- Mikrofon-Aufnahmen ----------

const recPanel = new RecPanel({
  dialog: document.getElementById('rec'), sound, player,
  getTempo: () => song.tempo,
  getBaustein: () => editor.baustein,
  getSong: recordingSong,
  onSave: saveRecording,
  onShare: shareSound,
  onLeave: () => soundNote('Deine Aufnahme ist noch nicht gespeichert. Sie wartet unter „Eigene Sounds“ bei „Aufnehmen“, bis du die Seite schließt.'),
});

// Zum Aufnehmen mit Track: der Song und welcher Teil gemeint sein dürfte. Ausgewählte Bausteine, sonst der Abschnitt am Startpunkt, sonst die Takte ab dort.
function recordingSong() {
  if (!song.clips.length) return null;
  const chosen = [...timeline.selection], bar = Math.min(song.songBars - 1, Math.floor(timeline.cursorBeat / BEATS_PER_BAR));
  const part = chosen.length ? {
    from: Math.floor(Math.min(...chosen.map((c) => c.start)) / BEATS_PER_BAR + 1e-6),
    to: Math.ceil(Math.max(...chosen.map((c) => c.start + placeBeats(song, c))) / BEATS_PER_BAR - 1e-6),
  } : sectionAt(song, bar) || { from: bar, to: bar + 8 };
  return { id: song.id, tempo: song.tempo, bars: song.songBars, sections: song.sections, part };
}

// Aufnahme genau an ihre Stelle im Song legen, auch zwischen den Rastern: auf eine Ebene, wo dort Platz ist, am liebsten eine leere, sonst auf eine neue.
async function placeRecording(meta, beat) {
  const end = Math.max(0, beat) + soloSteps(song, meta.id) / STEPS_PER_BEAT;
  const on = (t) => song.clips.filter((c) => c.track === t.id);
  const own = (c) => song.samples.some((s) => s.id === song.bausteine[c.baustein].solo && s.fx && !s.fx.file);
  const free = song.tracks.filter((t) => !t.muted && on(t).every((c) => own(c) && (c.start >= end - 1e-6 || c.start + placeBeats(song, c) <= beat + 1e-6)));
  const track = free.find((t) => on(t).length) || free[0];
  const clip = await placeSound(meta.id, { track: track?.id, start: beat });
  if (!clip) return;
  if (beat < 0) clip.from = -beat * STEPS_PER_BEAT; // vor dem Song ist kein Platz
  timeline.select([clip]);
  changed();
  soundNote(`✓ „${meta.name}" liegt ab Takt ${Math.floor(clip.start / BEATS_PER_BAR + 0.05) + 1} auf „${song.tracks.find((t) => t.id === clip.track).name}“ und hier unter „Eigene Sounds“.`);
}

// meta: gespeicherte Aufnahme oder Klang-Datei zum Ändern, fehlt = neue Aufnahme.
async function openRecorder(meta) {
  if (meta && !(await soundBuffer(meta.id, takeOf(meta)))) { soundNote(`Die Klang-Datei zu „${meta.name}" fehlt in diesem Browser.`); return; }
  recPanel.open(meta);
  updateTransport();
}

// Aufnahme speichern. Mit id: nur die Effekte ändern, überall wo sie benutzt wird. Sonst kommt bytes (die Aufnahme ohne Effekte) dazu,
// oder copyOf: der Sound, dessen Klang-Datei die neue auch bekommt. place: auf diesen Beat vom Song legen, null = nicht.
async function saveRecording({ id, bytes, copyOf, raw, fx, name, tune, use, place }) {
  const isNew = !id;
  id ||= newSampleId();
  if (isNew) {
    if (copyOf) bytes = await getSampleData(copyOf);
    try { await putSampleData(id, bytes); } catch { throw new Error('Der Browser hat keinen Platz mehr für den Sound.'); }
  }
  const buffer = await sound.setTake(id, raw, fx);
  const meta = soundMeta({ id, name, color: findSound(id)?.color, tune, fx, edited: Date.now(), ...shapeOf(buffer) });
  addToLibrary(meta, ownFolders.target);
  soundSaved(meta, { isNew, use });
  if (place !== null) await placeRecording(meta, place);
}

// ---------- Sound-Labor ----------

const labPanel = new LabPanel({
  dialog: document.getElementById('lab'), sound, player,
  getTempo: () => song.tempo,
  getBaustein: () => editor.baustein,
  getSources: labSources,
  loadSource: labSource,
  onSave: saveLabSound,
  onUnnamed: (id) => {
    renameSoundCard(id);
    soundList.querySelector('.card-rename')?.closest('.sound-card').scrollIntoView({ behavior: 'smooth', block: 'center' });
  },
  onSlices: saveSlices,
  onShare: shareSound,
  onLeave: () => soundNote('Dein Stand im Sound-Labor ist noch nicht gespeichert. Er wartet dort, bis du die Seite schließt.'),
});
document.getElementById('lab-open').addEventListener('click', () => openLab());

// Einen eigenen Sound ändern, jeden in seinem Fenster.
function openSound(meta) { if (meta.kit) openKit(meta); else if (meta.lab) editLabSound(meta); else openRecorder(meta); }

// key: 'sound:…' oder 'baustein:…', fehlt = weiter mit dem Angefangenen.
async function openLab(key) {
  try { await labPanel.open(key); } catch (err) {
    if (editor.id && key?.startsWith('baustein:')) editor.sampleNote(err.message); else soundNote(err.message);
  }
  updateTransport();
}

async function editLabSound(meta) {
  if (!(await soundBuffer(meta.id, takeOf(meta)))) { soundNote(`Die Klang-Datei zu „${meta.name}" fehlt in diesem Browser.`); return; }
  labPanel.edit(meta, sound.takes[meta.id].raw);
  updateTransport();
}

// Alles, was ins Labor kann.
function labSources() {
  const own = listLibrary().map((s) => ({ key: `sound:${s.id}`, name: s.name })).reverse();
  const bausteine = Object.entries(song.bausteine).filter(([, b]) => !isSolo(b)).map(([id, b]) => ({ key: `baustein:${id}`, name: b.name }));
  const builtIn = CATEGORIES.map((c) => ({ group: c.name, items: [...DRUMS, ...SYNTHS.filter((x) => !x.custom)].filter((x) => (x.cat || x.type) === c.id).map((x) => ({ key: `sound:${x.id}`, name: x.name })) }));
  return [{ group: 'Eigene Sounds', items: own }, { group: 'Bausteine in diesem Song', items: bausteine }, ...builtIn].filter((g) => g.items.length);
}

// Einen Sound oder Baustein so ausrechnen, wie er gerade klingt. Das wird die Klang-Datei des neuen Sounds. tone: Länge des Tons in Steps.
async function labSource(key, tone) {
  const [kind, id] = key.split(/:(.*)/);
  if (kind === 'baustein') {
    const { name, color } = song.bausteine[id];
    await Promise.all([loadSongSamples(), tempoReady]);
    const out = await bounceSong({ ...onlyBaustein(song, id), muted: {} }, sound);
    if (out.silent) throw new Error(`In „${name}“ ist noch nichts zu hören. Setz erst ein paar Schläge oder Töne.`);
    return { key, name, color, raw: labFile(out.dry, out.rate) };
  }
  const meta = findSound(id);
  if (needsFile(meta) && !(await soundBuffer(id, takeOf(meta)))) throw new Error(`Die Klang-Datei zu „${meta.name}" fehlt in diesem Browser.`);
  const raw = await Sound.dry(id, sound, tone * (60 / song.tempo / 4));
  const note = isSynth(id) ? (SYNTH_BY_ID[id] || meta).note || SYNTH_BY_ID[id]?.type || SYNTH_BY_ID[meta.base]?.type || kitSynth(id, meta.kit).type : undefined;
  const tonal = !!note && !isFileNote(id); // eine Klang-Datei hat schon ihre Länge
  return { key, name: meta.name, color: meta.color || (note ? ownColor({ id, kit: meta.kit, base: meta.base }) : undefined), tonal, note, raw: labFile([0, 1].map((c) => raw.getChannelData(c)), raw.sampleRate) };
}

// Stille am Ende weg, nie übersteuert und höchstens so lang wie eine Klang-Datei.
function labFile(sides, rate) {
  const peak = Math.max(...sides.map(peakOf)), most = Math.round(MAX_SECONDS * rate);
  let end = Math.min(sides[0].length, most);
  while (end > 1 && sides.every((d) => Math.abs(d[end - 1]) < peak * 0.001)) end--;
  const file = new AudioBuffer({ numberOfChannels: 2, length: end, sampleRate: rate }), fade = Math.min(end, Math.round(0.005 * rate));
  sides.forEach((d, c) => file.copyToChannel(d.slice(0, end).map((v, i) => v * Math.min(1, 0.98 / peak) * Math.min(1, (end - i) / fade)), c));
  return file;
}

// Labor-Sound speichern. Mit id: nur seine Kette ändern, überall wo er benutzt wird. copyOf: der Sound, dessen Klang-Datei der neue auch bekommt.
async function saveLabSound({ id, raw, lab, name, tune, use, copyOf, color, note }) {
  const isNew = !id;
  id ||= newSampleId();
  if (isNew) {
    const bytes = copyOf ? await getSampleData(copyOf) : encodeWav([0, 1].map((c) => raw.getChannelData(c)), raw.sampleRate);
    try { await putSampleData(id, bytes); } catch { throw new Error('Der Browser hat keinen Platz mehr für den Sound.'); }
  }
  const buffer = await sound.setTake(id, raw, lab);
  const meta = soundMeta({ id, name, color: findSound(id)?.color || color, tune, lab, note, edited: Date.now(), ...shapeOf(buffer) });
  addToLibrary(meta, ownFolders.target);
  soundSaved(meta, { isNew, use });
  return meta;
}

// Zerschnittene Stücke: jedes ein eigener Sound in einem neuen Ordner, alle zusammen ein neuer Baustein. hits: welches Stück auf welchem Step (siehe slices.js).
async function saveSlices({ name, tune, pieces, rate, steps, hits }) {
  // Die Nummer steht vorne, sonst fehlt sie in der schmalen Zeile vom Raster.
  const target = song.id, base = name.slice(0, NAME_MAX - 3).trim(), made = [];
  for (const { sides, color } of pieces) {
    const id = newSampleId(), same = sides.length > 1 && sides[0].every((v, i) => v === sides[1][i]);
    try { await putSampleData(id, encodeWav(same ? sides[0] : sides, rate)); } catch { throw new Error('Der Browser hat keinen Platz mehr für die Stücke.'); }
    const buffer = new AudioBuffer({ numberOfChannels: sides.length, length: sides[0].length, sampleRate: rate });
    sides.forEach((d, c) => buffer.copyToChannel(d, c));
    const lab = { from: name, chain: [] };
    made.push(soundMeta({ id, name: `${made.length + 1} ${base}`, color, tune, lab, edited: Date.now(), ...shapeOf(await sound.setTake(id, buffer, lab)) }));
  }
  if (song.id !== target) return;
  const folder = addFolder(`${base} Stücke`.slice(0, NAME_MAX));
  for (const meta of made) { addToLibrary(meta, folder.id); registerCustom(meta); }
  history.commit(); // das Ganze ist ein Schritt für Rückgängig
  for (const meta of made) takeSound(meta.id, meta);
  const key = newBaustein(song, null), b = song.bausteine[key];
  Object.assign(b, { name: `${base} zerschnitten`, steps, instruments: made.map((m) => m.id), pattern: Object.fromEntries(made.map((m) => [m.id, []])), hitSizes: {} });
  for (const { slice, s, len } of hits) {
    const { id } = made[slice];
    b.pattern[id][s] = 1;
    if (len) (b.hitSizes[id] ||= {})[s] = { len };
  }
  normalize(b);
  soundsChanged();
  changed();
  openEditor(key);
  soundNote(`✓ ${made.length} ${made.length === 1 ? 'Stück liegt' : 'Stücke liegen'} im Ordner „${folder.name}“ und im neuen Baustein „${b.name}“.`);
}

// Klang-Dateien aller Sounds des offenen Songs laden.
// Das Ergebnis ist fertig, sobald alle da sind.
function loadSongSamples() {
  loadingSounds++;
  return Promise.all(song.samples.filter((s) => !s.base && !s.kit && !sound.sampleBuffers[s.id]).map((s) => getSampleData(s.id)
    .then((bytes) => bytes && sound.loadSample(s.id, bytes, takeOf(s)))
    .catch(() => { /* fehlt oder kaputt: bleibt still */ }))).then(() => {
    loadingSounds--;
    // Erst jetzt ist bekannt, wie lang sie sind. Das ist kein Schritt zum Zurücknehmen.
    if (drumsToNotes(song)) {
      tracksChanged();
      soundsChanged();
      fitLength(song);
      history.rebase();
    }
    syncPrints();
  });
}

// Einmalig: Sounds, die schon vor der Bibliothek in Songs geladen wurden, in die Bibliothek übernehmen.
(function migrateSounds() {
  const FLAG = 'webaudiotool.sounds.migrated';
  if (localStorage.getItem(FLAG)) return;
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (!/^webaudiotool\.song\.s\d+$/.test(k)) continue;
    try { for (const m of JSON.parse(localStorage.getItem(k)).samples || []) addToLibrary(m); } catch { /* egal */ }
  }
  localStorage.setItem(FLAG, '1');
})();
markNotes();
loadSongSamples();

function showInEditor(id) {
  editor.open(id);
  along.render();
  renderLibrary();
  renderSounds();
}

// Was oben ausgewählt ist, liegt unten schon zum Bearbeiten bereit. Die Seite bleibt dabei, wo sie ist.
// Bei verschiedenen Bausteinen ist nicht klar, welcher gemeint ist, dann bleibt der bisherige offen.
function followSelection() {
  const id = selectedType();
  if (id && id !== editor.id) showInEditor(id);
}

function openEditor(id, behavior = 'smooth') {
  showInEditor(id);
  editor.root.scrollIntoView({ behavior, block: 'nearest' });
}

// ---------- Abspielen ----------

const playBtn = document.getElementById('play');
const rewindBtn = document.getElementById('rewind');
const tempoInput = document.getElementById('tempo');
const posLabel = document.getElementById('position');
tempoInput.value = song.tempo;

tempoInput.addEventListener('change', () => {
  const v = Math.round(Number(tempoInput.value));
  song.tempo = Number.isFinite(v) ? Math.min(260, Math.max(60, v)) : song.tempo;
  tempoInput.value = song.tempo;
  fitSolos(song);
  tempoChanged();
  changed();
});

// Echo und Stottern in Aufnahmen laufen im Tempo des Songs mit.
let tempoReady = Promise.resolve();
function tempoChanged() { return (tempoReady = retune()); }
async function retune() {
  const ids = await sound.setTempo(song.tempo);
  for (const id of ids) waves.delete(id);
  if (ids.length) renderSounds();
  syncPrints();
}

function toggleSong() {
  if (player.mode === 'song') player.stop();
  else player.playSong(timeline.cursorBeat);
  updateTransport();
}
playBtn.addEventListener('click', toggleSong);

// ---------- Loop: der Abschnitt am grünen Startpunkt läuft immer wieder ----------
// Wandert der Startpunkt in einen anderen Abschnitt, läuft der. Gespeichert wird das nicht, am Song ändert es nichts.

const loopBtn = document.getElementById('loop');
function loopSection() { return looping ? sectionAt(song, Math.floor(timeline.cursorBeat / BEATS_PER_BAR)) || null : null; }
player.repeat = loopSection;

function setLoop(on) {
  // Läuft der Song gerade, ist der Abschnitt gemeint, den man hört.
  const heard = on && player.mode === 'song' && timeline.playBeat != null && sectionAt(song, Math.floor(timeline.playBeat / BEATS_PER_BAR));
  if (heard && heard !== sectionAt(song, Math.floor(timeline.cursorBeat / BEATS_PER_BAR))) timeline.cursorBeat = heard.from * BEATS_PER_BAR;
  looping = on;
  updateStart();
  timeline.requestDraw();
}
loopBtn.addEventListener('click', () => setLoop(!looping));
updateStart();

player.onStart = updateTransport;
player.onStop = () => {
  timeline.playBeat = null;
  timeline.requestDraw();
  kitPanel.playStopped();
  recPanel.playStopped();
  labPanel.playStopped();
  editor.playStopped();
  along.setStep(null);
  updatePosition(timeline.cursorBeat);
  updateTransport();
};

function updateTransport() {
  const on = player.mode === 'song';
  playBtn.classList.toggle('active', on);
  updateStart();
  if (editor.id) editor.updatePlayButton();
  updateSelPlay();
  updateTrackPlays();
  timeline.solo = player.solo; // die anderen Ebenen sind so lange blass
  timeline.requestDraw();
  for (const button of library.querySelectorAll('.card-play')) updateCardPlay(button);
}

// Der Knopf sagt, wo es losgeht.
function updateStart() {
  const beat = timeline.cursorBeat;
  playBtn.textContent = player.mode === 'song' ? '■ Stopp' : beat ? `► Ab Takt ${Math.floor(beat / BEATS_PER_BAR) + 1}` : '► Abspielen';
  rewindBtn.disabled = !beat;
  const s = loopSection();
  loopBtn.textContent = !looping ? '⟳ Loop' : s ? `⟳ Loop: ${s.name}` : '⟳ Loop: hier ist kein Abschnitt';
  loopBtn.title = !looping ? 'Loop: den Abschnitt am grünen Startpunkt immer wieder abspielen. Läuft der Song, gilt der Abschnitt, den du gerade hörst (Taste L)'
    : s ? `„${s.name}“ läuft im Loop. Klick auf einen anderen Abschnitt im Lineal: der läuft im Loop. Noch einmal hier klicken: Loop aus (Taste L)`
      : 'Am grünen Startpunkt liegt kein Abschnitt, deshalb läuft der Song normal weiter. Abschnitte legst du im Streifen über dem Lineal an.';
  loopBtn.classList.toggle('active', looping);
  loopBtn.classList.toggle('idle', looping && !s);
  loopBtn.setAttribute('aria-pressed', String(looping));
  loopBtn.style.setProperty('--sc', s ? sectionColor(s) : '');
}

function rewind() {
  timeline.setStart(0);
  if (timeline.startBeat > 0) timeline.panBy(-timeline.startBeat);
}
rewindBtn.addEventListener('click', rewind);

function updatePosition(beat) {
  showPlan(beat);
  const bar = Math.floor(beat / BEATS_PER_BAR) + 1;
  const beatNo = Math.floor(beat - (bar - 1) * BEATS_PER_BAR) + 1;
  posLabel.textContent = `Takt ${bar} · Beat ${beatNo} · ${fmtTime(beat * 60 / song.tempo)}`;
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
    timeline.requestDraw();
    editor.setPlayStep(editor.id ? localStepInSong(editor.id, step) : -1);
    if (timeline.top?.kind === 'seek') return; // beim Ziehen im Lineal bestimmt die Maus die Stelle
    // Ansicht folgt, wenn die Linie rechts herausläuft.
    if (beat > timeline.startBeat + timeline.visibleBeats * 0.95 || beat < timeline.startBeat) {
      timeline.startBeat = beat - timeline.visibleBeats * 0.05;
      timeline._changed();
    }
    updatePosition(beat);
  } else if (player.mode === 'baustein' && editor.id === player.bausteinId) {
    const b = song.bausteine[editor.id];
    editor.setPlayStep(b ? Math.floor(step) % b.steps : -1);
    along.setStep(step);
  } else if (player.mode === 'clips' && timeline.selection.size) {
    timeline.playBeat = Math.min(...[...timeline.selection].map((c) => c.start)) + (step % player.clipLoop.len) / STEPS_PER_BEAT;
    timeline.requestDraw();
  }
}
requestAnimationFrame(frame);

function localStepInSong(id, step) {
  const b = song.bausteine[id];
  for (const c of song.clips) {
    if (c.baustein !== id) continue;
    const { from, to } = cutOf(song, c);
    const local = from + (step - c.start * STEPS_PER_BEAT) * speedOf(c);
    if (local >= from && local < to) return Math.floor(local);
  }
  return -1;
}

// ---------- Guide ----------

const guide = new Guide({ button: document.getElementById('guide-btn'), panel: document.getElementById('guide') });

// ---------- Referenz: wie die Stile gebaut sind ----------

const reference = new Reference({
  button: document.getElementById('ref-btn'),
  dialog: document.getElementById('ref'),
  onOpen: () => player.stop(),
  onOwnSong: (kind) => { flushSave(); openSong(createSong(kind)); },
});

// ---------- Analyze: fertige Songs ausmessen ----------

const analyze = new AnalyzePanel({
  button: document.getElementById('analyze-btn'),
  dialog: document.getElementById('analyze'),
  onOpen: () => player.stop(),
});

// ---------- Angehörte Sounds stoppen ----------

stopButton({
  sound, player,
  previewing: () => player.mode === 'baustein' && (player.once || !!editor.probe),
  busy: () => bounceBox.open || reference.open || analyze.open || !!recPanel.rec,
  onStop: () => { editor.stopPhrase(); kitPanel.hushed(); stopPlayhead(); },
});

// ---------- Tasten ----------

const zoomCenter = (f) => timeline.zoomAt(f, timeline.width / 2);
window.addEventListener('keydown', (e) => {
  if (e.target.closest('input, textarea, select, [contenteditable]')) return;
  if (bounceBox.open) return; // solange exportiert wird, darf sich nichts am Song ändern
  if (scaffoldPanel.dialog.open) return;
  if (reference.open) { reference.key(e); return; } // sonst würde hinter dem Fenster der Song bedient
  if (analyze.open) { analyze.key(e); return; }
  if (e.key === ' ') {
    e.preventDefault();
    if (player.playing && player.mode !== 'song') { player.stop(); updateTransport(); } else toggleSong();
  } else if (e.key === '+' || e.key === '=') zoomCenter(1.6);
  else if (e.key === '-') zoomCenter(1 / 1.6);
  else if (e.key === '?') guide.toggle();
  else if ((e.key === 'r' || e.key === 'R') && !e.ctrlKey && !e.metaKey && !document.querySelector('dialog[open]')) reference.toggle();
  else if ((e.key === 'a' || e.key === 'A') && !e.ctrlKey && !e.metaKey && !document.querySelector('dialog[open]')) analyze.toggle();
  else if ((e.key === 'l' || e.key === 'L') && !e.ctrlKey && !e.metaKey && !document.querySelector('dialog[open]')) setLoop(!looping);
  else if (e.key === '0') timeline.fit();
  else if (e.key === 'Home') { e.preventDefault(); rewind(); }
  else if ((e.key === 'm' || e.key === 'M') && !e.ctrlKey && !e.metaKey) setMixer(mixerPanel.hidden);
  else if ((e.key === 'd' || e.key === 'D') && !e.ctrlKey && !e.metaKey && (timeline.selection.size || editor.childSel.size)) {
    if (editor.childSel.size) editor.repeatParts(); else repeatSelection();
  }
  else if ((e.key === 'c' || e.key === 'C' || e.key === 'x' || e.key === 'X') && (e.ctrlKey || e.metaKey) && editor.copyMarked(e.key.toLowerCase() === 'x')) {
    e.preventDefault(); // Töne und Schläge im Baustein
    clipboard = null;
  } else if ((e.key === 'c' || e.key === 'C' || e.key === 'x' || e.key === 'X') && (e.ctrlKey || e.metaKey) && (timeline.selection.size || editor.childSel.size)) {
    e.preventDefault();
    copySelection(e.key.toLowerCase() === 'x');
  } else if ((e.key === 'v' || e.key === 'V') && (e.ctrlKey || e.metaKey)) {
    e.preventDefault();
    if (clipboard || !editor.pasteMarked()) pasteClips();
  } else if ((e.key === 'v' || e.key === 'V') && !e.altKey) setView(timeline.view === 'steps' ? 'curve' : 'steps');
  else if ((e.key === 'Delete' || e.key === 'Backspace') && (editor.deleteMarked() || editor.deleteParts())) e.preventDefault();
  else if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && editor.nudgeMarked(e.key === 'ArrowUp' ? -1 : 1)) e.preventDefault();
  else if (e.key === 'ArrowRight') timeline.panBy(timeline.visibleBeats * 0.2);
  else if (e.key === 'ArrowLeft') timeline.panBy(-timeline.visibleBeats * 0.2);
  else if ((e.key === 'Delete' || e.key === 'Backspace') && timeline.selection.size) {
    e.preventDefault();
    timeline.removeSelected();
  } else if ((e.key === 'Delete' || e.key === 'Backspace') && timeline.hover && timeline.hover.start != null) {
    e.preventDefault();
    timeline.removeClip(timeline.hover);
  } else if ((e.key === 'a' || e.key === 'A') && (e.ctrlKey || e.metaKey)) {
    e.preventDefault();
    timeline.select(song.clips);
  } else if (e.key === 'Enter' && e.target.tagName !== 'BUTTON' && selectedType()) {
    openEditor(selectedType());
  } else if (e.key === 'Escape' && songPanel.hidden && mixerPanel.hidden) {
    if (closeDeleteAsk()) { /* nur die Nachfrage zu */ }
    else if (guide.open) guide.toggle(false);
    else if (editor.dropMarks()) { /* Markierung und die Regler dazu weg */ }
    else if (editor.closeTune()) { /* erst die Klang-Regler zu, dann der Rest */ }
    else if (timeline.selection.size) timeline.clearSelection();
    else if (editor.childSel.size) editor.clearParts();
    else if (editor.id) editor.close();
  }
});
// Leertaste soll keine Knöpfe auslösen, sondern immer Play/Stop sein.
document.addEventListener('keyup', (e) => { if (e.key === ' ' && e.target.tagName === 'BUTTON') e.preventDefault(); });
document.addEventListener('keydown', (e) => {
  if (e.key === ' ' && e.target.tagName === 'BUTTON') { e.preventDefault(); e.target.blur(); }
}, true);

// ---------- Auswahl: Leiste unter der Hauptansicht mit Bearbeiten, Ersetzen, Entfernen ----------

const selBar = document.getElementById('selbar');
// Hebt ein Klick weiter unten auf der Seite die Auswahl auf, bleibt der Platz der Leiste erst einmal leer stehen.
// Sonst würde alles darunter mitten im Klick nach oben rutschen. Der nächste Klick in die Hauptansicht räumt ihn weg.
let clickedBelow = false;
document.addEventListener('pointerdown', (e) => {
  clickedBelow = !e.target.closest('#song-view, .transport');
  if (!clickedBelow && selBar.classList.contains('empty')) selBar.hidden = true;
}, true);
const selInfo = document.getElementById('sel-info');
const selPlay = document.getElementById('sel-play');
const selEdit = document.getElementById('sel-edit');
const selOwn = document.getElementById('sel-own');
const selReplace = document.getElementById('sel-replace');
const selProps = placementControls({
  getSong: () => song,
  getPlaces: () => [...timeline.selection],
  cut: true,
  onChange: () => changed(),
});
document.getElementById('sel-props').replaceWith(selProps.el);

// Sind alle ausgewählten Clips vom selben Baustein? Dann dessen id, sonst null.
function selectedType() {
  const ids = new Set([...timeline.selection].map((c) => c.baustein));
  return ids.size === 1 ? [...ids][0] : null;
}

function bausteinOptions(select, placeholder, ids) {
  select.innerHTML = '';
  select.add(new Option(placeholder, ''));
  for (const id of ids) {
    const b = song.bausteine[id];
    select.add(coloredOption(b, id));
  }
  select.value = '';
}

function renderSelection() {
  const sel = [...timeline.selection];
  updateListening();
  showSelectedSounds();
  markSelectedCards();
  if (!sel.length) {
    if (!clickedBelow) selBar.hidden = true;
    selBar.classList.add('empty');
    return;
  }
  selBar.hidden = false;
  selBar.classList.remove('empty');
  editor.clearParts();
  const type = selectedType();
  const b = type && song.bausteine[type];
  selInfo.textContent = b ? `${b.name} × ${sel.length} ausgewählt` : `${sel.length} Bausteine ausgewählt`;
  selInfo.style.color = b ? b.color : '';
  selEdit.hidden = selOwn.hidden = !b;
  updateSelPlay();
  selProps.update();
  bausteinOptions(selReplace, '⇄ Ersetzen durch…', Object.keys(song.bausteine).filter((id) => id !== type));
}

// ► in der Leiste: spielt die ausgewählten Clips in Schleife, mit allem, was an diesen Stellen eingestellt ist.
selPlay.addEventListener('click', () => {
  if (player.mode === 'clips') player.stop();
  else player.playClips([...timeline.selection]);
});

function updateSelPlay() {
  const on = player.mode === 'clips';
  selPlay.textContent = on ? '■ Stopp' : '► Anhören';
  selPlay.classList.toggle('active', on);
  selPlay.disabled = !on && [...timeline.selection].every((c) => isSilent(song.bausteine[c.baustein]));
  selPlay.title = on ? 'Stopp (Leertaste)' : 'Nur die Auswahl anhören, in Schleife und mit Volume, Tempo und Länge von hier';
}

// Läuft die Auswahl gerade, sind Änderungen daran gleich zu hören. Bei neuem Tempo, neuer Länge oder anderer Auswahl geht es
// von vorn los, kurz verzögert: Beim Ziehen mit der Maus ändert sich ständig etwas, und bei Strg+Z ist sie einen Moment leer.
let listenTimer = 0;
function updateListening() {
  clearTimeout(listenTimer);
  if (player.mode !== 'clips') return;
  const same = () => timeline.selection.size > 0 && player.updateClips([...timeline.selection]);
  if (same()) return;
  listenTimer = setTimeout(() => {
    if (player.mode !== 'clips' || same()) return;
    if (timeline.selection.size) player.playClips([...timeline.selection]);
    else player.stop();
  }, 100);
}

selEdit.addEventListener('click', () => { if (selectedType()) openEditor(selectedType()); });
// Die ausgewählten Stellen bekommen eine eigene Kopie vom Baustein. Alle anderen bleiben beim Original.
selOwn.addEventListener('click', () => {
  const type = selectedType();
  if (!type) return;
  const copy = newBaustein(song, song.bausteine[type]);
  for (const c of timeline.selection) c.baustein = copy;
  changed();
  if (editor.id === type) openEditor(copy);
});
selReplace.addEventListener('change', () => {
  const id = selReplace.value;
  if (!id) return;
  for (const c of timeline.selection) setClipBaustein(song, c, id);
  changed();
});
document.getElementById('sel-del').addEventListener('click', () => timeline.removeSelected());

// Auswahl direkt dahinter noch einmal einsetzen. Danach sind die neuen Kopien ausgewählt,
// so dass jeder weitere Klick noch eine Wiederholung anhängt.
function repeatSelection() {
  const sel = [...timeline.selection];
  if (!sel.length) return;
  const from = Math.min(...sel.map((c) => c.start));
  const to = Math.max(...sel.map((c) => c.start + placeBeats(song, c)));
  const shift = to - from;
  const end = MAX_BARS * BEATS_PER_BAR;
  const copies = sel.map((c) => ({ track: c.track, baustein: c.baustein, start: c.start + shift, ...clipProps(c) }))
    .filter((c) => c.start + placeBeats(song, c) <= end + 1e-6);
  if (!copies.length) return;
  song.clips.push(...copies);
  timeline.select(copies);
  changed();
}
document.getElementById('sel-rep').addEventListener('click', repeatSelection);

// ---------- Kopieren und Einfügen (Strg+C, Strg+X, Strg+V) ----------
// Gemerkt werden die ausgewählten Clips mit ihrem Abstand zueinander (Zeit und Ebenen).
let clipboard = null;
function copySelection(cut) {
  if (editor.childSel.size) {
    clipboard = editor.copyParts();
    if (cut) editor.removeParts();
    return;
  }
  const sel = [...timeline.selection];
  const from = Math.min(...sel.map((c) => c.start));
  const row0 = Math.min(...sel.map((c) => song.tracks.findIndex((t) => t.id === c.track)));
  clipboard = sel.map((c) => ({ baustein: c.baustein, dt: c.start - from, dr: song.tracks.findIndex((t) => t.id === c.track) - row0, ...clipProps(c) }));
  if (cut) timeline.removeSelected();
}

// Einfügen dort, wo die Maus in der Zeitleiste steht (auf Takte eingerastet),
// sonst direkt hinter der aktuellen Auswahl, sonst am grünen Startpunkt.
function pasteClips() {
  if (!clipboard || !clipboard.length) return;
  // Im Baustein-Editor, wenn die Maus dort über „Bausteine darin“ steht oder dort etwas ausgewählt ist.
  if (editor.overParts || (editor.childSel.size && !timeline.mouseSpot())) { editor.pasteParts(clipboard); return; }
  const items = clipboard.filter((it) => song.bausteine[it.baustein]);
  if (!items.length) return;
  const span = Math.max(...items.map((it) => it.dt + placeBeats(song, it)));
  const end = MAX_BARS * BEATS_PER_BAR;
  let start, row;
  const at = timeline.mouseSpot();
  if (at) { start = at.beat; row = at.row; }
  else if (timeline.selection.size) {
    const sel = [...timeline.selection];
    start = Math.max(...sel.map((c) => c.start + placeBeats(song, c)));
    row = Math.min(...sel.map((c) => song.tracks.findIndex((t) => t.id === c.track)));
  } else { start = timeline.cursorBeat; row = 0; }
  start = Math.max(0, Math.min(start, end - span));
  const maxDr = Math.max(...items.map((it) => it.dr));
  row = Math.max(0, Math.min(row, song.tracks.length - 1 - maxDr));
  const clips = items.map((it) => ({ track: song.tracks[Math.min(row + it.dr, song.tracks.length - 1)].id, baustein: it.baustein, start: start + it.dt, ...clipProps(it) }));
  song.clips.push(...clips);
  timeline.select(clips);
  changed();
}
document.getElementById('sel-clear').addEventListener('click', () => timeline.clearSelection());

// ---------- Bibliothek ----------

const library = document.getElementById('library');
function drawCard(canvas) {
  const b = song.bausteine[canvas.closest('.card').dataset.id];
  if (b) drawPreview(canvas, song, b, 160, 36, timeline.view);
}
function renderLibrary() {
  const uses = timeline.useCount;
  library.innerHTML = '';
  for (const [id, b] of Object.entries(song.bausteine)) {
    if (!inLibrary(song, id)) continue;
    const card = document.createElement('div');
    card.className = 'card';
    if (id === editor.id) card.classList.add('editing');
    card.style.setProperty('--c', b.color);
    card.dataset.id = id;
    card.title = 'Klicken: bearbeiten · ►: anhören · ✎: umbenennen · ✕: löschen · ⧉: duplizieren · Ziehen: in die Zeitleiste legen';
    const title = document.createElement('div');
    title.className = 'card-title card-title-row';
    const tname = document.createElement('span');
    tname.className = 'card-name';
    tname.textContent = b.name;
    const listen = document.createElement('button');
    listen.type = 'button';
    listen.className = 'card-play';
    updateCardPlay(listen, id);
    listen.addEventListener('pointerdown', (e) => { e.stopPropagation(); e.preventDefault(); });
    listen.addEventListener('click', (e) => {
      e.stopPropagation();
      if (player.mode === 'baustein' && player.bausteinId === id) player.stop();
      else player.playBaustein(id);
    });
    const pen = document.createElement('button');
    pen.type = 'button';
    pen.className = 'card-pen';
    pen.textContent = '✎';
    pen.title = 'Umbenennen';
    pen.addEventListener('pointerdown', (e) => { e.stopPropagation(); e.preventDefault(); });
    pen.addEventListener('click', (e) => { e.stopPropagation(); renameCard(id); });
    const bin = document.createElement('button');
    bin.type = 'button';
    bin.className = 'card-pen card-bin';
    bin.textContent = '✕';
    bin.title = 'Löschen (mit Nachfrage)';
    bin.setAttribute('aria-label', `${b.name} löschen`);
    bin.addEventListener('pointerdown', (e) => { e.stopPropagation(); e.preventDefault(); });
    bin.addEventListener('click', (e) => { e.stopPropagation(); askDeleteCard(id); });
    title.append(tname, listen, pen, bin);
    const canvas = document.createElement('canvas');
    canvas.className = 'card-curve';
    canvas.width = 160;
    canvas.height = 36;
    const meta = document.createElement('div');
    meta.className = 'card-meta';
    meta.textContent = `${lengthText(b.steps)} · ${uses[id] || 0}× im Song${b.volume !== 1 ? ` · Volume ${Math.round(b.volume * 100)} %` : ''}`;
    meta.title = `Länge: ${lengthFull(b.steps)}`;
    const kind = document.createElement('div');
    kind.className = 'card-kind';
    kind.textContent = kindText(b) || 'Leer';
    kind.title = kind.textContent;
    const dup = document.createElement('button');
    dup.type = 'button';
    dup.className = 'card-dup';
    dup.textContent = '⧉ Duplicate';
    dup.title = 'Eigenständige Kopie direkt daneben anlegen';
    dup.setAttribute('aria-label', `${b.name} duplizieren`);
    dup.addEventListener('pointerdown', (e) => { e.stopPropagation(); e.preventDefault(); });
    dup.addEventListener('click', (e) => { e.stopPropagation(); duplicateCard(id); });
    const foot = document.createElement('div');
    foot.className = 'card-foot';
    foot.append(kind, dup);
    meta.append(foot);
    if (b.children.length) card.classList.add('kombi-card');
    card.append(title, canvas, meta);
    drawCard(canvas);
    card.addEventListener('mouseenter', () => { if (!drag) { timeline.hover = { baustein: id }; timeline.requestDraw(); } });
    card.addEventListener('mouseleave', () => { if (!drag) { timeline.hover = null; timeline.requestDraw(); } });
    card.addEventListener('pointerdown', (e) => startCardDrag(e, id, card));
    library.appendChild(card);
  }
  const adds = document.createElement('div');
  adds.className = 'add-cards';
  const add = document.createElement('button');
  add.type = 'button';
  add.className = 'card add-card';
  add.textContent = '+ Neuer Baustein';
  add.title = 'Ein leerer Baustein. Darin kannst du Drums, Bass, Synths und andere Bausteine kombinieren.';
  add.addEventListener('click', () => {
    const id = newBaustein(song, null);
    changed();
    openEditor(id, 'instant'); // sanftes Scrollen würde beim Lostippen abbrechen
    editor.focusName();
  });
  adds.appendChild(add);
  library.appendChild(adds);
  markSelectedCards();
}

// Was in der Zeitleiste ausgewählt ist, leuchtet in der Bibliothek auf.
function markSelectedCards() {
  const ids = new Set([...timeline.selection].map((c) => c.baustein));
  for (const card of library.querySelectorAll('.card[data-id]')) card.classList.toggle('selected', ids.has(card.dataset.id));
}

// Zum Mithören kommt mit einer aufleuchtenden Karte die ganze Auswahl mit, auch einzelne Sounds darin.
// Jeder Baustein einmal, von der obersten Ebene nach unten. Sonst nur die gezogene Karte.
function draggedAlong(id) {
  const row = (c) => timeline.trackIndex.get(c.track);
  const ids = [...new Set([...timeline.selection].sort((a, b) => row(a) - row(b) || a.start - b.start).map((c) => c.baustein))];
  if (!ids.includes(id)) return [id];
  const others = ids.filter((x) => x !== editor.id);
  return others.length ? others : [id];
}

const isSilent = (b) => ![b.hitsAt, b.notesAt].some((steps) => Object.values(steps).some((all) => all?.length));

// ► auf der Karte: spielt den Baustein in Schleife, genau wie „Anhören“ im Editor. Noch ein Klick stoppt.
function updateCardPlay(button, id = button.closest('.card').dataset.id) {
  const b = song.bausteine[id];
  if (!b) return;
  const on = player.mode === 'baustein' && player.bausteinId === id;
  const empty = isSilent(b);
  button.textContent = on ? '■' : '►';
  button.classList.toggle('active', on);
  button.disabled = empty && !on;
  button.title = on ? 'Stopp (Leertaste)' : 'Anhören (läuft in Schleife)';
  button.setAttribute('aria-label', `${b.name} ${on ? 'stoppen' : 'anhören'}`);
}

// Name eines Bausteins direkt auf seiner Karte ändern (Stift-Knopf neben dem Namen), ohne den Editor zu öffnen.
function renameCard(id) {
  finishRename();
  const b = song.bausteine[id];
  const card = library.querySelector(`.card[data-id="${CSS.escape(id)}"]`);
  const title = card && card.querySelector('.card-title-row');
  if (!b || !title) return;
  const input = document.createElement('input');
  input.className = 'ed-label-edit card-rename';
  input.value = b.name;
  input.maxLength = 40;
  title.replaceWith(input);
  input.focus();
  input.select();
  for (const ev of ['pointerdown', 'pointerup', 'click']) input.addEventListener(ev, (e) => e.stopPropagation());
  let done = false;
  const finish = (save) => {
    if (done) return;
    done = true;
    const v = input.value.trim();
    if (save && v) b.name = v;
    changed();
    if (editor.id === id) editor.render();
  };
  input.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') finish(true);
    else if (e.key === 'Escape') finish(false);
  });
  input.addEventListener('blur', () => finish(true));
}

// Läuft auf einer Karte noch ein Umbenennen, erst speichern. Das zeichnet alle Karten neu.
function finishRename() {
  const input = library.querySelector('.card-rename');
  if (input) input.blur();
}

// ⧉ auf der Karte: Kopie direkt daneben. Der Editor bleibt, wie er ist, damit man schnell mehrere anlegen kann.
function duplicateCard(id) {
  finishRename();
  const copy = newBaustein(song, song.bausteine[id]);
  changed();
  library.querySelector(`.card[data-id="${CSS.escape(copy)}"]`).classList.add('fresh');
}

// ✕ auf der Karte: die Nachfrage legt sich über die Karte, gelöscht wird erst mit „Löschen“.
function askDeleteCard(id) {
  finishRename();
  closeDeleteAsk();
  const b = song.bausteine[id];
  const card = library.querySelector(`.card[data-id="${CSS.escape(id)}"]`);
  if (!b || !card) return;
  const uses = timeline.useCount[id] || 0;
  const inside = kombiUses(song, id);
  const places = [];
  if (uses) places.push(`${uses}× im Song`);
  if (inside) places.push(`in ${inside} ${inside === 1 ? 'anderem Baustein' : 'anderen Bausteinen'}`);
  const ask = document.createElement('div');
  ask.className = 'card-ask';
  ask.setAttribute('role', 'alertdialog');
  ask.setAttribute('aria-label', `${b.name} wirklich löschen?`);
  const question = document.createElement('strong');
  question.textContent = 'Wirklich löschen?';
  const info = document.createElement('div');
  info.className = 'card-ask-info';
  info.textContent = places.length ? `Auch weg: ${places.join(', ')}` : 'Wird nirgends benutzt';
  const buttons = document.createElement('div');
  buttons.className = 'card-ask-btns';
  const yes = document.createElement('button');
  yes.type = 'button';
  yes.className = 'btn small danger';
  yes.textContent = 'Löschen';
  yes.addEventListener('click', () => deleteCard(id));
  const no = document.createElement('button');
  no.type = 'button';
  no.className = 'btn small';
  no.textContent = 'Abbrechen';
  no.addEventListener('click', closeDeleteAsk);
  buttons.append(yes, no);
  ask.append(question, info, buttons);
  // Die Karte darunter soll weder aufgehen noch sich ziehen lassen.
  for (const ev of ['pointerdown', 'click']) ask.addEventListener(ev, (e) => e.stopPropagation());
  card.appendChild(ask);
  no.focus({ preventScroll: true });
}

// Nachfrage schließen, ohne zu löschen. Gibt zurück, ob eine offen war.
function closeDeleteAsk() {
  const ask = library.querySelector('.card-ask');
  if (ask) ask.remove();
  return !!ask;
}
document.addEventListener('pointerdown', (e) => { if (!e.target.closest('.card-ask')) closeDeleteAsk(); }, true);

function deleteCard(id) {
  if (player.mode === 'baustein' && player.bausteinId === id) player.stop();
  if (editor.id === id) editor.close();
  editor.back = editor.back.filter((x) => x !== id); // „Zurück“ darf nicht mehr dorthin führen
  timeline.hover = null;
  deleteBaustein(song, id);
  changed();
}

// Karte in die Zeitleiste ziehen. Ein Klick ohne Ziehen öffnet den Editor.
let drag = null;
const dragGhost = document.getElementById('drag-ghost');
function startCardDrag(e, id, card) {
  if (e.button !== 0) return;
  e.preventDefault();
  card.setPointerCapture(e.pointerId);
  drag = { id, x: e.clientX, y: e.clientY, active: false };
  const group = draggedAlong(id), name = song.bausteine[id].name;
  const move = (ev) => {
    if (!drag.active && Math.hypot(ev.clientX - drag.x, ev.clientY - drag.y) < 6) return;
    if (!drag.active) {
      drag.active = true;
      const b = song.bausteine[id];
      dragGhost.textContent = name;
      dragGhost.style.setProperty('--c', b.color);
      dragGhost.hidden = false;
      document.body.classList.add('drag-card');
      timeline.hover = { baustein: id };
      along.setDragging(true, group.length);
    }
    // Am oberen Fensterrand automatisch hochscrollen, damit die Zeitleiste erreichbar ist.
    if (ev.clientY < 60) window.scrollBy(0, -20);
    else if (ev.clientY > window.innerHeight - 40) window.scrollBy(0, 20);
    dragGhost.style.left = ev.clientX + 'px';
    dragGhost.style.top = ev.clientY + 'px';
    timeline.ghost = ghostAt(ev);
    timeline.requestDraw();
    editor.showGhost(id, ev.clientX, ev.clientY, snapOf(ev));
    // Nur zum Mithören kommt die ganze Auswahl mit, überall sonst landet nur diese Karte.
    dragGhost.textContent = along.dragOver(ev.clientX, ev.clientY) && group.length > 1 ? `${group.length} Bausteine` : name;
  };
  const up = (ev) => {
    card.removeEventListener('pointermove', move);
    card.removeEventListener('pointerup', up);
    card.removeEventListener('pointercancel', up);
    const wasActive = drag.active;
    const g = wasActive ? ghostAt(ev) : null;
    const heard = wasActive && ev.type === 'pointerup' && along.dragOver(ev.clientX, ev.clientY);
    const k = wasActive && ev.type === 'pointerup' ? editor.dropAt(id, ev.clientX, ev.clientY, snapOf(ev)) : false;
    editor.showGhost(null);
    drag = null;
    dragGhost.hidden = true;
    document.body.classList.remove('drag-card');
    timeline.ghost = null;
    timeline.hover = null;
    if (wasActive) along.setDragging(false);
    if (heard) {
      along.add(group);
    } else if (k) {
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

// Aus der Zeitleiste herausgezogen: dasselbe Schild an der Maus wie bei einer Karte, aber das Ziel ist nur „Mithören“.
let carried = null; // Bausteine, die beim Loslassen mitlaufen sollen
function carryClip(clip, x, y) {
  if (!carried) {
    carried = draggedAlong(clip.baustein);
    const b = song.bausteine[clip.baustein];
    dragGhost.textContent = carried.length > 1 ? `${carried.length} Bausteine` : b.name;
    dragGhost.style.setProperty('--c', b.color);
    dragGhost.hidden = false;
    document.body.classList.add('drag-card');
    along.setDragging(true, carried.length);
  }
  dragGhost.style.left = x + 'px';
  dragGhost.style.top = y + 'px';
  along.dragOver(x, Math.min(y, window.innerHeight - 1)); // die Maus darf unten aus dem Fenster rutschen
}

function endCarry(clip, x, y) {
  const group = carried;
  if (!group) return;
  carried = null;
  const heard = clip && along.dragOver(x, Math.min(y, window.innerHeight - 1));
  dragGhost.hidden = true;
  document.body.classList.remove('drag-card');
  along.setDragging(false);
  if (heard) along.add(group);
}

function ghostAt(ev) {
  const r = timeline.canvas.getBoundingClientRect();
  if (ev.clientX < r.left || ev.clientX > r.right || ev.clientY < r.top + 46 || ev.clientY > r.bottom) return null;
  if (timeline.inSound(ev.clientY - r.top)) return null;
  const pos = timeline.positionAt(ev.clientX - r.left, ev.clientY - r.top, placeBeats(song, { baustein: drag.id }), 0, snapOf(ev));
  return { baustein: drag.id, ...pos };
}

setView(localStorage.getItem(VIEW_KEY) === 'steps' ? 'steps' : 'curve'); // zeichnet auch die Bibliothek

// ---------- Songs: wechseln, anlegen, umbenennen, löschen, Export, Import ----------

// Noch nicht geschriebene Änderungen sofort speichern (vor dem Wechseln und beim Schließen der Seite).
function flushSave() {
  if (!saveTimer) return;
  clearTimeout(saveTimer);
  saveTimer = 0;
  saveSong(song);
}
window.addEventListener('pagehide', flushSave);
document.addEventListener('visibilitychange', () => { if (document.hidden) flushSave(); });

// Einen anderen Song öffnen. Das Song-Objekt bleibt dasselbe (Zeitleiste, Editor und Player zeigen darauf),
// nur sein Inhalt wird ausgetauscht.
function openSong(id) {
  timeline.soundEdit = false;
  flushSave();
  player.stop();
  along.close();
  editor.close();
  looping = false;
  swapSong(loadSong(id));
  timeline.setStart(0);
  timeline.fit();
  renderLibrary();
  renderSongMenu();
  renderSounds();
  history.reset();
  updateUndo();
}

function swapSong(fresh) {
  Object.keys(song).forEach((k) => delete song[k]);
  Object.assign(song, fresh);
  tempoInput.value = song.tempo;
  tempoChanged();
  timeline.setSong(song);
  timeline.resize();
  renderHeads();
  sound.setVolumes(song.volumes, song.muted);
  renderMixer();
  loadSongSamples();
}

const songBtn = document.getElementById('song-btn');
const songPanel = document.getElementById('song-panel');
const songName = document.getElementById('song-name');
const songList = document.getElementById('song-list');
const songMsg = document.getElementById('song-msg');
const songFile = document.getElementById('song-file');

function showSongMsg(text, bad = false) {
  songMsg.textContent = text;
  songMsg.classList.toggle('bad', bad);
  songMsg.hidden = !text;
}

const fmtDate = (t) => {
  const d = new Date(t);
  const today = new Date().toDateString() === d.toDateString();
  return today
    ? 'heute ' + d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })
    : d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
};

function renderSongMenu() {
  songBtn.textContent = `${song.name} ▾`;
  if (document.activeElement !== songName) songName.value = song.name;
  songList.innerHTML = '';
  for (const s of listSongs()) {
    const row = document.createElement('div');
    row.className = 'song-row';
    if (s.id === song.id) row.classList.add('current');
    const open = document.createElement('button');
    open.type = 'button';
    open.className = 'song-open';
    open.title = s.id === song.id ? 'Dieser Song ist gerade offen' : 'Öffnen';
    const n = document.createElement('span');
    n.className = 'song-row-name';
    n.textContent = s.id === song.id ? song.name : s.name;
    const t = document.createElement('span');
    t.className = 'muted';
    t.textContent = fmtDate(s.updated);
    open.append(n, t);
    open.addEventListener('click', () => {
      if (s.id !== song.id) { openSong(s.id); showSongMsg(''); }
    });
    // Löschen: zweimal klicken, damit nichts aus Versehen verloren geht.
    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'mini-btn song-del';
    del.textContent = '✕';
    del.title = 'Song löschen';
    let armed = false;
    del.addEventListener('click', () => {
      if (!armed) {
        armed = true;
        del.textContent = 'Wirklich löschen?';
        del.classList.add('danger');
        setTimeout(() => { armed = false; del.textContent = '✕'; del.classList.remove('danger'); }, 3000);
        return;
      }
      const wasCurrent = s.id === song.id;
      if (wasCurrent) { clearTimeout(saveTimer); saveTimer = 0; }
      const next = deleteSong(s.id);
      if (wasCurrent || next !== song.id) openSong(next); else renderSongMenu();
      showSongMsg(`„${s.name}" gelöscht.`);
    });
    row.append(open, del);
    songList.appendChild(row);
  }
}

function setPanel(open) {
  songPanel.hidden = !open;
  songBtn.setAttribute('aria-expanded', String(open));
  if (open) { flushSave(); showSongMsg(''); renderSongMenu(); }
}
songBtn.addEventListener('click', () => setPanel(songPanel.hidden));
document.addEventListener('pointerdown', (e) => {
  if (!songPanel.hidden && !e.target.closest('.song-menu')) setPanel(false);
});
window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !songPanel.hidden) setPanel(false); });

function renameTo(value) {
  const v = value.trim().slice(0, 80);
  if (v && v !== song.name) { song.name = v; changed(); }
  songName.value = song.name;
  renderSongMenu();
}
songName.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); songName.blur(); }
  if (e.key === 'Escape') { songName.value = song.name; songName.blur(); }
});
songName.addEventListener('change', () => renameTo(songName.value));
songName.addEventListener('input', () => { songBtn.textContent = `${songName.value.trim() || song.name} ▾`; });

const addSong = (kind) => {
  flushSave();
  openSong(createSong(kind, song));
  showSongMsg(`„${song.name}" angelegt.`);
  songName.focus();
  songName.select();
};
document.getElementById('song-new').addEventListener('click', () => addSong('empty'));
document.getElementById('song-copy').addEventListener('click', () => addSong('copy'));
document.getElementById('song-demo').addEventListener('click', () => addSong('demo'));

document.getElementById('song-export').addEventListener('click', async () => {
  flushSave();
  // Die Klang-Dateien der eigenen Samples kommen mit in die Datei.
  const sampleData = {};
  for (const s of song.samples) {
    try {
      const bytes = await getSampleData(s.id);
      if (bytes) sampleData[s.id] = toBase64(bytes);
    } catch { /* fehlt: Song geht trotzdem */ }
  }
  const name = download(new Blob([exportSong(song, sampleData)], { type: 'application/json' }), '.webaudiotool.json');
  showSongMsg(`Gespeichert als „${name}" (im Download-Ordner).`);
});

document.getElementById('song-feedback').addEventListener('click', () => { setPanel(false); shareSong(); });

// Datei mit dem Namen des Songs (oder title) herunterladen. Gibt ihren Namen zurück.
function download(blob, ending, title = song.name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  const safe = title.replace(/[\\/:*?"<>|]+/g, '_').trim() || 'song';
  a.download = safe + ending;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  return a.download;
}

// Den Song als Audiodatei. Solange er ausgerechnet wird, liegt ein Fenster über dem Tool.
const bounceBox = document.getElementById('bounce');
document.getElementById('bounce-stop').addEventListener('click', () => bounceBox.close());
document.getElementById('song-wav').addEventListener('click', async () => {
  player.stop();
  showSongMsg('');
  const bar = bounceBox.querySelector('progress');
  bar.value = 0;
  bounceBox.showModal();
  let text, bad = false;
  try {
    await Promise.all([loadSongSamples(), tempoReady]);
    const out = await bounceSong(song, sound, { onProgress: (p) => { bar.value = p; }, stopped: () => !bounceBox.open });
    if (!out) text = 'Export abgebrochen.';
    else if (out.silent) { text = 'Im Song ist noch nichts zu hören. Entweder liegt nichts darin oder alles ist stumm.'; bad = true; }
    else {
      const name = download(new Blob([encodeWav(out.sides, out.rate)], { type: 'audio/wav' }), '.wav');
      text = `Gespeichert als „${name}" (${fmtTime(out.seconds)} Minuten, im Download-Ordner).`;
    }
  } catch (err) {
    console.error(err);
    text = 'Der Export hat nicht geklappt. Vielleicht ist der Song zu lang für den Speicher vom Browser.';
    bad = true;
  }
  bounceBox.close();
  showSongMsg(text, bad);
});

document.getElementById('song-import').addEventListener('click', () => songFile.click());
songFile.addEventListener('change', async () => {
  const file = songFile.files[0];
  songFile.value = '';
  if (!file) return;
  try {
    const text = await file.text();
    const base = file.name.replace(/\.(json|txt)$/i, '').replace(/\.(webaudiotool|feedback)$/i, '');
    flushSave();
    const id = importSong(text, base);
    // Klang-Dateien eigener Samples aus der Datei in die Browser-Datenbank legen.
    const parsed = parseSongFile(text);
    const data = parsed.sampleData;
    if (data && typeof data === 'object') {
      for (const [sid, b64] of Object.entries(data)) {
        if (!/^smp_[a-z0-9]+$/.test(sid) || typeof b64 !== 'string') continue;
        try { await putSampleData(sid, fromBase64(b64)); } catch { /* überspringen */ }
        // Neu laden: die Datei kann einen anderen Stand der Effekte mitbringen.
        delete sound.sampleBuffers[sid];
        delete sound.takes[sid];
        waves.delete(sid);
      }
      // Die Sounds des Songs kommen auch in die Sound-Bibliothek.
      for (const m of (parsed.song || parsed).samples || []) if (m.base || m.kit || data[m.id]) addToLibrary(m);
    }
    openSong(id);
    renderSounds();
    showSongMsg(`„${song.name}" importiert und geöffnet.`);
  } catch (err) {
    showSongMsg(err.message || 'Import hat nicht geklappt.', true);
  }
});

renderSongMenu();

// ---------- Mixer: Lautstärke pro Sound ----------
// Die Werte gehören zum Song (werden mit gespeichert und exportiert).

const mixerBtn = document.getElementById('mixer-btn');
const mixerPanel = document.getElementById('mixer-panel');

function mixerChanged() {
  sound.setVolumes(song.volumes, song.muted);
  syncPrints();
  saveSoon();
  markMixer();
}

// Kleiner Punkt am Mixer-Knopf, wenn etwas nicht auf 100 % steht.
function markMixer() {
  mixerBtn.classList.toggle('changed', Object.keys(song.volumes).some((k) => song.volumes[k] !== 1) || Object.keys(song.muted).length > 0);
}

function mixerRow(id, name, tip, onListen) {
  const row = document.createElement('div');
  row.className = 'mix-row';
  if (id === 'master') row.classList.add('master');
  const label = document.createElement('button');
  label.type = 'button';
  label.className = 'mix-name';
  label.textContent = name;
  label.title = tip;
  if (onListen) label.addEventListener('click', onListen);
  const slider = document.createElement('input');
  slider.type = 'range';
  slider.min = '0';
  slider.max = '150';
  slider.step = '1';
  const val = document.createElement('span');
  val.className = 'mix-val';
  const mute = document.createElement('button');
  mute.type = 'button';
  mute.className = 'mini-btn mix-mute';
  mute.textContent = 'M';
  mute.title = 'Mute: stumm schalten / wieder an';
  const show = () => {
    const v = Math.round((song.volumes[id] ?? 1) * 100);
    slider.value = String(v);
    val.textContent = v + ' %';
    const m = !!song.muted[id];
    mute.classList.toggle('on', m);
    mute.setAttribute('aria-pressed', String(m));
    row.classList.toggle('muted-row', m || v === 0);
  };
  slider.addEventListener('input', () => {
    const v = Number(slider.value) / 100;
    if (v === 1) delete song.volumes[id]; else song.volumes[id] = v;
    show();
    mixerChanged();
  });
  // Doppelklick auf den Regler: zurück auf 100 %.
  slider.addEventListener('dblclick', () => { delete song.volumes[id]; show(); mixerChanged(); });
  mute.addEventListener('click', () => {
    if (song.muted[id]) delete song.muted[id]; else song.muted[id] = true;
    show();
    mixerChanged();
  });
  show();
  row.append(label, slider, val, mute);
  return row;
}

function renderMixer() {
  mixerPanel.innerHTML = '';
  const title = (text) => {
    const t = document.createElement('div');
    t.className = 'song-section-title muted';
    t.textContent = text;
    mixerPanel.appendChild(t);
  };
  const intro = document.createElement('div');
  intro.className = 'mix-intro muted';
  intro.textContent = 'Grundlautstärke pro Sound für den ganzen Song. Lauter oder leiser an einzelnen Stellen: Baustein in der Zeitleiste anklicken und unten „Volume“ ziehen.';
  mixerPanel.appendChild(intro);
  title(song.samples.length ? 'Drums & eigene Sounds' : 'Drums');
  for (const inst of INSTRUMENTS) {
    const row = mixerRow(inst.id, inst.name, 'Klicken zum Anhören', () => sound.play(inst.id));
    if (inst.color) row.style.setProperty('--sc', inst.color);
    mixerPanel.appendChild(row);
  }
  title('Bass, Synth & Instrumente');
  for (const syn of SYNTHS.filter((x) => x.core || inSong(song, x.id))) {
    const row = mixerRow(syn.id, syn.name, 'Klicken zum Anhören', () => sound.playNote(syn.id, 0, (60 / song.tempo) * 0.75));
    row.style.setProperty('--sc', syn.color);
    mixerPanel.appendChild(row);
  }
  title('Alles zusammen');
  mixerPanel.appendChild(mixerRow('master', 'Gesamt', 'Lautstärke von allem zusammen'));
  const foot = document.createElement('div');
  foot.className = 'mix-foot';
  const hint = document.createElement('span');
  hint.className = 'muted';
  hint.textContent = 'Doppelklick auf einen Regler: zurück auf 100 %';
  const reset = document.createElement('button');
  reset.type = 'button';
  reset.className = 'btn small ghost';
  reset.textContent = 'Alle auf 100 %';
  reset.addEventListener('click', () => {
    song.volumes = {};
    song.muted = {};
    renderMixer();
    mixerChanged();
  });
  foot.append(hint, reset);
  mixerPanel.appendChild(foot);
  markMixer();
}

function setMixer(open) {
  mixerPanel.hidden = !open;
  mixerBtn.setAttribute('aria-expanded', String(open));
  mixerBtn.classList.toggle('active', open);
  if (open) renderMixer();
}
mixerBtn.addEventListener('click', () => setMixer(mixerPanel.hidden));
document.addEventListener('pointerdown', (e) => {
  if (!mixerPanel.hidden && !e.target.closest('.mixer-menu')) setMixer(false);
});
window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !mixerPanel.hidden) setMixer(false); });
renderMixer();

// ---------- Sound-Bibliothek ----------
// Eingebaute Varianten nach Sorte (library.js) und eigene Klang-Dateien, getrennt von den Bausteinen, für alle Songs.

const soundList = document.getElementById('sound-list');
const soundSection = document.getElementById('sounds');
const soundFile = document.getElementById('sound-file');
const soundTabs = document.getElementById('sound-tabs');
const soundMsg = document.getElementById('sound-msg');
const OWN_TAB = 'own';
const SOUND_TAB_KEY = 'webaudiotool.soundTab';
let soundTab = localStorage.getItem(SOUND_TAB_KEY);
if (soundTab !== OWN_TAB && !CATEGORIES.some((c) => c.id === soundTab)) soundTab = CATEGORIES[0].id;

function soundNote(text) { soundMsg.textContent = text; }

function setSoundTab(id) {
  if (id !== soundTab) { ownBar.reset(); picked.clear(); }
  soundTab = id;
  soundList.style.minHeight = '';
  localStorage.setItem(SOUND_TAB_KEY, id);
  soundNote('');
  renderSounds();
}

// Stecken in der Auswahl der Zeitleiste einzelne Sounds, sind ihre Karten hier hervorgehoben.
let selectedSounds = '';
function showSelectedSounds() {
  const ids = [...new Set([...timeline.selection].map((c) => song.bausteine[c.baustein]).filter((b) => b && isSolo(b)).map((b) => b.solo))];
  const now = ids.join(' ');
  if (now !== selectedSounds) {
    selectedSounds = now;
    // Ist es genau einer, kommt sein Tab nach vorn. Danach darf man frei weiterblättern.
    const tab = ids.length === 1 && tabOf(ids[0]);
    if (tab && tab !== soundTab) keepScroll(() => { soundTab = tab; renderSounds(); });
    // Ein ausgewählter Sound soll zu sehen sein, auch wenn gerade nach etwas anderem gesucht wird.
    if (soundTab === OWN_TAB && ownCards().some((card) => card.hidden && ids.includes(card.dataset.id))) {
      ownBar.reset();
      filterOwn();
      // Liegt ein einzelner in einem anderen Ordner, geht der auf.
      const meta = ids.length === 1 && listLibrary().find((x) => x.id === ids[0]);
      if (meta && !ownFolders.has(meta)) keepScroll(() => ownFolders.show(ownFolders.folderOf(meta) ?? LOOSE, false));
    }
  }
  markSelectedSounds();
}

// Eine kürzere Liste darf die Seite nicht unter der Maus verschieben, etwa mitten im Ziehen.
function keepScroll(change) {
  const y = window.scrollY, height = soundList.offsetHeight;
  change();
  if (window.scrollY === y) return;
  soundList.style.minHeight = `${height}px`;
  window.scrollTo(0, y);
}

// In welchem Tab steht der Sound? undefined, wenn er nicht mehr in der Bibliothek ist.
function tabOf(id) {
  if (listLibrary().some((x) => x.id === id)) return OWN_TAB;
  const def = DRUM_BY_ID[id] || SYNTH_BY_ID[id];
  return CATEGORIES.find((c) => c.id === (def?.cat || def?.type))?.id;
}

function markSelectedSounds() {
  const ids = selectedSounds.split(' ');
  for (const card of soundList.querySelectorAll('.sound-card')) card.classList.toggle('selected', ids.includes(card.dataset.id));
}

// Form des Sounds als kleine Kurve (wie laut er anfängt und wie er abklingt).
function drawSoundShape(canvas, meta, color) {
  const w = 160, h = 30, dpr = window.devicePixelRatio || 1;
  canvas.style.width = w + 'px';
  canvas.style.height = h + 'px';
  canvas.width = w * dpr;
  canvas.height = h * dpr;
  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);
  ctx.beginPath();
  ctx.moveTo(0, h);
  for (let x = 0; x <= w; x++) ctx.lineTo(x, h - meta.peak * Math.exp(-x / (meta.decay * 1.5)) * (h - 2));
  ctx.lineTo(w, h);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
}

const fmtSec = (t) => (t < 1 ? t.toFixed(2).replace('.', ',') : t < 10 ? t.toFixed(1).replace('.', ',') : String(Math.round(t))) + ' s';

// Klang-Datei eines Sounds laden (falls noch nicht geschehen). Gibt den AudioBuffer oder null zurück.
async function soundBuffer(id, fx) {
  if (sound.sampleBuffers[id]) return sound.sampleBuffers[id];
  try {
    const bytes = await getSampleData(id);
    return bytes ? await sound.loadSample(id, bytes, fx) : null;
  } catch { return null; }
}

// Abspielkopf, der beim Anhören über die Wellenform läuft.
let soundAnim = null;
function stopPlayhead() {
  if (!soundAnim) return;
  soundAnim.head.hidden = true;
  cancelAnimationFrame(soundAnim.raf);
  soundAnim = null;
}

function runPlayhead(head, duration) {
  stopPlayhead();
  const ctx = sound.ctx;
  const start = ctx.currentTime;
  const anim = { head, raf: 0 };
  soundAnim = anim;
  head.hidden = false;
  const tick = () => {
    const f = (ctx.currentTime - start) / duration;
    if (f >= 1 || !head.isConnected) { head.hidden = true; if (soundAnim === anim) soundAnim = null; return; }
    head.style.left = Math.max(0, f) * 100 + '%';
    anim.raf = requestAnimationFrame(tick);
  };
  tick();
}

// Wellenform eines eingebauten oder angepassten Sounds: einmal berechnen und merken.
const waves = new Map();
function soundWave(id) {
  if (!waves.has(id)) {
    const make = () => Sound.wave(id, undefined, sound.sampleBuffers);
    waves.set(id, sourceOf(id).kit || DRUM_BY_ID[id]?.kit || SYNTH_BY_ID[id]?.kit ? inTurn(make) : make());
  }
  return waves.get(id);
}

// Sounds aus dem Baukasten rechnet die Seite selbst aus. Alle auf einmal würden sie spürbar anhalten, deshalb einer nach dem anderen mit Luft dazwischen.
let lastTurn = Promise.resolve();
function inTurn(make) {
  const mine = lastTurn.then(() => new Promise((done) => setTimeout(done))).then(make);
  lastTurn = mine.catch(() => {});
  return mine;
}

async function loadOwnWave(meta) {
  if (meta.base || meta.kit) return soundWave(meta.id);
  const buf = await soundBuffer(meta.id, takeOf(meta));
  if (!buf) return null;
  return meta.tune ? soundWave(meta.id) : { data: buf.getChannelData(0), seconds: buf.duration };
}

// Die Länge steht erst fest, wenn die Wellenform da ist. Sind alle geladen, wird bei Bedarf nach Länge nachsortiert.
const ownSeconds = new Map();
let wavesLoading = 0, secondsChanged = false;
async function ownWave(meta) {
  wavesLoading++;
  try {
    const wave = await loadOwnWave(meta);
    if (wave && ownSeconds.get(meta.id) !== wave.seconds) {
      ownSeconds.set(meta.id, wave.seconds);
      secondsChanged = true;
    }
    return wave;
  } finally {
    if (!--wavesLoading && secondsChanged) {
      secondsChanged = false;
      // Beim Umbenennen nicht umräumen, das Feld verlöre den Fokus. Danach wird ohnehin neu gezeichnet.
      if (soundTab === OWN_TAB && ownBar.by === 'length' && !soundList.querySelector('.card-rename')) sortOwn();
    }
  }
}

// ---------- Eigene Sounds sortieren und filtern ----------

const ownBarBox = document.getElementById('own-bar');
const ownBar = soundSort({
  root: ownBarBox,
  onSort: () => sortOwn(),
  onFilter: () => {
    // Weniger Karten sollen die Seite nicht kürzer machen, sonst rutscht das Suchfeld beim Tippen weg.
    if (!ownBar.filtering) soundList.style.minHeight = '';
    else if (!soundList.style.minHeight) soundList.style.minHeight = `${soundList.getBoundingClientRect().height}px`;
    filterOwn();
    toOwnTop();
  },
});

// Ordner: Links stehen alle, rechts nur, was im offenen liegt. Karten zieht man von rechts nach links.
const picked = new Set(); // markierte Sounds, sie wandern zusammen
let pickedFrom = null; // zuletzt angeklickter Sound: Shift + Klick markiert von hier an
const ownFolders = soundFolders({
  root: document.getElementById('own-folders'),
  path: document.getElementById('own-path'),
  others: listMixes,
  dragging: () => mixDrag || (soundDrag && tabOf(soundDrag) === OWN_TAB),
  suggest: (folders) => {
    const name = song.name.slice(0, NAME_MAX).trim(); // oft gibt es einen Ordner pro Track
    return folders.some((f) => f.name === name) ? 'Neuer Ordner' : name;
  },
  onOpen: () => {
    ownBar.reset();
    picked.clear();
    soundList.style.minHeight = '';
    soundNote('');
    filterOwn();
    toOwnTop();
  },
  onChange: () => { hideOwnToast(); soundsChanged(); },
  onDissolve: (folder, undo) => { soundsChanged(); ownToast(`Ordner „${folder.name}“ ist aufgelöst. Was darin war, liegt jetzt in „${UNSORTED.name}“.`, undo); },
  onPut: (id) => (mixDrag ? putMix(id) : putInFolder(takeMoving(), id === LOOSE ? null : id)),
  onPutNew: () => { if (mixDrag) { newFolderMix = mixDrag; endMixDrag(); ownFolders.askNew(); } else putInNew(takeMoving()); },
  onNew: (folder, undo) => {
    if (newFolderMix) { putMix(folder.id, newFolderMix, undo); newFolderMix = null; } else if (picked.size) putInFolder([...picked], folder.id, undo); else { hideOwnToast(); soundsChanged(); }
  },
});

// Die Leiste bleibt beim Scrollen oben stehen. Wer von weit unten sucht oder einen Ordner öffnet, soll den Anfang sehen.
function toOwnTop() {
  const hidden = ownBarBox.getBoundingClientRect().bottom - soundMsg.getBoundingClientRect().top;
  if (hidden > 0) window.scrollBy(0, -hidden);
}

// Die Sounds, die gerade wandern: der gezogene, mit den markierten zusammen, wenn er dazugehört.
function takeMoving() {
  const ids = soundDrag && !picked.has(soundDrag) ? [soundDrag] : [...picked];
  soundDrag = null; // die gezogene Karte wird neu gezeichnet und meldet ihr Ende nicht mehr
  picked.clear();
  return ids;
}

// In einen neuen Ordner. Bis er einen Namen hat, bleiben die Sounds markiert.
function putInNew(ids) {
  for (const id of ids) picked.add(id);
  showPicked();
  ownFolders.askNew();
}

// undo: stellt den Stand davor wieder her, fehlt = nur diese Sounds zurücklegen.
function putInFolder(ids, id, undo) {
  const before = new Map(listLibrary().map((meta) => [meta.id, ownFolders.folderOf(meta)]));
  ids = ids.filter((x) => before.has(x) && before.get(x) !== id);
  picked.clear();
  if (ids.length) moveToFolder(ids, id);
  keepScroll(soundsChanged);
  if (!ids.length) return;
  const what = ids.length > 1 ? `${ids.length} Sounds liegen` : `„${findSound(ids[0]).name}“ liegt`;
  const folder = listFolders().find((f) => f.id === id) || UNSORTED;
  ownToast(`${what} jetzt in „${folder.name}“.`, undo || (() => { for (const x of ids) moveToFolder([x], before.get(x)); }));
}

// Mischungen stehen in denselben Ordnern, über den Sounds.
let newFolderMix = null; // wartet darauf, dass der neue Ordner einen Namen bekommt
function putMix(id, mix = mixDrag, undo) {
  const folder = listFolders().find((f) => f.id === id) || UNSORTED, { folder: before } = mix;
  endMixDrag();
  changeMix(mix.id, { folder: folder === UNSORTED ? undefined : folder.id });
  ownToast(`„${mix.name}“ liegt jetzt in „${folder.name}“.`, undo || (() => changeMix(mix.id, { folder: before })));
}

const mixBox = document.getElementById('mix-list');
function renderMixes() {
  const mixes = soundTab !== OWN_TAB ? [] : listMixes().filter((mix) => (ownBar.filtering ? ownBar.matches(mix.name) : ownFolders.has(mix)));
  mixBox.hidden = !mixes.length;
  if (!mixes.length) { mixBox.replaceChildren(); return 0; }
  const head = document.createElement('div');
  head.className = 'own-group';
  head.textContent = 'Mischungen';
  mixBox.replaceChildren(head, ...mixes.map(mixCard));
  return mixes.length;
}
window.addEventListener(MIXES_CHANGED, () => {
  ownFolders.render();
  if (soundTab === OWN_TAB) filterOwn();
  editor.chain?.paintMixes();
});

function mixCard(mix) {
  const make = (tag, className, text = '') => Object.assign(document.createElement(tag), { className, textContent: text });
  const knob = (className, text, title, onClick) => {
    const b = make('button', className, text);
    b.type = 'button';
    b.title = title;
    b.addEventListener('click', (e) => { e.stopPropagation(); onClick(); });
    return b;
  };
  const card = make('div', 'card mix-card'), title = make('div', 'card-title card-title-row'), name = make('span', 'card-name', mix.name);
  card.draggable = true;
  card.dataset.mix = mix.id;
  card.style.setProperty('--c', mix.color);
  card.style.setProperty('--mix', mixStripes(mix.chain));
  card.title = 'Eine Mischung aus Effekten. Auf einen Baustein ziehen, oben in der Bibliothek oder in der Zeitleiste: Er bekommt diese Effekte · Links auf einen Ordner ziehen: verschieben';
  const pen = knob('card-pen', '✎', 'Umbenennen', () => {
    const input = make('input', 'ed-label-edit card-rename');
    input.value = mix.name;
    input.maxLength = NAME_MAX;
    input.setAttribute('aria-label', 'Name der Mischung');
    card.draggable = false;
    name.replaceWith(input);
    input.focus();
    input.select();
    let done = false;
    const finish = (keep) => {
      if (done) return;
      done = true;
      const text = input.value.trim();
      if (keep && text && text !== mix.name) changeMix(mix.id, { name: text }); else renderMixes();
    };
    input.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') finish(true); else if (e.key === 'Escape') finish(false); });
    input.addEventListener('blur', () => finish(true));
  });
  pen.setAttribute('aria-label', `Mischung ${mix.name} umbenennen`);
  const bin = knob('card-pen card-bin', '✕', 'Mischung löschen. Bausteine und Sounds, die sie schon haben, bleiben, wie sie sind', () => {
    const before = listMixes();
    removeMix(mix.id);
    ownToast(`Mischung „${mix.name}“ ist gelöscht.`, () => writeMixes(before));
  });
  bin.setAttribute('aria-label', `Mischung ${mix.name} löschen`);
  title.append(name, pen, bin);
  const list = make('div', 'mix-effects'), foot = make('div', 'sound-foot');
  for (const link of mix.chain) {
    const e = LAB_BY_ID[link.id], item = make('span', '', e.name);
    item.style.setProperty('--kc', e.color);
    item.classList.toggle('off', !!link.off);
    list.append(item);
  }
  if (editor.id) foot.append(knob('mini-btn sound-use', '＋ auf Baustein', `Auf den offenen Baustein „${editor.baustein.name}“ legen`, () => applyMix(editor.id, mix)));
  else foot.append(make('span', 'card-meta', 'Auf einen Baustein ziehen'));
  card.append(title, list, foot);
  card.addEventListener('dragstart', (e) => {
    e.dataTransfer.setData('text/plain', mix.name); // ohne Inhalt fängt Firefox nicht an zu ziehen
    e.dataTransfer.effectAllowed = 'copy';
  });
  return card;
}

// Meldung unten am Bildrand, mit der sich das Aufräumen kurz zurücknehmen lässt.
const ownToastBox = document.getElementById('own-toast');
let ownUndo = null, ownToastTimer = 0;
function ownToast(text, undo) {
  clearTimeout(ownToastTimer);
  ownUndo = undo;
  ownToastBox.firstElementChild.textContent = text;
  ownToastBox.hidden = false;
  ownToastTimer = setTimeout(hideOwnToast, 8000);
}
function hideOwnToast() { ownToastBox.hidden = true; ownUndo = null; }
ownToastBox.querySelector('button').addEventListener('click', () => {
  ownUndo?.();
  hideOwnToast();
  keepScroll(soundsChanged);
});

// Markierte Sounds: Statt der Leiste steht dort, was man mit ihnen tun kann.
const pickedBox = document.getElementById('own-picked');
const pickedTo = pickedBox.querySelector('select');
const lightPicked = () => { for (const card of ownCards()) card.classList.toggle('picked', picked.has(card.dataset.id)); };
function showPicked() {
  lightPicked();
  pickedBox.hidden = !picked.size;
  ownBarBox.querySelector('.own-row').hidden = picked.size > 0;
  pickedBox.firstElementChild.textContent = `${picked.size} markiert`;
  pickedTo.replaceChildren(new Option('Verschieben nach…', ''), ...[UNSORTED, ...listFolders()].map((f) => coloredOption(f, f.id)), new Option('＋ Neuer Ordner', 'new'));
}
pickedTo.addEventListener('change', () => {
  const to = pickedTo.value;
  if (to === 'new') putInNew([...picked]); else if (to) putInFolder([...picked], to === LOOSE ? null : to);
});
pickedBox.querySelector('button').addEventListener('click', () => { picked.clear(); showPicked(); });

const setPicked = (ids) => { picked.clear(); for (const id of ids) picked.add(id); };
const shownIds = () => ownCards().filter((card) => !card.hidden).map((card) => card.dataset.id);

// Strg + Klick: diesen dazu oder weg. Shift + Klick: alles vom zuletzt angeklickten bis hier, mit Strg zusätzlich zu den markierten.
function pickCard(id, { shift, ctrl }) {
  const ids = shownIds(), to = ids.indexOf(id), from = shift ? ids.indexOf(pickedFrom) : -1;
  if (from >= 0) setPicked([...(ctrl ? picked : []), ...ids.slice(Math.min(from, to), Math.max(from, to) + 1)]);
  else {
    if (shift) picked.add(id); else if (!picked.delete(id)) picked.add(id);
    pickedFrom = id;
  }
  showPicked();
}

// Kasten um Karten ziehen. Die Leiste wechselt erst am Ende, damit sich unterwegs nichts verschiebt.
let pickedBefore = [], pickedBase = [];
boxSelect({
  area: soundSection,
  not: '.sound-card, .mix-card, .own-folders, button, input, select',
  on: () => soundTab === OWN_TAB,
  cards: () => ownCards().filter((card) => !card.hidden),
  onStart: (add) => { pickedBefore = [...picked]; pickedBase = add ? pickedBefore : []; setPicked(pickedBase); },
  onBox: (cards) => { setPicked([...pickedBase, ...cards.map((card) => card.dataset.id)]); lightPicked(); },
  onEnd: (keep) => { if (!keep) setPicked(pickedBefore); showPicked(); },
});

const ownCards = () => [...soundList.querySelectorAll('.sound-card')];
const ownColor = (meta) => meta.color || SYNTH_BY_ID[meta.base]?.color || (isSynth(meta.id) && kitSynth(meta.id, meta.kit).color) || OWN_COLOR;
const sortedOwn = (own) => ownBar.sort(own.map((meta) => ({ id: meta.id, name: meta.name, color: ownColor(meta), seconds: ownSeconds.get(meta.id), uses: usesOf(meta.id), meta }))).map((s) => s.meta);

// Vorhandene Karten umräumen, ohne sie neu zu zeichnen. Beim Suchen stehen die Treffer unter ihrem Ordner.
function sortOwn() {
  for (const head of soundList.querySelectorAll('.own-group')) head.remove();
  const before = ownCards(), cards = new Map(before.map((card) => [card.dataset.id, card]));
  const own = sortedOwn(listLibrary()).filter((meta) => cards.has(meta.id));
  const groups = ownBar.filtering ? byFolder(own) : [{ sounds: own }];
  const after = groups.flatMap((g) => g.sounds.map((meta) => cards.get(meta.id)));
  if (after.some((card, i) => card !== before[i])) soundList.append(...after);
  if (!ownBar.filtering) return;
  for (const { folder, sounds } of groups) {
    const found = sounds.map((meta) => cards.get(meta.id)).filter((card) => !card.hidden);
    if (found.length) found[0].before(groupHead(folder, found.length));
  }
}

function groupHead(folder, count) {
  const head = document.createElement('div'), name = document.createElement('button');
  head.className = 'own-group';
  name.type = 'button';
  name.textContent = folder.name;
  name.title = `${folder.name} öffnen`;
  name.addEventListener('click', () => ownFolders.show(folder.id));
  head.append(folderIcon(folder), name, String(count));
  return head;
}

// Wie oft jeder Sound im Song vorkommt. Steht auf seiner Karte, sobald er zum Song gehört: unten als „✓ 5× im Song“.
// Ist ein Baustein offen, steht nur die Zahl da.
let uses = new Map();
const usesOf = (id) => uses.get(id) || (inSong(song, id) ? 0 : -1);
function showUses(card) {
  const n = usesOf(card.dataset.id), badge = card.querySelector('.sound-uses');
  badge.hidden = n < 0;
  badge.textContent = `${n}×`;
  badge.title = n ? `Kommt im Song ${n}-mal dran` : 'Gehört zum Song, ist aber nirgends gesetzt';
}

// Nach Änderungen am Song neu zählen, höchstens einmal pro Bild. Beim Umbenennen und Ziehen bleiben die Karten liegen.
let countFrame = 0;
function countSoon() {
  countFrame ||= requestAnimationFrame(() => {
    countFrame = 0;
    uses = soundCounts(song);
    preload();
    for (const card of ownCards()) showUses(card);
    if (soundTab === OWN_TAB && ownBar.by === 'song' && !soundDrag && !soundList.querySelector('.card-rename')) sortOwn();
  });
}

function filterOwn() {
  const empty = soundList.querySelector('.folder-empty');
  if (!empty) return; // die Karten entstehen gerade erst, danach wird ohnehin gefiltert
  const own = new Map(listLibrary().map((meta) => [meta.id, meta]));
  let found = 0;
  ownFolders.searching = ownBar.filtering;
  for (const card of ownCards()) {
    const meta = own.get(card.dataset.id);
    card.hidden = !meta || !(ownBar.filtering ? ownBar.matches(meta.name) : ownFolders.has(meta));
    if (!card.hidden) found++;
  }
  ownBar.showCount(found, own.size);
  empty.hidden = renderMixes() > 0 || found > 0 || ownBar.filtering;
  empty.textContent = !own.size ? 'Noch keine eigenen Sounds. Nimm etwas auf oder zieh Klang-Dateien hierher.'
    : ownFolders.target ? 'Hier liegt noch nichts. Was du jetzt aufnimmst oder hochlädst, landet in diesem Ordner.' : 'Alles einsortiert.';
  ownBarBox.querySelector('.own-sorts').hidden = !own.size;
  ownBarBox.querySelector('.own-search').hidden = !own.size;
  sortOwn();
  showPicked();
}

let knownOwn = null; // Sounds beim letzten Zeichnen, um neue zu erkennen

// Aufnahmen für alle Instrumente in diesem Song holen, damit sie beim Abspielen schon da sind.
const preload = () => soundsLoaded([...uses.keys(), ...Object.values(song.bausteine).flatMap((b) => b.instruments)]);

function renderSounds() {
  uses = soundCounts(song);
  preload();
  const own = listLibrary();
  for (const meta of own) registerCustom(meta);
  const sounds = [...DRUMS, ...SYNTHS.filter((x) => !x.custom)];
  const inTab = (cat) => sounds.filter((x) => (x.cat || x.type) === cat);
  soundTabs.innerHTML = '';
  for (const [id, name, count] of [...CATEGORIES.map((c) => [c.id, c.name, inTab(c.id).length]), [OWN_TAB, '◆ Eigene Sounds', own.length]]) {
    const tab = document.createElement('button');
    tab.type = 'button';
    tab.className = 'btn small ghost';
    tab.classList.toggle('active', id === soundTab);
    tab.setAttribute('aria-pressed', String(id === soundTab));
    tab.textContent = `${name} ${count}`;
    tab.addEventListener('click', () => setSoundTab(id));
    soundTabs.appendChild(tab);
  }
  soundList.innerHTML = '';
  // Ein neuer Sound soll gleich zu sehen sein und nicht am Suchtext scheitern.
  if (knownOwn && own.some((meta) => !knownOwn.has(meta.id))) ownBar.reset();
  knownOwn = new Set(own.map((meta) => meta.id));
  ownBarBox.hidden = soundTab !== OWN_TAB;
  ownFolders.active = soundTab === OWN_TAB;
  soundSection.querySelector('.sound-body').classList.toggle('split', soundTab === OWN_TAB);
  for (const id of picked) if (!knownOwn.has(id)) picked.delete(id);
  ownFolders.render();
  if (soundTab !== OWN_TAB) renderMixes();
  else {
    const empty = document.createElement('p');
    empty.className = 'folder-empty muted';
    soundList.appendChild(empty);
    for (const meta of sortedOwn(own)) soundList.appendChild(ownCard(meta));
    filterOwn();
    markSelectedSounds();
    return;
  }
  const { color } = CATEGORIES.find((c) => c.id === soundTab);
  const defs = inTab(soundTab);
  const sorted = defs.some((d) => d.group) ? SOUND_GROUPS.flatMap((g) => defs.filter((d) => d.group === g.id)) : defs;
  let group;
  for (const def of sorted) {
    if (def.group !== group) {
      group = def.group;
      const head = document.createElement('h3');
      head.className = 'sound-group';
      head.textContent = SOUND_GROUPS.find((g) => g.id === group).name;
      soundList.appendChild(head);
    }
    const { card, title, foot } = soundCard({
      id: def.id,
      name: def.name,
      color: def.color || color,
      shape: def.peak ? def : { peak: 0.8, decay: 10 },
      wave: async () => (def.take ? takePicture(def.take) : soundWave(def.id)), // für das Bild allein wird keine Aufnahme geladen
      listen: () => (def.type ? sound.playNote(def.id, 0, NOTE_SEC) : sound.play(def.id)),
    });
    card.title = 'Klicken: anhören · In die Zeitleiste ziehen: direkt einsetzen · Auf den offenen Baustein ziehen: hineinnehmen';
    title.title = def.name;
    const tip = document.createElement('div');
    tip.className = 'sound-tip';
    tip.textContent = def.tip;
    foot.before(tip);
    soundList.appendChild(card);
  }
  for (const [id, kit] of Object.entries(KITS)) if (kit.cat === soundTab) soundList.prepend(buildCard(id));
  markSelectedSounds();
}

// Karte für einen Sound: Name, Wellenform, Klick zum Anhören, Fußzeile mit den Knöpfen zum Benutzen.
// wave: lädt oder berechnet { data, seconds }, listen: spielt ihn einmal.
function soundCard({ id, name, color, shape, wave, listen }) {
  const used = editor.id ? editor.baustein.instruments.includes(id) : inSong(song, id);
  const card = document.createElement('div');
  card.className = 'card sound-card';
  card.classList.toggle('in-song', used);
  card.style.setProperty('--c', color);
  card.dataset.id = id;
  card.draggable = true;
  const title = document.createElement('div');
  title.className = 'card-title';
  const label = document.createElement('span');
  label.className = 'card-name';
  label.textContent = name;
  title.appendChild(label);
  const waveBox = document.createElement('div');
  waveBox.className = 'sound-wave';
  const canvas = document.createElement('canvas');
  canvas.className = 'card-curve';
  const head = document.createElement('div');
  head.className = 'sound-playhead';
  head.hidden = true;
  const badge = document.createElement('span');
  badge.className = 'sound-uses';
  waveBox.append(canvas, head);
  const foot = document.createElement('div');
  foot.className = 'sound-foot';
  const state = document.createElement('span');
  state.className = 'card-meta';
  state.append(...(used && !editor.id ? ['✓ ', badge, ' im Song'] : [badge]));
  foot.append(state, labButton(id));
  card.append(title, waveBox, foot);
  showUses(card);

  drawSoundShape(canvas, shape, color);
  // Sobald die Wellenform da ist: zeigen, dazu die Länge.
  wave().then((w) => {
    if (!w || !canvas.isConnected) return;
    drawWave(canvas, w.data, color);
    const len = document.createElement('span');
    len.className = 'sound-len';
    len.textContent = fmtSec(w.seconds);
    len.title = 'Länge des Sounds';
    waveBox.appendChild(len); // nicht neben den Namen, der braucht den Platz
  });
  card.addEventListener('click', async () => {
    const w = await wave();
    if (!w) return;
    await soundsLoaded([id]);
    listen();
    runPlayhead(head, w.seconds);
  });
  card.addEventListener('dragstart', (e) => {
    e.dataTransfer.setData(SOUND_DRAG_TYPE, id);
    e.dataTransfer.effectAllowed = 'copy';
  });
  return { card, title, foot };
}

function labButton(id) {
  const lab = document.createElement('button');
  lab.type = 'button';
  lab.className = 'mini-btn sound-lab';
  lab.textContent = 'Labor';
  lab.title = 'Ins Sound-Labor: Effekte stapeln und als neuen Sound speichern. Dieser hier bleibt, wie er ist';
  lab.addEventListener('click', (e) => { e.stopPropagation(); openLab(`sound:${id}`); });
  return lab;
}

// Eigener Sound: zusätzlich umbenennen und aus der Bibliothek löschen.
function ownCard(meta) {
  const { card, title, foot } = soundCard({
    id: meta.id,
    name: meta.name,
    color: ownColor(meta),
    shape: meta,
    wave: () => ownWave(meta),
    listen: () => (isSynth(meta.id) && !isFileNote(meta.id) ? sound.playNote(meta.id, 0, NOTE_SEC) : sound.play(meta.id)),
  });
  card.title = 'Klicken: anhören · Links auf einen Ordner ziehen: verschieben · Kasten darum ziehen, Strg + Klicken oder Shift + Klicken: mehrere markieren · Farbpunkt: Farbe ändern · ✎: umbenennen · In die Zeitleiste ziehen: direkt einsetzen · Auf den offenen Baustein ziehen: als Zeile ins Raster';
  const source = DRUM_BY_ID[meta.base] || SYNTH_BY_ID[meta.base];
  if (meta.tune) {
    const tip = document.createElement('div');
    tip.className = 'sound-tip';
    tip.textContent = `${source ? source.name : meta.kit ? 'Baukasten' : meta.lab ? 'Labor' : meta.fx && !meta.fx.file ? 'Aufnahme' : 'Klang-Datei'}: ${tuneText(meta.tune)}`;
    foot.before(tip);
  }
  if (meta.kit || !meta.base) {
    const mic = meta.fx && !meta.fx.file;
    const build = document.createElement('button');
    build.type = 'button';
    build.className = 'mini-btn sound-use';
    build.textContent = 'Edit';
    build.title = meta.kit ? 'Im Baukasten umbauen' : meta.lab ? 'Im Sound-Labor weiterbearbeiten' : mic ? 'Effekte und Zuschnitt dieser Aufnahme ändern' : 'Zuschneiden, ein- und ausfaden, Effekte';
    build.setAttribute('aria-label', meta.kit || meta.lab ? `${meta.name} umbauen` : mic ? `Effekte von ${meta.name} ändern` : `${meta.name} zuschneiden`);
    build.addEventListener('click', (e) => { e.stopPropagation(); openSound(meta); });
    foot.appendChild(build);
  }
  const del = document.createElement('button');
  del.type = 'button';
  del.className = 'mini-btn sound-del';
  del.textContent = '✕';
  del.title = 'Aus der Sound-Bibliothek nehmen. Wo er in Songs Schläge oder Töne hat, bleibt er. Leere Zeilen im offenen Song verschwinden.';
  let armed = false;
  del.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!armed) {
      armed = true;
      del.textContent = 'weg?';
      del.classList.add('danger');
      setTimeout(() => { armed = false; if (del.isConnected) { del.textContent = '✕'; del.classList.remove('danger'); } }, 3000);
      return;
    }
    removeFromLibrary(meta.id);
    const tidied = removeEmptyRows(song, meta.id);
    soundNote(`„${meta.name}" ist aus der Bibliothek raus.${inSong(song, meta.id) ? ' Wo er in diesem Song Schläge oder Töne hat, bleibt er und klingt weiter.' : ''}`);
    if (tidied) soundsChanged();
    else {
      renderSounds();
      if (editor.id) editor.render();
    }
  });
  const dup = document.createElement('button');
  dup.type = 'button';
  dup.className = 'card-dup';
  dup.textContent = '⧉ Duplicate';
  dup.title = 'Eigenständige Kopie direkt daneben anlegen. Änderungen daran lassen diesen hier, wie er ist';
  dup.setAttribute('aria-label', `${meta.name} duplizieren`);
  dup.addEventListener('pointerdown', (e) => { e.stopPropagation(); e.preventDefault(); });
  dup.addEventListener('click', (e) => { e.stopPropagation(); duplicateSound(meta.id).catch((err) => soundNote(err.message)); });
  foot.append(dup, del);
  // Mit Strg oder Shift markiert ein Klick, statt abzuspielen.
  card.addEventListener('click', (e) => {
    if (e.target.closest('button, input, select')) return;
    const ctrl = e.ctrlKey || e.metaKey;
    if (!ctrl && !e.shiftKey) { pickedFrom = meta.id; return; }
    e.stopImmediatePropagation();
    pickCard(meta.id, { shift: e.shiftKey, ctrl });
  }, true);
  const pen = document.createElement('button');
  pen.type = 'button';
  pen.className = 'card-pen';
  pen.textContent = '✎';
  pen.title = 'Umbenennen';
  pen.setAttribute('aria-label', `${meta.name} umbenennen`);
  pen.addEventListener('pointerdown', (e) => { e.stopPropagation(); e.preventDefault(); });
  pen.addEventListener('click', (e) => { e.stopPropagation(); renameSoundCard(meta.id); });
  const dot = document.createElement('button');
  dot.type = 'button';
  dot.className = 'card-dot';
  dot.title = 'Farbe ändern';
  dot.setAttribute('aria-label', `Farbe von ${meta.name} ändern`);
  dot.addEventListener('click', (e) => { e.stopPropagation(); soundColors.toggle(meta.id, dot); });
  title.prepend(dot);
  title.append(pen);
  title.addEventListener('dblclick', (e) => { e.stopPropagation(); if (!e.target.closest('button')) renameSoundCard(meta.id); });
  return card;
}

// ⧉ auf der Karte: eigenständige Kopie direkt daneben, mit allem, was am Original einstellbar ist. Der Song bleibt, wie er ist.
async function duplicateSound(id) {
  soundList.querySelector('.card-rename')?.blur(); // ein angefangenes Umbenennen erst speichern
  const from = listLibrary().find((m) => m.id === id);
  if (!from) return;
  const copyId = newSampleId();
  if (!from.base && !from.kit) {
    const bytes = await getSampleData(id).catch(() => null);
    if (!bytes) throw new Error(`Die Klang-Datei zu „${from.name}“ fehlt in diesem Browser.`);
    try { await putSampleData(copyId, bytes); } catch { throw new Error('Der Browser hat keinen Platz mehr für den Sound.'); }
  }
  const own = listLibrary(), used = own.map(ownColor), count = (c) => used.filter((x) => x === c).length;
  const color = COLORS.filter((c) => c !== ownColor(from)).reduce((best, c) => (count(c) < count(best) ? c : best));
  const meta = { ...from, id: copyId, name: copyName(from.name, own, NAME_MAX), color };
  addCopyToLibrary(meta, id);
  if (ownSeconds.has(id)) ownSeconds.set(copyId, ownSeconds.get(id)); // sonst stünde sie nach Länge sortiert erst hinten
  knownOwn.add(copyId); // eine Suche bleibt stehen, die Kopie heißt ja fast gleich
  keepScroll(renderSounds);
  soundNote(`✓ „${meta.name}“ ist eine eigenständige Kopie von „${from.name}“.`);
  if (soundTab !== OWN_TAB) return;
  // Der Name wurde so gekürzt, dass die Suche nicht mehr passt: dann geht der Ordner auf.
  if (ownBar.filtering && !ownBar.matches(meta.name)) ownFolders.show(ownFolders.folderOf(from) ?? LOOSE);
  const card = soundList.querySelector(`.sound-card[data-id="${copyId}"]`);
  card.classList.add('fresh');
  card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

// Farbauswahl unter dem Farbpunkt einer Karte. Liegt außerhalb der Karten, weil die bei jeder Änderung neu gezeichnet werden.
const soundColors = (() => {
  const box = document.createElement('div');
  box.id = 'sound-colors';
  box.className = 'ed-colors';
  box.setAttribute('role', 'group');
  box.setAttribute('aria-label', 'Farbe des Sounds');
  box.hidden = true;
  let id = null;
  const dotOf = (sid) => soundList.querySelector(`.sound-card[data-id="${CSS.escape(sid)}"] .card-dot`);
  const close = (focus) => {
    const was = id;
    id = null;
    box.hidden = true;
    if (focus && was) dotOf(was)?.focus({ preventScroll: true });
  };
  const choose = (color) => { colorSound(id, color); close(true); };
  const swatches = COLORS.map((c) => {
    const sw = document.createElement('button');
    sw.type = 'button';
    sw.className = 'swatch';
    sw.style.background = c;
    sw.title = 'Farbe';
    sw.dataset.color = c;
    sw.addEventListener('click', () => choose(c));
    return sw;
  });
  const picker = document.createElement('input');
  picker.type = 'color';
  picker.className = 'swatch-picker';
  picker.title = 'Eigene Farbe';
  picker.addEventListener('change', () => { if (id) choose(picker.value); });
  box.append(...swatches, picker);
  document.body.appendChild(box);
  document.addEventListener('pointerdown', (e) => { if (id && !box.contains(e.target) && !e.target.closest?.('.card-dot')) close(); }, true);
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !id) return;
    e.stopPropagation(); // sonst ginge auch der offene Baustein zu
    close(true);
  }, true);
  return {
    toggle(sid, dot) {
      if (id === sid) { close(); return; }
      id = sid;
      const color = dot.closest('.card').style.getPropertyValue('--c');
      for (const sw of swatches) sw.classList.toggle('on', sw.dataset.color === color);
      picker.value = color;
      box.hidden = false;
      const r = dot.getBoundingClientRect(), max = document.documentElement.clientWidth - box.offsetWidth - 8;
      box.style.left = `${Math.max(8, Math.min(max, r.left - 12)) + window.scrollX}px`;
      box.style.top = `${r.bottom + 6 + window.scrollY}px`;
      swatches[0].focus({ preventScroll: true });
    },
  };
})();

// Name eines eigenen Sounds direkt auf seiner Karte ändern, ohne ihn dabei abzuspielen.
function renameSoundCard(id) {
  soundList.querySelector('.card-rename')?.blur(); // ein angefangenes Umbenennen erst speichern, das zeichnet alle Karten neu
  const meta = listLibrary().find((m) => m.id === id);
  const card = soundList.querySelector(`.sound-card[data-id="${CSS.escape(id)}"]`);
  const title = card?.querySelector('.card-title');
  if (!meta || !title) return;
  const input = document.createElement('input');
  input.className = 'ed-label-edit card-rename';
  input.value = meta.name;
  input.maxLength = 24;
  card.draggable = false; // sonst zieht Markieren mit der Maus die Karte
  title.replaceWith(input);
  input.focus({ preventScroll: true });
  input.select();
  let done = false;
  const finish = (save) => {
    if (done) return;
    done = true;
    const v = input.value.trim();
    if (save && v && v !== meta.name) renameSound(id, v); else renderSounds();
  };
  input.addEventListener('click', (e) => e.stopPropagation());
  input.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') finish(true);
    else if (e.key === 'Escape') finish(false);
  });
  input.addEventListener('blur', () => finish(true));
}

// Eigene Sounds dazuholen: aufnehmen oder hochladen.
document.getElementById('sound-rec').addEventListener('click', () => openRecorder());
document.getElementById('sound-upload').addEventListener('click', () => soundFile.click());

soundFile.addEventListener('change', () => {
  const files = [...soundFile.files];
  soundFile.value = '';
  if (files.length) uploadFiles(files, false);
});
soundSection.addEventListener('dragover', (e) => {
  if (![...(e.dataTransfer?.types || [])].includes('Files')) return;
  e.preventDefault();
  soundSection.classList.add('file-over');
});
soundSection.addEventListener('dragleave', (e) => { if (!soundSection.contains(e.relatedTarget)) soundSection.classList.remove('file-over'); });
soundSection.addEventListener('drop', (e) => {
  soundSection.classList.remove('file-over');
  if (![...(e.dataTransfer?.types || [])].includes('Files')) return;
  e.preventDefault();
  uploadFiles([...e.dataTransfer.files], false);
});
renderSounds();
