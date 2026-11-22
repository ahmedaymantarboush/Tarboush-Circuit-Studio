const { contextBridge } = require('electron');

contextBridge.exposeInMainWorld('tarboushDesktop', {
  platform: process.platform,
  arch: process.arch,
  offlineCapable: true,
});
