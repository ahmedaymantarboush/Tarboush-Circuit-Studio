// @vitest-environment node
// The desktop serves the pinned ESP32-S3 mask ROM to the app page: one fixed channel, no arguments, hash and ELF checked against the
// pin.json policy (never against anything next to the file) before the bytes leave main.
import { describe, expect, it, afterEach } from 'vitest';
import { createRequire } from 'node:module';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const req = createRequire(import.meta.url);
const { registerEsp32simIpc, CHANNELS } = req('../../desktop/esp32simIpc.cjs');
const GOOD = { senderFrame: { url: 'http://127.0.0.1:1/' } };
const sha = (b: Buffer) => crypto.createHash('sha256').update(b).digest('hex');
const dirs: string[] = [];
afterEach(() => { while (dirs.length) fs.rmSync(dirs.pop()!, { recursive: true, force: true }); });

function fakeElf(payload: number): Buffer {
  const b = Buffer.alloc(52 + 32 + payload, 0x5a);
  b.write('\x7fELF', 0, 'latin1'); b[4] = 1; b[5] = 1; b[6] = 1;
  b.writeUInt16LE(2, 16); b.writeUInt16LE(94, 18); b.writeUInt32LE(1, 20);
  b.writeUInt32LE(0x40000400, 24); b.writeUInt32LE(52, 28); b.writeUInt32LE(0, 32);
  b.writeUInt16LE(52, 40); b.writeUInt16LE(32, 42); b.writeUInt16LE(1, 44); b.writeUInt16LE(40, 46); b.writeUInt16LE(0, 48);
  b.writeUInt32LE(1, 52); b.writeUInt32LE(84, 56); b.writeUInt32LE(0x40000000, 60); b.writeUInt32LE(0x40000000, 64);
  b.writeUInt32LE(payload, 68); b.writeUInt32LE(payload, 72); b.writeUInt32LE(5, 76); b.writeUInt32LE(4, 80);
  return b;
}
function setup(over: { rom?: Buffer; skip?: boolean; romClassic?: Buffer; skipClassic?: boolean } = {}) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'tcs-romipc-'))); dirs.push(root);
  const engineDir = path.join(root, 'engine'); const romDir = path.join(root, 'roms'); fs.mkdirSync(engineDir); fs.mkdirSync(romDir);
  const good = fakeElf(64);
  const goodClassic = fakeElf(96);
  const policy = { license: 'Apache-2.0', release: '20260528', hosts: ['github.com'], tarball: { sha256: 'a'.repeat(64), maxBytes: 1000, expandedMaxBytes: 2000 }, files: {
    'esp32s3_rev0_rom.elf': { chip: 'esp32s3', machine: 94, size: good.length, sha256: sha(good) },
    'esp32_rev300_rom.elf': { chip: 'esp32', machine: 94, size: goodClassic.length, sha256: sha(goodClassic) },
  } };
  if (!over.skip) fs.writeFileSync(path.join(romDir, 'esp32s3_rev0_rom.elf'), over.rom ?? good);
  if (!over.skipClassic) fs.writeFileSync(path.join(romDir, 'esp32_rev300_rom.elf'), over.romClassic ?? goodClassic);
  const handlers = new Map<string, any>();
  registerEsp32simIpc({ ipcMain: { handle: (c: string, f: any) => handlers.set(c, f) }, isAppFrame: (e: any) => e?.senderFrame?.url?.startsWith('http://127.0.0.1:'), engineDir, romDir, romPolicy: policy });
  return { good, goodClassic, handlers, call: (c: string, a?: unknown, e: unknown = GOOD) => handlers.get(c)(e, a) };
}

describe('esp32sim:rom-esp32s3', () => {
  it('the policy main passes (romElfs of the repo pin.json) is valid and lists the S3 ROM by its pinned hash', () => {
    const { validatePolicy } = req('../../desktop/esp32simRom.cjs');
    const pin = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../engines/esp32sim/pin.json'), 'utf8'));
    expect(() => validatePolicy(pin.romElfs)).not.toThrow();
    expect(pin.romElfs.files['esp32s3_rev0_rom.elf'].chip).toBe('esp32s3');
    expect(fs.readFileSync(path.resolve(__dirname, '../../desktop/main.cjs'), 'utf8')).toMatch(/engines['"], ['"]esp32sim['"], ['"]pin\.json/);
  });
  it('is one of four fixed channels and nothing path-taking or generic', () => {
    expect([...CHANNELS].sort()).toEqual(['esp32sim:engine', 'esp32sim:rom-esp32', 'esp32sim:rom-esp32s3', 'esp32sim:status']);
    expect([...setup().handlers.keys()].sort()).toEqual([...CHANNELS].sort());
  });
  it('returns the pinned ROM bytes to the app frame', async () => {
    const s = setup(); const r = await s.call('esp32sim:rom-esp32s3');
    expect(r.error?.message ?? 'ok').toBe('ok'); expect(Buffer.from(r.data.rom).equals(s.good)).toBe(true);
  });
  it('refuses other origins, arguments, a changed ROM, a missing ROM and a missing policy, without leaking bytes', async () => {
    const s = setup();
    for (const e of [{ senderFrame: { url: 'https://evil.example/' } }, {}, null]) expect((await s.call('esp32sim:rom-esp32s3', undefined, e)).ok).toBe(false);
    expect((await s.call('esp32sim:rom-esp32s3', { name: '../x' })).ok).toBe(false);
    const bad = fakeElf(64); bad[100] ^= 1;
    const changed = await setup({ rom: bad }).call('esp32sim:rom-esp32s3'); expect(changed.ok).toBe(false); expect(changed.data).toBeUndefined();
    expect((await setup({ skip: true }).call('esp32sim:rom-esp32s3')).ok).toBe(false);
    const handlers = new Map<string, any>();
    registerEsp32simIpc({ ipcMain: { handle: (c: string, f: any) => handlers.set(c, f) }, isAppFrame: () => true, engineDir: os.tmpdir() });
    const nc = await handlers.get('esp32sim:rom-esp32s3')(GOOD); expect(nc.ok).toBe(false); expect(nc.error.message).toMatch(/not configured/);
  });
  it('ROM failures carry fixed path-free messages: no absolute path, temp dir or errno text reaches the page', async () => {
    const FIXED = /^The ESP32-S3 ROM (is not installed|failed its check)\.$/;
    const bad = fakeElf(64); bad[100] ^= 1;
    for (const s of [setup({ skip: true }), setup({ rom: bad })]) {
      const r = await s.call('esp32sim:rom-esp32s3');
      expect(r.ok).toBe(false); expect(r.error.message).toMatch(FIXED);
      expect(r.error.message).not.toContain(os.tmpdir()); expect(r.error.message).not.toMatch(/[\\/]|ENOENT|errno/i);
    }
    expect((await setup({ skip: true }).call('esp32sim:rom-esp32s3')).error.message).toBe('The ESP32-S3 ROM is not installed.');
    expect((await setup({ rom: bad }).call('esp32sim:rom-esp32s3')).error.message).toBe('The ESP32-S3 ROM failed its check.');
  });
});

describe('esp32sim:rom-esp32 (classic ESP32)', () => {
  it('the policy main passes (romElfs of the repo pin.json) lists the classic ROM by its pinned hash and chip', () => {
    const pin = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../engines/esp32sim/pin.json'), 'utf8'));
    expect(pin.romElfs.files['esp32_rev300_rom.elf'].chip).toBe('esp32');
  });
  it('returns the pinned classic ROM bytes to the app frame', async () => {
    const s = setup(); const r = await s.call('esp32sim:rom-esp32');
    expect(r.error?.message ?? 'ok').toBe('ok'); expect(Buffer.from(r.data.rom).equals(s.goodClassic)).toBe(true);
  });
  it('is its own channel: a tampered classic ROM fails the classic call while the S3 call still serves its pinned bytes', async () => {
    const bad = fakeElf(96); bad[100] ^= 1;
    const s = setup({ romClassic: bad });
    const rc = await s.call('esp32sim:rom-esp32');
    expect(rc.ok).toBe(false); expect(rc.data).toBeUndefined();
    const rs = await s.call('esp32sim:rom-esp32s3');
    expect(rs.ok).toBe(true); expect(Buffer.from(rs.data.rom).equals(s.good)).toBe(true);
  });
  it('refuses other origins, arguments, a changed ROM, a missing ROM and a missing policy, without leaking bytes', async () => {
    const s = setup();
    for (const e of [{ senderFrame: { url: 'https://evil.example/' } }, {}, null]) expect((await s.call('esp32sim:rom-esp32', undefined, e)).ok).toBe(false);
    expect((await s.call('esp32sim:rom-esp32', { name: '../x' })).ok).toBe(false);
    const bad = fakeElf(96); bad[100] ^= 1;
    const changed = await setup({ romClassic: bad }).call('esp32sim:rom-esp32'); expect(changed.ok).toBe(false); expect(changed.data).toBeUndefined();
    expect((await setup({ skipClassic: true }).call('esp32sim:rom-esp32')).ok).toBe(false);
    const handlers = new Map<string, any>();
    registerEsp32simIpc({ ipcMain: { handle: (c: string, f: any) => handlers.set(c, f) }, isAppFrame: () => true, engineDir: os.tmpdir() });
    const nc = await handlers.get('esp32sim:rom-esp32')(GOOD); expect(nc.ok).toBe(false); expect(nc.error.message).toMatch(/not configured/);
  });
  it('ROM failures carry fixed path-free messages: no absolute path, temp dir or errno text reaches the page', async () => {
    const FIXED = /^The classic ESP32 ROM (is not installed|failed its check)\.$/;
    const bad = fakeElf(96); bad[100] ^= 1;
    for (const s of [setup({ skipClassic: true }), setup({ romClassic: bad })]) {
      const r = await s.call('esp32sim:rom-esp32');
      expect(r.ok).toBe(false); expect(r.error.message).toMatch(FIXED);
      expect(r.error.message).not.toContain(os.tmpdir()); expect(r.error.message).not.toMatch(/[\\/]|ENOENT|errno/i);
    }
    expect((await setup({ skipClassic: true }).call('esp32sim:rom-esp32')).error.message).toBe('The classic ESP32 ROM is not installed.');
    expect((await setup({ romClassic: bad }).call('esp32sim:rom-esp32')).error.message).toBe('The classic ESP32 ROM failed its check.');
  });
});

describe('preload esp32sim bridge: each member invokes its own fixed channel', () => {
  const src = fs.readFileSync(path.resolve(__dirname, '../../desktop/preload.cjs'), 'utf8');
  const start = src.indexOf('esp32sim: {');
  const block = src.slice(start, src.indexOf('\n  },', start));
  const invoke = (member: string) => block.match(new RegExp(member + ": \\(\\) => ipcRenderer\\.invoke\\('([^']+)'\\)"))?.[1];
  it('maps status, engine, romS3 and romClassic to their exact channels (a wrong channel here bypasses every main-process check)', () => {
    expect(invoke('status')).toBe('esp32sim:status');
    expect(invoke('engine')).toBe('esp32sim:engine');
    expect(invoke('romS3')).toBe('esp32sim:rom-esp32s3');
    expect(invoke('romClassic')).toBe('esp32sim:rom-esp32');
  });
  it('exposes exactly these four no-argument members and nothing else', () => {
    const members = [...block.matchAll(/(\w+): \(\) => ipcRenderer\.invoke\('/g)].map((m) => m[1]);
    expect(members).toEqual(['status', 'engine', 'romS3', 'romClassic']);
  });
});
