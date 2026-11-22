// Vendors every third-party npm package of the root, desktop/ and mobile/ projects into
// ./vendor/npm-cache so each installs with no network:
//   npm ci --offline --cache <repo>/vendor/npm-cache      (run inside the project folder)
// scripts/dist.mjs does this automatically whenever the cache exists.
//
//   npm run vendor          rebuild the cache from the package-lock.json files
//   npm run vendor:update   upgrade deps to latest allowed by each package.json, then rebuild
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cacheDir = path.join(root, 'vendor', 'npm-cache');
const projects = ['.', 'desktop', 'mobile'].map((p) => path.join(root, p));
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const shell = process.platform === 'win32';

// Platforms whose native optional packages (esbuild, rollup, ...) are vendored.
const OS = ['darwin', 'linux', 'win32'];
const CPU = ['x64', 'arm64'];

function run(args, cwd) {
  const r = spawnSync(npm, args, { cwd, stdio: 'inherit', shell });
  if (r.status !== 0) process.exit(r.status ?? 1);
}

const update = process.argv.includes('--update');
for (const dir of projects) {
  if (update) {
    console.log(`[vendor] Updating ${path.relative(root, dir) || '.'} lockfile…`);
    run(['update', '--package-lock-only'], dir);
  } else if (!fs.existsSync(path.join(dir, 'package-lock.json'))) {
    console.log(`[vendor] Creating missing lockfile in ${path.relative(root, dir)}…`);
    run(['install', '--package-lock-only'], dir);
  }
}

const wanted = (v) =>
  (!v.os || v.os.some((o) => OS.includes(o))) &&
  (!v.cpu || v.cpu.some((c) => CPU.includes(c))) &&
  !(v.libc ?? []).includes('musl');
const urls = [
  ...new Set(
    projects.flatMap((dir) => {
      const lock = JSON.parse(fs.readFileSync(path.join(dir, 'package-lock.json'), 'utf8'));
      return Object.entries(lock.packages)
        .filter(([k, v]) => k && v.resolved && wanted(v))
        .map(([, v]) => v.resolved);
    }),
  ),
];

fs.rmSync(cacheDir, { recursive: true, force: true });
fs.mkdirSync(cacheDir, { recursive: true });
console.log(`[vendor] Downloading ${urls.length} packages into vendor/npm-cache …`);
for (let i = 0; i < urls.length; i += 40) {
  run(['cache', 'add', ...urls.slice(i, i + 40), '--cache', cacheDir, '--silent'], root);
}

// Prove it: an offline install of each project into a throwaway dir must succeed.
console.log('[vendor] Verifying offline installs…');
for (const dir of projects) {
  const tmp = fs.mkdtempSync(path.join(root, '.vendor-verify-'));
  try {
    for (const f of ['package.json', 'package-lock.json']) fs.copyFileSync(path.join(dir, f), path.join(tmp, f));
    const r = spawnSync(npm, ['ci', '--offline', '--ignore-scripts', '--cache', cacheDir, '--silent'], { cwd: tmp, stdio: 'inherit', shell });
    if (r.status !== 0) throw new Error(`offline install failed for ${path.relative(root, dir) || '.'} — vendor cache incomplete`);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}
console.log('[vendor] OK. Keep vendor/ (copy it to an offline machine) to install without network.');
