// One-command launcher: installs dependencies if needed, publishes the esp32sim assets, then starts the app.
//   npm start            -> dev server + opens browser
//   npm run desktop      -> builds web app, installs Electron, opens desktop window
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const desktop = process.argv.includes('--desktop');
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';

function run(cmd, args, cwd = root) {
  const r = spawnSync(cmd, args, { cwd, stdio: 'inherit', shell: process.platform === 'win32' });
  if (r.status !== 0) process.exit(r.status ?? 1);
}

function needsInstall(dir) {
  const lock = path.join(dir, 'package-lock.json');
  const marker = path.join(dir, 'node_modules', '.package-lock.json');
  if (!fs.existsSync(marker)) return true;
  const newest = Math.max(
    fs.statSync(path.join(dir, 'package.json')).mtimeMs,
    fs.existsSync(lock) ? fs.statSync(lock).mtimeMs : 0,
  );
  return newest > fs.statSync(marker).mtimeMs;
}

function ensureDeps(dir, label) {
  if (!needsInstall(dir)) return;
  console.log(`\n[setup] Installing ${label} dependencies…\n`);
  const hasLock = fs.existsSync(path.join(dir, 'package-lock.json'));
  run(npm, [hasLock ? 'ci' : 'install'], dir);
}

ensureDeps(root, 'app');

// The engine and its mask ROMs are published as served assets before the server starts, so the page resolves them from the
// origin that served it and nobody has to run a second command. Not fatal: with no engine installed the script says so and
// the app starts anyway, and a board that needs a ROM reports it as a deployment fault.
spawnSync(process.execPath, [path.join(root, 'scripts', 'esp32simAssets.mjs')], { cwd: root, stdio: 'inherit' });

if (desktop) {
  ensureDeps(path.join(root, 'desktop'), 'desktop (Electron)');
  console.log('\n[build] Building web bundle…\n');
  run(npm, ['run', 'build:web']);
  run(npm, ['start'], path.join(root, 'desktop'));
} else {
  console.log('\n[start] Starting dev server…\n');
  run(process.execPath, [path.join(root, 'node_modules', 'vite', 'bin', 'vite.js'), '--open']);
}
