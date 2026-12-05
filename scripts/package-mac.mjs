// Builds the unsigned Mac app (.dmg and .zip) into release/desktop. Run on a Mac: node scripts/package-mac.mjs
//
// The packaged app DOES carry the ESP32 / ESP32-S3 engine and the Espressif mask ROMs, and it ships their notices as
// resources/THIRD-PARTY-NOTICES.txt. The engine is not optional here: scripts/dist.mjs refuses to package without it,
// because an app that quietly falls back to the source interpreter looks fine while it is not the app we mean to ship.
// The build is unsigned, so the first launch needs right-click > Open (see docs/INSTALL-AR.md).
//
// This preflight only checks what a person can fix before the build starts, and says plainly what is missing. Everything
// after it is the same chain as every other target: node scripts/dist.mjs mac.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fail = (lines) => {
  for (const line of lines) console.error(line);
  process.exit(2);
};

// 1. A Mac. electron-builder signs and builds the .dmg there; there is no cross-build.
if (process.platform !== 'darwin' && !process.argv.includes('--allow-non-mac')) {
  fail([
    'This builds the Mac app, so it has to run on a Mac.',
    'On any other machine, build the web app instead: node scripts/dist.mjs web',
  ]);
}

// 2. Node 22 or newer (the build scripts use modern Node APIs).
const nodeMajor = Number(process.versions.node.split('.')[0]);
if (nodeMajor < 22) {
  fail([`Node ${process.versions.node} is too old. Install Node 22 or newer from https://nodejs.org and run this again.`]);
}

// 3. The engine files. They are downloaded once by a separate script, so a fresh clone does not have them yet.
const engineFiles = [
  'desktop/vendor/esp32sim/esp32sim.wasm',
  'desktop/vendor/esp32sim/jit.mjs',
  'desktop/vendor/esp32sim/install.json',
  'desktop/vendor/esp32sim/roms/esp32s3_rev0_rom.elf',
  'desktop/vendor/esp32sim/roms/esp32_rev300_rom.elf',
  'engines/esp32sim/pin.json',
];
const missingEngine = engineFiles.filter((f) => !fs.existsSync(path.join(root, f)));
if (missingEngine.length) {
  fail([
    'The ESP32 engine is not in this checkout yet, and the app is built with it.',
    'Run this first, then run this script again:',
    '  node scripts/fetch-esp32sim.mjs',
  ]);
}

// 4. Disk space. The Electron runtime, the unpacked app and the .dmg together need about 3 GB free.
const needBytes = 3 * 1024 * 1024 * 1024;
try {
  const st = fs.statfsSync(root);
  const freeBytes = Number(st.bavail) * Number(st.bsize);
  if (freeBytes < needBytes) {
    fail([
      `Only ${(freeBytes / 1024 ** 3).toFixed(1)} GB free next to this folder; the build needs about 3 GB.`,
      'Free some space and run this again.',
    ]);
  }
} catch {
  // statfs is not available everywhere; the build itself will fail loudly if the disk fills.
}

// 5. Xcode command line tools, for the native pieces electron-builder compiles.
const xcode = spawnSync('xcode-select', ['-p'], { encoding: 'utf8' });
if (xcode.status !== 0) {
  fail([
    'The Xcode command line tools are missing and the build needs them.',
    'Run this, accept the dialog, then run this script again:',
    '  xcode-select --install',
  ]);
}

// 6. Network for the first build only: electron-builder downloads the Electron runtime (~124 MB) into .cache/, and
//    later builds reuse it.
console.log('Preflight ok: Mac, Node ' + process.versions.node + ', engine present, disk, Xcode tools.');
console.log('Building the app with the engine and the notices inside. This takes a few minutes; progress follows.');
console.log('The first build downloads the Electron runtime (~124 MB) into .cache/; later builds do not.');

const r = spawnSync(process.execPath, [path.join(root, 'scripts', 'dist.mjs'), 'mac'], { cwd: root, stdio: 'inherit' });
if (r.status !== 0) {
  fail(['The build stopped with the messages above. Nothing was published; fix what they name and run this again.']);
}

console.log('');
console.log('Done. The app is in release/desktop/:');
const made = fs.readdirSync(path.join(root, 'release', 'desktop')).filter((f) => /\.(dmg|zip)$/.test(f));
for (const f of made) console.log('  release/desktop/' + f);
if (made.some((f) => f.endsWith('.dmg'))) {
  console.log('First launch: right-click the app > Open, because this build is not signed yet.');
}
