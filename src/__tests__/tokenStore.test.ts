// @vitest-environment node
import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const { createTokenStore, validateToken } = createRequire(import.meta.url)('../../desktop/tokenStore.cjs');

const T = ['github', 'pat_11CANARY0tokenVALUE_abcdefghijklmnop'].join('_'); // built at runtime so the secret scanner sees no literal
// A fake keychain: reversible, but the ciphertext does not contain the plaintext bytes.
const fakeSafe = (available = true) => ({
  isEncryptionAvailable: () => available,
  encryptString: (s: string) => Buffer.from('ENC1' + Buffer.from(s).reverse().toString('hex')),
  decryptString: (b: Buffer) => {
    const t = b.toString();
    if (!t.startsWith('ENC1')) throw new Error('bad blob');
    return Buffer.from(Buffer.from(t.slice(4), 'hex').reverse()).toString();
  },
});
let dir: string;
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tok-')); });
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));
const filesUnder = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? filesUnder(path.join(d, e.name)) : [path.join(d, e.name)]));

describe('tokenStore with OS encryption', () => {
  it('round-trips through safeStorage, and the file on disk is ciphertext only', () => {
    const s = createTokenStore({ safeStorage: fakeSafe(), userDataDir: dir });
    s.save(T);
    expect(s.get()).toBe(T);
    const files = filesUnder(dir);
    expect(files.length).toBe(1);
    const raw = fs.readFileSync(files[0]);
    expect(raw.includes(Buffer.from(T))).toBe(false);
    expect(raw.includes(Buffer.from(T).reverse())).toBe(false);
    if (process.platform !== 'win32') expect(fs.statSync(files[0]).mode & 0o077).toBe(0);
    // a new process (new store, same dir) still has it
    expect(createTokenStore({ safeStorage: fakeSafe(), userDataDir: dir }).get()).toBe(T);
  });
  it('status() says where it lives and never carries the token', () => {
    const s = createTokenStore({ safeStorage: fakeSafe(), userDataDir: dir });
    expect(s.status()).toEqual({ connected: false, storage: 'os-keychain' });
    s.save(T);
    expect(s.status()).toEqual({ connected: true, storage: 'os-keychain' });
    expect(JSON.stringify(s.status())).not.toContain(T);
  });
  it('clear() deletes the blob and the in-memory copy', () => {
    const s = createTokenStore({ safeStorage: fakeSafe(), userDataDir: dir });
    s.save(T); s.clear();
    expect(s.get()).toBeNull();
    expect(filesUnder(dir)).toEqual([]);
    expect(createTokenStore({ safeStorage: fakeSafe(), userDataDir: dir }).get()).toBeNull();
  });
  it('a corrupt or foreign blob counts as not connected and throws nothing', () => {
    fs.writeFileSync(path.join(dir, 'github-token.bin'), 'garbage');
    const s = createTokenStore({ safeStorage: fakeSafe(), userDataDir: dir });
    expect(s.get()).toBeNull();
    expect(s.status().connected).toBe(false);
  });
  it('if encryption throws while saving, nothing is written and the error does not contain the token', () => {
    const bad = { ...fakeSafe(), encryptString: () => { throw new Error(`keychain failed for ${T}`); } };
    const s = createTokenStore({ safeStorage: bad, userDataDir: dir });
    let msg = ''; try { s.save(T); } catch (e: any) { msg = String(e.message); }
    expect(msg).not.toContain(T);
    expect(msg).not.toBe('');
    expect(filesUnder(dir)).toEqual([]);
    expect(s.get()).toBeNull();
  });
});

describe('tokenStore without OS encryption (session only)', () => {
  it('keeps the token in memory, writes nothing to disk, and says so', () => {
    const s = createTokenStore({ safeStorage: fakeSafe(false), userDataDir: dir });
    s.save(T);
    expect(s.get()).toBe(T);
    expect(filesUnder(dir)).toEqual([]);
    expect(s.status()).toEqual({ connected: true, storage: 'session-only', warning: expect.stringMatching(/not saved|this session/i), warningCode: 'session-only' });
    expect(createTokenStore({ safeStorage: fakeSafe(false), userDataDir: dir }).get()).toBeNull();
  });
  it('never reads a stale blob when encryption is unavailable', () => {
    createTokenStore({ safeStorage: fakeSafe(true), userDataDir: dir }).save(T);
    expect(createTokenStore({ safeStorage: fakeSafe(false), userDataDir: dir }).get()).toBeNull();
  });
  it('a missing safeStorage object behaves like unavailable', () => {
    const s = createTokenStore({ safeStorage: undefined, userDataDir: dir });
    s.save(T);
    expect(s.status().storage).toBe('session-only');
    expect(filesUnder(dir)).toEqual([]);
  });
});

describe('validateToken', () => {
  it.each([[''], ['   '], ['has space'], ['tab\there'], ['new\nline'], ['x'.repeat(300)], ['abc'], ['nul\0byte'], [123 as any], [null as any], ['ünïcode-token-value-123']])('rejects %j', (t) => {
    expect(() => validateToken(t)).toThrow();
  });
  it('rejection messages never echo the value', () => {
    try { validateToken('has space ' + T); } catch (e: any) { expect(e.message).not.toContain(T); }
  });
  it('accepts fine-grained and classic shapes', () => {
    expect(validateToken(T)).toBe(T);
    expect(validateToken('ghp_' + 'a'.repeat(36))).toBeTruthy();
  });
});
