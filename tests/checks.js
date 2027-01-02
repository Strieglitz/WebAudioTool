// Die Tests. Jeder bedient das Tool mit echten Klicks und prüft, was zu sehen und zu hören ist.
// Name -> async (page) => { … }, ein geworfener Fehler heißt: durchgefallen.

import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { encodeWav } from '../js/recorder.js';

const LOUD = 0.02; // ab hier zählt es als hörbar
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const text = (page, sel) => page.$eval(sel, (el) => el.textContent);

// Klickt den Knopf mit diesem Text (und nur, wenn er sichtbar ist).
async function press(page, label, within = 'body') {
  const handle = await page.waitForFunction((t, w) => [...document.querySelectorAll(`${w} button`)]
    .find((b) => b.textContent.includes(t) && b.offsetParent), {}, label, within);
  await handle.click();
}

// Der Beispiel-Song steht erst nach der ersten Änderung so im Speicher, wie das Tool ihn schreibt.
async function savedOnce(page) {
  await page.click('#mixer-btn');
  await page.click('.mix-mute');
  await page.click('.mix-mute');
  await saved(page);
  await page.reload();
  await page.waitForSelector('#sound-list .card');
  return saved(page);
}

async function ctrl(page, key, shift = false) {
  const held = shift ? ['Control', 'Shift'] : ['Control'];
  for (const k of held) await page.keyboard.down(k);
  await page.keyboard.press(key);
  for (const k of held.reverse()) await page.keyboard.up(k);
}

// Wartet, bis das sanfte Scrollen fertig ist. Vorher treffen Klicks daneben.
async function scrolled(page) {
  for (let last = -1, now; ; last = now) {
    now = await page.evaluate(() => window.scrollY);
    if (now === last) return;
    await wait(150);
  }
}

// Effekte für einen einzelnen Sound, ohne id den ersten. Solange er keine hat, steckt er hinter „Einzelne Sounds …“.
async function fxScope(page, id) {
  const scope = id ? `.fx-scopes [data-scope="${id}"]` : '.fx-scopes [data-scope]:nth-child(2)';
  if (!await page.$(scope)) await press(page, 'Einzelne Sounds …', '.fx-scopes');
  await page.click(scope);
}

async function hears(page, what, action) {
  await quiet(page, `vor ${what}`);
  await action();
  await page.waitForFunction((min) => window.heard > min, { timeout: 5000 }, LOUD)
    .catch(() => assert.fail(`${what}: es kommt kein Ton`));
}

// Wartet, bis alles ausgeklungen ist.
async function quiet(page, what) {
  for (let i = 0; i < 40; i++) {
    await page.evaluate(() => { window.heard = 0; });
    await wait(150);
    if (await page.evaluate(() => window.heard) < 0.001) return;
  }
  assert.fail(`${what}: es wird nicht still`);
}

// Höhe der gezeichneten Welle in Prozent des Bildes. Stille ist nur ein Strich.
const waveHeight = (page, sel) => page.$eval(sel, (canvas) => {
  const { width, height } = canvas;
  const d = canvas.getContext('2d').getImageData(0, 0, width, height).data;
  let top = 0;
  for (let x = 0; x < width; x++) {
    let n = 0;
    for (let y = 0; y < height; y++) if (d[(y * width + x) * 4 + 3] > 200) n++;
    top = Math.max(top, n);
  }
  return (top / height) * 100;
});

const seconds = async (page) => Number((await text(page, '.rec-out .rec-label')).match(/([\d,]+) s/)[1].replace(',', '.'));

// Eigene Sounds sortieren. Noch einmal dasselbe dreht die Reihenfolge um.
async function sortBy(page, by) {
  if (await page.$eval('.own-sorts select', (el) => el.value) === by) await page.click('.own-dir');
  else await page.select('.own-sorts select', by);
}

async function record(page, ms = 1500) {
  await press(page, 'Eigene Sounds', '#sound-tabs');
  await page.click('#sound-rec');
  await page.click('.rec-btn');
  await page.waitForSelector('#rec.recording');
  await wait(ms);
  await page.click('.rec-btn');
  await page.waitForFunction(() => /\d s/.test(document.querySelector('.rec-out .rec-label')?.textContent));
}

// Fertig berechneter Klang im Aufnahme-Fenster: hat Länge und ist zu sehen.
async function resultOk(page, what) {
  assert.ok(await seconds(page) > 0.5, `${what}: „So klingt es“ ist nur ${await seconds(page)} s lang`);
  const h = await waveHeight(page, '.rec-out canvas');
  assert.ok(h > 10, `${what}: die Welle ist leer`);
}

// Neuer Baustein, in dem nur dieser Bass oder Synth steckt.
async function synthBaustein(page, name) {
  await press(page, 'Neuer Baustein', '#library');
  await addSound(page, name);
  await page.waitForSelector('.ed-notes .cell');
  await scrolled(page);
}

// Der gespeicherte Song und darin der neueste Baustein. Gespeichert wird kurz nach jeder Änderung.
// Zieht eine Karte aus der Sound-Bibliothek in die Zeitleiste. Ohne id die erste.
async function intoTimeline(page, id) {
  await page.evaluate((id) => {
    const data = new DataTransfer(), canvas = document.querySelector('#timeline'), r = canvas.getBoundingClientRect();
    const head = document.querySelectorAll('.track-head[data-id]')[3].getBoundingClientRect();
    const fire = (el, type) => el.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: data, clientX: r.left + r.width / 2, clientY: head.top + head.height / 2 }));
    fire(document.querySelector(`#sound-list ${id ? `[data-id="${id}"]` : '.sound-card'}`), 'dragstart');
    fire(canvas, 'dragover');
    fire(canvas, 'drop');
  }, id);
}

// Zieht eine Karte aus der Sound-Bibliothek auf den offenen Baustein. Ohne id die erste.
async function intoBaustein(page, id) {
  await page.evaluate((id) => {
    const data = new DataTransfer();
    const fire = (el, type) => el.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: data }));
    fire(document.querySelector(`#sound-list ${id ? `[data-id="${id}"]` : '.sound-card'}`), 'dragstart');
    fire(document.querySelector('#editor'), 'dragover');
    fire(document.querySelector('#editor'), 'drop');
  }, id);
}

// Holt den offenen Baustein ins Bild.
const toEditor = (page) => page.$eval('#editor', (el) => el.scrollIntoView({ block: 'start' }));

// Zieht einen Sound auf den offenen Baustein, den man unter „Sounds“ mit diesem Namen findet. Das Fach dort bleibt danach, wie es war.
const TAB_OF = { Kick: 'Kicks', Clap: 'Claps', Acid: 'Bässe', 'Sub-Bass': 'Bässe', Hoover: 'Synths', 'Rave-Stab': 'Synths', Piano: 'Instrumente' };
async function addSound(page, name) {
  await page.evaluate((name, tab) => {
    const tabs = (test) => [...document.querySelectorAll('#sound-tabs button')].find(test);
    const before = tabs((b) => b.classList.contains('active')).textContent.replace(/ \d+$/, '');
    tabs((b) => b.textContent.startsWith(tab)).click();
    const data = new DataTransfer(), editor = document.querySelector('#editor');
    const card = [...document.querySelectorAll('#sound-list .sound-card')].find((c) => c.querySelector('.card-name').textContent === name);
    const fire = (el, type) => el.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: data }));
    fire(card, 'dragstart');
    fire(editor, 'dragover');
    fire(editor, 'drop');
    fire(card, 'dragend');
    tabs((b) => b.textContent.startsWith(before)).click();
  }, name, TAB_OF[name]);
  await toEditor(page);
}

// Lässt eine Klang-Datei vom Computer auf den offenen Baustein fallen und wartet, bis sie dort eine Zeile ist.
async function dropFile(page, name, wav) {
  await page.$eval('#editor', (el, name, wav) => {
    const data = new DataTransfer();
    data.items.add(new File([Uint8Array.from(atob(wav), (c) => c.charCodeAt(0))], `${name}.wav`, { type: 'audio/wav' }));
    for (const type of ['dragover', 'drop']) el.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: data }));
  }, name, wav.toString('base64'));
  await page.waitForFunction((name) => [...document.querySelectorAll('.ed-label')].some((l) => l.textContent.includes(name)), {}, name);
  await toEditor(page);
}

async function saved(page) {
  await wait(500);
  return page.evaluate(() => {
    const { current } = JSON.parse(localStorage.getItem('webaudiotool.songs.v1'));
    return JSON.parse(localStorage.getItem(`webaudiotool.song.${current}`));
  });
}
const savedBaustein = async (page) => Object.values((await saved(page)).bausteine).at(-1);

// Dem neuesten Baustein die einfachen Effekt-Regler geben, die es für ganze Bausteine früher gab, und ihn wieder öffnen.
// In alten Songs stehen sie noch und müssen klingen wie immer.
async function withOldFx(page, fx, fxCurves) {
  await saved(page);
  await page.evaluate((fx, fxCurves) => {
    const key = `webaudiotool.song.${JSON.parse(localStorage.getItem('webaudiotool.songs.v1')).current}`, song = JSON.parse(localStorage.getItem(key));
    Object.assign(Object.values(song.bausteine).at(-1), { fx, fxCurves });
    localStorage.setItem(key, JSON.stringify(song));
  }, fx, fxCurves);
  await page.reload();
  await page.waitForSelector('#library .card[data-id]');
  await (await page.$$('#library .card[data-id] canvas')).at(-1).click();
  await scrolled(page);
}

// „Für Claude“: öffnen und warten, bis alles vermessen ist.
async function openFeedback(page, open) {
  await open();
  await page.waitForFunction(() => !document.querySelector('#feedback textarea').hidden, { timeout: 45000 });
}
const feedbackText = (page) => page.$eval('#feedback textarea', (el) => el.value);
// Zeilen einer Tabelle im Text, als Zahlen.
const tableRows = (out, head) => out.slice(out.indexOf(head)).split('\n\n')[0].split('\n').slice(2).map((row) => row.split('|').slice(1, -1).map(Number));

const REFERENCE_STYLES = ['Techno', 'Hardtech', 'Gabber', 'Happy Hardcore', 'Frenchcore', 'Psytrance', 'Industrial'];

export const CHECKS = {
  'Song abspielen und stoppen': async (page) => {
    await hears(page, 'Song', () => page.click('#play'));
    const before = await text(page, '#position');
    await page.waitForFunction((t) => document.querySelector('#position').textContent !== t, {}, before);
    await page.click('#play');
    await quiet(page, 'nach dem Stoppen');
  },

  'Lineal: oben groß die Sekunden, darunter klein die Takte': async (page) => {
    // Mitlesen, was ins Lineal geschrieben wird. Jedes neue Bild fängt mit clearRect an.
    await page.evaluate(() => {
      const proto = CanvasRenderingContext2D.prototype, { fillText, clearRect } = proto;
      proto.clearRect = function (...a) { if (this.canvas.id === 'timeline') window.ruler = []; return clearRect.apply(this, a); };
      proto.fillText = function (t, x, y, ...a) {
        if (this.canvas.id === 'timeline' && y > 24 && y < 54) window.ruler.push({ t, x, y, size: parseFloat(this.font.match(/([\d.]+)px/)[1]) });
        return fillText.call(this, t, x, y, ...a);
      };
    });
    const box = await (await page.$('#timeline')).boundingBox();
    const tempo = async (bpm) => {
      await page.$eval('#tempo', (el, v) => { el.value = v; el.dispatchEvent(new Event('change')); }, bpm);
      await wait(300);
    };
    const read = async () => {
      const all = await page.evaluate(() => window.ruler);
      return { times: all.filter((l) => /^\d+:\d\d(,\d)?$/.test(l.t)), bars: all.filter((l) => /^\d+(\.\d)*$/.test(l.t)) };
    };
    const sec = (t) => { const [m, s] = t.replace(',', '.').split(':'); return m * 60 + Number(s); };
    // Jede Zeit steht dort, wo diese Sekunde im Song ist: gemessen an den Takten, einer dauert 240 / BPM Sekunden.
    const fits = async (bpm) => {
      const { times, bars } = await read();
      assert.ok(times.length >= 3 && bars.length >= 2, `zu wenig Zahlen: ${JSON.stringify({ times, bars })}`);
      assert.ok(Math.min(...times.map((l) => l.size)) > Math.max(...bars.map((l) => l.size)), 'die Zeit ist nicht größer als die Takte');
      assert.ok(Math.max(...times.map((l) => l.y)) < Math.min(...bars.map((l) => l.y)), 'die Zeit steht nicht über den Takten');
      const whole = bars.filter((l) => !l.t.includes('.')), a = whole[0], b = whole.at(-1);
      const perBar = (b.x - a.x) / (b.t - a.t);
      for (const l of times) {
        const want = a.x + (sec(l.t) / (240 / bpm) + 1 - a.t) * perBar;
        assert.ok(Math.abs(l.x - want) < 4, `${bpm} BPM: ${l.t} steht bei ${l.x} statt ${want}`);
      }
      for (let i = 1; i < times.length; i++) assert.ok(times[i].x - times[i - 1].x > 50, 'die Zeiten kleben aneinander');
      return times.map((l) => l.t);
    };
    await tempo(120);
    const wide = await fits(120);
    assert.equal(wide[0], '0:00');
    await tempo(200);
    assert.notDeepEqual(await fits(200), wide, 'beim Tempo ändern bleiben die Zeiten stehen');
    // Nah dran stehen sie enger, am Ende mit Zehnteln.
    await page.mouse.move(box.x + box.width / 2, box.y + 46);
    await page.keyboard.down('Control');
    for (let i = 0; i < 60 && !(await read()).times.some((l) => l.t.includes(',')); i++) { await page.mouse.wheel({ deltaY: -240 }); await wait(60); }
    await page.keyboard.up('Control');
    await wait(200);
    assert.ok((await fits(200)).every((t) => t.includes(',')), 'ganz nah fehlen die Zehntel');
  },

  'Im Lineal mit gedrückter Maus wandern': async (page) => {
    const bar = async () => Number((await text(page, '#position')).match(/Takt (\d+)/)[1]);
    const box = await (await page.$('#timeline')).boundingBox();
    const at = (part) => box.x + box.width * part;
    const y = box.y + 38;
    await page.mouse.move(at(0.1), y);
    await page.mouse.down();
    const seen = [await bar()];
    for (const part of [0.3, 0.6, 0.4]) {
      await page.mouse.move(at(part), y, { steps: 4 });
      seen.push(await bar());
    }
    assert.deepEqual(seen, [13, 39, 77, 52], 'der Startpunkt folgt der gedrückten Maus nicht');
    await page.mouse.up();
    await page.mouse.move(at(0.8), y);
    assert.equal(await bar(), 52, 'ohne gedrückte Maus darf sich nichts bewegen');

    // Während der Song läuft: er spielt dort weiter, wo die Maus hingezogen wurde.
    await page.click('#play');
    await page.mouse.move(at(0.5), y);
    await page.mouse.down();
    await page.mouse.move(at(0.26), y, { steps: 5 });
    await page.mouse.up();
    await wait(300);
    const now = await bar();
    assert.ok(now >= 34 && now <= 36, `spielt bei Takt ${now} statt ab 34`);
    assert.match(await text(page, '#play'), /Stopp/);
    await page.click('#play');

    // Hineingezoomt läuft die Ansicht am Rand mit.
    await page.keyboard.press('0');
    for (let i = 0; i < 4; i++) await page.keyboard.press('+');
    await page.mouse.move(at(0.5), y);
    await page.mouse.down();
    const start = await bar();
    await page.mouse.move(at(1) - 2, y, { steps: 3 });
    const edge = await bar();
    await wait(1200);
    assert.ok(await bar() > edge && edge > start, 'die Ansicht läuft am Rand nicht mit');
    await page.mouse.up();
  },

  'Song immer wieder ab der gewählten Stelle abspielen': async (page) => {
    const bar = async () => Number((await text(page, '#position')).match(/Takt (\d+)/)[1]);
    const playsFrom = async (from, how, start) => {
      await hears(page, how, start);
      const now = await bar();
      assert.ok(now >= from && now <= from + 3, `${how}: spielt bei Takt ${now} statt ab ${from}`);
      assert.match(await text(page, '#play'), /Stopp/);
      await page.keyboard.press('Space');
      assert.equal(await bar(), from, `${how}: der Startpunkt ist nach dem Stoppen weg`);
      assert.equal(await text(page, '#play'), from === 1 ? '► Abspielen' : `► Ab Takt ${from}`);
    };
    const click = async (sel, part, y) => {
      const box = await (await page.$(sel)).boundingBox();
      await page.mouse.click(box.x + box.width * part, box.y + y);
    };
    assert.ok(await page.$eval('#rewind', (el) => el.disabled));

    // Lineal: mehrmals hintereinander, mit Knopf und Leertaste.
    await click('#timeline', 0.26, 38);
    await playsFrom(34, 'Lineal, Knopf', () => page.click('#play'));
    await playsFrom(34, 'Lineal, noch einmal', () => page.click('#play'));
    await playsFrom(34, 'Lineal, Leertaste', () => page.keyboard.press('Space'));

    // Die Übersicht zeigt hinter den 128 Takten vom Song noch 64 freie.
    const overview = (part) => part * 128 / (128 + 64);

    // Übersicht: ein Klick setzt den Startpunkt, Ziehen verschiebt nur die Ansicht.
    for (let i = 0; i < 4; i++) await page.keyboard.press('+');
    await click('#minimap', overview(0.7), 20);
    await playsFrom(90, 'Übersicht', () => page.click('#play'));
    const map = await (await page.$('#minimap')).boundingBox();
    await page.mouse.move(map.x + map.width * overview(0.7), map.y + 20);
    await page.mouse.down();
    await page.mouse.move(map.x + map.width * overview(0.3), map.y + 20, { steps: 5 });
    await page.mouse.up();
    assert.equal(await bar(), 90, 'Ziehen in der Übersicht verschiebt den Startpunkt');

    // Klick in die Übersicht, während der Song läuft: er springt hin.
    await page.click('#play');
    await click('#minimap', overview(0.3), 20);
    await wait(300);
    const now = await bar();
    assert.ok(now >= 39 && now <= 41, `springt zu Takt ${now} statt 39`);
    await page.click('#play');

    await page.click('#rewind');
    assert.ok(await page.$eval('#rewind', (el) => el.disabled));
    await playsFrom(1, 'Anfang', () => page.click('#play'));
    await click('#minimap', overview(0.7), 20);
    await page.keyboard.press('Home');
    assert.equal(await bar(), 1, 'Pos1 geht nicht an den Anfang');
  },

  'Mausrad scrollt die Seite, mit Strg zoomt es, mit Shift geht es zur Seite': async (page) => {
    await page.setViewport({ width: 1400, height: 400 }); // kleiner Bildschirm, damit es etwas zu scrollen gibt
    const middle = async (sel) => {
      const box = await (await page.$(sel)).boundingBox();
      return [box.x + box.width / 2, box.y + box.height / 2];
    };
    // Welche Takte sieht man links und rechts? Ein Klick ins Lineal verrät es.
    const view = async () => {
      await page.evaluate(() => window.scrollTo(0, 0));
      await scrolled(page);
      const box = await (await page.$('#timeline')).boundingBox();
      const bars = [];
      for (const part of [0.1, 0.9]) {
        await page.mouse.click(box.x + box.width * part, box.y + 38);
        bars.push(Number((await text(page, '#position')).match(/Takt (\d+)/)[1]));
      }
      return { from: bars[0], span: bars[1] - bars[0] };
    };
    const wheel = async (sel, deltaY, key) => {
      await page.evaluate((s) => document.querySelector(s).scrollIntoView({ block: 'center', behavior: 'instant' }), sel);
      await scrolled(page);
      const before = await page.evaluate(() => window.scrollY);
      await page.mouse.move(...await middle(sel));
      if (key) await page.keyboard.down(key);
      await page.mouse.wheel({ deltaY });
      await wait(300);
      if (key) await page.keyboard.up(key);
      await scrolled(page);
      return await page.evaluate(() => window.scrollY) - before;
    };

    // Das Infofenster zu einem Baustein bleibt beim Scrollen nicht stehen.
    const tip = () => page.$eval('.tooltip', (el) => !el.hidden);
    const lane = await (await page.$('#timeline')).boundingBox();
    for (let y = lane.y + 60; y < 380 && !await tip(); y += 20) await page.mouse.move(lane.x + lane.width * 0.4, y);
    assert.ok(await tip(), 'über einem Baustein erscheint kein Infofenster');
    await page.mouse.wheel({ deltaY: 2000 });
    await wait(300);
    await scrolled(page);
    assert.ok(!await tip(), 'das Infofenster bleibt beim Scrollen stehen');

    for (const sel of ['#timeline', '#minimap']) {
      await page.keyboard.press('0');
      const whole = await view();
      assert.ok(await wheel(sel, 120) > 50, `${sel}: das Mausrad scrollt nicht nach unten`);
      assert.ok(await wheel(sel, -120) < -50, `${sel}: das Mausrad scrollt nicht nach oben`);
      assert.deepEqual(await view(), whole, `${sel}: das Mausrad allein verändert den Ausschnitt`);

      for (let i = 0; i < 4; i++) assert.equal(await wheel(sel, -120, 'Control'), 0, `${sel}: Strg + Mausrad scrollt die Seite`);
      const near = await view();
      assert.ok(near.span < whole.span * 0.6, `${sel}: Strg + Mausrad zoomt nicht hinein`);

      assert.equal(await wheel(sel, 240, 'Shift'), 0, `${sel}: Shift + Mausrad scrollt die Seite`);
      const right = await view();
      assert.ok(right.from > near.from, `${sel}: Shift + Mausrad geht nicht nach rechts`);
      assert.ok(Math.abs(right.span - near.span) <= 1, `${sel}: Shift + Mausrad zoomt`);
      await wheel(sel, -240, 'Shift');
      assert.ok((await view()).from < right.from, `${sel}: Shift + Mausrad geht nicht nach links`);

      await wheel(sel, 120, 'Control');
      assert.ok((await view()).span > near.span, `${sel}: Strg + Mausrad zoomt nicht heraus`);
    }
  },

  'Klicken mit etwas Wackeln verschiebt nichts': async (page) => {
    await page.evaluate(() => {
      const { current } = JSON.parse(localStorage.getItem('webaudiotool.songs.v1'));
      const part = (name, steps) => ({ name, color: '#ff4d6d', steps, instruments: ['kick'], pattern: { kick: [1] } });
      const song = JSON.stringify({
        tempo: 150, songBars: 160, nextId: 3, sections: [{ name: 'Pause', from: 40, to: 48 }],
        tracks: [{ id: 'e1', name: 'Ebene 1' }, { id: 'e2', name: 'Ebene 2' }],
        bausteine: { a: part('Kicks', 128), box: { name: 'Box', color: '#4da3ff', steps: 128, children: [{ baustein: 'a', start: 0, lane: 0 }, { baustein: 'a', start: 8, lane: 1, speed: 4 }] } },
        // Der zweite liegt neben dem Takt-Raster.
        clips: [{ track: 'e1', baustein: 'a', start: 32 }, { track: 'e1', baustein: 'a', start: 97 }, { track: 'e2', baustein: 'a', start: 160 }, { track: 'e2', baustein: 'a', start: 192 }, { track: 'e1', baustein: 'a', start: 608 }],
      });
      // Beim Verlassen speichert das Tool noch einmal, deshalb erst danach.
      window.addEventListener('pagehide', () => localStorage.setItem(`webaudiotool.song.${current}`, song));
    });
    await page.reload();
    await page.waitForSelector('#sound-list .card');
    const box = await (await page.$('#timeline')).boundingBox();
    // So weit herausgezoomt, dass ein halber Takt nur ein paar Pixel breit ist.
    const beats = 640;
    const bar = (box.width / beats) * 4;
    assert.ok(bar < 14, `ein Takt ist für diesen Test zu breit: ${bar} px`);
    const px = (beat) => box.x + (beat / beats) * box.width;
    const row = box.y + 82; // hier fängt Ebene 1 an, jede ist 76 px hoch
    const drag = async (x, y, ...path) => {
      await page.mouse.move(x, y);
      await page.mouse.down();
      for (const [dx, dy] of path) await page.mouse.move(x + dx, y + dy, { steps: 3 });
      await page.mouse.up();
    };
    const places = async () => (await saved(page)).clips.map((c) => [c.track, c.start, c.from, c.to]);
    const chosen = () => page.$eval('#selbar', (el) => getComputedStyle(el).visibility === 'visible' && !el.hidden);
    const before = await places();

    for (const [what, beat, y] of [['in der Mitte', 48, 40], ['neben dem Raster', 113, 40], ['am unteren Rand der Ebene', 48, 73], ['am linken Rand', 32.5, 40], ['am rechten Rand', 63.5, 40], ['am Rand in einer Reihe', 223.5, 110]]) {
      for (const wobble of [[[5, 4]], [[-5, -4]], [[6, 0], [0, 6]]]) {
        await drag(px(beat), row + y, ...wobble);
        assert.deepEqual(await places(), before, `Klick ${what} (${wobble.join(' / ')}) hat etwas verändert`);
        assert.ok(await chosen(), `Klick ${what} wählt nichts aus`);
      }
    }
    for (const key of ['Shift', 'Alt']) {
      await page.keyboard.down(key);
      await drag(px(176), row + 110, [5, 4]);
      await page.keyboard.up(key);
      assert.deepEqual(await places(), before, `Klick mit ${key} hat etwas verändert`);
    }
    await drag(px(176), box.y + 12, [6, 0]);
    assert.deepEqual((await saved(page)).sections.map((s) => [s.from, s.to]), [[40, 48]], 'Klick auf einen Abschnitt verschiebt ihn');
    await page.keyboard.press('Escape');

    // Mit Absicht: ein einziger Takt geht weiterhin, auch wenn man erst zu weit zieht, und jede Richtung für sich.
    await drag(px(48), row + 40, [bar * 1.1, 5]);
    assert.deepEqual((await places())[0].slice(0, 2), ['e1', 36], 'einen Takt weiter ziehen geht nicht');
    await drag(px(52), row + 40, [-bar * 4, 0], [-bar, 0]);
    assert.deepEqual((await places())[0].slice(0, 2), ['e1', 32], 'zu weit gezogen und zurück geht nicht');
    await drag(px(113), row + 40, [5, 76]);
    assert.deepEqual((await places())[1].slice(0, 2), ['e2', 97], 'in die andere Ebene ziehen verschiebt auch im Takt');

    // Dasselbe im Baustein-Editor.
    await page.click('#library .card[data-id="box"] canvas');
    await page.waitForSelector('.kb-child');
    await page.$eval('.kb-lanes', (el) => el.scrollIntoView({ block: 'center' }));
    await scrolled(page);
    const parts = async () => (await saved(page)).bausteine.box.children.map((c) => [c.start, c.lane]);
    const lanes = await (await page.$('.kb-lanes')).boundingBox();
    const kids = [[0, 0], [8, 1]];
    await drag(lanes.x + lanes.width * 0.3, lanes.y + 55, [5, 5]);
    await drag(lanes.x + (12 / 32) * lanes.width, lanes.y + 93, [6, 0], [-6, 0]);
    assert.deepEqual(await parts(), kids, 'im Baustein-Editor verschiebt ein Klick');
    await drag(lanes.x + (12 / 32) * lanes.width, lanes.y + 93, [lanes.width / 32, 0]);
    assert.deepEqual(await parts(), [[0, 0], [9, 1]], 'im Baustein-Editor geht ein Beat weiter nicht');
  },

  'Bausteine am linken und rechten Rand duplizieren': async (page) => {
    await page.evaluate(() => {
      const { current } = JSON.parse(localStorage.getItem('webaudiotool.songs.v1'));
      const row = Array.from({ length: 16 }, (_, i) => (i % 4 ? 0 : 1));
      const song = JSON.stringify({
        tempo: 150, songBars: 16, nextId: 2, sections: [], tracks: [{ id: 'e1', name: 'Ebene 1' }],
        bausteine: { a: { name: 'Kicks', color: '#ff4d6d', steps: 16, instruments: ['kick'], pattern: { kick: row } } },
        clips: [{ track: 'e1', baustein: 'a', start: 32, volume: 0.5 }],
      });
      // Beim Verlassen speichert das Tool noch einmal, deshalb erst danach.
      window.addEventListener('pagehide', () => localStorage.setItem(`webaudiotool.song.${current}`, song));
    });
    await page.reload();
    await page.waitForSelector('#sound-list .card');
    const box = await (await page.$('#timeline')).boundingBox();
    const px = (beat) => box.x + (beat / 64) * box.width;
    const drag = async (from, to) => {
      await page.mouse.move(px(from), box.y + 118);
      await page.mouse.down();
      for (const beat of [].concat(to)) await page.mouse.move(px(beat), box.y + 118, { steps: 8 });
      await page.mouse.up();
    };
    const starts = async (want, what) => {
      const { clips } = await saved(page);
      assert.deepEqual(clips.map((c) => c.start).sort((a, b) => a - b), want, what);
      assert.ok(clips.every((c) => c.volume === 0.5), `${what}: die Lautstärke der Stelle geht verloren`);
    };

    await page.mouse.move(px(32.2), box.y + 118);
    assert.equal(await page.$eval('#timeline', (el) => el.style.cursor), 'ew-resize', 'der Mauszeiger zeigt den linken Rand nicht an');
    await drag(32.2, 20.5);
    await starts([20, 24, 28, 32], 'nach links ziehen');
    await drag(20.2, 28.2);
    await starts([28, 32], 'zurückziehen nimmt nicht wieder weg');
    await drag(28.2, 32.5);
    await starts([32], 'bis auf den letzten zurückziehen');
    await drag(35.8, 43.5);
    await starts([32, 36, 40], 'nach rechts ziehen');
    await drag(32.2, 24.5);
    await starts([24, 28, 32, 36, 40], 'eine Reihe nach links verlängern');
    await drag(24.2, -3);
    await starts([0, 4, 8, 12, 16, 20, 24, 28, 32, 36, 40], 'am Song-Anfang ist Schluss');
    await drag(0.2, 40.5);
    await starts([40], 'die ganze Reihe zurückziehen');
    await drag(42, 34);
    await starts([32], 'in der Mitte angefasst wird weiterhin verschoben');
    await page.keyboard.down('Alt');
    await drag(34, [43.5, 24.5]);
    await page.keyboard.up('Alt');
    await starts([24, 28, 32], 'mit Alt geht es in die Richtung der Maus');
  },

  'Bausteine in der Zeitleiste am Rand kürzen': async (page) => {
    await page.evaluate(() => {
      const { current } = JSON.parse(localStorage.getItem('webaudiotool.songs.v1'));
      const row = Array.from({ length: 64 }, (_, i) => (i % 4 ? 0 : 1));
      const song = JSON.stringify({
        tempo: 150, songBars: 16, nextId: 2, sections: [], tracks: [{ id: 'e1', name: 'Ebene 1' }],
        bausteine: { a: { name: 'Lang', color: '#ff4d6d', steps: 64, instruments: ['kick'], pattern: { kick: row } } },
        clips: [{ track: 'e1', baustein: 'a', start: 16, volume: 0.5 }],
      });
      // Beim Verlassen speichert das Tool noch einmal, deshalb erst danach.
      window.addEventListener('pagehide', () => { if (!window.kept) localStorage.setItem(`webaudiotool.song.${current}`, song); });
    });
    await page.reload();
    await page.waitForSelector('#sound-list .card');
    const box = await (await page.$('#timeline')).boundingBox();
    const px = (beat) => box.x + (beat / 64) * box.width;
    const drag = async (from, to) => {
      await page.mouse.move(px(from), box.y + 118);
      await page.mouse.down();
      for (const beat of [].concat(to)) await page.mouse.move(px(beat), box.y + 118, { steps: 8 });
      await page.mouse.up();
    };
    // Jeder Clip als [Anfang, from, to], fehlende Werte heißen: nicht gekürzt.
    const clips = async (want, what) => {
      const song = await saved(page);
      assert.deepEqual(song.clips.map((c) => [c.start, c.from ?? null, c.to ?? null]).sort((a, b) => a[0] - b[0]), want, what);
      assert.ok(song.clips.every((c) => c.volume === 0.5 && !('speed' in c)), `${what}: Lautstärke oder Tempo hat sich geändert`);
      assert.equal(song.bausteine.a.steps, 64, `${what}: das Original hat sich geändert`);
    };
    const length = (label) => press(page, label, '.place-cut');
    const on = () => page.$$eval('.place-cut button.on', (all) => all.map((b) => b.textContent).join());

    await drag(31.8, 23.9);
    await clips([[16, null, 32]], 'rechts auf die Hälfte');
    assert.equal(await on(), '½');
    await drag(23.8, 28.8);
    await clips([[16, null, 52]], 'wieder herausziehen');
    await drag(28.8, 34);
    await clips([[16, null, null]], 'bis zur vollen Länge wird nicht dupliziert');
    await drag(31.8, 5);
    await clips([[16, null, 4]], 'ein Beat bleibt immer übrig');
    await drag(16.9, 47.7);
    await clips([[16, null, null], [32, null, null]], 'über die volle Länge hinaus wird dupliziert');
    await drag(47.8, 40.1);
    await clips([[16, null, null], [32, null, 32]], 'in einer Reihe wird nur der letzte gekürzt');
    await drag(39.8, [50, 40]);
    await clips([[16, null, null], [32, null, 32]], 'hin und zurück in einem Zug ändert nichts');
    await drag(16.2, 24);
    await clips([[24, 32, null], [32, null, 32]], 'links die erste Hälfte weglassen');
    await drag(24.2, 20.1);
    await clips([[20, 16, null], [32, null, 32]], 'links kommt der Anfang zurück');
    await page.keyboard.press('d');
    await clips([[20, 16, null], [32, null, 32], [32, 16, null]], 'D wiederholt den gekürzten');
    await page.keyboard.press('Delete');
    await drag(39.8, 47.9);
    await page.keyboard.press('Escape');
    await page.mouse.click(px(26), box.y + 118);
    await length('½');
    await clips([[20, 16, 48], [32, null, null]], 'Knopf ½');
    await length('¼');
    await clips([[20, 16, 32], [32, null, null]], 'Knopf ¼');
    assert.equal(await on(), '¼');

    // Nach dem Neuladen ist alles noch da, und „Ganz“ holt den Rest an seine alte Stelle zurück.
    await page.evaluate(() => { window.kept = true; });
    await page.reload();
    await page.waitForSelector('#sound-list .card');
    await clips([[20, 16, 32], [32, null, null]], 'neu geladen');
    await page.mouse.click(px(22), box.y + 118);
    await length('Ganz');
    await clips([[16, null, null], [32, null, null]], 'Knopf Ganz');
    // Mit Strg rastet es auf Steps ein. Mitten in einer Reihe geht auch der linke Rand.
    await drag(32.2, 36.2);
    await clips([[16, null, null], [36, 16, null]], 'linker Rand mitten in der Reihe');
    await page.mouse.move(px(47.8), box.y + 118);
    await page.mouse.down();
    await page.keyboard.down('Control');
    await page.mouse.move(px(45.05), box.y + 118, { steps: 5 });
    await page.mouse.up();
    await page.keyboard.up('Control');
    const last = (await saved(page)).clips.find((c) => c.start === 36);
    assert.equal(last.to, 53, 'mit Strg auf Steps');
  },

  'Gekürzte Bausteine klingen bis zum Schnitt wie vorher und hören dort auf': async (page) => {
    const r = await page.evaluate(async () => {
      const { Player } = await import('./js/player.js');
      const { Sound } = await import('./js/sounds.js');
      const { normalize, resolveAll } = await import('./js/data.js');
      const { INSTRUMENTS } = await import('./js/instruments.js');
      const RATE = 44100, SEC = 0.1; // ein Step
      const free = Object.fromEntries(INSTRUMENTS.map((i) => [i.id, []]));
      const kick = Array.from({ length: 32 }, (_, i) => (i % 8 ? 0 : 1));
      const drums = normalize({ name: 'a', color: '#fff', steps: 32, instruments: ['kick'], pattern: { kick } });
      const tone = normalize({ name: 'b', color: '#fff', steps: 32, instruments: ['hoover'], notes: [{ s: 0, p: 0, len: 32, sound: 'hoover' }],
        fxCurves: { volume: [[0, 0], [32, 1]], filter: [[0, -1], [32, 0]] } });
      const run = (sound, clip) => {
        const song = { tracks: [], bausteine: { a: drums, b: tone }, clips: [clip], free, tempo: 150 };
        resolveAll(song);
        const p = new Player(sound, song);
        p.mode = 'song';
        for (let s = 0; s < 48; s++) p._schedule(s, s * SEC);
      };
      // Welche Schläge kommen wann?
      const hits = (clip) => {
        const out = [];
        run({ play: (id, t, v, tune, fx, until, skip) => { if (!skip) out.push(Math.round(t * 1000) / 1000); }, playNote() {} }, { baustein: 'a', start: 0, ...clip });
        return out;
      };
      const render = async (clip, buffer) => {
        const s = new Sound();
        s._setup(new OfflineAudioContext(1, RATE * 5, RATE));
        if (buffer) { s.sampleBuffers.kick = s.ctx.createBuffer(1, RATE * 3.2, RATE); s.sampleBuffers.kick.getChannelData(0).forEach((_, i, d) => { d[i] = Math.sin(i / 20) * (i / d.length) * 0.3; }); }
        // Töne ohne Anfang müssen vor dem Ausrechnen bereitliegen, wie beim Export.
        const ready = [];
        run({ play() {}, playNote: (id, p, dur, t, v, tune, fx, until, fit, skip) => ready.push(s.prepareNote(id, p, dur, tune, fit, skip)) }, { start: 0, ...clip });
        await Promise.all(ready);
        run(s, { start: 0, ...clip });
        const d = (await s.ctx.startRendering()).getChannelData(0);
        return Array.from({ length: 48 }, (_, k) => Math.sqrt(d.slice(k * SEC * RATE, (k + 1) * SEC * RATE).reduce((m, x) => m + x * x, 0) / (SEC * RATE)));
      };
      const out = {
        whole: hits({}), right: hits({ to: 16 }), left: hits({ from: 16 }), middle: hits({ from: 8, to: 24, speed: 2 }), odd: hits({ from: 8, to: 24, speed: 1 / 3 }),
        tone: await render({ baustein: 'b' }), toneRight: await render({ baustein: 'b', to: 16 }), toneLeft: await render({ baustein: 'b', from: 16 }),
      };
      // Eine lange Aufnahme ist ein einziger Schlag am Anfang.
      drums.pattern.kick.fill(0, 1);
      out.take = await render({ baustein: 'a' }, true);
      out.takeRight = await render({ baustein: 'a', to: 16 }, true);
      out.takeLeft = await render({ baustein: 'a', from: 16 }, true);
      return out;
    });
    assert.deepEqual(r.whole, [0, 0.8, 1.6, 2.4]);
    assert.deepEqual(r.right, [0, 0.8]);
    assert.deepEqual(r.left, [0, 0.8]);
    assert.deepEqual(r.middle, [0, 0.4]);
    assert.deepEqual(r.odd, [0, 2.4]);
    const near = (a, b) => Math.abs(a - b) < 0.15 * Math.max(a, b) + 0.002;
    for (const kind of ['tone', 'take']) {
      const whole = r[kind], right = r[kind + 'Right'], left = r[kind + 'Left'];
      assert.ok(whole[14] > 0.005 && whole[24] > 0.01, `${kind}: ungekürzt ist nichts zu hören`);
      for (let k = 0; k < 16; k++) assert.ok(near(whole[k], right[k]), `${kind}: klingt vor dem Schnitt anders (Step ${k}: ${whole[k]} und ${right[k]})`);
      assert.ok(Math.max(...right.slice(17)) < 0.002, `${kind}: klingt nach dem Schnitt weiter`);
      assert.ok(Math.max(...left.slice(2, 14)) > 0.01, `${kind}: ohne Anfang ist nichts zu hören`);
    }
    // Ohne Anfang läuft die Kurve dort weiter, wo sie an dieser Stelle steht.
    for (let k = 3; k < 14; k++) assert.ok(r.takeLeft[k] / r.take[k + 16] > 0.8 && r.takeLeft[k] / r.take[k + 16] < 1.25, 'die Aufnahme setzt an der falschen Stelle ein');
    for (let k = 3; k < 14; k++) assert.ok(near(r.toneLeft[k], r.tone[k + 16]), `der Ton klingt am Schnitt nicht weiter (Step ${k}: ${r.toneLeft[k]} und ${r.tone[k + 16]})`);
    assert.ok(r.toneLeft[3] > r.tone[3] * 2, 'die Kurve fängt wieder von vorn an');
  },

  'Bausteine in einem Baustein am Rand duplizieren': async (page) => {
    await page.evaluate(() => {
      const { current } = JSON.parse(localStorage.getItem('webaudiotool.songs.v1'));
      const row = Array.from({ length: 16 }, (_, i) => (i % 4 ? 0 : 1));
      const part = (name, steps) => ({ name, color: '#ff4d6d', steps, instruments: ['kick'], pattern: { kick: row } });
      const song = JSON.stringify({
        tempo: 150, songBars: 16, nextId: 3, sections: [], tracks: [{ id: 'e1', name: 'Ebene 1' }],
        bausteine: { a: part('Kicks', 16), lang: part('Lang', 32),
          box: { name: 'Box', color: '#4da3ff', steps: 128, children: [{ baustein: 'a', start: 12, lane: 0, volume: 0.5 }, { baustein: 'lang', start: 0, lane: 1, speed: 2 / 3 }] } },
        clips: [],
      });
      // Beim Verlassen speichert das Tool noch einmal, deshalb erst danach.
      window.addEventListener('pagehide', () => localStorage.setItem(`webaudiotool.song.${current}`, song));
    });
    await page.reload();
    await page.waitForSelector('#sound-list .card');
    await page.click('#library .card[data-id="box"] canvas');
    await page.waitForSelector('.kb-child');
    await page.$eval('.kb-lanes', (el) => el.scrollIntoView({ block: 'center' }));
    await scrolled(page);
    const drag = async (from, to, lane = 0) => {
      const box = await (await page.$('.kb-lanes')).boundingBox();
      const px = (beat) => box.x + (beat / 32) * box.width, y = box.y + 35 + lane * 58;
      await page.mouse.move(px(from), y);
      await page.mouse.down();
      await page.mouse.move(px(to), y, { steps: 8 });
      await page.mouse.up();
    };
    const starts = async (want, what, id = 'a') => {
      const all = (await saved(page)).bausteine.box.children.filter((c) => c.baustein === id);
      assert.deepEqual(all.map((c) => c.start).sort((a, b) => a - b), want, what);
      if (id === 'a') assert.ok(all.every((c) => c.volume === 0.5 && c.lane === 0), `${what}: Lautstärke oder Reihe geht verloren`);
      assert.equal(await page.$$eval('.kb-child', (els) => els.length), (await saved(page)).bausteine.box.children.length, `${what}: angezeigt wird etwas anderes`);
    };

    await drag(15.9, 31.9);
    await starts([12, 16, 20, 24, 28], 'nach rechts bis zum Ende');
    await drag(12.1, 0.1);
    await starts([0, 4, 8, 12, 16, 20, 24, 28], 'nach links bis zum Anfang');
    await drag(31.8, 7.8); // nicht näher ans Ende, dort liegt schon der Rahmen neben dem Griff
    await starts([0, 4], 'zurückziehen nimmt nicht wieder weg');
    await drag(4.2, 8.2);
    await starts([0, 8], 'innen in der Reihe angefasst wird weiterhin verschoben');
    await drag(8.1, 4.1);
    await starts([0, 4, 8], 'nach links ziehen');
    // 3 Takte in 8 Takten: der letzte ragt über das Ende hinaus.
    await drag(11.9, 31.9, 1);
    await starts([0, 12, 24], 'auf die volle Breite', 'lang');
    await drag(31.8, 31.4, 1);
    await starts([0, 12, 24], 'kurz am abgeschnittenen Rand gezogen', 'lang');
    await hears(page, 'der gefüllte Baustein', () => press(page, 'Anhören', '#editor'));
  },

  'Bausteine in einem Baustein einsetzen: Auswahl, Klick, Tasten': async (page) => {
    await press(page, 'Neuer Baustein', '#library');
    await page.select('.ed-len select', '128');
    const lanes = async () => (await page.$('.kb-lanes')).boundingBox();
    const at = async (beat, lane = 0) => { const b = await lanes(); return [b.x + ((beat + 0.5) / 32) * b.width, b.y + 35 + lane * 58]; };
    const click = async (beat, lane) => page.mouse.click(...await at(beat, lane));
    const keys = async (key, mod = 'Control') => { await page.keyboard.down(mod); await page.keyboard.press(key); await page.keyboard.up(mod); };
    const parts = async () => ((await savedBaustein(page)).children ?? []).map((c) => [c.lane, c.start]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const songClips = (await saved(page)).clips.length;

    // groove ist ein vorhandener Baustein aus dem Startsong. Der erste kommt als Karte herein, irgendwo auf den leeren Baustein.
    await page.$eval('#library [data-id="groove"]', (el) => el.scrollIntoView({ block: 'center' }));
    await scrolled(page);
    const middle = async (sel) => { const b = await (await page.$(sel)).boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
    await page.mouse.move(...await middle('#library [data-id="groove"] canvas'));
    await page.mouse.down();
    await page.$eval('.ed-empty', (el) => el.scrollIntoView({ block: 'center' }));
    await scrolled(page);
    await page.mouse.move(...await middle('.ed-empty'), { steps: 5 });
    await page.mouse.up();
    assert.deepEqual(await parts(), [[0, 0]], 'als Karte hereingezogen');
    await page.click('.kb-child');
    await page.keyboard.press('Delete');
    assert.deepEqual(await parts(), [], 'der Baustein ist nicht wieder leer');
    await page.select('.ed-part-add', 'groove');
    await page.$eval('.kb-lanes', (el) => el.scrollIntoView({ block: 'center' }));
    await scrolled(page);
    assert.deepEqual(await parts(), [[0, 0]], 'aus der Liste gewählt');
    const len = await page.evaluate(() => { const s = document.querySelector('.kb-child').getBoundingClientRect().width / document.querySelector('.kb-lanes').getBoundingClientRect().width; return Math.round(s * 32); });
    assert.ok(len <= 8, `groove ist ${len} Beats lang, der Test braucht mehr Platz`);

    await page.mouse.move(...await at(17));
    assert.ok(await page.$eval('.kb-ghost', (el) => !el.hidden), 'der Umriss zeigt nicht, wohin der Klick setzt');
    await click(17);
    assert.deepEqual(await parts(), [[0, 0], [0, 16]], 'Klick auf eine freie Stelle');
    await page.mouse.click(...await at(2, 1), { count: 2 });
    assert.deepEqual(await parts(), [[0, 0], [0, 16], [1, 0]], 'Doppelklick setzt nur einen');
    assert.equal(await page.$$eval('.kb-child', (all) => all.length), 3, 'Doppelklick öffnet den neuen Baustein');
    await page.keyboard.press('Delete');
    assert.deepEqual(await parts(), [[0, 0], [0, 16]], 'Entf');

    // Kopieren und zweimal einfügen, ohne die Maus zu bewegen: landet dahinter statt übereinander.
    await wait(700);
    await click(1);
    await keys('c');
    await keys('v');
    assert.deepEqual(await parts(), [[0, 0], [0, len], [0, 16]], 'einfügen');
    await page.mouse.move(...await at(25, 1));
    await keys('v');
    assert.deepEqual(await parts(), [[0, 0], [0, len], [0, 16], [1, 24]], 'einfügen, wo die Maus steht');
    await keys('x');
    assert.deepEqual(await parts(), [[0, 0], [0, len], [0, 16]], 'ausschneiden');
    await click(17);
    await page.keyboard.press('d');
    assert.deepEqual(await parts(), [[0, 0], [0, len], [0, 16], [0, 16 + len]], 'mit D wiederholen');
    assert.equal((await saved(page)).clips.length, songClips, 'in der Zeitleiste hat sich etwas verändert');

    // Esc hebt erst die Auswahl auf und schließt erst dann den Editor.
    await page.keyboard.press('Escape');
    assert.equal(await page.$$eval('.kb-child.sel', (all) => all.length), 0);
    assert.ok(await page.$eval('#editor', (el) => !el.hidden), 'Esc schließt den Editor zu früh');

    // Von hier in die Zeitleiste, und dort ausgewählt ist hier nichts mehr ausgewählt.
    await click(1);
    await keys('c');
    await page.evaluate(() => window.scrollTo(0, 0));
    await scrolled(page);
    const tl = await (await page.$('#timeline')).boundingBox();
    await page.mouse.move(tl.x + tl.width / 2, tl.y + 118);
    await keys('v');
    assert.equal((await saved(page)).clips.length, songClips + 1, 'einfügen in die Zeitleiste');
    assert.equal(await page.$$eval('.kb-child.sel', (all) => all.length), 0, 'an zwei Stellen gleichzeitig ausgewählt');
  },

  'Leiste für die Auswahl hängt an der Hauptansicht': async (page) => {
    await page.setViewport({ width: 1337, height: 640 }); // wie bei Gabor mit 190 % Zoom, die Leiste ist zweizeilig
    const box = (sel) => page.$eval(sel, (el) => { const r = el.getBoundingClientRect(); return { top: r.top, bottom: r.bottom }; });
    const scrollTo = async (y) => { await page.evaluate((to) => window.scrollTo(0, to), y); await scrolled(page); };
    const selectAll = async () => {
      await scrollTo(0);
      const tl = await (await page.$('#timeline')).boundingBox();
      await page.mouse.move(tl.x + tl.width / 2, tl.y + 118);
      await page.keyboard.down('Control');
      await page.keyboard.press('a');
      await page.keyboard.up('Control');
      await page.waitForSelector('#selbar', { visible: true });
    };
    const count = () => text(page, '#sel-info');

    await page.click('#library .card');
    await page.waitForSelector('#editor', { visible: true });
    await scrolled(page);
    await selectAll();
    const chosen = await count();

    // Nirgends auf der Seite liegt sie über Bibliothek, Sounds oder Editor.
    const end = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
    for (let y = 0; y <= end; y += 120) {
      await scrollTo(y);
      const bar = await box('#selbar'), lib = await box('.library');
      assert.ok(bar.bottom <= lib.top + 0.5, `bei ${y} px verdeckt die Leiste, was unter der Hauptansicht liegt`);
    }
    await scrollTo(end + 500);
    assert.ok((await box('#selbar')).bottom < 0, 'die Leiste ist ganz unten noch im Bild');
    const last = await box('#editor');
    assert.ok(last.bottom <= 640, 'das Ende vom Editor lässt sich nicht ins Bild scrollen');
    assert.equal(await count(), chosen, 'die Auswahl ist beim Scrollen verloren gegangen');

    // Eine Hauptansicht mit vielen Ebenen: die Leiste bleibt an jeder Stelle davon im Bild.
    for (let i = 0; i < 12; i++) await page.$eval('.track-add', (b) => b.click());
    await selectAll();
    const over = await box('.overview');
    assert.ok(over.bottom > 900, 'die Hauptansicht ist für diesen Test zu klein');
    for (let y = 0; y < over.bottom - 200; y += 100) {
      await scrollTo(y);
      const bar = await box('#selbar');
      assert.ok(bar.top >= 0 && bar.bottom <= 640, `bei ${y} px ist die Leiste nicht im Bild`);
    }
  },

  'Auswahl aufheben verschiebt nichts unter der Maus': async (page) => {
    await page.setViewport({ width: 1337, height: 900 });
    const top = (sel) => page.$eval(sel, (el) => el.getBoundingClientRect().top + window.scrollY);
    const tl = await (await page.$('#timeline')).boundingBox();
    const free = await top('.library');
    await page.mouse.move(tl.x + tl.width / 2, tl.y + 118);
    await page.keyboard.down('Control');
    await page.keyboard.press('a');
    await page.keyboard.up('Control');
    await page.waitForSelector('#selbar', { visible: true });
    const pushed = await top('.library');
    assert.ok(pushed > free, 'die Leiste hat keinen eigenen Platz');
    const head = await (await page.$('.library h2')).boundingBox();
    await page.mouse.click(head.x + 5, head.y + 5);
    await page.keyboard.press('Escape');
    assert.equal(await page.$eval('#selbar', (el) => getComputedStyle(el).visibility), 'hidden', 'die Leiste ist noch zu sehen');
    assert.equal(await top('.library'), pushed, 'die Seite ist verrutscht');
    // Der nächste Klick in die Hauptansicht räumt den leeren Platz weg.
    await page.mouse.click(tl.x + tl.width / 2, tl.y + 38);
    assert.equal(await top('.library'), free, 'der leere Platz bleibt');
  },

  'Eine Ebene allein abspielen': async (page) => {
    // Ebene 1 (stumm): Kicks nur in Takt 3 und 4. Ebene 2: ein sehr langer Ton. Ebene 3: leer.
    await page.evaluate(() => {
      const { current } = JSON.parse(localStorage.getItem('webaudiotool.songs.v1'));
      const song = JSON.stringify({
        tempo: 150, songBars: 16, nextId: 3, sections: [],
        tracks: [{ id: 'e1', name: 'Ebene 1', muted: true }, { id: 'e2', name: 'Ebene 2' }, { id: 'e3', name: 'Ebene 3' }],
        bausteine: {
          a: { name: 'Kicks', color: '#ff4d6d', steps: 16, instruments: ['kick'], pattern: { kick: Array.from({ length: 16 }, (_, i) => (i % 4 ? 0 : 1)) } },
          b: { name: 'Lang', color: '#4dabf7', steps: 256, instruments: ['bass'], notes: [{ sound: 'bass', s: 0, p: 0, len: 256 }] },
        },
        clips: [{ track: 'e1', baustein: 'a', start: 8 }, { track: 'e1', baustein: 'a', start: 12 }, { track: 'e2', baustein: 'b', start: 0 }],
      });
      // Beim Verlassen speichert das Tool noch einmal, deshalb erst danach.
      window.addEventListener('pagehide', () => localStorage.setItem(`webaudiotool.song.${current}`, song), { once: true });
    });
    await page.reload();
    await page.waitForSelector('#sound-list .card');
    const play = (id) => page.click(`.track-head[data-id="${id}"] .track-play`);
    const signs = () => page.$$eval('.track-play', (all) => all.map((el) => el.textContent).join(''));
    const bar = async () => Number((await text(page, '#position')).match(/Takt (\d+)/)[1]);
    const ended = () => page.waitForFunction(() => document.querySelector('.track-play').textContent === '►', { timeout: 8000 });
    assert.ok(await page.$eval('.track-head[data-id="e3"] .track-play', (el) => el.disabled), 'eine leere Ebene lässt sich abspielen');

    // Fängt sofort mit dem ersten Baustein an und hört nach dem letzten auf, obwohl der Song weitergeht.
    const t0 = Date.now();
    await hears(page, 'Ebene 1 allein, obwohl sie stumm ist', () => play('e1'));
    assert.equal(await signs(), '■►►');
    assert.equal(await bar(), 3, 'die Pause davor wird nicht übersprungen');
    await ended();
    const took = Date.now() - t0;
    assert.ok(took > 2800 && took < 6500, `spielt nicht genau einmal durch: ${took} ms`);
    await quiet(page, 'nach dem letzten Baustein');
    assert.ok(await page.$eval('.track-mute', (el) => el.classList.contains('on')), 'das Muten ist weg');

    // Mitten im langen Ton: zu einer anderen Ebene wechseln und mit der Leertaste stoppen.
    await hears(page, 'Ebene 2 allein', () => play('e2'));
    await play('e1');
    assert.equal(await signs(), '■►►', 'Wechseln geht nicht');
    await page.keyboard.press('Space');
    assert.equal(await signs(), '►►►', 'die Leertaste stoppt nicht');
    await quiet(page, 'nach der Leertaste');
    await hears(page, 'Ebene 2 noch einmal', () => play('e2'));
    await play('e2');
    await quiet(page, 'nach dem Stopp mitten im Ton');

    // Startpunkt in Takt 4: ab dort. Startpunkt hinter dem letzten Baustein: von vorn.
    const box = await (await page.$('#timeline')).boundingBox();
    for (const [at, want] of [[12.5, 4], [40.5, 3]]) {
      await page.mouse.click(box.x + (at / 64) * box.width, box.y + 38);
      await play('e1');
      await wait(400);
      assert.equal(await bar(), want, `Startpunkt bei Beat ${at}`);
      await play('e1');
    }

    // Der ganze Song danach wie immer: Ebene 1 bleibt stumm, Ebene 2 läuft.
    await page.click('#rewind');
    await hears(page, 'der ganze Song danach', () => page.click('#play'));
    assert.equal(await signs(), '►►►');
    await page.click('#play');
  },

  'Ebenen in der Hauptansicht muten': async (page) => {
    // Kick auf Ebene 1, auf Ebene 2 ein einziger, sehr langer Ton.
    await page.evaluate(() => {
      const { current } = JSON.parse(localStorage.getItem('webaudiotool.songs.v1'));
      const song = JSON.stringify({
        tempo: 150, songBars: 16, nextId: 3, sections: [],
        tracks: [{ id: 'e1', name: 'Ebene 1' }, { id: 'e2', name: 'Ebene 2' }],
        bausteine: {
          a: { name: 'Kicks', color: '#ff4d6d', steps: 16, instruments: ['kick'], pattern: { kick: Array.from({ length: 16 }, (_, i) => (i % 4 ? 0 : 1)) } },
          b: { name: 'Lang', color: '#4dabf7', steps: 256, instruments: ['bass'], notes: [{ sound: 'bass', s: 0, p: 0, len: 256 }] },
        },
        clips: [...Array.from({ length: 16 }, (_, i) => ({ track: 'e1', baustein: 'a', start: i * 4 })), { track: 'e2', baustein: 'b', start: 0 }],
      });
      // Beim Verlassen speichert das Tool noch einmal, deshalb erst danach.
      window.addEventListener('pagehide', () => localStorage.setItem(`webaudiotool.song.${current}`, song), { once: true });
    });
    await page.reload();
    await page.waitForSelector('#sound-list .card');
    const mute = (id) => page.click(`.track-head[data-id="${id}"] .track-mute`);
    const pressed = () => page.$$eval('.track-mute', (all) => all.map((el) => el.getAttribute('aria-pressed') === 'true'));
    const loud = async () => {
      await page.evaluate(() => { window.heard = 0; });
      await wait(900);
      return page.evaluate(() => window.heard);
    };
    // Hellster Punkt im ersten Baustein einer Ebene.
    const bright = (row) => page.$eval('#timeline', (c, r) => {
      const k = c.width / c.getBoundingClientRect().width;
      const d = c.getContext('2d').getImageData(10 * k, (82 + r * 76 + 8) * k, 20 * k, 12 * k).data;
      return Math.max(...d.filter((_, i) => i % 4 !== 3));
    }, row);
    const before = await bright(0);

    await hears(page, 'Song mit beiden Ebenen', () => page.click('#play'));
    await mute('e1');
    await wait(500);
    assert.ok(await loud() > LOUD, 'die andere Ebene ist auch weg');
    await mute('e2');
    await quiet(page, 'beide Ebenen stumm, mitten im langen Ton');
    assert.deepEqual(await pressed(), [true, true]);
    assert.ok(await bright(0) < before * 0.6, 'die stumme Ebene sieht aus wie vorher');
    await mute('e1');
    await wait(300);
    assert.ok(await loud() > LOUD, 'Ebene 1 kommt nicht wieder');
    assert.ok(await bright(0) > before * 0.9, 'Ebene 1 bleibt blass');
    await page.click('#play');

    // Bleibt nach dem Neuladen, und Undo nimmt es zurück.
    assert.deepEqual((await saved(page)).tracks.map((t) => !!t.muted), [false, true]);
    await page.reload();
    await page.waitForSelector('#sound-list .card');
    assert.deepEqual(await pressed(), [false, true], 'nach dem Neuladen vergessen');
    await mute('e1');
    await quiet(page, 'vor dem Abspielen');
    await page.click('#play');
    assert.ok(await loud() < 0.001, 'stumme Ebenen sind nach dem Neuladen zu hören');
    await page.click('#play');
    await ctrl(page, 'z');
    assert.deepEqual(await pressed(), [false, true], 'Undo nimmt das Muten nicht zurück');
  },

  'Tempo einer Stelle: Knöpfe und eigenes Tempo': async (page) => {
    // Vier gleiche Bausteine hintereinander und einer allein weiter hinten.
    await page.evaluate(() => {
      const { current } = JSON.parse(localStorage.getItem('webaudiotool.songs.v1'));
      const row = Array.from({ length: 16 }, (_, i) => (i % 4 ? 0 : 1));
      window.testSong = [`webaudiotool.song.${current}`, JSON.stringify({
        tempo: 150, songBars: 64, nextId: 2, sections: [], tracks: [{ id: 'e1', name: 'Ebene 1' }],
        bausteine: { a: { name: 'Kicks', color: '#ff4d6d', steps: 16, instruments: ['kick'], pattern: { kick: row } } },
        clips: [0, 4, 8, 12, 200].map((start) => ({ track: 'e1', baustein: 'a', start })),
      })];
      // Beim Verlassen speichert das Tool noch einmal, deshalb erst danach.
      window.addEventListener('pagehide', () => localStorage.setItem(...window.testSong));
    });
    await page.reload();
    await page.waitForSelector('#sound-list .card');
    const own = '#selbar .place-speed-own';
    const box = await (await page.$('#timeline')).boundingBox();
    const click = (beat) => page.mouse.click(box.x + (beat / 256) * box.width, box.y + 118);
    const clips = async () => (await saved(page)).clips.map((c) => [c.speed ?? 1, c.start]);
    const type = async (value, key = 'Enter') => {
      await page.click(own);
      await page.keyboard.type(value);
      if (key) await page.keyboard.press(key);
    };
    const near = async (speed, starts, what) => {
      const now = (await clips()).slice(0, 4);
      now.forEach(([v, start], i) => assert.ok(Math.abs(v - speed) < 1e-9 && Math.abs(start - starts[i]) < 1e-6, `${what}: ${JSON.stringify(now)}`));
    };
    const on = () => page.$$eval('#selbar .place-speed .on', (all) => all.map((el) => el.value || el.textContent));

    // Alle vier auswählen (die Reihe bleibt lückenlos).
    await click(2);
    await page.keyboard.down('Shift');
    for (const beat of [6, 10, 14]) await click(beat);
    await page.keyboard.up('Shift');
    assert.match(await text(page, '#sel-info'), /× 4/);
    assert.deepEqual(await page.$$eval('#selbar .place-speed button', (all) => all.map((b) => b.textContent)),
      ['1/16×', '1/8×', '1/4×', '1/2×', '1×', '2×', '4×', '8×']);

    await press(page, '1/8×', '#selbar');
    await near(1 / 8, [0, 32, 64, 96], '1/8');
    assert.deepEqual(await on(), ['1/8×']);
    await type('0,33');
    await near(1 / 3, [0, 12, 24, 36], '0,33'); // genau ein Drittel, also genau drei Takte
    assert.deepEqual(await on(), ['1/3']);
    await type('3.0');
    await near(3, [0, 4 / 3, 8 / 3, 4], '3.0');
    assert.deepEqual(await on(), ['3']);
    await type('0,7');
    await near(0.7, [0, 4 / 0.7, 8 / 0.7, 12 / 0.7], '0,7');
    await type('quatsch', null);
    assert.ok(await page.$eval(own, (el) => el.classList.contains('bad')), 'Unsinn wird nicht rot');
    await page.keyboard.press('Enter');
    await near(0.7, [0, 4 / 0.7, 8 / 0.7, 12 / 0.7], 'nach Unsinn');
    assert.deepEqual(await on(), ['0,7']);
    await type('5', 'Escape');
    await near(0.7, [0, 4 / 0.7, 8 / 0.7, 12 / 0.7], 'nach Escape');
    await type('99');
    await near(16, [0, 0.25, 0.5, 0.75], 'zu groß');
    await press(page, '1×', '#selbar .place-speed');
    await near(1, [0, 4, 8, 12], 'zurück');

    // Tippen und dann direkt einen anderen Baustein anklicken: gilt für den, für den es getippt wurde.
    await click(202);
    await type('1,5', null);
    await click(2);
    const after = await clips();
    assert.deepEqual(after.map(([v]) => v), [1, 1, 1, 1, 1.5]);
    assert.deepEqual(await on(), ['1×']);

    // Bleibt nach dem Neuladen, auch krumme Werte.
    await page.reload();
    await page.waitForSelector('#sound-list .card');
    await click(201);
    assert.deepEqual(await on(), ['1,5']);
  },

  'Bei jedem Tempo kommt jeder Schlag genau einmal und pünktlich': async (page) => {
    const wrong = await page.evaluate(async () => {
      const { Player } = await import('./js/player.js');
      const { normalize, resolveAll } = await import('./js/data.js');
      const { INSTRUMENTS } = await import('./js/instruments.js');
      const bad = [];
      // inside: die Stellen stecken in einem Baustein statt direkt im Song.
      for (const inside of [false, true]) {
        for (const speed of [1 / 16, 1 / 8, 0.3, 1 / 3, 0.7, 1, 1.5, 3, 7, 16]) {
          const len = 4 / speed, places = [0, 1, 2, 3].map((i) => ({ track: 'e1', baustein: 'a', lane: 0, start: i * len, speed }));
          const a = normalize({ steps: 16, pattern: { kick: Array(16).fill(1) }, notes: [0, 5, 10, 15].map((s) => ({ s, p: 0, len: 1, sound: 'acid' })) });
          const box = normalize({ steps: 256, children: places });
          const song = { tempo: 150, songBars: 64, tracks: [{ id: 'e1' }], BEATS_PER_BAR: 4, bausteine: { a, box }, clips: inside ? [{ track: 'e1', baustein: 'box', start: 0 }] : places,
            free: Object.fromEntries(INSTRUMENTS.map((i) => [i.id, []])) };
          resolveAll(song);
          const got = [], tones = [];
          const player = new Player({ play: (id, t) => got.push(t), playNote: (id, p, dur, t) => tones.push(t) }, song);
          player.mode = 'song';
          const sec = player.secPerStep;
          for (let step = 0; step < 1024; step++) player._schedule(step, step * sec);
          const end = inside ? 256 : 1024;
          const times = (list) => places.flatMap((c) => list.map((s) => c.start * 4 + s / speed)).filter((s) => s < end - 1e-6);
          for (const [what, all, want] of [['Schläge', got, times([...Array(16).keys()])], ['Töne', tones, times([0, 5, 10, 15])]]) {
            all.sort((x, y) => x - y);
            if (all.length !== want.length || want.some((s, i) => Math.abs(all[i] / sec - s) > 0.001)) bad.push(`${what} ×${speed}${inside ? ' im Baustein' : ''}: ${all.length} statt ${want.length}`);
          }
        }
      }
      return bad;
    });
    assert.deepEqual(wrong, []);
  },

  'Auswahl in der Leiste anhören, mit Tempo, Länge und Volume': async (page) => {
    await page.evaluate(() => {
      const { current } = JSON.parse(localStorage.getItem('webaudiotool.songs.v1'));
      const row = Array.from({ length: 16 }, (_, i) => (i % 4 ? 0 : 1));
      const song = JSON.stringify({
        tempo: 150, songBars: 16, nextId: 3, sections: [], tracks: [{ id: 'e1', name: 'Ebene 1' }],
        bausteine: { a: { name: 'Kicks', color: '#ff4d6d', steps: 16, instruments: ['kick'], pattern: { kick: row } },
          leer: { name: 'Leer', color: '#4da3ff', steps: 16, instruments: [], pattern: {} } },
        clips: [{ track: 'e1', baustein: 'a', start: 32 }, { track: 'e1', baustein: 'a', start: 40 }, { track: 'e1', baustein: 'leer', start: 48 }],
      });
      // Beim Verlassen speichert das Tool noch einmal, deshalb erst danach.
      window.addEventListener('pagehide', () => localStorage.setItem(`webaudiotool.song.${current}`, song));
    });
    await page.reload();
    await page.waitForSelector('#sound-list .card');
    const box = await (await page.$('#timeline')).boundingBox();
    const click = (beat) => page.mouse.click(box.x + (beat / 64) * box.width, box.y + 118);
    const label = () => text(page, '#sel-play');
    const kicks = async () => { // Schläge pro Sekunde, gezählt an dem, was der Player losschickt
      const n = await page.evaluate(() => window.kicks);
      await wait(2000);
      return (await page.evaluate(() => window.kicks) - n) / 2;
    };
    await page.evaluate(async () => {
      const { Sound } = await import('./js/sounds.js');
      const { play } = Sound.prototype;
      window.kicks = 0;
      Sound.prototype.play = function (id, time, gain, ...rest) { if (!(this.ctx instanceof OfflineAudioContext)) { window.kicks++; window.gain = gain; } return play.call(this, id, time, gain, ...rest); }; // ohne die Bilder der Sounds, die nebenbei ausgerechnet werden
    });
    const around = (got, want, what) => assert.ok(Math.abs(got - want) <= want * 0.3, `${what}: ${got} statt ${want} Schläge pro Sekunde`);

    await click(34);
    assert.equal(await label(), '► Anhören');
    await hears(page, 'Auswahl anhören', () => page.click('#sel-play'));
    assert.equal(await label(), '■ Stopp');
    assert.match(await text(page, '#play'), /Abspielen/, 'der Song läuft');
    around(await kicks(), 2.5, 'normal'); // läuft in Schleife, ein Durchgang dauert 1,6 s
    await page.click('#selbar [data-speed="2"]'); // „2×“ steckt auch in „1/2×“
    await wait(300);
    assert.equal(await label(), '■ Stopp', 'eine Änderung stoppt das Anhören');
    around(await kicks(), 5, 'doppeltes Tempo');
    await press(page, '¼', '#selbar .place-cut');
    await wait(300);
    around(await kicks(), 5, 'ein Viertel davon');
    await ctrl(page, 'z');
    await ctrl(page, 'z');
    await wait(300);
    assert.equal(await label(), '■ Stopp', 'Rückgängig stoppt das Anhören');
    around(await kicks(), 2.5, 'nach dem Rückgängigmachen');
    await page.$eval('#selbar input[type=range]', (el) => { el.value = '50'; el.dispatchEvent(new Event('input')); });
    await wait(900);
    assert.equal(await page.evaluate(() => window.gain), 0.5, 'Volume von dieser Stelle');

    // Ein anderer Baustein löst ab, Leertaste und Aufheben stoppen.
    await click(42);
    await wait(900);
    assert.equal(await page.evaluate(() => window.gain), 1, 'der neu angeklickte ist nicht zu hören');
    await page.keyboard.press('Space');
    assert.equal(await label(), '► Anhören');
    await quiet(page, 'nach der Leertaste');
    await page.click('#sel-play');
    await page.keyboard.press('Escape');
    await quiet(page, 'nach dem Aufheben der Auswahl');
    await click(50);
    assert.ok(await page.$eval('#sel-play', (b) => b.disabled), 'ein leerer Baustein lässt sich abspielen');

    // Bei jedem Tempo sitzt jeder Schlag, auch wenn die Schleife mitten in einem Step von vorn anfängt.
    const wrong = await page.evaluate(async () => {
      const { Player } = await import('./js/player.js');
      const { normalize, resolveAll } = await import('./js/data.js');
      const bad = [];
      for (const speed of [1 / 16, 1 / 3, 0.7, 1, 1.5, 3, 7, 16]) {
        for (const [from, to] of [[0, 4], [1, 4]]) {
          const song = { tempo: 150, tracks: [], bausteine: { a: normalize({ steps: 4, pattern: { kick: [1, 1, 1, 1] } }) }, clips: [] };
          resolveAll(song);
          const got = [];
          const player = new Player({ play: (id, t, v, tune, fx, until, skip) => { if (!skip) got.push(t); }, silence() {} }, song);
          player.mode = 'clips';
          player.clipLoop = player._clipLoop([{ baustein: 'a', start: 5, speed, from, to }]);
          const steps = 200;
          for (let s = 0; s < steps; s++) player._schedule(s, s * player.secPerStep);
          const want = Array.from({ length: Math.ceil(steps * speed - 1e-6) }, (_, i) => i / speed);
          got.sort((x, y) => x - y);
          if (got.length !== want.length || want.some((s, i) => Math.abs(got[i] / player.secPerStep - s) > 0.001)) bad.push(`×${speed} ab ${from}: ${got.length} statt ${want.length}`);
        }
      }
      return bad;
    });
    assert.deepEqual(wrong, []);
  },

  'Abschnitte anlegen, benennen, ändern und löschen': async (page) => {
    const saved = async () => {
      await wait(500); // gespeichert wird kurz danach
      return page.evaluate(() => {
        const { current } = JSON.parse(localStorage.getItem('webaudiotool.songs.v1'));
        return JSON.parse(localStorage.getItem(`webaudiotool.song.${current}`)).sections.map((s) => [s.name, s.from, s.to, ...(s.color ? [s.color] : [])]);
      });
    };
    await page.click('#song-btn');
    await page.click('#song-new');
    await page.keyboard.press('Escape');
    if (await page.$eval('#song-panel', (el) => !el.hidden)) await page.click('#song-btn');
    const box = await (await page.$('#timeline')).boundingBox();
    const x = (bar) => box.x + (bar * box.width) / 64; // ein neuer Song hat 64 Takte
    const y = box.y + 10;
    const drag = async (from, to) => {
      await page.mouse.move(x(from), y);
      await page.mouse.down();
      await page.mouse.move(x(to), y, { steps: 5 });
      await page.mouse.up();
    };
    const open = () => page.$eval('#section-panel', (el) => !el.hidden);

    await drag(0.5, 11.5);
    assert.ok(await open(), 'nach dem Aufziehen fragt nichts nach dem Namen');
    await page.keyboard.type('Mein Intro');
    await page.keyboard.press('Enter');
    assert.ok(!await open(), 'Enter schließt das Fenster nicht');
    await drag(12.5, 23.5);
    await press(page, 'Drop', '#section-panel');
    await page.click('#section-panel [data-color="#06d6a0"]');
    await page.keyboard.press('Escape');
    assert.deepEqual(await saved(), [['Mein Intro', 0, 12], ['Drop', 12, 24, '#06d6a0']]);

    await drag(12.02, 16); // gemeinsamer Rand
    await drag(23.98, 32);
    assert.deepEqual(await saved(), [['Mein Intro', 0, 16], ['Drop', 16, 32, '#06d6a0']]);
    await drag(40.5, 20); // rückwärts aufziehen hört am Nachbarn auf
    await page.keyboard.press('Escape');
    assert.deepEqual((await saved())[2].slice(1), [32, 41]);

    await page.reload();
    await page.waitForSelector('#sound-list .card');
    await page.mouse.click(x(20), y);
    assert.equal(await page.$eval('#section-panel input', (el) => el.value), 'Drop');
    await press(page, 'Löschen', '#section-panel');
    assert.deepEqual((await saved()).map(([name]) => name), ['Mein Intro', 'Aufbau']);

    // Knopf links: teilt den Abschnitt am Startpunkt.
    await page.mouse.click(x(8.5), box.y + 38);
    await page.click('.section-add');
    await page.keyboard.type('Teil 2');
    await page.keyboard.press('Enter');
    assert.deepEqual((await saved()).slice(0, 2), [['Mein Intro', 0, 8], ['Teil 2', 8, 16]]);
  },

  'Song-Gerüst: leerer Song bekommt Abschnitte, Hinweise und Tempo': async (page) => {
    await page.click('#song-btn');
    await page.click('#song-new');
    await page.keyboard.press('Escape');
    if (await page.$eval('#song-panel', (el) => !el.hidden)) await page.click('#song-btn');
    assert.ok(await page.$eval('#plan-bar', (el) => el.hidden), 'ohne Gerüst sind Hinweise zu sehen');
    await page.click('.scaffold-btn');
    await page.waitForSelector('#scaffold[open]');
    assert.deepEqual(await page.$$eval('.plan-tab', (all) => all.map((x) => x.textContent)), REFERENCE_STYLES);
    await press(page, 'Hardtech', '#scaffold');
    await press(page, 'Einfügen', '#scaffold');
    let song = await saved(page);
    assert.equal(song.tempo, 160);
    assert.equal(song.sections[0].name, 'Intro');
    song.sections.forEach((s, i) => assert.equal(s.from, song.sections[i - 1]?.to ?? 0, 'zwischen den Abschnitten ist eine Lücke'));
    const chips = (kind) => page.$$eval(`.plan-chip.${kind}`, (all) => all.map((x) => x.textContent));
    const name = () => text(page, '.plan-name');
    assert.equal(await name(), 'Intro');
    assert.ok((await chips('on')).includes('Tek-Kick'));
    assert.ok((await chips('off')).includes('Rave-Stab'));
    assert.match(await text(page, '.plan-next'), /Als Nächstes.*Aufbau.*dazu:/);
    await hears(page, 'Sound im Hinweis', () => page.click('.plan-chip.on'));

    // Der Hinweis geht mit dem Startpunkt mit, und nach dem Neuladen ist er noch da.
    await page.reload();
    await page.waitForSelector('#sound-list .card');
    const box = await (await page.$('#timeline')).boundingBox();
    const x = (bar) => box.x + (bar * box.width) / song.songBars;
    const pause = song.sections.find((s) => s.name === 'Pause');
    await page.mouse.click(x(pause.from + 1), box.y + 38);
    assert.equal(await name(), 'Pause');
    assert.ok((await chips('off')).includes('Tek-Kick'), 'in der Pause bleibt die Kick weg');

    // Umbenennen über die Knöpfe nimmt die passenden Hinweise mit.
    await page.mouse.click(x(pause.from + 1), box.y + 10);
    await press(page, 'Outro', '#section-panel');
    await page.keyboard.press('Escape');
    assert.equal(await name(), 'Outro');
    assert.ok((await chips('on')).includes('Tek-Kick'));

    // In der Referenz nachhören, danach ist der Song wie vorher.
    await hears(page, 'Teil in der Referenz', () => press(page, 'In der Referenz anhören', '#plan-bar'));
    assert.match(await text(page, '.ref-part'), /^Outro: /);
    await page.keyboard.press('Escape');

    // Hinweise weg, Abschnitte bleiben, Strg+Z holt sie zurück.
    const count = song.sections.length;
    await page.click('.plan-top .mini-btn');
    song = await saved(page);
    assert.deepEqual([song.sections.length, song.sections.some((s) => s.plan)], [count, false]);
    assert.ok(await page.$eval('#plan-bar', (el) => el.hidden));
    await ctrl(page, 'z');
    assert.ok(await page.$eval('#plan-bar', (el) => !el.hidden), 'Strg+Z bringt die Hinweise nicht zurück');

    // Einen Sound aus den Hinweisen in die Zeitleiste ziehen.
    await page.evaluate(() => {
      const data = new DataTransfer(), canvas = document.querySelector('#timeline'), r = canvas.getBoundingClientRect();
      const fire = (el, type) => el.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: data, clientX: r.left + 4, clientY: r.top + 118 }));
      fire(document.querySelector('.plan-chip[data-id="kick_tek"]'), 'dragstart');
      fire(canvas, 'dragover');
      fire(canvas, 'drop');
    });
    song = await saved(page);
    assert.deepEqual(song.clips.map((c) => [c.track, c.start]), [['e1', 0]]);
    assert.equal(song.bausteine[song.clips[0].baustein].solo, 'kick_tek');
  },

  'Song-Gerüst: ein Song mit Inhalt bleibt, wie er ist': async (page) => {
    await savedOnce(page);
    await page.evaluate(() => {
      const { current } = JSON.parse(localStorage.getItem('webaudiotool.songs.v1')), key = `webaudiotool.song.${current}`;
      const song = JSON.stringify({ ...JSON.parse(localStorage.getItem(key)), sections: [{ name: 'Mein Teil', from: 2, to: 6 }] });
      window.addEventListener('pagehide', () => localStorage.setItem(key, song), { once: true });
    });
    await page.reload();
    await page.waitForSelector('#sound-list .card');
    const before = await saved(page);
    const rest = ({ sections, songBars, ...song }) => song;
    const names = (song) => song.sections.map((s) => s.name);

    // Mit eigenen Abschnitten kommt das Gerüst von allein dahinter.
    await page.click('.scaffold-btn');
    await press(page, 'Gabber', '#scaffold');
    assert.doesNotMatch(await text(page, '.plan-note'), /ersetzt/);
    await press(page, 'Einfügen', '#scaffold');
    let now = await saved(page);
    assert.deepEqual(rest(now), rest(before), 'außer den Abschnitten hat sich etwas geändert');
    assert.deepEqual(now.sections[0], before.sections[0]);
    const end = Math.max(...before.clips.map((c) => c.start / 4));
    assert.ok(now.sections[1].from > end, 'das Gerüst liegt nicht hinter dem Inhalt');

    // Entfernen lässt den eigenen Abschnitt stehen.
    await page.click('.scaffold-btn');
    await press(page, 'Gerüst entfernen', '#scaffold');
    now = await saved(page);
    assert.deepEqual(now, before, 'nach dem Entfernen ist der Song nicht wie vorher');

    // Ab Takt 1: Die Abschnitte werden ersetzt, angekündigt und mit Strg+Z zurückzuholen.
    await page.click('.scaffold-btn');
    await press(page, 'Ab Takt 1', '#scaffold');
    assert.match(await text(page, '.plan-note'), /ersetzt/);
    await press(page, 'Einfügen', '#scaffold');
    now = await saved(page);
    assert.deepEqual(rest(now), rest(before));
    assert.ok(!names(now).includes('Mein Teil'));
    assert.equal(now.sections[0].from, 0);
    await ctrl(page, 'z');
    assert.deepEqual((await saved(page)).sections, before.sections);
  },

  'Abschnitt mit Strg samt Bausteinen verschieben': async (page) => {
    // Song mit 64 Takten, „Pause“ von Takt 20 bis 28. Zahlen sind Takte ab 0.
    const clips = { davor: [16, 4], ragtHinein: [18, 4], drin: [22, 1], ragtHinaus: [27, 4], danach: [28, 4] };
    await page.evaluate((places) => {
      const { current } = JSON.parse(localStorage.getItem('webaudiotool.songs.v1'));
      const key = `webaudiotool.song.${current}`;
      const block = (bars) => ({ name: `B${bars}`, symbol: '🥁', color: '#ff4d6d', steps: bars * 16, pattern: { kick: [1] } });
      localStorage.setItem(key, JSON.stringify({
        ...JSON.parse(localStorage.getItem(key)), songBars: 64, free: {}, bausteine: { b1: block(1), b4: block(4) },
        sections: [{ name: 'Pause', from: 20, to: 28 }],
        clips: Object.values(places).map(([bar, len], i) => ({ track: `e${i + 1}`, baustein: `b${len}`, start: bar * 4 })),
      }));
    }, clips);
    await page.reload();
    await page.waitForSelector('#sound-list .card');
    const state = async () => {
      await wait(500); // gespeichert wird kurz danach
      return page.evaluate(() => {
        const { current } = JSON.parse(localStorage.getItem('webaudiotool.songs.v1'));
        const song = JSON.parse(localStorage.getItem(`webaudiotool.song.${current}`));
        return [song.sections[0].from, ...song.clips.map((c) => c.start / 4)];
      });
    };
    const box = await (await page.$('#timeline')).boundingBox();
    const drag = async (from, to, during = async () => {}) => {
      const x = (bar) => box.x + (bar * box.width) / 64;
      await page.mouse.move(x(from), box.y + 10);
      await page.mouse.down();
      await page.mouse.move(x(to), box.y + 10, { steps: 5 });
      await during();
      await page.mouse.up();
    };

    await drag(24, 26);
    assert.deepEqual(await state(), [22, 16, 18, 22, 27, 28], 'ohne Strg bewegt sich nur der Abschnitt');
    await drag(26, 24);

    await page.keyboard.down('Control');
    await drag(24, 40, () => page.keyboard.up('Control')); // Strg vor der Maus losgelassen
    assert.deepEqual(await state(), [36, 16, 34, 38, 43, 28], 'mit Strg gehen genau die berührten Bausteine mit');

    // Strg erst beim Ziehen gedrückt, und nicht über den Anfang vom Song hinaus: der Abstand bleibt.
    await drag(40, 1, () => page.keyboard.down('Control'));
    await page.keyboard.up('Control');
    assert.deepEqual(await state(), [2, 16, 0, 4, 9, 28]);
  },

  ...Object.fromEntries(['Kicks', 'Snares', 'Claps', 'Hi-Hats', 'Bässe', 'Synths'].map((tab) => [`Alle Sounds unter „${tab}“ sind zu hören`, async (page) => {
    await press(page, tab, '#sound-tabs');
    const ids = await page.$$eval('#sound-list .sound-card', (all) => all.map((c) => c.dataset.id));
    assert.ok(ids.length > 3, 'es fehlen Sounds');
    const silent = [];
    for (const id of ids) {
      await page.evaluate(() => { window.heard = 0; });
      await page.click(`#sound-list [data-id="${id}"] .card-title`);
      await page.waitForFunction((min) => window.heard > min, { timeout: 3000 }, LOUD).catch(() => silent.push(id));
      await quiet(page, id);
    }
    assert.deepEqual(silent, [], 'diese Sounds bleiben stumm');
  }])),

  'Neuer Baustein mit Schlag und Ton': async (page) => {
    await press(page, 'Neuer Baustein', '#library');
    const shown = (sel) => page.$$eval(sel, (all) => all.filter((el) => el.offsetParent).length);
    assert.equal(await shown('#editor .cell'), 0, 'ein neuer Baustein ist nicht leer');
    assert.equal(await shown('.ed-empty'), 1, 'der Hinweis zum Anfangen fehlt');
    // Auch nach dem Neuladen bleibt er leer.
    await wait(500); // gespeichert wird kurz danach
    await page.reload();
    await page.waitForSelector('#library .card');
    await (await page.$$('#library .card:not(.add-card)')).at(-1).click();
    await page.waitForSelector('.ed-empty', { visible: true });
    assert.equal(await shown('#editor .cell'), 0, 'nach dem Neuladen ist er nicht mehr leer');
    await scrolled(page);
    await addSound(page, 'Kick');
    assert.equal(await shown('.ed-empty'), 0, 'der Hinweis bleibt stehen');
    assert.equal(await shown('.ed-drums .ed-label-wrap .ed-label'), 1, 'es kommt mehr dazu als die Kick');
    // Die Meldung dazu schwebt unten, damit das Raster stehen bleibt, wenn sie wieder verschwindet.
    assert.match(await text(page, '.ed-sample-msg'), /Kick.*ist jetzt im Baustein/);
    assert.equal(await page.$eval('.ed-bottom', (el) => el.offsetHeight), 0, 'die Meldung schiebt das Raster weg');
    await addSound(page, 'Acid');
    await scrolled(page);
    await page.click('.ed-drums .cell');
    await hears(page, 'Baustein mit Kick', () => page.click('.ed-play'));
    await page.click('.ed-play');
    await page.click('.ed-drums .cell'); // Schlag wieder weg, jetzt nur der Ton
    await page.click('.ed-notes .cell');
    await hears(page, 'Baustein mit Ton', () => page.click('.ed-play'));
    await page.click('.ed-play');
  },

  'Baustein auf der Karte anhören': async (page) => {
    const play = (id) => `#library [data-id="${id}"] .card-play`;
    const running = () => page.$$eval('.card-play.active', (all) => all.map((b) => b.closest('.card').dataset.id));
    const [one, two] = await page.$$eval('#library .card[data-id]', (all) => all.map((c) => c.dataset.id));
    await hears(page, 'Baustein auf der Karte', () => page.click(play(one)));
    assert.deepEqual(await running(), [one]);
    assert.equal(await text(page, play(one)), '■');
    assert.ok(await page.$eval('#editor', (el) => el.hidden), 'der Editor ist aufgegangen');
    await page.click(play(one));
    assert.equal(await text(page, play(one)), '►');
    await quiet(page, 'nach dem Stoppen');

    // Es läuft immer nur eins: ein anderer Baustein oder der Song löst ab.
    await page.click(play(one));
    await page.click(play(two));
    assert.deepEqual(await running(), [two]);
    await page.keyboard.press('Space');
    assert.deepEqual(await running(), [], 'die Leertaste stoppt nicht');
    await page.click('#play');
    await page.click(play(two));
    assert.match(await text(page, '#play'), /Abspielen/, 'der Song-Knopf steht noch auf Stopp');
    await page.click('#play');
    assert.deepEqual(await running(), []);
    await page.click('#play');

    // Karte und Editor zeigen dasselbe an.
    await page.click(`#library [data-id="${one}"] .card-curve`);
    await scrolled(page);
    await page.click('.ed-play');
    assert.deepEqual(await running(), [one]);
    await page.click(play(one));
    assert.match(await text(page, '.ed-play'), /Anhören/);
    await page.click('.ed-close');

    // Löschen beendet das Anhören. Leere Bausteine haben nichts zum Anhören.
    await page.click(play(two));
    await page.click(`#library [data-id="${two}"] .card-bin`);
    await press(page, 'Löschen', '.card-ask');
    await quiet(page, 'nach dem Löschen');
    await press(page, 'Neuer Baustein', '#library');
    const fresh = await page.$$eval('#library .card[data-id]', (all) => all.at(-1).dataset.id);
    assert.ok(await page.$eval(play(fresh), (b) => b.disabled), 'ein leerer Baustein lässt sich abspielen');
    await scrolled(page);
    await addSound(page, 'Kick');
    await scrolled(page);
    await page.click('.ed-drums .cell');
    assert.ok(await page.$eval(play(fresh), (b) => !b.disabled), 'mit einem Schlag muss er abspielbar sein');
  },

  'Andere Bausteine beim Anhören mithören': async (page) => {
    await page.evaluate(() => {
      const { current } = JSON.parse(localStorage.getItem('webaudiotool.songs.v1'));
      const part = (name, color, steps, more) => ({ name, color, steps, ...more });
      const song = JSON.stringify({
        tempo: 150, songBars: 16, nextId: 4, sections: [], tracks: [{ id: 'e1', name: 'Ebene 1' }],
        bausteine: {
          leer: part('Leer', '#4da3ff', 16, { instruments: ['kick'], pattern: { kick: [] } }),
          lang: part('Lang', '#ff4d6d', 64, { instruments: ['kick'], pattern: { kick: Array.from({ length: 64 }, (_, i) => (i % 4 ? 0 : 1)) } }),
          pad: part('Pad', '#ffd166', 256, { instruments: ['hoover'], notes: [{ s: 0, p: 0, len: 256, sound: 'hoover' }] }),
        },
        clips: [],
      });
      window.addEventListener('pagehide', () => localStorage.setItem(`webaudiotool.song.${current}`, song));
    });
    await page.reload();
    await page.waitForSelector('#sound-list .card');
    const shown = () => page.$eval('#along', (el) => !el.hidden);
    const rows = () => page.$$eval('.along-row', (all) => all.map((r) => r.dataset.id));
    const before = await saved(page);
    const dragTo = async (id, sel) => {
      await page.$eval(`#library [data-id="${id}"]`, (el) => el.scrollIntoView({ block: 'center' }));
      await scrolled(page);
      const card = await (await page.$(`#library [data-id="${id}"] canvas`)).boundingBox();
      await page.mouse.move(card.x + 50, card.y + 10);
      await page.mouse.down();
      await page.mouse.move(card.x + 70, card.y + 30, { steps: 3 });
      assert.equal(await shown(), true, 'beim Ziehen erscheint die Fläche nicht');
      // Die Sounds liegen dazwischen, deshalb die Seite mit gedrückter Maus weiterrollen.
      await page.$eval(sel, (el) => el.scrollIntoView({ block: 'center' }));
      await scrolled(page);
      const to = await (await page.$(sel)).boundingBox();
      await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 4 });
      await page.mouse.up();
    };

    await page.click('#library [data-id="leer"] canvas');
    await scrolled(page);
    assert.equal(await shown(), false, 'die Fläche ist ungefragt offen');
    await dragTo('lang', '#sound-tabs');
    assert.equal(await shown(), false, 'daneben losgelassen bleibt die Fläche stehen');
    await dragTo('lang', '#along');
    assert.deepEqual(await rows(), ['lang']);
    await page.select('.along-add', 'pad');
    assert.deepEqual(await rows(), ['lang', 'pad']);
    const order = await page.evaluate(() => ['#sounds', '#along', '#editor'].map((s) => document.querySelector(s).getBoundingClientRect().top));
    assert.deepEqual(order, [...order].sort((a, b) => a - b), 'die Fläche liegt nicht zwischen Sounds und Baustein');

    // Die Schläge stehen genau über den Kästchen: Kick auf Step 1, 5, 9, 13, dazwischen nichts.
    const aligned = await page.evaluate(() => {
      const canvas = document.querySelector('.along-row canvas'), r = canvas.getBoundingClientRect(), k = canvas.width / r.width;
      const ctx = canvas.getContext('2d');
      return [...document.querySelectorAll('.ed-drums .ed-row:nth-last-child(2) .cell')].map((c) => {
        const b = c.getBoundingClientRect();
        const at = (x) => { const [red, green] = ctx.getImageData(Math.round((x - r.left) * k), canvas.height / 2, 1, 1).data; return red > 200 && green < 120; };
        return at(b.left + 3) && at(b.right - 3);
      });
    });
    assert.deepEqual(aligned, Array.from({ length: 16 }, (_, i) => i % 4 === 0), 'die Steps sind gegen das Raster verschoben');

    // Der leere Baustein selbst ist still, zu hören sind nur die anderen.
    await page.click('.along-row[data-id="pad"] .along-mute');
    await hears(page, 'mitgehörte Kick', () => page.click('.ed-play'));
    await page.waitForFunction(() => /Takt 2 von 4/.test(document.querySelector('.along-part').textContent), { timeout: 5000 });
    await page.click('.along-row[data-id="lang"] .along-mute');
    await quiet(page, 'beide stummgeschaltet');
    await page.click('.ed-play');
    // Ein Ton über 16 Takte: Er verstummt sofort, auch wenn er schon klingt.
    await page.click('.along-row[data-id="pad"] .along-mute');
    await hears(page, 'mitgehörter langer Ton', () => page.click('.ed-play'));
    await page.click('.along-row[data-id="pad"] .along-del');
    await quiet(page, 'nach dem Herausnehmen');
    assert.deepEqual(await rows(), ['lang']);

    // Ein anderer Baustein auf der Karte klingt allein, und beim Bearbeiten eines mitgehörten fehlt er in der Liste.
    await page.$eval('#library [data-id="lang"] canvas', (el) => el.scrollIntoView({ block: 'center' }));
    await scrolled(page);
    await page.click('#library [data-id="lang"] canvas');
    await scrolled(page);
    assert.deepEqual(await rows(), []);
    await page.click('#library [data-id="leer"] canvas');
    await scrolled(page);
    assert.deepEqual(await rows(), ['lang']);

    // Schließen: alles weg, auch der Ton. Am Song hat sich nichts geändert.
    await page.click('.along-row[data-id="lang"] .along-mute');
    await hears(page, 'wieder angeschaltet', () => page.click('.ed-play'));
    await page.click('.along-close');
    assert.equal(await shown(), false);
    await quiet(page, 'nach dem Schließen');
    await page.click('.ed-play');
    await page.click('.ed-along');
    assert.deepEqual(await rows(), [], 'nach dem Schließen sind noch Bausteine da');
    assert.deepEqual(await saved(page), before, 'Mithören hat den Song verändert');
  },

  'Oben ausgewählter Baustein ist unten im Editor offen': async (page) => {
    await page.evaluate(() => {
      const { current } = JSON.parse(localStorage.getItem('webaudiotool.songs.v1'));
      const part = (name, color) => ({ name, color, steps: 16, instruments: ['kick'], pattern: { kick: [1] } });
      const clip = (track, baustein, start) => ({ track, baustein, start });
      const song = JSON.stringify({
        tempo: 150, songBars: 8, nextId: 9, sections: [], tracks: [1, 2].map((n) => ({ id: `e${n}`, name: `Ebene ${n}` })),
        bausteine: { kick: part('Kick', '#ff4d6d'), rest: part('Rest', '#7ee0a1') },
        clips: [clip('e1', 'kick', 0), clip('e2', 'rest', 0), clip('e1', 'rest', 16)],
      });
      window.addEventListener('pagehide', () => localStorage.setItem(`webaudiotool.song.${current}`, song));
    });
    await page.reload();
    await page.waitForSelector('#sound-list .card');
    const open = () => page.evaluate(() => (document.querySelector('#editor').hidden ? null : document.querySelector('.ed-name').value));
    const at = (row, beat) => page.evaluate((row, beat) => {
      const c = document.querySelector('#timeline').getBoundingClientRect(), h = document.querySelectorAll('.track-head[data-id]')[row].getBoundingClientRect();
      return { x: c.left + (beat / 32) * c.width, y: h.top + h.height / 2, bottom: c.bottom };
    }, row, beat);
    const click = async (row, beat) => { const p = await at(row, beat); await page.mouse.click(p.x, p.y); };
    const scroll = () => page.evaluate(() => scrollY);
    const before = await saved(page), y = await scroll();

    await click(0, 2);
    assert.equal(await open(), 'Kick', 'der ausgewählte Baustein ist unten nicht offen');
    assert.ok(await page.$('#library [data-id="kick"].selected.editing'));
    await click(1, 2);
    assert.equal(await open(), 'Rest', 'der Editor geht beim nächsten Baustein nicht mit');
    await click(0, 0.05); // ganz am Rand, wo man sonst kürzt
    assert.equal(await open(), 'Kick', 'ein Klick am Rand zählt nicht');
    await scrolled(page);
    assert.equal(await scroll(), y, 'die Seite ist von selbst gescrollt');

    // Verschiedene ausgewählt oder gar nichts: der bisherige bleibt offen.
    await page.keyboard.down('Shift');
    await click(1, 2);
    await page.keyboard.up('Shift');
    assert.match(await text(page, '#sel-info'), /^2 Bausteine/);
    assert.equal(await open(), 'Kick');
    await click(1, 12);
    assert.equal(await open(), 'Kick', 'ohne Auswahl ist der Editor zu oder woanders');

    // Nach unten gezogen kommt er zum Mithören, der offene bleibt offen.
    const p = await at(1, 2);
    await page.mouse.move(p.x, p.y);
    await page.mouse.down();
    await page.mouse.move(p.x + 50, p.bottom + 30, { steps: 5 });
    await page.mouse.up();
    assert.equal(await open(), 'Kick', 'das Herausziehen hat den Editor gewechselt');
    assert.deepEqual(await saved(page), before, 'das Auswählen hat den Song geändert');
    assert.ok(await page.$eval('#undo', (el) => el.disabled), 'das Auswählen zählt als Änderung');

    // Der laufende Song spielt beim Auswählen weiter.
    await hears(page, 'Song', () => page.click('#play'));
    await click(1, 2);
    assert.equal(await open(), 'Rest');
    assert.match(await text(page, '#play'), /Stop/, 'das Auswählen hat den Song gestoppt');
    await page.click('#play');
  },

  'Baustein aus der Zeitleiste ziehen: zum Mithören, ohne ihn zu verschieben': async (page) => {
    await page.evaluate(() => {
      const { current } = JSON.parse(localStorage.getItem('webaudiotool.songs.v1'));
      const part = (name, color, hits) => ({ name, color, steps: 16, instruments: ['kick'], pattern: { kick: hits } });
      const clip = (track, baustein, start) => ({ track, baustein, start });
      const song = JSON.stringify({
        tempo: 150, songBars: 8, nextId: 9, sections: [], tracks: [1, 2, 3].map((n) => ({ id: `e${n}`, name: `Ebene ${n}` })),
        bausteine: { neu: part('Neu', '#4da3ff', []), kick: part('Kick', '#ff4d6d', [1, 0, 0, 0, 1]), rest: part('Rest', '#7ee0a1', [1]) },
        clips: [clip('e1', 'kick', 0), clip('e2', 'rest', 0), clip('e3', 'kick', 16)],
      });
      window.addEventListener('pagehide', () => localStorage.setItem(`webaudiotool.song.${current}`, song));
    });
    await page.reload();
    await page.waitForSelector('#sound-list .card');
    const rows = () => page.$$eval('.along-row', (all) => all.map((r) => r.dataset.id));
    const hidden = (sel) => page.$eval(sel, (el) => el.hidden);
    const clips = async () => (await saved(page)).clips.map((c) => [c.track, c.baustein, c.start]);
    const undoable = () => page.$eval('#undo', (el) => !el.disabled);
    const top = async () => { await page.evaluate(() => scrollTo(0, 0)); await scrolled(page); };
    // Mitte einer Ebene, links im ersten Baustein.
    const spot = (row) => page.evaluate((row) => {
      const c = document.querySelector('#timeline').getBoundingClientRect(), h = document.querySelectorAll('.track-head[data-id]')[row].getBoundingClientRect();
      return { x: c.left + 12, y: h.top + h.height / 2, bottom: c.bottom };
    }, row);
    const grab = async (row) => {
      await top();
      const at = await spot(row);
      await page.mouse.move(at.x, at.y);
      await page.mouse.down();
      return at;
    };
    await page.click('#library [data-id="neu"] canvas');
    await scrolled(page);
    const before = await clips();

    // Unten heraus: Das Schild hängt an der Maus und die Fläche ist da. Am Fensterrand scrollt die Seite bis zu ihr, auch wenn die Maus ruht.
    let at = await grab(0);
    await page.mouse.move(at.x + 300, at.y + 80, { steps: 4 });
    assert.equal(await hidden('#drag-ghost'), true, 'in der Zeitleiste ist es ein normales Verschieben');
    await page.mouse.move(at.x + 300, at.bottom + 30, { steps: 4 });
    assert.equal(await hidden('#drag-ghost'), false, 'herausgezogen hängt nichts an der Maus');
    assert.equal(await text(page, '#drag-ghost'), 'Kick');
    assert.equal(await hidden('#along'), false, 'die Fläche zum Mithören fehlt');
    await page.mouse.move(at.x + 300, 895, { steps: 4 });
    await scrolled(page);
    assert.ok(await page.$('#along.over'), 'am unteren Rand scrollt die Seite nicht bis zum Mithören');
    await page.mouse.up();
    assert.deepEqual(await rows(), ['kick']);
    assert.equal(await hidden('#drag-ghost'), true);
    assert.deepEqual(await clips(), before, 'der Baustein wurde im Song verschoben');
    assert.equal(await undoable(), false, 'das Herausziehen zählt als Änderung am Song');
    await hears(page, 'aus der Zeitleiste mitgehört', () => page.click('.ed-play'));
    await page.click('.ed-play');
    await page.click('.along-close');

    // Daneben losgelassen passiert nichts.
    at = await grab(0);
    await page.mouse.move(at.x + 300, at.bottom + 30, { steps: 6 });
    await page.mouse.up();
    assert.equal(await hidden('#along'), true);
    assert.equal(await hidden('#drag-ghost'), true);
    assert.deepEqual(await clips(), before, 'daneben losgelassen ist der Song anders');

    // Bis unten und am oberen Rand wieder zurück: Dann wird er doch verschoben.
    at = await grab(0);
    await page.mouse.move(at.x, 895, { steps: 6 });
    await scrolled(page);
    assert.ok(await page.evaluate(() => scrollY) > 0);
    await page.mouse.move(at.x, 5, { steps: 6 });
    await scrolled(page);
    const to = await spot(1);
    assert.ok(to.y > 0, 'am oberen Rand scrollt die Seite nicht zurück');
    await page.mouse.move(to.x, to.y, { steps: 4 });
    assert.equal(await hidden('#drag-ghost'), true, 'zurück in der Zeitleiste hängt das Schild noch an der Maus');
    assert.equal(await hidden('#along'), true);
    await page.mouse.up();
    assert.deepEqual((await clips())[0], ['e2', 'kick', 0], 'zurück in der Zeitleiste lässt er sich nicht verschieben');
    assert.equal(await undoable(), true);
    await page.click('#undo');
    assert.deepEqual(await clips(), before);

    // Im Song verschoben ist er ausgewählt und damit unten offen. Für das Weitere wieder den anderen öffnen.
    assert.equal(await page.$eval('.ed-name', (el) => el.value), 'Kick');
    await page.click('#library [data-id="neu"] canvas');
    await scrolled(page);

    // Am Rand angefasst, wie es bei schmalen Bausteinen leicht passiert, geht es auch.
    await top();
    const edge = await page.evaluate(() => {
      const c = document.querySelector('#timeline').getBoundingClientRect(), y = document.querySelector('.track-head[data-id]').getBoundingClientRect().top + 38;
      return { left: c.left + 2, y, bottom: c.bottom };
    });
    await page.mouse.move(edge.left, edge.y);
    assert.equal(await page.$eval('#timeline', (el) => el.style.cursor), 'ew-resize');
    await page.mouse.down();
    await page.mouse.move(edge.left, edge.bottom + 30, { steps: 6 });
    assert.equal(await text(page, '#drag-ghost'), 'Kick');
    assert.equal(await hidden('#drag-ghost'), false, 'am Rand angefasst lässt er sich nicht herausziehen');
    await page.mouse.up();
    assert.deepEqual(await clips(), before);

    // Mehrere ausgewählte kommen zusammen mit, jeder einmal.
    await page.keyboard.down('Control');
    await page.keyboard.press('a');
    await page.keyboard.up('Control');
    at = await grab(1);
    await page.mouse.move(at.x, 895, { steps: 6 });
    await scrolled(page);
    assert.equal(await text(page, '#drag-ghost'), '2 Bausteine');
    await page.mouse.up();
    assert.deepEqual(await rows(), ['kick', 'rest']);
    assert.deepEqual(await clips(), before);

    // Ohne offenen Baustein gibt es unten kein Ziel: Dort bleibt es beim Verschieben.
    await page.evaluate(() => document.activeElement.blur());
    for (let i = 0; i < 3 && !(await hidden('#editor')); i++) await page.keyboard.press('Escape');
    assert.equal(await hidden('#editor'), true);
    at = await grab(0);
    await page.mouse.move(at.x, at.bottom + 30, { steps: 6 });
    assert.equal(await hidden('#drag-ghost'), true);
    await page.mouse.up();
    assert.deepEqual((await clips())[0], ['e3', 'kick', 0]);
  },

  'Ausgewählte Bausteine leuchten in der Bibliothek auf und kommen zusammen zum Mithören': async (page) => {
    await page.evaluate(() => {
      const { current } = JSON.parse(localStorage.getItem('webaudiotool.songs.v1'));
      const part = (name, color, inst, more) => ({ name, color, steps: 16, instruments: [inst], pattern: { [inst]: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0] }, ...more });
      const clip = (track, baustein, start) => ({ track, baustein, start });
      const song = JSON.stringify({
        tempo: 150, songBars: 8, nextId: 9, sections: [], tracks: [1, 2, 3, 4].map((n) => ({ id: `e${n}`, name: `Ebene ${n}` })),
        bausteine: {
          bass: { name: 'Bass', color: '#4da3ff', steps: 16, instruments: ['kick'], pattern: { kick: [] } },
          clap: part('Clap', '#ffd166', 'clap'),
          kick: part('Kick', '#ff4d6d', 'kick'),
          rest: part('Rest', '#7ee0a1', 'kick'),
          solo: part('Hat', '#c77dff', 'clap', { solo: 'clap', pattern: { clap: [1] } }),
        },
        // Kick zweimal, der Bass ist auch dabei. „Rest“ liegt weit rechts und wird nicht ausgewählt.
        clips: [clip('e1', 'kick', 0), clip('e1', 'kick', 4), clip('e2', 'solo', 0), clip('e3', 'clap', 0), clip('e4', 'bass', 0), clip('e4', 'rest', 24)],
      });
      window.addEventListener('pagehide', () => localStorage.setItem(`webaudiotool.song.${current}`, song));
    });
    await page.reload();
    await page.waitForSelector('#sound-list .card');
    const lit = () => page.$$eval('#library .card.selected', (all) => all.map((c) => c.dataset.id).sort());
    const rows = () => page.$$eval('.along-row', (all) => all.map((r) => r.dataset.id));
    const drag = async (id, sel, check) => {
      await page.$eval(`#library [data-id="${id}"]`, (el) => el.scrollIntoView({ block: 'center' }));
      await scrolled(page);
      const card = await (await page.$(`#library [data-id="${id}"] canvas`)).boundingBox();
      await page.mouse.move(card.x + 50, card.y + 10);
      await page.mouse.down();
      await page.mouse.move(card.x + 70, card.y + 30, { steps: 3 });
      await page.$eval(sel, (el) => el.scrollIntoView({ block: 'center' }));
      await scrolled(page);
      const to = await (await page.$(sel)).boundingBox();
      await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 4 });
      if (check) await check();
      await page.mouse.up();
    };

    // Erst den Bass öffnen, dann oben alles bis Takt 3 mit einem Kasten auswählen.
    await page.click('#library [data-id="bass"] canvas');
    await scrolled(page);
    await page.evaluate(() => scrollTo(0, 0));
    await scrolled(page);
    assert.deepEqual(await lit(), []);
    const box = await page.evaluate(() => {
      const c = document.querySelector('#timeline').getBoundingClientRect(), h = [...document.querySelectorAll('.track-head[data-id]')].map((x) => x.getBoundingClientRect());
      return { x: c.left + c.width / 2, top: h[0].top + h[0].height / 2, bottom: h[3].top + h[3].height / 2, left: c.left + 5 };
    });
    await page.mouse.move(box.x, box.top);
    await page.mouse.down();
    await page.mouse.move(box.left, box.bottom, { steps: 5 });
    await page.mouse.up();
    assert.match(await text(page, '#sel-info'), /^5 Bausteine/);
    assert.deepEqual(await lit(), ['bass', 'clap', 'kick']);
    assert.equal(await page.$eval('#editor', (el) => el.hidden), false, 'das Auswählen hat den Baustein geschlossen');
    assert.ok(await page.$('#library [data-id="bass"].editing'), 'das Auswählen hat den Baustein gewechselt');
    const before = await saved(page);

    // Eine Karte außerhalb der Auswahl kommt allein.
    await drag('rest', '#along');
    assert.deepEqual(await rows(), ['rest']);
    await page.click('.along-close');

    // Eine aus der Auswahl nimmt alle mit: jeden einmal, von oben nach unten, ohne den offenen.
    await drag('clap', '#along', async () => {
      assert.equal(await text(page, '#drag-ghost'), '3 Bausteine');
      assert.match(await text(page, '.along-msg'), /Alle 3 ausgewählten/);
    });
    assert.deepEqual(await rows(), ['kick', 'solo', 'clap']);
    assert.deepEqual(await lit(), ['bass', 'clap', 'kick'], 'die Auswahl ist nach dem Ziehen weg');
    await drag('kick', '#along');
    assert.deepEqual(await rows(), ['kick', 'solo', 'clap'], 'noch einmal ziehen verdoppelt sie');
    assert.match(await text(page, '.along-msg'), /schon mit/);
    await hears(page, 'zusammen mitgehört', () => page.click('.ed-play'));
    await page.click('.ed-play');
    assert.deepEqual(await saved(page), before, 'Mithören hat den Song verändert');

    // In die Zeitleiste gezogen landet weiter nur die eine Karte.
    await drag('clap', '#timeline', async () => assert.equal(await text(page, '#drag-ghost'), 'Clap'));
    assert.equal((await saved(page)).clips.length, before.clips.length + 1);

    await page.evaluate(() => document.activeElement.blur());
    await page.keyboard.press('Escape');
    assert.deepEqual(await lit(), []);
  },

  'Alle Kästchen im Raster sind gleich breit, auch am Taktanfang': async (page) => {
    await page.evaluate(() => {
      const { current } = JSON.parse(localStorage.getItem('webaudiotool.songs.v1'));
      const kick = Array.from({ length: 128 }, (_, i) => (i % 4 ? 0 : 1));
      const song = JSON.stringify({
        tempo: 150, songBars: 16, nextId: 4, sections: [], clips: [], tracks: [{ id: 'e1', name: 'Ebene 1' }],
        bausteine: {
          offen: { name: 'Offen', color: '#4da3ff', steps: 128, instruments: ['kick', 'hoover'], pattern: { kick }, notes: [{ s: 0, p: 0, len: 1, sound: 'hoover' }] },
          lang: { name: 'Lang', color: '#ff4d6d', steps: 128, instruments: ['kick'], pattern: { kick } },
        },
      });
      window.addEventListener('pagehide', () => localStorage.setItem(`webaudiotool.song.${current}`, song));
    });
    await page.reload();
    await page.waitForSelector('#library [data-id="offen"] canvas');
    await page.click('#library [data-id="offen"] canvas');
    await page.waitForSelector('.ed-notes .cell');
    await scrolled(page);

    // Jede Zeile mit Steps: gleich breite Spalten, zwischen den Takten etwas mehr Luft, und alles genau unter dem Drum-Raster.
    const check = async (sel, length) => {
      const boxes = (q) => page.$$eval(q, (all) => all.map((c) => { const r = c.getBoundingClientRect(); return [r.left, r.width]; }));
      const cells = await boxes(sel), drums = await boxes('.ed-drums .ed-row:nth-last-child(2) .cell');
      assert.equal(cells.length, length, `${sel}: falsche Anzahl`);
      const wrong = cells.flatMap(([, w], s) => (Math.abs(w - cells[1][1]) > 0.1 ? [`${s + 1}: ${w} statt ${cells[1][1]}`] : []));
      assert.deepEqual(wrong, [], `${sel}: Kästchen sind verschieden breit`);
      for (const [s, [left, w]] of cells.entries()) {
        assert.ok(Math.abs(left - drums[s][0]) < 0.5, `${sel}: Step ${s + 1} steht nicht unter dem Raster`);
        if (!s) continue;
        const gap = left - cells[s - 1][0] - w;
        assert.ok(Math.abs(gap - (s % 16 ? 3 : 9)) < 0.1, `${sel}: vor Step ${s + 1} sind ${gap} Pixel Luft`);
      }
    };
    for (const steps of [32, 64, 128]) {
      await page.select('.ed-len select', String(steps));
      for (const sel of ['.ed-drums .ed-row:nth-last-child(2) .cell', '.ed-notes .ed-row:nth-child(3) .cell', '.ed-notes .level', '.ed-drums .ed-num']) await check(sel, steps);
    }
    await page.click('.ed-tune[data-sound="kick"]');
    await check('.tune-hit:not(.tune-whole)', 128);
    await page.click('.ed-fx');
    await scrolled(page);
    await page.click('[data-fx="volume"] .fx-curve-btn');
    await check('.fx-curve-cell', 128);

    // Mithören darüber richtet sich nach denselben Spalten.
    await page.$eval('.ed-along', (el) => el.scrollIntoView()); // das Raster ist für die Effekte nach oben gerückt
    await page.click('.ed-along');
    await page.select('.along-add', 'lang');
    await scrolled(page);
    const off = await page.evaluate(() => {
      const canvas = document.querySelector('.along-row canvas'), r = canvas.getBoundingClientRect(), k = canvas.width / r.width;
      const ctx = canvas.getContext('2d');
      const red = (x) => { const [a, b] = ctx.getImageData(Math.round((x - r.left) * k), canvas.height / 2, 1, 1).data; return a > 200 && b < 120; };
      return [...document.querySelectorAll('.ed-drums .ed-row:nth-last-child(2) .cell')].flatMap((c, s) => {
        const b = c.getBoundingClientRect();
        return [b.left + 2, b.right - 2].every((x) => red(x) === (s % 4 === 0)) ? [] : [s + 1];
      });
    });
    assert.deepEqual(off, [], 'Mithören ist gegen das Raster verschoben');
  },

  'Im Baustein auf eine Stelle klicken: ab dort anhören, und beim Abspielen dorthin springen': async (page) => {
    await page.evaluate(() => {
      const { current } = JSON.parse(localStorage.getItem('webaudiotool.songs.v1'));
      const song = JSON.stringify({
        tempo: 150, songBars: 16, nextId: 4, sections: [], clips: [], tracks: [{ id: 'e1', name: 'Ebene 1' }],
        bausteine: {
          lang: { name: 'Lang', color: '#ff4d6d', steps: 256, instruments: ['kick', 'hoover'], pattern: {}, notes: [{ s: 0, p: 0, len: 256, sound: 'hoover' }] },
          kombi: { name: 'Kombi', color: '#4da3ff', steps: 256, instruments: [], pattern: {}, children: [{ baustein: 'lang', start: 0, lane: 0 }] },
        },
      });
      window.addEventListener('pagehide', () => localStorage.setItem(`webaudiotool.song.${current}`, song));
    });
    await page.reload();
    await page.waitForSelector('#library [data-id="lang"] canvas');
    const before = await saved(page);
    await page.click('#library [data-id="lang"] canvas');
    await page.waitForSelector('.ed-drums .cell');
    await scrolled(page);
    const num = (s) => `.ed-drums .ed-num[data-s="${s}"]`;
    const now = () => page.$eval('.ed-drums .ed-row:not(.ed-numbers)', (row) => [...row.querySelectorAll('.cell')].findIndex((c) => c.classList.contains('now')));
    const isAt = async (from, what) => {
      await page.waitForFunction(() => document.querySelector('.ed-drums .cell.now'));
      const s = await now();
      assert.ok(s >= from && s < from + 16, `${what}: spielt bei Step ${s} statt ab ${from}`);
    };
    assert.equal(await text(page, '.ed-play'), '► Anhören');
    assert.equal(await page.$('.ed-start'), null);

    // Mitten im Beat geklickt: rastet auf ihn ein. Die Linie steht genau vor dem Kästchen, in beiden Rastern von oben bis unten.
    await page.click(num(130));
    assert.equal(await text(page, '.ed-play'), '► Ab Takt 9');
    const off = await page.evaluate(() => ['.ed-drums', '.ed-notes'].map((g) => {
      const grid = document.querySelector(g), line = grid.querySelector('.ed-start').getBoundingClientRect(), box = grid.getBoundingClientRect();
      const cell = grid.querySelector('.ed-row:not(.ed-numbers, .ed-reach)').querySelectorAll('.cell')[128].getBoundingClientRect();
      return Math.abs(line.right - cell.left) < 3 && Math.abs(line.height - box.height) < 1;
    }));
    assert.deepEqual(off, [true, true], 'die Startlinie steht falsch');

    // Der Ton hat acht Takte früher angefangen und klingt trotzdem. Nach dem Stoppen bleibt der Startpunkt.
    await hears(page, 'ab Takt 9', () => page.click('.ed-play'));
    await isAt(128, 'Anhören');
    await page.click(num(32));
    await wait(200);
    await isAt(32, 'Sprung zurück');
    assert.equal(await text(page, '.ed-play'), '■ Stopp');
    await page.click(num(252));
    await page.waitForFunction(() => [...document.querySelectorAll('.ed-drums .ed-row:not(.ed-numbers) .cell')].slice(0, 16).some((c) => c.classList.contains('now')), { timeout: 4000 })
      .catch(() => assert.fail('nach dem Ende geht es nicht von vorn weiter'));
    await page.click('.ed-play');
    assert.equal(await text(page, '.ed-play'), '► Ab Takt 16 · Beat 4');

    // Mit Strg auf einzelne Steps, Klick auf die 1: wieder ganz normal.
    await page.keyboard.down('Control');
    await page.click(num(130));
    await page.keyboard.up('Control');
    assert.ok(await page.$(`${num(130)} .ed-start`), 'Strg rastet nicht auf Steps ein');
    await page.click(num(0));
    assert.equal(await text(page, '.ed-play'), '► Anhören');

    assert.deepEqual(await saved(page), before, 'der Startpunkt hat den Song verändert');

    // Kürzer gemacht, liegt der Startpunkt dahinter: von vorn.
    await page.click(num(128));
    await page.select('.ed-len select', '64');
    assert.equal(await text(page, '.ed-play'), '► Anhören');
    await ctrl(page, 'z');

    // Ein Baustein nur aus Bausteinen hat sein eigenes Lineal.
    await page.$eval('#library [data-id="kombi"] canvas', (el) => el.scrollIntoView({ block: 'center' }));
    await scrolled(page);
    await page.click('#library [data-id="kombi"] canvas');
    await scrolled(page);
    assert.equal(await text(page, '.ed-play'), '► Anhören');
    const ruler = await (await page.$('.kb-ruler')).boundingBox();
    await page.mouse.click(ruler.x + ruler.width * 0.505, ruler.y + 8);
    assert.equal(await text(page, '.ed-play'), '► Ab Takt 9');
    await page.click('.ed-play');
    await page.waitForFunction(() => !document.querySelector('.kb-head').hidden);
    const head = () => page.$eval('.kb-head', (el) => parseFloat(el.style.left));
    assert.ok(await head() >= 50 && await head() < 57, `die Kombi spielt bei ${await head()} %`);
    await page.click('.ed-play');
  },

  'Einzelne Takte im Baustein loopen: anklicken, ziehen, ausschalten': async (page) => {
    await page.evaluate(() => {
      const { current } = JSON.parse(localStorage.getItem('webaudiotool.songs.v1'));
      const song = JSON.stringify({
        tempo: 240, songBars: 16, nextId: 4, sections: [], clips: [], tracks: [{ id: 'e1', name: 'Ebene 1' }],
        bausteine: {
          lang: { name: 'Lang', color: '#ff4d6d', steps: 128, instruments: ['kick', 'hoover'], pattern: { kick: [1] }, notes: [{ s: 0, p: 0, len: 128, sound: 'hoover' }] },
          kurz: { name: 'Kurz', color: '#06d6a0', steps: 16, instruments: ['kick'], pattern: { kick: [1] } },
          kombi: { name: 'Kombi', color: '#4da3ff', steps: 128, instruments: [], pattern: {}, children: [{ baustein: 'lang', start: 0, lane: 0 }] },
        },
      });
      window.addEventListener('pagehide', () => localStorage.setItem(`webaudiotool.song.${current}`, song));
    });
    await page.reload();
    await page.waitForSelector('#library [data-id="lang"] canvas');
    const before = await saved(page);
    await page.setViewport({ width: 2000, height: 1000 }); // so breit, dass acht Takte ohne Scrollen passen
    const open = async (id) => {
      await page.$eval(`#library [data-id="${id}"] canvas`, (el) => el.scrollIntoView({ block: 'center' }));
      await scrolled(page);
      await page.click(`#library [data-id="${id}"] canvas`);
      await scrolled(page);
    };
    await open('lang');
    const play = () => text(page, '.ed-play');
    const on = () => page.$$eval('.ed-loop-bar.on', (els) => els.map((el) => Number(el.textContent)));
    const bar = async (n) => {
      const r = await (await page.$(`.ed-loop-bar:nth-child(${n})`)).boundingBox();
      return [r.x + r.width / 2, r.y + r.height / 2];
    };
    const click = async (n) => page.mouse.click(...await bar(n));
    const drag = async (a, b) => {
      await page.mouse.move(...await bar(a));
      await page.mouse.down();
      await page.mouse.move(...await bar(b), { steps: 4 });
      await page.mouse.up();
    };
    // Takte (ab 1), die in dieser Zeit zu sehen sind. Bei 240 BPM dauert einer eine Sekunde.
    const barsIn = (ms) => page.evaluate(async (time) => {
      const seen = new Set(), cells = [...document.querySelectorAll('.ed-drums .ed-row:not(.ed-numbers)')][0].querySelectorAll('.cell');
      for (const end = performance.now() + time; performance.now() < end;) {
        const i = [...cells].findIndex((c) => c.classList.contains('now'));
        if (i >= 0) seen.add(Math.floor(i / 16) + 1);
        await new Promise((r) => setTimeout(r, 20));
      }
      return [...seen].sort();
    }, ms);

    // Jedes Feld liegt über seinem Takt, und dunkel ist genau, was nicht läuft.
    await click(3);
    assert.deepEqual(await on(), [3]);
    assert.equal(await play(), '► Takt 3');
    const off = await page.evaluate(() => {
      const box = (el) => el.getBoundingClientRect();
      const bad = [], near = (a, b, what) => { if (Math.abs(a - b) > 4) bad.push(`${what}: ${a} statt ${b}`); };
      for (const g of ['.ed-drums', '.ed-notes']) {
        const cells = document.querySelector(g).querySelector('.ed-row:not(.ed-numbers, .ed-reach)').querySelectorAll('.cell');
        document.querySelectorAll('.ed-loop-bar').forEach((el, i) => { near(box(el).left, box(cells[i * 16]).left, `${g} Takt ${i + 1} links`); near(box(el).right, box(cells[i * 16 + 15]).right, `${g} Takt ${i + 1} rechts`); });
        const [a, b] = document.querySelector(g).querySelectorAll('.ed-shade');
        near(box(a).left, box(cells[0]).left, 'dunkel ab'); near(box(a).right, box(cells[31]).right, 'dunkel bis');
        near(box(b).left, box(cells[48]).left, 'danach ab'); near(box(b).right, box(cells[127]).right, 'danach bis');
      }
      return bad;
    });
    assert.deepEqual(off, [], 'Leiste oder Abdunklung ist gegen das Raster verschoben');

    // Der Ton hat zwei Takte früher angefangen und ist trotzdem zu hören. Es läuft nur dieser Takt, auch nach der ersten Runde.
    await hears(page, 'Takt 3 im Loop', () => page.click('.ed-play'));
    assert.deepEqual(await barsIn(2300), [3]);
    // Beim Laufen mehrere wählen: springt hin. Ausschalten: läuft einfach weiter.
    await drag(6, 5);
    assert.deepEqual(await on(), [5, 6]);
    await wait(200);
    assert.deepEqual(await barsIn(2500), [5, 6]);
    await click(5);
    await wait(200);
    await page.click('.ed-loop-off');
    assert.deepEqual(await on(), []);
    assert.ok((await barsIn(1800)).includes(6), 'nach dem Ausschalten geht es nicht weiter');
    await page.click('.ed-play');
    assert.equal(await play(), '► Anhören');
    assert.equal(await page.$('.ed-shade'), null);

    // Mit Shift erweitern, noch ein Klick auf einen einzelnen: aus. Alle Takte sind dasselbe wie kein Loop.
    await click(1);
    await page.keyboard.down('Shift');
    await click(5);
    await page.keyboard.up('Shift');
    assert.equal(await play(), '► Takt 1–5');
    await click(2);
    await click(2);
    assert.deepEqual(await on(), []);
    await drag(1, 8);
    assert.deepEqual(await on(), []);

    // Zahlen über dem Raster: innerhalb bleibt der Loop, außerhalb geht er aus.
    await drag(2, 4);
    await page.click('.ed-drums .ed-num[data-s="32"]');
    assert.deepEqual(await on(), [2, 3, 4]);
    assert.equal(await play(), '► Ab Takt 3');
    await page.click('.ed-drums .ed-num[data-s="96"]');
    assert.deepEqual(await on(), []);
    assert.equal(await play(), '► Ab Takt 7');
    assert.deepEqual(await saved(page), before, 'der Loop hat den Song verändert');

    // Kürzer gemacht, fällt weg, was es nicht mehr gibt.
    await click(7);
    await page.select('.ed-len select', '64');
    assert.deepEqual(await on(), []);
    assert.equal(await play(), '► Anhören');
    await ctrl(page, 'z');

    // Nur ein Takt: nichts auszuwählen. Ein Baustein aus Bausteinen kann es auch.
    await open('kurz');
    assert.equal(await page.$eval('.ed-loop', (el) => el.offsetParent === null), true);
    await open('kombi');
    await click(5);
    assert.equal(await page.$$eval('.kb-ruler .ed-shade', (els) => els.length), 2);
    await page.click('.ed-play');
    await page.waitForFunction(() => !document.querySelector('.kb-head').hidden);
    await wait(1200);
    const at = await page.$eval('.kb-head', (el) => parseFloat(el.style.left));
    assert.ok(at >= 50 && at < 62.5, `die Kombi spielt bei ${at} %`);
    await page.click('.ed-play');
  },

  'Geloopte Takte: lange Töne klingen jede Runde gleich, und Mitgehörtes bleibt bei seinen Takten': async (page) => {
    const got = await page.evaluate(async () => {
      const { Player } = await import('./js/player.js');
      const { normalize, resolveAll } = await import('./js/data.js');
      const song = { tempo: 150, clips: [], bausteine: {
        a: normalize({ steps: 64, notes: [{ s: 0, p: 0, len: 64, sound: 'acid' }], pattern: { clap: Array.from({ length: 64 }, (_, i) => (i === 50 ? 1 : 0)) } }),
        b: normalize({ steps: 128, pattern: { kick: Array.from({ length: 128 }, (_, i) => (i === 52 || i === 116 ? 1 : 0)) } }),
        c: normalize({ steps: 16, pattern: { hat: [1] } }),
      } };
      resolveAll(song);
      const ctx = { currentTime: 0 };
      let played = [];
      const sound = {
        ctx, ensure: () => ctx, prepareNote() {}, silence() {},
        play: (id, t, v, tune, fx, until, skip) => { if (!skip) played.push([id, t]); }, // mit skip ist es nur der Rest von einem früheren Schlag
        playNote: (id, p, dur, t, v, tune, fx, until) => played.push([id, t, Math.min(dur, until - t)]),
      };
      const player = new Player(sound, song);
      let loop = { from: 48, to: 64 };
      player.bausteinLoop = () => loop;
      player.along = () => ['b', 'c'];
      const run = (steps) => { for (const end = ctx.currentTime + steps * player.secPerStep; ctx.currentTime < end; ctx.currentTime += 0.01) player._tick(); };
      const heard = () => {
        const { startTime, secPerStep } = player;
        const out = played.map(([id, t, len]) => [id, Math.round((t - startTime) / secPerStep), ...(len === undefined ? [] : [Math.round(len / secPerStep)])]);
        return out.sort((x, y) => x[1] - y[1] || (x[0] < y[0] ? -1 : 1));
      };
      // Startpunkt mitten im letzten Takt: Dort geht es nur beim ersten Mal los.
      player.playBaustein('a', 56);
      clearInterval(player._timer);
      run(38);
      const round = heard();
      // Ausgeschaltet: Der Ton hört am Ende der Takte auf und klingt genau dort weiter.
      loop = { from: 16, to: 32 };
      player.stop();
      played = [];
      player.playBaustein('a');
      clearInterval(player._timer);
      run(8);
      loop = null;
      run(12);
      const off = heard().filter(([id]) => id === 'acid');
      // Vorspielen: einmal diese Takte, dann Schluss.
      loop = { from: 16, to: 32 };
      player.stop();
      player.playBaustein('a', 0, true);
      clearInterval(player._timer);
      run(20);
      return { round, off, once: player.mode };
    });
    assert.deepEqual(got.round, [
      ['acid', 0, 8],
      ['acid', 8, 16], ['hat', 8], ['clap', 10], ['kick', 12],
      ['acid', 24, 16], ['hat', 24], ['clap', 26], ['kick', 28],
    ]);
    assert.deepEqual(got.off, [['acid', 0, 16], ['acid', 16, 32]]);
    assert.equal(got.once, null);
  },

  'Springen im Baustein hält Mitgehörtes im Takt und legt nichts doppelt übereinander': async (page) => {
    const got = await page.evaluate(async () => {
      const { Player } = await import('./js/player.js');
      const { normalize, resolveAll } = await import('./js/data.js');
      const song = { tempo: 150, clips: [], bausteine: {
        a: normalize({ steps: 16, notes: [{ s: 0, p: 0, len: 16, sound: 'acid' }] }),
        b: normalize({ steps: 64, pattern: { kick: Array.from({ length: 64 }, (_, i) => (i === 40 ? 1 : 0)) } }),
      } };
      resolveAll(song);
      const ctx = { currentTime: 0 }, played = [], silenced = [];
      const sound = {
        ctx, ensure: () => ctx, prepareNote() {}, silence(o) { silenced.push(o); },
        play: (id, t) => played.push([id, t]), playNote(id, p, dur, t) { played.push([id, t, dur, this.owner]); },
      };
      const player = new Player(sound, song);
      player.along = () => ['b'];
      const run = (sec) => { for (const end = ctx.currentTime + sec; ctx.currentTime < end; ctx.currentTime += 0.01) player._tick(); };
      player.playBaustein('a');
      clearInterval(player._timer);
      run(player.secPerStep * 34); // dritte Runde, Step 2
      const { owner } = Object.fromEntries(played.map(([id, , , o]) => [id, { owner: o }])).acid;
      played.length = 0;
      player.jumpBaustein(4);
      clearInterval(player._timer);
      const { startTime } = player;
      run(player.secPerStep * 6);
      player.stop();
      const step = (t) => Math.round((t - startTime) / player.secPerStep);
      return { played: played.map(([id, t, dur]) => [id, step(t), dur ? Math.round(dur / player.secPerStep) : null]), silenced: silenced.includes(owner) && silenced.includes('b') };
    });
    // Rest vom Ton (12 von 16 Steps), und die mitgehörte Kick auf Step 40 kommt vier Steps nach dem Sprung auf Step 36.
    assert.deepEqual(got, { played: [['acid', 0, 12], ['kick', 4, null]], silenced: true });
  },

  'Mitgehörte Bausteine bleiben bei jeder Länge im Takt': async (page) => {
    const wrong = await page.evaluate(async () => {
      const { Player } = await import('./js/player.js');
      const { normalize, resolveAll } = await import('./js/data.js');
      const bad = [];
      for (const steps of [4, 12, 16, 64]) {
        for (const other of [4, 12, 16, 64]) {
          const song = { tempo: 150, clips: [], bausteine: {
            a: normalize({ steps, pattern: { clap: [1] } }),
            b: normalize({ steps: other, pattern: { kick: [1] }, notes: [{ s: 2, p: 0, len: 1, sound: 'acid' }] }),
          } };
          resolveAll(song);
          const got = { clap: [], kick: [], acid: [] };
          const player = new Player({ play: (id, t) => got[id].push(t), playNote: (id, p, dur, t) => got[id].push(t) }, song);
          player.mode = 'baustein';
          player.bausteinId = 'a';
          player.along = (id) => (id === 'a' ? ['b'] : []);
          for (let step = 0; step < 192; step++) player._schedule(step, step * player.secPerStep);
          const want = { clap: [steps, 0], kick: [other, 0], acid: [other, 2] };
          for (const [id, [every, off]] of Object.entries(want)) {
            const times = got[id].map((t) => Math.round(t / player.secPerStep));
            if (times.length !== 192 / every || times.some((t, i) => t !== i * every + off)) bad.push(`${id} bei ${steps} und ${other}: ${times}`);
          }
        }
      }
      return bad;
    });
    assert.deepEqual(wrong, []);
  },

  'Baustein auf der Karte duplizieren': async (page) => {
    const cards = () => page.$$eval('#library .card[data-id]', (all) => all.map((c) => ({
      id: c.dataset.id, name: c.querySelector('.card-name').textContent, color: c.style.getPropertyValue('--c'),
    })));
    const dup = (id) => page.click(`#library [data-id="${id}"] .card-dup`);
    const before = await cards();
    const from = before[0];

    // Die Kopie liegt direkt neben dem Original, hat eine eigene Farbe, und der Editor bleibt zu.
    await dup(from.id);
    let now = await cards();
    const copy = now[1];
    assert.equal(copy.name, `${from.name} Kopie`);
    assert.notEqual(copy.color, from.color, 'die Kopie hat dieselbe Farbe');
    assert.deepEqual(now.filter((c) => c.id !== copy.id), before, 'die anderen Karten haben sich verändert');
    assert.ok(await page.$eval('#editor', (el) => el.hidden), 'der Editor ist aufgegangen');
    const { name: n1, color: c1, ...original } = (await saved(page)).bausteine[from.id];
    const { name: n2, color: c2, ...copied } = (await saved(page)).bausteine[copy.id];
    assert.deepEqual(copied, original, 'in der Kopie ist etwas anderes drin');
    await hears(page, 'Kopie', () => page.click(`#library [data-id="${copy.id}"] .card-play`));
    await page.click(`#library [data-id="${copy.id}"] .card-play`);

    // Kopie einer Kopie: der Name bleibt kurz und eindeutig. Ein angefangenes Umbenennen geht nicht verloren.
    await page.click(`#library [data-id="${before[1].id}"] .card-pen`);
    await page.keyboard.type('Neuer Name');
    await dup(copy.id);
    now = await cards();
    assert.equal(now[2].name, `${from.name} Kopie 2`);
    assert.equal(now.find((c) => c.id === before[1].id).name, 'Neuer Name');

    // Eigenständig: ein Schlag in der Kopie ändert das Original nicht.
    await page.click(`#library [data-id="${copy.id}"] .card-curve`);
    await page.waitForSelector('.ed-drums .cell');
    await scrolled(page);
    await page.click('.ed-drums .cell:not(.on)');
    const { bausteine } = await saved(page);
    assert.notDeepEqual(bausteine[copy.id].pattern, original.pattern, 'der Schlag ist nicht in der Kopie');
    assert.deepEqual(bausteine[from.id].pattern, original.pattern, 'das Original hat sich mitverändert');

    await page.reload();
    await page.waitForSelector('#library .card[data-id]');
    assert.deepEqual(await cards(), now, 'nach dem Neuladen anders');
  },

  'Baustein auf der Karte löschen': async (page) => {
    const ids = () => page.$$eval('#library .card[data-id]', (all) => all.map((c) => c.dataset.id));
    const asking = () => page.$$eval('.card-ask', (all) => all.length);
    const bin = (id) => page.click(`#library [data-id="${id}"] .card-bin`);
    const before = await ids();
    const used = await page.$$eval('#library .card[data-id]', (all) => all
      .findLast((c) => /[1-9]\d*× im Song/.test(c.querySelector('.card-meta').textContent)).dataset.id);

    // Abbrechen, Esc und ein Klick daneben löschen nichts. Der Editor bleibt dabei zu.
    await bin(used);
    assert.match(await text(page, '.card-ask'), /Wirklich löschen\?.*× im Song/);
    await press(page, 'Abbrechen', '.card-ask');
    assert.equal(await asking(), 0, 'Abbrechen schließt die Nachfrage nicht');
    await bin(used);
    await page.keyboard.press('Escape');
    assert.equal(await asking(), 0, 'Esc schließt die Nachfrage nicht');
    await bin(used);
    await page.click('.library-head h2');
    assert.equal(await asking(), 0, 'Klick daneben schließt die Nachfrage nicht');
    // Doppelklick auf die Mülltonne darf nicht schon löschen.
    await page.click(`#library [data-id="${used}"] .card-bin`, { count: 2 });
    assert.deepEqual(await ids(), before, 'ohne Bestätigung gelöscht');
    assert.ok(await page.$eval('#editor', (el) => el.hidden), 'der Editor ist aufgegangen');

    await press(page, 'Löschen', '.card-ask');
    assert.deepEqual(await ids(), before.filter((id) => id !== used));

    // Mitten im Umbenennen einer anderen Karte, und der gelöschte Baustein ist gerade offen.
    const [other, open] = (await ids()).slice(-2); // der Anfang des Songs bleibt hörbar
    await page.click(`#library [data-id="${open}"] .card-curve`);
    await page.waitForFunction(() => !document.querySelector('#editor').hidden);
    await scrolled(page);
    await page.click(`#library [data-id="${other}"] .card-pen`);
    await page.keyboard.type('Neuer Name');
    await bin(open);
    await press(page, 'Löschen', '.card-ask');
    assert.ok(await page.$eval('#editor', (el) => el.hidden), 'der Editor zeigt noch den gelöschten Baustein');
    assert.match(await text(page, `#library [data-id="${other}"] .card-name`), /Neuer Name/);

    await wait(500); // gespeichert wird kurz danach
    await page.reload();
    await page.waitForSelector('#library .card[data-id]');
    assert.deepEqual(await ids(), before.filter((id) => id !== used && id !== open), 'nach dem Neuladen wieder da');
    await hears(page, 'Song nach dem Löschen', () => page.click('#play'));
  },

  'Synths sind sortiert, und jeder passt zu kurzen und langen Tönen': async (page) => {
    await press(page, 'Synths', '#sound-tabs');
    const heads = await page.$$eval('#sound-list .sound-group', (all) => all.map((h) => {
      let cards = 0;
      for (let el = h.nextElementSibling; el?.matches('.sound-card'); el = el.nextElementSibling) cards++;
      return cards;
    }));
    assert.equal(heads.length, 4, 'es fehlen Überschriften');
    assert.ok(heads.every((n) => n >= 3), `Karten pro Überschrift: ${heads}`);

    // Jeden Synth ohne Lautsprecher ausrechnen: hörbar, nicht viel zu laut, und nach dem Loslassen wieder still.
    const { missing, bad } = await page.evaluate(async () => {
      const { Sound } = await import('./js/sounds.js');
      const { SYNTHS } = await import('./js/instruments.js');
      await (await import('./js/piano.js')).pianoLoaded; // sonst wechselt das Piano mittendrin von der Vertretung zur Aufnahme
      const { loudest } = await import('./js/dsp.js');
      const all = SYNTHS.filter((s) => s.type === 'synth' && !s.cat), bad = [];
      for (const { id } of all) {
        for (const [p, dur] of [[0, 0.09], [-12, 0.4], [12, 0.4], [0, 1.5]]) {
          const s = new Sound();
          s._setup(new OfflineAudioContext(1, 44100 * 5, 44100));
          s.playNote(id, p, dur, 0);
          const d = (await s.ctx.startRendering()).getChannelData(0);
          const loud = loudest(d, 44100), rest = loudest(d.slice(-4410), 44100);
          if (!(loud > 0.04 && loud < 0.36 && rest < 0.002)) bad.push(`${id} ${p}/${dur}: ${loud.toFixed(3)}, danach ${rest.toFixed(4)}`);
        }
      }
      return { bad, missing: all.filter((s) => !document.querySelector(`#sound-list [data-id="${s.id}"]`)).map((s) => s.id) };
    });
    assert.deepEqual(missing, [], 'diese Synths fehlen in der Bibliothek');
    assert.deepEqual(bad, [], 'zu leise, zu laut oder hört nicht auf');
  },

  'Baukästen klingen und speichern': async (page) => {
    for (const tab of ['Kicks', 'Snares', 'Claps', 'Hi-Hats', 'Percussion', 'Bässe', 'Synths']) {
      await press(page, tab, '#sound-tabs');
      await press(page, 'selbst bauen', '#sound-list');
      await hears(page, `Baukasten ${tab}`, () => page.click('.kit-once'));
      await page.click('#kit .kit-store');
      await page.waitForFunction(() => !document.querySelector('#kit').open);
      await hears(page, `Gespeicherter Sound aus ${tab}`, () => page.click('#sound-list .sound-card .card-title'));
    }
  },

  'Abgeschnittenes Ende im Baukasten ausfaden, ohne Knacken': async (page) => {
    const drag = async (sel, dx) => {
      const r = await (await page.$(sel)).boundingBox();
      const x = r.x + r.width / 2, y = r.y + 10; // oben, in der Mitte läge bei Kicks der Punkt „Länge“
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + dx, y, { steps: 5 });
      await page.mouse.up();
      await page.evaluate(() => new Promise(requestAnimationFrame));
    };
    const value = (sel) => page.$eval(sel, (el) => Number(el.getAttribute('aria-valuenow')));
    const hidden = () => page.$eval('.kit-fade', (el) => getComputedStyle(el).display === 'none');
    const END = '.kit-grip.end', FADE = '.kit-fade';
    for (const tab of ['Kicks', 'Snares', 'Claps', 'Hi-Hats', 'Percussion', 'Bässe', 'Synths']) {
      await press(page, tab, '#sound-tabs');
      await press(page, 'selbst bauen', '#sound-list');
      assert.ok(await hidden(), `${tab}: Punkt ohne Schnitt`);
      const { left, right } = await page.evaluate(() => {
        const x = (s) => { const r = document.querySelector(s).getBoundingClientRect(); return r.x + r.width / 2; };
        return { left: x('.kit-grip.start'), right: x('.kit-grip.end') };
      });
      await drag(END, (left - right) * 0.4);
      assert.ok(!await hidden(), `${tab}: kein Punkt am Schnitt`);
      assert.equal(await value(FADE), 0, `${tab}: der Schnitt soll erst einmal hart sein`);
      await drag(FADE, -30);
      const fade = await value(FADE);
      assert.ok(fade > 3, `${tab}: Fade ${fade} ms`);
      await page.keyboard.press('ArrowLeft');
      await page.waitForFunction((v) => Number(document.querySelector('.kit-fade').getAttribute('aria-valuenow')) === v, {}, fade + 1);
      await hears(page, `Fade ${tab}`, () => page.click('.kit-once'));
      await page.click('#kit .kit-store');
      await page.waitForFunction(() => !document.querySelector('#kit').open);
      const lib = await page.evaluate(() => JSON.parse(localStorage.getItem('webaudiotool.sounds.v1')));
      assert.ok(lib.some((s) => s.params?.fadeOut === fade + 1), `${tab}: Fade nicht gespeichert`);
    }
    // Umbauen zeigt den Fade wieder. Ein Doppelklick nimmt ihn weg, „Ganzer Sound“ auch den Schnitt.
    await press(page, 'Edit', '#sound-list');
    assert.ok(await value(FADE) > 3);
    await page.click(FADE, { count: 2 });
    await page.waitForFunction(() => document.querySelector('.kit-fade').getAttribute('aria-valuenow') === '0');
    await page.click('.kit-uncut');
    await page.waitForFunction(() => document.querySelector('.kit-fade').hidden);
    await page.click('.kit-close');

    // Gabors Kick: mitten in der lauten Welle geschnitten. Gemessen werden die Höhen direkt am Schnitt, das ist der Knack.
    const { hard, soft, same } = await page.evaluate(async () => {
      const { cleanParams, renderKit, renderWhole } = await import('./js/kits.js');
      const { biquad } = await import('./js/dsp.js');
      const rate = 44100, base = { start: 1222, fall: 205, tone: 66, len: 590, click: 40, drive: 38, bite: 32, bright: 60, rumble: 39, to: 264 };
      const make = (more) => renderKit('kick', cleanParams('kick', { ...base, ...more }), rate).data;
      const snap = (d) => {
        const hp = [0, 1].map(() => biquad('highpass', 1000, 0.7, rate));
        let max = 0;
        for (let i = 0; i < d.length + 900; i++) { const v = hp[1](hp[0](d[i] || 0)); if (i >= d.length - 20) max = Math.max(max, Math.abs(v)); }
        return max;
      };
      // Ohne Fade bleibt jeder gespeicherte Sound, wie er war: 5 ms gerade heruntergezogen.
      const old = renderWhole('kick', cleanParams('kick', base), rate).data.slice(0, Math.round(0.264 * rate)), now = make();
      const n = Math.round(0.005 * rate);
      for (let i = 0; i < n; i++) old[old.length - 1 - i] *= i / n;
      return { hard: snap(now), soft: snap(make({ fadeOut: 20 })), same: old.length === now.length && old.every((v, i) => v === now[i]) };
    });
    assert.ok(same, 'Schnitt ohne Fade klingt anders als früher');
    assert.ok(soft < hard / 10, `Knack mit Fade ${soft}, ohne ${hard}`);
  },

  'Dreck-Länge nimmt der Kick das Schnarren am Ende': async (page) => {
    await press(page, 'Kicks', '#sound-tabs');
    await press(page, 'selbst bauen', '#sound-list');
    const KNOB = 'input[aria-label="Dreck: Dreck-Länge"]';
    assert.equal(await page.$eval(KNOB, (el) => el.getAttribute('aria-valuetext')), 'ganze Kick', 'ohne Zutun bleibt alles, wie es war');
    await page.focus(KNOB);
    for (let i = 0; i < 40; i++) await page.keyboard.press('ArrowLeft');
    await hears(page, 'Kick mit kurzem Dreck', () => page.click('.kit-once'));
    await page.click('#kit .kit-store');
    await page.waitForFunction(() => !document.querySelector('#kit').open);
    const lib = await page.evaluate(() => JSON.parse(localStorage.getItem('webaudiotool.sounds.v1')));
    assert.ok(lib[0].params.dirtLen > 100 && lib[0].params.dirtLen < 300, `Dreck-Länge ${lib[0].params.dirtLen}`);

    // Gabors Kick. Schnarren: Obertöne von 300 bis 800 Hz, gemessen im Anschlag und hinten.
    const { before, after, same } = await page.evaluate(async () => {
      const { cleanParams, renderKit } = await import('./js/kits.js');
      const { biquad } = await import('./js/dsp.js');
      const rate = 44100, old = { start: 1222, fall: 205, tone: 66, len: 590, click: 40, drive: 38, bite: 32, bright: 60, rumble: 39 };
      const make = (more) => renderKit('kick', cleanParams('kick', { ...old, ...more }), rate).data;
      const level = (d, lo, hi, from, to) => {
        const fs = [['highpass', lo], ['highpass', lo], ['lowpass', hi], ['lowpass', hi]].map(([type, hz]) => biquad(type, hz, 0.7, rate));
        let sum = 0;
        for (let i = 0; i < to * rate; i++) { const v = fs.reduce((x, f) => f(x), d[i]); if (i >= from * rate) sum += v * v; }
        return Math.sqrt(sum / ((to - from) * rate));
      };
      const all = (d) => ({ hit: level(d, 300, 800, 0, 0.06), tail: level(d, 300, 800, 0.16, 0.26), low: level(d, 30, 120, 0.16, 0.26) });
      const a = make(), b = make({ dirtLen: 600 });
      return { before: all(a), after: all(make({ dirtLen: 150 })), same: a.every((v, i) => v === b[i]) };
    });
    assert.ok(same);
    const close = (a, b) => Math.abs(a / b - 1) < 0.2;
    assert.ok(after.tail < before.tail / 5, `Schnarren vorher ${before.tail}, nachher ${after.tail}`);
    assert.ok(close(after.hit, before.hit) && close(after.low, before.low), `Anschlag oder Tiefe verändert: ${JSON.stringify({ before, after })}`);
  },

  'Kick: Halten, Klick-Höhe und Klick-Länge': async (page) => {
    await press(page, 'Kicks', '#sound-tabs');
    await press(page, 'selbst bauen', '#sound-list');
    const knob = (name) => `#kit input[aria-label="${name}"]`;
    const text = (name) => page.$eval(knob(name), (el) => el.getAttribute('aria-valuetext'));
    assert.deepEqual([await text('Schlag: Halten'), await text('Klick: Klick-Höhe'), await text('Klick: Klick-Länge')], ['0 %', '2500 Hz', '3 ms'], 'ohne Zutun bleibt alles, wie es war');
    for (const [name, key] of [['Schlag: Halten', 'ArrowRight'], ['Klick: Klick-Höhe', 'ArrowLeft'], ['Klick: Klick-Länge', 'ArrowRight']]) {
      await page.focus(knob(name));
      for (let i = 0; i < 25; i++) await page.keyboard.press(key);
    }
    await hears(page, 'Kick mit Halten und tiefem Klick', () => page.click('.kit-once'));
    await page.click('#kit .kit-store');
    await page.waitForFunction(() => !document.querySelector('#kit').open);
    const { hold, clickHz, clickLen } = await page.evaluate(() => JSON.parse(localStorage.getItem('webaudiotool.sounds.v1'))[0].params);
    assert.ok(hold === 25 && clickHz < 2000 && clickLen > 3, JSON.stringify({ hold, clickHz, clickLen }));

    const r = await page.evaluate(async () => {
      const { cleanParams, renderWhole } = await import('./js/kits.js');
      const { biquad } = await import('./js/dsp.js');
      const rate = 44100, old = { start: 260, fall: 70, tone: 50, len: 340, click: 60, drive: 5, bite: 0, bright: 70, rumble: 0 };
      const make = (more) => renderWhole('kick', cleanParams('kick', { ...old, ...more }), rate);
      const rms = (d, from, to) => { let sum = 0; for (let i = Math.round(from * rate); i < to * rate; i++) sum += d[i] ** 2; return Math.sqrt(sum / ((to - from) * rate)); };
      const hiss = (d) => { const hp = biquad('highpass', 5000, 0.7, rate); return rms(d.map(hp), 0, 0.02) / rms(d, 0, 0.02); };
      const keeps = (d) => rms(d, 0.12, 0.16) / rms(d, 0.04, 0.08);
      const a = make(), b = make({ hold: 0, clickHz: 2500, clickLen: 3 });
      const late = (c) => rms(c, 0.008, 0.02) / rms(c, 0, 0.004);
      return {
        same: a.data.every((v, i) => v === b.data[i]),
        keeps: [keeps(a.data), keeps(make({ hold: 50 }).data)],
        hiss: [hiss(a.parts.click), hiss(make({ clickHz: 800 }).parts.click)],
        late: [late(a.parts.click), late(make({ clickLen: 9 }).parts.click)],
      };
    });
    assert.ok(r.same);
    assert.ok(r.keeps[0] < 0.75 && r.keeps[1] > 0.95, `Halten hält nicht: ${r.keeps}`);
    assert.ok(r.hiss[1] < r.hiss[0] / 2, `tiefer Klick zischt noch: ${r.hiss}`);
    assert.ok(r.late[1] > r.late[0] * 2, `Klick-Länge ändert nichts: ${r.late}`);
  },

  // Je Sound-Art ein eigener Test, alle zusammen dauern länger als erlaubt.
  ...Object.fromEntries(['Kicks', 'Snares', 'Claps', 'Hi-Hats', 'Percussion', 'Bässe', 'Synths'].map((tab) => [`Jeder Startpunkt im Baukasten ist zu hören: ${tab}`, async (page) => {
    const silent = [];
    await press(page, tab, '#sound-tabs');
    await press(page, 'selbst bauen', '#sound-list');
    const names = await page.$$eval('.kit-presets button', (all) => all.map((b) => b.textContent));
    assert.ok(names.length >= 10, 'es fehlen Startpunkte');
    for (const i of names.keys()) {
      await page.evaluate((n) => { window.heard = 0; document.querySelectorAll('.kit-presets button')[n].click(); }, i);
      await page.waitForFunction((min) => window.heard > min, { timeout: 3000 }, LOUD).catch(() => silent.push(names[i]));
      await quiet(page, names[i]);
    }
    assert.deepEqual(silent, [], 'diese Startpunkte bleiben stumm');
  }])),

  'Aaah-Stimmen als Melodie setzen und im Baukasten verändern': async (page) => {
    await press(page, 'Neuer Baustein', '#library');
    await press(page, 'Synths', '#sound-tabs');
    await scrolled(page);
    await intoBaustein(page, 'syn_aaah');
    await page.waitForSelector('.ed-notes .cell');
    await scrolled(page);
    await page.click('.ed-notes .cell');
    await hears(page, 'Baustein mit Aaah-Stimmen', () => page.click('.ed-play'));
    await page.click('.ed-play');

    await press(page, 'selbst bauen', '#sound-list');
    await press(page, 'Aaah', '.kit-presets');
    const strength = await page.$('[aria-label="Stimme: Stärke"]');
    assert.equal(await strength.evaluate((el) => el.value), '100');
    await hears(page, 'Startpunkt Aaah', () => page.click('.kit-once'));

    // Hohe und tiefe Töne sind ähnlich laut, und jeder Regler der Stimme verändert den Klang.
    const { levels, same } = await page.evaluate(async () => {
      const { AAAH, cleanParams, renderKit } = await import('./js/kits.js');
      const { loudest } = await import('./js/dsp.js');
      const make = (more, pitch = 1) => renderKit('synth', cleanParams('synth', { ...AAAH, ...more }), 44100, pitch, 1, 0.4).data;
      const plain = make({});
      return {
        levels: [-12, -5, 0, 7, 12].map((p) => loudest(make({}, 2 ** (p / 12)), 44100)),
        same: ['voice', 'high', 'mouth', 'hall'].filter((key) => make({ [key]: 10 }).every((v, i) => Math.abs(v - (plain[i] || 0)) < 0.001)),
      };
    });
    assert.ok(Math.min(...levels) > 0.1 && Math.max(...levels) < 0.35, `ungleich laut: ${levels.map((v) => v.toFixed(2))}`);
    assert.deepEqual(same, [], 'diese Regler tun nichts');
  },

  'Rave-Aaah: echte Sängerinnen, richtig gestimmt, ohne Naht in langen Tönen': async (page) => {
    await press(page, 'Neuer Baustein', '#library');
    await press(page, 'Synths', '#sound-tabs');
    await scrolled(page);
    await intoBaustein(page, 'syn_rave_ah');
    await page.waitForSelector('.ed-notes .cell');
    await scrolled(page);
    await page.click('.ed-notes .cell');
    await hears(page, 'Baustein mit Rave-Aaah', () => page.click('.ed-play'));
    await page.click('.ed-play');

    const got = await page.evaluate(async () => {
      const { SINGERS_AH, SINGERS_UH, cleanParams, renderKit } = await import('./js/kits.js');
      const { haveSingers, singersLoaded } = await import('./js/singers.js');
      const { loudest } = await import('./js/dsp.js');
      await singersLoaded;
      const RATE = 44100;
      const make = (base, more, p = 0, dur = 0.5) => renderKit('synth', cleanParams('synth', { ...base, ...more }), RATE, 2 ** (p / 12), 1, dur).data;
      // Wie stark ist diese Tonhöhe drin? In kurzen Stücken gemessen, weil Stimmen zittern.
      const power = (d, hz) => {
        let sum = 0;
        for (let at = 4410; at + 2048 < 0.5 * RATE; at += 2048) {
          let re = 0, im = 0;
          for (let i = 0; i < 2048; i++) { const w = Math.sin((Math.PI * i) / 2048) ** 2 * d[at + i], x = (2 * Math.PI * hz * i) / RATE; re += w * Math.cos(x); im += w * Math.sin(x); }
          sum += re * re + im * im;
        }
        return sum;
      };
      const tuned = {}, levels = {};
      for (const [name, base] of [['ah', SINGERS_AH], ['uh', SINGERS_UH]]) for (const p of [-12, -5, 0, 3, 7, 12, 19]) {
        const d = make(base, { hall: 0, fat: 0, drive: 0 }, p), f = 440 * 2 ** (p / 12);
        // Mitte der Tonhöhe in Halbtönen. Beim Zittern pendelt sie darum herum.
        const at = [-2, -1.5, -1, -0.5, 0, 0.5, 1, 1.5, 2].map((s) => [s, power(d, f * 2 ** (s / 12))]);
        tuned[`${name} ${p}`] = at.reduce((sum, [s, v]) => sum + s * v, 0) / at.reduce((sum, [, v]) => sum + v, 0);
        levels[`${name} ${p}`] = loudest(make(base, {}, p), RATE);
      }
      // Lange Töne: nirgends ein Loch und nirgends ein Knacks (Sprung, der viel größer ist als sonst).
      const long = make(SINGERS_AH, { hall: 0, drive: 0 }, 0, 6), parts = [];
      for (let at = 4410; at + 4410 < 6 * RATE; at += 4410) { let s = 0, jump = 0; for (let i = at; i < at + 4410; i++) { s += long[i] ** 2; jump = Math.max(jump, Math.abs(long[i + 1] - long[i])); } parts.push([Math.sqrt(s / 4410), jump]); }
      const mid = (k) => parts.map((x) => x[k]).sort((a, b) => a - b)[parts.length >> 1];
      const plain = make(SINGERS_AH, {});
      return {
        have: haveSingers(), tuned, levels,
        hole: Math.min(...parts.map((x) => x[0])) / mid(0), click: Math.max(...parts.map((x) => x[1])) / mid(1),
        same: ['real', 'high', 'mouth', 'fat', 'hall'].filter((key) => make(SINGERS_AH, { [key]: 10 }).every((v, i) => Math.abs(v - (plain[i] || 0)) < 0.001)),
      };
    });
    assert.ok(got.have, 'die Aufnahmen sind nicht geladen');
    assert.deepEqual(Object.entries(got.tuned).filter(([, off]) => Math.abs(off) > 0.35), [], 'verstimmt (in Halbtönen)');
    assert.deepEqual(Object.entries(got.levels).filter(([, v]) => v < 0.1 || v > 0.35), [], 'ungleich laut');
    assert.ok(got.hole > 0.4, `Loch im langen Ton: ${got.hole}`);
    assert.ok(got.click < 2.5, `Knacks im langen Ton: ${got.click}`);
    assert.deepEqual(got.same, [], 'diese Regler tun nichts');
  },

  'Solo-Stimmen: vier Synths aus Aufnahmen, richtig gestimmt, gleich laut, ohne Naht, auch mit fehlendem Anfang': async (page) => {
    await press(page, 'Neuer Baustein', '#library');
    await press(page, 'Synths', '#sound-tabs');
    await scrolled(page);
    await intoBaustein(page, 'syn_solo_happy');
    await page.waitForSelector('.ed-notes .cell');
    await scrolled(page);
    await page.click('.ed-notes .cell');
    await hears(page, 'Baustein mit Happy-Stimme', () => page.click('.ed-play'));
    await page.click('.ed-play');

    const got = await page.evaluate(async () => {
      const { haveSolo, soloLoaded } = await import('./js/solo.js');
      const { Sound } = await import('./js/sounds.js');
      const { loudest } = await import('./js/dsp.js');
      await soloLoaded;
      const RATE = 44100, IDS = ['syn_solo_happy', 'syn_solo_ah', 'syn_solo_oh', 'syn_solo_mann'];
      const make = async (id, p, dur, { skip, sec = dur + 2, sides = 1 } = {}) => {
        const s = new Sound();
        s.setupDry(new OfflineAudioContext(sides, sec * RATE, RATE));
        s.out.gain.value = 1;
        s.out.connect(s.ctx.destination);
        await s.prepareNote(id, p, dur, undefined, undefined, skip);
        s.playNote(id, p, dur, 0, 1, undefined, undefined, Infinity, undefined, skip);
        const all = await s.ctx.startRendering();
        return sides === 1 ? all.getChannelData(0) : [all.getChannelData(0), all.getChannelData(1)];
      };
      const power = (d, hz) => {
        let sum = 0;
        for (let at = 8820; at + 4096 < 0.6 * RATE; at += 2048) {
          let re = 0, im = 0;
          for (let i = 0; i < 4096; i++) { const w = Math.sin((Math.PI * i) / 4096) ** 2 * d[at + i], x = (2 * Math.PI * hz * i) / RATE; re += w * Math.cos(x); im += w * Math.sin(x); }
          sum += re * re + im * im;
        }
        return sum;
      };
      const rms = (d, a, b) => { let s = 0; for (let i = Math.floor(a * RATE); i < b * RATE; i++) s += d[i] ** 2; return Math.sqrt(s / ((b - a) * RATE)); };
      const out = { have: ['ah', 'oh', 'mann'].map(haveSolo), tuned: {}, levels: {}, hole: {}, click: {}, mono: [], tail: {}, late: {} };
      for (const id of IDS) {
        for (const p of [-12, -5, 0, 3, 7, 12, 19]) {
          const d = await make(id, p, 0.6), f = 440 * 2 ** (p / 12);
          const at = [-2, -1.5, -1, -0.5, 0, 0.5, 1, 1.5, 2].map((s) => [s, power(d, f * 2 ** (s / 12))]);
          out.tuned[`${id} ${p}`] = at.reduce((sum, [s, v]) => sum + s * v, 0) / at.reduce((sum, [, v]) => sum + v, 0);
          out.levels[`${id} ${p}`] = loudest(d, RATE);
        }
        const long = await make(id, 5, 6), parts = [];
        for (let at = 4410; at + 4410 < 6 * RATE; at += 4410) { let jump = 0; for (let i = at; i < at + 4410; i++) jump = Math.max(jump, Math.abs(long[i + 1] - long[i])); parts.push([rms(long, at / RATE, at / RATE + 0.1), jump]); }
        const mid = (k) => parts.map((x) => x[k]).sort((a, b) => a - b)[parts.length >> 1];
        out.hole[id] = Math.min(...parts.map((x) => x[0])) / mid(0);
        out.click[id] = Math.max(...parts.map((x) => x[1])) / mid(1);
        out.tail[id] = [rms(long, 6.2, 6.5) / mid(0), rms(long, 7.8, 8) / mid(0)];
        const [l, r] = await make(id, 0, 0.5, { sides: 2 });
        if (l.every((v, i) => Math.abs(v - r[i]) < 0.001)) out.mono.push(id);
        // Fehlt der Anfang, ist der Rest derselbe wie im ganzen Ton.
        const [whole] = await make(id, 0, 0.8, { sides: 2 }), [cut] = await make(id, 0, 0.5, { sides: 2, skip: 0.3 });
        out.late[id] = Math.max(...cut.slice(500, 20000).map((v, i) => Math.abs(v - whole[Math.round(0.3 * RATE) + 500 + i])));
      }
      return out;
    });
    assert.deepEqual(got.have, [true, true, true], 'die Aufnahmen sind nicht geladen');
    assert.deepEqual(Object.entries(got.tuned).filter(([, off]) => !(Math.abs(off) < 0.35)), [], 'verstimmt (in Halbtönen)');
    assert.deepEqual(Object.entries(got.levels).filter(([, v]) => !(v > 0.1 && v < 0.35)), [], `ungleich laut: ${JSON.stringify(got.levels)}`);
    assert.deepEqual(Object.entries(got.hole).filter(([, v]) => !(v > 0.4)), [], 'Loch im langen Ton');
    assert.deepEqual(Object.entries(got.click).filter(([, v]) => !(v < 2.5)), [], 'Knacks im langen Ton');
    assert.deepEqual(Object.entries(got.tail).filter(([, [near, far]]) => !(near > 0.02 && far < 0.02)), [], 'Hall fehlt oder hört nicht auf');
    assert.deepEqual(got.mono, [], 'ohne Breite');
    assert.deepEqual(Object.entries(got.late).filter(([, v]) => !(v < 0.02)), [], 'mit fehlendem Anfang klingt es anders');
  },

  'Piano: echter Flügel, sofort im Baustein wählbar, gestimmt, verklingt von selbst, klingt auch ohne Aufnahmen': async (page) => {
    await synthBaustein(page, 'Piano');
    await page.waitForSelector('.ed-notes .cell');
    await scrolled(page);
    await page.click('.ed-notes .cell');
    await hears(page, 'Baustein mit Piano', () => page.click('.ed-play'));
    await page.click('.ed-play');
    assert.equal(Object.values((await savedOnce(page)).bausteine).at(-1).notes[0].sound, 'syn_grand');

    const got = await page.evaluate(async () => {
      const { havePiano, pianoLoaded } = await import('./js/piano.js');
      const { Sound } = await import('./js/sounds.js');
      const { loudest } = await import('./js/dsp.js');
      await pianoLoaded;
      const RATE = 44100;
      const make = async (p, dur, sec, sides = 1) => {
        const s = new Sound();
        s.setupDry(new OfflineAudioContext(sides, sec * RATE, RATE));
        s.out.gain.value = 1;
        s.out.connect(s.ctx.destination);
        s.playNote('syn_grand', p, dur, 0);
        const all = await s.ctx.startRendering();
        return sides === 1 ? all.getChannelData(0) : [all.getChannelData(0), all.getChannelData(1)];
      };
      const power = (d, hz) => {
        let re = 0, im = 0;
        for (let i = 0; i < 32768; i++) { const w = Math.sin((Math.PI * i) / 32768) ** 2 * d[4410 + i], x = (2 * Math.PI * hz * i) / RATE; re += w * Math.cos(x); im += w * Math.sin(x); }
        return re * re + im * im;
      };
      const rms = (d, a, b) => { let s = 0; for (let i = Math.floor(a * RATE); i < b * RATE; i++) s += d[i] ** 2; return Math.sqrt(s / ((b - a) * RATE)); };
      const tuned = {}, levels = {};
      for (let p = -24; p <= 48; p++) {
        const d = await make(p, 1, 1.5), f = 220 * 2 ** (p / 12);
        levels[p] = loudest(d, RATE);
        // Unten ist der Grundton selbst zu leise zum Messen, deshalb erst ab hier.
        if (p >= -9) tuned[p] = [-100, -50, -25, 0, 25, 50, 100].map((c) => [c, power(d, f * 2 ** (c / 1200))]).sort((a, b) => b[1] - a[1])[0][0];
      }
      const long = await make(0, 12, 14), short = await make(0, 0.2, 2), [l, r] = await make(0, 1, 1.5, 2);
      return { have: havePiano(), tuned, levels, fade: [0.2, 2, 11].map((t) => rms(long, t, t + 0.3)), off: [rms(short, 0.05, 0.2), rms(short, 0.5, 0.8)], wide: l.some((v, i) => Math.abs(v - r[i]) > 0.01) };
    });
    assert.ok(got.have, 'die Aufnahmen sind nicht geladen');
    assert.deepEqual(Object.entries(got.tuned).filter(([, off]) => Math.abs(off) > 25), [], 'verstimmt (in Hundertstel Halbtönen)');
    assert.deepEqual(Object.entries(got.levels).filter(([, v]) => !(v > 0.1 && v < 0.35)), [], `ungleich laut: ${JSON.stringify(got.levels)}`);
    assert.ok(got.fade[1] < got.fade[0] / 2 && got.fade[1] > 0.003 && got.fade[2] < 0.001, `verklingt nicht wie ein Klavier: ${got.fade}`);
    assert.ok(got.off[1] < got.off[0] / 100, `klingt nach dem Loslassen weiter: ${got.off}`);
    assert.ok(got.wide, 'ohne Breite');

    // Ohne die Aufnahmen spielt das Rave-Piano.
    await page.evaluateOnNewDocument(() => { const real = fetch; window.fetch = (url, ...a) => (String(url).includes('piano.mp3') ? Promise.reject(new Error('Test')) : real(url, ...a)); });
    await page.reload();
    await page.waitForSelector('#sound-list .card');
    const spare = await page.evaluate(async () => {
      const { Sound } = await import('./js/sounds.js');
      const top = [];
      for (const skip of [undefined, 0.1]) {
        const s = new Sound();
        s._setup(new OfflineAudioContext(1, 44100, 44100));
        await s.prepareNote('syn_grand', 0, 0.4, undefined, undefined, skip);
        s.playNote('syn_grand', 0, 0.4, 0, 1, undefined, undefined, Infinity, undefined, skip);
        top.push((await s.ctx.startRendering()).getChannelData(0).reduce((m, v) => Math.max(m, Math.abs(v)), 0));
      }
      return top;
    });
    assert.ok(spare.every((v) => v > 0.02), `stumm ohne Aufnahmen: ${spare}`);
  },

  'Instrumente: sortiert, erst beim Anhören geladen, gestimmt, gleich laut, kurz und lang spielbar': async (page) => {
    await press(page, 'Instrumente', '#sound-tabs');
    const heads = await page.$$eval('#sound-list .sound-group', (all) => all.map((h) => h.textContent));
    assert.deepEqual(heads, ['Tasten', 'Gitarren & Gezupftes', 'Streicher', 'Bläser', 'Glocken & Schlagwerk']);
    const files = () => page.evaluate(() => performance.getEntriesByType('resource').map((e) => e.name).filter((n) => n.includes('/instrumente/')).map((n) => n.split('/').pop()));
    await wait(300);
    assert.deepEqual(await files(), [], 'schon das Ansehen lädt Aufnahmen');
    await hears(page, 'Geige aus der Bibliothek', () => page.click('#sound-list [data-id="ins_geige"] .card-title'));
    assert.deepEqual(await files(), ['geige.mp3'], 'nur die Geige soll geladen sein');

    const { missing, bad } = await page.evaluate(async () => {
      const { Sound, soundsLoaded } = await import('./js/sounds.js');
      const { SYNTHS } = await import('./js/instruments.js');
      const { loudest } = await import('./js/dsp.js');
      const all = SYNTHS.filter((s) => s.take), bad = [], RATE = 44100;
      await soundsLoaded(all.map((s) => s.id));
      const make = async (id, p, dur, sec) => {
        const s = new Sound();
        s.setupDry(new OfflineAudioContext(1, sec * RATE, RATE));
        s.out.gain.value = 1;
        s.out.connect(s.ctx.destination);
        s.playNote(id, p, dur, 0);
        return (await s.ctx.startRendering()).getChannelData(0);
      };
      // Wie viel von den ersten drei Obertönen da ist, wenn der Ton hz hoch wäre.
      const fits = (d, hz) => [1, 2, 3].reduce((sum, h) => {
        let re = 0, im = 0;
        for (let i = 0; i < 16384; i++) { const w = Math.sin((Math.PI * i) / 16384) ** 2 * d[4410 + i], x = (2 * Math.PI * hz * h * i) / RATE; re += w * Math.cos(x); im += w * Math.sin(x); }
        return sum + Math.hypot(re, im);
      }, 0);
      for (const { id, root, group } of all) {
        for (const [p, dur] of [[0, 0.09], [-12, 0.5], [0, 0.5], [7, 0.5], [12, 0.5]]) {
          const d = await make(id, p, dur, 4), loud = loudest(d, RATE), rest = loudest(d.slice(-4410), RATE);
          if (!(loud > 0.06 && loud < 0.35 && rest < 0.002)) bad.push(`${id} ${p}/${dur}: ${loud.toFixed(3)}, danach ${rest.toFixed(4)}`);
          if (dur < 0.5) continue;
          const off = [-100, -50, 0, 50, 100].map((c) => [c, fits(d, root * 2 ** (p / 12 + c / 1200))]).sort((a, b) => b[1] - a[1])[0][0];
          if (off) bad.push(`${id} ${p}: ${off} Hundertstel verstimmt`);
        }
        // Gestrichen und geblasen hält der Ton, solange man will, ohne Loch und ohne Knacks.
        if (group !== 'strings' && group !== 'winds' || /pizz|kontra/.test(id)) continue;
        const d = await make(id, 0, 9, 9.5), parts = [];
        for (let t = 0.5; t < 8.8; t += 0.3) parts.push(loudest(d.slice(t * RATE, (t + 0.3) * RATE), RATE));
        if (Math.min(...parts) < 0.3 * Math.max(...parts)) bad.push(`${id}: Loch im langen Ton`);
      }
      return { bad, missing: all.filter((s) => !document.querySelector(`#sound-list [data-id="${s.id}"]`)).map((s) => s.id) };
    });
    assert.deepEqual(missing, [], 'diese Instrumente fehlen in der Bibliothek');
    assert.deepEqual(bad, []);
  },

  'Instrument im Baustein: klingt, bleibt nach dem Neuladen, steht im Feedback, klingt auch ohne Aufnahmen': async (page) => {
    await press(page, 'Neuer Baustein', '#library');
    await press(page, 'Instrumente', '#sound-tabs');
    await page.waitForSelector('#sound-list [data-id="ins_trompete"]');
    await intoBaustein(page, 'ins_trompete');
    await page.waitForSelector('.ed-notes .cell');
    await scrolled(page);
    await page.click('.ed-notes .cell');
    await hears(page, 'Baustein mit Trompete', () => page.click('.ed-play'));
    await page.click('.ed-play');
    assert.equal(Object.values((await saved(page)).bausteine).at(-1).notes[0].sound, 'ins_trompete');

    // Nach dem Neuladen holt das Tool die Aufnahmen von selbst, auch für Messung und Export.
    await page.reload();
    await page.waitForSelector('#sound-list .card');
    const { report, loud } = await page.evaluate(async () => {
      const { loadSong } = await import('./js/data.js');
      const { songFeedback } = await import('./js/feedback.js');
      const { bounceSong } = await import('./js/bounce.js');
      const { Sound } = await import('./js/sounds.js');
      const song = loadSong(), key = Object.keys(song.bausteine).at(-1);
      song.clips = [{ track: song.tracks[0].id, baustein: key, start: 0 }];
      const sound = new Sound(), out = await bounceSong(song, sound);
      return { report: (await songFeedback(song, sound, { onProgress() {}, stopped: () => false })).text, loud: out.silent ? 0 : Math.max(...out.sides[0]) };
    });
    assert.ok(loud > 0.02, `im Export stumm: ${loud}`);
    assert.match(report, /Trompete \[ins_trompete\][^#]*gespielt aus echten Aufnahmen/);

    // Ohne die Aufnahmen springt ein Synth ein.
    await page.evaluateOnNewDocument(() => { const real = fetch; window.fetch = (url, ...a) => (String(url).includes('/instrumente/') ? Promise.reject(new Error('Test')) : real(url, ...a)); });
    await page.reload();
    await page.waitForSelector('#sound-list .card');
    await press(page, 'Instrumente', '#sound-tabs');
    await hears(page, 'Trompete ohne Aufnahmen', () => page.click('#sound-list [data-id="ins_trompete"] .card-title'));
  },

  'Percussion: jeder Schlag ist hörbar, lässt sich verändern und kommt ins Drum-Raster': async (page) => {
    await press(page, 'Percussion', '#sound-tabs');
    await hears(page, 'Cowbell aus der Bibliothek', () => page.click('#sound-list [data-id="perc_cowbell"] .card-title'));
    const { bad, missing } = await page.evaluate(async () => {
      const { Sound } = await import('./js/sounds.js');
      const { DRUMS } = await import('./js/instruments.js');
      const all = DRUMS.filter((d) => d.cat === 'perc'), bad = [];
      const peak = (d) => d.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
      for (const { id } of all) {
        const plain = await Sound.wave(id), deep = await Sound.wave(id, { pitch: -12 }), short = await Sound.wave(id, { len: -1 });
        if (!(peak(plain.data) > 0.1)) bad.push(`${id}: zu leise, ${peak(plain.data)}`);
        if (!(deep.seconds > plain.seconds * 1.3)) bad.push(`${id}: tiefer ist nicht länger`);
        if (!(short.seconds < plain.seconds)) bad.push(`${id}: kürzer wirkt nicht`);
      }
      return { bad, missing: all.filter((s) => !document.querySelector(`#sound-list [data-id="${s.id}"]`)).map((s) => s.id) };
    });
    assert.deepEqual(missing, [], 'fehlt in der Bibliothek');
    assert.deepEqual(bad, []);
    await intoTimeline(page, 'perc_cowbell');
    await page.waitForFunction(() => document.querySelector('#sound-list [data-id="perc_cowbell"]').classList.contains('in-song'));
    const song = await saved(page);
    assert.ok(Object.values(song.bausteine).some((b) => b.instruments.includes('perc_cowbell')), 'liegt nicht im Song');
  },

  'Neue Sounds: abgehackte brechen hart ab, Stottern hat Lücken, es gibt tiefe Trommeln, und die neuen Regler ändern alte Sounds nicht': async (page) => {
    const { ends, gaps, swell, deep, idle, missing } = await page.evaluate(async () => {
      const { KITS, cleanParams, renderKit } = await import('./js/kits.js');
      const { DRUMS, DRUM_BY_ID, SYNTHS } = await import('./js/instruments.js');
      const { SOUND_GROUPS, CATEGORIES } = await import('./js/library.js');
      const { measureSound } = await import('./js/measure.js');
      const RATE = 44100;
      const of = (id) => renderKit(DRUM_BY_ID[id].kit, DRUM_BY_ID[id].params, RATE).data;
      const level = (d, from, to) => Math.sqrt(d.slice(from * d.length, to * d.length).reduce((sum, v) => sum + v * v, 0) / ((to - from) * d.length));
      // Wie laut ist das letzte Stück gegenüber dem ersten Viertel?
      const ends = Object.fromEntries(['hat_cut', 'hat_cutopen', 'hat_cutdirty', 'hat_openclassic'].map((id) => { const d = of(id); return [id, level(d, 0.85, 0.97) / level(d, 0.1, 0.25)]; }));
      const st = of('hat_stutter'), rev = of('hat_reverse');
      const gaps = [0, 1, 2, 3].map((k) => level(st, (k + 0.65) / 4, (k + 0.95) / 4) / level(st, (k + 0.1) / 4, (k + 0.45) / 4));
      const deep = DRUMS.filter((d) => d.group === 'low').map((d) => { const m = measureSound(of(d.id), RATE); return [d.id, m.hz, m.loud]; });
      // Jeder neue Regler ganz aufgedreht ändert den Sound.
      const idle = [['hat', 'cut'], ['hat', 'chop'], ['hat', 'swell'], ['clap', 'body'], ['snare', 'flam'], ['bass', 'metal'], ...KITS.drum.groups.flatMap((g) => g.knobs.map((k) => ['drum', k.key]))].filter(([kit, key]) => {
        const k = KITS[kit].groups.flatMap((g) => g.knobs).find((x) => x.key === key), p = cleanParams(kit, kit === 'drum' ? KITS.drum.presets[0].params : undefined);
        const a = renderKit(kit, p, RATE, 1, 1, 0.3).data, b = renderKit(kit, { ...p, [key]: k.max }, RATE, 1, 1, 0.3).data;
        return a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) < 0.001);
      });
      // In Fächern mit Überschriften braucht jeder Sound eine, sonst fehlt seine Karte.
      const all = [...DRUMS, ...SYNTHS.filter((s) => !s.custom)], missing = [];
      for (const c of CATEGORIES) {
        const mine = all.filter((s) => (s.cat || s.type) === c.id);
        if (mine.some((s) => s.group)) missing.push(...mine.filter((s) => !SOUND_GROUPS.some((g) => g.id === s.group)).map((s) => s.id));
      }
      return { ends, gaps, swell: level(rev, 0.8, 0.98) / level(rev, 0, 0.2), deep, idle, missing };
    });
    const show = JSON.stringify({ ends, gaps, swell, deep });
    assert.ok(ends.hat_cut > 0.7 && ends.hat_cutopen > 0.5 && ends.hat_cutdirty > 0.7 && ends.hat_openclassic < 0.1, `brechen nicht hart ab: ${show}`);
    assert.ok(gaps.every((g) => g < 0.05), `keine Lücken: ${show}`);
    assert.ok(swell > 5, `schwillt nicht an: ${show}`);
    assert.ok(deep.length >= 10 && deep.every(([, hz, loud]) => hz < 200 && loud > -18 && loud < -9), `nicht tief oder falsch laut: ${show}`);
    assert.ok(deep.filter(([, hz]) => hz < 90).length >= 6, `zu wenige richtig tiefe: ${show}`);
    assert.deepEqual(idle, [], 'diese Regler tun nichts');
    assert.deepEqual(missing, [], 'ohne Überschrift, also nicht zu sehen');
    await press(page, 'Percussion', '#sound-tabs');
    await hears(page, 'Taiko', () => page.click('#sound-list [data-id="perc_taiko"] .card-title'));
    await press(page, 'Hi-Hats', '#sound-tabs');
    await hears(page, 'Stotter-Hat', () => page.click('#sound-list [data-id="hat_stutter"] .card-title'));
  },

  'Selbst gebaute Hi-Hats: jeder Regler wirkt, so laut wie die eingebauten, kurze schneiden offene ab': async (page) => {
    const { idle, levels, builtin, open, choked, cymbal } = await page.evaluate(async () => {
      const { KITS, cleanParams, knobsOf, renderKit } = await import('./js/kits.js');
      const { registerCustom } = await import('./js/instruments.js');
      const { Sound } = await import('./js/sounds.js');
      const RATE = 44100;
      const base = cleanParams('hat', { len: 200, bright: 50, metal: 50, pitch: 50, broken: 30, tick: 30, soft: 5, drive: 40, crush: 30, room: 30 });
      const plain = renderKit('hat', base, RATE).data;
      const idle = knobsOf(KITS.hat).filter((k) => {
        const { data } = renderKit('hat', { ...base, [k.key]: k.max }, RATE);
        return data.every((v, i) => Math.abs(v - (plain[i] || 0)) < 0.001);
      }).map((k) => k.key);
      const render = async (hits) => {
        const s = new Sound();
        s._setup(new OfflineAudioContext(1, RATE * 2, RATE));
        for (const [id, t] of hits) s.play(id, t);
        return (await s.ctx.startRendering()).getChannelData(0);
      };
      const level = (d, from, to) => Math.sqrt(d.slice(from * RATE, to * RATE).reduce((sum, v) => sum + v * v, 0) / ((to - from) * RATE));
      const levels = {}, builtin = {};
      for (const p of KITS.hat.presets) {
        registerCustom({ id: `my_${p.name}`, kit: 'hat', params: cleanParams('hat', p.params) });
        const at = p.params.swell ? 0.5 + p.params.len / 1000 - 0.065 : 0.5; // wer anschwillt, ist erst am Ende laut
        levels[p.name] = level(await render([[`my_${p.name}`, 0.5]]), at, at + 0.06);
      }
      for (const id of ['hat', 'openhat', 'hat_tight', 'hat_noise', 'hat_dirty', 'hat_shaker', 'hat_open909', 'hat_ride', 'hat_crash']) builtin[id] = level(await render([[id, 0.5]]), 0.5, 0.56);
      const rest = async (...hits) => level(await render(hits), 0.66, 0.72);
      return { idle, levels, builtin,
        open: await rest(['my_Offen', 0.5]),
        choked: [await rest(['my_Offen', 0.5], ['my_Tight', 0.6]), await rest(['my_Offen', 0.5], ['hat', 0.6]), await rest(['openhat', 0.5], ['my_Tight', 0.6])],
        cymbal: [await rest(['my_Crash', 0.5]), await rest(['my_Crash', 0.5], ['my_Tight', 0.6])] };
    });
    assert.deepEqual(idle, [], 'diese Regler tun nichts');
    const [low, high] = [Math.min(...Object.values(builtin)) * 0.7, Math.max(...Object.values(builtin)) * 1.4];
    assert.deepEqual(Object.entries(levels).filter(([, v]) => !(v > low && v < high)), [], `zu laut oder zu leise, eingebaut: ${JSON.stringify(builtin)}, gebaut: ${JSON.stringify(levels)}`);
    assert.ok(open > 0.002, `die offene klingt nicht nach: ${open}`);
    assert.ok(Math.max(...choked) < open / 5, `nicht abgeschnitten: ${choked}, sonst ${open}`);
    assert.ok(cymbal[1] > cymbal[0] * 0.8, `das Becken wird abgeschnitten: ${cymbal}`);
  },

  'Offene und geschlossene Hi-Hat auf demselben Step: beide sind zu hören, erst die nächste schneidet ab': async (page) => {
    const levels = await page.evaluate(async () => {
      const { Sound } = await import('./js/sounds.js');
      const RATE = 44100;
      // So laut ist es kurz nach dem Anschlag, wenn die geschlossene schon vorbei ist.
      const rest = async (...hits) => {
        const s = new Sound();
        s._setup(new OfflineAudioContext(1, RATE, RATE));
        for (const [id, t] of hits) s.play(id, t);
        const d = (await s.ctx.startRendering()).getChannelData(0).slice(0.62 * RATE, 0.7 * RATE);
        return Math.sqrt(d.reduce((sum, v) => sum + v * v, 0) / d.length);
      };
      const out = [];
      for (const open of ['hat_openlong', 'openhat', 'hat_open909']) for (const closed of ['hat', 'hat_tight', 'hat_crisp']) {
        out.push({ open, closed, alone: await rest([open, 0.5]), first: await rest([open, 0.5], [closed, 0.5]),
          second: await rest([closed, 0.5], [open, 0.5]), later: await rest([open, 0.5], [closed, 0.5], ['hat_tight', 0.58]) });
      }
      return out;
    });
    for (const l of levels) {
      const show = JSON.stringify(l);
      assert.ok(l.first > l.alone * 0.7 && l.second > l.alone * 0.7, `die offene fehlt: ${show}`);
      assert.ok(l.later < l.alone / 2, `die nächste geschlossene schneidet nicht ab: ${show}`);
    }
  },

  '808 und 909 gibt es als kurze und als offene Hi-Hat, die klanglich zusammenpassen': async (page) => {
    const pairs = await page.evaluate(async () => {
      const { DRUM_BY_ID } = await import('./js/instruments.js');
      const { Sound } = await import('./js/sounds.js');
      const { measureSound } = await import('./js/measure.js');
      const RATE = 44100;
      const render = async (...hits) => {
        const s = new Sound();
        s.setupDry(new OfflineAudioContext(1, RATE, RATE));
        s.out.connect(s.ctx.destination);
        for (const [id, t] of hits) s.play(id, t);
        return (await s.ctx.startRendering()).getChannelData(0);
      };
      const level = (d, from, to) => Math.sqrt(d.slice(from * RATE, to * RATE).reduce((sum, v) => sum + v * v, 0) / ((to - from) * RATE));
      const of = async (id) => {
        const d = await render([id, 0]);
        return { id, group: DRUM_BY_ID[id].group, start: level(d, 0, 0.03), ...measureSound(d, RATE) };
      };
      const out = [];
      for (const [closed, open] of [['hat_808', 'hat_open808'], ['hat_909', 'hat_open909']]) {
        out.push({ closed: await of(closed), open: await of(open),
          alone: level(await render([open, 0]), 0.2, 0.27), choked: level(await render([open, 0], [closed, 0.1]), 0.2, 0.27) });
      }
      return out;
    });
    for (const p of pairs) {
      const show = JSON.stringify(p);
      assert.deepEqual([p.closed.group, p.open.group], ['closed', 'open'], show);
      assert.ok(p.open.seconds > p.closed.seconds * 2.5, `kein Unterschied in der Länge: ${show}`);
      assert.ok(p.closed.start > p.open.start * 0.6 && p.closed.start < p.open.start * 1.7, `nicht gleich laut: ${show}`);
      assert.ok(p.choked < p.alone / 3, `die kurze schneidet die offene nicht ab: ${show}`);
    }
  },

  'Offene Hi-Hat ausklingen lassen: bei neuen an, in alten Songs aus, Schalter unter „Edit“': async (page) => {
    await press(page, 'Neuer Baustein', '#library');
    await press(page, 'Hi-Hats', '#sound-tabs');
    for (const id of ['hat_dirty', 'hat_openlong', 'hat_open909', 'openhat']) await intoBaustein(page, id);
    const edit = async (id) => {
      await scrolled(page);
      await page.click(`.ed-tune[data-sound="${id}"]`);
      await page.waitForFunction((id) => document.querySelector(`.ed-tune[data-sound="${id}"]`).getAttribute('aria-expanded') === 'true' && document.querySelector('.tune-ring'), { timeout: 5000 }, id);
      await scrolled(page); // die Zeile rückt über das Feld, vorher gehen Klicks daneben
    };
    // Gespeichert wird kurz nach jeder Änderung, auf einem vollen Rechner auch mal später.
    const stored = async (get, want) => {
      let now;
      for (let i = 0; i < 10; i++) if (isDeepStrictEqual(now = get(await savedBaustein(page)), want)) return;
      assert.deepEqual(now, want);
    };
    const ring = () => page.$eval('.tune-ring', (el) => ({ shown: !el.hidden, on: el.firstChild.checked }));
    await page.waitForSelector('.ed-tune[data-sound="openhat"]');
    await edit('hat_dirty');
    assert.equal((await ring()).shown, false, 'eine geschlossene braucht den Schalter nicht');

    // So laut klingt die offene nach, wenn die Dirty-Hat einen Step später kommt und schon wieder vorbei ist.
    const rest = (id, tune, closed) => page.evaluate(async (id, tune, closed) => {
      const { Sound } = await import('./js/sounds.js');
      const s = new Sound(), RATE = 44100;
      s.setupDry(new OfflineAudioContext(1, RATE, RATE));
      s.out.connect(s.ctx.destination);
      s.play(id, 0, 1, tune || undefined);
      if (closed) s.play('hat_dirty', 0.1);
      const d = (await s.ctx.startRendering()).getChannelData(0).slice(0.21 * RATE, 0.27 * RATE);
      return Math.sqrt(d.reduce((sum, v) => sum + v * v, 0) / d.length);
    }, id, tune, closed);

    for (const id of ['hat_openlong', 'hat_open909', 'openhat']) {
      await edit(id);
      assert.deepEqual(await ring(), { shown: true, on: true }, id);
      const tune = { ring: true };
      await stored((b) => b.tunes?.[id], tune);
      const [alone, off, on] = [await rest(id, null, false), await rest(id, null, true), await rest(id, tune, true)];
      const show = `${id}: allein ${alone}, aus ${off}, an ${on}`;
      assert.ok(off < alone / 5, `aus: wird nicht mehr abgeschnitten, alte Songs klingen anders. ${show}`);
      assert.ok(on > alone * 0.9, `an: klingt nicht aus. ${show}`);
    }

    // „Zurücksetzen“ gilt nur für die Regler. Wieder aus heißt: nichts bleibt im Song zurück.
    await page.focus('.tune-knobs input[data-key="len"]');
    await page.keyboard.press('ArrowLeft');
    await page.click('.tune-reset');
    await stored((b) => b.tunes?.openhat, { ring: true });
    await page.click('.tune-ring input');
    await stored((b) => b.tunes?.openhat, undefined);

    // Ein einzelner Schlag folgt der Spur, lässt sich aber in beide Richtungen anders stellen.
    const pick = async (id) => {
      const first = async () => (await page.evaluateHandle((id) => [...document.querySelectorAll('.ed-drums .ed-row')]
        .find((r) => r.querySelector(`.ed-tune[data-sound="${id}"]`)).querySelector('.cell'), id)).click();
      await page.click('.tune-close'); // sonst wählt der Klick den Schlag gleich aus
      await first();
      await edit(id);
      const whole = await text(page, '.tune-scope');
      await first();
      await page.waitForFunction((old) => document.querySelector('.tune-scope').textContent !== old, { timeout: 3000 }, whole);
    };
    await pick('hat_openlong');
    assert.deepEqual(await ring(), { shown: true, on: true });
    await page.click('.tune-ring input');
    await stored((b) => b.hitTunes?.hat_openlong, { 0: { ring: false } });
    const single = await page.evaluate(async () => (await import('./js/tune.js')).combineTunes({ ring: true }, { ring: false }));
    assert.ok(await rest('hat_openlong', single, true) < await rest('hat_openlong', null, false) / 5, 'am Schlag aus: wird nicht abgeschnitten');
    await page.click('.tune-ring input');
    await stored((b) => b.hitTunes?.hat_openlong, undefined);
    await pick('openhat');
    assert.deepEqual(await ring(), { shown: true, on: false });
    await page.click('.tune-ring input');
    await stored((b) => b.hitTunes?.openhat, { 0: { ring: true } });

    // Nach dem Neuladen noch da, auch im Text für Claude. Was in einem Song ohne Angabe steht, bleibt aus: So sind alle älteren.
    await page.reload();
    await page.waitForSelector('#library .card[data-id]');
    await (await page.$$('#library .card[data-id] canvas')).at(-1).click();
    await scrolled(page);
    await openFeedback(page, () => press(page, 'Für Claude', '#editor'));
    assert.match(await feedbackText(page), /Lange offene Hat.*Ausklingen lassen/);
    const kept = await page.evaluate(async () => {
      const { addInstrument, inLibrary, normalize, soundBaustein } = await import('./js/data.js');
      const old = normalize({ name: 'Alt', color: '#fff', steps: 16, instruments: ['openhat'], pattern: { openhat: [1] } });
      addInstrument(old, 'openhat'); // noch einmal hinzugefügt ändert nichts
      addInstrument(old, 'hat');
      const song = { bausteine: {}, clips: [], tracks: [], samples: [], sounds: [], nextId: 1, tempo: 150, volumes: {}, muted: {}, free: {}, solos: {} };
      const key = soundBaustein(song, 'openhat', 'Offene Hi-Hat');
      return { old: old.tunes, solo: { tunes: song.bausteine[key].tunes, card: inLibrary(song, key) } };
    });
    assert.deepEqual(kept, { old: {}, solo: { tunes: { openhat: { ring: true } }, card: false } });
  },

  'Drums nach echten Vorbildern: laut genug, ohne Zischen, und gleich wie im Baukasten': async (page) => {
    const { sounds, plain, choked, own } = await page.evaluate(async () => {
      const { KITS, REAL_DRUMS } = await import('./js/kits.js');
      const { DRUM_BY_ID, registerCustom } = await import('./js/instruments.js');
      const { Sound } = await import('./js/sounds.js');
      const { measure } = await import('./js/measure.js');
      const RATE = 44100;
      const render = async (hits) => {
        const s = new Sound();
        s.setupDry(new OfflineAudioContext(1, RATE, RATE));
        s.out.connect(s.ctx.destination);
        for (const [id, t, tune] of hits) s.play(id, t, 1, tune);
        return (await s.ctx.startRendering()).getChannelData(0);
      };
      const level = (d, from, to) => Math.sqrt(d.slice(from * RATE, to * RATE).reduce((sum, v) => sum + v * v, 0) / ((to - from) * RATE));
      // Sekunden, bis der Sound 20 dB leiser ist als an seiner lautesten Stelle.
      const ring = (d) => {
        const parts = Array.from({ length: 200 }, (_, i) => level(d, i * 0.005, (i + 1) * 0.005)), top = Math.max(...parts);
        return (parts.findLastIndex((v) => v > top / 10) + 1) * 0.005;
      };
      const of = async (id) => {
        const d = await render([[id, 0]]), m = measure([d], RATE);
        return { loud: level(d, 0, 0.06), hiss: m.high - m.rms, ring: ring(d) };
      };
      const sounds = {}, plain = {};
      for (const id of Object.keys(REAL_DRUMS)) {
        const { cat, kit, params } = DRUM_BY_ID[id];
        sounds[id] = { cat, preset: KITS[kit].presets.some((p) => Object.entries(p.params).every(([k, v]) => params[k] === v)), ...await of(id) };
      }
      for (const id of ['kick', 'snare', 'clap', 'hat', 'openhat']) plain[id] = await of(id);
      const rest = async (...hits) => level(await render(hits), 0.17, 0.25);
      registerCustom({ id: 'my_warm', base: 'kick_warm', tune: { len: -1 } });
      return { sounds, plain,
        choked: [await rest(['hat_openlong', 0]), await rest(['hat_openlong', 0], ['hat_classic', 0.1]), await rest(['hat_openlong', 0], ['hat', 0.1])],
        own: [(await of('my_warm')).ring, sounds.kick_warm.ring] };
    });
    const show = JSON.stringify({ sounds, plain, choked, own });
    assert.equal(Object.keys(sounds).length, 10);
    for (const [id, s] of Object.entries(sounds)) {
      assert.ok(s.preset, `${id} fehlt als Startpunkt`);
      const like = plain[id.startsWith('hat_open') ? 'openhat' : s.cat];
      assert.ok(s.loud > like.loud * 0.5 && s.loud < like.loud * 2, `${id} ist zu laut oder zu leise: ${show}`);
      if (s.cat === 'snare' || s.cat === 'kick') assert.ok(s.hiss < like.hiss - 3, `${id} zischt: ${show}`);
      if (s.cat === 'hat') assert.ok(s.ring > like.ring * 1.2, `${id} ist zu kurz: ${show}`);
    }
    assert.ok(choked[1] < choked[0] / 2 && choked[2] < choked[0] / 5, `offene wird nicht abgeschnitten: ${show}`);
    assert.ok(own[0] < own[1] * 0.6, `als eigener Sound lässt sie sich nicht kürzen: ${show}`);
  },

  // Zwei Tests, damit jeder in seine Zeit passt.
  ...Object.fromEntries([['Kicks', 'Snares', 'Claps', 'Hi-Hats'], ['Percussion', 'Bässe', 'Synths']].map((tabs) => [`Varianten anhören, nehmen und weiter abwandeln: ${tabs.join(', ')}`, async (page) => {
    const knobs = () => page.$$eval('.kit-knob output', (all) => all.map((o) => o.textContent).join());
    const round = (n) => page.waitForFunction((t) => document.querySelector('.kit-round').textContent === t
      && !document.querySelector('.kit-vary').classList.contains('busy'), {}, `Runde ${n}`);
    for (const tab of tabs) {
      await press(page, tab, '#sound-tabs');
      await press(page, 'selbst bauen', '#sound-list');
      if (tab === tabs[0]) await page.click('.kit-vary-btn'); // bleibt danach für alle Baukästen offen
      await round(1);
      assert.equal((await page.$$('.kit-tile')).length, 9, `${tab}: es fehlen Varianten`);
      const start = await knobs();
      for (let i = 2; i <= 9; i++) {
        await hears(page, `${tab}, Variante ${i - 1}`, () => page.click(`.kit-tile:nth-child(${i})`));
        assert.ok(await page.$eval(`.kit-tile:nth-child(${i})`, (t) => t.classList.contains('active')), 'die gewählte Kachel ist nicht markiert');
        assert.notEqual(await knobs(), start, `${tab}: Variante ${i - 1} ist dieselbe wie vorher`);
      }
      const picked = await knobs();
      await page.click('.kit-more');
      await round(2);
      assert.equal(await knobs(), picked, 'neue Varianten dürfen den gewählten Sound nicht ändern');
      assert.ok(await page.$eval('.kit-tile', (t) => t.classList.contains('active')), 'der gewählte Sound ist nicht der neue Ausgangspunkt');
      await page.click('.kit-older');
      await round(1);
      await page.click('.kit-tile'); // ganz zurück zum Anfang
      assert.equal(await knobs(), start);
      await page.click('.kit-close');
    }
  }])),

  'Fertige Töne am rechten Rand länger und kürzer ziehen': async (page) => {
    await synthBaustein(page, 'Sub-Bass');
    const cell = async (s) => (await page.$(`.ed-notes .ed-row:nth-child(4) .cell:nth-child(${s + 2})`)).boundingBox();
    const lengths = async () => (await savedBaustein(page)).notes?.map((n) => [n.s, n.len]) ?? [];
    const click = async (s, part, button) => { const c = await cell(s); await page.mouse.click(c.x + c.width * part, c.y + c.height / 2, { button }); };
    const drag = async (from, to) => {
      const a = await cell(from), b = await cell(to);
      await page.mouse.move(a.x + a.width - 4, a.y + a.height / 2);
      await page.mouse.down();
      await page.mouse.move(b.x + b.width - 4, b.y + 60, { steps: 6 }); // schräg gezogen: die Höhe bleibt trotzdem
      await page.mouse.up();
    };
    // Beim Setzen zur Seite und zurück gezogen: genau ein Step.
    for (const s of [2, 10]) {
      const a = await cell(s), next = await cell(s + 1);
      await page.mouse.move(a.x + 10, a.y + 8);
      await page.mouse.down();
      await page.mouse.move(next.x + 10, a.y + 8, { steps: 3 });
      await page.mouse.move(a.x + 10, a.y + 8, { steps: 3 });
      await page.mouse.up();
    }
    assert.deepEqual(await lengths(), [[2, 1], [10, 1]]);
    const { p } = (await savedBaustein(page)).notes[0];
    await hears(page, 'Ton nach dem Ziehen', () => drag(2, 6));
    assert.deepEqual(await lengths(), [[2, 5], [10, 1]], 'der Ton wird nicht länger');
    await drag(6, 3);
    assert.deepEqual(await lengths(), [[2, 2], [10, 1]], 'der Ton wird nicht kürzer');
    await drag(3, 13);
    assert.deepEqual(await lengths(), [[2, 8], [10, 1]], 'derselbe Ton endet nicht, wo er neu angeschlagen wird');
    await drag(10, 15);
    assert.deepEqual(await lengths(), [[2, 8], [10, 6]], 'der Ton geht nicht bis zum Ende');
    assert.ok((await savedBaustein(page)).notes.every((n) => n.p === p), 'die Tonhöhe hat sich verändert');
    // Ein Klick wählt aus, auch am Rand. Ein Rechtsklick entfernt den Ton, in der Mitte und am Rand.
    await click(4, 0.4, 'left');
    await scrolled(page); // die Regler gehen auf, die Seite rutscht
    await click(15, 0.95, 'left');
    await scrolled(page);
    assert.deepEqual(await lengths(), [[2, 8], [10, 6]], 'Klick auf einen Ton verändert ihn');
    await click(4, 0.4, 'right');
    assert.deepEqual(await lengths(), [[10, 6]], 'Rechtsklick entfernt den Ton nicht');
    await click(15, 0.95, 'right');
    assert.deepEqual(await lengths(), [], 'Rechtsklick auf den Rand entfernt den Ton nicht');
  },

  'Mehrere Töne mit einem Kasten markieren und zusammen verschieben': async (page) => {
    await synthBaustein(page, 'Rave-Stab');
    await wait(500); // die Länge wird beim Öffnen gemessen
    const at = (row, s) => `.ed-notes .ed-row:nth-child(${row}) .cell:nth-child(${s + 2})`;
    // Firefox rundet die Maus auf ganze Pixel. Ein Kasten soll die Mitte der ersten und letzten Zeile sicher treffen.
    const mid = async (row, s, end = false) => { const c = await (await page.$(at(row, s))).boundingBox(); return [c.x + c.width * 0.4, Math.floor(c.y + c.height / 2) + (end ? 1 : 0)]; };
    const drag = async (from, to, drop = true) => {
      await page.mouse.move(...await mid(...from));
      await page.mouse.down();
      await page.mouse.move(...await mid(...to, true), { steps: 8 });
      if (drop) await page.mouse.up();
    };
    const box = async (from, to) => { await page.keyboard.down('Shift'); await drag(from, to); await page.keyboard.up('Shift'); };
    // Die Zeilen, in denen Töne anfangen, von links nach rechts.
    const notes = () => page.$$eval('.ed-notes .ed-row', (rows) => rows.flatMap((r, i) => [...r.querySelectorAll('.cell')]
      .flatMap((c, s) => (c.matches('.on:not(.tie)') ? [[s, i + 1]] : []))).sort((a, b) => a[0] - b[0] || a[1] - b[1]));
    const marked = () => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(document.querySelectorAll('.ed-notes .sound-block.marked').length)))));
    // Kurze Töne: ein Akkord, einer danach und einer weiter hinten, der stehen bleiben soll.
    for (const [row, s] of [[6, 1], [8, 1], [7, 4], [6, 10]]) await drag([row, s], [row, s + 1]);
    const start = [[1, 6], [1, 8], [4, 7], [10, 6]];
    assert.deepEqual(await notes(), start);
    const saves = (await savedBaustein(page)).notes;

    await page.keyboard.down('Shift');
    await drag([4, 0], [10, 6], false);
    assert.ok(await page.$('.note-box'), 'der Kasten ist nicht zu sehen');
    await page.mouse.up();
    await page.keyboard.up('Shift');
    assert.equal(await page.$('.note-box'), null, 'der Kasten bleibt stehen');
    assert.equal(await marked(), 3, 'der Kasten markiert die falschen Töne');
    assert.deepEqual((await savedBaustein(page)).notes, saves, 'Markieren verändert die Töne');

    // Ziehen: alle drei gemeinsam, Länge und Zeitpunkt bleiben, und man hört sie.
    await hears(page, 'verschobene Töne', () => drag([6, 1], [4, 1]));
    assert.deepEqual(await notes(), [[1, 4], [1, 6], [4, 5], [10, 6]]);
    assert.equal(await marked(), 3, 'nach dem Verschieben ist nichts mehr markiert');
    assert.deepEqual((await savedBaustein(page)).notes.map((n) => n.len), saves.map((n) => n.len));

    // Pfeiltasten: Am oberen Rand bleiben alle stehen, der Akkord wird nicht zusammengedrückt.
    await hears(page, 'Pfeiltaste', () => page.keyboard.press('ArrowDown'));
    assert.deepEqual(await notes(), [[1, 5], [1, 7], [4, 6], [10, 6]]);
    for (let i = 0; i < 9; i++) await page.keyboard.press('ArrowUp');
    assert.deepEqual(await notes(), [[1, 3], [1, 5], [4, 4], [10, 6]], 'am Rand verändert sich der Akkord');
    for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowDown');
    assert.deepEqual(await notes(), start);

    // Rückgängig nimmt die Markierung mit.
    await ctrl(page, 'z');
    assert.deepEqual(await notes(), [[1, 5], [1, 7], [4, 6], [10, 6]]);
    assert.equal(await marked(), 3, 'Rückgängig verliert die Markierung');
    await ctrl(page, 'y');

    // Klick auf ein leeres Feld setzt einen Ton und hebt die Markierung auf.
    await page.click(at(12, 13));
    assert.equal(await marked(), 0);
    assert.equal((await notes()).length, 5);

    // Über einen anderen Ton hinweg geschoben, ist der danach noch da.
    await box([5, 0], [9, 2]);
    assert.equal(await marked(), 2);
    await page.keyboard.press('Escape');
    assert.equal(await marked(), 0, 'Esc hebt die Markierung nicht auf');
    assert.ok(await page.$eval('#editor', (el) => !el.hidden), 'Esc schließt gleich den Editor');
    await box([5, 0], [7, 2]);
    assert.equal(await marked(), 1);
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    assert.equal((await notes()).length, 4);
    await page.keyboard.press('ArrowDown');
    assert.deepEqual(await notes(), [[1, 8], [1, 9], [4, 7], [10, 6], [13, 12]], 'der überquerte Ton ist weg');

    // Mit Shift fängt der Kasten auf einem Ton an. Entf löscht die markierten, der Song darüber bleibt.
    const clips = (await saved(page)).clips.length;
    await page.keyboard.down('Shift');
    await drag([8, 1], [9, 2]);
    await page.keyboard.up('Shift');
    assert.equal(await marked(), 2);
    await page.keyboard.press('Delete');
    assert.deepEqual(await notes(), [[4, 7], [10, 6], [13, 12]]);
    assert.equal((await saved(page)).clips.length, clips);
    // Ein einzelner Ton geht ohne Markieren, auch zur Seite. Dabei öffnen sich keine Regler.
    await drag([7, 4], [9, 4]);
    assert.deepEqual(await notes(), [[4, 9], [10, 6], [13, 12]]);
    await drag([9, 4], [9, 1]);
    assert.deepEqual(await notes(), [[1, 9], [10, 6], [13, 12]], 'zur Seite schieben geht nicht');
    assert.equal(await marked(), 1);
    assert.ok(await page.$eval('.ed-dock', (el) => el.hidden), 'Ziehen öffnet die Regler');
    await page.click(at(9, 1), { button: 'right' });
    assert.deepEqual(await notes(), [[10, 6], [13, 12]]);

    // Ein gestauchter Ton mit krummer Länge bleibt beim Verschieben genau so.
    await press(page, 'Stauchen', '.ed-sec-notes');
    const edge = await (await page.$(at(6, 11))).boundingBox();
    await page.mouse.move(edge.x + edge.width - 2, edge.y + 10);
    await page.mouse.down();
    await page.mouse.move(edge.x + edge.width * 0.5, edge.y + 10, { steps: 4 });
    await page.mouse.up();
    const { p, ...odd } = (await savedBaustein(page)).notes[0];
    assert.ok(odd.len % 1 && odd.fit, `nicht krumm gestaucht: ${JSON.stringify(odd)}`);
    await drag([4, 9], [8, 11]);
    assert.equal(await marked(), 1);
    await page.keyboard.press('ArrowUp');
    const { p: higher, ...after } = (await savedBaustein(page)).notes[0];
    assert.ok(higher > p, 'der Ton ist nicht höher');
    assert.deepEqual(after, odd, 'Verschieben verändert Länge oder Stauchen');
  },

  'Länge eines Tons frei ziehen und eintippen, abschneiden und stauchen': async (page) => {
    await synthBaustein(page, 'Hoover');
    const cell = async (s) => (await page.$(`.ed-notes .ed-row:nth-child(4) .cell:nth-child(${s + 2})`)).boundingBox();
    const note = async () => (await savedBaustein(page)).notes[0];
    const label = () => page.$eval('.ed-notes .sound-block-len', (el) => el.textContent);
    // Zieht das Ende des Tons von einer Stelle (in Steps) zu einer anderen.
    const drag = async (from, to, key) => {
      const at = async (x) => { const c = await cell(Math.min(15, Math.ceil(x) - 1)); return c.x + c.width - (Math.ceil(x) - x) * (await cell(0)).width; };
      const { y, height } = await cell(0);
      await page.mouse.move(await at(from) - 2, y + height / 2);
      await page.mouse.down();
      if (key) await page.keyboard.down(key);
      await page.mouse.move(await at(to), y + height / 2, { steps: 5 });
      await page.mouse.up();
      if (key) await page.keyboard.up(key);
    };
    const step = 60 / (await saved(page)).tempo / 4;
    const comma = (v, n) => v.toFixed(n).replace('.', ',');
    await wait(500); // die Länge wird beim Öffnen gemessen
    await page.click('.ed-notes .ed-row:nth-child(4) .cell:nth-child(2)');
    const full = (await note()).len;
    assert.equal(await label(), `${comma(full * step, 2)} s`, 'auf dem Ton steht nicht, wie lang er ist');
    await page.waitForFunction(() => document.querySelector('.ed-notes .sound-block path').getAttribute('d')?.length > 200);

    // Abschneiden, mitten im Step.
    await hears(page, 'Ton nach dem Ziehen', () => drag(full, 1.5));
    let n = await note();
    assert.ok(Math.abs(n.len - 1.5) < 0.08 && !n.fit, `krumme Länge: ${JSON.stringify(n)}`);
    const [block, first] = [await (await page.$('.ed-notes .sound-block')).boundingBox(), await cell(0)];
    assert.ok(Math.abs(block.x + block.width - (await cell(2)).x + 4 + (2 - n.len) * first.width) < 4, 'das Bild endet nicht, wo der Ton endet');
    // Nah an der Grenze rastet er ein, mit Strg nicht.
    await drag(n.len, 2.06);
    assert.equal((await note()).len, 2, 'rastet nicht ein');
    await drag(2, 3.06, 'Control');
    n = await note();
    assert.ok(n.len > 3 && n.len < 3.15, `rastet trotz Strg ein: ${n.len}`);

    // Stauchen: der ganze Sound steckt in der neuen Länge.
    await press(page, 'Stauchen', '.ed-sec-notes');
    await drag(n.len, 1);
    n = await note();
    assert.equal(n.len, 1);
    assert.ok(n.fit >= n.len * step * 2, `nicht gestaucht: ${JSON.stringify(n)}`);
    assert.equal(await label(), `${comma(step, 2)} s · ×${comma(n.fit / step, 1)}`);

    // Klick auf den Ton: genaue Sekunden, und zurück zum Abschneiden.
    await page.click('.ed-notes .ed-row:nth-child(4) .cell:nth-child(2)');
    await scrolled(page);
    const size = (v) => page.$eval('.tune-size input', (el, x) => { if (x) { el.value = x; el.dispatchEvent(new Event('change')); } return el.value; }, v);
    assert.equal(Number(await size()), Math.round(step * 1000) / 1000);
    await size('0.237');
    n = await note();
    assert.ok(Math.abs(n.len * step - 0.237) < 0.001 && n.fit, `eingetippt: ${JSON.stringify(n)}`);
    await press(page, 'Abschneiden', '.tune-size');
    n = await note();
    assert.ok(Math.abs(n.len * step - 0.237) < 0.001 && !n.fit);
    await press(page, 'Stauchen', '.tune-size');
    const before = await note();
    assert.ok(before.fit);
    await page.keyboard.press('Escape');

    // Nach dem Neuladen ist alles noch da.
    await page.reload();
    await page.waitForSelector('#sound-list .card');
    assert.deepEqual(await savedOnce(page).then((song) => Object.values(song.bausteine).at(-1).notes[0]), before);
  },

  'Lang gezogene Töne sehen aus wie das Original, nur breiter': async (page) => {
    const { bad, tail } = await page.evaluate(async () => {
      const { Sound } = await import('./js/sounds.js');
      const { SYNTHS } = await import('./js/instruments.js');
      const s = new Sound(), bad = [], N = 12;
      for (const { id } of SYNTHS) for (const len of [0, -1]) for (const slow of [3, 7]) {
        const tune = len ? { len } : undefined;
        const [a, b] = await Promise.all([s.noteShape(id, 0, 0.55, tune, undefined, N), s.noteShape(id, 0, 0.55 * slow, tune, 0.55, N)]);
        const off = a.reduce((sum, v, i) => sum + Math.abs(v - b[i]), 0) / N;
        // Verzerrte und schwebende Klänge treffen es nur ungefähr, die mit Hall noch etwas weniger (sonst hörte man einzelne Echos).
        if (off > (['syn_aaah', 'syn_dub', 'ins_horn', 'ins_roehrenglocken'].includes(id) || id.startsWith('syn_solo_') ? 0.26 : 0.17)) bad.push(`${id} Länge ${len} ×${slow}: ${off.toFixed(2)}\n  ${a.map((v) => v.toFixed(2))}\n  ${b.map((v) => v.toFixed(2))}`);
      }
      // Hinter dem Ende eines gehaltenen Tons bleibt es bald still, auch wenn er sehr langsam läuft.
      const x = new Sound();
      x.setupDry(new OfflineAudioContext(1, 44100 * 6, 44100));
      x.out.connect(x.ctx.destination);
      x.playNote('syn_supersaw', 0, 3.8, 0, 1, undefined, undefined, Infinity, 0.5);
      const d = (await x.ctx.startRendering()).getChannelData(0);
      return { bad, tail: d.slice(44100 * 4.5).reduce((m, v) => Math.max(m, Math.abs(v)), 0) };
    });
    assert.deepEqual(bad, [], bad.join('\n'));
    assert.ok(tail < 0.01, `klingt lange nach: ${tail}`);
  },

  'Shift wechselt beim Ziehen am Rand zwischen Abschneiden und Stauchen': async (page) => {
    await synthBaustein(page, 'Hoover');
    const cell = async (s) => (await page.$(`.ed-notes .ed-row:nth-child(4) .cell:nth-child(${s + 2})`)).boundingBox();
    const note = async () => (await savedBaustein(page)).notes[0];
    const mode = () => page.$eval('.ed-sec-notes .size-modes .on', (el) => el.textContent);
    const grab = async (len) => { const c = await cell(len - 1); await page.mouse.move(c.x + c.width - 3, c.y + 10); await page.mouse.down(); };
    const pull = async (len) => { const c = await cell(len - 1); await page.mouse.move(c.x + c.width, c.y + 10, { steps: 4 }); };
    await wait(500); // die Länge wird beim Öffnen gemessen
    await page.click('.ed-notes .ed-row:nth-child(4) .cell:nth-child(2)');
    const full = (await note()).len;

    // Der Schalter zeigt es, solange Shift gedrückt ist.
    assert.equal(await mode(), 'Abschneiden');
    await page.keyboard.down('Shift');
    assert.equal(await mode(), 'Stauchen', 'der Schalter zeigt Shift nicht an');
    await grab(full);
    await pull(3);
    await page.mouse.up();
    await page.keyboard.up('Shift');
    assert.equal(await mode(), 'Abschneiden', 'der Schalter springt nicht zurück');
    let n = await note();
    assert.ok(n.len === 3 && n.fit, `mit Shift nicht gestaucht: ${JSON.stringify(n)}`);

    // Mitten im Ziehen, ohne die Maus zu bewegen: gedrückt wechselt es, losgelassen wieder zurück.
    await grab(3);
    await pull(2);
    const all = n.fit, near = (a, b) => Math.abs(a - b) < 0.001;
    assert.ok(near((await note()).fit, (all * 2) / 3), 'abgeschnitten ändert er sein Tempo');
    await page.keyboard.down('Shift');
    n = await note();
    assert.ok(n.len === 2 && near(n.fit, all), `Shift beim Ziehen: ${JSON.stringify(n)}`);
    await page.keyboard.up('Shift');
    assert.ok(near((await note()).fit, (all * 2) / 3), 'nach dem Loslassen bleibt der ganze Sound drin');
    await page.mouse.up();

    // Ist Stauchen eingestellt, schneidet Shift ab. Ein Klick mit Shift löscht nichts.
    await press(page, 'Stauchen', '.ed-sec-notes');
    await page.keyboard.down('Shift');
    assert.equal(await mode(), 'Abschneiden');
    await grab(2);
    await page.mouse.up();
    assert.equal((await note()).len, 2);
    await grab(2);
    await pull(1);
    await page.mouse.up();
    await page.keyboard.up('Shift');
    n = await note();
    assert.ok(n.len === 1 && near(n.fit, all / 3), `mit Shift nicht abgeschnitten: ${JSON.stringify(n)}`);
    assert.equal(await mode(), 'Stauchen');
  },

  'Gestauchten Ton abschneiden und den Rest wieder aufziehen': async (page) => {
    await synthBaustein(page, 'Hoover');
    const cell = async (s) => (await page.$(`.ed-notes .ed-row:nth-child(4) .cell:nth-child(${s + 2})`)).boundingBox();
    const note = async () => (await savedBaustein(page)).notes[0];
    const drag = async (from, to, key) => {
      const [a, b] = [await cell(from - 1), await cell(to - 1)];
      if (key) await page.keyboard.down(key);
      await page.mouse.move(a.x + a.width - 3, a.y + 10);
      await page.mouse.down();
      await page.mouse.move(b.x + b.width, b.y + 10, { steps: 5 });
      await page.mouse.up();
      if (key) await page.keyboard.up(key);
    };
    const same = (n, len, fit, what) => assert.ok(n.len === len && Math.abs((n.fit ?? 0) - fit) < 0.001, `${what}: ${JSON.stringify(n)} statt ${len}, ${fit}`);
    await wait(500); // die Länge wird beim Öffnen gemessen
    await page.click('.ed-notes .ed-row:nth-child(4) .cell:nth-child(2)');
    const { len } = await note(), step = 60 / (await saved(page)).tempo / 4;
    await drag(len, 16, 'Shift');
    const all = (await note()).fit;
    same(await note(), 16, len * step, 'aufgezogen');

    // Wie Gabor: in der Mitte durchschneiden, dann die erste Hälfte wieder auf die volle Länge ziehen.
    await hears(page, 'abgeschnittener Ton', () => drag(16, 8));
    same(await note(), 8, all / 2, 'abgeschnitten');
    await drag(8, 16, 'Shift');
    same(await note(), 16, all / 2, 'wieder aufgezogen');
    // Ohne Shift länger: im selben Tempo kommt mehr vom Sound dazu.
    await drag(16, 4);
    await drag(4, 8);
    same(await note(), 8, all / 4, 'im selben Tempo länger');

    // Im Feld „Edit“ gibt es das normale Tempo und den ganzen Sound zurück.
    await page.click('.ed-notes .ed-row:nth-child(4) .cell:nth-child(2)');
    await scrolled(page);
    await press(page, 'Abschneiden', '.tune-size');
    same(await note(), 8, 0, 'normales Tempo');
    await press(page, 'Stauchen', '.tune-size');
    assert.ok((await note()).fit > all / 2, 'nicht der ganze Sound');
    await press(page, 'Abschneiden', '.tune-size');
    await page.keyboard.press('Escape');

    // Auch ein nie gestauchter Ton wird so aufgezogen, wie man ihn sieht.
    await drag(8, 1);
    await drag(1, 4, 'Shift');
    same(await note(), 4, step, 'kurzen Ton aufgezogen');
  },

  'Neue Töne werden so lang wie der zuletzt benutzte oder wie ausgewählt': async (page) => {
    await synthBaustein(page, 'Hoover');
    const at = (row, s) => `.ed-notes .ed-row:nth-child(${row}) .cell:nth-child(${s + 2})`;
    const box = async (row, s) => (await page.$(at(row, s))).boundingBox();
    // Der neueste Ton steht immer an einer eigenen Stelle.
    const put = async (row, s) => { await scrolled(page); await page.click(at(row, s)); return (await savedBaustein(page)).notes.find((n) => n.s === s); };
    const chosen = () => page.$eval('.ed-new-len select', (el) => el.selectedOptions[0].textContent);
    const drag = async (row, from, to, key) => {
      const [a, b] = [await box(row, from), await box(row, to)];
      if (key) await page.keyboard.down(key);
      await page.mouse.move(a.x + a.width - 3, a.y + 10);
      await page.mouse.down();
      await page.mouse.move(b.x + b.width, b.y + 10, { steps: 5 });
      await page.mouse.up();
      if (key) await page.keyboard.up(key);
    };
    await wait(500); // die Länge wird beim Öffnen gemessen
    const full = (await put(4, 0)).len;
    assert.ok(full > 2);
    assert.equal(await chosen(), 'Volle Länge');

    // Gekürzt: Die nächsten werden genauso.
    await drag(4, full - 1, 0);
    assert.equal(await chosen(), '1 Step');
    assert.equal((await put(6, 1)).len, 1);
    assert.equal((await put(8, 2)).len, 1);
    // Gestaucht, auch krumm.
    await drag(8, 2, 3, 'Shift');
    const model = (await savedBaustein(page)).notes.find((n) => n.s === 2);
    assert.ok(model.len === 2 && model.fit);
    assert.match(await chosen(), /^Wie zuletzt: .* s · ×/);
    const same = await put(10, 4);
    assert.deepEqual([same.len, same.fit], [model.len, model.fit]);
    // Ein Klick auf einen anderen Ton übernimmt dessen Länge, ausgewählt geht es auch, und zurück zur vollen.
    await scrolled(page);
    await page.click(at(4, 0));
    assert.equal(await chosen(), '1 Step');
    await page.select('.ed-new-len select', '4');
    assert.equal((await put(12, 6)).len, 4);
    // Im Feld „Edit“ eingetippt.
    await scrolled(page);
    await page.click(at(12, 6));
    await scrolled(page);
    await page.$eval('.tune-size input', (el) => { el.value = '0.25'; el.dispatchEvent(new Event('change')); });
    await page.keyboard.press('Escape');
    await scrolled(page);
    const typed = await put(14, 8), step = 60 / (await saved(page)).tempo / 4;
    assert.ok(Math.abs(typed.len * step - 0.25) < 0.002 && !typed.fit, JSON.stringify(typed));
    // Andere Klangfarben behalten ihre eigene Länge.
    await addSound(page, 'Rave-Stab');
    await scrolled(page);
    assert.equal(await chosen(), 'Volle Länge');
    await press(page, 'Hoover', '.ed-sounds');
    assert.match(await chosen(), /^Wie zuletzt/);
    await page.select('.ed-new-len select', '');
    assert.equal((await put(4, 12)).len, full);
  },

  'Linken Rand eines Tons ziehen: Der Rest bleibt stehen und klingt wie vorher': async (page) => {
    await synthBaustein(page, 'Hoover');
    const cell = async (s) => (await page.$(`.ed-notes .ed-row:nth-child(4) .cell:nth-child(${s + 2})`)).boundingBox();
    const notes = async () => (await savedBaustein(page)).notes, note = async () => (await notes())[0];
    // Zieht den linken (left) oder rechten Rand auf die Linie vor Step `to`.
    const drag = async (from, to, { left = false, key } = {}) => {
      const a = await cell(left ? from : from - 1), z = await cell(Math.min(15, to));
      if (key) await page.keyboard.down(key);
      await page.mouse.move(left ? a.x + 3 : a.x + a.width - 3, a.y + 10);
      await page.mouse.down();
      await page.mouse.move(to > 15 ? z.x + z.width : z.x, a.y + 10, { steps: 6 });
      await page.mouse.up();
      if (key) await page.keyboard.up(key);
    };
    const same = async (s, len, fit, skip, what) => {
      const n = await note(), near = (a, b) => Math.abs((a ?? 0) - b) < 0.001;
      assert.ok(n.s === s && near(n.len, len) && near(n.fit, fit) && near(n.skip, skip), `${what}: ${JSON.stringify(n)} statt ${[s, len, fit, skip]}`);
    };
    await wait(500); // die Länge wird beim Öffnen gemessen
    await page.click('.ed-notes .ed-row:nth-child(4) .cell:nth-child(2)');
    await drag((await note()).len, 16, { key: 'Shift' });
    const { fit } = await note();

    // Wie Gabor: linke Hälfte weg, nach vorn schieben, mit Shift wieder aufziehen.
    await hears(page, 'rechte Hälfte', () => drag(0, 8, { left: true }));
    await same(8, 8, fit / 2, fit / 2, 'linke Hälfte weg');
    await ctrl(page, 'z');
    await scrolled(page);
    await same(0, 16, fit, 0, 'rückgängig');
    await drag(0, 8, { left: true });
    await drag(8, 4, { left: true });
    await same(4, 12, fit * 0.75, fit / 4, 'Anfang zurückgezogen');
    await drag(4, 0, { left: true });
    await same(0, 16, fit, 0, 'ganz zurückgezogen');
    await drag(0, 8, { left: true });
    const [a, z] = [await cell(11), await cell(3)];
    await page.mouse.move(a.x + a.width / 2, a.y + 10);
    await page.mouse.down();
    await page.mouse.move(z.x + z.width / 2, z.y + 10, { steps: 6 });
    await page.mouse.up();
    await same(0, 8, fit / 2, fit / 2, 'nach vorn geschoben');
    await drag(8, 16, { key: 'Shift' });
    await same(0, 16, fit / 2, fit / 2, 'aufgezogen');
    // Rechts abgeschnitten bleibt der Anfang weg. Links mit Shift wird gestaucht.
    await drag(16, 8);
    await same(0, 8, fit / 4, fit / 2, 'rechts abgeschnitten');
    await drag(0, 4, { left: true, key: 'Shift' });
    await same(4, 4, fit / 4, fit / 2, 'links gestaucht');
    // Einen Ton derselben Höhe davor überdeckt er nicht.
    await page.select('.ed-new-len select', '');
    await page.click('.ed-notes .ed-row:nth-child(4) .cell:nth-child(2)');
    await drag(4, 0, { left: true, key: 'Shift' });
    assert.equal((await notes()).length, 2, 'der Ton davor ist weg');

    // Im Feld „Edit“ holt ein Knopf den Anfang zurück.
    const late = async () => (await notes()).find((n) => n.skip);
    const n = await late();
    await page.click(`.ed-notes .ed-row:nth-child(4) .cell:nth-child(${n.s + 2})`);
    await scrolled(page);
    await press(page, 'Anfang zurückholen', '.tune-size');
    assert.equal(await late(), undefined);
    assert.ok(await page.$eval('.tune-start', (el) => el.hidden));
  },

  'Töne ohne Anfang klingen wie der Rest des ganzen Tons': async (page) => {
    const bad = await page.evaluate(async () => {
      const { Sound } = await import('./js/sounds.js');
      const { SYNTHS } = await import('./js/instruments.js');
      await (await import('./js/piano.js')).pianoLoaded; // sonst wechselt das Piano mittendrin von der Vertretung zur Aufnahme
      await (await import('./js/sounds.js')).soundsLoaded(SYNTHS.map((s) => s.id)); // ohne Lautsprecher bleiben die Instrumente sonst stumm
      const RATE = 44100, N = 12, bad = [];
      // Wie laut es ab `from` in N Abschnitten ist.
      const loud = async (id, tune, from, sec, dur, fit, skip) => {
        const s = new Sound();
        s.setupDry(new OfflineAudioContext(1, Math.ceil(RATE * (from + sec)), RATE));
        s.out.connect(s.ctx.destination);
        await s.prepareNote(id, 0, dur, tune, fit, skip);
        s.playNote(id, 0, dur, 0, 1, tune, undefined, Infinity, fit, skip);
        const d = (await s.ctx.startRendering()).getChannelData(0).subarray(Math.round(from * RATE));
        return Array.from({ length: N }, (_, k) => { let sum = 0; for (let i = Math.floor((k / N) * d.length); i < ((k + 1) / N) * d.length; i++) sum += d[i] ** 2; return Math.sqrt((sum * N) / d.length); });
      };
      for (const { id } of SYNTHS) for (const tune of [undefined, { len: -0.5 }]) for (const [what, whole, rest] of [
        ['normal', [0.6], [0.3, undefined, 0.3]],
        ['langsam', [2, 0.5], [1, 0.25, 0.25]],
        ['schnell', [0.3, 0.6], [0.15, 0.3, 0.3]],
      ]) {
        const gone = whole[0] / 2;
        const a = await loud(id, tune, gone, gone + 0.2, ...whole), b = await loud(id, tune, 0, gone + 0.2, ...rest);
        const off = Math.max(...a.map((v, i) => Math.abs(v - b[i]))) / Math.max(...a, 1e-3);
        if (!b.every(Number.isFinite) || off > 0.3) bad.push(`${id} ${what} ${tune ? 'kurz' : ''}: ${off.toFixed(2)}\n  ${a.map((v) => v.toFixed(3))}\n  ${b.map((v) => v.toFixed(3))}`);
      }
      // Auch im Export, und wenn der Clip in der Zeitleiste selbst noch vorn gekürzt ist.
      const data = await import('./js/data.js');
      const { bounceSong } = await import('./js/bounce.js');
      const song = data.loadSong(data.importSong(JSON.stringify({
        tempo: 120, songBars: 4, nextId: 9, sections: [], tracks: [{ id: 'e1', name: 'Ebene 1' }], sounds: ['syn_laser'],
        bausteine: Object.fromEntries([['a', { s: 0, len: 16, fit: 0.4 }], ['b', { s: 8, len: 8, fit: 0.2, skip: 0.2 }]].map(([id, n]) => [id, { name: id, color: '#ff4d6d', steps: 16, notes: [{ sound: 'syn_laser', p: 0, ...n }] }])),
        clips: [{ track: 'e1', baustein: 'a', start: 0 }],
      }), 'Test'));
      const s = new Sound();
      const half = async (clip, from) => {
        song.clips = [{ track: 'e1', start: 0, ...clip }];
        data.resolveAll(song);
        const { sides: [d], rate } = await bounceSong(song, s);
        return [0, 1, 2, 3].map((k) => d.subarray((from + k * 0.2) * rate, (from + (k + 1) * 0.2) * rate).reduce((m, v) => Math.max(m, Math.abs(v)), 0));
      };
      const whole = await half({ baustein: 'a' }, 1.1), rest = await half({ baustein: 'b' }, 1.1), later = await half({ baustein: 'b', start: 4, from: 10, to: 16 }, 2);
      if (!(whole[0] > 0.01) || whole.some((v, i) => Math.abs(v - rest[i]) > whole[0] * 0.2)) bad.push(`Export: ${whole} / ${rest}`);
      const cut = await half({ baustein: 'a' }, 1.25);
      // Dasselbe bei einem Ton, der selbst noch ganz ist: Er klingt am Schnitt weiter und schlägt nicht neu an.
      const plain = await half({ baustein: 'a', start: 4, from: 10, to: 16 }, 2);
      if (cut.slice(0, 3).some((v, i) => Math.abs(v - plain[i]) > cut[0] * 0.25)) bad.push(`gekürzter Clip mit ganzem Ton: ${cut} / ${plain}`);
      if (cut.slice(0, 3).some((v, i) => Math.abs(v - later[i]) > cut[0] * 0.25)) bad.push(`gekürzter Clip: ${cut} / ${later}`);
      return bad;
    });
    assert.deepEqual(bad, [], bad.join('\n'));
  },

  'Länge einer Klang-Datei im Raster ziehen, abschneiden und stauchen': async (page) => {
    await press(page, 'Neuer Baustein', '#library');
    await dropFile(page, 'Ansage', sineWav(44100, 0.8));
    await scrolled(page);
    await page.click('.ed-drums .cell');
    await page.click('.ed-drums .cell'); // die Griffe hat nur der ausgewählte Schlag
    await scrolled(page);
    const size = async () => Object.values((await savedBaustein(page)).hitSizes || {})[0]?.[0];
    const drag = async (to) => {
      const grip = await (await page.$('.ed-drums .sound-block-grip.right')).boundingBox(), c = await (await page.$(`.ed-drums .cell:nth-child(${to + 1})`)).boundingBox();
      await page.mouse.move(grip.x + grip.width - 2, grip.y + 10);
      await page.mouse.down();
      await page.mouse.move(c.x + c.width, grip.y + 10, { steps: 5 });
      await page.mouse.up();
    };
    const label = () => page.$eval('.ed-drums .sound-block-len', (el) => el.textContent);
    assert.equal(await label(), '0,80 s');
    await hears(page, 'gekürzte Datei', () => drag(3));
    assert.deepEqual(await size(), { len: 3 });
    await drag(12);
    assert.equal(await size(), undefined, 'länger als die Datei geht nicht');
    await press(page, 'Stauchen', '.ed-sec-drums');
    await drag(4);
    assert.deepEqual(await size(), { len: 4, fit: 1 });
    assert.match(await label(), / · ×\d,\d$/);
    // Abgeschnitten bleibt sie so schnell, und wieder aufgezogen wird nur, was übrig ist.
    const speed = async () => (await label()).split(' · ')[1], before = await speed();
    await press(page, 'Abschneiden', '.ed-sec-drums');
    await hears(page, 'gestauchte und gekürzte Datei', () => drag(2));
    assert.deepEqual(await size(), { len: 2, fit: 0.5 });
    assert.equal(await speed(), before);
    await drag(12);
    assert.deepEqual(await size(), { len: 4, fit: 1 }, 'mehr als die ganze Datei geht nicht');
    await drag(2);
    await press(page, 'Stauchen', '.ed-sec-drums');
    await drag(4);
    assert.deepEqual(await size(), { len: 4, fit: 0.5 });
    // Links abschneiden: Der Rest bleibt stehen. Nach links kommt der Anfang wieder.
    const sizes = async () => { const b = await savedBaustein(page); return [Object.values(b.pattern)[0].flatMap((on, i) => (on ? [i] : [])), Object.values(b.hitSizes || {})[0]]; };
    const dragLeft = async (to) => {
      const grip = await (await page.$('.ed-drums .sound-block-grip.left')).boundingBox(), c = await (await page.$(`.ed-drums .cell:nth-child(${to + 2})`)).boundingBox();
      await page.mouse.move(grip.x + 2, grip.y + 10);
      await page.mouse.down();
      await page.mouse.move(c.x, grip.y + 10, { steps: 5 });
      await page.mouse.up();
    };
    await press(page, 'Abschneiden', '.ed-sec-drums');
    await hears(page, 'Datei ohne Anfang', () => dragLeft(2));
    assert.deepEqual(await sizes(), [[2], { 2: { len: 2, fit: 0.25, skip: 0.25 } }]);
    await dragLeft(0);
    assert.deepEqual(await sizes(), [[0], { 0: { len: 4, fit: 0.5 } }]);
    // Ein Klick auf den Griff trifft das Kästchen darunter.
    const grip = await (await page.$('.ed-drums .sound-block-grip.right')).boundingBox();
    await page.mouse.click(grip.x + 5, grip.y + 10);
    assert.equal(Object.values((await savedBaustein(page)).pattern)[0].filter((v) => v).length, 2);
    await hears(page, 'Baustein mit gestauchter Datei', () => page.click('.ed-play'));
    await page.click('.ed-play');
    const song = await savedOnce(page);
    assert.deepEqual(Object.values(Object.values(song.bausteine).at(-1).hitSizes)[0][0], { len: 4, fit: 0.5 }, 'nach dem Neuladen');
  },

  'Drum-Raster mit Klang-Dateien bleibt übersichtlich: Kurve und Griffe nur am angeklickten Schlag': async (page) => {
    await press(page, 'Neuer Baustein', '#library');
    await dropFile(page, 'Ansage', sineWav(44100, 0.38));
    await scrolled(page);
    const cell = (s) => `.ed-drums .ed-row:nth-child(2) .cell:nth-child(${s + 2})`;
    for (const s of [0, 4, 8, 12]) await page.click(cell(s));
    // Welche Schläge zeigen ihre Kurve, welche Griffe kann man anfassen?
    const shown = () => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(
      ['svg', '.sound-block-len', '.sound-block-grip'].map((sel) => [...document.querySelectorAll(`.ed-drums .sound-block ${sel}`)].filter((el) => el.getClientRects().length).length))))));
    assert.deepEqual(await shown(), [0, 0, 0]);
    assert.equal((await page.$$('.ed-drums .sound-block')).length, 4, 'die Linie für die Länge fehlt');
    await page.click(cell(4));
    assert.deepEqual(await shown(), [1, 1, 2]);
    // Freie Steps daneben nehmen Klicks weiter an, auch unter der offenen Kurve.
    await scrolled(page);
    await page.click(cell(5));
    const hits = async () => Object.values((await savedBaustein(page)).pattern)[0].flatMap((v, s) => (v ? [s] : []));
    assert.deepEqual(await hits(), [0, 4, 5, 8, 12]);
    await page.keyboard.press('Escape');
    await scrolled(page);
    assert.deepEqual(await shown(), [0, 0, 0]);
    // Mehrere ausgewählt: nur Rahmen, keine Kurven.
    await page.click(cell(0));
    await scrolled(page);
    await page.keyboard.down('Shift');
    await page.click(cell(8));
    await page.keyboard.up('Shift');
    assert.equal((await page.$$('.ed-drums .cell.marked')).length, 2);
    assert.deepEqual(await shown(), [0, 0, 0]);
  },

  'Gestauchte Sounds enden pünktlich, behalten ihre Tonhöhe und sind ganz drin': async (page) => {
    const { bad, file, files } = await page.evaluate(async () => {
      const { Sound } = await import('./js/sounds.js');
      const { Player } = await import('./js/player.js');
      const { SYNTHS } = await import('./js/instruments.js');
      await (await import('./js/piano.js')).pianoLoaded; // sonst wechselt das Piano mittendrin von der Vertretung zur Aufnahme
      await (await import('./js/sounds.js')).soundsLoaded(SYNTHS.map((s) => s.id)); // ohne Lautsprecher bleiben die Instrumente sonst stumm
      const { cleanNotes, setLength, normalize } = await import('./js/data.js');
      const RATE = 44100, bad = [];
      let seed; // jedes Mal dasselbe Rauschen
      Math.random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
      const render = async (play, sec = 1.5) => {
        seed = 1;
        const s = new Sound();
        s.setupDry(new OfflineAudioContext(1, RATE * sec, RATE));
        s.out.connect(s.ctx.destination);
        play(s);
        return (await s.ctx.startRendering()).getChannelData(0);
      };
      const loud = (d, a, b) => { let sum = 0; for (let i = Math.floor(a * RATE); i < b * RATE; i++) sum += d[i] ** 2; return Math.sqrt(sum / ((b - a) * RATE)); };
      for (const { id } of SYNTHS) {
        const whole = await render((s) => s.playNote(id, 0, 0.6, 0));
        const same = await render((s) => s.playNote(id, 0, 0.6, 0, 1, undefined, undefined, Infinity, 0.6));
        if (whole.some((v, i) => Math.abs(v - same[i]) > 1e-3)) bad.push(`${id}: ungestaucht klingt es anders`);
        const half = await render((s) => s.playNote(id, 0, 0.3, 0, 1, undefined, undefined, Infinity, 0.6));
        if (half.some((v) => !Number.isFinite(v))) bad.push(`${id}: kaputte Werte`);
        const top = (d) => d.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
        if (top(half) > top(whole) * 1.6 || top(half) < top(whole) * 0.5) bad.push(`${id}: ${(top(half) / top(whole)).toFixed(2)}× so laut`);
        // Der Verlauf ist derselbe, nur doppelt so schnell. Schwebungen und Hall behalten ihr Tempo, deshalb nur ungefähr.
        const wave = (d, k) => [0, 1, 2, 3, 4, 5].map((i) => loud(d, i * 0.1 * k, (i + 1) * 0.1 * k));
        const a = wave(whole, 1), b = wave(half, 0.5), most = Math.max(...a);
        const off = Math.max(...a.map((v, i) => Math.abs(v - b[i]))) / most;
        // Bei den echten Aufnahmen singen oder geigen viele Menschen zusammen, die schweben stärker gegeneinander.
        if (off > (id.startsWith('syn_rave_') || id === 'ins_streicher' ? 0.6 : 0.45)) bad.push(`${id}: anderer Verlauf (${off.toFixed(2)}) ${a.map((v) => v.toFixed(3))} / ${b.map((v) => v.toFixed(3))}`);
      }
      // Ein Klavierton klingt gestaucht am Ende leiser als abgeschnitten, denn er ist dort schon verklungen.
      const [cutOff, whole] = await Promise.all([undefined, 0.9].map((fit) => render((s) => s.playNote('syn_piano', 0, 0.3, 0, 1, undefined, undefined, Infinity, fit))));
      if (!(loud(whole, 0.22, 0.29) < loud(cutOff, 0.22, 0.29) * 0.5)) bad.push('gestaucht klingt wie abgeschnitten');
      // Eine Klang-Datei: 0,8 Sekunden in 0,4.
      const crossings = (d, a, b) => { let n = 0; for (let i = a * RATE; i < b * RATE; i++) if (d[i] >= 0 !== d[i + 1] >= 0) n++; return n; };
      const smp = (s) => { const buf = s.sampleBuffers.xyz = s.ctx.createBuffer(1, 0.8 * RATE, RATE); buf.getChannelData(0).forEach((_, i, d) => { d[i] = Math.sin((i / RATE) * 2 * Math.PI * 200) * 0.5; }); return s; };
      const plain = await render((s) => smp(s).play('xyz', 0)), squeezed = await render((s) => smp(s).play('xyz', 0, 1, undefined, undefined, Infinity, 0, 0.4));
      const file = { rest: loud(squeezed, 0.45, 0.8), inside: loud(squeezed, 0.3, 0.38), pitch: crossings(squeezed, 0.1, 0.3) / crossings(plain, 0.1, 0.3) };
      // Was der Player daraus macht, auch schneller und mit fehlendem Anfang.
      const calls = [];
      const player = new Player({ play: (...a) => calls.push(a), playNote: (...a) => calls.push(a) }, null);
      const b = normalize({ name: 'x', steps: 16, instruments: ['stab'], notes: [{ s: 0, p: 0, len: 4.5, sound: 'stab', fit: 0.9 }] });
      Object.assign(b, { hits: [{ id: 'kick', s: 0, v: 1, size: { len: 6 } }, { id: 'clap', s: 0, v: 1, size: { len: 6, fit: 1 } }, { id: 'snare', s: 0, v: 1, size: { len: 6, fit: 0.5 } }], hitsAt: [], resolvedNotes: [{ ...b.notes[0], vol: 1 }], notesAt: [] });
      player.song = { tempo: 150, tracks: [], free: new Proxy({}, { get: () => [] }), bausteine: { b }, clips: [{ baustein: 'b', start: 0, from: 2, to: 16, speed: 2 }] };
      player.mode = 'song';
      player._schedule(0, 0);
      const round = (v) => Math.round(v * 1e4) / 1e4;
      const files = Object.fromEntries(calls.map((c) => [c[0], c[0] === 'stab' ? { dur: round(c[2]), fit: round(c[8]) } : { until: c[5] === Infinity ? null : round(c[5]), skip: round(c[6]), fit: round(c[7]) }]));
      // Alte Songs: ganze Längen bleiben genau, wie sie sind.
      const old = [{ s: 0, p: 0, len: 3, sound: 'stab' }, { s: 4, p: 0, len: 1, sound: 'stab' }];
      if (JSON.stringify(cleanNotes(old, 16)) !== JSON.stringify(old)) bad.push('alte Töne ändern sich');
      const cut = normalize({ name: 'x', steps: 8, instruments: [], notes: [{ s: 0, p: 0, len: 8, sound: 'stab', fit: 1.6 }] });
      setLength(cut, 4);
      if (cut.notes[0].len !== 4 || cut.notes[0].fit !== 0.8) bad.push(`gekürzter Baustein: ${JSON.stringify(cut.notes)}`);
      return { bad, file, files };
    });
    assert.deepEqual(bad, []);
    assert.ok(file.rest < 0.001 && file.inside > 0.1 && Math.abs(file.pitch - 2) < 0.1, JSON.stringify(file));
    assert.deepEqual(files, { kick: { until: 0.2, skip: 0.1, fit: 0 }, clap: { until: null, skip: 0.1, fit: 0.3 }, snare: { until: 0.2, skip: 0.1, fit: 0.6 }, stab: { dur: 0.125, fit: 0.5 } });
  },

  'Kasten von außerhalb des Rasters aufziehen, mit Shift von überall': async (page) => {
    await synthBaustein(page, 'Rave-Stab');
    await addSound(page, 'Kick');
    await scrolled(page);
    const note = (row, s) => `.ed-notes .ed-row:nth-child(${row}) .cell:nth-child(${s + 2})`;
    const hit = (s) => `.ed-drums .ed-row:nth-child(2) .cell:nth-child(${s + 2})`;
    const at = async (sel, fx = 0.4, fy = 0.5) => { const c = await (await page.$(sel)).boundingBox(); return [c.x + c.width * fx, c.y + c.height * fy]; };
    const drag = async (from, to, key) => {
      if (key) await page.keyboard.down(key);
      await page.mouse.move(...from);
      await page.mouse.down();
      await page.mouse.move(...to, { steps: 12 });
      await page.mouse.up();
      if (key) await page.keyboard.up(key);
      await scrolled(page);
    };
    const notes = async () => ((await savedBaustein(page)).notes ?? []).map((n) => [n.s, n.len]);
    const marked = () => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(
      ['.ed-notes .sound-block.marked', '.ed-drums .cell.marked'].map((sel) => document.querySelectorAll(sel).length))))));

    await drag(await at(note(4, 0)), await at(note(4, 13)));
    assert.deepEqual(await notes(), [[0, 14]], 'Ton setzen geht nicht');
    assert.deepEqual(await marked(), [0, 0]);

    // Wie bei Gabor: vier kurze Töne direkt über einem langen. Rechts über der Taktleiste anfangen, nach links unten bis an den langen Ton.
    for (const s of [12, 10, 8, 6]) { await page.click(note(3, s)); }
    const all = await notes();
    assert.equal(all.length, 5);
    const title = await (await page.$('.ed-sec-notes .ed-sec-head')).boundingBox();
    const corner = await at(note(4, 5), 0.8, 0.2);
    await drag([(await at(note(3, 15)))[0], title.y + title.height / 2], corner);
    assert.deepEqual(await marked(), [4, 0], 'der Kasten von oben trifft nicht genau die kurzen Töne');
    assert.deepEqual(await notes(), all, 'der Kasten verändert Töne');
    assert.ok(!/Synth|Grundton/.test(await page.evaluate(() => String(getSelection()))), 'der Kasten markiert Text');
    // Klick daneben hebt auf. In der Taktleiste und unter dem Raster geht es genauso los.
    await page.mouse.click((await at(note(3, 15)))[0], title.y + title.height / 2);
    assert.deepEqual(await marked(), [0, 0], 'Klick daneben hebt die Auswahl nicht auf');
    await drag(await at('.ed-notes .ed-num:nth-child(16)'), corner);
    assert.deepEqual(await marked(), [4, 0]);
    // Ohne Shift fängt die Auswahl neu an, mit Shift kommt etwas dazu, auch auf einem Ton angefangen.
    await page.$eval('.ed-info', (el) => el.scrollIntoView({ block: 'end' }));
    const info = await (await page.$('.ed-info')).boundingBox();
    await drag([(await at(note(4, 1)))[0], info.y + info.height / 2], await at(note(4, 0)));
    assert.deepEqual(await marked(), [1, 0]);
    await drag(await at(note(3, 6)), await at(note(3, 8)), 'Shift');
    assert.deepEqual(await marked(), [3, 0]);
    assert.deepEqual(await notes(), all);
    await page.keyboard.press('Escape');

    await page.$eval('.ed-sec-drums', (el) => el.scrollIntoView({ block: 'center' }));
    // Drums: ohne Shift wird gemalt, mit Shift oder von der Taktleiste aus ausgewählt.
    await drag(await at(hit(0)), await at(hit(5)));
    await drag(await at(hit(1)), await at(hit(3)), 'Shift');
    assert.deepEqual(await marked(), [0, 3]);
    await page.keyboard.down('Shift');
    await page.click(hit(1));
    await page.click(hit(9));
    await page.keyboard.up('Shift');
    assert.deepEqual(await marked(), [0, 2]);
    await drag(await at('.ed-drums .ed-num:nth-child(6)'), await at(hit(3)));
    assert.deepEqual(await marked(), [0, 2]);
    await page.keyboard.press('Delete');
    const { pattern } = await savedBaustein(page);
    assert.deepEqual(pattern.kick.flatMap((v, s) => (v ? [s] : [])), [0, 1, 2, 5]);
    assert.deepEqual(await notes(), all);
  },

  'Beim Ziehen Strg loslassen verschiebt doch nur, Esc bricht ab': async (page) => {
    await synthBaustein(page, 'Rave-Stab');
    await addSound(page, 'Kick');
    await scrolled(page);
    const note = (row, s) => `.ed-notes .ed-row:nth-child(${row}) .cell:nth-child(${s + 2})`;
    const hit = (s) => `.ed-drums .ed-row:nth-child(2) .cell:nth-child(${s + 2})`;
    const at = async (sel, fx = 0.4) => { const c = await (await page.$(sel)).boundingBox(); return [c.x + c.width * fx, c.y + c.height / 2]; };
    const move = async (sel, fx) => page.mouse.move(...await at(sel, fx), { steps: 6 });
    const grab = async (sel, fx, button) => { await page.mouse.move(...await at(sel, fx)); await page.mouse.down({ button }); };
    const state = async () => { const { notes, pattern, hitVolumes } = await savedBaustein(page); return { notes, pattern, hitVolumes }; };
    const spots = async () => (await state()).notes.map((n) => n.s);
    for (const s of [0, 3]) { await grab(note(6, s)); await move(note(6, s + 1)); await page.mouse.up(); }
    await grab(hit(0));
    await move(hit(3));
    await page.mouse.up();
    const start = await state();

    // Strg gedrückt: Kopie. Losgelassen, ohne die Maus zu bewegen: das Original kommt mit. Wieder gedrückt: Kopie.
    await page.keyboard.down('Control');
    await grab(note(6, 3));
    await move(note(6, 9));
    assert.deepEqual(await spots(), [0, 3, 9]);
    await page.keyboard.up('Control');
    assert.deepEqual(await spots(), [0, 9], 'Strg losgelassen bleibt beim Kopieren');
    await page.keyboard.down('Control');
    assert.deepEqual(await spots(), [0, 3, 9], 'Strg wieder gedrückt kopiert nicht');
    await page.keyboard.up('Control');
    await move(note(6, 12));
    await page.mouse.up();
    assert.deepEqual(await spots(), [0, 12]);
    // Das ist ein einziger Schritt.
    await ctrl(page, 'z');
    assert.deepEqual(await state(), start, 'Strg beim Ziehen macht mehrere Schritte daraus');

    // Esc bricht jede Art zu ziehen ab. Der Editor bleibt offen, und Loslassen macht nichts mehr.
    const drags = {
      Verschieben: [note(6, 3), note(3, 9)],
      Kopieren: [note(6, 3), note(3, 9), { key: 'Control' }],
      'Ton setzen': [note(8, 2), note(8, 7)],
      Länge: [note(6, 4), note(6, 10), { fx: 0.96 }],
      Kasten: [note(3, 0), note(9, 9)],
      'Töne löschen': [note(6, 0), note(6, 5), { button: 'right' }],
      'Schläge malen': [hit(6), hit(12)],
      'Schläge löschen': [hit(0), hit(3), { button: 'right' }],
      Volume: ['.ed-levels .level:nth-child(2)', '.ed-levels .level:nth-child(6)'],
      'Volume der Schläge': ['.ed-hit-levels .level:nth-child(2)', '.ed-hit-levels .level:nth-child(6)'],
    };
    for (const [what, [from, to, { key, fx, button } = {}]] of Object.entries(drags)) {
      if (what.startsWith('Volume')) await page.$eval(from.split(' ')[0], (el) => el.scrollIntoView({ block: 'center' }));
      if (key) await page.keyboard.down(key);
      await grab(from, fx, button);
      await move(to);
      if (what !== 'Kasten') assert.notDeepEqual(await state(), start, `${what}: Ziehen verändert nichts`);
      await page.keyboard.press('Escape');
      assert.deepEqual(await state(), start, `${what}: Esc bricht nicht ab`);
      await move(from);
      await move(to);
      await page.mouse.up({ button });
      if (key) await page.keyboard.up(key);
      assert.deepEqual(await state(), start, `${what}: nach Esc geht es weiter`);
      assert.equal(await page.$('.note-box'), null);
      assert.ok(await page.$eval('#editor', (el) => !el.hidden), `${what}: Esc schließt den Editor`);
    }
    // Und danach geht alles wieder normal.
    await grab(note(6, 3));
    await move(note(6, 9));
    await page.mouse.up();
    assert.deepEqual(await spots(), [0, 9]);
  },

  'Lautstärke pro Drum-Schlag': async (page) => {
    await press(page, 'Neuer Baustein', '#library');
    for (const name of ['Kick', 'Clap']) await addSound(page, name);
    await scrolled(page);
    const cell = (row, s) => `.ed-drums .ed-row:nth-child(${row + 2}) .cell:nth-child(${s + 2})`;
    const level = async (s, v) => { const r = await (await page.$(`.ed-hit-levels .level:nth-child(${s + 2})`)).boundingBox(); return [r.x + r.width / 2, r.y + r.height * (1 - v / 1.5)]; };
    for (const s of [0, 4, 8]) await page.click(cell(0, s));
    assert.equal(await text(page, '.ed-hit-levels .ed-label'), 'Volume: Kick');
    // Ziehen von links nach rechts malt über mehrere Schläge.
    await page.mouse.move(...await level(4, 0.5));
    await page.mouse.down();
    await page.mouse.move(...await level(8, 0.5), { steps: 8 });
    await page.mouse.up();
    let b = await savedBaustein(page);
    assert.deepEqual(b.hitVolumes, { kick: { 4: 0.5, 8: 0.5 } });
    // Ganz leise bleibt gespeichert, Doppelklick macht wieder 100 %.
    await page.mouse.move(...await level(4, 0.3));
    await page.mouse.down();
    await page.mouse.move(...await level(4, -0.2), { steps: 4 }); // bis über den Rand hinaus, auf das ↺ darunter
    await page.mouse.up();
    await page.mouse.click(...await level(8, 0.5), { count: 2 });
    b = await savedBaustein(page);
    assert.deepEqual(b.hitVolumes, { kick: { 4: 0 } });
    await ctrl(page, 'z');
    b = await savedBaustein(page);
    assert.equal(b.hitVolumes.kick[8], 0.5, 'Rückgängig');
    // Beim Verlängern und beim Verschieben kommt sie mit, beim Löschen geht sie weg.
    await page.select('.ed-len select', '32');
    assert.deepEqual((await savedBaustein(page)).hitVolumes, { kick: { 4: 0, 8: 0.5, 20: 0, 24: 0.5 } });
    const mid = async (sel) => { const r = await (await page.$(sel)).boundingBox(); return [r.x + r.width / 2, r.y + r.height / 2]; };
    await page.mouse.move(...await mid(cell(0, 8)));
    await page.mouse.down();
    await page.mouse.move(...await mid(cell(1, 10)), { steps: 8 });
    await page.mouse.up();
    await page.click(cell(0, 4), { button: 'right' });
    assert.deepEqual((await savedBaustein(page)).hitVolumes, { kick: { 20: 0, 24: 0.5 }, clap: { 10: 0.5 } });
    // Die Balken folgen der Drum, die man anklickt. Nach dem Neuladen ist alles noch da.
    await page.click(cell(1, 2));
    assert.equal(await text(page, '.ed-hit-levels .ed-label'), 'Volume: Clap');
    await page.reload();
    await page.waitForSelector('#sound-list .card');
    assert.deepEqual((await savedBaustein(page)).hitVolumes, { kick: { 20: 0, 24: 0.5 }, clap: { 10: 0.5 } });
  },

  'Lautstärke einer ganzen Drum im Baustein': async (page) => {
    await press(page, 'Neuer Baustein', '#library');
    for (const name of ['Kick', 'Clap']) await addSound(page, name);
    await scrolled(page);
    const cell = (row, s) => `.ed-drums .ed-row:nth-child(${row + 2}) .cell:nth-child(${s + 2})`;
    for (const s of [2, 6]) await page.click(cell(1, s));
    for (const s of [0, 4]) await page.click(cell(0, s));
    const slide = async (sel, v) => {
      const r = await (await page.$(sel)).boundingBox(), knob = 16; // der Griff bleibt innerhalb des Reglers
      await page.mouse.click(r.x + knob / 2 + (r.width - knob) * (v / 1.5), r.y + r.height / 2);
    };
    const GRID = '.ed-drum-vol input', EDIT = '.tune-volume input', value = (sel) => page.$eval(sel, (el) => Number(el.value));
    const near = (a, b, what) => assert.ok(Math.abs(a - b) < 0.04, `${what}: ${a} statt ${b}`);
    const played = async () => (await saved(page), page.evaluate(async () => {
      const data = await import('./js/data.js'), song = data.loadSong(JSON.parse(localStorage.getItem('webaudiotool.songs.v1')).current);
      return Object.values(song.bausteine).at(-1).hits.map((h) => [h.id, h.s, h.v]);
    }));
    // Neben den Balken: nur die Kick wird leiser, alle ihre Schläge. Man hört sie gleich einmal.
    await hears(page, 'Regler am Raster', () => slide(GRID, 0.5));
    let b = await savedBaustein(page);
    assert.deepEqual(Object.keys(b.soundVolumes), ['kick']);
    const v = b.soundVolumes.kick;
    near(v, 0.5, 'Kick');
    assert.equal(b.hitVolumes, undefined, 'einzelne Schläge bleiben, wie sie sind');
    for (const [id, s, loud] of await played()) near(loud, id === 'kick' ? v : 1, `${id} auf ${s}`);
    // Unter „Edit“ steht derselbe Wert, und er gilt auch dort.
    await page.click('.ed-tune[data-sound="kick"]');
    await scrolled(page);
    assert.equal(await value(EDIT), Math.round(v * 100));
    await slide(EDIT, 1.2);
    b = await savedBaustein(page);
    near(b.soundVolumes.kick, 1.2, 'unter Edit');
    assert.equal(await value(GRID), Math.round(b.soundVolumes.kick * 100), 'der Regler am Raster geht nicht mit');
    // Nur ein Schlag: der Regler unter „Edit“ ist dann sein Balken.
    await page.click('.tune-hits .tune-hit:nth-child(6)');
    await page.waitForFunction(() => document.querySelector('.tune-scope').textContent.startsWith('nur'));
    assert.equal(await value(EDIT), 100);
    await slide(EDIT, 0.5);
    const whole = b.soundVolumes.kick;
    b = await savedBaustein(page);
    assert.deepEqual([Object.keys(b.hitVolumes.kick), b.soundVolumes.kick], [['4'], whole]);
    near((await played()).find(([id, s]) => id === 'kick' && s === 4)[2], whole * b.hitVolumes.kick[4], 'beides zusammen');
    // Andere Drum anklicken: ihr Regler. Zurücksetzen und Rückgängig.
    await page.click('.ed-drums .ed-row:nth-child(3) .ed-label');
    assert.equal(await value(GRID), 100);
    await page.click('.ed-drums .ed-row:nth-child(2) .ed-label');
    await page.click('.tune-whole');
    await page.click('.tune-reset');
    assert.equal((await savedBaustein(page)).soundVolumes, undefined);
    await ctrl(page, 'z');
    assert.equal((await savedBaustein(page)).soundVolumes.kick, whole, 'Rückgängig');
    // Bleibt nach dem Neuladen und verschwindet mit der Drum.
    await page.reload();
    await page.waitForSelector('#sound-list .card');
    assert.equal((await savedBaustein(page)).soundVolumes.kick, whole);
    const left = await page.evaluate(async () => {
      const data = await import('./js/data.js'), song = data.loadSong(JSON.parse(localStorage.getItem('webaudiotool.songs.v1')).current), b = Object.values(song.bausteine).at(-1);
      data.removeInstrument(song, b, 'kick');
      return Object.keys(b.soundVolumes);
    });
    assert.deepEqual(left, []);
  },

  'Volume-Balken zurücksetzen: einzeln und alle': async (page) => {
    const resets = (row) => page.$$eval(`${row} .level`, (cells) => cells.flatMap((c, s) => (getComputedStyle(c.querySelector('.level-reset')).display !== 'none' ? [s] : [])));
    const allShown = (row) => page.$eval(`${row} .level-reset-all`, (el) => getComputedStyle(el).visibility === 'visible');
    const pull = async (row, s, v) => {
      const r = await (await page.$(`${row} .level:nth-child(${s + 2})`)).boundingBox();
      await page.mouse.click(r.x + r.width / 2, r.y + r.height * (1 - v / 1.5));
    };
    const back = (row, s) => page.click(`${row} .level:nth-child(${s + 2}) .level-reset`);
    // Drums: nur die Drum, die man gerade sieht.
    await press(page, 'Neuer Baustein', '#library');
    for (const name of ['Kick', 'Clap']) await addSound(page, name);
    await scrolled(page);
    const hits = async () => (await savedBaustein(page)).hitVolumes ?? {};
    for (const s of [2, 6]) await page.click(`.ed-drums .ed-row:nth-child(3) .cell:nth-child(${s + 2})`);
    await pull('.ed-hit-levels', 2, 0.6);
    for (const s of [0, 4, 8]) await page.click(`.ed-drums .ed-row:nth-child(2) .cell:nth-child(${s + 2})`);
    assert.deepEqual([await resets('.ed-hit-levels'), await allShown('.ed-hit-levels')], [[], false]);
    for (const [s, v] of [[0, 0.5], [4, 1.2], [8, 0.2]]) await pull('.ed-hit-levels', s, v);
    assert.deepEqual([await resets('.ed-hit-levels'), await allShown('.ed-hit-levels')], [[0, 4, 8], true]);
    await back('.ed-hit-levels', 4);
    assert.deepEqual(await hits(), { clap: { 2: 0.6 }, kick: { 0: 0.5, 8: 0.2 } });
    assert.deepEqual(await resets('.ed-hit-levels'), [0, 8]);
    await page.click('.ed-hit-levels .level-reset-all');
    assert.deepEqual(await hits(), { clap: { 2: 0.6 } });
    assert.deepEqual([await resets('.ed-hit-levels'), await allShown('.ed-hit-levels')], [[], false]);
    await ctrl(page, 'z');
    assert.deepEqual(await hits(), { clap: { 2: 0.6 }, kick: { 0: 0.5, 8: 0.2 } }, 'Rückgängig holt alle auf einmal zurück');
    assert.deepEqual(await resets('.ed-hit-levels'), [0, 8]);
    // Bass & Synth genauso.
    await synthBaustein(page, 'Sub-Bass');
    for (const [row, s] of [[4, 1], [6, 5], [8, 9]]) await page.click(`.ed-notes .ed-row:nth-child(${row}) .cell:nth-child(${s + 2})`);
    await scrolled(page);
    const notes = async () => (await savedBaustein(page)).notes.map((n) => n.v ?? 1);
    for (const s of [1, 5, 9]) await pull('.ed-levels', s, 0.4);
    assert.deepEqual([await notes(), await resets('.ed-levels')], [[0.4, 0.4, 0.4], [1, 5, 9]]);
    await back('.ed-levels', 5);
    assert.deepEqual(await notes(), [0.4, 1, 0.4]);
    await page.click('.ed-levels .level-reset-all');
    assert.deepEqual([await notes(), await resets('.ed-levels'), await allShown('.ed-levels')], [[1, 1, 1], [], false]);
  },

  'Volume für einen einzelnen Ton im Akkord': async (page) => {
    await synthBaustein(page, 'Sub-Bass');
    const at = (row, s) => `.ed-notes .ed-row:nth-child(${row}) .cell:nth-child(${s + 2})`;
    for (const row of [4, 6, 8]) await page.click(at(row, 0));
    await page.click(at(6, 8));
    await scrolled(page);
    const levels = async () => (await savedBaustein(page)).notes.map((n) => n.v ?? 1);
    const label = () => text(page, '.ed-levels .ed-label');
    const pull = async (s, v) => {
      await scrolled(page);
      const r = await (await page.$(`.ed-levels .level:nth-child(${s + 2})`)).boundingBox();
      await page.mouse.click(r.x + r.width / 2, r.y + r.height * (1 - v / 1.5));
    };
    const bar = () => page.$eval('.ed-levels .level:nth-child(2)', (c) => [c.classList.contains('own'), Math.round(parseFloat(c.style.getPropertyValue('--h')) * 1.5), c.style.getPropertyValue('--others').split('linear').length - 1]);
    // Ohne Markierung gehen alle drei gemeinsam.
    await pull(0, 0.6);
    assert.deepEqual([await levels(), await label(), await bar()], [[0.6, 0.6, 0.6, 1], 'Volume pro Ton', [false, 60, 0]]);
    // Angeklickt: nur dieser. Der Balken zeigt seinen Wert, ein Strich den der anderen.
    await page.click(at(6, 0));
    const name = await text(page, '.ed-notes .ed-row:nth-child(6) .ed-label');
    await pull(0, 1.2);
    assert.deepEqual([await levels(), await label(), await bar()], [[0.6, 1.2, 0.6, 1], `Volume: ${name}`, [true, 120, 1]]);
    await page.click(at(8, 0));
    assert.deepEqual(await bar(), [true, 60, 1], 'der Balken folgt dem angeklickten Ton');
    // Andere Steps gehen weiter wie immer.
    await pull(8, 0.4);
    assert.deepEqual(await levels(), [0.6, 1.2, 0.6, 0.4]);
    // ↺ und Doppelklick gelten auch nur für ihn.
    await scrolled(page);
    await page.click('.ed-levels .level:nth-child(2) .level-reset');
    assert.deepEqual(await levels(), [0.6, 1.2, 1, 0.4]);
    // Zwei mit Shift: beide.
    await page.keyboard.down('Shift');
    await page.click(at(4, 0));
    await page.keyboard.up('Shift');
    assert.equal(await label(), 'Volume: 2 Töne');
    await pull(0, 0.8);
    assert.deepEqual(await levels(), [0.8, 1.2, 0.8, 0.4]);
    // Esc: wieder alle, und „↺ Alle“ setzt alles zurück.
    await page.keyboard.press('Escape');
    assert.equal(await label(), 'Volume pro Ton');
    await scrolled(page);
    await page.click('.ed-levels .level-reset-all');
    assert.deepEqual(await levels(), [1, 1, 1, 1]);
  },

  'Gekürzten Schlag samt Länge kopieren, auch auf andere Höhen': async (page) => {
    await press(page, 'Neuer Baustein', '#library');
    await dropFile(page, 'Sinus', sineWav(44100, 0.75));
    await page.click('.ed-scale-btn');
    await page.waitForSelector('.ed-scale .cell');
    // label null = die Zeile des Sounds selbst, sonst eine Höhe der Tonleiter
    const spot = async (label, s) => {
      await scrolled(page);
      await page.$eval('.ed-drums', (el) => el.scrollIntoView({ block: 'center' }));
      await scrolled(page);
      return page.evaluate((label, s) => {
        const row = label === null ? document.querySelector('.ed-drums .ed-row:not(.ed-numbers)') : [...document.querySelectorAll('.ed-scale')].find((x) => x.querySelector('.ed-label').textContent.includes(label));
        const c = row.querySelectorAll('.cell')[s].getBoundingClientRect();
        return [c.left + c.width / 2, c.top + c.height / 2];
      }, label, s);
    };
    const click = async (label, s) => page.mouse.click(...await spot(label, s));
    const drag = async (from, to, during) => {
      const [a, b] = [await spot(...from), await spot(...to)];
      await page.mouse.move(...a);
      await page.mouse.down();
      await page.mouse.move(...b, { steps: 10 });
      await during?.();
      await page.mouse.up();
    };
    const state = async () => {
      const b = await savedBaustein(page), id = Object.keys(b.pattern).find((k) => k.startsWith('smp_'));
      return Object.fromEntries(b.pattern[id].flatMap((on, s) => (on ? [[s, [b.hitTunes?.[id]?.[s]?.pitch ?? 0, b.hitSizes?.[id]?.[s]?.len ?? 'voll']]] : [])));
    };
    const shown = () => page.$eval('.ed-new-hit', (el) => !el.hidden && el.querySelector('select').selectedOptions[0].textContent);
    await click('● Grundton', 0);
    await click('● Grundton', 6);
    assert.equal(await shown(), false);
    await click('● Grundton', 6);
    await page.waitForSelector('.tune-size input');
    await page.$eval('.tune-size input', (el) => { el.value = '0.25'; el.dispatchEvent(new Event('change')); });
    let now = await state();
    const len = now[6][1];
    assert.ok(len > 0 && len < 3, JSON.stringify(now));
    assert.deepEqual(now, { 0: [0, 'voll'], 6: [0, len] });

    // Mit Strg in der Tonleiter ziehen: Kopie auf anderem Step und anderer Höhe, das Original bleibt.
    await page.keyboard.down('Control');
    await drag(['● Grundton', 6], ['+5', 10]);
    await page.keyboard.up('Control');
    assert.deepEqual(await state(), { 0: [0, 'voll'], 6: [0, len], 10: [5, len] });
    // Strg erst unterwegs drücken und wieder loslassen: Es gilt, was beim Loslassen der Maus ist.
    await drag(['+5', 10], ['+3', 12], async () => { await page.keyboard.down('Control'); await page.keyboard.up('Control'); });
    assert.deepEqual(await state(), { 0: [0, 'voll'], 6: [0, len], 12: [3, len] });
    // Eine Kopie ersetzt, was dort liegt. Zurück holt es wieder.
    await page.keyboard.down('Control');
    await drag(['● Grundton', 6], ['−2', 0]);
    await page.keyboard.up('Control');
    assert.deepEqual(await state(), { 0: [-2, len], 6: [0, len], 12: [3, len] });
    await page.keyboard.press('Escape');
    await ctrl(page, 'z');
    assert.deepEqual(await state(), { 0: [0, 'voll'], 6: [0, len], 12: [3, len] });

    // Strg+C und Strg+V: genau dorthin, wo die Maus steht, in der Tonleiter und in der Zeile.
    await click('● Grundton', 6);
    await ctrl(page, 'c');
    await page.mouse.move(...await spot('−5', 9));
    await ctrl(page, 'v');
    assert.deepEqual((await state())[9], [-5, len]);
    await page.mouse.move(...await spot(null, 14));
    await ctrl(page, 'v');
    now = await state();
    assert.deepEqual([now[14], now[6]], [[0, len], [0, len]]);

    // Einfach klicken: Neue Schläge werden wie der zuletzt angeklickte, bis man die volle Länge zurückholt.
    assert.match(await shown(), /^Wie zuletzt: 0,25 s/);
    await click('+7', 3);
    await click(null, 4);
    now = await state();
    assert.deepEqual([now[3], now[4]], [[7, len], [0, len]]);
    await scrolled(page);
    await page.select('.ed-new-hit select', '');
    assert.equal(await shown(), false);
    await click('+7', 8);
    assert.deepEqual((await state())[8], [7, 'voll']);
    await click('+7', 3);
    assert.match(await shown(), /^Wie zuletzt/);
    await click('● Grundton', 0);
    assert.equal(await shown(), false);
  },

  'Töne und Schläge mit Strg+C und Strg+V in einen anderen Baustein': async (page) => {
    await synthBaustein(page, 'Hoover');
    const at = (row, s) => `.ed-notes .ed-row:nth-child(${row}) .cell:nth-child(${s + 2})`;
    await wait(500);
    await page.click(at(4, 0));
    await page.click(at(6, 0));
    const mine = async () => (await savedBaustein(page)).notes.map((n) => [n.s, n.p, n.len]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const old = await mine();
    assert.equal(old.length, 2);
    await page.click(at(4, 0));
    await scrolled(page);
    await page.keyboard.down('Shift');
    await page.click(at(6, 0));
    await page.keyboard.up('Shift');
    await scrolled(page);
    await ctrl(page, 'c');
    await page.hover(at(6, 8));
    await ctrl(page, 'v');
    const now = await mine();
    assert.equal(now.length, 4, JSON.stringify(now));
    // Der Abstand der beiden bleibt.
    assert.deepEqual(now.slice(2).map((n) => n[0]), [8, 8]);
    // Ausschneiden nimmt das Eingefügte wieder mit.
    await ctrl(page, 'x');
    assert.deepEqual(await mine(), old);
    // Ein neuer Baustein kennt den Sound noch nicht. Er kommt mit.
    await press(page, 'Neuer Baustein', '#library');
    await page.evaluate(() => document.activeElement.blur());
    await page.mouse.move(5, 5);
    await ctrl(page, 'v');
    const all = Object.values((await saved(page)).bausteine).filter((b) => b.notes?.length === 2 && b.notes.every((n) => n.sound === 'hoover'));
    assert.equal(all.length, 2);
  },

  'Tonleiter: Drums und eigene Klang-Dateien auf verschiedenen Höhen': async (page) => {
    await press(page, 'Neuer Baustein', '#library');
    await dropFile(page, 'Sinus', sineWav(44100, 0.3));
    await addSound(page, 'Kick');
    await scrolled(page);
    const on = () => page.$$eval('.ed-scale', (rows) => rows.flatMap((row) => [...row.querySelectorAll('.cell')].flatMap((c, s) => (c.classList.contains('on') ? [`${s}: ${row.querySelector('.ed-label').textContent}`] : []))).sort());
    const spot = async (label, s) => {
      const r = await page.evaluate((label, s) => {
        const row = [...document.querySelectorAll('.ed-scale')].find((x) => x.querySelector('.ed-label').textContent.includes(label));
        const c = row.querySelectorAll('.cell')[s].getBoundingClientRect();
        return [c.left + c.width / 2, c.top + c.height / 2];
      }, label, s);
      return r;
    };
    const drag = async (from, to) => { await page.mouse.move(...from); await page.mouse.down(); await page.mouse.move(...to, { steps: 10 }); await page.mouse.up(); };
    for (const name of ['Kick', 'Sinus']) {
      const kick = name === 'Kick';
      await page.evaluate((name) => [...document.querySelectorAll('.ed-row')].find((r) => r.querySelector('.ed-label')?.textContent.includes(name)).querySelector('.ed-scale-btn').click(), name);
      await page.waitForSelector('.ed-scale .cell');
      await page.$eval('.ed-drums', (el) => el.scrollIntoView({ block: 'center' }));
      await scrolled(page);
      await hears(page, `${name} auf +7`, async () => page.mouse.click(...await spot('+7', 2)));
      assert.deepEqual(await on(), ['2: +7'], name);
      // Anderes Feld auf demselben Step: der Schlag wandert. Ziehen bewegt ihn, ein belegter Step bleibt.
      await page.mouse.click(...await spot('−5', 2));
      assert.deepEqual(await on(), ['2: −5']);
      await page.mouse.click(...await spot('+3', 6));
      await drag(await spot('−5', 2), await spot('+12', 4));
      assert.deepEqual(await on(), ['4: +12 Grundton ↑', '6: +3']);
      // Von einem freien Feld aus malt es.
      await drag(await spot('● Grundton', 10), await spot('● Grundton', 12));
      assert.deepEqual(await on(), ['10: ● Grundton', '11: ● Grundton', '12: ● Grundton', '4: +12 Grundton ↑', '6: +3']);
      await page.mouse.click(...await spot('● Grundton', 11), { button: 'right' });
      const b = await savedBaustein(page), id = kick ? 'kick' : Object.keys(b.pattern).find((k) => k.startsWith('smp_'));
      assert.deepEqual(b.pattern[id].flatMap((v, s) => (v ? [s] : [])), [4, 6, 10, 12]);
      assert.deepEqual(b.hitTunes[id], { 4: { pitch: 12 }, 6: { pitch: 3 } });
      // Klick wählt aus, der Regler unten zeigt dieselbe Höhe. Dreht man dort, bekommt die Tonleiter die Zeile dazu.
      await page.mouse.click(...await spot('+3', 6));
      const knob = '.tune-knobs input[data-key="pitch"]';
      assert.equal(await page.$eval(knob, (el) => el.value), '3');
      await page.$eval(knob, (el) => { el.value = '4'; el.dispatchEvent(new Event('input')); });
      await wait(100);
      assert.ok((await on()).includes('6: +4'), `${await on()}`);
      // Esc mitten im Ziehen: alles wie vorher.
      const before = await on();
      await page.mouse.move(...await spot('+4', 6));
      await page.mouse.down();
      await page.mouse.move(...await spot('−7', 8), { steps: 6 });
      assert.notDeepEqual(await on(), before);
      await page.keyboard.press('Escape');
      await page.mouse.up();
      assert.deepEqual(await on(), before, 'Esc bricht nicht ab');
      await page.keyboard.press('Escape');
      assert.ok(await page.$eval('#editor', (el) => !el.hidden));
    }

    // Und so klingt es: Eine Klang-Datei auf +12 ist doppelt so hoch, auch gestaucht, und ein Schlag auf 50 % halb so laut.
    const heard = await page.evaluate(async (wav) => {
      const [{ Sound }, data, { bounceSong }] = await Promise.all(['sounds', 'data', 'bounce'].map((name) => import(`/js/${name}.js`)));
      const song = data.loadSong(), { id } = song.samples[0];
      const bytes = Uint8Array.from(atob(wav), (c) => c.charCodeAt(0)).buffer;
      const row = Array.from({ length: 16 }, (_, s) => (s % 4 ? 0 : 1));
      const b = data.normalize({ name: 'x', color: '#fff', steps: 16, instruments: [id], pattern: { [id]: row }, hitSizes: { [id]: { 8: { len: 3, fit: 1 }, 12: { len: 3, fit: 1 } } }, hitVolumes: { [id]: { 0: 0.5 } } });
      const flat = b.hitSizes[id][8].len;
      data.setHitTune(b, id, 4, { pitch: 12 });
      data.setHitTune(b, id, 12, { pitch: 12 });
      const sized = b.hitSizes[id][12].len;
      data.normalize(b);
      song.bausteine = { x: b };
      data.resolveAll(song);
      const from = new Sound();
      await from.loadSample(id, bytes);
      song.tracks.length = 1;
      song.tempo = 120;
      song.clips = [{ track: song.tracks[0].id, baustein: 'x', start: 0 }];
      const { dry: [d], rate } = await bounceSong(song, from);
      const at = [0, 1, 2, 3].map((beat) => {
        const start = Math.round((beat * 0.5 + 0.02) * rate), n = Math.round(0.1 * rate);
        let cross = 0, top = 0;
        for (let i = start; i < start + n; i++) { if (d[i] < 0 && d[i + 1] >= 0) cross++; top = Math.max(top, Math.abs(d[i])); }
        return { hz: cross / 0.1, top };
      });
      return { at, flat, sized };
    }, sineWav(44100, 0.3).toString('base64'));
    const [low, high, squeezed, both] = heard.at;
    assert.ok(Math.abs(high.hz / low.hz - 2) < 0.1, `+12: ${JSON.stringify(heard)}`);
    assert.ok(Math.abs(both.hz / squeezed.hz - 2) < 0.1, `+12 gestaucht: ${JSON.stringify(heard)}`);
    assert.ok(Math.abs(low.top / high.top - 0.5) < 0.05, `50 %: ${JSON.stringify(heard)}`);
    assert.ok(Math.abs(heard.sized - heard.flat / 2) < 0.01);
  },

  'Tonleiter erweitern: bis −24 und +48, nichts ist versteckt': async (page) => {
    await press(page, 'Neuer Baustein', '#library');
    await addSound(page, 'Kick');
    await addSound(page, 'Acid');
    await scrolled(page);
    await page.$eval('.ed-scale-btn', (el) => el.click());
    // Kästchen einer Höhe in die Mitte holen.
    const cell = async (row, label, s) => {
      const h = await page.evaluateHandle((row, label, s) => [...document.querySelectorAll(row)].find((r) => r.querySelector('.ed-label').textContent === label).querySelectorAll('.cell')[s], row, label, s);
      await h.evaluate((el) => el.scrollIntoView({ block: 'center' }));
      await scrolled(page);
      return h;
    };
    for (const [grid, rows] of [['.ed-drums', '.ed-drums .ed-scale'], ['.ed-notes', '.ed-notes .ed-row:not(.ed-numbers, .ed-reach, .level-row)']]) {
      const labels = () => page.$$eval(rows, (all) => all.map((r) => r.querySelector('.ed-label').textContent));
      const buttons = () => page.$$eval(`${grid} .ed-reach .mini-btn`, (all) => all.map((b) => b.textContent));
      const reach = async (label) => {
        for (const b of await page.$$(`${grid} .ed-reach .mini-btn`)) {
          if (await b.evaluate((el) => el.textContent) !== label) continue;
          await b.evaluate((el) => el.scrollIntoView({ block: 'center' }));
          await scrolled(page);
          await b.click();
          return;
        }
        assert.fail(`${grid}: kein Knopf „${label}“`);
      };
      const normal = await labels();
      assert.equal(normal[0], '+12 Grundton ↑');
      assert.equal(normal.at(-1), '−12 Grundton ↓');
      assert.deepEqual(await buttons(), ['Höher bis +24', 'Tiefer bis −24']);
      for (const to of ['Höher bis +24', 'Höher bis +36', 'Höher bis +48', 'Tiefer bis −24']) await reach(to);
      const wide = await labels();
      assert.equal(wide[0], '+48 Grundton ↑');
      assert.equal(wide.at(-1), '−24 Grundton ↓');
      assert.deepEqual(await buttons(), ['Einklappen', 'Einklappen'], 'am Ende geht es nicht weiter');
      await hears(page, `${grid} auf +31`, async () => (await cell(rows, '+31', 2)).click());
      await hears(page, `${grid} auf −24`, async () => (await cell(rows, '−24 Grundton ↓', 8)).click());
      // Eingeklappt bleiben genau die Zeilen, auf denen etwas liegt, mit einer Lücke daneben.
      await reach('Einklappen');
      await reach('Einklappen');
      assert.deepEqual(await labels(), ['+31', ...normal, '−24 Grundton ↓']);
      assert.equal((await page.$$(`${grid} .ed-row.gap`)).length, 2);
      assert.ok(await (await cell(rows, '+31', 2)).evaluate((el) => el.classList.contains('on')), 'der Ton auf +31 ist nicht zu sehen');
    }
    // Der Regler unter „Edit“ zeigt dieselbe Höhe.
    await (await cell('.ed-scale', '+31', 2)).click();
    assert.equal(await page.$eval('.tune-knobs input[data-key="pitch"]', (el) => el.value), '31');
    // Nach dem Neuladen ist alles noch da.
    const check = (b) => {
      assert.deepEqual(Object.values(b.hitTunes), [{ 2: { pitch: 31 }, 8: { pitch: -24 } }]);
      assert.deepEqual(b.notes.map((n) => [n.s, n.p]), [[2, 31], [8, -24]]);
    };
    check(await savedBaustein(page));
    await page.reload();
    await page.waitForSelector('#sound-list .card');
    const again = await page.evaluate(async () => {
      const [data, tune] = await Promise.all(['data', 'tune'].map((name) => import(`/js/${name}.js`)));
      const song = data.loadSong(), b = Object.values(song.bausteine).find((x) => x.notes.some((n) => n.p === 31));
      const [drum] = Object.keys(b.hitTunes), { combineTunes, farTune } = tune;
      const saved = JSON.parse(JSON.stringify({ hitTunes: b.hitTunes, notes: b.notes }));
      b.tunes[drum] = { pitch: 12 };
      return { saved, sum: tune.pitchFactor(data.hitTune(b, drum, 2)),
        // Was es vorher schon gab, klingt wie vorher: zusammen höchstens zwei Runden.
        old: combineTunes({ pitch: 12 }, combineTunes({ pitch: 12 }, farTune({ pitch: 12 }))).pitch };
    });
    check(again.saved);
    assert.ok(Math.abs(again.sum / 2 ** (43 / 12) - 1) < 0.001);
    assert.equal(again.old, 24);
  },

  'Jeder Sound klingt auf der ganzen Tonleiter': async (page) => {
    const bad = await page.evaluate(async () => {
      const [{ Sound }, { INSTRUMENTS, SYNTHS }] = await Promise.all(['sounds', 'instruments'].map((name) => import(`/js/${name}.js`)));
      await (await import('/js/sounds.js')).soundsLoaded([...INSTRUMENTS, ...SYNTHS].map((x) => x.id)); // ohne Lautsprecher bleiben die Instrumente sonst stumm
      const out = [];
      for (const x of [...INSTRUMENTS, ...SYNTHS]) for (const p of [-24, 24, 48]) {
        const ctx = new OfflineAudioContext(1, 44100, 44100), s = new Sound();
        s.setupDry(ctx);
        s.out.connect(ctx.destination);
        if (SYNTHS.includes(x)) s.playNote(x.id, p, 0.4, 0); else s.play(x.id, 0, 1, { pitch: p });
        const d = (await ctx.startRendering()).getChannelData(0);
        let top = 0, broken = false;
        for (const v of d) { if (!Number.isFinite(v)) broken = true; top = Math.max(top, Math.abs(v)); }
        if (broken || top < 0.02 || top > 2) out.push(`${x.id} ${p}: ${top.toFixed(3)}`);
      }
      return out;
    });
    assert.deepEqual(bad, []);
  },

  'Schläge mit dem Kasten markieren, ziehen und mit Strg kopieren': async (page) => {
    // Wie bei Gabor: 8 Takte, eine einzige Zeile mit einem eigenen Sound, in den ersten zwei Takten auf jedem Beat ein Schlag.
    await press(page, 'Neuer Baustein', '#library');
    await dropFile(page, 'Schlag', sineWav(44100, 0.3));
    await page.select('.ed-len select', '128');
    await scrolled(page);
    const cell = (s, row = 2) => `.ed-drums .ed-row:nth-child(${row}) .cell:nth-child(${s + 2})`;
    const at = async (sel, fy = 0.4) => { const c = await (await page.$(sel)).boundingBox(); return [c.x + c.width * 0.4, c.y + c.height * fy]; };
    const drag = async (from, to, key) => {
      if (key) await page.keyboard.down(key);
      await page.mouse.move(...from);
      await page.mouse.down();
      await page.mouse.move(...to, { steps: 10 });
      await page.mouse.up();
      if (key) await page.keyboard.up(key);
      await scrolled(page);
    };
    const state = async () => { const { pattern, hitSizes, hitTunes, hitFx } = await savedBaustein(page); return { pattern, hitSizes, hitTunes, hitFx }; };
    const hits = async (key) => { const p = (await state()).pattern; return (p[key ?? Object.keys(p).find((k) => k.startsWith('smp'))] || []).flatMap((v, s) => (v ? [s] : [])); };
    const marked = () => page.$$eval('.ed-drums .cell.marked', (all) => all.length);
    const beats = [0, 4, 8, 12, 16, 20, 24, 28];
    for (const s of beats) await page.click(cell(s));
    assert.deepEqual(await hits(), beats);

    // Der zweite Schlag klingt anders und ist kürzer.
    await page.click(cell(4));
    await page.$eval('.ed-dock [data-key="hard"]', (el) => { el.value = '0.5'; el.dispatchEvent(new Event('input')); });
    await page.keyboard.press('Escape');
    await scrolled(page);
    await page.click(cell(4));
    await scrolled(page);
    const grip = await (await page.$('.ed-drums .sound-block.open .sound-block-grip.right')).boundingBox();
    const end = await (await page.$(cell(4))).boundingBox();
    await drag([grip.x + grip.width - 2, grip.y + 10], [end.x + end.width, grip.y + 10]);
    const own = await state(), smp = Object.keys(own.hitTunes)[0];
    assert.ok(own.hitTunes[smp][4] && own.hitSizes[smp][4], 'der Schlag hat keinen eigenen Klang');

    // Der Kasten kommt von oben und streift die einzige Zeile nur.
    await drag(await at('.ed-drums .ed-num:nth-child(32)'), await at(cell(0), 0.15));
    assert.equal(await marked(), 8, 'der Kasten trifft die flache Zeile nicht');
    // Ziehen verschiebt, mit Strg entsteht eine Kopie. Alles, was zum Schlag gehört, kommt mit.
    await drag(await at(cell(8)), await at(cell(40)), 'Control');
    const twice = [...beats, ...beats.map((s) => s + 32)];
    assert.deepEqual(await hits(), twice, 'Kopieren geht nicht');
    let now = await state();
    assert.deepEqual(now.hitTunes[smp][36], own.hitTunes[smp][4]);
    assert.deepEqual(now.hitSizes[smp], { 4: own.hitSizes[smp][4], 36: own.hitSizes[smp][4] });
    assert.equal(await marked(), 8, 'nach dem Kopieren sind nicht die Kopien markiert');
    assert.equal((await page.$$('.ed-drums .sound-block.open')).length, 0, 'das Bild der Klang-Datei verdeckt die Markierung');
    await ctrl(page, 'z');
    assert.deepEqual(await state(), own, 'Kopieren ist nicht ein Schritt');
    await drag(await at('.ed-drums .ed-num:nth-child(32)'), await at(cell(0), 0.15));
    await drag(await at(cell(8)), await at(cell(10)));
    assert.deepEqual(await hits(), beats.map((s) => s + 2), 'Verschieben geht nicht');
    now = await state();
    assert.deepEqual(Object.keys(now.hitTunes[smp]), ['6']);
    // Hinweg geschoben und zurück ist alles wie vorher, und Rückgängig behält die Auswahl.
    await ctrl(page, 'z');
    assert.deepEqual(await state(), own);
    assert.equal(await marked(), 8);

    // Am Rand scrollt das Raster mit, die Kopie landet auch dort, wo man vorher nicht hinsah.
    const left = () => page.$eval('.ed-drums', (el) => el.parentElement.scrollLeft);
    const wrap = await (await page.$('.ed-sec-drums .ed-grid-wrap')).boundingBox();
    assert.equal(await left(), 0);
    await page.keyboard.down('Control');
    const from = await at(cell(28));
    await page.mouse.move(...from);
    await page.mouse.down();
    await page.mouse.move(wrap.x + wrap.width - 3, from[1], { steps: 10 });
    await page.waitForFunction(() => { const w = document.querySelector('.ed-drums').parentElement; return w.scrollLeft >= w.scrollWidth - w.clientWidth - 1; }, { timeout: 15000 });
    const spot = await at(cell(124));
    await page.mouse.move(...spot, { steps: 5 });
    await page.mouse.up();
    await page.keyboard.up('Control');
    assert.deepEqual(await hits(), [...beats, ...beats.map((s) => s + 96)], 'Kopieren über den sichtbaren Bereich hinaus geht nicht');
  },

  'Muster am Griff nach rechts weiterziehen': async (page) => {
    await synthBaustein(page, 'Rave-Stab');
    for (const name of ['Kick', 'Clap']) {
      await addSound(page, name);
    }
    await page.select('.ed-len select', '32');
    await page.setViewport({ width: 1500, height: 1500 });
    await scrolled(page);
    const hit = (row, s) => `.ed-drums .ed-row:nth-child(${row + 1}) .cell:nth-child(${s + 2})`;
    const note = (row, s) => `.ed-notes .ed-row:nth-child(${row}) .cell:nth-child(${s + 2})`;
    const at = async (sel, fy = 0.4) => { const c = await (await page.$(sel)).boundingBox(); return [c.x + c.width * 0.4, c.y + c.height * fy]; };
    const grab = async () => {
      await page.waitForSelector('.fill-grip');
      const g = await (await page.$('.fill-grip')).boundingBox();
      return [g.x + g.width / 2, g.y + g.height / 2];
    };
    // Zieht am Griff bis zu diesem Kästchen.
    const pull = async (to) => {
      await page.mouse.move(...await grab());
      await page.mouse.down();
      await page.mouse.move(...await at(to), { steps: 12 });
      await page.mouse.up();
      await scrolled(page);
    };
    const box = async (from, to) => {
      await page.keyboard.down('Shift');
      await page.mouse.move(...await at(from));
      await page.mouse.down();
      await page.mouse.move(...await at(to, 0.8), { steps: 10 });
      await page.mouse.up();
      await page.keyboard.up('Shift');
    };
    const row = async (id) => ((await savedBaustein(page)).pattern[id] || []).flatMap((v, s) => (v ? [s] : []));
    const every = (gap, to, from = 0) => Array.from({ length: Math.floor((to - from) / gap) + 1 }, (_, i) => from + i * gap);

    // Zwei Schläge setzen, ohne sie auszuwählen, und den Rest ziehen.
    assert.equal(await page.$('.fill-grip'), null);
    await page.click(hit(1, 0));
    await page.click(hit(1, 2));
    await pull(hit(1, 21));
    assert.deepEqual(await row('kick'), every(2, 20), 'gleiche Abstände gehen nicht weiter');
    assert.equal(await page.$('.ed-drums .cell.marked'), null);
    await ctrl(page, 'z');
    assert.deepEqual(await row('kick'), [0, 2], 'Weiterziehen ist nicht ein Schritt');

    // Bei Gabor: Die Regler sind offen, dadurch ist immer der zuletzt gesetzte Schlag ausgewählt. Es zählt trotzdem die ganze Zeile.
    await page.click(hit(1, 0));
    await page.waitForSelector('.ed-dock .tune-panel');
    await scrolled(page);
    await page.click(hit(1, 4));
    await page.click(hit(1, 6));
    await scrolled(page);
    assert.equal((await page.$$('.ed-drums .cell.marked')).length, 1);
    await pull(hit(1, 21));
    assert.deepEqual(await row('kick'), every(2, 20), 'ein einzelner ausgewählter Schlag verdeckt das Muster der Zeile');
    for (let i = 0; i < 3; i++) await ctrl(page, 'z');
    assert.deepEqual(await row('kick'), [0, 2]);
    await page.keyboard.press('Escape');
    await scrolled(page);

    // Zurückziehen nimmt wieder weg, Esc bricht ab.
    await page.mouse.move(...await at(hit(1, 5)));
    await page.mouse.move(...await grab());
    await page.mouse.down();
    await page.mouse.move(...await at(hit(1, 30)), { steps: 10 });
    await page.mouse.move(...await at(hit(1, 8)), { steps: 10 });
    assert.deepEqual(await row('kick'), every(2, 8));
    await page.keyboard.press('Escape');
    await page.mouse.up();
    assert.deepEqual(await row('kick'), [0, 2], 'Esc bricht nicht ab');

    // Doppelklick füllt bis zum Ende. Danach ist kein Platz mehr, also auch kein Griff.
    await page.mouse.move(...await at(hit(1, 6)));
    await page.mouse.click(...await grab(), { count: 2 });
    assert.deepEqual(await row('kick'), every(2, 30));
    await page.waitForFunction(() => !document.querySelector('.fill-grip'));
    await ctrl(page, 'z');
    assert.deepEqual(await row('kick'), [0, 2]);

    // Eine Figur aus einem Takt wiederholt sich jeden Takt, mit Clap und eigener Lautstärke. Was schon da ist, bleibt.
    await page.click(hit(1, 2), { button: 'right' });
    for (const s of [4, 8, 10, 12, 19]) await page.click(hit(1, s));
    await page.click(hit(2, 4));
    await page.click(hit(1, 10));
    const bar = await (await page.$('.ed-hit-levels .level:nth-child(12)')).boundingBox();
    await page.mouse.click(bar.x + bar.width / 2, bar.y + bar.height * 0.7);
    const quieter = (await savedBaustein(page)).hitVolumes.kick[10];
    assert.ok(quieter < 1);
    await page.keyboard.press('Escape');
    await scrolled(page);
    await box(hit(1, 0), hit(2, 13));
    await pull(hit(1, 31));
    const figure = [0, 4, 8, 10, 12];
    assert.deepEqual(await row('kick'), [...figure, 16, 19, 20, 24, 26, 28], 'die Figur wiederholt sich nicht im Takt');
    assert.deepEqual(await row('clap'), [4, 20]);
    assert.deepEqual((await savedBaustein(page)).hitVolumes.kick, { 10: quieter, 26: quieter });
    assert.equal((await page.$$('.ed-drums .cell.marked')).length, 12, 'die Kopien sind nicht mit ausgewählt');

    // Töne: zwei verschiedene Höhen, einmal ausgewählt.
    await page.keyboard.press('Escape');
    await page.select('.ed-new-len select', '2');
    await page.click(note(4, 0));
    await page.click(note(6, 2));
    await scrolled(page);
    await box(note(4, 0), note(6, 3));
    await hears(page, 'weitergezogene Töne', async () => { await pull(note(6, 15)); await page.click('.ed-play'); });
    await page.click('.ed-play');
    const notes = (await savedBaustein(page)).notes;
    assert.deepEqual(notes.map((n) => n.s), every(2, 14));
    assert.ok(notes.every((n, i) => n.len === 2 && n.p === notes[i % 2].p) && notes[0].p !== notes[1].p, JSON.stringify(notes));

    // Nur ein Ton ausgewählt: Es zählen alle.
    await page.keyboard.press('Escape');
    await page.click(note(6, 14));
    await page.waitForSelector('.ed-dock .tune-panel');
    await scrolled(page);
    await pull(note(6, 23));
    const more = (await savedBaustein(page)).notes;
    assert.deepEqual(more.map((n) => n.s), every(2, 22));
    assert.ok(more.every((n, i) => n.p === notes[i % 2].p), 'nur der ausgewählte Ton wiederholt sich');
  },

  'Kasten über Drums und Töne: beides zusammen ziehen und kopieren': async (page) => {
    await synthBaustein(page, 'Rave-Stab');
    for (const name of ['Kick', 'Clap']) {
      await addSound(page, name);
    }
    await page.$eval('.ed-good input', (el) => { if (!el.checked) el.click(); });
    await page.setViewport({ width: 1400, height: 1500 });
    await scrolled(page);
    const note = (row, s) => `.ed-notes .ed-row:nth-child(${row}) .cell:nth-child(${s + 2})`;
    const hit = (row, s) => `.ed-drums .ed-row:nth-child(${row + 1}) .cell:nth-child(${s + 2})`;
    const at = async (sel) => { const c = await (await page.$(sel)).boundingBox(); return [c.x + c.width * 0.4, c.y + c.height / 2]; };
    const drag = async (from, to, key) => {
      if (key) await page.keyboard.down(key);
      await page.mouse.move(...await at(from));
      await page.mouse.down();
      await page.mouse.move(...await at(to), { steps: 12 });
      await page.mouse.up();
      if (key) await page.keyboard.up(key);
      await scrolled(page);
    };
    const drums = async () => { const { pattern } = await savedBaustein(page); return ['kick', 'clap'].map((id) => (pattern[id] || []).flatMap((v, s) => (v ? [s] : []))); };
    const notes = async () => (await savedBaustein(page)).notes.map((n) => [n.s, n.p]).sort((a, b) => a[0] - b[0]);
    await page.click(hit(1, 0));
    await page.click(hit(2, 2));
    await drag(note(5, 1), note(5, 2));
    const [[, p]] = await notes();
    const start = [await drums(), await notes()];
    assert.deepEqual(start, [[[0], [2]], [[1, p]]]);

    await drag('.ed-drums .ed-num:nth-child(6)', note(6, 0));
    // An einem Schlag gezogen kommt der Ton mit, an einem Ton gezogen kommen die Schläge mit.
    await hears(page, 'kopierte Schläge und Töne', () => drag(hit(1, 0), hit(1, 4), 'Control'));
    assert.deepEqual(await drums(), [[0, 4], [2, 6]]);
    assert.deepEqual(await notes(), [[1, p], [5, p]]);
    await drag(note(5, 5), note(4, 9), 'Alt');
    assert.deepEqual(await drums(), [[0, 4, 8], [2, 6, 10]], 'die Schläge kommen nicht mit');
    const [, , last] = await notes();
    assert.ok(last[0] === 9 && last[1] > p, 'der Ton liegt falsch');
    // Am rechten Rand bleiben die Abstände gleich.
    await drag(note(4, 9), note(4, 15));
    assert.deepEqual(await drums(), [[0, 4, 13], [2, 6, 15]]);
    assert.equal((await notes())[2][0], 14);
    for (let i = 0; i < 3; i++) await ctrl(page, 'z');
    assert.deepEqual([await drums(), await notes()], start, 'Rückgängig nimmt nicht alles zusammen zurück');

    // Esc mit gedrückter Maustaste bricht beides ab.
    await page.mouse.click(...await at('.ed-drums .ed-num:nth-child(14)'));
    await drag('.ed-drums .ed-num:nth-child(6)', note(6, 0));
    await page.mouse.move(...await at(hit(1, 0)));
    await page.mouse.down();
    await page.mouse.move(...await at(hit(1, 7)), { steps: 8 });
    assert.deepEqual(await drums(), [[7], [9]]);
    await page.keyboard.press('Escape');
    await page.mouse.up();
    assert.deepEqual([await drums(), await notes()], start);

    // Einen Schlag allein auf die andere Drum ziehen, die Regler gehen mit. Darüber hinweg geschoben löscht nichts.
    await page.mouse.click(...await at('.ed-drums .ed-num:nth-child(14)'));
    await page.click(hit(1, 0));
    await scrolled(page);
    await page.$eval('.ed-dock [data-key="hard"]', (el) => { el.value = '0.5'; el.dispatchEvent(new Event('input')); });
    await drag(hit(1, 0), hit(2, 2));
    assert.deepEqual(await drums(), [[], [2]]);
    assert.ok((await savedBaustein(page)).hitTunes.clap[2], 'der eigene Klang bleibt liegen');
    assert.match(await page.$eval('.ed-dock', (el) => el.textContent), /Clap.*nur der Schlag auf/s);
    await drag(hit(2, 2), hit(2, 6));
    assert.deepEqual(await drums(), [[], [2, 6]], 'der Schlag darunter ist weg');
    await page.keyboard.press('ArrowUp');
    assert.deepEqual(await drums(), [[6], [2]], 'Pfeiltaste geht bei Schlägen nicht');
  },

  'Klick wählt Töne und Schläge aus, Rechtsklick löscht sie': async (page) => {
    await synthBaustein(page, 'Rave-Stab');
    await addSound(page, 'Kick');
    await scrolled(page);
    const note = (row, s) => `.ed-notes .ed-row:nth-child(${row}) .cell:nth-child(${s + 2})`;
    const hit = (s) => `.ed-drums .ed-row:nth-child(2) .cell:nth-child(${s + 2})`;
    const mid = async (sel) => { const c = await (await page.$(sel)).boundingBox(); return [c.x + c.width * 0.4, c.y + c.height / 2]; };
    const sweep = async (from, to, button) => {
      await page.mouse.move(...await mid(from));
      await page.mouse.down({ button });
      await page.mouse.move(...await mid(to), { steps: 20 });
      await page.mouse.up({ button });
    };
    const click = async (sel, options) => { await page.click(sel, options); await scrolled(page); };
    const spots = async () => ((await savedBaustein(page)).notes ?? []).map((n) => n.s);
    const hits = async () => ((await savedBaustein(page)).pattern?.kick || []).flatMap((v, s) => (v ? [s] : []));
    const dock = () => page.$eval('.ed-dock', (el) => (el.hidden ? '' : el.textContent));
    const covered = (sel) => page.$eval(sel, (el) => { const r = el.getBoundingClientRect(); return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) !== el; });

    // Setzen öffnet nichts. Auswählen spielt den Ton an und zeigt seine Regler, ohne ihn zu verdecken.
    for (const s of [0, 5, 10]) await sweep(note(6, s), note(6, s + 1), 'left');
    assert.equal(await dock(), '');
    await hears(page, 'angeklickter Ton', () => click(note(6, 5)));
    assert.match(await dock(), /nur der Ton auf Takt 1 · Beat 2/);
    assert.ok(await page.$('.ed-dock .tune-size:not([hidden])'), 'die Länge fehlt');
    assert.ok(!await covered(note(6, 5)), 'die Regler verdecken den Ton');
    assert.deepEqual(await spots(), [0, 5, 10]);
    // Pfeiltaste, Rückgängig und Regler gelten für denselben Ton, auch nach dem Schieben zur Seite.
    const pitch = async () => (await savedBaustein(page)).notes.map((n) => n.p);
    const before = await pitch();
    await page.keyboard.press('ArrowUp');
    assert.ok((await pitch())[1] > before[1], 'Pfeiltaste wirkt nicht');
    await ctrl(page, 'z');
    assert.deepEqual(await pitch(), before);
    assert.match(await dock(), /nur der Ton auf Takt 1 · Beat 2/, 'Rückgängig verliert den Ton');
    await sweep(note(6, 5), note(6, 7), 'left');
    assert.deepEqual(await spots(), [0, 7, 10]);
    await page.$eval('.ed-dock [data-key="hard"]', (el) => { el.value = '0.5'; el.dispatchEvent(new Event('input')); });
    assert.deepEqual((await savedBaustein(page)).notes.map((n) => !!n.tune), [false, true, false], 'die Regler gelten für einen anderen Ton');
    // Sind die Regler offen, folgen sie dem nächsten Ton. Mehrere: sie gehen zu.
    await click(note(6, 10));
    assert.match(await dock(), /nur der Ton auf Takt 1 · Beat 3/);
    await page.keyboard.down('Shift');
    await click(note(6, 7));
    await page.keyboard.up('Shift');
    assert.equal(await dock(), '');
    await page.keyboard.press('Delete');
    assert.deepEqual(await spots(), [0], 'Shift nimmt keinen dazu');
    await click(note(6, 0));
    await page.keyboard.press('Escape');
    assert.equal(await dock(), '', 'Esc lässt die Regler offen');
    // Rechtsklick auf den ausgewählten: Ton und Regler sind weg, und die ganze Spur ist nicht plötzlich gemeint.
    await click(note(6, 0));
    await click(note(6, 0), { button: 'right' });
    assert.deepEqual(await spots(), []);
    assert.equal(await dock(), '', 'die Regler gelten jetzt für die ganze Spur');
    for (const s of [0, 5, 10]) await sweep(note(6, s), note(6, s + 1), 'left');
    await sweep(note(6, 4), note(6, 14), 'right');
    assert.deepEqual(await spots(), [0], 'mit der rechten Taste ziehen löscht nicht');
    await click(note(6, 0), { button: 'right' });

    // Drums: dieselben Tasten.
    await sweep(hit(0), hit(7), 'left');
    assert.deepEqual(await hits(), [0, 1, 2, 3, 4, 5, 6, 7]);
    await hears(page, 'angeklickter Schlag', () => click(hit(2)));
    assert.deepEqual((await hits()).length, 8, 'Klick löscht den Schlag');
    assert.match(await dock(), /nur der Schlag auf Takt 1 · Beat 1/);
    await page.keyboard.press('Delete');
    assert.deepEqual(await hits(), [0, 1, 3, 4, 5, 6, 7]);
    assert.equal(await dock(), '');
    await sweep(hit(4), hit(6), 'right');
    assert.deepEqual(await hits(), [0, 1, 3, 7]);
    await click(hit(0), { button: 'right' });
    assert.deepEqual(await hits(), [1, 3, 7]);
    await ctrl(page, 'z');
    assert.deepEqual(await hits(), [0, 1, 3, 7]);
  },

  'Töne mit Strg und Ziehen kopieren': async (page) => {
    await synthBaustein(page, 'Rave-Stab');
    await wait(500); // die Länge wird beim Öffnen gemessen
    const at = (row, s) => `.ed-notes .ed-row:nth-child(${row}) .cell:nth-child(${s + 2})`;
    const mid = async (row, s) => { const c = await (await page.$(at(row, s))).boundingBox(); return [c.x + c.width * 0.4, c.y + c.height / 2]; };
    const drag = async (stops, key) => {
      if (key) await page.keyboard.down(key);
      await page.mouse.move(...await mid(...stops[0]));
      await page.mouse.down();
      for (const stop of stops.slice(1)) await page.mouse.move(...await mid(...stop), { steps: 6 });
      await page.mouse.up();
      if (key) await page.keyboard.up(key);
    };
    const notes = async () => (await savedBaustein(page)).notes;
    const spots = async () => (await notes()).map((n) => [n.s, n.p]);
    // Ein gestauchter Ton mit krummer Länge.
    await drag([[7, 1], [7, 2]]);
    await press(page, 'Stauchen', '.ed-sec-notes');
    const edge = await (await page.$(at(7, 2))).boundingBox();
    await page.mouse.move(edge.x + edge.width - 2, edge.y + 10);
    await page.mouse.down();
    await page.mouse.move(edge.x + edge.width * 0.5, edge.y + 10, { steps: 4 });
    await page.mouse.up();
    const [first] = await notes();
    assert.ok(first.len % 1 && first.fit, `nicht krumm gestaucht: ${JSON.stringify(first)}`);

    // Strg und Klick löscht nichts. Zur Seite gezogen entsteht genau eine Kopie mit derselben Länge.
    await drag([[7, 1]], 'Control');
    assert.deepEqual(await notes(), [first]);
    await drag([[7, 1], [7, 8]], 'Alt');
    assert.deepEqual(await notes(), [first, { ...first, s: 8 }]);
    // Schräg, und man hört sie. Über einen anderen Ton hinweg gezogen, bleibt der heil.
    await hears(page, 'Kopie', () => drag([[7, 1], [7, 8], [5, 12]], 'Control'));
    const all = await notes();
    assert.deepEqual(all.slice(0, 2), [first, { ...first, s: 8 }]);
    assert.equal(all.length, 3);
    assert.ok(all[2].s === 12 && all[2].p > first.p && all[2].fit === first.fit);
    // Zurück auf den Anfang gezogen: keine Kopie. Ein Rückgängig nimmt die ganze Kopie zurück.
    await drag([[7, 1], [9, 4], [7, 1]], 'Control');
    assert.deepEqual(await notes(), all);
    await ctrl(page, 'z');
    assert.deepEqual(await notes(), all.slice(0, 2));
    await ctrl(page, 'y');
    assert.deepEqual(await notes(), all);

    // Mehrere markierte zusammen: Am rechten Rand bleiben die Abstände gleich, danach sind die Kopien markiert.
    await page.keyboard.press('Escape');
    await drag([[4, 7], [9, 14]], 'Shift');
    await drag([[7, 8], [9, 15]], 'Control');
    const copied = await notes();
    assert.equal(copied.length, 5);
    assert.deepEqual(copied.map((n) => n.s), [1, 8, 11, 12, 15]);
    await page.keyboard.press('Delete');
    assert.deepEqual(await notes(), all, 'nach dem Kopieren sind nicht die Kopien markiert');
    // Ohne Strg wird weiter verschoben.
    await drag([[7, 1], [8, 1]]);
    assert.equal((await spots()).length, 3);
    assert.ok((await notes())[0].p < first.p);
  },

  'Neue Töne haben gleich die volle Länge des Sounds': async (page) => {
    await synthBaustein(page, 'Sub-Bass');
    const click = (row, s) => page.click(`.ed-notes .ed-row:nth-child(${row}) .cell:nth-child(${s + 2})`);
    const lengths = async () => (await savedBaustein(page)).notes.map((n) => [n.s, n.len]);
    const step = 60 / (await saved(page)).tempo / 4;
    const full = Math.ceil(0.5 / step - 0.05); // ein gehaltener Ton klingt beim Vorhören eine halbe Sekunde
    assert.ok(full > 3, 'der Test braucht einen Song, in dem ein Ton mehrere Steps lang ist');
    await click(4, 0);
    assert.deepEqual(await lengths(), [[0, full]], 'der neue Ton ist nicht voll lang');
    assert.equal((await page.$$('.ed-notes .cell.on')).length, full, 'die Länge ist im Raster nicht zu sehen');
    // Andere Töne kürzen ihn nicht, egal ob sie später, gleichzeitig oder davor anfangen. Am Ende klingen Töne über den Baustein hinaus.
    await click(6, 2);
    await click(8, 0);
    await click(6, 14);
    await click(8, 12);
    assert.deepEqual(await lengths(), [[0, full], [0, full], [2, full], [12, full], [14, full]]);
    assert.equal((await page.$$('.ed-notes .cell.over')).length, 2, 'man sieht nicht, dass Töne übers Ende klingen');
    // Nur derselbe Ton hört auf, wo er neu angeschlagen wird.
    await click(4, 9);
    await click(4, 8);
    assert.deepEqual((await lengths()).filter(([s]) => s === 8 || s === 9), [[8, 1], [9, full]], 'derselbe Ton überdeckt sich selbst');

    // Nach oben gezogen bleibt er voll lang.
    await synthBaustein(page, 'Sub-Bass');
    await click(6, 0);
    const from = await (await page.$('.ed-notes .ed-row:nth-child(6) .cell:nth-child(2)')).boundingBox();
    await page.mouse.move(from.x + 10, from.y + 8);
    await page.mouse.down();
    await page.mouse.move(from.x + 10, from.y - 14, { steps: 4 });
    await page.mouse.up();
    assert.deepEqual(await lengths(), [[0, full]], 'höher schieben verändert die Länge');

    // Ein kurzer, gezupfter Synth bekommt einen kürzeren Balken als ein gehaltener.
    const seconds = await page.evaluate(async () => {
      const { Sound } = await import('./js/sounds.js');
      return (await Sound.wave('stab', undefined, {})).seconds;
    });
    await synthBaustein(page, 'Rave-Stab');
    await wait(500); // die Länge wird beim Öffnen gemessen
    await click(4, 0);
    assert.deepEqual(await lengths(), [[0, Math.ceil(Math.min(0.5, seconds) / step - 0.05)]]);
  },

  'Töne klingen gleichzeitig, und Volume, Effekte und Edit gelten für die richtigen': async (page) => {
    await synthBaustein(page, 'Sub-Bass');
    const at = (row, s) => `.ed-notes .ed-row:nth-child(${row}) .cell:nth-child(${s + 2})`;
    const notes = async () => (await savedBaustein(page)).notes;
    // Ein Akkord auf Step 0 und ein Ton, der anfängt, während der Akkord noch klingt.
    await page.click(at(4, 0));
    await page.click(at(8, 0));
    await page.click(at(6, 2));
    const [, , late] = await notes();
    await page.evaluate(async () => {
      const { Sound } = await import('./js/sounds.js');
      const play = Sound.prototype.playNote;
      window.played = [];
      Sound.prototype.playNote = function (id, p, dur, time, ...rest) { window.played.push({ dur, time }); return play.call(this, id, p, dur, time, ...rest); };
    });
    await page.click('.ed-play');
    await page.waitForFunction(() => window.played.length >= 3);
    await page.click('.ed-play');
    const [a, b, c] = await page.evaluate(() => window.played);
    assert.equal(a.time, b.time, 'der Akkord beginnt nicht gleichzeitig');
    assert.ok(a.time + a.dur > c.time + 0.1, 'der Akkord endet, wenn der nächste Ton kommt');

    // Volume und Effekte: der Balken auf Step 0 gilt für den Akkord, der auf Step 2 für den späteren Ton.
    const pull = async (lane, s, part) => {
      const box = await (await page.$(`${lane} > :nth-child(${s + 2})`)).boundingBox();
      await page.mouse.click(box.x + box.width / 2, box.y + box.height * (1 - part));
    };
    await pull('.ed-levels', 0, 0.2);
    assert.deepEqual((await notes()).map((n) => n.v), [0.3, 0.3, undefined]);
    await pull('.ed-levels', 2, 0.4);
    assert.deepEqual((await notes()).map((n) => n.v), [0.3, 0.3, 0.6]);
    await page.click('.ed-fx');
    await scrolled(page);
    await fxScope(page, 'sub');
    await scrolled(page);
    await pull('[data-fx="drive"]', 0, 0.8);
    assert.deepEqual((await notes()).map((n) => !!n.fx), [true, true, false]);
    await page.keyboard.press('Escape');
    await scrolled(page);

    // Edit per Klick auf den Ton gilt nur für den angeklickten Ton, aus der Leiste für alle, die dort anfangen.
    const harder = (v) => page.$eval('.ed-dock [data-key="hard"]', (el, x) => { el.value = x; el.dispatchEvent(new Event('input')); }, v);
    await page.click(at(8, 0));
    await scrolled(page);
    assert.equal((await page.$$('.ed-notes .cell.picked')).length, late.len);
    await harder('0.5');
    assert.equal((await notes()).filter((n) => n.tune).length, 1, 'Edit trifft mehr als den angeklickten Ton');
    await page.click('.tune-hit:nth-child(2)');
    await harder('0.3');
    assert.deepEqual((await notes()).map((n) => n.tune?.hard), [0.3, 0.3, undefined]);
    await page.keyboard.press('Escape');
    await scrolled(page);

    // Ein Rechtsklick entfernt nur den angeklickten Ton.
    await page.click(at(4, 1), { button: 'right' });
    assert.equal((await notes()).length, 2);
  },

  'Selbst gebauter Bass im Baustein': async (page) => {
    await press(page, 'Neuer Baustein', '#library');
    await press(page, 'Bässe', '#sound-tabs');
    await press(page, 'selbst bauen', '#sound-list');
    await press(page, 'Reverse', '.kit-presets');
    await page.click('#kit .kit-store');
    await page.waitForFunction(() => !document.querySelector('#kit').open);
    await page.waitForSelector('.ed-notes .cell');
    await scrolled(page);
    await page.click('.ed-notes .cell');
    await hears(page, 'Baustein mit eigenem Bass', () => page.click('.ed-play'));
    await page.click('.ed-play');
  },

  'Aufnehmen und Hochladen stehen nur bei den eigenen Sounds': async (page) => {
    const labels = () => page.$$eval('#sounds button', (all) => all.filter((b) => b.offsetParent).map((b) => b.textContent).filter((t) => /aufnehmen|hochladen/i.test(t)));
    await press(page, 'Kicks', '#sound-tabs');
    assert.deepEqual(await labels(), [], 'Bei den Kicks steht noch ein Knopf');
    await press(page, 'Eigene Sounds', '#sound-tabs');
    assert.equal((await labels()).length, 2, 'Bei den eigenen Sounds fehlt ein Knopf');
  },

  'Aufnehmen und anhören': async (page) => {
    await record(page);
    await resultOk(page, 'Aufnahme');
    await hears(page, 'Aufnahme anhören', () => page.click('.rec-once'));
    await hears(page, 'Aufnahme loopen', () => page.click('.kit-loop'));
    await page.click('.kit-loop');
  },

  'Aufnehmen, während der Track läuft: liegt danach genau auf dem Beat im Song': async (page) => {
    // Als Mikrofon dient hier das, was aus den Lautsprechern kommt. So muss die Aufnahme dieselben Schläge zur selben Zeit haben.
    await page.evaluate(() => {
      const connect = AudioNode.prototype.connect;
      AudioNode.prototype.connect = function (to, ...rest) {
        if (to instanceof AudioDestinationNode && !(this.context instanceof OfflineAudioContext) && !(this instanceof AudioWorkletNode)) {
          window.loopback ||= this.context.createMediaStreamDestination();
          connect.call(this, window.loopback);
        }
        return connect.call(this, to, ...rest);
      };
      Object.defineProperty(AudioContext.prototype, 'outputLatency', { get: () => 0 });
      navigator.mediaDevices.getUserMedia = async () => window.loopback.stream.clone();
    });
    await press(page, 'Eigene Sounds', '#sound-tabs');
    await page.click('#sound-rec');
    assert.ok(await page.$eval('.rec-part', (el) => !el.offsetParent), 'ohne Häkchen ist nichts einzustellen');
    await page.click('.rec-with input');
    // Der Teil: Takte eintippen, der Anfang nimmt das Ende mit.
    const set = (sel, v) => page.$eval(sel, (el, v) => { el.value = v; el.dispatchEvent(new Event('change')); }, v);
    const part = () => page.$$eval('.rec-part input[type=number]', (all) => all.map((i) => Number(i.value)));
    await set('.rec-to', 2);
    await set('.rec-from', 3);
    const [from, to] = await part();
    assert.equal(to - from, 1, 'der Teil ist nicht gleich lang geblieben');
    await set('.rec-from', 1);
    assert.deepEqual(await part(), [1, 2]);
    await hears(page, 'Teil anhören', () => page.click('.rec-listen'));
    await page.click('.rec-listen');
    await quiet(page, 'nach dem Anhören');

    // Aufnehmen: zählt ein und stoppt von allein, danach läuft beides zusammen.
    await page.click('.rec-btn');
    await page.waitForFunction(() => /Gleich geht es los: \d/.test(document.querySelector('.rec-state')?.textContent));
    await page.waitForFunction(() => /Aufnahme läuft/.test(document.querySelector('.rec-state')?.textContent));
    await page.waitForFunction(() => document.querySelector('.rec-both')?.textContent === '■ Stopp', { timeout: 15000 });
    await page.click('.rec-both');
    await quiet(page, 'nach dem Loop');
    await hears(page, 'Mit Track loopen', () => page.click('.rec-both'));
    await page.click('.rec-both');

    const before = await saved(page);
    await page.click('#rec .kit-store');
    await page.waitForFunction(() => !document.querySelector('#rec').open);
    const song = await saved(page), old = new Set(before.clips.map((c) => JSON.stringify(c)));
    const fresh = song.clips.filter((c) => !old.has(JSON.stringify(c)));
    assert.equal(fresh.length, 1, 'die Aufnahme liegt nicht im Song');
    assert.equal(fresh[0].start, 0, 'die Aufnahme liegt an der falschen Stelle');
    assert.equal(song.clips.length, before.clips.length + 1, 'andere Bausteine haben sich verändert');
    const { onset, cut } = await page.evaluate(async () => {
      const { getSampleData, listLibrary } = await import('./js/samples.js');
      const meta = listLibrary().at(-1), cut = meta.fx.from;
      const buffer = await new OfflineAudioContext(1, 1, 44100).decodeAudioData(await getSampleData(meta.id));
      const d = buffer.getChannelData(0);
      let i = Math.round(((cut - 200) / 1000) * buffer.sampleRate);
      while (i < d.length && Math.abs(d[i]) < 0.1) i++;
      return { onset: (i / buffer.sampleRate) * 1000, cut };
    });
    // Allein sind es unter 15 ms. Laufen viele Tests zugleich, verschluckt der Umweg über das Test-Mikrofon manchmal ein Stück.
    assert.ok(Math.abs(onset - cut) < 100, `der erste Schlag liegt ${Math.round(onset - cut)} ms neben dem Anfang`);
    // Ein Schritt zurück nimmt sie wieder aus dem Song.
    await ctrl(page, 'z');
    assert.equal((await saved(page)).clips.length, before.clips.length, 'Strg+Z nimmt die Aufnahme nicht aus dem Song');
  },

  'Aufnahme mit Track: Stimme verschieben und abbrechen': async (page) => {
    await press(page, 'Eigene Sounds', '#sound-tabs');
    await page.click('#sound-rec');
    await page.click('.rec-with input');
    // Beim Einzählen abgebrochen: es gibt keine Aufnahme, und der Track hält an.
    await page.click('.rec-btn');
    await page.waitForFunction(() => /Gleich geht es los: \d/.test(document.querySelector('.rec-state')?.textContent));
    await page.click('.rec-btn');
    await page.waitForFunction(() => /Abgebrochen/.test(document.querySelector('.rec-state')?.textContent));
    await quiet(page, 'nach dem Abbrechen');

    await page.click('.rec-count');
    await page.click('.rec-btn');
    await page.waitForFunction(() => /Aufnahme läuft · [1-9]/.test(document.querySelector('.rec-state')?.textContent));
    await page.click('.rec-btn');
    await page.waitForFunction(() => document.querySelector('.rec-both')?.textContent === '■ Stopp');
    const cut = () => page.evaluate(() => Number(document.querySelector('.cut-grip, .rec-raw [role=slider]')?.getAttribute('aria-valuenow')));
    const shift = (v) => page.$eval('.rec-shift input', (el, v) => { el.value = v; el.dispatchEvent(new Event('input')); el.dispatchEvent(new Event('change')); }, v);
    const was = await cut();
    await shift(-100);
    assert.equal(await text(page, '.rec-shift output'), '100 ms früher');
    assert.equal(await cut() - was, 100, 'eine frühere Stimme fängt nicht weiter hinten in der Aufnahme an');
    await page.click('#rec .kit-store');
    await page.waitForFunction(() => !document.querySelector('#rec').open);
    const { clips } = await saved(page);
    assert.equal(clips.at(-1).start % 4, 0, 'sie fängt nicht mehr auf dem Takt an');
    // Die Einstellungen bleiben für die nächste Aufnahme.
    await page.click('#sound-rec');
    assert.ok(await page.$eval('.rec-with input', (i) => i.checked));
    assert.ok(!(await page.$eval('.rec-count', (i) => i.checked)));
  },

  'Aufnahme: läuft erst, wenn Ton ankommt, dann fehlt am Anfang nichts': async (page) => {
    // Eine Soundkarte, die erst nach 1,5 Sekunden anläuft.
    await page.evaluate(() => {
      const { resume } = AudioContext.prototype, make = window.AudioContext;
      window.AudioContext = class extends make { constructor(...a) { super(...a); this.suspend(); this.slow = new Promise((done) => setTimeout(done, 1500)).then(() => resume.call(this)); } };
      make.prototype.resume = function () { return this.slow; };
      const copy = AudioBuffer.prototype.copyToChannel;
      // Nur die Aufnahme selbst zählt, nicht die Sounds aus dem Baukasten, deren Welle nebenher für die Bibliothek ausgerechnet wird.
      AudioBuffer.prototype.copyToChannel = function (d, c) {
        if (window.began && !document.querySelector('#rec').classList.contains('recording')) window.took ||= d.length / this.sampleRate;
        return copy.call(this, d, c);
      };
    });
    await press(page, 'Eigene Sounds', '#sound-tabs');
    await page.click('#sound-rec');
    await page.evaluate(() => {
      const box = document.querySelector('#rec');
      new MutationObserver(() => {
        if (box.classList.contains('recording')) window.began ||= performance.now();
        else if (window.began) window.ended ||= performance.now();
      }).observe(box, { attributes: true });
    });
    await page.click('.rec-btn');
    await page.waitForSelector('#rec.recording');
    await wait(1500);
    await page.click('.rec-btn');
    await page.waitForFunction(() => window.took && window.ended);
    const { took, shown } = await page.evaluate(() => ({ took: window.took, shown: (window.ended - window.began) / 1000 }));
    assert.ok(took > shown - 0.25, `„Aufnahme läuft“ stand ${shown.toFixed(2)} s da, aufgenommen sind nur ${took.toFixed(2)} s`);
  },

  'Jeder Effekt-Regler hat einen Knopf zurück auf den Normalwert': async (page) => {
    // Klickt rechts auf den Regler, prüft den Knopf daneben, drückt ihn. Vorher und nachher ist er nicht zu sehen.
    const check = async (row, normal) => {
      const state = () => page.$eval(row, (el) => ({
        value: el.querySelector('input[type=range]').value, shown: getComputedStyle(el.querySelector('.knob-reset')).visibility === 'visible',
      }));
      const slider = await page.$(`${row} input[type=range]`);
      await slider.scrollIntoView();
      const box = await slider.boundingBox();
      await page.mouse.click(box.x + box.width * 0.7, box.y + box.height / 2);
      const moved = await state();
      assert.ok(moved.value !== normal && moved.shown, `${row}: verstellt fehlt der Knopf (${JSON.stringify(moved)})`);
      await page.click(`${row} .knob-reset`);
      assert.deepEqual(await state(), { value: normal, shown: false }, `${row}: nicht zurückgestellt`);
      const after = await slider.boundingBox();
      assert.ok(Math.abs(after.x - box.x) < 1 && Math.abs(after.width - box.width) < 1, `${row}: der Regler springt`);
    };

    // Ganzer Baustein. Andere Effekte bleiben, und die Leertaste spielt danach weiter ab.
    await synthBaustein(page, 'Acid');
    await page.click('.ed-notes .ed-row:nth-child(5) .cell:nth-child(4)');
    await withOldFx(page, { room: 0.5, filter: 0.3, echo: 0.3 });
    await page.click('.ed-fx');
    await scrolled(page);
    for (const key of ['filter', 'echo']) {
      await page.click(`.fx-row[data-fx="${key}"] .knob-reset`);
      await check(`.fx-row[data-fx="${key}"]`, '0');
    }
    assert.deepEqual((await savedBaustein(page)).fx, { room: 0.5 });
    await quiet(page, 'nach dem Zurückstellen');
    await hears(page, 'Leertaste', () => page.keyboard.press('Space'));
    await page.keyboard.press('Space');
    // Mit Kurve gibt es keinen festen Wert zum Zurückstellen.
    await page.click('[data-fx="room"] .fx-curve-btn');
    await press(page, 'Rauf', '.fx-curve');
    assert.equal(await page.$eval('[data-fx="room"] .knob-reset', (el) => getComputedStyle(el).visibility), 'hidden');

    // Sound verändern: nur dieser eine Regler.
    await page.keyboard.press('Escape');
    await press(page, 'Edit', '.ed-sec-notes');
    await scrolled(page);
    await check('.tune-volume', '100');
    for (const key of ['pitch', 'len', 'hard']) await check(`.tune-knob:has([data-key="${key}"])`, '0');
    await page.keyboard.press('Escape');
    await page.click('.ed-close');

    // Ganze Ebene.
    await page.click('.track-head[data-id] .track-fx');
    await page.select('.lane-pick', 'filter');
    await scrolled(page);
    await check('.track-lane', '0');
    assert.ok((await saved(page)).tracks.every((t) => !t.fx), 'der Effekt steht noch an der Ebene');

    // Aufnahme: die Stimme geht auf „normal“, nicht auf den Startwert vom Einschalten.
    await record(page);
    for (const n of [1, 5]) await page.click(`.rec-fx .kit-group:nth-child(${n}) .kit-group-head input`);
    await check('.rec-fx .kit-group:nth-child(1) .kit-knob:nth-child(1)', '0');
    await check('.rec-fx .kit-group:nth-child(1) .kit-knob:nth-child(2)', '100');
    await check('.rec-fx .kit-group:nth-child(5) .kit-knob:nth-child(1)', '0');
  },

  'Jeder Effekt auf der Aufnahme': async (page) => {
    await record(page);
    const names = await page.$$eval('.rec-fx .kit-group-head strong', (all) => all.map((n) => n.textContent));
    assert.ok(names.length >= 8, 'es fehlen Effekte');
    for (const [i, name] of names.entries()) {
      const toggle = `.rec-fx .kit-group:nth-child(${i + 1}) .kit-group-head input`;
      await page.click(toggle);
      await page.waitForFunction(() => document.querySelector('.rec-out .rec-label').textContent.startsWith('Mit Effekten'));
      await resultOk(page, name);
      await hears(page, name, () => page.click('.rec-once'));
      await page.click(toggle);
      await page.waitForFunction(() => document.querySelector('.rec-out .rec-label').textContent.startsWith('So klingt es'));
    }
  },

  'Happy-Hardcore-Stimme ist höher und schneller': async (page) => {
    await record(page, 3000);
    const before = await seconds(page);
    const mix = async (name, on) => {
      await press(page, name, '#rec .kit-starts');
      await page.waitForFunction((n) => document.querySelectorAll('.rec-fx .kit-group.on').length === n, {}, on);
      await hears(page, name, () => page.click('.rec-once'));
    };
    await mix('Happy Hardcore', 5);
    await resultOk(page, 'Happy Hardcore');
    // Echo und Hall klingen nach. Für den Vergleich der Länge müssen sie aus sein.
    for (const effect of ['Echo', 'Hall', 'Chor']) {
      await page.evaluate((name) => [...document.querySelectorAll('.rec-fx .kit-group-head')]
        .find((h) => h.querySelector('strong').textContent === name).querySelector('input').click(), effect);
    }
    const short = before / 2.4;
    await page.waitForFunction((want) => Math.abs(parseFloat(document.querySelector('.rec-out .rec-label').textContent
      .match(/([\d,]+) s/)[1].replace(',', '.')) - want) < 0.25, { timeout: 5000 }, short)
      .catch(async () => assert.fail(`${await seconds(page)} s statt ${short.toFixed(1)} s`));
    await mix('Helium', 1);
    assert.ok(Math.abs(await seconds(page) - before) < 0.25, 'Helium darf die Länge nicht ändern');
  },

  'Höhe und Tempo sind unabhängig': async (page) => {
    const results = await page.evaluate(async () => {
      const { cleanFx, renderFx } = await import('./js/fx.js');
      const rate = 48000, raw = new AudioBuffer({ length: rate * 2, sampleRate: rate });
      raw.copyToChannel(Float32Array.from({ length: rate * 2 }, (_, i) => Math.sin((2 * Math.PI * 200 * i) / rate) / 2), 0);
      const measure = async (fx) => {
        const { buffer, body } = await renderFx(raw, cleanFx({ on: ['pitch'], ...fx }), 170);
        const d = buffer.getChannelData(0), from = Math.round(rate * 0.1), n = Math.round(rate * 0.4);
        let waves = 0;
        for (let i = from; i < from + n; i++) if (d[i] < 0 && d[i + 1] >= 0) waves++;
        return { hz: waves / 0.4, body };
      };
      return {
        high: await measure({ pitch: 24, fast: 100 }),
        fast: await measure({ pitch: 0, fast: 200 }),
        both: await measure({ pitch: 15, fast: 240 }),
        old: await measure({ pitch: 10, speed: 1 }), // so gespeichert, bevor es den Tempo-Regler gab
        older: await measure({ pitch: 8 }),
      };
    });
    const expected = { high: [800, 2], fast: [200, 1], both: [476, 2 / 2.4], old: [356, 1.12], older: [317, 2] };
    for (const [name, [hz, body]] of Object.entries(expected)) {
      const is = results[name];
      assert.ok(Math.abs(is.hz / hz - 1) < 0.06 && Math.abs(is.body - body) < 0.05, `${name}: ${JSON.stringify(is)} statt ${hz} Hz, ${body} s`);
    }
  },

  'Aufnahme speichern, neu laden, wieder anhören': async (page) => {
    await record(page);
    await press(page, 'Monster', '#rec');
    await page.click('#rec .kit-store');
    await page.waitForFunction(() => !document.querySelector('#rec').open);
    await page.reload();
    await page.waitForSelector('#sound-list .sound-card');
    await hears(page, 'Gespeicherte Aufnahme', () => page.click('#sound-list .sound-card .card-title'));
  },

  'Eigene Effekt-Mischung merken und bei anderen Aufnahmen benutzen': async (page) => {
    const MIX = '.own-mixes', PICK = '.own-mix .btn';
    const store = async () => {
      await page.click('#rec .kit-store');
      await page.waitForFunction(() => !document.querySelector('#rec').open);
    };
    const newest = () => page.evaluate(() => JSON.parse(localStorage.getItem('webaudiotool.sounds.v1')).at(-1).fx);
    const effects = ({ from, to, fadeIn, fadeOut, ...rest }) => rest;
    const names = () => page.$$eval(PICK, (all) => all.map((b) => b.textContent));
    const active = () => page.$eval(PICK, (b) => b.classList.contains('active'));
    const keep = async (name) => {
      await press(page, 'Mischung merken', MIX);
      await page.type('.fxmix-form input', name);
    };

    await record(page, 2500); // das Test-Mikrofon in Chrome piept nur ab und zu
    assert.ok(await page.$eval('.fxmix-keep', (b) => b.disabled), 'ohne Effekte gibt es nichts zu merken');
    await press(page, 'Monster', '#rec .kit-starts');
    // Ein Regler steht anders als bei „Monster“, und der Anfang ist zugeschnitten.
    await page.focus('.rec-fx .kit-group:nth-child(2) input[type=range]');
    for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight');
    await page.focus('.rec-raw .kit-grip.start');
    for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowRight', { delay: 20 });
    // Esc schließt nur das Feld.
    await keep('Weg');
    await page.keyboard.press('Escape');
    assert.ok(await page.$eval('#rec', (d) => d.open) && await page.$eval('.fxmix-form', (f) => f.hidden), 'Esc im Namensfeld');
    assert.deepEqual(await names(), []);
    await keep('Meine Stimme');
    await page.keyboard.press('Enter');
    assert.deepEqual(await names(), ['Meine Stimme']);
    assert.ok(await active(), 'die gemerkte Mischung ist gerade eingestellt');
    assert.equal(await page.$eval('#rec .kit-save .kit-name', (i) => i.value), 'Meine Aufnahme', 'der Name der Aufnahme bleibt');
    await store();
    const first = await newest();
    assert.equal(first.drive, 38);
    assert.ok(first.from > 0);

    // Nach dem Neuladen: neue Aufnahme mit eigenem Zuschnitt, dann ein Klick.
    await page.reload();
    await page.waitForSelector('#sound-list .sound-card');
    await record(page, 2500);
    assert.ok(!await active());
    await page.focus('.rec-raw .kit-grip.end');
    for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowLeft', { delay: 20 });
    const end = Number(await page.$eval('.rec-raw .kit-grip.end', (g) => g.getAttribute('aria-valuenow')));
    await page.click(PICK);
    await page.waitForFunction(() => document.querySelector('.rec-out .rec-label').textContent.startsWith('Mit Effekten'));
    assert.ok(await active());
    await resultOk(page, 'Eigene Mischung');
    await hears(page, 'Eigene Mischung', () => page.click('.rec-once'));
    await store();
    const second = await newest();
    assert.deepEqual(effects(second), effects(first), 'genau dieselben Effekte');
    assert.equal(second.to, end, 'der Zuschnitt bleibt');
    assert.notEqual(second.from, first.from);

    // Ersetzen, löschen und zurückholen. Fertige Aufnahmen ändern sich dabei nicht.
    await press(page, 'Edit', '#sound-list');
    await page.waitForFunction(() => /\d s/.test(document.querySelector('.rec-out .rec-label')?.textContent));
    await press(page, 'Helium', '#rec .kit-starts');
    await keep('Meine Stimme');
    assert.equal(await text(page, '.fxmix-form [type=submit]'), 'Ersetzen');
    await page.keyboard.press('Enter');
    assert.deepEqual(await names(), ['Meine Stimme']);
    assert.ok(await active());
    await page.click('.own-mix .mini-btn');
    assert.deepEqual(await names(), []);
    await page.click('.fxmix-back');
    assert.deepEqual(await names(), ['Meine Stimme']);
    assert.ok(await active(), 'zurückgeholt mit den neuen Werten');
    assert.deepEqual(await newest(), second);
  },

  'Klang-Datei hochladen': async (page) => {
    const dir = await mkdtemp(join(tmpdir(), 'wat-'));
    try {
      const file = join(dir, 'Testton.wav');
      await writeFile(file, sineWav());
      await (await page.$('#sound-file')).uploadFile(file);
      await page.waitForFunction(() => document.querySelector('#sound-msg').textContent.startsWith('✓'));
      await hears(page, 'Hochgeladener Sound', () => page.click('#sound-list .sound-card .card-title'));
    } finally { await rm(dir, { recursive: true }); }
  },

  'Angehörte Sounds sofort stoppen: Knopf und Taste S': async (page) => {
    const shown = () => page.waitForSelector('#stop-sound', { visible: true, timeout: 5000 });
    const gone = () => page.$eval('#stop-sound', (b) => b.hidden);
    // Gleich still, nicht erst, wenn der Sound von selbst zu Ende ist.
    const silent = async (what) => {
      await wait(350);
      await page.evaluate(() => { window.heard = 0; });
      await wait(300);
      assert.ok(await page.evaluate(() => window.heard) < 0.001, `${what}: klingt noch weiter`);
      assert.ok(await gone(), `${what}: der Knopf ist noch da`);
    };
    const dir = await mkdtemp(join(tmpdir(), 'wat-'));
    try {
      const file = join(dir, 'Langer.wav');
      await writeFile(file, sineWav(44100, 25));
      await (await page.$('#sound-file')).uploadFile(file);
      await page.waitForFunction(() => document.querySelector('#sound-msg').textContent.startsWith('✓'));
    } finally { await rm(dir, { recursive: true }); }
    const title = '#sound-list .sound-card .card-title';
    assert.ok(await gone(), 'ohne Klang kein Knopf');
    await hears(page, 'langer Sound', () => page.click(title));
    await shown();
    await page.click('#stop-sound');
    await silent('Knopf');
    assert.ok(await page.$eval('#sound-list .sound-card .sound-playhead', (el) => el.hidden), 'der Strich auf der Karte läuft weiter');
    await hears(page, 'danach wieder', () => page.click(title));
    await page.keyboard.press('s');
    await silent('Taste S');

    // Läuft der Song, hält S erst nur den Sound an, danach den Song.
    await page.click('#play');
    await page.click(title);
    await shown();
    await page.keyboard.press('s');
    assert.match(await text(page, '#play'), /Stopp/, 'der Song soll weiterlaufen');
    await wait(900);
    assert.ok(await gone(), 'beim Song selbst gibt es den Knopf nicht');
    await page.keyboard.press('s');
    assert.doesNotMatch(await text(page, '#play'), /Stopp/);
    await silent('Song');

    // Im Sound-Labor liegt der Knopf im Fenster, auch mit Hall. Ein neuer Effekt spielt danach wieder.
    await page.click('#sound-list .sound-lab');
    await page.waitForSelector('#lab[open] .lab-empty');
    await hears(page, 'Effekt im Labor', () => page.click('#lab .lab-fx[data-id=room] .lab-add'));
    await shown();
    await page.click('#stop-sound');
    await silent('Labor');
    assert.ok(await page.$eval('.lab-wave .sound-playhead', (el) => el.hidden), 'der Strich läuft weiter');
    await hears(page, 'Probe im Labor', () => page.click('#lab .lab-fx[data-id=vowel] .lab-try'));
    await page.keyboard.press('s');
    await silent('Probe im Labor');
    await page.click('#lab .kit-close');

    // Im Baustein spielt ein neuer Effekt den ganzen Baustein einmal vor.
    await press(page, 'Neuer Baustein', '#library');
    await dropFile(page, 'Ansage', sineWav(44100, 20));
    await scrolled(page);
    await page.click('.ed-drums .cell');
    await page.keyboard.press('s');
    await silent('gesetzter Schlag');
    await page.click('.ed-fx');
    await scrolled(page);
    await hears(page, 'Effekt im Baustein', () => page.click('.fx-panel .lab-fx[data-id=echo] .lab-add'));
    await shown();
    await page.click('#stop-sound');
    await silent('Effekt im Baustein');
    assert.equal(await text(page, '.ed-play'), '► Anhören');

    // Im Namensfeld bleibt S ein Buchstabe.
    await page.click('.ed-name', { clickCount: 3 });
    await page.keyboard.type('Sus');
    assert.match(await page.$eval('.ed-name', (el) => el.value), /Sus$/);
  },

  'Hochgeladenen Sound zuschneiden und ausfaden': async (page) => {
    const dir = await mkdtemp(join(tmpdir(), 'wat-'));
    try {
      const file = join(dir, 'Schnipsel.wav');
      await writeFile(file, sineWav(44100, 2));
      await (await page.$('#sound-file')).uploadFile(file);
      await page.waitForSelector('#sound-list .sound-card .sound-len');
      // Der Sound steckt schon im Song, bevor er bearbeitet wird.
      await intoTimeline(page);
      const entry = async () => ({
        lib: await page.evaluate(() => JSON.parse(localStorage.getItem('webaudiotool.sounds.v1'))),
        song: (await saved(page)).samples,
      });
      const before = await entry();
      assert.equal(before.song.length, 1);
      const open = async () => {
        await press(page, 'Edit', '#sound-list');
        await page.waitForFunction(() => /\d s/.test(document.querySelector('.rec-out .rec-label')?.textContent));
      };
      const drag = async (sel, dx) => {
        const r = await (await page.$(sel)).boundingBox();
        const x = r.x + r.width / 2, y = r.y + r.height / 2;
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x + dx, y, { steps: 5 });
        await page.mouse.up();
      };
      const value = (sel) => page.$eval(sel, (el) => Number(el.getAttribute('aria-valuenow')));
      const START = '.rec-raw .kit-grip.start', END = '.rec-raw .kit-grip.end', IN = '.rec-fade:not(.end)', OUT = '.rec-fade.end';

      await open();
      assert.equal(await seconds(page), 2);
      const width = await page.$eval('.rec-raw canvas', (el) => el.clientWidth);
      await quiet(page, 'vor dem Schneiden');
      await hears(page, 'Nach dem Schneiden', () => drag(START, width / 4)); // 0,5 s
      await drag(END, -width / 4);
      await drag(OUT, -width / 8);  // 0,25 s
      await drag(IN, width / 16);   // 0,125 s
      const near = async (sel, want, tol = 12) => assert.ok(Math.abs(await value(sel) - want) <= tol, `${sel}: ${await value(sel)} statt ${want}`);
      await near(START, 500);
      await near(END, 1500);
      await near(OUT, 250);
      await near(IN, 125);
      await page.waitForFunction(() => document.querySelector('.rec-out .rec-label').textContent.includes('1,0 s'));

      // Nah am Ende: derselbe Weg mit der Maus ist viel weniger Zeit, und die Pfeiltasten gehen in einzelnen Millisekunden.
      const end = await value(END);
      await press(page, 'Ende', '.rec-zoom');
      await drag(END, 40);
      const fine = await value(END) - end;
      assert.ok(fine > 5 && fine < 25, `40 Pixel sind ${fine} ms`);
      await page.keyboard.press('ArrowLeft');
      assert.equal(await value(END), end + fine - 1);
      await press(page, 'Zurück', '#rec');
      assert.equal(await value(END), end + fine);
      await press(page, 'Ganz', '.rec-zoom');

      // Eine fertige Mischung ändert den Zuschnitt nicht.
      await press(page, 'Halle', '#rec .kit-starts');
      await near(OUT, 250);
      await press(page, 'Ohne', '#rec .kit-starts');

      // Schließen ohne Speichern ändert nichts.
      await page.keyboard.press('Escape');
      assert.deepEqual(await entry(), before);

      await open();
      await drag(END, -width / 2);
      await page.click('#rec .kit-store');
      await page.waitForFunction(() => !document.querySelector('#rec').open);
      const after = await entry();
      assert.ok(Math.abs(after.lib[0].fx.to - 1000) < 12);
      assert.deepEqual(after.song[0].fx, after.lib[0].fx, 'der Song hat noch den alten Stand');
      await page.waitForFunction(() => document.querySelector('#sound-list .sound-len')?.textContent === '1,0 s');

      // Ein Song, der noch den Stand vor dem Schneiden gespeichert hat, zieht beim Laden nach. Das Original ist noch ganz da.
      await page.evaluate((samples) => {
        window.addEventListener('pagehide', () => {
          const key = `webaudiotool.song.${JSON.parse(localStorage.getItem('webaudiotool.songs.v1')).current}`;
          localStorage.setItem(key, JSON.stringify({ ...JSON.parse(localStorage.getItem(key)), samples }));
        });
      }, before.song);
      await page.reload();
      await page.waitForFunction(() => document.querySelector('#sound-list .sound-len')?.textContent === '1,0 s');
      await hears(page, 'Geschnittener Sound', () => page.click('#sound-list .sound-card .card-title'));
      await open();
      await near(END, 1000);
      await page.click(END, { count: 2 });
      await page.waitForFunction(() => document.querySelector('.rec-out .rec-label').textContent.includes('2,0 s'));
      await drag(END, -width / 4);
      await press(page, 'Als neuen Sound speichern', '#rec');
      await page.waitForFunction(() => [...document.querySelectorAll('#sound-list .sound-len')].map((el) => el.textContent).sort().join() === '1,0 s,1,5 s');
    } finally { await rm(dir, { recursive: true }); }
  },

  'Zuschneiden lässt Lautstärke und Stereo einer Datei in Ruhe': async (page) => {
    const r = await page.evaluate(async () => {
      const { cleanFx, renderFx } = await import('./js/fx.js');
      const rate = 44100, raw = new AudioBuffer({ numberOfChannels: 2, length: rate, sampleRate: rate });
      for (let c = 0; c < 2; c++) {
        const d = raw.getChannelData(c);
        for (let i = 0; i < rate; i++) d[i] = (c ? 0.05 : 0.2) * Math.cos((2 * Math.PI * 220 * i) / rate);
      }
      const render = async (fx) => {
        const { buffer } = await renderFx(raw, cleanFx({ on: [], file: 1, ...fx }), 150);
        const sides = Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c));
        const peak = (from, to) => sides.map((d) => Math.max(...d.slice(from * rate, to * rate).map(Math.abs)));
        return { buffer, sides, peak };
      };
      const same = (await render({})).sides.every((d, c) => d.length === rate && d.every((v, i) => v === raw.getChannelData(c)[i]));
      const faded = await render({ from: 100, to: 900, fadeOut: 400 });
      const wet = {};
      for (const on of ['drive', 'pitch', 'reverse', 'choir', 'stutter']) wet[on] = (await render({ on: [on] })).peak(0.2, 0.4);
      return { same, length: faded.buffer.duration, full: faded.peak(0.1, 0.3), half: faded.peak(0.595, 0.605), end: faded.peak(0.79, 0.8), wet };
    });
    assert.ok(r.same, 'ohne Änderung klingt die Datei anders als das Original');
    assert.ok(Math.abs(r.length - 0.8) < 0.001);
    const close = (is, want) => is.every((v, i) => Math.abs(v - want[i]) < 0.01);
    assert.ok(close(r.full, [0.2, 0.05]) && close(r.half, [0.1, 0.025]) && close(r.end, [0, 0]), JSON.stringify(r));
    for (const [name, [left, right]] of Object.entries(r.wet)) {
      assert.ok(left > 0.08 && left < 0.5 && right < left * 0.8, `${name}: links ${left}, rechts ${right}`);
    }
  },

  'Eigene Sounds mit ✎ umbenennen, ohne sie abzuspielen': async (page) => {
    const names = () => page.$$eval('#sound-list .sound-card .card-name', (all) => all.map((el) => el.textContent.replace('◆ ', '')).sort());
    const pen = async (name) => {
      const id = await page.$$eval('#sound-list .sound-card', (all, n) => all.find((c) => c.querySelector('.card-name')?.textContent === n).dataset.id, name);
      await page.click(`#sound-list [data-id="${id}"] .card-pen`);
      await page.waitForSelector(`#sound-list [data-id="${id}"] input.card-rename`);
    };
    const dir = await mkdtemp(join(tmpdir(), 'wat-'));
    try {
      const files = ['Eins.wav', 'Zwei.wav'].map((f) => join(dir, f));
      for (const file of files) await writeFile(file, sineWav());
      await (await page.$('#sound-file')).uploadFile(...files);
      await page.waitForFunction(() => document.querySelectorAll('#sound-list .sound-card .sound-len').length === 2);
      assert.deepEqual(await names(), ['Eins', 'Zwei']);
      await quiet(page, 'Vor dem Umbenennen');

      // Ein Klick reicht, und dabei läuft nichts an.
      await pen('Eins');
      await wait(400);
      assert.ok(await page.evaluate(() => window.heard) < 0.001, 'der Klick auf ✎ spielt den Sound ab');
      await page.keyboard.type('Mein Ton');
      await page.keyboard.press('Enter');
      assert.deepEqual(await names(), ['Mein Ton', 'Zwei']);

      // Escape verwirft. Gleich die nächste Karte anfassen speichert die angefangene.
      await pen('Zwei');
      await page.keyboard.type('Quatsch');
      await page.keyboard.press('Escape');
      assert.deepEqual(await names(), ['Mein Ton', 'Zwei']);
      await pen('Zwei');
      await page.keyboard.type('Drei');
      await pen('Mein Ton');
      await page.keyboard.press('Escape');
      assert.deepEqual(await names(), ['Drei', 'Mein Ton']);
      await wait(400);
      assert.ok(await page.evaluate(() => window.heard) < 0.001, 'beim Umbenennen war etwas zu hören');

      await page.reload();
      await page.waitForSelector('#sound-list .sound-card');
      assert.deepEqual(await names(), ['Drei', 'Mein Ton'], 'nach dem Neuladen anders');
      await hears(page, 'Umbenannter Sound', () => page.click('#sound-list .sound-card .card-curve'));
    } finally { await rm(dir, { recursive: true }); }
  },

  'Eigene Sounds duplizieren': async (page) => {
    const cards = () => page.$$eval('#sound-list .sound-card', (all) => all.filter((c) => c.offsetParent).map((c) => ({
      id: c.dataset.id, name: c.querySelector('.card-name').textContent, color: c.style.getPropertyValue('--c'),
    })));
    const names = async () => (await cards()).map((c) => c.name);
    const library = () => page.evaluate(() => JSON.parse(localStorage.getItem('webaudiotool.sounds.v1')));
    const dup = async (id, count) => {
      await page.click(`#sound-list [data-id="${id}"] .card-dup`);
      await page.waitForFunction((n) => document.querySelectorAll('#sound-list .sound-card .sound-len').length === n, {}, count);
      await scrolled(page);
    };
    const same = ({ id, name, color, added, ...rest }) => rest;

    // Eine Aufnahme und eine Klang-Datei mit langem Namen.
    await record(page);
    await press(page, 'Monster', '#rec');
    await page.click('.kit-store');
    await page.waitForFunction(() => document.querySelectorAll('#sound-list .sound-card .sound-len').length === 1);
    await page.evaluate((base64) => {
      const data = new DataTransfer(), input = document.querySelector('#sound-file');
      data.items.add(new File([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], 'Harte Kick mit viel Bass.wav', { type: 'audio/wav' }));
      input.files = data.files;
      input.dispatchEvent(new Event('change'));
    }, sineWav().toString('base64'));
    await page.waitForFunction(() => document.querySelectorAll('#sound-list .sound-card .sound-len').length === 2);
    await scrolled(page);
    await savedOnce(page);
    await page.waitForFunction(() => document.querySelectorAll('#sound-list .sound-card .sound-len').length === 2);
    const song = JSON.stringify(await saved(page)), [take, file] = await cards();

    // Die Kopie liegt direkt daneben, in eigener Farbe, mit denselben Effekten, und der Klick spielt nichts ab.
    await quiet(page, 'vor dem Duplizieren');
    await dup(take.id, 3);
    assert.ok(await page.evaluate(() => window.heard) < 0.001, 'Duplizieren spielt den Sound ab');
    const copy = (await cards())[1];
    assert.deepEqual(await names(), [take.name, `${take.name} Kopie`, file.name]);
    assert.notEqual(copy.color, take.color, 'die Kopie hat dieselbe Farbe');
    let lib = await library();
    assert.ok(lib[0].fx, 'die Aufnahme hat keine Effekte zum Vergleichen');
    assert.deepEqual(same(lib[1]), same(lib[0]), 'in der Kopie ist etwas anderes drin');
    await hears(page, 'Kopie', () => page.click(`#sound-list [data-id="${copy.id}"] .card-curve`));

    // Kopie einer Kopie, und ein langer Name wird vorn gekürzt. Ein angefangenes Umbenennen geht nicht verloren.
    await page.click(`#sound-list [data-id="${copy.id}"] .card-pen`);
    await page.keyboard.type('Ansage Kopie');
    await dup(copy.id, 4);
    await dup(file.id, 5);
    assert.deepEqual(await names(), [take.name, 'Ansage Kopie', 'Ansage Kopie 2', file.name, 'Harte Kick mit vie Kopie']);

    // Beim Suchen bleibt der Suchtext stehen.
    await page.type('#own-bar input', 'ansage');
    await dup(copy.id, 6);
    assert.deepEqual(await names(), ['Ansage Kopie', 'Ansage Kopie 3', 'Ansage Kopie 2']);
    await page.click('.own-clear');

    // Eigenständig: Ohne das Original klingt die Kopie weiter, auch nach dem Neuladen. Der Song hat sich nicht geändert.
    await page.click(`#sound-list [data-id="${take.id}"] .sound-del`);
    await page.click(`#sound-list [data-id="${take.id}"] .sound-del`);
    await page.reload();
    await page.waitForFunction(() => document.querySelectorAll('#sound-list .sound-card .sound-len').length === 5);
    assert.deepEqual(await names(), ['Ansage Kopie', 'Ansage Kopie 3', 'Ansage Kopie 2', file.name, 'Harte Kick mit vie Kopie']);
    await hears(page, 'Kopie ohne Original', () => page.click(`#sound-list [data-id="${copy.id}"] .card-curve`));
    assert.equal(JSON.stringify(await saved(page)), song, 'Duplizieren hat den Song geändert');
  },

  'Karten haben keine Knöpfe mehr für „in Song“ und „aus Song“': async (page) => {
    const feet = () => page.$$eval('#sound-list .sound-foot', (all) => all.map((f) => f.textContent).join('|'));
    for (const tab of ['Kicks', 'Synths']) {
      await press(page, tab, '#sound-tabs');
      assert.doesNotMatch(await feet(), /[＋−]/);
    }
    // Hineinziehen reicht. Dass der Sound im Song ist, steht weiter da.
    await press(page, 'Kicks', '#sound-tabs');
    const id = await page.$eval('#sound-list .sound-card:not(.in-song)', (el) => el.dataset.id);
    await intoTimeline(page, id);
    await page.waitForFunction((id) => document.querySelector(`#sound-list [data-id="${id}"]`).classList.contains('in-song'), {}, id);
    assert.equal(await text(page, `#sound-list [data-id="${id}"] .sound-foot .card-meta`), '✓ 1× im Song');
    assert.equal(await text(page, `#sound-list [data-id="${id}"] .sound-uses`), '1×');
  },

  'Lange Sound-Namen stehen ganz da: auf der Karte, im Baustein und im Mixer': async (page) => {
    const names = ['miaumiaumiaumiaumiaumiau', 'Harte Kick mit viel Bass', 'Kurz'];
    await page.evaluate((names, base64) => {
      const data = new DataTransfer(), bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
      for (const name of names) data.items.add(new File([bytes], `${name}.wav`, { type: 'audio/wav' }));
      const input = document.querySelector('#sound-file');
      input.files = data.files;
      input.dispatchEvent(new Event('change'));
    }, names, sineWav().toString('base64'));
    await page.waitForFunction(() => document.querySelectorAll('#sound-list .sound-card .sound-len').length === 3);
    const cut = (sel) => page.$$eval(sel, (all) => all.filter((el) => el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1).map((el) => el.textContent));
    const shown = async (sel) => (await page.$$eval(sel, (all) => all.map((el) => el.textContent.replace('◆ ', '')))).filter((n) => names.includes(n)).sort();
    assert.deepEqual(await shown('#sound-list .card-name'), [...names].sort());
    assert.deepEqual(await cut('#sound-list .sound-card, #sound-list .card-name'), [], 'auf der Karte abgeschnitten');

    await press(page, 'Neuer Baustein', '#library');
    await scrolled(page);
    for (const id of await page.$$eval('#sound-list .sound-card', (all) => all.map((c) => c.dataset.id))) await intoBaustein(page, id);
    assert.deepEqual(await shown('.ed-drums .ed-label'), [...names].sort());
    assert.deepEqual(await cut('.ed-drums .ed-label-wrap .ed-label'), [], 'im Baustein abgeschnitten');
    // Weder ein Knopf zum Hineinnehmen noch ein Hinweis, dass der Sound schon drin ist.
    assert.doesNotMatch((await page.$$eval('#sound-list .sound-card', (all) => all.map((c) => c.textContent))).join('|'), /Baustein/);
    await page.click('#mixer-btn');
    assert.deepEqual(await cut('.mix-name'), [], 'im Mixer abgeschnitten');
  },

  'Eigene Sounds sortieren und nach Namen filtern': async (page) => {
    const names = () => page.$$eval('#sound-list .sound-card', (all) => all.filter((c) => c.offsetParent).map((c) => c.querySelector('.card-name').textContent.replace('◆ ', '')));
    const sort = (by) => sortBy(page, by);
    const upload = async (files) => {
      const count = await page.$$eval('#sound-list .sound-card .sound-len', (all) => all.length);
      await page.evaluate((files) => {
        const data = new DataTransfer();
        for (const [name, base64] of files) data.items.add(new File([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], `${name}.wav`, { type: 'audio/wav' }));
        const input = document.querySelector('#sound-file');
        input.files = data.files;
        input.dispatchEvent(new Event('change'));
      }, files.map(([name, sec]) => [name, sineWav(44100, sec).toString('base64')]));
      await page.waitForFunction((n) => document.querySelector('#sound-msg').textContent.startsWith('✓') && document.querySelectorAll('#sound-list .sound-card .sound-len').length === n, {}, count + files.length);
    };
    await press(page, 'Eigene Sounds', '#sound-tabs');
    assert.deepEqual(await page.$$eval('.own-sorts, .own-search', (all) => all.map((el) => el.hidden)), [true, true], 'ohne eigene Sounds gibt es nichts zu sortieren');
    assert.match(await text(page, '.folder-empty'), /Noch keine eigenen Sounds/);
    await upload([['Topf 10', 0.6], ['ärger', 0.2], ['Topf 2', 0.9], ['Zisch', 0.4]]);
    const added = ['Topf 10', 'ärger', 'Topf 2', 'Zisch'];
    assert.deepEqual(await names(), added);

    // Jede Sortierung, noch ein Klick dreht sie um.
    for (const [name, color] of [['Topf 10', '#4895ef'], ['ärger', '#e6e9f0'], ['Topf 2', '#ff4d6d'], ['Zisch', '#06d6a0']]) {
      const id = await page.$$eval('#sound-list .sound-card', (all, n) => all.find((c) => c.querySelector('.card-name').textContent === n).dataset.id, name);
      await page.click(`#sound-list [data-id="${id}"] .card-dot`);
      await page.click(`#sound-colors [data-color="${color}"]`);
    }
    for (const [by, order] of [
      ['name', ['ärger', 'Topf 2', 'Topf 10', 'Zisch']],
      ['color', ['Topf 2', 'Zisch', 'Topf 10', 'ärger']],
      ['length', ['ärger', 'Zisch', 'Topf 10', 'Topf 2']],
    ]) {
      await sort(by);
      assert.deepEqual(await names(), order, by);
      await sort(by);
      assert.deepEqual(await names(), [...order].reverse(), `${by} umgedreht`);
    }

    // Nach dem Neuladen gilt sie noch, auch wenn die Längen erst nach und nach bekannt werden.
    await page.reload();
    await page.waitForFunction(() => document.querySelectorAll('#sound-list .sound-len').length === 4);
    assert.deepEqual(await names(), ['Topf 2', 'Topf 10', 'Zisch', 'ärger']);
    await sort('added');
    assert.deepEqual(await names(), added);
    await sort('added');
    assert.deepEqual(await names(), [...added].reverse());
    await sort('added');

    // Schmales Fenster, damit die Karten in mehreren Reihen liegen.
    await page.setViewport({ width: 700, height: 900 });
    // Suchen: Groß und klein ist egal, die Seite bleibt beim Tippen stehen, Tasten steuern nicht den Song.
    await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
    await scrolled(page);
    await page.click('#own-bar input');
    const high = await page.$eval('#sound-list .sound-card', (el) => el.offsetHeight);
    const y = await page.evaluate(() => scrollY);
    await page.keyboard.type('TOPF');
    assert.deepEqual(await names(), ['Topf 10', 'Topf 2']);
    assert.equal(await text(page, '.own-count'), '2 von 4');
    assert.equal(await page.evaluate(() => scrollY), y, 'die Seite springt beim Suchen');
    assert.equal(await page.$eval('#sound-list .sound-card:not([hidden])', (el) => el.offsetHeight), high, 'die Karten werden beim Suchen gestreckt');
    await sort('name');
    assert.deepEqual(await names(), ['Topf 2', 'Topf 10']);
    await hears(page, 'gefundener Sound', () => page.click('#sound-list .sound-card:not([hidden]) .card-curve'));
    await page.click('#own-bar input');
    await page.keyboard.type(' 7');
    assert.deepEqual(await names(), []);
    assert.equal(await text(page, '.own-count'), 'Kein Sound heißt so');
    await page.keyboard.press('Escape');
    assert.equal((await names()).length, 4);
    await page.keyboard.type('zi');
    assert.deepEqual(await names(), ['Zisch']);
    await page.click('.own-clear');
    assert.equal((await names()).length, 4);

    // Ein neuer Sound ist zu sehen, auch wenn der Suchtext nicht passt.
    await page.keyboard.type('zi');
    await upload([['Neu', 0.3]]);
    assert.deepEqual(await names(), ['ärger', 'Neu', 'Topf 2', 'Topf 10', 'Zisch']);

    // Bei den eingebauten Sounds gibt es die Leiste nicht.
    await press(page, 'Kicks', '#sound-tabs');
    assert.ok(await page.$eval('#own-bar', (el) => el.hidden));
  },

  'Eigene Sounds in Ordner packen': async (page) => {
    const names = () => page.$$eval('#sound-list .sound-card', (all) => all.filter((c) => c.offsetParent).map((c) => c.querySelector('.card-name').textContent.replace('◆ ', '')));
    const folders = () => page.$$eval('#own-folders .folder:not(.folder-add)', (all) => all.map((b) => b.textContent.trim()));
    const open = (name) => press(page, name, '#own-folders');
    const moveTo = async (name) => page.select('#own-picked select', await page.$$eval('#own-picked option', (all, n) => all.find((o) => o.textContent.includes(n)).value, name));
    const card = (name) => page.$$eval('#sound-list .sound-card', (all, n) => `#sound-list [data-id="${all.find((c) => c.querySelector('.card-name').textContent === n).dataset.id}"]`, name);
    const upload = async (...list) => {
      await page.evaluate((list, base64) => {
        const data = new DataTransfer(), bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
        for (const name of list) data.items.add(new File([bytes], `${name}.wav`, { type: 'audio/wav' }));
        const input = document.querySelector('#sound-file');
        input.files = data.files;
        input.dispatchEvent(new Event('change'));
      }, list, sineWav(44100, 0.3).toString('base64'));
      await page.waitForFunction((n) => document.querySelector('#sound-msg').textContent.startsWith('✓') && [...document.querySelectorAll('#sound-list .card-name')].some((el) => el.textContent === n), {}, list.at(-1));
    };
    const newFolder = async (name) => {
      await press(page, 'Neuer Ordner', '#own-folders');
      await page.waitForSelector('.folder-name');
      await page.keyboard.type(name);
      await page.keyboard.press('Enter');
    };
    const mark = async (name) => {
      const sel = `${await card(name)} .card-curve`;
      await page.keyboard.down('Control');
      await page.click(sel);
      await page.keyboard.up('Control');
    };
    const drop = async (name, folder) => page.evaluate((from, folder) => {
      const data = new DataTransfer(), root = document.querySelector('#own-folders');
      const to = [...root.querySelectorAll('.folder')].find((b) => b.textContent.includes(folder)), r = to.getBoundingClientRect();
      const fire = (el, type) => el.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: data, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 }));
      // Ist auf der Seite Text markiert, meldet Firefox beim Ziehen den Text statt der Karte.
      fire(document.querySelector(`${from} .card-name`).firstChild, 'dragstart');
      if (!root.classList.contains('dropping')) throw new Error('die Ordner zeigen beim Ziehen nichts an');
      if (fire(to, 'dragover')) throw new Error('der Ordner nimmt die Karte nicht an');
      fire(to, 'drop');
    }, await card(name), folder);
    const undo = () => page.click('#own-toast button');

    // Ohne Ordner sind die Karten gleich zu sehen, nichts daran nennt einen Ordner.
    await press(page, 'Eigene Sounds', '#sound-tabs');
    await upload('Eins', 'Zwei', 'Drei', 'Vier');
    assert.deepEqual(await names(), ['Eins', 'Zwei', 'Drei', 'Vier']);
    assert.equal(await text(page, '#own-path strong'), 'Unsortiert');
    assert.equal(await page.$('#sound-list .sound-card select'), null);
    await savedOnce(page);
    const song = JSON.stringify(await saved(page));

    // Escape legt keinen Ordner an. Vorgeschlagen ist der Name des Songs.
    assert.deepEqual(await folders(), ['Unsortiert 4']);
    await press(page, 'Neuer Ordner', '#own-folders');
    assert.equal(await page.$eval('.folder-name', (el) => el.value), 'Beispiel-Song');
    await page.keyboard.press('Escape');
    assert.deepEqual(await folders(), ['Unsortiert 4']);
    await newFolder('Gabber');
    // Die Ordner bleiben neben dem Inhalt stehen, egal welcher offen ist.
    assert.deepEqual(await folders(), ['Unsortiert 4', 'Gabber 0']);
    await open('Gabber');
    assert.deepEqual(await names(), []);
    assert.deepEqual(await folders(), ['Unsortiert 4', 'Gabber 0']);
    assert.equal(await text(page, '#own-folders .active b'), 'Gabber');
    await open('Unsortiert');

    // Ziehen. „Rückgängig“ holt den Sound zurück.
    await drop('Eins', 'Gabber');
    assert.ok(await page.$eval('#own-folders', (el) => !el.classList.contains('dropping')), 'die Ordner warten noch auf eine Karte');
    assert.match(await text(page, '#own-toast'), /„Eins“ liegt jetzt in „Gabber“/);
    assert.deepEqual(await names(), ['Zwei', 'Drei', 'Vier']);
    assert.deepEqual(await folders(), ['Unsortiert 3', 'Gabber 1']);
    await undo();
    assert.deepEqual(await names(), ['Eins', 'Zwei', 'Drei', 'Vier']);
    await drop('Eins', 'Gabber');
    await drop('Zwei', 'Gabber');

    // Mehrere mit Strg auf einmal, ohne sie abzuspielen, gleich in einen neuen Ordner.
    await quiet(page, 'vor dem Markieren');
    await mark('Drei');
    await mark('Vier');
    assert.equal(await text(page, '#own-picked b'), '2 markiert');
    await wait(300);
    assert.ok(await page.evaluate(() => window.heard) < 0.001, 'Markieren spielt den Sound ab');
    await drop('Drei', 'Neuer Ordner');
    await page.keyboard.press('Escape');
    assert.equal(await text(page, '#own-picked b'), '2 markiert', 'Escape beim Namen hebt die Markierung auf');
    await moveTo('Neuer Ordner');
    await page.keyboard.type('Techno');
    await page.keyboard.press('Enter');
    assert.ok(await page.$eval('#own-picked', (el) => el.hidden));
    assert.match(await text(page, '.folder-empty'), /Alles einsortiert/);
    assert.deepEqual(await folders(), ['Unsortiert 0', 'Gabber 2', 'Techno 2']);

    // Von Ordner zu Ordner: gezogen wandern alle markierten mit, über die Auswahl auch.
    await open('Techno');
    await mark('Drei');
    await mark('Vier');
    await drop('Vier', 'Gabber');
    await open('Gabber');
    assert.deepEqual(await names(), ['Eins', 'Zwei', 'Drei', 'Vier']);
    await mark('Drei');
    await mark('Vier');
    await moveTo('Unsortiert');
    assert.deepEqual(await folders(), ['Unsortiert 2', 'Gabber 2', 'Techno 0']);

    // Auch weit unten auf der Seite sind die Ordner zu sehen.
    await page.$eval('#sound-list', (el) => { el.style.minHeight = '3000px'; });
    await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
    await scrolled(page);
    const at = await page.$eval('#own-folders .folder', (el) => el.getBoundingClientRect().top);
    assert.ok(at >= 0 && at < 200, `die Ordner stehen bei ${at}`);

    // Der offene Ordner ist es auch nach dem Neuladen. Neue Sounds landen darin.
    await open('Gabber');
    await page.reload();
    await page.waitForSelector('#sound-list .sound-card');
    assert.deepEqual(await names(), ['Eins', 'Zwei']);
    await upload('Neu');
    assert.deepEqual(await names(), ['Eins', 'Zwei', 'Neu']);
    await hears(page, 'Sound im Ordner', async () => page.click(`${await card('Neu')} .card-curve`));

    // Die Suche geht über alle Ordner und gruppiert danach. Ein Klick auf den Namen öffnet den Ordner.
    await page.type('#own-bar input', 'ei');
    assert.deepEqual(await names(), ['Drei', 'Eins', 'Zwei']);
    assert.deepEqual(await page.$$eval('.own-group', (all) => all.map((el) => el.textContent)), ['Unsortiert1', 'Gabber2']);
    await page.click('.own-clear');
    assert.deepEqual(await names(), ['Eins', 'Zwei', 'Neu']);
    assert.equal(await page.$('.own-group'), null);
    await page.type('#own-bar input', 'drei');
    await page.click('.own-group button');
    assert.deepEqual(await names(), ['Drei', 'Vier']);
    await open('Gabber');

    // Umbenennen, und auflösen ohne Sounds zu verlieren. Leere Ordner sagen, was hineinkommt.
    await page.click('.folder-pen');
    await page.keyboard.type('Hardtech');
    await page.keyboard.press('Enter');
    assert.equal(await text(page, '#own-path strong'), 'Hardtech');
    await open('Techno');
    assert.deepEqual(await names(), []);
    assert.match(await text(page, '.folder-empty'), /Hier liegt noch nichts/);
    await open('Hardtech');
    await page.click('.folder-del');
    assert.deepEqual(await folders(), ['Unsortiert 5', 'Techno 0']);
    await undo();
    assert.deepEqual(await folders(), ['Unsortiert 2', 'Hardtech 3', 'Techno 0']);

    assert.equal(JSON.stringify(await saved(page)), song, 'Aufräumen hat den Song geändert');
  },

  'Eigene Sounds mit einem Kasten und mit Shift markieren': async (page) => {
    await page.evaluate(() => {
      localStorage.setItem('webaudiotool.sounds.v1', JSON.stringify(Array.from({ length: 40 }, (_, i) => ({ id: `smp_${i}`, name: `S${i}`, peak: 0.8, decay: 10, added: i, base: 'kick', tune: {} }))));
      localStorage.setItem('webaudiotool.soundTab', 'own');
    });
    await page.reload();
    await page.waitForFunction(() => document.querySelectorAll('#sound-list .sound-card .sound-len').length === 40);
    const marked = () => page.$$eval('#sound-list .picked', (all) => all.map((c) => c.dataset.id.slice(4)).join(' '));
    const rect = (i) => page.$eval(`[data-id="smp_${i}"]`, (el) => { const r = el.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom }; });
    const click = async (i, ...keys) => {
      for (const k of keys) await page.keyboard.down(k);
      await page.click(`[data-id="smp_${i}"] .card-curve`);
      for (const k of keys) await page.keyboard.up(k);
    };
    // Von der Lücke links oben neben Karte a bis in die Mitte von Karte b.
    const pull = async (a, b) => {
      const from = await rect(a), to = await rect(b);
      await page.mouse.move(from.l - 5, from.t - 5);
      await page.mouse.down();
      await page.mouse.move((to.l + to.r) / 2, (to.t + to.b) / 2, { steps: 5 });
    };
    await page.$eval('#own-bar', (el) => el.scrollIntoView());
    await scrolled(page);
    const perRow = await page.$$eval('#sound-list .sound-card', (all) => all.filter((c) => c.offsetTop === all[0].offsetTop).length);
    assert.ok(perRow >= 4, `nur ${perRow} Karten pro Reihe`);
    const p = perRow;

    // Der Kasten markiert ohne Taste und ohne etwas abzuspielen. Ein neuer ersetzt die alte Markierung, mit Strg kommt er dazu.
    await quiet(page, 'vor dem Kasten');
    await pull(1, p + 2);
    assert.ok(await page.$('.note-box'), 'der Kasten ist nicht zu sehen');
    await page.mouse.up();
    assert.equal(await page.$('.note-box'), null);
    assert.equal(await marked(), `1 2 ${p + 1} ${p + 2}`);
    assert.equal(await text(page, '#own-picked b'), '4 markiert');
    await pull(0, 0);
    await page.mouse.up();
    assert.equal(await marked(), '0');
    await page.keyboard.down('Control');
    await pull(2, 2);
    await page.mouse.up();
    await page.keyboard.up('Control');
    assert.equal(await marked(), '0 2');
    await wait(300);
    assert.ok(await page.evaluate(() => window.heard) < 0.001, 'der Kasten spielt einen Sound ab');

    // Escape bricht ab, ein Klick daneben hebt auf.
    await pull(1, 1);
    await page.keyboard.press('Escape');
    await page.mouse.up();
    assert.equal(await marked(), '0 2');
    const first = await rect(0);
    await page.mouse.click(first.l - 5, first.t - 5);
    assert.equal(await marked(), '');
    assert.ok(await page.$eval('#own-picked', (el) => el.hidden));

    // Shift markiert alles dazwischen, in beide Richtungen, vom zuletzt angeklickten Sound an.
    await click(3);
    await click(1, 'Shift');
    assert.equal(await marked(), '1 2 3');
    await click(5, 'Shift');
    assert.equal(await marked(), '3 4 5');
    await click(0, 'Control');
    assert.equal(await marked(), '0 3 4 5');
    await click(1, 'Control', 'Shift');
    assert.equal(await marked(), '0 1 3 4 5');

    // Am unteren Rand scrollt die Seite mit.
    await page.setViewport({ width: 1400, height: 500 });
    await page.$eval('#own-bar', (el) => el.scrollIntoView());
    await scrolled(page);
    const { l, t } = await rect(0);
    await page.mouse.move(l - 5, t - 5);
    await page.mouse.down();
    await page.mouse.move(l + 60, 480, { steps: 4 });
    await page.waitForFunction(() => document.querySelector(`[data-id="smp_39"]`).getBoundingClientRect().bottom < innerHeight, { timeout: 8000 });
    await page.mouse.up();
    assert.equal((await marked()).split(' ').length, Math.ceil(40 / p), 'der Kasten reicht nicht bis unten');
  },

  'Ordner und Sounds von früher bleiben, wie sie waren': async (page) => {
    await page.evaluate(() => {
      const sound = (id, name, folder) => ({ id, name, peak: 0.8, decay: 10, added: 1, ...(folder && { folder }) });
      localStorage.setItem('webaudiotool.soundFolders.v1', JSON.stringify([{ id: 'fld_a', name: 'SpongewobTekk', color: '#ff4d6d' }]));
      localStorage.setItem('webaudiotool.sounds.v1', JSON.stringify([sound('smp_a', 'Eins', 'fld_a'), sound('smp_b', 'Zwei'), sound('smp_c', 'Drei')]));
      localStorage.setItem('webaudiotool.soundFolder', 'all');
      localStorage.setItem('webaudiotool.soundTab', 'own');
    });
    await page.reload();
    await page.waitForSelector('#own-folders .folder');
    assert.deepEqual(await page.$$eval('#own-folders .folder:not(.folder-add)', (all) => all.map((b) => b.textContent.trim())), ['Unsortiert 2', 'SpongewobTekk 1']);
  },

  'Eigene Sounds zeigen, wie oft sie im Song sind, und lassen sich danach sortieren': async (page) => {
    await page.evaluate((base64) => {
      const data = new DataTransfer(), bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
      for (const name of ['Nie', 'Oft', 'Selten', 'Leer']) data.items.add(new File([bytes], `${name}.wav`, { type: 'audio/wav' }));
      const input = document.querySelector('#sound-file');
      input.files = data.files;
      input.dispatchEvent(new Event('change'));
    }, sineWav().toString('base64'));
    await page.waitForFunction(() => document.querySelectorAll('#sound-list .sound-card .sound-len').length === 4);
    const cards = () => page.$$eval('#sound-list .sound-card', (all) => all.map((c) => {
      const uses = c.querySelector('.sound-uses');
      return `${c.querySelector('.card-name').textContent.replace('◆ ', '')} ${uses.hidden ? '-' : uses.textContent}`;
    }));
    const ids = await page.$$eval('#sound-list .sound-card', (all) => Object.fromEntries(all.map((c) => [c.querySelector('.card-name').textContent.replace('◆ ', ''), c.dataset.id])));
    assert.deepEqual(await cards(), ['Nie -', 'Oft -', 'Selten -', 'Leer -']);

    // Oft: zwei Schläge im inneren Baustein. Der steckt zweimal im äußeren und liegt einmal selbst da (6), dazu ein gekürzter
    // Clip mit einem Schlag (7) und ein Schlag in der Sound-Ebene (8). Leer ist nur im Raster, der Baustein liegt nirgends.
    await saved(page);
    await page.click('#mixer-btn');
    await page.click('.mix-mute');
    await saved(page);
    await page.evaluate((ids) => {
      const key = `webaudiotool.song.${JSON.parse(localStorage.getItem('webaudiotool.songs.v1')).current}`;
      const samples = JSON.parse(localStorage.getItem('webaudiotool.sounds.v1')).filter((s) => s.id !== ids.Nie);
      localStorage.setItem(key, JSON.stringify({
        tempo: 150, songBars: 64, nextId: 9, sections: [], tracks: [{ id: 'e1', name: 'Ebene 1' }, { id: 'e2', name: 'Ebene 2' }], samples,
        free: { [ids.Oft]: [40] },
        bausteine: {
          a: { name: 'Innen', color: '#ff4d6d', steps: 16, instruments: [ids.Oft], pattern: { [ids.Oft]: [1, 0, 0, 0, 0, 0, 0, 0, 1] } },
          b: { name: 'Außen', color: '#06d6a0', steps: 32, instruments: [ids.Selten], pattern: { [ids.Selten]: [1] }, children: [{ baustein: 'a', start: 0, lane: 0 }, { baustein: 'a', start: 4, lane: 0 }] },
          c: { name: 'Liegt nirgends', color: '#4895ef', steps: 16, instruments: [ids.Leer], pattern: { [ids.Leer]: [1] } },
        },
        clips: [{ track: 'e1', baustein: 'b', start: 0 }, { track: 'e1', baustein: 'a', start: 16 }, { track: 'e2', baustein: 'a', start: 32, to: 8 }],
      }));
    }, ids);
    await page.reload();
    await page.waitForFunction(() => document.querySelectorAll('#sound-list .sound-card .sound-len').length === 4);
    assert.deepEqual(await cards(), ['Nie -', 'Oft 8×', 'Selten 1×', 'Leer 0×']);
    await sortBy(page, 'song');
    assert.deepEqual(await cards(), ['Oft 8×', 'Selten 1×', 'Leer 0×', 'Nie -']);
    await sortBy(page, 'song');
    assert.deepEqual(await cards(), ['Nie -', 'Leer 0×', 'Selten 1×', 'Oft 8×']);

    // Die Zahl steht beim Haken, nicht auf der Wellenform, wo sie bei lauten Sounds untergeht.
    assert.deepEqual(await page.$$eval('#sound-list .sound-foot .card-meta', (all) => all.map((el) => (el.querySelector('.sound-uses').hidden ? '' : el.textContent))), ['', '✓ 0× im Song', '✓ 1× im Song', '✓ 8× im Song']);
    assert.deepEqual(await page.$$eval('#sound-list .sound-card', (all) => all.map((c) => c.scrollWidth > c.clientWidth)), [false, false, false, false], 'die Karte läuft über');

    // Änderungen in der Zeitleiste zählen sofort, auch rückgängig gemachte.
    await page.evaluate(() => scrollTo(0, 0));
    await scrolled(page);
    const { songBars } = await saved(page);
    const at = await page.evaluate((bars) => {
      const c = document.querySelector('#timeline').getBoundingClientRect(), h = document.querySelector('.track-head[data-id="e1"]').getBoundingClientRect();
      return { x: c.left + 4 / (bars * 4) * c.width, y: h.top + h.height / 2 };
    }, songBars);
    await page.mouse.click(at.x, at.y);
    await page.keyboard.press('Delete');
    await wait(200);
    assert.deepEqual(await cards(), ['Nie -', 'Selten 0×', 'Leer 0×', 'Oft 4×']);
    await ctrl(page, 'z');
    await wait(200);
    assert.deepEqual(await cards(), ['Nie -', 'Leer 0×', 'Selten 1×', 'Oft 8×']);

    // Auch eingebaute Sounds zeigen es, und bei offenem Baustein steht es weiter da.
    await page.click('#library .card .card-curve');
    await page.waitForSelector('.ed-drums .cell');
    assert.deepEqual(await cards(), ['Nie -', 'Leer 0×', 'Selten 1×', 'Oft 8×']);
    await press(page, 'Kicks', '#sound-tabs');
    assert.ok((await cards()).some((c) => c.endsWith(' 0×')), 'die festen Kicks zeigen nichts an');
  },

  'Angeklickter Sound ist trotz Suchtext zu sehen': async (page) => {
    await page.evaluate((base64) => {
      const data = new DataTransfer();
      data.items.add(new File([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], 'Eins.wav', { type: 'audio/wav' }));
      const r = document.querySelector('#timeline').getBoundingClientRect(), head = document.querySelectorAll('.track-head[data-id]')[3].getBoundingClientRect();
      const at = { bubbles: true, cancelable: true, dataTransfer: data, clientX: r.left + r.width * 0.5, clientY: head.top + head.height / 2 };
      for (const type of ['dragover', 'drop']) document.querySelector('#timeline').dispatchEvent(new DragEvent(type, at));
    }, sineWav(44100, 5.3).toString('base64'));
    await page.waitForFunction(() => document.querySelector('#sound-msg').textContent.startsWith('✓ „Eins'));
    const song = await saved(page), clip = song.clips.at(-1);
    await page.type('#own-bar input', 'xyz');
    assert.equal(await page.$$eval('#sound-list .sound-card:not([hidden])', (all) => all.length), 0);
    await page.evaluate(() => scrollTo(0, 0));
    await scrolled(page);
    const at = await page.evaluate((track, beat, bars) => {
      const c = document.querySelector('#timeline').getBoundingClientRect(), h = document.querySelector(`.track-head[data-id="${track}"]`).getBoundingClientRect();
      return { x: c.left + beat / (bars * 4) * c.width, y: h.top + h.height / 2 };
    }, clip.track, clip.start + song.bausteine[clip.baustein].steps / 8, song.songBars);
    await page.mouse.click(at.x, at.y);
    assert.equal(await page.$$eval('#sound-list .sound-card.selected:not([hidden])', (all) => all.length), 1);
  },

  'Eigenen Sounds Farben geben, auch in der Zeitleiste und im Baustein': async (page) => {
    const dir = await mkdtemp(join(tmpdir(), 'wat-'));
    try {
      const files = ['Eins.wav', 'Zwei.wav'].map((f) => join(dir, f));
      for (const file of files) await writeFile(file, sineWav());
      await (await page.$('#sound-file')).uploadFile(...files);
      await page.waitForFunction(() => document.querySelectorAll('#sound-list .sound-card .sound-len').length === 2);
      const [one, two] = await page.$$eval('#sound-list .sound-card', (all) => ['Eins', 'Zwei'].map((n) => all.find((c) => c.textContent.includes(n)).dataset.id));
      const cardColor = (id) => page.$eval(`#sound-list [data-id="${id}"]`, (el) => el.style.getPropertyValue('--c'));
      const choose = async (id, color) => {
        await page.click(`#sound-list [data-id="${id}"] .card-dot`);
        await page.click(`#sound-colors [data-color="${color}"]`);
      };
      const place = (id) => page.evaluate((id) => {
        const data = new DataTransfer(), canvas = document.querySelector('#timeline'), r = canvas.getBoundingClientRect();
        const head = document.querySelectorAll('.track-head[data-id]')[3].getBoundingClientRect();
        const fire = (el, type) => el.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: data, clientX: r.left + r.width / 2, clientY: head.top + head.height / 2 }));
        fire(document.querySelector(`#sound-list [data-id="${id}"]`), 'dragstart');
        fire(canvas, 'dragover');
        fire(canvas, 'drop');
      }, id);
      const block = async (id) => Object.values((await saved(page)).bausteine).find((b) => b.solo === id);
      const plain = await cardColor(two);

      // Erst hineinziehen, dann färben: der Sound in der Zeitleiste zieht mit. Zu hören ist dabei nichts.
      await quiet(page, 'Vor dem Färben');
      await place(one);
      assert.ok(await block(one));
      await choose(one, '#4895ef');
      assert.equal(await cardColor(one), '#4895ef');
      assert.equal(await cardColor(two), plain, 'der andere Sound hat sich mitgefärbt');
      assert.equal((await block(one)).color, '#4895ef');
      assert.ok(await page.$eval('#sound-colors', (el) => el.hidden), 'die Auswahl bleibt offen');
      await wait(300);
      assert.ok(await page.evaluate(() => window.heard) < 0.001, 'beim Färben war etwas zu hören');

      // Erst färben, dann hineinziehen.
      await choose(two, '#06d6a0');
      await place(two);
      assert.equal((await block(two)).color, '#06d6a0');

      // Die Farbe gehört zum Sound: Strg+Z nimmt den letzten Schritt am Song zurück, nicht sie.
      await ctrl(page, 'z');
      assert.equal(await block(two), undefined, 'Strg+Z nimmt den Sound nicht heraus');
      assert.equal((await block(one)).color, '#4895ef');
      assert.equal(await cardColor(two), '#06d6a0');

      // Freie Farbwahl, und Escape schließt ohne Änderung.
      await page.click(`#sound-list [data-id="${two}"] .card-dot`);
      await page.keyboard.press('Escape');
      assert.ok(await page.$eval('#sound-colors', (el) => el.hidden));
      await page.click(`#sound-list [data-id="${two}"] .card-dot`);
      await page.$eval('#sound-colors input', (el) => { el.value = '#123abc'; el.dispatchEvent(new Event('change', { bubbles: true })); });
      assert.equal(await cardColor(two), '#123abc');

      // Umbenennen lässt die Farbe stehen, Neuladen auch.
      await page.click(`#sound-list [data-id="${one}"] .card-pen`);
      await page.keyboard.type('Blau');
      await page.keyboard.press('Enter');
      await saved(page);
      await page.reload();
      await page.waitForSelector('#sound-list .sound-card');
      assert.equal(await cardColor(one), '#4895ef');
      assert.equal(await cardColor(two), '#123abc');
      assert.equal((await block(one)).color, '#4895ef');

      // Im Baustein hat die Zeile die Farbe des Sounds, die anderen Zeilen die des Bausteins.
      await page.click('#library .card .card-curve');
      await page.waitForSelector('.ed-drums .cell');
      await scrolled(page);
      await intoBaustein(page, one);
      const row = await page.$$eval('.ed-drums .ed-row', (all) => all.map((r) => [r.querySelector('.ed-label')?.textContent, r.style.getPropertyValue('--c')]));
      assert.deepEqual(row.filter(([, c]) => c), [['◆ Blau', '#4895ef']]);
    } finally { await rm(dir, { recursive: true }); }
  },

  'Gebaute Sounds behalten ihre Farbe beim Umbauen': async (page) => {
    const store = async () => {
      await page.click('.kit-store');
      await page.waitForFunction(() => !document.querySelector('#kit').open);
    };
    await press(page, 'Kick selbst bauen');
    await store();
    await page.click('#sound-list .card-dot');
    await page.click('#sound-colors [data-color="#c77dff"]');
    const [{ edited }] = await page.evaluate(() => JSON.parse(localStorage.getItem('webaudiotool.sounds.v1')));
    await page.click('#sound-list .sound-card [aria-label$="umbauen"]');
    await store();
    const [entry] = await page.evaluate(() => JSON.parse(localStorage.getItem('webaudiotool.sounds.v1')));
    assert.ok(entry.edited > edited, 'nicht gespeichert');
    assert.equal(entry.color, '#c77dff');
  },

  'Effekte über den Baustein und auf einzelne Schläge und Töne legen': async (page) => {
    const saved = async () => {
      await wait(500); // gespeichert wird kurz danach
      return page.evaluate(() => {
        const { current } = JSON.parse(localStorage.getItem('webaudiotool.songs.v1'));
        return Object.values(JSON.parse(localStorage.getItem(`webaudiotool.song.${current}`)).bausteine).at(-1);
      });
    };
    await press(page, 'Neuer Baustein', '#library');
    for (const name of ['Kick', 'Acid']) {
      await addSound(page, name);
      await scrolled(page);
    }
    await page.click('.ed-drums .ed-row:nth-child(2) .cell:nth-child(2)');
    await page.click('.ed-drums .ed-row:nth-child(2) .cell:nth-child(6)');
    await page.click('.ed-notes .ed-row:nth-child(5) .cell:nth-child(4)');
    const plain = await saved();
    assert.ok(!('fx' in plain) && !('hitFx' in plain) && !('fx' in plain.notes[0]), 'ohne Effekte darf nichts davon im Song stehen');

    // Ganzer Baustein, noch mit den Reglern von früher: Hall in die Mitte ziehen.
    await withOldFx(page, { room: 0.2 });
    await page.click('.ed-fx');
    await scrolled(page);
    await hears(page, 'Hall einstellen', () => page.click('[data-fx="room"] input'));
    assert.equal((await saved()).fx.room, 0.5);

    // Ein Sound: der Balken steht genau unter seinem Kästchen und gilt nur für diesen Schlag.
    const bar = async (scope, fx, step, part) => {
      if (scope) { await fxScope(page, scope); await scrolled(page); }
      const box = await (await page.$(`[data-fx="${fx}"] .fx-cell:nth-child(${step + 2})`)).boundingBox();
      await page.mouse.click(box.x + box.width / 2, box.y + box.height * (1 - part));
      return box;
    };
    const kick = plain.instruments[0];
    const box = await bar(kick, 'echo', 4, 0.8);
    const cell = await (await page.$('.ed-drums .ed-row:nth-child(2) .cell:nth-child(6)')).boundingBox();
    assert.ok(Math.abs(cell.x - box.x) < 1.5 && Math.abs(cell.width - box.width) < 1.5, 'die Balken stehen nicht unter den Kästchen');
    await bar(null, 'drive', 1, 0.8); // hier ist kein Schlag
    await bar('acid', 'filter', 2, 0.2);
    let b = await saved();
    assert.deepEqual(Object.keys(b.hitFx[kick]), ['4'], 'der Effekt gilt nicht nur für einen Schlag');
    assert.ok(Math.abs(b.hitFx[kick][4].echo - 0.8) < 0.06);
    assert.ok(b.notes[0].fx.filter < -0.5, 'nach unten muss dumpf sein');
    assert.equal((await page.$$('.ed-drums .cell.fx')).length, 1, 'der Schlag ist im Raster nicht markiert');
    assert.equal((await page.$$('.ed-notes .cell.fx')).length, b.notes[0].len, 'der Ton ist im Raster nicht markiert');
    await quiet(page, 'nach dem Einstellen');
    await hears(page, 'Baustein mit Effekten', () => page.click('.fx-play'));
    await page.click('.fx-play');

    // Esc, Kopie, Neuladen und Ausschalten.
    await page.keyboard.press('Escape');
    assert.ok(await page.$eval('.ed-dock', (el) => el.hidden), 'Esc schließt die Effekte nicht');
    await page.click('.ed-dup');
    const copy = await saved();
    assert.deepEqual([copy.fx, copy.hitFx, copy.notes], [b.fx, b.hitFx, b.notes], 'die Kopie hat andere Effekte');
    await page.reload();
    await page.waitForSelector('#library .card[data-id]');
    await (await page.$$('#library .card[data-id] canvas')).at(-1).click();
    await scrolled(page);
    await page.click('.ed-fx');
    await scrolled(page);
    assert.equal(await page.$eval('[data-fx="room"] input', (el) => el.value), '50');
    await page.click('.fx-reset');
    b = await saved();
    assert.ok(!b.fx && b.hitFx[kick], '„Effekte aus“ gilt nur für den ganzen Baustein');
  },

  'Effekt-Kurve zeichnen, ändern und löschen': async (page) => {
    const saved = async () => {
      await wait(500); // gespeichert wird kurz danach
      return page.evaluate(() => {
        const { current } = JSON.parse(localStorage.getItem('webaudiotool.songs.v1'));
        return Object.values(JSON.parse(localStorage.getItem(`webaudiotool.song.${current}`)).bausteine).at(-1);
      });
    };
    await press(page, 'Neuer Baustein', '#library');
    for (const name of ['Kick', 'Acid']) {
      await addSound(page, name);
      await scrolled(page);
    }
    await page.click('.ed-drums .ed-row:nth-child(2) .cell:nth-child(2)');
    await page.click('.ed-notes .ed-row:nth-child(5) .cell:nth-child(10)');
    await withOldFx(page, { room: 0.01, filter: 0.01 }); // so gut wie aus: die Regler von früher, noch ohne Kurve
    await page.click('.ed-fx');
    await scrolled(page);
    await page.click('[data-fx="room"] .fx-curve-btn');
    await scrolled(page);
    assert.ok(!('fxCurves' in await saved()), 'nur Öffnen darf noch nichts ändern');

    // Die Spalten der Kurve stehen genau unter dem Raster.
    for (const n of [2, 17]) {
      const a = await (await page.$(`.ed-drums .ed-row:nth-child(2) .cell:nth-child(${n})`)).boundingBox();
      const b = await (await page.$(`.fx-curve-cell:nth-child(${n})`)).boundingBox();
      assert.ok(Math.abs(a.x - b.x) < 1.5 && Math.abs(a.width - b.width) < 1.5, 'die Kurve steht nicht unter den Kästchen');
    }
    // Stelle in der Zeichenfläche: Step (linker Rand) und Höhe von 0 (unten) bis 1 (oben).
    const spot = async ([step, part]) => {
      const box = await (await page.$(`.fx-curve-cell:nth-child(${Math.min(step, 15) + 2})`)).boundingBox();
      return [box.x + (step === 16 ? box.width - 1 : 1), box.y + box.height - 7 - part * (box.height - 14)];
    };
    const drag = async (from, ...to) => {
      await page.mouse.move(...await spot(from));
      await page.mouse.down();
      for (const p of to) await page.mouse.move(...await spot(p), { steps: 8 });
      await page.mouse.up();
    };
    const room = async () => (await saved()).fxCurves.room;
    const same = (points, want, what) => assert.ok(points.length === want.length
      && points.every(([s, v], i) => s === want[i][0] && Math.abs(v - want[i][1]) < 0.04), `${what}: ${JSON.stringify(points)}`);

    // Ein Klick setzt einen Punkt, der sich ziehen und mit Doppelklick löschen lässt.
    await hears(page, 'Punkt setzen', async () => page.mouse.click(...await spot([8, 0.6])));
    same(await room(), [[0, 0], [8, 0.6], [16, 0]], 'Punkt setzen');
    await drag([8, 0.6], [12, 0.8]);
    same(await room(), [[0, 0], [12, 0.8], [16, 0]], 'Punkt ziehen');
    await drag([0, 0], [3, 0.5]);
    same(await room(), [[0, 0.5], [12, 0.8], [16, 0]], 'der Anfang bleibt am Rand');
    await page.mouse.click(...await spot([12, 0.8]), { count: 2 });
    same(await room(), [[0, 0.5], [16, 0]], 'Punkt löschen');

    // Malen: gerade Linien werden zu wenigen Punkten, und daneben bleibt alles, wie es war.
    await drag([4, 0.8], [8, 0.2], [12, 0.8]);
    const points = await room();
    assert.ok(points.length <= 9, `zu viele Punkte: ${JSON.stringify(points)}`);
    const want = [[2, 0.44], [4, 0.8], [6, 0.5], [8, 0.2], [12, 0.8], [14, 0.06]];
    const got = await page.evaluate(async (list, steps) => {
      const { curveAt } = await import('./js/live-fx.js');
      return steps.map((s) => curveAt(list, s));
    }, points, want.map(([s]) => s));
    want.forEach(([s, v], i) => assert.ok(Math.abs(got[i] - v) < 0.08, `gemalt, Step ${s}: ${got[i]} statt ${v}`));

    // Der Filter geht in beide Richtungen, „Rauf“ öffnet ihn. Es ist immer nur eine Kurve groß zu sehen.
    await page.click('[data-fx="filter"] .fx-curve-btn');
    assert.equal((await page.$$('.fx-curve')).length, 1);
    await press(page, 'Rauf', '.fx-curve-side');
    let b = await saved();
    assert.deepEqual(b.fxCurves.filter, [[0, -0.9], [16, 0]]);
    assert.ok(await page.$eval('[data-fx="filter"] input', (el) => !el.offsetParent), 'der feste Regler ist noch zu sehen');
    assert.ok(await page.$('[data-fx="filter"] .fx-mini svg'), 'die kleine Kurve fehlt');
    await quiet(page, 'vor dem Abspielen');
    await hears(page, 'Baustein mit Kurven', () => page.click('.fx-play'));
    await page.waitForSelector('.fx-curve-cell.now');
    await page.click('.fx-play');

    // Kopie, Neuladen und eine andere Länge behalten den Verlauf.
    await page.$eval('.ed-dup', (el) => el.scrollIntoView()); // sonst liegt das Feld mit den Effekten darüber
    await page.click('.ed-dup');
    assert.deepEqual((await saved()).fxCurves, b.fxCurves, 'die Kopie hat andere Kurven');
    await page.reload();
    await page.waitForSelector('#library .card[data-id]');
    await (await page.$$('#library .card[data-id] canvas')).at(-1).click();
    await scrolled(page);
    await page.select('.ed-len select', '32');
    b = await saved();
    assert.equal(b.steps, 32);
    assert.deepEqual(b.fxCurves.filter, [[0, -0.9], [32, 0]], 'die Kurve geht nicht über den längeren Baustein');

    await page.click('.ed-fx');
    await scrolled(page);
    await page.click('[data-fx="filter"] .fx-mini');
    await press(page, 'Kurve löschen', '.fx-curve-side');
    b = await saved();
    assert.ok(!b.fxCurves.filter && b.fxCurves.room, 'gelöscht wird nur die offene Kurve');
    await page.click('.fx-reset');
    assert.ok(!('fxCurves' in await saved()), '„Effekte aus“ lässt Kurven übrig');
  },

  'Baustein so lang wie das Audio darin': async (page) => {
    await press(page, 'Neuer Baustein', '#library');
    const first = () => page.$eval('.ed-len select', (el) => el.options[0].text);
    assert.equal(await first(), '1 Beat = 4 Steps', 'ohne Audio gibt es nichts anzupassen');
    await dropFile(page, 'Ansage', sineWav(44100, 5.3));
    await addSound(page, 'Kick');
    await page.waitForFunction(() => document.querySelectorAll('.ed-drums .ed-label-wrap .ed-label').length === 2);
    await scrolled(page);
    const hit = async (name) => (await page.evaluateHandle((n) => [...document.querySelectorAll('.ed-drums .ed-row')]
      .find((r) => r.querySelector('.ed-label')?.textContent.includes(n)).querySelector('.cell'), name)).click();
    await hit('Ansage');
    await hit('Kick');
    await page.click('.ed-fx');
    await scrolled(page);
    await page.click('[data-fx="volume"] .fx-curve-btn');
    await press(page, 'Rauf', '.fx-curve-side');

    // 5,3 Sekunden, auf ganze Beats aufgerundet. Der Text kommt einmal, der Kick füllt die neue Länge, die Kurve geht bis ans Ende.
    const { tempo, samples } = await saved(page), old = await savedBaustein(page);
    const steps = Math.ceil((5.3 * tempo) / 60) * 4, label = `So lang wie das Audio: ${steps / 4} Beats`;
    assert.equal(await first(), label);
    await page.select('.ed-len select', String(steps));
    const b = await savedBaustein(page);
    const id = samples.find((s) => s.name === 'Ansage').id;
    const hits = (row) => row.flatMap((v, s) => (v ? [s] : []));
    assert.equal(b.steps, steps);
    assert.deepEqual(hits(b.pattern[id]), [0], 'der Text fängt mehrmals an');
    const kick = Object.keys(b.pattern).find((k) => k !== id && b.pattern[k].some((v) => v));
    assert.deepEqual(hits(b.pattern[kick]), Array.from({ length: Math.ceil(steps / old.steps) }, (_, i) => i * old.steps));
    assert.equal(b.fxCurves.volume.at(-1)[0], steps, 'die Kurve geht nicht über das ganze Audio');
    const [grid, curve] = await page.evaluate(() => ['.ed-drums .ed-row:nth-last-child(2) .cell', '.fx-curve-cell'].map((sel) => [...document.querySelectorAll(sel)].at(-1).getBoundingClientRect().right));
    assert.ok(Math.abs(grid - curve) < 2, `die Kurve endet nicht unter dem Raster: ${curve} statt ${grid}`);
    const chosen = () => page.$eval('.ed-len select', (el) => el.selectedOptions[0].text);
    assert.equal(await chosen(), label);

    // Nach dem Neuladen bleibt die Länge. Bei neuem Tempo bietet die Auswahl die neue an, ändert aber nichts von selbst.
    await page.reload();
    await page.waitForSelector('#library .card[data-id]');
    await (await page.$$('#library .card[data-id] canvas')).at(-1).click();
    await scrolled(page);
    await page.waitForFunction((t) => document.querySelector('.ed-len select').selectedOptions[0].text === t, {}, label);
    await page.$eval('#tempo', (el) => { el.value = 200; el.dispatchEvent(new Event('change')); });
    assert.equal(await first(), 'So lang wie das Audio: 18 Beats');
    assert.equal((await savedBaustein(page)).steps, steps);
    await hears(page, 'Baustein mit Audio', () => page.click('.ed-play'));
    await page.click('.ed-play');
  },

  'Effekt-Kurven klingen gleitend, auch in langen Tönen und in Bausteinen im Baustein': async (page) => {
    const { bad, tones, nested, after } = await page.evaluate(async () => {
      const { Sound } = await import('./js/sounds.js');
      const { loudest } = await import('./js/dsp.js');
      const { isSynth } = await import('./js/instruments.js');
      const { blockFx, combineFx, curveAt, fxPath, paceFx } = await import('./js/live-fx.js');
      const RATE = 44100;
      // Clap und Hi-Hat sind Rauschen. Für den Vergleich ist es jedes Mal dasselbe.
      let seed = 1;
      Math.random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
      const render = async (id, fx, dur = 0.3) => {
        seed = 1;
        const s = new Sound();
        s._setup(new OfflineAudioContext(2, RATE * 5, RATE));
        // Der allererste Klang kommt leiser, weil der Kompressor noch einregelt. Gemessen wird der zweite.
        for (const [t, x, len] of [[0, undefined, 0.3], [2, fx, dur]]) {
          if (isSynth(id)) s.playNote(id, 0, len, t, 1, undefined, x); else s.play(id, t, 1, undefined, x);
        }
        return (await s.ctx.startRendering()).getChannelData(0).slice(RATE * 2);
      };
      const curve = (key, points, rate = 8) => ({ curves: [{ key, points, at: 0, rate }] });
      const bad = [];
      for (const id of ['kick', 'clap', 'hat', 'acid', 'hardbass', 'hoover']) {
        const dry = loudest(await render(id), RATE);
        for (const [key, v] of [['drive', 0.5], ['filter', -0.5], ['filter', 0.5], ['echo', 0.7], ['room', 0.6], ['pump', 0.5], ['gate', 0.7], ['crush', 0.7], ['flanger', 0.6], ['choir', 0.6], ['robot', 0.6]]) {
          const near = (d, to, what) => {
            const ratio = loudest(d, RATE) / to;
            // Bewegte Filter rechnet Firefox etwas anders als feste. Bis etwa 1 dB hört man das nicht.
            if (Math.abs(ratio - 1) > 0.15) bad.push(`${id} ${key} ${v}: ${ratio.toFixed(2)}× so laut wie ${what}`);
          };
          const fixed = loudest(await render(id, { [key]: v }), RATE);
          near(await render(id, curve(key, [[0, v], [16, v * 1.001]])), fixed, 'der feste Regler');
          near(await render(id, curve(key, [[0, 0], [15.9, 0], [16, v]], 0.5)), dry, 'ohne Effekt');
          // Unterwegs wird es nirgends plötzlich laut.
          const sweep = await render(id, curve(key, [[0, 0], [1, Math.sign(v)], [2, 0]]));
          const top = sweep.reduce((m, x) => Math.max(m, Math.abs(x)), 0);
          if (!(top < 1.2)) bad.push(`${id} ${key} unterwegs: Ausschlag ${top}`);
        }
      }
      // Ein langer Ton, bei dem der Filter aufgeht, wird während des Klangs heller.
      const bright = (d, t) => {
        const part = d.slice(t * RATE, (t + 0.2) * RATE);
        let hi = 0, all = 0;
        for (let i = 1; i < part.length; i++) { hi += (part[i] - part[i - 1]) ** 2; all += part[i] ** 2; }
        return hi / all;
      };
      const d = await render('hoover', curve('filter', [[0, -0.9], [16, 0]]), 3);
      const tones = [0.1, 0.9, 2.2].map((t) => bright(d, t));
      // Doppelt so schnell in einem anderen Baustein: die innere Kurve läuft mit, und beide zusammen verstärken sich.
      const inner = blockFx({ fxCurves: { room: [[0, 0], [16, 1]] } }, 4);
      const outer = blockFx({ fx: { echo: 0.3 }, fxCurves: { room: [[0, 0.5], [16, 0.5]] } }, 0);
      const path = fxPath(paceFx(combineFx(outer, paceFx(inner, 2)), 8), 5);
      const full = path.find((p) => p.room > 0.9999).at; // 12 Steps mit 16 Steps pro Sekunde
      return { bad, tones, nested: [path[0].room, path[0].echo, full], after: curveAt([[0, 0.2], [16, 0.7]], 99) };
    });
    assert.deepEqual(bad, []);
    assert.ok(tones[1] > tones[0] * 1.5 && tones[2] > tones[1] * 1.2, `der Filter geht nicht auf: ${tones}`);
    assert.deepEqual(nested, [0.625, 0.3, 0.75]);
    assert.equal(after, 0.7, 'hinter dem Ende muss der letzte Wert bleiben');
  },

  'Volume als Kurve zeichnen und hören': async (page) => {
    const saved = async () => {
      await wait(500); // gespeichert wird kurz danach
      return page.evaluate(() => {
        const { current } = JSON.parse(localStorage.getItem('webaudiotool.songs.v1'));
        return Object.values(JSON.parse(localStorage.getItem(`webaudiotool.song.${current}`)).bausteine).at(-1);
      });
    };
    await press(page, 'Neuer Baustein', '#library');
    await addSound(page, 'Kick');
    await scrolled(page);
    await page.click('.ed-drums .ed-row:nth-child(2) .cell:nth-child(2)');
    await page.click('.ed-fx');
    await scrolled(page);
    assert.equal(await text(page, '.fx-panel [data-fx="volume"] output'), '100 %');
    await page.click('[data-fx="volume"] .fx-curve-btn');
    await scrolled(page);
    await quiet(page, 'vor dem Einblenden');
    await press(page, 'Rauf', '.fx-curve-side');
    let b = await saved();
    assert.deepEqual(b.fxCurves, { volume: [[0, 0], [16, 1]] });
    assert.ok(!('fx' in b), 'Volume darf kein fester Effekt werden');
    // Der Baustein fängt still an, ein Klick auf den Namen des Sounds ist trotzdem zu hören.
    await hears(page, 'Sound anspielen', () => page.click('.ed-drums .ed-row:nth-child(2) .ed-label'));
    // Bei einzelnen Schlägen gibt es kein Volume, und Löschen bringt 100 % zurück.
    await fxScope(page);
    assert.equal(await page.$('.fx-panel [data-fx="volume"]'), null);
    await page.click('.fx-scopes .btn:nth-child(1)');
    await press(page, 'Kurve löschen', '.fx-curve-side');
    b = await saved();
    assert.ok(!('fxCurves' in b));
    assert.equal(await text(page, '.fx-panel [data-fx="volume"] output'), '100 %');

    // Klang: ein langer Ton blendet aus und bleibt danach still. Die Vorschau zeigt es, auch in einem Baustein im Baustein.
    const { levels, wet, card, nested } = await page.evaluate(async () => {
      const { Sound } = await import('./js/sounds.js');
      const { normalize, resolveAll } = await import('./js/data.js');
      const RATE = 44100;
      const render = async (fx) => {
        const s = new Sound();
        s._setup(new OfflineAudioContext(2, RATE * 4, RATE));
        s.playNote('hoover', 0, 3.5, 0, 1, undefined, fx);
        const d = (await s.ctx.startRendering()).getChannelData(0);
        return [0.3, 1, 1.7, 2.5].map((t) => Math.sqrt(d.slice(t * RATE, (t + 0.2) * RATE).reduce((m, x) => m + x * x, 0) / (0.2 * RATE)));
      };
      const fade = { key: 'volume', points: [[0, 1], [16, 0]], at: 0, rate: 8 };
      const plain = await render(undefined), faded = await render({ curves: [fade] });
      const wet = (await render({ room: 0.5, echo: 0.5, curves: [{ ...fade, points: [[0, 0], [16, 0]] }] })).reduce((m, x) => Math.max(m, x), 0);
      const inner = normalize({ name: 'a', color: '#fff', steps: 16, instruments: ['hoover'], notes: [{ s: 0, p: 0, len: 16, sound: 'hoover' }], fxCurves: { volume: [[0, 1], [16, 0]] } });
      const outer = normalize({ name: 'b', color: '#fff', steps: 16, instruments: [], children: [{ baustein: 'a', start: 0, lane: 0 }], fxCurves: { volume: [[0, 0.5], [16, 0.5]] } });
      resolveAll({ bausteine: { a: inner, b: outer } });
      return { levels: faded.map((v, i) => v / plain[i]), wet, card: inner.curve.at(-1) / inner.curve[8], nested: outer.curve[8] / inner.curve[8] };
    });
    assert.ok(levels[0] > 0.6 && levels[1] > 0.25 && levels[1] < 0.75 && levels[2] < 0.25 && levels[3] < 0.005, `blendet nicht aus: ${levels}`);
    assert.ok(wet < 0.001, `Echo und Hall sind trotz Volume 0 zu hören: ${wet}`);
    assert.ok(card < 0.1, 'die Vorschau zeigt das Ausblenden nicht');
    assert.ok(Math.abs(nested - 0.5) < 0.01, `Kurven im Baustein im Baustein: ${nested}`);
  },

  'Aktive Effekte und ihr Verlauf sind im Baustein zu sehen': async (page) => {
    const rows = () => page.$$eval('.ed-fxview-row', (all) => all.filter((r) => r.offsetParent).map((r) => r.querySelector('.ed-fxview-label').innerText.replace(/\s+/g, ' ').trim()));
    await press(page, 'Neuer Baustein', '#library');
    await addSound(page, 'Kick');
    await scrolled(page);
    await page.click('.ed-drums .ed-row:nth-child(2) .cell:nth-child(2)');
    assert.deepEqual(await rows(), [], 'ohne Effekte darf nichts da stehen');
    await withOldFx(page, { echo: 0.2, filter: 0.2 });
    await page.click('.ed-fx');
    await scrolled(page);
    await page.click('[data-fx="echo"] input');
    for (const [key, shape] of [['filter', 'Rauf'], ['volume', 'Runter']]) {
      await page.click(`.fx-panel [data-fx="${key}"] .fx-curve-btn`);
      await press(page, shape, '.fx-curve-side');
    }
    assert.deepEqual(await rows(), [], 'bei offenem Feld stehen sie doppelt da');
    await page.click('.fx-close');
    const want = ['Filter Kurve', 'Echo 50 %', 'Volume Kurve'];
    assert.deepEqual(await rows(), want);

    // Auch nach dem Neuladen, und die Zeilen sind so breit wie das Raster.
    await wait(500);
    await page.reload();
    await page.waitForSelector('#library .card[data-id]');
    await (await page.$$('#library .card[data-id] canvas')).at(-1).click();
    await scrolled(page);
    assert.deepEqual(await rows(), want);
    const box = async (sel) => (await page.$(sel)).boundingBox();
    const lane = await box('.ed-fxview-lane'), first = await box('.ed-drums .ed-row:nth-child(2) .cell:nth-child(2)'), last = await box('.ed-drums .ed-row:nth-child(2) .cell:last-child');
    assert.ok(Math.abs(lane.x - first.x) < 2 && Math.abs(lane.x + lane.width - last.x - last.width) < 2, 'die Zeilen passen nicht zum Raster');
    await page.click('.ed-play');
    await page.waitForFunction(() => !document.querySelector('.ed-fxview-head').hidden);
    await page.click('.ed-play');

    // Ein Klick öffnet genau diese Kurve. „Effekte aus“ räumt alles weg.
    await page.click('.ed-fxview-row[data-fx="volume"]');
    await scrolled(page);
    assert.ok(await page.$('.fx-curve[data-curve="volume"]'), 'der Klick öffnet die Kurve nicht');
    await page.click('.fx-reset');
    await page.click('.fx-close');
    assert.deepEqual(await rows(), []);
  },

  // ---------- Effekt-Kette über einem Baustein ----------

  'Effekt-Kette im Baustein: probehören, dazunehmen, umsortieren, zurück': async (page) => {
    await press(page, 'Neuer Baustein', '#library');
    for (const name of ['Kick', 'Acid']) {
      await addSound(page, name);
      await scrolled(page);
    }
    await page.click('.ed-drums .ed-row:nth-child(2) .cell:nth-child(2)');
    await page.click('.ed-notes .ed-row:nth-child(5) .cell:nth-child(6)');
    await quiet(page, 'nach dem Setzen');
    await page.click('.ed-fx');
    await scrolled(page);
    const names = () => page.$$eval('.fx-panel .lab-card strong', (all) => all.map((x) => x.textContent));
    const chain = async () => (await savedBaustein(page)).chain?.map((l) => l.id);
    const wanted = await page.evaluate(async () => (await import('./js/lab-fx.js')).LAB_FX.map((e) => e.id));
    assert.deepEqual(await page.$$eval('.fx-panel .lab-fx', (all) => all.map((x) => x.dataset.id)), wanted, 'im Baustein fehlen Effekte aus dem Labor');
    await page.waitForFunction(() => { const c = document.querySelector('.fx-panel .lab-fx[data-id=vinyl] canvas'); return c.getContext('2d').getImageData(0, 0, c.width, c.height).data.some((v) => v); }); // das letzte Bild im Regal

    // Probehören läuft durch, ohne dass etwas im Song landet. Ein zweiter Klick beendet es.
    await hears(page, 'Echo zur Probe', () => page.click('.fx-panel .lab-fx[data-id=echo] .lab-try'));
    assert.match(await text(page, '.lab-trial'), /Probe: Echo/);
    assert.equal(await chain(), undefined, 'Probehören darf nichts speichern');
    await page.click('.fx-panel .lab-fx[data-id=vowel] .lab-try'); // gleich der nächste
    await page.waitForFunction(() => /Probe: Vokal/.test(document.querySelector('.lab-trial')?.textContent));
    await page.click('.fx-panel .lab-fx[data-id=vowel] .lab-try');
    assert.equal(await page.$('.lab-trial'), null);
    await quiet(page, 'nach der Probe');
    assert.equal(await text(page, '.ed-play'), '► Anhören');

    await page.click('.fx-panel .lab-fx[data-id=echo] .lab-try');
    await press(page, 'Dazunehmen', '.lab-trial');
    assert.deepEqual(await names(), ['1. Echo']);
    await page.click('.fx-play');
    await quiet(page, 'nach dem Anhalten');

    // Beim Probehören an eine andere Stelle springen: Die Probe läuft weiter, und nichts bleibt vom ersten Anlauf übrig.
    await page.click('.fx-panel .lab-fx[data-id=room] .lab-try');
    await page.waitForSelector('.ed-drums .cell.now');
    await page.$eval('.ed-drums .ed-num[data-s="8"]', (el) => { el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); el.click(); });
    assert.equal(await text(page, '.ed-play'), '■ Stopp');
    assert.match(await text(page, '.lab-trial'), /Probe: Hall/);
    await page.click('.fx-play');
    await quiet(page, 'nach dem Sprung angehalten');
    assert.equal(await page.$('.lab-trial'), null);
    await page.$eval('.ed-drums .ed-num[data-s="0"]', (el) => { el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); el.click(); });

    await hears(page, 'Verzerrung dazu', () => page.click('.fx-panel .lab-fx[data-id=drive] .lab-add'));
    assert.deepEqual(await chain(), ['echo', 'drive']);
    await page.click('.fx-panel .lab-card:nth-child(2) [title="Nach links"]');
    assert.deepEqual(await chain(), ['drive', 'echo']);
    await page.click('.fx-panel .lab-card:nth-child(1) [title="Entfernen"]');
    assert.deepEqual(await chain(), ['echo']);
    await ctrl(page, 'z');
    await page.waitForFunction(() => document.querySelectorAll('.fx-panel .lab-card').length === 2);
    assert.deepEqual(await chain(), ['drive', 'echo'], 'Strg+Z holt den Effekt nicht zurück');

    // Genau dann probehören, wenn das kurze Vorspielen einer Änderung zu Ende geht: Auch dann läuft die Probe weiter.
    await page.evaluate(async () => {
      const { Player } = await import('./js/player.js');
      const tick = Player.prototype._tick;
      Player.prototype._tick = function () {
        tick.call(this);
        if (!this.once || this.endTime === Infinity || !this.mode) return;
        Player.prototype._tick = tick;
        document.querySelector('.fx-panel .lab-fx[data-id=room] .lab-try').click();
      };
    });
    await page.click('.fx-panel .lab-card:nth-child(1) [title="Nach rechts"]');
    await page.waitForSelector('.lab-trial');
    await wait(2500);
    assert.ok(await page.$('.lab-trial'), 'die Probe endet mit dem Vorspielen');
    await page.click('.fx-play');
    await page.click('.fx-panel .lab-card:nth-child(2) [title="Nach links"]');
    await wait(300);
    if (await text(page, '.fx-play') === '■ Stopp') await page.click('.fx-play');

    // Gleich nach einer Änderung probehören: Das kurze Vorspielen der Änderung darf die Probe nicht nach einer Runde beenden.
    await page.evaluate(() => {
      document.querySelector('.fx-panel .lab-card:nth-child(1) .lab-curve').click();
      [...document.querySelectorAll('.fx-panel .lab-lane button')].find((x) => x.textContent === 'Wird mehr').click();
      document.querySelector('.fx-panel .lab-fx[data-id=choir] .lab-try, .fx-panel .lab-fx[data-id=room] .lab-try').click();
    });
    await wait(3500);
    assert.ok(await page.$('.lab-trial'), 'die Probe hört nach einer Runde auf');
    await page.click('.fx-play');
    await page.evaluate(() => [...document.querySelectorAll('.fx-panel .lab-lane button')].find((x) => x.textContent === 'Ganzer Baustein').click());

    // Zu: Oben steht, was darüber liegt. Nach dem Neuladen auch, und es klingt.
    await page.click('.fx-close');
    const rows = () => page.$$eval('.ed-fxview-row', (all) => all.map((r) => r.querySelector('.ed-fxview-label').textContent));
    assert.deepEqual(await rows(), ['1. Verzerrung60 %', '2. Echo50 %']);
    await page.reload();
    await page.waitForSelector('#library .card[data-id]');
    await (await page.$$('#library .card[data-id] canvas')).at(-1).click();
    await scrolled(page);
    assert.deepEqual(await rows(), ['1. Verzerrung60 %', '2. Echo50 %']);
    await hears(page, 'mit Kette', () => page.click('.ed-play'));
    await page.click('.ed-play');
    await quiet(page, 'Stopp hält auch den fertigen Klang an');

    // Alles weg.
    await page.click('.ed-fxview-row');
    await scrolled(page);
    await page.click('.fx-reset');
    assert.equal(await chain(), undefined);
    assert.deepEqual(await names(), []);
  },

  'Mischungen: im Baustein speichern, probehören, woanders nehmen, in Ordner legen, auf Bausteine ziehen': async (page) => {
    const mixes = () => page.evaluate(() => JSON.parse(localStorage.getItem('webaudiotool.chainMixes.v1')) || []);
    const chainOf = async (name) => Object.values((await saved(page)).bausteine).find((b) => b.name === name).chain?.map((l) => l.id).join() || '';
    const bausteine = await page.evaluate(async () => { const s = (await import('./js/data.js')).loadSong(); return [...document.querySelectorAll('#library .card[data-id]')].map((c) => ({ id: c.dataset.id, name: s.bausteine[c.dataset.id].name })); });
    const [one, two, three] = bausteine;
    const edit = async (b) => { await page.click(`#library .card[data-id="${b.id}"] .card-curve`); await page.waitForFunction((n) => document.querySelector('.ed-name').value === n, {}, b.name); await scrolled(page); };
    const open = async (b) => { await edit(b); await page.click('.ed-fx'); await page.waitForSelector('.fx-panel .mix-keep'); await scrolled(page); };
    const add = (id) => page.click(`.fx-panel .lab-fx[data-id=${id}] .lab-add`);
    const keep = async (name) => { await page.click('.fx-panel .mix-keep'); await page.keyboard.type(name); await page.keyboard.press('Enter'); };
    const chips = (root = '.fx-panel') => page.$$eval(`${root} .mix-take`, (all) => all.map((b) => b.textContent));
    const toast = () => text(page, '#own-toast');
    // Ziehen wie mit der Maus, von der Karte einer Mischung auf ein Ziel.
    const drag = (name, sel, at = [0.5, 0.5]) => page.evaluate((name, sel, at) => {
      const from = [...document.querySelectorAll('.mix-card')].find((c) => c.querySelector('.card-name').textContent === name), data = new DataTransfer();
      from.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: data }));
      const to = [...document.querySelectorAll(sel)].at(-1), r = to.getBoundingClientRect();
      const fire = (type) => to.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: data, clientX: r.left + r.width * at[0], clientY: r.top + r.height * at[1] }));
      const taken = !fire('dragover'), lit = document.querySelectorAll('.mix-over').length;
      fire('drop');
      from.dispatchEvent(new DragEvent('dragend', { bubbles: true, dataTransfer: data }));
      return [taken, lit, document.querySelectorAll('.mix-over').length].join();
    }, name, sel, at);

    // Ohne Effekte gibt es nichts zu speichern. Danach steht die Mischung mit Kurve und Ausschnitt da.
    await open(one);
    assert.ok(await page.$eval('.mix-keep', (b) => b.disabled), 'eine leere Mischung lässt sich speichern');
    await add('drive');
    await add('room');
    await keep('Kellerwand');
    assert.match(await text(page, '.mix-note'), /Eigene Sounds.*Unsortiert/);
    assert.deepEqual((await mixes()).map((m) => [m.name, m.chain.map((l) => l.id).join()]), [['Kellerwand', 'drive,room']]);
    assert.deepEqual(await chips(), ['Kellerwand']);
    assert.equal(await page.$eval('.mix-take', (b) => b.getAttribute('aria-pressed')), 'true', 'die Mischung, die gerade da liegt, ist nicht markiert');
    // Derselbe Name ersetzt sie, vorher steht das am Knopf.
    await add('echo');
    assert.equal(await page.$eval('.mix-take', (b) => b.getAttribute('aria-pressed')), 'false');
    await page.click('.fx-panel .mix-keep');
    await page.keyboard.type('Kellerwand');
    assert.equal(await text(page, '.mix-form [type=submit]'), 'Ersetzen');
    await page.keyboard.press('Enter');
    assert.deepEqual((await mixes()).map((m) => m.chain.map((l) => l.id).join()), ['drive,room,echo']);
    await page.click('.fx-panel .fx-play'); // anhalten, was vom Ändern noch läuft
    await page.click('.fx-close');

    // In einem anderen Baustein: probehören speichert nichts, „Wieder weg“ und „Behalten“.
    await open(two);
    await add('flanger');
    await page.waitForFunction(() => document.querySelector('.fx-panel .fx-play').textContent.includes('►') || document.querySelector('.fx-panel .fx-play').textContent.includes('▶'), { timeout: 8000 });
    await hears(page, 'Mischung zur Probe', () => page.click('.fx-panel .mix-chip .lab-try'));
    assert.match(await text(page, '.lab-trial'), /Nur zur Probe: Kellerwand/);
    assert.equal(await chainOf(two.name), 'flanger', 'Probehören darf nichts speichern');
    await page.click('.lab-untake');
    assert.equal(await page.$('.lab-trial'), null);
    assert.equal(await page.$('.fx-panel .lab-try.on'), null, 'der Knopf der Probe leuchtet noch');
    await page.click('.fx-panel .mix-chip .lab-try');
    await page.click('.lab-take');
    assert.equal(await chainOf(two.name), 'drive,room,echo');
    // Ändern im Baustein lässt die Mischung in Ruhe.
    await add('robot');
    assert.deepEqual((await mixes()).map((m) => m.chain.length), [3]);
    await page.click('.fx-panel .fx-play'); // die Probe lief weiter, bis man anhält
    await page.click('.fx-close');

    // Als Karte bei den eigenen Sounds: umbenennen, in einen Ordner ziehen, suchen.
    await press(page, 'Eigene Sounds', '#sound-tabs');
    const cards = () => page.$$eval('.mix-card .card-name', (all) => all.map((c) => c.textContent));
    assert.deepEqual(await cards(), ['Kellerwand']);
    assert.deepEqual(await page.$$eval('.mix-effects span', (all) => all.map((x) => x.textContent)), ['Verzerrung', 'Hall', 'Echo']);
    await page.click('.mix-card [title=Umbenennen]');
    await page.keyboard.down('Control'); await page.keyboard.press('a'); await page.keyboard.up('Control');
    await page.keyboard.type('Bunker');
    await page.keyboard.press('Enter');
    assert.deepEqual(await cards(), ['Bunker']);
    await press(page, 'Neuer Ordner', '#own-folders');
    await page.waitForSelector('.folder-name');
    await page.keyboard.down('Control'); await page.keyboard.press('a'); await page.keyboard.up('Control');
    await page.keyboard.type('Hardtekk');
    await page.keyboard.press('Enter');
    await press(page, 'Unsortiert', '#own-folders');
    assert.match(await drag('Bunker', '#own-folders .folder:not(.folder-add)'), /^true/);
    assert.match(await toast(), /„Bunker“ liegt jetzt in „Hardtekk“/);
    assert.deepEqual(await cards(), []);
    assert.deepEqual(await page.$$eval('#own-folders .folder:not(.folder-add)', (all) => all.map((b) => b.textContent.trim())), ['Unsortiert 0', 'Hardtekk 1']);
    await press(page, 'Hardtekk', '#own-folders');
    assert.deepEqual(await cards(), ['Bunker']);

    // Auf einen Baustein in der Bibliothek ziehen: Er hat die Effekte und ist einmal zu hören. „Rückgängig“ holt die alten.
    await hears(page, 'Mischung auf Baustein', async () => assert.equal(await drag('Bunker', `#library .card[data-id="${three.id}"]`), 'true,1,0'));
    assert.match(await toast(), new RegExp(`„Bunker“ liegt jetzt auf „${three.name}“`));
    assert.equal(await chainOf(three.name), 'drive,room,echo');
    await page.click('#own-toast button');
    assert.equal(await chainOf(three.name), '');
    // Auf den offenen Baustein, mit der Maus und mit dem Knopf an der Karte.
    await edit(one);
    await page.evaluate(() => { document.querySelector('.ed-fx').scrollIntoView({ block: 'center' }); });
    assert.equal(await drag('Bunker', '#editor .ed-drums'), 'true,2,0', 'Editor und Karte leuchten nicht zusammen');
    assert.equal(await chainOf(one.name), 'drive,room,echo');
    await edit(two);
    await page.click('.mix-card .sound-use');
    assert.equal(await chainOf(two.name), 'drive,room,echo');
    assert.match(await toast(), /ersetzt die Effekte von vorher/);
    // Woanders nimmt sie niemand an.
    const before = JSON.stringify(Object.values((await saved(page)).bausteine).map((b) => b.chain?.length || 0));
    assert.match(await drag('Bunker', '#sound-tabs'), /^false,0,0/);
    assert.equal(JSON.stringify(Object.values((await saved(page)).bausteine).map((b) => b.chain?.length || 0)), before);

    // Löschen ändert keinen Baustein und lässt sich zurückholen.
    await page.click('.mix-card .card-bin');
    assert.deepEqual(await mixes(), []);
    assert.equal(await chainOf(one.name), 'drive,room,echo');
    await page.click('#own-toast button');
    assert.deepEqual(await cards(), ['Bunker']);

    // Im Labor steht dieselbe Mischung, dort lassen sich auch neue speichern.
    await page.click('#lab-open');
    await page.waitForSelector('#lab[open] .mix-chip');
    assert.deepEqual(await chips('#lab'), ['Bunker']);
    await page.click('#lab .mix-take');
    assert.deepEqual(await page.$$eval('#lab .lab-card', (all) => all.length), 3);
    await page.click('#lab .lab-fx[data-id=flanger] .lab-add');
    await page.click('#lab .mix-keep');
    await page.keyboard.type('Düsenkeller');
    await page.keyboard.press('Enter');
    assert.deepEqual((await mixes()).map((m) => [m.name, m.chain.length, !!m.folder]), [['Bunker', 3, true], ['Düsenkeller', 4, true]]);
    assert.ok(await page.$('#lab[open]'), 'Enter im Namen schließt das Labor');
  },

  'Mischung auf einen Baustein in der Zeitleiste ziehen': async (page) => {
    await page.evaluate(async () => (await import('./js/chain-mixes.js')).saveMix('Bunker', [(await import('./js/lab-fx.js')).newLink('drive')]));
    await press(page, 'Eigene Sounds', '#sound-tabs');
    await page.evaluate(() => window.scrollTo(0, 0)); // sonst scrollt die Seite beim Ziehen am oberen Rand mit
    const done = await page.evaluate(() => {
      const canvas = document.querySelector('#timeline'), r = canvas.getBoundingClientRect(), data = new DataTransfer(), card = document.querySelector('.mix-card');
      card.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: data }));
      const fire = (type, x, y) => !canvas.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: data, clientX: r.left + x, clientY: r.top + y }));
      for (let y = 30; y < r.height; y += 10) for (let x = 100; x < r.width; x += 40) if (fire('dragover', x, y)) { fire('drop', x, y); return [document.querySelector('#own-toast').textContent, fire('dragover', x, y)]; }
      return null;
    });
    assert.ok(done, 'kein Baustein in der Zeitleiste nimmt die Mischung an');
    assert.match(done[0], /„Bunker“ liegt jetzt auf „/);
    assert.equal(done[1], false, 'nach dem Ablegen wird noch gezogen');
    const name = done[0].match(/auf „([^“]+)“/)[1];
    assert.deepEqual(Object.values((await saved(page)).bausteine).filter((b) => b.chain).map((b) => b.name), [name]);
  },

  'Effekte im Baustein: einzelne Sounds stehen hinter einem Knopf, benutzte bleiben zu sehen': async (page) => {
    const scopes = () => page.$$eval('.fx-scopes [data-scope]', (all) => all.map((b) => b.dataset.scope));
    await page.click('#library .card[data-id] .card-curve');
    await scrolled(page);
    await page.click('.ed-fx');
    await scrolled(page);
    assert.deepEqual(await scopes(), ['*']);
    await press(page, 'Einzelne Sounds …', '.fx-scopes');
    assert.ok((await scopes()).includes('kick'));
    await fxScope(page, 'kick');
    await scrolled(page);
    await press(page, 'Weniger', '.fx-scopes');
    assert.deepEqual(await scopes(), ['*', 'kick'], 'was gerade offen ist, bleibt stehen');
    await page.click('.fx-scopes [data-scope="*"]');
    assert.deepEqual(await scopes(), ['*'], 'ohne Effekte verschwindet er wieder');
    // Mit einem Effekt bleibt er zu sehen, auch nach dem Schließen.
    await fxScope(page, 'kick');
    await press(page, 'Weniger', '.fx-scopes');
    await scrolled(page);
    const box = await (await page.$('[data-fx="echo"] .fx-cell:nth-child(2)')).boundingBox();
    await page.mouse.click(box.x + box.width / 2, box.y + box.height * 0.2);
    await page.click('.fx-close');
    await page.click('.ed-fx');
    await scrolled(page);
    assert.deepEqual(await scopes(), ['*', 'kick']);
  },

  'Effekt-Kette im Baustein: Kurven für beide Regler und nur ein Stück': async (page) => {
    await press(page, 'Neuer Baustein', '#library');
    await addSound(page, 'Kick');
    await scrolled(page);
    for (const n of [2, 6, 10, 14]) await page.click(`.ed-drums .ed-row:nth-child(2) .cell:nth-child(${n})`);
    await page.click('.ed-fx');
    await scrolled(page);
    await page.click('.fx-panel .lab-fx[data-id=room] .lab-add');
    await page.click('.lab-card .lab-curve[data-key=b]');
    assert.equal((await savedBaustein(page)).chain[0].curveB, undefined, 'nur Öffnen darf noch nichts ändern');
    await press(page, 'Rauf', '.fx-panel .lab-lane');
    assert.deepEqual((await savedBaustein(page)).chain[0].curveB, [[0, 0], [64, 1]]);
    assert.ok(await page.$eval('.lab-card [data-key=b] input', (el) => !el.offsetParent), 'mit Kurve steht dort ihr Bild statt des Reglers');

    // Die Kurve steht genau unter dem Raster, und ein Punkt rastet auf Steps ein.
    const cell = await (await page.$('.ed-drums .ed-row:nth-child(2) .cell:nth-child(6)')).boundingBox();
    await page.$eval('.fx-panel .fx-curve', (el) => el.scrollIntoView({ block: 'nearest' }));
    await scrolled(page);
    const spot = await (await page.$('.fx-panel .fx-curve-cell:nth-of-type(5)')).boundingBox(), plot = await (await page.$('.fx-panel .fx-curve-plot')).boundingBox();
    assert.ok(Math.abs(plot.x - (await (await page.$('.ed-drums .ed-row:nth-child(2) .cell:nth-child(2)')).boundingBox()).x) < 2 && spot, 'die Kurve steht nicht unter dem Raster');
    await page.mouse.click(cell.x, plot.y + plot.height * 0.1);
    const points = (await savedBaustein(page)).chain[0].curveB;
    assert.equal(points.length, 3);
    assert.equal(points[1][0], 16, 'der Punkt sitzt nicht auf Beat 2');

    // Die Stärke hat ihre eigene Kurve, beide bleiben.
    await page.click('.lab-card .lab-curve[data-key=a]');
    await press(page, 'Wird mehr', '.fx-panel .lab-lane');
    const { curve, curveB } = (await savedBaustein(page)).chain[0];
    assert.deepEqual([curve, curveB.length], [[[0, 0], [64, 1]], 3]);
    await press(page, 'Ganzer Baustein', '.fx-panel .lab-lane');
    assert.equal((await savedBaustein(page)).chain[0].curve, undefined);

    // Rückwärts nur am Ende.
    await page.click('.fx-panel .lab-fx[data-id=reverse] .lab-add');
    assert.equal(await page.$('.lab-card:nth-child(2) .lab-curve'), null);
    await page.click('.lab-card:nth-child(2) .lab-where');
    await press(page, 'Letztes Viertel', '.fx-panel .lab-lane');
    assert.deepEqual((await savedBaustein(page)).chain[1].part, [48, 64]);
    await page.focus('.fx-panel .kit-grip.start');
    await page.keyboard.press('ArrowLeft');
    assert.deepEqual((await savedBaustein(page)).chain[1].part, [44, 64], 'ein Step ist hier vier Stellen breit');
    await page.click('.fx-close');
    assert.deepEqual(await page.$$eval('.ed-fxview-row .muted', (all) => all.map((x) => x.textContent)), ['Kurve', 'Stück']);
  },

  'Effekt-Kette klingt überall gleich: gekürzt, schneller, verschachtelt, im Export': async (page) => {
    // Ein EQ auf 0 dB ändert nichts. Mit ihm muss alles so klingen wie ohne Kette, nur eben fertig ausgerechnet.
    const res = await page.evaluate(async () => {
      const [D, { bounceSong }, { Sound }, { Prints }, { newLink }] = await Promise.all(['data', 'bounce', 'sounds', 'prints', 'lab-fx'].map((f) => import(`./js/${f}.js`)));
      const song = (chain, edit) => {
        const raw = {
          tempo: 150, songBars: 4, nextId: 9, tracks: [{ id: 'e1', name: '1' }], sections: [], free: {}, volumes: {}, muted: {}, sounds: [], samples: [],
          bausteine: {
            b1: { name: 'A', color: '#fff', steps: 16, volume: 0.8, instruments: ['kick', 'acid'], pattern: { kick: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0] }, notes: [{ s: 2, p: 0, len: 2, sound: 'acid' }, { s: 14, p: 5, len: 4, sound: 'acid' }], ...(chain && { chain }) },
            b2: { name: 'B', color: '#fff', steps: 32, instruments: [], children: [{ baustein: 'b1', start: 0, lane: 0 }, { baustein: 'b1', start: 4, lane: 0, speed: 2 }] },
          },
          clips: [{ track: 'e1', baustein: 'b1', start: 0 }, { track: 'e1', baustein: 'b1', start: 4 }],
        };
        edit(raw);
        return D.loadSong(D.importSong(JSON.stringify(raw), 'Test'));
      };
      const loud = async (chain, edit) => {
        const s = new Sound(), x = song(chain, edit);
        s.tempo = x.tempo;
        s.prints = new Prints(s);
        const { dry: [d], rate } = await bounceSong(x, s), out = [], per = Math.round(rate * 0.05);
        for (let i = 0; i < d.length; i += per) { let sum = 0; for (let k = i; k < Math.min(d.length, i + per); k++) sum += d[k] * d[k]; out.push(Math.sqrt(sum / per)); }
        return { out, prints: x.bausteine.b1.printed?.size || 0 };
      };
      const all = {
        einfach: () => {},
        schneller: (r) => { r.clips = [{ track: 'e1', baustein: 'b1', start: 0, speed: 2, volume: 0.5 }]; },
        'krummes Tempo': (r) => { r.clips = [{ track: 'e1', baustein: 'b1', start: 0, speed: 1 / 3 }]; },
        gekürzt: (r) => { r.clips = [{ track: 'e1', baustein: 'b1', start: 0, from: 4, to: 12 }, { track: 'e1', baustein: 'b1', start: 3, to: 8 }]; },
        verschachtelt: (r) => { r.clips = [{ track: 'e1', baustein: 'b2', start: 0 }]; },
        Volume: (r) => { r.bausteine.b1.fxCurves = { volume: [[0, 0], [16, 1]] }; },
        Ebene: (r) => { r.tracks[0].fx = { room: 0.3 }; },
      };
      const res = {};
      for (const [name, edit] of Object.entries(all)) {
        const x = await loud(null, edit), y = await loud([newLink('eq', 0.5, 0.5)], edit), top = Math.max(...x.out);
        res[name] = { worst: Math.max(...Array.from({ length: Math.max(x.out.length, y.out.length) }, (_, i) => Math.abs((x.out[i] || 0) - (y.out[i] || 0)))) / top, prints: y.prints };
      }
      return res;
    });
    for (const [name, { worst, prints }] of Object.entries(res)) {
      assert.ok(prints > 0, `${name}: die Kette wurde nicht gerechnet`);
      assert.ok(worst < 0.12, `${name}: weicht um ${Math.round(worst * 100)} % ab`);
    }
  },

  'Effekt-Kette rechnet richtig: Raster bleibt, Pumpen lässt den Kick stehen, Kurven bewegen sich': async (page) => {
    const res = await page.evaluate(async () => {
      const { LAB_FX, LabRun, cleanLab, newLink } = await import('./js/lab-fx.js');
      const rate = 44100, span = rate * 2, beat = Math.round(rate * 0.4), raw = new AudioBuffer({ numberOfChannels: 2, length: span + rate, sampleRate: rate }), spare = [];
      for (let c = 0; c < 2; c++) {
        const d = raw.getChannelData(c), kick = new Float32Array(span + rate);
        for (let i = 0; i < span; i++) { const t = (i % beat) / rate; kick[i] = 0.7 * Math.sin(2 * Math.PI * 60 * t) * Math.exp(-t * 14); d[i] = kick[i] + 0.2 * Math.sin((2 * Math.PI * 440 * i) / rate); }
        spare.push(kick);
      }
      const run = (block) => new LabRun(raw, 150, { span, most: 40, ...block });
      const out = async (chain, block) => { const r = run(block); return r.mixed((await r.stages(cleanLab({ chain }).chain)).at(-1)); };
      const rms = (d, from, to) => { let s = 0; for (let i = Math.round(from * rate); i < to * rate; i++) s += d[i] * d[i]; return Math.sqrt(s / ((to - from) * rate)); };
      const bad = [];
      for (const e of LAB_FX) for (const more of e.cuts ? [{}, { part: [48, 64] }] : [{}, { curveB: [[0, 0], [64, 1]] }]) {
        const d = await out([newLink(e.id, e.a[1], e.b[1], more)]);
        if (d.some((x) => x.length < span || x.some((v) => !Number.isFinite(v))) || !(rms(d[0], 0, 0.3) > 0.01)) bad.push(e.id);
        // Nur das letzte Viertel: Davor bleibt alles, wie es war.
        if (more.part) { let far = 0, all = 0; const same = await out([]); const by = rms(d[0], 0, 1.4) / rms(same[0], 0, 1.4); for (let i = 0; i < 1.4 * rate; i++) { far += (d[0][i] / by - same[0][i]) ** 2; all += same[0][i] ** 2; } if (Math.sqrt(far / all) > 0.01) bad.push(`${e.id} verschiebt das Raster`); }
      }
      const pump = [newLink('pump', 1, 0.8)], held = await out(pump, { spare }), gone = await out(pump);
      const eq = await out([newLink('eq', 0.9, 0.5, { curveB: [[0, 0], [64, 1]] })]), size = await out([newLink('room', 0.8, 0, { curveB: [[0, 0], [64, 1]] })]), small = await out([newLink('room', 0.8, 0)]);
      return { bad, kick: rms(held[0], 0, 0.05) / rms(gone[0], 0, 0.05), eq: rms(eq[0], 0.1, 0.4) !== rms(eq[0], 1.7, 2), tail: rms(size[0], 2.2, 2.6) / Math.max(1e-5, small[0].length > 2.6 * rate ? rms(small[0], 2.2, 2.6) : 0) };
    });
    assert.deepEqual(res.bad, []);
    assert.ok(res.kick > 2, `Pumpen drückt den Kick mit weg (${res.kick})`);
    assert.ok(res.tail > 3, `der Hall wird am Ende nicht größer (${res.tail})`);
    assert.ok(res.eq);
  },

  'Effekt-Kette im laufenden Song: mittendrin anfangen, stumm, ändern, löschen': async (page) => {
    const log = await page.evaluate(async () => {
      const [{ Player }, D] = await Promise.all(['player', 'data'].map((f) => import(`./js/${f}.js`)));
      const song = D.loadSong(D.importSong(JSON.stringify({
        tempo: 150, songBars: 8, nextId: 9, tracks: [{ id: 'e1', name: '1' }, { id: 'e2', name: '2' }], sections: [], free: {}, volumes: {}, muted: {}, sounds: [], samples: [],
        bausteine: { b1: { name: 'A', color: '#fff', steps: 16, instruments: ['kick'], pattern: { kick: Array(16).fill(1) }, chain: [{ id: 'echo', a: 0.5, b: 0.5 }] } },
        clips: [{ track: 'e1', baustein: 'b1', start: 0 }, { track: 'e1', baustein: 'b1', start: 4 }],
      }), 'Test'));
      const b = song.bausteine.b1, print = (key) => ({ key, seconds: 1.6, buffer: { duration: 3 } });
      const log = [], score = { play: () => log.push('Schlag'), playNote() {}, silence: (tag, at) => log.push(`aus@${Math.round(at * 10)}`), playPrint: (p, time, gain, fx, until, skip) => log.push(`${p.key}@${Math.round(time * 10)}+${Math.round(skip * 10)}*${gain}`) };
      const player = new Player(score, song);
      player.mode = 'song';
      let step = 6;
      const go = (n, name) => { log.push(name); for (let i = 0; i < n; i++, step++) player._schedule(step, step * player.secPerStep); };
      go(1, 'ohne Abdruck');
      b.printed = new Map([[1, print('x')]]);
      go(3, 'fertig');
      b.printed.set(1, print('y'));
      go(2, 'neu gerechnet');
      song.tracks[0].muted = true;
      go(1, 'stumm');
      delete song.tracks[0].muted;
      go(4, 'wieder laut');
      go(3, 'nächster Baustein');
      song.clips.pop();
      go(1, 'gelöscht');
      b.printed.set(1, { ...print('z'), seconds: 2 });
      step = 0;
      go(1, 'falsche Länge');
      // Den Baustein allein ab Beat 3 anhören: Der fertige Klang fängt mittendrin an und in der nächsten Runde von vorn.
      b.printed.set(1, print('m'));
      Object.assign(player, { mode: 'baustein', bausteinId: 'b1', firstStep: 8, running: new Map(), lastPlanned: undefined });
      step = 8;
      go(9, 'ab Beat 3');
      return log;
    });
    assert.deepEqual(log, ['ohne Abdruck', 'Schlag', 'fertig', 'x@7+7*1', 'neu gerechnet', 'y@10+10*1', 'aus@10', 'stumm', 'aus@12', 'wieder laut', 'y@13+13*1', 'y@16+0*1', 'nächster Baustein', 'gelöscht', 'aus@20', 'falsche Länge', 'Schlag', 'ab Beat 3', 'm@8+8*1', 'm@16+0*1']);
  },

  'Alte Effekt-Regler klingen weiter und lassen sich in die Kette übernehmen': async (page) => {
    await press(page, 'Neuer Baustein', '#library');
    await addSound(page, 'Kick');
    await scrolled(page);
    await page.click('.ed-drums .ed-row:nth-child(2) .cell:nth-child(2)');
    await withOldFx(page, { drive: 0.4 }, { filter: [[0, -0.5], [16, 0.5]], volume: [[0, 1], [16, 0.5]] });
    await page.click('.ed-fx');
    await scrolled(page);
    const rows = () => page.$$eval('.fx-row', (all) => all.map((el) => el.dataset.fx));
    assert.deepEqual(await rows(), ['drive', 'filter', 'volume'], 'nur was der Baustein schon hat, und Volume');
    assert.equal((await savedBaustein(page)).chain, undefined, 'von selbst darf sich nichts ändern');
    await press(page, 'In die Kette übernehmen', '.fx-panel');
    const { fx, fxCurves, chain } = await savedBaustein(page);
    assert.deepEqual([fx, fxCurves], [undefined, { volume: [[0, 1], [16, 0.5]] }]);
    assert.deepEqual(chain.map((l) => [l.id, l.a]), [['drive', 0.4], ['filter', 0.5]]);
    assert.deepEqual(chain[1].curveB, [[0, 0], [64, 1]]);
    assert.deepEqual(await rows(), ['volume']);
    await ctrl(page, 'z');
    assert.deepEqual((await savedBaustein(page)).fx, { drive: 0.4 }, 'Strg+Z bringt die Regler nicht zurück');
  },

  'Effekt-Kette steht im Feedback und in der Datei': async (page) => {
    await press(page, 'Neuer Baustein', '#library');
    await addSound(page, 'Kick');
    await scrolled(page);
    await page.click('.ed-drums .ed-row:nth-child(2) .cell:nth-child(2)');
    await page.click('.ed-fx');
    await scrolled(page);
    await page.click('.fx-panel .lab-fx[data-id=room] .lab-add');
    await page.click('.lab-card .lab-curve[data-key=b]');
    await press(page, 'Rauf', '.fx-panel .lab-lane');
    await page.click('.fx-close');
    await openFeedback(page, () => page.click('.ed-share'));
    const out = await feedbackText(page);
    assert.match(out, /Effekt-Kette über dem ganzen Baustein/);
    assert.match(out, /1\. Hall: Stärke 50 % · Verlauf von „Größe“: bei 1 = 0 %, bei 2 = 100 %/);
    assert.match(out, /"chain":\[\{"id":"room"/);
  },

  'Jeder Effekt verändert jede Sorte Sound und bleibt gut laut': async (page) => {
    const { bad, tails, merged } = await page.evaluate(async () => {
      const { Sound } = await import('./js/sounds.js');
      const { loudest } = await import('./js/dsp.js');
      const { isSynth } = await import('./js/instruments.js');
      const { combineFx } = await import('./js/live-fx.js');
      const render = async (id, fx) => {
        const s = new Sound();
        s._setup(new OfflineAudioContext(2, 44100 * 5, 44100));
        // Erst einmal ohne Effekt: der allererste Klang kommt leiser, weil der Kompressor noch einregelt.
        for (const [t, x] of [[0, undefined], [2, fx]]) {
          if (isSynth(id)) s.playNote(id, 0, 0.3, t, 1, undefined, x); else s.play(id, t, 1, undefined, x);
        }
        return (await s.ctx.startRendering()).getChannelData(0).slice(44100 * 2);
      };
      const bad = [], tails = {};
      for (const id of ['kick', 'gabber', 'clap', 'snare', 'hat', 'acid', 'hardbass', 'stab', 'hoover']) {
        const plain = await render(id), dry = loudest(plain, 44100);
        const late = (d) => loudest(d.slice(26460, 52920), 44100) / dry; // was nach 0,6 Sekunden noch klingt
        for (const fx of [{ drive: 0.5 }, { drive: 1 }, { filter: -0.5 }, { filter: 0.5 }, { echo: 1 }, { room: 0.5 }, { room: 1 }, { gate: 1 }, { crush: 0.5 }, { crush: 1 }, { flanger: 1 }, { choir: 1 }, { robot: 1 }]) {
          const d = await render(id, fx), name = `${id} ${JSON.stringify(fx)}`;
          const ratio = loudest(d, 44100) / dry;
          if (!(ratio > ('filter' in fx ? 0.02 : 0.35) && ratio < 1.8)) bad.push(`${name}: ${ratio.toFixed(2)}× so laut`);
          tails[name] = [late(d), late(plain)];
        }
      }
      return { bad, tails, merged: [combineFx({ room: 0.5 }, { room: 0.5, filter: -0.4 }), combineFx(undefined, undefined) ?? null] };
    });
    assert.deepEqual(bad, [], 'zu leise oder zu laut');
    for (const [name, [tail, before]] of Object.entries(tails)) {
      if (/echo|room/.test(name)) assert.ok(tail > 0.01 && tail > before * 4, `${name}: klingt nicht nach (${tail.toFixed(4)})`);
      else assert.ok(tail < 0.06, `${name}: klingt zu lange (${tail.toFixed(4)})`);
    }
    assert.deepEqual(merged, [{ filter: -0.4, room: 0.75 }, null]);
  },

  'Pumpen und Zerhacken laufen im Takt': async (page) => {
    const r = await page.evaluate(async () => {
      const { Sound } = await import('./js/sounds.js');
      const { Player } = await import('./js/player.js');
      const RATE = 44100, STEP = 0.1; // 150 BPM
      // Lautstärke der vier Steps ab dem zweiten Beat, jeder in zwei Hälften, im Vergleich zu ohne Effekt.
      const render = async (id, fx, from) => {
        const s = new Sound();
        s._setup(new OfflineAudioContext(2, RATE * 3, RATE));
        s.ensure();
        // Über den Player, damit der Takt so bestimmt wird wie beim Abspielen. Der Klang fängt auf Step `from` an.
        const hit = { id, s: from, v: 1, fx }, note = { sound: id, p: 0, s: from, len: 16, vol: 1, fx };
        const at = (x) => Object.assign([], { [from]: [x] });
        const player = new Player(s, { tempo: 150, free: {}, clips: [], bausteine: { a: { steps: 32, hits: [], resolvedNotes: [], hitsAt: id === 'kick' ? at(hit) : [], notesAt: id === 'kick' ? [] : at(note) } } });
        player.mode = 'baustein';
        player.bausteinId = 'a';
        for (let step = 0; step < 12; step++) player._schedule(step, 0.5 + step * STEP);
        if (s.beat) throw new Error('der Takt bleibt nach dem Abspielen stehen');
        const d = (await s.ctx.startRendering()).getChannelData(0);
        return Array.from({ length: 8 }, (_, i) => {
          const a = Math.round((0.5 + (4 + i / 2) * STEP) * RATE), part = d.slice(a, a + RATE * STEP / 2);
          return Math.sqrt(part.reduce((sum, v) => sum + v * v, 0) / part.length);
        });
      };
      const compare = async (id, fx, from) => {
        const dry = await render(id, undefined, from), wet = await render(id, fx, from);
        return wet.map((v, i) => v / Math.max(dry[i], 1e-4));
      };
      return { pump: await compare('sub', { pump: 1 }, 0), late: await compare('sub', { pump: 1 }, 3), gate: await compare('sub', { gate: 1 }, 1), kick: await compare('kick', { pump: 1 }, 4) };
    });
    for (const [name, p] of [['Pumpen', r.pump], ['Pumpen bei einem Ton, der zwischen den Beats anfängt', r.late]]) {
      assert.ok(p[0] < 0.15 && p[7] > 0.85 && p[3] < p[5], `${name}: ${p.map((v) => v.toFixed(2))}`);
    }
    r.gate.forEach((v, i) => assert.ok(i % 2 ? v < 0.45 : v > 0.7, `Zerhacken: ${r.gate.map((x) => x.toFixed(2))}`));
    assert.ok(Math.abs(r.kick[0] - 1) < 0.1, 'der Kick selbst darf nicht pumpen');
  },

  'Weitere Effekte auf einzelne Töne dazunehmen': async (page) => {
    await press(page, 'Neuer Baustein', '#library');
    for (const name of ['Kick', 'Acid']) {
      await addSound(page, name);
      await scrolled(page);
    }
    await page.click('.ed-drums .ed-row:nth-child(2) .cell:nth-child(2)');
    await page.click('.ed-notes .ed-row:nth-child(5) .cell:nth-child(4)');
    await page.click('.ed-fx');
    await scrolled(page);
    const keys = (sel) => page.$$eval(sel, (all) => all.map((el) => el.dataset.fx || el.dataset.more));
    const all = ['drive', 'filter', 'echo', 'room', 'pump', 'gate', 'crush', 'flanger', 'choir', 'robot'];
    assert.deepEqual(await keys('.fx-row'), ['volume'], 'über dem ganzen Baustein gibt es die Kette');

    await fxScope(page, 'acid');
    await scrolled(page);
    assert.deepEqual(await keys('.fx-lane'), all.slice(0, 4), 'anfangs stehen dort nur die vier wichtigsten');
    await page.click('[data-more="gate"]');
    await scrolled(page);
    const box = await (await page.$('[data-fx="gate"] .fx-cell:nth-child(4)')).boundingBox();
    await page.mouse.click(box.x + box.width / 2, box.y + 5);
    await wait(500);
    const note = await page.evaluate(() => {
      const { current } = JSON.parse(localStorage.getItem('webaudiotool.songs.v1'));
      return Object.values(JSON.parse(localStorage.getItem(`webaudiotool.song.${current}`)).bausteine).at(-1).notes[0];
    });
    assert.ok(note.fx.gate > 0.7 && Object.keys(note.fx).length === 1, `gespeichert: ${JSON.stringify(note)}`);

    // Nach dem Neuladen ist die benutzte Zeile gleich da. Der Kick kann nicht pumpen.
    await page.reload();
    await page.waitForSelector('#library .card[data-id]');
    await (await page.$$('#library .card[data-id] canvas')).at(-1).click();
    await scrolled(page);
    await page.click('.ed-fx');
    await scrolled(page);
    await fxScope(page, 'acid');
    assert.deepEqual(await keys('.fx-lane'), [...all.slice(0, 4), 'gate']);
    await fxScope(page, 'kick');
    assert.deepEqual(await keys('[data-more]'), ['gate', 'crush', 'flanger', 'choir', 'robot']);
  },

  'Analyze: findet BPM, Kick-Muster und Bass-Töne in einem Song und spielt sie ab': async (page) => {
    const stored = () => page.evaluate(() => JSON.stringify(Object.entries(localStorage).sort()));
    await wait(500);
    const before = await stored();
    // Ein Song mit bekanntem Inhalt: 8 Takte nur Hi-Hat, dann 24 Takte Kick und Bass. Das Kick-Muster ist zwei Takte lang, der Bass wechselt jeden Takt den Ton.
    const rate = 22050, bpm = 174, step = 60 / bpm / 4, kicks = [...'x...x...x...x...x...x...x...x.xx'], tones = [0, 3, -2, 7];
    const d = new Float32Array(Math.round(32 * 16 * step * rate) + rate);
    const add = (s, sec, sound) => { const at = Math.round(s * step * rate); for (let i = 0; i < sec * rate; i++) d[at + i] += sound(i / rate); };
    for (let s = 0; s < 32 * 16; s++) {
      if (s % 4 === 2) add(s, 0.04, (t) => 0.12 * (Math.random() * 2 - 1) * Math.exp(-t * 80));
      if (s < 128) continue;
      if (kicks[s % 32] === 'x') add(s, 0.16, (t) => 0.7 * Math.sin(2 * Math.PI * (50 * t + 8 * (1 - Math.exp(-t * 28)))) * Math.min(1, (0.16 - t) * 40) + 0.3 * (Math.random() * 2 - 1) * Math.exp(-t * 300));
      const hz = 55 * 2 ** (tones[Math.floor(s / 16) % 4] / 12);
      if (s % 4 === 2 && kicks[s % 32 + 1] !== 'x' && kicks[s % 32] !== 'x') add(s, step * 1.9, (t) => { let y = 0; for (let h = 1; h < 12; h++) y += Math.sin(2 * Math.PI * hz * h * t) / h; return 0.22 * y * Math.min(1, t * 200, (step * 1.9 - t) * 100); });
    }
    const dir = await mkdtemp(join(tmpdir(), 'wat-analyze-'));
    try {
      const song = join(dir, 'Testsong.wav'), broken = join(dir, 'kaputt.mp3');
      await writeFile(song, Buffer.from(encodeWav(d, rate)));
      await writeFile(broken, 'kein Ton');
      await page.keyboard.press('a');
      await page.waitForSelector('#analyze[open]');
      await (await page.$('#analyze input[type=file]')).uploadFile(broken);
      await page.waitForFunction(() => document.querySelector('.an-error')?.textContent.includes('nicht öffnen'));
      await (await page.$('#analyze input[type=file]')).uploadFile(song);
      await page.waitForSelector('.an-grid', { timeout: 30000 });
    } finally { await rm(dir, { recursive: true, force: true }); }

    const facts = await page.$$eval('.an-fact', (all) => all.map((f) => f.textContent));
    assert.equal(await page.$eval('.an-bpm input', (i) => i.value), '174');
    assert.match(facts[0], /Sicher/);
    assert.match(facts[1], /2 Takte/);
    assert.match(facts[2], /In Takt 9/);
    assert.match(await text(page, '.an-where'), /^Takt 9 bis 12 /);
    const row = (n) => page.$$eval(`.an-grid .an-cells:nth-of-type(${n}) > i`, (all) => all.map((c) => (c.classList.contains('hit') ? (c.classList.contains('doubt') ? '?' : 'x') : c.classList.contains('soft') ? 'h' : '.')).join(''));
    assert.equal(await row(2), kicks.join('').repeat(2), 'das Kick-Muster stimmt nicht');
    assert.match(await row(3), /^(\.\.h\.){7}/, 'die Hi-Hats stimmen nicht');
    const notes = await page.$$eval('.an-roll b', (all) => all.map((b) => [Number(b.title.match(/Takt (\d+)/)[1]), b.textContent, b.classList.contains('doubt')]));
    for (const [i, want] of ['0', '+3', '−2', '+7'].entries()) {
      const mine = notes.filter(([bar, , doubt]) => bar === 9 + i && !doubt).map(([, p]) => p);
      assert.ok(mine.length >= 3 && mine.every((p) => p === want), `Takt ${9 + i}: ${mine.join(' ')} statt ${want}`);
    }

    await hears(page, 'der Song', () => page.keyboard.press('Space'));
    await page.waitForSelector('.an-cells i.now');
    await press(page, 'Song', '.ref-bar');
    await hears(page, 'nur der erkannte Kick', () => press(page, 'Erkannter Kick', '#analyze'));
    await press(page, 'Erkannter Kick', '#analyze');
    await hears(page, 'nur der erkannte Bass', () => press(page, 'Erkannter Bass', '#analyze'));
    await page.keyboard.press('ArrowRight');
    await page.waitForFunction(() => document.querySelector('.an-where').textContent.startsWith('Takt 13 bis 16'));
    await page.keyboard.press('Space');
    await quiet(page, 'nach dem Stoppen');

    // Von Hand richtigstellen.
    await press(page, '÷2', '#analyze');
    await page.waitForFunction(() => document.querySelector('.an-bpm input')?.value === '87');
    assert.match(await text(page, '.an-fact:nth-child(3)'), /In Takt 5/);
    await press(page, '×2', '#analyze');
    await page.waitForFunction(() => document.querySelector('.an-bpm input')?.value === '174');
    await press(page, '1 Beat später', '#analyze');
    await page.waitForFunction(() => document.querySelectorAll('.an-fact')[3]?.textContent.includes('verschoben'));
    await press(page, '←', '.an-nav');
    await page.waitForFunction(() => document.querySelector('.an-where').textContent.startsWith('Takt 9 '));
    assert.equal(await row(2), (kicks.join('').slice(4) + kicks.join('').slice(0, 4)).repeat(2), 'der Takt fängt nicht einen Beat später an');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('#analyze').open);
    await wait(500);
    assert.equal(await stored(), before, 'der gespeicherte Song hat sich geändert');
  },

  'Referenz öffnen und schließen ändert den Song nicht': async (page) => {
    const stored = () => page.evaluate(() => JSON.stringify(Object.entries(localStorage).sort()));
    // Im Song ist der Kick stumm. In der Referenz muss man ihn trotzdem hören.
    await page.click('#mixer-btn');
    await page.click('#mixer-panel .mix-row:not(.master) .mix-mute');
    await page.click('#mixer-btn');
    await wait(500);
    const before = await stored(), bpm = await page.$eval('#tempo', (i) => i.value);
    await page.click('#play');
    await page.click('#ref-btn');
    await page.waitForSelector('#ref[open]');
    assert.match(await text(page, '#play'), /Abspielen/, 'der Song läuft hinter der Referenz weiter');
    const styles = await page.$$eval('.ref-tab strong', (all) => all.map((x) => x.textContent));
    assert.deepEqual(styles, REFERENCE_STYLES);
    await hears(page, 'Referenz mit stummem Kick im Song', async () => { await press(page, 'Nur Kick', '#ref'); await page.keyboard.press('Space'); });
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('#ref').open);
    await quiet(page, 'nach dem Schließen');
    await page.keyboard.press('r');
    await page.waitForSelector('#ref[open]');
    await page.keyboard.press('r');
    await page.waitForFunction(() => !document.querySelector('#ref').open);
    await wait(500);
    assert.equal(await stored(), before, 'der gespeicherte Song hat sich geändert');
    assert.equal(await page.$eval('#tempo', (i) => i.value), bpm);
  },

  // Pro Stil ein eigener Test, zusammen würden sie zu lange dauern.
  ...Object.fromEntries(REFERENCE_STYLES.map((name, i) => [`Referenz: ${name} ist zu hören`, async (page) => {
    await page.click('#ref-btn');
    await page.click(`.ref-tab:nth-child(${i + 1})`);
    assert.equal(await text(page, '.ref-tab.on strong'), name);
    await press(page, 'Nur Kick', '#ref');
    assert.equal(await page.$$eval('.ref-row[data-id]:not(.off)', (all) => all.length), 1);
    await hears(page, 'nur Kick', () => page.keyboard.press('Space'));
    await page.waitForSelector('.ref-cells i.now');
    await page.keyboard.press('Space');
    for (const row of await page.$$('.ref-listen')) {
      await row.evaluate((b) => b.scrollIntoView({ block: 'center' })); // am Rand vom Fenster trifft der Klick sonst daneben
      await hears(page, await row.evaluate((b) => b.title), () => row.click());
    }
    // Ein Teil vom Aufbau schaltet genau seine Sounds ein und spielt los.
    await hears(page, 'Pause', async () => {
      const at = await page.$$eval('.ref-block', (all) => all.findIndex((b) => b.textContent.startsWith('Pause')));
      await (await page.$$('.ref-block'))[at].click();
    });
    assert.match(await text(page, '.ref-part'), /^Pause: /);
    assert.ok(await page.$('.ref-row[data-id].off'), 'in der Pause spielt noch alles');
  }])),

  'Referenz: Beispiel-Track ist zu hören, erklärt und als eigener Song zu öffnen': async (page) => {
    const songs = () => page.evaluate(() => Object.fromEntries(Object.entries(localStorage).filter(([k]) => k.startsWith('webaudiotool.song.'))));
    const before = await savedOnce(page).then(songs);
    const bad = await page.evaluate(async () => {
      const { LESSONS, exampleSong } = await import('./js/example-song.js');
      const { DRUM_BY_ID, SYNTH_BY_ID } = await import('./js/instruments.js');
      const song = exampleSong(), out = [];
      if (LESSONS.length !== song.sections.length) out.push('nicht jeder Abschnitt ist erklärt');
      for (const [id, b] of Object.entries(song.bausteine)) {
        for (const s of b.instruments) if (!DRUM_BY_ID[s] && !SYNTH_BY_ID[s]) out.push(`${id}: ${s} gibt es nicht`);
        for (const n of b.notes || []) if (n.p < -12 || n.p > 12) out.push(`${id}: Ton ${n.p}`);
      }
      for (const text of LESSONS.map((l) => l.tryIt)) for (const [, name] of text.matchAll(/(?:Baustein|Ebene) „([^“]+)“/g)) {
        if (![...Object.values(song.bausteine), ...song.tracks].some((x) => x.name === name)) out.push(`„${name}“ gibt es nicht`);
      }
      return out;
    });
    assert.deepEqual(bad, []);
    await page.click('#ref-btn');
    await page.click('.ref-example');
    const now = () => page.$eval('.rs-sec.on', (b) => b.textContent);
    assert.equal(await now(), 'Intro');
    await hears(page, 'Intro mit der Leertaste', () => page.keyboard.press('Space'));
    await page.keyboard.press('Space');
    await hears(page, 'Abschnitt Finale', async () => { await (await page.$$('.rs-sec'))[9].click(); });
    assert.equal(await now(), 'Finale');
    assert.match(await text(page, '.rs-text'), /Takt 129 bis 144.*Was passiert.*Warum.*ausprobieren/s);
    await press(page, 'Alle Stile', '#ref');
    await quiet(page, 'zurück bei den Stilen');
    assert.equal(await page.$$eval('.ref-tab', (all) => all.length), REFERENCE_STYLES.length);
    await page.click('.ref-example');
    await press(page, 'Als eigenen Song öffnen', '#ref');
    await page.waitForFunction(() => !document.querySelector('#ref').open);
    assert.match(await text(page, '#song-btn'), /Beispiel-Track zum Lernen/);
    const after = await songs();
    for (const [k, v] of Object.entries(before)) assert.equal(after[k], v, 'ein vorhandener Song hat sich geändert');
    assert.equal(Object.keys(after).length, Object.keys(before).length + 1);
    await hears(page, 'der Beispiel-Track als eigener Song', () => page.click('#play'));
  },

  'Referenz: echter Track nennt Künstler und Lizenz, ist zu hören und als eigener Song zu öffnen': async (page) => {
    await savedOnce(page);
    const bad = await page.evaluate(async () => {
      const { REMAKE_LESSONS, superiorMachine } = await import('./js/superior-machine.js');
      const { DRUM_BY_ID, SYNTH_BY_ID } = await import('./js/instruments.js');
      const song = superiorMachine(), out = [];
      if (REMAKE_LESSONS.length !== song.sections.length) out.push('nicht jeder Abschnitt ist erklärt');
      for (const [id, b] of Object.entries(song.bausteine)) for (const s of b.instruments) if (!DRUM_BY_ID[s] && !SYNTH_BY_ID[s]) out.push(`${id}: ${s} gibt es nicht`);
      for (const text of REMAKE_LESSONS.map((l) => l.tryIt)) for (const [, name] of text.matchAll(/„([^“]+)“/g)) {
        if (![...Object.values(song.bausteine), ...song.tracks].some((x) => x.name === name)) out.push(`„${name}“ gibt es nicht`);
      }
      return out;
    });
    assert.deepEqual(bad, []);
    await page.click('#ref-btn');
    await press(page, 'Echter Track', '#ref');
    assert.match(await text(page, '.rs-credit'), /PP_RhuM, Superior Machine.*CC BY 4\.0.*verändert/s);
    assert.deepEqual(await page.$$eval('.rs-credit a', (all) => all.map((a) => new URL(a.href).host)), ['pprhum.bandcamp.com', 'creativecommons.org']);
    await hears(page, 'Abschnitt Acid', async () => { await (await page.$$('.rs-sec'))[3].click(); });
    await press(page, 'Alle Stile', '#ref');
    await quiet(page, 'zurück bei den Stilen');
    await press(page, 'Echter Track', '#ref');
    await press(page, 'Als eigenen Song öffnen', '#ref');
    await page.waitForFunction(() => !document.querySelector('#ref').open);
    assert.match(await text(page, '#song-btn'), /Superior Machine \(Nachbau, PP_RhuM/);
    await hears(page, 'der Nachbau als eigener Song', () => page.click('#play'));
  },

  'Referenz: Schnelldurchlauf geht durch den ganzen Aufbau': async (page) => {
    const bad = await page.evaluate(async () => {
      const { STYLES } = await import('./js/reference-data.js');
      const { notesOf } = await import('./js/reference.js');
      const { DRUM_BY_ID, SYNTH_BY_ID } = await import('./js/instruments.js');
      const { CHAPTERS } = await import('./js/techno-guide-data.js');
      const out = [];
      for (const s of STYLES) {
        const built = s.steps.flatMap(([added]) => added).sort().join();
        if (built !== s.rows.map((r) => r.id).sort().join()) out.push(`${s.name}: Schritt für Schritt ergibt nicht alle Sounds`);
      }
      for (const s of [...STYLES, ...CHAPTERS]) {
        const ids = s.rows.map((r) => r.id);
        for (const id of ids) if (!DRUM_BY_ID[id] && !SYNTH_BY_ID[id]) out.push(`${s.name}: ${id} gibt es nicht`);
        for (const r of s.rows) {
          for (const p of [r.p].flat()) if (!/^[x.-]{16}$/.test(p)) out.push(`${s.name} ${r.id}: ${p}`);
          for (let bar = 0; bar < 4; bar++) for (const n of notesOf(r, bar)) if (!(n.p >= -12 && n.p <= 12)) out.push(`${s.name} ${r.id}: Ton ${n.p}`);
        }
        for (const sec of [...(s.sections || []), ...(s.takes || []), ...(s.tricks || [])]) {
          for (let bar = 0; bar < 4; bar++) for (const r of s.rows) for (const n of notesOf(r, bar, sec)) if (!(n.p >= -12 && n.p <= 12)) out.push(`${s.name} ${sec.name} ${r.id}: Ton ${n.p}`);
          for (const id of [...sec.rows, ...Object.keys(sec.fill || {}), ...Object.keys(sec.tones || {})]) if (!ids.includes(id)) out.push(`${s.name} ${sec.name}: ${id} fehlt oben`);
          for (const p of Object.values(sec.fill || {}).flat()) if (!/^[x.-]{16}$/.test(p)) out.push(`${s.name} ${sec.name}: ${p}`);
        }
      }
      return out;
    });
    assert.deepEqual(bad, []);
    await page.click('#ref-btn');
    await page.click('.ref-tab:nth-child(3)'); // Gabber, da ist der Drop schon der zweite Teil
    await press(page, 'Schnelldurchlauf', '#ref');
    const now = () => page.$eval('.ref-block.on strong', (b) => b.textContent);
    assert.equal(await now(), 'Intro');
    await page.waitForFunction(() => document.querySelector('.ref-block.on strong').textContent === 'Drop 1', { timeout: 9000 });
    await page.waitForFunction(() => document.querySelector('.ref-block.on strong').textContent === 'Pause', { timeout: 9000 });
    await page.keyboard.press('Escape');
    await quiet(page, 'nach dem Schließen');
  },

  'Referenz: Schritt für Schritt, Kniffe und wer wann spielt': async (page) => {
    const playing = () => page.$$eval('.ref-row[data-id]:not(.off)', (all) => all.map((r) => r.dataset.id));
    const hits = (id) => page.$$eval(`.ref-row[data-id="${id}"] .ref-cells i`, (all) => all.map((c) => (c.classList.contains('hit') ? 'x' : '.')).join(''));
    await page.click('#ref-btn');
    await hears(page, 'erster Schritt', () => page.click('.steps .ref-take:nth-child(1)'));
    assert.deepEqual(await playing(), ['kick_909']);
    await page.click('.steps .ref-take:nth-child(2)');
    assert.deepEqual(await playing(), ['kick_909', 'rumble']);
    assert.match(await text(page, '.ref-bar .play'), /Stopp/, 'der Loop hält beim Wechseln an');
    // Ein Kniff läuft über vier Takte und zeigt sie alle.
    await page.click('.tricks .ref-take:nth-child(1)');
    const beat = 'x...x...x...x...';
    assert.equal(await hits('kick_909'), `${beat.repeat(3)}x...x...........`);
    await page.waitForSelector('.ref-cells i:nth-child(n+17).now');
    await press(page, 'Nur ein Takt', '#ref');
    assert.equal((await hits('kick_909')).length, 16);
    // Unter dem Aufbau steht, was in welchem Teil spielt und was sich ändert.
    const at = (name) => page.$$eval('.ref-block', (all, n) => all.findIndex((b) => b.querySelector('strong').textContent === n), name);
    await (await page.$$('.ref-block'))[await at('Aufbau')].click();
    assert.deepEqual(await page.$$eval('.ref-change', (all) => all.map((c) => c.textContent)), ['+ Rumble-Bass', '+ Dark-Pad']);
    const rumble = await page.$$eval('.ref-map-cell', (all) => all.slice(7, 14).map((c) => c.classList.contains('plays')));
    assert.deepEqual(rumble, [false, true, true, false, false, true, true]);
  },

  'Techno-Guide: jedes Kapitel ist zu hören': async (page) => {
    await page.click('#ref-btn');
    await press(page, 'Techno-Guide', '.ref-top');
    const chapters = await page.$$eval('.ref-chapter strong', (all) => all.map((x) => x.textContent));
    assert.equal(chapters.length, 9);
    for (const [i, name] of chapters.entries()) {
      assert.equal(await text(page, '.ref-chapter.on strong'), name);
      await hears(page, name, () => page.keyboard.press('Space'));
      for (const take of await page.$$('.ref-take')) {
        await take.click();
        assert.equal(await page.$$eval('.ref-take.on', (all) => all.length), 1);
        assert.ok((await text(page, '.ref-takes .ref-section')).length > 20, `${name}: Text fehlt`);
      }
      assert.match(await text(page, '.ref-bar .play'), /Stopp/);
      await press(page, i < 8 ? `Weiter: ${chapters[i + 1]}` : 'Weiter zu den Stilen', '#ref');
      assert.match(await text(page, '.ref-bar .play'), /Anhören/, 'das nächste Kapitel spielt von allein los');
    }
    assert.ok(await page.$('.ref-tab.on'));
    // Zurück im Guide steht man wieder dort, wo man war.
    await press(page, 'Techno-Guide', '.ref-top');
    assert.equal(await text(page, '.ref-chapter.on strong'), chapters[8]);
  },

  'Rückgängig: viele verschiedene Schritte zurück und wieder vor': async (page) => {
    const can = () => page.evaluate(() => ['undo', 'redo'].map((id) => !document.getElementById(id).disabled));
    const start = await savedOnce(page);
    assert.deepEqual(await can(), [false, false], 'am Anfang gibt es nichts rückgängig zu machen');
    await ctrl(page, 'z');
    assert.deepEqual(await saved(page), start, 'Strg+Z ohne Schritt ändert den Song');

    // Verschiedene Schritte nacheinander, jeder hinterlässt einen anderen Stand.
    const states = [start];
    const step = async (what, action) => {
      await action();
      const now = await saved(page);
      assert.notDeepEqual(now, states.at(-1), `${what}: ändert nichts`);
      states.push(now);
    };
    const drag = async (from, to) => {
      await page.mouse.move(...from);
      await page.mouse.down();
      await page.mouse.move(...to, { steps: 12 });
      await page.mouse.up();
    };
    const box = await (await page.$('#timeline')).boundingBox();
    await step('Tempo', async () => {
      await page.click('#tempo', { count: 3 });
      await page.keyboard.type('171');
      await page.keyboard.press('Enter');
    });
    await step('Alles löschen', async () => {
      await page.mouse.click(box.x + box.width / 2, box.y + 38); // aus dem Feld heraus, ins Lineal
      await page.$eval('#tempo', (el) => el.blur());
      await ctrl(page, 'a');
      await page.keyboard.press('Delete');
    });
    await step('Neuer Baustein', () => press(page, 'Neuer Baustein', '#library'));
    await scrolled(page);
    await step('Kick dazu', () => addSound(page, 'Kick'));
    await scrolled(page);
    const cells = await page.$$('.ed-drums .cell');
    await step('Schlag', () => cells[0].click());
    await step('Schläge malen', async () => {
      const [a, b] = [await cells[4].boundingBox(), await cells[8].boundingBox()];
      await drag([a.x + 5, a.y + 5], [b.x + 5, b.y + 5]);
    });
    await step('Volume ziehen', async () => {
      const r = await (await page.$('.ed-vol input')).boundingBox();
      await drag([r.x + r.width * 0.6, r.y + r.height / 2], [r.x + r.width * 0.2, r.y + r.height / 2]);
    });
    await step('Volume mit Doppelklick zurück', () => page.click('.ed-vol input', { count: 2 }));
    await page.evaluate(() => scrollTo(0, 0));
    await step('Mixer', async () => {
      await page.click('#mixer-btn');
      await page.click('.mix-mute');
      await page.click('#mixer-btn');
    });
    await step('Ebene', () => press(page, '+ Ebene', '#track-heads'));

    // Alle zurück, auch direkt aus einem Feld heraus, in das noch nichts getippt wurde. Dann alle wieder vor.
    for (let i = states.length - 2; i >= 0; i--) {
      await ctrl(page, 'z');
      assert.deepEqual(await saved(page), states[i], `Strg+Z führt nicht zu Stand ${i} zurück`);
    }
    assert.deepEqual(await can(), [false, true]);
    assert.equal(await page.$eval('#tempo', (el) => Number(el.value)), start.tempo, 'das Tempo-Feld zeigt noch den alten Wert');
    assert.ok(await page.$eval('#editor', (el) => el.hidden), 'der Editor zeigt einen Baustein, den es nicht mehr gibt');
    for (let i = 1; i < states.length; i++) {
      if (i % 2) await ctrl(page, 'y'); else await ctrl(page, 'z', true);
      assert.deepEqual(await saved(page), states[i], `Wiederherstellen führt nicht zu Stand ${i}`);
    }
    assert.deepEqual(await can(), [true, false]);

    // Knöpfe. Nach einer neuen Änderung gibt es nichts mehr wiederherzustellen.
    await page.click('#undo');
    await page.click('#undo');
    assert.deepEqual(await saved(page), states.at(-3), 'der Knopf „Undo“ geht nicht zwei Schritte zurück');
    await page.click('#redo');
    assert.deepEqual(await saved(page), states.at(-2), 'der Knopf „Redo“ geht nicht');
    await press(page, '+ Ebene', '#track-heads');
    await saved(page);
    assert.deepEqual(await can(), [true, false], 'nach einer neuen Änderung geht Redo noch');

    // Ein anderer Song fängt neu an.
    await page.click('#song-btn');
    await press(page, 'New song', '#song-panel');
    await saved(page);
    assert.deepEqual(await can(), [false, false], 'Undo reicht in einen anderen Song');
  },

  'Rückgängig: Klang, Tippen im Feld und Auswahl': async (page) => {
    const before = await savedOnce(page);
    // Der offene Baustein bleibt offen, und der Schlag ist wieder zu hören.
    await press(page, 'Neuer Baustein', '#library');
    await addSound(page, 'Kick');
    await scrolled(page);
    const on = () => page.$$eval('.ed-drums .cell.on', (all) => all.length);
    await page.click('.ed-drums .cell');
    await page.click('.ed-drums .cell', { button: 'right' });
    assert.equal(await on(), 0);
    await ctrl(page, 'z');
    assert.equal(await on(), 1, 'der Schlag ist nicht wieder da');
    await hears(page, 'Baustein nach Strg+Z', () => page.click('.ed-play'));
    // Während er läuft zurück, bis es ihn nicht mehr gibt: es wird still.
    for (let i = 0; i < 3; i++) await ctrl(page, 'z');
    assert.ok(await page.$eval('#editor', (el) => el.hidden));
    await quiet(page, 'nachdem es den Baustein nicht mehr gibt');
    assert.deepEqual(await saved(page), before);

    // Im Feld getippt: Strg+Z gehört dem Feld, der Song bleibt.
    await page.evaluate(() => scrollTo(0, 0));
    await press(page, '+ Ebene', '#track-heads');
    const more = await saved(page);
    await page.click('#song-btn');
    await page.click('#song-name');
    await page.keyboard.type('abc');
    await ctrl(page, 'z');
    assert.deepEqual(await saved(page), more, 'Strg+Z beim Tippen ändert den Song');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');

    // Alle ausgewählten Stellen ändern und zurück: sie bleiben ausgewählt.
    await ctrl(page, 'a');
    const info = await text(page, '#sel-info');
    await page.click('#selbar input[type=range]', { offset: { x: 12, y: 8 } });
    assert.notDeepEqual((await saved(page)).clips, more.clips);
    await ctrl(page, 'z');
    assert.deepEqual(await saved(page), more);
    assert.ok(await page.$eval('#selbar', (el) => !el.hidden && !el.classList.contains('empty')));
    assert.equal(await text(page, '#sel-info'), info, 'die Auswahl ist weg');
  },

  'Sounds direkt in die Zeitleiste ziehen': async (page) => {
    // Mit echten Drag-Ereignissen: vom Sound (oder als Datei vom Computer) auf eine Stelle der Zeitleiste.
    const drop = (from, { x, row, shift = false, file }) => page.evaluate(({ from, x, row, shift, file }) => {
      const data = new DataTransfer();
      const fire = (el, type, at = {}) => el.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: data, shiftKey: shift, ...at }));
      if (file) data.items.add(new File([Uint8Array.from(atob(file), (c) => c.charCodeAt(0))], `${from}.wav`, { type: 'audio/wav' }));
      const card = !file && [...document.querySelectorAll('#sound-list .sound-card')].find((c) => c.textContent.includes(from));
      if (card) fire(card, 'dragstart');
      const canvas = document.querySelector('#timeline'), r = canvas.getBoundingClientRect();
      const head = document.querySelectorAll('.track-head[data-id]')[row].getBoundingClientRect();
      const at = { clientX: r.left + x * r.width, clientY: head.top + head.height / 2 };
      const taken = !fire(canvas, 'dragover', at);
      fire(canvas, 'drop', at);
      if (card?.isConnected) fire(card, 'dragend');
      return taken;
    }, { from, x, row, shift, file });
    const added = async (before) => {
      const song = await saved(page);
      return { song, clips: song.clips.slice(before.clips.length), bausteine: Object.entries(song.bausteine).filter(([id]) => !before.bausteine[id]) };
    };
    const start = await savedOnce(page);

    // Gesprochenes als Datei, 5,3 Sekunden: bei 150 BPM 13,25 Beats, also 14.
    assert.ok(await drop('Ansage', { x: 0.5, row: 3, file: sineWav(44100, 5.3).toString('base64') }), 'die Zeitleiste nimmt keine Dateien an');
    await page.waitForFunction(() => document.querySelector('#sound-msg').textContent.startsWith('✓'));
    let now = await added(start);
    assert.equal(now.clips.length, 1);
    assert.equal(now.bausteine.length, 1);
    const [id, block] = now.bausteine[0], clip = now.clips[0];
    assert.equal(block.name, 'Ansage');
    assert.equal(block.steps, Math.ceil(5.3 * start.tempo / 60) * 4);
    assert.equal(clip.baustein, id);
    assert.equal(clip.track, start.tracks[3].id);
    assert.equal(clip.start % 4, 0, 'rastet nicht auf Takte ein');
    assert.deepEqual(Object.fromEntries(Object.entries(now.song.bausteine).filter(([k]) => k !== id)), start.bausteine, 'andere Bausteine haben sich geändert');

    // Derselbe Sound noch einmal, jetzt von seiner Karte: kein zweiter Baustein.
    await drop('Ansage', { x: 0.2, row: 4 });
    now = await added(start);
    assert.equal(now.clips.length, 2);
    assert.equal(now.bausteine.length, 1, 'derselbe Sound bekommt einen zweiten Baustein');
    await ctrl(page, 'z');
    assert.equal((await added(start)).clips.length, 1, 'Strg+Z nimmt den Sound nicht wieder heraus');

    // In der Bausteinbibliothek steht er nicht. Bearbeiten geht über die Leiste an der Zeitleiste.
    const card = (k) => page.$(`#library [data-id="${k}"]`);
    const edit = async (track, beat) => {
      await page.evaluate(() => scrollTo(0, 0));
      await scrolled(page);
      const at = await page.evaluate((track, beat, bars) => {
        const c = document.querySelector('#timeline').getBoundingClientRect();
        const h = document.querySelector(`.track-head[data-id="${track}"]`).getBoundingClientRect();
        return { x: c.left + (beat + 7) / (bars * 4) * c.width, y: h.top + h.height / 2 };
      }, track, beat, start.songBars);
      await page.mouse.click(at.x, at.y);
      await page.click('#sel-edit');
      await scrolled(page);
    };
    assert.equal(await card(id), null, 'der Sound steht in der Bausteinbibliothek');
    await edit(clip.track, clip.start);
    assert.equal(await page.$eval('.ed-name', (el) => el.value), 'Ansage');

    await hears(page, 'Sound im Baustein', () => page.click('.ed-play'));
    await page.click('.ed-play');

    // Kommt etwas dazu, ist es ein richtiger Baustein mit Karte.
    await page.click('.ed-drums .cell:nth-of-type(9)');
    assert.ok(await card(id), 'mit einem zweiten Schlag fehlt die Karte');
    await ctrl(page, 'z');
    assert.equal(await card(id), null);

    // Verändert und nirgends mehr benutzt: Er taucht auf, damit nichts verloren geht. Die Karte zeigt den ganzen Ton, danach nichts.
    await page.click('.ed-name', { count: 3 });
    await page.keyboard.type('Meine Ansage');
    await page.keyboard.press('Enter');
    await page.evaluate(() => scrollTo(0, 0));
    await page.click('#sel-del');
    const tops = await page.$eval(`#library [data-id="${id}"] canvas`, (c) => [0.1, 0.5, 0.9, 0.98].map((x) => {
      const d = c.getContext('2d').getImageData(Math.floor(c.width * x), 0, 1, c.height).data;
      return Array.from({ length: c.height }, (_, y) => d[y * 4 + 3] > 200).filter(Boolean).length / c.height;
    }));
    assert.ok(tops.slice(0, 3).every((h) => h > 0.6) && tops[3] < 0.1, `die Kurve stimmt nicht: ${tops}`);
    await ctrl(page, 'z');
    assert.equal(await card(id), null);

    // Eigene Kopie für eine von zwei Stellen: auch sie bleibt aus der Bibliothek, das Original unverändert.
    await edit(clip.track, clip.start);
    await page.click('#sel-rep');
    await page.click('#sel-own');
    now = await added(start);
    assert.deepEqual(now.clips.map((c) => c.baustein === id), [true, false], 'die Kopie gilt nicht nur für die ausgewählte Stelle');
    assert.deepEqual(now.bausteine.map(([k]) => k).filter((k) => k !== id), [now.clips[1].baustein]);
    assert.equal(await card(now.clips[1].baustein), null);
    await ctrl(page, 'z');
    await ctrl(page, 'z');
    assert.equal((await added(start)).clips.length, 1);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');

    // Neues Tempo: der Baustein bleibt so lang wie der Sound, auch nach dem Neuladen.
    await page.$eval('#tempo', (el) => { el.value = 200; el.dispatchEvent(new Event('change')); });
    assert.equal((await saved(page)).bausteine[id].steps, 72);
    await page.reload();
    await page.waitForSelector('#sound-list .card');
    assert.equal(await card(id), null, 'nach dem Neuladen steht er in der Bibliothek');

    // Im Editor steht die krumme Länge zur Auswahl. Wählt man eine andere, bleibt es dabei.
    await edit(clip.track, clip.start);
    assert.equal(await page.$eval('#editor select', (el) => el.value), '72');
    await page.select('#editor select', '64');
    assert.equal(await card(id), null, 'mit anderer Länge steht er in der Bibliothek');
    await page.$eval('#tempo', (el) => { el.value = 180; el.dispatchEvent(new Event('change')); });
    assert.equal((await saved(page)).bausteine[id].steps, 64);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');

    // Eingebaute Sounds: ein Beat lang, mit Shift auf Beats eingerastet. Bass und Synth gehen genauso.
    const before = await saved(page);
    for (const [tab, x] of [['Kicks', 0.71], ['Bässe', 0.5]]) {
      await press(page, tab, '#sound-tabs');
      const name = await text(page, '#sound-list .sound-card .card-name');
      await drop(name, { x, row: 2, shift: true });
      const { bausteine, clips } = await added(before);
      assert.equal(bausteine.at(-1)[1].name, name);
      assert.equal(bausteine.at(-1)[1].steps, 4);
      assert.equal(clips.at(-1).start % 1, 0);
      const [key] = bausteine.at(-1);
      assert.equal(await card(key), null);
      // So schmal wie er hier ist: mit einem Kästchen auswählen und anhören.
      await page.evaluate(() => scrollTo(0, 0));
      await scrolled(page);
      const box = await (await page.$('#timeline')).boundingBox(), head = await (await page.$$('.track-head[data-id]'))[2].boundingBox();
      await page.mouse.move(box.x + box.width * x - 30, head.y + 10);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width * x + 30, head.y + 60, { steps: 4 });
      await page.mouse.up();
      assert.match(await text(page, '#sel-info'), / × 1 /);
      await hears(page, name, () => page.click('#sel-play'));
      await page.click('#sel-play');
      await page.keyboard.press('Escape');
    }

    // Eine kaputte Datei lässt den Song, wie er ist.
    const rest = await saved(page);
    await drop('Kaputt', { x: 0.5, row: 3, file: Buffer.from('kein Klang').toString('base64') });
    await page.waitForFunction(() => document.querySelector('#sound-msg').textContent.includes('nicht als Klang lesen'));
    assert.deepEqual((await saved(page)).clips, rest.clips);
  },

  'Angeklickter Sound leuchtet in der Bibliothek auf': async (page) => {
    // Zwei Klang-Dateien direkt in die Zeitleiste, hintereinander auf dieselbe Ebene.
    await page.evaluate((base64) => {
      const data = new DataTransfer();
      for (const name of ['Eins', 'Zwei']) data.items.add(new File([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], `${name}.wav`, { type: 'audio/wav' }));
      const r = document.querySelector('#timeline').getBoundingClientRect(), head = document.querySelectorAll('.track-head[data-id]')[3].getBoundingClientRect();
      const at = { bubbles: true, cancelable: true, dataTransfer: data, clientX: r.left + r.width * 0.5, clientY: head.top + head.height / 2 };
      for (const type of ['dragover', 'drop']) document.querySelector('#timeline').dispatchEvent(new DragEvent(type, at));
    }, sineWav(44100, 5.3).toString('base64'));
    await page.waitForFunction(() => document.querySelector('#sound-msg').textContent.startsWith('✓ „Zwei'));
    const song = await saved(page);
    const clips = song.clips.slice(-2);
    const click = async (clip, shift) => {
      const at = await page.evaluate((track, beat, bars) => {
        const c = document.querySelector('#timeline').getBoundingClientRect(), h = document.querySelector(`.track-head[data-id="${track}"]`).getBoundingClientRect();
        return { x: c.left + beat / (bars * 4) * c.width, y: h.top + h.height / 2 };
      }, clip.track, clip.start + song.bausteine[clip.baustein].steps / 8, song.songBars); // Mitte
      if (shift) await page.keyboard.down('Shift');
      await page.mouse.click(at.x, at.y);
      if (shift) await page.keyboard.up('Shift');
    };
    const lit = () => page.$$eval('#sound-list .sound-card.selected .card-name', (els) => els.map((el) => el.textContent.replace('◆ ', '')).sort());
    const tab = () => text(page, '#sound-tabs .active');

    // Ein anderer Tab ist offen: der richtige kommt nach vorn, die Seite bleibt stehen.
    await press(page, 'Kicks', '#sound-tabs');
    await page.evaluate(() => scrollTo(0, 0));
    await scrolled(page);
    assert.deepEqual(await lit(), []);
    await click(clips[0]);
    assert.match(await tab(), /Eigene Sounds/);
    assert.deepEqual(await lit(), ['Eins']);
    assert.equal(await page.evaluate(() => scrollY), 0, 'die Seite springt');
    await click(clips[1]);
    assert.deepEqual(await lit(), ['Zwei']);
    await click(clips[0], true);
    assert.deepEqual(await lit(), ['Eins', 'Zwei']);

    // Andere Tabs bleiben erreichbar, beim Zurückblättern leuchtet er noch.
    await click(clips[1]);
    await page.$$eval('#sound-tabs button', (els) => els[0].click());
    assert.deepEqual(await lit(), []);
    await page.$$eval('#sound-tabs button', (els) => els.at(-1).click());
    assert.deepEqual(await lit(), ['Zwei']);

    // Liegt der Sound in einem anderen Ordner als dem offenen, geht seiner auf.
    const moved = await page.$eval('#sound-list .sound-card .card-name', (el) => el.textContent.replace('◆ ', ''));
    await page.keyboard.down('Control');
    await page.click('#sound-list .sound-card .card-curve');
    await page.keyboard.up('Control');
    await page.select('#own-picked select', 'new');
    await page.keyboard.type('Gabber');
    await page.keyboard.press('Enter');
    const folder = () => text(page, '#own-path strong');
    const [inside, loose] = moved === 'Eins' ? clips : [...clips].reverse();
    await page.evaluate(() => scrollTo(0, 0)); // das Namensfeld hat die Seite nach unten geholt
    await scrolled(page);
    await click(inside);
    assert.equal(await folder(), 'Gabber');
    await click(loose);
    assert.equal(await folder(), 'Unsortiert');
    await click(inside);
    assert.equal(await folder(), 'Gabber');

    // Auswahl weg oder ein gewöhnlicher Baustein: nichts leuchtet.
    await page.keyboard.press('Escape');
    assert.deepEqual(await lit(), []);
    await click(clips[0]);
    await click(song.clips.find((c) => song.bausteine[c.baustein].steps >= 16 && !song.bausteine[c.baustein].solo));
    assert.match(await text(page, '#sel-info'), / × 1 /);
    assert.deepEqual(await lit(), []);
  },

  'Rückgängig: eigenen Sound zurück in den Song holen': async (page) => {
    await page.evaluate((base64) => {
      const files = new DataTransfer();
      files.items.add(new File([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], 'Testton.wav', { type: 'audio/wav' }));
      const input = document.querySelector('#sound-file');
      input.files = files.files;
      input.dispatchEvent(new Event('change'));
    }, sineWav().toString('base64'));
    await page.waitForFunction(() => document.querySelector('#sound-msg').textContent.startsWith('✓'));
    // Nur in einem Baustein: Nimmt man dort seine Zeile heraus, ist er auch aus dem Song.
    await page.click('#library .card .card-curve');
    await page.waitForSelector('.ed-drums .cell');
    await scrolled(page); // sonst geht der nächste Klick beim Scrollen daneben
    await intoBaustein(page);
    await scrolled(page);
    const cells = await page.$$('.ed-drums .cell');
    await cells.at(-1).click(); // eigene Sounds stehen in der untersten Zeile
    const inSong = await saved(page);
    assert.equal(inSong.samples.length, 1);
    await scrolled(page);
    await page.click('.ed-inst-del[aria-label*="Testton"]');
    await press(page, 'weg?', '.ed-drums');
    assert.equal((await saved(page)).samples.length, 0);
    await ctrl(page, 'z');
    assert.deepEqual(await saved(page), inSong, 'der Sound kommt nicht zurück in den Song');
    await press(page, '► Sounds', '.sound-head');
    await hears(page, 'zurückgeholter Sound', () => press(page, 'Testton', '.sound-names'));
  },

  'Nirgends Emojis': async (page) => {
    // Alles, was die Seite geladen hat, also auch Texte, die erst später erscheinen.
    const found = await page.evaluate(async () => {
      const files = ['./', ...performance.getEntriesByType('resource').map((r) => r.name).filter((n) => /\.(js|css)$/.test(n))];
      const out = [];
      for (const f of files) {
        (await (await fetch(f)).text()).split('\n').forEach((line, i) => {
          if (/(?![0-9#*])\p{Emoji}/u.test(line)) out.push(`${f.split('/').pop() || 'index.html'}:${i + 1} ${line.trim().slice(0, 80)}`);
        });
      }
      return { files: files.length, out };
    });
    assert.ok(found.files > 20, 'die Dateien des Tools wurden nicht gefunden');
    assert.deepEqual(found.out, []);
  },

  'Ebenen lassen sich einklappen und wieder ausklappen': async (page) => {
    await page.evaluate(() => {
      const { current } = JSON.parse(localStorage.getItem('webaudiotool.songs.v1'));
      const kick = { steps: 64, instruments: ['kick'], pattern: { kick: Array.from({ length: 64 }, (_, i) => (i % 4 ? 0 : 1)) } };
      const song = JSON.stringify({
        tempo: 150, songBars: 16, nextId: 4, sections: [], tracks: [1, 2, 3].map((n) => ({ id: `e${n}`, name: `Ebene ${n}` })),
        bausteine: { a: { name: 'Oben', color: '#ff4d6d', ...kick }, b: { name: 'Mitte', color: '#4dabf7', ...kick }, c: { name: 'Unten', color: '#ffd43b', ...kick } },
        clips: ['a', 'b', 'c'].map((baustein, i) => ({ track: `e${i + 1}`, baustein, start: 0 })),
      });
      window.addEventListener('pagehide', () => localStorage.setItem(`webaudiotool.song.${current}`, song), { once: true });
    });
    await page.reload();
    await page.waitForSelector('#sound-list .card');
    const before = await savedOnce(page);
    const head = (id) => `.track-head[data-id="${id}"]`;
    const heights = () => page.$$eval('.track-head[data-id]', (all) => all.map((el) => el.offsetHeight));
    const fits = () => page.evaluate(() => Math.abs(document.querySelector('#timeline').getBoundingClientRect().bottom - document.querySelector('.sound-head').getBoundingClientRect().bottom) < 2);
    // Mitte einer Ebene in der Zeitleiste, auf Höhe ihres Kopfes links.
    const spot = (id) => page.evaluate((sel) => {
      const c = document.querySelector('#timeline').getBoundingClientRect(), h = document.querySelector(sel).getBoundingClientRect();
      return [c.left + 60, h.top + h.height / 2];
    }, head(id));
    const picks = async (id, name) => {
      await page.mouse.click(...await spot(id));
      assert.ok((await text(page, '#sel-info')).includes(name), `Klick auf ${id} trifft nicht „${name}“`);
      await page.keyboard.press('Escape');
    };
    const [open] = await heights();

    await page.click(`${head('e1')} .track-fold`);
    await page.click(`${head('e2')} .track-fold`);
    const [first, second, third] = await heights();
    assert.ok(first < open / 2 && second === first && third === open, `Höhen: ${[first, second, third]}`);
    assert.ok(await fits(), 'Kopf und Zeitleiste enden nicht auf gleicher Höhe');
    const folded = await saved(page);
    assert.deepEqual(folded.tracks.map((t) => !!t.closed), [true, true, false]);
    assert.ok(isDeepStrictEqual({ ...folded, tracks: 0 }, { ...before, tracks: 0 }), 'Einklappen hat den Song verändert');
    await picks('e1', 'Oben');
    await picks('e2', 'Mitte');
    await picks('e3', 'Unten');

    // Zu hören ist sie weiterhin, und Mute und Abspielen gehen mit der Maus darauf.
    await page.hover(head('e1'));
    await hears(page, 'eingeklappte Ebene', () => page.click(`${head('e1')} .track-play`));
    await page.click(`${head('e1')} .track-play`);
    await page.click(`${head('e1')} .track-mute`);
    assert.equal((await saved(page)).tracks[0].muted, true);

    // Aus der eingeklappten Ebene in die offene ziehen.
    const [from, to] = [await spot('e2'), await spot('e3')];
    await page.mouse.move(...from);
    await page.mouse.down();
    await page.mouse.move(...to, { steps: 6 });
    await page.mouse.up();
    assert.deepEqual((await saved(page)).clips.map((c) => c.track), ['e1', 'e3', 'e3']);
    await ctrl(page, 'z');

    await page.reload();
    await page.waitForSelector('#sound-list .card');
    assert.deepEqual(await heights(), [first, first, open], 'nach dem Neuladen vergessen');
    await page.click(`${head('e1')} .track-fold`);
    await page.click(`${head('e2')} .track-fold`);
    assert.deepEqual(await heights(), [open, open, open]);
    assert.ok(await fits(), 'ausgeklappt enden Kopf und Zeitleiste nicht auf gleicher Höhe');
    await picks('e2', 'Mitte');
    await ctrl(page, 'z');
    assert.deepEqual(await heights(), [open, first, open], 'Undo nimmt das Ausklappen nicht zurück');
  },

  'Sound-Ebene ist eingeklappt und lässt sich aufklappen': async (page) => {
    const height = () => page.$eval('.sound-head', (el) => el.offsetHeight);
    const fits = () => page.evaluate(() => {
      const gap = document.querySelector('#timeline').getBoundingClientRect().bottom - document.querySelector('.sound-head').getBoundingClientRect().bottom;
      return Math.abs(gap) < 2;
    });
    const before = await savedOnce(page);
    assert.ok(await height() < 40, `eingeklappt ist die Sound-Ebene ${await height()} px hoch`);
    assert.equal(await page.$('.sound-names'), null, 'die Namen der Sounds sind zu sehen');
    assert.ok(await fits(), 'Kopf und Zeitleiste enden nicht auf gleicher Höhe');
    const count = Number(await text(page, '.sound-count'));

    await press(page, '► Sounds', '.sound-head');
    assert.equal(await page.$$eval('.sound-name', (all) => all.length), count, 'die Anzahl der Sounds stimmt nicht');
    assert.ok(await fits(), 'aufgeklappt enden Kopf und Zeitleiste nicht auf gleicher Höhe');
    const open = await saved(page);
    assert.ok(isDeepStrictEqual({ ...open, soundLane: 0 }, { ...before, soundLane: 0 }), 'Aufklappen hat den Song verändert');
    await page.reload();
    await page.waitForSelector('.sound-names');

    // Songs von früher waren von selbst aufgeklappt (min: false): Auch sie starten jetzt eingeklappt.
    for (const lane of [{ pos: 'top', big: true }, { pos: 'top', big: true, min: false }]) {
      await page.evaluate((soundLane) => {
        const { current } = JSON.parse(localStorage.getItem('webaudiotool.songs.v1'));
        const key = `webaudiotool.song.${current}`;
        const song = JSON.stringify({ ...JSON.parse(localStorage.getItem(key)), soundLane });
        window.addEventListener('pagehide', () => localStorage.setItem(key, song));
      }, lane);
      await page.reload();
      await page.waitForSelector('.sound-head.min');
    }
  },

  'Sound-Ebene zeigt genau die Sounds aus dem Song, einzelne lassen sich ausblenden': async (page) => {
    await savedOnce(page);
    await page.evaluate(() => {
      const key = `webaudiotool.song.${JSON.parse(localStorage.getItem('webaudiotool.songs.v1')).current}`;
      const song = JSON.stringify({
        tempo: 150, songBars: 16, nextId: 9, sections: [], tracks: [{ id: 'e1', name: 'Ebene 1' }],
        free: { snare: [32] }, soundLane: { pos: 'bottom', big: false, open: true }, // so gespeichert, bevor es das Ausblenden gab
        bausteine: {
          a: { name: 'Innen', color: '#ff4d6d', steps: 16, instruments: ['kick', 'hat', 'acid'], pattern: { kick: [1] }, notes: [{ sound: 'acid', s: 4, len: 8, p: 0 }] },
          b: { name: 'Außen', color: '#06d6a0', steps: 16, instruments: ['kick'], children: [{ baustein: 'a', start: 0, lane: 0 }] },
          c: { name: 'Liegt nirgends', color: '#4895ef', steps: 16, instruments: ['clap'], pattern: { clap: [1] } },
        },
        clips: [{ track: 'e1', baustein: 'b', start: 0 }],
      });
      window.addEventListener('pagehide', () => localStorage.setItem(key, song), { once: true });
    });
    await page.reload();
    await page.waitForSelector('.sound-names');
    const names = (sel = '.sound-row') => page.$$eval(`${sel} .sound-name`, (all) => all.map((el) => el.textContent));
    const fits = async () => assert.ok(await page.evaluate(() => Math.abs(document.querySelector('#timeline').getBoundingClientRect().bottom
      - document.querySelector('.sound-head').getBoundingClientRect().bottom) < 2), 'Kopf und Zeitleiste enden nicht auf gleicher Höhe');
    // Wie viele Pixel in der Zeile dieses Sounds die Farbe seines Bausteins haben.
    const drawn = (name) => page.evaluate((name) => {
      const row = [...document.querySelectorAll('.sound-row')].find((el) => el.textContent.includes(name)).getBoundingClientRect();
      const c = document.querySelector('#timeline'), box = c.getBoundingClientRect(), k = c.width / box.width;
      const d = c.getContext('2d').getImageData(0, Math.round((row.top + row.height / 2 - box.top) * k), c.width, 1).data;
      let n = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i + 1] > d[i] + 40) n++;
      return n;
    }, name);
    const hide = async (name) => {
      const row = await page.evaluateHandle((name) => [...document.querySelectorAll('.sound-row')].find((el) => el.querySelector('.sound-name').textContent === name), name);
      await row.hover();
      await (await row.$('.sound-hide')).click();
      await wait(100);
    };
    // Kick und Acid stecken in einem Baustein im Baustein, die Snare ist direkt gesetzt. Hi-Hat und Clap sind nirgends zu hören.
    assert.deepEqual(await names(), ['Kick', 'Snare', 'Acid']);
    await fits();
    assert.ok(await drawn('Kick') > 2, 'der Kick ist nicht eingezeichnet');
    assert.ok(await drawn('Acid') > await drawn('Kick') * 4, 'der lange Ton ist nicht in seiner Länge eingezeichnet');
    await hears(page, 'Klick auf den Synth', () => press(page, 'Acid', '.sound-names'));

    await hide('Kick');
    const before = await saved(page); // erst jetzt so, wie das Tool ihn schreibt
    await hide('Snare');
    assert.deepEqual(await names(), ['Acid']);
    await fits();
    const after = await saved(page);
    assert.deepEqual(after.soundLane.hidden, ['kick', 'snare']);
    assert.ok(isDeepStrictEqual({ ...after, soundLane: 0 }, { ...before, soundLane: 0 }), 'Ausblenden hat den Song verändert');
    await hide('Acid');
    await hears(page, 'Song mit lauter ausgeblendeten Sounds', () => page.click('#play'));
    await page.click('#play');
    await ctrl(page, 'z');
    assert.deepEqual(await names(), ['Acid'], 'Rückgängig holt den Sound nicht zurück');

    // Bleibt nach dem Neuladen so, und kommt über „hidden“ zurück.
    await saved(page);
    await page.reload();
    await page.waitForSelector('.sound-names');
    assert.deepEqual(await names(), ['Acid']);
    await press(page, '► 2 hidden', '.sound-names');
    assert.deepEqual(await names('.sound-row.off'), ['Kick', 'Snare']);
    await wait(100); // gezeichnet wird erst im nächsten Bild
    await fits();
    assert.ok(await drawn('Kick') > 2, 'der ausgeblendete Kick steht nicht in seiner Zeile');
    await hide('Kick');
    assert.deepEqual(await names('.sound-row:not(.off)'), ['Kick', 'Acid']);
    await press(page, '▼ 1 hidden', '.sound-names');

    // Beim Bearbeiten kommen die übrigen Drums darunter dazu, nur das Ausgeblendete nicht.
    await page.click('.sound-edit');
    const all = await names();
    assert.deepEqual(all.slice(0, 2), ['Kick', 'Acid']);
    assert.ok(all.includes('Clap') && !all.includes('Snare'), all.join());
    await fits();
    await page.click('.sound-edit');
    assert.deepEqual(await names(), ['Kick', 'Acid']);

    // Liegt der Baustein nicht mehr in der Zeitleiste, verschwinden auch seine Sounds.
    const at = await page.evaluate(() => {
      const c = document.querySelector('#timeline').getBoundingClientRect(), h = document.querySelector('.track-head').getBoundingClientRect();
      return { x: c.left + c.width / 32, y: h.top + h.height / 2 };
    });
    await page.mouse.click(at.x, at.y);
    await page.keyboard.press('Delete');
    await wait(200);
    assert.deepEqual(await names(), []);
    await fits();
    await ctrl(page, 'z');
    await wait(200);
    assert.deepEqual(await names(), ['Kick', 'Acid']);
  },

  'Sound-Ebene: Klicks ändern nur beim Bearbeiten etwas': async (page) => {
    // Ein Song, in dem dort schon ein Schlag liegt, sonst aber nichts klingt.
    await savedOnce(page);
    await page.evaluate(() => {
      const { current } = JSON.parse(localStorage.getItem('webaudiotool.songs.v1'));
      const key = `webaudiotool.song.${current}`;
      const song = JSON.stringify({ ...JSON.parse(localStorage.getItem(key)), clips: [], free: { kick: [0] }, soundLane: { pos: 'bottom', big: false } });
      window.addEventListener('pagehide', () => localStorage.setItem(key, song), { once: true });
    });
    await page.reload();
    await page.waitForSelector('.sound-head.min');
    await hears(page, 'Schlag in der eingeklappten Sound-Ebene', () => page.click('#play'));
    await page.click('#play');

    const hits = async () => Object.values((await saved(page)).free).flat().length;
    const clickLane = async (part) => {
      const line = await (await page.$('#timeline')).boundingBox();
      const head = await (await page.$('.sound-head')).boundingBox();
      await page.mouse.click(line.x + line.width * part, head.y + 12);
    };
    await clickLane(0.5);
    assert.ok(await page.$('.sound-head.min'), 'ein Klick auf den Streifen klappt auf');
    await press(page, '► Sounds', '.sound-head');
    await clickLane(0.5);
    await clickLane(0.5);
    assert.equal(await hits(), 1, 'ohne ✎ hat ein Klick etwas verändert');

    await page.click('.sound-edit');
    await clickLane(0.5); // zoomt hinein
    assert.equal(await hits(), 1);
    await clickLane(0.5);
    assert.equal(await hits(), 2, 'mit ✎ setzt ein Klick keinen Schlag');
    await clickLane(0.5);
    assert.equal(await hits(), 1, 'mit ✎ löscht ein Klick den Schlag nicht');
    await clickLane(0.7);
    await page.click('.sound-edit');
    await clickLane(0.5);
    assert.equal(await hits(), 2, 'nach dem Bearbeiten hat ein Klick etwas verändert');

    await page.click('.sound-clear');
    assert.equal(await hits(), 2, 'ein einziger Klick auf ✕ löscht schon');
    assert.equal(await text(page, '.sound-clear'), '2 weg?');
    await page.click('.sound-clear');
    assert.equal(await hits(), 0);
    await ctrl(page, 'z');
    assert.equal(await hits(), 2, 'Rückgängig holt die Schläge nicht zurück');

    // Einklappen beendet das Bearbeiten.
    await page.click('.sound-edit');
    await press(page, '▼ Sounds', '.sound-head');
    await press(page, '► Sounds', '.sound-head');
    assert.equal(await page.$('.sound-edit.on'), null);
  },

  'Alter Song mit Emojis lädt und bleibt vollständig': async (page) => {
    const recolor = async (n) => {
      await page.click('#library .card[data-id="groove"] canvas');
      await page.waitForSelector('#editor .ed-badge');
      await scrolled(page); // sonst rutscht der Knopf unter der Maus weg
      await page.click('.ed-badge');
      await page.click(`.ed-looks .swatch:nth-child(${n})`);
      await wait(600); // gespeichert wird kurz danach
    };
    await recolor(1); // einmal speichern, damit der Song in der heutigen Form vorliegt
    // So sahen Songs aus, als Bausteine noch ein Emoji hatten. Selbst getippte Namen bleiben, wie sie sind.
    const old = await page.evaluate(() => {
      const { current } = JSON.parse(localStorage.getItem('webaudiotool.songs.v1'));
      const key = 'webaudiotool.song.' + current;
      const song = JSON.parse(localStorage.getItem(key));
      for (const b of Object.values(song.bausteine)) b.symbol = '\u{1F941}';
      song.bausteine.bumm.name = 'Bumm \u{1F525}';
      // Beim Verlassen speichert die Seite selbst noch einmal, deshalb erst danach hineinschreiben.
      window.addEventListener('pagehide', () => localStorage.setItem(key, JSON.stringify(song)));
      return song;
    });
    await page.reload();
    await page.waitForSelector('#library .card[data-id="bumm"]');
    assert.equal(await text(page, '#library .card[data-id="bumm"] .card-name'), 'Bumm \u{1F525}');
    assert.ok(!(await text(page, 'body')).includes('\u{1F941}'), 'das alte Emoji ist noch zu sehen');
    await hears(page, 'alter Song', () => page.click('#play'));
    await page.click('#play');
    await recolor(7);
    const now = await page.evaluate(() => JSON.parse(localStorage.getItem(
      'webaudiotool.song.' + JSON.parse(localStorage.getItem('webaudiotool.songs.v1')).current)));
    assert.notEqual(now.bausteine.groove.color, old.bausteine.groove.color, 'die neue Farbe ist nicht gespeichert');
    now.bausteine.groove.color = old.bausteine.groove.color;
    assert.ok(isDeepStrictEqual(now.bausteine, old.bausteine), 'die Bausteine haben sich verändert');
    assert.ok(isDeepStrictEqual(now.clips, old.clips), 'die Zeitleiste hat sich verändert');
  },

  'Der Song wächst mit, ohne dass man eine Länge einstellt': async (page) => {
    // Ein Song, wie er bisher gespeichert wurde: 64 Takte, bei 240 BPM sind das 64 Sekunden.
    await page.evaluate(() => {
      const { current } = JSON.parse(localStorage.getItem('webaudiotool.songs.v1'));
      localStorage.setItem(`webaudiotool.song.${current}`, JSON.stringify({
        tempo: 240, songBars: 64, nextId: 2, sections: [{ name: 'Intro', from: 0, to: 8 }], tracks: [{ id: 'e1', name: 'Ebene 1' }],
        free: { kick: [0, 1023] }, bausteine: { a: { name: 'A', color: '#ff4d6d', steps: 64, pattern: { kick: [1] } } },
        clips: [{ track: 'e1', baustein: 'a', start: 0 }, { track: 'e1', baustein: 'a', start: 240 }],
      }));
    });
    await page.reload();
    await page.waitForSelector('#sound-list .card');
    const old = await savedOnce(page);
    const box = await (await page.$('#timeline')).boundingBox();
    const row = await (await page.$('.track-head[data-id="e1"]')).boundingBox();
    const y = row.y + row.height / 2;
    const drag = async (from, to, bars) => {
      const x = (bar) => box.x + (bar / bars) * box.width;
      await page.mouse.move(x(from), y);
      await page.mouse.down();
      await page.mouse.move(x(to), y, { steps: 5 });
      await page.mouse.up();
    };
    const zoomOut = async () => {
      await page.keyboard.press('Home');
      for (let i = 0; i < 12; i++) await page.keyboard.press('-');
    };

    // Beim Öffnen sieht alles aus wie vorher: 64 Takte in der Breite. Der hintere Baustein liegt bei Takt 60.
    await drag(62, 58, 64);
    let now = await saved(page);
    assert.deepEqual(now, { ...now, songBars: 64, sections: old.sections, free: old.free }, 'am alten Song hat sich mehr geändert');
    assert.deepEqual(now.clips.map((c) => c.start), [0, 224]);

    // Ganz herausgezoomt sind es doppelt so viele, und dahinter kann man bauen.
    await zoomOut();
    await drag(58, 102, 128);
    now = await saved(page);
    assert.deepEqual(now.clips.map((c) => c.start), [0, 400], 'hinter Takt 64 lässt sich nichts ablegen');
    assert.equal(now.songBars, 104);
    assert.deepEqual(now.free, old.free);

    // Jetzt ist wieder neuer Platz dahinter: 104 + 64 Takte.
    await zoomOut();
    await drag(102, 162, 168);
    now = await saved(page);
    assert.deepEqual(now.clips.map((c) => c.start), [0, 640]);
    assert.equal(now.songBars, 168);

    // Dort spielt es auch.
    await page.keyboard.press('0');
    await page.mouse.click(box.x + (159.5 / 168) * box.width, box.y + 40);
    await hears(page, 'Baustein hinter der alten Grenze', () => page.click('#play'));
    await page.click('#play');

    // Auch nach dem Neuladen. Strg+Z geht zurück, dann ist auch der Song wieder kürzer.
    await ctrl(page, 'z');
    assert.equal((await saved(page)).songBars, 104);
    await ctrl(page, 'y');
    await saved(page);
    await page.reload();
    await page.waitForSelector('#sound-list .card');
    await drag(162, 2 + 4, 168);
    now = await saved(page);
    assert.deepEqual(now.clips.map((c) => c.start), [0, 16]);
    assert.equal(now.songBars, 64, 'der Song wird nicht wieder kürzer');
  },

  'Der Song hört am Ende auf, nicht erst hinter dem freien Platz': async (page) => {
    await page.evaluate(() => {
      const { current } = JSON.parse(localStorage.getItem('webaudiotool.songs.v1'));
      localStorage.setItem(`webaudiotool.song.${current}`, JSON.stringify({
        tempo: 240, songBars: 2, nextId: 2, sections: [], tracks: [{ id: 'e1', name: 'Ebene 1' }], free: {},
        bausteine: { a: { name: 'A', color: '#ff4d6d', steps: 16, pattern: { kick: [1] } } }, clips: [{ track: 'e1', baustein: 'a', start: 0 }],
      }));
    });
    await page.reload();
    await page.waitForSelector('#sound-list .card');
    const label = await text(page, '#play');
    await page.click('#play');
    await page.waitForFunction((l) => document.querySelector('#play').textContent !== l, {}, label);
    await page.waitForFunction((l) => document.querySelector('#play').textContent === l, { timeout: 5000 }, label);
  },

  'Song exportieren und importieren': async (page) => {
    // Den Download abfangen: createObjectURL bekommt die fertige Datei.
    await page.evaluate(() => {
      const make = URL.createObjectURL;
      URL.createObjectURL = (blob) => { window.exported = blob.text(); return make.call(URL, blob); };
    });
    await page.click('#song-btn');
    const songs = await page.$$eval('#song-list > *', (all) => all.length);
    await page.click('#song-export');
    await page.waitForFunction(() => window.exported);
    const dir = await mkdtemp(join(tmpdir(), 'wat-'));
    try {
      const file = join(dir, 'Mein Song.webaudiotool.json');
      await writeFile(file, await page.evaluate(() => window.exported));
      await (await page.$('#song-file')).uploadFile(file);
      await page.waitForFunction(() => document.querySelector('#song-msg').textContent.includes('importiert'));
    } finally { await rm(dir, { recursive: true }); }
    assert.equal(await page.$$eval('#song-list > *', (all) => all.length), songs + 1, 'der importierte Song fehlt in der Liste');
  },

  'Effekt-Kurven auf einer Ebene malen, ändern und löschen': async (page) => {
    await page.evaluate(() => {
      const { current } = JSON.parse(localStorage.getItem('webaudiotool.songs.v1'));
      const kick = { steps: 64, instruments: ['kick'], pattern: { kick: Array.from({ length: 64 }, (_, i) => (i % 4 ? 0 : 1)) } };
      const song = JSON.stringify({
        tempo: 150, songBars: 16, nextId: 3, sections: [], tracks: [{ id: 'e1', name: 'Ebene 1' }, { id: 'e2', name: 'Ebene 2' }],
        bausteine: { a: { name: 'Oben', color: '#ff4d6d', ...kick }, b: { name: 'Unten', color: '#4dabf7', ...kick } },
        clips: [0, 16, 32, 48].flatMap((start) => [{ track: 'e1', baustein: 'a', start }, { track: 'e2', baustein: 'b', start }]),
      });
      window.addEventListener('pagehide', () => localStorage.setItem(`webaudiotool.song.${current}`, song), { once: true });
    });
    await page.reload();
    await page.waitForSelector('#sound-list .card');
    const before = await savedOnce(page);
    const fx = (id) => page.click(`.track-head[data-id="${id}"] .track-fx`);
    const track = async (i = 0) => (await saved(page)).tracks[i];
    const lane = '.track-lane[data-lane="e1"]';
    // Stelle in der Spur: Takt (ab 0) und Höhe (0 = unten, 1 = oben).
    const at = (bar, level) => page.evaluate((sel, b, v) => {
      const c = document.querySelector('#timeline').getBoundingClientRect(), h = document.querySelector(sel).getBoundingClientRect();
      const bars = Number(window.barsShown || 64);
      return [c.left + (b / bars) * c.width, h.bottom - 9 - v * (h.height - 18)];
    }, lane, bar, level);
    const fits = () => page.evaluate(() => Math.abs(document.querySelector('#timeline').getBoundingClientRect().bottom - document.querySelector('.sound-head').getBoundingClientRect().bottom) < 2);
    const drag = async (from, ...to) => {
      await page.mouse.move(...await at(...from));
      await page.mouse.down();
      for (const p of to) await page.mouse.move(...await at(...p), { steps: 12 });
      await page.mouse.up();
    };
    // Wie viele Punkte dieser Farbe sind in der Ebene (nicht in der Spur) zu sehen?
    const line = (rgb) => page.$eval('#timeline', (c, want) => {
      const k = c.width / c.getBoundingClientRect().width;
      const d = c.getContext('2d').getImageData(0, 108 * k, c.width, 40 * k).data;
      let n = 0;
      for (let i = 0; i < d.length; i += 4) if (want.every((v, j) => Math.abs(d[i + j] - v) < 25)) n++;
      return n;
    }, rgb);
    // Der Song ist 16 Takte lang, gezeigt wird genau er.
    await page.evaluate(() => { window.barsShown = 16; });
    assert.equal((await saved(page)).songBars, 16);

    // Aufklappen allein ändert nichts am Klang, und die zweite Ebene rutscht passend nach unten.
    await fx('e1');
    await page.waitForSelector(lane);
    assert.ok(await fits(), 'Kopf und Zeitleiste enden nicht auf gleicher Höhe');
    const { tracks, ...rest } = await saved(page), { tracks: _, ...restBefore } = before;
    assert.deepEqual(rest, restBefore, 'Aufklappen hat den Song verändert');
    assert.deepEqual(tracks[0], { id: 'e1', name: 'Ebene 1', fxLane: 'filter' });

    // Volume malen: ab Takt 5 bis 9 ausblenden. Bausteine bleiben liegen, nichts wird ausgewählt.
    await page.select(`${lane} .lane-pick`, 'volume');
    await drag([4, 1], [8, 0]);
    let points = (await track()).fxCurves.volume;
    const value = (pts, step) => page.evaluate(async (p, s) => (await import('./js/live-fx.js')).curveAt(p, s), pts, step);
    assert.equal(points[0][0], 0);
    assert.ok(await value(points, 32) === 1 && await value(points, 128) === 0, `Kurve: ${JSON.stringify(points)}`);
    assert.ok(Math.abs(await value(points, 96) - 0.5) < 0.1, `in der Mitte: ${JSON.stringify(points)}`);
    assert.ok(points.length < 8, `${points.length} Punkte für einen geraden Strich`);
    assert.deepEqual((await saved(page)).clips, before.clips, 'beim Malen haben sich Bausteine bewegt');
    assert.ok(await page.$eval('#selbar', (el) => el.hidden), 'beim Malen wurde etwas ausgewählt');

    // Undo und Redo.
    await ctrl(page, 'z');
    assert.equal((await track()).fxCurves, undefined, 'Undo nimmt den Strich nicht zurück');
    await ctrl(page, 'y');
    assert.deepEqual((await track()).fxCurves.volume, points);

    // Ein Klick setzt genau einen Punkt auf einen Takt, er lässt sich ziehen und mit Doppelklick löschen.
    await page.select(`${lane} .lane-pick`, 'filter');
    await page.mouse.click(...await at(8.02, 0));
    points = (await track()).fxCurves.filter;
    assert.deepEqual(points, [[0, 0], [128, -1], [256, 0]]);
    await wait(500); // sonst zählt der nächste Klick als Doppelklick
    await drag([8, 0], [12, 0.25]);
    points = (await track()).fxCurves.filter;
    assert.equal(points.length, 3);
    assert.ok(points[1][0] === 192 && Math.abs(points[1][1] + 0.5) < 0.05, `gezogen: ${JSON.stringify(points)}`);
    await wait(500);
    await page.mouse.click(...await at(12, 0.25), { count: 2 });
    assert.deepEqual(Object.keys((await track()).fxCurves), ['volume'], 'der gelöschte Punkt hinterlässt eine leere Kurve');
    await page.mouse.click(...await at(8, 0));
    await page.click(`${lane} .lane-del`);
    assert.deepEqual(Object.keys((await track()).fxCurves), ['volume'], '„Kurve löschen“ geht nicht');

    // Fester Wert über den Regler.
    await page.select(`${lane} .lane-pick`, 'room');
    await page.$eval(`${lane} input`, (el) => { el.value = 40; el.dispatchEvent(new Event('input', { bubbles: true })); });
    assert.deepEqual((await track()).fx, { room: 0.4 });

    // Zugeklappt liegt die Kurve als Linie über den Bausteinen, eingeklappt nicht. Nach dem Neuladen ist alles noch da.
    const volume = [0xff, 0xb8, 0x4d];
    const open = await line(volume);
    await fx('e1');
    await wait(100);
    assert.equal(await page.$(lane), null);
    assert.ok(await fits());
    assert.ok(await line(volume) > open + 200, `keine Linie über den Bausteinen: ${open}, ${await line(volume)}`);
    const kept = await track();
    await page.reload();
    await page.waitForSelector('#sound-list .card');
    assert.deepEqual(await track(), kept);
    assert.ok(await page.$eval('.track-head[data-id="e1"]', (el) => el.classList.contains('has-fx')));
    await page.click('.track-head[data-id="e1"] .track-fold');
    assert.ok(await fits());
    await page.hover('.track-head[data-id="e1"]');
    await fx('e1');
    assert.ok(await page.$(lane), 'FX klappt eine eingeklappte Ebene nicht auf');
    assert.equal((await track()).closed, undefined);

    // Unter der Spur trifft die Maus noch die richtige Ebene.
    const [x, y] = await page.$eval('.track-head[data-id="e2"]', (el) => { const r = el.getBoundingClientRect(); return [r.right + 60, r.top + 38]; });
    await page.mouse.click(x, y);
    assert.ok((await text(page, '#sel-info')).includes('Unten'));
  },

  'Menü am Kurvenpunkt: auf Ebenen, im Baustein und im Sound-Labor': async (page) => {
    const before = await saved(page), { id } = before.tracks[0], end = before.songBars * 16;
    const start = [[0, 0.5], [60, 0.6], [120, 1], [280, 0.9], [320, 0.95], [400, 0.2]];
    assert.ok(end >= 400, 'der Beispiel-Song ist zu kurz für diesen Test');
    await page.evaluate((track, points) => {
      const key = `webaudiotool.song.${JSON.parse(localStorage.getItem('webaudiotool.songs.v1')).current}`;
      const song = JSON.parse(localStorage.getItem(key));
      Object.assign(song.tracks.find((t) => t.id === track), { fxLane: 'volume', fxCurves: { volume: points } });
      window.addEventListener('pagehide', () => localStorage.setItem(key, JSON.stringify(song)), { once: true });
    }, id, start);
    await page.reload();
    await page.waitForSelector('.track-lane');
    const curve = async () => (await saved(page)).tracks[0].fxCurves?.volume;
    const at = (step, v) => page.evaluate((sel, part, level) => {
      const c = document.querySelector('#timeline').getBoundingClientRect(), h = document.querySelector(sel).getBoundingClientRect();
      return [c.left + part * c.width, h.bottom - 9 - level * (h.height - 18)];
    }, `.track-lane[data-lane="${id}"]`, step / end, v);
    const menu = () => page.$('.point-menu');
    const item = (side, label) => press(page, label, `.point-menu [data-side="${side}"]`);
    const undo = async () => { await ctrl(page, 'z'); assert.deepEqual(await curve(), start, 'Undo holt die Kurve nicht zurück'); };

    // Linksklick: rechts alles weg, danach bleibt es bei 100 %. Nur Öffnen ändert nichts.
    await page.mouse.click(...await at(120, 1));
    assert.ok((await text(page, '.point-title')).startsWith('Volume 100 %'), await text(page, '.point-title'));
    assert.deepEqual(await curve(), start);
    await item('Rechts', 'Alles löschen');
    assert.deepEqual(await curve(), start.slice(0, 3));
    assert.equal(await menu(), null, 'das Menü bleibt offen');
    await undo();

    // Rechtsklick geht genauso. Links alles weg: bis dahin dieselbe Höhe.
    await wait(450);
    await page.mouse.click(...await at(280, 0.9), { button: 'right' });
    await item('Links', 'Alles löschen');
    assert.deepEqual(await curve(), [[0, 0.9], ...start.slice(3)]);
    await undo();

    // Sprung und Bogen zum Nachbarn, Höhe, ganzer Takt.
    const act = async (step, v, ...how) => {
      await wait(450);
      await page.mouse.click(...await at(step, v), { button: 'right' });
      if (how.length > 1) await item(...how); else await press(page, how[0], '.point-menu');
      const now = await curve();
      await undo();
      return now;
    };
    assert.deepEqual(await act(120, 1, 'Links', 'Sprung'), [...start.slice(0, 2), [119, 0.6], ...start.slice(2)]);
    const bow = await act(320, 0.95, 'Rechts', 'Erst langsam');
    assert.equal(bow.length, start.length + 7);
    assert.ok(bow.find(([s]) => s === 360)[1] > 0.7, `kein Bogen: ${JSON.stringify(bow)}`);
    assert.equal((await act(280, 0.9, '100 %'))[3][1], 1);
    assert.equal((await act(280, 0.9, 'Wie rechts'))[3][1], 0.95);
    assert.equal((await act(280, 0.9, 'Auf ganzen Takt'))[3][0], 288);
    assert.equal((await act(280, 0.9, 'Punkt löschen')).length, start.length - 1);

    // Escape und daneben klicken schließen nur. Doppelklick löscht weiter sofort, und Ziehen öffnet kein Menü.
    await wait(450);
    await page.mouse.click(...await at(280, 0.9));
    await page.keyboard.press('Escape');
    assert.equal(await menu(), null);
    assert.deepEqual(await curve(), start);
    await wait(450);
    await page.mouse.click(...await at(280, 0.9), { count: 2 });
    assert.equal((await curve()).length, start.length - 1);
    assert.equal(await menu(), null, 'nach dem Doppelklick steht das Menü noch da');
    await undo();
    await wait(450);
    await page.mouse.move(...await at(280, 0.9));
    await page.mouse.down();
    await page.mouse.move(...await at(280, 0.3), { steps: 5 });
    await page.mouse.up();
    assert.equal(await menu(), null, 'nach dem Ziehen geht ein Menü auf');

    // Im Baustein dasselbe. Escape schließt dort nicht den Baustein.
    await press(page, 'Neuer Baustein', '#library');
    await addSound(page, 'Kick');
    await scrolled(page);
    await page.click('.ed-drums .ed-row:nth-child(2) .cell:nth-child(2)');
    await page.click('.ed-fx');
    await scrolled(page);
    await page.click('[data-fx="volume"] .fx-curve-btn');
    await press(page, 'Rauf + runter', '.fx-curve-side');
    const dot = async (sel, n) => {
      await page.$eval(sel, (el) => el.scrollIntoView({ block: 'center' }));
      await scrolled(page);
      const box = await (await page.$(`${sel} .fx-curve-dot:nth-of-type(${n})`)).boundingBox();
      return [box.x + box.width / 2, box.y + box.height / 2];
    };
    const volume = async () => (await savedBaustein(page)).fxCurves.volume, hill = await volume(), [, [mid], [steps]] = hill;
    await page.mouse.click(...await dot('.fx-panel .fx-curve', 2));
    await page.waitForSelector('.point-menu');
    await page.keyboard.press('Escape');
    assert.equal(await menu(), null);
    assert.ok(await page.$('.fx-panel .fx-curve'), 'Escape schließt auch den Baustein');
    await wait(450);
    await page.mouse.click(...await dot('.fx-panel .fx-curve', 2), { button: 'right' });
    await item('Rechts', 'Alles löschen');
    assert.deepEqual(await volume(), [[0, 0], [mid, 1], [steps, 1]]);
    await ctrl(page, 'z');
    assert.deepEqual(await volume(), hill);

    // Im Sound-Labor liegt das Menü über dem Fenster und ist zu bedienen.
    await page.reload();
    await page.waitForSelector('#sound-list .card');
    await page.click('#sound-list .sound-lab');
    await page.waitForSelector('#lab[open] .lab-empty');
    await page.click('.lab-fx[data-id=robot] .lab-add');
    await page.click('.lab-card .lab-curve[data-key=a]');
    await press(page, 'Wird mehr', '.lab-lane');
    await page.waitForFunction(() => document.querySelector('.lab-lane .fx-curve-plot').offsetWidth > 0);
    await page.mouse.click(...await dot('.lab-lane .fx-curve', 1), { button: 'right' });
    await item('Rechts', 'Alles löschen');
    const tops = await page.$$eval('.lab-lane .fx-curve-dot', (all) => all.map((d) => d.getAttribute('cy')));
    assert.ok(tops.length === 2 && tops[0] === tops[1], `im Labor nicht gerade: ${tops}`);
    assert.ok(await page.$('#lab[open]'), 'das Labor ist zugegangen');
  },

  'Effekte einer Ebene sind beim Abspielen, in der Auswahl und im Export zu hören': async (page) => {
    const got = await page.evaluate(async () => {
      const { Player } = await import('./js/player.js');
      const { Sound } = await import('./js/sounds.js');
      const { bounceSong } = await import('./js/bounce.js');
      const { fxPath } = await import('./js/live-fx.js');
      const data = await import('./js/data.js');
      const name = data.importSong(JSON.stringify({
        tempo: 120, songBars: 64, nextId: 9, sections: [],
        tracks: [{ id: 'e1', name: 'Ebene 1', fx: { drive: 0.2 }, fxCurves: { volume: [[64, 1], [128, 0], ['kaputt', 1]], quatsch: [[0, 1]] }, fxLane: 'gibt es nicht' }, { id: 'e2', name: 'Ebene 2' }],
        bausteine: {
          a: { name: 'A', color: '#ff4d6d', steps: 16, pattern: { kick: [1] } },
          b: { name: 'B', color: '#4d6dff', steps: 16, notes: [{ sound: 'sub', p: 0, s: 0, len: 128 }] },
          c: { name: 'C', color: '#6dff4d', steps: 16, pattern: { snare: [1] } },
        },
        // Kick auf jedem Takt, in Takt 9 bis 16 dazu eine Snare auf der anderen Ebene.
        clips: [...Array.from({ length: 12 }, (_, i) => ({ track: 'e1', baustein: 'a', start: i * 4 })), ...Array.from({ length: 4 }, (_, i) => ({ track: 'e2', baustein: 'c', start: 34 + i * 4 }))],
      }), 'Test');
      const song = data.loadSong(name);
      const tracks = structuredClone(song.tracks);
      // Was der Player an einem Step an den Klang schickt: Werte zu Beginn.
      const at = (step, mode, prepare = () => {}) => {
        const out = [];
        const player = new Player({ play: (id, t, g, tune, fx) => out.push([id, fx ? fxPath(fx, 1)[0].volume : 1, fx?.drive || 0]) }, song);
        player.mode = mode;
        prepare(player);
        player._schedule(step, 0);
        return out;
      };
      const planned = [at(0, 'song'), at(96, 'song'), at(136, 'song'),
        at(0, 'clips', (p) => { p.clipLoop = p._clipLoop([song.clips[6]]); }), at(96, 'song', (p) => { p.solo = 'e1'; })];
      // Ein langer Ton wird während des Klangs leiser.
      const sound = new Sound();
      const measure = async (clips) => {
        const { sides, rate } = await bounceSong({ ...song, clips }, sound);
        return (from, to) => sides[0].slice(from * rate, to * rate).reduce((m, v) => Math.max(m, Math.abs(v)), 0);
      };
      const kicks = await measure(song.clips);
      const tone = await measure([{ track: 'e1', baustein: 'b', start: 16 }]);
      return { tracks, planned, kicks: [0, 4, 6, 7, 9].map((bar) => kicks(bar * 2, bar * 2 + 0.3)), snare: kicks(17, 17.3), tone: [tone(8.5, 9), tone(12, 12.5), tone(15, 15.5)] };
    });
    assert.deepEqual(got.tracks, [{ id: 'e1', name: 'Ebene 1', fx: { drive: 0.2 }, fxCurves: { volume: [[0, 1], [64, 1], [128, 0]] } }, { id: 'e2', name: 'Ebene 2' }]);
    assert.deepEqual(got.planned, [[['kick', 1, 0.2]], [['kick', 0.5, 0.2]], [['snare', 1, 0]], [['kick', 0.5, 0.2]], [['kick', 0.5, 0.2]]]);
    const [first, last, half, less, gone] = got.kicks;
    assert.ok(first > 0.3 && last > first * 0.8 && half < last * 0.8 && less < half * 0.8 && gone < 0.001, `Kicks: ${got.kicks}`);
    assert.ok(got.snare > 0.1, 'die andere Ebene wird mit leiser');
    assert.ok(got.tone[1] < got.tone[0] * 0.8 && got.tone[2] < got.tone[1] * 0.6, `langer Ton: ${got.tone}`);
  },

  'Effekt-Kurve über den ganzen Track malen, sie gilt für alle Ebenen': async (page) => {
    await page.evaluate(() => {
      const { current } = JSON.parse(localStorage.getItem('webaudiotool.songs.v1'));
      const song = JSON.stringify({
        tempo: 120, songBars: 16, nextId: 3, sections: [], free: { hat: [0, 128] },
        tracks: [{ id: 'e1', name: 'Ebene 1', fx: { filter: -0.2 } }, { id: 'e2', name: 'Ebene 2' }],
        bausteine: { a: { name: 'A', color: '#ff4d6d', steps: 16, pattern: { kick: [1] } }, b: { name: 'B', color: '#4dabf7', steps: 16, pattern: { snare: [1] } } },
        clips: Array.from({ length: 16 }, (_, i) => [{ track: 'e1', baustein: 'a', start: i * 4 }, { track: 'e2', baustein: 'b', start: i * 4 }]).flat(),
      });
      window.addEventListener('pagehide', () => localStorage.setItem(`webaudiotool.song.${current}`, song), { once: true });
    });
    await page.reload();
    await page.waitForSelector('#sound-list .card');
    const before = await savedOnce(page), lane = '.track-lane[data-lane="song"]';
    assert.equal(before.songFx, undefined, 'ohne Effekte steht etwas im Song');
    const at = (bar, level) => page.evaluate((sel, b, v) => {
      const c = document.querySelector('#timeline').getBoundingClientRect(), h = document.querySelector(sel).getBoundingClientRect();
      return [c.left + (b / 16) * c.width, h.bottom - 9 - v * (h.height - 18)];
    }, lane, bar, level);
    const fits = () => page.evaluate(() => Math.abs(document.querySelector('#timeline').getBoundingClientRect().bottom - document.querySelector('.sound-head').getBoundingClientRect().bottom) < 2);
    assert.ok(await fits(), 'Kopf und Zeitleiste enden nicht auf gleicher Höhe');

    // Klick in die Zeile klappt die Spur auf. Filter ist vorgewählt, mit Volume wird ab Takt 5 bis 9 ausgeblendet.
    const row = await (await page.$('.song-fx-head')).boundingBox();
    await page.mouse.click(row.x + row.width + 200, row.y + row.height / 2);
    await page.waitForSelector(lane);
    assert.ok(await fits());
    await page.select(`${lane} .lane-pick`, 'volume');
    await page.mouse.move(...await at(4, 1));
    await page.mouse.down();
    await page.mouse.move(...await at(8, 0), { steps: 12 });
    await page.mouse.up();
    const song = await saved(page), { volume } = song.songFx.fxCurves;
    assert.ok([[64, 1], [128, 0]].every((p) => volume.some((q) => isDeepStrictEqual(p, q))), JSON.stringify(volume));
    assert.deepEqual([song.clips, song.tracks], [before.clips, before.tracks], 'an den Ebenen hat sich etwas geändert');
    await ctrl(page, 'z');
    assert.equal((await saved(page)).songFx.fxCurves, undefined, 'Undo nimmt den Strich nicht zurück');
    await ctrl(page, 'y');
    assert.deepEqual((await saved(page)).songFx.fxCurves.volume, volume);

    // Zugeklappt bleibt der Effekt an, auch nach dem Neuladen. Darunter trifft die Maus die richtige Ebene.
    await page.click('.song-fx-head .track-fx');
    assert.equal(await page.$(lane), null);
    assert.ok(await fits());
    await saved(page);
    await page.reload();
    await page.waitForSelector('#sound-list .card');
    assert.deepEqual((await saved(page)).songFx, { fxCurves: { volume } });
    assert.ok(await page.$('.song-fx-head.has-fx'));
    const [x, y] = await page.$eval('.track-head[data-id="e2"]', (el) => { const r = el.getBoundingClientRect(); return [r.right + 20, r.top + 38]; });
    await page.mouse.click(x, y);
    assert.ok((await text(page, '#sel-info')).includes('B'));

    const got = await page.evaluate(async () => {
      const { Player } = await import('./js/player.js');
      const { Sound } = await import('./js/sounds.js');
      const { bounceSong } = await import('./js/bounce.js');
      const { onlyBaustein, songFeedback } = await import('./js/feedback.js');
      const { fxPath } = await import('./js/live-fx.js');
      const song = (await import('./js/data.js')).loadSong();
      const at = (step, mode = 'song', prepare = () => {}) => {
        const out = [], player = new Player({ play: (id, t, g, tune, fx) => { const p = fx && fxPath(fx, 0.01)[0]; out.push([id, p ? Math.round(p.volume * 10) / 10 : 1, fx?.filter || 0]); } }, song);
        player.mode = mode;
        prepare(player);
        player._schedule(step, 0);
        return out.sort();
      };
      const planned = [at(0), at(96), at(128), at(96, 'song', (p) => { p.solo = 'e2'; }), at(0, 'clips', (p) => { p.clipLoop = p._clipLoop(song.clips.filter((c) => c.start === 24)); }),
        at(0, 'baustein', (p) => { p.bausteinId = 'a'; })];
      const sound = new Sound(), { dry, rate } = await bounceSong(song, sound);
      const peak = (bar) => dry[0].slice(bar * 2 * rate, (bar * 2 + 0.3) * rate).reduce((m, v) => Math.max(m, Math.abs(v)), 0);
      const { text } = await songFeedback(song, sound, { onProgress() {}, stopped: () => false });
      return { planned, peaks: [0, 6, 7].map(peak), alone: onlyBaustein(song, 'a').songFx, text: text.slice(0, text.indexOf('## Bausteine')) };
    });
    assert.deepEqual(got.planned, [
      [['hat', 1, 0], ['kick', 1, -0.2], ['snare', 1, 0]], [['kick', 0.5, -0.2], ['snare', 0.5, 0]], [['hat', 0, 0], ['kick', 0, -0.2], ['snare', 0, 0]],
      [['snare', 0.5, 0]], [['kick', 0.5, -0.2], ['snare', 0.5, 0]], [['kick', 1, 0]],
    ]);
    assert.ok(got.peaks[0] > 0.3 && got.peaks[1] < got.peaks[0] * 0.65 && got.peaks[2] < got.peaks[0] * 0.4, `Export: ${got.peaks}`);
    assert.equal(got.alone, undefined, 'ein einzelner Baustein nimmt die Kurve vom ganzen Track mit');
    assert.ok(got.text.includes('### Ganzer Track') && got.text.includes('Volume-Kurve: 1 = 100 %'), got.text);
  },

  'Ebenen und ganzer Track bieten dieselben Effekte an wie der Baustein': async (page) => {
    const load = (songFx) => page.evaluate((whole) => {
      const { current } = JSON.parse(localStorage.getItem('webaudiotool.songs.v1'));
      const song = JSON.stringify({
        tempo: 150, songBars: 8, nextId: 3, sections: [], tracks: [{ id: 'e1', name: 'Ebene 1' }, { id: 'e2', name: 'Ebene 2' }], songFx: whole,
        bausteine: { a: { name: 'A', color: '#ff4d6d', steps: 16, pattern: { snare: [1] } } },
        clips: Array.from({ length: 8 }, (_, i) => ({ track: 'e1', baustein: 'a', start: i * 4 })),
      });
      window.addEventListener('pagehide', () => localStorage.setItem(`webaudiotool.song.${current}`, song), { once: true });
    }, songFx);
    await load();
    await page.reload();
    await page.waitForSelector('#sound-list .card');
    await savedOnce(page);
    const shelf = await page.evaluate(async () => (await import('./js/lab-fx.js')).LAB_FX.map((e) => e.name));
    const options = (sel) => page.$$eval(`${sel} .lane-pick option`, (all) => all.map((o) => o.textContent));
    await page.click('.track-head[data-id="e1"] .track-fx');
    await page.click('.song-fx-head .track-fx');
    const lane = '.track-lane[data-lane="e1"]';
    for (const sel of [lane, '.track-lane[data-lane="song"]']) assert.deepEqual(await options(sel), [...shelf, 'Volume']);

    // Beide Regler passen in die Spur, und was man einstellt, steht im Song.
    await page.select(`${lane} .lane-pick`, 'stutter');
    const fits = await page.$eval(lane, (el) => { const r = el.getBoundingClientRect(); return [...el.children].every((c) => { const x = c.getBoundingClientRect(); return x.top >= r.top && x.bottom <= r.bottom + 0.5 && x.right <= r.right; }); });
    assert.ok(fits, 'die Regler ragen aus der Spur');
    const turn = (nth, v) => page.$$eval(`${lane} input`, (all, i, value) => { all[i].value = value; all[i].dispatchEvent(new Event('input')); all[i].dispatchEvent(new Event('change')); }, nth, v);
    await turn(0, '30');
    await turn(1, '100');
    assert.deepEqual(await page.$$eval(`${lane} output`, (all) => all.map((o) => o.textContent)), ['3×', 'Abstand: 1 Beat']);
    const t = (await saved(page)).tracks[0];
    assert.deepEqual([t.fx, t.fxB], [{ stutter: 0.3 }, { stutter: 1 }]);
    await page.reload();
    await page.waitForSelector('#sound-list .card');
    assert.deepEqual((await saved(page)).tracks[0], t, 'nach dem Neuladen anders');
    assert.ok(await page.$('.track-head[data-id="e1"].has-fx'));
    await hears(page, 'Song mit Stottern auf der Ebene', () => page.click('#play'));
  },

  'Ausgerechnete Effekte auf Ebenen: Kurve, zweite Ebene, Sound-Ebene, Export': async (page) => {
    const got = await page.evaluate(async () => {
      const [D, { bounceSong }, { Sound }, { Prints }, { songFeedback }, { PRINTED_FX }] = await Promise.all(['data', 'bounce', 'sounds', 'prints', 'feedback', 'layer-fx'].map((f) => import(`./js/${f}.js`)));
      // Eine Snare am Anfang jedes Takts von 1,6 Sekunden. Rückwärts sitzt sie am Ende.
      const make = (edit) => {
        const raw = {
          tempo: 150, songBars: 4, nextId: 9, sections: [], free: {}, tracks: [{ id: 'e1', name: 'Ebene 1' }, { id: 'e2', name: 'Ebene 2' }],
          bausteine: { a: { name: 'A', color: '#ff4d6d', steps: 16, pattern: { snare: [1] } } },
          clips: Array.from({ length: 4 }, (_, i) => ({ track: 'e1', baustein: 'a', start: i * 4 })),
        };
        edit(raw);
        return D.loadSong(D.importSong(JSON.stringify(raw), 'Test'));
      };
      const play = async (edit) => {
        const song = make(edit), s = new Sound();
        s.tempo = song.tempo;
        s.prints = new Prints(s);
        const { dry: [d] = [], rate, silent } = await bounceSong(song, s);
        if (silent) return { song, s, known: 0, bars: [], whole: 0 };
        const rms = (from, to) => { let sum = 0; for (let i = Math.round(from * rate); i < to * rate; i++) sum += (d[i] || 0) ** 2; return Math.sqrt(sum / ((to - from) * rate)); };
        return { song, s, known: s.prints.known.size, bars: [0, 1, 2, 3].map((b) => [rms(b * 1.6, b * 1.6 + 0.1), rms(b * 1.6 + 1.45, b * 1.6 + 1.58)]), whole: rms(0, 6.4) };
      };
      const where = ({ bars }) => bars.map(([a, b]) => (a > b * 3 ? 'vorne' : b > a * 3 ? 'hinten' : '?'));
      const dry = await play(() => {});
      const all = await play((r) => { r.tracks[0].fx = { reverse: 1 }; });
      const half = await play((r) => { r.tracks[0].fxCurves = { reverse: [[0, 0], [31, 0], [32, 1]] }; });
      const other = await play((r) => { r.tracks[1].fx = { reverse: 1 }; });
      const whole = await play((r) => { r.songFx = { fx: { reverse: 1 } }; r.clips.length = 2; r.free = { snare: [32, 48] }; });
      const cut = await play((r) => { r.tracks[0].fx = { reverse: 1 }; r.clips = [{ track: 'e1', baustein: 'a', start: 0, from: 8 }]; });
      const rise = await play((r) => { r.tracks[0].fxCurves = { eq: [[0, -1], [64, 1]] }; });
      const silent = [];
      for (const e of PRINTED_FX) { const x = await play((r) => { r.clips.length = 1; r.bausteine.a.pattern.snare = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1]; r.tracks[0].fx = { [e.key]: 0.6 }; }); if (!(x.whole > dry.whole * 0.05) || !x.known) silent.push(e.key); }
      const { text } = await songFeedback(half.song, half.s, { onProgress() {}, stopped: () => false });
      return { dry: where(dry), all: where(all), known: all.known, half: where(half), other: where(other), whole: where(whole), cut: cut.bars[0], rise: [rise.known, rise.whole / dry.whole], silent, text: text.slice(0, text.indexOf('## Bausteine')) };
    });
    assert.deepEqual(got.dry, Array(4).fill('vorne'));
    assert.deepEqual(got.all, Array(4).fill('hinten'));
    assert.equal(got.known, 1, 'viermal derselbe Klang wird mehrmals gerechnet');
    assert.deepEqual(got.half, ['vorne', 'vorne', 'hinten', 'hinten']);
    assert.deepEqual(got.other, Array(4).fill('vorne'), 'die andere Ebene wirkt mit');
    assert.deepEqual(got.whole, Array(4).fill('hinten'), 'ganzer Track mit Sound-Ebene');
    assert.ok(got.cut[1] < 0.001 && got.cut[0] < 0.01, `gekürzt: ${got.cut}`);
    assert.ok(got.rise[0] === 4 && got.rise[1] > 0.5 && got.rise[1] < 2, `EQ-Kurve: ${got.rise}`);
    assert.deepEqual(got.silent, [], 'ohne Klang');
    assert.ok(got.text.includes('Rückwärts-Kurve: 1 = aus') && got.text.includes('zählt der Kurvenwert am Anfang'), got.text);
  },

  'Ausgerechnete Effekte auf Ebenen im laufenden Song: ausschalten, ändern, kein Ruckeln': async (page) => {
    const log = await page.evaluate(async () => {
      const [{ Player }, D, { slotOf }] = await Promise.all(['player', 'data', 'layer-fx'].map((f) => import(`./js/${f}.js`)));
      const song = D.loadSong(D.importSong(JSON.stringify({
        tempo: 150, songBars: 8, nextId: 9, sections: [], tracks: [{ id: 'e1', name: '1', fx: { reverse: 1, room: 0.5 } }],
        bausteine: { a: { name: 'A', color: '#fff', steps: 16, volume: 0.5, pattern: { kick: Array(16).fill(1) } } }, clips: [{ track: 'e1', baustein: 'a', start: 0 }, { track: 'e1', baustein: 'a', start: 4 }],
      }), 'Test'));
      const log = [], score = { play: () => log.push('Schlag'), playNote() {}, silence: () => log.push('aus'), playPrint: (p, time, gain, fx) => log.push(`${p.key}@${Math.round(time * 10)}*${gain} ${Object.keys(fx).filter((k) => fx[k])}`) };
      const player = new Player(score, song), print = (key) => ({ key, seconds: 1.6, buffer: { duration: 3 } }), put = (key) => { song.layered = new Map(song.clips.map((c) => [slotOf(c, 0), print(key)])); };
      player.mode = 'song';
      let step = 0;
      const go = (n, name) => { log.push(name); for (let i = 0; i < n; i++, step++) player._schedule(step, step * player.secPerStep); };
      go(1, 'noch nicht gerechnet');
      put('x');
      go(3, 'fertig');
      put('y');
      go(2, 'geändert');
      delete song.tracks[0].fx;
      go(1, 'ausgeschaltet');
      return log;
    });
    assert.deepEqual(log, ['noch nicht gerechnet', 'Schlag', 'fertig', 'x@1*0.5 room', 'geändert', 'y@4*0.5 room', 'aus', 'ausgeschaltet', 'Schlag', 'aus']);
  },

  'Song als WAV exportieren': async (page) => {
    // Kurzer Song über mehrere Stücke des Exports hinweg: Kick auf jedem Takt, am Ende ein langer Ton mit Echo. Eine Ebene ist stumm.
    await page.evaluate(() => {
      const { current } = JSON.parse(localStorage.getItem('webaudiotool.songs.v1'));
      localStorage.setItem(`webaudiotool.song.${current}`, JSON.stringify({
        tempo: 120, songBars: 64, nextId: 9, sections: [], free: {},
        tracks: [{ id: 'e1', name: 'Ebene 1' }, { id: 'e2', name: 'Ebene 2', muted: true }],
        bausteine: {
          a: { name: 'A', color: '#ff4d6d', steps: 16, pattern: { kick: [1] } },
          b: { name: 'B', color: '#4d6dff', steps: 16, notes: [{ sound: 'sub', p: 0, s: 0, len: 16 }], fx: { echo: 0.5 } },
          c: { name: 'C', color: '#6dff4d', steps: 16, pattern: { snare: [0, 0, 0, 0, 0, 0, 0, 0, 1] } },
        },
        clips: [...Array.from({ length: 14 }, (_, i) => ({ track: 'e1', baustein: 'a', start: i * 4 })), { track: 'e1', baustein: 'b', start: 56 },
          ...Array.from({ length: 14 }, (_, i) => ({ track: 'e2', baustein: 'c', start: i * 4 }))],
      }));
    });
    await page.reload();
    await page.waitForSelector('#sound-list .card');
    await page.evaluate(() => {
      const make = URL.createObjectURL, click = HTMLAnchorElement.prototype.click;
      URL.createObjectURL = (blob) => { window.exported = blob; return make.call(URL, blob); };
      HTMLAnchorElement.prototype.click = function () { window.exportName = this.download; click.call(this); };
    });
    await page.click('#song-btn');
    await page.click('#song-wav');
    await page.waitForFunction(() => /WAV|wav|nicht/.test(document.querySelector('#song-msg').textContent), { timeout: 30000 });
    const wav = await page.evaluate(async () => {
      const bytes = await window.exported.arrayBuffer(), view = new DataView(bytes);
      const buffer = await new OfflineAudioContext(2, 1, view.getUint32(24, true)).decodeAudioData(bytes);
      const d = buffer.getChannelData(0), rate = buffer.sampleRate;
      const loud = (from, to) => { let m = 0; for (let i = Math.round(from * rate); i < to * rate; i++) m = Math.max(m, Math.abs(d[i])); return m; };
      return {
        name: window.exportName, channels: buffer.numberOfChannels, seconds: buffer.duration,
        kicks: Array.from({ length: 14 }, (_, i) => loud(i * 2, i * 2 + 0.2)),
        gaps: Array.from({ length: 14 }, (_, i) => loud(i * 2 + 0.9, i * 2 + 1.95)),
        tone: loud(28.5, 29.5), echo: loud(30.2, 30.6), open: document.querySelector('#bounce').open,
      };
    });
    assert.equal(wav.name, 'Beispiel-Song.wav');
    assert.equal(wav.channels, 2);
    assert.ok(wav.kicks.every((v) => v > 0.3), `ein Kick fehlt: ${wav.kicks}`);
    assert.ok(wav.gaps.every((v) => v < 0.01), `zwischen den Kicks ist etwas zu hören, obwohl die Ebene stumm ist: ${wav.gaps}`);
    assert.ok(wav.tone > 0.1 && wav.echo > 0.01, `Ton ${wav.tone}, Echo ${wav.echo}`);
    assert.ok(wav.seconds > 30.5 && wav.seconds < 40, `Die Datei ist ${wav.seconds} s lang, der Song hört nach 30 s und dem Echo auf`);
    assert.equal(wav.open, false, 'das Fenster ist noch offen');

    // Alles stumm: ein Hinweis statt einer leeren Datei.
    await page.evaluate(() => { window.exported = null; });
    await page.click('#mixer-btn');
    await page.click('.mix-row.master .mix-mute');
    await page.click('#song-btn');
    await page.click('#song-wav');
    await page.waitForFunction(() => document.querySelector('#song-msg').textContent.includes('nichts zu hören'), { timeout: 30000 });
    assert.equal(await page.evaluate(() => window.exported), null);
  },

  'Export: der erste Schlag ist so laut wie die nächsten': async (page) => {
    const loud = await page.evaluate(async () => {
      const [{ bounceSong }, { loadSong, resolveAll }, { Sound }] = await Promise.all(['bounce', 'data', 'sounds'].map((name) => import(`/js/${name}.js`)));
      const song = loadSong(), b = song.bausteine.bumm;
      song.tempo = 150;
      song.clips = [0, 4, 8, 12].map((start) => ({ track: 'e1', baustein: 'bumm', start }));
      const out = {};
      for (const id of ['kick', 'hat']) {
        for (const row of Object.values(b.pattern)) row.fill(0);
        b.pattern[id][0] = 1;
        resolveAll(song);
        const { sides: [d], rate } = await bounceSong(song, new Sound());
        out[id] = [0, 1, 2].map((bar) => {
          const from = Math.round(bar * 1.6 * rate);
          let sum = 0;
          for (let i = from; i < from + 0.2 * rate; i++) sum += d[i] ** 2;
          return 10 * Math.log10(sum / (0.2 * rate));
        });
      }
      return out;
    });
    for (const [id, [first, ...rest]] of Object.entries(loud)) assert.ok(rest.every((v) => Math.abs(v - first) < 0.6), `${id} in dB: ${[first, ...rest]}`);
  },

  'Loop: nur was im Abschnitt liegt, Runde für Runde': async (page) => {
    // Ohne Ton, dafür genau: welche Schläge und Töne plant der Player?
    const got = await page.evaluate(async () => {
      const [{ Player }, { loadSong, normalize, resolveAll }] = await Promise.all(['player', 'data'].map((name) => import(`/js/${name}.js`)));
      const song = loadSong();
      const row = (...on) => Array.from({ length: 16 }, (_, s) => (on.includes(s) ? 1 : 0));
      song.tempo = 150;
      song.tracks.length = 2;
      song.bausteine = {
        a: { name: 'A', color: '#fff', steps: 16, pattern: { kick: row(0) } },
        lang: { name: 'Lang', color: '#fff', steps: 64, notes: [{ sound: 'sub', p: 0, s: 0, len: 64 }] },
      };
      Object.values(song.bausteine).forEach(normalize);
      resolveAll(song);
      // Kick auf jedem Takt. Der lange Ton geht von Takt 1 bis 4, im Loop laufen nur Takt 2 und 3.
      song.clips = [0, 4, 8, 12].map((start) => ({ track: song.tracks[0].id, baustein: 'a', start })).concat({ track: song.tracks[1].id, baustein: 'lang', start: 0 });
      const plan = (from, solo, repeat, steps = 80) => {
        const log = [], ctx = { currentTime: 0 };
        const sound = {
          ctx, ensure: () => ctx, silence() {}, async prepareNote() {},
          play: (id, time) => log.push(['kick', time]),
          playNote: (id, p, dur, time, gain, tune, fx, until, fit, skip = 0) => log.push(['ton', time, until === Infinity ? null : until - time, skip]),
        };
        const player = new Player(sound, song), sec = player.secPerStep;
        player.repeat = repeat;
        if (solo) player.playTrack(solo, from); else player.playSong(from);
        for (let i = 0; i < steps * 2; i++) { ctx.currentTime += sec / 2; if (player.playing) player._tick(); }
        const playing = player.playing;
        player.stop();
        const inSteps = (v) => v == null ? null : Math.round(v / sec * 10) / 10;
        return { playing, log: log.map(([what, time, ...more]) => [what, inSteps(time - 0.05), ...more.map(inSteps)]) };
      };
      const part = { from: 1, to: 3 };
      return {
        loop: plan(0, null, () => part), middle: plan(8, null, () => part, 40),
        solo: plan(0, song.tracks[0].id, () => part), nothing: plan(0, song.tracks[1].id, () => ({ from: 10, to: 12 })),
      };
    });
    const only = (log, what) => log.filter(([w]) => w === what).map(([, at]) => at);
    assert.ok(got.loop.playing, 'der Loop hört auf');
    assert.deepEqual(only(got.loop.log, 'kick').slice(0, 5), [0, 16, 32, 48, 64], 'Kicks im Loop');
    assert.deepEqual(got.loop.log.filter(([w]) => w === 'ton').slice(0, 2), [['ton', 0, 32, 16], ['ton', 32, 32, 16]], 'der lange Ton klingt vom Anfang bis zum Ende des Abschnitts');
    assert.deepEqual(only(got.middle.log, 'kick').slice(0, 3), [0, 16, 32], 'ab der Mitte gestartet geht es danach von vorn los');
    assert.ok(got.solo.playing && !only(got.solo.log, 'ton').length, 'eine Ebene allein im Loop');
    assert.deepEqual([got.nothing.playing, only(got.nothing.log, 'ton')], [false, [0]], 'eine Ebene, die im Abschnitt nichts hat, spielt normal');
  },

  'Loop: einen Abschnitt vom Song wiederholen': async (page) => {
    const label = () => text(page, '#loop');
    const bar = async () => Number((await text(page, '#position')).match(/Takt (\d+)/)[1]);
    // Kurzer Abschnitt, damit eine Runde nicht lange dauert: Takt 3 und 4 bei 240 BPM.
    await savedOnce(page);
    await page.evaluate(() => {
      const { current } = JSON.parse(localStorage.getItem('webaudiotool.songs.v1')), key = `webaudiotool.song.${current}`;
      const song = JSON.parse(localStorage.getItem(key));
      localStorage.setItem(key, JSON.stringify({ ...song, tempo: 240, sections: [{ name: 'Intro', from: 0, to: 2 }, { name: 'Drop', from: 2, to: 4 }, { name: 'Outro', from: 8, to: 9 }] }));
    });
    await page.reload();
    await page.waitForSelector('#sound-list .card');
    const at = async (bars) => {
      const box = await (await page.$('#timeline')).boundingBox();
      const x = await page.evaluate(async (b) => { const c = document.querySelector('#timeline'); return b / 128 * c.clientWidth; }, bars);
      return [box.x + x, box.y];
    };
    // Über das Fenster vom Abschnitt.
    const [x, y] = await at(3);
    await page.mouse.click(x, y + 12);
    await page.waitForSelector('#section-panel:not([hidden])');
    assert.equal(await page.$eval('#section-panel input', (el) => el.value), 'Drop');
    await hears(page, 'Loop', () => press(page, '⟳ Loop', '#section-panel'));
    assert.equal(await label(), '⟳ Loop: Drop');
    const seen = [];
    for (let i = 0; i < 50; i++) { seen.push(await bar()); await wait(100); }
    assert.deepEqual([...new Set(seen)].sort(), [3, 4], 'es läuft nur der Abschnitt');
    const back = seen.filter((b, i) => i && b < seen[i - 1]).length;
    assert.ok(back >= 1, `keine zweite Runde: ${seen}`);
    // Ausschalten: der Song läuft weiter.
    await page.keyboard.press('l');
    assert.equal(await label(), '⟳ Loop');
    await page.waitForFunction(() => /Takt [5-9] /.test(document.querySelector('#position').textContent), { timeout: 8000 });
    assert.ok((await text(page, '#play')).includes('Stopp'));
    await page.keyboard.press(' ');
    // Ohne Abschnitt am Startpunkt sagt der Knopf das.
    const [x5, y5] = await at(6);
    await page.mouse.click(x5, y5 + 36);
    await page.click('#loop');
    assert.ok((await label()).includes('kein Abschnitt'), await label());
    // Startpunkt in einen anderen Abschnitt: der ist jetzt dran.
    await page.keyboard.press('Home');
    assert.equal(await label(), '⟳ Loop: Intro');
    assert.ok(!('loop' in await saved(page)), 'der Loop steht im Song');
  },

  'Export als WAV abbrechen': async (page) => {
    await page.evaluate(() => { const make = URL.createObjectURL; URL.createObjectURL = (b) => { window.exported = b; return make.call(URL, b); }; });
    await page.click('#song-btn');
    await page.click('#song-wav');
    await page.click('#bounce-stop');
    await page.waitForFunction(() => document.querySelector('#song-msg').textContent.includes('abgebrochen'), { timeout: 30000 });
    assert.equal(await page.evaluate(() => window.exported), undefined);
    // Danach geht es wie gewohnt weiter.
    await hears(page, 'Abspielen nach dem Abbrechen', () => page.click('#play'));
  },

  'Für Claude: der ganze Song als Text, der sich wieder importieren lässt': async (page) => {
    const before = await savedOnce(page);
    await openFeedback(page, async () => { await page.click('#song-btn'); await page.click('#song-feedback'); });
    const out = await feedbackText(page);
    for (const part of ['# Song „Beispiel-Song“', '150 BPM', 'Drop 33 → 65', '### Ebene 1', '- 1 → 17: Bumm ×16', 'x... x... x... x...', '1.1.3: +12, 1', 'Baustein „Gabber“', '## So klingt der ganze Song']) {
      assert.ok(out.includes(part), `„${part}“ fehlt im Text`);
    }
    const rows = tableRows(out, '| Stelle');
    assert.ok(rows.length > 30, `nur ${rows.length} Zeilen gemessen`);
    assert.ok(rows[0][1] > -40 && rows[0][1] < 0, `Lautstärke am Anfang: ${rows[0][1]} dB`);
    // Tasten gehen nicht ans Tool dahinter.
    await page.keyboard.press('m');
    assert.ok(await page.$eval('#mixer-panel', (el) => el.hidden), 'M öffnet den Mixer hinter dem Fenster');
    await page.keyboard.press('Escape');
    assert.ok(!await page.$eval('#feedback', (el) => el.open), 'Esc schließt nicht');

    const dir = await mkdtemp(join(tmpdir(), 'wat-fb-')), file = join(dir, 'Test.feedback.txt');
    try {
      await writeFile(file, out);
      await (await page.$('#song-file')).uploadFile(file);
      await page.waitForFunction(() => document.querySelector('#song-btn').textContent.includes('Beispiel-Song 2'));
      assert.deepEqual((await saved(page)).bausteine, before.bausteine);
      assert.deepEqual((await saved(page)).clips, before.clips);
    } finally { await rm(dir, { recursive: true, force: true }); }
  },

  'Für Claude: gelöschte Sounds, von denen nur eine leere Zeile übrig ist, stehen nicht im Text': async (page) => {
    await savedOnce(page);
    // So sieht ein Song aus, in dem ein eigener Synth keine Töne mehr hat und aus der Bibliothek gelöscht ist.
    await page.evaluate(() => {
      const key = `webaudiotool.song.${JSON.parse(localStorage.getItem('webaudiotool.songs.v1')).current}`, song = JSON.parse(localStorage.getItem(key));
      song.samples = [...(song.samples || []), { id: 'smp_weg1', name: 'Alter Synth', peak: 0.8, decay: 10, kit: 'synth', params: {}, edited: 1 }, { id: 'smp_da1', name: 'Neue Kick', peak: 0.8, decay: 5, kit: 'kick', params: {}, edited: 1 }];
      song.sounds = [...(song.sounds || []), 'hat_crash'];
      song.volumes = { ...song.volumes, smp_weg1: 0.5, smp_da1: 0.6 };
      const b = song.bausteine.drop;
      b.instruments = [...b.instruments, 'smp_weg1', 'smp_da1', 'hat_crash'];
      b.soundVolumes = { ...b.soundVolumes, smp_weg1: 0.3 };
      b.pattern = { ...b.pattern, smp_da1: Array.from({ length: b.steps }, (_, i) => (i ? 0 : 1)) };
      localStorage.setItem(key, JSON.stringify(song));
    });
    await page.reload();
    await page.waitForSelector('#sound-list .card');
    const check = (out) => {
      assert.ok(!/smp_weg1|Alter Synth|hat_crash/.test(out), 'ein Sound ohne Töne steht noch im Text');
      const { song } = JSON.parse(out.match(/```json\n(.*)\n```/)[1]);
      assert.deepEqual(song.samples.map((s) => s.id), ['smp_da1']);
      assert.ok(song.bausteine.drop.instruments.includes('smp_da1'), 'ein benutzter Sound fehlt');
      assert.equal(song.volumes.smp_da1, 0.6);
    };
    await openFeedback(page, async () => { await page.click('#song-btn'); await page.click('#song-feedback'); });
    check(await feedbackText(page));
    await page.keyboard.press('Escape');
    await page.click('#library .card[data-id="drop"]');
    await scrolled(page);
    await openFeedback(page, () => page.click('.ed-share'));
    check(await feedbackText(page));
    await page.keyboard.press('Escape');
    // Der Song selbst und der normale Export behalten die leere Zeile.
    await savedOnce(page);
    const kept = await saved(page);
    assert.ok(kept.bausteine.drop.instruments.includes('smp_weg1') && kept.samples.some((s) => s.id === 'smp_weg1'), 'der Export hat den Song verändert');
  },

  'Sound aus der Bibliothek gelöscht: leere Zeilen verschwinden, benutzte bleiben': async (page) => {
    await savedOnce(page);
    await page.evaluate(async () => {
      const { cleanParams } = await import('./js/kits.js');
      const key = `webaudiotool.song.${JSON.parse(localStorage.getItem('webaudiotool.songs.v1')).current}`, song = JSON.parse(localStorage.getItem(key));
      const own = [['smp_leer1', 'Leerer Synth', 'synth'], ['smp_halb1', 'Halbe Kick', 'kick'], ['smp_halb2', 'Halber Synth', 'synth']]
        .map(([id, name, kit]) => ({ id, name, peak: 0.8, decay: 5, kit, params: cleanParams(kit), edited: 1 }));
      song.samples = [...(song.samples || []), ...own];
      song.volumes = { ...song.volumes, smp_leer1: 0.5, smp_halb1: 0.6 };
      const [a, b] = Object.values(song.bausteine).filter((x) => !x.solo);
      for (const x of [a, b]) x.instruments = [...x.instruments, ...own.map((s) => s.id)];
      b.pattern = { ...b.pattern, smp_halb1: Array.from({ length: b.steps }, (_, i) => (i ? 0 : 1)) };
      b.notes = [...(b.notes || []), { s: 0, p: 0, len: 2, sound: 'smp_halb2' }];
      localStorage.setItem(key, JSON.stringify(song));
      localStorage.setItem('webaudiotool.sounds.v1', JSON.stringify(own.map((s) => ({ ...s, added: 1 }))));
      localStorage.setItem('test.ids', JSON.stringify([a, b].map((x) => Object.keys(song.bausteine).find((id) => song.bausteine[id] === x))));
    });
    await page.reload();
    await page.waitForSelector('#sound-list .card');
    await savedOnce(page);
    const [a, b] = await page.evaluate(() => JSON.parse(localStorage.getItem('test.ids')));
    await page.click(`#library .card[data-id="${a}"]`); // offen: die Zeile muss auch dort gleich weg sein
    await scrolled(page);
    await press(page, 'Eigene Sounds', '#sound-tabs');
    const before = await saved(page);
    const has = (song, key, id) => song.bausteine[key].instruments.includes(id);
    const shown = (name) => page.$eval('#editor', (el, n) => el.textContent.includes(n), name);
    assert.ok(await shown('Leerer Synth'), 'die leere Zeile ist vorher nicht zu sehen');
    const drop = async (id) => {
      for (let i = 0; i < 2; i++) await page.click(`#sound-list [data-id="${id}"] .sound-del`);
      await page.waitForFunction((x) => !document.querySelector(`#sound-list [data-id="${x}"]`), {}, id);
    };

    await drop('smp_leer1');
    let now = await saved(page);
    assert.ok(!has(now, a, 'smp_leer1') && !has(now, b, 'smp_leer1'), 'eine leere Zeile ist noch da');
    assert.ok(!now.samples.some((s) => s.id === 'smp_leer1') && !('smp_leer1' in now.volumes), 'der Sound steckt noch im Song');
    assert.ok(!await shown('Leerer Synth'), 'der offene Baustein zeigt die Zeile noch');
    assert.doesNotMatch(await text(page, '#sound-msg'), /klingt weiter/);

    // Mit „Rückgängig“ kommen die Zeilen wieder.
    await ctrl(page, 'z');
    assert.deepEqual((await saved(page)).bausteine, before.bausteine);
    await ctrl(page, 'y');

    // Wo er Schläge oder Töne hat, bleibt er genau so.
    for (const id of ['smp_halb1', 'smp_halb2']) {
      await drop(id);
      now = await saved(page);
      assert.ok(!has(now, a, id), 'die leere Zeile ist noch da');
      assert.ok(has(now, b, id) && now.samples.some((s) => s.id === id), 'ein benutzter Sound ist weg');
      assert.match(await text(page, '#sound-msg'), /klingt weiter/);
    }
    assert.deepEqual(now.bausteine[b].pattern, before.bausteine[b].pattern);
    assert.deepEqual(now.bausteine[b].notes, before.bausteine[b].notes);
    assert.equal(now.volumes.smp_halb1, 0.6);
    await page.reload();
    await page.waitForSelector('#library .card');
    assert.ok(has(await saved(page), b, 'smp_halb1'), 'nach dem Neuladen fehlt er');
  },

  'Für Claude: ein einzelner Baustein mit seinen Teilen': async (page) => {
    await page.click('#library .card[data-id="drop"]');
    await scrolled(page);
    await openFeedback(page, () => page.click('.ed-share'));
    const out = await feedbackText(page);
    for (const part of ['# Baustein „Drop-Paket“', 'Ebene 1', '81 → 113: Drop-Paket ×8', '### Gabber [gabber]', '### Groove [groove]', '1 → 2']) assert.ok(out.includes(part), `„${part}“ fehlt im Text`);
    assert.ok(!out.includes('[acid]'), 'Acid gehört nicht dazu');
    assert.equal(tableRows(out, '| Stelle').length >= 16, true, 'der Klang ist nicht pro Beat vermessen');
    const data = JSON.parse(out.match(/```json\n(.*)\n```/)[1]);
    assert.deepEqual(Object.keys(data.song.bausteine).sort(), ['drop', 'gabber', 'groove']);
  },

  'Für Claude: eine Kick aus dem Baukasten, auch ungespeichert': async (page) => {
    await press(page, 'Kicks', '#sound-tabs');
    await press(page, 'Kick selbst bauen', '#sound-list');
    await press(page, 'Rumble', '.kit-soft');
    await page.focus('.kit-grip.end');
    for (let i = 0; i < 20; i++) { await page.keyboard.down('Shift'); await page.keyboard.press('ArrowLeft'); await page.keyboard.up('Shift'); }
    await openFeedback(page, () => page.click('#kit .kit-share'));
    const out = await feedbackText(page);
    for (const part of ['# Sound „Meine Kick“', 'noch nicht gespeichert', 'Tiefe 48 Hz (35–120)', 'Nachgrollen: Stärke 70 %', 'Zugeschnitten', 'bricht ab', 'noch nicht benutzt']) assert.ok(out.includes(part), `„${part}“ fehlt im Text`);
    const rows = tableRows(out, '| ab ms');
    assert.equal(rows.length, 12);
    assert.ok(rows[8][5] > 30 && rows[8][5] < 80, `hinten liegt der Ton bei ${rows[8][5]} Hz statt um die 48`);
    // Die Leertaste startet nicht die Schleife dahinter.
    await page.keyboard.press('Space');
    await page.focus('.fb-file');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelector('.fb-msg').textContent.includes('Meine Kick.feedback.txt'));
    assert.ok(!(await text(page, '.kit-loop')).includes('Stopp'), 'die Schleife läuft los');
    await page.click('.fb-copy');
    await page.waitForFunction(() => document.querySelector('.fb-msg').textContent.startsWith('Kopiert'));
    await page.keyboard.press('Escape');
    assert.ok(await page.$eval('#kit', (el) => el.open), 'der Baukasten bleibt offen');
  },

  'Sound-Labor: jeder Effekt verändert jeden Sound, bleibt gut laut und lässt sich an allen Reglern drehen': async (page) => {
    const bad = await page.evaluate(async () => {
      const [{ LAB_FX, LabRun, newLink }, { Sound }] = await Promise.all([import('./js/lab-fx.js'), import('./js/sounds.js')]);
      const { loudest, peakOf } = await import('./js/dsp.js');
      const sound = new Sound(), out = [];
      for (const id of ['kick', 'snare', 'openhat', 'hoover']) {
        const raw = await Sound.dry(id, sound, 0.4), run = new LabRun(raw, 150), dry = run.start.sides[0];
        for (const e of LAB_FX) {
          for (const [a, b] of [[e.a[1], e.b[1]], [0, 0], [1, 1], [0, 1], [1, 0]]) {
            const { buffer } = run.finish((await run.stages([newLink(e.id, a, b)])).at(-1)), d = buffer.getChannelData(0), what = `${id} ${e.id} ${a}/${b}`;
            if (!d.every(Number.isFinite) || peakOf(d) > 1.0001) { out.push(`${what}: übersteuert oder kaputt`); continue; }
            const ratio = Math.max(loudest(d, run.rate), loudest(buffer.getChannelData(1), run.rate)) / run.loud;
            if (ratio > 1.05 || ratio < 0.1) out.push(`${what}: ${ratio.toFixed(2)}-mal so laut wie vorher`);
            if (a !== e.a[1] || b !== e.b[1]) continue;
            const wet = run.known.values().toArray().at(-1).sides[0];
            let diff = 0, all = 0;
            for (let i = 0; i < Math.max(dry.length, wet.length); i++) { diff += Math.abs((wet[i] || 0) - (dry[i] || 0)); all += Math.abs(dry[i] || 0); }
            if (diff / all < 0.05 && !e.voice) out.push(`${what}: kaum verändert`); // „Rauschen weg“ und Auto-Tune finden an einer Kick nichts zu tun
          }
        }
      }
      return out;
    });
    assert.deepEqual(bad, []);
  },

  'Sound-Labor: Stimme sauber, gleich laut, auf dem richtigen Ton, gedoppelt und als Synth': async (page) => {
    const out = await page.evaluate(async () => {
      const [{ LabRun, newLink, polished }, { findPitch }] = await Promise.all([import('./js/lab-fx.js'), import('./js/voice-fx.js')]);
      // Drei schief gesungene Töne, laut, leise, mittel, mit Pausen, Zittern und Rauschen. A = 220 Hz, die Töne liegen dazwischen.
      const rate = 44100, raw = new AudioBuffer({ length: 2.5 * rate, sampleRate: rate }), d = raw.getChannelData(0), notes = [[233, 1], [318, 0.12], [455, 0.4]];
      const mouth = [[700, 80, 1], [1200, 100, 0.6], [2600, 150, 0.3]].map(([hz, wide, g]) => ({ r: Math.exp((-Math.PI * wide) / rate), hz, g, a: 0, b: 0 }));
      let ph = 0, seed = 1;
      for (let i = 0; i < d.length; i++) {
        const t = i / rate - 0.25, k = Math.floor(t / 0.75), u = t - k * 0.75;
        let x = 0;
        if (t >= 0 && notes[k] && u < 0.5) { ph += (notes[k][0] * Math.pow(2, (0.3 * Math.sin(35 * t)) / 12)) / rate; if (ph >= 1) { ph -= 1; x = notes[k][1] * Math.min(1, u / 0.02, (0.5 - u) / 0.03); } }
        for (const m of mouth) { const v = x + 2 * m.r * Math.cos((2 * Math.PI * m.hz) / rate) * m.a - m.r * m.r * m.b; m.b = m.a; m.a = v; d[i] += 0.03 * m.g * v; }
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        d[i] += 0.002 * (seed / 2147483648 - 1);
      }
      const run = new LabRun(raw, 150), get = async (chain) => (await run.stages(chain)).at(-1).sides;
      const db = (x, from, to) => 10 * Math.log10(x.slice(from * rate, to * rate).reduce((sum, v) => sum + v * v, 1e-12) / ((to - from) * rate));
      const about = (x) => ({ sung: notes.map((_, k) => db(x, 0.35 + 0.75 * k, 0.65 + 0.75 * k)), pause: Math.max(db(x, 0.85, 0.98), db(x, 1.6, 1.73)) });
      const pitches = (x) => { const p = findPitch(x, rate); return notes.map((_, k) => { const v = [...p.slice((0.35 + 0.75 * k) / 0.005, (0.65 + 0.75 * k) / 0.005)].filter(Boolean).sort((a, b) => a - b); return 12 * Math.log2(v[v.length >> 1] / 220); }); };
      const chain = polished([newLink('room')], run.start.sides), before = run.start.sides[0], tune = async (b, more) => pitches((await get([newLink('tune', 1, b, more)]))[0]);
      const [l, r] = await get([newLink('double')]), same = l.reduce((s, v, i) => s + v * r[i], 0) / Math.sqrt(l.reduce((s, v) => s + v * v, 0) * r.reduce((s, v) => s + v * v, 0));
      const synth = await get([newLink('vocoder', 1, 0)]);
      return { ids: chain.map((x) => x.id), again: polished(chain, run.start.sides).map((x) => x.id), before: about(before), after: about((await get(chain.slice(0, 2)))[0]),
        raw: pitches(before), good: await tune(1 / 3), one: await tune(1), half: await tune(1 / 3, { curve: [[0, 0], [25, 0], [26, 1], [64, 1]] }), same, synth: about(synth[0]), length: synth[0].length / rate };
    });
    const spread = ({ sung }) => Math.max(...sung) - Math.min(...sung), near = (is, want, what) => is.forEach((v, k) => assert.ok(Math.abs(v - want[k]) < 0.15, `${what}: ${is.map((x) => x.toFixed(2))} statt ${want}`));
    assert.deepEqual(out.ids, ['clean', 'comp', 'room']);
    assert.deepEqual(out.again, out.ids, 'noch einmal aufpolieren stapelt nichts');
    assert.ok(spread(out.after) < spread(out.before) / 2, `gleich laut: ${JSON.stringify([out.before, out.after])}`);
    assert.ok(out.after.pause < out.before.pause - 15, `Pausen still: ${JSON.stringify([out.before, out.after])}`);
    near(out.good, [2, 7, 12], 'passende Töne');
    near(out.one, [0, 12, 12], 'nur ein Ton');
    near(out.half, [out.raw[0], 7, 12], 'mit Verlauf bleibt der Anfang schief');
    assert.ok(out.same < 0.97, `gedoppelt ist es breit: ${out.same}`);
    assert.ok(Math.min(...out.synth.sung) > out.synth.pause + 6 && Math.abs(out.length - 2.5) < 0.1, `Vocoder spricht im Rhythmus der Stimme: ${JSON.stringify(out.synth)}`);
  },

  'Sound-Labor: Knopf „Stimme aufpolieren“': async (page) => {
    await page.click('#sound-list .sound-lab');
    await page.waitForSelector('#lab[open] .lab-empty');
    await page.click('.lab-fx[data-id=drive] .lab-add');
    await hears(page, 'Stimme aufpolieren', () => page.click('.lab-polish'));
    await page.click('.lab-polish');
    assert.deepEqual(await page.$$eval('.lab-card strong', (all) => all.map((x) => x.textContent)), ['1. Rauschen weg', '2. Kompressor', '3. Verzerrung']);
    await openFeedback(page, () => page.click('#lab .kit-share'));
    assert.match(await feedbackText(page), /1\. Rauschen weg: Stärke \d+ %.*\n- 2\. Kompressor: Stärke \d+ %/);
  },

  'Sound-Labor: Satz zerschneiden, Stücke anhören und als Baustein auf Steps legen': async (page) => {
    const dir = await mkdtemp(join(tmpdir(), 'wat-')), file = join(dir, 'Satz.wav');
    try {
      await writeFile(file, sentenceWav());
      await press(page, 'Eigene Sounds', '#sound-tabs');
      await (await page.$('#sound-file')).uploadFile(file);
      await page.waitForSelector('#sound-list .sound-card .sound-lab');
    } finally { await rm(dir, { recursive: true }); }
    const cuts = () => page.$$eval('.slice-line', (all) => all.map((x) => Number(x.getAttribute('aria-valuenow'))));
    const count = async (n) => { await page.waitForFunction((k) => document.querySelectorAll('.slice-line').length === k, {}, n); return cuts(); };
    await page.click('#sound-list .sound-card .sound-lab');
    await page.waitForFunction(() => document.querySelector('.lab-wave .rec-label')?.textContent);
    await page.click('.lab-slice');
    // Drei Wörter bei 100, 550 und 1300 ms. Geschnitten wird knapp davor, nie mitten hinein.
    const words = await count(3);
    [100, 550, 1300].forEach((at, k) => assert.ok(words[k] <= at + 5 && words[k] > at - 60, `Schnitte bei ${words}`));
    const spot = async (ms) => { const r = await (await page.$('.slice-view')).boundingBox(); return [r.x + (r.width * ms) / await page.$eval('.slice-line', (el) => Number(el.getAttribute('aria-valuemax'))), r.y + 60]; };
    await hears(page, 'zweites Stück', async () => page.mouse.click(...await spot(700)));
    await page.click('[aria-label="Ein Stück mehr"]');
    await count(4);
    await page.click('[aria-label="Ein Stück weniger"]');
    await count(3);
    // Schnitt mit der Maus verschieben, dazu und wieder weg.
    const [x, y] = await spot(words[1]);
    await page.mouse.move(x + 6, y);
    await page.mouse.down();
    await page.mouse.move((await spot(words[1] - 80))[0] + 6, y, { steps: 5 });
    await page.mouse.up();
    const moved = await count(3);
    assert.ok(Math.abs(moved[1] - words[1] + 80) < 15, `verschoben: ${words} -> ${moved}`);
    await page.mouse.click(...await spot(1500), { count: 2 });
    await count(4);
    await page.focus('[aria-label="Schnitt 4"]');
    await page.keyboard.press('Delete');
    await count(3);
    // Eigene Schnitte überstehen einen neuen Effekt.
    await page.click('.lab-fx[data-id=drive] .lab-add');
    await wait(1200);
    assert.deepEqual(await cuts(), moved);
    await hears(page, 'Pattern loopen', () => page.click('.slice-loop'));
    await page.click('.slice-loop');
    for (const id of ['stutter', 'random', 'beats']) await page.click(`[data-layout=${id}]`);
    await page.click('.slice-make');
    await page.waitForFunction(() => !document.querySelector('#lab').open);
    const { samples, bausteine } = await saved(page), b = Object.values(bausteine).find((v) => v.name === 'Satz zerschnitten');
    assert.deepEqual(samples.slice(-3).map((s) => s.name), ['1 Satz', '2 Satz', '3 Satz']);
    assert.match(await text(page, '#sound-msg'), /3 Stücke liegen im Ordner „Satz Stücke“/);
    assert.equal(new Set(samples.slice(-3).map((s) => s.color)).size, 3, 'jedes Stück hat seine Farbe');
    assert.deepEqual(b.instruments, samples.slice(-3).map((s) => s.id));
    assert.equal(b.steps, 16);
    b.instruments.forEach((id, k) => assert.deepEqual(b.pattern[id].flatMap((v, s) => (v ? [s] : [])), k ? [k * 4] : [0, 12], 'auf jedem Beat ein Stück'));
    const lib = await page.evaluate(() => [JSON.parse(localStorage.getItem('webaudiotool.sounds.v1')), JSON.parse(localStorage.getItem('webaudiotool.soundFolders.v1'))]);
    assert.equal(lib[1][0].name, 'Satz Stücke');
    assert.equal(lib[0].filter((s) => s.folder === lib[1][0].id).length, 3);
    await hears(page, 'neuer Baustein', () => page.keyboard.press(' '));
    // Nach dem Neuladen ist alles noch da, und Rückgängig nimmt den Baustein als einen Schritt weg.
    await page.keyboard.press(' ');
    await ctrl(page, 'z');
    assert.ok(!Object.values((await saved(page)).bausteine).some((v) => v.name === 'Satz zerschnitten'), 'Rückgängig nimmt den Baustein weg');
    await ctrl(page, 'y');
    const again = await saved(page);
    assert.ok(Object.values(again.bausteine).some((v) => v.name === 'Satz zerschnitten'));
    await page.reload();
    await page.waitForSelector('#sound-list .card');
    assert.deepEqual((await saved(page)).samples, again.samples);
  },

  'Sound-Labor: Platte und Band': async (page) => {
    const out = await page.evaluate(async () => {
      const { LabRun, newLink } = await import('./js/lab-fx.js');
      const rate = 44100, raw = new AudioBuffer({ length: rate, sampleRate: rate }), d = raw.getChannelData(0);
      for (let i = 0; i < rate; i++) d[i] = 0.3 * Math.sin((2 * Math.PI * 440 * i) / rate);
      const run = new LabRun(raw, 150), res = {};
      // Tonhöhe an einer Stelle: Nulldurchgänge zählen, über 50 ms.
      const hz = (x, at) => { let n = 0; const from = Math.round(at * rate); for (let i = from; i < from + rate * 0.05; i++) if ((x[i] < 0) !== (x[i + 1] < 0)) n++; return n * 10; };
      const go = async (id, a, b) => (await run.stages([newLink(id, a, b)])).at(-1).sides[0];
      const up = await go('spinup', 0.5, 0.4), fwd = await go('forward', 0.4, 0.8), back = await go('rewind', 0.5, 1), scratch = await go('scratch', 0.3, 0.34), still = await go('spinup', 0, 0);
      res.up = [hz(up, 0.05), hz(up, up.length / rate - 0.1), up.length / rate];
      res.fwd = [hz(fwd, 0), hz(fwd, fwd.length / rate - 0.06), fwd.length / rate];
      res.back = [hz(back, 0.5), hz(back, 1.05), hz(back, back.length / rate - 0.5), back.length / rate];
      res.scratch = [scratch.length / rate, hz(scratch, 0.85)];
      res.still = still.length / rate;
      // Knistern ist auch in der Stille da, und links anders als rechts.
      const [l, r] = (await run.stages([newLink('vinyl', 1, 0.5)])).at(-1).sides;
      res.vinyl = [Math.max(...l.map((v, i) => Math.abs(v - r[i])))];
      return res;
    });
    const near = (a, b, by) => Math.abs(a - b) <= by;
    assert.ok(out.up[0] < 200 && near(out.up[1], 440, 20) && out.up[2] > 1.3, `Anlaufen: ${out.up}`);
    assert.ok(out.fwd[1] > out.fwd[0] * 2 && out.fwd[2] < 0.75, `Vorspulen: ${out.fwd}`);
    assert.ok(near(out.back[0], 440, 20) && out.back[1] > 700 && near(out.back[2], 440, 20) && out.back[3] > 2.1, `Zurückspulen: ${out.back}`);
    // Drei Mal ½ Beat bei 150 BPM, dann der Sound von vorn.
    assert.ok(near(out.scratch[0], 1.6, 0.02) && near(out.scratch[1], 440, 20), `Scratch: ${out.scratch}`);
    assert.ok(near(out.still, 1, 0.01));
    assert.ok(out.vinyl[0] > 0.02, `Knistern: ${out.vinyl}`);
    // Im Fenster: anhängen, hören, speichern.
    await page.click('#sound-list .sound-lab');
    await page.waitForSelector('#lab[open] .lab-empty');
    for (const id of ['spinup', 'forward', 'rewind', 'scratch', 'vinyl']) await hears(page, id, () => page.click(`.lab-fx[data-id=${id}] .lab-try`));
    await press(page, 'Plattenspieler', '#lab .kit-starts');
    assert.equal((await page.$$('.lab-card')).length, 3);
    await page.click('#lab .kit-store');
    await page.waitForFunction(() => !document.querySelector('#lab').open);
    assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('webaudiotool.sounds.v1'))[0].lab.chain.map((l) => l.id)), ['scratch', 'tape', 'vinyl']);
  },

  'Sound-Labor: ein Effekt trifft nur einen Teil vom Sound': async (page) => {
    const out = await page.evaluate(async () => {
      const { LabRun, newLink } = await import('./js/lab-fx.js');
      const rate = 44100, raw = new AudioBuffer({ length: rate, sampleRate: rate }), d = raw.getChannelData(0);
      for (let i = 0; i < rate; i++) d[i] = 0.3 * Math.sin((2 * Math.PI * 220 * i) / rate);
      const run = new LabRun(raw, 150);
      const chain = async (link) => (await run.stages([link])).at(-1).sides[0];
      // Wie ähnlich ist ein Stück dem Original? 1 = gleich, egal wie laut.
      const like = (x, from, to, late = 0) => {
        let ab = 0, aa = 0, bb = 0;
        for (let i = Math.round(from * rate); i < to * rate; i++) { const a = d[i], b = x[i + Math.round(late * rate)] || 0; ab += a * b; aa += a * a; bb += b * b; }
        return ab / Math.sqrt(aa * bb);
      };
      const power = (x, from, to) => Math.sqrt(x.slice(from * rate, to * rate).reduce((sum, v) => sum + v * v, 0));
      const first = [[0, 1], [32, 1], [34, 0], [64, 0]];
      const res = {};
      for (const id of ['drive', 'robot', 'filter', 'crush']) { const x = await chain(newLink(id, 1, id === 'filter' ? 1 : 0.5, { curve: first })); res[id] = [like(x, 0.05, 0.45), like(x, 0.6, 0.95), power(x, 0.05, 0.45) / power(x, 0.6, 0.95)]; }
      const whole = await chain(newLink('stutter', 0, 0)), part = await chain(newLink('stutter', 0, 0, { part: [32, 64] }));
      res.stutter = [whole.length / rate, part.length / rate, like(part, 0.05, 0.45), like(part, 0.55, 0.9, 0.1)];
      const tape = await chain(newLink('tape', 1, 0.4, { part: [0, 32] }));
      res.tape = [tape.length / rate, like(tape, 0.55, 0.95, tape.length / rate - 1)];
      return res;
    });
    assert.ok(Math.abs(out.robot[0]) < 0.5 && out.robot[1] > 0.99, `Roboter: ${out.robot}`);
    assert.ok(out.filter[2] < 0.1 && out.filter[1] > 0.99, `Filter: ${out.filter}`);
    for (const id of ['drive', 'crush']) assert.ok(out[id][0] < 0.985 && out[id][1] > 0.99, `${id}: vorne ${out[id][0]}, hinten ${out[id][1]}`);
    assert.ok(Math.abs(out.stutter[0] - 1.1) < 0.02 && Math.abs(out.stutter[1] - 1.1) < 0.02 && out.stutter[2] > 0.99 && out.stutter[3] > 0.95, `Stottern: ${out.stutter}`);
    assert.ok(out.tape[0] > 1.3 && out.tape[1] > 0.99, `Tape-Stop: danach geht es normal weiter: ${out.tape}`);
  },

  'Sound-Labor: Kette bauen, speichern, neu laden und wieder ändern': async (page) => {
    const chain = () => page.$$eval('.lab-card strong', (all) => all.map((x) => x.textContent.replace(/^\d+\. /, '')).join());
    const own = () => page.evaluate(() => JSON.parse(localStorage.getItem('webaudiotool.sounds.v1')) || []);
    await hears(page, 'Labor-Knopf an der Kick und Effekt dazu', async () => {
      await page.click('#sound-list .sound-lab');
      await page.waitForSelector('#lab[open] .lab-empty');
      await page.click('.lab-fx[data-id=drive] .lab-add');
    });
    await hears(page, 'Effekt probehören', () => page.click('.lab-fx[data-id=vowel] .lab-try'));
    assert.equal(await chain(), 'Verzerrung', 'Probehören ändert die Kette nicht');
    await page.click('.lab-fx[data-id=room] .lab-add');
    await page.click('.lab-fx[data-id=drive] .lab-add');
    await page.click('.lab-card:nth-child(3) [title="Nach links"]');
    assert.equal(await chain(), 'Verzerrung,Verzerrung,Hall');
    await press(page, '↶ Zurück', '#lab');
    assert.equal(await chain(), 'Verzerrung,Hall,Verzerrung');
    // Ziehen: die letzte Karte vor die erste. Echtes Ziehen mit der Maus geht im Test-Firefox nicht.
    await page.evaluate(() => {
      const fire = (el, type) => { const r = el.getBoundingClientRect(); el.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: new DataTransfer(), clientX: r.left + 5, clientY: r.top + 5 })); };
      const first = document.querySelector('.lab-card');
      fire(document.querySelector('.lab-card:nth-child(2) .kit-group-head'), 'dragstart');
      fire(first, 'dragover');
      fire(first, 'drop');
    });
    assert.equal(await chain(), 'Hall,Verzerrung,Verzerrung');
    // Tonleiter ist nur zum Vorhören.
    await hears(page, 'Höher vorhören', () => page.click('.lab-keys button:nth-child(20)'));
    assert.equal(await chain(), 'Hall,Verzerrung,Verzerrung');
    await page.$eval('.lab-card input[type=range]', (el) => { el.value = 80; el.dispatchEvent(new Event('input')); el.dispatchEvent(new Event('change')); });
    await hears(page, 'Loop', () => page.click('#lab .kit-loop'));
    await page.click('#lab .kit-store');
    await page.waitForFunction(() => !document.querySelector('#lab').open);
    const [meta] = await own();
    assert.equal(meta.name, 'Labor-Kick');
    assert.equal(meta.lab.from, 'Kick');
    assert.deepEqual(meta.lab.chain.map((l) => [l.id, l.a]), [['room', 0.8], ['drive', 0.6], ['drive', 0.6]]);

    await page.reload();
    await press(page, 'Eigene Sounds', '#sound-tabs');
    await page.waitForSelector('#sound-list .sound-card .sound-len');
    await hears(page, 'Labor-Sound nach dem Neuladen', () => page.click('#sound-list .sound-card .sound-wave'));
    await press(page, 'Edit', '#sound-list');
    await page.waitForSelector('#lab[open] .lab-card');
    assert.equal(await chain(), 'Hall,Verzerrung,Verzerrung');
    await page.click('.lab-card [title="Entfernen"]');
    await page.click('#lab .kit-store');
    await page.waitForFunction(() => !document.querySelector('#lab').open);
    const after = await own();
    assert.equal(after.length, 1);
    assert.deepEqual(after[0].lab.chain.map((l) => l.id), ['drive', 'drive']);
  },

  'Sound-Labor: ohne eigenen Namen gespeichert, wartet der Sound in der Bibliothek auf seinen Namen': async (page) => {
    const names = () => page.evaluate(() => JSON.parse(localStorage.getItem('webaudiotool.sounds.v1')).map((s) => s.name));
    const store = async (button = '.kit-store') => {
      await page.click(`#lab ${button}`);
      await page.waitForFunction(() => !document.querySelector('#lab').open);
      await wait(100);
    };
    const naming = () => page.evaluate(() => {
      const el = document.activeElement;
      return el.matches('#sound-list .card-rename') ? { value: el.value, marked: el.value.slice(el.selectionStart, el.selectionEnd) } : null;
    });
    const fromKick = async () => {
      await scrolled(page); // nach dem Benennen und beim Öffnen eines Bausteins scrollt die Seite noch, ein Klick ginge daneben
      await press(page, 'Kicks', '#sound-tabs');
      await page.waitForFunction(() => document.querySelector('#sound-tabs .active').textContent.startsWith('Kicks'));
      await scrolled(page);
      await page.click('#sound-list .sound-lab');
      await page.waitForSelector('#lab[open] .lab-empty');
      await page.click('.lab-fx[data-id=drive] .lab-add');
    };

    await fromKick();
    await store();
    assert.deepEqual(await naming(), { value: 'Labor-Kick', marked: 'Labor-Kick' }, 'das Feld für den Namen ist offen und alles markiert');
    await scrolled(page);
    assert.ok(await page.$eval('.card-rename', (el) => {
      const r = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
    }), 'das Feld ist nicht zu sehen');
    await page.keyboard.type('Brett');
    await page.keyboard.press('Enter');
    assert.deepEqual(await names(), ['Brett']);

    // Wer im Labor schon einen Namen getippt hat, wird nicht noch mal gefragt.
    await fromKick();
    await page.$eval('#lab .kit-name', (el) => { el.value = 'Wumms'; });
    await store();
    assert.equal(await naming(), null, 'der Sound hat schon einen Namen');
    assert.deepEqual(await names(), ['Brett', 'Wumms']);

    // Änderungen an einem fertigen Sound fragen auch nicht, eine Kopie davon schon. Escape behält den Vorschlag.
    const edit = async () => {
      await scrolled(page);
      await press(page, 'Edit', '#sound-list');
      await page.waitForSelector('#lab[open] .lab-card');
    };
    await edit();
    await store();
    assert.equal(await naming(), null, 'beim Ändern bleibt der Name');
    await edit();
    await store('.kit-copy');
    assert.equal((await naming())?.value, 'Brett 2');
    await page.keyboard.press('Escape');
    assert.deepEqual(await names(), ['Brett', 'Wumms', 'Brett 2']);

    // Geht er gleich in den offenen Baustein, bekommt auch die Zeile dort den neuen Namen.
    await scrolled(page);
    await page.click('#library .card .card-title');
    await page.waitForSelector('.ed-lab');
    await fromKick();
    assert.ok(await page.$eval('#lab .kit-use input', (el) => el.checked));
    await store();
    assert.equal((await naming())?.value, 'Labor-Kick');
    await page.keyboard.type('Im Baustein');
    await page.keyboard.press('Enter');
    assert.ok((await saved(page)).samples.some((s) => s.name === 'Im Baustein'));
    assert.match(await page.$eval('#editor', (el) => el.textContent), /Im Baustein/);
  },

  'Sound-Labor: Verlauf malen und Stück wählen': async (page) => {
    const links = async () => { await page.click('#lab .kit-store'); await page.waitForFunction(() => !document.querySelector('#lab').open); return page.evaluate(() => JSON.parse(localStorage.getItem('webaudiotool.sounds.v1'))[0].lab.chain); };
    await page.click('#sound-list .sound-lab');
    await page.waitForSelector('#lab[open] .lab-empty');
    // Die Liste darf beim Malen der kleinen Bilder nicht rutschen, sonst trifft ein schneller Klick daneben.
    assert.ok(await page.$$eval('.lab-fx canvas', (all) => all.every((c) => c.offsetWidth === 72 && c.offsetHeight === 30)), 'Bilder im Regal sofort in fester Größe');
    await page.click('.lab-fx[data-id=robot] .lab-add');
    await page.click('.lab-fx[data-id=reverse] .lab-add');
    await page.click('.lab-card:nth-child(2) .lab-where');
    await press(page, 'Zweite Hälfte', '.lab-lane');
    assert.equal(await text(page, '.lab-card:nth-child(2) .lab-where'), 'Wirkt: nur zum Teil');
    await press(page, 'Ganzer Sound', '.lab-lane');
    await page.waitForFunction(() => document.querySelector('.lab-where').textContent === 'Wirkt: überall');
    await page.click('.lab-card .lab-curve[data-key=a]');
    // Ganz links nach unten malen: vorne kein Effekt, hinten bleibt er.
    await page.waitForFunction(() => document.querySelector('.lab-lane .fx-curve-plot').offsetWidth > 0); // seine Breite bekommt er erst im nächsten Bild
    const plot = await (await page.$('.lab-lane .fx-curve-plot')).boundingBox();
    const x = (f) => plot.x + plot.width * f;
    await page.mouse.move(x(0.002), plot.y + plot.height - 4);
    await page.mouse.down();
    await page.mouse.move(x(0.25), plot.y + plot.height - 4, { steps: 8 });
    await page.mouse.up();
    await page.waitForSelector('.lab-mini svg');
    // Rückwärts: Griffe statt Kurve.
    await page.click('.lab-card:nth-child(2) .lab-where');
    assert.equal(await page.$('.lab-lane .fx-curve'), null);
    const grip = await (await page.$('.lab-lane .kit-grip.start')).boundingBox(), view = await (await page.$('.lab-lane-view')).boundingBox();
    await page.mouse.move(grip.x + grip.width / 2, grip.y + 50);
    await page.mouse.down();
    await page.mouse.move(view.x + view.width / 2, grip.y + 50, { steps: 6 });
    await page.mouse.up();
    const [robot, reverse] = await links();
    assert.equal(robot.curve[0][1], 0);
    assert.equal(robot.curve.at(-1)[1], 1);
    assert.ok(robot.curve.find((p) => p[1] > 0.5)[0] <= 20, JSON.stringify(robot.curve));
    assert.deepEqual(reverse.part, [32, 64]);
  },

  'Sound-Labor: ganzer Baustein hinein, Ergebnis noch mal hinein, im Song und im Export': async (page) => {
    await page.click('#library .card .card-title');
    await page.waitForSelector('.ed-lab');
    await scrolled(page);
    await page.click('.ed-lab');
    await page.waitForSelector('#lab[open]');
    assert.match(await page.$eval('.lab-src', (el) => el.value), /^baustein:/);
    await press(page, 'Gabber', '#lab .kit-starts');
    await page.click('.lab-again');
    await page.waitForSelector('#lab[open] .lab-empty');
    assert.match(await page.$eval('.lab-src', (el) => el.selectedOptions[0].textContent), /^Labor-/);
    await page.click('.lab-fx[data-id=tape] .lab-add');
    assert.ok(await page.$eval('#lab .kit-use input', (el) => el.checked && el.offsetParent !== null), 'Angebot für den offenen Baustein');
    await page.click('#lab .kit-store');
    await page.waitForFunction(() => !document.querySelector('#lab').open);
    const { samples } = await saved(page);
    assert.equal(samples.length, 1, 'der zweite Sound ist gleich im Baustein');
    assert.deepEqual(samples[0].lab.chain.map((l) => l.id), ['tape']);
    assert.match(samples[0].lab.from, /^Labor-/);
    // Nach dem Neuladen klingt er im Song mit seiner Kette.
    await page.reload();
    await page.waitForSelector('#sound-list .card');
    const { samples: again } = await saved(page);
    assert.deepEqual(again, samples);
  },

  'Sound-Labor: aus einem Synth gemacht, steht der Sound als Reiter im gemeinsamen Ton-Raster': async (page) => {
    await synthBaustein(page, 'Hoover');
    await page.click('#lab-open');
    await page.waitForSelector('#lab[open] .lab-src');
    await page.select('.lab-src', 'sound:hoover');
    await page.waitForSelector('.lab-tone:not([hidden])');
    await press(page, 'Gabber', '#lab .kit-starts');
    await page.waitForFunction(() => document.querySelector('.lab-wave .rec-label').textContent.startsWith('Mit Effekten'));
    await page.click('#lab .kit-store');
    await page.waitForFunction(() => !document.querySelector('#lab').open);
    await page.waitForFunction(() => document.querySelectorAll('.ed-sound').length === 2);
    const look = () => page.evaluate(() => ({
      drums: document.querySelectorAll('.ed-drums .ed-row .cell').length, grids: document.querySelectorAll('.ed-notes .ed-label').length > 0,
      tabs: [...document.querySelectorAll('.ed-sound')].map((b) => b.textContent.trim()), on: document.querySelector('.ed-sound.on').textContent,
    }));
    const seen = await look();
    assert.equal(seen.drums, 0, 'er hat noch eine Zeile bei den Drums');
    assert.deepEqual(seen.tabs, ['Hoover', 'Labor-Hoover']);
    assert.equal(seen.on, 'Labor-Hoover');
    await page.keyboard.press('Escape');
    await scrolled(page);
    const at = (p, s) => page.evaluateHandle((p, s) => [...document.querySelectorAll('.ed-notes .ed-row')].filter((r) => r.querySelector('.cell'))[p].querySelectorAll('.cell')[s], p, s);
    await hears(page, 'Ton im Raster', async () => (await at(2, 0)).click());
    const b = await savedBaustein(page), { samples } = await saved(page);
    assert.equal(samples[0].note, 'synth');
    assert.equal(b.notes.length, 1);
    assert.equal(b.notes[0].sound, samples[0].id);
    assert.ok(b.notes[0].p > 0 && !b.pattern);
    // Nach dem Neuladen steht er noch genauso da.
    await page.reload();
    await page.waitForSelector('#sound-list .card');
    assert.deepEqual(await savedBaustein(page), b);
  },

  'Labor-Synths aus alten Songs ziehen ins Ton-Raster um und klingen genau wie vorher': async (page) => {
    const wav = [...new Uint8Array(encodeWav([Float32Array.from({ length: 2 * 44100 }, (_, i) => 0.3 * Math.sin(i * 0.03 + 3 * Math.sin(i * 0.0007)) * Math.exp(-i / 50000))], 44100))];
    const out = await page.evaluate(async (wav) => {
      const url = (f) => new URL(`js/${f}.js`, location.href).href;
      const [data, samples, { Sound }, { bounceSong }] = await Promise.all(['data', 'samples', 'sounds', 'bounce'].map((f) => import(url(f))));
      const id = 'smp_altespad', row = (n, on) => Array.from({ length: n }, (_, i) => (on.includes(i) ? 1 : 0));
      const sample = { id, name: 'Labor-Dark', peak: 0.85, decay: 20, color: '#8080ff', lab: { from: 'Hoover', chain: [] }, edited: 1 };
      const song = {
        tempo: 150, songBars: 64, nextId: 9, sections: [], sounds: [], samples: [sample], volumes: { [id]: 0.8 }, muted: {},
        tracks: [1, 2].map((n) => ({ id: 'e' + n, name: 'Ebene ' + n })), free: { [id]: [250, 254] },
        bausteine: {
          b1: {
            name: 'Alt', color: '#ff4d6d', steps: 32, instruments: [id], pattern: { [id]: row(32, [0, 2, 4, 8, 12, 16, 20, 24, 30]) }, tunes: { [id]: { hard: 0.2 } },
            hitTunes: { [id]: { 4: { pitch: 5 }, 8: { pitch: -14, len: -0.5 }, 20: { pitch: 7 } } }, hitVolumes: { [id]: { 2: 0.5 } }, hitFx: { [id]: { 12: { filter: -0.5 } } },
            hitSizes: { [id]: { 12: { len: 2.5 }, 16: { len: 6, fit: 1 }, 20: { len: 5, fit: 0.5, skip: 0.2 }, 24: { len: 3, skip: 0.1 } } },
          },
          b2: { name: 'Darin', color: '#06d6a0', steps: 16, instruments: [], children: [{ baustein: 'b1', start: 0, lane: 0, speed: 2 }] },
        },
        clips: [{ track: 'e1', baustein: 'b1', start: 0 }, { track: 'e2', baustein: 'b1', start: 16, speed: 2 }, { track: 'e1', baustein: 'b2', start: 24, volume: 0.5 }, { track: 'e1', baustein: 'b1', start: 32, from: 5, to: 27 }],
      };
      const sound = new Sound(), buffer = await sound.loadSample(id, new Uint8Array(wav).buffer);
      const open = data.loadSong(data.importSong(JSON.stringify(song)));
      const before = { hits: open.bausteine.b1.hits.length, notes: open.bausteine.b1.notes.length, moved: data.drumsToNotes(open) };
      const old = await bounceSong(open, sound);
      samples.rememberWave(id, buffer);
      const moved = data.drumsToNotes(open);
      const now = await bounceSong(open, sound);
      let most = 0, peak = 0;
      const n = Math.max(old.dry[0].length, now.dry[0].length);
      for (let i = 0; i < n; i++) { const a = old.dry[0][i] || 0; peak = Math.max(peak, Math.abs(a)); most = Math.max(most, Math.abs(a - (now.dry[0][i] || 0))); }
      const again = data.loadSong(data.importSong(JSON.stringify(data.songFile(open).song)));
      return { before, moved, peak, most, lengths: [old.dry[0].length, now.dry[0].length], hits: open.bausteine.b1.hits.length, notes: open.bausteine.b1.notes, same: JSON.stringify(again.bausteine.b1.notes) === JSON.stringify(open.bausteine.b1.notes), clips: open.clips.length, tracks: open.tracks.length };
    }, wav);
    assert.deepEqual(out.before, { hits: 9, notes: 0, moved: false }, 'ohne Klang-Datei bleibt alles, wie es ist');
    assert.ok(out.moved);
    assert.equal(out.hits, 0);
    assert.deepEqual(out.notes.map((n) => [n.s, n.p]), [[0, 0], [2, 0], [4, 5], [8, -14], [12, 0], [16, 0], [20, 7], [24, 0], [30, 0]]);
    assert.ok(out.same, 'nach Speichern und Laden sind die Töne anders');
    assert.equal(out.clips, 6, 'die Schläge aus der Sound-Ebene fehlen');
    assert.ok(out.peak > 0.1, `zu leise: ${out.peak}`);
    // Längen und fehlende Anfänge sind auf Zehntel-Millisekunden gerundet, das hört niemand.
    assert.ok(out.most < out.peak * 0.03, `klingt anders als vorher: bis zu ${out.most} bei Spitze ${out.peak}, Längen ${out.lengths}`);
    // Dasselbe beim Öffnen der Seite, auch in der Bibliothek.
    await page.evaluate(async (wav) => {
      const url = (f) => new URL(`js/${f}.js`, location.href).href;
      const [data, samples] = await Promise.all(['data', 'samples'].map((f) => import(url(f))));
      const sample = { id: 'smp_altespad', name: 'Labor-Dark', peak: 0.85, decay: 20, color: '#8080ff', lab: { from: 'Hoover', chain: [] }, edited: 1 };
      await samples.putSampleData(sample.id, new Uint8Array(wav).buffer);
      samples.addToLibrary(sample);
      const b = { name: 'Alt', color: '#ff4d6d', steps: 16, instruments: ['kick', 'hoover', sample.id], pattern: { kick: [1], [sample.id]: [1, 0, 0, 0, 1] } };
      data.loadSong(data.importSong(JSON.stringify({ tempo: 150, songBars: 64, nextId: 9, sections: [], sounds: [], samples: [sample], tracks: [{ id: 'e1', name: 'Ebene 1' }], clips: [{ track: 'e1', baustein: 'b1', start: 0 }], bausteine: { b1: b } })));
    }, wav);
    await page.reload();
    await page.waitForSelector('#library .card .card-title');
    // Erst nach dem Umzug klicken, denn dabei werden die Karten neu gezeichnet. Vorher steht dort nur „Drums“.
    await page.waitForFunction(() => document.querySelector('#library .card').textContent.includes('Drums + Synth'));
    await page.click('#library .card .card-title');
    await page.waitForFunction(() => document.querySelectorAll('.ed-sound').length === 2);
    assert.equal(await page.$$eval('.ed-drums .ed-label', (all) => all.filter((x) => x.textContent.includes('Labor-Dark')).length), 0);
    await scrolled(page);
    await press(page, 'Labor-Dark', '#editor');
    await page.waitForFunction(() => document.querySelectorAll('.ed-notes .sound-block').length === 2);
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('webaudiotool.sounds.v1'))[0].note), 'synth');
    await quiet(page, 'vor dem Abspielen');
    await hears(page, 'der umgezogene Sound im Baustein', () => press(page, 'Anhören', '#editor'));
  },

  'Sound-Labor: Ergebnis zuschneiden, ein- und ausfaden': async (page) => {
    const lib = () => page.evaluate(() => JSON.parse(localStorage.getItem('webaudiotool.sounds.v1')));
    const now = (label) => page.$eval(`.lab-wave [aria-label="${label}"]`, (el) => Number(el.getAttribute('aria-valuenow')));
    const drag = async (label, f) => {
      const view = await (await page.$('.lab-wave')).boundingBox(), r = await (await page.$(`.lab-wave [aria-label="${label}"]`)).boundingBox();
      const x = r.x + r.width / 2, y = r.y + r.height / 2; // oben am Griff liegt der Punkt für den Fade
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + (view.width - 48) * f, y, { steps: 6 });
      await page.mouse.up();
    };
    await page.click('#sound-list .sound-lab');
    await page.waitForSelector('#lab[open] .lab-empty');
    await press(page, 'Gabber', '#lab .kit-starts');
    await page.waitForFunction(() => document.querySelector('.lab-wave .rec-label').textContent.startsWith('Mit Effekten'));
    const whole = await now('Ende');
    assert.ok(whole > 200, `Länge ${whole} ms`);
    await hears(page, 'nach dem Abschneiden', () => drag('Ende', -0.4));
    await drag('Anfang', 0.1);
    await drag('Fade-in', 0.1);
    await drag('Fade-out', -0.15);
    const cut = { from: await now('Anfang'), to: await now('Ende'), fadeIn: await now('Fade-in'), fadeOut: await now('Fade-out') };
    assert.ok(cut.from > 0 && cut.to < whole * 0.8 && cut.fadeIn > 10 && cut.fadeOut > 10, JSON.stringify(cut));
    // Zurück nimmt nur den letzten Schritt.
    await press(page, '↶ Zurück', '#lab');
    assert.equal(await now('Fade-out'), 0);
    assert.equal(await now('Ende'), cut.to);
    await page.focus('.lab-wave [aria-label="Fade-out"]');
    for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowLeft');
    assert.equal(await now('Fade-out'), 50);
    await openFeedback(page, () => page.click('#lab .kit-share'));
    assert.match(await feedbackText(page), /Danach zugeschnitten: von \d+ ms bis \d+ ms.*Fade-out 50 ms/);
    await page.evaluate(() => document.querySelector('#feedback').closest('dialog').close());
    await page.click('#lab .kit-store');
    await page.waitForFunction(() => !document.querySelector('#lab').open);
    const [{ lab }] = await lib();
    assert.deepEqual(lab.cut, { from: cut.from, to: cut.to, fadeIn: cut.fadeIn, fadeOut: 50 });

    // Nach dem Neuladen ist alles wieder da und lässt sich zurücknehmen.
    await page.reload();
    await press(page, 'Eigene Sounds', '#sound-tabs');
    await page.waitForSelector('#sound-list .sound-card .sound-len');
    await hears(page, 'zugeschnittener Sound', () => page.click('#sound-list .sound-card .sound-wave'));
    await press(page, 'Edit', '#sound-list');
    await page.waitForFunction((to) => document.querySelector('.lab-wave [aria-label="Ende"]')?.getAttribute('aria-valuenow') === String(to), {}, cut.to);
    await page.click('.lab-uncut');
    // Das Klicken im Anschlag der Kick ist jedes Mal etwas anders. Dadurch endet sie bis zu 12 ms früher oder später.
    const uncut = await now('Ende');
    assert.ok(Math.abs(uncut - whole) <= 15, `wieder ganz: ${uncut} statt ${whole} ms`);
    await page.click('#lab .kit-store');
    await page.waitForFunction(() => !document.querySelector('#lab').open);
    assert.equal((await lib())[0].lab.cut, undefined);

    // Der Klang selbst: Länge stimmt, vorne und hinten weich, ohne Zuschnitt genau das Original.
    const { seconds, first, last, same } = await page.evaluate(async () => {
      const { renderLab } = await import('./js/lab-fx.js');
      const raw = new AudioBuffer({ numberOfChannels: 2, length: 44100, sampleRate: 44100 });
      for (const c of [0, 1]) raw.copyToChannel(Float32Array.from({ length: 44100 }, (_, i) => Math.sin(i / 10) * 0.5), c);
      const { buffer } = await renderLab(raw, { chain: [], cut: { from: 100, to: 600, fadeIn: 100, fadeOut: 100 } }, 150);
      const d = buffer.getChannelData(1), peak = (a, b) => Math.max(...d.slice(a, b).map(Math.abs));
      return { seconds: buffer.duration, first: peak(0, 400) / peak(10000, 11000), last: peak(d.length - 400) / peak(10000, 11000), same: (await renderLab(raw, { chain: [] }, 150)).buffer === raw };
    });
    assert.ok(Math.abs(seconds - 0.5) < 0.001, `${seconds} s`);
    assert.ok(first < 0.3 && last < 0.3, `Ränder ${first}, ${last}`);
    assert.ok(same);
  },

  'Sound-Labor: Stück aus der Mitte einer Hi-Hat ohne Effekte': async (page) => {
    await page.click('#sound-list .sound-lab');
    await page.waitForSelector('#lab[open] .lab-empty');
    const now = (label) => page.$eval(`.lab-wave [aria-label="${label}"]`, (el) => Number(el.getAttribute('aria-valuenow')));
    // Das Ende vom Klang ist fast still. Trotzdem müssen alle Griffe im Bild sein, bei jedem Sound.
    for (const key of ['sound:hat', 'sound:clap', 'sound:openhat']) {
      await page.select('.lab-src', key);
      await page.waitForFunction((k) => document.querySelector('.lab-src').value === k && document.querySelector('.lab-wave .rec-label').textContent.startsWith('Ohne Effekte'), {}, key);
      const outside = await page.evaluate(() => {
        const r = document.querySelector('.lab-wave').getBoundingClientRect();
        return [...document.querySelectorAll('.lab-wave [role="slider"]')].filter((el) => { const b = el.getBoundingClientRect(); return b.left < r.left || b.right > r.right; }).map((el) => el.getAttribute('aria-label'));
      });
      assert.deepEqual(outside, [], `${key}: nicht im Bild`);
    }
    const drag = async (label, f) => {
      const view = await (await page.$('.lab-wave')).boundingBox(), r = await (await page.$(`.lab-wave [aria-label="${label}"]`)).boundingBox();
      const x = r.x + r.width / 2, y = r.y + r.height / 2;
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + (view.width - 48) * f, y, { steps: 6 });
      await page.mouse.up();
    };
    const whole = await now('Ende');
    await drag('Anfang', 0.2);
    await hears(page, 'Stück aus der Mitte', () => drag('Ende', -0.5));
    const from = await now('Anfang'), to = await now('Ende');
    assert.ok(Math.abs(from / whole - 0.2) < 0.02 && Math.abs(to / whole - 0.5) < 0.02, `${from} bis ${to} von ${whole} ms`);
    await page.click('#lab .kit-store');
    await page.waitForFunction(() => !document.querySelector('#lab').open);
    const [{ lab }] = await page.evaluate(() => JSON.parse(localStorage.getItem('webaudiotool.sounds.v1')));
    assert.deepEqual(lab.cut, { from, to });
  },

  'Sound-Labor: Angefangenes wartet, Text für Claude nennt die Kette': async (page) => {
    await page.click('#sound-list .sound-lab');
    await page.waitForSelector('#lab[open] .lab-empty');
    await press(page, 'Hinten kaputt', '#lab .kit-starts');
    await openFeedback(page, () => page.click('#lab .kit-share'));
    const out = await feedbackText(page);
    for (const part of ['Aus dem Sound-Labor, gemacht aus „Kick“', '1. Bitcrush: Stärke 85 %', 'Verlauf von „', 'Allein gemessen']) assert.ok(out.includes(part), `„${part}“ fehlt im Text`);
    await page.evaluate(() => { for (const d of document.querySelectorAll('dialog[open]')) d.close(); });
    await page.click('#lab-open');
    await page.waitForSelector('#lab[open] .lab-card');
    assert.equal((await page.$$('.lab-card')).length, 2);
  },

  'Für Claude: eine Aufnahme mit Effekten': async (page) => {
    await record(page);
    await press(page, 'Monster', '#rec .kit-starts');
    await openFeedback(page, () => page.click('#rec .kit-share'));
    const out = await feedbackText(page);
    for (const part of ['Eigene Aufnahme', 'Höhe und Tempo: Stimme −9', 'Allein gemessen']) assert.ok(out.includes(part), `„${part}“ fehlt im Text`);
  },

  'Für Claude: was an einzelnen Stellen eingestellt ist, steht im Text': async (page) => {
    await page.evaluate(() => {
      const { current } = JSON.parse(localStorage.getItem('webaudiotool.songs.v1'));
      const kick = { kit: 'kick', params: { start: 1222, fall: 205, tone: 66, len: 590, click: 40, drive: 38, bite: 32, bright: 60, rumble: 39, to: 264, off: ['click'] }, peak: 1, decay: 9, edited: 1 };
      localStorage.setItem(`webaudiotool.song.${current}`, JSON.stringify({
        tempo: 150, songBars: 64, nextId: 9, sections: [], sounds: [], volumes: { smp_a: 0.8, master: 0.9 }, muted: { hat: true },
        samples: [{ ...kick, id: 'smp_a', name: 'Meine Kick' }, { ...kick, id: 'smp_b', name: 'Meine Kick' }, { id: 'smp_weg', name: 'Gesang', peak: 0.8, decay: 9 }],
        tracks: [{ id: 'e1', name: 'Ebene 1', fxCurves: { gate: [[0, 0], [144, 1]] }, fxLane: 'gate' }, { id: 'e2', name: 'Ebene 2', muted: true, fx: { room: 0.4 } }],
        bausteine: {
          b1: { name: 'Baustein', color: '#ff4d6d', steps: 16, volume: 0.7, fx: { drive: 0.3 }, pattern: { smp_a: [1, 0, 0, 0, 1], smp_b: [0, 0, 1], hat: [1], smp_weg: [1] },
            tunes: { smp_a: { pitch: 3 } }, hitFx: { smp_a: { 4: { echo: 0.5 } } }, soundVolumes: { smp_a: 0.4 }, hitVolumes: { smp_a: { 4: 0.6 }, hat: { 0: 1, 3: 0.5 } }, hitTunes: { smp_b: { 2: { pitch: -5 } } }, hitSizes: { smp_weg: { 0: { len: 6, fit: 1 } } } },
          b2: { name: 'Baustein', color: '#4895ef', steps: 16, notes: [{ s: 6, p: -5, len: 2.5, sound: 'acid', v: 0.5 }], children: [{ baustein: 'b1', start: 1, lane: 0, speed: 2 }] },
        },
        clips: [{ track: 'e1', baustein: 'b1', start: 0 }, { track: 'e1', baustein: 'b1', start: 4 }, { track: 'e1', baustein: 'b2', start: 6, volume: 0.5 }, { track: 'e2', baustein: 'b1', start: 9, from: 4, to: 12 }],
        free: { kick: [0, 5] },
      }));
    });
    await page.reload();
    await page.waitForSelector('#sound-list .card');
    await openFeedback(page, async () => { await page.click('#song-btn'); await page.click('#song-feedback'); });
    const out = await feedbackText(page);
    for (const part of [
      'Zerhacken-Kurve: 1 = aus, 10 = 100 %', '- 1 → 3: Baustein [b1] ×2', '- 2.3 → 3.3: Baustein [b2] · 50 % (überlappt mit dem davor)', '### Ebene 2 (stumm)', 'Effekte: Hall 40 %',
      '- 3.2 → 3.4: Baustein [b1] · gekürzt: nur Steps 5 bis 12 von 16', 'Kick: 1, 1.2.2', 'Volume 70 % · Effekte: Verzerrung 30 %', '- Meine Kick [smp_a] (höher +3 · Volume 40 %): `x... x...', 'Schlag 1.2: Volume 60 % · Echo 50 %', 'Schlag 1.1.3: tiefer −5',
      'Schlag 1: Länge 6 Steps gestaucht', '1.2.3: -5, 2.5 · Volume 50 %', '„Baustein [b1]“: 1.2 → 1.4 · 2×', 'im Mixer auf 80 %', 'stumm im Mixer', 'Gesamtlautstärke: im Mixer auf 90 %',
      'Klick (ausgeschaltet)', 'Starthöhe 1222 Hz', 'von 0 ms bis 264 ms', 'die Klang-Datei fehlt', '| 1 |',
    ]) assert.ok(out.includes(part), `„${part}“ fehlt im Text:\n${out.slice(0, out.indexOf('## Daten'))}`);
  },
};

// Eine halbe Sekunde Ton als WAV-Datei.
function sineWav(rate = 44100, sec = 0.5) {
  const n = Math.round(rate * sec), b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 440 * i) / rate) * 16000), 44 + i * 2);
  return b;
}

// Drei „Wörter“ mit Pausen und etwas Rauschen: ab 100, 550 und 1300 ms.
function sentenceWav(rate = 44100) {
  const d = new Float32Array(1.8 * rate);
  let seed = 1;
  for (let i = 0; i < d.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    d[i] = 0.001 * (seed / 2147483648 - 1);
    for (const [from, long, hz] of [[0.1, 0.3, 180], [0.55, 0.4, 240], [1.3, 0.3, 210]]) {
      const u = i / rate - from;
      if (u > 0 && u < long) for (let k = 1; k < 9; k++) d[i] += (0.25 / k) * Math.sin(2 * Math.PI * hz * k * u) * Math.min(1, u / 0.015, (long - u) / 0.05);
    }
  }
  return Buffer.from(encodeWav(d, rate));
}
