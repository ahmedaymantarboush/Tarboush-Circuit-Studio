// Vendors every third-party npm package into ./vendor/npm-cache so the project
// installs with no network:  npm ci --offline --cache vendor/npm-cache
//
//   npm run vendor          rebuild the cache from package-lock.json
//   npm run vendor:update   upgrade deps to latest allowed by package.json, then rebuild
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cacheDir = path.join(root, 'vendor', 'npm-cache');
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const shell = process.platform === 'win32';

// Platforms whose native optional packages (esbuild, rollup, ...) are vendored.
const OS = ['darwin', 'linux', 'win32'];
const CPU = ['x64', 'arm64'];

function run(args) {
  const r = spawnSync(npm, args, { cwd: root, stdio: 'inherit', shell });
  if (r.status !== 0) process.exit(r.status ?? 1);
}

if (process.argv.includes('--update')) {
  console.log('[vendor] Updating dependencies and lockfile…');
  run(['update', '--package-lock-only']);
}

const lock = JSON.parse(fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8'));
const wanted = (v) =>
  (!v.os || v.os.some((o) => OS.includes(o))) &&
  (!v.cpu || v.cpu.some((c) => CPU.includes(c))) &&
  !(v.libc ?? []).includes('musl');
const urls = [
  ...new Set(
    Object.entries(lock.packages)
      .filter(([k, v]) => k && v.resolved && wanted(v))
      .map(([, v]) => v.resolved),
  ),
];

fs.rmSync(cacheDir, { recursive: true, force: true });
fs.mkdirSync(cacheDir, { recursive: true });
console.log(`[vendor] Downloading ${urls.length} packages into vendor/npm-cache …`);
for (let i = 0; i < urls.length; i += 40) {
  run(['cache', 'add', ...urls.slice(i, i + 40), '--cache', cacheDir, '--silent']);
}

// Prove it: offline install into a throwaway dir must succeed.
console.log('[vendor] Verifying offline install…');
const tmp = fs.mkdtempSync(path.join(root, '.vendor-verify-'));
try {
  fs.copyFileSync(path.join(root, 'package.json'), path.join(tmp, 'package.json'));
  fs.copyFileSync(path.join(root, 'package-lock.json'), path.join(tmp, 'package-lock.json'));
  const r = spawnSync(npm, ['ci', '--offline', '--ignore-scripts', '--cache', cacheDir, '--silent'], { cwd: tmp, stdio: 'inherit', shell });
  if (r.status !== 0) throw new Error('offline install failed — vendor cache incomplete');
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log('[vendor] OK. Commit vendor/ to keep the project installable offline.');
