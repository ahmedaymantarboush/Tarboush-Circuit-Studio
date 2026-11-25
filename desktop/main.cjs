const { app, BrowserWindow, Menu, session, shell } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { startLocalServer } = require('./localServer.cjs');
const { hardenSession, hardenWebContents } = require('./security.cjs');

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
  // Deny every permission except what the app uses, and only for its own origin (file:// is the offline fallback).
  hardenSession(session.defaultSession, () => [...appOrigins, 'file://']);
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
