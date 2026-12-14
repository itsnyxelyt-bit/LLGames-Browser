// Dark sites, translate, QR code, bookmark manager data and focus timer
const { BrowserWindow, dialog, ipcMain, nativeTheme } = require('electron');
const store = require('./features');

// Sites with their own dark theme use it; Chromium's auto dark mode handles the rest
async function darken(wc) {
  const on = !!store.data.darkSites;
  nativeTheme.themeSource = on ? 'dark' : 'system';
  try {
    if (!wc.debugger.isAttached()) {
      if (!on) return;
      wc.debugger.attach();
    }
    const web = /^https?:/i.test(wc.getURL());
    await wc.debugger.sendCommand('Emulation.setAutoDarkModeOverride', { enabled: on && web });
    if (!on) wc.debugger.detach();
  } catch (e) {
    console.error('Dark mode:', e.message);
  }
}

const LANGUAGES = { فارسی: 'fa', English: 'en', العربية: 'ar', Türkçe: 'tr', Deutsch: 'de', Français: 'fr', Español: 'es', Русский: 'ru', 中文: 'zh-CN', 日本語: 'ja' };
const translateURL = (text, lang) => `https://translate.google.com/?sl=auto&tl=${lang}&op=translate&text=` + encodeURIComponent(text.slice(0, 4000));

async function showQR(parent, url) {
  if (!/^https?:/i.test(url)) return;
  try {
    const img = await require('qrcode').toDataURL(url, { width: 320, margin: 2 });
    const w = new BrowserWindow({ parent, width: 360, height: 400, title: 'QR code', resizable: false });
    w.setMenu(null);
    w.loadURL('data:text/html,' + encodeURIComponent(`<title>QR code</title><body style="margin:0;text-align:center;background:#fff"><img src="${img}">`));
  } catch (e) {
    dialog.showErrorBox('QR code', e.message);
  }
}

function bookmarksIPC(allowed) {
  ipcMain.handle('bm:get', (e) => (allowed(e) ? store.data.bookmarks : []));
  ipcMain.handle('bm:set', (e, list) => {
    if (!allowed(e) || !Array.isArray(list)) return;
    store.data.bookmarks = list.filter((b) => /^https?:\/\//i.test(b.url))
      .map((b) => ({ url: String(b.url), title: String(b.title || b.url), folder: String(b.folder || '').trim() }));
    store.save();
  });
}

let focusTimer = null;
function stopFocus() {
  clearTimeout(focusTimer);
  focusTimer = null;
  store.focus.until = 0;
}
function startFocus(win, minutes) {
  stopFocus();
  store.focus.until = Date.now() + minutes * 60000;
  focusTimer = setTimeout(() => {
    stopFocus();
    dialog.showMessageBox(win, { message: 'Focus time is over. Take a break!' });
  }, minutes * 60000);
}
module.exports = { darken, LANGUAGES, translateURL, showQR, bookmarksIPC, startFocus, stopFocus };
