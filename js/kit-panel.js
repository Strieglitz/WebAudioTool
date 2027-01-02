// Fenster „Baukasten“: einen Sound aus Zutaten selbst bauen (welche, steht in kits.js).
// Oben Startpunkte, dann die Varianten (ausklappbar): Abwandlungen zum Durchklicken. In der Mitte die Welle mit Punkten zum Anfassen, darunter eine Karte pro Zutat.
// Alles klingt sofort. Läuft eine Schleife, hört man jede Änderung ab dem nächsten Schlag.

import { fadeCurve } from './dsp.js';
import { registerCustom } from './instruments.js';
import { KITS, cleanParams, cutOf, fadeEnd, fromPos, playsNotes, randomParams, renderKit, renderWhole, toPos } from './kits.js';
import { kickPitch } from './kick-synth.js';
import { NAME_MAX, freeName } from './samples.js';
import { NOTE_SEC } from './sounds.js';
import { lengthFactor, pitchFactor, tuneText } from './tune.js';
import { COUNT, SPREADS, makeVariants } from './variants.js';

const DRAFT = 'kit_draft'; // Kennung, unter der der gerade gebaute Sound klingt, solange er nicht gespeichert ist
const TOP = 24;            // Streifen über der Welle mit den Griffen für Anfang und Ende
const WAVE_H = 220;
const VIEW_H = TOP + WAVE_H;
const PAD = 16;            // Platz links und rechts für die Punkte
const LOW_HZ = 28, HIGH_HZ = 2200; // unterer und oberer Rand der Tonhöhen-Linie
const FADE_Y = TOP + 16;    // so hoch liegt der Punkt „Fade-out“
const DOT_GAP = 22;        // so weit bleibt er vom Griff weg, damit man beide einzeln trifft
const CUT_COLOR = '#7ee0a1';
const TEXT_KEYS = 'input:not([type=range]), select, textarea'; // hier gehört die Leertaste dem Feld

export class KitPanel {
  constructor({ dialog, sound, player, getTempo, getBaustein, onSave, onShare }) {
    Object.assign(this, { dialog, sound, player, getTempo, getBaustein, onSave, onShare });
    this.showVariants = false;
    this.spread = 'mid';   // wie verschieden die Varianten sein sollen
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
    this.rounds = [];   // Varianten: jede Runde ist eine Liste, zurückblättern geht
    this.round = -1;
    this._build();
    this._apply();
    this.dialog.showModal();
    this._draw(); // erst jetzt steht die Breite fest
    if (this.showVariants) this._newRound();
    window.addEventListener('keydown', this.onKey, true);
  }

  _closed() {
    window.removeEventListener('keydown', this.onKey, true);
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.making = null; // angefangene Varianten abbrechen
    if (this.player.mode === 'loop') this.player.stop();
    if (!this.meta) this.drafts[this.kitId] = this.params;
  }

  // Solange das Fenster offen ist, gelten die Tastenkürzel vom Rest des Tools nicht.
  _key(e) {
    e.stopPropagation();
    // Griffe für Anfang und Ende und der Punkt „Fade-out“: Pfeiltasten schieben um 1 ms, mit Shift um 10.
    const grip = this.grips.find((g) => g.el === e.target);
    if (grip && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      e.preventDefault();
      grip.move(grip.ms() + (e.key === 'ArrowLeft' ? -1 : 1) * grip.dir * (e.shiftKey ? 10 : 1));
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
      <div class="kit-presets">
        <span class="muted">Klassisch</span><div class="kit-starts kit-soft"></div>
        <span class="muted">Hart</span><div class="kit-starts kit-hard"></div>
      </div>
      <div class="kit-starts kit-find"></div>
      <div class="kit-vary" hidden>
        <div class="kit-starts">
          <span class="kit-vary-tip">Klick dich durch und nimm, was dir am besten gefällt. Dann davon neue Varianten holen.</span>
          <span class="kit-spread" role="group" aria-label="Wie anders sollen die Varianten sein?"></span>
        </div>
        <div class="kit-tiles"></div>
        <div class="kit-starts">
          <button class="btn small kit-more" type="button">Neue Varianten vom gewählten Sound</button>
          <button class="btn small ghost kit-older" type="button" title="Vorige Runde" aria-label="Vorige Runde">‹</button>
          <span class="muted kit-round" role="status"></span>
          <button class="btn small ghost kit-newer" type="button" title="Nächste Runde" aria-label="Nächste Runde">›</button>
        </div>
      </div>
      <div class="kit-view">
        <canvas title="Klicken: anhören"></canvas>
        <div class="sound-playhead" hidden></div>
      </div>
      <div class="kit-listen">
        <button class="btn kit-once" type="button">► Anhören</button>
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
        <button class="btn ghost kit-share" type="button" title="Alle Werte dieses Sounds als Text, um Claude im Chat danach zu fragen">Für Claude</button>
      </form>`;
    const $ = (sel) => dialog.querySelector(sel);
    $('h2').textContent = this.meta ? `„${this.meta.name}“ umbauen` : `${kit.name} selbst bauen`;
    $('.kit-close').addEventListener('click', () => dialog.close());

    const button = (to, text, title, onClick) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn small';
      b.textContent = text;
      b.title = title;
      b.addEventListener('click', onClick);
      $(to).appendChild(b);
      return b;
    };
    for (const p of kit.presets) button(p.hard ? '.kit-hard' : '.kit-soft', p.name, `Alle Regler auf „${p.name}“ stellen`, () => this._jump(p.params));
    this.varyBtn = button('.kit-find', 'Varianten', `${COUNT} Abwandlungen von diesem Sound zum Durchklicken, statt an den Reglern zu drehen`, () => this._toggleVariants());
    this.varyBtn.classList.add('kit-vary-btn');
    button('.kit-find', 'Zufall', 'Eine zufällige Mischung. Einfach öfter klicken, bis etwas Gutes kommt.', () => this._jump(randomParams(this.kitId)));
    this.undoBtn = button('.kit-find', '↶ Zurück', 'Letzte Änderung zurücknehmen', () => this._undo());

    this._buildVariants($);
    this.canvas = $('.kit-view canvas');
    this.head = $('.sound-playhead');
    this.canvas.addEventListener('click', () => this._listen(true));
    $('.kit-once').addEventListener('click', () => this._listen(true));
    this.loopBtns = [
      { btn: $('.kit-loop'), text: `⟳ ${kit.name} loopen`, withBeat: false },
      { btn: $('.kit-beat'), text: '⟳ Mit Beat loopen', withBeat: true },
    ];
    for (const { btn, withBeat } of this.loopBtns) btn.addEventListener('click', () => this._toggleLoop(withBeat));
    $('.kit-beat').title = `Dasselbe mit ${kit.loop.withText} dazu`;
    this._paintLoops();
    $('.kit-bpm').textContent = `${this.getTempo()} BPM`;
    // Eine veränderte Kopie eines gebauten Sounds bringt ihre einfachen Klang-Regler mit.
    if (this.tune) $('.kit-tune').textContent = `dazu ${tuneText(this.tune)}`;

    this.knobs = [];
    this.switches = [];
    this.rares = [];
    $('.kit-groups').style.setProperty('--cards', kit.groups.length);
    for (const g of kit.groups) $('.kit-groups').appendChild(this._groupCard(g));
    this.grips = this._grips($('.kit-view'));
    this.uncutBtn = $('.kit-uncut');
    this.uncutBtn.addEventListener('click', () => this._jump({ ...this.params, from: undefined, to: undefined, fadeOut: undefined }));
    this.handles = kit.handles ? this._handles($('.kit-view')) : [];

    this.nameInput = $('.kit-name');
    this.nameInput.value = this.meta ? this.meta.name : freeName(kit.myName);
    const b = this.getBaustein();
    const offer = b && !(this.meta && b.instruments.includes(this.meta.id));
    $('.kit-use').hidden = !offer;
    if (offer) $('.kit-use span').textContent = `gleich in den Baustein „${b.name}“`;
    const use = () => offer && $('.kit-use input').checked;
    $('.kit-store').textContent = this.meta ? 'Änderungen speichern' : 'Speichern';
    $('.kit-store').title = this.meta ? 'Gilt überall, wo du den Sound benutzt, auch in anderen Songs' : 'Kommt in die Bibliothek unter „Eigene Sounds“';
    $('.kit-copy').hidden = !this.meta;
    $('.kit-copy').title = `„${this.meta?.name}“ bleibt, wie er ist`;
    $('.kit-save').addEventListener('submit', (e) => { e.preventDefault(); this._save(this.meta?.id, use()); });
    $('.kit-copy').addEventListener('click', () => this._save(undefined, use()));
    this.opened = JSON.stringify(this.params);
    $('.kit-share').addEventListener('click', () => this._share());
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
    for (const k of g.knobs) if (!k.more) card.appendChild(this._knob(g, k));
    const rare = g.knobs.filter((k) => k.more);
    if (rare.length) {
      const more = document.createElement('details');
      more.className = 'kit-rare';
      more.open = rare.some((k) => this.params[k.key] !== k.def);
      const title = document.createElement('summary');
      more.append(title, ...rare.map((k) => this._knob(g, k)));
      card.appendChild(more);
      this.rares.push({ rare, title });
    }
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
    // Zugeklappt sieht man sonst nicht, dass dort etwas aufgedreht ist.
    for (const { rare, title } of this.rares) {
      const on = rare.filter((k) => this.params[k.key] !== k.def).map((k) => k.name);
      title.textContent = on.length ? `Mehr Regler · an: ${on.join(', ')}` : 'Mehr Regler';
    }
    this._markTile();
    this.undoBtn.disabled = !this.history.length;
    if (this.drawing) return;
    this.drawing = requestAnimationFrame(() => { this.drawing = 0; if (this.dialog.open) this._draw(); });
  }

  // ---------- Varianten ----------

  _buildVariants($) {
    this.varyBox = $('.kit-vary');
    this.tiles = $('.kit-tiles');
    this.moreBtn = $('.kit-more');
    this.moreBtn.addEventListener('click', () => this._newRound());
    const turn = (by) => { this.making = null; this.round += by; this._paintRound(); };
    $('.kit-older').addEventListener('click', () => turn(-1));
    $('.kit-newer').addEventListener('click', () => turn(1));
    const paint = () => {
      for (const b of $('.kit-spread').children) {
        const on = b.dataset.spread === this.spread;
        b.classList.toggle('active', on);
        b.setAttribute('aria-pressed', String(on));
      }
    };
    for (const { id, name } of SPREADS) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn small ghost';
      b.dataset.spread = id;
      b.textContent = name;
      b.title = 'So verschieden sollen die Varianten sein. Holt gleich neue.';
      b.addEventListener('click', () => { this.spread = id; paint(); this._newRound(); });
      $('.kit-spread').appendChild(b);
    }
    paint();
    this._paintVariants();
  }

  _toggleVariants() {
    this.showVariants = !this.showVariants;
    this._paintVariants();
    if (this.showVariants && !this.rounds.length) this._newRound();
  }

  _paintVariants() {
    this.varyBox.hidden = !this.showVariants;
    this.varyBtn.classList.toggle('active', this.showVariants);
    this.varyBtn.setAttribute('aria-expanded', String(this.showVariants));
  }

  // Neue Varianten von dem Sound, der gerade eingestellt ist.
  async _newRound() {
    const job = this.making = {};
    this.varyBox.classList.add('busy');
    const found = await makeVariants(this.kitId, this.params, this.spread, () => this.making !== job);
    if (!found) return;
    this.making = null;
    this.rounds.splice(this.round + 1, Infinity, found);
    this.round = this.rounds.length - 1;
    this._paintRound();
  }

  _paintRound() {
    const round = this.rounds[this.round];
    const { varyBox, tiles } = this;
    varyBox.classList.remove('busy');
    varyBox.querySelector('.kit-older').disabled = this.round < 1;
    varyBox.querySelector('.kit-newer').disabled = this.round >= this.rounds.length - 1;
    varyBox.querySelector('.kit-round').textContent = `Runde ${this.round + 1}`;
    tiles.innerHTML = '';
    if (!round) return;
    const seconds = Math.max(...round.map((v) => v.data.length)); // alle im selben Maßstab, dann sieht man kurz und lang
    for (const [i, v] of round.entries()) {
      const tile = document.createElement('button');
      tile.type = 'button';
      tile.className = 'kit-tile';
      const name = document.createElement('strong');
      name.textContent = i ? String(i) : 'Vorher';
      const canvas = document.createElement('canvas');
      const what = document.createElement('span');
      what.textContent = i ? v.changes.join('\n') || 'fast gleich' : 'unverändert';
      tile.append(name, canvas, what);
      tile.title = 'Klicken: anhören und nehmen. Die Regler unten gehen mit.';
      tile.addEventListener('click', () => this._jump(v.params));
      tiles.appendChild(tile);
      drawTile(canvas, v.data, seconds, this.kit.groups[0].color);
    }
    this._markTile();
  }

  // Die Kachel hervorheben, deren Sound gerade eingestellt ist.
  _markTile() {
    const round = this.rounds[this.round];
    if (!round || this.tiles.children.length !== round.length) return;
    const now = JSON.stringify(this.params);
    for (const [i, v] of round.entries()) {
      const on = JSON.stringify(v.params) === now;
      this.tiles.children[i].classList.toggle('active', on);
      this.tiles.children[i].setAttribute('aria-pressed', String(on));
    }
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

  // Der Klang wurde gestoppt, bevor er zu Ende war: Der Abspielkopf verschwindet mit ihm.
  hushed() { if (this.raf) this.hits = [-Infinity]; }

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

    if (cut.fade) for (const d of [data, ...Object.values(parts)]) fadeEnd(d, cut.fade * rate, Math.round(cut.to * rate));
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
    const dot = this.grips[2], full = this._x((cut.to - cut.fade) * 1000);
    dot.el.hidden = cut.to >= seconds || cut.to * 1000 > this.kit.view;
    dot.place(Math.min(full, b - DOT_GAP), (cut.fade * 1000) / stretch);
    if (cut.fade && !dot.el.hidden) {
      ctx.beginPath();
      for (let k = 0; k <= 40; k++) ctx.lineTo(b + (full - b) * (k / 40), FADE_Y + (1 - fadeCurve(k / 40)) * (VIEW_H - WAVE_H / 2 - FADE_Y));
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();
    }
    this.uncutBtn.hidden = !cut.from && cut.to === seconds;
    this.uncutBtn.textContent = `Nur ${Math.round(cut.from * 1000)} bis ${Math.round(cut.to * 1000)} ms · ↺ Ganzer Sound`;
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
  // Dazu ein Punkt zum Ausfaden, sobald das Ende abgeschnitten ist. dir: −1, wenn der Wert beim Ziehen nach links wächst.
  _grips(view) {
    const make = (cls, label, key, set, dir = 1) => {
      const el = document.createElement('div');
      el.className = cls;
      el.tabIndex = 0;
      el.setAttribute('role', 'slider');
      el.setAttribute('aria-label', label);
      el.setAttribute('aria-valuemin', '0');
      el.title = `${label}: ziehen. Doppelklick: zurücksetzen`;
      const tag = key === 'fadeOut' && el.appendChild(document.createElement('span'));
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
        move(grab.ms + (dir * (e.clientX - grab.x)) / px / (key === 'from' ? 1 : lengthFactor(this.tune)));
      });
      const drop = () => { if (grab) { const moved = grab.last !== undefined; grab = null; if (moved) this._commit(); } };
      el.addEventListener('pointerup', drop);
      el.addEventListener('pointercancel', drop);
      el.addEventListener('dblclick', () => this._jump({ ...this.params, [key]: undefined }));
      view.appendChild(el);
      return {
        el, move, dir,
        ms: () => at,
        place: (x, ms) => {
          at = ms;
          el.style.left = x + 'px';
          el.setAttribute('aria-valuemax', String(Math.round(this.wholeMs)));
          el.setAttribute('aria-valuenow', String(Math.round(ms)));
          el.setAttribute('aria-valuetext', `${Math.round(ms)} ms`);
          if (tag) tag.textContent = ms ? `${label} ${Math.round(ms)} ms` : label;
        },
      };
    };
    // Beide bleiben mindestens GAP auseinander. Am Rand des Sounds ist nichts abgeschnitten, dann wird auch nichts gemerkt.
    const GAP = 15;
    const whole = () => this.wholeMs / lengthFactor(this.tune);
    return [
      make('kit-grip start', 'Anfang', 'from', (ms) => {
        const from = Math.min(ms, Math.min(this.params.to ?? Infinity, whole()) - GAP);
        return { from: from > 0 ? Math.round(from) : undefined };
      }),
      make('kit-grip end', 'Ende', 'to', (ms) => {
        const to = Math.max(ms, (this.params.from || 0) + GAP);
        return { to: to < Math.floor(whole()) ? to : undefined };
      }),
      make('kit-handle kit-fade', 'Fade-out', 'fadeOut', (ms) => ({ fadeOut: Math.min(ms, this.lengthMs / lengthFactor(this.tune)) }), -1),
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

  // ---------- Für Claude und Speichern ----------

  _share() {
    const { meta, params, tune, kitId } = this;
    this.onShare({ id: meta?.id, name: this.nameInput.value.trim() || this.kit.myName, kit: kitId, params, tune },
      { playId: DRAFT, unsaved: !meta || JSON.stringify(params) !== this.opened });
  }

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

// Kleine Welle auf einer Kachel. length: so viele Werte passen auf die ganze Breite.
function drawTile(canvas, data, length, color) {
  const w = canvas.width = 200, h = canvas.height = 64;
  const ctx = canvas.getContext('2d');
  const scale = 0.48 / data.reduce((m, v) => Math.max(m, Math.abs(v)), 0.05);
  ctx.fillStyle = color;
  for (let x = 0; x < w; x++) {
    let top = 0;
    for (let i = Math.floor((x / w) * length), end = Math.min(data.length, ((x + 1) / w) * length); i < end; i++) top = Math.max(top, Math.abs(data[i]));
    ctx.fillRect(x, h / 2 - top * scale * h - 0.5, 1, 2 * top * scale * h + 1);
  }
}
