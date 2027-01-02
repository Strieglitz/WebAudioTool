// Analyze: einen fertigen Song öffnen und sehen, wie schnell er ist, wo die Kicks sitzen und welche Töne der Bass spielt.
// Gerechnet wird in analyze.js. Der Song bleibt im Browser, er wird weder gespeichert noch hochgeladen. Am eigenen Song ändert sich nichts.

import { RATE, SURE } from './analyze.js';
import { Sound } from './sounds.js';

const BARS = 4, STEPS = 16;       // eine Reihe im Raster: vier Takte wie ein Baustein
const MAX_MINUTES = 15;
const KICK = 'hardkick', BASS = 'bass_offbeat'; // damit klingt das Erkannte zum Mithören
const AHEAD = 0.15;               // so viele Sekunden im Voraus wird geplant
const NOTE_H = 9, ROLL_MAX = 200; // Höhe einer Tonstufe und höchstens so hoch sind alle zusammen
const COLORS = { kick: '#ff4d6d', bass: '#f78c6b', bright: '#06d6a0' };

const el = (tag, className, text) => {
  const n = document.createElement(tag);
  if (className) n.className = className;
  if (text != null) n.textContent = text;
  return n;
};
const button = (className, text, onClick, title) => {
  const b = el('button', className, text);
  b.type = 'button';
  if (title) b.title = title;
  b.addEventListener('click', onClick);
  return b;
};
const clock = (s) => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, '0')}`;
const pitchText = (p) => (p > 0 ? `+${p}` : p < 0 ? `−${-p}` : '0');

export class AnalyzePanel {
  // onOpen: der Song soll anhalten.
  constructor({ button: openButton, dialog, onOpen }) {
    Object.assign(this, { dialog, onOpen });
    this.sound = new Sound();
    this.hear = { song: true, kick: false, bass: false };
    this.loop = true;
    this.job = 0;
    openButton.addEventListener('click', () => this.toggle());
    dialog.addEventListener('close', () => this.stop());
    dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });
    dialog.addEventListener('dragover', (e) => { e.preventDefault(); e.stopPropagation(); });
    dialog.addEventListener('drop', (e) => { e.preventDefault(); e.stopPropagation(); this._open(e.dataTransfer.files[0]); });
    this.file = Object.assign(el('input'), { type: 'file', accept: 'audio/*,.mp3,.wav,.flac,.ogg,.m4a', hidden: true });
    this.file.addEventListener('change', () => { this._open(this.file.files[0]); this.file.value = ''; });
    new ResizeObserver(() => this._drawMap()).observe(dialog);
  }

  get open() { return this.dialog.open; }

  toggle() {
    if (this.open) { this.dialog.close(); return; }
    this.onOpen();
    if (!this.dialog.children.length) this._build();
    this.dialog.showModal();
    this._drawMap();
  }

  // Tasten, solange das Fenster offen ist. Esc schließt es von selbst.
  key(e) {
    if (e.ctrlKey || e.metaKey) return;
    if (e.key === ' ') { e.preventDefault(); this._togglePlay(); }
    else if (e.key === 'a' || e.key === 'A') this.toggle();
    else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && this.found) { e.preventDefault(); this._go(this.from + (e.key === 'ArrowLeft' ? -this.shown : this.shown)); }
  }

  // ---------- Song öffnen und ausmessen ----------

  async _open(file) {
    if (!file) return;
    const job = ++this.job;
    this.stop();
    Object.assign(this, { name: file.name.replace(/\.[^.]+$/, ''), found: null, error: '', busy: 'Song wird geöffnet …', fix: {} });
    this._build();
    try {
      const ctx = this.sound.create();
      const buffer = await ctx.decodeAudioData(await file.arrayBuffer()).catch(() => { throw new Error('Diese Datei lässt sich nicht öffnen. MP3 und WAV gehen sicher.'); });
      if (buffer.duration > MAX_MINUTES * 60) throw new Error(`Der Song ist zu lang. Es gehen höchstens ${MAX_MINUTES} Minuten.`);
      if (buffer.duration < 3) throw new Error('Das ist zu kurz zum Ausmessen. Es braucht mindestens ein paar Takte.');
      const small = new OfflineAudioContext(1, Math.ceil(buffer.duration * RATE), RATE);
      const source = new AudioBufferSourceNode(small, { buffer });
      source.connect(small.destination);
      source.start();
      const song = (await small.startRendering()).getChannelData(0);
      if (job !== this.job) return;
      this.buffer = buffer;
      await this._measure({ song, fix: this.fix }, [song.buffer]);
    } catch (err) {
      if (job === this.job) this._fail(err);
    }
  }

  _fail(err) {
    Object.assign(this, { busy: '', found: null, error: err.message });
    this._build();
  }

  // Im Hintergrund ausmessen. Nur die jüngste Anfrage zählt.
  async _measure(what, hand = []) {
    const job = ++this.job;
    this.busy = 'Song wird ausgemessen …';
    this._paintBusy(0);
    const at = this.found && what.fix ? this._time(this.from * STEPS) : null;
    let found;
    try { found = await this._ask(job, what, hand); } catch (err) { if (job === this.job) this._fail(err); return; }
    const fresh = at === null;
    this.busy = '';
    this.found = found;
    if (fresh) this.shown = found.loop?.bars > BARS ? BARS * 2 : BARS;
    this.from = this._clamp(fresh ? found.first : Math.round((at - found.start) / found.step / STEPS));
    this.kicks = new Map(found.kicks.map((k) => [k.s, k]));
    this.bright = new Map(found.bright.map((k) => [k.s, k]));
    this._build();
  }

  _ask(job, what, hand) {
    return new Promise((done, fail) => {
      if (!this.worker) this.worker = new Worker(new URL('./analyze-worker.js', import.meta.url), { type: 'module' });
      this.worker.onerror = (e) => { e.preventDefault?.(); this.worker = null; fail(new Error('Das Ausmessen hat nicht geklappt.')); };
      this.worker.onmessage = ({ data }) => {
        if (data.job !== this.job) return;
        if (data.progress != null) this._paintBusy(data.progress);
        else if (data.error) { console.warn(data.error); fail(new Error('Das Ausmessen hat nicht geklappt.')); }
        else done(data.done);
      };
      this.worker.postMessage({ job, ...what }, hand);
    });
  }

  // Tempo oder die 1 von Hand richtigstellen. Beim Tempo bleibt die 1, wo sie ist.
  async _fix(change) {
    this.stop();
    this.fix = { ...this.fix, one: this._time(this.found.first * STEPS), ...change };
    await this._measure({ fix: this.fix });
  }

  _time(step) { return this.found.start + step * this.found.step; }
  _clamp(bar) { return Math.max(0, Math.min(Math.max(0, this.found.bars - this.shown), bar)); }

  _go(bar) {
    const from = this._clamp(bar);
    if (from === this.from) return;
    const playing = this.playing;
    this.stop();
    this.from = from;
    this._paint();
    if (playing) this._play();
  }

  // ---------- Klang ----------

  _togglePlay() {
    if (!this.found || this.busy) return;
    if (this.playing) this.stop(); else this._play();
  }

  _play() {
    this.stop();
    const ctx = this.sound.ensure(), { from, shown, found } = this;
    const startStep = from * STEPS, endStep = this.loop ? Math.min((from + shown) * STEPS, found.steps) : found.steps;
    const a = Math.max(0, this._time(startStep)), b = Math.min(this.buffer.duration, this._time(endStep));
    if (b - a < 0.05) return;
    const source = new AudioBufferSourceNode(ctx, { buffer: this.buffer, loop: this.loop, loopStart: a, loopEnd: b });
    this.songGain = new GainNode(ctx, { gain: this.hear.song ? 0.7 : 0 });
    source.connect(this.songGain).connect(ctx.destination);
    const t0 = ctx.currentTime + 0.08;
    source.start(t0, a);
    source.onended = () => { if (this.playing?.source === source) this.stop(); };
    // next: der nächste Step, der geplant wird, gezählt ohne Umlauf. Alles hängt an t0, so läuft nichts auseinander.
    this.playing = { source, t0, a, b, startStep, count: endStep - startStep, next: 0, timer: setInterval(() => this._plan(), 50) };
    this._plan();
    this._paintPlay();
    this._frame();
  }

  stop() {
    const p = this.playing;
    if (!p) return;
    this.playing = null;
    clearInterval(p.timer);
    p.source.stop();
    this._paintPlay();
    this._paintNow(null);
  }

  // Erkannte Kicks und Töne über den Song legen.
  _plan() {
    const p = this.playing, { found } = this, until = this.sound.ctx.currentTime + AHEAD;
    for (; ; p.next++) {
      if (!this.loop && p.next >= p.count) return;
      const s = p.startStep + (p.next % p.count), time = p.t0 + Math.floor(p.next / p.count) * (p.b - p.a) + this._time(s) - p.a;
      if (time > until) return;
      if (time < p.t0 - 0.01) continue;
      if (this.hear.kick && this.kicks.get(s)?.sure >= SURE) this.sound.play(KICK, time, 0.9);
      if (!this.hear.bass) continue;
      for (const n of found.bass) if (n.s === s && n.sure >= SURE) this.sound.playNote(BASS, n.p, n.len * found.step * 0.95, time, 0.9);
    }
  }

  // Wo der Song gerade ist, in Sekunden.
  _now() {
    const p = this.playing, t = Math.max(0, this.sound.ctx.currentTime - p.t0);
    return p.a + (this.loop ? t % (p.b - p.a) : t);
  }

  _frame() {
    if (!this.playing || !this.open) return;
    requestAnimationFrame(() => this._frame());
    const now = this._now(), step = Math.floor((now - this.found.start) / this.found.step);
    // Ohne Loop blättert das Raster mit.
    if (!this.loop && step >= (this.from + this.shown) * STEPS) { this.from = this._clamp(Math.floor(step / STEPS)); this._paint(); }
    this._paintNow(now, step);
  }

  // ---------- Anzeige ----------

  _build() {
    const head = el('div', 'kit-head'), close = button('btn ghost small', '✕', () => this.dialog.close(), 'Schließen (Esc)');
    close.setAttribute('aria-label', 'Analyze schließen');
    head.append(el('h2', '', 'Analyze: Was steckt in einem Song?'), close);
    const pick = button('btn', this.found ? 'Anderen Song öffnen' : 'Song auswählen', () => this.file.click());
    const page = [head, this.file];
    if (this.busy) {
      this.bar = el('progress');
      this.bar.max = 1;
      this.busyText = el('p', 'an-busy-text');
      this.busyText.setAttribute('role', 'status');
      const box = el('div', 'an-drop');
      box.append(el('strong', '', this.name), this.busyText, this.bar);
      page.push(box);
    } else if (!this.found) {
      const box = el('div', 'an-drop');
      box.append(el('strong', '', 'Zieh einen Song hier hinein'), pick, el('p', 'muted', 'MP3, WAV und andere Klang-Dateien. Der Song bleibt auf deinem Rechner und wird nicht gespeichert.'));
      if (this.error) { const p = el('p', 'an-error', this.error); p.setAttribute('role', 'alert'); box.append(p); }
      page.push(box, el('p', 'muted', 'Du siehst danach die BPM, wo die Kicks sitzen, wie lang ihr Muster ist und wie hoch die Bass-Töne sind. Das ist gemessen und geschätzt. Wo es unsicher ist, steht es dabei.'));
    } else {
      const title = el('div', 'an-title');
      title.append(el('strong', '', this.name), pick);
      page.push(title, this._facts(), this._overview(), this._tools(), this.rowsBox = el('div', 'an-rows'), this._legend());
    }
    this.dialog.replaceChildren(...page);
    if (this.busy) this._paintBusy(0);
    if (this.found && !this.busy) this._paint();
  }

  _paintBusy(x) {
    if (this.found && !this.bar?.isConnected) { this._build(); return; }
    if (!this.bar) return;
    this.bar.value = x;
    this.busyText.textContent = this.busy;
  }

  _facts() {
    const { found } = this, box = el('div', 'an-facts');
    const fact = (name, value, note, doubt) => {
      const f = el('div', `an-fact${doubt ? ' doubt' : ''}`);
      f.append(el('span', 'muted', name), value, el('p', '', note));
      box.append(f);
      return f;
    };
    const tempo = el('div', 'an-bpm'), input = el('input');
    Object.assign(input, { type: 'number', min: 40, max: 300, step: 0.01, value: found.bpm, title: 'Stimmt es nicht? Hier das richtige Tempo eintragen' });
    input.setAttribute('aria-label', 'BPM');
    input.addEventListener('change', () => { const bpm = Number(input.value); if (bpm >= 40 && bpm <= 300) this._fix({ bpm }); else input.value = found.bpm; });
    tempo.append(input, el('strong', '', 'BPM'),
      button('btn small', '÷2', () => this._fix({ bpm: found.bpm / 2 }), 'Halb so schnell: wenn im Raster nur auf jedem zweiten Beat ein Kick liegt'),
      button('btn small', '×2', () => this._fix({ bpm: found.bpm * 2 }), 'Doppelt so schnell: wenn im Raster zu viele Kicks in einem Beat liegen'));
    const shaky = found.tempoSure < 0.5;
    fact('Tempo', tempo, this.fix.bpm ? (found.steady ? 'Von dir eingestellt, die Kicks passen dazu.' : 'Von dir eingestellt, aber die Kicks passen nicht dazu.')
      : !found.steady ? 'Unsicher: Die Schläge passen auf kein festes Raster. Vielleicht wechselt das Tempo.'
        : shaky ? 'Unsicher: Es sind kaum klare Kicks zu finden.' : 'Sicher: Die Kicks liegen genau auf diesem Raster.', shaky || !found.steady);
    const { loop } = found, clear = loop?.sure >= 0.85;
    fact('Kick-Muster', el('strong', 'an-big', loop ? (loop.bars === 1 ? '1 Takt' : `${loop.bars} Takte`) : 'kein festes'),
      !loop ? 'Es wiederholt sich nicht regelmäßig.' : clear ? 'So lang ist es, dann fängt es von vorne an.' : 'So lang ist es ungefähr. Es wird im Song öfter verändert.', !clear);
    const first = found.kicks.find((k) => k.sure >= SURE);
    fact('Erster Kick', el('strong', 'an-big', first ? clock(this._time(first.s)) : 'keiner'), first ? `In Takt ${Math.floor(first.s / STEPS) + 1}.` : 'Kein Klang fällt so schnell von hoch nach tief, wie es ein Kick tut.', !first);
    const one = el('div', 'an-bpm');
    const sureOne = this.fix.moved || found.oneSure >= 0.3;
    one.append(el('strong', 'an-big', this.fix.moved ? 'verschoben' : sureOne ? 'gefunden' : 'geraten'), button('btn small', '1 Beat später', () => this._fix({ moved: true, one: this._time(found.first * STEPS + 4) }), 'Fängt der Takt im Raster an der falschen Stelle an? Dann hier weiterschieben'));
    fact('Die 1 vom Takt', one, this.fix.moved ? 'Von dir eingestellt.' : sureOne ? 'Hier fangen neue Teile an.' : 'Unsicher. Klingt der Anfang falsch, schieb sie weiter.', !sureOne);
    return box;
  }

  _overview() {
    this.map = el('div', 'an-map');
    this.canvas = el('canvas');
    this.view = el('div', 'an-view');
    this.needle = el('div', 'an-needle');
    this.needle.hidden = true;
    this.map.append(this.canvas, this.view, this.needle);
    this.map.title = 'Klick: zu dieser Stelle springen';
    this.map.addEventListener('click', (e) => {
      const { left, width } = this.map.getBoundingClientRect(), t = ((e.clientX - left) / width) * this.found.length;
      const bar = Math.floor((t - this.found.start) / this.found.step / STEPS);
      // In Vierer-Schritten ab der Stelle, an der das Muster anfängt. So steht im Raster immer ein ganzes.
      const { first } = this.found;
      this._go(first % BARS + Math.floor((bar - (first % BARS)) / BARS) * BARS);
    });
    return this.map;
  }

  // Der ganze Song: Höhen, Mitten und Tiefen übereinander, darunter ein Strich für jeden Takt mit Kick.
  _drawMap() {
    const { map, canvas, found } = this;
    if (!found || !map?.isConnected || !map.clientWidth) return;
    const w = map.clientWidth, h = map.clientHeight, dpr = window.devicePixelRatio || 1, wave = h - 24;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    const g = canvas.getContext('2d');
    g.scale(dpr, dpr);
    const colors = [COLORS.kick, '#8f9bb8', COLORS.bright];
    found.map.forEach((levels, i) => {
      g.fillStyle = colors[i];
      g.globalAlpha = [0.55, 0.6, 0.6][i];
      const size = [1, 0.6, 0.3][i], each = w / levels.length;
      levels.forEach((v, k) => { const high = Math.max(0.5, v * wave * size); g.fillRect(k * each, wave - high, each + 0.3, high); });
    });
    g.globalAlpha = 1;
    const perBar = new Uint8Array(found.bars), x = (t) => (t / found.length) * w;
    for (const k of found.kicks) if (k.sure >= SURE) perBar[Math.floor(k.s / STEPS)]++;
    perBar.forEach((n, b) => { if (!n) return; g.fillStyle = COLORS.kick; g.globalAlpha = Math.min(1, 0.3 + n / 8); g.fillRect(x(this._time(b * STEPS)), wave + 3, Math.max(1, x(found.step * STEPS) - 0.5), 5); });
    g.globalAlpha = 1;
    g.fillStyle = '#9aa3b8';
    g.font = '11px system-ui, sans-serif';
    const every = [10, 15, 30, 60, 120].find((s) => x(s) > 45) || 300;
    for (let t = 0; x(t) < w - 28; t += every) g.fillText(clock(t), x(t) + 1, h - 2);
  }

  _tools() {
    const bar = el('div', 'ref-bar');
    this.playBtn = button('btn play', '', () => this._togglePlay(), 'Leertaste');
    this.loopBtn = button('btn small', '⟳ Loop', () => { this._keepPlaying(() => { this.loop = !this.loop; }); }, 'Nur die Takte im Raster immer wieder spielen');
    bar.append(this.playBtn, this.loopBtn, el('span', 'muted', 'Zu hören:'));
    this.hearBtns = [['song', 'Song', 'Der Song selbst'], ['kick', 'Erkannter Kick', 'Legt auf jeden erkannten Kick einen aus dem Tool. Fallen beide genau zusammen, stimmt das Muster'], ['bass', 'Erkannter Bass', 'Spielt die erkannten Töne mit einem Bass aus dem Tool. Gut zum Vergleichen: Song aus und wieder an']].map(([id, name, title]) => {
      const b = button('btn small', name, () => {
        this.hear[id] = !this.hear[id];
        if (id === 'song' && this.songGain) this.songGain.gain.value = this.hear.song ? 0.7 : 0;
        this._paintPlay();
      }, title);
      bar.append(b);
      return [id, b];
    });
    const nav = el('div', 'an-nav');
    this.where = el('span', 'an-where');
    this.sizeBtn = button('btn small', '', () => this._keepPlaying(() => { this.shown = this.shown === BARS ? BARS * 2 : BARS; this.from = this._clamp(this.from); this._paint(); }));
    this.back = button('btn small', '←', () => this._go(this.from - this.shown), 'Takte davor (Pfeiltaste links)');
    this.next = button('btn small', '→', () => this._go(this.from + this.shown), 'Takte danach (Pfeiltaste rechts)');
    nav.append(this.sizeBtn, this.back, this.where, this.next);
    bar.append(nav);
    return bar;
  }

  _keepPlaying(change) {
    const playing = this.playing;
    this.stop();
    change();
    this._paintPlay();
    if (playing) this._play();
  }

  _legend() {
    const box = el('div', 'an-legend muted');
    const item = (className, color, text) => {
      const i = el('i', `an-mark ${className}`), span = el('span', '', text);
      i.style.setProperty('--rc', color);
      const one = el('span', 'an-item');
      one.append(i, span);
      box.append(one);
    };
    item('hit', COLORS.kick, 'sicher erkannt');
    item('hit doubt', COLORS.kick, 'nur Umriss: unsicher, selbst hinhören');
    item('covered', COLORS.bass, 'Kick liegt darüber, der Ton ist nicht zu erkennen');
    box.append(el('p', '', 'Die Zahlen an den Tönen sind die Höhen im Raster vom Tool: 0 ist der Grundton, +7 heißt sieben Stufen darüber. Spielen viele Sounds zusammen, zeigt die Bass-Zeile oft eine Melodie oder einen falschen Ton. Am besten passt es, wo nur Kick und Bass laufen. Ein heller Schlag genau auf einem Kick wird nicht erkannt.'));
    return box;
  }

  _paint() {
    const { found, from, shown } = this;
    this.cells = new Map();
    this.rowsBox.replaceChildren();
    for (let b = from; b < Math.min(found.bars, from + shown); b += BARS) this.rowsBox.append(this._row(b));
    this.where.textContent = `Takt ${from + 1} bis ${Math.min(found.bars, from + shown)} · ${clock(this._time(from * STEPS))}`;
    this.sizeBtn.textContent = shown === BARS ? '8 Takte zeigen' : '4 Takte zeigen';
    this.back.disabled = from <= 0;
    this.next.disabled = from + shown >= found.bars;
    this.view.style.left = `${Math.max(0, this._time(from * STEPS) / found.length) * 100}%`;
    this.view.style.width = `${((shown * STEPS * found.step) / found.length) * 100}%`;
    this._drawMap();
    this._paintPlay();
  }

  // Vier Takte: Zählzeiten, Kick, helle Schläge und darunter die Töne auf ihrer Höhe.
  _row(bar) {
    const { found } = this, first = bar * STEPS, grid = el('div', 'an-grid');
    const place = (s) => `Takt ${Math.floor(s / STEPS) + 1}, Beat ${(Math.floor(s / 4) % 4) + 1}, Step ${(s % STEPS) + 1}`;
    const line = (name, color, draw) => {
      const label = el('span', 'an-name', name), cells = el('div', 'an-cells');
      label.style.color = color;
      for (let i = 0; i < BARS * STEPS; i++) {
        const c = el('i'), s = first + i;
        c.style.gridColumn = i + 1 + Math.floor(i / STEPS); // zwischen den Takten ist eine schmale Spalte frei
        c.style.setProperty('--rc', color);
        if (i % 8 < 4) c.classList.add('lit');
        if (s < found.steps) draw(c, s);
        cells.append(c);
      }
      grid.append(label, cells);
      return cells;
    };
    line('', '', (c, s) => {
      if (s % 4) return;
      c.textContent = s % STEPS ? `${Math.floor(s / STEPS) + 1}.${(s % STEPS) / 4 + 1}` : `${s / STEPS + 1}`;
      if (s % STEPS === 0) c.classList.add('one');
    }).classList.add('an-count');
    const mark = (c, s) => { if (!this.cells.has(s)) this.cells.set(s, []); this.cells.get(s).push(c); };
    line('Kick', COLORS.kick, (c, s) => {
      mark(c, s);
      const k = this.kicks.get(s);
      if (!k) return;
      c.classList.add('hit');
      c.classList.toggle('doubt', k.sure < SURE);
      if (k.sure < SURE) c.textContent = '?';
      c.title = `${place(s)}: ${k.sure < SURE ? 'vielleicht ein Kick' : 'Kick'}`;
    });
    line('Hi-Hat, Clap, Snare', COLORS.bright, (c, s) => {
      mark(c, s);
      const k = this.bright.get(s);
      if (!k) return;
      c.classList.add('soft');
      c.style.setProperty('--v', k.v);
      c.title = `${place(s)}: heller Schlag`;
    });
    const end = first + BARS * STEPS, notes = found.bass.filter((n) => n.s < end && n.s + n.len > first);
    const low = Math.min(...notes.map((n) => n.p), 0), high = Math.max(...notes.map((n) => n.p), 0), size = Math.min(NOTE_H, (ROLL_MAX - 18) / (high - low + 1));
    const roll = line('Bass-Töne', COLORS.bass, (c, s) => {
      mark(c, s);
      if (this.kicks.get(s)?.sure >= SURE) c.classList.add('covered');
    });
    roll.classList.add('an-roll');
    roll.style.height = `${Math.round((high - low) * size + 30)}px`;
    for (const n of notes) {
      const a = Math.max(0, n.s - first), b = Math.min(BARS * STEPS, n.s + n.len - first) - 1, note = el('b', n.sure < SURE ? 'doubt' : '', pitchText(n.p));
      note.style.gridColumn = `${a + 1 + Math.floor(a / STEPS)} / ${b + 2 + Math.floor(b / STEPS)}`;
      note.style.top = `${Math.round((high - n.p) * size + 7)}px`;
      note.style.setProperty('--rc', COLORS.bass);
      note.title = `${place(n.s)}: ${n.p ? `${pitchText(n.p)} ${n.p > 0 ? 'über' : 'unter'} dem Grundton` : 'Grundton'}, ${n.len === 1 ? '1 Step' : `${n.len} Steps`} lang${n.sure < SURE ? ', unsicher' : ''}`;
      roll.append(note);
    }
    return grid;
  }

  _paintPlay() {
    if (!this.playBtn) return;
    this.playBtn.textContent = this.playing ? '■ Stopp' : '► Anhören';
    this.playBtn.classList.toggle('active', !!this.playing);
    for (const [b, on] of [[this.loopBtn, this.loop], ...this.hearBtns.map(([id, b]) => [b, this.hear[id]])]) {
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', String(on));
    }
  }

  _paintNow(now, step) {
    if (!this.needle) return;
    this.needle.hidden = now == null;
    if (now != null) this.needle.style.left = `${(now / this.found.length) * 100}%`;
    if (step === this.lit) return;
    for (const c of this.cells?.get(this.lit) || []) c.classList.remove('now');
    for (const c of this.cells?.get(step) || []) c.classList.add('now');
    this.lit = step;
  }
}
