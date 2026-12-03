// electron-builder afterPack: flip the Electron fuses first, check them, then (macOS only) ad-hoc sign.
// Order matters: flipping changes the binary, so the signature has to come after it.
const { applyFuses, readFuses, diffFuses, binaryPathFor } = require('./fuses.cjs');
const fs = require('node:fs');
const path = require('node:path');
const adhocSign = require('./adhocSign.cjs').default;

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
  await adhocSign(context);
};
