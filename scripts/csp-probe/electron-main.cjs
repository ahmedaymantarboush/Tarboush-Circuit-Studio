// Run on a real desktop:  cd desktop && npx electron ../scripts/csp-probe/electron-main.cjs
// Runs the restricted page (real headers) and then the control page (no headers) and prints PASS/FAIL lines. Fixture only.
const { app, BrowserWindow } = require('electron');
const path = require('node:path');
const { startProbe } = require('./serve.cjs');
const { judge } = require('./judge.cjs');
app.whenReady().then(async () => {
  const p = await startProbe(path.join(__dirname, '../../desktop/vendor/esp32sim/esp32sim.wasm'));
  const out = {};
  const timer = setTimeout(() => { console.log('FAIL probe timed out (inconclusive)'); p.close(); app.exit(1); }, 120000);
  for (const mode of ['restricted', 'control']) {
    const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } });
    win.loadURL(`http://127.0.0.1:${p.port}/${mode}.html?denied=${p.deniedPort}`);
    out[mode] = await p.result(mode);
    win.destroy();
  }
  clearTimeout(timer);
  const lines = judge(out.restricted, out.control, p.counts());
  for (const l of lines) console.log(l);
  console.log('RAW ' + JSON.stringify(out));
  p.close();
  app.exit(lines.some((l) => l.startsWith('FAIL')) ? 1 : 0);
});
