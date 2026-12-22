// Fenster „Baukasten“: einen Sound aus Zutaten selbst bauen (welche, steht in kits.js).
// Oben Startpunkte und Zufall, in der Mitte die Welle mit Punkten zum Anfassen, darunter eine Karte pro Zutat.
// Alles klingt sofort. Läuft eine Schleife (🔁), hört man jede Änderung ab dem nächsten Schlag.

import { registerCustom } from './instruments.js';
import { KITS, cleanParams, cutOf, fromPos, playsNotes, randomParams, renderKit, renderWhole, toPos } from './kits.js';
import { kickPitch } from './kick-synth.js';
import { listLibrary } from './samples.js';
import { NOTE_SEC } from './sounds.js';
import { lengthFactor, pitchFactor, tuneText } from './tune.js';

const DRAFT = 'kit_draft'; // Kennung, unter der der gerade gebaute Sound klingt, solange er nicht gespeichert ist
const NAME_MAX = 24;
const TOP = 24;            // Streifen über der Welle mit den Griffen für Anfang und Ende
const WAVE_H = 220;
const VIEW_H = TOP + WAVE_H;
const PAD = 16;            // Platz links und rechts für die Punkte
const LOW_HZ = 28, HIGH_HZ = 2200; // unterer und oberer Rand der Tonhöhen-Linie
const CUT_COLOR = '#7ee0a1';
const TEXT_KEYS = 'input:not([type=range]), select, textarea'; // hier gehört die Leertaste dem Feld

export class KitPanel {
  constructor({ dialog, sound, player, getTempo, getBaustein, onSave }) {
    Object.assign(this, { dialog, sound, player, getTempo, getBaustein, onSave });
    this.withBeat = false; // welche Schleife die Leertaste startet: die zuletzt benutzte
    this.drafts = {};   // angefangene, noch nicht gespeicherte Sounds pro Baukasten
    this.onKey = (e) => this._key(e);
    dialog.addEventListener('close', () => this._closed());
    // Klick neben das Fenster schließt es. Der Entwurf bleibt.
    dialog.addEventListener('pointerdown', (e) => { if (e.target === dialog) dialog.close(); });
    window.addEventListener('resize', () => { if (dialog.open) this._draw(); });
  }

  // meta: gebauter Sound aus der Bibliothek zum Umbauen. Fehlt er, geht es mit dem letzten Entwurf weiter.
  open(kitId, meta) {
    this.player.stop();
    this.kitId = kitId;
    this.kit = KITS[kitId];
    this.meta = meta;
    this.tune = meta?.tune;
    this.params = cleanParams(kitId, meta ? meta.params : this.drafts[kitId]);
    this.saved = this.params;
    this.history = [];
    this._build();
    this._apply();
    this.dialog.showModal();
    this._draw(); // erst jetzt steht die Breite fest
    window.addEventListener('keydown', this.onKey, true);
  }

  _closed() {
    window.removeEventListener('keydown', this.onKey, true);
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    if (this.player.mode === 'loop') this.player.stop();
    if (!this.meta) this.drafts[this.kitId] = this.params;
  }

  // Solange das Fenster offen ist, gelten die Tastenkürzel vom Rest des Tools nicht.
  _key(e) {
    e.stopPropagation();
    // Griffe für Anfang und Ende: Pfeiltasten schieben um 1 ms, mit Shift um 10.
    const grip = this.grips.find((g) => g.el === e.target);
    if (grip && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      e.preventDefault();
      grip.move(grip.ms() + (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 10 : 1));
      this._commit();
      return;
    }
    if (e.key !== ' ' || e.target.closest?.(TEXT_KEYS)) return;
    e.preventDefault();
    if (!e.repeat) this._toggleLoop();
  }

  _build() {
    const { kit, dialog } = this;
    dialog.innerHTML = `
      <div class="kit-head">
        <h2></h2>
        <button class="btn ghost small kit-close" type="button" title="Schließen (Esc)" aria-label="Schließen">✕</button>
      </div>
      <div class="kit-starts"><span class="muted">Anfangen mit</span></div>
      <div class="kit-view">
        <canvas title="Klicken: anhören"></canvas>
        <div class="sound-playhead" hidden></div>
      </div>
      <div class="kit-listen">
        <button class="btn kit-once" type="button">▶ Anhören</button>
        <button class="btn kit-loop" type="button" title="Läuft durch, bis du stoppst. Jede Änderung hörst du beim nächsten Schlag. (Leertaste)"></button>
        <button class="btn kit-beat" type="button" ></button>
        <span class="muted kit-bpm"></span>
        <span class="muted kit-tune"></span>
        <button class="btn small ghost kit-uncut" type="button" title="Anfang und Ende zurücksetzen, wieder den ganzen Sound nehmen" hidden></button>
      </div>
      <div class="kit-groups"></div>
      <form class="kit-save">
        <label>Name <input class="kit-name" type="text" maxlength="${NAME_MAX}" spellcheck="false" autocomplete="off"></label>
        <label class="kit-use"><input type="checkbox" checked><span></span></label>
        <button class="btn kit-store" type="submit"></button>
        <button class="btn ghost kit-copy" type="button">Als neuen Sound speichern</button>
      </form>`;
    const $ = (sel) => dialog.querySelector(sel);
    $('h2').textContent = this.meta ? `🛠️ „${this.meta.name}“ umbauen` : `🛠️ ${kit.name} selbst bauen`;
    $('.kit-close').addEventListener('click', () => dialog.close());

    const button = (text, title, onClick) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn small';
      b.textContent = text;
      b.title = title;
      b.addEventListener('click', onClick);
      $('.kit-starts').appendChild(b);
      return b;
    };
    for (const p of kit.presets) button(p.name, `Alle Regler auf „${p.name}“ stellen`, () => this._jump(p.params));
    button('🎲 Zufall', 'Eine zufällige Mischung. Einfach öfter klicken, bis etwas Gutes kommt.', () => this._jump(randomParams(this.kitId)));
    this.undoBtn = button('↶ Zurück', 'Letzte Änderung zurücknehmen', () => this._undo());

    this.canvas = $('canvas');
    this.head = $('.sound-playhead');
    this.canvas.addEventListener('click', () => this._listen(true));
    $('.kit-once').addEventListener('click', () => this._listen(true));
    this.loopBtns = [
      { btn: $('.kit-loop'), text: `🔁 ${kit.name} loopen`, withBeat: false },
      { btn: $('.kit-beat'), text: '🔁 Mit Beat loopen', withBeat: true },
    ];
    for (const { btn, withBeat } of this.loopBtns) btn.addEventListener('click', () => this._toggleLoop(withBeat));
    $('.kit-beat').title = `Dasselbe mit ${kit.loop.withText} dazu`;
    this._paintLoops();
    $('.kit-bpm').textContent = `${this.getTempo()} BPM`;
    // Eine veränderte Kopie eines gebauten Sounds bringt ihre einfachen Klang-Regler mit.
    if (this.tune) $('.kit-tune').textContent = `dazu 🎛️ ${tuneText(this.tune)}`;

    this.knobs = [];
    this.switches = [];
    $('.kit-groups').style.setProperty('--cards', kit.groups.length);
    for (const g of kit.groups) $('.kit-groups').appendChild(this._groupCard(g));
    this.grips = this._grips($('.kit-view'));
    this.uncutBtn = $('.kit-uncut');
    this.uncutBtn.addEventListener('click', () => this._jump({ ...this.params, from: undefined, to: undefined }));
    this.handles = kit.handles ? this._handles($('.kit-view')) : [];

    this.nameInput = $('.kit-name');
    this.nameInput.value = this.meta ? this.meta.name : freeName(kit.myName);
    const b = this.getBaustein();
    const offer = b && !(this.meta && b.instruments.includes(this.meta.id));
    $('.kit-use').hidden = !offer;
    if (offer) $('.kit-use span').textContent = `gleich in den Baustein „${b.name}“`;
    const use = () => offer && $('.kit-use input').checked;
    $('.kit-store').textContent = this.meta ? '💾 Änderungen speichern' : '💾 Speichern';
    $('.kit-store').title = this.meta ? 'Gilt überall, wo du den Sound benutzt, auch in anderen Songs' : 'Kommt in die Bibliothek unter „Eigene Sounds“';
    $('.kit-copy').hidden = !this.meta;
    $('.kit-copy').title = `„${this.meta?.name}“ bleibt, wie er ist`;
    $('.kit-save').addEventListener('submit', (e) => { e.preventDefault(); this._save(this.meta?.id, use()); });
    $('.kit-copy').addEventListener('click', () => this._save(undefined, use()));
  }

  _groupCard(g) {
    const card = document.createElement('section');
    card.className = 'kit-group';
    card.style.setProperty('--kc', g.color);
    const head = document.createElement(g.off ? 'label' : 'div');
    head.className = 'kit-group-head';
    if (g.off) {
      const sw = document.createElement('input');
      sw.type = 'checkbox';
      sw.title = `${g.name} aus- und einschalten, um den Unterschied zu hören`;
      sw.addEventListener('change', () => {
        const off = (this.params.off || []).filter((id) => id !== g.id);
        if (!sw.checked) off.push(g.id);
        this._jump({ ...this.params, off });
      });
      // Nach einem Mausklick den Fokus abgeben, damit die Leertaste wieder den Beat startet.
      sw.addEventListener('click', (e) => { if (e.detail) sw.blur(); });
      head.appendChild(sw);
      this.switches.push({ g, sw, card });
    }
    const name = document.createElement('strong');
    name.textContent = g.name;
    head.appendChild(name);
    const tip = document.createElement('p');
    tip.className = 'kit-tip';
    tip.textContent = g.tip;
    card.append(head, tip);
    for (const k of g.knobs) card.appendChild(this._knob(g, k));
    return card;
  }

  _knob(g, k) {
    const row = document.createElement('label');
    row.className = 'kit-knob';
    const name = document.createElement('span');
    name.textContent = k.name;
    const val = document.createElement('output');
    const input = document.createElement('input');
    input.type = 'range';
    // Regler mit log laufen von 0 bis 1 und werden umgerechnet, die anderen direkt in ihrer Einheit.
    [input.min, input.max, input.step] = k.log ? ['0', '1', '0.01'] : [k.min, k.max, k.step].map(String);
    input.setAttribute('aria-label', `${g.name}: ${k.name}`);
    const tip = document.createElement('span');
    tip.className = 'kit-tip';
    tip.textContent = k.tip;
    input.addEventListener('input', () => {
      const v = Number(input.value);
      // Wer an einer ausgeschalteten Zutat dreht, will sie hören.
      const off = (this.params.off || []).filter((id) => id !== g.id);
      this._set({ ...this.params, off, [k.key]: k.log ? fromPos(k, v) : v }, input);
    });
    input.addEventListener('change', () => this._commit());
    input.addEventListener('pointerup', () => input.blur());
    row.append(name, val, input, tip);
    this.knobs.push({ k, input, val });
    return row;
  }

  // ---------- Werte ändern ----------

  _set(params, source) {
    this.params = cleanParams(this.kitId, params);
    this._apply(source);
  }

  // Nach dem Loslassen: anhören und den Stand davor für „Zurück“ merken.
  _commit() {
    if (JSON.stringify(this.params) !== JSON.stringify(this.saved)) this.history.push(this.saved);
    this.saved = this.params;
    this.undoBtn.disabled = !this.history.length;
    this._listen(false);
  }

  _jump(params) { this._set(params); this._commit(); }

  _undo() {
    if (!this.history.length) return;
    this.saved = this.history.pop();
    this._set(this.saved);
    this._commit();
  }

  // source: der Regler, der gerade bewegt wird. Seine Stellung bleibt, sonst käme er mit den Pfeiltasten nicht vom Fleck.
  _apply(source) {
    registerCustom({ id: DRAFT, kit: this.kitId, params: this.params, tune: this.tune });
    for (const { k, input, val } of this.knobs) {
      const v = this.params[k.key];
      if (input !== source) input.value = String(k.log ? toPos(k, v) : v);
      val.textContent = k.top && v >= k.max ? k.top : `${v} ${k.unit}`;
      input.setAttribute('aria-valuetext', val.textContent);
    }
    for (const { g, sw, card } of this.switches) {
      sw.checked = !this.params.off?.includes(g.id);
      card.classList.toggle('off', !sw.checked);
    }
    this.undoBtn.disabled = !this.history.length;
    if (this.drawing) return;
    this.drawing = requestAnimationFrame(() => { this.drawing = 0; if (this.dialog.open) this._draw(); });
  }

  // ---------- Anhören ----------

  // always: auch wenn der Beat läuft (dort hört man die Änderung sowieso).
  _listen(always) {
    if (this.player.playing && !always) return;
    this._hit(this.sound.now);
  }

  // p, dur: höher/tiefer und Länge des Tons, nur bei Synths.
  _hit(time, p = 0, dur = NOTE_SEC) {
    if (playsNotes(this.kitId)) this.sound.playNote(DRAFT, p, dur, time);
    else this.sound.play(DRAFT, time);
    (this.hits ||= []).push(time);
    if (!this.raf) this.raf = requestAnimationFrame(() => this._frame());
  }

  // Schleife im Tempo des Songs. withBeat: mit Begleitung, sonst nur der Sound allein (was genau, steht in kits.js).
  // Läuft schon die andere, wird ohne Pause umgeschaltet.
  _toggleLoop(withBeat = this.withBeat) {
    if (this.player.mode === 'loop' && this.withBeat === withBeat) { this.player.stop(); return; }
    this.withBeat = withBeat;
    if (this.player.mode !== 'loop') {
      this.player.playLoop((step, time) => {
        const { loop } = this.kit;
        const at = step % 16;
        for (const hit of this.withBeat ? loop.beat : loop.alone) {
          const [s, p, len] = [hit].flat();
          if (s === at) this._hit(time, p, len && len * this.player.secPerStep);
        }
        if (!this.withBeat) return;
        for (const [id, steps, gain] of loop.with) if (steps.includes(at)) this.sound.play(id, time, gain);
      });
    }
    this._paintLoops();
  }

  _paintLoops() {
    for (const { btn, text, withBeat } of this.loopBtns) {
      const on = this.player.mode === 'loop' && this.withBeat === withBeat;
      btn.textContent = on ? '■ Stopp' : text;
      btn.classList.toggle('active', on);
    }
  }

  // Wird auch gerufen, wenn das Abspielen woanders angehalten wurde.
  playStopped() { if (this.loopBtns) this._paintLoops(); }

  // Abspielkopf läuft bei jedem Schlag über die Welle.
  _frame() {
    const now = this.sound.ctx.currentTime;
    while (this.hits.length > 1 && this.hits[1] <= now) this.hits.shift();
    const ms = (now - this.hits[0]) * 1000;
    if (ms > this.lengthMs && this.hits.length === 1) {
      this.hits = [];
      this.raf = 0;
      this.head.hidden = true;
      return;
    }
    this.head.hidden = ms < 0 || ms > this.lengthMs || this.fromMs + ms > this.kit.view;
    this.head.style.left = this._x(this.fromMs + ms) + 'px';
    this.raf = requestAnimationFrame(() => this._frame());
  }

  // ---------- Bild ----------

  _x(ms) { return PAD + (ms / this.kit.view) * (this.width - 2 * PAD); }
  _y(hz) { return VIEW_H - (Math.log(hz / LOW_HZ) / Math.log(HIGH_HZ / LOW_HZ)) * WAVE_H; }
  _ms(x) { return ((x - PAD) / (this.width - 2 * PAD)) * this.kit.view; }
  _hz(y) { return LOW_HZ * Math.pow(HIGH_HZ / LOW_HZ, (VIEW_H - y) / WAVE_H); }

  _draw() {
    const w = this.width = this.canvas.parentElement.clientWidth;
    const dpr = window.devicePixelRatio || 1;
    const { canvas, params } = this;
    canvas.style.width = w + 'px';
    canvas.style.height = VIEW_H + 'px';
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(VIEW_H * dpr);
    const ctx = canvas.getContext('2d');
    ctx.scale(dpr, dpr);

    const rate = 44100;
    const pitch = pitchFactor(this.tune), stretch = lengthFactor(this.tune);
    const { data, parts, seconds } = renderWhole(this.kitId, params, rate, pitch, stretch, NOTE_SEC);
    // Leise Sorten groß zeichnen, sonst sieht man ihre Form nicht.
    this.zoom = this.kit.fit ? 0.95 / data.reduce((m, v) => Math.max(m, Math.abs(v)), 0.05) : 1;
    const cut = cutOf(params, seconds, stretch);
    this.wholeMs = seconds * 1000;
    this.fromMs = cut.from * 1000;
    this.lengthMs = (cut.to - cut.from) * 1000;

    this._wave(ctx, data, rate, this.kit.groups[0].color);
    for (const g of this.kit.groups) if (parts[g.id]) this._wave(ctx, parts[g.id], rate, g.color);

    if (this.kit.handles) this._pitchLine(ctx, pitch, stretch);
    this._drawCut(ctx, cut, seconds, stretch);
    this._beatLine(ctx);
    for (const h of this.handles) h.place(pitch, stretch);
  }

  // Schwache Linie, wo im Tempo des Songs der nächste Beat kommt. Gezählt ab dem zugeschnittenen Anfang, der liegt auf dem Beat.
  _beatLine(ctx) {
    const w = this.width;
    const beat = this.fromMs + 60000 / this.getTempo();
    ctx.font = '11px system-ui, sans-serif';
    if (beat < this.kit.view) {
      const x = this._x(beat);
      ctx.fillStyle = '#3a4152';
      ctx.fillRect(x, TOP, 1, WAVE_H);
      ctx.fillStyle = '#8a93a8';
      ctx.textAlign = x > w - 90 ? 'right' : 'left';
      ctx.fillText('nächster Beat', x + (x > w - 90 ? -5 : 5), TOP + 14);
      ctx.textAlign = 'left';
    }
  }

  // Bereich zwischen den Griffen: oben ein Band, daneben ist alles abgedunkelt.
  _drawCut(ctx, cut, seconds, stretch) {
    ctx.font = '11px system-ui, sans-serif';
    const a = this._x(cut.from * 1000), b = this._x(Math.min(this.kit.view, cut.to * 1000));
    ctx.fillStyle = 'rgba(14, 16, 21, 0.78)';
    if (cut.from) ctx.fillRect(0, TOP, a, WAVE_H);
    if (cut.to < seconds) ctx.fillRect(b, TOP, this.width - b, WAVE_H);
    ctx.fillStyle = '#1c2029';
    ctx.fillRect(0, 0, this.width, TOP);
    ctx.fillStyle = 'rgba(126, 224, 161, 0.3)';
    ctx.fillRect(a, 0, b - a, TOP);
    const text = `${Math.round(this.lengthMs)} ms`;
    if (b - a > ctx.measureText(text).width + 12) {
      ctx.fillStyle = CUT_COLOR;
      ctx.textAlign = 'center';
      ctx.fillText(text, (a + b) / 2, TOP / 2 + 4);
      ctx.textAlign = 'left';
    }
    this.grips[0].place(a, cut.from * 1000);
    this.grips[1].place(b, (cut.to * 1000) / stretch);
    this.uncutBtn.hidden = !cut.from && cut.to === seconds;
    this.uncutBtn.textContent = `✂ ${Math.round(cut.from * 1000)} bis ${Math.round(cut.to * 1000)} ms · ↺ Ganzer Sound`;
  }

  _pitchLine(ctx, pitch, stretch) {
    const { params } = this;
    // Helle Linie: so fällt die Tonhöhe.
    ctx.beginPath();
    const end = Math.min(params.len * stretch, this.kit.view);
    for (let ms = 0; ms <= end; ms += 2) ctx.lineTo(this._x(ms), this._y(kickPitch(params, ms / 1000) * pitch));
    ctx.lineWidth = 5;
    ctx.strokeStyle = 'rgba(18, 21, 28, 0.7)';
    ctx.stroke();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
  }

  _wave(ctx, d, rate, color) {
    const mid = TOP + WAVE_H / 2, scale = WAVE_H * 0.46 * this.zoom;
    const at = (x) => Math.max(0, Math.floor((this._ms(x) / 1000) * rate));
    ctx.fillStyle = color;
    for (let x = PAD; x < this.width - PAD; x += 0.5) {
      const a = at(x), e = Math.min(d.length, at(x + 0.5) + 1);
      if (a >= d.length) break;
      let lo = Infinity, hi = -Infinity;
      for (let i = a; i < e; i++) { lo = Math.min(lo, d[i]); hi = Math.max(hi, d[i]); }
      if (hi - lo < 1e-4 && Math.abs(hi) < 1e-3) continue; // Stille nicht als Strich zeichnen
      ctx.fillRect(x, mid - hi * scale - 0.75, 1, (hi - lo) * scale + 1.5);
    }
  }

  // Zwei Griffe links und rechts vom Bereich, der erklingen soll. Die Linie geht über die ganze Höhe.
  _grips(view) {
    const make = (side, label, set) => {
      const el = document.createElement('div');
      el.className = `kit-grip ${side}`;
      el.tabIndex = 0;
      el.setAttribute('role', 'slider');
      el.setAttribute('aria-label', label);
      el.setAttribute('aria-valuemin', '0');
      el.title = `${label}: ziehen. Doppelklick: zurücksetzen`;
      let at = 0, grab = null;
      const move = (ms) => this._set({ ...this.params, ...set(Math.round(ms)) });
      el.addEventListener('pointerdown', (e) => {
        if (e.button) return;
        e.preventDefault();
        el.focus(); // danach geht es mit den Pfeiltasten genau weiter
        el.setPointerCapture(e.pointerId);
        grab = { x: e.clientX, ms: at };
      });
      el.addEventListener('pointermove', (e) => {
        if (!grab || e.clientX === grab.last) return;
        grab.last = e.clientX;
        const px = (this.width - 2 * PAD) / this.kit.view;
        move(grab.ms + (e.clientX - grab.x) / px / (side === 'end' ? lengthFactor(this.tune) : 1));
      });
      const drop = () => { if (grab) { const moved = grab.last !== undefined; grab = null; if (moved) this._commit(); } };
      el.addEventListener('pointerup', drop);
      el.addEventListener('pointercancel', drop);
      el.addEventListener('dblclick', () => this._jump({ ...this.params, [side === 'start' ? 'from' : 'to']: undefined }));
      view.appendChild(el);
      return {
        el, move,
        ms: () => at,
        place: (x, ms) => {
          at = ms;
          el.style.left = x + 'px';
          el.setAttribute('aria-valuemax', String(Math.round(this.wholeMs)));
          el.setAttribute('aria-valuenow', String(Math.round(ms)));
          el.setAttribute('aria-valuetext', `${Math.round(ms)} ms`);
        },
      };
    };
    // Beide bleiben mindestens GAP auseinander. Am Rand des Sounds ist nichts abgeschnitten, dann wird auch nichts gemerkt.
    const GAP = 15;
    const whole = () => this.wholeMs / lengthFactor(this.tune);
    return [
      make('start', 'Anfang', (ms) => {
        const from = Math.min(ms, Math.min(this.params.to ?? Infinity, whole()) - GAP);
        return { from: from > 0 ? Math.round(from) : undefined };
      }),
      make('end', 'Ende', (ms) => {
        const to = Math.max(ms, (this.params.from || 0) + GAP);
        return { to: to < Math.floor(whole()) ? to : undefined };
      }),
    ];
  }

  // Punkte zum Anfassen. Dieselben Werte haben auch Regler, deshalb brauchen die Punkte keine Tastatur-Bedienung.
  _handles(view) {
    const make = (label, cursor, where, drag) => {
      const el = document.createElement('div');
      el.className = 'kit-handle';
      el.style.cursor = cursor;
      el.setAttribute('aria-hidden', 'true');
      const text = document.createElement('span');
      text.textContent = label;
      el.appendChild(text);
      let pitch = 1, stretch = 1, grab = null;
      el.addEventListener('pointerdown', (e) => {
        if (e.button) return;
        e.preventDefault();
        el.setPointerCapture(e.pointerId);
        grab = { x: e.clientX - parseFloat(el.style.left), y: e.clientY - parseFloat(el.style.top) };
      });
      el.addEventListener('pointermove', (e) => {
        if (!grab) return;
        const ms = this._ms(e.clientX - grab.x), hz = this._hz(e.clientY - grab.y) / pitch;
        this._set({ ...this.params, ...drag(ms, hz, stretch) });
      });
      const drop = () => { if (grab) { grab = null; this._commit(); } };
      el.addEventListener('pointerup', drop);
      el.addEventListener('pointercancel', drop);
      view.appendChild(el);
      return {
        place: (p, s) => {
          [pitch, stretch] = [p, s];
          const [x, y] = where(p, s);
          el.style.left = x + 'px';
          el.style.top = y + 'px';
        },
      };
    };
    const round = Math.round;
    return [
      make('Starthöhe', 'ns-resize', (p) => [this._x(0), this._y(this.params.start * p)], (ms, hz) => ({ start: round(hz) })),
      make('Fallzeit & Tiefe', 'move', (p) => [this._x(this.params.fall), this._y(this.params.tone * p)], (ms, hz) => ({ fall: round(ms), tone: round(hz) })),
      make('Länge', 'ew-resize', (p, s) => [this._x(Math.min(this.kit.view, this.params.len * s)), TOP + WAVE_H / 2], (ms, hz, s) => ({ len: round(ms / s / 5) * 5 })),
    ];
  }

  // ---------- Speichern ----------

  _save(id, use) {
    let name = this.nameInput.value.trim() || (this.meta ? this.meta.name : this.kit.myName);
    if (!id) name = freeName(name);
    const { params, tune, kitId } = this;
    const { seconds } = renderKit(kitId, params, 8000, 1, lengthFactor(tune), NOTE_SEC);
    if (!this.meta) this.params = undefined; // gespeichert: das nächste Mal frisch anfangen
    this.dialog.close();
    // peak und decay: Form in der Mini-Vorschau der Bausteine.
    this.onSave({ id, name, kit: kitId, params, tune, peak: this.kit.peak, decay: seconds / 0.06, use });
  }
}

// Name, den noch kein eigener Sound hat: „Meine Kick“, „Meine Kick 2“ …
function freeName(name) {
  const taken = new Set(listLibrary().map((s) => s.name));
  if (!taken.has(name)) return name;
  for (let n = 2; ; n++) {
    const next = `${name.slice(0, NAME_MAX - 3)} ${n}`;
    if (!taken.has(next)) return next;
  }
}
