// @vitest-environment node
// Guards for the Xtensa toolchain fetch (docs/notes/xtensa-toolchain-fetch.md). No network, no download: every case is
// a fixture the script must refuse, so a passing run means the refusal is real and not a comment.
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { cacheRoot, checkRedirect, checkSha256, readTarBounded, validatePin } from '../../scripts/xtensa-toolchain-lib.mjs';
import type { TarMember, XtensaPin } from '../../scripts/xtensa-toolchain-lib.mjs';

const PIN = {
  name: 'xtensa-esp-elf', version: 'test-only', url: 'https://github.com/espressif/crosstool-NG/releases/download/test-only/xtensa.tar.gz',
  sha256: 'a'.repeat(64), licence: 'GPL-3.0-with-GCC-exception', fetched: '2026-12-03',
};

/** A ustar member: 512-byte header plus padded body. `link` makes it a symlink. */
function member(name: string, body: string, link?: string): Buffer {
  const h = Buffer.alloc(512, 0);
  const put = (s: string, off: number) => { h.write(s, off, 'ascii'); };
  put(name, 0); put('0000644', 100); put('0000000', 108); put('0000000', 116);
  put((link ? 0 : body.length).toString(8).padStart(11, '0'), 124);
  put('00000000000', 136);
  put('        ', 148); // checksum field as spaces while summing
  put(link ? '2' : '0', 156);
  if (link) put(link, 157);
  put('ustar', 257); put('00', 263);
  const sum = h.reduce((a, b) => a + b, 0);
  put(sum.toString(8).padStart(6, '0') + '\0 ', 148);
  const pad = body.length % 512 === 0 ? 0 : 512 - (body.length % 512);
  return Buffer.concat([h, Buffer.from(body, 'utf8'), Buffer.alloc(pad, 0)]);
}
const tar = (...members: Buffer[]) => Buffer.concat([...members, Buffer.alloc(1024, 0)]);

describe('the pin is refused before anything is downloaded', () => {
  it('a pin missing a field is refused, naming the field', () => {
    for (const field of ['version', 'url', 'sha256', 'licence']) {
      const broken: Record<string, unknown> = { ...PIN };
      delete broken[field];
      expect(() => validatePin(broken as unknown as XtensaPin)).toThrow(new RegExp(field));
    }
  });
  it('a sha256 that is not 64 hex characters is refused', () => {
    expect(() => validatePin({ ...PIN, sha256: 'abc' })).toThrow(/sha256/);
    expect(() => validatePin({ ...PIN, sha256: 'z'.repeat(64) })).toThrow(/sha256/);
  });
  it('a plain-http url is refused: the fetch is https or it does not happen', () => {
    expect(() => validatePin({ ...PIN, url: 'http://github.com/espressif/x.tar.gz' })).toThrow(/https/);
  });
  it('a pin with an https url is accepted (the guard is not a blanket refusal)', () => {
    expect(validatePin(PIN).sha256).toBe(PIN.sha256);
  });
});

describe('bytes are checked against the pin, never against themselves', () => {
  it('a mismatch is refused and both hashes are named', () => {
    const bytes = Buffer.from('not the toolchain');
    expect(() => checkSha256(bytes, 'b'.repeat(64))).toThrow(/b{8}/);
  });
  it('matching bytes pass', () => {
    const bytes = Buffer.from('toolchain');
    const hash = createHash('sha256').update(bytes).digest('hex');
    expect(checkSha256(bytes, hash)).toBe(true);
  });
});

describe('extraction refuses what a plain tar would happily write', () => {
  it('an absolute member path is refused', () => {
    expect(() => readTarBounded(tar(member('/etc/passwd', 'x')), {})).toThrow(/absolute/);
  });
  it('a member path climbing out with .. is refused', () => {
    expect(() => readTarBounded(tar(member('../../evil.sh', 'x')), {})).toThrow(/\.\./);
  });
  it('a symlink pointing outside the target is refused', () => {
    expect(() => readTarBounded(tar(member('xtensa/bin/link', '', '/etc/passwd')), {})).toThrow(/symlink/);
  });
  it('a tar over the expanded cap is refused', () => {
    expect(() => readTarBounded(tar(member('xtensa/big.bin', 'x'.repeat(4096))), { maxExpandedBytes: 1024 })).toThrow(/cap/);
  });
  it('a clean member is returned with its bytes', () => {
    const entries = readTarBounded(tar(member('xtensa/bin/xtensa-esp32s3-elf-gcc', 'ELF')), {});
    expect(entries.map((e: TarMember) => e.path)).toEqual(['xtensa/bin/xtensa-esp32s3-elf-gcc']);
  });
});

describe('the cache lives outside the repo and is not trusted because it exists', () => {
  it('a cache directory inside the repo is refused', () => {
    expect(() => cacheRoot('/home/u/proj/.cache/xtensa', '/home/u/proj')).toThrow(/outside the repo/);
  });
  it('a cache directory outside the repo is accepted', () => {
    expect(cacheRoot('/home/u/.cache/xtensa', '/home/u/proj')).toBe('/home/u/.cache/xtensa');
  });
});

// Security's 14-archive probe, as tests: every one of these was accepted by the first extractor.
describe('archive types and headers the extractor must refuse', () => {
  const hdr = (name: string, opts: { type?: string; link?: string; prefix?: string; mode?: string; body?: string } = {}) => {
    const body = opts.body ?? '';
    const h = Buffer.alloc(512, 0);
    const put = (s: string, off: number) => { h.write(s, off, 'ascii'); };
    put(name, 0); put(opts.mode ?? '0000644', 100); put('0000000', 108); put('0000000', 116);
    put(body.length.toString(8).padStart(11, '0'), 124);
    put('00000000000', 136); put('        ', 148);
    put(opts.type ?? '0', 156);
    if (opts.link) put(opts.link, 157);
    put('ustar', 257); put('00', 263);
    if (opts.prefix) put(opts.prefix, 345);
    const sum = h.reduce((a, b) => a + b, 0);
    put(sum.toString(8).padStart(6, '0') + '\0 ', 148);
    const pad = body.length % 512 === 0 ? 0 : 512 - (body.length % 512);
    return Buffer.concat([h, Buffer.from(body, 'utf8'), Buffer.alloc(pad, 0)]);
  };
  const arc = (...m: Buffer[]) => Buffer.concat([...m, Buffer.alloc(1024, 0)]);

  it('a hardlink is refused', () => {
    expect(() => readTarBounded(arc(hdr('x/h', { type: '1', link: '/etc/passwd' })), {})).toThrow(/hardlink|type/i);
  });
  it('GNU long-name and pax extended headers are refused', () => {
    for (const t of ['L', 'K', 'x', 'g']) {
      expect(() => readTarBounded(arc(hdr('././@LongLink', { type: t, body: '../../../../tmp/evil\0' })), {})).toThrow(/extended|long-name|pax|type/i);
    }
  });
  it('a nonempty ustar prefix is checked, not ignored', () => {
    expect(() => readTarBounded(arc(hdr('passwd', { prefix: '/etc' })), {})).toThrow(/absolute|prefix/);
    expect(() => readTarBounded(arc(hdr('x', { prefix: '../..' })), {})).toThrow(/\.\./);
  });
  it('a member whose parent passes through a symlink is refused', () => {
    const a = arc(hdr('p/q', { type: '2', link: '..' }), hdr('p/q/r', { type: '2', link: '../..' }));
    expect(() => readTarBounded(a, {})).toThrow(/symlink/);
    const b = arc(hdr('a', { type: '2', link: '.' }), hdr('a/b', { type: '2', link: '..' }), hdr('a/b/x', { type: '0' }));
    expect(() => readTarBounded(b, {})).toThrow(/symlink/);
  });
  it('device, fifo and unknown types are refused', () => {
    for (const t of ['3', '4', '6', 'Z']) {
      expect(() => readTarBounded(arc(hdr('x/d', { type: t })), {})).toThrow(/type/i);
    }
  });
  it('setuid, setgid, sticky and group/world write are stripped, exec kept', () => {
    const entries = readTarBounded(arc(hdr('x/bin/tool', { mode: '004777' }), hdr('x/data', { mode: '006666' })), {});
    expect(entries.map((e: TarMember) => `${e.path}:${e.mode}`)).toEqual(['x/bin/tool:0755', 'x/data:0644']);
  });
  it('duplicate members, backslashes, NULs and drive letters are refused', () => {
    expect(() => readTarBounded(arc(hdr('x/a'), hdr('x/a')), {})).toThrow(/duplicate/i);
    expect(() => readTarBounded(arc(hdr('x\\a')), {})).toThrow(/backslash/i);
    expect(() => readTarBounded(arc(hdr('C:/x/a')), {})).toThrow(/drive|absolute/i);
  });
  it('a corrupt header checksum is refused', () => {
    const bad = arc(hdr('x/a'));
    bad.write('0000000', 148, 'ascii');
    expect(() => readTarBounded(bad, {})).toThrow(/checksum/i);
  });
});

describe('the download is bound to allowlisted hosts and a byte cap', () => {
  it('a pin on a lookalike or mirror host is refused', () => {
    expect(() => validatePin({ ...PIN, url: 'https://github.com.evil.invalid/x.tar.gz' })).toThrow(/host/i);
    expect(() => validatePin({ ...PIN, url: 'https://mirror.example.invalid/x.tar.gz' })).toThrow(/host/i);
  });
  it('the Espressif release host and its asset redirect host are allowed', () => {
    expect(validatePin({ ...PIN, url: 'https://github.com/espressif/crosstool-NG/releases/download/x/y.tar.gz' }).sha256).toBe(PIN.sha256);
    expect(() => checkRedirect('github.com', 'objects.githubusercontent.com', 1)).not.toThrow();
    expect(() => checkRedirect('github.com', 'evil.invalid', 1)).toThrow(/host/i);
    expect(() => checkRedirect('github.com', 'objects.githubusercontent.com', 4)).toThrow(/hop/i);
  });
});

describe('the cache is resolved, not compared as text', () => {
  it('a cache reached through a symlink inside the repo is refused', () => {
    expect(() => cacheRoot('/home/u/proj/link/cache', '/home/u/proj')).toThrow(/outside the repo/);
  });
  it('a cache that is an ancestor of the repo is refused', () => {
    expect(() => cacheRoot('/home/u', '/home/u/proj')).toThrow(/outside the repo|ancestor/i);
  });
});
