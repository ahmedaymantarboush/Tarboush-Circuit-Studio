// @vitest-environment node
// The in-app ROM downloader (server/esp32simRomFetch.mjs): resumable, verified, atomic, and it never re-pulls a ROM that is
// already installed. Every test drives the real archive verification (extractRoms/installRoms/loadRom) with a fake transport,
// so what is proved here is the fetcher's own behavior, not the network.
import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { createRomFetcher } from '../../server/esp32simRomFetch.mjs';

const req = createRequire(import.meta.url);
const rom = req('../../desktop/esp32simRom.cjs');
const sha = (b: Uint8Array) => crypto.createHash('sha256').update(b).digest('hex');

/** A minimal valid 32-bit little-endian executable ELF for Xtensa: one PT_LOAD with `payload` bytes and no sections. */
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
function tarOf(entries: Array<{ name: string; data: Buffer }>): Buffer {
  const parts: Buffer[] = [];
  for (const e of entries) {
    const h = Buffer.alloc(512);
    h.write(e.name, 0, 'latin1');
    h.write('0000644\0', 100, 'latin1'); h.write('0000000\0', 108, 'latin1'); h.write('0000000\0', 116, 'latin1');
    h.write(e.data.length.toString(8).padStart(11, '0') + '\0', 124, 'latin1');
    h.write('00000000000\0', 136, 'latin1');
    h.fill(0x20, 148, 156);
    h.write('0', 156, 'latin1');
    h.write('ustar\0' + '00', 257, 'latin1');
    let sum = 0; for (let i = 0; i < 512; i++) sum += h[i];
    h.write(sum.toString(8).padStart(6, '0') + '\0 ', 148, 'latin1');
    parts.push(h, e.data, Buffer.alloc((512 - (e.data.length % 512)) % 512));
  }
  parts.push(Buffer.alloc(1024));
  return Buffer.concat(parts);
}

const S3 = fakeElf(2000); const CL = fakeElf(3000);
const archive = zlib.gzipSync(tarOf([{ name: 'esp32s3_rev0_rom.elf', data: S3 }, { name: 'esp32_rev300_rom.elf', data: CL }]));
const policy = {
  license: 'Apache-2.0', release: '20260528', hosts: ['github.com', 'objects.githubusercontent.com'],
  tarball: { sha256: sha(archive), maxBytes: 1024 * 1024, expandedMaxBytes: 1024 * 1024 },
  files: {
    'esp32s3_rev0_rom.elf': { chip: 'esp32s3', machine: 94, size: S3.length, sha256: sha(S3) },
    'esp32_rev300_rom.elf': { chip: 'esp32', machine: 94, size: CL.length, sha256: sha(CL) },
  },
};

interface Resp { status: number; headers?: Record<string, string>; chunks: Buffer[]; failAfter?: number }
/** A fake transport: one queued response per call, the body streamed as an async iterator, `failAfter` chunks then a socket error. */
function fakeGet(queue: Resp[]) {
  const calls: Array<{ url: string; headers: Record<string, string> }> = [];
  const get = async (url: string, o: { headers?: Record<string, string> }) => {
    calls.push({ url, headers: o.headers ?? {} });
    const r = queue.shift();
    if (!r) throw new Error('no response queued for ' + url);
    const body = (async function* () {
      for (let i = 0; i < r.chunks.length; i++) {
        if (r.failAfter === i) throw new Error('socket hang up');
        yield r.chunks[i];
        await new Promise((res) => setTimeout(res, 4)); // a real socket delivers over time: progress must be observable
      }
      if (r.failAfter === r.chunks.length) throw new Error('socket hang up');
    })();
    return { status: r.status, headers: r.headers ?? {}, body };
  };
  return { get, calls };
}
const chunksOf = (b: Buffer, n: number): Buffer[] => { const out: Buffer[] = []; const step = Math.ceil(b.length / n); for (let i = 0; i < b.length; i += step) out.push(b.subarray(i, i + step)); return out; };
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'tcs-romfetch-'));

describe('in-app ROM downloader', () => {
  it('reports absent, downloads with visible progress, verifies, and installs the pinned ROM', async () => {
    const dir = tmp();
    const parts = chunksOf(archive, 4);
    const { get, calls } = fakeGet([{ status: 200, headers: { 'content-length': String(archive.length) }, chunks: parts }]);
    const f = createRomFetcher({ romDir: path.join(dir, 'roms'), romPolicy: policy, get });
    expect(f.state('rom-esp32s3').phase).toBe('absent');
    expect(f.start('rom-esp32s3').phase).toBe('downloading');
    // progress is readable while the job runs, not only at the end
    const seen: number[] = [];
    await new Promise<void>((resolve) => {
      const t = setInterval(() => { const s = f.state('rom-esp32s3'); seen.push(s.bytes); if (s.phase !== 'downloading') { clearInterval(t); resolve(); } }, 1);
    });
    const end = f.state('rom-esp32s3');
    expect(end.phase).toBe('present');
    expect(seen.some((n) => n > 0 && n < archive.length), 'a partial byte count was observable').toBe(true);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://github.com/espressif/esp-rom-elfs/releases/download/20260528/esp-rom-elfs-20260528.tar.gz');
    expect(calls[0].headers.Range, 'a first download asks for no range').toBeUndefined();
    // the installed bytes are the pinned ones, and the temporary archive is gone
    const got = rom.loadRom(path.join(dir, 'roms'), 'esp32s3_rev0_rom.elf', policy);
    expect(sha(got)).toBe(sha(S3));
    expect(fs.existsSync(path.join(dir, 'roms', 'esp32s3_rev0_rom.elf.tar.gz.part'))).toBe(false);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('does not download again when the ROM is already installed', async () => {
    const dir = tmp();
    const { get, calls } = fakeGet([{ status: 200, chunks: [archive] }]);
    const f = createRomFetcher({ romDir: path.join(dir, 'roms'), romPolicy: policy, get });
    f.start('rom-esp32s3'); await f.whenSettled('rom-esp32s3');
    expect(f.state('rom-esp32s3').phase).toBe('present');
    const again = f.start('rom-esp32s3');
    expect(again.phase).toBe('present');
    await f.whenSettled('rom-esp32s3');
    expect(calls, 'the second start made no request').toHaveLength(1);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('two starts while one download is running make one request', async () => {
    const dir = tmp();
    const { get, calls } = fakeGet([{ status: 200, chunks: chunksOf(archive, 3) }]);
    const f = createRomFetcher({ romDir: path.join(dir, 'roms'), romPolicy: policy, get });
    expect(f.start('rom-esp32s3').phase).toBe('downloading');
    expect(f.start('rom-esp32s3').phase).toBe('downloading');
    await f.whenSettled('rom-esp32s3');
    expect(f.state('rom-esp32s3').phase).toBe('present');
    expect(calls).toHaveLength(1);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('a cut-off download keeps what arrived, reports failure, and the next start resumes with a Range request', async () => {
    const dir = tmp();
    const half = Math.floor(archive.length / 2);
    const { get, calls } = fakeGet([
      { status: 200, headers: { 'content-length': String(archive.length) }, chunks: [archive.subarray(0, half), archive.subarray(half)], failAfter: 1 },
      { status: 206, headers: { 'content-length': String(archive.length - half) }, chunks: [archive.subarray(half)] },
    ]);
    const f = createRomFetcher({ romDir: path.join(dir, 'roms'), romPolicy: policy, get });
    f.start('rom-esp32s3'); await f.whenSettled('rom-esp32s3');
    const failed = f.state('rom-esp32s3');
    expect(failed.phase).toBe('failed');
    expect(failed.message).toMatch(/socket hang up|cut off/);
    expect(failed.bytes, 'the bytes that arrived are kept for the resume').toBeGreaterThan(0);
    expect(() => rom.loadRom(path.join(dir, 'roms'), 'esp32s3_rev0_rom.elf', policy), 'nothing half-written is served').toThrow();
    // restart: the fetcher resumes from the bytes it has, it does not start over
    const keep = failed.bytes;
    f.start('rom-esp32s3'); await f.whenSettled('rom-esp32s3');
    expect(f.state('rom-esp32s3').phase).toBe('present');
    expect(calls[1].headers.Range).toBe(`bytes=${keep}-`);
    expect(sha(rom.loadRom(path.join(dir, 'roms'), 'esp32s3_rev0_rom.elf', policy))).toBe(sha(S3));
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('refuses an archive that fails its pinned hash, installs nothing, and keeps no bad bytes', async () => {
    const dir = tmp();
    const wrong = Buffer.concat([archive.subarray(0, 100), Buffer.from('tampered'), archive.subarray(100)]);
    const { get } = fakeGet([{ status: 200, chunks: [wrong] }]);
    const f = createRomFetcher({ romDir: path.join(dir, 'roms'), romPolicy: policy, get });
    f.start('rom-esp32s3'); await f.whenSettled('rom-esp32s3');
    const s = f.state('rom-esp32s3');
    expect(s.phase).toBe('failed');
    expect(s.message).toMatch(/SHA-256/);
    expect(() => rom.loadRom(path.join(dir, 'roms'), 'esp32s3_rev0_rom.elf', policy)).toThrow();
    expect(fs.existsSync(path.join(dir, 'roms', 'esp32s3_rev0_rom.elf.tar.gz.part')), 'a bad archive is not kept for a resume').toBe(false);
    expect(f.state('rom-esp32s3').phase).toBe('failed');
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('a server that ignores Range restarts the file instead of appending to it', async () => {
    const dir = tmp();
    const { get, calls } = fakeGet([
      { status: 200, headers: { 'content-length': String(archive.length) }, chunks: [archive.subarray(0, Math.floor(archive.length / 3)), archive.subarray(Math.floor(archive.length / 3))], failAfter: 1 },
      { status: 200, headers: { 'content-length': String(archive.length) }, chunks: [archive] },
    ]);
    const f = createRomFetcher({ romDir: path.join(dir, 'roms'), romPolicy: policy, get });
    f.start('rom-esp32s3'); await f.whenSettled('rom-esp32s3');
    expect(f.state('rom-esp32s3').phase).toBe('failed');
    f.start('rom-esp32s3'); await f.whenSettled('rom-esp32s3');
    expect(calls[1].headers.Range).toBeDefined();
    expect(f.state('rom-esp32s3').phase).toBe('present');
    expect(sha(rom.loadRom(path.join(dir, 'roms'), 'esp32s3_rev0_rom.elf', policy)), 'the file is the archive once, not twice').toBe(sha(S3));
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
