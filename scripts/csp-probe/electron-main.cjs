// Run on a real desktop:  cd desktop && npx electron ../scripts/csp-probe/electron-main.cjs
// Opens the probe page under the app's real headers and prints the result as JSON. Fixture only, not packaged.
const { app, BrowserWindow } = require('electron');
const path = require('node:path');
const { startProbe } = require('./serve.cjs');
app.whenReady().then(async () => {
  const wasm = path.join(__dirname, '../../desktop/vendor/esp32sim/esp32sim.wasm');
  const p = await startProbe(wasm);
  const win = new BrowserWindow({ width: 900, height: 700, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } });
  win.webContents.on('console-message', (_e, _l, msg) => { if (msg.startsWith('CSP_PROBE_RESULT ')) { console.log(msg); p.close(); app.quit(); } });
  win.loadURL(`http://127.0.0.1:${p.port}/?denied=${p.deniedPort}`);
  setTimeout(() => { console.log('CSP_PROBE_TIMEOUT'); p.close(); app.quit(); }, 60000);
});
