// Automatic updates from GitHub Releases (installed Setup version only)
const { app, dialog } = require('electron');

let getWindow;
let updater = null; // stays null with npm start and the portable exe
let ready = null;

const say = (message, detail) => dialog.showMessageBox(getWindow(), { type: 'info', message, detail, buttons: ['OK'] });

async function askRestart() {
  const { response } = await dialog.showMessageBox(getWindow(), {
    type: 'info',
    message: `LLGames Browser ${ready} is ready`,
    detail: 'Restart now to install it? Otherwise it installs when you close the browser.',
    buttons: ['Restart now', 'Later'],
    defaultId: 0,
    cancelId: 1,
  });
  if (response === 0) updater.quitAndInstall();
}

function setupUpdates(windowGetter) {
  getWindow = windowGetter;
  if (!app.isPackaged || process.env.PORTABLE_EXECUTABLE_FILE) return;
  updater = require('electron-updater').autoUpdater;
  updater.on('error', (e) => console.error('Update:', e.message));
  updater.once('update-downloaded', (info) => { ready = info.version; askRestart(); });
  const check = () => updater.checkForUpdates().catch(() => {});
  check();
  setInterval(check, 4 * 60 * 60 * 1000);
}

// "Check for updates" in the menu
async function checkNow() {
  if (!updater) return say('Updates work only in the installed version.');
  if (ready) return askRestart();
  try {
    const result = await updater.checkForUpdates();
    if (result?.isUpdateAvailable) say(`Version ${result.updateInfo.version} found`, 'Downloading now. You will be asked to restart when it is ready.');
    else say('You are up to date', `Version ${app.getVersion()}`);
  } catch {
    say('Could not check for updates', 'Check your internet connection and try again.');
  }
}

module.exports = { setupUpdates, checkNow };
