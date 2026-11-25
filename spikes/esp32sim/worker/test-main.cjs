// Local gate for the Worker + preload bridge prototype. No UI assertions: drives the page through the
// same bridge the app uses and checks serial text, isolation flags and path handling.
//   ESP32SIM_DIR=/path/to/esp32sim xvfb-run -a npx electron worker/test-main.cjs     (xvfb only on headless Linux)
const { app } = require('electron');
const { startApp } = require('./main.cjs');
const { isTrustedSender } = require('./ipc-guard.cjs');

const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail }); console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ' - ' + detail : ''}`); };

app.whenReady().then(async () => {
  let code = 1;
  try {
    const { win, api } = await startApp({ headless: true });
    const prefs = win.webContents.getLastWebPreferences();
    check('window: sandbox on', prefs.sandbox === true);
    check('window: contextIsolation on', prefs.contextIsolation === true);
    check('window: nodeIntegration off', prefs.nodeIntegration === false);
    check('window: nodeIntegrationInWorker off', !prefs.nodeIntegrationInWorker);

    // Electron security checklist item 17: validate the sender of every IPC message
    check('ipc guard: accepts the app page', isTrustedSender({ senderFrame: { origin: 'esp32sim-app://app', url: 'esp32sim-app://app/app.html' } }));
    check('ipc guard: compares the frame origin (not a URL prefix); rejects other origins, a matching url with a foreign origin, missing frame', ![{ senderFrame: { origin: 'https://evil.example', url: 'https://evil.example/' } }, { senderFrame: { origin: 'esp32sim-app://appx', url: 'esp32sim-app://appx/app.html' } }, { senderFrame: { origin: 'esp32sim-app://app.evil', url: 'esp32sim-app://app.evil/x' } }, { senderFrame: { origin: 'https://evil.example', url: 'esp32sim-app://app/app.html' } }, { senderFrame: { url: 'esp32sim-app://app/app.html' } }, { senderFrame: { origin: 'null' } }, { senderFrame: null }, {}].some(isTrustedSender));
    // Pin layer inside the sandboxed Electron page: AsyncPinRunner in the page, emulator in a dedicated module Worker
    const pin = await win.webContents.executeJavaScript('window.runPinsInWorker()');
    check('pins: ran in a dedicated Worker inside the sandboxed page', pin.inWorker === true, JSON.stringify({ emulatedMs: pin.emulatedMs }));
    check('pins: step() returned at once with no drives yet (one frame of latency), then pwm drive arrived', pin.emptyBeforeFlush === true && pin.mode === 'pwm' && Math.abs(pin.duty - 0.5) < 0.05, `mode=${pin.mode} duty=${pin.duty}`);
    check('pins: solver volts reach firmware input and come back as an output drive through the Worker', pin.mirrorHigh === true && pin.mirrorLow === true);
    check('pins: page stayed responsive while 100 ms of fast blink ran in the Worker (max event-loop gap < 300 ms)', pin.maxLagMs < 300, `maxLag=${pin.maxLagMs.toFixed(0)}ms`);
    const iso = await win.webContents.executeJavaScript(`({
      require: typeof require, process: typeof process, module: typeof module, Buffer: typeof Buffer,
      bridgeKeys: Object.keys(window.esp32sim || {}).sort(), ipc: typeof window.ipcRenderer })`);
    check('page: no require/process/module/Buffer/ipcRenderer', iso.require === 'undefined' && iso.process === 'undefined' && iso.module === 'undefined' && iso.Buffer === 'undefined' && iso.ipc === 'undefined', JSON.stringify(iso));
    check('page: bridge exposes only loadFirmware/boardNames', JSON.stringify(iso.bridgeKeys) === JSON.stringify(['boardNames', 'loadFirmware']), JSON.stringify(iso.bridgeKeys));
    const csp = await win.webContents.executeJavaScript(`fetch('esp32sim-app://app/app.html').then((r) => r.headers.get('content-security-policy'))`);
    check("page: CSP has no 'unsafe-inline' (styles come from a same-origin stylesheet)", typeof csp === 'string' && !csp.includes('unsafe-inline'), String(csp));
    check('page: no inline style attributes', await win.webContents.executeJavaScript(`document.querySelectorAll('[style]').length === 0`));

    for (const bad of ['../hello', '..\\hello', 'hello/../../x', '/etc/passwd', 'nope-missing', '']) {
      const r = await win.webContents.executeJavaScript(`window.esp32sim.loadFirmware(${JSON.stringify(bad)}).then(() => 'resolved', e => 'rejected')`);
      check(`bridge refuses manifest ${JSON.stringify(bad)}`, r === 'rejected');
    }

    for (const [manifest, expectText] of [['hello', 'Hello world!'], ['esp32-classic-hello', 'Hello world!']]) {
      const r = await win.webContents.executeJavaScript(`window.runInWorker(${JSON.stringify(manifest)}, { seconds: 3 })`);
      check(`${manifest}: boots in a Worker, serial contains ${JSON.stringify(expectText)}`, r.ok && r.serial.includes(expectText), `insns=${(r.insns / 1e6).toFixed(1)}M wall=${r.wallMs.toFixed(0)}ms serialBytes=${r.serial.length}`);
      check(`${manifest}: no panic`, r.panics === 0);
      if (manifest === 'esp32-classic-hello') check('esp32-classic-hello: ROM banner and bootloader ran (ets Jul 29 2019, 2nd stage bootloader)', r.serial.includes('ets Jul 29 2019') && r.serial.includes('2nd stage bootloader'));
      check(`${manifest}: serial streamed in more than one message`, r.serialMessages > 1, `messages=${r.serialMessages}`);
      check(`${manifest}: page stayed responsive (max event-loop gap < 300 ms)`, r.maxLagMs < 300, `maxLag=${r.maxLagMs.toFixed(0)}ms`);
      check(`${manifest}: ran in a dedicated Worker`, r.inWorker === true);
    }
    code = results.every((r) => r.ok) ? 0 : 1;
    console.log(code === 0 ? `ALL ${results.length} CHECKS PASSED` : `${results.filter((r) => !r.ok).length} of ${results.length} CHECKS FAILED`);
  } catch (e) {
    console.log('FAIL harness: ' + (e && e.stack || e));
  }
  app.exit(code);
});
setTimeout(() => { console.log('FAIL timeout'); app.exit(3); }, 100000);
