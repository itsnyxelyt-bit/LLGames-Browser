// Automatic updates from GitHub Releases (installed Setup version only)
const { app, dialog } = require('electron');

module.exports = function setupUpdates(getWindow) {
  // npm start and the portable exe cannot update themselves
  if (!app.isPackaged || process.env.PORTABLE_EXECUTABLE_FILE) return;
  const { autoUpdater } = require('electron-updater');
  autoUpdater.on('error', (e) => console.error('Update:', e.message));
  autoUpdater.once('update-downloaded', async (info) => {
    const { response } = await dialog.showMessageBox(getWindow(), {
      type: 'info',
      message: `LLGames Browser ${info.version} is ready`,
      detail: 'Restart now to install it? Otherwise it installs when you close the browser.',
      buttons: ['Restart now', 'Later'],
      defaultId: 0,
      cancelId: 1,
    });
    if (response === 0) autoUpdater.quitAndInstall();
  });
  const check = () => autoUpdater.checkForUpdates().catch(() => {});
  check();
  setInterval(check, 4 * 60 * 60 * 1000);
};
