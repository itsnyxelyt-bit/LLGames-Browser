const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('browserAPI', {
  newTab: () => ipcRenderer.send('new-tab'),
  closeTab: (id) => ipcRenderer.send('close-tab', id),
  switchTab: (id) => ipcRenderer.send('switch-tab', id),
  navigate: (input) => ipcRenderer.send('navigate', input),
  back: () => ipcRenderer.send('back'),
  forward: () => ipcRenderer.send('forward'),
  reload: () => ipcRenderer.send('reload'),
  home: () => ipcRenderer.send('home'),
  openDownloads: () => ipcRenderer.send('open-downloads'),
  onDownloadSummary: (cb) => ipcRenderer.on('dl-summary', (_e, s) => cb(s)),
  bookmark: () => ipcRenderer.send('bookmark'),
  menu: () => ipcRenderer.send('menu'),
  suggest: (t) => ipcRenderer.invoke('suggest', t),
  find: (t, forward, next) => ipcRenderer.send('find-text', t, forward, next),
  findClose: () => ipcRenderer.send('find-close'),
  onFind: (cb) => ipcRenderer.on('find', (_e, open) => cb(open)),
  onTheme: (cb) => ipcRenderer.on('theme', (_e, c) => cb(c)),
  onState: (cb) => ipcRenderer.on('state', (_e, s) => cb(s)),
  onFocusAddress: (cb) => ipcRenderer.on('focus-address', () => cb()),
});
