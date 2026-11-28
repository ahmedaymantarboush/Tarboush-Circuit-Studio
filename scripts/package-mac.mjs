// Builds the unsigned Mac app (.dmg and .zip) into release/desktop. Needs the engine installed first
// (node scripts/fetch-esp32sim.mjs), because the packaged app carries it. Run on a Mac: node scripts/package-mac.mjs
// STATUS: the file list and engine bundling are checked by tests on Linux. A real Mac build has NOT been run.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { validatePin, installStatus } from './esp32sim-lib.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pin = validatePin(JSON.parse(fs.readFileSync(path.join(root, 'engines', 'esp32sim', 'pin.json'), 'utf8')));
const dest = path.join(root, 'desktop', 'vendor', 'esp32sim');
if (process.platform !== 'darwin' && !process.argv.includes('--allow-non-mac')) {
  console.error('The Mac app must be built on a Mac (electron-builder signs and makes the .dmg there).'); process.exit(2);
}
const s = installStatus(pin, dest);
if (!s.installed) { console.error(`The engine is not installed (${s.reason}). Run: node scripts/fetch-esp32sim.mjs`); process.exit(1); }
const r = spawnSync(process.execPath, [path.join(root, 'scripts', 'dist.mjs'), 'mac'], { cwd: root, stdio: 'inherit' });
process.exit(r.status ?? 1);
