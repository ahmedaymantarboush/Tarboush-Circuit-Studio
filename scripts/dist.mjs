// One entry point for every distributable:  node scripts/dist.mjs <web|mac|win|linux|android|ios|desktop|all>
//
// Always rebuilds the web app from current sources first, so `npm run dist:<x>` always
// yields an up-to-date artifact. Downloaded toolchain binaries (Electron runtimes, NSIS,
// AppImage tools) are cached in ./.cache, so after the first run builds need no network.
// Output lands in ./release/{web,desktop,mobile}. The shipped app itself has no runtime
// dependency on third parties: everything (incl. the ESP-IDF/MCU simulation) is bundled.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const win = process.platform === 'win32';
const npm = win ? 'npm.cmd' : 'npm';
const npx = win ? 'npx.cmd' : 'npx';
const releaseDir = path.join(root, 'release');

const cacheDir = path.join(root, '.cache');
const electronCache = path.join(cacheDir, 'electron');
const builderCache = path.join(cacheDir, 'electron-builder');

function run(cmd, args, cwd = root, env = {}) {
  const r = spawnSync(cmd, args, { cwd, stdio: 'inherit', shell: win, env: { ...process.env, ...env } });
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')} failed (exit ${r.status})`);
}

function ensureDeps(dir) {
  if (fs.existsSync(path.join(dir, 'node_modules'))) return;
  const cache = path.join(root, 'vendor', 'npm-cache');
  const offline = fs.existsSync(cache) && fs.existsSync(path.join(dir, 'package-lock.json'));
  run(npm, offline ? ['ci', '--offline', '--cache', cache] : ['install'], dir);
}

// Seed the project-local cache from the OS-level one so nothing is downloaded twice.
function seedCache(dest, ...candidates) {
  if (fs.existsSync(dest)) return;
  for (const c of candidates) {
    if (c && fs.existsSync(c)) {
      fs.cpSync(c, dest, { recursive: true });
      return;
    }
  }
  fs.mkdirSync(dest, { recursive: true });
}

function buildWeb() {
  run(npm, ['run', 'build']);
}

function distWeb() {
  const out = path.join(releaseDir, 'web');
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(out, { recursive: true });
  fs.cpSync(path.join(root, 'dist'), out, {
    recursive: true,
    filter: (src) => !src.includes(`${path.sep}dist${path.sep}downloads`),
  });
  // Single-file build: double-click to run offline in any browser.
  fs.copyFileSync(
    path.join(root, 'dist', 'TarboushCircuitStudio-Standalone.html'),
    path.join(releaseDir, 'TarboushCircuitStudio-Web-Standalone.html'),
  );
  console.log('[dist] web  -> release/web/ (PWA, host anywhere) + release/TarboushCircuitStudio-Web-Standalone.html');
}

function distDesktop(flag) {
  const desktop = path.join(root, 'desktop');
  ensureDeps(desktop);
  seedCache(electronCache, process.env.ELECTRON_CACHE,
    path.join(os.homedir(), 'Library', 'Caches', 'electron'),
    path.join(os.homedir(), '.cache', 'electron'),
    path.join(process.env.LOCALAPPDATA ?? '', 'electron', 'Cache'));
  seedCache(builderCache,
    path.join(os.homedir(), 'Library', 'Caches', 'electron-builder'),
    path.join(os.homedir(), '.cache', 'electron-builder'),
    path.join(process.env.LOCALAPPDATA ?? '', 'electron-builder', 'Cache'));
  run(npm, ['run', `dist:${flag}`], desktop, {
    ELECTRON_CACHE: electronCache,
    ELECTRON_BUILDER_CACHE: builderCache,
    CSC_IDENTITY_AUTO_DISCOVERY: 'false',
  });
  checkPackedFuses(flag);
}

// Release builds fail unless every packed Electron binary still has exactly the fuses in desktop/fuses.cjs.
// afterPack already checks before signing; this runs again on the finished output (after signing).
function checkPackedFuses(flag) {
  const out = path.join(root, 'release', 'desktop');
  const product = 'Tarboush Circuit Studio';
  const found = [];
  const dirs = fs.existsSync(out) ? fs.readdirSync(out) : [];
  for (const d of dirs) {
    const dir = path.join(out, d);
    if (flag === 'linux' && d === 'linux-unpacked') {
      for (const f of fs.readdirSync(dir)) {
        const full = path.join(dir, f);
        if (/^tarboush-circuit-studio/.test(f) && fs.statSync(full).isFile()) found.push(full);
      }
    } else if (flag === 'win' && d === 'win-unpacked') found.push(path.join(dir, `${product}.exe`));
    else if (flag === 'mac' && /^mac(-arm64)?$/.test(d)) found.push(path.join(dir, `${product}.app`, 'Contents', 'MacOS', product));
  }
  if (!found.length) throw new Error(`[dist] no packed ${flag} binary found under release/desktop to check the fuses on`);
  for (const bin of found) {
    if (!fs.existsSync(bin)) throw new Error(`[dist] expected packed binary missing: ${bin}`);
    // no shell: the macOS and Windows product name has spaces
    const r = spawnSync(process.execPath, [path.join(root, 'scripts', 'check-fuses.mjs'), bin], { cwd: root, stdio: 'inherit' });
    if (r.status !== 0) throw new Error(`[dist] fuse check failed for ${bin} (exit ${r.status})`);
  }
}

function distMobile(platform) {
  const mobile = path.join(root, 'mobile');
  ensureDeps(mobile);
  if (!fs.existsSync(path.join(mobile, platform))) run(npx, ['cap', 'add', platform], mobile);
  run(npx, ['cap', 'sync', platform], mobile); // copies fresh ../dist into the native project

  const out = path.join(releaseDir, 'mobile');
  fs.mkdirSync(out, { recursive: true });

  if (platform === 'android') {
    const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT;
    if (!sdk || !fs.existsSync(sdk)) {
      throw new Error('Android SDK not found. Install Android Studio (or the command-line SDK) and set ANDROID_HOME, then re-run. The synced project is in mobile/android.');
    }
    const gradle = path.join(mobile, 'android', win ? 'gradlew.bat' : 'gradlew');
    run(gradle, ['assembleDebug'], path.join(mobile, 'android'));
    const apk = path.join(mobile, 'android', 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk');
    fs.copyFileSync(apk, path.join(out, 'TarboushCircuitStudio-android.apk'));
    console.log('[dist] android -> release/mobile/TarboushCircuitStudio-android.apk');
  } else {
    if (process.platform !== 'darwin') throw new Error('iOS builds require macOS with Xcode.');
    const probe = spawnSync('xcodebuild', ['-version'], { stdio: 'ignore' });
    if (probe.status !== 0) {
      throw new Error('Xcode not installed. Install Xcode, then re-run. The synced project is in mobile/ios.');
    }
    // Unsigned simulator build; a device .ipa needs the owner's Apple signing identity (Xcode > Archive).
    run('xcodebuild', ['-project', 'App.xcodeproj', '-scheme', 'App', '-configuration', 'Release',
      '-sdk', 'iphonesimulator', '-derivedDataPath', path.join(mobile, 'ios', 'build')],
      path.join(mobile, 'ios', 'App'));
    const app = path.join(mobile, 'ios', 'build', 'Build', 'Products', 'Release-iphonesimulator', 'App.app');
    fs.cpSync(app, path.join(out, 'TarboushCircuitStudio-ios-simulator.app'), { recursive: true });
    console.log('[dist] ios -> release/mobile/TarboushCircuitStudio-ios-simulator.app');
  }
}

const targets = {
  web: () => distWeb(),
  mac: () => distDesktop('mac'),
  win: () => distDesktop('win'),
  linux: () => distDesktop('linux'),
  android: () => distMobile('android'),
  ios: () => distMobile('ios'),
};
targets.desktop = () => ['mac', 'win', 'linux'].forEach((t) => targets[t]());
targets.all = () => ['web', 'desktop', 'android', 'ios'].forEach((t) => {
  try { targets[t](); } catch (e) { console.warn(`[dist] ${t} skipped: ${e.message}`); }
});

const target = process.argv[2];
if (!targets[target]) {
  console.error(`Usage: node scripts/dist.mjs <${Object.keys(targets).join('|')}>`);
  process.exit(1);
}
try {
  buildWeb();
  targets[target]();
} catch (e) {
  console.error(`[dist] ${e.message}`);
  process.exit(1);
}
