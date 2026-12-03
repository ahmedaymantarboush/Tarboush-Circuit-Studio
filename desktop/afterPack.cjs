// electron-builder afterPack: flip the Electron fuses first, check them, then (macOS only) ad-hoc sign.
// Order matters: flipping changes the binary, so the signature has to come after it.
const { applyFuses, readFuses, diffFuses, binaryPathFor } = require('./fuses.cjs');
const fs = require('node:fs');
const path = require('node:path');
const adhocSign = require('./adhocSign.cjs').default;

exports.default = async function afterPack(context) {
  const binary = binaryPathFor(context);
  await applyFuses(binary);
  const diffs = diffFuses(await readFuses(binary));
  if (diffs.length) {
    // scripts/dist.mjs looks for this file to fail the release (also under `all`) and to remove the output
    fs.mkdirSync(context.outDir, { recursive: true });
    fs.writeFileSync(path.join(context.outDir, '.fuse-check-failed'), diffs.join('\n'));
  }
  if (diffs.length) throw new Error(`Electron fuses do not match the expected table after flipping:\n  ${diffs.join('\n  ')}`);
  await adhocSign(context);
};
