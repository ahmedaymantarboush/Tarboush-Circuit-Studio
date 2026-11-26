import { describe, expect, it } from 'vitest';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
// @ts-expect-error plain mjs helper
import { validatePin, checkPatches, installStatus, sha256File, installBuiltOutputs } from '../../scripts/esp32sim-lib.mjs';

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
  const HEAD = [0, 97, 115, 109, 1, 0, 0, 0];
  const wasmWith = (max: number | null) => Buffer.from(max === null ? [...HEAD, 5, 3, 1, 0, 1] : [...HEAD, 5, max < 128 ? 4 : 5, 1, 1, 1, ...(max < 128 ? [max] : [(max & 127) | 128, max >> 7])]);
  const install = (dest: string, over: object = {}, max: number | null = 16) => {
    for (const o of pin.outputs) fs.writeFileSync(path.join(dest, path.basename(o)), o.endsWith('.wasm') ? wasmWith(max) : 'bytes-' + o);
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
  it('reports an install whose engine declares no memory maximum, or one above the pinned bound, as not installed', () => {
    let d = mk(); install(d, {}, null);
    expect(installStatus(pin, d)).toMatchObject({ installed: false });
    expect(installStatus(pin, d).reason).toMatch(/no memory maximum/);
    d = mk(); install(d, {}, pin.memoryMaxPages + 1);
    expect(installStatus(pin, d).reason).toMatch(/no memory maximum within the pinned bound/);
    d = mk(); install(d, {}, pin.memoryMaxPages);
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

describe('installBuiltOutputs (the install step of the fetch script)', () => {
  const HEAD = [0, 97, 115, 109, 1, 0, 0, 0];
  const BODY = [1, 4, 1, 0x60, 0, 0]; // a type section: unrelated bytes that must survive the rewrite
  const built = (memory: number[]) => Buffer.from([...HEAD, ...BODY, ...memory, 10, 1, 0]);
  const mkSrc = (wasm: Buffer) => {
    const src = fs.mkdtempSync(path.join(os.tmpdir(), 'e32src-'));
    for (const o of pin.outputs) { fs.mkdirSync(path.dirname(path.join(src, o)), { recursive: true }); fs.writeFileSync(path.join(src, o), o.endsWith('.wasm') ? wasm : 'js'); }
    return src;
  };
  const NO_MAX = [5, 3, 1, 0, 19];
  it('writes a wasm that declares the pinned maximum, records its own hash and the upstream hash, and reports installed', () => {
    const wasm = built(NO_MAX); const src = mkSrc(wasm); const dest = fs.mkdtempSync(path.join(os.tmpdir(), 'e32d-'));
    installBuiltOutputs(pin, src, dest);
    const out = fs.readFileSync(path.join(dest, 'esp32sim.wasm'));
    expect(out.equals(wasm)).toBe(false);
    expect(out.subarray(0, 14).equals(wasm.subarray(0, 14))).toBe(true);
    expect(out.subarray(out.length - 3).equals(wasm.subarray(wasm.length - 3))).toBe(true);
    const m = JSON.parse(fs.readFileSync(path.join(dest, 'install.json'), 'utf8'));
    expect(m.files['esp32sim.wasm']).toBe(sha256File(path.join(dest, 'esp32sim.wasm')));
    expect(m.builtSha256['esp32sim.wasm']).toBe(crypto.createHash('sha256').update(wasm).digest('hex'));
    expect(m.memoryMaxPages).toBe(pin.memoryMaxPages);
    expect(installStatus(pin, dest).installed).toBe(true);
  });
  it('is deterministic: the same build output gives identical installed bytes and hash every time', () => {
    const src = mkSrc(built(NO_MAX));
    const hashes = [0, 1, 2].map(() => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'e32d-')); installBuiltOutputs(pin, src, d); return sha256File(path.join(d, 'esp32sim.wasm')); });
    expect(new Set(hashes).size).toBe(1);
  });
  it('refuses a build whose wasm cannot be given a maximum, and leaves nothing that reports as installed (even over an older install)', () => {
    const dest = fs.mkdtempSync(path.join(os.tmpdir(), 'e32d-'));
    installBuiltOutputs(pin, mkSrc(built(NO_MAX)), dest);
    expect(installStatus(pin, dest).installed).toBe(true);
    const above = built([5, 5, 1, 1, 19, 0x80, 0x40]); // declares 8192 pages already, above the pinned bound
    expect(() => installBuiltOutputs(pin, mkSrc(above), dest)).toThrow(/already declares a maximum/);
    expect(installStatus(pin, dest).installed).toBe(false);
    const two = built([5, 5, 2, 0, 1, 0, 1]); // two memories
    expect(() => installBuiltOutputs(pin, mkSrc(two), dest)).toThrow(/exactly one memory/);
    const invalid = Buffer.from([...HEAD, 1, 3, 1, 0xff, 0xff, ...NO_MAX]); // memory rewrite works, but the module is not valid wasm
    expect(WebAssembly.validate(invalid)).toBe(false);
    expect(() => installBuiltOutputs(pin, mkSrc(invalid), dest)).toThrow(/not a valid WebAssembly module/);
    expect(fs.existsSync(path.join(dest, 'install.json'))).toBe(false);
    const missing = mkSrc(built(NO_MAX)); fs.rmSync(path.join(missing, pin.outputs[1]));
    expect(() => installBuiltOutputs(pin, missing, dest)).toThrow(/did not produce/);
    expect(fs.existsSync(path.join(dest, 'install.json'))).toBe(false);
  });
});
