// Die ganzen Tracks in der Referenz (TRACKS): anhören, die Ebenen dabei laufen sehen und zu jedem Abschnitt lesen, was passiert und warum.
// Inhalt und Texte stehen in example-song.js und superior-machine.js. Er hat seinen eigenen Klang, am offenen Song ändert sich nichts.

import { STEPS_PER_BAR, BEATS_PER_BAR, hydrateAside } from './data.js';
import { LESSONS, exampleSong } from './example-song.js';
import { CREDIT, REMAKE_LESSONS, superiorMachine } from './superior-machine.js';
import { placeBeats } from './placement.js';
import { Player, trackOwner } from './player.js';
import { sectionColor } from './sections.js';
import { Sound } from './sounds.js';

const ROW = 28; // Höhe einer Ebene, wie .rs-names span in style.css
const startOf = (s) => s.from * STEPS_PER_BAR;

const el = (tag, className, text) => {
  const n = document.createElement(tag);
  if (className) n.className = className;
  if (text != null) n.textContent = text;
  return n;
};
const button = (className, text, onClick) => {
  const b = el('button', className, text);
  b.type = 'button';
  b.addEventListener('click', onClick);
  return b;
};

// Die ganzen Tracks. kind: so heißt er in createSong. credit: Nachbau eines echten Tracks, dann stehen Name, Link und Lizenz dabei.
export const TRACKS = [
  { kind: 'example', button: 'Beispiel-Track', make: exampleSong, lessons: LESSONS,
    title: 'Ein ganzer Track von Intro bis Outro, jeder Abschnitt erklärt. Zum Anhören und Umbauen.',
    text: (song) => `Ein ganzer Track von Intro bis Outro: Hardtech mit Gabber-Teil, ${song.tempo} BPM, nur mit Sounds aus der Bibliothek. Abschnitt anklicken oder in die Ebenen klicken, um dorthin zu springen.` },
  { kind: 'remake', button: 'Echter Track', make: superiorMachine, lessons: REMAKE_LESSONS, credit: CREDIT,
    title: `„${CREDIT.title}“ von ${CREDIT.artist}, Takt für Takt nachgebaut und erklärt`,
    text: (song) => `Ein echter Hardtek-Track, Takt für Takt nachgebaut: „${CREDIT.title}“ von ${CREDIT.artist}, ${song.tempo} BPM. Aufbau, Kick und Acid folgen dem Original, die Sounds sind nur ähnlich.` },
];

export class RefSong {
  // onBack: zurück zu den Stilen. onOwnSong: als eigenen Song öffnen.
  constructor({ track, onBack, onOwnSong }) {
    Object.assign(this, { track, onBack, onOwnSong });
    this.el = el('section', 'rs');
    this.step = 0;
    this.loop = false;
  }

  // Aufgebaut wird erst beim ersten Öffnen.
  show() {
    if (!this.song) this._build();
    this._drawMap();
    this._paint();
  }

  // Lange Flächen klingen sonst noch mehrere Takte weiter.
  stop() {
    if (!this.player) return;
    this.player.stop();
    for (const t of this.song.tracks) this.sound.silence(trackOwner(t.id));
  }

  _togglePlay() {
    if (this.player.playing) this.stop();
    else this._play();
  }

  _play() {
    this.player.playSong(this.step / (STEPS_PER_BAR / BEATS_PER_BAR));
    this._frame();
  }

  _jump(step) {
    this.stop();
    this.step = step;
    this.section = this._sectionAt(step);
    this._play();
  }

  _sectionAt(step) {
    const { sections } = this.song;
    return sections.find((s) => step < s.to * STEPS_PER_BAR) || sections.at(-1);
  }

  _build() {
    this.song = hydrateAside(this.track.make());
    const { song } = this;
    this.steps = song.songBars * STEPS_PER_BAR;
    this.section = song.sections[0];
    this.sound = new Sound();
    this.sound.setVolumes(song.volumes, song.muted);
    this.sound.setTempo(song.tempo);
    this.player = new Player(this.sound, song);
    this.player.repeat = () => (this.loop ? this.section : null);
    this.player.onStart = () => this._paint();
    this.player.onStop = () => {
      if (this.step >= this.steps - 1) { this.step = 0; this.section = song.sections[0]; } // zu Ende gehört
      this._paint();
    };

    const bar = el('div', 'ref-bar');
    this.playBtn = button('btn play', '', () => this._togglePlay());
    this.playBtn.title = 'Leertaste';
    this.loopBtn = button('btn small', '⟳ Abschnitt loopen', () => { this.loop = !this.loop; this._paint(); });
    this.now = el('span', 'ref-now muted');
    const own = button('btn small', 'Als eigenen Song öffnen', () => this.onOwnSong());
    own.title = 'Kommt als neuer Song dazu, deine anderen bleiben, wie sie sind';
    bar.append(button('btn small ghost', '← Alle Stile', () => this.onBack()), this.playBtn, this.loopBtn, own, this.now);

    const secs = el('div', 'rs-secs');
    secs.style.gridTemplateColumns = song.sections.map((s) => `minmax(0, ${s.to - s.from}fr)`).join(' ');
    this.secs = song.sections.map((s) => {
      const b = button('rs-sec', s.name, () => this._jump(startOf(s)));
      b.style.setProperty('--sc', sectionColor(s));
      secs.append(b);
      return b;
    });
    const names = el('div', 'rs-names');
    for (const t of song.tracks) names.append(el('span', '', t.name));
    this.canvas = el('canvas');
    this.line = el('div', 'rs-now');
    this.map = el('div', 'rs-song');
    this.map.append(this.canvas, this.line);
    this.map.addEventListener('click', (e) => {
      const { left, width } = this.map.getBoundingClientRect();
      this._jump(Math.min(song.songBars - 1, Math.max(0, Math.floor(((e.clientX - left) / width) * song.songBars))) * STEPS_PER_BAR);
    });
    const grid = el('div', 'rs-map');
    grid.append(secs, names, this.map);
    this.scroll = el('div', 'rs-scroll');
    this.scroll.append(grid);
    this.text = el('div', 'rs-text');
    this.el.append(el('p', 'ref-text', this.track.text(song)), ...this._credit(), bar, this.scroll, this.text);
    new ResizeObserver(() => this._drawMap()).observe(this.map);
  }

  _credit() {
    const { credit } = this.track;
    if (!credit) return [];
    const link = (text, href) => Object.assign(el('a', '', text), { href, target: '_blank', rel: 'noopener' });
    const p = el('p', 'ref-text rs-credit');
    p.append('Original: ', link(`${credit.artist}, ${credit.title}`, credit.url), ' · Lizenz: ', link(credit.license, credit.licenseUrl), ' · Für dieses Tool nachgebaut und verändert. Wer den Nachbau weitergibt, nennt beides mit.');
    return [p];
  }

  // Alle Ebenen mit ihren Patterns: Drums als Striche, Töne auf ihrer Höhe.
  _drawMap() {
    const { song, canvas } = this, w = this.map.clientWidth, h = song.tracks.length * ROW;
    if (!w) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    canvas.style.height = h + 'px';
    const g = canvas.getContext('2d');
    g.scale(dpr, dpr);
    const x = (step) => (step / this.steps) * w;
    for (const s of song.sections) {
      g.globalAlpha = 0.09;
      g.fillStyle = sectionColor(s);
      g.fillRect(x(startOf(s)), 0, x((s.to - s.from) * STEPS_PER_BAR) - 2, h);
    }
    song.tracks.forEach((t, i) => {
      const y = i * ROW + 2, high = ROW - 5;
      for (const c of song.clips) {
        if (c.track !== t.id) continue;
        const b = song.bausteine[c.baustein], start = c.start * (STEPS_PER_BAR / BEATS_PER_BAR), len = placeBeats(song, c) * (STEPS_PER_BAR / BEATS_PER_BAR);
        g.fillStyle = b.color;
        g.globalAlpha = 0.3;
        g.fillRect(x(start), y, x(len) - 1, high);
        g.globalAlpha = 1;
        const sounds = [...new Set(b.hits.map((n) => n.id))], top = Math.max(12, ...b.resolvedNotes.map((n) => n.p));
        for (const n of b.hits) g.fillRect(x(start + n.s), y + ((sounds.indexOf(n.id) + 0.5) / sounds.length) * high - 1.5, Math.max(1, x(0.7)), 3);
        for (const n of b.resolvedNotes) g.fillRect(x(start + n.s), y + 2 + ((top - n.p) / (top + 12)) * (high - 6), Math.max(1, x(Math.min(n.len, len - n.s))), 2.5);
      }
    });
    this._paintLine();
  }

  _paint() {
    const { playing } = this.player, { section, song } = this, i = song.sections.indexOf(section), { what, why, tryIt } = this.track.lessons[i];
    this.playBtn.textContent = playing ? '■ Stopp' : '► Anhören';
    this.playBtn.classList.toggle('active', playing);
    this.loopBtn.classList.toggle('active', this.loop);
    this.loopBtn.setAttribute('aria-pressed', String(this.loop));
    this.secs.forEach((b, k) => { b.classList.toggle('on', k === i); b.setAttribute('aria-pressed', String(k === i)); });
    this.text.style.setProperty('--sc', sectionColor(section));
    const head = el('h3', '', `${section.name} `), list = el('dl');
    head.append(el('span', '', `Takt ${section.from + 1} bis ${section.to}`));
    for (const [name, text] of [['Was passiert', what], ['Warum', why], ['Als eigener Song: ausprobieren', tryIt]]) {
      const part = el('div');
      part.append(el('dt', '', name), el('dd', '', text));
      list.append(part);
    }
    this.text.replaceChildren(head, list);
    this._paintLine();
  }

  _paintLine() {
    const sec = this.step * this.player.secPerStep, x = (this.step / this.steps) * this.map.clientWidth;
    this.line.style.transform = `translateX(${x}px)`;
    this.now.textContent = `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')} · Takt ${Math.floor(this.step / STEPS_PER_BAR) + 1} von ${this.song.songBars}`;
    // Auf schmalen Bildschirmen läuft das Bild mit.
    const { scroll } = this, at = this.map.offsetLeft - scroll.offsetLeft + x;
    if (this.player.playing && scroll.scrollWidth > scroll.clientWidth && (at < scroll.scrollLeft + 20 || at > scroll.scrollLeft + scroll.clientWidth - 20)) scroll.scrollLeft = at - 60;
  }

  _frame() {
    if (!this.player.playing) return;
    requestAnimationFrame(() => this._frame());
    const step = this.player.currentStep();
    if (step == null) return;
    this.step = Math.min(this.steps - 1, step);
    const section = this._sectionAt(this.step);
    if (section !== this.section && !this.loop) { this.section = section; this._paint(); }
    else this._paintLine();
  }
}
