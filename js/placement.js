// Eigenschaften einer Stelle: Ein Clip in der Zeitleiste und ein Baustein in einem anderen Baustein
// sind beide "Stellen". Sie zeigen auf einen Baustein und dürfen eigene Werte haben:
//   volume: Lautstärke nur hier (1 = normal, 0 bis 1.5),
//   speed:  Tempo nur hier (1 = normal, 1/32 bis 16, auch krumme Werte wie 1/3). Bei 2 ist die Stelle halb so lang.
// Normale Werte werden nicht gespeichert. Verschachtelt multiplizieren sich die Werte.
// Kommt später eine Eigenschaft dazu (z. B. ein Effekt), gehört sie in propsOf() und cleanProps().

import { STEPS_PER_BEAT } from './data.js';

const SPEEDS = [1 / 16, 1 / 8, 1 / 4, 1 / 2, 1, 2, 4, 8]; // als Knöpfe, alles andere über das Eingabefeld
const MIN_SPEED = 1 / 32, MAX_SPEED = 16;
const MAX_VOLUME = 1.5;

export const volumeOf = (p) => p.volume ?? 1;
export const speedOf = (p) => p.speed ?? 1;

// Nur die veränderten Werte, zum Mitkopieren und Speichern.
export function propsOf(p) {
  const out = {};
  if (volumeOf(p) !== 1) out.volume = p.volume;
  if (speedOf(p) !== 1) out.speed = p.speed;
  return out;
}

export function sameProps(a, b) {
  return volumeOf(a) === volumeOf(b) && speedOf(a) === speedOf(b);
}

// Ungültige und normale Werte entfernen (ändert p selbst, damit Verweise darauf gültig bleiben).
export function cleanProps(p) {
  if (Number.isFinite(p.volume)) p.volume = Math.max(0, Math.min(MAX_VOLUME, p.volume));
  if (!Number.isFinite(p.volume) || p.volume === 1) delete p.volume;
  if (Number.isFinite(p.speed) && p.speed > 0) p.speed = clampSpeed(p.speed);
  else delete p.speed;
  if (p.speed === 1) delete p.speed;
  return p;
}

// Länge einer Stelle, mit ihrem Tempo.
export function placeSteps(song, p) { return song.bausteine[p.baustein].steps / speedOf(p); }
export function placeBeats(song, p) { return placeSteps(song, p) / STEPS_PER_BEAT; }

const clampSpeed = (v) => Math.max(MIN_SPEED, Math.min(MAX_SPEED, v));

// Diese Werte stehen als Bruch da, alle anderen als Kommazahl.
const FRACTIONS = [[1, 16], [1, 8], [1, 6], [1, 4], [1, 3], [1, 2], [2, 3], [5, 6]];
function speedNumber(speed) {
  const f = FRACTIONS.find(([a, b]) => Math.abs(a / b - speed) < 1e-9);
  return f ? f.join('/') : String(Math.round(speed * 1000) / 1000).replace('.', ',');
}
const speedText = (speed) => `${speedNumber(speed)}×`;

// Eingetipptes Tempo lesen: "0,33", "3.0", "1/3", "2×". Gibt null zurück, wenn es keins ist.
// Gerundete Brüche werden genau genommen: 0,33 ist ein Drittel, damit die Stelle auch wirklich im Takt endet.
export function parseSpeed(text) {
  const m = text.trim().replace(/\s*[x×]$/i, '').replaceAll(',', '.').match(/^(\d*\.?\d+|\d+\.)(?:\s*\/\s*(\d*\.?\d+))?$/);
  if (!m) return null;
  let v = Number(m[1]) / Number(m[2] ?? 1);
  if (!(v > 0 && Number.isFinite(v))) return null;
  const digits = m[2] ? 0 : (m[1].split('.')[1] || '').length;
  if (digits >= 2) {
    const ten = 10 ** digits;
    const near = [1 / 16, 1 / 8, 1 / 6, 5 / 6, Math.round(v * 3) / 3]
      .find((c) => [Math.round(c * ten), Math.floor(c * ten)].includes(Math.round(v * ten)));
    v = near || v;
  }
  return clampSpeed(v);
}

// Zeichen für veränderte Stellen, z. B. ['2×', '60 %']. Leer, wenn alles normal ist.
export function badgesOf(p) {
  const out = [];
  if (speedOf(p) !== 1) out.push(speedText(speedOf(p)));
  if (volumeOf(p) !== 1) out.push(`${Math.round(volumeOf(p) * 100)} %`);
  return out;
}

export function setVolume(places, volume) {
  for (const p of places) { p.volume = volume; cleanProps(p); }
}

// Tempo setzen. Stellen, die lückenlos hintereinander liegen, bleiben eine lückenlose Reihe:
// die erste bleibt stehen, die übrigen rücken nach.
export function setSpeed(song, places, speed) {
  const rowOf = (p) => p.track ?? p.lane;
  const sorted = [...places].sort((a, b) => a.start - b.start);
  const before = new Map(); // Stelle -> die direkt davor
  const used = new Set();
  for (const p of sorted) {
    const prev = sorted.find((q) => q !== p && !used.has(q) && rowOf(q) === rowOf(p) && Math.abs(q.start + placeBeats(song, q) - p.start) < 1e-6);
    if (prev) { before.set(p, prev); used.add(prev); }
  }
  for (const p of sorted) { p.speed = speed; cleanProps(p); }
  for (const p of sorted) {
    const prev = before.get(p);
    // Gerundet, sonst sammeln sich bei Dritteln winzige Fehler an.
    if (prev) p.start = Math.round((prev.start + placeBeats(song, prev)) * 1e9) / 1e9;
  }
}

// Regler für Lautstärke und Tempo. Wird in der Auswahl-Leiste und im Baustein-Editor benutzt.
// getPlaces: liefert die Stellen, für die die Regler gerade gelten. Gibt { el, update } zurück.
export function placementControls({ getSong, getPlaces, onChange }) {
  const el = document.createElement('div');
  el.className = 'place-props';
  el.innerHTML = `
    <label class="place-vol" title="Lautstärke nur an den ausgewählten Stellen. Doppelklick: zurück auf 100 %.">Volume
      <input type="range" min="0" max="150" step="1" aria-label="Lautstärke an dieser Stelle">
      <span class="place-vol-val"></span>
    </label>
    <div class="place-speed" role="group" aria-label="Tempo an dieser Stelle"
      title="Tempo nur an den ausgewählten Stellen. 2× = doppelt so schnell und halb so lang."><span>Tempo</span>
      <input class="place-speed-own" type="text" inputmode="decimal" autocomplete="off" placeholder="z. B. 0,33" aria-label="Eigenes Tempo"
        title="Eigenes Tempo eintippen, dann Enter: 0,33 oder 1/3 = ein Drittel so schnell, 3 = dreimal so schnell. Von 1/32 bis 16.">
    </div>`;
  const slider = el.querySelector('.place-vol input');
  const own = el.querySelector('.place-speed-own');
  let typed = null; // Stellen, für die gerade ein Tempo eingetippt wird. Ein Klick woandershin ändert die Auswahl, bevor das Feld fertig ist.
  const val = el.querySelector('.place-vol-val');

  const update = () => {
    const places = getPlaces();
    if (!places.length) return;
    const vol = volumeOf(places[0]);
    slider.value = String(Math.round(vol * 100));
    val.textContent = places.every((p) => volumeOf(p) === vol) ? Math.round(vol * 100) + ' %' : 'gemischt';
    for (const b of buttons) {
      const on = places.every((p) => speedOf(p) === Number(b.dataset.speed));
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', String(on));
    }
    if (typed) return;
    const speed = speedOf(places[0]);
    const isOwn = !SPEEDS.includes(speed) && places.every((p) => speedOf(p) === speed);
    own.value = isOwn ? speedNumber(speed) : '';
    own.classList.toggle('on', isOwn);
    own.classList.remove('bad');
  };
  const apply = (fn) => { fn(getPlaces()); update(); onChange(); };

  const buttons = SPEEDS.map((speed) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.speed = String(speed);
    b.textContent = speedText(speed);
    b.addEventListener('click', () => apply((places) => setSpeed(getSong(), places, speed)));
    own.before(b);
    return b;
  });
  own.addEventListener('input', () => {
    typed ||= getPlaces();
    own.classList.toggle('bad', own.value.trim() !== '' && parseSpeed(own.value) === null);
  });
  // Hineinklicken markiert den alten Wert, damit man ihn einfach übertippt.
  own.addEventListener('focus', () => own.select());
  own.addEventListener('click', () => { if (!typed) own.select(); });
  own.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { typed = null; update(); }
    if (e.key === 'Escape' || e.key === 'Enter') own.blur();
  });
  // Fertig getippt. Leer oder Unsinn: es bleibt beim alten Tempo.
  own.addEventListener('blur', () => {
    const places = typed, speed = parseSpeed(own.value);
    typed = null;
    if (places && speed !== null) { setSpeed(getSong(), places, speed); onChange(); }
    update();
  });
  slider.addEventListener('input', () => apply((places) => setVolume(places, Number(slider.value) / 100)));
  slider.addEventListener('dblclick', () => apply((places) => setVolume(places, 1)));
  // Nach dem Ziehen den Fokus abgeben, damit Leertaste, Entf und D wieder für die Zeitleiste gelten.
  slider.addEventListener('pointerup', () => slider.blur());
  return { el, update };
}
