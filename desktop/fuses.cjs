// Electron fuses for distributed builds. Flipped in afterPack (afterPack.cjs) BEFORE the macOS ad-hoc signature,
// because flipping rewrites the binary and would break a signature made first.
// The values below are the whole contract: scripts/check-fuses.mjs and src/__tests__/electronFuses.test.ts compare
// the real wire state of a binary with this table and fail on ANY difference, including the fuses we leave at the
// Electron default (written down here on purpose, so a change of a default in a new Electron shows up as a difference).
const path = require('node:path');

// Names are the @electron/fuses FuseV1Options names. true = enabled.
const EXPECTED = Object.freeze({
  RunAsNode: false,
  EnableCookieEncryption: true,
  EnableNodeOptionsEnvironmentVariable: false,
  EnableNodeCliInspectArguments: false,
  EnableEmbeddedAsarIntegrityValidation: true,
  OnlyLoadAppFromAsar: true,
  LoadBrowserProcessSpecificV8Snapshot: false, // Electron default, not used by this app
  GrantFileProtocolExtraPrivileges: false,
  WasmTrapHandlers: true, // Electron default
});

function lib() { return require('@electron/fuses'); }

/** Wire state of a binary as { Name: boolean } for every fuse the binary reports. */
async function readFuses(binary) {
  const { getCurrentFuseWire, FuseState, FuseV1Options } = lib();
  const wire = await getCurrentFuseWire(binary);
  const out = {};
  for (const [name, idx] of Object.entries(FuseV1Options)) {
    if (typeof idx !== 'number') continue;
    const st = wire[idx];
    if (st === undefined) continue;
    if (st === FuseState.REMOVED) { out[name] = 'removed'; continue; }
    out[name] = st === FuseState.ENABLE;
  }
  return out;
}

/** List of human-readable differences between an actual { Name: boolean } and EXPECTED. Empty means identical. */
function diffFuses(actual) {
  const diffs = [];
  for (const [name, want] of Object.entries(EXPECTED)) {
    if (!(name in actual)) diffs.push(`${name}: not reported by the binary (expected ${want})`);
    else if (actual[name] !== want) diffs.push(`${name}: is ${actual[name]}, expected ${want}`);
  }
  for (const name of Object.keys(actual)) if (!(name in EXPECTED)) diffs.push(`${name}: reported by the binary but not in the expected table`);
  return diffs;
}

/** Flip the fuses of the Electron binary at `binary` to EXPECTED. resetAdHocDarwinSignature is left off: afterPack signs afterwards. */
async function applyFuses(binary) {
  const { flipFuses, FuseVersion, FuseV1Options } = lib();
  const config = { version: FuseVersion.V1 };
  for (const [name, on] of Object.entries(EXPECTED)) config[FuseV1Options[name]] = on;
  await flipFuses(binary, config);
}

/** Path of the Electron executable inside an electron-builder appOutDir. */
function binaryPathFor(context) {
  const name = context.packager.appInfo.productFilename;
  switch (context.electronPlatformName) {
    case 'darwin': return path.join(context.appOutDir, `${name}.app`, 'Contents', 'MacOS', name);
    case 'win32': return path.join(context.appOutDir, `${name}.exe`);
    default: return path.join(context.appOutDir, context.packager.executableName);
  }
}

module.exports = { EXPECTED, readFuses, diffFuses, applyFuses, binaryPathFor };
