// Electron main for the esp32sim prototype. The renderer is sandboxed, has no Node, and only gets
// `window.esp32sim.{loadFirmware,boardNames}` from preload.cjs. The emulator runs in a Web Worker.
// Firmware bytes are read here, in main, from an allow-listed directory, and passed over IPC.
const { app, BrowserWindow, ipcMain, protocol } = require('electron');
const { isTrustedSender } = require('./ipc-guard.cjs');
const fs = require('node:fs');
const path = require('node:path');

const SIM_DIR = process.env.ESP32SIM_DIR || '';
const FW_DIR = path.join(SIM_DIR, 'web', 'wasm', 'fw');
const OWN_MANIFESTS = path.join(__dirname, 'manifests');
const SCHEME = 'esp32sim-app';
const MIME = { '.css': 'text/css', '.html': 'text/html', '.mjs': 'text/javascript', '.js': 'text/javascript', '.wasm': 'application/wasm' };
const PAGE_FILES = new Set(['app.html', 'app.mjs', 'worker.mjs', 'app.css', 'pin-worker.mjs']);
const PIN_FILES = new Set(['pinBridge.mjs', 'pinWorkerCore.mjs', 'esp32-pins.mjs', 'asyncPinRunner.mjs', 'rv32.mjs']);
const SIM_FILES = new Set(['esp32sim.wasm', 'jit.mjs']);
const MANIFEST_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;
const CSP = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; connect-src 'self'; style-src 'self'";

protocol.registerSchemesAsPrivileged([{ scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true } }]);

function inside(root, p) { const r = path.resolve(root); const f = path.resolve(p); return f === r || f.startsWith(r + path.sep); }

function readManifest(name) {
  if (typeof name !== 'string' || !MANIFEST_RE.test(name)) throw new Error('bad manifest name');
  for (const dir of [OWN_MANIFESTS, FW_DIR]) {
    const p = path.join(dir, name + '.json');
    if (inside(dir, p) && fs.existsSync(p)) return JSON.parse(fs.readFileSync(p, 'utf8'));
  }
  throw new Error('unknown manifest');
}

function loadFirmware(name) {
  const m = readManifest(name);
  if (m.nodes) throw new Error('multi-node manifests are not supported here');
  const files = [];
  for (const [kind, v] of Object.entries(m.files || {})) for (const rel of [].concat(v)) {
    const p = path.join(FW_DIR, rel);
    if (!inside(FW_DIR, p) || !fs.existsSync(p)) throw new Error(`firmware file missing: ${rel}`);
    const buf = fs.readFileSync(p);
    files.push({ kind, name: rel, bytes: new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength) });
  }
  return { board: m.board, flash_mb: m.flash_mb | 0, psram_mb: m.psram_mb | 0, files };
}

let registered = false;
function register() {
  if (registered) return; registered = true;
  ipcMain.handle('esp32sim:load-firmware', (e, name) => { if (!isTrustedSender(e)) throw new Error('untrusted sender'); return loadFirmware(name); });
  ipcMain.handle('esp32sim:list', (e) => { if (!isTrustedSender(e)) throw new Error('untrusted sender'); return [...fs.readdirSync(OWN_MANIFESTS), ...fs.readdirSync(FW_DIR)].filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)).filter((n) => MANIFEST_RE.test(n)); });
  protocol.handle(SCHEME, (req) => {
    const u = new URL(req.url);
    let file = null;
    const rel = decodeURIComponent(u.pathname).replace(/^\/+/, '');
    if (u.host === 'app' && (rel === '' || PAGE_FILES.has(rel))) file = path.join(__dirname, rel || 'app.html');
    else if (u.host === 'app' && rel.startsWith('pins/') && PIN_FILES.has(rel.slice(5))) file = path.join(__dirname, '..', 'pins', rel.slice(5));
    else if (u.host === 'app' && rel.startsWith('sim/') && SIM_FILES.has(rel.slice(4))) file = path.join(SIM_DIR, 'web', 'wasm', rel.slice(4));
    if (!file || !fs.existsSync(file)) return new Response('not found', { status: 404 });
    return new Response(fs.readFileSync(file), { headers: { 'content-type': MIME[path.extname(file)] || 'application/octet-stream', 'content-security-policy': CSP } });
  });
}

async function startApp({ headless = false } = {}) {
  if (!SIM_DIR || !fs.existsSync(path.join(SIM_DIR, 'web', 'wasm', 'esp32sim.wasm'))) throw new Error('set ESP32SIM_DIR to an esp32sim checkout with web/wasm/esp32sim.wasm built (see ../build-and-bench.sh)');
  register();
  const win = new BrowserWindow({ show: !headless, width: 900, height: 600, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true, preload: path.join(__dirname, 'preload.cjs') } });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  await win.loadURL(`${SCHEME}://app/app.html`);
  return { win };
}

module.exports = { startApp, loadFirmware };
if (require.main === module || process.argv[1]?.endsWith('main.cjs')) {
  app.commandLine.appendSwitch('no-sandbox-warning');
  app.whenReady().then(() => startApp());
}
