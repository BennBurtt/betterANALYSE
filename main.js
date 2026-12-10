// betterANALYSE : fenêtre Electron (Chromium) qui affiche app/index.html
// Chromium donne l'entrée audio (BlackHole), l'AudioWorklet et l'affichage à 120 Hz sur ProMotion.
const { app, BrowserWindow, session, systemPreferences } = require('electron');
const path = require('path');

app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

function createWindow() {
  const win = new BrowserWindow({
    width: 1500, height: 1000, minWidth: 900, minHeight: 600,
    title: 'betterANALYSE', backgroundColor: '#0a0c0f',
    webPreferences: { backgroundThrottling: false, contextIsolation: true },
  });
  win.loadFile(path.join(__dirname, 'app', 'index.html'));
}

app.whenReady().then(async () => {
  // seule l'entrée audio est autorisée ; macOS demande l'accord au premier lancement
  session.defaultSession.setPermissionRequestHandler((wc, perm, cb) => cb(perm === 'media'));
  session.defaultSession.setPermissionCheckHandler((wc, perm) => perm === 'media');
  if (process.platform === 'darwin') {
    try { await systemPreferences.askForMediaAccess('microphone'); } catch (e) {}
  }
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on('window-all-closed', () => app.quit());
