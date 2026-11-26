import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
// @ts-expect-error plain mjs helper
import { validatePin, checkPatches, installStatus, sha256File } from '../../scripts/esp32sim-lib.mjs';

const engineDir = path.resolve(__dirname, '../../engines/esp32sim');
const pin = JSON.parse(fs.readFileSync(path.join(engineDir, 'pin.json'), 'utf8'));

describe('esp32sim engine pin', () => {
  it('is valid and its patch matches the recorded hash', () => {
    expect(validatePin(pin)).toBe(pin);
    expect(checkPatches(pin, engineDir)).toEqual([]);
  });
  it('rejects unsafe or loose pins', () => {
    const clone = (o: object) => ({ ...pin, ...o });
    expect(() => validatePin(clone({ commit: 'main' }))).toThrow(/40-char/);
    expect(() => validatePin(clone({ repo: 'http://evil.example/x.git' }))).toThrow(/https github/);
    expect(() => validatePin(clone({ license: 'AGPL-3.0' }))).toThrow(/license/);
    expect(() => validatePin(clone({ patches: [{ file: '../x.patch', sha256: 'a'.repeat(64) }] }))).toThrow(/unsafe/);
    expect(() => validatePin(clone({ outputs: ['/abs/esp32sim.wasm'] }))).toThrow(/unsafe/);
  });
  it('detects a tampered patch', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'e32-'));
    fs.mkdirSync(path.join(tmp, 'patches'));
    fs.writeFileSync(path.join(tmp, pin.patches[0].file), 'changed');
    expect(checkPatches(pin, tmp)[0]).toMatch(/does not match/);
  });
});

describe('installStatus', () => {
  const mk = () => fs.mkdtempSync(path.join(os.tmpdir(), 'e32i-'));
  const install = (dest: string, over: object = {}) => {
    for (const o of pin.outputs) fs.writeFileSync(path.join(dest, path.basename(o)), 'bytes-' + o);
    const files: Record<string, string> = {};
    for (const o of pin.outputs) files[path.basename(o)] = sha256File(path.join(dest, path.basename(o)));
    fs.writeFileSync(path.join(dest, 'install.json'), JSON.stringify({ commit: pin.commit, patchSha256: pin.patches.map((p: { sha256: string }) => p.sha256), files, ...over }));
  };
  it('says not installed when empty, never silently ok', () => {
    expect(installStatus(pin, mk())).toMatchObject({ installed: false, reason: 'not installed' });
  });
  it('accepts a matching install', () => {
    const d = mk(); install(d);
    expect(installStatus(pin, d).installed).toBe(true);
  });
  it('rejects wrong commit, wrong patch, changed file, garbage manifest', () => {
    let d = mk(); install(d, { commit: 'f'.repeat(40) });
    expect(installStatus(pin, d).reason).toMatch(/commit differs/);
    d = mk(); install(d, { patchSha256: ['0'.repeat(64)] });
    expect(installStatus(pin, d).reason).toMatch(/patches differ/);
    d = mk(); install(d); fs.writeFileSync(path.join(d, 'esp32sim.wasm'), 'tampered');
    expect(installStatus(pin, d).reason).toMatch(/changed since install/);
    d = mk(); fs.writeFileSync(path.join(d, 'install.json'), '{nope');
    expect(installStatus(pin, d).installed).toBe(false);
  });
});
