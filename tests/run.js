// Testet das Tool in echtem Firefox und in Chrome. Aufruf und Optionen stehen in CLAUDE.md.

import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { homedir, tmpdir } from 'node:os';
import { extname, join, resolve, sep } from 'node:path';
import { parseArgs } from 'node:util';
import puppeteer from 'puppeteer-core';
import { CHECKS } from './checks.js';
import { listenIn } from './listen.js';

const { values: opt } = parseArgs({ options: {
  browser: { type: 'string' }, // firefox oder chrome, fehlt = beide
  only: { type: 'string' },    // nur Tests, deren Name diesen Text enthält, mehrere mit | dazwischen
  root: { type: 'string', default: resolve(import.meta.dirname, '..') }, // anderer Stand des Tools
  shots: { type: 'string' },   // Ordner für Bilder von fehlgeschlagenen Tests
} });

const HOME_DIR = process.env.WAT_TEST_HOME || join(homedir(), '.cache/webaudiotool-tests');
const ENV_BIN = join(HOME_DIR, 'env/bin');
const TIMEOUT = 60_000;
const WINDOWS = 2; // so viele Fenster testen pro Browser gleichzeitig

const BROWSERS = {
  firefox: {
    paths: [process.env.FIREFOX_PATH, join(ENV_BIN, 'firefox')],
    options: { browser: 'firefox', extraPrefsFirefox: {
      'media.navigator.streams.fake': true,        // Test-Mikrofon mit Dauerton
      'media.navigator.permission.disabled': true, // ohne Nachfrage
    } },
  },
  chrome: {
    paths: [process.env.CHROME_PATH, '/opt/pw-browsers/chromium', '/usr/bin/google-chrome'],
    options: { browser: 'chrome', args: ['--no-sandbox', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] },
  },
};

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.mp3': 'audio/mpeg' };

function serve(root) {
  const server = createServer(async (req, res) => {
    const path = new URL(req.url, 'http://x').pathname;
    const file = join(root, path === '/' ? 'index.html' : decodeURIComponent(path));
    try {
      if (!file.startsWith(root + sep)) throw new Error('außerhalb');
      const body = await readFile(file);
      res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }).end(body);
    } catch { res.writeHead(path === '/favicon.ico' ? 204 : 404).end(); }
  });
  return new Promise((done) => server.listen(0, '127.0.0.1', () => done(server)));
}

// Ohne Soundkarte startet Firefox den Klang gar nicht erst. Deshalb läuft nebenher eine virtuelle.
async function startSoundCard(dir) {
  const bin = join(ENV_BIN, 'pulseaudio');
  if (!existsSync(bin)) return null;
  const socket = join(dir, 'pulse.sock');
  const child = spawn(bin, ['-n', '--daemonize=no', '--exit-idle-time=-1', '--use-pid-file=no',
    '-L', 'module-null-sink', '-L', `module-native-protocol-unix socket=${socket} auth-anonymous=1`],
  { stdio: 'ignore', env: { ...process.env, HOME: dir, XDG_RUNTIME_DIR: dir } });
  for (let i = 0; i < 50 && !existsSync(socket); i++) await new Promise((r) => setTimeout(r, 100));
  if (!existsSync(socket)) { child.kill(); throw new Error('Die virtuelle Soundkarte startet nicht.'); }
  return { server: `unix:${socket}`, stop: () => child.kill() };
}

function withTimeout(promise) {
  let timer;
  const late = new Promise((_, fail) => { timer = setTimeout(() => fail(new Error(`nach ${TIMEOUT / 1000} s nicht fertig`)), TIMEOUT); });
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}

// Jeder Test bekommt eine frische Seite mit leerem Speicher. Jede Fehlermeldung der Seite lässt ihn scheitern.
async function runCheck(browser, url, name, check) {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(`Fehler auf der Seite: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`Konsole: ${m.text()}`); });
  try {
    await page.setViewport({ width: 1400, height: 900 });
    await page.evaluateOnNewDocument(listenIn);
    await page.goto(url);
    await page.waitForSelector('#sound-list .card');
    await withTimeout(check(page));
  } catch (err) { errors.unshift(err.message); }
  if (errors.length && opt.shots) {
    mkdirSync(opt.shots, { recursive: true });
    await page.screenshot({ path: join(opt.shots, `${name.replace(/[^\p{L}\p{N}]+/gu, '-')}.png`) }).catch(() => {});
  }
  await context.close();
  return errors;
}

// Alle Tests in einem Browser. Gibt zurück, wie viele fehlgeschlagen sind.
async function testBrowser(name, url, card) {
  const { paths, options } = BROWSERS[name];
  const executablePath = paths.find((p) => p && existsSync(p));
  if (!executablePath) {
    // Ein fehlender Browser ist ein Fehler, sonst fällt nicht auf, dass er nie getestet wurde.
    console.log(`✗ ${name} fehlt. Bitte einmal „npm run setup“ ausführen.`);
    return 1;
  }
  const waiting = [...checks];
  let bad = 0;
  await Promise.all(Array.from({ length: Math.min(WINDOWS, checks.length) }, async () => {
    const browser = await puppeteer.launch({ ...options, executablePath, headless: true, env: { ...process.env, ...(card && { PULSE_SERVER: card.server }) } });
    try {
      const version = await browser.version();
      while (waiting.length) {
        const [title, check] = waiting.shift();
        const errors = await runCheck(browser, url, `${name} ${title}`, check);
        console.log(`${errors.length ? '✗' : '✓'} ${version} · ${title}${errors.map((e) => `\n    ${e}`).join('')}`);
        if (errors.length) bad++;
      }
    } finally { await browser.close(); }
  }));
  return bad;
}

const names = opt.browser ? [opt.browser] : Object.keys(BROWSERS);
const checks = Object.entries(CHECKS).filter(([name]) => !opt.only || opt.only.split('|').some((part) => name.includes(part)));
if (names.some((n) => !BROWSERS[n])) throw new Error(`Unbekannter Browser. Es gibt: ${Object.keys(BROWSERS).join(', ')}`);
if (!checks.length) throw new Error(`Kein Test heißt wie „${opt.only}“.`);

const dir = mkdtempSync(join(tmpdir(), 'wat-'));
const server = await serve(resolve(opt.root));
let card, failed = 0;
try {
  card = await startSoundCard(dir);
  const url = `http://127.0.0.1:${server.address().port}/`;
  const results = await Promise.all(names.map((name) => testBrowser(name, url, card)));
  failed = results.reduce((sum, n) => sum + n, 0);
} finally {
  card?.stop();
  server.close();
  rmSync(dir, { recursive: true, force: true });
}
console.log(failed ? `\n${failed} fehlgeschlagen` : '\nAlles in Ordnung');
process.exitCode = failed ? 1 : 0;
