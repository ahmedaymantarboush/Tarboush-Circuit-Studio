const { app, BrowserWindow, Menu, shell } = require('electron');
const path = require('node:path');
const fs = require('node:fs');

function createMainWindow() {
  const win = new BrowserWindow({
    width: 1420,
    height: 880,
    minWidth: 360,
    minHeight: 560,
    title: 'Tarboush Circuit Studio',
    backgroundColor: '#070b14',
    autoHideMenuBar: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  const standalonePath = path.resolve(__dirname, '../dist/TarboushCircuitStudio-Standalone.html');
  const distIndexPath = path.resolve(__dirname, '../dist/index.html');
  const entry = fs.existsSync(distIndexPath) ? distIndexPath : standalonePath;

  win.loadFile(entry);

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://') || url.startsWith('http://')) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  const menuTemplate = [
    { role: 'fileMenu' },
    { role: 'editMenu' },
    { role: 'viewMenu' },
    { role: 'windowMenu' },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(menuTemplate));
}

app.whenReady().then(() => {
  createMainWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
