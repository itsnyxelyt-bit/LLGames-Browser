const { app, dialog, ipcMain, shell, session } = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');

const MIME_EXT = {
  'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif',
  'image/svg+xml': '.svg', 'image/bmp': '.bmp', 'image/avif': '.avif',
  'video/mp4': '.mp4', 'video/webm': '.webm', 'audio/mpeg': '.mp3', 'audio/ogg': '.ogg',
  'application/pdf': '.pdf', 'application/zip': '.zip',
};
const IMG_EXT = new Set(['.jpg', '.jpeg', '.png', '.gif', '.webp', '.bmp', '.svg', '.avif']);

const readJSON = (f, fallback) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return fallback; } };
const sanitize = (n) => (n || 'download').replace(/[\\/:*?"<>|]/g, '_').slice(0, 150);

function uniquePath(dir, name) {
  fs.mkdirSync(dir, { recursive: true });
  const ext = path.extname(name), base = path.basename(name, ext);
  let p = path.join(dir, name), n = 1;
  while (fs.existsSync(p)) p = path.join(dir, `${base} (${n++})${ext}`);
  return p;
}

module.exports = function setupDownloads({ getWindow, broadcast, isDownloadsPage, privateSession }) {
  const dataDir = app.getPath('userData');
  const cfgFile = path.join(dataDir, 'downloads-config.json');
  const histFile = path.join(dataDir, 'downloads-history.json');

  const cfg = { folder: app.getPath('downloads'), ask: false, ...readJSON(cfgFile, {}) };
  const saveCfg = () => { try { fs.writeFileSync(cfgFile, JSON.stringify(cfg)); } catch {} };

  let records = readJSON(histFile, []).filter((r) => r && r.id);
  records.forEach((r) => { if (r.state === 'progressing' || r.state === 'paused') r.state = 'interrupted'; });
  const live = new Map();
  let nextId = Date.now();

  const isLive = (r) => r.state === 'progressing' || r.state === 'paused';
  const saveHistory = () => {
    try { fs.writeFileSync(histFile, JSON.stringify(records.filter((r) => !isLive(r) && !r.private).slice(0, 200))); } catch {}
  };

  function source(url) {
    if (/^data:/i.test(url)) return 'Image data';
    if (/^blob:/i.test(url)) return 'Local';
    try { return new URL(url).hostname; } catch { return ''; }
  }
  function view(r) {
    const item = live.get(r.id);
    const ext = path.extname(r.path || r.name || '').toLowerCase();
    return {
      id: r.id, name: r.name, source: source(r.url), path: r.path, received: r.received, total: r.total,
      state: r.state, speed: r.speed, startTime: r.startTime, ext,
      canResume: !!(item && item.canResume()),
      thumb: r.state === 'completed' && r.path && IMG_EXT.has(ext) ? pathToFileURL(r.path).href : null,
    };
  }

  function flush() {
    broadcast('dl:update', records.map(view));
    const active = records.filter(isLive);
    let percent = null;
    if (active.length && active.every((r) => r.total > 0)) {
      const rec = active.reduce((s, r) => s + r.received, 0), tot = active.reduce((s, r) => s + r.total, 0);
      percent = Math.round((rec / tot) * 100);
    }
    const win = getWindow();
    if (win && !win.isDestroyed()) win.webContents.send('dl-summary', { active: active.length, percent });
  }
  let timer = null;
  function push(now) {
    if (now) { clearTimeout(timer); timer = null; flush(); return; }
    if (!timer) timer = setTimeout(() => { timer = null; flush(); }, 250);
  }

  const onDownload = (isPrivate) => (_e, item) => {
    const id = ++nextId;
    let name = sanitize(item.getFilename());
    if (!path.extname(name) && MIME_EXT[item.getMimeType()]) name += MIME_EXT[item.getMimeType()];
    const rec = { id, private: isPrivate, name, url: item.getURL(), path: '', received: 0, total: item.getTotalBytes(), state: 'progressing', startTime: Date.now(), speed: 0 };
    if (!cfg.ask) { try { rec.path = uniquePath(cfg.folder, name); } catch { rec.path = uniquePath(app.getPath('downloads'), name); } item.setSavePath(rec.path); }
    records.unshift(rec);
    live.set(id, item);

    let lastBytes = 0, lastT = Date.now();
    item.on('updated', (_ev, state) => {
      rec.received = item.getReceivedBytes();
      rec.total = item.getTotalBytes();
      const now = Date.now();
      if (now - lastT >= 700) { rec.speed = (rec.received - lastBytes) / ((now - lastT) / 1000); lastBytes = rec.received; lastT = now; }
      rec.state = state === 'interrupted' ? 'interrupted' : item.isPaused() ? 'paused' : 'progressing';
      if (!rec.path && item.getSavePath()) { rec.path = item.getSavePath(); rec.name = path.basename(rec.path); }
      push();
    });
    item.once('done', (_ev, state) => {
      live.delete(id);
      rec.state = state;
      rec.speed = 0;
      rec.path = item.getSavePath() || rec.path;
      if (rec.path) rec.name = path.basename(rec.path);
      if (state === 'completed') rec.received = rec.total || rec.received;
      if (state === 'cancelled' && !rec.path) records = records.filter((r) => r !== rec);
      saveHistory();
      push(true);
    });
    push(true);
  };
  session.defaultSession.on('will-download', onDownload(false));
  privateSession.on('will-download', onDownload(true));

  const handle = (ch, fn) => ipcMain.handle(ch, (e, ...args) => (isDownloadsPage(e) ? fn(...args) : null));
  const find = (id) => records.find((r) => r.id === id);

  handle('dl:list', () => ({ list: records.map(view), cfg }));
  handle('dl:pause', (id) => { live.get(id)?.pause(); push(true); });
  handle('dl:resume', (id) => { const it = live.get(id); if (it && it.canResume()) { it.resume(); push(true); return true; } return false; });
  handle('dl:cancel', (id) => { live.get(id)?.cancel(); });
  handle('dl:open', async (id) => {
    const r = find(id);
    if (!r || !r.path || !fs.existsSync(r.path)) return 'missing';
    return await shell.openPath(r.path);
  });
  handle('dl:show', (id) => { const r = find(id); if (r && r.path) shell.showItemInFolder(r.path); });
  handle('dl:remove', (id) => {
    live.get(id)?.cancel();
    records = records.filter((r) => r.id !== id);
    saveHistory(); push(true);
  });
  handle('dl:clear', () => { records = records.filter(isLive); saveHistory(); push(true); });
  handle('dl:folder', async () => {
    const r = await dialog.showOpenDialog(getWindow(), { properties: ['openDirectory', 'createDirectory'], defaultPath: cfg.folder });
    if (!r.canceled && r.filePaths[0]) { cfg.folder = r.filePaths[0]; saveCfg(); }
    return cfg;
  });
  handle('dl:ask', (v) => { cfg.ask = !!v; saveCfg(); return cfg; });
};
