// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { EventEmitter } from 'node:events';

const req = createRequire(import.meta.url);
const rom = req('../../desktop/esp32simRom.cjs');
const pin = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../engines/esp32sim/pin.json'), 'utf8'));

const sha = (b: Uint8Array) => crypto.createHash('sha256').update(b).digest('hex');

/** A minimal valid 32-bit little-endian executable ELF for Xtensa: one PT_LOAD with `payload` bytes and no sections. */
function fakeElf(payload: number, machine = 94, edit?: (b: Buffer) => void): Buffer {
  const b = Buffer.alloc(52 + 32 + payload, 0x5a);
  b.write('\x7fELF', 0, 'latin1'); b[4] = 1; b[5] = 1; b[6] = 1;
  b.writeUInt16LE(2, 16); b.writeUInt16LE(machine, 18); b.writeUInt32LE(1, 20);
  b.writeUInt32LE(0x40000400, 24); b.writeUInt32LE(52, 28); b.writeUInt32LE(0, 32);
  b.writeUInt16LE(52, 40); b.writeUInt16LE(32, 42); b.writeUInt16LE(1, 44); b.writeUInt16LE(40, 46); b.writeUInt16LE(0, 48);
  b.writeUInt32LE(1, 52); b.writeUInt32LE(84, 56); b.writeUInt32LE(0x40000000, 60); b.writeUInt32LE(0x40000000, 64);
  b.writeUInt32LE(payload, 68); b.writeUInt32LE(payload, 72); b.writeUInt32LE(5, 76); b.writeUInt32LE(4, 80);
  edit?.(b);
  return b;
}

interface Entry { name: string; data?: Buffer; type?: string; prefix?: string; size?: number }
function tarOf(entries: Entry[], opts: { terminator?: boolean } = {}): Buffer {
  const parts: Buffer[] = [];
  for (const e of entries) {
    const h = Buffer.alloc(512);
    h.write(e.name, 0, 'latin1');
    h.write('0000644\0', 100, 'latin1'); h.write('0000000\0', 108, 'latin1'); h.write('0000000\0', 116, 'latin1');
    const data = e.data ?? Buffer.alloc(0);
    h.write((e.size ?? data.length).toString(8).padStart(11, '0') + '\0', 124, 'latin1');
    h.write('00000000000\0', 136, 'latin1');
    h.fill(0x20, 148, 156);
    h.write(e.type ?? '0', 156, 'latin1');
    h.write('ustar\0' + '00', 257, 'latin1');
    if (e.prefix) h.write(e.prefix, 345, 'latin1');
    let sum = 0; for (let i = 0; i < 512; i++) sum += h[i];
    h.write(sum.toString(8).padStart(6, '0') + '\0 ', 148, 'latin1');
    parts.push(h, data, Buffer.alloc((512 - (data.length % 512)) % 512));
  }
  if (opts.terminator !== false) parts.push(Buffer.alloc(1024));
  return Buffer.concat(parts);
}

const S3 = fakeElf(2000); const CL = fakeElf(3000);
function policyFor(files: Record<string, Buffer>, archive: Buffer, over: Record<string, unknown> = {}) {
  return {
    license: 'Apache-2.0', release: '20260528', hosts: ['github.com', 'objects.githubusercontent.com'],
    tarball: { sha256: sha(archive), maxBytes: 1024 * 1024, expandedMaxBytes: 1024 * 1024 },
    files: Object.fromEntries(Object.entries(files).map(([n, b]) => [n, { chip: n.includes('s3') ? 'esp32s3' : 'esp32', machine: 94, size: b.length, sha256: sha(b) }])),
    ...over,
  };
}
const goodTar = () => tarOf([{ name: 'esp32s3_rev0_rom.elf', data: S3 }, { name: 'esp32c3_rev3_rom.elf', data: fakeElf(500, 243) }, { name: 'esp32_rev300_rom.elf', data: CL }]);
const gz = (t: Buffer) => zlib.gzipSync(t);
function fixture(tar = goodTar(), over: Record<string, unknown> = {}) {
  const archive = gz(tar);
  return { archive, policy: policyFor({ 'esp32s3_rev0_rom.elf': S3, 'esp32_rev300_rom.elf': CL }, archive, over) };
}
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'esp32rom-'));

describe('the recorded policy in pin.json', () => {
  it('is valid and pins the release, archive hash and a hash and size per Xtensa ROM', () => {
    expect(() => rom.validatePolicy(pin.romElfs)).not.toThrow();
    expect(pin.romElfs.release).toBe('20260528');
    expect(Object.keys(pin.romElfs.files).sort()).toEqual(['esp32_rev300_rom.elf', 'esp32s3_rev0_rom.elf']);
    expect(rom.archiveUrl(pin.romElfs)).toBe('https://github.com/espressif/esp-rom-elfs/releases/download/20260528/esp-rom-elfs-20260528.tar.gz');
  });
  it.each([
    ['no tarball hash', (p: any) => { delete p.tarball.sha256; }],
    ['non-Apache licence', (p: any) => { p.license = 'GPL-3.0'; }],
    ['a file hash missing', (p: any) => { delete p.files['esp32s3_rev0_rom.elf'].sha256; }],
    ['a path-like file name', (p: any) => { p.files['../x.elf'] = p.files['esp32s3_rev0_rom.elf']; }],
    ['a non-Xtensa machine', (p: any) => { p.files['esp32s3_rev0_rom.elf'].machine = 243; }],
    ['no hosts', (p: any) => { p.hosts = []; }],
    ['an absurd expanded cap', (p: any) => { p.tarball.expandedMaxBytes = 10 ** 10; }],
  ])('refuses a policy with %s', (_n, mutate) => {
    const p = JSON.parse(JSON.stringify(pin.romElfs)); mutate(p);
    expect(() => rom.validatePolicy(p)).toThrow(/ROM policy/);
  });
});

describe('extractRoms', () => {
  it('returns exactly the pinned ROMs from a good archive and ignores other entries', () => {
    const { archive, policy } = fixture();
    const files = rom.extractRoms(archive, policy);
    expect([...files.keys()].sort()).toEqual(['esp32_rev300_rom.elf', 'esp32s3_rev0_rom.elf']);
    expect(files.get('esp32s3_rev0_rom.elf').equals(S3)).toBe(true);
  });
  it('checks the archive hash BEFORE it unpacks or parses anything', () => {
    const { archive, policy } = fixture();
    const evil = Buffer.from(archive); evil[evil.length - 12] ^= 1; // corrupt the gzip body
    expect(() => rom.extractRoms(evil, policy)).toThrow(/archive SHA-256 does not match/); // not a gunzip error: the hash gate came first
  });
  it('refuses an archive above the compressed cap, even with a matching hash', () => {
    const { archive, policy } = fixture();
    policy.tarball.maxBytes = archive.length - 1;
    expect(() => rom.extractRoms(archive, policy)).toThrow(/outside 1\.\./);
  });
  it('refuses a decompression bomb: a tiny archive that expands past the cap, hash matching', () => {
    const bomb = tarOf([{ name: 'esp32s3_rev0_rom.elf', data: Buffer.alloc(8 * 1024 * 1024) }]);
    const archive = gz(bomb);
    expect(archive.length).toBeLessThan(50_000);
    const policy = policyFor({ 'esp32s3_rev0_rom.elf': S3 }, archive);
    policy.tarball.expandedMaxBytes = 1024 * 1024;
    expect(() => rom.extractRoms(archive, policy)).toThrow(/could not be unpacked within 1048576 bytes/);
  });
  it.each([
    ['a symlink entry', [{ name: 'esp32s3_rev0_rom.elf', data: S3 }, { name: 'esp32_rev300_rom.elf', data: CL }, { name: 'link.elf', type: '2' }], /entry type "2"/],
    ['a hard link entry', [{ name: 'esp32s3_rev0_rom.elf', data: S3 }, { name: 'h.elf', type: '1' }], /entry type "1"/],
    ['a directory entry', [{ name: 'sub', type: '5' }, { name: 'esp32s3_rev0_rom.elf', data: S3 }], /entry type "5"/],
    ['a pax extension header', [{ name: 'pax', type: 'x', data: Buffer.from('18 path=evil\n') }, { name: 'esp32s3_rev0_rom.elf', data: S3 }], /entry type "x"/],
    ['a path escape', [{ name: '../esp32s3_rev0_rom.elf', data: S3 }], /plain file name/],
    ['an absolute path', [{ name: '/etc/esp32s3_rev0_rom.elf', data: S3 }], /plain file name/],
    ['a sub-directory name', [{ name: 'x/esp32s3_rev0_rom.elf', data: S3 }], /plain file name/],
    ['a backslash name', [{ name: 'x\\esp32s3_rev0_rom.elf', data: S3 }], /plain file name/],
    ['a name prefix', [{ name: 'esp32s3_rev0_rom.elf', prefix: 'evil', data: S3 }], /prefix/],
    ['a duplicate ROM entry', [{ name: 'esp32s3_rev0_rom.elf', data: S3 }, { name: 'esp32s3_rev0_rom.elf', data: S3 }], /duplicate/],
    ['an entry that claims more bytes than the archive holds', [{ name: 'esp32s3_rev0_rom.elf', data: S3, size: 900000 }], /runs past the end|too large/],
  ])('refuses an archive with %s (hash and gzip fine)', (_n, entries, re) => {
    const { archive, policy } = fixture(tarOf(entries as Entry[]));
    expect(() => rom.extractRoms(archive, policy)).toThrow(re as RegExp);
  });
  it('refuses a missing terminator and data after it', () => {
    const a = fixture(tarOf([{ name: 'esp32s3_rev0_rom.elf', data: S3 }, { name: 'esp32_rev300_rom.elf', data: CL }], { terminator: false }));
    expect(() => rom.extractRoms(a.archive, a.policy)).toThrow(/terminator/);
    const b = fixture(Buffer.concat([goodTar(), Buffer.from('trailing junk')]));
    expect(() => rom.extractRoms(b.archive, b.policy)).toThrow(/after the tar terminator/);
  });
  it('refuses a corrupt tar header checksum', () => {
    const t = goodTar(); t[0] ^= 0x01;
    const { archive, policy } = fixture(t);
    expect(() => rom.extractRoms(archive, policy)).toThrow(/checksum/);
  });
  it('refuses a missing ROM, a wrong size and a wrong hash for one file', () => {
    let f = fixture(tarOf([{ name: 'esp32s3_rev0_rom.elf', data: S3 }]));
    expect(() => rom.extractRoms(f.archive, f.policy)).toThrow(/esp32_rev300_rom.elf is missing/);
    f = fixture(); f.policy.files['esp32s3_rev0_rom.elf'].size += 1;
    expect(() => rom.extractRoms(f.archive, f.policy)).toThrow(/size .* differs/);
    f = fixture(); f.policy.files['esp32s3_rev0_rom.elf'].sha256 = '0'.repeat(64);
    expect(() => rom.extractRoms(f.archive, f.policy)).toThrow(/SHA-256 does not match the pinned value/);
  });
  it('refuses a pinned-hash file that is not a valid ELF for the machine', () => {
    const bad = Buffer.from(S3); bad.writeUInt16LE(243, 18);
    const tar = tarOf([{ name: 'esp32s3_rev0_rom.elf', data: bad }, { name: 'esp32_rev300_rom.elf', data: CL }]);
    const archive = gz(tar);
    const policy = policyFor({ 'esp32s3_rev0_rom.elf': bad, 'esp32_rev300_rom.elf': CL }, archive);
    expect(() => rom.extractRoms(archive, policy)).toThrow(/wrong machine/);
  });
});

describe('validateElf (bounded)', () => {
  it('accepts the fixture ELF and refuses structural problems', () => {
    expect(rom.validateElf(S3, 94)).toMatchObject({ segments: 1 });
    expect(() => rom.validateElf(fakeElf(10, 243), 94)).toThrow(/wrong machine/);
    expect(() => rom.validateElf(fakeElf(10, 94, (b) => { b[4] = 2; }), 94)).toThrow(/32-bit/);
    expect(() => rom.validateElf(fakeElf(10, 94, (b) => { b.writeUInt16LE(1, 16); }), 94)).toThrow(/executable/);
    expect(() => rom.validateElf(fakeElf(10, 94, (b) => { b.write('XXXX', 0, 'latin1'); }), 94)).toThrow(/not an ELF/);
    expect(() => rom.validateElf(fakeElf(10, 94, (b) => { b.writeUInt16LE(500, 44); }), 94)).toThrow(/too many program headers/);
    expect(() => rom.validateElf(fakeElf(10, 94, (b) => { b.writeUInt32LE(10 ** 9, 28); }), 94)).toThrow(/program headers outside/);
    expect(() => rom.validateElf(fakeElf(10, 94, (b) => { b.writeUInt32LE(8 * 1024 * 1024, 72); b.writeUInt32LE(8 * 1024 * 1024, 76 - 4); }), 94)).toThrow(/segment/);
    expect(() => rom.validateElf(fakeElf(10, 94, (b) => { b.writeUInt32LE(100000, 68); }), 94)).toThrow(/segment outside the file|file size above/);
    expect(() => rom.validateElf(fakeElf(10, 94, (b) => { b.writeUInt32LE(1000, 32); b.writeUInt16LE(5, 48); }), 94)).toThrow(/section headers outside/);
    expect(() => rom.validateElf(Buffer.alloc(10), 94)).toThrow(/too short/);
  });
});

describe('installRoms and loadRom', () => {
  const setup = () => { const { archive, policy } = fixture(); return { files: rom.extractRoms(archive, policy), policy, dir: path.join(tmp(), 'roms') }; };
  it('installs atomically, then loads each ROM verified against the policy', () => {
    const { files, policy, dir } = setup();
    rom.installRoms(dir, files, policy);
    expect(fs.readdirSync(dir).sort()).toEqual(['esp32_rev300_rom.elf', 'esp32s3_rev0_rom.elf', 'roms.json']);
    expect(rom.loadRom(dir, 'esp32s3_rev0_rom.elf', policy).equals(S3)).toBe(true);
    expect(fs.readdirSync(path.dirname(dir))).toEqual(['roms']); // no temp or old folders left behind
  });
  it('replaces a previous install in one step, and a failure mid-write leaves the old install intact and no temp folder', () => {
    const { files, policy, dir } = setup();
    rom.installRoms(dir, files, policy);
    const realWrite = fs.writeSync; let n = 0;
    const io = Object.assign(Object.create(fs), { writeSync: (...a: unknown[]) => { if (++n === 2) throw new Error('disk full'); return (realWrite as any)(...a); } });
    expect(() => rom.installRoms(dir, files, policy, io)).toThrow(/disk full/);
    expect(rom.loadRom(dir, 'esp32_rev300_rom.elf', policy).equals(CL)).toBe(true);
    expect(fs.readdirSync(path.dirname(dir))).toEqual(['roms']);
  });
  it('refuses to install bytes that are not the pinned ROMs, or a missing file', () => {
    const { files, policy, dir } = setup();
    const tampered = new Map(files); tampered.set('esp32s3_rev0_rom.elf', fakeElf(2001));
    expect(() => rom.installRoms(dir, tampered, policy)).toThrow(/not a pinned ROM/);
    const partial = new Map(files); partial.delete('esp32_rev300_rom.elf');
    expect(() => rom.installRoms(dir, partial, policy)).toThrow(/missing/);
    expect(fs.existsSync(dir)).toBe(false);
  });
  it('refuses to install through a symlinked ROM folder', () => {
    const { files, policy, dir } = setup();
    const target = tmp(); fs.mkdirSync(path.dirname(dir), { recursive: true }); fs.symlinkSync(target, dir);
    expect(() => rom.installRoms(dir, files, policy)).toThrow(/not a plain directory/);
    expect(fs.readdirSync(target)).toEqual([]);
  });
  it('loadRom refuses a tampered, resized, symlinked or missing cache file, and an unlisted name', () => {
    const { files, policy, dir } = setup();
    rom.installRoms(dir, files, policy);
    fs.appendFileSync(path.join(dir, 'esp32s3_rev0_rom.elf'), 'x');
    expect(() => rom.loadRom(dir, 'esp32s3_rev0_rom.elf', policy)).toThrow(/size differs/);
    const same = Buffer.from(CL); same[100] ^= 1; fs.writeFileSync(path.join(dir, 'esp32_rev300_rom.elf'), same);
    expect(() => rom.loadRom(dir, 'esp32_rev300_rom.elf', policy)).toThrow(/SHA-256 does not match/);
    // the link points at a file with exactly the pinned bytes, so only the symlink refusal can stop it
    const outside = path.join(tmp(), 'good.elf'); fs.writeFileSync(outside, CL);
    fs.rmSync(path.join(dir, 'esp32_rev300_rom.elf')); fs.symlinkSync(outside, path.join(dir, 'esp32_rev300_rom.elf'));
    expect(() => rom.loadRom(dir, 'esp32_rev300_rom.elf', policy)).toThrow(/not a regular file/);
    fs.rmSync(path.join(dir, 'esp32s3_rev0_rom.elf'));
    expect(() => rom.loadRom(dir, 'esp32s3_rev0_rom.elf', policy)).toThrow();
    expect(() => rom.loadRom(dir, '../x.elf', policy)).toThrow(/allow-listed/);
  });
  it('a hash stored next to the cache is never trusted: editing roms.json cannot make a tampered file pass', () => {
    const { files, policy, dir } = setup();
    rom.installRoms(dir, files, policy);
    const evil = fakeElf(2000, 94, (b) => { b[200] = 1; });
    fs.writeFileSync(path.join(dir, 'esp32s3_rev0_rom.elf'), evil);
    fs.writeFileSync(path.join(dir, 'roms.json'), JSON.stringify({ files: { 'esp32s3_rev0_rom.elf': sha(evil) } }));
    expect(() => rom.loadRom(dir, 'esp32s3_rev0_rom.elf', policy)).toThrow(/SHA-256 does not match the pinned value/);
  });
  it('loadRom refuses a folder that is a symlink', () => {
    const { files, policy, dir } = setup();
    rom.installRoms(dir, files, policy);
    const link = path.join(path.dirname(dir), 'link'); fs.symlinkSync(dir, link);
    expect(() => rom.loadRom(link, 'esp32s3_rev0_rom.elf', policy)).toThrow(/plain directory/);
  });
});

describe('verifyUserRom (a ROM the user picked)', () => {
  const { archive, policy } = fixture(); void archive;
  it('accepts only bytes identical to the pinned ROM for that chip', () => {
    expect(rom.verifyUserRom(new Uint8Array(S3), 'esp32s3', policy).equals(S3)).toBe(true);
  });
  it('refuses another valid ELF with the right size (different bytes), the wrong chip, an unknown chip and non-bytes', () => {
    const other = Buffer.from(S3); other[300] ^= 0xff;
    expect(() => rom.verifyUserRom(new Uint8Array(other), 'esp32s3', policy)).toThrow(/not the pinned ROM/);
    expect(() => rom.verifyUserRom(new Uint8Array(CL), 'esp32s3', policy)).toThrow(/size differs/);
    expect(() => rom.verifyUserRom(new Uint8Array(S3), 'esp32c3', policy)).toThrow(/no pinned ROM/);
    expect(() => rom.verifyUserRom('abc' as unknown as Uint8Array, 'esp32s3', policy)).toThrow(/bytes/);
  });
});

describe('downloadArchive and the https transport', () => {
  const { archive, policy } = fixture();
  it('asks for the exact pinned URL and passes the cap and hosts', async () => {
    let seen: { url: string; opts: any } | null = null;
    const buf = await rom.downloadArchive(policy, async (url: string, opts: any) => { seen = { url, opts }; return archive; });
    expect(buf.equals(archive)).toBe(true);
    expect(seen!.url).toBe('https://github.com/espressif/esp-rom-elfs/releases/download/20260528/esp-rom-elfs-20260528.tar.gz');
    expect(seen!.opts).toEqual({ maxBytes: policy.tarball.maxBytes, hosts: policy.hosts });
  });
  it('refuses a transport that returns more than the cap, or not bytes', async () => {
    await expect(rom.downloadArchive(policy, async () => Buffer.alloc(policy.tarball.maxBytes + 1))).rejects.toThrow(/larger than allowed/);
    await expect(rom.downloadArchive(policy, async () => 'text')).rejects.toThrow(/no bytes/);
  });

  // A fake https module: each call answers from a queue of { status, headers, body }.
  const fakeHttps = (answers: Array<{ status: number; headers?: Record<string, string>; chunks?: Buffer[] }>) => {
    const urls: string[] = [];
    return {
      urls,
      get: (u: URL, _o: unknown, cb: (r: any) => void) => {
        urls.push(u.href);
        const a = answers.shift()!;
        const res: any = new EventEmitter(); res.statusCode = a.status; res.headers = a.headers ?? {}; res.resume = () => {}; res.destroy = () => { res.destroyed = true; };
        const r: any = new EventEmitter(); r.destroy = (e: Error) => r.emit('error', e);
        queueMicrotask(() => { cb(res); for (const c of a.chunks ?? []) { if (res.destroyed) break; res.emit('data', c); } if (!res.destroyed) res.emit('end'); });
        return r;
      },
    };
  };
  const opts = { maxBytes: 100, hosts: ['github.com', 'objects.githubusercontent.com'] };
  it('follows a redirect to an allow-listed https host and returns the body', async () => {
    const h = fakeHttps([{ status: 302, headers: { location: 'https://objects.githubusercontent.com/x' } }, { status: 200, chunks: [Buffer.from('ab'), Buffer.from('cd')] }]);
    expect((await rom.httpsGet('https://github.com/a', opts, h)).toString()).toBe('abcd');
    expect(h.urls).toEqual(['https://github.com/a', 'https://objects.githubusercontent.com/x']);
  });
  it.each([
    ['a redirect to a host outside the allow-list', [{ status: 302, headers: { location: 'https://evil.example/x' } }], /host is not allowed/],
    ['a redirect to http', [{ status: 302, headers: { location: 'http://github.com/x' } }], /host is not allowed/],
    ['a redirect to a custom port', [{ status: 302, headers: { location: 'https://github.com:8443/x' } }], /host is not allowed/],
    ['a redirect carrying credentials', [{ status: 302, headers: { location: 'https://u:p@github.com/x' } }], /host is not allowed/],
    ['an endless redirect chain', Array.from({ length: 10 }, () => ({ status: 302, headers: { location: 'https://github.com/a' } })), /too many redirects/],
    ['a non-200 answer', [{ status: 404 }], /HTTP 404/],
    ['a Content-Length above the cap', [{ status: 200, headers: { 'content-length': '101' }, chunks: [] }], /larger than allowed/],
    ['a body that streams past the cap with no Content-Length', [{ status: 200, chunks: [Buffer.alloc(60), Buffer.alloc(60)] }], /larger than allowed/],
  ])('refuses %s', async (_n, answers, re) => {
    await expect(rom.httpsGet('https://github.com/a', opts, fakeHttps(answers as any))).rejects.toThrow(re as RegExp);
  });
  it('refuses a first URL that is not an allow-listed https host', async () => {
    await expect(rom.httpsGet('http://github.com/a', opts, fakeHttps([]))).rejects.toThrow(/host is not allowed/);
    await expect(rom.httpsGet('https://evil.example/a', opts, fakeHttps([]))).rejects.toThrow(/host is not allowed/);
  });
});

// The real pinned ROMs: checked against the recorded hashes when a checkout with them is available. Reported as SKIPPED with the
// reason when it is not: never silently green.
const fwDir = path.join(process.env.ESP32SIM_DIR || path.join(os.homedir(), 'spike', 'esp32sim'), 'web', 'wasm', 'fw');
const haveRoms = Object.keys(pin.romElfs.files).every((n) => fs.existsSync(path.join(fwDir, n)));
if (!haveRoms) console.warn(`[esp32sim real ROM test SKIPPED] pinned ROM ELFs not found in ${fwDir}`);
(haveRoms ? describe : describe.skip)('the real pinned ROMs', () => {
  it('match the recorded size and SHA-256, pass the ELF check, and verify as user ROMs for their own chip only', () => {
    for (const [name, f] of Object.entries<any>(pin.romElfs.files)) {
      const b = fs.readFileSync(path.join(fwDir, name));
      expect(b.length).toBe(f.size);
      expect(sha(b)).toBe(f.sha256);
      expect(rom.validateElf(b, f.machine).segments).toBeGreaterThan(0);
      expect(rom.verifyUserRom(new Uint8Array(b), f.chip, pin.romElfs).length).toBe(f.size);
      const otherChip = f.chip === 'esp32s3' ? 'esp32' : 'esp32s3';
      expect(() => rom.verifyUserRom(new Uint8Array(b), otherChip, pin.romElfs)).toThrow();
    }
  });
});
