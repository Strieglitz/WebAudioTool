// Kleines Menü an einem Punkt einer Kurve. Überall gleich: auf Ebenen, in Bausteinen und im Sound-Labor.
// Gerechnet wird nur mit den Punkten der Kurve ([[Step, Wert], …]), gespeichert wird also nichts Neues.

const BOW = 8; // aus so vielen geraden Stücken besteht ein Bogen höchstens

// ---------- Was die Knöpfe mit der Kurve machen ----------
// points: Kurve, i: der Punkt. side: -1 = links davon, 1 = rechts davon. end: Ende der Kurve, Infinity = ohne festes Ende.
// Alle geben die neue Kurve zurück, oder null, wenn es nichts zu ändern gibt.

// Alles auf einer Seite weg: Dort bleibt es so hoch wie der Punkt.
export function flatSide(points, i, side, end) {
  const [s, v] = points[i];
  const edge = side < 0 ? 0 : end;
  const flat = s === edge || edge === Infinity ? [] : [[edge, v]];
  return changed(points, side < 0 ? [...flat, ...points.slice(i)] : [...points.slice(0, i + 1), ...flat]);
}

// Bis zum Nachbarpunkt die alte Höhe halten und erst kurz vor dem rechten von beiden springen.
export function stepTo(points, i, side) {
  const a = Math.min(i, i + side), [from, to] = [points[a], points[a + 1]];
  if (!from || !to || from[1] === to[1] || to[0] - from[0] <= 1) return null;
  return [...points.slice(0, a + 1), [to[0] - 1, from[1]], ...points.slice(a + 1)];
}

// Zum Nachbarpunkt im Bogen statt gerade. late: erst langsam, dann schnell. Sonst umgekehrt.
export function bowTo(points, i, side, late) {
  const a = Math.min(i, i + side), [from, to] = [points[a], points[a + 1]];
  if (!from || !to || from[1] === to[1] || to[0] - from[0] < 2) return null;
  const between = new Map();
  for (let k = 1; k < BOW; k++) {
    const s = Math.round(from[0] + ((to[0] - from[0]) * k) / BOW);
    if (s <= from[0] || s >= to[0]) continue;
    const x = (s - from[0]) / (to[0] - from[0]), part = late ? x * x : 1 - (1 - x) ** 2;
    between.set(s, Math.round((from[1] + (to[1] - from[1]) * part) * 100) / 100);
  }
  return [...points.slice(0, a + 1), ...between, ...points.slice(a + 1)];
}

export const setHeight = (points, i, v) => changed(points, points.map((p, k) => (k === i ? [p[0], v] : p)));

// Auf den nächsten Taktanfang rücken, wenn dort zwischen den Nachbarn Platz ist. Anfang und Ende bleiben, wo sie sind.
export function toBar(points, i, bar, end) {
  const [s, v] = points[i], to = Math.round(s / bar) * bar;
  if (!i || s === end || to <= points[i - 1][0] || to >= (points[i + 1]?.[0] ?? Infinity)) return null;
  return changed(points, points.map((p, k) => (k === i ? [to, v] : p)));
}

const changed = (before, after) => (JSON.stringify(before) === JSON.stringify(after) ? null : after);

// ---------- Das Menü ----------

let open = null; // { el, close }

export const closePointMenu = () => open?.close();

// at(): wo der Punkt gerade im Fenster steht ({ x, y }), null = nicht zu sehen. host: Element, in dessen Fenster das Menü gehört.
// title: Höhe und Stelle als Text. show(Wert): Höhe als Text. marks: [[Wert, Text], …] zum direkten Einstellen. bar: Steps pro Takt, fehlt ohne Takte.
// set(points): neue Kurve übernehmen. remove(): Punkt löschen, null = geht hier nicht.
export function pointMenu({ host, at, color, title, show, points, i, end, marks, bar, set, remove }) {
  closePointMenu();
  const el = document.createElement('div');
  el.className = 'point-menu';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', 'Punkt der Kurve');
  el.style.setProperty('--fc', color);
  const ring = document.createElement('div');
  ring.className = 'point-ring';
  const add = (parent, tag, className, text) => {
    const child = document.createElement(tag);
    child.className = className;
    child.textContent = text;
    parent.append(child);
    return child;
  };
  // next: die Kurve danach, null = gerade nicht möglich.
  const button = (parent, label, tip, next, run = () => set(next)) => {
    const btn = add(parent, 'button', 'btn small ghost', label);
    btn.type = 'button';
    btn.title = tip;
    btn.disabled = !next;
    btn.addEventListener('click', () => { closePointMenu(); run(); });
    return btn;
  };

  add(el, 'strong', 'point-title', title);
  const height = show(points[i][1]);
  const sides = add(el, 'div', 'point-sides', '');
  for (const [side, name, edge] of [[-1, 'Links', 'vom Anfang bis hier'], [1, 'Rechts', 'ab hier bis zum Ende']]) {
    const col = add(sides, 'div', 'point-side', '');
    col.dataset.side = name;
    const near = side < 0 ? 'vom Punkt davor' : 'bis zum nächsten Punkt';
    add(col, 'span', 'muted', name);
    button(col, 'Alles löschen', `Alle Punkte ${name.toLowerCase()} davon weg: ${edge} gleichbleibend ${height}`, flatSide(points, i, side, end));
    button(col, 'Sprung', `Höhe halten und ${side < 0 ? 'erst hier' : 'erst am nächsten Punkt'} springen`, stepTo(points, i, side));
    button(col, 'Erst langsam', `Im Bogen ${near}: erst langsam, dann schnell`, bowTo(points, i, side, true));
    button(col, 'Erst schnell', `Im Bogen ${near}: erst schnell, dann langsam`, bowTo(points, i, side, false));
  }
  add(el, 'span', 'muted', 'Höhe');
  const heights = add(el, 'div', 'point-row', '');
  for (const [v, label] of marks) button(heights, label, `Punkt genau auf „${label}“ setzen`, setHeight(points, i, v));
  button(heights, 'Wie links', 'So hoch wie der Punkt davor', i > 0 ? setHeight(points, i, points[i - 1][1]) : null);
  button(heights, 'Wie rechts', 'So hoch wie der nächste Punkt', i < points.length - 1 ? setHeight(points, i, points[i + 1][1]) : null);
  const last = add(el, 'div', 'point-row point-last', '');
  if (bar) button(last, 'Auf ganzen Takt', 'Rückt den Punkt auf den nächsten Taktanfang', toBar(points, i, bar, end));
  button(last, 'Punkt löschen', remove ? 'Geht auch mit Doppelklick auf den Punkt' : 'Anfang und Ende der Kurve bleiben immer', remove, remove).classList.add('danger');

  // In einem offenen Fenster (dialog) muss das Menü mit hinein, sonst läge es dahinter.
  (host.closest('dialog') || document.body).append(ring, el);
  // Immer neben dem Punkt, damit ein Doppelklick ihn noch trifft.
  const spot = at() || { x: 0, y: 0 }, w = el.offsetWidth, h = el.offsetHeight;
  const left = spot.x + 16 + w <= innerWidth - 8 ? spot.x + 16 : spot.x - 16 - w;
  el.style.left = Math.max(8, left) + 'px';
  el.style.top = Math.max(8, Math.min(innerHeight - h - 8, spot.y - 20)) + 'px';

  // Der Ring bleibt am Punkt, auch wenn die Ansicht beim Abspielen weiterläuft.
  let frame;
  const follow = () => {
    const p = host.isConnected ? at() : null;
    ring.hidden = !p;
    if (p) ring.style.translate = `${p.x}px ${p.y}px`;
    frame = requestAnimationFrame(follow);
  };
  follow();

  // Klicks im Menü gehen den Baustein oder das Fenster dahinter nichts an.
  for (const type of ['pointerdown', 'mousedown', 'click', 'dblclick']) el.addEventListener(type, (e) => e.stopPropagation());
  el.addEventListener('contextmenu', (e) => e.preventDefault());
  const outside = (e) => { if (!el.contains(e.target)) closePointMenu(); };
  const key = (e) => {
    if (['Tab', 'Enter', 'Shift'].includes(e.key) && el.contains(document.activeElement)) { e.stopPropagation(); return; }
    if (e.key === 'Tab') { e.preventDefault(); el.querySelector('button:enabled')?.focus(); return; }
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); } // sonst ginge auch der offene Baustein zu
    closePointMenu();
  };
  const events = [['pointerdown', outside], ['wheel', outside], ['keydown', key], ['resize', closePointMenu], ['blur', (e) => { if (e.target === window) closePointMenu(); }]];
  for (const [type, fn] of events) window.addEventListener(type, fn, true);
  open = { close() {
    open = null;
    cancelAnimationFrame(frame);
    for (const [type, fn] of events) window.removeEventListener(type, fn, true);
    ring.remove();
    el.remove();
  } };
}
