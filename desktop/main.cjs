const { app, BrowserWindow, Menu, dialog, ipcMain, safeStorage, session, shell } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { startLocalServer } = require('./localServer.cjs');
const { hardenSession, hardenWebContents } = require('./security.cjs');
const { createConsentStore } = require('./consent.cjs');
const { registerHostMedia } = require('./hostMedia.cjs');
const { createRegistry } = require('./folderRoot.cjs');
const { createTokenStore } = require('./tokenStore.cjs');
const { createVcs } = require('./vcs.cjs');
const { registerVcsIpc } = require('./vcsIpc.cjs');
const { registerAiIpc } = require('./aiIpc.cjs');
const { registerEsp32simIpc } = require('./esp32simIpc.cjs');
const { registerFolderIpc } = require('./folderIpc.cjs');

// Host devices (camera now, microphone later): per-kind, single-use consent that only a native dialog can create.
const consent = createConsentStore();

let localServer = null;
/** Origins that count as "the app": the loopback server, or file:// when it could not start. */
const appOrigins = [];
let fileRoot = null;

const isAppUrl = (url) => {
  try {
    const u = new URL(url);
    if (u.protocol === 'file:') return fileRoot !== null && u.href.startsWith(fileRoot);
    return appOrigins.includes(u.origin);
  } catch {
    return false;
  }
};

// Every WebContents (windows, and anything created later) gets the same deny-by-default rules.
app.on('web-contents-created', (_e, contents) => hardenWebContents(contents, { isAppUrl, openExternal: (u) => shell.openExternal(u) }));

async function createMainWindow() {
  const win = new BrowserWindow({
    width: 1420,
    height: 880,
    minWidth: 360,
    minHeight: 560,
    title: 'Tarboush Circuit Studio',
    backgroundColor: '#0D1017',
    icon: path.join(__dirname, 'build', process.platform === 'win32' ? 'icon.ico' : 'icon.png'),
    autoHideMenuBar: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true, // the preload only needs `electron` (contextBridge), which sandboxed preloads can require
      webSecurity: true,
      allowRunningInsecureContent: false,
    },
  });

  // A hidden, minimised or closed window must not keep a camera open.
  for (const ev of ['minimize', 'hide', 'closed']) win.on(ev, () => consent.revokeAll());

  // Packaged builds ship the web app in resources/web (electron-builder extraResources).
  const webRoot = app.isPackaged ? path.join(process.resourcesPath, 'web') : path.resolve(__dirname, '../dist');
  const standalonePath = path.join(webRoot, 'TarboushCircuitStudio-Standalone.html');
  const distIndexPath = path.join(webRoot, 'index.html');
  const entry = fs.existsSync(distIndexPath) ? distIndexPath : standalonePath;

  // Serve the app + studio backend from a loopback server (git, projects, AI fallback work offline, same origin).
  // If it cannot start, fall back to the plain file:// app — the backend-only features then degrade gracefully.
  try {
    if (!localServer) {
      const userData = app.getPath('userData');
      localServer = await startLocalServer({
        webRoot,
        apiModulePath: app.isPackaged ? path.join(process.resourcesPath, 'server', 'api.mjs') : path.resolve(__dirname, '../server/api.mjs'),
        apiOptions: {
          root: userData,
          projectsDir: path.join(app.getPath('documents'), 'Tarboush Circuit Studio', 'Projects'),
          dataDir: path.join(userData, '.studio'),
        },
      });
    }
    appOrigins.splice(0, appOrigins.length, `http://127.0.0.1:${localServer.port}`);
    win.loadURL(`http://127.0.0.1:${localServer.port}/`);
  } catch (err) {
    console.error('[desktop] local backend unavailable, loading file:// app:', err);
    fileRoot = require('node:url').pathToFileURL(webRoot).href;
    win.loadFile(entry);
  }

  const menuTemplate = [
    { role: 'fileMenu' },
    { role: 'editMenu' },
    { role: 'viewMenu' },
    { role: 'windowMenu' },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(menuTemplate));
}

app.whenReady().then(() => {
  // GitHub linking + git. The folder registry is shared with the folder import (Phase 2): a root only exists after a user pick.
  const tokenStore = createTokenStore({ safeStorage, userDataDir: app.getPath('userData') });
  const folderRegistry = createRegistry();
  registerFolderIpc({
    ipcMain,
    isAppFrame: (event) => !!event.senderFrame && event.senderFrame === event.sender.mainFrame && isAppUrl(event.senderFrame.url),
    registry: folderRegistry,
    dialog,
    getWindow: () => BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0],
  });
  registerVcsIpc({
    ipcMain,
    isAppFrame: (event) => !!event.senderFrame && event.senderFrame === event.sender.mainFrame && isAppUrl(event.senderFrame.url),
    tokenStore,
    vcs: createVcs({ registry: folderRegistry, getToken: () => tokenStore.get() }),
  });
  registerAiIpc({
    ipcMain,
    isAppFrame: (event) => !!event.senderFrame && event.senderFrame === event.sender.mainFrame && isAppUrl(event.senderFrame.url),
    safeStorage,
    userDataDir: app.getPath('userData'),
  });
  registerEsp32simIpc({
    ipcMain,
    isAppFrame: (event) => !!event.senderFrame && event.senderFrame === event.sender.mainFrame && isAppUrl(event.senderFrame.url),
    // Packaged: the engine and the pin ship in resources/ (extraResources). From source: desktop/vendor and engines/.
    engineDir: app.isPackaged ? path.join(process.resourcesPath, 'vendor', 'esp32sim') : path.join(__dirname, 'vendor', 'esp32sim'),
    romDir: app.isPackaged ? path.join(process.resourcesPath, 'vendor', 'esp32sim', 'roms') : path.join(__dirname, 'vendor', 'esp32sim', 'roms'),
    // The trust anchor for the mask ROM is the pin recorded in the repo, never a file next to the ROM. Missing pin: no ROM is served.
    romPolicy: (() => { try { return JSON.parse(require('node:fs').readFileSync(app.isPackaged ? path.join(process.resourcesPath, 'engines', 'esp32sim', 'pin.json') : path.join(__dirname, '..', 'engines', 'esp32sim', 'pin.json'), 'utf8')).romElfs; } catch { return undefined; } })(),
  });
  registerHostMedia({
    ipcMain,
    consent,
    isAppFrame: (event) => !!event.senderFrame && event.senderFrame === event.sender.mainFrame && isAppUrl(event.senderFrame.url),
    confirm: async ({ partName, deviceLabel, kind }) => {
      const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0];
      const what = kind === 'video' ? 'camera' : kind === 'speaker' ? 'speaker' : 'microphone';
      const { response } = await dialog.showMessageBox(win, {
        type: 'question',
        buttons: ['Deny', 'Allow once'],
        defaultId: 0,
        cancelId: 0,
        title: `Use your ${what}?`,
        message: `Let "${partName}" use your ${what}?`,
        detail: kind === 'speaker'
          ? `Device: ${deviceLabel}\n\nThe simulated amplifier will play sound through this speaker. The volume is capped and fades in, and you can mute or stop it at any time. Nothing is recorded or sent anywhere.`
          : `Device: ${deviceLabel}\n\nThe simulated part will see this ${what} limited to what the real part can do. Nothing is recorded or sent anywhere. You can stop it at any time.`,
      });
      return response === 1;
    },
    notifyRevoked: (e) => { for (const w of BrowserWindow.getAllWindows()) w.webContents.send('host-media:revoked', e); },
  });
  setInterval(() => consent.sweep(), 1000).unref();
  // Deny every permission except what the app uses, and only for its own origin (file:// is the offline fallback).
  hardenSession(session.defaultSession, () => [...appOrigins, 'file://'], consent);
  void createMainWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) void createMainWindow();
  });
});

app.on('will-quit', () => {
  void localServer?.close();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
