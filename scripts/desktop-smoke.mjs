// Headless smoke test of the desktop app (Linux, needs xvfb). Local only, not part of `npm run gate`.
//   DESKTOP_PACKED_BIN=<packed executable> npm run desktop:smoke   checks a packed build instead (fuses applied)
//   npm run desktop:smoke            (set ELECTRON_NO_SANDBOX=1 inside containers without user namespaces)
// Starts Electron under xvfb with a remote debugging port, then checks: the window loaded from the loopback server,
// the service worker registered, and the response carries our CSP and nosniff headers.
// Linux only. Windows and macOS are not covered (see docs/DESKTOP-TESTING.md).
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import { checkTargets, checkHeaders } from './desktop-smoke-lib.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const packed = process.env.DESKTOP_PACKED_BIN; // a packed executable (electron-builder --linux dir), run with its fuses
const bin = packed || path.join(root, 'desktop/node_modules/.bin/electron');
if (!fs.existsSync(bin)) { console.error('Electron is not installed: run `npm install` in desktop/ first'); process.exit(2); }
if (!packed && !fs.existsSync(path.join(root, 'dist/index.html'))) { console.error('dist/ is missing: run `npm run build:web` first'); process.exit(2); }
const port = 9300 + Math.floor(Math.random() * 500);
const args = ['-a', bin, ...(process.env.ELECTRON_NO_SANDBOX ? ['--no-sandbox'] : []), `--remote-debugging-port=${port}`, ...(packed ? [] : ['.'])];
const child = spawn('xvfb-run', args, { cwd: path.join(root, 'desktop'), stdio: 'ignore', detached: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = [];
try {
  let targets = [];
  for (let i = 0; i < 40; i++) {
    await sleep(750);
    try { targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); } catch { continue; }
    if (targets.some((t) => t.type === 'page') && targets.some((t) => t.type === 'service_worker')) break;
  }
  failures = checkTargets(targets);
  const page = targets.find((t) => t.type === 'page');
  if (page && failures.length === 0) {
    const res = await fetch(page.url);
    failures.push(...checkHeaders(Object.fromEntries(res.headers.entries())));
  }
  console.log(JSON.stringify(targets.map(({ type, title, url }) => ({ type, title, url }))));
} finally {
  try { process.kill(-child.pid, 'SIGTERM'); } catch { /* already gone */ }
}
if (failures.length) { console.error('desktop smoke FAILED:\n - ' + failures.join('\n - ')); process.exit(1); }
console.log('desktop smoke: ok');
