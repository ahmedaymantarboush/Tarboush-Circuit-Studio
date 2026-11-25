// !!! BENCHMARK HARNESS ONLY. NEVER SHIP THIS FILE IN THE APP. !!!
// It runs with nodeIntegration:true, contextIsolation:false, webSecurity:false and --no-sandbox so it can load
// WASM and files from disk without a bridge. The shippable shape is worker/main.cjs (sandbox + contextIsolation + preload).
// Runs the esp32sim WASM benchmark inside an Electron renderer (Chromium V8), hidden window.
// usage: ESP32SIM_DIR=... electron electron-main.cjs [seconds] [repeats]
const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('node:path');
if (process.platform === 'linux') app.commandLine.appendSwitch('no-sandbox'); // Linux containers only; macOS/Windows run with the normal sandbox
app.disableHardwareAcceleration();
ipcMain.on('result', (_e, json) => { process.stdout.write(json + '\n'); app.exit(0); });
ipcMain.on('fail', (_e, msg) => { process.stderr.write('FAIL ' + msg + '\n'); app.exit(1); });
app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, webPreferences: { nodeIntegration: true, contextIsolation: false, webSecurity: false } });
  const q = new URLSearchParams({ simDir: process.env.ESP32SIM_DIR || '', seconds: process.argv[2] || '3', repeats: process.argv[3] || '5', core: path.join(__dirname, 'bench-core.mjs') });
  await win.loadFile(path.join(__dirname, 'electron-renderer.html'), { search: q.toString() });
});
setTimeout(() => { process.stderr.write('FAIL timeout\n'); app.exit(3); }, 110000);
