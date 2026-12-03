// electron-builder afterPack: flip the Electron fuses first, check them, then (macOS only) ad-hoc sign.
// Order matters: flipping changes the binary, so the signature has to come after it.
const { applyFuses, readFuses, diffFuses, binaryPathFor } = require('./fuses.cjs');
const adhocSign = require('./adhocSign.cjs').default;

exports.default = async function afterPack(context) {
  const binary = binaryPathFor(context);
  await applyFuses(binary);
  const diffs = diffFuses(await readFuses(binary));
  if (diffs.length) throw new Error(`Electron fuses do not match the expected table after flipping:\n  ${diffs.join('\n  ')}`);
  await adhocSign(context);
};
