// hyvault in a window of its own, on Linux, Windows and macOS: the pages of the app (app/src/alone/), and what they
// may ask of this computer (vault.js).

import { app, BrowserWindow, dialog, ipcMain, Menu, net, Notification, protocol, safeStorage, screen, session, shell } from 'electron';
import { readFileSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { isRepo, newer, repository, Vault } from './vault.js';

const HOME = 'hyvault://app/', SETUP = `${HOME}setup.html`;
const RELEASES = 'https://github.com/hyruuk/hyvault/releases/latest';
const root = join(import.meta.dirname, '..');
/** `github`: a server on this computer, in an app built to be tested (checks/). */
const { github } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
const POLICY = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; "
  + "img-src 'self' data: blob:; connect-src 'self'; worker-src 'self' blob:; base-uri 'none'; form-action 'none'";

protocol.registerSchemesAsPrivileged([{ scheme: 'hyvault', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }]);
app.enableSandbox();

let window, vault, looked = 0, latest = '';

// ---------------------------------------------------------------- what the pages receive

async function file(path) {
  const type = TYPES[extname(path)], own = ['setup.html', 'setup.js', 'setup.css'].includes(path);
  try {
    if (!type || path !== normalize(path).replaceAll('\\', '/') || path.startsWith('.')) throw new Error();
    return new Response(await readFile(join(root, own ? 'src' : 'pages', path)), { headers: { 'Content-Type': `${type}; charset=utf-8`, 'Content-Security-Policy': POLICY, 'X-Content-Type-Options': 'nosniff' } });
  } catch { return new Response(null, { status: 404 }); }
}

function serve(request) {
  const { host, pathname } = new URL(request.url);
  if (host !== 'app') return new Response(null, { status: 403 });
  if (pathname.startsWith('/github/')) return vault.answer(pathname.slice('/github/'.length), request.headers.get('Accept') ?? undefined);
  return file(pathname === '/' ? 'index.html' : pathname.slice(1));
}

/** Only the page of this window, and only that one: not a frame, nor another address. */
const from = (event, setup) => event.senderFrame && !event.senderFrame.parent && event.senderFrame.url.startsWith(HOME)
  && (new URL(event.senderFrame.url).pathname === '/setup.html') === setup;

const asked = {
  about: () => vault.about(), hold: (...args) => vault.hold(...args), forget: () => vault.forget(),
  keep: (name, text) => vault.keep(name, text), kept: (name) => vault.kept(name),
  colour: (value) => { if (/^#[0-9a-f]{6}$/i.test(value)) { window.setBackgroundColor(value); remember({ colour: value }); } },
  settings: () => { void window.loadURL(SETUP); },
};

ipcMain.on('hyvault', (event, name, args) => {
  let answer = null; // once: the page gets the first one
  try { if (from(event, false) && Object.hasOwn(asked, name)) answer = asked[name](...args) ?? null; } catch { /* null */ }
  event.returnValue = answer;
});

const setup = {
  state: () => ({ connected: vault.connected, repo: vault.settings.repo ?? '', version: app.getVersion(), latest, plain: !sealing() }),
  async connect(repo, key) {
    let done = await vault.connect(repo, key);
    if (done.open) {
      const { response } = await dialog.showMessageBox(window, { type: 'warning', buttons: ['Cancel', 'Open it anyway'], defaultId: 0, cancelId: 0, message: 'Anyone can read this repository',
        detail: `${repository(repo)} is public on GitHub. A vault should be private: you can change it in the settings of the repository.` });
      if (!response) return '';
      done = await vault.connect(repo, key, true);
    }
    if (!done.wrong) void window.loadURL(HOME);
    return done.wrong ?? '';
  },
  async disconnect() {
    const { response } = await dialog.showMessageBox(window, { type: 'question', buttons: ['Cancel', 'Disconnect'], defaultId: 0, cancelId: 0, message: 'Disconnect this computer?',
      detail: 'The key and the copy of your vault are erased from here. Your vault on GitHub does not change. What you wrote without a connection, and is not there yet, is lost.' });
    if (!response) return;
    vault.disconnect();
    await session.defaultSession.clearStorageData();
    void window.loadURL(SETUP);
  },
  key(typed) {
    const url = new URL('https://github.com/settings/personal-access-tokens/new'), repo = repository(String(typed));
    for (const [name, value] of Object.entries({ name: 'hyvault on my computer', description: 'Reads and writes my vault from the hyvault app.', contents: 'write', expires_in: '366' })) url.searchParams.set(name, value);
    if (isRepo(repo)) url.searchParams.set('target_name', repo.split('/')[0]);
    return shell.openExternal(url.href);
  },
  update: () => shell.openExternal(RELEASES),
  back: () => { if (vault.connected) void window.loadURL(HOME); },
};

ipcMain.handle('hyvault.setup', (event, name, args) => {
  if (!from(event, true) || !Object.hasOwn(setup, name)) throw new Error('Not for this page');
  return setup[name](...args);
});

// ---------------------------------------------------------------- the key

/** Whether the system keeps the key. A Linux without a keyring does not: it is then only a file of yours. */
const sealing = () => safeStorage.isEncryptionAvailable() && !(process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text');
const seal = (key) => (sealing() ? `s:${safeStorage.encryptString(key).toString('base64')}` : `p:${Buffer.from(key).toString('base64')}`);
function unseal(sealed) {
  const bytes = Buffer.from(sealed.slice(2), 'base64');
  return sealed.startsWith('s:') ? safeStorage.decryptString(bytes) : bytes.toString();
}

// ---------------------------------------------------------------- the window

const place = () => join(app.getPath('userData'), 'window.json');
let remembered = {};
function remember(more) {
  remembered = { ...remembered, ...more };
  try { writeFileSync(place(), JSON.stringify(remembered)); } catch { /* it opens as the first time */ }
}

const outside = (url) => { if (/^(https?|mailto):/.test(url)) void shell.openExternal(url); };

function open() {
  const { bounds, colour = '#100e12' } = remembered;
  const visible = bounds && screen.getAllDisplays().some(({ workArea: w }) => bounds.x < w.x + w.width - 80 && bounds.x + bounds.width > w.x + 80 && bounds.y >= w.y - 10 && bounds.y < w.y + w.height - 80);
  window = new BrowserWindow({ width: 1180, height: 820, ...(visible ? bounds : {}), minWidth: 360, minHeight: 480, backgroundColor: colour, title: 'hyvault', autoHideMenuBar: true,
    ...(process.platform === 'linux' ? { icon: join(root, 'src', 'icon.png') } : {}),
    webPreferences: { preload: join(import.meta.dirname, 'preload.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false } });
  const { webContents } = window;
  webContents.setWindowOpenHandler(({ url }) => { outside(url); return { action: 'deny' }; });
  webContents.on('will-navigate', (event) => { if (!event.url.startsWith(HOME)) { event.preventDefault(); outside(event.url); } });
  webContents.on('context-menu', (_event, { isEditable, selectionText, misspelledWord, dictionarySuggestions }) => {
    const words = misspelledWord ? dictionarySuggestions.map((word) => ({ label: word, click: () => webContents.replaceMisspelling(word) })) : [];
    const items = isEditable ? [...words, ...(words.length ? [{ type: 'separator' }] : []), { role: 'cut' }, { role: 'copy' }, { role: 'paste' }] : selectionText.trim() ? [{ role: 'copy' }] : [];
    if (items.length) Menu.buildFromTemplate(items).popup({ window });
  });
  window.on('close', () => remember({ bounds: window.getNormalBounds() }));
  window.on('closed', () => { window = undefined; });
  window.on('focus', () => { void look(); });
  void window.loadURL(vault.connected ? HOME : SETUP);
}

/** A newer version, from the public releases: asked at most every six hours, and it says nothing about you or your vault. */
async function look() {
  if (!app.isPackaged || github || Date.now() - looked < 6 * 3600_000) return;
  looked = Date.now();
  try {
    const res = await net.fetch('https://api.github.com/repos/hyruuk/hyvault/releases/latest', { headers: { Accept: 'application/vnd.github+json' } });
    const found = res.ok ? newer(await res.json(), app.getVersion()) : '';
    if (!found || found === latest) return;
    latest = found;
    const told = new Notification({ title: `hyvault ${found} is ready`, body: 'Click to download it.' });
    told.on('click', () => { void shell.openExternal(RELEASES); });
    told.show();
  } catch { /* later */ }
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => {
    if (!window) return open();
    if (window.isMinimized()) window.restore();
    window.focus();
  });
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
  app.whenReady().then(() => {
    app.setAppUserModelId('org.hyvault.desktop');
    session.defaultSession.setPermissionRequestHandler((_contents, permission, answer) => answer(permission === 'clipboard-sanitized-write'));
    protocol.handle('hyvault', serve);
    vault = new Vault({ folder: join(app.getPath('userData'), 'vault'), seal, unseal, ...(github ? { api: github } : {}) });
    try { remembered = JSON.parse(readFileSync(place(), 'utf8')); } catch { /* the first time */ }
    Menu.setApplicationMenu(Menu.buildFromTemplate([
      ...(process.platform === 'darwin' ? [{ role: 'appMenu' }] : []), { role: 'editMenu' },
      { label: 'View', submenu: [{ role: 'reload' }, { type: 'separator' }, { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen' }] },
      { role: 'windowMenu' },
    ]));
    open();
    app.on('activate', () => { if (!window) open(); });
    void look();
  });
}
