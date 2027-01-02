// Baustein bearbeiten: Name, Farbe, Länge, Lautstärke und drei Bereiche, die man nach Bedarf zeigt:
//   Drums: das Drum-Raster, eine Zeile pro Instrument,
//   Bass & Synth: das Ton-Raster (höher/tiefer statt Noten) mit Klangfarben wie Rumble oder Acid,
//   Bausteine darin: eine kleine Zeitleiste mit anderen Bausteinen.
// Darüber steht der Knopf „Hinzufügen“. Er klappt eine Auswahl mit allen Instrumenten auf, die noch nicht im Baustein sind.
// Die Regler zum Verändern eines Sounds („Edit“) und die Effekte liegen am unteren Bildschirmrand, damit die Raster zusammenhängend bleiben.
// Alles wirkt sofort auf jede Stelle im Song, an der der Baustein vorkommt.

import { LAB_BY_ID, LAB_PRESETS, SPOTS, activeLinks, chainFromFx, chainText, isLab, knobValue, newLink, randomChain } from './lab-fx.js';
import { ChainView, button, el } from './chain-view.js';
import { DRUM_BY_ID, INSTRUMENTS, SYNTHS, SYNTH_BY_ID, isFileNote, isGoodPitch, sourceOf } from './instruments.js';
import {
  COLORS, paintBaustein, STEPS_PER_BAR, STEPS_PER_BEAT, BEATS_PER_BAR, LENGTHS,
  snapOf, dragStart, lengthText, lengthFull, posText, distText, normalize, cleanNotes, setLength, fitSteps, fitToAudio, newBaustein, deleteBaustein, contains, kombiUses, resolveAll,
  replaceBaustein, replaceCandidates, inSong, addInstrument, removeInstrument, instrumentUses, MAX_LEVEL, noteLevel, soundLevel, hitTune, noteTune, hitFx, noteFx, hitWave, stepSeconds,
  HIT_KEYS, hitLevel, hitPitch, setHitTune, heardChain, setChain,
} from './data.js';
import { drawPreview, drawWave } from './preview.js';
import { tunePanel } from './tune-panel.js';
import { KITS } from './kits.js';
import { miniCurve } from './fx-curve.js';
import { patternCopies, patternStep } from './pattern-fill.js';
import { COL_GAP, placeStep, stepColumn, stepColumns } from './step-columns.js';
import { paceText, pointsFor, secondsText, soundBlock } from './sound-block.js';
import { WHOLE, fxPanel } from './fx-panel.js';
import { CURVE_FX, VOLUME, blockFx, cleanCurves, fullVolume, fxStripes, fxText, fxValue, paceFx } from './live-fx.js';
import { resetButton } from './reset-button.js';
import { PITCH_MIN, PITCH_MAX, cleanTune, combineTunes, farTune, isTuned, lengthFactor, tuneText } from './tune.js';
import { listLibrary, waveOf } from './samples.js';
import { byFolder, listFolders } from './sound-folders.js';
import { NOTE_SEC, Sound } from './sounds.js';
import { badgesOf, placeBeats, placementControls, placeSteps, propsOf, pullFill, speedOf, startFill, twinOf, volumeOf } from './placement.js';

export const SOUND_DRAG_TYPE = 'application/x-webaudiotool-sound';

const LANE_H = 58;
const pitchText = (p) => (p === 0 ? 'Grundton' : p > 0 ? '+' + p : '−' + -p);
const rowText = (p) => (p === 0 ? '● Grundton' : p % 12 ? pitchText(p) : `${pitchText(p)} Grundton ${p > 0 ? '↑' : '↓'}`);
const OCTAVE = 12; // nach so vielen Stufen kommt wieder derselbe Ton, nur höher
const only = (from, keys) => Object.fromEntries(keys.map((key) => [key, from[key]]));
const noteKey = (n) => [n.s, n.p, n.sound].join();
const hitKey = (id, s) => `${id}|${s}`;
const EDGE = 28; // so nah am Rand (px) scrollen lange Raster beim Ziehen mit
const percent = (v) => Math.round(v * 100) + ' %';
const GOOD_KEY = 'webaudiotool.onlyGoodPitches';
const NEW_LENGTHS = [1, 2, 4, 8, 16]; // zur Auswahl für neue Töne, in Steps
const FIT_KEY = 'webaudiotool.stretchAtEdge';
const MIN_SEC = 0.05; // kürzer kann kein Ton klingen
const MAGNET = 7;     // Pixel. So nah an einer Step-Grenze rastet das Ende eines Sounds dort ein
const SIZE_MODES = `<button type="button" data-fit="">Abschneiden</button><button type="button" data-fit="1">Stauchen</button>`;

// Auswahl, die ein Knopf auf- und zuklappt. Klick daneben oder Esc klappt sie zu. Gibt die Funktion zum Zeigen und Verstecken zurück.
function popup(btn, panel) {
  const show = (on) => {
    // Fokus freigeben, damit die Tastenkürzel nach dem Zuklappen gleich wieder gehen.
    if (!on && panel.contains(document.activeElement)) document.activeElement.blur();
    panel.hidden = !on;
    btn.setAttribute('aria-expanded', String(on));
  };
  btn.addEventListener('click', () => show(panel.hidden));
  document.addEventListener('pointerdown', (e) => {
    if (!panel.hidden && !panel.contains(e.target) && !btn.contains(e.target)) show(false);
  }, true);
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || panel.hidden) return;
    e.stopPropagation(); // sonst ginge gleich der ganze Editor zu
    show(false);
  }, true);
  return show;
}

// Eintrag für einen Baustein in einer Auswahlliste, in seiner Farbe.
export function coloredOption(b, id) {
  const option = new Option(b.name, id);
  option.style.color = b.color;
  return option;
}

const barsText = ({ from, to }) => (to - from === 1 ? `Takt ${to}` : `Takt ${from + 1}–${to}`);

export class Editor {
  constructor({ root, song, sound, player, onChange, onOpen, onClose, useCount, onAddSample, onUseSound, onBrowse, onSelectParts, onInstruments, onRenameSample, onSaveSound, onBuildSound, onRecord, onLayout, onShare, onLab, prints, onChain }) {
    Object.assign(this, { root, song, sound, player, onChange, onOpen, onClose, useCount, onAddSample, onUseSound, onBrowse, onSelectParts, onInstruments, onRenameSample, onSaveSound, onBuildSound, onRecord, onLayout, onShare, onLab, prints, onChain });
    this.id = null;
    this.drumCells = [];
    this.noteCells = [];
    this.pitches = [];
    this.shapes = new Map(); // Audio-Kurven der Töne, siehe _shape
    this.blocks = new Map(); // Ton -> sein Bild im Raster
    this.hitBlocks = new Map(); // hitKey -> Bild einer Klang-Datei im Drum-Raster
    this.newSizes = {};   // Klangfarbe -> { len, fit, skip } für neue Töne, fehlt = volle Länge (siehe _keepSize)
    this.newHits = {};    // Dasselbe für Schläge mit einer Klang-Datei: Sound -> { len, fit, skip }, gemerkt auf dem Grundton (siehe _keepHit)
    this.soundClip = null; // Mit Strg+C gemerkte Töne und Schläge (siehe copyMarked)
    this.fullSec = {};    // Klangfarbe -> so viele Sekunden klingt ein neuer Ton (siehe _measure)
    this.levelCells = []; // Lautstärke-Balken unter dem Ton-Raster, einer pro Step
    this.curDrum = null;       // Drum, deren Schläge die Volume-Balken unter dem Drum-Raster zeigen (die zuletzt benutzte)
    this.hitLevelCells = [];   // diese Balken, einer pro Step
    this.scaleFor = null;      // Drum, deren Tonleiter aufgeklappt ist
    this.scaleCells = [];      // ihre Kästchen, eine Zeile pro Höhe in scalePitches
    this.scalePitches = [];
    this.reach = {};           // Sound -> [tiefste, höchste] aufgeklappte Höhe in seinem Raster. Fehlt er, ist es eine Runde in jede Richtung
    this.scaleDrag = null;     // in der Tonleiter gedrückt: { s, p, moved, draw: neue Schläge malen statt einen zu verschieben }
    this.noteSel = new Set(); // markierte Töne im Ton-Raster als noteKey, denn die Objekte werden bei jeder Änderung neu gemacht
    this.hitSel = new Set();  // markierte Schläge im Drum-Raster als hitKey
    this.erasing = false; // rechte Maustaste unten: löscht, worüber sie fährt
    this.erasedAt = -Infinity;
    this.leveling = false; // ein Volume-Balken wird gezogen
    this.cancelled = false; // Löschen abgebrochen, die rechte Taste ist noch unten
    this.hitPress = null; // im Drum-Raster gedrückt, was daraus wird, steht beim Loslassen fest: { inst, s, add, placed }
    this.tuning = null;   // offene Regler „Sound verändern“: { id: Sound, step: einzelner Schlag oder null = ganze Spur, p: nur der Ton in dieser Höhe }
    this.fxFor = null;    // offene Effekte: WHOLE = ganzer Baustein, sonst die Kennung eines Sounds. Edit und Effekte sind nie zugleich offen
    this.fxSingles = false; // sind alle Sounds zu sehen, die man einzeln mit Effekten versehen kann?
    this.fxMore = new Set();  // Effekte, deren Zeile man bei einzelnen Sounds dazugenommen hat
    this.fxCurve = undefined; // Effekt, dessen Kurve groß zu sehen ist. null = keiner, undefined = noch nichts gewählt (dann der erste mit Kurve)
    this.probe = null;        // Effekt, der gerade nur probegehört wird: { id, what, b: Baustein, started: hat er das Abspielen angefangen? }
    this.startAt = 0;     // ab diesem Step spielt „Anhören“ (siehe _startHere)
    this.loop = null;     // nur diese Takte laufen beim Anhören: { from, to } ab 0, to zählt nicht mehr dazu. null = alle (siehe loopSteps)
    this.lastStep = -1;
    this.view = 'curve';  // wie Teile einer Kombi gezeigt werden: 'curve' oder 'steps'
    this.back = [];       // Kombis, aus denen man per Doppelklick in ein Teil gesprungen ist
    this._build();
  }

  get baustein() { return this.song.bausteine[this.id]; }

  open(id, keepBack = false) {
    if (!keepBack) this.back = [];
    this.flash = '';
    if (this.player.mode === 'baustein' && this.player.bausteinId !== id) this.player.stop();
    if (this.id !== id) { this.startAt = 0; this.loop = null; }
    this.id = id;
    this._showLooks(false);
    this._showAdds(false);
    this.sampleNote('');
    this.root.hidden = false;
    this.render();
  }

  // Cursor ins Namensfeld, alter Name markiert: man kann direkt lostippen.
  focusName() {
    this.nameInput.focus({ preventScroll: true });
    this.nameInput.select();
  }

  close() {
    if (this.player.mode === 'baustein') this.player.stop();
    this._stopPhrase();
    this.id = null;
    this.back = [];
    this._showLooks(false);
    this._showAdds(false);
    this.root.hidden = true;
    this.onClose();
  }

  _build() {
    const r = this.root;
    r.innerHTML = `
      <div class="ed-head">
        <button class="ed-back btn ghost small" type="button" hidden></button>
        <div class="ed-look">
          <button class="ed-badge" type="button" title="Farbe ändern" aria-label="Farbe ändern" aria-expanded="false"></button>
          <div class="ed-looks" hidden>
            <div class="ed-colors"></div>
          </div>
        </div>
        <input class="ed-name" maxlength="40" aria-label="Name" title="Name des Bausteins">
        <label class="ed-len" title="1 Kästchen im Raster = 1 Step · 4 Steps = 1 Beat · 4 Beats = 1 Takt (16 Steps)">Länge
          <select></select>
        </label>
        <label class="ed-vol" title="Lautstärke dieses Bausteins, an jeder Stelle, an der er vorkommt. Nur an einer Stelle leiser oder lauter: dort anklicken und die Lautstärke der Stelle ändern. Doppelklick: zurück auf 100 %.">Volume
          <input type="range" min="0" max="150" step="1">
          <span class="ed-vol-val"></span>
        </label>
        <button class="ed-play btn" type="button">► Anhören</button>
        <button class="ed-along btn" type="button" title="Andere Bausteine beim Anhören mitlaufen lassen, damit sie zusammenpassen" aria-expanded="false">Mithören</button>
        <button class="ed-fx btn" type="button" aria-expanded="false">Effekte</button>
        <span class="ed-spacer"></span>
        <select class="ed-replace btn ghost" title="Jedes Vorkommen dieses Bausteins (im Song und in allen anderen Bausteinen) durch einen anderen ersetzen"></select>
        <button class="ed-lab btn ghost" type="button" title="Den ganzen Baustein ins Sound-Labor nehmen und als neuen Sound speichern. Der Baustein selbst bleibt, wie er ist">Labor</button>
        <button class="ed-share btn ghost" type="button" title="Diesen Baustein als Text mit allen Werten, um Claude im Chat danach zu fragen">Für Claude</button>
        <button class="ed-dup btn ghost" type="button" title="Eigenständige Kopie anlegen, die man getrennt ändern kann">Kopie anlegen</button>
        <button class="ed-del btn ghost" type="button">Löschen</button>
        <button class="ed-close btn ghost" type="button" title="Schließen (Esc)">✕</button>
      </div>
      <div class="ed-add-row">
        <div class="ed-add-menu">
          <button class="ed-add-btn btn" type="button" title="Drums, Bass, Synths, eigene Sounds oder andere Bausteine dazunehmen" aria-expanded="false">＋ Hinzufügen</button>
          <div class="ed-adds" hidden></div>
        </div>
        <span class="muted ed-sample-msg" role="status"></span>
      </div>
      <p class="ed-empty" hidden>Noch leer. Über „＋ Hinzufügen“ holst du Drums, Bass, Synths oder eigene Sounds herein.</p>
      <div class="ed-loop" role="group" aria-label="Takte loopen" title="Klick: nur diesen Takt loopen, noch ein Klick: aus&#10;Ziehen, oder Shift + Klick: mehrere Takte loopen">
        <div class="ed-loop-head"><strong>⟳ Loop</strong><span class="ed-loop-what"></span><button class="mini-btn ed-loop-off" type="button" title="Wieder den ganzen Baustein hören">Aus</button></div>
        <div class="ed-loop-bars"></div>
      </div>
      <div class="ed-fxview" hidden><div class="ed-fxview-rows"></div><div class="ed-fxview-time"><div class="ed-fxview-head" hidden></div></div></div>
      <div class="ed-sec ed-sec-drums">
        <div class="ed-sec-head"><span class="ed-sec-title" title="Klick auf ein leeres Kästchen: Schlag setzen, Ziehen malt mehrere&#10;Kasten über mehrere Schläge ziehen: auswählen. Neben oder über dem Raster anfangen, mit Shift überall&#10;Klick auf einen Schlag: auswählen, unten erscheinen Klang und Länge nur für ihn (mit Shift mehrere). Entf löscht&#10;Schlag ziehen: verschieben, alle markierten gehen mit, auch Töne. Mit Strg oder Alt: Kopie&#10;Rechtsklick: löschen, Ziehen löscht mehrere&#10;Töne: Tonleiter dieser Drum, damit wird aus ihr eine Melodie&#10;Edit: Sound verändern (höher, kürzer, härter …)&#10;Balken unten: Lautstärke pro Schlag&#10;Weißer Griff am letzten Schlag: nach rechts ziehen führt das Muster weiter. Doppelklick: bis zum Ende&#10;Eigene Klang-Dateien: Die Linie unter den Steps zeigt, wie lang sie klingen. Schlag anklicken, dann am linken oder rechten Rand ziehen">Drums</span><button class="btn small ghost ed-tidy" type="button" title="Alle Drum-Zeilen ohne Schläge aus diesem Baustein nehmen. Über „＋ Hinzufügen“ holst du sie jederzeit zurück.">Leere Zeilen entfernen</button>
          <label class="ed-good ed-good-drums" title="Zeigt in der Tonleiter nur Höhen, die immer gut zusammen klingen. Ausschalten, um alle zu sehen." hidden>
            <input type="checkbox"> Nur passende Töne
          </label>
          <label class="ed-new-hit" title="So lang wird ein Schlag, wenn du auf ein leeres Feld klickst: wie der, den du zuletzt angeklickt, gezogen oder unten eingestellt hast. Jeder Sound merkt sich seine Länge." hidden><span></span> <select></select></label>
          <div class="ed-size" hidden></div></div>
        <div class="ed-grid-wrap"><div class="ed-grid ed-drums"></div></div>
      </div>
      <div class="ed-sec ed-sec-notes">
        <div class="ed-sec-head">
          <span class="ed-sec-title" title="Klick auf ein leeres Feld: Ton setzen, so lang wie bei „Neue Töne“ eingestellt&#10;Klick auf einen Ton: auswählen, unten erscheinen Klang und Länge nur für ihn (mit Shift mehrere). Entf löscht&#10;Rechtsklick: löschen, Ziehen löscht mehrere&#10;Kasten über mehrere Töne ziehen: auswählen. Mit Shift von überall aus&#10;Ton ziehen: verschieben, alle markierten gehen mit. Pfeiltasten ↑ ↓: höher oder tiefer&#10;Mit Strg oder Alt ziehen: Kopie, das Original bleibt&#10;Am rechten Rand eines Tons ziehen: kürzer oder länger, auch mitten in einen Step (mit Strg/Alt ganz ohne Einrasten)&#10;Weiter oben = höher&#10;Edit: Sound verändern&#10;Weißer Griff an ausgewählten Tönen: nach rechts ziehen führt das Muster weiter&#10;Balken unten: Lautstärke pro Ton">Bass & Synth</span>
          <div class="ed-sounds"></div>
          <label class="ed-good ed-good-notes" title="Zeigt nur Töne, die immer gut zusammen klingen. Ausschalten, um alle Töne zu sehen.">
            <input type="checkbox"> Nur passende Töne
          </label>
          <label class="ed-new-len" title="So lang wird ein Ton, wenn du auf ein leeres Feld klickst. Jeder Sound merkt sich seine Länge.&#10;Sie stellt sich auch von selbst um: auf den Ton, den du zuletzt angeklickt, gezogen oder unten eingestellt hast, samt Stauchen.">Neue Töne <select></select></label>
          <div class="ed-size"></div>
          <button class="btn small ghost ed-clear-all" type="button" title="Alle Töne von Bass und Synth in diesem Baustein löschen. Klangfarben und Lautstärken bleiben, Drums auch.">Clear all</button>
        </div>
        <div class="ed-grid-wrap"><div class="ed-grid synth ed-notes"></div></div>
      </div>
      <div class="ed-sec ed-sec-parts">
        <div class="ed-sec-head"><span class="ed-sec-title" title="Klick auf eine freie Stelle: den zuletzt benutzten Baustein noch einmal setzen&#10;Klick auf einen Baustein: Lautstärke und Tempo dieser Stelle (mit Shift mehrere)&#10;Linken oder rechten Rand ziehen: duplizieren&#10;Strg+C, Strg+X, Strg+V: kopieren, ausschneiden, einfügen&#10;Ziehen: verschieben (rastet auf Beats ein, mit Strg/Alt auf einzelne Steps)&#10;Darf übers Ende ragen, der Rest wird abgeschnitten&#10;Doppelklick: bearbeiten&#10;Rechtsklick: entfernen">Bausteine darin</span><select class="btn small ghost ed-part-add" title="Einen Baustein an die erste freie Stelle setzen. Du kannst auch Karten aus der Bibliothek hier hineinziehen."></select><span class="muted ed-sec-tip"></span><button class="mini-btn ed-sec-hide" type="button" title="Bereich ausblenden (geht nur, wenn er leer ist)">✕</button></div>
        <div class="ed-kombi">
          <div class="kb-ruler"></div>
          <div class="kb-lanes"></div>
          <div class="kb-props" hidden><span class="kb-props-name"></span></div>
        </div>
      </div>
      <p class="ed-info"></p>
      <div class="ed-dock" hidden></div>`;

    this.badge = r.querySelector('.ed-badge');
    // Farben: klappen erst beim Klick auf das Farbfeld auf. Klick daneben oder Esc klappt sie zu.
    this.looks = r.querySelector('.ed-looks');
    this._showLooks = popup(this.badge, this.looks);
    this.nameInput = r.querySelector('.ed-name');
    this.lenSelect = r.querySelector('.ed-len select');
    this.playBtn = r.querySelector('.ed-play');
    this._buildLoop();
    this.fxBtn = r.querySelector('.ed-fx');
    this.fxBtn.addEventListener('click', () => { if (this.fxFor) this.closeTune(); else this._openFx(WHOLE); });
    this.fxView = r.querySelector('.ed-fxview');
    this.volInput = r.querySelector('.ed-vol input');
    this.volVal = r.querySelector('.ed-vol-val');
    const setVol = (v) => {
      this.baustein.volume = v;
      this.volVal.textContent = Math.round(v * 100) + ' %';
      this.volInput.value = String(Math.round(v * 100));
      resolveAll(this.song);
      this.onChange();
    };
    this.volInput.addEventListener('input', () => setVol(Number(this.volInput.value) / 100));
    this.volInput.addEventListener('dblclick', () => setVol(1));
    r.querySelector('.ed-lab').addEventListener('click', () => this.onLab(this.id));
    r.querySelector('.ed-share').addEventListener('click', () => this.onShare(this.id));
    this.delBtn = r.querySelector('.ed-del');
    this.drumGrid = r.querySelector('.ed-drums');
    this.noteGrid = r.querySelector('.ed-notes');
    this.info = r.querySelector('.ed-info');
    this.kombi = r.querySelector('.ed-kombi');
    this.addsBox = r.querySelector('.ed-adds');
    this.emptyHint = r.querySelector('.ed-empty');
    this._showAdds = popup(r.querySelector('.ed-add-btn'), this.addsBox);
    // Ein leerer Baustein ist niedrig, die Auswahl läge sonst unter dem Bildschirmrand.
    r.querySelector('.ed-add-btn').addEventListener('click', () => {
      if (!this.addsBox.hidden) this.addsBox.scrollIntoView({ block: 'nearest' });
    });
    this.sampleMsg = r.querySelector('.ed-sample-msg');
    this.dock = r.querySelector('.ed-dock');
    // Sehr lange Bausteine scrollen seitlich: die Schläge zum Auswählen laufen mit dem Raster mit.
    for (const g of [this.drumGrid, this.noteGrid]) g.parentElement.addEventListener('scroll', () => { this._alignHits(g); this.onLayout(); });
    this.secs = {
      drums: r.querySelector('.ed-sec-drums'),
      notes: r.querySelector('.ed-sec-notes'),
      parts: r.querySelector('.ed-sec-parts'),
    };
    this.partsHide = this.secs.parts.querySelector('.ed-sec-hide');
    this.partsHide.addEventListener('click', () => { this.showParts = false; this.render(); });
    this.tidyBtn = r.querySelector('.ed-tidy');
    this.tidyBtn.addEventListener('click', () => {
      for (const inst of this._drums()) if (!instrumentUses(this.baustein, inst.id)) removeInstrument(this.song, this.baustein, inst.id);
      this.onInstruments();
    });
    this.clearAllBtn = r.querySelector('.ed-clear-all');
    this._clearButton(this.clearAllBtn, () => true);
    this.showParts = false;
    this.curSound = SYNTHS[0].id;
    this.kbRuler = r.querySelector('.kb-ruler');
    this.kbLanes = r.querySelector('.kb-lanes');
    this.backBtn = r.querySelector('.ed-back');
    this.sampleInput = document.createElement('input');
    this.sampleInput.type = 'file';
    this.sampleInput.accept = 'audio/*,.wav,.mp3,.ogg,.flac,.m4a,.aif,.aiff';
    this.sampleInput.hidden = true;
    r.appendChild(this.sampleInput);
    this.sampleInput.addEventListener('change', () => {
      const f = this.sampleInput.files[0];
      this.sampleInput.value = '';
      if (f) this.onAddSample(f);
    });
    // Klang-Datei oder Sound aus der Bibliothek auf den Editor ziehen: wird eine Drum-Zeile.
    const isFileDrag = (e) => {
      const types = [...(e.dataTransfer?.types || [])];
      return (types.includes('Files') || types.includes(SOUND_DRAG_TYPE)) && !!this.baustein;
    };
    r.addEventListener('dragover', (e) => {
      if (!isFileDrag(e)) return;
      e.preventDefault();
      r.classList.add('file-over');
    });
    r.addEventListener('dragleave', (e) => { if (!r.contains(e.relatedTarget)) r.classList.remove('file-over'); });
    r.addEventListener('drop', (e) => {
      r.classList.remove('file-over');
      if (!isFileDrag(e)) return;
      e.preventDefault();
      const sid = e.dataTransfer.getData(SOUND_DRAG_TYPE);
      if (sid) { this.onUseSound(sid); return; }
      const f = e.dataTransfer.files[0];
      if (f) this.onAddSample(f);
    });
    this.onlyGood = localStorage.getItem(GOOD_KEY) !== '0';
    // Gilt für beide Raster, deshalb steht der Schalter an beiden.
    const goodBoxes = [...r.querySelectorAll('.ed-good input')];
    for (const box of goodBoxes) {
      box.checked = this.onlyGood;
      box.addEventListener('change', () => {
        this.onlyGood = box.checked;
        for (const other of goodBoxes) other.checked = this.onlyGood;
        localStorage.setItem(GOOD_KEY, this.onlyGood ? '1' : '0');
        if (!this.secs.notes.hidden) this._renderNotes();
        if (this.scaleFor) this._renderDrums();
      });
    }
    this.newHit = r.querySelector('.ed-new-hit');
    this.newHit.querySelector('select').addEventListener('change', (e) => {
      if (e.target.value) return;
      delete this.newHits[this.curDrum];
      e.target.blur();
      this._paintNewHit();
    });
    // Strg+V legt Kopiertes dorthin, wo die Maus im Raster steht.
    this.gridMouse = null;
    r.addEventListener('pointermove', (e) => { this.gridMouse = { x: e.clientX, y: e.clientY }; });
    r.addEventListener('pointerleave', () => { this.gridMouse = null; });
    this.newLen = r.querySelector('.ed-new-len select');
    this.newLen.addEventListener('change', () => {
      const len = Number(this.newLen.value);
      if (len) this.newSizes[this.curSound] = { len }; else delete this.newSizes[this.curSound];
      this.newLen.blur();
      this._paintNewLen();
    });
    // Was macht Ziehen am rechten Rand? Beide Bereiche zeigen denselben Schalter.
    this.fitAtEdge = localStorage.getItem(FIT_KEY) === '1';
    this.sizeModes = [...r.querySelectorAll('.ed-size')];
    for (const box of this.sizeModes) {
      box.title = 'Was passiert, wenn du am linken oder rechten Rand eines Sounds ziehst:\nAbschneiden: Er hört dort einfach auf. Ein gestauchter bleibt so schnell, wie er ist.\nStauchen: Was du vom Sound siehst, passt ganz hinein und läuft dafür schneller (oder langsamer). Töne behalten ihre Tonhöhe, Klang-Dateien werden höher.\nShift gedrückt halten: solange gilt der andere Modus.';
      box.innerHTML = `<span>Am Rand ziehen</span><span class="size-modes">${SIZE_MODES}</span>`;
      for (const btn of box.querySelectorAll('button')) btn.addEventListener('click', () => {
        this.fitAtEdge = !!btn.dataset.fit;
        localStorage.setItem(FIT_KEY, this.fitAtEdge ? '1' : '0');
        btn.blur();
        this._paintSizeModes();
      });
    }
    this._paintSizeModes();
    const shiftKey = (e) => {
      if (e.key === 'Shift' && !(e.type === 'keydown' && e.target.closest?.('input, textarea, select'))) this._holdShift(e.type === 'keydown');
    };
    window.addEventListener('keydown', shiftKey);
    window.addEventListener('keyup', shiftKey);
    window.addEventListener('blur', () => this._holdShift(false)); // das Loslassen bekommt sonst niemand mit
    this.soundTabs = r.querySelector('.ed-sounds');
    this.backBtn.addEventListener('click', () => {
      const stack = this.back.slice(0, -1);
      const id = this.back[this.back.length - 1];
      if (id && this.song.bausteine[id]) this._goto(id, stack);
    });
    this.childSel = new Set(); // ausgewählte Bausteine darin
    this.brush = null;         // zuletzt angefasstes Teil, das ein Klick auf eine freie Stelle noch einmal setzt
    this.partAdd = r.querySelector('.ed-part-add');
    this.partAdd.addEventListener('change', () => {
      const id = this.partAdd.value;
      this.partAdd.blur(); // sonst gehen Tasten wie Strg+V an die Auswahlliste
      if (id) this.pasteParts([{ baustein: id, dt: 0, dr: 0 }], this._freeSpot(0, 0));
    });
    this.partTip = r.querySelector('.ed-sec-tip');
    this.kbProps = r.querySelector('.kb-props');
    this.kbPropsName = r.querySelector('.kb-props-name');
    this.childProps = placementControls({
      getSong: () => this.song,
      getPlaces: () => [...this.childSel],
      onChange: () => this.onChange(),
    });
    this.kbProps.appendChild(this.childProps.el);
    this._bindKombi();

    this.nameInput.addEventListener('input', () => {
      this.baustein.name = this.nameInput.value.trim() || 'Ohne Namen';
      this._changed(false);
    });
    this.nameInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') this.nameInput.blur(); });
    this.lenSelect.addEventListener('change', () => {
      const steps = Number(this.lenSelect.value);
      if (steps === fitSteps(this.song, this.baustein)) fitToAudio(this.song, this.baustein);
      else setLength(this.baustein, steps);
      this._changed(true);
    });
    this.playBtn.addEventListener('click', () => {
      if (this.player.mode === 'baustein' && this.player.bausteinId === this.id) this.player.stop();
      else this.player.playBaustein(this.id, this.startAt);
      this.updatePlayButton();
    });
    r.querySelector('.ed-dup').addEventListener('click', () => {
      const id = newBaustein(this.song, this.baustein);
      this.onChange();
      this.onOpen(id);
    });
    this.delBtn.addEventListener('click', () => this._delete());
    this.replaceSelect = r.querySelector('.ed-replace');
    this.replaceSelect.addEventListener('change', () => this._replace(this.replaceSelect.value));
    r.querySelector('.ed-close').addEventListener('click', () => this.close());

    // Farben
    const colors = r.querySelector('.ed-colors');
    for (const c of COLORS) {
      const sw = document.createElement('button');
      sw.type = 'button';
      sw.className = 'swatch';
      sw.style.background = c;
      sw.title = 'Farbe';
      sw.dataset.color = c;
      sw.addEventListener('click', () => { paintBaustein(this.baustein, c); this._changed(false); });
      colors.appendChild(sw);
    }
    const picker = document.createElement('input');
    picker.type = 'color';
    picker.className = 'swatch-picker';
    picker.title = 'Eigene Farbe';
    picker.addEventListener('input', () => { paintBaustein(this.baustein, picker.value); this._changed(false); });
    colors.appendChild(picker);
    this.picker = picker;

    // Der Griff zum Weiterziehen erscheint an der Drum-Zeile unter der Maus.
    this.overDrum = null;
    const over = (id) => { if (!this._held && id !== this.overDrum) { this.overDrum = id; this._gripsSoon(); } };
    this.drumGrid.addEventListener('pointerover', (e) => {
      const row = e.target.closest('.ed-row');
      over(this._drums()[this.drumCells.findIndex(([cell]) => cell.parentElement === row)]?.id ?? null);
    });
    this.drumGrid.addEventListener('pointerleave', () => over(null));

    // Malen im Raster: Klicken schaltet um, Ziehen malt weiter mit demselben Wert.
    this.paint = null;
    window.addEventListener('pointermove', (e) => {
      if (this.noteResize) { this.shiftHeld = e.shiftKey; this._paintSizeModes(); this._resizeTo(e); }
      else if (this.press) this._pressMove(e);
    });
    window.addEventListener('pointerup', () => {
      this.leveling = false;
      this._endErase();
      this.paint = null;
      this._endHit();
      this._endScale();
      this._endPress(true);
      this._endResize(true);
    });
    window.addEventListener('pointercancel', () => {
      this.leveling = false;
      this._endErase();
      this.paint = null;
      this.hitPress = this.scaleDrag = null;
      this._endPress(false);
      this._endResize(false);
    });
    r.addEventListener('pointerdown', (e) => {
      // In einem neuen Baustein steht der Cursor noch im Namen. Wer ins Raster klickt, will danach mit Entf und Esc die Schläge meinen.
      if (e.target.closest('.ed-grid') && document.activeElement === this.nameInput) this.nameInput.blur();
      if (e.target.closest('.ed-grid')) this._remember();
      this._pressOutside(e);
    }, true);
    window.addEventListener('keydown', (e) => this._keyWhileHeld(e), true);
    window.addEventListener('keyup', (e) => this._keyWhileHeld(e), true);
    // Sonst würde der Kasten nebenbei Text markieren.
    r.addEventListener('mousedown', (e) => { if (this.press?.box !== undefined) e.preventDefault(); });
    // Unter Windows kommt das Menü erst beim Loslassen, auch wenn die Maus dann neben dem Raster steht.
    window.addEventListener('contextmenu', (e) => { if (this._justErased()) e.preventDefault(); }, true);
  }

  // Drum-Zeilen und Klangfarben, die in diesem Baustein sind.
  // Farbe eines Sounds in diesem Baustein: seine eigene, sonst die des Bausteins.
  _soundColor(id) { return (SYNTH_BY_ID[id] || INSTRUMENTS.find((i) => i.id === id))?.color || this.baustein.color; }

  _drums() { return INSTRUMENTS.filter((i) => this.baustein.instruments.includes(i.id)); }
  _synths() { return SYNTHS.filter((i) => this.baustein.instruments.includes(i.id)); }

  // Instrument in den offenen Baustein nehmen. audible: gleich einmal anspielen und bei Bass und Synth hinscrollen.
  add(id, audible = true) {
    const b = this.baustein;
    if (!b) return;
    addInstrument(b, id);
    const synth = !!SYNTH_BY_ID[id];
    if (synth) this.curSound = id;
    this.onInstruments();
    if (audible && !this.player.playing) {
      if (synth) this._previewNote(0, 4);
      else this.sound.play(id, undefined, 1, b.tunes[id], this._startFx());
    }
    if (synth && audible) this.secs.notes.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  // ✕ an einem Instrument. Hat es schon Schläge oder Töne, fragt der Knopf einmal nach.
  _removeButton(inst) {
    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'mini-btn ed-inst-del';
    del.textContent = '✕';
    del.setAttribute('aria-label', `${inst.name} entfernen`);
    del.title = `${inst.name} aus diesem Baustein nehmen (andere Bausteine bleiben, wie sie sind)`;
    let armed = false;
    del.addEventListener('click', () => {
      if (!armed && instrumentUses(this.baustein, inst.id)) {
        armed = true;
        del.textContent = 'weg?';
        del.classList.add('danger');
        setTimeout(() => { armed = false; if (del.isConnected) { del.textContent = '✕'; del.classList.remove('danger'); } }, 3000);
        return;
      }
      removeInstrument(this.song, this.baustein, inst.id);
      this.onInstruments();
    });
    return del;
  }

  // Auswahl hinter „＋ Hinzufügen“: die festen Instrumente und alles aus diesem Song, was noch nicht im Baustein ist, nach Art sortiert.
  // Alles andere liegt in der Sound-Bibliothek, dorthin führt „Mehr …“.
  _renderAdds() {
    const b = this.baustein;
    const box = this.addsBox;
    box.innerHTML = '';
    const group = (name, items) => {
      if (!items.length) return;
      const g = document.createElement('div');
      g.className = 'ed-add-group';
      const label = document.createElement('span');
      label.className = 'muted';
      label.textContent = name;
      const list = document.createElement('div');
      list.className = 'ed-add-items';
      list.append(...items);
      g.append(label, list);
      box.appendChild(g);
    };
    const chip = (text, title, onClick) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn small ghost ed-add';
      btn.textContent = text;
      btn.title = title;
      btn.addEventListener('click', () => { this._showAdds(false); onClick(); });
      return btn;
    };
    const synths = (tab) => SYNTHS.filter((x) => (x.cat || x.type) === tab && !x.custom && !b.instruments.includes(x.id) && (x.core || inSong(this.song, x.id)))
      .map((x) => {
        const btn = chip(x.name, x.tip, () => this.add(x.id));
        btn.classList.add('ed-add-synth');
        btn.style.setProperty('--sc', x.color);
        return btn;
      });
    const more = (cat, what) => chip('Mehr …', `${what} aus der Sound-Bibliothek anhören und aussuchen`, () => this.onBrowse(cat));
    group('Bass', [...synths('bass'), more('bass', 'Weitere Bässe')]);
    group('Synth', [...synths('synth'), more('synth', 'Weitere Synths')]);
    group('Instrument', [...synths('inst'), chip('Gitarre, Geige, Trompete …', 'Gitarren, Streicher, Bläser, Glocken und andere echte Instrumente in der Sound-Bibliothek anhören und aussuchen', () => this.onBrowse('inst'))]);
    group('Drums', [
      ...INSTRUMENTS.filter((x) => !x.sample && !b.instruments.includes(x.id))
        .map((x) => chip(x.name, x.tip + ' Klicken: als Zeile ins Drum-Raster nehmen', () => this.add(x.id))),
      more('kick', 'Weitere Kicks, Snares, Claps und Hi-Hats'),
      chip('Percussion …', 'Congas, Toms, Cowbell, Gong und mehr aus der Sound-Bibliothek anhören und aussuchen', () => this.onBrowse('perc')),
    ]);

    // Eigene Sounds: aus der Bibliothek (oder schon im Song) oder eine neue Datei.
    const own = new Map([...listLibrary(), ...this.song.samples].map((x) => [x.id, x]));
    const free = [...own.values()].filter((x) => !b.instruments.includes(x.id));
    const sounds = [];
    if (free.length) {
      const pick = document.createElement('select');
      pick.className = 'btn small ghost';
      pick.title = 'Einen deiner eigenen Sounds als Zeile in diesen Baustein nehmen';
      pick.add(new Option('Meine Sounds…', ''));
      // Nach Ordnern, wie in der Bibliothek. Gibt es keine, ist es eine einfache Liste.
      for (const { folder, sounds: inside } of byFolder(free)) {
        const options = inside.map((x) => coloredOption({ name: '◆ ' + x.name, color: x.color || '' }, x.id));
        if (!listFolders().length) { pick.append(...options); continue; }
        const box = document.createElement('optgroup');
        box.label = folder.name;
        box.append(...options);
        pick.append(box);
      }
      pick.addEventListener('change', () => { if (!pick.value) return; this._showAdds(false); this.onUseSound(pick.value); });
      sounds.push(pick);
    }
    sounds.push(chip('↑ Datei hochladen', 'Eine Klang-Datei (WAV, MP3, OGG …) in die Sound-Bibliothek legen und gleich als Zeile in diesen Baustein nehmen. Du kannst sie auch hierher ziehen.', () => this.sampleInput.click()));
    sounds.push(chip('● Aufnehmen', 'Mit dem Mikrofon etwas einsprechen oder reinsingen', () => this.onRecord()));
    group('Eigene Sounds', sounds);
    if (this.secs.parts.hidden) {
      group('Mehr', [chip('Bausteine darin', 'Andere Bausteine in diesen hineinlegen', () => { this.showParts = true; this.render(); })]);
    }
  }

  render() {
    const b = this.baustein;
    if (!b) { this.close(); return; }
    if (this.showFor !== this.id) {
      this.showParts = false;
      this.showFor = this.id;
      this.noteSel.clear();
      this.hitSel.clear();
      this._stopPhrase();
      this.tuning = null;
      this.fxFor = null;
      this.fxCurve = undefined;
      this.endProbe();
      if (this.chain) this.chain.lane = null;
      this.childSel.clear();
      this.brush = null;
      this.scaleFor = null;
      this.curDrum = null;
    }
    if (this.probe && this.probe.b !== b) this.probe = null; // nach Rückgängig ist der Baustein ein neuer
    const synths = this._synths();
    if (this.tuning && !b.instruments.includes(this.tuning.id)) this.tuning = null;
    if (this.fxFor && this.fxFor !== WHOLE && !b.instruments.includes(this.fxFor)) this.fxFor = WHOLE;
    if (synths.length && !synths.some((x) => x.id === this.curSound)) this.curSound = synths[0].id;
    this.secs.drums.hidden = !this._drums().length;
    this.secs.notes.hidden = !synths.length;
    this.secs.parts.hidden = !(this.showParts || b.children.length);
    this.partsHide.hidden = b.children.length > 0;
    const empty = Object.values(this.secs).every((sec) => sec.hidden);
    this.emptyHint.hidden = !empty;
    this.root.classList.toggle('empty', empty);
    this._renderAdds();
    this.root.style.setProperty('--c', b.color);
    this.nameInput.value = b.name;
    this.paintLengths();
    this.volInput.value = String(Math.round(b.volume * 100));
    this.volVal.textContent = Math.round(b.volume * 100) + ' %';
    const prev = this.back.length && this.song.bausteine[this.back[this.back.length - 1]];
    this.backBtn.hidden = !prev;
    if (prev) this.backBtn.textContent = `← ${prev.name}`;
    this.picker.value = b.color;
    for (const sw of this.root.querySelectorAll('.swatch')) sw.classList.toggle('on', sw.dataset.color === b.color);
    this._renderHeader();
    const cell = b.steps <= 16 ? '30px' : b.steps <= 32 ? '20px' : b.steps <= 64 ? '13px' : '9px';
    for (const g of [this.drumGrid, this.noteGrid]) {
      g.style.setProperty('--cols', stepColumns(b.steps));
      g.style.setProperty('--cell', cell);
    }
    this.lastStep = -1;
    this._renderLoop();
    if (this.startAt >= b.steps) this.startAt = 0; // der Baustein ist kürzer geworden
    this.drumCells = [];
    this.noteCells = [];
    this.levelCells = [];
    this._renderTune();
    if (!this.secs.drums.hidden) this._renderDrums(); else this.drumGrid.innerHTML = '';
    if (!this.secs.notes.hidden) this._renderNotes(); else this.noteGrid.innerHTML = '';
    if (!this.secs.parts.hidden) this._renderKombi();
    this._paintStart();
    this._alignHits(); // erst jetzt hat das Raster seine neue Breite
    this.updatePlayButton();
    this.onLayout();
  }

  // Auswahl der Längen. Ganz oben steht die, bei der alle Klang-Dateien im Baustein ausklingen. Sie ändert sich mit den Schlägen und dem Tempo.
  paintLengths() {
    const b = this.baustein;
    if (!b) return;
    this._blocksSoon(); // auch die Bilder der Sounds hängen am Tempo und an den Klang-Dateien
    const fit = b.hits ? fitSteps(this.song, b) : null;
    // Die jetzige Länge kann auch dazwischen liegen, z. B. 13 Beats.
    const rest = [...new Set([...LENGTHS, b.steps])].filter((steps) => steps !== fit).sort((x, y) => x - y);
    const options = rest.map((steps) => new Option(lengthFull(steps), String(steps)));
    if (fit) options.unshift(new Option(`So lang wie das Audio: ${lengthText(fit)}`, String(fit)));
    const list = (all) => [...all].map((o) => o.text).join();
    if (list(options) !== list(this.lenSelect.options)) this.lenSelect.replaceChildren(...options);
    this.lenSelect.value = String(b.steps);
  }

  // Wo die Kästchen gerade auf dem Bildschirm liegen: linker Rand des ersten, Abstand von einem zum nächsten
  // und wie viel vor jedem neuen Takt dazukommt. null = kein Raster.
  gridAt() {
    const row = (!this.secs.drums.hidden && this.drumCells[0]) || (!this.secs.notes.hidden && this.noteCells[0]);
    if (!row) return null;
    // Am rechten Rand gemessen, denn links reichen lange Töne bis an das Kästchen davor.
    const right = (s) => row[s].getBoundingClientRect().right;
    const last = Math.min(row.length, STEPS_PER_BAR) - 1;
    const pitch = (right(last) - right(0)) / last;
    const barGap = row.length > STEPS_PER_BAR ? right(STEPS_PER_BAR) - right(last) - pitch : 0;
    return { pitch, barGap, left: right(0) - pitch + COL_GAP };
  }

  // Nach Änderungen von außen (z. B. etwas hineingezogen).
  refresh() {
    if (!this.baustein) return;
    if (this.baustein.children.length && this.secs.parts.hidden) { this.render(); return; }
    this._renderHeader();
    if (!this.secs.parts.hidden && !this.moving) this._renderKombi();
  }

  _renderHeader() {
    const b = this.baustein;
    this.root.style.setProperty('--c', b.color);
    const uses = this.useCount()[this.id] || 0;
    const inKombis = kombiUses(this.song, this.id);
    const kombiText = inKombis ? ` Steckt außerdem in ${inKombis} ${inKombis === 1 ? 'anderem Baustein' : 'anderen Bausteinen'}.` : '';
    let text = uses
      ? `Kommt ${uses}× im Song vor. Jede Änderung hier wirkt an allen ${uses} Stellen.${kombiText}`
      : `Noch nicht im Song. Zieh den Baustein aus der Bibliothek in die Zeitleiste.${kombiText}`;
    if (this.notice) text = this.notice + ' ' + text;
    if (this.flash) text = this.flash + ' ' + text;
    this.info.textContent = text;
    this._renderReplace();
    this.info.classList.toggle('warn', !!this.notice);
    const where = uses + inKombis;
    this.delBtn.textContent = this.confirmDelete ? (where ? `Wirklich? (überall ${where}× weg)` : 'Wirklich löschen?') : 'Löschen';
    this.delBtn.classList.toggle('danger', !!this.confirmDelete);
  }

  // Kopfzeile mit Takt- und Schlagnummern
  _numbers(g) {
    const b = this.baustein;
    const head = document.createElement('div');
    head.className = 'ed-row ed-numbers';
    const legend = document.createElement('span');
    legend.className = 'ed-num-legend';
    legend.textContent = 'Takt.Beat';
    legend.title = '1 Kästchen = 1 Step · 4 Steps = 1 Beat · 4 Beats = 1 Takt (16 Steps)';
    head.appendChild(legend);
    const roomy = b.steps <= 4 * STEPS_PER_BAR;
    for (let s = 0; s < b.steps; s++) {
      const n = document.createElement('span');
      n.className = 'ed-num';
      placeStep(n, s);
      n.dataset.s = s;
      n.title = `${posText(s / STEPS_PER_BEAT)} · Klick: ab hier anhören`;
      if (s % STEPS_PER_BEAT === 0) {
        const bar = Math.floor(s / STEPS_PER_BAR) + 1;
        const beat = (s % STEPS_PER_BAR) / STEPS_PER_BEAT + 1;
        n.textContent = beat === 1 ? String(bar) : roomy ? `${bar}.${beat}` : '·';
        n.classList.add(beat === 1 ? 'bar' : 'beat');
      }
      head.appendChild(n);
    }
    this._onRuler(head, (e) => { const n = e.target.closest('.ed-num'); return n && Number(n.dataset.s); });
    g.appendChild(head);
    this._shade(g);
  }

  // ---------- Startpunkt: ab hier wird angehört ----------
  // Ein Klick auf die Zahlen über dem Raster setzt ihn, wie im Lineal vom Song. Läuft der Baustein, springt er hin.
  // Gespeichert wird er nicht, am Baustein ändert sich nichts.

  // stepAt(e): Step unter der Maus oder null. Ziehen gehört weiterhin dem Kasten zum Auswählen.
  _onRuler(el, stepAt) {
    let down = null; // mousedown, denn pointerdown fängt _pressOutside schon ab
    el.addEventListener('mousedown', (e) => { down = e.button === 0 && !e.shiftKey ? { x: e.clientX, y: e.clientY } : null; });
    el.addEventListener('click', (e) => {
      const at = down;
      down = null;
      if (!at || Math.hypot(e.clientX - at.x, e.clientY - at.y) > 4) return;
      const s = stepAt(e);
      if (s !== null) this._startHere(s, e.ctrlKey || e.altKey || e.metaKey);
    });
  }

  // Rastet auf Beats ein, exact: auf einzelne Steps.
  _startHere(s, exact) {
    this.startAt = exact ? s : s - (s % STEPS_PER_BEAT);
    // Außerhalb der geloopten Takte geklickt: Dann will man dort hören, und der Loop ist vorbei.
    const loop = this.loopSteps();
    if (loop && (this.startAt < loop.from || this.startAt >= loop.to)) this.loop = null;
    this._paintLoop();
    this._paintStart();
    this.updatePlayButton();
    if (this.player.mode !== 'baustein' || this.player.bausteinId !== this.id) return;
    this._keepProbe(() => this.player.jumpBaustein(this.startAt));
  }

  // Grüne Linie durch das Raster und die Reihen der Bausteine. Ganz am Anfang ist keine nötig.
  _paintStart() {
    for (const el of this.root.querySelectorAll('.ed-start')) el.remove();
    const s = this.startAt;
    if (!s) return;
    const line = () => Object.assign(document.createElement('i'), { className: 'ed-start' });
    for (const n of this.root.querySelectorAll(`.ed-num[data-s="${s}"]`)) n.prepend(line());
    if (this.secs.parts.hidden) return;
    const el = line();
    el.style.left = (s / this.baustein.steps) * 100 + '%';
    el.style.height = this.kbRuler.offsetHeight + this.kbLanes.offsetHeight + 'px';
    this.kbRuler.append(el);
  }

  // ---------- Loop: nur einzelne Takte anhören ----------
  // Die Leiste über dem Raster hat ein Feld pro Takt. Gespeichert wird die Auswahl nicht, am Baustein ändert sich nichts.

  // Die geloopten Takte in Steps, null = der ganze Baustein.
  loopSteps(id = this.id) {
    const b = this.baustein;
    if (!b || id !== this.id || !this.loop) return null;
    const from = this.loop.from * STEPS_PER_BAR, to = Math.min(this.loop.to * STEPS_PER_BAR, b.steps);
    return from >= b.steps || (!from && to === b.steps) ? null : { from, to };
  }

  _buildLoop() {
    const r = this.root;
    this.loopRow = r.querySelector('.ed-loop');
    this.loopBars = r.querySelector('.ed-loop-bars');
    this.loopWhat = r.querySelector('.ed-loop-what');
    this.loopOff = r.querySelector('.ed-loop-off');
    this.loopOff.addEventListener('click', () => this._setLoop(null));
    let drag = null; // { bar: hier gedrückt, from, to }
    const barAt = (e) => {
      const far = (el) => { const q = el.getBoundingClientRect(); return Math.hypot(Math.max(q.left - e.clientX, 0, e.clientX - q.right), Math.max(q.top - e.clientY, 0, e.clientY - q.bottom)); };
      const bars = [...this.loopBars.children];
      return bars.indexOf(bars.reduce((best, el) => (far(el) < far(best) ? el : best)));
    };
    const span = (a, b) => ({ from: Math.min(a, b), to: Math.max(a, b) + 1 });
    // Noch ein Klick auf den einzigen geloopten Takt schaltet den Loop aus.
    const pick = (next) => this._setLoop(next.to - next.from === 1 && this.loop?.from === next.from && this.loop.to === next.to ? null : next);
    this.loopBars.addEventListener('pointerdown', (e) => {
      if (e.button || drag) return;
      const at = barAt(e), loop = e.shiftKey && this.loopSteps() && this.loop;
      // Mit Shift bleibt das Ende stehen, das weiter weg ist.
      const bar = !loop ? at : at < loop.from ? loop.to - 1 : loop.from;
      drag = { id: e.pointerId, bar, ...span(bar, at) };
      this._paintLoop(drag);
    });
    window.addEventListener('pointermove', (e) => {
      if (e.pointerId !== drag?.id) return;
      Object.assign(drag, span(drag.bar, barAt(e)));
      this._paintLoop(drag);
    });
    window.addEventListener('pointerup', (e) => {
      if (e.pointerId !== drag?.id) return;
      const { from, to } = drag;
      drag = null;
      if (this.baustein) pick({ from, to });
    });
    window.addEventListener('pointercancel', (e) => { if (e.pointerId === drag?.id) { drag = null; if (this.baustein) this._paintLoop(); } });
    // Mit der Tastatur (Enter) kommt nur ein click ohne Maus.
    this.loopBars.addEventListener('click', (e) => { const i = [...this.loopBars.children].indexOf(e.target); if (!e.detail && i >= 0) pick(span(i, i)); });
  }

  // Läuft der Baustein schon, springt er an den Anfang der neuen Takte. Ausschalten geht ohne Sprung.
  _setLoop(loop) {
    this.loop = loop;
    if (!this.loopSteps()) this.loop = null; // alle Takte ausgewählt
    const steps = this.loopSteps();
    if (steps) this.startAt = 0;
    this._paintLoop();
    this._paintStart();
    this.updatePlayButton();
    if (steps && this.player.mode === 'baustein' && this.player.bausteinId === this.id) this._keepProbe(() => this.player.jumpBaustein(steps.from));
  }

  _renderLoop() {
    const { steps } = this.baustein, bars = Math.ceil(steps / STEPS_PER_BAR);
    if (!this.loopSteps()) this.loop = null; // der Baustein ist kürzer geworden
    this.loopRow.hidden = bars < 2;
    this.loopBars.replaceChildren(...Array.from({ length: bars }, (_, i) => {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'ed-loop-bar';
      el.textContent = String(i + 1);
      el.setAttribute('aria-label', `Takt ${i + 1} loopen`);
      el.style.flexGrow = Math.min(STEPS_PER_BAR, steps - i * STEPS_PER_BAR) / STEPS_PER_BAR;
      return el;
    }));
    this._paintLoop();
  }

  // shown: beim Ziehen die Takte unter der Maus, sonst die geloopten.
  _paintLoop(shown = this.loop) {
    [...this.loopBars.children].forEach((el, i) => {
      const on = !!shown && i >= shown.from && i < shown.to;
      el.classList.toggle('on', on);
      el.setAttribute('aria-pressed', String(on));
    });
    this.loopWhat.textContent = shown ? barsText(shown) : 'ganzer Baustein';
    this.loopOff.hidden = !this.loop;
    for (const el of this.root.querySelectorAll('.ed-shade')) el.remove();
    for (const g of [this.drumGrid, this.noteGrid, this.kbRuler]) if (g?.childElementCount) this._shade(g);
  }

  // Was nicht läuft, ist im Raster abgedunkelt. Bedienen lässt es sich weiter.
  _shade(el) {
    const loop = this.loopSteps();
    if (!loop) return;
    const { steps } = this.baustein;
    for (const [from, to] of [[0, loop.from], [loop.to, steps]]) {
      if (from === to) continue;
      const shade = Object.assign(document.createElement('i'), { className: 'ed-shade' });
      shade.style.setProperty('--from', from / steps);
      shade.style.setProperty('--to', to / steps);
      if (el === this.kbRuler) shade.style.height = this.kbRuler.offsetHeight + this.kbLanes.offsetHeight + 'px';
      el.append(shade);
    }
  }

  _renderDrums() {
    const b = this.baustein;
    const g = this.drumGrid;
    g.innerHTML = '';
    this.drumCells = [];
    this.scaleCells = [];
    this._numbers(g);
    const drums = this._drums();
    if (!drums.some((i) => i.id === this.scaleFor)) this.scaleFor = null;
    if (!drums.some((i) => i.id === this.curDrum)) this.curDrum = (drums.find((i) => instrumentUses(b, i.id)) || drums[0])?.id;
    this.root.querySelector('.ed-good-drums').hidden = !this.scaleFor;
    for (const inst of drums) {
      const row = document.createElement('div');
      row.className = 'ed-row';
      row.classList.toggle('tuning', this._dockSound() === inst.id);
      if (inst.color) row.style.setProperty('--c', inst.color); // selbst gewählte Farbe eines eigenen Sounds
      const label = document.createElement('button');
      label.type = 'button';
      label.className = 'ed-label';
      label.textContent = inst.name;
      label.title = `${inst.name} · Klicken zum Anhören`;
      label.addEventListener('click', () => { this._useDrum(inst.id); this.sound.play(inst.id, undefined, 1, b.tunes[inst.id], this._startFx()); });
      const wrap = document.createElement('div');
      wrap.className = 'ed-label-wrap';
      wrap.append(label, this._scaleButton(inst), this._tuneButton(inst), this._removeButton(inst));
      if (inst.sample) this._sampleLabel(inst, label, wrap);
      row.appendChild(wrap);
      const rowCells = [];
      for (let s = 0; s < b.steps; s++) {
        const cell = document.createElement('button');
        cell.type = 'button';
        cell.className = 'cell';
        if (Math.floor(s / STEPS_PER_BEAT) % 2) cell.classList.add('alt');
        placeStep(cell, s);
        this._paintHit(cell, inst.id, s);
        const erase = () => this._set(inst, s, 0, false);
        cell.addEventListener('contextmenu', (e) => this._eraseMenu(e, erase));
        cell.addEventListener('pointerdown', (e) => {
          e.preventDefault();
          cell.releasePointerCapture?.(e.pointerId);
          if (e.button === 2) {
            this._startErase();
            this.paint = 0;
            erase();
          }
          if (e.button) return;
          if (e.shiftKey) this._pressBox(e, { hit: b.pattern[inst.id][s] ? { inst, s } : null });
          else if (b.pattern[inst.id][s]) this._pressSound(e, this.drumCells.indexOf(rowCells), s, { hit: { inst, s } });
          else if (this._pressHit(inst, s, false)) this.paint = 1;
        });
        cell.addEventListener('pointerenter', () => {
          if (this.paint !== null) this._set(inst, s, this.paint, false);
        });
        row.appendChild(cell);
        rowCells.push(cell);
      }
      this.drumCells.push(rowCells);
      g.appendChild(row);
      if (inst.id === this.scaleFor) this._renderScale(g, inst);
    }
    this._renderHitLevels(g);
    this._paintNewHit();
    this._blocksSoon();
  }

  // ---------- Tonleiter für Drums und eigene Klang-Dateien ----------
  // „Töne“ an einer Drum-Zeile klappt darunter eine Zeile pro Höhe auf, wie bei Bass und Synth. Jeder Schlag steht auf seiner Höhe.
  // Gespeichert ist sie bei den Klang-Reglern des Schlags (höher/tiefer), „Edit“ zeigt also denselben Wert. Pro Step gibt es einen Schlag.
  // Klick auf ein freies Feld setzt einen Schlag oder holt den vom selben Step dorthin, Ziehen malt eine Melodie.
  // Einen Schlag anfassen und ziehen verschiebt ihn, mit Strg oder Alt eine Kopie davon. Ein Klick wählt ihn aus, Rechtsklick löscht.

  _scaleButton(inst) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'mini-btn ed-scale-btn';
    btn.textContent = 'Töne';
    btn.dataset.sound = inst.id;
    btn.title = `Tonleiter: ${inst.name} auf verschiedenen Höhen spielen, wie einen Bass`;
    btn.setAttribute('aria-expanded', String(this.scaleFor === inst.id));
    btn.setAttribute('aria-label', `Tonleiter von ${inst.name}`);
    btn.addEventListener('click', () => {
      this.scaleFor = this.scaleFor === inst.id ? null : inst.id;
      this.curDrum = inst.id;
      this._renderDrums();
      this.onLayout();
    });
    return btn;
  }

  // Höhen, auf denen Schläge der aufgeklappten Drum liegen.
  _usedPitches() {
    const id = this.scaleFor, row = this.baustein.pattern[id] || [];
    return new Set(row.flatMap((on, s) => (on ? [Math.round(hitPitch(this.baustein, id, s))] : [])));
  }

  _renderScale(g, inst) {
    const b = this.baustein, used = this._usedPitches();
    this.scalePitches = this._pitchRows(inst.id, used);
    g.appendChild(this._reachRow(inst.id, true));
    this.scaleCells = this.scalePitches.map((p, i) => {
      const row = document.createElement('div');
      row.className = 'ed-row ed-scale';
      row.classList.toggle('gap', this._afterGap(this.scalePitches, i));
      if (p % 12 === 0) row.classList.add('root');
      if (inst.color) row.style.setProperty('--c', inst.color);
      const label = document.createElement('button');
      label.type = 'button';
      label.className = 'ed-label';
      label.textContent = rowText(p);
      label.title = 'Klicken zum Anhören. Je weiter oben, desto höher.';
      label.addEventListener('click', () => this.sound.play(inst.id, undefined, 1, combineTunes(b.tunes[inst.id], farTune(cleanTune({ pitch: p }))), this._startFx()));
      row.appendChild(label);
      const cells = Array.from({ length: b.steps }, (_, s) => {
        const cell = document.createElement('button');
        cell.type = 'button';
        cell.className = 'cell';
        if (Math.floor(s / STEPS_PER_BEAT) % 2) cell.classList.add('alt');
        placeStep(cell, s);
        const here = () => b.pattern[inst.id][s] && Math.round(hitPitch(b, inst.id, s)) === p;
        const erase = () => { if (here()) this._set(inst, s, 0, false); };
        cell.addEventListener('contextmenu', (e) => this._eraseMenu(e, erase));
        cell.addEventListener('pointerdown', (e) => {
          e.preventDefault();
          cell.releasePointerCapture?.(e.pointerId);
          if (e.button === 2) {
            this._startErase();
            erase();
          }
          if (e.button) return;
          this._stopPhrase();
          if (here()) { this.scaleDrag = { inst, s, p, add: e.shiftKey, moved: false, draw: false, start: this._scaleStart(inst.id, s, p) }; return; }
          this.clearMarks();
          this.scaleDrag = { inst, s, p, moved: true, draw: true };
          this._putOnScale(inst, s, p);
        });
        cell.addEventListener('pointerenter', (e) => {
          if (this.erasing && this.paint === null) erase();
          if (this.scaleDrag) this._scaleTo(s, p, e.ctrlKey || e.metaKey || e.altKey);
        });
        row.appendChild(cell);
        return cell;
      });
      g.appendChild(row);
      return cells;
    });
    g.appendChild(this._reachRow(inst.id, false));
    for (let s = 0; s < b.steps; s++) this._paintScale(inst.id, s);
  }

  // ---------- Mehr Höhen aufklappen, in beiden Rastern ----------

  // Welche Höhen bekommen eine Zeile? Die aufgeklappten und dazu jede, auf der etwas liegt. So ist nie ein Ton versteckt.
  _pitchRows(id, used) {
    const [lo, hi] = this.reach[id] || [-OCTAVE, OCTAVE], rows = new Set(used);
    for (let p = lo; p <= hi; p++) if (!this.onlyGood || isGoodPitch(p)) rows.add(p);
    return [...rows].sort((x, y) => y - x);
  }

  // Fehlen über dieser Zeile Höhen, weil sie zugeklappt sind? Bei „Nur passende Töne“ fehlt nie mehr als eine am Stück.
  _afterGap(pitches, i) { return i > 0 && pitches[i - 1] - pitches[i] > 2; }

  // Schmale Zeile über (up) und unter den Höhen, mit den Knöpfen zum Auf- und Zuklappen.
  _reachRow(id, up) {
    const [lo, hi] = this.reach[id] || [-OCTAVE, OCTAVE];
    const row = document.createElement('div');
    row.className = 'ed-row ed-reach';
    const box = document.createElement('div');
    box.className = 'ed-reach-btns';
    const button = (text, title, to) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'mini-btn';
      btn.textContent = text;
      btn.title = title;
      btn.addEventListener('click', () => {
        this.reach[id] = to;
        const grid = (SYNTH_BY_ID[id] ? this.noteGrid : this.drumGrid).parentElement, left = grid.scrollLeft;
        if (SYNTH_BY_ID[id]) this._renderNotes(); else this._renderDrums();
        grid.scrollLeft = left;
        this.onLayout();
      });
      box.appendChild(btn);
    };
    if (up ? hi < PITCH_MAX : lo > PITCH_MIN) {
      const next = up ? hi + OCTAVE : lo - OCTAVE;
      button(`${up ? 'Höher bis' : 'Tiefer bis'} ${pitchText(next)}`, `Zwölf weitere Töne ${up ? 'nach oben' : 'nach unten'} aufklappen`, up ? [lo, next] : [next, hi]);
    }
    if (up ? hi > OCTAVE : lo < -OCTAVE) button('Einklappen', 'Zurück auf die normale Tonleiter. Zeilen, auf denen etwas liegt, bleiben zu sehen.', up ? [lo, OCTAVE] : [-OCTAVE, hi]);
    row.appendChild(box);
    return row;
  }

  // Einen Schlag auf diese Höhe setzen. Gibt es dort noch keinen, entsteht er.
  _putOnScale(inst, s, p) {
    const b = this.baustein, { id } = inst;
    if (!b.pattern[id][s]) this._set(inst, s, 1, false);
    if (Math.round(hitPitch(b, id, s)) !== p) setHitTune(b, id, s, cleanTune({ ...b.hitTunes[id]?.[s], pitch: p }));
    this._scaleChanged(id, [s]);
    if (!this.player.playing) this._previewHit(id, s);
  }

  // Stand beim Anfassen. Jede Bewegung rechnet von hier aus, so kann man unterwegs zwischen Verschieben und Kopieren wechseln.
  _scaleStart(id, s, p) {
    const b = this.baustein, t = this.tuning;
    return {
      s, p, pattern: [...b.pattern[id]], own: structuredClone(Object.fromEntries(HIT_KEYS.map((key) => [key, b[key][id]]))),
      marked: this.hitSel.has(hitKey(id, s)), tuned: t?.id === id && t.step === s,
    };
  }

  // copy: Der angefasste Schlag bleibt stehen, unter der Maus liegt eine Kopie mit allem, was zu ihm gehört.
  _scaleTo(s, p, copy = false) {
    const d = this.scaleDrag, b = this.baustein, { id } = d.inst;
    if (d.draw) {
      if (s === d.s && p === d.p) return;
      Object.assign(d, { s, p });
      this._putOnScale(d.inst, s, p);
      return;
    }
    d.over = { s, p };
    const { start } = d, own = Object.fromEntries(HIT_KEYS.map((key) => [key, start.own[key]?.[start.s]]));
    // Verschieben: Auf einem Step, der schon belegt ist, bleibt der andere Schlag stehen. Eine Kopie ersetzt ihn.
    const free = copy || s === start.s || !start.pattern[s], to = free ? s : d.copy ? start.s : d.s;
    // Pro Step gibt es einen Schlag. Über seinem eigenen Step ist deshalb kein Platz für eine Kopie.
    const at = copy && to === start.s ? start.p : p;
    if (to === d.s && at === d.p && copy === !!d.copy) return;
    const from = d.s, higher = at !== d.p;
    b.pattern[id] = [...start.pattern];
    for (const key of HIT_KEYS) if (start.own[key]) b[key][id] = structuredClone(start.own[key]); else delete b[key][id];
    if (to !== start.s) {
      if (!copy) this._putHit(b, id, start.s, 0, {});
      this._putHit(b, id, to, start.pattern[start.s], own);
    }
    if (at !== start.p) setHitTune(b, id, to, cleanTune({ ...b.hitTunes[id]?.[to], pitch: at }));
    if (copy || d.copy || start.marked) this.hitSel = new Set([...(copy ? [] : this.hitSel)].filter((k) => k !== hitKey(id, from)).concat(hitKey(id, to)));
    if (start.tuned) this._followStart(id, from, to);
    Object.assign(d, { s: to, p: at, copy, moved: true });
    this._showPull(copy ? 'copying' : 'moving');
    this._scaleChanged(id, [start.s, from, to]);
    this._paintHits();
    if (higher && !this.player.playing) this._previewHit(id, to);
  }

  _scaleChanged(id, steps) {
    normalize(this.baustein);
    resolveAll(this.song);
    this._useDrum(id);
    const cells = this.drumCells[this._drums().findIndex((i) => i.id === id)];
    for (const s of new Set(steps)) this._paintHit(cells[s], id, s);
    this._paintTuneHits();
    this.dock.querySelector('.tune-panel')?.refresh?.();
    this._paintFx();
    this._blocksSoon();
    this.onChange();
  }

  // Losgelassen. Ohne Ziehen war es ein Klick, der den Schlag wie überall sonst auswählt.
  _endScale() {
    const d = this.scaleDrag;
    this.scaleDrag = null;
    if (d) this._showPull();
    if (!d || !this.baustein?.pattern[d.inst.id]?.[d.s]) return;
    if (!d.moved) this._markHit(d.inst, d.s, d.add);
    else if (d.draw) this._follow(() => { this.hitSel = new Set([hitKey(d.inst.id, d.s)]); });
    else {
      this._keepHit(d.inst.id, d.s);
      if (this.markedHits.length) this._marksTaken();
      this._showMarked(false);
    }
    this._blocksSoon();
  }

  // Ein Schlag wandert auf einen anderen Step derselben Drum, mit allem, was zu ihm gehört.
  _moveHit(id, from, to) {
    const b = this.baustein, on = b.pattern[id][from], own = Object.fromEntries(HIT_KEYS.map((key) => [key, b[key][id]?.[from]]));
    this._putHit(b, id, from, 0, {});
    this._putHit(b, id, to, on, own);
    if (this.hitSel.delete(hitKey(id, from))) this.hitSel.add(hitKey(id, to));
    this._followStart(id, from, to);
  }

  _paintScale(id, s) {
    if (id !== this.scaleFor || !this.scaleCells.length) return;
    const b = this.baustein, on = !!b.pattern[id][s], p = Math.round(hitPitch(b, id, s));
    this.scaleCells.forEach((cells, i) => {
      const cell = cells[s], here = on && this.scalePitches[i] === p;
      cell.classList.toggle('on', here);
      cell.classList.toggle('chosen', here && this.hitSel.has(hitKey(id, s)));
      cell.style.setProperty('--level', String(Math.min(1, hitLevel(b, id, s))));
    });
  }

  // ---------- Volume pro Schlag ----------

  // Die Balken unter dem Drum-Raster gehören zu dieser Drum.
  _useDrum(id) {
    if (id === this.curDrum) return;
    this.curDrum = id;
    this._paintHitLevels();
    this._paintNewHit();
  }

  _renderHitLevels(g) {
    const b = this.baustein;
    ({ cells: this.hitLevelCells, showResets: this.showHitResets } = this._levelRow(g, {
      className: 'ed-hit-levels',
      title: 'Lautstärke pro Schlag für die Drum, die du zuletzt angeklickt hast. Balken hoch- oder runterziehen: lauter oder leiser. Seitlich weiterziehen: mehrere. Die Linie ist 100 %. ↺ darunter oder Doppelklick: zurück auf 100 %.',
      at: (s) => (b.pattern[this.curDrum]?.[s] ? [s] : []),
      all: () => Array.from({ length: b.steps }, (_, s) => s).filter((s) => b.pattern[this.curDrum]?.[s]),
      level: (s) => hitLevel(b, this.curDrum, s),
      set: (steps, v) => this._setHitLevel(this.curDrum, steps, v),
      play: (steps) => { for (const s of steps) this._previewHit(this.curDrum, s); },
    }));
    this._paintHitLevels();
  }

  _setHitLevel(id, steps, v) {
    const b = this.baustein;
    if (steps.every((s) => hitLevel(b, id, s) === v)) return;
    for (const s of steps) (b.hitVolumes[id] ||= {})[s] = v;
    normalize(b);
    resolveAll(this.song);
    const cells = this.drumCells[this._drums().findIndex((i) => i.id === id)];
    for (const s of steps) this._paintHit(cells[s], id, s);
    this.onChange();
  }

  _paintHitLevels() {
    const inst = INSTRUMENTS.find((i) => i.id === this.curDrum), row = this.hitLevelCells[0]?.parentElement;
    if (!inst || !row) return;
    row.style.setProperty('--sc', this._soundColor(inst.id));
    row.querySelector('.ed-label').textContent = `Volume: ${inst.name}`;
    for (let s = 0; s < this.hitLevelCells.length; s++) this._paintHitLevel(inst.id, s);
  }

  _paintHitLevel(id, s) {
    const cell = id === this.curDrum && this.hitLevelCells[s];
    if (!cell) return;
    const on = !!this.baustein.pattern[id][s], v = hitLevel(this.baustein, id, s);
    cell.classList.toggle('on', on);
    cell.style.setProperty('--h', (v / MAX_LEVEL) * 100 + '%');
    cell.title = on ? `Lautstärke dieses Schlags: ${percent(v)}` : '';
    this.showHitResets();
  }

  // Kästchen eines Schlags. Ein Punkt in der Ecke: dieser Schlag hat eigene Klang-Regler. Bunter Streifen unten: eigene Effekte.
  _paintHit(cell, id, s) {
    const b = this.baustein;
    const own = b.hitTunes[id]?.[s], level = hitLevel(b, id, s);
    this._paintScale(id, s);
    this._paintHitLevel(id, s);
    cell.style.setProperty('--level', String(Math.min(1, level)));
    this.hitBlocks.get(hitKey(id, s))?.style.setProperty('--level', String(Math.min(1, level)));
    cell.classList.toggle('on', !!b.pattern[id][s]);
    cell.classList.toggle('tuned', !!own);
    this._showHitMark(cell, id, s);
    cell.classList.toggle('picked', !!b.pattern[id][s] && this.tuning?.id === id && this.tuning.step === s);
    const fx = b.hitFx[id]?.[s];
    this._paintFxMark(cell, fx);
    cell.title = own || fx || level !== 1 ? `Nur dieser Schlag: ${[level !== 1 && `Volume ${percent(level)}`, own && tuneText(own), fx && fxText(fx)].filter(Boolean).join(' · ')}` : '';
  }

  // Bei Klang-Dateien klappt dann auch ihr Bild auf (siehe _openHitBlock).
  _showHitMark(cell, id, s) {
    const on = !!this.baustein.pattern[id][s] && this.hitSel.has(hitKey(id, s));
    cell.classList.toggle('marked', on);
    if (id === this.scaleFor) this._paintScale(id, s);
    this._gripsSoon();
  }

  _paintFxMark(cell, fx) {
    cell.classList.toggle('fx', !!fx);
    if (fx) cell.style.setProperty('--fx', fxStripes(fx)); else cell.style.removeProperty('--fx');
  }

  // ---------- Sound verändern (höher/tiefer, kürzer/länger, weicher/härter) ----------
  // „Edit“ am Instrument öffnet ein Feld mit Reglern am unteren Bildschirmrand. Die Raster bleiben dabei, wie sie sind,
  // die Zeile des Sounds ist hervorgehoben. Die Regler gelten für die ganze Spur in diesem Baustein,
  // oder für einen einzelnen Schlag, wenn man ihn in der Leiste im Feld (oder per Klick im Raster) auswählt.

  _tuneButton(inst) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'mini-btn ed-tune';
    btn.textContent = 'Edit';
    btn.dataset.sound = inst.id;
    const open = this.tuning?.id === inst.id;
    btn.setAttribute('aria-expanded', String(open));
    btn.setAttribute('aria-label', `${inst.name} verändern`);
    this._paintTuneButton(btn);
    btn.addEventListener('click', () => { if (this.tuning?.id === inst.id) this.closeTune(); else this._openTune(inst.id, null); });
    return btn;
  }

  _paintTuneButton(btn) {
    const t = this.baustein.tunes[btn.dataset.sound];
    btn.classList.toggle('changed', isTuned(t));
    btn.title = 'Sound verändern: höher/tiefer, kürzer/länger, weicher/härter' + (t ? `\nJetzt: ${tuneText(t)}` : '');
  }

  _openTune(id, step, p) {
    const wasOpen = !!this.tuning;
    this.tuning = { id, step, p };
    this.fxFor = null;
    if (SYNTH_BY_ID[id]) this.curSound = id; else this.curDrum = id;
    this._renderTuned();
    this._keepGridVisible(wasOpen);
  }

  // Verdeckt das Feld unten die Zeile, um die es geht, rückt die Seite so weit hoch, dass man sie sieht.
  // Beim ersten Öffnen kommt möglichst das ganze Raster mit ins Bild.
  _keepGridVisible(rowOnly) {
    if (this.fxFor === WHOLE) { // dann geht es um alles: von allen Rastern so viel wie möglich zeigen
      const shown = [this.secs.drums, this.secs.notes, this.secs.parts].filter((x) => !x.hidden).map((x) => x.getBoundingClientRect());
      const by = shown.length && Math.min(shown.at(-1).bottom - window.innerHeight + this.dock.offsetHeight + 12, shown[0].top - 8);
      if (by > 0) window.scrollBy({ top: by, behavior: 'smooth' });
      return;
    }
    const synth = !!SYNTH_BY_ID[this._dockSound()];
    const sec = synth ? this.secs.notes : this.secs.drums;
    const row = sec.querySelector('.cell.picked')?.parentElement || sec.querySelector(synth ? '.ed-sec-head' : '.ed-row.tuning');
    const free = window.innerHeight - this.dock.offsetHeight - 12;
    const { top, bottom } = sec.getBoundingClientRect();
    const by = Math.max(row.getBoundingClientRect().bottom - free, rowOnly ? 0 : Math.min(bottom - free, top - 8));
    if (by > 0) window.scrollBy({ top: by, behavior: 'smooth' });
  }

  // Gibt zurück, ob etwas offen war (für Esc).
  closeTune() {
    if (!this.tuning && !this.fxFor) return false;
    this.tuning = null;
    this.fxFor = null;
    this.endProbe();
    this._renderTuned();
    return true;
  }

  // Feld und beide Raster neu zeichnen: die Hervorhebung kann von einem ins andere wandern.
  _renderTuned() {
    this._renderTune();
    if (!this.secs.drums.hidden) this._renderDrums();
    if (!this.secs.notes.hidden) this._renderNotes();
  }

  // Der Sound, um den es im Feld unten gerade geht (null = keiner oder der ganze Baustein).
  _dockSound() { return this.tuning?.id ?? (this.fxFor === WHOLE ? null : this.fxFor); }

  // ---------- Effekte ----------
  // Über den ganzen Baustein (b.fx und als Kurve b.fxCurves) oder an einzelnen Schlägen und Tönen (b.hitFx und fx am Ton).

  _openFx(scope) {
    if (scope !== WHOLE) this.endProbe();
    this.fxFor = scope;
    this.tuning = null;
    if (SYNTH_BY_ID[scope]) this.curSound = scope;
    this._renderTuned();
    this._keepGridVisible(false);
  }

  // Die Töne, für die eine Leiste mit einem Balken pro Step an dieser Stelle gilt: die, die hier zuletzt angefangen haben und noch klingen.
  // Fangen mehrere zusammen an (ein Akkord), gehören sie alle dazu, der längste zuerst.
  _group(id, s, notes = this.baustein.notes) {
    const here = notes.filter((n) => n.sound === id && s >= n.s && s < n.s + n.len);
    const start = Math.max(...here.map((n) => n.s));
    return here.filter((n) => n.s === start).sort((x, y) => y.len - x.len);
  }

  // Schlag oder Ton eines Sounds an diesem Step, auch mitten in einem langen Ton.
  _fxHitAt(id, s) {
    const b = this.baustein;
    if (SYNTH_BY_ID[id]) return this._group(id, s)[0] || null;
    return b.pattern[id]?.[s] ? { s, len: 1, fx: b.hitFx[id]?.[s] } : null;
  }

  // Sorte eines Sounds, z. B. 'kick' oder 'bass'. Eigene Klang-Dateien haben keine.
  _kindOf(id) {
    const src = sourceOf(id);
    return src.kit ? KITS[src.kit].cat : SYNTH_BY_ID[src.id]?.type ?? DRUM_BY_ID[src.id]?.cat;
  }

  // ---------- Kette über dem ganzen Baustein ----------
  // Dieselben Karten wie im Sound-Labor (chain-view.js). Gespeichert in b.chain, gerechnet im Hintergrund (prints.js).

  get chainOpen() { return this.fxFor === WHOLE && !!this.baustein; }

  _chainEl() {
    if (this.chainRoot) return this.chainRoot;
    const root = this.chainRoot = el('div'), tools = el('div', 'kit-starts');
    const lane = el('div', 'lab-lane'), cards = el('div', 'lab-chain'), shelf = el('div', 'lab-shelf'), mixes = el('div', 'kit-starts fx-mixes');
    this.chainShelf = el('div', 'fx-shelf');
    const start = (name, title, chain) => tools.append(button('btn small', name, title, () => this._setChain(chain())));
    tools.append(el('span', 'muted', 'Fertige Mischungen'));
    for (const p of LAB_PRESETS) start(p.name, `${p.chain().map((l) => LAB_BY_ID[l.id].name).join(', ')}`, p.chain);
    start('Zufall', 'Eine zufällige Mischung. Einfach öfter klicken, bis etwas Gutes kommt.', randomChain);
    this.chainBusy = el('span', 'muted fx-busy');
    this.chainBusy.setAttribute('role', 'status');
    tools.append(this.chainBusy);
    root.append(cards, lane);
    this.chainShelf.append(mixes, tools, shelf);
    this.chain = new ChainView({ box: cards, lane, host: {
      chain: () => this.baustein.chain || [],
      set: (chain) => this._setChain(chain),
      tweak: (i, change) => { setChain(this.baustein, this.baustein.chain.map((l, k) => (k === i ? { ...l, ...change } : l))); this.chain.mark(); this.onChain(); },
      commit: () => { this._chainChanged(); this._hearChain(); },
      try: (id) => this._try({ id, name: LAB_BY_ID[id].name, color: LAB_BY_ID[id].color, chain: () => [...(this.baustein.chain || []), newLink(id)] }),
      tryMix: (mix) => this._try({ id: mix.id, name: mix.name, color: mix.color, whole: true, chain: () => structuredClone(mix.chain) }),
      wave: (i) => this._chainWave(i),
      trial: () => this.probe && { ...this.probe.what, take: () => this._setChain(this.probe.what.chain()), quit: () => this._try(this.probe.what) },
      onLane: () => { if (this.fxCurve !== null) { this.fxCurve = null; this._renderTune(); } },
    } });
    this.chain.buildShelf(shelf);
    this.chain.buildMixes(mixes);
    return root;
  }

  // Die Kette in das gerade neu gebaute Feld setzen. Der große Verlauf steht dort in denselben Spalten wie das Raster.
  _showChain() {
    const b = this.baustein;
    const row = el('div', 'lab-lane-row');
    this.fx.scroller.prepend(row);
    this.chain.grid = { row, get: () => ({ steps: b.steps, vars: this.fx.vars }) };
    this.chain.render();
    this._drawChain();
    this.onChain().then(() => this._drawShelf());
  }

  _setChain(chain) {
    this.probe = null;
    delete this.baustein.trial;
    setChain(this.baustein, chain);
    this._chainChanged();
    this.chain.render();
    this._drawChain();
    this._hearChain();
  }

  _chainChanged() {
    this._fxChanged();
    this.onChain().then(() => this._drawShelf());
  }

  // Nach einer Änderung einmal vorspielen, sobald sie ausgerechnet ist. Läuft schon etwas, kommt der neue Klang von selbst dazu.
  // Nur ein Vorspielen kann vorbei sein, bevor er fertig ist. Dann geht es noch einmal los.
  async _hearChain() {
    const b = this.baustein, { id } = this;
    if (this.player.playing && !this.player.once) return;
    await this.onChain();
    if (this.baustein === b && this.chainOpen && !this.probe && !this.player.playing) this.player.playBaustein(id, this.startAt, true);
    this.updatePlayButton();
  }

  // Probehören: Der Effekt liegt nur so lange dahinter, bis man ihn dazunimmt, einen anderen probiert oder anhält.
  // what: { id, name, color, whole, chain() }, ein Effekt hinter der Kette oder eine ganze Mischung an ihrer Stelle.
  async _try(what) {
    const { id } = what;
    const b = this.baustein;
    if (this.player.mode === 'baustein' && this.player.endTime !== Infinity) this.player.stop(); // das Vorspielen klingt gerade aus, daran lässt sich nichts mehr anhängen
    const playing = this.player.mode === 'baustein' && this.player.bausteinId === this.id;
    if (this.probe?.id === id) { const { started } = this.probe; this.endProbe(); if (started) this.player.stop(); return; }
    const probe = this.probe = { id, what, b, started: this.probe ? this.probe.started : !playing };
    b.trial = what.chain();
    resolveAll(this.song);
    if (playing) this.player.once = false; // läuft jetzt so lange, bis man anhält
    this.chain.render();
    this._drawChain();
    await this.onChain();
    if (this.probe !== probe) return;
    this._drawChain();
    if (this.player.mode === 'baustein' && this.player.bausteinId === this.id) return;
    this._keepProbe(() => this.player.playBaustein(this.id, this.startAt));
    this.updatePlayButton();
  }

  // Neu anfangen hält erst an, was vorher lief. Das soll die Probe nicht beenden.
  _keepProbe(play) {
    if (this.probe) this.probe.starting = true;
    play();
    if (this.probe) this.probe.starting = false;
  }

  endProbe() {
    if (!this.probe) return;
    delete this.probe.b.trial;
    this.probe = null;
    resolveAll(this.song);
    this.onChain();
    if (!this.chainOpen || !this.fx) return;
    this.chain.render();
    this._drawChain();
  }

  // Alles angehalten, egal von wem.
  playStopped() {
    this.setPlayStep(-1);
    if (this.probe && !this.probe.starting) this.endProbe();
  }

  // Ein Baustein mit Effekt-Kette ist fertig ausgerechnet (b), oder das Rechnen hat angefangen oder aufgehört. Siehe prints.js.
  printReady(b) {
    if (!this.id || (b && b !== this.baustein)) return;
    if (b && !this.fxView.hidden) this._paintFxView();
    if (!this.chainOpen || !this.chain) return;
    clearTimeout(this.busyTimer);
    if (this.prints.busy) this.busyTimer = setTimeout(() => { this.chainBusy.textContent = 'Wird ausgerechnet …'; }, 400); else this.chainBusy.textContent = '';
    if (b) this._drawChain();
  }

  // Welle nach so vielen Gliedern. Ausgeschaltete ändern nichts.
  _chainWave(i) {
    const b = this.baustein, chain = b.chain || [], waves = b.printed?.get(1)?.waves;
    const data = waves?.[activeLinks(chain.slice(0, i)).length];
    return data && { data, length: data.length };
  }

  _drawChain() { if (this.chainRoot?.isConnected) { this.chain.drawCards(); this.chain.drawLane(); } }

  _drawShelf() {
    if (!this.chainOpen || this.probe) return;
    const { shelf } = this.chain;
    this.prints.peeks(this.id, shelf.map(({ e }) => e.id), ({ id, before, after }) => this.chain.drawPeek(shelf.find(({ e }) => e.id === id), before, after));
  }

  // Regler von früher (b.fx) als Kette: dieselben Effekte in der Reihenfolge, in der sie bisher gewirkt haben. Volume bleibt, wo es ist.
  _moveToChain() {
    const b = this.baustein, { [VOLUME.key]: volume } = b.fxCurves || {};
    const chain = [...chainFromFx(b.fx, b.fxCurves, b.steps), ...(b.chain || [])];
    delete b.fx;
    if (volume) b.fxCurves = { [VOLUME.key]: volume }; else delete b.fxCurves;
    this.fxCurve = null;
    this._setChain(chain);
    this._renderTune();
  }

  // Zeile für die Ansicht oben im Baustein: der Klang nach diesem Effekt und sein Verlauf.
  _chainRow(link, i) {
    const e = LAB_BY_ID[link.id], row = button('ed-fxview-row', '', `${e.name} über dem ganzen Baustein. Klicken zum Ändern`, () => {
      const key = e.cuts ? link.part && 'part' : link.curve ? 'a' : link.curveB && 'b';
      this.fxCurve = null;
      this._chainEl();
      this.chain.lane = key ? { i, key } : null;
      this._openFx(WHOLE);
    });
    row.dataset.link = link.id;
    row.style.setProperty('--fc', e.color);
    row.classList.toggle('off', !!link.off);
    const label = el('span', 'ed-fxview-label'), lane = el('span', 'ed-fxview-lane'), wave = this._chainWave(i + 1);
    label.append(`${i + 1}. ${e.name}`, el('span', 'muted', link.off ? 'aus' : link.part ? 'Stück' : link.curve || link.curveB ? 'Kurve' : knobValue(link, 'a')));
    if (wave) {
      const canvas = el('canvas');
      drawWave(canvas, wave.data, e.color, { w: 600, h: 30, length: wave.length, peak: 1 });
      canvas.style.width = '100%';
      lane.append(canvas);
    }
    for (const points of [link.curve, link.curveB]) if (points) lane.append(miniCurve({}, points));
    if (link.part) {
      const part = el('span', 'lab-part');
      part.style.cssText = `--kc: #ffffff; left: ${(link.part[0] / SPOTS) * 100}%; right: ${100 - (link.part[1] / SPOTS) * 100}%`;
      lane.append(part);
    }
    row.append(label, lane);
    return row;
  }

  _hasFx(scope) {
    const b = this.baustein;
    return scope === WHOLE ? !!(b.fx || b.fxCurves || b.chain) : !!b.hitFx[scope] || b.notes.some((n) => n.sound === scope && n.fx);
  }

  // Effekte zum Anspielen: Kurven laufen im Tempo des Songs mit. Die Lautstärke bleibt dabei voll, sonst wäre ein Schlag
  // an einer leisen Stelle stumm. Nur wer gerade an der Volume-Kurve zeichnet, will genau das hören.
  _live(fx) { return paceFx(this.fxFor === WHOLE && this.fxCurve === VOLUME.key ? fx : fullVolume(fx), (this.song.tempo * STEPS_PER_BEAT) / 60); }

  // Effekte für etwas ohne feste Stelle im Baustein: so, wie es am Anfang klingt.
  _startFx() { return this._live(fullVolume(blockFx(this.baustein, 0))); }

  _renderFx() {
    const b = this.baustein;
    const scope = this.fxFor;
    // Ohne Raster darüber (nur Bausteine darin) passt sich die Kurve an die Breite an, wie die Zeitleiste der Bausteine.
    const noGrid = this.secs.drums.hidden && this.secs.notes.hidden;
    const vars = { '--cols': stepColumns(b.steps), '--cell': noGrid ? '0px' : this.drumGrid.style.getPropertyValue('--cell') };
    const curve = this.fxCurve === undefined ? (b.chain ? null : CURVE_FX.find(({ key }) => b.fxCurves?.[key])?.key) : this.fxCurve;
    this.fx = fxPanel({
      scope, steps: b.steps,
      sounds: [...this._synths(), ...this._drums().map((i) => ({ id: i.id, name: i.name, color: i.color || b.color }))],
      vars, curve,
      color: this._soundColor(scope),
      hitAt: (s) => this._fxHitAt(scope, s),
      get: () => b.fx,
      set: (fx) => { if (fx) b.fx = fx; else delete b.fx; this._fxChanged(); },
      curves: () => b.fxCurves,
      setCurve: (key, points) => {
        b.fxCurves = cleanCurves({ ...b.fxCurves, [key]: points }, b.steps);
        if (!b.fxCurves) delete b.fxCurves;
        this._fxChanged();
      },
      kind: this._kindOf(scope), more: this.fxMore,
      onMore: (key) => { this.fxMore.add(key); this._renderTune(); this._keepGridVisible(false); },
      onCurve: (key) => { this.fxCurve = key; this.chain.lane = null; this._renderTune(); },
      chain: scope === WHOLE && { el: this._chainEl(), shelf: this.chainShelf, onMove: () => this._moveToChain() },
      setHit: (s, fx) => {
        if (SYNTH_BY_ID[scope]) {
          for (const n of this._group(scope, s)) if (fx) n.fx = { ...fx }; else delete n.fx;
        } else {
          const own = (b.hitFx[scope] ||= {});
          if (fx) own[s] = fx; else delete own[s];
          if (!Object.keys(own).length) delete b.hitFx[scope];
        }
        this._fxChanged();
      },
      marked: (id) => this._hasFx(id),
      empty: (id) => !instrumentUses(b, id),
      onScope: (id) => this._openFx(id),
      singles: this.fxSingles, onSingles: (on) => { this.fxSingles = on; this._renderTune(); },
      onPlay: () => this.playBtn.click(),
      onReset: () => {
        if (scope === WHOLE) {
          delete b.fx;
          delete b.fxCurves;
          this.endProbe();
          delete b.chain;
        } else {
          delete b.hitFx[scope];
          for (const n of b.notes) if (n.sound === scope) delete n.fx;
        }
        this._fxChanged();
        if (scope === WHOLE) this._renderTune();
      },
      onClose: () => this.closeTune(),
      listen: (s) => this._listenFx(s),
    });
    this.dock.replaceChildren(this.fx.el);
    if (scope === WHOLE) this._showChain();
    // Ist der Baustein breiter als das Bild, scrollt man an der Kurve genauso seitlich wie am Raster.
    this.fx.scroller.addEventListener('scroll', () => { if (scope === WHOLE) this._scrollGrids(this.fx.scroller.scrollLeft); });
    this.updatePlayButton();
    this._alignHits();
  }

  _fxChanged() {
    resolveAll(this.song);
    if (!this.secs.notes.hidden) this._paintNotes(); else this._paintFx();
    this._drums().forEach((inst, i) => this.drumCells[i]?.forEach((cell, s) => this._paintHit(cell, inst.id, s)));
    this.onChange();
  }

  // Knopf oben und das offene Feld an den Baustein anpassen.
  _paintFx() {
    const b = this.baustein;
    this.fxBtn.setAttribute('aria-expanded', String(!!this.fxFor));
    this.fxBtn.classList.toggle('changed', [WHOLE, ...b.instruments].some((id) => this._hasFx(id)));
    this.fxBtn.title = 'Verzerrung, Filter, Echo, Hall, Pumpen und mehr: über den ganzen Baustein oder auf einzelne Schläge und Töne' + (this._hasFx(WHOLE) ? `\nGanzer Baustein: ${this._wholeText()}` : '');
    this.fx?.paint();
    this._paintFxView();
  }

  // Aktive Effekte des ganzen Bausteins oben im Editor: eine Zeile pro Effekt mit seinem Verlauf, so breit wie das Raster.
  // Ein Klick öffnet ihn. Ist das Feld „Effekte“ dafür schon offen, stehen sie dort.
  _paintFxView() {
    const b = this.baustein;
    const used = CURVE_FX.filter(({ key }) => b.fxCurves?.[key] || b.fx?.[key]);
    const links = (b.chain || []).map((link, i) => this._chainRow(link, i));
    this.fxView.hidden = !(used.length + links.length) || this.fxFor === WHOLE;
    this.fxView.style.setProperty('--beats', b.steps / STEPS_PER_BEAT);
    this.fxView.style.setProperty('--bars', b.steps / STEPS_PER_BAR);
    this.fxView.firstElementChild.replaceChildren(...links, ...used.map((effect) => {
      const { key, name, color } = effect;
      const points = b.fxCurves?.[key], v = b.fx?.[key];
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'ed-fxview-row';
      row.dataset.fx = key;
      row.style.setProperty('--fc', color);
      row.title = `${name} über dem ganzen Baustein. Klicken zum Ändern`;
      const label = document.createElement('span');
      label.className = 'ed-fxview-label';
      const value = document.createElement('span');
      value.className = 'muted';
      value.textContent = points ? 'Kurve' : fxValue(effect, v);
      label.append(name, value);
      const lane = document.createElement('span');
      lane.className = 'ed-fxview-lane';
      lane.appendChild(miniCurve(effect, points || [[0, v], [b.steps, v]]));
      row.append(label, lane);
      row.addEventListener('click', () => {
        this.fxCurve = points ? key : null;
        this.chain && (this.chain.lane = null);
        this._openFx(WHOLE);
      });
      return row;
    }));
  }

  _wholeText() {
    const { fx, fxCurves = {} } = this.baustein;
    const fixed = Object.fromEntries(Object.entries(fx || {}).filter(([key]) => !fxCurves[key]));
    return [chainText(this.baustein.chain), fxText(fixed), ...CURVE_FX.filter(({ key }) => fxCurves[key]).map((e) => `${e.name} als Kurve`)].filter(Boolean).join(' · ');
  }

  // Nach dem Loslassen einmal anspielen: den veränderten Schlag, beim ganzen Baustein den letzten vor dieser Stelle oder den ersten. Läuft schon etwas, hört man es dort.
  _listenFx(s) {
    if (this.player.playing) return;
    const b = this.baustein;
    if (this.fxFor === WHOLE && heardChain(b).length) { this._hearChain(); return; }
    const first = (id) => Array.from({ length: b.steps }, (_, i) => i).find((i) => this._fxHitAt(id, i));
    let id = this.fxFor;
    if (id === WHOLE) {
      const used = b.instruments.filter((x) => instrumentUses(b, x));
      id = null;
      for (; s >= 0 && !id; s--) id = used.find((x) => this._fxHitAt(x, s)?.s === s);
      if (id) s++;
      else { id = used[0]; s = undefined; }
    }
    if (!id) return;
    const hit = this._fxHitAt(id, s ?? first(id));
    const sec = 60 / this.song.tempo;
    this.sound.beat = { at: this.sound.now - ((hit.s % STEPS_PER_BEAT) / STEPS_PER_BEAT) * sec, sec };
    if (SYNTH_BY_ID[id]) this._previewNotes(this._group(id, hit.s));
    else this._previewHit(id, hit.s);
    this.sound.beat = null;
  }

  // Die Töne, für die die Regler gerade gelten (nur bei Bass und Synth, wenn ein Step gewählt ist).
  // Aus der Leiste gewählt sind es alle, die dort anfangen, per Klick im Raster nur der angeklickte.
  _tunedNotes() {
    const { id, step, p } = this.tuning;
    return this.baustein.notes.filter((n) => n.sound === id && n.s === step && (p === undefined || n.p === p));
  }

  // Gibt es an diesem Step einen Schlag oder den Anfang eines Tons des Sounds, der gerade verändert wird?
  _tuneHitAt(s) {
    const b = this.baustein, { id } = this.tuning;
    if (!SYNTH_BY_ID[id]) return b.pattern[id][s] ? { tune: b.hitTunes[id]?.[s] } : null;
    const here = b.notes.filter((n) => n.sound === id && n.s === s);
    return here.find((n) => n.tune) || here[0] || null;
  }

  // Feld mit den Reglern am unteren Rand, darin die Leiste zum Auswählen (ganze Spur oder ein Schlag).
  // Die Leiste hat dieselben Spalten wie das Raster, jeder Schlag steht also genau unter seinem Kästchen.
  _renderTune() {
    this.dock.hidden = !this.tuning && !this.fxFor;
    this.dock.replaceChildren();
    this.tuneStrip = null;
    this.fx = null;
    if (this.fxFor) this._renderFx();
    this._paintFx();
    if (!this.tuning) return;
    const b = this.baustein;
    const { id } = this.tuning;
    const inst = SYNTH_BY_ID[id] || INSTRUMENTS.find((i) => i.id === id);
    const color = this._soundColor(id);
    const strip = document.createElement('div');
    strip.className = 'ed-row tune-hits';
    strip.style.setProperty('--tc', color);
    for (const v of ['--cols', '--cell']) strip.style.setProperty(v, this.drumGrid.style.getPropertyValue(v));
    const pick = (step) => { this.clearMarks(); this.tuning = { id: inst.id, step }; this._renderTuned(); this._listenTuned(false); };
    const whole = document.createElement('button');
    whole.type = 'button';
    whole.className = 'tune-hit tune-whole';
    whole.textContent = 'Ganze Spur';
    whole.title = `Die Regler gelten für alle Schläge von ${inst.name} in diesem Baustein`;
    whole.addEventListener('click', () => pick(null));
    strip.appendChild(whole);
    for (let s = 0; s < b.steps; s++) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'tune-hit';
      placeStep(btn, s);
      btn.title = `Nur diesen Schlag verändern (${posText(s / STEPS_PER_BEAT)})`;
      btn.setAttribute('aria-label', btn.title);
      btn.addEventListener('click', () => pick(s));
      strip.appendChild(btn);
    }
    this.tuneStrip = strip;
    this.tuneScroll = document.createElement('div');
    this.tuneScroll.className = 'tune-scroll';
    this.tuneScroll.appendChild(strip);
    this.tuneShown = undefined;
    this._paintTuneHits();
  }

  // grid: das Raster, das sich gerade bewegt hat. Der ganze Baustein richtet sich nach beiden, ein Sound nur nach seinem.
  _alignHits(grid) {
    const strip = this.fx ? this.fx.scroller : this.tuneStrip && this.tuneScroll;
    if (!strip) return;
    const whole = this.fxFor === WHOLE;
    const own = SYNTH_BY_ID[this._dockSound()] || (whole && this.secs.drums.hidden) ? this.noteGrid : this.drumGrid;
    // Bei sehr langen Bausteinen machen die Zahlen über dem Raster seine Spalten breiter. Hier unten werden sie genauso breit.
    if (own.offsetWidth) for (const row of strip.children) row.style.minWidth = own.offsetWidth + 'px';
    strip.scrollLeft = ((whole && grid) || own).parentElement.scrollLeft;
  }

  _scrollGrids(left) {
    for (const g of [this.drumGrid, this.noteGrid]) if (g.parentElement.scrollLeft !== left) g.parentElement.scrollLeft = left;
  }

  // Auswahl-Leiste an die gesetzten Schläge anpassen. Ist der gewählte Schlag weg, gelten die Regler wieder für die ganze Spur.
  _paintTuneHits() {
    if (!this.tuneStrip) return;
    if (this.tuning.step !== null && !(SYNTH_BY_ID[this.tuning.id] ? this._tunedNotes().length : this._tuneHitAt(this.tuning.step))) {
      this.tuning.step = null;
      this.tuneLost = true;
    }
    const { step } = this.tuning;
    const [whole, ...hits] = this.tuneStrip.children;
    whole.classList.toggle('on', step === null);
    whole.setAttribute('aria-pressed', String(step === null));
    hits.forEach((btn, s) => {
      const hit = this._tuneHitAt(s);
      btn.classList.toggle('empty', !hit);
      btn.disabled = !hit;
      btn.classList.toggle('on', s === step);
      btn.classList.toggle('tuned', !!hit?.tune);
    });
    if (this.tuneShown !== step) this._renderTunePanel();
  }

  _renderTunePanel() {
    const b = this.baustein;
    const { id, step } = this.tuning;
    const synth = SYNTH_BY_ID[id];
    const inst = synth || INSTRUMENTS.find((i) => i.id === id);
    const single = step !== null;
    this.tuneShown = step;
    const get = () => (!single ? b.tunes[id] : synth ? this._tunedNotes()[0]?.tune : b.hitTunes[id]?.[step]);
    const set = (t) => {
      if (!single) { if (t) b.tunes[id] = t; else delete b.tunes[id]; }
      else if (synth) for (const n of this._tunedNotes()) if (t) n.tune = { ...t }; else delete n.tune;
      else setHitTune(b, id, step, t);
      this._tuneChanged();
    };
    const chord = single && synth && this._tunedNotes().length > 1;
    const src = sourceOf(id);
    const take = this.sound.takes[src.id], lab = isLab(take?.fx), mic = !!take && !lab && !take.fx.file;
    this.dock.replaceChildren(tunePanel({
      hits: this.tuneScroll,
      id, name: inst.name,
      color: this.tuneStrip.style.getPropertyValue('--tc'),
      size: single && this._sizeOf(id, step),
      scope: single
        ? `nur ${chord ? 'die Töne' : synth ? 'der Ton' : 'der Schlag'} auf ${posText(step / STEPS_PER_BEAT)}, zusätzlich zur ganzen Spur`
        : `ganze Spur in diesem Baustein. Nur ein ${synth ? 'Ton' : 'Schlag'}: in der Leiste anklicken`,
      before: single ? b.tunes[id] : undefined,
      isFile: !!(this.sound.sampleBuffers[src.id] || DRUM_BY_ID[src.id]?.take),
      buffers: this.sound.sampleBuffers,
      get, set,
      listen: (always) => this._listenTuned(always),
      onSave: async (tune, name) => {
        const text = await this.onSaveSound(id, tune, name);
        this._renderAdds(); // der neue Sound steht gleich bei „Meine Sounds…“
        return text;
      },
      build: (src.kit || this.sound.sampleBuffers[src.id]) && {
        text: src.kit ? 'Umbauen' : lab ? 'Labor' : mic ? 'Effekte' : 'Zuschneiden',
        title: src.kit ? 'Diesen Sound im Baukasten öffnen' : lab ? 'Diesen Sound im Sound-Labor weiterbearbeiten' : mic ? 'Effekte und Zuschnitt dieser Aufnahme ändern' : 'Diesen Sound zuschneiden, ein- und ausfaden. Gilt überall, wo du ihn benutzt',
        open: () => this.onBuildSound(id),
      },
      onClose: () => this.closeTune(),
    }));
    this._alignHits();
  }

  // Den Sound so anspielen, wie die Regler gerade stehen. Läuft schon etwas, hört man ihn dort (außer beim Knopf „Anhören“).
  _listenTuned(always) {
    if (this.player.playing && !always) return;
    const b = this.baustein;
    const { id, step } = this.tuning;
    if (SYNTH_BY_ID[id]) {
      if (step === null) this._previewNote(0, 4, 1, b.tunes[id], this._startFx());
      else this._previewNotes(this._tunedNotes());
    } else if (step === null) this.sound.play(id, undefined, 1, b.tunes[id], this._startFx());
    else this._previewHit(id, step);
  }

  _tuneChanged() {
    resolveAll(this.song);
    for (const btn of this.root.querySelectorAll('.ed-tune')) this._paintTuneButton(btn);
    const { id, step } = this.tuning;
    if (SYNTH_BY_ID[id]) this._paintNotes();
    else {
      if (step !== null) this._paintHit(this.drumCells[this._drums().findIndex((i) => i.id === id)][step], id, step);
      this._paintTuneHits();
    }
    this.onChange();
  }

  // Zeilen-Name eines eigenen Samples: Klick = anhören, Doppelklick = umbenennen.
  _sampleLabel(inst, label, wrap) {
    label.classList.add('sample');
    if (inst.color) label.style.color = inst.color;
    label.textContent = '◆ ' + inst.name;
    label.title = 'Eigener Sound aus der Bibliothek · Klicken: anhören · Doppelklick: umbenennen';
    label.addEventListener('dblclick', () => {
      const input = document.createElement('input');
      input.className = 'ed-label-edit';
      input.value = inst.name;
      input.maxLength = 24;
      wrap.replaceChild(input, label);
      input.focus();
      input.select();
      let done = false;
      const finish = (save) => {
        if (done) return;
        done = true;
        const v = input.value.trim();
        if (save && v && v !== inst.name) this.onRenameSample(inst.id, v);
        else this.render();
      };
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') finish(true);
        else if (e.key === 'Escape') { e.stopPropagation(); finish(false); }
      });
      input.addEventListener('blur', () => finish(true));
    });
  }

  // Rückmeldung nach dem Hinzufügen eines Sounds, neben dem Knopf „Hinzufügen“.
  sampleNote(text) {
    this.sampleMsg.textContent = text;
    clearTimeout(this._sampleTimer);
    this._sampleTimer = setTimeout(() => { this.sampleMsg.textContent = ''; }, 8000);
  }

  // ---------- Bass/Synth: Ton-Raster ----------
  // Eine Zeile pro Tonhöhe, oben hoch, unten tief. 0 ist der Grundton.
  // Klick auf ein leeres Feld setzt einen Ton in der Länge für neue Töne, zur Seite ziehen bestimmt die Länge selbst.
  // Von einem leeren Feld in eine andere Zeile gezogen, von außerhalb der Kästchen (oder mit Shift von überall, dann zusätzlich)
  // entsteht ein Kasten, der Töne markiert.
  // Klick auf einen Ton markiert ihn und zeigt seine Regler, Rechtsklick löscht, wie bei den Bausteinen in der Zeitleiste.
  // Am rechten Rand ziehen ändert seine Länge, sonst wird er verschoben, mit allen anderen markierten.
  // Mit Strg (oder Alt, wie beim Duplizieren in der Zeitleiste) gezogen bleibt er stehen, und eine Kopie geht mit der Maus mit, auch zur Seite.
  // Mehrere Töne dürfen gleichzeitig klingen.

  _renderNotes() {
    const b = this.baustein;
    const g = this.noteGrid;
    g.innerHTML = '';
    this.noteCells = [];
    this._numbers(g);
    this._renderSoundTabs();
    this._measure(this.curSound);
    this._paintNewLen();
    const used = new Set(b.notes.map((n) => n.p));
    this.pitches = this._pitchRows(this.curSound, used);
    g.appendChild(this._reachRow(this.curSound, true));
    for (const [i, p] of this.pitches.entries()) {
      const row = document.createElement('div');
      row.className = 'ed-row';
      row.classList.toggle('gap', this._afterGap(this.pitches, i));
      if (p % 12 === 0) row.classList.add('root');
      const label = document.createElement('button');
      label.type = 'button';
      label.className = 'ed-label';
      label.textContent = rowText(p);
      label.title = 'Klicken zum Anhören. Je weiter oben, desto höher.';
      label.addEventListener('click', () => this._previewNote(p, this._fullLen()));
      row.appendChild(label);
      const rowCells = [];
      for (let s = 0; s < b.steps; s++) {
        const cell = document.createElement('button');
        cell.type = 'button';
        cell.className = 'cell';
        if (Math.floor(s / STEPS_PER_BEAT) % 2) cell.classList.add('alt');
        placeStep(cell, s);
        cell.addEventListener('contextmenu', (e) => this._eraseMenu(e, () => this._eraseNote(p, s)));
        cell.addEventListener('pointerenter', () => { if (this.erasing && this.paint === null) this._eraseNote(p, s); });
        cell.addEventListener('pointerdown', (e) => {
          e.preventDefault();
          cell.releasePointerCapture?.(e.pointerId);
          if (e.button === 2) {
            this._startErase();
            this._eraseNote(p, s);
          }
          if (e.button) return;
          const end = this._noteEndAt(p, s, cell, e.clientX), note = end || this._noteStartAt(p, s, cell, e.clientX);
          if (!note) { this._notePress(p, s, e); return; }
          this._stopPhrase();
          this._startResize({ note, left: !end, s: note.s, len: note.len, fit: note.fit, skip: note.skip, part: note.fit || note.len * stepSeconds(this.song), shift: e.shiftKey }, e.clientX);
        });
        const atEdge = (end, start) => {
          for (const [name, note] of [['at-end', end], ['at-start', start]]) {
            cell.classList.toggle(name, !!note);
            for (const [n, { el }] of this.blocks) el.classList.toggle(name, n === note);
          }
        };
        cell.addEventListener('pointermove', (e) => {
          const end = this._noteEndAt(p, s, cell, e.clientX);
          atEdge(end, end ? null : this._noteStartAt(p, s, cell, e.clientX));
        });
        cell.addEventListener('pointerleave', () => atEdge(null, null));
        row.appendChild(cell);
        rowCells.push(cell);
      }
      this.noteCells.push(rowCells);
      g.appendChild(row);
    }
    g.appendChild(this._reachRow(this.curSound, false));
    this._renderLevels(g);
    this._paintNotes();
  }

  // Zeile „Lautstärke“ unter dem Ton-Raster: ein Balken pro Ton der gewählten Klangfarbe. Töne, die zusammen anfangen, teilen sich einen.
  // Ist einer davon markiert, gilt der Balken nur für ihn.
  // Hoch- oder runterziehen macht den Ton lauter oder leiser, seitlich weiterziehen malt über mehrere Töne.
  _renderLevels(g) {
    ({ cells: this.levelCells, showResets: this.showNoteResets } = this._levelRow(g, {
      className: 'ed-levels', text: 'Volume pro Ton',
      title: 'Balken hoch- oder runterziehen: diesen Ton lauter oder leiser machen. Die Linie ist 100 %. Töne, die zusammen anfangen, gehen gemeinsam. Nur einen davon: erst den Ton oben anklicken. ↺ darunter oder Doppelklick: zurück auf 100 %.',
      at: (s) => this._levelGroup(s),
      all: () => this.baustein.notes.filter((n) => n.sound === this.curSound),
      level: noteLevel,
      set: (notes, v) => this._setNoteLevel(notes, v),
      play: (notes) => this._previewNotes(notes),
    }));
  }

  // Zeile mit einem Lautstärke-Balken pro Step, für Töne und für Schläge. at(Step): was dort laut oder leise sein kann (Liste),
  // all(): alles in dieser Zeile, level(Ding): sein Wert, set(Liste, Wert), play(Liste): nach dem Loslassen anspielen.
  // Gibt die Balken zurück und showResets(): zeigt ↺ unter jedem Balken, der nicht auf 100 % steht, und vorne ↺ für alle.
  _levelRow(g, { className, text = '', title, at, all, level, set, play }) {
    const row = document.createElement('div');
    row.className = `ed-row level-row ${className}`;
    const label = document.createElement('span');
    label.className = 'ed-label ed-levels-label';
    label.textContent = text;
    label.title = title;
    const resetAll = resetButton('Alle Volume-Balken', '100 %', () => set(all(), 1));
    resetAll.el.classList.add('level-reset-all');
    resetAll.el.textContent = '↺ Alle';
    resetAll.el.title = 'Alle Balken in dieser Zeile zurück auf 100 %';
    const head = document.createElement('div');
    head.className = 'level-head';
    head.append(label, resetAll.el);
    row.appendChild(head);
    const resets = [];
    const cells = Array.from({ length: this.baustein.steps }, (_, s) => {
      const cell = document.createElement('div');
      cell.className = 'level';
      placeStep(cell, s);
      resets[s] = resetButton('Volume', '100 %', () => set(at(s), 1));
      resets[s].el.className = 'level-reset';
      cell.appendChild(resets[s].el);
      row.appendChild(cell);
      return cell;
    });
    const showResets = () => {
      const off = (items) => items.some((x) => level(x) !== 1);
      let last = null; // ein langer Ton geht über mehrere Balken, ↺ steht nur unter dem ersten
      resets.forEach((back, s) => {
        const items = at(s);
        back.show(items[0] !== last && off(items));
        last = items[0];
      });
      resetAll.show(off(all()));
    };
    let changed = null; // zuletzt verändert, während gezogen wird
    const under = (e) => at(cells.findIndex((c) => e.clientX < c.getBoundingClientRect().right));
    const apply = (e) => {
      const hit = under(e);
      if (!hit.length) return;
      const r = cells[0].getBoundingClientRect();
      const v = Math.max(0, Math.min(1, (r.bottom - e.clientY) / r.height)) * MAX_LEVEL;
      set(hit, Math.round(v * 20) / 20); // in Schritten von 5 %
      changed = hit;
    };
    row.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || !e.target.classList.contains('level')) return;
      e.preventDefault();
      row.setPointerCapture(e.pointerId);
      this.leveling = true;
      changed = null;
      apply(e);
    });
    row.addEventListener('pointermove', (e) => { if (this.leveling && row.hasPointerCapture(e.pointerId)) apply(e); });
    row.addEventListener('pointerup', () => {
      if (changed && this.leveling && !this.player.playing) play(changed);
      changed = null;
    });
    row.addEventListener('dblclick', (e) => {
      if (e.clientX >= cells[0].getBoundingClientRect().left) set(under(e), 1);
    });
    g.appendChild(row);
    return { cells, showResets };
  }

  // Die Töne, für die der Balken an diesem Step gilt: die markierten, die hier klingen. Klingt hier keiner, wie immer alle, die zusammen anfangen.
  _levelGroup(s) {
    const marked = this._group(this.curSound, s, this.markedNotes);
    return marked.length ? marked : this._group(this.curSound, s);
  }

  // Die Balken unter dem Ton-Raster. Weiß umrandet: gilt nur für markierte Töne. Striche: so laut sind die anderen Töne, die mit anfangen.
  _paintLevels() {
    const row = this.levelCells[0]?.parentElement;
    if (!row) return;
    const marked = this.markedNotes, height = (n) => (noteLevel(n) / MAX_LEVEL) * 100;
    const label = row.querySelector('.ed-label');
    label.classList.toggle('own', marked.length > 0);
    label.textContent = !marked.length ? 'Volume pro Ton'
      : `Volume: ${marked.length === 1 ? rowText(marked[0].p) : `${marked.length} Töne`}`;
    this.levelCells.forEach((c, s) => {
      const group = this._levelGroup(s), n = group[0], own = marked.includes(n);
      c.classList.toggle('on', !!n);
      c.classList.toggle('own', own);
      c.classList.toggle('tie', !!n && s > n.s);
      c.classList.toggle('end', !!n && s < n.s + n.len - 1);
      c.title = '';
      c.style.removeProperty('--others');
      if (!n) return;
      c.style.setProperty('--h', height(n) + '%');
      const others = new Set(this._group(this.curSound, s).map(height).filter((h) => h !== height(n)));
      if (others.size) c.style.setProperty('--others', [...others].map((h) => `linear-gradient(#ffffff, #ffffff) 0 ${100 - h}% / 100% 2px no-repeat`).join(', '));
      const names = group.map((x) => `${rowText(x.p)} ${percent(noteLevel(x))}`).join(', ');
      c.title = own ? `Nur markiert: ${names}` : `Lautstärke: ${names}${group.length > 1 ? '. Nur einen davon regeln: den Ton oben anklicken.' : ''}`;
    });
    this.showNoteResets();
  }

  _setNoteLevel(notes, v) {
    if (notes.every((n) => noteLevel(n) === v)) return;
    for (const n of notes) if (v === 1) delete n.v; else n.v = v;
    resolveAll(this.song);
    this._paintNotes();
    this.onChange();
  }

  // Ein Knopf pro Klangfarbe im Baustein, in ihrer Farbe. Die gewählte wird im Ton-Raster bearbeitet.
  // Lautstärke, Clear und ✕ gibt es nur einmal dahinter, sie gelten für die gewählte Klangfarbe.
  _renderSoundTabs() {
    this.soundTabs.innerHTML = '';
    for (const syn of this._synths()) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn small ed-sound';
      btn.style.setProperty('--sc', syn.color);
      btn.dataset.sound = syn.id;
      // Leiser oder lauter gestellt? Bei der gewählten steht der Wert schon am Regler.
      const v = soundLevel(this.baustein, syn.id);
      btn.textContent = `${syn.name}${v === 1 || syn.id === this.curSound ? '' : ' ' + percent(v)}`;
      btn.title = syn.tip + ' Klicken: diese Klangfarbe bearbeiten (die anderen sieht man blasser in ihrer Farbe).';
      btn.classList.toggle('on', syn.id === this.curSound);
      btn.classList.toggle('used', instrumentUses(this.baustein, syn.id) > 0);
      btn.addEventListener('click', () => {
        this.curSound = syn.id;
        // Offene Regler wandern mit zur gewählten Klangfarbe.
        if (this.tuning && SYNTH_BY_ID[this.tuning.id]) this.tuning = { id: syn.id, step: null };
        if (SYNTH_BY_ID[this.fxFor]) this.fxFor = syn.id;
        if (!this.player.playing) this._previewNote(0, 4);
        this._renderTune();
        this._renderNotes();
      });
      this.soundTabs.appendChild(btn);
    }
    const syn = SYNTH_BY_ID[this.curSound];
    const clear = document.createElement('button');
    clear.type = 'button';
    clear.className = 'mini-btn ed-clear';
    clear.dataset.sound = syn.id;
    clear.title = `Alle Töne von ${syn.name} in diesem Baustein löschen. Die Klangfarbe bleibt.`;
    clear.textContent = 'Clear';
    this._clearButton(clear, (n) => n.sound === syn.id);
    const tools = document.createElement('span');
    tools.className = 'ed-sound-tools';
    tools.style.setProperty('--sc', syn.color);
    tools.append(this._soundLevel(syn), this._tuneButton(syn), clear, this._removeButton(syn));
    this.soundTabs.appendChild(tools);
  }

  // Clear-Knopf: löscht nach einer Rückfrage alle Töne, für die match(n) gilt.
  _clearButton(btn, match) {
    const text = btn.textContent;
    let timer = null;
    const disarm = () => {
      clearTimeout(timer);
      timer = null;
      btn.textContent = text;
      btn.classList.remove('danger');
    };
    btn.addEventListener('click', () => {
      if (!timer) {
        btn.textContent = 'Sicher?';
        btn.classList.add('danger');
        timer = setTimeout(disarm, 3000);
        return;
      }
      disarm();
      this.baustein.notes = this.baustein.notes.filter((n) => !match(n));
      this._notesChanged();
    });
    btn.addEventListener('blur', disarm);
  }

  // Ohne Töne gibt es nichts zu löschen.
  _updateClearButtons() {
    const { notes } = this.baustein;
    this.clearAllBtn.disabled = !notes.length;
    for (const btn of this.soundTabs.querySelectorAll('.ed-clear')) btn.disabled = !notes.some((n) => n.sound === btn.dataset.sound);
  }

  // Regler: Lautstärke dieser Klangfarbe, nur in diesem Baustein.
  _soundLevel(syn) {
    const b = this.baustein;
    const box = document.createElement('label');
    box.className = 'ed-sound-vol';
    box.title = `Lautstärke von ${syn.name}, nur in diesem Baustein. Doppelklick: zurück auf 100 %.`;
    const input = document.createElement('input');
    input.type = 'range';
    input.min = '0';
    input.max = String(MAX_LEVEL * 100);
    input.step = '1';
    input.setAttribute('aria-label', `Lautstärke ${syn.name}`);
    const val = document.createElement('span');
    const show = () => {
      input.value = String(Math.round(soundLevel(b, syn.id) * 100));
      val.textContent = percent(soundLevel(b, syn.id));
    };
    const set = (v) => {
      if (v === 1) delete b.soundVolumes[syn.id]; else b.soundVolumes[syn.id] = v;
      show();
      resolveAll(this.song);
      this.onChange();
    };
    input.addEventListener('input', () => set(Number(input.value) / 100));
    input.addEventListener('dblclick', () => set(1));
    // Nach dem Ziehen den Fokus abgeben, damit die Leertaste wieder abspielt.
    input.addEventListener('pointerup', () => input.blur());
    show();
    box.append(input, val);
    return box;
  }

  // Jede Klangfarbe in ihrer Farbe: die gewählte kräftig, die anderen blasser dahinter.
  // Leise Töne sind dunkler.
  _paintNotes() {
    const b = this.baustein;
    this._updateClearButtons();
    this._paintTuneHits();
    this._paintFx();
    this._blocksSoon();
    const cur = SYNTH_BY_ID[this.curSound];
    this.noteGrid.style.setProperty('--sc', cur.color);
    for (const c of this.noteCells.flat()) {
      if (!c.title) continue;
      c.classList.remove('on', 'tie', 'end', 'over', 'ghost', 'tuned', 'picked', 'fx', 'part');
      c.style.removeProperty('--level');
      c.style.removeProperty('--ghost');
      c.title = '';
    }
    const cells = new Map(); // Kästchen -> alle Töne, die dort klingen
    for (const n of b.notes) {
      const r = this.pitches.indexOf(n.p);
      if (r < 0) continue;
      for (let s = n.s; s < Math.min(b.steps, n.s + n.len); s++) {
        const c = this.noteCells[r][s];
        if (!cells.has(c)) cells.set(c, { s, notes: [] });
        cells.get(c).notes.push(n);
      }
    }
    const shape = (c, n, s) => {
      c.classList.toggle('tie', s > n.s);
      c.classList.toggle('end', s < n.s + n.len - 1);
    };
    for (const [c, { s, notes }] of cells) {
      const mine = notes.find((n) => n.sound === this.curSound);
      if (mine) {
        c.classList.add('on');
        shape(c, mine, s);
        // Endet der Ton mitten im Kästchen, ist es nur bis dorthin gefüllt.
        const part = mine.s + mine.len - s;
        c.classList.toggle('part', part < 1 - 1e-6);
        c.style.setProperty('--part', part * 100 + '%');
        c.classList.toggle('over', s === b.steps - 1 && part > 1 + 1e-6);
        c.classList.toggle('tuned', !!mine.tune && s === mine.s);
        c.classList.toggle('picked', this.tuning?.id === mine.sound && this.tuning.step === mine.s && (this.tuning.p ?? mine.p) === mine.p);
        this._paintFxMark(c, mine.fx);
        c.style.setProperty('--level', String(Math.min(1, noteLevel(mine))));
      } else {
        // Mehrere andere Klangfarben im selben Kästchen teilen es sich in Streifen.
        c.classList.add('ghost');
        const w = 100 / notes.length;
        const stripes = notes.map((n, i) => `${SYNTH_BY_ID[n.sound].color} ${i * w}% ${(i + 1) * w}%`);
        c.style.setProperty('--ghost', `linear-gradient(to right, ${stripes.join(', ')})`);
      }
      c.title = notes.map((n) => `${SYNTH_BY_ID[n.sound].name} · ${pitchText(n.p)} · ${percent(noteLevel(n))} · ${this._noteText(n)}${n.tune ? ' · ' + tuneText(n.tune) : ''}${n.fx ? ' · ' + fxText(n.fx) : ''}`).join('\n');
    }
    this._paintMarks();
  }

  // Die markierten Töne der gewählten Klangfarbe.
  get markedNotes() {
    if (!this.baustein || this.root.hidden) return [];
    return this.baustein.notes.filter((n) => n.sound === this.curSound && this.noteSel.has(noteKey(n)));
  }

  // Der Rahmen gehört zum Bild des Tons, das genau so lang ist wie er. Die Kästchen brauchen nur den passenden Mauszeiger.
  _paintMarks() {
    const marked = this.markedNotes;
    for (const [n, { el }] of this.blocks) el.classList.toggle('marked', marked.includes(n));
    for (const c of this.noteGrid.querySelectorAll('.cell.marked')) c.classList.remove('marked');
    for (const n of marked) {
      const row = this.noteCells[this.pitches.indexOf(n.p)];
      for (const c of row?.slice(n.s, Math.ceil(n.s + n.len)) ?? []) c.classList.add('marked');
    }
    this._paintLevels();
    this._gripsSoon();
  }

  // Gibt zurück, ob etwas markiert war (für Esc).
  clearMarks() {
    const hits = this.markedHits, had = this.markedNotes.length + hits.length > 0;
    this.noteSel.clear();
    this.hitSel.clear();
    this._stopPhrase();
    if (had) this._paintMarks();
    for (const h of hits) this._paintHit(h.cell, h.inst.id, h.s);
    return had;
  }

  // Die markierten Schläge im Drum-Raster.
  get markedHits() {
    if (!this.baustein || this.root.hidden || !this.hitSel.size) return [];
    return this._drums().flatMap((inst, i) => (this.drumCells[i] || []).flatMap((cell, s) => (
      this.baustein.pattern[inst.id][s] && this.hitSel.has(hitKey(inst.id, s)) ? [{ inst, s, cell }] : [])));
  }

  // Ausgewählt ist immer nur an einer Stelle etwas. Läuft gerade die Auswahl aus der Zeitleiste, bleibt sie, sonst wäre es still.
  _marksTaken() {
    this.clearParts(false);
    if (this.player.mode !== 'clips') this.onSelectParts();
  }

  // Die Regler unten gehören zu dem, was markiert ist. open: aufklappen, sonst folgen sie nur, wenn sie schon offen sind.
  // Sind mehrere oder keine markiert, gehen sie zu. Offene Effekte bleiben. Erst beim Loslassen rufen, denn die Seite kann dabei rutschen.
  _showMarked(open) {
    if (this.fxFor) return;
    const notes = this.markedNotes, hits = this.markedHits, t = this.tuning;
    const single = !!t && t.step !== null;
    if (notes.length + hits.length !== 1) {
      if (single) this.closeTune();
      return;
    }
    const [id, step, p] = notes.length ? [notes[0].sound, notes[0].s, notes[0].p] : [hits[0].inst.id, hits[0].s];
    if ((open || single) && !(single && t.id === id && t.step === step && t.p === p)) this._openTune(id, step, p);
  }

  // Esc: Markierung und die Regler dazu weg. Gibt zurück, ob etwas markiert war.
  dropMarks() {
    const had = this.clearMarks();
    if (had) this._showMarked(false);
    return had;
  }

  // Rückgängig: was ist markiert? Kommt vor dem Zeichnen, damit die Regler beim selben Ton bleiben.
  restoreMarks(marks) {
    this.noteSel = marks.notes;
    this.hitSel = marks.hits;
    if (!this.tuning || this.tuning.step === null) return;
    const notes = this.markedNotes, hits = [...this.hitSel];
    if (notes.length + hits.length !== 1) return;
    if (notes.length) this.tuning = { id: notes[0].sound, step: notes[0].s, p: notes[0].p };
    else { const [id, s] = hits[0].split('|'); this.tuning = { id, step: Number(s) }; }
  }

  // Klick auf einen Ton oder Schlag: nur ihn markieren, mit Shift dazunehmen oder abwählen.
  _markNote(note, add) {
    const key = noteKey(note), off = add && this.noteSel.has(key), keep = add ? this.noteSel : [];
    const marks = new Set([...keep].filter((k) => k !== key));
    if (!off) marks.add(key);
    this.clearMarks();
    this.noteSel = marks;
    this._paintMarks();
    if (!off) {
      this._marksTaken();
      if (!add) this._keepSize(note);
      this._previewPhrase([note]);
    }
    this._showMarked(true);
  }

  _markHit(inst, s, add) {
    const key = hitKey(inst.id, s), off = add && this.hitSel.has(key), keep = add ? this.hitSel : [];
    const marks = new Set([...keep].filter((k) => k !== key));
    if (!off) marks.add(key);
    this.clearMarks();
    this.hitSel = marks;
    for (const h of this.markedHits) this._paintHit(h.cell, h.inst.id, h.s);
    this._useDrum(inst.id);
    if (!off) {
      this._marksTaken();
      if (!add) this._keepHit(inst.id, s);
      if (!this.player.playing) this._previewHit(inst.id, s);
    }
    this._showMarked(true);
  }

  // Linksklick im Drum-Raster. true = ein neuer Schlag wurde gesetzt.
  _pressHit(inst, s, add) {
    const placed = !this.baustein.pattern[inst.id][s];
    this.hitPress = { inst, s, add, placed };
    this._useDrum(inst.id);
    if (placed) {
      this.clearMarks();
      this._set(inst, s, 1, true);
    }
    return placed;
  }

  // Losgelassen. Sind die Regler für einen einzelnen Schlag offen, wandern sie zu einem neuen mit.
  _endHit() {
    const d = this.hitPress;
    this.hitPress = null;
    if (!d || !this.baustein?.pattern[d.inst.id]?.[d.s]) return;
    if (!d.placed) this._markHit(d.inst, d.s, d.add);
    else this._follow(() => { this.hitSel = new Set([hitKey(d.inst.id, d.s)]); });
  }

  // Gerade etwas Neues gesetzt: markiert wird es nur, wenn die Regler für einen einzelnen Ton oder Schlag schon offen sind.
  _follow(mark) {
    if (!this.fxFor && this.tuning && this.tuning.step !== null) mark();
    this._showMarked(false);
  }

  // ---------- Abbrechen mit Esc, solange die Maustaste unten ist ----------

  // Stand vor dem Drücken: alles, was man mit der Maus in den Rastern ändern kann.
  _remember() {
    this.untouched = {
      id: this.id, data: structuredClone(only(this.baustein, ['notes', 'pattern', ...HIT_KEYS])),
      noteSel: new Set(this.noteSel), hitSel: new Set(this.hitSel), tuning: this.tuning && { ...this.tuning },
    };
  }

  get _held() { return !!(this.press || this.noteResize || this.hitPress || this.scaleDrag || this.erasing || this.leveling || this.paint !== null); }

  _keyWhileHeld(e) {
    if (!this._held || !this.baustein) return;
    if (['Control', 'Alt', 'Meta'].includes(e.key)) {
      if (e.key === 'Alt') e.preventDefault(); // sonst springt Firefox in seine Menüleiste
      const d = this.press, over = this.scaleDrag?.over;
      if (d?.does === 'pull') this._pull({ ...d.at, ctrlKey: e.ctrlKey, altKey: e.altKey, metaKey: e.metaKey });
      if (over) this._scaleTo(over.s, over.p, e.ctrlKey || e.metaKey || e.altKey);
      return;
    }
    if (e.type !== 'keydown') return;
    if (e.key === 'Escape') this._cancel();
    else if (!['Delete', 'Backspace', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  }

  // Alles steht wieder wie vor dem Drücken, und das Loslassen der Maus löst nichts mehr aus.
  _cancel() {
    const old = this.untouched;
    this.cancelled = this.erasing; // unter Windows kommt beim Loslassen noch das Menü
    this.press?.box?.remove();
    this.press = this.noteDrag = this.hitPress = this.scaleDrag = this.paint = this.lastMove = null;
    this.erasing = this.leveling = this.retune = false;
    this._stopResize();
    this._stopPhrase();
    this._showPull();
    this.root.classList.remove('filling');
    if (old?.id !== this.id) return;
    Object.assign(this.baustein, old.data);
    this.noteSel = old.noteSel;
    this.hitSel = old.hitSel;
    this.tuning = old.tuning;
    normalize(this.baustein);
    resolveAll(this.song);
    this.render();
    this.onChange();
  }

  // ---------- Löschen mit der rechten Maustaste ----------

  _startErase() {
    this._stopPhrase();
    this.erasing = true;
    this.tuneLost = false;
  }

  _justErased() { return this.erasing || this.cancelled || performance.now() - this.erasedAt < 100; }

  _endErase() {
    if (!this.erasing && !this.cancelled) return;
    this.erasedAt = performance.now();
    if (this.cancelled) { this.cancelled = false; return; }
    this.erasing = false;
    if (this.tuneLost) this.closeTune(); // der Ton, für den die Regler galten, ist weg
  }

  // Mit der Maus ist beim Menü schon gelöscht. Hier geht es um langes Drücken auf dem Touchscreen.
  // Strg und Klick öffnet auf dem Mac auch das Menü, gemeint ist dann Kopieren.
  _eraseMenu(e, erase) {
    e.preventDefault();
    if (!e.ctrlKey && !this._justErased()) erase();
  }

  // Der Ton der gewählten Klangfarbe in diesem Kästchen.
  _noteAt(p, s) { return this.baustein.notes.find((n) => n.sound === this.curSound && n.p === p && s >= n.s && s < n.s + n.len); }

  _eraseNote(p, s) {
    const note = this._noteAt(p, s);
    if (!note) return;
    this.press = null; // langes Drücken: der Finger liegt noch auf dem Ton
    this.baustein.notes = this.baustein.notes.filter((n) => n !== note);
    this._notesChanged();
  }

  // Entf: alle markierten Töne oder Schläge löschen. false = keine markiert.
  deleteMarked() {
    const hits = this.markedHits, notes = this.markedNotes;
    if (!hits.length && !notes.length) return false;
    this.dropMarks();
    for (const h of hits) this._set(h.inst, h.s, 0, false);
    if (notes.length) {
      const gone = new Set(notes.map(noteKey));
      this.baustein.notes = this.baustein.notes.filter((n) => !gone.has(noteKey(n)));
      this._notesChanged();
    }
    return true;
  }

  // ---------- Kopieren und Einfügen mit Strg+C, Strg+X und Strg+V ----------

  // Markierte Töne und Schläge merken, mit allem, was zu ihnen gehört. false = es ist nichts markiert.
  copyMarked(cut) {
    const b = this.baustein, notes = this.markedNotes, hits = this.markedHits;
    if (!notes.length && !hits.length) return false;
    this.soundClip = structuredClone({
      notes, hits: hits.map(({ inst: { id }, s }) => ({ id, s, on: b.pattern[id][s], own: Object.fromEntries(HIT_KEYS.map((key) => [key, b[key][id]?.[s]])) })),
    });
    if (cut) this.deleteMarked();
    return true;
  }

  // Das Kästchen unter der Maus: { in: 'drums' | 'scale' | 'notes', row, s }.
  _underMouse() {
    const m = this.gridMouse;
    if (!m || !document.elementFromPoint(m.x, m.y)?.closest('.ed-grid')) return null;
    for (const [where, rows] of [['drums', this.drumCells], ['scale', this.scaleCells], ['notes', this.noteCells]]) {
      const row = rows.findIndex(([c]) => { const r = c?.getBoundingClientRect(); return r?.height && m.y >= r.top && m.y < r.bottom + COL_GAP; });
      if (row < 0) continue;
      const s = rows[row].findIndex((c) => { const r = c.getBoundingClientRect(); return m.x >= r.left && m.x < r.right + COL_GAP; });
      return s < 0 ? null : { in: where, row, s };
    }
    return null;
  }

  // Einfügen unter der Maus, sonst direkt hinter dem Markierten. Der erste Schlag oder Ton landet genau dort, in einer Tonleiter auch auf dieser Höhe.
  pasteMarked() {
    const b = this.baustein;
    if (!b || this.root.hidden || !this.soundClip) return false;
    let { notes, hits } = structuredClone(this.soundClip);
    notes = notes.filter((n) => SYNTH_BY_ID[n.sound]);
    hits = hits.filter((h) => b.pattern[h.id]);
    const all = [...notes, ...hits];
    if (!all.length) return true;
    const at = this._underMouse(), first = Math.min(...all.map((x) => x.s)), marked = [...this.markedNotes, ...this.markedHits];
    const last = Math.max(...(marked.length ? marked : all).map((x) => Math.ceil(x.s + (x.sound ? x.len : 1))));
    const by = Math.min(at ? at.s : last, b.steps - 1) - first;
    for (const x of all) x.s += by;
    notes = notes.filter((n) => n.s < b.steps);
    hits = hits.filter((h) => h.s < b.steps);
    if (at?.in === 'notes' && notes.length && notes[0].sound === this.curSound) {
      const rows = notes.map((n) => this.pitches.indexOf(n.p)), lead = notes.reduce((x, n, i) => (n.s < notes[x].s ? i : x), 0);
      if (!rows.includes(-1)) {
        const down = Math.max(-Math.min(...rows), Math.min(at.row - rows[lead], this.pitches.length - 1 - Math.max(...rows)));
        notes.forEach((n, i) => { n.p = this.pitches[rows[i] + down]; });
      }
    }
    // Alles von einer Drum lässt sich auch in die Zeile einer anderen legen. Die eigene Länge gehört aber zur Klang-Datei.
    const row = at?.in === 'drums' && this._drums()[at.row];
    if (row && hits.length && new Set(hits.map((h) => h.id)).size === 1 && row.id !== hits[0].id) for (const h of hits) { h.id = row.id; delete h.own.hitSizes; }
    for (const h of hits) this._putHit(b, h.id, h.s, h.on, h.own);
    const lead = at?.in === 'scale' && hits.filter((h) => h.id === this.scaleFor).sort((x, y) => x.s - y.s);
    if (lead?.length) {
      const up = this.scalePitches[at.row] - Math.round(hitPitch(b, this.scaleFor, lead[0].s));
      for (const h of lead) {
        const pitch = Math.max(PITCH_MIN, Math.min(PITCH_MAX, hitPitch(b, h.id, h.s) + up));
        setHitTune(b, h.id, h.s, cleanTune({ ...b.hitTunes[h.id]?.[h.s], pitch }));
      }
    }
    const fresh = new Set(notes.map(noteKey));
    b.notes = [...b.notes.filter((n) => !fresh.has(noteKey(n))), ...notes];
    if (notes.length) this.curSound = notes[0].sound;
    normalize(b);
    resolveAll(this.song);
    this.noteSel = fresh;
    this.hitSel = new Set(hits.map((h) => hitKey(h.id, h.s)));
    this.render();
    this.onChange();
    this._marksTaken();
    this._showMarked(false);
    this._previewPhrase(this.markedNotes, this.markedHits);
    return true;
  }

  // Was ist markiert, wenn Rückgängig diesen Stand zeigt? Wurde nur Markiertes verschoben, wandert die Markierung mit.
  marksFor(fresh) {
    const follow = (sel, before, after) => {
      const old = new Set(before), now = new Set(after);
      const gone = [...old].filter((k) => !now.has(k)), added = [...now].filter((k) => !old.has(k));
      const moved = gone.length === added.length && gone.every((k) => sel.has(k));
      return new Set([...sel].filter((k) => now.has(k)).concat(moved ? added : []));
    };
    const hits = (b) => Object.entries(b?.pattern ?? {}).flatMap(([id, row]) => row.flatMap((on, s) => (on ? [hitKey(id, s)] : [])));
    return {
      notes: follow(this.noteSel, (this.baustein?.notes ?? []).map(noteKey), fresh.notes.map(noteKey)),
      hits: follow(this.hitSel, hits(this.baustein), hits(fresh)),
    };
  }

  // Der Ton der gewählten Klangfarbe, wenn die Maus an seinem rechten Rand ist.
  _noteEndAt(p, s, cell, x) {
    const end = (n) => Math.min(this.baustein.steps, n.s + n.len);
    const note = this.baustein.notes.find((n) => n.sound === this.curSound && n.p === p && s === Math.ceil(end(n) - 1e-6) - 1);
    if (!note) return null;
    const { right } = cell.getBoundingClientRect(), width = this._cellWidth();
    const off = right - (s + 1 - end(note)) * width - x; // so weit ist die Maus links vom Ende
    return off <= Math.min(12, width * 0.35, (end(note) - note.s) * width * 0.5) && off >= -5 ? note : null;
  }

  // Dasselbe für seinen linken Rand.
  _noteStartAt(p, s, cell, x) {
    const note = this.baustein.notes.find((n) => n.sound === this.curSound && n.p === p && n.s === s);
    const off = x - cell.getBoundingClientRect().left;
    return note && off <= Math.min(10, this._cellWidth() * 0.25 * Math.min(1, note.len)) ? note : null;
  }

  // Bis zu welchem Step kann dieser Ton klingen? Schluss ist, wo dieselbe Tonhöhe neu angeschlagen wird.
  _roomFor(note, p = note.p) {
    return this.baustein.notes.reduce((m, n) => (n !== note && n.sound === note.sound && n.p === p && n.s > note.s ? Math.min(m, n.s) : m), Infinity);
  }

  // Am Rand eines Tons oder einer Klang-Datei gezogen. d: { note oder id, left: am linken Rand, s, und wie er vorher war: len, fit, skip (wie im Baustein gespeichert),
  // part: was dann im Raster zu sehen ist, als fit geschrieben }.
  _startResize(d, x) {
    this.noteResize = { ...d, x, end: d.s + d.len, moved: false };
    this.root.classList.add('resizing');
  }

  // Breite eines Kästchens. Die von langen Tönen reichen links bis an das davor, deshalb nicht direkt gemessen.
  _cellWidth() { return this.gridAt().pitch - COL_GAP; }

  // Das Ende folgt der Maus, auch mitten in einen Step. Nah an einer Step-Grenze rastet es ein, mit Strg oder Alt nicht.
  // Rechts neben dem Raster geht es in gleich breiten Steps weiter.
  _resizeTo(e) {
    const d = this.noteResize, b = this.baustein;
    if (!b || !(d.id ? b.pattern[d.id]?.[d.s] : b.notes.includes(d.note))) { this._stopResize(); return; }
    if (!d.moved && Math.abs(e.clientX - d.x) < 3) return; // nur geklickt
    const cells = this.noteCells[0] || this.drumCells[0], width = this._cellWidth();
    const right = (s) => cells[s].getBoundingClientRect().right;
    if (d.left) {
      // Der Anfang springt von Step zu Step, das Ende bleibt stehen.
      const [min, max] = this._startRoom(d), left = (at) => Math.abs(cells[at].getBoundingClientRect().left - e.clientX);
      let to = min;
      for (let at = min; at <= max; at++) if (left(at) < left(to)) to = at;
      d.moved = true;
      d.last = { clientX: e.clientX };
      if (d.id) this._sizeHit(d.id, d.s, d.end - to, this.fitNow, d, to);
      else this._sizeNotes([d.note], d.end - to, this.fitNow, d, to);
      d.s = to;
      return;
    }
    let s = d.s;
    while (s < b.steps - 1 && right(s) < e.clientX) s++;
    const off = (e.clientX - right(s)) / width;
    let end = s + 1 + (s < b.steps - 1 ? Math.max(-1, off) : off);
    const near = Math.round(end), free = e.ctrlKey || e.altKey || e.metaKey;
    if (!free && Math.abs(end - near) * width <= Math.min(MAGNET, width * 0.3)) end = near;
    // Ragte der Sound schon übers Ende, bleibt das so, bis man ihn wirklich kürzer zieht.
    if (end === b.steps && d.len > b.steps - d.s) end = d.s + d.len;
    d.moved = true;
    d.last = { clientX: e.clientX, ctrlKey: free };
    const len = Math.max(MIN_SEC / stepSeconds(this.song), end - d.s);
    if (d.id) this._sizeHit(d.id, d.s, len, this.fitNow, d);
    else this._sizeNotes([d.note], len, this.fitNow, d);
  }

  // Auf welchen Steps darf der gezogene Sound anfangen? Beim Abschneiden nicht weiter links, als er Anfang hat, und nie auf dem davor oder danach.
  _startRoom({ note, id, s: at, end, len, part, skip = 0 }) {
    const b = this.baustein;
    let min = 0, max = Math.min(b.steps, Math.ceil(end - 1e-3)) - 1;
    if (note) {
      for (const n of b.notes) if (n !== note && n.sound === note.sound && n.p === note.p && n.s < at) min = Math.max(min, Math.ceil(n.s + n.len - 1e-3));
    } else {
      b.pattern[id].forEach((on, s) => {
        if (on && s < at) min = Math.max(min, s + 1);
        if (on && s > at) max = Math.min(max, s - 1);
      });
    }
    if (!this.fitNow) min = Math.max(min, Math.ceil(end - len * (1 + skip / part) - 1e-3));
    return [Math.min(min, max), max];
  }

  // Was vom Sound übrig ist, wenn er statt from.len jetzt len Steps lang ist: { fit, skip }, wie im Baustein gespeichert.
  // Gestaucht steckt alles darin, was vorher zu sehen war. Abgeschnitten läuft er so schnell wie vorher, am linken Rand fehlt dann mehr oder weniger vom Anfang.
  _cutTo(from, len, fit) {
    const part = fit ? from.part : (from.part * len) / from.len;
    return { part, fit: fit || from.fit ? part : 0, skip: (from.skip || 0) + (from.left ? from.part - part : 0) };
  }

  // Wandert der Anfang eines Sounds, ziehen Markierung und offene Regler mit.
  _followStart(id, from, to) {
    const t = this.tuning;
    if (t?.id === id && t.step === from) t.step = to;
  }

  _stopResize() {
    this.noteResize = null;
    this.root.classList.remove('resizing');
  }

  // Neue Länge für Töne. from: beim Ziehen am Rand der Stand davor (siehe _startResize). Dann staucht fit genau das, was vom Ton zu sehen war,
  // und ohne fit läuft ein schon gestauchter weiter so schnell wie vorher. Ohne from geht es um den ganzen Ton in seinem eigenen Tempo.
  // s: neuer Anfang, wenn am linken Rand gezogen wurde.
  _sizeNotes(notes, len, fit, from, s) {
    for (const n of notes) {
      const full = this._fullSec(n);
      if (s !== undefined && s !== n.s) {
        if (this.noteSel.delete(noteKey(n))) this.noteSel.add(noteKey({ ...n, s }));
        this._followStart(n.sound, n.s, s);
        n.s = s;
      }
      n.len = Math.min(len, this._roomFor(n) - n.s);
      delete n.ring; // ab jetzt zählt die Länge, die man sieht
      const now = from ? this._cutTo(from, n.len, fit) : { fit: fit && full, skip: n.skip };
      if (now.fit) n.fit = now.fit; else delete n.fit;
      if (now.skip > 5e-4) n.skip = now.skip; else delete n.skip;
    }
    this._notesChanged(notes);
  }

  // Dasselbe für einen Schlag mit einer Klang-Datei. Abgeschnitten kann er nicht länger werden als die Datei.
  _sizeHit(id, s, len, fit, from, to = s) {
    const b = this.baustein, own = (b.hitSizes[id] ||= {});
    const whole = waveOf(id, hitTune(b, id, s))?.seconds / stepSeconds(this.song);
    const old = own[s], rest = 1 - ((from || old)?.skip || 0); // so viel der Datei ist hinter ihrem Anfang noch da
    let now;
    if (from) {
      // Länger als bis zum Ende der Datei geht nur gestaucht.
      if (!fit && !from.left) len = Math.min(len, (from.len * rest) / from.part);
      now = this._cutTo(from, len, fit);
    } else {
      if (!fit) len = Math.min(len, whole * rest);
      now = { part: len / whole, fit: fit && (old?.fit ?? rest), skip: old?.skip };
    }
    if (!now.fit && !(now.skip > 1e-4) && !(now.part < 1 - 1e-4)) delete own[s];
    else own[s] = { len, ...(now.fit && { fit: now.fit }), ...(now.skip > 1e-4 && { skip: now.skip }) };
    if (to !== s) {
      this._moveHit(id, s, to);
    }
    normalize(b);
    resolveAll(this.song);
    if (to !== s) {
      this._paintHits();
      this._paintTuneHits();
      this._paintFx();
    }
    this._blocksSoon();
    this.onChange();
  }

  // So viele Sekunden dauert der ganze Sound eines Tons. Wurde er schon länger gezogen, zählt das.
  _fullSec(n) { return n.fit || Math.max(n.len * stepSeconds(this.song), (this.fullSec[n.sound] ?? NOTE_SEC) - (n.skip || 0)); }

  // Die Länge im Raster, samt Ausklingen darin.
  _noteText(n) {
    const sec = n.len * stepSeconds(this.song);
    return secondsText(sec) + (n.fit ? ` · ${paceText(n.fit / sec)}` : '');
  }

  // Länge des gewählten Tons (oder Schlags mit einer Klang-Datei) für das Feld „Edit“: { get, set }. undefined, wenn er keine hat.
  _sizeOf(id, step) {
    const b = this.baustein, one = stepSeconds(this.song);
    const text = (steps) => `${String(Math.round(steps * 100) / 100).replace('.', ',')} Steps`;
    if (SYNTH_BY_ID[id]) {
      return {
        get: () => {
          const [n] = this._tunedNotes();
          return n && { sec: n.len * one, fit: !!n.fit, skip: n.skip, text: `${text(n.len)}${n.fit ? ` · ${this._noteText(n).split(' · ')[1]} so schnell` : ''}` };
        },
        set: (sec, fit) => {
          const notes = this._tunedNotes();
          if (!notes.length) return;
          const len = sec === undefined ? notes[0].len : sec / one; // beim Umschalten bleibt der Ton im Raster, wie er ist
          this._sizeNotes(notes, Math.max(MIN_SEC / one, len), fit);
          this._keepSize(notes[0]);
        },
        // Gestaucht passt der Anfang mit in dieselbe Länge, sonst fängt der Ton einfach wieder vorn an.
        whole: () => {
          const notes = this._tunedNotes();
          for (const n of notes) { if (n.fit && n.skip) n.fit += n.skip; delete n.skip; }
          this._notesChanged(notes);
          if (notes.length) this._keepSize(notes[0]);
        },
      };
    }
    const wave = () => waveOf(id, hitTune(b, id, step));
    if (!wave()) return undefined;
    const shown = () => hitWave(this.song, { id, tune: hitTune(b, id, step), size: b.hitSizes[id]?.[step] }), now = () => shown().seconds;
    return {
      get: () => {
        const { speed } = shown(), fit = !!speed;
        return b.pattern[id][step] && { sec: now(), fit, skip: b.hitSizes[id]?.[step]?.skip, text: `${text(now() / one)}${fit ? ` · ${paceText(speed)} so schnell` : ''}` };
      },
      set: (sec = now(), fit) => {
        this._sizeHit(id, step, Math.max(MIN_SEC, sec) / one, fit);
        this._keepHit(id, step);
      },
      whole: () => {
        const size = b.hitSizes[id]?.[step], sec = now();
        if (!size) return;
        if (size.fit) size.fit += size.skip || 0;
        delete size.skip;
        this._sizeHit(id, step, sec / one, !!size.fit);
        this._keepHit(id, step);
      },
    };
  }

  // Stauchen oder abschneiden? Solange Shift gedrückt ist, gilt der andere Modus als eingestellt.
  get fitNow() { return this.fitAtEdge !== !!this.shiftHeld; }

  // Mitten im Ziehen gedrückt oder losgelassen, ändert sich der Sound sofort mit.
  _holdShift(on) {
    if (on === !!this.shiftHeld) return;
    this.shiftHeld = on;
    this._paintSizeModes();
    if (this.noteResize?.last) this._resizeTo(this.noteResize.last);
  }

  _paintSizeModes() {
    for (const btn of this.sizeModes.flatMap((box) => [...box.querySelectorAll('button')])) {
      const on = !!btn.dataset.fit === this.fitNow;
      btn.classList.toggle('on', on);
      btn.setAttribute('aria-pressed', String(on));
    }
  }

  // ---------- Bilder der Sounds im Raster (siehe sound-block.js) ----------
  // Alle Töne der gewählten Klangfarbe und jeder Schlag mit einer Klang-Datei.

  // Gesammelt am Ende der laufenden Änderung, denn sie meldet sich oft an mehreren Stellen.
  _blocksSoon() {
    if (this.blocksDue) return;
    this.blocksDue = true;
    queueMicrotask(() => {
      this.blocksDue = false;
      if (this.baustein) this._paintBlocks();
    });
  }

  _paintBlocks() {
    // Liegt ein Schlag jetzt auf einer Höhe, die in der Tonleiter noch keine Zeile hat, kommt sie dazu. Nicht mitten im Ziehen.
    if (this.scaleFor && !this._held && this.scaleCells.length && [...this._usedPitches()].some((p) => !this.scalePitches.includes(p))) { this._renderDrums(); return; }
    const b = this.baustein, one = stepSeconds(this.song);
    const [atEnd, atStart] = ['at-end', 'at-start'].map((name) => [...this.blocks].find(([, { el }]) => el.classList.contains(name))?.[0]);
    for (const old of this.root.querySelectorAll('.sound-block')) old.remove();
    this.blocks.clear();
    this.hitBlocks.clear();
    this.wanted = new Set(); // Kurven, die jetzt zu sehen sind
    if (this.noteCells.length) for (const n of b.notes) {
      const row = n.sound === this.curSound && this.noteCells[this.pitches.indexOf(n.p)];
      if (!row?.[n.s]) continue;
      const block = soundBlock({ s: n.s, len: n.len, steps: b.steps, text: this._noteText(n), level: noteLevel(n) });
      block.el.classList.toggle('at-end', n === atEnd);
      block.el.classList.toggle('at-start', n === atStart);
      row[n.s].parentElement.appendChild(block.el);
      this.blocks.set(n, block);
      this._shape(n).then(block.draw);
    }
    if (this.noteCells.length) this._paintMarks();
    let files = false;
    this._drums().forEach((inst, i) => {
      const row = this.drumCells[i];
      if (!row || !waveOf(inst.id)) return;
      files = true;
      row.forEach((cell, s) => {
        if (!b.pattern[inst.id][s]) return;
        const tune = hitTune(b, inst.id, s), size = b.hitSizes[inst.id]?.[s];
        const wave = hitWave(this.song, { id: inst.id, tune, size });
        const len = wave.seconds / one, count = pointsFor(len);
        const text = secondsText(wave.seconds) + (wave.speed ? ` · ${paceText(wave.speed)}` : '');
        const { el, draw } = soundBlock({ s, len, steps: b.steps, text });
        draw(Array.from({ length: count }, (_, k) => wave.level((k / count) * wave.seconds, ((k + 1) / count) * wave.seconds)));
        const erase = () => this._set(inst, s, 0, false);
        for (const left of [true, false]) {
          const grip = document.createElement('i');
          grip.className = `sound-block-grip ${left ? 'left' : 'right'}`;
          grip.title = `${inst.name}: ${text}. Ziehen: ${left ? 'vorn abschneiden' : 'kürzer oder länger'}`;
          grip.addEventListener('contextmenu', (e) => this._eraseMenu(e, erase));
          grip.addEventListener('pointerdown', (e) => {
            e.preventDefault();
            grip.releasePointerCapture?.(e.pointerId);
            if (e.button === 2) {
              this._startErase();
              this.paint = 0;
              erase();
            }
            if (e.button) return;
            this._startResize({ id: inst.id, left, s, len, fit: size?.fit, skip: size?.skip, part: size?.fit || (len * one) / waveOf(inst.id, tune).seconds, shift: e.shiftKey }, e.clientX);
          });
          el.appendChild(grip);
        }
        el.style.setProperty('--level', String(Math.min(1, hitLevel(b, inst.id, s))));
        cell.parentElement.appendChild(el);
        this.hitBlocks.set(hitKey(inst.id, s), el);
        this._showHitMark(cell, inst.id, s);
      });
    });
    this.sizeModes[0].hidden = !files;
    this.dock.querySelector('.tune-panel')?.showSize?.();
  }

  // Audio-Kurve eines Tons, einmal ausgerechnet. Immer nur eine zur Zeit, und nicht mehr, wenn sie inzwischen niemand braucht.
  _shape(n) {
    const tune = noteTune(this.baustein, n), dur = Math.round(n.len * stepSeconds(this.song) * 1e4) / 1e4;
    const key = JSON.stringify([sourceOf(n.sound, tune), n.p, dur, n.fit, n.skip]);
    if (!this.shapes.has(key)) {
      if (this.shapes.size > 300) this.shapes.clear();
      const { sound, p, fit, len, skip } = n;
      const shape = (this.shaping || Promise.resolve()).then(() => {
        if (this.wanted.has(key)) return this.sound.noteShape(sound, p, dur, tune, fit, pointsFor(len), skip);
        this.shapes.delete(key);
        return [0];
      });
      this.shaping = shape.catch(() => {});
      this.shapes.set(key, shape);
    }
    this.wanted.add(key);
    return this.shapes.get(key);
  }

  // Eine Klang-Datei ist da oder klingt neu: Kurven und volle Länge der Töne damit stimmen nicht mehr.
  soundLoaded() {
    this.shapes.clear();
    if (!this.baustein || !SYNTH_BY_ID[this.curSound]?.file || !this.noteCells?.length) return;
    this._measure(this.curSound);
    this._blocksSoon();
  }

  // Losgelassen: den Ton in seiner neuen Länge anspielen. Ohne Ziehen war es ein Klick, der den Ton wie überall sonst markiert.
  _endResize(done) {
    const d = this.noteResize;
    this._stopResize();
    const b = this.baustein;
    if (d?.id) {
      if (!done || !b) return;
      const row = this._drums().findIndex((i) => i.id === d.id);
      // Ohne Ziehen war es ein Klick auf das Kästchen unter dem Griff.
      if (!d.moved) {
        const cells = this.drumCells[row];
        const s = cells.findIndex((c) => d.x < c.getBoundingClientRect().right + COL_GAP);
        if (s >= 0) {
          this._pressHit(this._drums()[row], s, d.shift);
          this._endHit();
        }
      } else {
        this._keepHit(d.id, d.s);
        if (!this.player.playing) this._previewHit(d.id, d.s);
      }
      return;
    }
    if (!d || !done || !b?.notes.includes(d.note)) return;
    if (d.moved) this._keepSize(d.note);
    if (!d.moved) this._markNote(d.note, d.shift);
    else if (!this.player.playing) this._previewNotes([d.note]);
  }

  // Wie lange klingt ein Ton dieser Klangfarbe von allein? Kurze Sounds enden früher, gehaltene bekommen die Länge vom Vorhören.
  async _measure(id) {
    const { seconds } = await Sound.wave(id, undefined, this.sound.sampleBuffers);
    // Eine Klang-Datei hat ihre eigene Länge.
    this.fullSec[id] = isFileNote(id) ? seconds : Math.min(NOTE_SEC, seconds / lengthFactor(sourceOf(id).tune));
  }

  // Neue Töne dieser Klangfarbe werden ab jetzt wie dieser: gleich lang, genauso gestaucht und mit demselben Anfang.
  _keepSize({ sound, len, fit, skip }) {
    if (len === this._fullLen(sound) && !fit && !skip) delete this.newSizes[sound];
    else this.newSizes[sound] = { len, ...(fit && { fit }), ...(skip && { skip }) };
    this._paintNewLen();
  }

  // Dasselbe für Schläge mit einer Klang-Datei. Gestaucht hängt die Länge an der Höhe, gemerkt wird sie deshalb wie auf dem Grundton.
  _keepHit(id, s) {
    const b = this.baustein, size = b.hitSizes[id]?.[s];
    if (size) this.newHits[id] = { ...size, ...(size.fit && { len: size.len * Math.pow(2, hitPitch(b, id, s) / 12) }) };
    else delete this.newHits[id];
    this._useDrum(id);
    this._paintNewHit();
  }

  // Auswahl „Neue Schläge“, nur zu sehen, solange sie nicht einfach die volle Länge bekommen.
  _paintNewHit() {
    const id = this.curDrum, size = this.newHits[id], [name, select] = this.newHit.children;
    this.newHit.hidden = !size || !this._drums().some((i) => i.id === id);
    if (this.newHit.hidden) return;
    name.textContent = `Neue Schläge ${INSTRUMENTS.find((i) => i.id === id).name}`;
    const own = new Option(`Wie zuletzt: ${secondsText(size.len * stepSeconds(this.song))}${size.fit ? ' · gestaucht' : ''}`, 'own');
    select.replaceChildren(new Option('Volle Länge', ''), own);
    select.value = 'own';
  }

  // Auswahl „Neue Töne“: volle Länge, ein paar glatte, und die übernommene, wenn sie nicht dabei ist.
  _paintNewLen() {
    const size = this.newSizes[this.curSound], plain = size && !size.fit && !size.skip && NEW_LENGTHS.includes(size.len);
    const options = [new Option('Volle Länge', ''), ...NEW_LENGTHS.map((n) => new Option(n === 1 ? '1 Step' : `${n} Steps`, String(n)))];
    if (size && !plain) options.push(new Option(`Wie zuletzt: ${this._noteText(size)}`, 'own'));
    this.newLen.replaceChildren(...options);
    this.newLen.value = !size ? '' : plain ? String(size.len) : 'own';
  }

  // Volle Länge eines neuen Tons in Steps, aufgerundet, damit nichts abgeschnitten wird.
  _fullLen(id = this.curSound) {
    const sec = 60 / this.song.tempo / STEPS_PER_BEAT;
    return Math.max(1, Math.ceil((this.fullSec[id] ?? NOTE_SEC) / sec - 0.05));
  }

  // Gedrückt im Ton-Raster. Was daraus wird, zeigt sich erst beim Ziehen oder Loslassen.
  _notePress(p, s, e) {
    const note = this._noteAt(p, s);
    if (e.shiftKey) { this._pressBox(e, { note }); return; }
    this._pressSound(e, this.pitches.indexOf(p), s, { p, note });
  }

  // Auf einen Ton oder Schlag gedrückt (on: { note } oder { hit }), oder auf ein leeres Feld im Ton-Raster.
  _pressSound(e, row, s, on) {
    this._stopPhrase();
    this.press = { ...on, s, row, ...this._from(e), pull: dragStart(e.clientX, e.clientY), does: null };
  }

  // Hier fängt vielleicht ein Kasten an. on: { note } oder { hit }, worauf gedrückt wurde. Ohne Ziehen zählt der Klick darauf.
  _pressBox(e, on = {}) {
    this._stopPhrase();
    this.press = { ...on, ...this._from(e), add: e.shiftKey, box: null, does: null };
  }

  // Wo gedrückt wurde. from: dieselbe Stelle im Editor, damit der Anfang des Kastens beim Scrollen bleibt, wo er ist.
  _from(e) {
    const r = this.root.getBoundingClientRect();
    // Seitlich scrollen die Raster für sich: wo standen sie, und wie weit waren sie seitdem?
    const scrolls = new Map([this.drumGrid, this.noteGrid].map((g) => {
      const left = g.parentElement.scrollLeft;
      return [g, { start: left, min: left, max: left }];
    }));
    return { x: e.clientX, y: e.clientY, from: [e.clientX - r.left, e.clientY - r.top], scrolls };
  }

  // So weit sind die Raster seit dem Drücken nach rechts gescrollt.
  _scrolled() {
    const d = this.press, g = d.note || (!d.hit && this.secs.drums.hidden) ? this.noteGrid : this.drumGrid;
    return g.parentElement.scrollLeft - d.scrolls.get(g).start;
  }

  // Beim Ziehen am linken oder rechten Rand scrollen lange Raster mit, solange die Maus dort bleibt.
  _scrollAtEdge(e) {
    this.edgeAt = { clientX: e.clientX, clientY: e.clientY, ctrlKey: e.ctrlKey, altKey: e.altKey, metaKey: e.metaKey };
    this.edgeTimer ??= setInterval(() => {
      const d = this.press, at = this.edgeAt;
      if (!d) { clearInterval(this.edgeTimer); this.edgeTimer = null; return; }
      if (!d.does) return;
      const wraps = [this.drumGrid, this.noteGrid].map((g) => g.parentElement).filter((w) => w.scrollWidth > w.clientWidth);
      if (!wraps.length) return;
      const { left, right } = wraps[0].getBoundingClientRect(), x = at.clientX;
      const deep = x > d.x ? Math.max(0, x - right + EDGE) : Math.min(0, x - left - EDGE); // nur in die Richtung, in die gezogen wird
      if (!deep) return;
      const before = wraps.map((w) => w.scrollLeft);
      for (const w of wraps) w.scrollLeft += Math.sign(deep) * Math.min(24, 6 + Math.abs(deep) / 3);
      if (wraps.some((w, i) => w.scrollLeft !== before[i])) this._pressMove(at);
    }, 30);
  }

  // Neben, über und unter den Kästchen gedrückt: überall, wo nichts anderes zum Anfassen ist. Mit Shift auch auf den Namen und den Volume-Balken.
  _pressOutside(e) {
    if (e.button || e.pointerType === 'touch' || !this.baustein) return;
    const el = e.target;
    const inGrid = el.closest('.ed-sec-drums, .ed-sec-notes');
    if (!inGrid && el !== this.root && !el.matches('.ed-head, .ed-spacer, .ed-add-row, .ed-info')) return;
    if (el.closest('.cell, .sound-block-grip, .fill-grip, input, select')) return;
    if (el.closest('button, label, .level') && !(e.shiftKey && el.closest('.ed-grid'))) return;
    if (el.matches('.ed-grid-wrap') && e.clientY > el.getBoundingClientRect().top + el.clientHeight) return; // Scrollbalken
    e.stopPropagation();
    document.activeElement?.blur();
    this._pressBox(e);
  }

  // Zeile und Step unter der Maus. Neben dem Raster zählt der nächste Rand.
  _spotIn(rows, x, y) {
    const at = (cells, past) => { const i = cells.findIndex(past); return i < 0 ? cells.length - 1 : i; };
    return {
      row: at(rows, ([c]) => y < c.getBoundingClientRect().bottom),
      s: at(rows[0], (c) => x < c.getBoundingClientRect().right),
    };
  }

  _pressMove(e) {
    const d = this.press;
    this._scrollAtEdge(e);
    if (d.fill) {
      if (!d.does && Math.abs(e.clientX - d.x) < 3) return; // nur geklickt
      d.does = 'fill';
      this._fillTo(d.fill, this._spotIn([d.fill.cells], e.clientX, e.clientY).s);
      return;
    }
    if (d.box !== undefined) {
      if (!d.does && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 5) return; // nur beim Klicken gewackelt
      if (!d.does) this._startBox();
      this._boxTo(e.clientX, e.clientY);
      return;
    }
    if (d.note || d.hit) { this._pull(e); return; }
    // Auf einem leeren Feld: Zur Seite entsteht ein Ton, in eine andere Zeile gezogen ein Kasten.
    const { row, s } = this._spotIn(this.noteCells, e.clientX, e.clientY);
    if (!d.does) {
      if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < 5) return; // nur beim Klicken gewackelt
      if (row !== d.row) d.does = 'box';
      else if (s !== d.s) {
        d.does = 'size';
        this.clearMarks();
        d.before = this.baustein.notes;
        this._placeNote(d.p, d.s);
      } else return;
    }
    // Mehr als eine Zeile daneben ist kein Zittern mehr: dann soll es doch ein Kasten werden.
    if (d.does === 'size' && Math.abs(row - d.row) > 1) {
      d.does = 'box';
      this.noteDrag = null;
      this.baustein.notes = d.before;
      this._notesChanged();
    }
    if (d.does === 'size') { this._sizeNew(s); return; }
    this._startBox();
    this._boxTo(e.clientX, e.clientY);
  }

  // Einen Ton oder Schlag ziehen: verschiebt ihn und alles andere Markierte, auch im anderen Raster, mit Strg oder Alt Kopien davon.
  // Es gilt, ob die Taste gerade gedrückt ist. Nach oben und unten geht es nur in dem Raster, in dem man zieht.
  // Gezählt wird ab der Mitte des angefassten Kästchens, und jede Richtung für sich. So rutscht beim Höher-Ziehen nichts aus dem Takt.
  _pull(e) {
    const d = this.press, copy = e.ctrlKey || e.metaKey || e.altKey;
    const cells = d.hit ? this.drumCells : this.noteCells;
    d.at = { clientX: e.clientX, clientY: e.clientY };
    const scrolled = this._scrolled();
    const pulled = d.pull(e.clientX + scrolled, e.clientY);
    const c = cells[d.row][d.s].getBoundingClientRect();
    const to = this._spotIn(cells, e.clientX + scrolled - d.x + (c.left + c.right) / 2, e.clientY - d.y + (c.top + c.bottom) / 2);
    const rows = pulled.y ? to.row - d.row : 0, steps = pulled.x ? to.s - d.s : 0;
    if (!d.does) {
      if (!rows && !steps) return;
      d.does = 'pull';
      const [sel, key] = d.hit ? [this.hitSel, hitKey(d.hit.inst.id, d.s)] : [this.noteSel, noteKey(d.note)];
      if (!sel.has(key)) {
        this.clearMarks();
        sel.add(key);
        if (d.hit) this._paintHits(); else this._paintMarks();
      }
      // Beides fängt beim selben Stand an, deshalb kann man unterwegs hin und her wechseln.
      const notes = this.markedNotes, hits = this.markedHits;
      d.ways = [this._startMoving(notes, hits, true), this._startMoving(notes, hits)].map((move) => ({ move, ...move.by }));
    }
    const way = d.ways[copy ? 0 : 1], turned = !!d.move && d.move !== way.move;
    d.move = way.move;
    this._showPull(copy ? 'copying' : 'moving');
    this._moveBy(way.move, {
      rows: way.rows + (d.hit ? 0 : rows), drums: way.drums + (d.hit ? rows : 0), steps: way.steps + steps,
    }, turned);
  }

  // Mauszeiger beim Ziehen: 'moving', 'copying' oder keiner.
  _showPull(how) {
    for (const g of [this.drumGrid, this.noteGrid]) for (const c of ['moving', 'copying']) g.classList.toggle(c, c === how);
  }

  _endPress(done) {
    const d = this.press;
    if (!d) return;
    const drawn = this.noteDrag?.note;
    this.press = null;
    this.noteDrag = null;
    this._showPull();
    d.box?.remove();
    this.root.classList.remove('filling');
    if (!done || !this.baustein) return;
    if (d.fill) { if (d.does) this._endFill(d.fill); return; }
    if (d.does === 'box' || d.does === 'pull') {
      if (this.markedNotes.length || this.markedHits.length) this._marksTaken();
      this._retune();
      this._showMarked(false);
      if (d.does === 'pull' && !d.move.heard) this._previewPhrase(this.markedNotes, this.markedHits); // nur zur Seite gezogen, das war bisher still
    } else if (d.does === 'size') {
      this._keepSize(drawn);
      if (!this.player.playing) this._previewNotes([drawn]);
      this._follow(() => this.noteSel.add(noteKey(drawn)));
      this._paintMarks();
    } else if (d.note) this._markNote(d.note, d.add);
    else if (d.hit) this._markHit(d.hit.inst, d.hit.s, d.add);
    else if (d.box === null) { if (!d.add) this.dropMarks(); } // Klick daneben
    else {
      this.clearMarks();
      const note = this._placeNote(d.p, d.s);
      this.noteDrag = null;
      if (!this.player.playing) this._previewNotes([note]);
      this._follow(() => this.noteSel.add(noteKey(note)));
      this._paintMarks();
    }
  }

  _placeNote(p, s) {
    const note = { s, p, len: this._fullLen(), ...this.newSizes[this.curSound], sound: this.curSound };
    this.baustein.notes = [...this.baustein.notes, note];
    this.noteDrag = { note };
    this._notesChanged();
    return note;
  }

  // Den neuen Ton bis zu diesem Step ziehen.
  _sizeNew(s) {
    const { note } = this.noteDrag;
    const len = Math.min(Math.max(1, s - note.s + 1), this._roomFor(note) - note.s);
    if (len === note.len) return;
    if (note.fit) note.fit *= len / note.len; // gestaucht bleibt er so schnell, wie er ist
    note.len = len;
    this._notesChanged();
  }

  // ---------- Töne markieren und verschieben ----------

  _startBox() {
    const d = this.press;
    d.does = 'box';
    if (!d.add) this.clearMarks();
    d.base = { notes: this.noteSel, hits: this.hitSel };
    d.box = document.createElement('div');
    d.box.className = 'note-box';
    this.root.appendChild(d.box);
  }

  // Kasten bis zur Maus aufziehen. Markiert ist jeder Ton der gewählten Klangfarbe und jeder Schlag, den er trifft.
  // Eine Zeile zählt erst ab ihrer Mitte. So kommt ein langer Ton direkt daneben nicht aus Versehen mit.
  // Streift der Kasten nur Zeilen, zählt die, die er am meisten trifft. Sonst wäre eine einzelne schwer zu erwischen.
  _boxTo(x, y) {
    const d = this.press, b = this.baustein;
    const r = this.root.getBoundingClientRect(), [sx, sy] = [d.from[0] + r.left - this._scrolled(), d.from[1] + r.top];
    const [left, right, top, bottom] = [Math.min(sx, x), Math.max(sx, x), Math.min(sy, y), Math.max(sy, y)];
    Object.assign(d.box.style, { left: left + 'px', top: top + 'px', width: right - left + 'px', height: bottom - top + 'px' });
    const rows = [...this.drumCells, ...this.noteCells].map((cells) => {
      const c = cells[0].getBoundingClientRect(), middle = (c.top + c.bottom) / 2;
      return { cells, full: (top <= middle && bottom >= middle) || (top >= c.top && bottom <= c.bottom), touch: Math.min(bottom, c.bottom) - Math.max(top, c.top) };
    });
    const most = Math.max(0, ...rows.map((row) => row.touch));
    const hit = rows.some((row) => row.full) ? rows.filter((row) => row.full) : rows.filter((row) => most && row.touch === most);
    const inRow = (cells) => hit.some((row) => row.cells === cells);
    // Lange Raster scrollen seitlich: was seit dem Drücken nicht zu sehen war, wird auch nicht markiert.
    for (const [grid, at] of d.scrolls) {
      at.min = Math.min(at.min, grid.parentElement.scrollLeft);
      at.max = Math.max(at.max, grid.parentElement.scrollLeft);
    }
    const inside = (grid, from, to) => {
      const w = grid.parentElement.getBoundingClientRect(), at = d.scrolls.get(grid), now = grid.parentElement.scrollLeft;
      return from < Math.min(right, w.right + at.max - now) && to > Math.max(left, w.left + at.min - now);
    };
    const width = this._cellWidth(), edge = (cells, s) => cells[s].getBoundingClientRect().right;
    const notes = this.noteCells.flatMap((cells, i) => (inRow(cells) ? b.notes.filter((n) => {
      if (n.sound !== this.curSound || n.p !== this.pitches[i]) return false;
      const end = Math.min(b.steps, n.s + n.len), last = Math.ceil(end) - 1;
      return inside(this.noteGrid, edge(cells, n.s) - width, edge(cells, last) - (last + 1 - end) * width);
    }) : []));
    const drums = this._drums();
    const hits = this.drumCells.flatMap((cells, i) => (inRow(cells) ? cells.flatMap((c, s) => (
      b.pattern[drums[i].id][s] && inside(this.drumGrid, edge(cells, s) - width, edge(cells, s)) ? [hitKey(drums[i].id, s)] : [])) : []));
    this.noteSel = new Set([...d.base.notes, ...notes.map(noteKey)]);
    this.hitSel = new Set([...d.base.hits, ...hits]);
    if (this.noteCells.length) this._paintMarks();
    this.drumCells.forEach((cells, i) => cells.forEach((c, s) => this._showHitMark(c, drums[i].id, s)));
  }

  // Fängt das Verschieben (oder Kopieren) dieser Töne und Schläge an, oder macht weiter, wenn seit dem letzten Mal nichts anderes passiert ist.
  // Gerechnet wird immer vom Anfang aus. So kommt ein anderer Ton, über den man nur hinweg schiebt, wieder zum Vorschein.
  _startMoving(notes, hits, copy = false) {
    const old = this.lastMove, b = this.baustein;
    const keys = this._keysOf(notes, hits.map((h) => ({ id: h.inst.id, s: h.s })));
    if (!copy && old && old.pitches.join() === this.pitches.join() && old.keys === keys && old.after === this._soundsText()) return old;
    const { pattern } = b;
    const drums = structuredClone(only(b, ['pattern', ...HIT_KEYS])); // das Drum-Raster ohne die Schläge, die wandern
    const order = this._drums().map((i) => i.id);
    const m = {
      pitches: this.pitches, notes, copy, drums, order,
      rest: copy ? b.notes : b.notes.filter((n) => !notes.includes(n)),
      at: notes.map((n) => this.pitches.indexOf(n.p)),
      // Was zu einem Schlag gehört, kommt mit.
      hits: hits.map(({ inst: { id }, s }) => structuredClone({ id, s, row: order.indexOf(id), on: pattern[id][s], own: Object.fromEntries(HIT_KEYS.map((key) => [key, b[key][id]?.[s]])) })),
      by: { rows: 0, drums: 0, steps: 0 },
    };
    if (!copy) for (const h of m.hits) this._putHit(drums, h.id, h.s, 0, {});
    if (!copy) this.lastMove = m;
    return m;
  }

  _keysOf(notes, hits) { return [...notes.map(noteKey), ...hits.map((h) => hitKey(h.id, h.s))].sort().join(); }

  _soundsText() {
    return JSON.stringify(only(this.baustein, ['notes', 'pattern', ...HIT_KEYS]));
  }

  // Einen Schlag mit seinen eigenen Reglern, Effekten und seiner Länge eintragen. Was dort vorher galt, ist weg.
  _putHit(drums, id, s, on, own) {
    drums.pattern[id][s] = on;
    for (const what of HIT_KEYS) {
      if (own[what] !== undefined) (drums[what][id] ||= {})[s] = structuredClone(own[what]);
      else delete drums[what][id]?.[s];
    }
  }

  // Alles so viele Steps nach rechts, Töne so viele Zeilen (rows) und Schläge so viele Drums (drums) nach unten, gezählt vom Anfang.
  // Minus = nach links und oben. again: auch dann neu hinlegen, wenn sich an der Stelle nichts geändert hat.
  // Am Rand bleiben alle stehen, damit die Abstände gleich bleiben. Markiert ist danach das Verschobene oder die Kopien.
  _moveBy(m, { rows, drums, steps }, again = false) {
    const b = this.baustein;
    const within = (at, by, size) => (at.length ? Math.max(-Math.min(...at), Math.min(by, size - 1 - Math.max(...at))) : 0);
    rows = within(m.at, rows, m.pitches.length);
    drums = within(m.hits.map((h) => h.row), drums, m.order.length);
    steps = within([...m.notes, ...m.hits].map((x) => x.s), steps, b.steps);
    const old = m.by;
    if (rows === old.rows && drums === old.drums && steps === old.steps && !again) return;
    const moved = m.notes.map((n, i) => ({ ...n, p: m.pitches[m.at[i] + rows], s: n.s + steps }));
    // Die eigene Länge gehört zur Klang-Datei, auf einem anderen Sound passt sie nicht.
    const hits = m.hits.map((h) => ({ ...h, id: m.order[h.row + drums], s: h.s + steps, own: drums ? { ...h.own, hitSizes: undefined } : h.own }));
    // Die Regler „Edit“ bleiben beim selben Ton oder Schlag. Offen sind sie nur, wenn einer allein markiert ist.
    const t = this.tuning;
    if (t && t.step !== null && moved.length + hits.length === 1) {
      if (moved.length && t.id === this.curSound && this.noteSel.has(noteKey({ s: t.step, p: t.p, sound: t.id }))) {
        t.step = moved[0].s;
        t.p = moved[0].p;
      } else if (hits.length && this.hitSel.has(hitKey(t.id, t.step))) {
        this.retune ||= t.id !== hits[0].id;
        t.step = hits[0].s;
        t.id = hits[0].id;
      }
    }
    m.heard = (rows !== old.rows || drums !== old.drums) && !again;
    m.by = { rows, drums, steps };
    this.noteSel = new Set(moved.map(noteKey));
    this.hitSel = new Set(hits.map((h) => hitKey(h.id, h.s)));
    const home = m.copy && !rows && !drums && !steps;
    if (hits.length) {
      const now = structuredClone(m.drums);
      if (!home) for (const h of hits) this._putHit(now, h.id, h.s, h.on, h.own); // auf demselben Platz gewinnt der verschobene
      Object.assign(b, now);
      normalize(b);
      this._paintHits();
    }
    if (moved.length) {
      b.notes = home ? m.rest : [...m.rest, ...moved];
      this._notesChanged();
    } else {
      resolveAll(this.song);
      this._blocksSoon();
      this._paintTuneHits();
      this._paintFx();
      this.onChange();
    }
    m.keys = this._keysOf(moved, hits);
    m.after = this._soundsText();
    if (m.heard) this._previewPhrase(this.markedNotes, this.markedHits);
  }

  _paintHits() {
    this._drums().forEach((inst, i) => this.drumCells[i]?.forEach((cell, s) => this._paintHit(cell, inst.id, s)));
  }

  // Der Schlag, dem die Regler gehören, ist auf einer anderen Drum gelandet: Name und Farbe im Feld neu zeichnen.
  _retune() {
    if (this.retune && this.tuning) this._renderTuned();
    this.retune = false;
  }

  // ---------- Muster weiterziehen ----------
  // Ein kleiner Griff rechts unten am letzten Schlag führt das Muster nach rechts weiter (Abstand siehe pattern-fill.js).
  // Er gehört zu allem Markierten, auch über mehrere Drums und Töne. An einer Drum-Zeile ohne Markiertes erscheint er,
  // sobald die Maus darüber ist, und gilt für die ganze Zeile. Doppelklick füllt bis zum Ende.
  // Ein einzelner markierter Schlag oder Ton ist kein Muster: Bei offenen Reglern ist das immer der zuletzt gesetzte.
  // Dann zählt die ganze Zeile, bei Bass und Synth alle Töne der Klangfarbe.
  // Was schon da ist, bleibt. Nur auf demselben Step gewinnt die Kopie, wie beim Verschieben.

  _gripsSoon() {
    if (this.gripsDue) return;
    this.gripsDue = true;
    queueMicrotask(() => {
      this.gripsDue = false;
      if (this.baustein) { this._paintGrips(); this._openHitBlock(); }
    });
  }

  // Kurve, Sekunden und Griffe zeigt nur die Klang-Datei, die allein ausgewählt ist. Alle anderen sind einfache Kästchen mit einer Linie darunter,
  // so lang, wie sie klingen. Sonst sieht man nicht mehr, welche Steps frei sind.
  _openHitBlock() {
    const hits = this.markedHits, one = hits.length === 1 && !this.markedNotes.length && hitKey(hits[0].inst.id, hits[0].s);
    for (const [key, el] of this.hitBlocks) el.classList.toggle('open', key === one);
  }

  _paintGrips() {
    for (const old of this.root.querySelectorAll('.fill-grip')) old.remove();
    const hits = this.markedHits, notes = this.markedNotes, b = this.baustein;
    const several = hits.length + notes.length > 1;
    if (several) this._addGrip(hits, notes, true);
    else if (notes.length) this._addGrip([], b.notes.filter((n) => n.sound === this.curSound), false);
    const rows = new Set([this.overDrum]);
    for (const h of hits) if (several) rows.delete(h.inst.id); else rows.add(h.inst.id);
    this._drums().forEach((inst, i) => {
      if (!rows.has(inst.id) || !this.drumCells[i]) return;
      const row = this.drumCells[i].flatMap((cell, s) => (b.pattern[inst.id][s] ? [{ inst, s, cell }] : []));
      if (row.length) this._addGrip(row, [], false);
    });
  }

  _addGrip(hits, notes, marked) {
    const b = this.baustein;
    const items = [
      ...hits.map(({ inst: { id }, s }) => {
        const own = Object.fromEntries(HIT_KEYS.map((key) => [key, b[key][id]?.[s]]));
        return { s, lane: id, look: JSON.stringify(own), hit: { id, on: b.pattern[id][s], own } };
      }),
      ...notes.map((n) => {
        const { s, p, len, sound, ...look } = n;
        return { s, lane: `${sound}|${p}`, look: JSON.stringify(look), len, own: len !== this._fullLen(sound), note: n };
      }),
    ];
    const step = patternStep(items);
    if (!patternCopies(items, step, b.steps - 1).length) return; // rechts ist kein Platz mehr
    const last = items.reduce((a, x) => (x.s >= a.s ? x : a));
    const cells = last.note ? this.noteCells[this.pitches.indexOf(last.note.p)] : this.drumCells[this._drums().findIndex((i) => i.id === last.hit.id)];
    if (!cells) return;
    const grip = document.createElement('i');
    grip.className = 'fill-grip';
    grip.style.gridColumn = `${stepColumn(last.s)} / ${stepColumn(last.s) + 1}`;
    grip.title = `Nach rechts ziehen: ${marked ? 'Auswahl' : notes.length ? 'alle Töne dieser Klangfarbe' : 'Muster dieser Zeile'} weiterführen, alle ${step} Steps. Doppelklick: bis zum Ende`;
    const start = () => ({ items, step, marked, cells, count: 0, notes: b.notes, drums: structuredClone(only(b, ['pattern', ...HIT_KEYS])) });
    grip.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      grip.releasePointerCapture?.(e.pointerId);
      if (e.button) return;
      this._stopPhrase();
      this.press = { ...this._from(e), fill: start(), does: null };
      this.root.classList.add('filling');
    });
    grip.addEventListener('contextmenu', (e) => e.preventDefault());
    grip.addEventListener('dblclick', () => {
      const fill = start();
      this._fillTo(fill, b.steps - 1);
      this._endFill(fill);
    });
    cells[0].parentElement.appendChild(grip);
  }

  // Muster bis zu diesem Step weiterführen. Gerechnet wird immer vom Anfang aus, zurückziehen nimmt also wieder weg.
  _fillTo(f, to) {
    const b = this.baustein, copies = patternCopies(f.items, f.step, to);
    if (copies.length === f.count) return;
    f.count = copies.length;
    const all = [...f.items.map((item) => ({ item, s: item.s })), ...copies];
    if (f.marked) {
      this.noteSel = new Set(all.flatMap(({ item, s }) => (item.note ? [noteKey({ ...item.note, s })] : [])));
      this.hitSel = new Set(all.flatMap(({ item, s }) => (item.hit ? [hitKey(item.hit.id, s)] : [])));
    }
    const now = structuredClone(f.drums);
    for (const { item: { hit }, s } of copies) if (hit) this._putHit(now, hit.id, s, hit.on, hit.own);
    Object.assign(b, now);
    normalize(b);
    this._paintHits();
    if (f.items.some((x) => x.note)) {
      b.notes = [...f.notes, ...copies.flatMap(({ item: { note }, s }) => (note ? [{ ...structuredClone(note), s }] : []))];
      this._notesChanged();
    } else {
      resolveAll(this.song);
      this._paintFx();
      this.onChange();
    }
    this._blocksSoon();
    this._paintTuneHits();
  }

  _endFill(f) {
    if (f.marked) this._marksTaken();
    else if (f.items[0].hit) this._useDrum(f.items[0].hit.id);
    this._showMarked(false);
    this._gripsSoon();
  }

  // Pfeiltasten: die markierten Töne eine Zeile höher (-1) oder tiefer (1). Sind nur Schläge markiert, wandern sie auf die nächste Drum.
  // false = nichts markiert.
  nudgeMarked(by) {
    const notes = this.markedNotes, hits = this.markedHits;
    if (!notes.length && !hits.length) return false;
    if (this.press) return true;
    const m = this._startMoving(notes, hits), what = notes.length ? 'rows' : 'drums';
    this._moveBy(m, { ...m.by, [what]: m.by[what] + by });
    this._retune();
    return true;
  }

  // Töne und Schläge in ihrem Rhythmus anspielen. Beim nächsten Verschieben fängt es von vorn an. Läuft schon etwas, hört man sie dort.
  _previewPhrase(notes, hits = []) {
    this._stopPhrase();
    if (this.player.playing) return;
    const ms = 60000 / this.song.tempo / STEPS_PER_BEAT;
    const starts = new Set([...notes, ...hits].map((x) => x.s)), from = Math.min(...starts);
    for (const s of starts) {
      const play = () => {
        if (this.player.playing) return;
        this._previewNotes(notes.filter((n) => n.s === s));
        for (const h of hits) if (h.s === s) this._previewHit(h.inst.id, s);
      };
      if (s === from) play(); else this.phrase.push(setTimeout(play, (s - from) * ms));
    }
  }

  _stopPhrase() {
    this.phrase?.forEach(clearTimeout);
    this.phrase = [];
  }

  // kept: Töne, an denen gerade weitergearbeitet wird. Ihre Objekte bleiben dieselben, damit z. B. das Weiterziehen klappt.
  _notesChanged(kept = [(this.noteDrag || this.noteResize)?.note]) {
    const b = this.baustein;
    b.notes = cleanNotes(b.notes, b.steps);
    for (const keep of kept) {
      const same = keep && b.notes.find((n) => n.s === keep.s && n.p === keep.p && n.sound === keep.sound);
      if (same) { Object.assign(keep, same); b.notes[b.notes.indexOf(same)] = keep; }
    }
    resolveAll(this.song);
    this._paintNotes();
    for (const btn of this.root.querySelectorAll('.ed-sound')) btn.classList.toggle('used', b.notes.some((n) => n.sound === btn.dataset.sound));
    this._renderHeader();
    this.onChange();
  }

  // Gesetzte Töne zusammen anspielen, so wie sie im Baustein klingen.
  _previewNotes(notes) {
    const b = this.baustein;
    for (const n of notes) this._previewNote(n.p, n.len, noteLevel(n), noteTune(b, n), this._live(noteFx(b, n)), n.sound, n.fit, n.skip);
  }

  _previewNote(p, steps, level = 1, tune = this.baustein.tunes[this.curSound], fx = this._startFx(), id = this.curSound, fit = undefined, skip = undefined) {
    const sec = 60 / this.song.tempo / STEPS_PER_BEAT;
    this.sound.playNote(id, p, steps * sec, undefined, level * soundLevel(this.baustein, id), tune, fx, undefined, fit, skip);
  }

  // Einen gesetzten Schlag anspielen, so wie er im Baustein klingt.
  _previewHit(id, s) {
    const b = this.baustein, size = b.hitSizes[id]?.[s];
    const sec = size && size.len * stepSeconds(this.song);
    this.sound.play(id, undefined, hitLevel(b, id, s), hitTune(b, id, s), this._live(hitFx(b, id, s)), size && size.fit !== 1 ? this.sound.now + sec : undefined, 0, size?.fit && sec / size.fit, size?.skip);
  }

  _set(inst, s, v, audible) {
    const b = this.baustein;
    const cell = this.drumCells[this._drums().findIndex((i) => i.id === inst.id)][s]; // das Raster kann inzwischen neu gezeichnet sein
    if (b.pattern[inst.id][s] === v) return;
    b.pattern[inst.id][s] = v;
    const size = v && this.newHits[inst.id];
    if (size) (b.hitSizes[inst.id] ||= {})[s] = { ...size };
    if (v && audible && !this.player.playing) {
      if (size) this._previewHit(inst.id, s); else this.sound.play(inst.id, undefined, 1, b.tunes[inst.id], this._startFx());
    }
    normalize(b);
    this._paintHit(cell, inst.id, s);
    this._blocksSoon();
    if (this.tuning?.id === inst.id) this._paintTuneHits();
    this._paintFx();
    this.onChange();
  }

  _changed(regrid) {
    normalize(this.baustein);
    if (regrid) this.render();
    else {
      this._renderHeader();
      this.picker.value = this.baustein.color;
      for (const sw of this.root.querySelectorAll('.swatch')) sw.classList.toggle('on', sw.dataset.color === this.baustein.color);
    }
    this.onChange();
  }

  // Auswahlliste "Überall ersetzen durch…". Bausteine, die diesen enthalten, fehlen,
  // sonst würde ein Baustein sich selbst enthalten.
  _renderReplace() {
    const sel = this.replaceSelect;
    if (document.activeElement === sel) return;
    sel.innerHTML = '';
    sel.add(new Option('⇄ Überall ersetzen durch…', ''));
    for (const id of replaceCandidates(this.song, this.id)) {
      const b = this.song.bausteine[id];
      sel.add(coloredOption(b, id));
    }
    sel.value = '';
  }

  _replace(newId) {
    if (!newId) return;
    const n = replaceBaustein(this.song, this.id, newId);
    const nb = this.song.bausteine[newId];
    this.flash = n
      ? `✓ ${n} ${n === 1 ? 'Stelle nutzt' : 'Stellen nutzen'} jetzt ${nb.name}.`
      : 'Dieser Baustein kam nirgends vor, es gab nichts zu ersetzen.';
    this.replaceSelect.blur();
    this.onChange();
    this._renderHeader();
  }

  _delete() {
    if (!this.confirmDelete) {
      this.confirmDelete = true;
      this._renderHeader();
      clearTimeout(this._delTimer);
      this._delTimer = setTimeout(() => { this.confirmDelete = false; if (this.id) this._renderHeader(); }, 3000);
      return;
    }
    this.confirmDelete = false;
    const id = this.id;
    this.close();
    deleteBaustein(this.song, id);
    this.onChange();
  }

  updatePlayButton() {
    const on = this.player.mode === 'baustein' && this.player.bausteinId === this.id;
    const beat = this.startAt / STEPS_PER_BEAT;
    this.playBtn.textContent = on ? '■ Stopp' : beat ? `► Ab ${posText(beat)}` : this.loopSteps() ? `► ${barsText(this.loop)}` : '► Anhören';
    this.playBtn.classList.toggle('active', on);
    if (this.fx) this.fx.playBtn.textContent = this.playBtn.textContent;
  }

  // Laufende Spalte hervorheben (-1 = keine).
  setPlayStep(step) {
    if (step === this.lastStep) return;
    if (this.kbHead && this.baustein && !this.secs.parts.hidden) {
      this.kbHead.hidden = step < 0;
      this.kbHead.style.left = (step / this.baustein.steps) * 100 + '%';
    }
    if (this.baustein) {
      const head = this.fxView.querySelector('.ed-fxview-head');
      head.hidden = step < 0;
      head.style.left = (step / this.baustein.steps) * 100 + '%';
    }
    for (const row of [...this.drumCells, ...this.scaleCells, this.hitLevelCells, ...this.noteCells, this.levelCells, ...(this.fx?.cells || []), ...(this.chain?.laneCells.length ? [this.chain.laneCells] : [])]) {
      if (this.lastStep >= 0 && row[this.lastStep]) row[this.lastStep].classList.remove('now');
      if (step >= 0 && row[step]) row[step].classList.add('now');
    }
    this.lastStep = step;
  }

  // ---------- Kombi: kleine Zeitleiste aus anderen Bausteinen ----------

  _renderKombi() {
    const b = this.baustein;
    const bars = b.bars;
    const lenBeats = b.steps / STEPS_PER_BEAT;
    const lanes = Math.max(2, ...b.children.map((c) => c.lane + 2));
    this.kombi.style.setProperty('--bars', bars);
    this.kombi.style.setProperty('--beats', lenBeats);

    this.kbRuler.innerHTML = '';
    // Takte groß, Beats als Takt.Beat (solange Platz ist)
    const showBeats = bars <= 4;
    for (let beat = 0; beat < lenBeats; beat++) {
      const isBar = beat % BEATS_PER_BAR === 0;
      if (!isBar && !showBeats) continue;
      const n = document.createElement('span');
      const bar = Math.floor(beat / BEATS_PER_BAR) + 1;
      n.textContent = isBar ? (beat === 0 ? `Takt ${bar}` : String(bar)) : `${bar}.${(beat % BEATS_PER_BAR) + 1}`;
      n.className = isBar ? 'bar' : 'beat';
      n.title = `${posText(beat)} · Klick: ab hier anhören`;
      n.style.left = (beat / lenBeats) * 100 + '%';
      this.kbRuler.appendChild(n);
    }

    const L = this.kbLanes;
    L.innerHTML = '';
    L.style.height = lanes * LANE_H + 'px';
    for (let i = 0; i < lanes; i++) {
      const lane = document.createElement('div');
      lane.className = 'kb-lane';
      lane.style.top = i * LANE_H + 'px';
      L.appendChild(lane);
    }
    const width = L.clientWidth;
    this.childEls = new Map();
    b.children.forEach((c) => {
      const cb = this.song.bausteine[c.baustein];
      if (!cb) return;
      const el = document.createElement('div');
      el.className = 'kb-child';
      el.style.setProperty('--c', cb.color);
      el.title = this._childTitle(c, cb);
      this._placeChild(el, c, cb, lenBeats);
      const label = document.createElement('span');
      label.className = 'kb-label';
      this._fillLabel(label, c, cb);
      const canvas = document.createElement('canvas');
      el.append(label, canvas);
      const w = Math.max(1, (placeBeats(this.song, c) / lenBeats) * width - 2);
      if (width) drawPreview(canvas, this.song, cb, w, LANE_H - 26, this.view, volumeOf(c));
      // Griffe zum Aufziehen, nur an den äußeren Enden einer Reihe gleicher Teile.
      for (const dir of [-1, 1]) {
        if (twinOf(this.song, b.children, c, dir)) continue;
        const grip = document.createElement('div');
        grip.className = `kb-grip ${dir < 0 ? 'left' : 'right'}`;
        grip.addEventListener('pointerdown', (e) => this._startFill(e, c, dir));
        el.appendChild(grip);
      }
      this.childEls.set(c, el);
      el.addEventListener('pointerdown', (e) => this._startMove(e, c, el));
      // Ein Doppelklick auf eine freie Stelle hat das Teil gerade erst gesetzt und soll es nicht gleich öffnen.
      el.addEventListener('dblclick', (e) => { if (e.timeStamp - this.placedAt > 600) this._goto(c.baustein, [...this.back, this.id]); });
      el.addEventListener('contextmenu', (e) => { e.preventDefault(); this._removeChild(c); });
      el.addEventListener('pointerenter', () => { this.hoverChild = c; });
      el.addEventListener('pointerleave', () => { if (this.hoverChild === c) this.hoverChild = null; });
      L.appendChild(el);
    });

    this.kbGhost = document.createElement('div');
    this.kbGhost.className = 'kb-ghost';
    this.kbGhost.hidden = true;
    this.kbHead = document.createElement('div');
    this.kbHead.className = 'kb-head';
    this.kbHead.hidden = this.lastStep < 0;
    if (this.lastStep >= 0) this.kbHead.style.left = (this.lastStep / b.steps) * 100 + '%';
    L.append(this.kbGhost, this.kbHead);
    this.partAdd.innerHTML = '';
    this.partAdd.add(new Option('＋ Baustein…', ''));
    for (const id of replaceCandidates(this.song, this.id)) this.partAdd.add(coloredOption(this.song.bausteine[id], id));
    this.partsHide.hidden = b.children.length > 0;
    this._renderKombiTip();
    this._paintChildSel();
    this._shade(this.kbRuler);
    this._paintStart();
  }

  _renderKombiTip() {
    const brush = this._brush();
    this.partTip.textContent = brush
      ? `Klick auf eine freie Stelle setzt „${this.song.bausteine[brush.baustein].name}“ noch einmal`
      : 'Hier auswählen oder aus der Bibliothek hineinziehen';
  }

  // Auswahl zeigen, ohne die Teile neu zu bauen (sonst würde der Doppelklick nicht mehr ankommen).
  _paintChildSel() {
    for (const c of this.childSel) if (!this.childEls.has(c)) this.childSel.delete(c);
    for (const [c, el] of this.childEls) el.classList.toggle('sel', this.childSel.has(c));
    const sel = [...this.childSel];
    if (sel.length) {
      this.clearMarks();
      this.onSelectParts();
    }
    this.kbProps.hidden = !sel.length;
    if (!sel.length) return;
    const cb = this.song.bausteine[sel[0].baustein];
    this.kbPropsName.textContent = sel.length === 1 ? `${cb.name}, nur diese Stelle:` : `${sel.length} Stellen:`;
    this.childProps.update();
  }

  _selectChild(c, add) {
    const had = this.childSel.has(c);
    if (!add) this.childSel.clear();
    if (add && had) this.childSel.delete(c); else this.childSel.add(c);
    this.brush = c;
    this._renderKombiTip();
    this._paintChildSel();
  }

  // Anderen Baustein öffnen und dabei merken, wie man zurückkommt.
  _goto(id, stack) {
    this.onOpen(id);
    this.back = stack;
    this.render();
  }

  _childLabel(c, cb) {
    return `${cb.name} · ${lengthText(cb.steps / speedOf(c))} · ab ${posText(c.start)}`;
  }

  // Zeichen für veränderte Werte stehen ganz vorn, damit man sie auch bei kurzen Teilen sieht.
  _fillLabel(label, c, cb) {
    label.textContent = this._childLabel(c, cb);
    const badges = badgesOf(c);
    if (!badges.length) return;
    const tag = document.createElement('span');
    tag.className = 'kb-badge';
    // Zu schmal für alle Zeichen? Dann nur das erste, statt mitten in der Zahl abzuschneiden.
    const w = placeBeats(this.song, c) / (this.baustein.steps / STEPS_PER_BEAT) * this.kbLanes.clientWidth;
    tag.textContent = w < 100 ? badges[0] : badges.join('  ');
    label.prepend(tag);
  }

  _childTitle(c, cb) {
    const lenBeats = this.baustein.steps / STEPS_PER_BEAT;
    const end = c.start + placeBeats(this.song, c);
    const props = badgesOf(c).length ? `\nNur hier: ${badgesOf(c).join(' · ')}` : '';
    const cut = end > lenBeats + 1e-6
      ? `\nRagt ${distText(end - lenBeats)} über das Ende hinaus, das wird abgeschnitten.` : '';
    return `${cb.name}\nLänge: ${lengthFull(placeSteps(this.song, c))}${props}\nStart: ${posText(c.start)}${cut}\nKlick: Lautstärke und Tempo · Ziehen: verschieben · Linken oder rechten Rand ziehen: duplizieren · Doppelklick: bearbeiten · Rechtsklick: entfernen`;
  }

  _placeChild(el, c, cb, lenBeats) {
    el.style.left = (c.start / lenBeats) * 100 + '%';
    // Was über das Ende des Bausteins hinausragt, wird abgeschnitten (klingt auch nicht).
    const beats = cb.steps / speedOf(c) / STEPS_PER_BEAT;
    const shown = Math.min(beats, lenBeats - c.start);
    el.style.width = `calc(${(shown / lenBeats) * 100}% - 2px)`;
    el.classList.toggle('cut', shown < beats - 1e-6);
    el.style.top = c.lane * LANE_H + 4 + 'px';
    el.style.height = LANE_H - 8 + 'px';
  }

  _bindKombi() {
    this._onRuler(this.kbRuler, (e) => {
      const r = this.kbRuler.getBoundingClientRect(), { steps } = this.baustein;
      return Math.max(0, Math.min(steps - 1, Math.floor(((e.clientX - r.left) / r.width) * steps)));
    });
    const L = this.kbLanes;
    this.placedAt = -Infinity;
    this.mouse = null; // { x, y } auf dem Bildschirm, solange die Maus über den Reihen steht
    let down = null;   // hier wurde auf eine freie Stelle gedrückt
    const isFree = (e) => !this.moving && !e.target.closest('.kb-child');
    // Klick auf eine freie Stelle: das zuletzt benutzte Teil dort noch einmal setzen. Vorher zeigt ein Umriss, wohin.
    L.addEventListener('pointerdown', (e) => { down = e.button === 0 && isFree(e) ? { x: e.clientX, y: e.clientY } : null; });
    L.addEventListener('click', (e) => {
      const at = down;
      down = null;
      if (!at || Math.hypot(e.clientX - at.x, e.clientY - at.y) > 4) return;
      const brush = this._brush();
      if (!brush) return;
      this.placedAt = e.timeStamp;
      this.pasteParts([{ baustein: brush.baustein, dt: 0, dr: 0, ...propsOf(brush) }], this._spotAt(e.clientX, e.clientY, placeBeats(this.song, brush)));
    });
    L.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse') return;
      this.mouse = { x: e.clientX, y: e.clientY };
      const brush = !e.buttons && isFree(e) && this._brush();
      this.kbGhost.hidden = !brush;
      if (!brush) return;
      this.kbGhost.classList.remove('bad');
      this._showGhostAt({ ...brush, ...this._spotAt(e.clientX, e.clientY, placeBeats(this.song, brush)) });
    });
    L.addEventListener('pointerleave', () => { this.mouse = null; if (!this.moving) this.kbGhost.hidden = true; });
    // Scrollt die Seite unter der Maus weg, steht sie nicht mehr über den Reihen.
    window.addEventListener('scroll', () => { this.mouse = null; }, { passive: true });
    window.addEventListener('resize', () => { if (this.baustein && !this.secs.parts.hidden) this._renderKombi(); });
  }

  // Welches Teil setzt ein Klick auf eine freie Stelle? Das zuletzt benutzte, sonst das letzte im Baustein.
  _brush() {
    if (this.brush && this.song.bausteine[this.brush.baustein] && !contains(this.song, this.brush.baustein, this.id)) return this.brush;
    return this.baustein.children.at(-1) || null;
  }

  // Erste freie Stelle ab hier in dieser Reihe. Ist bis zum Ende alles belegt, geht es eine Reihe tiefer weiter.
  _freeSpot(start, lane) {
    const { children, steps } = this.baustein;
    for (;; lane++) {
      const row = children.filter((c) => c.lane === lane).sort((a, b) => a.start - b.start);
      let at = start;
      for (const c of row) {
        const end = c.start + placeBeats(this.song, c);
        if (c.start <= at + 1e-6 && end > at + 1e-6) at = end;
      }
      if (at < steps / STEPS_PER_BEAT - 1e-6) return { start: at, lane };
    }
  }

  // Freie Stelle unter der Maus. Lange Teile rasten auf Takte ein, kurze auf Beats.
  _spotAt(clientX, clientY, len) {
    const r = this.kbLanes.getBoundingClientRect();
    const lenBeats = this.baustein.steps / STEPS_PER_BEAT;
    const snap = len >= BEATS_PER_BAR ? BEATS_PER_BAR : 1;
    const beat = Math.floor(((clientX - r.left) / r.width) * lenBeats / snap) * snap;
    const lane = Math.floor((clientY - r.top) / LANE_H);
    return this._freeSpot(Math.max(0, Math.min(beat, lenBeats - 1)), Math.max(0, Math.min(lane, Math.round(r.height / LANE_H) - 1)));
  }

  get partsOpen() { return !!this.baustein && !this.root.hidden && !this.secs.parts.hidden; }

  // Steht die Maus gerade über den Reihen von „Bausteine darin“?
  get overParts() { return this.partsOpen && !!this.mouse; }

  clearParts(marks = true) {
    if (marks) this.clearMarks();
    this.childSel.clear();
    if (this.partsOpen) this._paintChildSel();
  }

  // Ausgewählte Teile mit ihrem Abstand zueinander, passend zum Einfügen hier oder in der Zeitleiste.
  copyParts() {
    const sel = [...this.childSel];
    const from = Math.min(...sel.map((c) => c.start)), lane = Math.min(...sel.map((c) => c.lane));
    return sel.map((c) => ({ baustein: c.baustein, dt: c.start - from, dr: c.lane - lane, ...propsOf(c) }));
  }

  // Teile einsetzen: an der Stelle at, sonst unter der Maus, sonst hinter der Auswahl.
  pasteParts(items, at = null) {
    const ok = items.filter((it) => this.song.bausteine[it.baustein] && !contains(this.song, it.baustein, this.id));
    if (ok.length < items.length) this._notice('Das geht nicht: Der Baustein würde sich selbst enthalten.');
    if (!ok.length) return;
    const span = Math.max(...ok.map((it) => it.dt + placeBeats(this.song, it)));
    const sel = [...this.childSel];
    if (!at && this.mouse) at = this._spotAt(this.mouse.x, this.mouse.y, span);
    if (!at && sel.length) at = this._freeSpot(Math.max(...sel.map((c) => c.start + placeBeats(this.song, c))), Math.min(...sel.map((c) => c.lane)));
    at ||= this._freeSpot(0, 0);
    // Was erst hinter dem Ende anfangen würde, wäre weder zu sehen noch zu hören.
    const parts = ok.map((it) => ({ baustein: it.baustein, start: at.start + it.dt, lane: at.lane + it.dr, ...propsOf(it) }))
      .filter((c) => c.start < this.baustein.steps / STEPS_PER_BEAT - 1e-6);
    this.baustein.children.push(...parts);
    this.childSel = new Set(parts);
    this.brush = parts.at(-1);
    this.onChange();
  }

  // Taste D: die Auswahl direkt dahinter noch einmal.
  repeatParts() {
    const sel = [...this.childSel];
    const end = Math.max(...sel.map((c) => c.start + placeBeats(this.song, c)));
    if (end < this.baustein.steps / STEPS_PER_BEAT - 1e-6) this.pasteParts(this.copyParts(), { start: end, lane: Math.min(...sel.map((c) => c.lane)) });
  }

  removeParts() {
    const b = this.baustein;
    b.children = b.children.filter((c) => !this.childSel.has(c));
    this.childSel.clear();
    this.hoverChild = null;
    resolveAll(this.song);
    this.onChange();
  }

  // Entf: das Teil unter der Maus, gehört es zur Auswahl oder steht die Maus woanders, die ganze Auswahl. false = nichts zu tun.
  deleteParts() {
    if (!this.partsOpen) return false;
    if (this.hoverChild && !this.childSel.has(this.hoverChild)) this._removeChild(this.hoverChild);
    else if (this.childSel.size) this.removeParts();
    else return false;
    return true;
  }

  // Wohin käme ein Teil, wenn man es an dieser Bildschirmstelle loslässt? null = außerhalb.
  // childBeats: Länge des Teils. offset: an welcher Stelle (in Schlägen) man das Teil festhält.
  // Innerhalb eines Bausteins rastet man ohne Zusatztaste auf Beats ein (mit Strg/Alt auf Steps),
  // damit auch kurze Teile in einem kurzen Baustein frei verschiebbar sind.
  _kombiPos(clientX, clientY, childBeats, offset = 0, snap = BEATS_PER_BAR) {
    snap = Math.min(snap, 1);
    const b = this.baustein;
    if (!b || this.secs.parts.hidden || this.root.hidden) return null;
    const r = this.kbLanes.getBoundingClientRect();
    if (clientX < r.left - 10 || clientX > r.right + 10 || clientY < r.top - 10 || clientY > r.bottom + 10) return null;
    const lenBeats = b.steps / STEPS_PER_BEAT;
    const beat = ((clientX - r.left) / r.width) * lenBeats - offset;
    const snapped = Math.round(beat / snap) * snap;
    const lanes = Math.round(r.height / LANE_H);
    return {
      // Darf über das Ende hinausragen (wird dort abgeschnitten), muss aber im Baustein anfangen.
      start: Math.max(0, Math.min(snapped, lenBeats - Math.min(snap, childBeats))),
      lane: Math.max(0, Math.min(lanes - 1, Math.floor((clientY - r.top) / LANE_H))),
    };
  }

  // Vorschau beim Hineinziehen aus der Bibliothek. id = null blendet sie aus.
  showGhost(id, clientX, clientY, snap) {
    if (!this.kbGhost) return;
    const pos = id ? this._kombiPos(clientX, clientY, placeBeats(this.song, { baustein: id }), 0, snap) : null;
    if (!pos) { this.kbGhost.hidden = true; return; }
    const bad = contains(this.song, id, this.id);
    this.kbGhost.hidden = false;
    this.kbGhost.classList.toggle('bad', bad);
    this._showGhostAt({ baustein: id, ...pos });
    if (bad) this.kbGhost.textContent = 'Geht nicht: würde sich selbst enthalten';
  }

  _showGhostAt(c) {
    const cb = this.song.bausteine[c.baustein];
    this.kbGhost.textContent = this._childLabel(c, cb);
    this._placeChild(this.kbGhost, c, cb, this.baustein.steps / STEPS_PER_BEAT);
  }

  // Baustein aus der Bibliothek in die Kombi fallen lassen. true, wenn er dort gelandet ist.
  dropAt(id, clientX, clientY, snap) {
    let pos = this._kombiPos(clientX, clientY, placeBeats(this.song, { baustein: id }), 0, snap);
    if (!pos && this.baustein && !this.root.hidden && this.secs.parts.hidden) {
      // Bereich "Bausteine darin" ist noch zu: irgendwo auf den Editor fallen lassen reicht, dann an den Anfang.
      const r = this.root.getBoundingClientRect();
      if (clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom) pos = { start: 0, lane: 0 };
    }
    if (!pos) return false;
    if (contains(this.song, id, this.id)) {
      const cb = this.song.bausteine[id];
      this._notice(id === this.id
        ? 'Ein Baustein kann sich nicht selbst enthalten.'
        : `${cb.name} enthält schon diesen Baustein, deshalb geht das nicht (sonst gäbe es eine Endlosschleife).`);
      return true; // trotzdem "verbraucht", damit nichts in der Zeitleiste landet
    }
    this.brush = { baustein: id, ...pos };
    this.baustein.children.push(this.brush);
    this.showParts = true;
    this.notice = null;
    return true;
  }

  _notice(text) {
    this.notice = text;
    this._renderHeader();
    clearTimeout(this._noticeTimer);
    this._noticeTimer = setTimeout(() => { this.notice = null; if (this.id) this._renderHeader(); }, 5000);
  }

  _removeChild(c) {
    const b = this.baustein;
    const i = b.children.indexOf(c);
    if (i < 0) return;
    b.children.splice(i, 1);
    this.hoverChild = null;
    resolveAll(this.song);
    this.onChange();
  }

  // Am Rand aufziehen: füllt nach links oder rechts mit Wiederholungen, wie in der Zeitleiste.
  _startFill(e, c, dir) {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation(); // sonst würde das Teil verschoben
    const L = this.kbLanes; // die Teile selbst werden beim Ziehen neu gebaut
    const list = this.baustein.children;
    const lenBeats = this.baustein.steps / STEPS_PER_BEAT;
    const r = L.getBoundingClientRect();
    const beatAt = (ev) => ((ev.clientX - r.left) / r.width) * lenBeats;
    const edge = dir < 0 ? c.start : Math.min(lenBeats, c.start + placeBeats(this.song, c));
    const offset = edge - beatAt(e);
    const fill = startFill(this.song, list, c, dir);
    L.setPointerCapture(e.pointerId);
    this.moving = { moved: false };
    const pull = dragStart(e.clientX, e.clientY);
    const move = (ev) => {
      if (ev.pointerId !== e.pointerId || !pull(ev.clientX, ev.clientY).x || !pullFill(list, fill, beatAt(ev) + offset, lenBeats, true)) return;
      this.childSel = new Set([fill.first, ...fill.copies]);
      this._renderKombi();
    };
    const up = (ev) => {
      if (ev.pointerId !== e.pointerId) return;
      L.removeEventListener('pointermove', move);
      L.removeEventListener('pointerup', up);
      L.removeEventListener('pointercancel', up);
      this.moving = null;
      this.brush = c;
      if (fill.changed) this.onChange();
      else if (ev.type === 'pointerup') this._selectChild(c, ev.shiftKey);
    };
    L.addEventListener('pointermove', move);
    L.addEventListener('pointerup', up);
    L.addEventListener('pointercancel', up);
  }

  _startMove(e, c, el) {
    if (e.button !== 0) return;
    e.preventDefault();
    el.setPointerCapture(e.pointerId);
    const b = this.baustein;
    const lenBeats = b.steps / STEPS_PER_BEAT;
    const r = this.kbLanes.getBoundingClientRect();
    const offset = ((e.clientX - r.left) / r.width) * lenBeats - c.start;
    const cb = this.song.bausteine[c.baustein];
    this.moving = { moved: false };
    el.classList.add('moving');
    const pull = dragStart(e.clientX, e.clientY), home = { start: c.start, lane: c.lane };
    const move = (ev) => {
      const pulled = pull(ev.clientX, ev.clientY);
      const pos = this._kombiPos(ev.clientX, ev.clientY, placeBeats(this.song, c), offset, snapOf(ev));
      if (pos && !pulled.x) pos.start = home.start;
      if (pos && !pulled.y) pos.lane = home.lane;
      if (!pos || (pos.start === c.start && pos.lane === c.lane)) return;
      Object.assign(c, pos);
      this.moving.moved = true;
      this._placeChild(el, c, cb, lenBeats);
      this._fillLabel(el.querySelector('.kb-label'), c, cb);
      el.title = this._childTitle(c, cb);
    };
    const up = (ev) => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      el.classList.remove('moving');
      const moved = this.moving.moved;
      this.moving = null;
      this.brush = c;
      if (moved) this.onChange();
      else if (ev.type === 'pointerup') this._selectChild(c, ev.shiftKey);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  }
}
