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
  await adhocSign(context);
};
