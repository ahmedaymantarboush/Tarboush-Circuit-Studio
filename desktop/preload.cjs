const { contextBridge, ipcRenderer } = require('electron');

// Only these fixed calls are exposed. The renderer can ask for a device, but consent is created by a native dialog in
// the main process, never by the page.
contextBridge.exposeInMainWorld('tarboushDesktop', {
  platform: process.platform,
  arch: process.arch,
  offlineCapable: true,
  // GitHub linking and git. Fixed calls only; the token can be saved or cleared but never read back.
  github: {
    status: () => ipcRenderer.invoke('github:status'),
    saveToken: (token) => ipcRenderer.invoke('github:saveToken', { token }),
    clearToken: () => ipcRenderer.invoke('github:clearToken'),
  },
  // AI assistant. The key can be saved or cleared but never read back; main adds it to the one request it makes for us.
  ai: {
    status: (provider) => ipcRenderer.invoke('ai:status', { provider }),
    saveKey: (provider, key, baseUrl) => ipcRenderer.invoke('ai:saveKey', baseUrl ? { provider, key, baseUrl } : { provider, key }),
    clearKey: (provider) => ipcRenderer.invoke('ai:clearKey', { provider }),
    request: (p) => ipcRenderer.invoke('ai:request', p),
    cancel: (requestId) => ipcRenderer.invoke('ai:cancel', { requestId }),
  },
  // Optional esp32sim engine (WASM). Four fixed calls (status, engine, one ROM per Xtensa chip), no arguments; main reads and hash-checks the files itself.
  esp32sim: {
    status: () => ipcRenderer.invoke('esp32sim:status'),
    engine: () => ipcRenderer.invoke('esp32sim:engine'),
    romS3: () => ipcRenderer.invoke('esp32sim:rom-esp32s3'),
    romClassic: () => ipcRenderer.invoke('esp32sim:rom-esp32'),
  },
  folder: {
    pick: () => ipcRenderer.invoke('folder:pick'),
    list: (p) => ipcRenderer.invoke('folder:list', p),
    read: (p) => ipcRenderer.invoke('folder:read', p),
    write: (p) => ipcRenderer.invoke('folder:write', p),
    scan: (p) => ipcRenderer.invoke('folder:scan', p),
    mkdir: (p) => ipcRenderer.invoke('folder:mkdir', p),
    remove: (p) => ipcRenderer.invoke('folder:remove', p),
    rename: (p) => ipcRenderer.invoke('folder:rename', p),
  },
  vcs: {
    clone: (p) => ipcRenderer.invoke('vcs:clone', p),
    status: (p) => ipcRenderer.invoke('vcs:status', p),
    diff: (p) => ipcRenderer.invoke('vcs:diff', p),
    commit: (p) => ipcRenderer.invoke('vcs:commit', p),
    branches: (p) => ipcRenderer.invoke('vcs:branches', p),
    checkout: (p) => ipcRenderer.invoke('vcs:checkout', p),
    pull: (p) => ipcRenderer.invoke('vcs:pull', p),
    push: (p) => ipcRenderer.invoke('vcs:push', p),
  },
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
