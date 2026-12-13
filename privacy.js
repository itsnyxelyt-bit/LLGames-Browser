// Site permissions, settings page and "clear data"
const { dialog, ipcMain, session } = require('electron');
const store = require('./features');

const SAFE = ['fullscreen', 'pointerLock', 'clipboard-sanitized-write'];
const NAMES = { camera: 'use your camera', microphone: 'use your microphone', geolocation: 'know your location', notifications: 'show notifications', 'clipboard-read': 'read your clipboard', openExternal: 'open another app on your computer' };
const originOf = (u) => { try { return new URL(u).origin; } catch { return ''; } };

function guard(ses, getWindow, isPrivate) {
  const memory = {}; // private decisions are never saved
  const table = () => (isPrivate ? memory : store.data.perms);
  const kinds = (perm, types) => (perm === 'media' ? types.map((t) => (t === 'video' ? 'camera' : 'microphone')) : [perm]);

  ses.setPermissionCheckHandler((_wc, perm, origin, details) => {
    if (SAFE.includes(perm)) return true;
    return kinds(perm, [details.mediaType]).every((k) => table()[`${originOf(origin)} ${k}`] === true);
  });

  ses.setPermissionRequestHandler(async (wc, perm, callback, details) => {
    if (SAFE.includes(perm)) return callback(true);
    const origin = originOf(details.requestingUrl || wc.getURL());
    const list = kinds(perm, details.mediaTypes || []);
    if (!list.length || list.some((k) => !NAMES[k])) return callback(false);
    for (const k of list) {
      const key = `${origin} ${k}`;
      if (!(key in table())) {
        const { response } = await dialog.showMessageBox(getWindow(), {
          type: 'question', message: `${origin} wants to ${NAMES[k]}`,
          buttons: ['Block', 'Allow'], defaultId: 0, cancelId: 0,
        });
        // external apps are asked every time
        if (k === 'openExternal') return callback(response === 1);
        table()[key] = response === 1;
        if (!isPrivate) store.save();
      }
      if (!table()[key]) return callback(false);
    }
    callback(true);
  });
}

function settingsIPC(allowed, onChange) {
  const handle = (ch, fn) => ipcMain.handle(ch, (e, ...a) => (allowed(e) ? fn(...a) : null));
  handle('cfg:get', () => store.data.settings);
  handle('cfg:set', (s) => {
    store.data.settings = {
      engine: store.ENGINES[s.engine] ? s.engine : 'google',
      home: String(s.home || '').trim(),
      sleep: Math.max(0, Number(s.sleep) || 0),
      adblock: !!s.adblock,
    };
    store.save();
    onChange();
  });
  handle('cfg:clear', async (what) => {
    if (what.history) store.data.history = [];
    if (what.perms) store.data.perms = {};
    for (const s of [session.defaultSession, session.fromPartition('incognito')]) {
      if (what.cookies) await s.clearStorageData();
      if (what.cache) await s.clearCache();
    }
    store.flush();
    return true;
  });
  ipcMain.handle('cfg:engine', () => store.ENGINES[store.data.settings.engine]);
}
module.exports = { guard, settingsIPC };
