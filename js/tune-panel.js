// Feld „Sound verändern“ am unteren Rand des Baustein-Editors: Volume und drei Klang-Regler, Wellenform (grau dahinter: vorher) und Speichern als eigener Sound.
// Es weiß nicht, ob es für die ganze Spur oder für einen einzelnen Schlag gilt, das regelt der Editor über get und set.

import { MAX_LEVEL } from './data.js';
import { isOpenHat, sourceOf } from './instruments.js';
import { Sound } from './sounds.js';
import { drawWave } from './preview.js';
import { resetButton } from './reset-button.js';
import { PITCH_MIN, PITCH_MAX, TUNE_KNOBS, cleanTune, combineTunes, farTune, isTuned, knobText } from './tune.js';

const WAVE_W = 260, WAVE_H = 56;
const NAME_MAX = 24;

// id, name, color: der Sound. scope: Text, wofür die Regler gelten. before: Regler, die schon darunter liegen (die der Spur bei einem Schlag).
// hits: Leiste zum Auswählen eines einzelnen Schlags, steht unter der Überschrift.
// size: { get, set(Sekunden, gestaucht) }, nur bei einem einzelnen Ton oder Schlag mit eigener Länge. get gibt { sec, fit, skip, text } zurück.
//   skip: so viele Sekunden fehlen am Anfang. whole(): den Anfang zurückholen.
// build: { text, title, open } für den Knopf zum Umbauen, nur bei Sounds aus dem Baukasten, Aufnahmen und Klang-Dateien.
// level: { get, set } für die Lautstärke (1 = normal). Sie gehört nicht zum Klang und kommt deshalb nicht mit in die Bibliothek.
// get/set: die Klang-Regler. listen: einmal anspielen. onSave(tune, name): speichern, gibt einen Hinweis-Text zurück.
export function tunePanel({ size, hits, id, name, color, scope, before, isFile, buffers, level, get, set, listen, onSave, build, onClose }) {
  const el = document.createElement('div');
  el.className = 'tune-panel';
  el.style.setProperty('--tc', color);
  el.innerHTML = `
    <div class="tune-head"><strong class="tune-name"></strong><span class="tune-scope"></span>
      <button class="mini-btn tune-close" type="button" title="Schließen (Esc)" aria-label="Regler schließen">✕</button></div>
    <div class="tune-body">
      <div class="tune-wave"><canvas title="So sieht der Sound jetzt aus. Grau dahinter: vorher."></canvas></div>
      <div class="tune-knobs"></div>
      <label class="tune-ring" title="Die offene Hi-Hat klingt ganz aus. Sonst schneidet die nächste geschlossene sie ab, wie bei einer echten Hi-Hat." hidden><input type="checkbox"> Ausklingen lassen</label>
      <div class="tune-size" hidden>
        <label title="So lang ist dieser Sound. Kommazahlen gehen auch, unabhängig von den Steps.">Länge
          <input type="number" min="0.05" step="0.01"> s</label>
        <span class="tune-size-text muted"></span>
        <button class="btn small tune-start" type="button" title="Der Anfang wurde am linken Rand abgeschnitten. Damit fängt der Sound wieder ganz vorn an." hidden>Anfang zurückholen</button>
        <span class="size-modes">
          <button type="button" data-fit="" title="Der Sound läuft in seinem normalen Tempo und hört nach dieser Länge einfach auf.">Abschneiden</button>
          <button type="button" data-fit="1" title="Der ganze Sound passt in diese Länge und läuft dafür schneller (oder langsamer). Töne behalten ihre Tonhöhe, Klang-Dateien werden höher.">Stauchen</button>
        </span>
      </div>
      <div class="tune-actions">
        <button class="btn small tune-listen" type="button">► Anhören</button>
        <button class="btn small ghost tune-reset" type="button" title="Alle Regler zurück auf Original, Volume auf 100 %">↺ Zurücksetzen</button>
      </div>
      <form class="tune-save">
        <input class="tune-save-name" maxlength="${NAME_MAX}" aria-label="Name für den neuen Sound">
        <button class="btn small" type="submit" title="Legt den Sound, so wie er jetzt klingt, unter „Eigene Sounds“ in die Bibliothek. Das Original bleibt.">In Bibliothek</button>
      </form>
    </div>
    <div class="tune-msg muted" role="status"></div>`;
  const $ = (sel) => el.querySelector(sel);
  $('.tune-head').after(hits);
  $('.tune-name').textContent = name;
  $('.tune-scope').textContent = scope;
  const canvas = $('canvas'), msg = $('.tune-msg'), saveName = $('.tune-save-name'), saveBtn = $('.tune-save button');
  // Gleich in voller Größe: Sonst ist das Feld zuerst zu hoch, und Chrome bricht das Scrollen zur Zeile ab, wenn es schrumpft.
  Object.assign(canvas.style, { width: `${WAVE_W}px`, height: `${WAVE_H}px` });
  const all = () => combineTunes(before, farTune(get()));

  // Lautstärke, ganz oben. Dieselbe wie am Raster, deshalb auch von außen aufzufrischen (showLevel).
  const loud = document.createElement('label');
  loud.className = 'tune-knob tune-volume';
  loud.title = 'Volume. Doppelklick: zurück auf 100 %.';
  loud.innerHTML = `<span>leiser</span><input type="range" min="0" max="${MAX_LEVEL * 100}" step="1" aria-label="Volume"><span>lauter</span><output></output>`;
  const loudInput = loud.querySelector('input');
  const loudReset = () => { level.set(1); listen(false); };
  const loudBack = resetButton('Volume', '100 %', loudReset);
  loud.querySelector('output').before(loudBack.el);
  loudInput.addEventListener('input', () => level.set(Number(loudInput.value) / 100));
  loudInput.addEventListener('change', () => listen(false));
  loudInput.addEventListener('dblclick', loudReset);
  loudInput.addEventListener('pointerup', () => loudInput.blur());
  $('.tune-knobs').appendChild(loud);
  const paintReset = () => { $('.tune-reset').disabled = !isTuned(get()) && level.get() === 1; };
  el.showLevel = () => {
    const v = Math.round(level.get() * 100);
    loudInput.value = String(v);
    loud.querySelector('output').textContent = `${v} %`;
    loudBack.show(v !== 100);
    paintReset();
  };

  const knobs = TUNE_KNOBS.map((k) => {
    const box = document.createElement('label');
    box.className = 'tune-knob';
    box.title = 'Doppelklick: zurück in die Mitte.';
    if (k.key === 'pitch' && isFile) box.title += ' Bei Klang-Dateien und echten Aufnahmen wird der Sound dabei auch kürzer oder länger, wie bei einer Schallplatte.';
    if (k.key === 'len' && isFile) box.title += ' Klang-Dateien und echte Aufnahmen lassen sich nur kürzen.';
    const less = document.createElement('span');
    less.textContent = k.less;
    const input = document.createElement('input');
    input.type = 'range';
    input.min = String(-k.limit);
    input.max = String(k.key === 'len' && isFile ? 0 : k.limit);
    input.step = String(k.step);
    input.dataset.key = k.key;
    input.setAttribute('aria-label', `${k.less} oder ${k.more}`);
    const more = document.createElement('span');
    more.textContent = k.more;
    const val = document.createElement('output');
    const change = (v) => { set(cleanTune({ ...get(), [k.key]: v })); update(); };
    input.addEventListener('input', () => change(Number(input.value)));
    input.addEventListener('change', () => listen(false));
    const reset = () => { change(0); listen(false); };
    input.addEventListener('dblclick', reset);
    const back = resetButton(`${k.less} oder ${k.more}`, knobText(k.key, 0), reset);
    // Nach dem Ziehen den Fokus abgeben, damit die Leertaste wieder abspielt.
    input.addEventListener('pointerup', () => input.blur());
    box.append(less, input, more, back.el, val);
    $('.tune-knobs').appendChild(box);
    return { k, input, val, back };
  });

  // Nur bei offenen Hi-Hats. given: So ist es für die ganze Spur oder den Sound selbst. Gespeichert wird nur, was davon abweicht.
  const ringBox = $('.tune-ring'), ring = $('.tune-ring input');
  const given = !!sourceOf(id, before).tune?.ring;
  ring.addEventListener('change', () => { ring.blur(); set(cleanTune({ ...get(), ring: ring.checked === given ? undefined : ring.checked })); update(); listen(false); });
  const paintRing = () => {
    if (isOpenHat(id, all())) ringBox.hidden = false; // einmal da, bleibt es stehen, damit beim Drehen an der Länge nichts springt
    ring.checked = get()?.ring ?? given;
  };

  // Vorschlag für den Namen, z. B. „Kick höher härter“, bis man selbst etwas tippt.
  const suggestion = () => {
    const words = TUNE_KNOBS.filter(({ key }) => all()?.[key]).map((k) => (all()[k.key] > 0 ? k.more : k.less));
    return [name, ...words].join(' ').slice(0, NAME_MAX).trim();
  };

  // Wellenform neu rechnen. Beim Ziehen zählt immer nur der neueste Stand.
  let busy = false, again = false;
  const old = Sound.wave(id, before, buffers);
  const drawWaves = async () => {
    if (busy) { again = true; return; }
    busy = true;
    try {
      const [a, b] = await Promise.all([old, Sound.wave(id, all(), buffers)]);
      const peak = Math.max(maxOf(a.data), maxOf(b.data));
      const opts = { w: WAVE_W, h: WAVE_H, length: Math.max(a.data.length, b.data.length), peak };
      drawWave(canvas, a.data, '#4a5266', opts);
      drawWave(canvas, b.data, color, { ...opts, keep: true });
    } finally { busy = false; }
    if (again) { again = false; drawWaves(); }
  };

  function update() {
    const t = get();
    for (const { k, input, val, back } of knobs) {
      // Liegt ein Schlag auf der Tonleiter weiter draußen, reicht der Regler auch bis dorthin.
      if (k.key === 'pitch' && Math.abs(t?.pitch || 0) > k.limit) [input.min, input.max] = [String(PITCH_MIN), String(PITCH_MAX)];
      input.value = String(t?.[k.key] || 0);
      val.textContent = knobText(k.key, t?.[k.key] || 0);
      back.show(t?.[k.key]);
    }
    paintRing();
    el.showLevel();
    saveBtn.disabled = !isTuned(all());
    if (!saveName.dataset.typed) saveName.value = suggestion();
    drawWaves();
  }

  if (size) {
    const input = $('.tune-size input'), modes = [...el.querySelectorAll('.size-modes button')], whole = $('.tune-start');
    $('.tune-size').hidden = false;
    // Auch von außen: Die Länge kann sich beim Ziehen im Raster oder mit dem Tempo ändern.
    el.showSize = () => {
      const now = size.get();
      if (!now) return;
      if (document.activeElement !== input) input.value = String(Math.round(now.sec * 1000) / 1000);
      $('.tune-size-text').textContent = `= ${now.text}`;
      whole.hidden = !now.skip;
      for (const btn of modes) {
        btn.classList.toggle('on', !!btn.dataset.fit === now.fit);
        btn.setAttribute('aria-pressed', String(!!btn.dataset.fit === now.fit));
      }
    };
    input.addEventListener('change', () => {
      const sec = Number(input.value);
      if (sec > 0) { size.set(sec, size.get().fit); listen(false); }
      if (document.activeElement !== input) el.showSize();
    });
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') input.blur(); });
    input.addEventListener('blur', () => el.showSize());
    for (const btn of modes) btn.addEventListener('click', () => { btn.blur(); size.set(undefined, !!btn.dataset.fit); listen(false); });
    whole.addEventListener('click', () => { whole.blur(); size.whole(); listen(false); });
    el.showSize();
  }
  if (build) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn small ghost';
    btn.textContent = build.text;
    btn.title = build.title;
    btn.addEventListener('click', build.open);
    $('.tune-actions').appendChild(btn);
  }
  $('.tune-close').addEventListener('click', onClose);
  $('.tune-listen').addEventListener('click', () => listen(true));
  $('.tune-reset').addEventListener('click', () => { level.set(1); set(cleanTune({ ring: get()?.ring })); update(); listen(false); });
  saveName.addEventListener('input', () => { saveName.dataset.typed = '1'; });
  $('.tune-save').addEventListener('submit', async (e) => {
    e.preventDefault();
    saveBtn.disabled = true;
    try { msg.textContent = await onSave(all(), saveName.value.trim() || suggestion()); }
    catch (err) { msg.textContent = err.message; }
    saveBtn.disabled = false;
    saveName.blur();
  });
  update();
  el.refresh = update; // dieselben Werte ändert auch die Tonleiter im Raster
  return el;
}

function maxOf(d) { return d.reduce((m, v) => Math.max(m, Math.abs(v)), 0); }
