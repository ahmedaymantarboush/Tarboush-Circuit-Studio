// Sandboxed preload: the only bridge. No fs, no path, no arbitrary IPC channel is exposed.
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('esp32sim', {
  loadFirmware: (name) => ipcRenderer.invoke('esp32sim:load-firmware', String(name)),
  boardNames: () => ipcRenderer.invoke('esp32sim:list'),
});
