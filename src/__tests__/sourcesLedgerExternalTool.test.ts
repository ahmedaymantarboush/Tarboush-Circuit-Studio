import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { copiedRoot, removeRoot, runScript } from './helpers/repoFixture';
import { DEFAULT_CACHE_DIR, PINS } from '../../scripts/xtensa-toolchain.mjs';
import { externalToolShipmentErrors, SHIPMENT_SCAN_GAPS } from '../../scripts/external-tool-shipping.mjs';

let root: string; let ledgerPath: string; let pristine: string;
beforeAll(() => { root = copiedRoot(); ledgerPath = path.join(root, 'docs/ledgers/sources.json'); pristine = fs.readFileSync(ledgerPath, 'utf8'); });
// every case starts from the committed ledger: the mutations below must not leak into the next case
beforeEach(() => { fs.writeFileSync(ledgerPath, pristine); });
afterAll(() => removeRoot(root));
const run = () => runScript(root, 'check-ledgers.mjs');
const load = () => JSON.parse(fs.readFileSync(ledgerPath, 'utf8'));
const save = (j: unknown) => fs.writeFileSync(ledgerPath, JSON.stringify(j, null, 2) + '\n');
const ourEntry = (j: { entries: Array<Record<string, unknown>> }) => j.entries.find((e) => String(e.name).startsWith('xtensa-esp-elf toolchain'))!;

describe('sources ledger: the external-tool class', () => {
  it('the committed ledger passes, and the toolchain is recorded as an external tool, never vendored', () => {
    expect(run().status).toBe(0);
    const e = ourEntry(load());
    expect(e.use).toBe('external-tool');
    expect(e.allowedInRepo).toBe(false);
    expect(String(e.notes)).toContain('ba3da4d9459bedc951793220bbb57cdaa21a5e9c6e3d292aaece7fda451c74b9');
  });

  it('an external tool that claims to live in the repo is refused', () => {
    const j = load(); ourEntry(j).allowedInRepo = true; save(j);
    const r = run();
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/external-tool must have allowedInRepo=false/);
  });

  it('an external tool with no pinned sha256 in its notes is refused', () => {
    const j = load(); ourEntry(j).notes = 'a GPL compiler we download'; save(j);
    const r = run();
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/must carry the pinned sha256/);
  });

  it('a GPL tool still may not be recorded as a dependency or copied code', () => {
    const j = load(); ourEntry(j).use = 'dependency'; save(j);
    const r = run();
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/idea-reference-only or external-tool/);
  });
});

describe('the external-tool class: the five conditions', () => {
  const desktopPath = () => path.join(root, 'desktop/package.json');
  const withDesktop = (mutate: (build: Record<string, unknown>) => void) => {
    const before = fs.readFileSync(desktopPath(), 'utf8');
    const pkg = JSON.parse(before);
    mutate(pkg.build);
    fs.writeFileSync(desktopPath(), JSON.stringify(pkg, null, 2) + '\n');
    try { return run(); } finally { fs.writeFileSync(desktopPath(), before); }
  };

  it('must say it is invoked, and that it is never linked, vendored, bundled or shipped', () => {
    const notes = String(ourEntry(load()).notes);
    const j = load();
    ourEntry(j).notes = notes.replace(/INVOKED/, 'used').replace(/never linked into our code, never vendored, never bundled and never shipped to a user\./, 'kept handy.');
    save(j);
    const r = run();
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/must say it is invoked/);
    expect(r.stderr).toMatch(/never linked, vendored, bundled or shipped/);
  });

  it('must cite the authority for its download, because the class is not a general permission', () => {
    const j = load(); delete ourEntry(j).authority; save(j);
    const r = run();
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/must cite the authority for its download/);
  });

  it('refuses a desktop build whose extraResources would copy the toolchain cache', () => {
    const r = withDesktop((build) => { (build.extraResources as unknown[]).push({ from: DEFAULT_CACHE_DIR, to: 'toolchain' }); });
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/extraResources copies from .*toolchain cache directory/);
  });

  it('refuses a build.files entry that reaches the toolchain cache', () => {
    const r = withDesktop((build) => { (build.files as unknown[]).push(`${DEFAULT_CACHE_DIR}/xtensa-esp-elf-16.2.0_20261109/xtensa-esp-elf/bin/xtensa-esp32s3-elf-gcc`); });
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/build\.files packs .*toolchain cache directory/);
  });

  it('check-ledgers hands the scan the cache name and its env var as markers too', () => {
    const distDir = path.join(root, 'dist');
    fs.mkdirSync(distDir, { recursive: true });
    fs.writeFileSync(path.join(distDir, 'env.js'), 'const dir = process.env.XTENSA_CACHE_DIR;\n');
    try {
      const r = run();
      expect(r.status).toBe(1);
      expect(r.stderr).toMatch(/dist\/env\.js references .*XTENSA_CACHE_DIR/);
    } finally { fs.rmSync(distDir, { recursive: true, force: true }); }
  });

  it('refuses a dist tree that references the cache or the archive', () => {
    const distDir = path.join(root, 'dist');
    fs.mkdirSync(distDir, { recursive: true });
    fs.writeFileSync(path.join(distDir, 'bundle.js'), `const tool = ${JSON.stringify(DEFAULT_CACHE_DIR)};\n`);
    try {
      const r = run();
      expect(r.status).toBe(1);
      expect(r.stderr).toMatch(/dist\/bundle\.js references the toolchain cache directory/);
    } finally { fs.rmSync(distDir, { recursive: true, force: true }); }
  });
});

describe('the shipping scan fails closed and cannot be walked around', () => {
  const tool = { name: 'xtensa-esp-elf toolchain', use: 'external-tool', url: PINS['esp-16.2.0_20261109'].url };
  const cache = '/home/someone/.cache/tars-toolchain';
  const errs = (root: string) => externalToolShipmentErrors({ root, entries: [tool], cacheDirs: [cache], markers: ['tars-toolchain', 'XTENSA_CACHE_DIR'] }).join('\n');
  const fresh = () => fs.mkdtempSync('/tmp/ship-root-');
  const desktop = (root: string, body: string) => { fs.mkdirSync(path.join(root, 'desktop'), { recursive: true }); fs.writeFileSync(path.join(root, 'desktop/package.json'), body); };

  it('a missing, unparseable or build-less desktop/package.json is an error, never a pass', () => {
    const a = fresh();
    expect(errs(a)).toMatch(/desktop\/package\.json is missing/);
    const b = fresh(); desktop(b, '{ not json');
    expect(errs(b)).toMatch(/cannot be parsed/);
    const c = fresh(); desktop(c, JSON.stringify({ name: 'x' }));
    expect(errs(c)).toMatch(/no "build" section/);
  });

  it('a build config sitting where this scan does not read it is an error', () => {
    const root = fresh(); desktop(root, JSON.stringify({ name: 'x', build: { files: ['main.cjs'] } }));
    fs.writeFileSync(path.join(root, 'desktop/electron-builder.yml'), 'files:\n  - ../dist\n');
    expect(errs(root)).toMatch(/electron-builder\.yml/);
    fs.rmSync(path.join(root, 'desktop/electron-builder.yml'));
    fs.writeFileSync(path.join(root, 'electron-builder.config.cjs'), 'module.exports = {};\n');
    expect(errs(root)).toMatch(/electron-builder\.config\.cjs/);
  });

  it('the cache name and its env var count as markers, and node_modules inside a shipped tree is scanned', () => {
    const root = fresh(); desktop(root, JSON.stringify({ name: 'x', build: { files: ['main.cjs'] } }));
    fs.mkdirSync(path.join(root, 'dist/node_modules/dep'), { recursive: true });
    fs.writeFileSync(path.join(root, 'dist/node_modules/dep/index.js'), "const d = path.join(os.homedir(), 'tars-toolchain');\n");
    expect(errs(root)).toMatch(/dist\/node_modules\/dep\/index\.js references/);
    fs.rmSync(path.join(root, 'dist'), { recursive: true, force: true });
    fs.mkdirSync(path.join(root, 'dist'), { recursive: true });
    fs.writeFileSync(path.join(root, 'dist/env.js'), 'const dir = process.env.XTENSA_CACHE_DIR;\n');
    expect(errs(root)).toMatch(/XTENSA_CACHE_DIR/);
  });

  it('says plainly what it does not read: binary files, asar archives, and a path assembled at runtime', () => {
    expect(SHIPMENT_SCAN_GAPS).toMatch(/binary/);
    expect(SHIPMENT_SCAN_GAPS).toMatch(/asar/);
    expect(SHIPMENT_SCAN_GAPS).toMatch(/homedir|assembled at runtime/);
    // and it really does not read them: an asar carrying the cache path passes, which is why the gap is stated
    const root = fresh(); desktop(root, JSON.stringify({ name: 'x', build: { files: ['main.cjs'] } }));
    fs.mkdirSync(path.join(root, 'dist'), { recursive: true });
    fs.writeFileSync(path.join(root, 'dist/app.asar'), Buffer.concat([Buffer.from([0, 1, 2]), Buffer.from(cache)]));
    expect(errs(root)).toBe('');
  });
});
