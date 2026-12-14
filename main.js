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

const store = require('./features');
const updates = require('./updater');
const privacy = require('./privacy');
const extras = require('./extras');
const tools = require('./tools');
const BOOKMARKS_FILE = path.join(__dirname, 'bookmarks.html');
const FOCUS_FILE = path.join(__dirname, 'focus.html');
const OFFLINE_FILE = path.join(__dirname, 'offline.html');
const SIDE_W = 44;
let splitId = null;
const SETTINGS_FILE = path.join(__dirname, 'settings.html');
const homeURL = () => (store.data.settings.home ? normalize(store.data.settings.home) : HOME);
const searchURL = (q) => store.ENGINES[store.data.settings.engine] + encodeURIComponent(q);

let win;
let findOpen = false;
const closed = [];
// No 'persist:' prefix = cookies and cache live in memory only
const PRIVATE = 'incognito';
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
  return searchURL(input);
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
      if (!t.view) return { muted: t.muted, group: t.group, pinned: t.pinned, private: t.private, id: t.id, title: t.title || t.url, url: t.url, favicon: t.favicon };
      const wc = t.view.webContents;
      return {
        id: t.id,
        private: t.private,
        pinned: t.pinned,
        group: t.group,
        muted: t.muted,
        audible: wc.isCurrentlyAudible(),
        title: t.title || wc.getTitle() || 'New Tab',
        url: wc.getURL(),
        favicon: t.favicon || '',
        loading: wc.isLoading(),
        canGoBack: canBack(wc),
        canGoForward: canForward(wc),
        bookmarked: store.data.bookmarks.some((b) => b.url === wc.getURL()),
      };
    }),
  });
  const normal = tabs.filter((t) => !t.private);
  store.data.session = { urls: normal.map(urlOf), pinned: normal.map((t) => !!t.pinned), groups: normal.map((t) => t.group || null), active: normal.findIndex((t) => t.id === activeId) };
  store.save();
}

function layout() {
  if (!win || win.isDestroyed()) return;
  const [w, h] = win.getContentSize();
  const top = TOOLBAR_H + (findOpen ? 40 : 0);
  for (const t of tabs) {
    if (!t.view) continue;
    const split = splitId !== null && splitId !== activeId && !!getTab(splitId)?.view;
    const shown = t.id === activeId || (split && t.id === splitId);
    t.view.setVisible(shown);
    if (!shown) continue;
    const x = store.data.sidebar ? SIDE_W : 0;
    const half = split ? Math.floor((w - x) / 2) : w - x;
    const right = split && t.id === splitId;
    t.view.setBounds({ x: right ? x + half + 2 : x, y: top, width: right ? w - x - half - 2 : half, height: Math.max(0, h - top) });
  }
}

// A sleeping tab has no view; it is rebuilt when opened
const urlOf = (t) => (t.view ? t.view.webContents.getURL() || t.url : t.url);

function createTab(url = homeURL(), { asleep = false, private: priv = false } = {}) {
  const tab = { private: priv, id: nextId++, view: null, url: normalize(url), title: '', favicon: '', used: Date.now() };
  tabs.push(tab);
  if (asleep) return tab;
  wake(tab);
  switchTab(tab.id);
  return tab;
}

// Our own file:// pages may open anything; websites only http(s)
const fromPageAllowed = (source, target) => source.startsWith('file:') || /^(https?:|about:blank$)/i.test(target);

function wake(tab) {
  const view = new WebContentsView({
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, preload: path.join(__dirname, 'newtab-preload.js'), ...(tab.private ? { partition: PRIVATE } : {}) },
  });
  tab.view = view;
  win.contentView.addChildView(view);

  const wc = view.webContents;
  wc.setWindowOpenHandler(({ url }) => {
    if (fromPageAllowed(wc.getURL(), url)) createTab(url, { private: tab.private });
    return { action: 'deny' };
  });
  wc.on('context-menu', (_e, params) => showContextMenu(wc, params));
  wc.on('before-input-event', handleShortcut);
  wc.on('did-navigate', (_e, u) => { tab.url = u; if (!tab.private) store.visit(u); });
  wc.on('page-title-updated', (_e, title) => { tab.title = title; if (!tab.private) store.visit(wc.getURL(), title); sendState(); });
  // no internet (or DNS failure): show the offline game
  wc.on('did-fail-load', (_e, code, _d, url, isMain) => {
    if (isMain && (code === -106 || (code === -105 && !require('electron').net.isOnline())) && /^https?:/i.test(url)) wc.loadFile(OFFLINE_FILE, { query: { u: url } });
  });
  if (tab.muted) wc.setAudioMuted(true);
  wc.on('audio-state-changed', () => sendState());
  wc.on('dom-ready', () => tools.darken(wc));
  wc.on('did-fail-load', (_e, code, _d, url, isMain) => {
    if (isMain && code === -20 && /^https?:/i.test(url) && store.inFocusList(new URL(url).hostname)) wc.loadFile(FOCUS_FILE);
  });
  wc.on('page-favicon-updated', (_e, favicons) => { tab.favicon = tab.private ? '' : favicons[0] || ''; sendState(); });
  for (const ev of ['did-navigate', 'did-navigate-in-page', 'did-start-loading', 'did-stop-loading', 'did-fail-load']) {
    wc.on(ev, sendState);
  }

  wc.loadURL(tab.url);
}

function dropView(tab) {
  if (!tab.view) return;
  tab.url = urlOf(tab);
  win.contentView.removeChildView(tab.view);
  tab.view.webContents.close();
  tab.view = null;
}

function sleepIdleTabs() {
  let changed = false;
  for (const t of tabs) {
    if (t.id === activeId || t.id === splitId || !t.view || !store.data.settings.sleep || Date.now() - t.used < store.data.settings.sleep * 60000) continue;
    if (t.view.webContents.isCurrentlyAudible()) continue;
    dropView(t);
    changed = true;
  }
  if (changed) sendState();
}

function switchTab(id) {
  const tab = getTab(id);
  if (!tab) return;
  const prev = getTab(activeId);
  if (prev) prev.used = Date.now();
  if (prev !== tab) closeFind();
  if (splitId === id) splitId = prev && prev !== tab ? prev.id : null;
  activeId = id;
  if (!tab.view) wake(tab);
  layout();
  getTab(id).view.webContents.focus();
  sendState();
}

function closeTab(id) {
  const i = tabs.findIndex((t) => t.id === id);
  if (i === -1) return;
  const [tab] = tabs.splice(i, 1);
  if (splitId === id) splitId = null;
  if (!tab.private) closed.push(urlOf(tab));
  dropView(tab);
  if (tab.private && !tabs.some((t) => t.private)) wipePrivate();
  if (tabs.length === 0) return createTab(homeURL());
  if (activeId === id) switchTab(tabs[Math.min(i, tabs.length - 1)].id);
  else { layout(); sendState(); }
}

function cycleTab(dir) {
  const i = tabs.findIndex((t) => t.id === activeId);
  switchTab(tabs[(i + dir + tabs.length) % tabs.length].id);
}

const active = () => getTab(activeId)?.view?.webContents;

function wipePrivate() {
  const s = session.fromPartition(PRIVATE);
  s.clearStorageData();
  s.clearCache();
  s.clearAuthCache();
}
const newPrivateTab = () => createTab(homeURL(), { private: true });

function reopenTab() { if (closed.length) createTab(closed.pop()); }

function restoreSession() {
  const s = store.data.session;
  if (!s?.urls?.length) return createTab(homeURL());
  const list = s.urls.map((u) => createTab(u, { asleep: true }));
  const groups = new Map();
  list.forEach((t, i) => {
    t.pinned = !!s.pinned?.[i];
    const g = s.groups?.[i];
    if (!g) return;
    if (!groups.has(g.gid)) groups.set(g.gid, g);
    t.group = groups.get(g.gid);
  });
  switchTab((list[s.active] || list[0]).id);
}

function toggleBookmark() {
  const wc = active();
  if (!wc || !/^https?:/i.test(wc.getURL())) return;
  const url = wc.getURL(), list = store.data.bookmarks;
  const i = list.findIndex((b) => b.url === url);
  if (i >= 0) list.splice(i, 1); else list.push({ url, title: wc.getTitle() || url });
  sendState();
}

function closeFind() {
  if (!findOpen) return;
  findOpen = false;
  active()?.stopFindInPage('clearSelection');
  win.webContents.send('find', false);
  layout();
}
function openFind() {
  findOpen = true;
  layout();
  win.webContents.focus();
  win.webContents.send('find', true);
}

function setTheme(color) {
  store.data.theme = color;
  store.save();
  win.webContents.send('theme', color);
}

function openSettings() {
  const t = tabs.find((t) => isPage(urlOf(t), SETTINGS_FILE));
  if (t) switchTab(t.id); else createTab(pathToFileURL(SETTINGS_FILE).href);
}

async function savePage(kind) {
  const wc = active();
  if (!wc) return;
  try {
    const buf = kind === 'png' ? (await wc.capturePage()).toPNG() : await wc.printToPDF({ printBackground: true });
    const name = (wc.getTitle() || 'page').replace(/[\\/:*?"<>|]/g, '_').slice(0, 80);
    const r = await dialog.showSaveDialog(win, { defaultPath: path.join(app.getPath('downloads'), `${name}.${kind}`), filters: [{ name: kind.toUpperCase(), extensions: [kind] }] });
    if (!r.canceled) fs.writeFileSync(r.filePath, buf);
  } catch (e) {
    dialog.showErrorBox('Could not save the page', e.message);
  }
}

// Pinned tabs always stay on the left
// Pinned tabs stay on the left; members of a group stay together
function sortPinned() {
  const rest = tabs.filter((t) => !t.pinned);
  const blocks = new Map();
  for (const t of rest) {
    const key = t.group || t;
    if (!blocks.has(key)) blocks.set(key, []);
    blocks.get(key).push(t);
  }
  tabs.splice(0, tabs.length, ...tabs.filter((t) => t.pinned), ...[...blocks.values()].flat());
}

const COLORS = { Blue: '#4f8cff', Red: '#ff5c5c', Green: '#3ccf7a', Yellow: '#f0b429', Purple: '#a77bff' };
let nextGroup = Date.now();
function setGroup(tab, group) {
  tab.group = group;
  if (group) tab.pinned = false;
  sortPinned();
  sendState();
}
function groupMenu(tab) {
  const groups = [...new Set(tabs.map((t) => t.group).filter(Boolean))];
  const items = [
    { label: 'Add to new group', submenu: Object.entries(COLORS).map(([name, color]) => ({ label: name, click: () => setGroup(tab, { gid: ++nextGroup, name, color }) })) },
    ...groups.filter((g) => g !== tab.group).map((g) => ({ label: `Move to group: ${g.name}`, click: () => setGroup(tab, g) })),
  ];
  if (tab.group) {
    items.push(
      { label: 'Rename group…', click: () => renameGroup(tab.group) },
      { label: 'Remove from group', click: () => setGroup(tab, null) },
    );
  }
  return items;
}
function renameGroup(g) {
  findOpen = true;
  layout();
  win.webContents.focus();
  win.webContents.send('group-rename', g.gid, g.name);
}
ipcMain.on('group-name', (_e, gid, name) => {
  const g = tabs.find((t) => t.group?.gid === gid)?.group;
  if (g && name.trim()) g.name = name.trim().slice(0, 20);
  closeFind();
  sendState();
});
ipcMain.on('group-toggle', (_e, gid) => {
  const g = tabs.find((t) => t.group?.gid === gid)?.group;
  if (!g) return;
  g.collapsed = !g.collapsed;
  sendState();
});
ipcMain.on('move-tab', (_e, from, to) => {
  const i = tabs.findIndex((t) => t.id === from), j = tabs.findIndex((t) => t.id === to);
  if (i < 0 || j < 0 || i === j) return;
  if (!tabs[i].pinned) tabs[i].group = tabs[j].group;
  tabs.splice(j, 0, ...tabs.splice(i, 1));
  sortPinned();
  sendState();
});
ipcMain.on('tab-menu', (_e, id) => {
  const tab = getTab(id);
  if (!tab) return;
  Menu.buildFromTemplate([
    { label: tab.pinned ? 'Unpin tab' : 'Pin tab', click: () => { tab.pinned = !tab.pinned; if (tab.pinned) tab.group = null; sortPinned(); sendState(); } },
    splitId === null
      ? { label: 'Split with current tab', enabled: id !== activeId, click: () => { splitId = id; if (!tab.view) wake(tab); layout(); } }
      : { label: 'Close split view', click: () => { splitId = null; layout(); } },
    ...groupMenu(tab),
    { type: 'separator' },
    { label: 'Close tab', click: () => closeTab(id) },
  ]).popup({ window: win });
});

function searchTabs() {
  findOpen = true;
  layout();
  win.webContents.focus();
  win.webContents.send('tab-search');
}
function toggleSidebar() {
  store.data.sidebar = !store.data.sidebar;
  store.save();
  win.webContents.send('sidebar', store.data.sidebar);
  layout();
}
ipcMain.on('side-open', (_e, i) => {
  const url = extras.SIDEBAR[i];
  if (!url) return;
  const origin = new URL(url).origin;
  const t = tabs.find((t) => !t.private && urlOf(t).startsWith(origin + '/'));
  if (t) switchTab(t.id); else createTab(url);
});

function openBookmarks() {
  const t = tabs.find((t) => isPage(urlOf(t), BOOKMARKS_FILE));
  if (t) switchTab(t.id); else createTab(pathToFileURL(BOOKMARKS_FILE).href);
}
function bookmarkMenu(link) {
  const folders = new Map();
  const loose = [];
  for (const b of store.data.bookmarks) {
    if (!b.folder) loose.push(link(b));
    else folders.set(b.folder, [...(folders.get(b.folder) || []), link(b)]);
  }
  return [{ label: 'Manage bookmarks…', click: openBookmarks }, { type: 'separator' }, ...[...folders].map(([label, submenu]) => ({ label, submenu })), ...loose];
}
function toggleDark() {
  store.data.darkSites = !store.data.darkSites;
  store.save();
  for (const t of tabs) t.view?.webContents.reload();
}
function focusStart(minutes) {
  tools.startFocus(win, minutes);
  for (const t of tabs) {
    const url = urlOf(t);
    if (t.view && /^https?:/i.test(url) && store.inFocusList(new URL(url).hostname)) t.view.webContents.reload();
  }
}
ipcMain.on('mute', (_e, id) => {
  const t = getTab(id);
  if (!t) return;
  t.muted = !t.muted;
  t.view?.webContents.setAudioMuted(t.muted);
  sendState();
});

function showMainMenu() {
  const link = (x) => ({ label: (x.title || x.url).slice(0, 50), click: () => createTab(x.url) });
  const list = (a) => (a.length ? a.slice(0, 20).map(link) : [{ label: '(empty)', enabled: false }]);
  const colors = { Dark: '#2a2c36', Red: '#3a1518', Blue: '#16263f', Green: '#14301f', Purple: '#2a1a3f' };
  Menu.buildFromTemplate([
    { label: 'New incognito tab    Ctrl+Shift+N', click: newPrivateTab },
    { type: 'separator' },
    { label: 'Bookmarks', submenu: bookmarkMenu(link) },
    { label: 'History', submenu: [...list(store.data.history), { type: 'separator' }, { label: 'Clear history', click: () => { store.data.history = []; store.save(); } }] },
    { label: 'LLGames', submenu: [link({ title: 'LLGames', url: 'https://llgames.ir' }), link({ title: 'LLG Meet', url: 'https://meet.llgames.ir' })] },
    { label: 'Theme color', submenu: Object.entries(colors).map(([label, c]) => ({ label, type: 'radio', checked: store.data.theme === c, click: () => setTheme(c) })) },
    { type: 'separator' },
    { label: 'Find in page    Ctrl+F', click: openFind },
    { label: 'Reopen closed tab    Ctrl+Shift+T', enabled: closed.length > 0, click: reopenTab },
    { label: 'Downloads    Ctrl+J', click: openDownloadsTab },
    { label: 'Screenshot (visible area)', click: () => savePage('png') },
    { label: 'Save page as PDF', click: () => savePage('pdf') },
    { label: 'Settings', click: openSettings },
    { label: 'Dark websites', type: 'checkbox', checked: !!store.data.darkSites, click: toggleDark },
    { label: 'QR code for this page', click: () => tools.showQR(win, active()?.getURL() || '') },
    { label: 'Focus mode', submenu: [...[15, 25, 50].map((m) => ({ label: `${m} minutes`, click: () => focusStart(m) })), { label: 'Stop', click: tools.stopFocus }, { label: 'Choose blocked sites…', click: openSettings }] },
    { type: 'separator' },
    { label: 'Picture in picture    Alt+P', click: () => extras.pip(active()) },
    { label: 'Reader mode    F9', click: () => extras.reader(active()) },
    { label: 'Search tabs    Ctrl+Shift+A', click: searchTabs },
    { label: 'Sidebar', type: 'checkbox', checked: !!store.data.sidebar, click: toggleSidebar },
    { label: 'Import bookmarks…', click: () => extras.importBookmarks(win) },
    { type: 'separator' },
    { label: 'Check for updates', click: updates.checkNow },
    { label: `Version ${app.getVersion()}  (Chromium ${process.versions.chrome})`, enabled: false },
  ]).popup({ window: win });
}

ipcMain.on('bookmark', toggleBookmark);
ipcMain.on('menu', showMainMenu);
ipcMain.on('find-text', (_e, text, forward, next) => {
  if (!text) return active()?.stopFindInPage('clearSelection');
  active()?.findInPage(text, { forward, findNext: !next });
});
ipcMain.on('find-close', () => { closeFind(); active()?.focus(); });
ipcMain.handle('suggest', (_e, text) => store.suggest(text));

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
  win.webContents.on('did-finish-load', () => { win.webContents.send('theme', store.data.theme); win.webContents.send('sidebar', !!store.data.sidebar); if (tabs.length === 0) restoreSession(); else sendState(); });
  win.on('close', () => store.flush());

  Menu.setApplicationMenu(null);
  win.webContents.on('before-input-event', handleShortcut);
}

ipcMain.on('new-tab', () => createTab(homeURL()));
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
ipcMain.on('home', () => active()?.loadURL(homeURL()));

// ---- Keyboard shortcuts (no menu bar) ----
function handleShortcut(event, input) {
  if (input.type !== 'keyDown') return;
  const ctrl = input.control || input.meta;
  const key = input.key;
  const k = key.length === 1 ? key.toLowerCase() : key;
  const zoom = (d) => { const w = active(); if (w) w.setZoomLevel(d === 0 ? 0 : w.getZoomLevel() + d); };
  let handled = true;

  if (k === 'f9') extras.reader(active());
  else if (input.alt && !ctrl && k.toLowerCase() === 'p') extras.pip(active());
  else if (ctrl && !input.alt) {
    if (k === 't') input.shift ? reopenTab() : createTab(homeURL());
    else if (k === 'n' && input.shift) newPrivateTab();
    else if (k === 'd') toggleBookmark();
    else if (k === 'a' && input.shift) searchTabs();
    else if (k === 'f') openFind();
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
    if (!t.view) continue;
    const wc = t.view.webContents;
    if (!wc.isDestroyed() && isPage(wc.getURL(), DOWNLOADS_FILE)) wc.send(channel, payload);
  }
}

function openDownloadsTab() {
  const t = tabs.find((t) => isPage(urlOf(t), DOWNLOADS_FILE));
  if (t) switchTab(t.id); else createTab(DOWNLOADS_URL);
}
ipcMain.on('open-downloads', openDownloadsTab);

function downloadUrl(wc, url) {
  const opts = /^https?:/i.test(url) ? { headers: { Referer: wc.getURL() } } : undefined;
  try { wc.downloadURL(url, opts); } catch { wc.downloadURL(url); }
}

function showContextMenu(wc, p) {
  const priv = !!tabs.find((t) => t.view?.webContents === wc)?.private;
  const open = (url) => { if (fromPageAllowed(wc.getURL(), url)) createTab(url, { private: priv }); };
  const items = [];
  const sep = () => { if (items.length && items[items.length - 1].type !== 'separator') items.push({ type: 'separator' }); };

  if (p.linkURL) {
    items.push(
      { label: 'Open link in new tab', click: () => open(p.linkURL) },
      { label: 'Copy link address', click: () => clipboard.writeText(p.linkURL) },
      { label: 'Download linked file', click: () => downloadUrl(wc, p.linkURL) },
    );
    sep();
  }
  if (p.mediaType === 'image' && p.srcURL) {
    items.push(
      { label: 'Download image', click: () => downloadUrl(wc, p.srcURL) },
      { label: 'Open image in new tab', click: () => open(p.srcURL) },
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
      { label: 'Translate to', submenu: Object.entries(tools.LANGUAGES).map(([label, code]) => ({ label, click: () => open(tools.translateURL(q, code)) })) },
      { label: `Search for "${q.length > 30 ? q.slice(0, 30) + '…' : q}"`, click: () => open(searchURL(q)) },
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
  const incognito = session.fromPartition(PRIVATE);
  incognito.setUserAgent(ua);
  setupDownloads({ getWindow: () => win, broadcast, isDownloadsPage: fromDownloads, privateSession: incognito });
  store.load();
  privacy.guard(ses, () => win, false);
  privacy.guard(incognito, () => win, true);
  privacy.settingsIPC((e) => isPage(e.sender.getURL(), SETTINGS_FILE), () => {});
  tools.bookmarksIPC((e) => isPage(e.sender.getURL(), BOOKMARKS_FILE));
  const fromSettings = (e) => isPage(e.sender.getURL(), SETTINGS_FILE);
  ipcMain.handle('focus:get', (e) => (fromSettings(e) ? (store.data.focusSites || []).join('\n') : ''));
  ipcMain.handle('focus:set', (e, text) => {
    if (!fromSettings(e)) return;
    store.data.focusSites = String(text).split(/\s+/).map((s) => s.toLowerCase().replace(/^https?:\/\/|^www\.|\/.*$/g, '').replace(/^www\./, '')).filter(Boolean);
    store.save();
  });
  store.blockAds(ses);
  store.blockAds(incognito);
  createWindow();
  setInterval(sleepIdleTabs, 60 * 1000);
  updates.setupUpdates(() => win);
});
app.on('window-all-closed', () => app.quit());
