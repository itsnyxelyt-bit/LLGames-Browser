const { app, BrowserWindow, WebContentsView, ipcMain, Menu, dialog, clipboard, session } = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL, fileURLToPath } = require('url');

const TOOLBAR_H = 86;
const NEWTAB_FILE = path.join(__dirname, 'newtab.html');
const HOME = pathToFileURL(NEWTAB_FILE).href;
const DOWNLOADS_FILE = path.join(__dirname, 'downloads.html');
const DOWNLOADS_URL = pathToFileURL(DOWNLOADS_FILE).href;
const setupDownloads = require('./downloads');

let win;
let tabs = [];
let activeId = null;
let nextId = 1;

function normalize(input) {
  input = (input || '').trim();
  if (!input) return HOME;
  if (/^(https?|file|about|chrome):/i.test(input)) return input;
  const looksLikeHost =
    !/\s/.test(input) &&
    (/^localhost(:\d+)?(\/.*)?$/i.test(input) ||
      /^(\d{1,3}\.){3}\d{1,3}(:\d+)?(\/.*)?$/.test(input) ||
      /^[\w-]+(\.[\w-]+)+(:\d+)?(\/.*)?$/.test(input));
  if (looksLikeHost) return 'https://' + input;
  return 'https://www.google.com/search?q=' + encodeURIComponent(input);
}

const getTab = (id) => tabs.find((t) => t.id === id);

function canBack(wc) {
  return wc.navigationHistory ? wc.navigationHistory.canGoBack() : wc.canGoBack();
}
function canForward(wc) {
  return wc.navigationHistory ? wc.navigationHistory.canGoForward() : wc.canGoForward();
}

function sendState() {
  if (!win || win.isDestroyed()) return;
  win.webContents.send('state', {
    activeId,
    tabs: tabs.map((t) => {
      const wc = t.view.webContents;
      return {
        id: t.id,
        title: t.title || wc.getTitle() || 'New Tab',
        url: wc.getURL(),
        favicon: t.favicon || '',
        loading: wc.isLoading(),
        canGoBack: canBack(wc),
        canGoForward: canForward(wc),
      };
    }),
  });
}

function layout() {
  if (!win || win.isDestroyed()) return;
  const [w, h] = win.getContentSize();
  for (const t of tabs) {
    const active = t.id === activeId;
    t.view.setVisible(active);
    if (active) t.view.setBounds({ x: 0, y: TOOLBAR_H, width: w, height: Math.max(0, h - TOOLBAR_H) });
  }
}

function createTab(url = HOME) {
  const view = new WebContentsView({
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, preload: path.join(__dirname, 'newtab-preload.js') },
  });
  const tab = { id: nextId++, view, title: '', favicon: '' };
  tabs.push(tab);
  win.contentView.addChildView(view);

  const wc = view.webContents;
  wc.setWindowOpenHandler(({ url }) => {
    createTab(url);
    return { action: 'deny' };
  });
  wc.on('context-menu', (_e, params) => showContextMenu(wc, params));
  wc.on('before-input-event', handleShortcut);
  wc.on('page-title-updated', (_e, title) => { tab.title = title; sendState(); });
  wc.on('page-favicon-updated', (_e, favicons) => { tab.favicon = favicons[0] || ''; sendState(); });
  for (const ev of ['did-navigate', 'did-navigate-in-page', 'did-start-loading', 'did-stop-loading', 'did-fail-load']) {
    wc.on(ev, sendState);
  }

  wc.loadURL(normalize(url));
  switchTab(tab.id);
  return tab;
}

function switchTab(id) {
  if (!getTab(id)) return;
  activeId = id;
  layout();
  getTab(id).view.webContents.focus();
  sendState();
}

function closeTab(id) {
  const i = tabs.findIndex((t) => t.id === id);
  if (i === -1) return;
  const [tab] = tabs.splice(i, 1);
  win.contentView.removeChildView(tab.view);
  tab.view.webContents.close();
  if (tabs.length === 0) return createTab(HOME);
  if (activeId === id) switchTab(tabs[Math.min(i, tabs.length - 1)].id);
  else sendState();
}

function cycleTab(dir) {
  const i = tabs.findIndex((t) => t.id === activeId);
  switchTab(tabs[(i + dir + tabs.length) % tabs.length].id);
}

const active = () => getTab(activeId)?.view.webContents;

function createWindow() {
  win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 600,
    minHeight: 400,
    backgroundColor: '#14151a',
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#14151a', symbolColor: '#e6e6ea', height: 40 },
    title: 'LLGames Browser',
    icon: path.join(__dirname, 'icon.ico'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  win.loadFile('index.html');
  win.on('resize', layout);
  win.on('maximize', layout);
  win.on('unmaximize', layout);
  win.webContents.on('did-finish-load', () => { if (tabs.length === 0) createTab(HOME); else sendState(); });

  Menu.setApplicationMenu(null);
  win.webContents.on('before-input-event', handleShortcut);
}

ipcMain.on('new-tab', () => createTab(HOME));
ipcMain.on('close-tab', (_e, id) => closeTab(id));
ipcMain.on('switch-tab', (_e, id) => switchTab(id));
ipcMain.on('navigate', (_e, input) => active()?.loadURL(normalize(input)));
ipcMain.on('back', () => active()?.goBack());
ipcMain.on('forward', () => active()?.goForward());
ipcMain.on('reload', () => {
  const wc = active();
  if (!wc) return;
  wc.isLoading() ? wc.stop() : wc.reload();
});
ipcMain.on('home', () => active()?.loadURL(HOME));

// ---- Keyboard shortcuts (no menu bar) ----
function handleShortcut(event, input) {
  if (input.type !== 'keyDown') return;
  const ctrl = input.control || input.meta;
  const key = input.key;
  const k = key.length === 1 ? key.toLowerCase() : key;
  const zoom = (d) => { const w = active(); if (w) w.setZoomLevel(d === 0 ? 0 : w.getZoomLevel() + d); };
  let handled = true;

  if (ctrl && !input.alt) {
    if (k === 't' && !input.shift) createTab(HOME);
    else if (k === 'w' && !input.shift) closeTab(activeId);
    else if (k === 'l') { win.webContents.focus(); win.webContents.send('focus-address'); }
    else if (k === 'r') active()?.reload();
    else if (k === 'j') openDownloadsTab();
    else if (key === 'Tab') cycleTab(input.shift ? -1 : 1);
    else if (k === '=' || k === '+') zoom(0.5);
    else if (k === '-') zoom(-0.5);
    else if (k === '0') zoom(0);
    else handled = false;
  } else if (input.alt && !ctrl && !input.shift) {
    if (key === 'ArrowLeft') active()?.goBack();
    else if (key === 'ArrowRight') active()?.goForward();
    else handled = false;
  } else if (key === 'F12') active()?.toggleDevTools();
  else if (key === 'F5') active()?.reload();
  else handled = false;

  if (handled) event.preventDefault();
}

// ---- Downloads + context menu ----
function isPage(url, file) {
  try {
    const u = new URL(url);
    return u.protocol === 'file:' && fileURLToPath(u).toLowerCase() === file.toLowerCase();
  } catch { return false; }
}
const fromDownloads = (e) => isPage(e.sender.getURL(), DOWNLOADS_FILE);

function broadcast(channel, payload) {
  for (const t of tabs) {
    const wc = t.view.webContents;
    if (!wc.isDestroyed() && isPage(wc.getURL(), DOWNLOADS_FILE)) wc.send(channel, payload);
  }
}

function openDownloadsTab() {
  const t = tabs.find((t) => isPage(t.view.webContents.getURL(), DOWNLOADS_FILE));
  if (t) switchTab(t.id); else createTab(DOWNLOADS_URL);
}
ipcMain.on('open-downloads', openDownloadsTab);

function downloadUrl(wc, url) {
  const opts = /^https?:/i.test(url) ? { headers: { Referer: wc.getURL() } } : undefined;
  try { wc.downloadURL(url, opts); } catch { wc.downloadURL(url); }
}

function showContextMenu(wc, p) {
  const items = [];
  const sep = () => { if (items.length && items[items.length - 1].type !== 'separator') items.push({ type: 'separator' }); };

  if (p.linkURL) {
    items.push(
      { label: 'Open link in new tab', click: () => createTab(p.linkURL) },
      { label: 'Copy link address', click: () => clipboard.writeText(p.linkURL) },
      { label: 'Download linked file', click: () => downloadUrl(wc, p.linkURL) },
    );
    sep();
  }
  if (p.mediaType === 'image' && p.srcURL) {
    items.push(
      { label: 'Download image', click: () => downloadUrl(wc, p.srcURL) },
      { label: 'Open image in new tab', click: () => createTab(p.srcURL) },
      { label: 'Copy image', click: () => wc.copyImageAt(p.x, p.y) },
      { label: 'Copy image address', click: () => clipboard.writeText(p.srcURL) },
    );
    sep();
  }
  if ((p.mediaType === 'video' || p.mediaType === 'audio') && /^https?:/i.test(p.srcURL || '')) {
    items.push(
      { label: p.mediaType === 'video' ? 'Download video' : 'Download audio', click: () => downloadUrl(wc, p.srcURL) },
      { label: 'Copy media address', click: () => clipboard.writeText(p.srcURL) },
    );
    sep();
  }
  if (p.isEditable) {
    items.push(
      { role: 'cut', enabled: p.editFlags.canCut },
      { role: 'copy', enabled: p.editFlags.canCopy },
      { role: 'paste', enabled: p.editFlags.canPaste },
      { role: 'selectAll' },
    );
    sep();
  } else if (p.selectionText) {
    const q = p.selectionText.trim();
    items.push(
      { role: 'copy' },
      { label: `Search Google for "${q.length > 30 ? q.slice(0, 30) + '…' : q}"`, click: () => createTab('https://www.google.com/search?q=' + encodeURIComponent(q)) },
    );
    sep();
  }
  if (!p.isEditable && !p.selectionText && !p.linkURL && p.mediaType === 'none') {
    items.push(
      { label: 'Back', enabled: canBack(wc), click: () => wc.goBack() },
      { label: 'Forward', enabled: canForward(wc), click: () => wc.goForward() },
      { label: 'Reload', click: () => wc.reload() },
    );
    sep();
  }
  items.push({ label: 'Inspect', click: () => wc.inspectElement(p.x, p.y) });
  Menu.buildFromTemplate(items).popup({ window: win });
}

// ---- New tab page: settings + wallpaper ----
const settingsFile = () => path.join(app.getPath('userData'), 'newtab-settings.json');
const readSettings = () => { try { return JSON.parse(fs.readFileSync(settingsFile(), 'utf8')); } catch { return {}; } };
function fromNewTab(e) {
  try {
    const u = new URL(e.sender.getURL());
    return u.protocol === 'file:' && fileURLToPath(u).toLowerCase() === NEWTAB_FILE.toLowerCase();
  } catch { return false; }
}
ipcMain.handle('settings:get', (e) => (fromNewTab(e) ? readSettings() : {}));
ipcMain.handle('settings:set', (e, s) => {
  if (!fromNewTab(e) || !s || typeof s !== 'object') return false;
  fs.writeFileSync(settingsFile(), JSON.stringify(s));
  return true;
});
ipcMain.handle('wallpaper:pick', async (e) => {
  if (!fromNewTab(e)) return null;
  const r = await dialog.showOpenDialog(win, {
    properties: ['openFile'],
    filters: [{ name: 'Images and videos', extensions: ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp', 'mp4', 'webm', 'm4v', 'ogv'] }],
  });
  if (r.canceled || !r.filePaths[0]) return null;
  const dir = app.getPath('userData');
  for (const f of fs.readdirSync(dir)) if (f.startsWith('wallpaper-')) { try { fs.unlinkSync(path.join(dir, f)); } catch {} }
  const dest = path.join(dir, 'wallpaper-' + Date.now() + path.extname(r.filePaths[0]).toLowerCase());
  await fs.promises.copyFile(r.filePaths[0], dest);
  return pathToFileURL(dest).href;
});

app.whenReady().then(() => {
  // Hide "Electron" from the User-Agent and identify as LLGames Browser
  const ses = session.defaultSession;
  const ua = ses.getUserAgent()
    .replace(/\s+Electron\/\S+/i, '')
    .replace(/\s+llgames-browser\/\S+/i, '')
    .replace(/\s+nyxel-browser\/\S+/i, '')
    + ' LLGamesBrowser/' + app.getVersion();
  ses.setUserAgent(ua);
  setupDownloads({ getWindow: () => win, broadcast, isDownloadsPage: fromDownloads });
  createWindow();
});
app.on('window-all-closed', () => app.quit());
