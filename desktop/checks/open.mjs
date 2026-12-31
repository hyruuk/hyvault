// The app itself, on this computer, with an invented vault on a small GitHub (android/checks/phone/github.mjs).
//   node open.mjs PROGRAM FOLDER      PROGRAM: built with -c.extraMetadata.github=http://127.0.0.1:18080
// Screenshots go to FOLDER. No dialog of the system is opened: nothing here could close one.

import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const [program, shots] = process.argv.slice(2).map((path) => resolve(path));
const root = fileURLToPath(new URL('../../', import.meta.url));
const { chromium } = await import(pathToFileURL(createRequire(join(root, 'app/')).resolve('playwright-core')).href).then((m) => m.default ?? m);
const GITHUB = 'http://127.0.0.1:18080', REPO = 'sam/my-vault', KEY = 'github_pat_ONLY_FOR_THE_TEST_ON_A_COMPUTER';
const profile = mkdtempSync(join(tmpdir(), 'hyvault-check-'));
mkdirSync(shots, { recursive: true });

const wait = (ms) => new Promise((done) => { setTimeout(done, ms); });
async function until(what, test, most = 30_000) {
  for (const end = Date.now() + most; Date.now() < end; await wait(250)) {
    const found = await Promise.resolve().then(test).catch(() => undefined);
    if (found) return found;
  }
  throw new Error(`Never happened: ${what}`);
}
const github = async (path, body) => (await fetch(`${GITHUB}/test/${path}`, body && { method: 'POST', body: JSON.stringify(body) })).json();

const server = spawn(process.execPath, [join(root, 'android/checks/phone/github.mjs'), '18080', REPO, KEY], { stdio: ['ignore', 'ignore', 'inherit'] });
let running, browser, page, problems = [], lost = [];

async function open() {
  running = spawn(program, ['--remote-debugging-port=9333', `--user-data-dir=${profile}`], { stdio: ['ignore', 'inherit', 'inherit'] });
  browser = await until('the app', () => chromium.connectOverCDP('http://127.0.0.1:9333'), 60_000);
  page = await until('its window', () => browser.contexts()[0].pages()[0]);
  page.setDefaultTimeout(20_000);
  page.on('response', (res) => { const why = res.headers()['x-offline']; if (why) lost.push(`${new Date().toISOString().slice(17, 23)} ${why}`); });
  page.on('pageerror', (err) => problems.push(String(err)));
  page.on('console', (m) => m.type() === 'error' && !/503|Failed to load resource|file:\/\/\/nowhere/.test(m.text()) && problems.push(m.text()));
}
async function close() {
  const gone = new Promise((done) => { running.once('exit', done); });
  // As a person closes it: killed, Windows would not have written yet what opens the key.
  const cdp = await browser.newBrowserCDPSession().catch(() => undefined);
  await cdp?.send('Browser.close').catch(() => undefined);
  await Promise.race([gone, wait(10_000).then(() => running.kill())]);
  await browser.close().catch(() => undefined);
}
const go = (hash) => page.evaluate((to) => { location.hash = to; }, hash);
const shot = (name) => page.screenshot({ path: join(shots, `${name}.png`) });

const steps = {
  async 'a first start asks for the vault'() {
    await page.waitForURL('hyvault://app/setup.html');
    await page.getByText('Version ').waitFor();
    await shot('1-setup');
    await page.fill('#repo', REPO);
    await page.fill('#key', KEY.replace('ONLY', 'WRONG'));
    await page.click('#go');
    await page.getByText('GitHub does not know this key').waitFor();
  },
  async 'the right key opens it'() {
    await page.fill('#key', KEY);
    await page.click('#go');
    await page.getByText('Choose a cover').first().waitFor();
    await wait(1000);
    await shot('2-today');
  },
  async 'the key is not in the files of the app'() {
    const files = readdirSync(join(profile, 'vault')).filter((name) => name.endsWith('.json'));
    if (!files.length) throw new Error('nothing was kept');
    if (files.some((name) => readFileSync(join(profile, 'vault', name), 'utf8').includes(KEY))) throw new Error('the key can be read');
  },
  async 'every page opens'() {
    for (const name of ['assistant', 'tasks', 'projects', 'inbox', 'notes', 'graph', 'memory', 'search']) {
      await go(`#/${name}`);
      await wait(700);
      if (!await page.evaluate(() => document.querySelector('main')?.innerText.trim())) throw new Error(`${name} is empty`);
    }
  },
  async 'a note is written in place'() {
    await go(`#/notes/${encodeURIComponent('notes/fleeting/The hour nobody owns.md')}`);
    await page.locator('.is-page .cm-line').first().click();
    await page.keyboard.type('Written on a computer. ');
    await wait(500);
    await shot('3-note');
    await page.click('.editor-save');
    await until('the note on GitHub', async () => JSON.stringify((await github('commits'))[0].files).includes('Written on a computer.'));
  },
  async 'a link of a note stays out of the window'() {
    await page.evaluate(() => { const a = document.createElement('a'); a.href = 'file:///nowhere'; a.id = 'away'; document.body.append(a); a.click(); });
    await wait(500);
    if (!page.url().startsWith('hyvault://app/')) throw new Error(page.url());
  },
  async 'without a connection, it is read and written, even after a restart'() {
    await github('state', { offline: true });
    await close();
    await open();
    await page.getByText('Choose a cover').first().waitFor();
    await go(`#/notes/${encodeURIComponent('notes/fleeting/The hour nobody owns.md')}`);
    await page.locator('.is-page .cm-line').first().click();
    await page.keyboard.type('Offline too. ');
    await page.click('.editor-save');
    await page.getByText('Saved here').waitFor();
    await shot('4-offline');
    await close();
    await open();
    await page.getByText('Choose a cover').first().waitFor();
    lost.push('back');
    await github('state', { offline: false });
    await page.click('.nav-tools .sync');
    await until('the offline text on GitHub', async () => JSON.stringify((await github('commits')).slice(0, 3)).includes('Offline too.'));
  },
  async 'the settings of the app open and close'() {
    await page.evaluate(() => globalThis.hyvault.settings());
    await page.waitForURL('hyvault://app/setup.html');
    await page.locator('#leave').waitFor();
    await shot('5-connection');
    await page.click('#back');
    await page.getByText('Choose a cover').first().waitFor();
  },
};

let failed = 0;
try {
  await until('the small GitHub', () => github('commits'));
  await open();
  for (const [name, step] of Object.entries(steps)) {
    try { await step(); console.log('ok     ', name); } catch (err) {
      failed++;
      console.log('FAILED ', name, '\n       ', String(err).slice(0, 600), '\n       ', await page.url(), (await page.evaluate(() => document.body.innerText).catch(() => '')).slice(0, 300).replaceAll('\n', ' | '));
      if (lost.length) console.log('        not reached:', lost.slice(-12).join(', '), 'now', new Date().toISOString().slice(17, 23));
      await shot(`failed-${failed}`).catch(() => undefined);
    }
  }
  for (const said of new Set(problems)) console.log('app says:', said.slice(0, 400));
} catch (err) { failed++; console.log('FAILED ', String(err)); }
await close().catch(() => undefined);
server.kill();
process.exit(failed || problems.length ? 1 : 0);
