// ibetterANALYSE: Electron window (Chromium) showing app/index.html.
// Multichannel input comes from a small native helper (native/capture.swift) that reads every channel
// of a Core Audio device, because Chromium's getUserMedia stops at two channels.
const { app, BrowserWindow, session, systemPreferences, ipcMain, shell } = require('electron');
const { spawn } = require('child_process');
const path = require('path');

app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

const helperPath = () => app.isPackaged ? path.join(process.resourcesPath, 'capture') : path.join(__dirname, 'build', 'bin', 'capture');
let child = null;

function stopCapture() { if (child) { try { child.stdin.end(); child.kill(); } catch (e) {} child = null; } }

ipcMain.handle('devices', () => new Promise(resolve => {
  let out = '';
  try {
    const p = spawn(helperPath(), ['--list']);
    p.stdout.on('data', d => { out += d; });
    p.on('close', () => { try { resolve(JSON.parse(out)); } catch (e) { resolve(null); } });
    p.on('error', () => resolve(null));
  } catch (e) { resolve(null); }
}));

ipcMain.handle('start', (event, uid) => new Promise(resolve => {
  stopCapture();
  const args = uid ? ['--uid', uid] : [];
  let header = null, pending = Buffer.alloc(0), frameBytes = 8, err = '';
  try { child = spawn(helperPath(), args); } catch (e) { resolve({ error: String(e) }); return; }
  const me = child;
  me.stdout.on('data', d => {
    if (me !== child) return;
    pending = pending.length ? Buffer.concat([pending, d]) : d;
    if (!header) {
      const i = pending.indexOf(10);
      if (i < 0) return;
      try { header = JSON.parse(pending.subarray(0, i).toString()); } catch (e) { resolve({ error: 'unreadable answer from the capture helper' }); stopCapture(); return; }
      frameBytes = header.channels * 4;
      pending = pending.subarray(i + 1);
      resolve(header);
    }
    const n = Math.floor(pending.length / frameBytes) * frameBytes;
    if (n > 0) { if (!event.sender.isDestroyed()) event.sender.send('pcm', pending.subarray(0, n)); pending = pending.subarray(n); }
  });
  me.stderr.on('data', d => { err += d; });
  me.on('error', e => { if (!header) resolve({ error: String(e) }); });
  me.on('exit', code => { if (!header) resolve({ error: err.trim() || 'capture exited ' + code }); else if (me === child && !event.sender.isDestroyed()) event.sender.send('cap-exit', err.trim()); });
}));

ipcMain.handle('stop', () => stopCapture());

function createWindow() {
  const win = new BrowserWindow({
    width: 1500, height: 1000, minWidth: 900, minHeight: 600,
    title: 'ibetterANALYSE', backgroundColor: '#0a0c0f',
    webPreferences: { backgroundThrottling: false, contextIsolation: true, preload: path.join(__dirname, 'preload.js') },
  });
  // links (the website) open in the default browser, never inside the app
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('file:')) { e.preventDefault(); if (/^https?:/.test(url)) shell.openExternal(url); } });
  win.loadFile(path.join(__dirname, 'app', 'index.html'));
}

app.whenReady().then(async () => {
  session.defaultSession.setPermissionRequestHandler((wc, perm, cb) => cb(perm === 'media'));
  session.defaultSession.setPermissionCheckHandler((wc, perm) => perm === 'media');
  if (process.platform === 'darwin') { try { await systemPreferences.askForMediaAccess('microphone'); } catch (e) {} }
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on('window-all-closed', () => { stopCapture(); app.quit(); });
app.on('before-quit', stopCapture);
