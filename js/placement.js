// Eigenschaften einer Stelle: Ein Clip in der Zeitleiste und ein Baustein in einem anderen Baustein
// sind beide "Stellen". Sie zeigen auf einen Baustein und dürfen eigene Werte haben:
//   volume: Lautstärke nur hier (1 = normal, 0 bis 1.5),
//   speed:  Tempo nur hier (0.5, 1, 2 oder 4). Bei 2 ist die Stelle halb so lang.
// Normale Werte werden nicht gespeichert. Verschachtelt multiplizieren sich die Werte.
// Kommt später eine Eigenschaft dazu (z. B. ein Effekt), gehört sie in propsOf() und cleanProps().

import { STEPS_PER_BEAT } from './data.js';

export const SPEEDS = [0.5, 1, 2, 4];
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
  if (!SPEEDS.includes(p.speed) || p.speed === 1) delete p.speed;
  return p;
}

// Länge einer Stelle, mit ihrem Tempo.
export function placeSteps(song, p) { return song.bausteine[p.baustein].steps / speedOf(p); }
export function placeBeats(song, p) { return placeSteps(song, p) / STEPS_PER_BEAT; }

export function speedText(speed) { return speed === 0.5 ? '½×' : `${speed}×`; }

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
    const prev = sorted.find((q) => q !== p && !used.has(q) && rowOf(q) === rowOf(p) && q.start + placeBeats(song, q) === p.start);
    if (prev) { before.set(p, prev); used.add(prev); }
  }
  for (const p of sorted) { p.speed = speed; cleanProps(p); }
  for (const p of sorted) {
    const prev = before.get(p);
    if (prev) p.start = prev.start + placeBeats(song, prev);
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
      title="Tempo nur an den ausgewählten Stellen. 2× = doppelt so schnell und halb so lang."><span>Tempo</span></div>`;
  const slider = el.querySelector('input');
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
  };
  const apply = (fn) => { fn(getPlaces()); update(); onChange(); };

  const buttons = SPEEDS.map((speed) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.speed = String(speed);
    b.textContent = speedText(speed);
    b.addEventListener('click', () => apply((places) => setSpeed(getSong(), places, speed)));
    el.querySelector('.place-speed').appendChild(b);
    return b;
  });
  slider.addEventListener('input', () => apply((places) => setVolume(places, Number(slider.value) / 100)));
  slider.addEventListener('dblclick', () => apply((places) => setVolume(places, 1)));
  // Nach dem Ziehen den Fokus abgeben, damit Leertaste, Entf und D wieder für die Zeitleiste gelten.
  slider.addEventListener('pointerup', () => slider.blur());
  return { el, update };
}
