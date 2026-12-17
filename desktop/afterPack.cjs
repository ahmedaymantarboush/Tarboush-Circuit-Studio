// electron-builder afterPack: flip the Electron fuses first, check them, then (macOS only) ad-hoc sign.
// Order matters: flipping changes the binary, so the signature has to come after it.
const { applyFuses, readFuses, diffFuses, binaryPathFor } = require('./fuses.cjs');
const fs = require('node:fs');
const path = require('node:path');
const adhocSign = require('./adhocSign.cjs').default;


/**
 * Electron's own notices travel with the bytes. The Windows output gets LICENSES.chromium.html and LICENSE at its root from the
 * packed Electron distribution, but a macOS .app does not, so the Mac bundle shipped without the Chromium and Electron licence
 * texts (found by unpacking the 14 December build). Copy them into Contents/Resources from whichever Electron distribution this
 * pack used, and fail loudly rather than ship a bundle without them.
 */
function copyElectronNotices(context) {
  const appDir = context.appOutDir;
  // Kept in the repo because electron-builder unpacks Electron into a temp directory for a Mac build and does not leave the
  // notices next to the .app, so there is nothing at pack time to copy from. Refreshed from the packed Electron zip that
  // electron-builder used; the sizes and digests are asserted by a test so a stale copy is caught rather than shipped.
  const src = path.join(__dirname, 'build', 'electron-notices');
  const wanted = ['LICENSES.chromium.html', 'LICENSE.electron.txt'];
  for (const name of wanted) {
    if (!fs.existsSync(path.join(src, name))) throw new Error(`Electron's ${name} is missing from ${src}; the bundle would ship without it.`);
  }
  if (context.electronPlatformName === 'darwin') {
    const resources = path.join(appDir, `${context.packager.appInfo.productFilename}.app`, 'Contents', 'Resources');
    for (const name of wanted) fs.copyFileSync(path.join(src, name), path.join(resources, name));
    return;
  }
  // Windows and Linux already get both from the Electron distribution; copy only what is missing so the result is the same.
  for (const name of wanted) {
    const dest = path.join(appDir, name === 'LICENSE.electron.txt' ? 'LICENSE.electron.txt' : name);
    if (!fs.existsSync(dest)) fs.copyFileSync(path.join(src, name), dest);
  }
}


/**
 * The project's own licence. The notices above are the third parties'; the text that covers our own code was the one file no
 * package carried, so the 15 December build shipped Electron's, Chromium's and the engine's texts and nothing that says what
 * the rest of the application is licensed under. Copied from the repo root into the same places the notices go, and the build
 * fails rather than ship a package without it.
 */
function copyProjectLicence(context) {
  const licence = path.join(__dirname, '..', 'LICENSE.md');
  if (!fs.existsSync(licence)) throw new Error(`The project's own LICENSE.md is missing from ${licence}; the package would ship without it.`);
  if (context.electronPlatformName === 'darwin') {
    const resources = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`, 'Contents', 'Resources');
    fs.copyFileSync(licence, path.join(resources, 'LICENSE.md'));
    return;
  }
  fs.copyFileSync(licence, path.join(context.appOutDir, 'LICENSE.md'));
}


/**
 * Windows asar integrity: the resource has to name the asar the way Windows builds the path.
 * Electron (shell/common/asar/archive_win.cc) keys its integrity cache by the asar's path relative to the assets directory,
 * computed with base::FilePath, so on Windows the key is "resources\\app.asar" with a backslash. electron-builder writes that
 * key with path.join, which uses the HOST separator, so a Windows package cross-built on Linux carries "resources/app.asar",
 * the lookup misses, and the app aborts at startup with "Failed to find file integrity info" before any window appears.
 * Found by running the 16 December Windows build: it never started on any machine.
 * The rewrite is a same-length in-place byte edit inside the resource data, so no PE offset moves and the hash is untouched.
 */
function fixAsarIntegrityPath(context) {
  if (context.electronPlatformName !== 'win32') return;
  const exe = binaryPathFor(context);
  const from = Buffer.from('"file":"resources/app.asar"', 'utf8');
  const to = Buffer.from('"file":"resources\\app.asar"', 'utf8');
  if (to.length !== from.length) throw new Error('the asar integrity rewrite must not change the length of the resource');
  const data = fs.readFileSync(exe);
  const at = data.indexOf(from);
  if (at < 0) {
    if (data.indexOf(to) >= 0) return;
    throw new Error(`the asar integrity entry ${from.toString()} is not in ${exe}; a Windows build without it cannot start, so this must not pass silently.`);
  }
  if (data.indexOf(from, at + 1) >= 0) throw new Error(`more than one asar integrity entry in ${exe}; refusing to guess which one the app will look up.`);
  to.copy(data, at);
  fs.writeFileSync(exe, data);
  const after = fs.readFileSync(exe);
  if (after.indexOf(to) < 0 || after.indexOf(from) >= 0) throw new Error(`the asar integrity path in ${exe} did not take the backslash form; the Windows app would not start.`);
}


/**
 * The artifact has to name the commit it was built from. The 14 December build did not: the only claim was the file name, and the
 * bundle's own contents named no sha at all. This writes BUILD.txt at the root of the packaged output (the zip root for both
 * platforms) with the commit, whether the tree was dirty when it was built, the Electron version and the licence files carried.
 */
function writeBuildInfo(context) {
  const { execFileSync } = require('node:child_process');
  const repo = path.join(__dirname, '..');
  const git = (args) => {
    try { return execFileSync('git', args, { cwd: repo, encoding: 'utf8' }).trim(); } catch { return ''; }
  };
  const sha = process.env.BUILD_SHA || git(['rev-parse', 'HEAD']) || 'unknown';
  const dirty = process.env.BUILD_SHA ? '' : git(['status', '--porcelain']);
  const electronVersion = (context.packager.info.framework && context.packager.info.framework.version) || 'unknown';
  const lines = [
    'Tarboush Circuit Studio',
    `commit: ${sha}${dirty ? ' (working tree was DIRTY at build time: this artifact does not match the commit)' : ''}`,
    `built: ${git(['show', '-s', '--format=%cI', sha || 'HEAD']) || 'unknown'} (committer date of the commit, not the moment of this build)`,
    `electron: ${electronVersion}`,
    `platform: ${context.electronPlatformName}`,
    'signing: none (unsigned build; macOS needs right-click Open, Windows shows the SmartScreen warning)',
    'licence texts carried: LICENSE.md (the project\'s own Apache-2.0 text), LICENSE.electron.txt, LICENSES.chromium.html,',
    '  web/esp32sim/NOTICE,',
    '  web/esp32sim/LICENSE-APACHE-2.0.txt (esp-rom-elfs release 20260528), web/esp32sim/LICENSE-MIT-esp32sim.txt',
    'engine: esp32sim built from engines/esp32sim/pin.json, with the mask ROMs from the same pin',
    'this file is written by desktop/afterPack.cjs; it is not part of the application',
    '',
  ];
  const text = lines.join('\n');
  fs.writeFileSync(path.join(context.appOutDir, 'BUILD.txt'), text);
  // A macOS zip packs only the .app, so the file at the output root never reaches the archive; put it inside the bundle too.
  if (context.electronPlatformName === 'darwin') {
    const resources = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`, 'Contents', 'Resources');
    fs.writeFileSync(path.join(resources, 'BUILD.txt'), text);
  }
}

exports.default = async function afterPack(context) {
  // scripts/dist.mjs looks for this file to fail the release (also under `all`) and to remove the output.
  // Written FIRST and removed only after flip, read-back and diff all passed, so a throw anywhere in here
  // (wrong binary path, corrupt binary, library error) is also a fuse failure. Removed before adhocSign, so a
  // later signing or installer failure is not mislabelled as one.
  const marker = path.join(context.outDir, '.fuse-check-failed');
  fs.mkdirSync(context.outDir, { recursive: true });
  fs.writeFileSync(marker, 'afterPack started, fuses not yet verified');
  const binary = binaryPathFor(context);
  await applyFuses(binary);
  const diffs = diffFuses(await readFuses(binary));
  if (diffs.length) {
    fs.writeFileSync(marker, diffs.join('\n'));
    throw new Error(`Electron fuses do not match the expected table after flipping:\n  ${diffs.join('\n  ')}`);
  }
  fs.rmSync(marker, { force: true });
  copyElectronNotices(context);
  copyProjectLicence(context);
  fixAsarIntegrityPath(context);
  writeBuildInfo(context);
  await adhocSign(context);
};
