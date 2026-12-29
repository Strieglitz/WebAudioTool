// Fenster „Aufnahme“: mit dem Mikrofon aufnehmen, gleich anhören, Effekte ausprobieren. Erst „Speichern“ legt sie in die Bibliothek.
// Zwei Ansichten: bereit (großer Aufnahme-Knopf) und anhören (Welle, Effekte, Speichern).
// Auf Wunsch läuft beim Aufnehmen ein Teil vom Song mit (siehe rec-track.js).
// Gespeicherte Aufnahmen und hochgeladene Klang-Dateien öffnen direkt die zweite. Die Aufnahme selbst wird nie verändert, nur ihre Effekte (fx.js).

import { EFFECTS, FX_PRESETS, cleanFx, fxCut, randomFx, renderFx } from './fx.js';
import { listMixes, mixOf, removeMix, saveMix } from './fx-mixes.js';
import { peakOf } from './dsp.js';
import { PAD, cutGrips, drawCut } from './cut-grips.js';
import { drawWave } from './preview.js';
import { encodeWav, findVoice, isSilent, listMics, normalizeTake, startRecording } from './recorder.js';
import { SHIFT_MAX, beatsIn, cleanPart, countIn, keepSettings, leadSeconds, partSeconds, partStart, partText, recSettings, voiceDelay } from './rec-track.js';
import { resetButton } from './reset-button.js';
import { MAX_SECONDS, NAME_MAX, freeName } from './samples.js';
import { lengthFactor, tuneText } from './tune.js';

const DRAFT = 'rec_draft'; // Kennung, unter der die Aufnahme klingt, solange das Fenster offen ist
const MIC_KEY = 'webaudiotool.mic';
const LIVE_H = 150, RAW_H = 130, OUT_H = 90;
const ZOOM = 0.12, ZOOM_MIN = 0.3, ZOOM_MAX = 1.5; // Ansicht „Anfang“ und „Ende“: dieser Teil vom Ganzen, in Sekunden mindestens und höchstens
const BEFORE = 1;          // Sekunden, so viel bleibt vor dem Teil in der Aufnahme, falls jemand früher einsetzt
const AFTER = 0.5;         // Sekunden, so lange läuft das Mikrofon nach dem Teil noch weiter
const TAIL = 1.5;          // Sekunden, so viel hört man beim Bearbeiten in der Ansicht „Ende“
const RAW_COLOR = '#8a93a8', OUT_COLOR = '#ffd166', REC_COLOR = '#ff4d6d';
const STEPS_PER_BAR = 16;
const TEXT_KEYS = 'input:not([type=range]):not([type=checkbox]), select, textarea'; // hier gehört die Leertaste dem Feld

// Wohin der kleine Knopf am Regler zurückstellt: bei Reglern mit zwei Richtungen in die Mitte („normal“), sonst auf den Startwert.
const normalOf = (k) => (k.min < 0 ? 0 : k.start);
const knobText = (k, v) => (k.text ? k.text(v) : `${v} ${k.unit}`);

export class RecPanel {
  // getSong: { id, tempo, bars, sections, part } für „Track dazu“, part = Vorschlag für den Teil. null, wenn der Song leer ist.
  constructor({ dialog, sound, player, getTempo, getBaustein, getSong, onSave, onShare, onLeave }) {
    Object.assign(this, { dialog, sound, player, getTempo, getBaustein, getSong, onSave, onShare, onLeave });
    this.draft = null;    // angefangene, noch nicht gespeicherte Aufnahme: { raw, fx, sync }. sync: nur mit Track aufgenommene (siehe rec-track.js)
    this.trash = null;    // zuletzt verworfene, zum Zurückholen
    this.withBeat = false;
    this.onKey = (e) => this._key(e);
    dialog.addEventListener('close', () => this._closed());
    // Klick neben das Fenster schließt es, aber nicht mitten in der Aufnahme.
    dialog.addEventListener('pointerdown', (e) => {
      const r = dialog.getBoundingClientRect();
      const outside = e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      if (e.target === dialog && outside && !this.rec) dialog.close();
    });
    dialog.addEventListener('cancel', (e) => { if (this.rec) { e.preventDefault(); this._finish(); } });
    window.addEventListener('resize', () => { if (dialog.open && this.raw && !this.rec) this._draw(); });
  }

  open(meta) {
    this.player.stop();
    this.meta = meta;
    this.part = null; // Teil vom Song, der mitläuft: jedes Mal neu vorgeschlagen
    this.dialog.showModal();
    window.addEventListener('keydown', this.onKey, true);
    // Eine Klang-Datei, die noch nie bearbeitet wurde, hat keine fx.
    if (meta) this._show(this.sound.takes[meta.id]?.raw || this.sound.sampleBuffers[meta.id], cleanFx(meta.fx || { on: [], file: 1 }));
    else if (this.draft) this._show(this.draft.raw, this.draft.fx, this.draft.sync);
    else this._ready();
  }

  _closed() {
    window.removeEventListener('keydown', this.onKey, true);
    this.opening = null;
    if (this.rec) this._keepTake(this._stopRec());
    else if (!this.meta && this.raw) this.draft = { raw: this.raw, fx: this.fx, sync: this.sync };
    this._silence();
    this.raw = null;
    if (!this.meta && this.draft) this.onLeave();
  }

  _silence() {
    this.player.stop(); // solange das Fenster offen ist, läuft nur, was es selbst gestartet hat
    this.voice?.stop(0);
    this.voice = null;
    cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  // Solange das Fenster offen ist, gelten die Tastenkürzel vom Rest des Tools nicht.
  _key(e) {
    e.stopPropagation();
    const grip = this.raw && this.grips.find((g) => g.el === e.target);
    if (grip && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      e.preventDefault();
      grip.move(grip.ms + grip.dir * (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 10 : 1) * (this.zoom ? 1 : 10));
      this._commit(true);
      return;
    }
    if (e.key === 'Escape' && e.target.closest?.('.fxmix-form')) { e.preventDefault(); this._mixForm(false); return; } // nur das Feld schließen, nicht das Fenster
    if (e.key !== ' ' || e.target.closest?.(TEXT_KEYS)) return;
    e.preventDefault();
    if (e.repeat) return;
    if (this.rec) this._finish();
    else if (this.raw) this._toggleLoop();
    else this._start();
  }

  _frameHtml(title, body) {
    this.dialog.innerHTML = `
      <div class="kit-head"><h2></h2>
        <button class="btn ghost small kit-close" type="button" title="Schließen (Esc)" aria-label="Schließen">✕</button></div>${body}`;
    this.$ = (sel) => this.dialog.querySelector(sel);
    this.$('h2').textContent = title;
    this.$('.kit-close').addEventListener('click', () => this.dialog.close());
  }

  // ---------- Bereit und Aufnehmen ----------

  _ready(message = '') {
    this._silence();
    this.raw = null;
    this._frameHtml('Aufnehmen', `
      <div class="rec-stage">
        <button class="rec-btn" type="button" title="Aufnahme starten und stoppen (Leertaste)"><span></span></button>
        <div class="rec-state" role="status"></div>
        <canvas hidden></canvas>
        <div class="muted rec-hint">Höchstens ${MAX_SECONDS} Sekunden. Es wird nichts gespeichert, bis du es sagst.</div>
        <div class="rec-track" hidden>
          <label class="rec-with"><input type="checkbox"> Track dabei hören</label>
          <div class="rec-part">
            <span>Takt <input class="rec-from" type="number" min="1" aria-label="Von Takt"> bis <input class="rec-to" type="number" min="1" aria-label="Bis Takt"></span>
            <select class="btn small ghost rec-section" aria-label="Abschnitt" title="Einen Abschnitt vom Song nehmen"></select>
            <button class="btn small rec-listen" type="button" title="Den Teil nur anhören, ohne aufzunehmen"></button>
            <label title="Vier Klicks, dann geht der Teil los"><input class="rec-count" type="checkbox"> Vorher einzählen</label>
            <div class="muted rec-part-note"></div>
          </div>
        </div>
        <label class="muted rec-mic" hidden>Mikrofon <select class="btn small ghost"></select></label>
        <button class="btn small ghost rec-back" type="button" hidden>↶ Letzte Aufnahme zurückholen</button>
      </div>`);
    this._state(message || 'Klicken und lossingen', !!message);
    this.$('.rec-btn').addEventListener('click', () => (this.rec ? this._finish() : this._start()));
    this.$('.rec-back').hidden = !this.trash;
    this.$('.rec-back').addEventListener('click', () => {
      const { raw, fx, sync } = this.trash;
      this.trash = null;
      this._show(raw, fx, sync);
    });
    this._fillTrack();
    this._fillMics();
  }

  // Welcher Teil vom Song mitläuft. Ein leerer Song hat nichts zum Mitlaufen.
  _fillTrack() {
    const { $ } = this, song = this.getSong(), box = $('.rec-track');
    box.hidden = !song;
    if (!song) return;
    const { on, count } = recSettings(), list = $('.rec-section');
    this.part ||= cleanPart(song.part, song);
    const from = $('.rec-from'), to = $('.rec-to');
    from.max = to.max = String(song.bars);
    const paint = () => {
      const { part } = this, known = song.sections.findIndex((s) => s.from === part.from && cleanPart(s, song).to === part.to);
      from.value = String(part.from + 1);
      to.value = String(part.to);
      list.value = String(known);
      $('.rec-part-note').textContent = `${partText(part)} · ${partSeconds(part, song.tempo).toFixed(1).replace('.', ',')} s, dann stoppt die Aufnahme von allein. Mit Kopfhörern, sonst ist der Track mit drauf.`;
      this._paintListen();
    };
    const pick = (part) => { this.player.stop(); this.part = cleanPart(part, song); paint(); };
    list.replaceChildren(new Option('Abschnitt…', '-1'), ...song.sections.map((s, i) => new Option(`${s.name} · ${partText(s)}`, String(i))));
    list.hidden = !song.sections.length;
    list.addEventListener('change', () => { if (list.value !== '-1') pick(song.sections[list.value]); list.blur(); });
    // Rückt der Anfang weiter, bleibt der Teil so lang, wie er war.
    from.addEventListener('change', () => { const a = Number(from.value) - 1; pick({ from: a, to: a + this.part.to - this.part.from }); });
    to.addEventListener('change', () => pick({ from: this.part.from, to: Number(to.value) }));
    for (const input of [from, to]) input.addEventListener('keydown', (e) => { if (e.key === 'Enter') input.blur(); });
    $('.rec-listen').addEventListener('click', () => {
      if (this.player.playing) this.player.stop(); else this.player.playPart(this.part);
      this._paintListen();
    });
    const sw = $('.rec-with input'), counts = $('.rec-count');
    sw.checked = on;
    counts.checked = count;
    counts.addEventListener('change', () => { keepSettings({ count: counts.checked }); counts.blur(); });
    sw.addEventListener('change', () => {
      keepSettings({ on: sw.checked });
      $('.rec-part').hidden = !sw.checked;
      if (!sw.checked) this.player.stop();
      sw.blur();
    });
    $('.rec-part').hidden = !on;
    paint();
  }

  _paintListen() {
    const btn = this.$('.rec-listen');
    if (btn) btn.textContent = this.player.playing ? '■ Stopp' : '► Teil anhören';
  }

  _state(text, bad = false) {
    this.$('.rec-state').textContent = text;
    this.$('.rec-state').classList.toggle('bad', bad);
  }

  // Auswahl nur zeigen, wenn es wirklich mehrere Mikrofone gibt.
  async _fillMics() {
    const box = this.$('.rec-mic'), select = box.querySelector('select');
    const mics = await listMics();
    select.replaceChildren(...mics.map((m) => new Option(m.label, m.deviceId)));
    const wanted = localStorage.getItem(MIC_KEY);
    if (mics.some((m) => m.deviceId === wanted)) select.value = wanted;
    select.onchange = () => localStorage.setItem(MIC_KEY, select.value);
    box.hidden = mics.length < 2;
  }

  async _start() {
    if (this.opening || this.rec) return;
    this._silence();
    const token = this.opening = {};
    this._state('Mikrofon wird geöffnet. Fragt der Browser nach, erlaube es.');
    const levels = [], song = this.getSong(), { on, count } = recSettings();
    // Mit Track: der Teil fängt erst an, wenn wirklich etwas vom Mikrofon kommt.
    const track = song && on ? { part: this.part ||= cleanPart(song.part, song), tempo: song.tempo, song: song.id, count, start: null } : null;
    const seconds = track ? leadSeconds(count, song.tempo) + partSeconds(track.part, song.tempo) + 3 : undefined;
    let rec, problem;
    try {
      rec = await startRecording(this.sound.ensure(), localStorage.getItem(MIC_KEY), {
        seconds,
        onLevel: (v, sec) => {
          levels.push(v);
          if (track && track.start === null) this._startTrack(track);
          this._live(levels, sec);
        },
        onFull: () => this._finish(),
      });
    } catch (err) { problem = err.message; }
    // Inzwischen geschlossen: Mikrofon gleich wieder aus.
    if (this.opening !== token) { rec?.stop(); return; }
    this.opening = null;
    if (problem) { this._state(problem, true); return; }
    this.rec = rec;
    this.track = track;
    this.dialog.classList.add('recording');
    this.$('.rec-back').hidden = this.$('.rec-mic').hidden = this.$('.rec-hint').hidden = this.$('.rec-track').hidden = true;
    this.$('canvas').hidden = false;
    this._live(levels, 0);
  }

  _startTrack(track) {
    const ctx = this.sound.ensure();
    track.start = this.player.playPart(track.part, { lead: leadSeconds(track.count, track.tempo), once: true });
    if (track.count) track.hush = countIn(ctx, track.start, track.tempo);
  }

  _stopRec() {
    const { rec, track } = this, take = rec.stop();
    this.rec = this.track = null;
    clearTimeout(this.endTimer);
    if (track) {
      track.hush?.();
      const delay = voiceDelay(this.sound.ctx, rec.delay);
      this.player.stop();
      // Das Einzählen gehört nicht zur Aufnahme. Abgebrochen, bevor der Teil anfing: dann gibt es keine.
      const begin = track.start === null ? Infinity : track.start + delay - take.at;
      const drop = Math.max(0, Math.round((begin - BEFORE) * take.rate));
      take.early = begin * take.rate >= take.data.length;
      if (!take.early) {
        take.data = take.data.slice(drop);
        const { part, tempo, song } = track;
        take.sync = { part, tempo, song, at: Math.round((begin - drop / take.rate) * 1000) };
      }
    }
    this.dialog.classList.remove('recording');
    return take;
  }

  // Aufnahme als Entwurf merken. Gibt false zurück, wenn nichts zu hören ist.
  _keepTake(take) {
    if (take.early || isSilent(take)) return false;
    normalizeTake(take);
    const raw = new AudioBuffer({ length: take.data.length, sampleRate: take.rate });
    raw.copyToChannel(take.data, 0);
    const voice = findVoice(take), { sync } = take;
    // Mit Track fängt sie genau am Anfang vom Teil an, auch wenn die Stimme erst später kommt.
    if (sync) {
      voice.from = partStart(sync, recSettings().shift);
      if (voice.to <= voice.from) delete voice.to;
    }
    this.draft = { raw, sync, fx: cleanFx({ on: [], ...voice }) };
    this.trash = null;
    return true;
  }

  _finish() {
    if (!this.rec) return;
    const take = this._stopRec();
    if (!this._keepTake(take)) { this._ready(take.early ? 'Abgebrochen, bevor der Track losging.' : 'Da war nichts zu hören. Ist das richtige Mikrofon an?'); return; }
    this._show(this.draft.raw, this.draft.fx, this.draft.sync);
    if (this._inSong()) this.rendered.then((ok) => ok && this._toggleLoop('track')); // gleich zusammen mit dem Track
    else this._commit(true); // gleich einmal vorspielen
  }

  // Während der Aufnahme: die Welle wächst nach rechts.
  _live(levels, sec) {
    const { track } = this, time = (s) => s.toFixed(1).replace('.', ',');
    const left = track && (track.start === null ? Infinity : track.start - this.sound.now);
    if (!track) this._state(`● Aufnahme läuft · ${time(sec)} s · Klick oder Leertaste: Stopp`);
    else if (left > 0) this._state(track.count && left < Infinity ? `Gleich geht es los: ${Math.min(4, Math.ceil((left * track.tempo) / 60))}` : 'Gleich geht es los');
    else {
      const all = partSeconds(track.part, track.tempo);
      this._state(`● Aufnahme läuft · ${time(Math.min(all, -left))} von ${time(all)} s · Klick oder Leertaste: Stopp`);
    }
    const canvas = this.$('canvas'), w = this.$('.rec-stage').clientWidth;
    const ctx = sizeCanvas(canvas, w, LIVE_H);
    const perSec = sec ? levels.length / sec : 1;
    const shown = Math.max(6, sec) * perSec; // die ersten Sekunden füllen das Bild, danach rückt alles zusammen
    ctx.fillStyle = REC_COLOR;
    for (let x = 0; x < w; x += 3) {
      const a = Math.floor((x / w) * shown), e = Math.max(a + 1, Math.floor(((x + 3) / w) * shown));
      if (a >= levels.length) break;
      const v = Math.sqrt(Math.min(1, Math.max(...levels.slice(a, e)))); // Wurzel, damit man auch Leises sieht
      const h = Math.max(2, v * (LIVE_H - 8));
      ctx.fillRect(x, (LIVE_H - h) / 2, 2, h);
    }
  }

  // ---------- Anhören und Effekte ----------

  _show(raw, fx, sync) {
    this.player.stop();
    this.raw = raw;
    this.sync = sync;
    this.shift = recSettings().shift;
    this.fx = this.saved = fx;
    this.history = [];
    this.out = null;
    this.peak = peakOf(raw.getChannelData(0));
    this._look('');
    const { meta } = this, what = fx.file ? 'Sound' : 'Aufnahme';
    this._frameHtml(meta ? `„${meta.name}“ ändern` : 'Deine Aufnahme', `
      <div class="kit-listen">
        <button class="btn rec-once" type="button">► Anhören</button>
        <button class="btn ghost rec-plain" type="button" title="Zum Vergleichen: ohne Effekte">► Ohne Effekte</button>
        <button class="btn kit-loop" type="button" title="Läuft im Tempo durch. Änderungen hörst du sofort. (Leertaste)"></button>
        <button class="btn kit-beat" type="button" title="Dasselbe mit Kick und Hi-Hat dazu"></button>
        <button class="btn rec-both" type="button" title="Zusammen mit dem Teil vom Song, zu dem du aufgenommen hast"></button>
        <span class="muted rec-tune"></span>
        <span class="rec-gap"></span>
        <button class="btn rec-again" type="button" title="Diese Aufnahme verwerfen und gleich noch einmal aufnehmen">● Neu aufnehmen</button>
        <button class="btn ghost rec-drop" type="button">Verwerfen</button>
      </div>
      <div class="kit-view rec-raw"><canvas></canvas><span class="rec-label">${what} · Grüne Griffe: zuschneiden · Weiße Punkte: ein- und ausfaden</span></div>
      <div class="rec-zoom"><span class="muted">Ansicht</span></div>
      <label class="rec-shift" title="Kommt deine Stimme zu spät, zieh nach links. Die Einstellung gilt auch für die nächsten Aufnahmen">Stimme früher / später <input type="range" min="${-SHIFT_MAX}" max="${SHIFT_MAX}" step="5"><output></output></label>
      <div class="kit-view rec-out"><canvas title="Klicken: anhören"></canvas><span class="rec-label"></span><div class="sound-playhead" hidden></div></div>
      <div class="kit-starts"><span class="muted">Fertige Mischungen</span></div>
      <div class="kit-starts own-mixes"><span class="muted">Deine Mischungen</span></div>
      <div class="kit-groups rec-fx"></div>
      <form class="kit-save">
        <label>Name <input class="kit-name" type="text" maxlength="${NAME_MAX}" spellcheck="false" autocomplete="off"></label>
        <label class="kit-use"><input type="checkbox" checked><span></span></label>
        <label class="kit-use kit-place"><input type="checkbox" checked><span></span></label>
        <button class="btn kit-store" type="submit"></button>
        <button class="btn ghost kit-copy" type="button">Als neuen Sound speichern</button>
        <button class="btn ghost kit-share" type="button" title="Alle Werte dieses Sounds als Text, um Claude im Chat danach zu fragen">Für Claude</button>
        <span class="rec-problem" role="status"></span>
      </form>`);
    const { $ } = this;
    $('.rec-once').addEventListener('click', () => this._play());
    $('.rec-out canvas').addEventListener('click', () => this._play());
    $('.rec-plain').addEventListener('click', () => this._playPlain());
    this.loopBtns = [
      { btn: $('.kit-loop'), text: '⟳ Loopen', withBeat: false },
      { btn: $('.kit-beat'), text: '⟳ Mit Beat loopen', withBeat: true },
      { btn: $('.rec-both'), text: '⟳ Mit Track loopen', withBeat: 'track' },
    ];
    for (const { btn, withBeat } of this.loopBtns) btn.addEventListener('click', () => this._toggleLoop(withBeat));
    this._paintLoops();
    this._syncRow();
    if (meta?.tune) $('.rec-tune').textContent = `dazu ${tuneText(meta.tune)}`;
    $('.rec-again').hidden = $('.rec-drop').hidden = !!meta;
    $('.rec-drop').addEventListener('click', () => { this._drop(); this._ready('Verworfen.'); });
    $('.rec-again').addEventListener('click', () => { this._drop(); this._ready(); this._start(); });

    const button = (text, title, onClick) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn small';
      b.textContent = text;
      b.title = title;
      b.addEventListener('click', onClick);
      $('.kit-starts:not(.own-mixes)').appendChild(b);
      return b;
    };
    for (const p of FX_PRESETS) button(p.name, p.fx.on.length ? `Effekte wie bei „${p.name}“ einstellen` : 'Alle Effekte aus', () => this._jump({ ...this.fx, ...p.fx }));
    button('Zufall', 'Eine zufällige Mischung. Einfach öfter klicken, bis etwas Gutes kommt.', () => this._jump(randomFx(this.fx)));
    this.undoBtn = button('↶ Zurück', 'Letzte Änderung zurücknehmen', () => this._undo());
    this.lostMix = null;
    this._paintMixes();

    this.cards = EFFECTS.map((e) => this._card(e));
    $('.rec-fx').append(...this.cards.map((c) => c.card));
    this.grips = cutGrips({
      view: $('.rec-raw'),
      get: () => this.fx,
      seconds: () => this.raw.duration,
      span: () => this.view.to - this.view.from,
      set: (change) => this._set({ ...this.fx, ...change }),
      commit: () => this._commit(true),
      reset: (key) => this._jump({ ...this.fx, [key]: undefined }),
    });
    this.zoomBtns = [['', 'Ganz', 'Die ganze Kurve'], ['start', 'Anfang', 'Nah an den Anfang heran'], ['end', 'Ende', 'Nah an das Ende heran. Beim Bearbeiten hörst du dann nur den Schluss']].map(([zoom, text, title]) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn small ghost';
      btn.textContent = text;
      btn.title = title;
      btn.addEventListener('click', () => { this._look(zoom); this._draw(); });
      $('.rec-zoom').appendChild(btn);
      return { zoom, btn };
    });

    $('.kit-name').value = meta ? meta.name : freeName('Meine Aufnahme');
    const b = this.getBaustein();
    const placed = this._inSong();
    const offer = !!b && !placed && !(meta && b.instruments.includes(meta.id));
    $('.kit-place').hidden = !placed;
    if (placed) $('.kit-place span').textContent = `gleich in den Song legen (${partText(this.sync.part)})`;
    $('.kit-use').hidden = !offer;
    if (offer) $('.kit-use span').textContent = `gleich in den Baustein „${b.name}“`;
    const use = () => offer && $('.kit-use input').checked;
    $('.kit-store').textContent = meta ? 'Änderungen speichern' : 'In Bibliothek speichern';
    $('.kit-store').title = meta ? 'Gilt überall, wo du den Sound benutzt, auch in anderen Songs' : 'Kommt in die Bibliothek unter „Eigene Sounds“';
    $('.kit-copy').hidden = !meta;
    $('.kit-copy').title = `„${meta?.name}“ bleibt, wie sie ist`;
    $('.kit-save').addEventListener('submit', (e) => { e.preventDefault(); this._save(meta?.id, use()); });
    $('.kit-copy').addEventListener('click', () => this._save(undefined, use()));
    this.opened = JSON.stringify(fx);
    $('.kit-share').addEventListener('click', () => this._share());
    this._apply();
  }

  // ---------- Zusammen mit dem Track ----------

  // Passt die Aufnahme noch zu ihrer Stelle? Mit einem anderen Song oder Tempo nicht mehr.
  _inSong() {
    const song = this.getSong();
    return !!this.sync && !!song && song.id === this.sync.song && song.tempo === this.sync.tempo;
  }

  _syncRow() {
    const { $ } = this, on = this._inSong(), input = $('.rec-shift input');
    $('.rec-both').hidden = $('.rec-shift').hidden = !on;
    if (!on) return;
    const show = () => {
      const v = Number(input.value);
      $('.rec-shift output').textContent = v ? `${Math.abs(v)} ms ${v < 0 ? 'früher' : 'später'}` : '0 ms';
    };
    input.value = String(this.shift);
    show();
    input.addEventListener('input', show);
    input.addEventListener('pointerup', () => input.blur()); // damit die Leertaste wieder abspielt
    input.addEventListener('change', () => {
      const before = partStart(this.sync, this.shift);
      this.shift = Number(input.value);
      keepSettings({ shift: this.shift });
      // Der Anfang geht mit, solange ihn niemand selbst verschoben hat.
      if ((this.fx.from || 0) === before) this._set({ ...this.fx, from: partStart(this.sync, this.shift) });
      else this._swap();
      this.saved = this.fx;
    });
  }

  // So viele Sekunden nach dem Anfang vom Teil setzt die Aufnahme ein.
  _voiceAt() { return (beatsIn(this.sync, this.shift, this.fx.from) * 60) / this.sync.tempo; }

  // Der Teil im Loop, und in jeder Runde die Aufnahme an ihrer Stelle.
  _loopTrack() {
    const { part, tempo } = this.sync, all = partSeconds(part, tempo), sec = this.player.secPerStep;
    const first = part.from * STEPS_PER_BAR;
    this.player.playPart(part, { each: (step, time) => {
      if (step === first) this.round = time;
      if (!this.out) return;
      const at = this._voiceAt();
      if (at >= all) return;
      const wrapped = ((at % all) + all) % all; // setzt sie vor dem Teil ein, fängt sie am Ende der Runde davor an
      if (Math.floor(wrapped / sec + 1e-6) === step - first) this._play(time + wrapped - (step - first) * sec);
    } });
  }

  // ---------- Eigene Mischungen ----------

  // Alle gemerkten Mischungen als Knöpfe, dahinter „Mischung merken“.
  _paintMixes() {
    const row = this.$('.own-mixes');
    row.replaceChildren(row.firstElementChild);
    const button = (cls, text, title, onClick) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = cls;
      b.textContent = text;
      b.title = title;
      b.addEventListener('click', onClick);
      return b;
    };
    this.mixes = listMixes().map(({ name, fx }) => {
      const pick = button('btn small', name, `Genau die Effekte von „${name}“ einstellen. Zuschnitt und Fades bleiben, wie sie sind`, () => this._jump({ ...this.fx, ...fx }));
      const drop = button('mini-btn', '✕', `Mischung „${name}“ löschen. Sounds, die sie schon haben, bleiben, wie sie sind`, () => {
        removeMix(name);
        this.lostMix = { name, fx };
        this._paintMixes();
      });
      drop.setAttribute('aria-label', `Mischung „${name}“ löschen`);
      const box = document.createElement('span');
      box.className = 'own-mix';
      box.append(pick, drop);
      row.appendChild(box);
      return { pick, sound: soundOf(fx) };
    });
    this.keepBtn = button('btn small ghost fxmix-keep', '＋ Mischung merken', 'Die Effekte, die gerade an sind, unter einem Namen merken und bei anderen Aufnahmen wieder auswählen', () => this._mixForm(true));
    row.append(this.keepBtn, this._mixFormEl());
    if (this.lostMix) {
      const { name, fx } = this.lostMix;
      row.appendChild(button('btn small ghost fxmix-back', `↶ „${name}“ zurückholen`, 'Doch nicht löschen', () => this._keepMix(name, fx)));
    }
    this._markMixes();
  }

  _mixFormEl() {
    const form = document.createElement('form');
    form.className = 'fxmix-form';
    form.hidden = true;
    form.innerHTML = `<input class="fxmix-name" type="text" maxlength="${NAME_MAX}" spellcheck="false" autocomplete="off" aria-label="Name der Mischung" placeholder="Name der Mischung">
      <button class="btn small" type="submit">Merken</button>
      <button class="btn small ghost" type="button">Abbrechen</button>
      <span class="rec-problem" role="status"></span>`;
    const [input, ok, cancel] = form.elements;
    const name = () => input.value.trim();
    input.addEventListener('input', () => {
      const known = listMixes().some((m) => m.name === name());
      ok.textContent = known ? 'Ersetzen' : 'Merken';
      ok.title = known ? 'Diese Mischung gibt es schon. Sie bekommt die neuen Werte' : '';
    });
    cancel.addEventListener('click', () => this._mixForm(false));
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      if (!name()) { input.focus(); return; }
      try { this._keepMix(name(), this.fx); } catch { form.querySelector('.rec-problem').textContent = 'Der Browser hat keinen Platz mehr.'; }
    });
    return form;
  }

  _mixForm(open) {
    const form = this.$('.fxmix-form');
    form.reset();
    form.elements[1].textContent = 'Merken';
    form.hidden = !open;
    this.keepBtn.hidden = open;
    if (open) form.elements[0].focus(); else this.keepBtn.focus();
  }

  _keepMix(name, fx) {
    saveMix(name, fx);
    if (this.lostMix?.name === name) this.lostMix = null;
    this._paintMixes();
  }

  // Hervorheben, welche Mischung gerade eingestellt ist. Ohne Effekte gibt es nichts zu merken.
  _markMixes() {
    const now = soundOf(this.fx);
    for (const { pick, sound } of this.mixes) {
      pick.classList.toggle('active', sound === now);
      pick.setAttribute('aria-pressed', String(sound === now));
    }
    this.keepBtn.disabled = !this.fx.on.length;
  }

  // Ein Effekt: Schalter, kurze Erklärung, und erst wenn er an ist seine Regler.
  _card(effect) {
    const card = document.createElement('section');
    card.className = 'kit-group';
    card.style.setProperty('--kc', effect.color);
    const head = document.createElement('label');
    head.className = 'kit-group-head';
    const sw = document.createElement('input');
    sw.type = 'checkbox';
    sw.addEventListener('change', () => {
      const on = this.fx.on.filter((id) => id !== effect.id);
      if (sw.checked) on.push(effect.id);
      this._jump({ ...this.fx, on });
    });
    const name = document.createElement('strong');
    name.textContent = effect.name;
    head.append(sw, name);
    const tip = document.createElement('p');
    tip.className = 'kit-tip';
    tip.textContent = effect.tip;
    const box = document.createElement('div');
    const knobs = effect.knobs.map((k) => {
      const row = document.createElement('label');
      row.className = 'kit-knob';
      row.title = k.tip;
      const label = document.createElement('span');
      label.textContent = k.name;
      const val = document.createElement('output');
      const input = document.createElement('input');
      input.type = 'range';
      [input.min, input.max, input.step] = [k.min, k.max, k.step].map(String);
      input.setAttribute('aria-label', `${effect.name}: ${k.name}`);
      input.addEventListener('input', () => this._set({ ...this.fx, [k.key]: Number(input.value) }));
      input.addEventListener('change', () => this._commit(false));
      input.addEventListener('pointerup', () => input.blur()); // damit die Leertaste wieder abspielt
      const back = resetButton(k.name, knobText(k, normalOf(k)), () => { this._set({ ...this.fx, [k.key]: normalOf(k) }); this._commit(false); });
      row.append(label, val, input, back.el);
      box.appendChild(row);
      return { k, input, val, back };
    });
    card.append(head, tip, box);
    return { effect, card, sw, box, knobs };
  }

  _set(fx) { this.fx = cleanFx(fx); this._apply(); }

  // Nach dem Loslassen: Stand davor für „Zurück“ merken und anhören. restart: auf jeden Fall von vorn.
  _commit(restart) {
    if (JSON.stringify(this.fx) !== JSON.stringify(this.saved)) this.history.push(this.saved);
    this.saved = this.fx;
    this.undoBtn.disabled = !this.history.length;
    if (this.zoom) { this._look(this.zoom); this._draw(); } // die Ansicht folgt dem Schnitt
    if (this.player.playing) return;
    if (restart || !this._sounding()) this.rendered.then((ok) => ok && this._play(undefined, undefined, this.zoom === 'end' ? Math.max(0, this.out.body - TAIL) : 0));
  }

  _jump(fx) { this._set(fx); this._commit(true); }

  _undo() {
    if (!this.history.length) return;
    this.saved = this.history.pop();
    this._set(this.saved);
    this._commit(true);
  }

  _apply() {
    for (const { effect, card, sw, box, knobs } of this.cards) {
      const on = this.fx.on.includes(effect.id);
      sw.checked = on;
      box.hidden = !on;
      card.classList.toggle('on', on);
      for (const { k, input, val, back } of knobs) {
        const v = this.fx[k.key];
        input.value = String(v);
        val.textContent = knobText(k, v);
        back.show(v !== normalOf(k));
        input.setAttribute('aria-valuetext', val.textContent);
      }
    }
    this.undoBtn.disabled = !this.history.length;
    this._markMixes();
    this.$('.rec-plain').hidden = !this.fx.on.length;
    this._draw();
    this.rendered = this._render();
  }

  // Fertigen Klang neu ausrechnen. Beim Ziehen zählt nur der neueste Stand, der Rest fällt weg.
  // Gibt true zurück, wenn dieser Stand der aktuelle ist.
  async _render() {
    const { raw, fx } = this;
    const current = () => this.raw === raw && this.fx === fx && this.dialog.open;
    await this.rendering;
    if (!current()) return false;
    const job = renderFx(raw, fx, this.getTempo());
    this.rendering = job.catch(() => {});
    const out = await job;
    if (!current()) return false;
    this.out = out;
    this._swap();
    this._draw();
    return true;
  }

  // ---------- Abspielen ----------

  _sounding() { return !!this.voice && this.voice.end > this.sound.now; }

  _play(time = this.sound.now, buffer = this.out?.buffer, offset = 0) {
    if (!buffer) return;
    this.voice?.stop(time);
    this.voice = this.sound.playBuffer(DRAFT, buffer, time, offset, this.meta?.tune);
    this.plain = buffer !== this.out.buffer;
    this._follow();
  }

  async _playPlain() {
    const { raw, fx } = this;
    this.player.stop();
    const { buffer } = await renderFx(raw, { ...fx, on: [] }, this.getTempo());
    if (this.raw === raw && this.dialog.open) this._play(undefined, buffer);
  }

  // Klingt gerade etwas, geht es an derselben Stelle mit den neuen Effekten weiter.
  _swap() {
    if (!this._sounding() || this.plain) return;
    if (this.player.playing && this.withBeat === 'track') {
      // Am Track ausgerichtet, nicht an der alten Aufnahme: Zuschnitt oder Verschiebung können sich geändert haben.
      const late = this.sound.now - this.round - this._voiceAt();
      if (late < 0) this._play(this.sound.now - late);
      else if (late < this.out.buffer.duration - 0.02) this._play(undefined, undefined, late);
      else { this.voice.stop(0); this.voice = null; }
      return;
    }
    const at = Math.max(this.sound.now, this.voice.start);
    const offset = (at - this.voice.start) * this.voice.rate;
    this.voice.stop(at);
    this.voice = offset < this.out.buffer.duration * Math.min(1, lengthFactor(this.meta?.tune)) - 0.02
      ? this.sound.playBuffer(DRAFT, this.out.buffer, at, offset, this.meta?.tune) : null;
  }

  // Schleife im Tempo des Songs, immer auf ganze Takte aufgerundet. Echo und Hall dürfen in die nächste Runde hineinklingen.
  _toggleLoop(withBeat = this.withBeat) {
    if (this.player.playing && this.withBeat === withBeat) { this.player.stop(); return; }
    // Vom Track oder zu ihm muss neu angefangen werden, zwischen den anderen beiden geht es nahtlos weiter.
    if (withBeat === 'track' || this.withBeat === 'track') this.player.stop();
    this.withBeat = withBeat;
    if (withBeat === 'track') { this._loopTrack(); this._paintLoops(); return; }
    if (this.player.mode !== 'loop') {
      let next = 0;
      this.player.playLoop((step, time) => {
        if (step >= next && step % STEPS_PER_BAR === 0 && this.out) {
          this._play(time);
          const bars = Math.max(1, Math.ceil(this.out.body / (this.player.secPerStep * STEPS_PER_BAR) - 0.05));
          next = step + bars * STEPS_PER_BAR;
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
      const on = this.player.playing && this.withBeat === withBeat;
      btn.textContent = on ? '■ Stopp' : text;
      btn.classList.toggle('active', on);
    }
  }

  // Wird auch gerufen, wenn das Abspielen woanders angehalten wurde.
  playStopped() {
    if (!this.dialog.open) return;
    // Der Teil ist zu Ende: noch kurz weiter aufnehmen, die letzte Silbe ist noch unterwegs.
    if (this.rec && this.track) { this.endTimer = setTimeout(() => this._finish(), (voiceDelay(this.sound.ctx, this.rec.delay) + AFTER) * 1000); return; }
    if (!this.raw) { this._paintListen(); return; }
    this._paintLoops();
    this.voice?.stop(0);
    this.voice = null;
  }

  // Abspielkopf über der fertigen Welle.
  _follow() {
    if (this.raf) return;
    const head = this.$('.rec-out .sound-playhead');
    const tick = () => {
      const { voice } = this;
      this.raf = 0;
      if (!voice || this.sound.now >= voice.end || !head.isConnected) { head.hidden = true; return; }
      const f = ((this.sound.now - voice.start) * voice.rate) / this.out.buffer.duration;
      head.hidden = this.plain || f < 0 || f > 1;
      head.style.left = f * 100 + '%';
      this.raf = requestAnimationFrame(tick);
    };
    tick();
  }

  // ---------- Bild ----------

  _draw() {
    const w = this.$('.rec-raw').clientWidth;
    const { raw, fx, out } = this, rw = w - 2 * PAD;
    const canvas = this.$('.rec-raw canvas');
    const { from, to } = this.view, at = (sec) => ((sec - from) / (to - from)) * rw;
    drawWave(canvas, raw.getChannelData(0).subarray(Math.round(from * raw.sampleRate), Math.round(to * raw.sampleRate)), RAW_COLOR, { w: rw, h: RAW_H, peak: this.peak });
    drawCut(canvas.getContext('2d'), this.grips, fx, raw.duration, at, rw, RAW_H);
    for (const { zoom, btn } of this.zoomBtns) {
      btn.classList.toggle('active', zoom === this.zoom);
      btn.setAttribute('aria-pressed', String(zoom === this.zoom));
    }
    if (!out) return;
    const result = this.$('.rec-out canvas');
    drawWave(result, out.buffer.getChannelData(0), OUT_COLOR, { w, h: OUT_H, peak: 1 });
    this.$('.rec-out .rec-label').textContent = `${fx.on.length ? 'Mit Effekten' : 'So klingt es'} · ${out.buffer.duration.toFixed(1).replace('.', ',')} s · Striche: Beats`;
    // Beats, damit man sieht, wie die Aufnahme im Takt liegt. Jeder vierte ist ein neuer Takt.
    const beat = 60 / this.getTempo(), ctx2 = result.getContext('2d');
    for (let n = 1; n * beat < out.buffer.duration; n++) {
      ctx2.fillStyle = n % 4 ? 'rgba(255, 255, 255, 0.13)' : 'rgba(255, 255, 255, 0.4)';
      ctx2.fillRect((n * beat / out.buffer.duration) * w, 0, 1, OUT_H);
    }
  }

  // Welchen Teil der Aufnahme das Bild zeigt: '' = alles, sonst nah am Anfang oder Ende des Zuschnitts.
  _look(zoom) {
    const all = this.raw.duration, cut = fxCut(this.fx, all);
    this.zoom = zoom;
    const span = zoom ? Math.min(all, Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, all * ZOOM))) : all;
    const from = zoom === 'start' ? cut.from - span * 0.3 : zoom === 'end' ? cut.to - span * 0.7 : 0;
    this.view = { from: Math.max(0, Math.min(from, all - span)) };
    this.view.to = this.view.from + span;
  }

  // ---------- Verwerfen und Speichern ----------

  _drop() {
    this.trash = { raw: this.raw, fx: this.fx, sync: this.sync };
    this.draft = null;
  }

  // Erst warten, bis der Klang zum jetzigen Stand fertig ausgerechnet ist.
  async _share() {
    await this.rendered;
    const { meta, fx, out } = this;
    if (!out) return;
    this.sound.sampleBuffers[DRAFT] = out.buffer;
    this.onShare({ id: meta?.id, name: this.$('.kit-name').value.trim() || meta?.name || 'Meine Aufnahme', fx, tune: meta?.tune },
      { playId: DRAFT, tune: meta?.tune, unsaved: !meta || JSON.stringify(fx) !== this.opened });
  }

  async _save(id, use) {
    if (this.saving) return;
    this.saving = true;
    const { raw, fx, meta } = this;
    let name = this.$('.kit-name').value.trim() || meta?.name || 'Meine Aufnahme';
    if (!id) name = freeName(name);
    this.$('.rec-problem').textContent = '';
    const place = this._inSong() && this.$('.kit-place input').checked ? this.sync.part.from * 4 + beatsIn(this.sync, this.shift, fx.from) : null;
    try {
      await this.onSave({ id, name, raw, fx, use, place, tune: meta?.tune, copyOf: meta?.id, bytes: meta ? undefined : encodeWav(raw.getChannelData(0), raw.sampleRate) });
      if (!meta) this.draft = null;
      this.raw = null; // gespeichert: beim Schließen nicht als Entwurf merken
      this.dialog.close();
    } catch (err) {
      this.$('.rec-problem').textContent = err.message;
    } finally { this.saving = false; }
  }
}

// Was man von einer Mischung hört: nur die Regler der Effekte, die an sind. Zum Vergleichen.
function soundOf(fx) {
  const mix = mixOf(fx);
  return JSON.stringify(EFFECTS.filter((e) => mix.on.includes(e.id)).map((e) => [e.id, ...e.knobs.map((k) => mix[k.key])]));
}

function sizeCanvas(canvas, w, h) {
  const dpr = window.devicePixelRatio || 1;
  canvas.style.width = w + 'px';
  canvas.style.height = h + 'px';
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);
  return ctx;
}
