// Feld „Effekte“ am unteren Rand des Baustein-Editors, für den ganzen Baustein oder für einzelne Schläge und Töne.
// Ein Sound: eine Zeile mit Balken pro Effekt, die genau unter den Kästchen im Raster stehen.
// Ganzer Baustein: die Kette aus Karten wie im Sound-Labor (chain, siehe chain-view.js), darunter Volume. Die einfachen Regler von früher (LIVE_FX)
// stehen nur noch da, wenn der Baustein sie schon benutzt. Er klingt damit weiter wie immer, bis man sie in die Kette übernimmt.
// Volume steht nur beim ganzen Baustein und hat statt des Reglers immer das kleine Bild der Kurve.
// Was sich ändert und wie es klingt, regelt der Editor.

import { curveLane, miniCurve } from './fx-curve.js';
import { CURVE_FX, LIVE_FX, VOLUME, cleanLiveFx, fxValue } from './live-fx.js';
import { resetButton } from './reset-button.js';
import { placeStep } from './step-columns.js';

export const WHOLE = '*'; // Auswahl „Ganzer Baustein“

// scope: WHOLE oder Kennung des Sounds. sounds: [{ id, name, color }]. steps, vars: Länge und Spaltenmaße des Rasters.
// hitAt(s): { s: Anfang, len, fx } oder null. get/set: Effekte des ganzen Bausteins. setHit(s, fx): die eines Schlags.
// curves(), setCurve(key, points): Kurven des ganzen Bausteins. curve: welche groß offen ist (oder null), onCurve(key): eine andere öffnen.
// listen(s): nach einer Änderung anspielen, möglichst an Step s. marked(id): hat dieser Bereich Effekte? empty(id): hat der Sound keine Schläge?
// kind: Sorte des Sounds. more: Effekte, deren Zeile zusätzlich offen ist, onMore(key): eine dazunehmen.
// singles: Sind alle Sounds einzeln zu sehen? Sonst nur die, die schon Effekte haben, und ein Knopf für den Rest (onSingles).
// chain: { el: Kette, shelf: Regal, onMove: die alten Regler in die Kette übernehmen }.
// Gibt { el, scroller, cells, playBtn, paint } zurück.
export function fxPanel({ scope, sounds, steps, vars, color, hitAt, get, set, curves, setCurve, curve, onCurve, setHit, kind, more, onMore, marked, empty, onScope, onPlay, onReset, onClose, listen, chain, singles, onSingles }) {
  const whole = scope === WHOLE;
  const el = document.createElement('div');
  el.className = 'tune-panel fx-panel';
  el.style.setProperty('--tc', color);
  el.innerHTML = `
    <div class="fx-head"><strong class="tune-name">Effekte für</strong><div class="fx-scopes" role="group" aria-label="Wofür gelten die Effekte?"></div>
      <span class="fx-tools"><button class="btn small fx-play" type="button">► Anhören</button>
      <button class="btn small ghost fx-reset" type="button"></button>
      <button class="mini-btn fx-close" type="button" title="Schließen (Esc)" aria-label="Effekte schließen">✕</button></span></div>
    <div class="fx-chain"></div>
    <div class="tune-scroll"></div>
    <div class="fx-old kit-tip" hidden>Diese Regler sind von früher und klingen weiter wie immer. <button class="btn small" type="button">In die Kette übernehmen</button></div>
    <div class="fx-rows"></div>
    <div class="fx-shelf-place"></div>
    <div class="fx-more" hidden><span class="muted">Mehr Effekte</span></div>
    <div class="fx-hint muted"></div>`;
  const $ = (sel) => el.querySelector(sel);
  const scroller = $('.tune-scroll'), reset = $('.fx-reset'), hint = $('.fx-hint');

  const shown = sounds.filter(({ id }) => singles || id === scope || marked(id));
  const chips = [{ id: WHOLE, name: 'Ganzer Baustein', color: '#e6e9f0' }, ...shown].map((x) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn small ed-sound';
    btn.style.setProperty('--sc', x.color);
    btn.dataset.scope = x.id;
    btn.textContent = x.name;
    btn.title = x.id === WHOLE ? 'Effekte über alles in diesem Baustein legen' : `Effekte auf einzelne Schläge oder Töne von ${x.name} legen`;
    btn.classList.toggle('on', x.id === scope);
    btn.setAttribute('aria-pressed', String(x.id === scope));
    btn.addEventListener('click', () => onScope(x.id));
    $('.fx-scopes').appendChild(btn);
    return btn;
  });
  if (shown.length < sounds.length || singles) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn small ghost fx-singles';
    btn.textContent = singles ? 'Weniger' : 'Einzelne Sounds …';
    btn.title = singles ? 'Nur noch zeigen, was Effekte hat' : 'Einzelnen Schlägen und Tönen von einem Sound eigene Effekte geben';
    btn.setAttribute('aria-expanded', String(!!singles));
    btn.addEventListener('click', () => onSingles(!singles));
    $('.fx-scopes').appendChild(btn);
  }
  reset.textContent = 'Effekte aus';
  reset.title = whole ? 'Alle Effekte über dem ganzen Baustein wegnehmen. Die an einzelnen Schlägen bleiben.' : 'Alle Effekte an den einzelnen Schlägen dieses Sounds ausschalten';

  const labelOf = (effect) => {
    const label = document.createElement('span');
    label.className = 'ed-label fx-label';
    label.textContent = effect.name;
    label.title = effect.tip + (whole ? '' : '\nBalken hoch- oder runterziehen, seitlich weiterziehen malt über mehrere. Doppelklick: aus.');
    return label;
  };

  // Bei einem einzelnen Sound stehen seltenere Effekte erst als Knopf darunter, sonst würden es zu viele Zeilen.
  const useful = LIVE_FX.filter((e) => !e.spares?.includes(kind));
  const inUse = ({ key }) => Array.from({ length: steps }, (_, s) => hitAt(s)).some((hit) => hit?.fx?.[key]);
  const lanes = whole ? [] : useful.filter((e) => !e.extra || more.has(e.key) || inUse(e));
  const rest = whole ? [] : useful.filter((e) => !lanes.includes(e));
  $('.fx-more').hidden = !rest.length;
  for (const effect of rest) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn small ghost';
    btn.style.color = effect.color;
    btn.dataset.more = effect.key;
    btn.textContent = `+ ${effect.name}`;
    btn.title = effect.tip;
    btn.addEventListener('click', () => onMore(effect.key));
    $('.fx-more').appendChild(btn);
  }

  const old = LIVE_FX.filter(({ key }) => whole && (get()?.[key] || curves()?.[key]));
  if (whole) { $('.fx-chain').append(chain.el); $('.fx-shelf-place').append(chain.shelf); }
  $('.fx-old').hidden = !old.length;
  $('.fx-old button').addEventListener('click', () => chain.onMove());

  const sliders = [], cells = [];
  for (const effect of whole ? [...old, VOLUME] : lanes) {
    const { key, both, rest } = effect;
    const row = document.createElement('div');
    row.style.setProperty('--fc', effect.color);
    row.dataset.fx = key;
    (whole ? $('.fx-rows') : scroller).appendChild(row);
    if (whole) {
      row.className = 'fx-row';
      const input = document.createElement('input');
      input.type = 'range';
      input.min = both ? '-100' : '0';
      input.max = '100';
      input.title = 'Doppelklick: aus';
      input.setAttribute('aria-label', `${effect.name}, ganzer Baustein`);
      const val = document.createElement('output');
      const change = (v) => set(cleanLiveFx({ ...get(), [key]: both && Math.abs(v) < 5 ? 0 : v / 100 }));
      input.addEventListener('input', () => change(Number(input.value)));
      input.addEventListener('change', () => { paint(); listen(); });
      input.addEventListener('dblclick', () => { change(0); paint(); });
      const back = resetButton(effect.name, fxValue(effect, 0), () => { change(0); paint(); listen(); });
      // Nach dem Ziehen den Fokus abgeben, damit die Leertaste wieder abspielt.
      input.addEventListener('pointerup', () => input.blur());
      // Mit Kurve steht an der Stelle des Reglers ein kleines Bild davon.
      const mini = document.createElement('button');
      mini.type = 'button';
      mini.className = 'fx-mini';
      mini.title = 'Kurve bearbeiten';
      mini.setAttribute('aria-label', `Kurve für ${effect.name} bearbeiten`);
      mini.addEventListener('click', () => onCurve(key));
      const open = document.createElement('button');
      open.type = 'button';
      open.className = 'btn small ghost fx-curve-btn';
      open.textContent = 'Kurve';
      open.title = rest ? 'Im Verlauf des Bausteins lauter und leiser werden' : `${effect.name} im Verlauf des Bausteins stärker und schwächer werden lassen`;
      open.setAttribute('aria-expanded', String(curve === key));
      open.addEventListener('click', () => onCurve(curve === key ? null : key));
      row.append(labelOf(effect), input, mini, back.el, val, open);
      sliders.push({ effect, input, val, mini, open, back });
      continue;
    }
    row.className = 'ed-row fx-lane';
    row.classList.toggle('both', !!both);
    for (const [name, v] of Object.entries(vars)) row.style.setProperty(name, v);
    row.appendChild(labelOf(effect));
    const lane = Array.from({ length: steps }, (_, s) => {
      const cell = document.createElement('div');
      cell.className = 'fx-cell';
      placeStep(cell, s);
      row.appendChild(cell);
      return cell;
    });
    cells.push(lane);
    const at = (e) => hitAt(lane.findIndex((c) => e.clientX < c.getBoundingClientRect().right));
    const put = (hit, v) => { if ((hit.fx?.[key] || 0) !== v) setHit(hit.s, cleanLiveFx({ ...hit.fx, [key]: v })); };
    let changed = null; // zuletzt veränderter Schlag, während gezogen wird
    const apply = (e) => {
      const hit = at(e);
      if (!hit) return;
      const r = lane[0].getBoundingClientRect();
      const part = Math.max(0, Math.min(1, (r.bottom - e.clientY) / r.height));
      const v = Math.round((both ? part * 2 - 1 : part) * 20) / 20; // in Schritten von 5 %
      put(hit, Math.abs(v) <= 0.1 ? 0 : v);
      changed = hit.s;
    };
    row.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || !e.target.classList.contains('fx-cell')) return;
      e.preventDefault();
      row.setPointerCapture(e.pointerId);
      changed = null;
      apply(e);
    });
    row.addEventListener('pointermove', (e) => { if (row.hasPointerCapture(e.pointerId)) apply(e); });
    row.addEventListener('pointerup', () => { if (changed !== null) listen(changed); changed = null; });
    row.addEventListener('dblclick', (e) => {
      const hit = e.clientX >= lane[0].getBoundingClientRect().left && at(e);
      if (hit) put(hit, 0);
    });
  }

  const drawn = whole && CURVE_FX.find((e) => e.key === curve);
  let lane = null;
  if (drawn) {
    lane = curveLane({
      effect: drawn, steps, vars, get: () => curves()?.[curve], start: () => drawn.rest ?? (get()?.[curve] || 0),
      set: (points) => setCurve(curve, points), done: listen,
    });
    scroller.appendChild(lane.el);
    cells.push(lane.cells);
  }

  // Alles an den Baustein anpassen: Regler, Balken und welche Bereiche Effekte haben.
  function paint() {
    for (const btn of chips) {
      const id = btn.dataset.scope;
      btn.classList.toggle('used', marked(id));
      // Sounds ohne Schläge weglassen, damit die Auswahl kurz bleibt.
      btn.hidden = id !== WHOLE && id !== scope && empty(id);
    }
    reset.disabled = !marked(scope);
    hint.textContent = drawn ? 'Mit der Maus malen oder klicken für einen Punkt. Punkte lassen sich ziehen, ein Klick darauf öffnet ein Menü, Doppelklick löscht einen.' : whole ? '' : empty(scope) ? 'Hier gibt es noch keine Schläge oder Töne. Setz zuerst welche im Raster.' : '';
    for (const { effect, input, val, mini, open, back } of sliders) {
      const { rest } = effect;
      const v = rest ?? (get()?.[effect.key] || 0), points = curves()?.[effect.key];
      input.hidden = !!(points || rest);
      mini.hidden = !input.hidden;
      back.show(!input.hidden && v);
      open.classList.toggle('changed', !!points);
      if (input.hidden) {
        mini.replaceChildren(miniCurve(effect, points || [[0, rest], [steps, rest]]));
        val.textContent = points ? 'Kurve' : fxValue(effect, rest);
        continue;
      }
      input.value = String(Math.round(v * 100));
      val.textContent = fxValue(effect, v);
    }
    lane?.paint();
    if (!whole) cells.forEach((lane, i) => {
      const effect = lanes[i];
      lane.forEach((cell, s) => {
        const hit = hitAt(s);
        const v = hit?.fx?.[effect.key] || 0;
        cell.classList.toggle('hit', !!hit);
        cell.classList.toggle('on', !!v);
        cell.classList.toggle('tie', !!hit && s > hit.s);
        cell.style.setProperty('--h', Math.abs(v) * (effect.both ? 50 : 100) + '%');
        cell.style.setProperty('--from', effect.both ? (v < 0 ? 50 + v * 50 : 50) + '%' : '0%');
        cell.title = hit ? `${effect.name}: ${fxValue(effect, v)}` : '';
      });
    });
  }

  const playBtn = $('.fx-play');
  playBtn.addEventListener('click', onPlay);
  reset.addEventListener('click', onReset);
  $('.fx-close').addEventListener('click', onClose);
  paint();
  return { el, scroller, cells, playBtn, paint, vars };
}
