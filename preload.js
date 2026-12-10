// bridge between the page and the native capture helper
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('native', {
  devices: () => ipcRenderer.invoke('devices'),
  start: uid => ipcRenderer.invoke('start', uid),
  stop: () => ipcRenderer.invoke('stop'),
  onPcm: cb => ipcRenderer.on('pcm', (e, d) => cb(d)),
  onExit: cb => ipcRenderer.on('cap-exit', (e, m) => cb(m)),
});
