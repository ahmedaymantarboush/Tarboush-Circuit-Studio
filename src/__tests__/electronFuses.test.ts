// Electron fuses (desktop/fuses.cjs). The table is the contract; the real-binary cases flip a COPY of the installed Electron
// executable and read its wire state back, so they fail on any difference. They are skipped when desktop/node_modules is not
// installed (Electron is not a repo dependency of the web app). A packed build is checked by scripts/check-fuses.mjs.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const root = path.resolve(__dirname, '../..');
const req = createRequire(path.join(root, 'desktop', 'package.json'));
const mod = req('./fuses.cjs') as {
  EXPECTED: Record<string, boolean>;
  readFuses(b: string): Promise<Record<string, boolean | string>>;
  diffFuses(a: Record<string, boolean | string>): string[];
  applyFuses(b: string): Promise<void>;
  binaryPathFor(c: unknown): string;
};
const stock = path.join(root, 'desktop', 'node_modules', 'electron', 'dist', process.platform === 'win32' ? 'electron.exe' : 'electron');
const haveElectron = process.platform === 'linux' && fs.existsSync(stock) && fs.existsSync(path.join(root, 'desktop', 'node_modules', '@electron', 'fuses'));

describe('fuse table', () => {
  it('states every fuse the issue lists, with the required values', () => {
    expect(mod.EXPECTED).toMatchObject({
      RunAsNode: false, EnableNodeOptionsEnvironmentVariable: false, EnableNodeCliInspectArguments: false,
      EnableCookieEncryption: true, EnableEmbeddedAsarIntegrityValidation: true, OnlyLoadAppFromAsar: true,
      GrantFileProtocolExtraPrivileges: false,
    });
  });
  it('writes down the two defaults it leaves alone, so a changed default in a new Electron is a difference', () => {
    expect(mod.EXPECTED.LoadBrowserProcessSpecificV8Snapshot).toBe(false);
    expect(mod.EXPECTED.WasmTrapHandlers).toBe(true);
    expect(Object.keys(mod.EXPECTED)).toHaveLength(9);
  });
  it('diffFuses is empty for an identical state and names each difference otherwise', () => {
    expect(mod.diffFuses({ ...mod.EXPECTED })).toEqual([]);
    expect(mod.diffFuses({ ...mod.EXPECTED, RunAsNode: true })).toEqual(['RunAsNode: is true, expected false']);
    const { WasmTrapHandlers: _w, ...missing } = mod.EXPECTED;
    expect(mod.diffFuses(missing)).toHaveLength(1);
    expect(mod.diffFuses({ ...mod.EXPECTED, SomethingNew: true })).toEqual(['SomethingNew: reported by the binary but not in the expected table']);
    expect(mod.diffFuses({ ...mod.EXPECTED, OnlyLoadAppFromAsar: 'removed' })).toHaveLength(1);
  });
  it('binaryPathFor points at the executable on each platform', () => {
    const ctx = (p: string) => ({ electronPlatformName: p, appOutDir: '/out', packager: { appInfo: { productFilename: 'App' }, executableName: 'app-bin' } });
    expect(mod.binaryPathFor(ctx('darwin'))).toBe(path.join('/out', 'App.app', 'Contents', 'MacOS', 'App'));
    expect(mod.binaryPathFor(ctx('win32'))).toBe(path.join('/out', 'App.exe'));
    expect(mod.binaryPathFor(ctx('linux'))).toBe(path.join('/out', 'app-bin'));
  });
});

if (!haveElectron) {
  // A silent skip would read as full coverage. Say what did not run and why.
  console.warn('[electronFuses] REAL-BINARY CASE DID NOT RUN: needs Linux plus desktop/node_modules with the Electron binary (npm ci in desktop/) and @electron/fuses. Only the table and diff cases ran (4 of 5).');
}
describe.skipIf(!haveElectron)('real Electron binary (a copy)', () => {
  it('the stock binary differs from the table (so the check has something to catch), flipping makes it identical, and a re-flipped fuse is caught', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fuses-'));
    const copy = path.join(dir, 'electron');
    try {
      fs.copyFileSync(stock, copy); fs.chmodSync(copy, 0o755);
      expect(mod.diffFuses(await mod.readFuses(copy)).length).toBeGreaterThan(0);
      await mod.applyFuses(copy);
      expect(await mod.readFuses(copy)).toEqual(mod.EXPECTED);
      expect(mod.diffFuses(await mod.readFuses(copy))).toEqual([]);
      const { flipFuses, FuseVersion, FuseV1Options } = req('@electron/fuses');
      await flipFuses(copy, { version: FuseVersion.V1, [FuseV1Options.RunAsNode]: true });
      expect(mod.diffFuses(await mod.readFuses(copy))).toEqual(['RunAsNode: is true, expected false']);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  }, 60000);
});
