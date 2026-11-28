// Builds the unsigned Mac app (.dmg and .zip) into release/desktop. Run on a Mac: node scripts/package-mac.mjs
// ENGINE-FREE BUILD: the packaged app does NOT contain the ESP32 / ESP32-S3 engine or the mask ROMs (their upstream
// license notices are not yet shipped; see the known-gaps ledger entry package-engine-redistribution). Use the web app
// (npm run mac:setup) for the real engine. The packaged app uses the built-in interpreter.
// STATUS: the file list is checked by tests on Linux. A real Mac build has NOT been run.
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
if (process.platform !== 'darwin' && !process.argv.includes('--allow-non-mac')) {
  console.error('The Mac app must be built on a Mac (electron-builder signs and makes the .dmg there).'); process.exit(2);
}
console.log('PREFLIGHT: engine-free build. The app will NOT include the ESP32/ESP32-S3 engine or ROMs (built-in interpreter only). For the real engine use the web app: npm run mac:setup');
const r = spawnSync(process.execPath, [path.join(root, 'scripts', 'dist.mjs'), 'mac'], { cwd: root, stdio: 'inherit' });
process.exit(r.status ?? 1);
