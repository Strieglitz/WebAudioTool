// Eigene Sounds sortieren und nach Namen filtern: die Leiste über den Karten und die Reihenfolge dahinter.
// Die Sortierung merkt sich der Browser. Der Filter gilt nur, solange etwas im Suchfeld steht.

const SORT_KEY = 'webaudiotool.soundSort';

// up/down: was zuerst kommt, aufsteigend und absteigend. start: was der erste Klick nimmt, fehlt = up.
const SORTS = {
  added: { up: 'Älteste zuerst', down: 'Neueste zuerst' },
  color: { up: 'Nach Farbton, von Rot bis Pink, Weiß und Grau am Ende', down: 'Nach Farbton umgekehrt, Weiß und Grau zuerst' },
  name: { up: 'Von A bis Z', down: 'Von Z bis A' },
  length: { up: 'Kürzeste zuerst', down: 'Längste zuerst' },
  song: { up: 'Nicht benutzte zuerst, häufigste ganz hinten', down: 'Häufigste im Song zuerst, nicht benutzte ganz hinten', start: 'down' },
};

// Platz einer Farbe (#rrggbb) im Farbkreis: Rot vorn, dann Orange bis Pink. Weiß und Grau haben keinen Farbton und stehen dahinter.
export function hueRank(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const max = Math.max(r, g, b), d = max - Math.min(r, g, b);
  if (d <= max * 0.1) return 1000 - max;
  const h = max === r ? (g - b) / d : max === g ? 2 + (b - r) / d : 4 + (r - g) / d;
  return (h * 60 + 380) % 360; // um 20° gedreht, damit ein leicht pinkes Rot vorn bei Rot bleibt
}

const byName = (a, b) => a.name.localeCompare(b.name, 'de', { numeric: true, sensitivity: 'base' });
const COMPARE = {
  color: (a, b) => hueRank(a.color) - hueRank(b.color) || a.color.localeCompare(b.color),
  name: byName,
  length: (a, b) => a.seconds - b.seconds,
  song: (a, b) => a.uses - b.uses,
};

// sounds: [{ id, name, color, seconds, uses }] in der Reihenfolge des Hinzufügens. uses: wie oft im Song, -1 = gar nicht darin. Gleiche bleiben in dieser Reihenfolge,
// Sounds ohne bekannte Länge stehen beim Sortieren nach Länge immer hinten.
export function sortSounds(sounds, by, down) {
  if (by === 'added') return down ? [...sounds].reverse() : [...sounds];
  const known = by === 'length' ? sounds.filter((s) => s.seconds != null) : [...sounds];
  known.sort((a, b) => (down ? -1 : 1) * COMPARE[by](a, b));
  return [...known, ...sounds.filter((s) => !known.includes(s))];
}

// onSort und onFilter melden, dass sich Reihenfolge oder Suchtext geändert haben.
export function soundSort({ root, onSort, onFilter }) {
  const input = root.querySelector('input'), clear = root.querySelector('.own-clear'), count = root.querySelector('.own-count');
  const buttons = [...root.querySelectorAll('[data-sort]')];
  let [by, dir] = (localStorage.getItem(SORT_KEY) || '').split(' ');
  if (!Object.hasOwn(SORTS, by)) by = 'added';
  let down = dir === 'down';

  const labels = buttons.map((b) => b.textContent);
  const show = () => buttons.forEach((b, i) => {
    const on = b.dataset.sort === by, { up, down: back, start } = SORTS[b.dataset.sort];
    b.classList.toggle('active', on);
    b.setAttribute('aria-pressed', String(on));
    b.textContent = on ? `${labels[i]} ${down ? '↓' : '↑'}` : labels[i];
    b.title = on ? `${down ? back : up}. Noch ein Klick dreht die Reihenfolge um.` : start === 'down' ? back : up;
  });
  for (const b of buttons) {
    b.addEventListener('click', () => {
      down = b.dataset.sort === by ? !down : SORTS[b.dataset.sort].start === 'down';
      by = b.dataset.sort;
      localStorage.setItem(SORT_KEY, `${by} ${down ? 'down' : 'up'}`);
      show();
      onSort();
    });
  }
  show();

  const query = () => input.value.trim().toLocaleLowerCase('de');
  const empty = () => { input.value = ''; onFilter(); };
  input.addEventListener('input', () => onFilter());
  input.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !input.value) return;
    e.stopPropagation(); // nur das Suchfeld leeren
    empty();
  });
  clear.addEventListener('click', () => { empty(); input.focus(); });

  return {
    get by() { return by; },
    get filtering() { return !!query(); },
    sort: (sounds) => sortSounds(sounds, by, down),
    matches: (name) => name.toLocaleLowerCase('de').includes(query()),
    reset() { input.value = ''; },
    showCount(found, all) {
      clear.hidden = !input.value;
      count.textContent = !query() ? '' : found ? `${found} von ${all}` : 'Kein Sound heißt so';
    },
  };
}
