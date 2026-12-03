import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { gunzipToTempFile, MAX_EXPANSION_RATIO, RATIO_CHECK_MIN_BYTES } from '../../scripts/xtensa-toolchain-lib.mjs';

const work = () => fs.mkdtempSync(path.join(os.tmpdir(), 'xtensa-gunzip-'));
const put = (dir: string, name: string, bytes: Buffer) => {
  const p = path.join(dir, name);
  fs.writeFileSync(p, bytes);
  return p;
};

describe('streaming gunzip to a temp file', () => {
  it('decompresses a single-member gzip byte for byte into a 0600 file inside the cache directory', async () => {
    const dir = work();
    const payload = Buffer.from('the quick brown fox '.repeat(5000));
    const gz = put(dir, 'a.tar.gz', zlib.gzipSync(payload));
    const out = await gunzipToTempFile(gz, { cacheDir: dir });
    expect(out.expandedBytes).toBe(payload.length);
    expect(path.dirname(out.path)).toBe(dir);
    expect(fs.readFileSync(out.path).equals(payload)).toBe(true);
    expect(fs.statSync(out.path).mode & 0o777).toBe(0o600);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('refuses bytes after the gzip stream, and leaves no temp file behind', async () => {
    const dir = work();
    const gz = put(dir, 'a.tar.gz', Buffer.concat([zlib.gzipSync(Buffer.from('x'.repeat(1000))), Buffer.from('JUNKJUNK')]));
    await expect(gunzipToTempFile(gz, { cacheDir: dir })).rejects.toThrow(/after the gzip stream|second member/i);
    expect(fs.readdirSync(dir).filter((n) => n !== 'a.tar.gz')).toEqual([]);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('refuses a second gzip member, which zlib alone would decompress silently', async () => {
    const dir = work();
    const gz = put(dir, 'a.tar.gz', Buffer.concat([zlib.gzipSync(Buffer.from('first')), zlib.gzipSync(Buffer.from('second'))]));
    await expect(gunzipToTempFile(gz, { cacheDir: dir })).rejects.toThrow(/after the gzip stream|second member/i);
    expect(fs.readdirSync(dir).filter((n) => n !== 'a.tar.gz')).toEqual([]);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('the expanded cap bites while streaming, and the temp file is removed', async () => {
    const dir = work();
    const gz = put(dir, 'a.tar.gz', zlib.gzipSync(Buffer.alloc(3 * 1024 * 1024)));
    await expect(gunzipToTempFile(gz, { cacheDir: dir, maxExpandedBytes: 1024 * 1024 })).rejects.toThrow(/cap/);
    expect(fs.readdirSync(dir).filter((n) => n !== 'a.tar.gz')).toEqual([]);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('the ratio ceiling is not applied below its threshold and bites above it', async () => {
    const dir = work();
    const bomb = zlib.gzipSync(Buffer.alloc(4 * 1024 * 1024));
    const gz = put(dir, 'a.tar.gz', bomb);
    const out = await gunzipToTempFile(gz, { cacheDir: dir, ratioMinBytes: 8 * 1024 * 1024 });
    expect(out.expandedBytes).toBe(4 * 1024 * 1024);
    fs.rmSync(out.path, { force: true });
    await expect(gunzipToTempFile(gz, { cacheDir: dir, ratioMinBytes: 1024 * 1024 })).rejects.toThrow(/ratio/);
    expect(fs.readdirSync(dir).filter((n) => n !== 'a.tar.gz')).toEqual([]);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('the gzip footer is verified: a wrong CRC or a wrong size is refused', async () => {
    const dir = work();
    const payload = Buffer.from('footer check '.repeat(100));
    const good = zlib.gzipSync(payload);
    const badCrc = Buffer.from(good);
    badCrc[badCrc.length - 8] ^= 0xff;
    const badSize = Buffer.from(good);
    badSize[badSize.length - 4] ^= 0x01;
    for (const [name, bytes, re] of [['crc', badCrc, /CRC|footer|integrity/i], ['size', badSize, /size|footer|integrity/i]] as const) {
      const gz = put(dir, `${name}.tar.gz`, bytes);
      await expect(gunzipToTempFile(gz, { cacheDir: dir })).rejects.toThrow(re);
    }
    expect(fs.readdirSync(dir).sort()).toEqual(['crc.tar.gz', 'size.tar.gz']);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('a truncated gzip and a file that is not gzip at all are refused', async () => {
    const dir = work();
    const good = zlib.gzipSync(Buffer.from('truncate me '.repeat(500)));
    await expect(gunzipToTempFile(put(dir, 't.tar.gz', good.subarray(0, good.length - 6)), { cacheDir: dir })).rejects.toThrow(/truncat|end of file|footer/i);
    await expect(gunzipToTempFile(put(dir, 'n.tar.gz', Buffer.from('not gzip at all, just text')), { cacheDir: dir })).rejects.toThrow(/gzip/i);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('a gzip header with a name field is parsed, so the deflate data is found where it really starts', async () => {
    const dir = work();
    const payload = Buffer.from('header with a name '.repeat(200));
    const plain = zlib.gzipSync(payload);
    const named = Buffer.concat([plain.subarray(0, 10), Buffer.from('xtensa-esp-elf.tar\0'), plain.subarray(10)]);
    named[3] = 0x08; // FNAME
    const out = await gunzipToTempFile(put(dir, 'n.tar.gz', named), { cacheDir: dir });
    expect(fs.readFileSync(out.path).equals(payload)).toBe(true);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('reserved header flags and a non-deflate compression method are refused', async () => {
    const dir = work();
    const plain = zlib.gzipSync(Buffer.from('flags '.repeat(100)));
    const reserved = Buffer.from(plain);
    reserved[3] = 0x40;
    const notDeflate = Buffer.from(plain);
    notDeflate[2] = 7;
    await expect(gunzipToTempFile(put(dir, 'r.tar.gz', reserved), { cacheDir: dir })).rejects.toThrow(/reserved/);
    await expect(gunzipToTempFile(put(dir, 'c.tar.gz', notDeflate), { cacheDir: dir })).rejects.toThrow(/deflate/);
    expect(fs.readdirSync(dir).sort()).toEqual(['c.tar.gz', 'r.tar.gz']);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('the defaults are the ruled ones: 10:1 and a 64 MiB threshold', () => {
    expect(MAX_EXPANSION_RATIO).toBe(10);
    expect(RATIO_CHECK_MIN_BYTES).toBe(64 * 1024 * 1024);
  });
});
