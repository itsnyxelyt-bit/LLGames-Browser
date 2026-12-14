const { contextBridge, ipcRenderer } = require('electron');

// Only expose APIs on our own internal pages, never on websites
const page = location.protocol === 'file:' ? location.pathname.toLowerCase() : '';

if (page.endsWith('/newtab.html')) {
  contextBridge.exposeInMainWorld('newtabAPI', {
    getSettings: () => ipcRenderer.invoke('settings:get'),
    setSettings: (s) => ipcRenderer.invoke('settings:set', s),
    pickWallpaper: () => ipcRenderer.invoke('wallpaper:pick'),
  });
}

if (page.endsWith('/downloads.html')) {
  contextBridge.exposeInMainWorld('downloadsAPI', {
    list: () => ipcRenderer.invoke('dl:list'),
    pause: (id) => ipcRenderer.invoke('dl:pause', id),
    resume: (id) => ipcRenderer.invoke('dl:resume', id),
    cancel: (id) => ipcRenderer.invoke('dl:cancel', id),
    open: (id) => ipcRenderer.invoke('dl:open', id),
    show: (id) => ipcRenderer.invoke('dl:show', id),
    remove: (id) => ipcRenderer.invoke('dl:remove', id),
    clear: () => ipcRenderer.invoke('dl:clear'),
    chooseFolder: () => ipcRenderer.invoke('dl:folder'),
    setAsk: (v) => ipcRenderer.invoke('dl:ask', v),
    onUpdate: (cb) => ipcRenderer.on('dl:update', (_e, list) => cb(list)),
  });
}

if (page.endsWith('/newtab.html')) {
  contextBridge.exposeInMainWorld('engineAPI', { get: () => ipcRenderer.invoke('cfg:engine') });
}
if (page.endsWith('/settings.html')) {
  contextBridge.exposeInMainWorld('settingsAPI', {
    get: () => ipcRenderer.invoke('cfg:get'),
    set: (s) => ipcRenderer.invoke('cfg:set', s),
    clear: (what) => ipcRenderer.invoke('cfg:clear', what),
  });
}

if (page.endsWith('/bookmarks.html')) {
  contextBridge.exposeInMainWorld('bookmarksAPI', {
    get: () => ipcRenderer.invoke('bm:get'),
    set: (list) => ipcRenderer.invoke('bm:set', list),
  });
}
if (page.endsWith('/settings.html')) {
  contextBridge.exposeInMainWorld('focusAPI', {
    get: () => ipcRenderer.invoke('focus:get'),
    set: (text) => ipcRenderer.invoke('focus:set', text),
  });
}
