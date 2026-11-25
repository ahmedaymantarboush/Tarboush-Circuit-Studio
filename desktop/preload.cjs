const { contextBridge, ipcRenderer } = require('electron');

// Only these fixed calls are exposed. The renderer can ask for a device, but consent is created by a native dialog in
// the main process, never by the page.
contextBridge.exposeInMainWorld('tarboushDesktop', {
  platform: process.platform,
  arch: process.arch,
  offlineCapable: true,
  hostMedia: {
    request: (p) => ipcRenderer.invoke('host-media:request', p),
    beat: (p) => ipcRenderer.invoke('host-media:beat', p),
    revoke: (p) => ipcRenderer.invoke('host-media:revoke', p),
    onRevoked: (fn) => {
      const l = (_e, info) => fn(info);
      ipcRenderer.on('host-media:revoked', l);
      return () => ipcRenderer.removeListener('host-media:revoked', l);
    },
  },
});
