// @vitest-environment node
// Guards for the Xtensa toolchain fetch (docs/notes/xtensa-toolchain-fetch.md). No network, no download: every case is
// a fixture the script must refuse, so a passing run means the refusal is real and not a comment.
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { MAX_EXPANDED_BYTES, MAX_MEMBERS, RATIO_CHECK_MIN_BYTES, cacheRoot, checkExpansion, checkRedirect, checkSha256, readTarBounded, validatePin } from '../../scripts/xtensa-toolchain-lib.mjs';
import type { TarMember, XtensaPin } from '../../scripts/xtensa-toolchain-lib.mjs';

const PIN = {
  name: 'xtensa-esp-elf', version: 'test-only', url: 'https://github.com/espressif/crosstool-NG/releases/download/test-only/xtensa.tar.gz',
  sha256: 'a'.repeat(64), licence: 'GPL-3.0-with-GCC-exception', fetched: '2026-12-03', bytes: 1234,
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

  it('a hardlink to a path that is not an earlier member is refused, naming the hardlink', () => {
    expect(() => readTarBounded(arc(hdr('x/h', { type: '1', link: '/etc/passwd' })), {})).toThrow(/hardlink/);
  });
  it('a GNU long name is applied to the next member and checked like any name', () => {
    const long = 'x/' + 'a'.repeat(120);
    const entries = readTarBounded(arc(hdr('././@LongLink', { type: 'L', body: long + '\0' }), hdr('x/short', { body: 'y' })), {});
    expect(entries.map((e: TarMember) => e.path)).toEqual([long]);
    expect(() => readTarBounded(arc(hdr('././@LongLink', { type: 'L', body: '../../etc/evil\0' }), hdr('x/short')), {})).toThrow(/\.\./);
    expect(() => readTarBounded(arc(hdr('././@LongLink', { type: 'L', body: '/etc/evil\0' }), hdr('x/short')), {})).toThrow(/absolute/);
  });
  it('a long name over the cap, two extended headers in a row, and one at the end are refused', () => {
    expect(() => readTarBounded(arc(hdr('././@LongLink', { type: 'L', body: 'a'.repeat(5000) }), hdr('x/short')), {})).toThrow(/cap/);
    expect(() => readTarBounded(arc(hdr('a', { type: 'L', body: 'x/y\0' }), hdr('b', { type: 'L', body: 'x/z\0' }), hdr('c')), {})).toThrow(/extended header/);
    expect(() => readTarBounded(arc(hdr('././@LongLink', { type: 'L', body: 'x/y\0' })), {})).toThrow(/applies to no member/);
  });
  it('one L and one K may precede the same member, but two of a kind may not', () => {
    const longName = 'x/' + 'c'.repeat(120);
    const ok = readTarBounded(arc(hdr('././@LongLink', { type: 'L', body: longName + '\0' }), hdr('././@LongLink', { type: 'K', body: 'z' + '\0' }), hdr('short', { type: '2' })), {});
    expect(`${ok[0].path}->${ok[0].link}`).toBe(`${longName}->z`);
    expect(() => readTarBounded(arc(hdr('a', { type: 'K', body: 'p\0' }), hdr('b', { type: 'K', body: 'q\0' }), hdr('c', { type: '2' })), {})).toThrow(/extended header/);
  });
  it('the extended-header state machine: every ordered pair of L, K and x', () => {
    const rec = (key: string, value: string) => {
      const body = ` ${key}=${value}\n`;
      let len = body.length;
      for (;;) { const candidate = `${len}${body}`; if (candidate.length === len) return candidate; len = candidate.length; }
    };
    const payload = (t: string) => (t === 'x' ? rec('path', 'x/pp') : t === 'L' ? 'x/ll\0' : 'x/kk\0');
    for (const a of ['L', 'K', 'x']) {
      for (const b of ['L', 'K', 'x']) {
        const build = () => arc(hdr('@LongLink', { type: a, body: payload(a) }), hdr('@LongLink', { type: b, body: payload(b) }), hdr('short'));
        if (a === b) { expect(() => readTarBounded(build(), {}), `${a} then ${b}`).toThrow(/same type/); continue; }
        const entries = readTarBounded(build(), {});
        const lastName = b === 'L' || b === 'x' ? b : a;
        const expectedPath = lastName === 'L' ? 'x/ll' : 'x/pp';
        const expectedLink = a === 'K' || b === 'K' ? 'x/kk' : '';
        expect(`${entries[0].path}|${entries[0].link}`, `${a} then ${b}`).toBe(`${expectedPath}|${expectedLink}`);
      }
    }
    // the state does not leak between members: an L before one member does not block an L before the next
    const two = readTarBounded(arc(hdr('@LongLink', { type: 'L', body: 'x/one\0' }), hdr('short'), hdr('@LongLink', { type: 'L', body: 'x/two\0' }), hdr('short')), {});
    expect(two.map((e: TarMember) => e.path)).toEqual(['x/one', 'x/two']);
  });
  it('an extended header before a refused member, before a directory, or at the end of the archive', () => {
    const rec = (key: string, value: string) => {
      const body = ` ${key}=${value}\n`;
      let len = body.length;
      for (;;) { const candidate = `${len}${body}`; if (candidate.length === len) return candidate; len = candidate.length; }
    };
    expect(() => readTarBounded(arc(hdr('@LongLink', { type: 'L', body: 'x/long\0' }), hdr('dev', { type: '3' })), {})).toThrow(/character device/);
    expect(readTarBounded(arc(hdr('@LongLink', { type: 'L', body: 'x/longdir/\0' }), hdr('short', { type: '5' })), {})[0].path).toBe('x/longdir');
    expect(() => readTarBounded(arc(hdr('@LongLink', { type: 'x', body: rec('path', 'x/pp') })), {})).toThrow(/applies to no member/);
    expect(() => readTarBounded(arc(hdr('@LongLink', { type: 'K', body: 'x/kk\0' })), {})).toThrow(/applies to no member/);
  });
  it('a pax path record is applied, its other keys are ignored, and a global header is refused', () => {
    // pax record framing: "<len> <key>=<value>\n" where len counts the whole record including itself
    const rec = (key: string, value: string) => {
      const body = ` ${key}=${value}\n`;
      let len = body.length;
      for (;;) { const candidate = `${len}${body}`; if (candidate.length === len) return candidate; len = candidate.length; }
    };
    const longPath = 'x/' + 'b'.repeat(110);
    const entries = readTarBounded(arc(hdr('PaxHeader', { type: 'x', body: rec('path', longPath) }), hdr('x/short', { body: 'y' })), {});
    expect(entries[0].path).toBe(longPath);
    expect(readTarBounded(arc(hdr('PaxHeader', { type: 'x', body: rec('mtime', '1700000000') }), hdr('x/keep')), {})[0].path).toBe('x/keep');
    expect(() => readTarBounded(arc(hdr('g', { type: 'g', body: rec('a', 'b') }), hdr('x/a')), {})).toThrow(/pax global header/);
    // the pax record itself is capped, so a header cannot grow without limit before its keys are even parsed
    expect(() => readTarBounded(arc(hdr('PaxHeader', { type: 'x', body: rec('path', 'y'.repeat(70_000)) }), hdr('x/short')), {})).toThrow(/pax header of 70012 bytes/);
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
    for (const [t, why] of [['3', /character device/], ['4', /block device/], ['6', /fifo/], ['Z', /unknown member type/]] as [string, RegExp][]) {
      expect(() => readTarBounded(arc(hdr('x/d', { type: t })), {})).toThrow(why);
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

// Security's second pass: containment has to be structural, not a string comparison.
describe('paths are normalised before any check, and symlinks are resolved against what came before', () => {
  const hdr2 = (name: string, opts: { type?: string; link?: string; body?: string } = {}) => {
    const body = opts.body ?? '';
    const h = Buffer.alloc(512, 0);
    const put = (s: string, off: number) => { h.write(s, off, 'ascii'); };
    put(name, 0); put('0000644', 100); put('0000000', 108); put('0000000', 116);
    put(body.length.toString(8).padStart(11, '0'), 124);
    put('00000000000', 136); put('        ', 148);
    put(opts.type ?? '0', 156);
    if (opts.link) put(opts.link, 157);
    put('ustar', 257); put('00', 263);
    const sum = h.reduce((a, b) => a + b, 0);
    put(sum.toString(8).padStart(6, '0') + '\0 ', 148);
    const pad = body.length % 512 === 0 ? 0 : 512 - (body.length % 512);
    return Buffer.concat([h, Buffer.from(body, 'utf8'), Buffer.alloc(pad, 0)]);
  };
  const arc2 = (...m: Buffer[]) => Buffer.concat([...m, Buffer.alloc(1024, 0)]);

  it('a symlink chain that resolves out of the root is refused (a -> ., b -> a/.., ./b/evil)', () => {
    const a = arc2(hdr2('a', { type: '2', link: '.' }), hdr2('b', { type: '2', link: 'a/..' }), hdr2('./b/evil', { body: 'x' }));
    expect(() => readTarBounded(a, {})).toThrow(/symlink|normalised|refus/i);
  });
  it('a member under a dot symlink is refused (s -> ., ./s/x)', () => {
    expect(() => readTarBounded(arc2(hdr2('s', { type: '2', link: '.' }), hdr2('./s/x', { body: 'x' })), {})).toThrow(/symlink|normalised|refus/i);
  });
  it('a name that is not already normalised is refused (./a, a//b, d/)', () => {
    for (const n of ['./a', 'a//b']) {
      expect(() => readTarBounded(arc2(hdr2(n, { body: 'x' })), {})).toThrow(/normalis/i);
    }
    expect(readTarBounded(arc2(hdr2('d/', { type: '5' })), {})[0].path).toBe('d');
    expect(() => readTarBounded(arc2(hdr2('d/', { body: 'x' })), {})).toThrow(/only a directory member/);
    expect(() => readTarBounded(arc2(hdr2('d', { body: 'x' }), hdr2('d/', { type: '5' })), {})).toThrow(/duplicate/i);
  });
  it('a symlink whose path is a prefix of an earlier member is refused (x/y then symlink x)', () => {
    expect(() => readTarBounded(arc2(hdr2('x/y', { body: 'x' }), hdr2('x', { type: '2', link: 'z' })), {})).toThrow(/symlink/i);
  });
  it('a .. after a named segment is refused, even when the lexical answer looks inside (Security cases)', () => {
    // a -> . then b -> a/.. ; d/l -> .. then m -> d/l/.. ; y -> x/../z with x defined later. All three point at the
    // parent of the extraction root on disk: ".." after a segment that is itself a symlink resolves differently there.
    expect(() => readTarBounded(arc2(hdr2('a', { type: '2', link: '.' }), hdr2('b', { type: '2', link: 'a/..' })), {})).toThrow(/after a named segment/);
    expect(() => readTarBounded(arc2(hdr2('d/l', { type: '2', link: '..' }), hdr2('m', { type: '2', link: 'd/l/..' })), {})).toThrow(/after a named segment/);
    expect(() => readTarBounded(arc2(hdr2('y', { type: '2', link: 'x/../z' }), hdr2('x', { type: '5' })), {})).toThrow(/after a named segment/);
  });
  it('a leading run of .. is allowed while it stays inside the root, and refused when it climbs out', () => {
    const ok = readTarBounded(arc2(hdr2('p/q/r', { type: '2', link: '../../x' })), {});
    expect(ok[0].link).toBe('../../x');
    expect(readTarBounded(arc2(hdr2('p/q/r', { type: '2', link: '../x' })), {})[0].path).toBe('p/q/r');
    expect(() => readTarBounded(arc2(hdr2('p/q', { type: '2', link: '../../x' })), {})).toThrow(/outside the archive/);
    expect(() => readTarBounded(arc2(hdr2('p/q/r', { type: '2', link: 'sub/../x' })), {})).toThrow(/after a named segment/);
  });
  it('a .. symlink is allowed only when it stays inside the root', () => {
    const ok = readTarBounded(arc2(hdr2('lib/bfd-plugins/liblto_plugin.so', { type: '2', link: '../../libexec/gcc/x/liblto_plugin.so' })), {});
    expect(ok[0].link).toBe('../../libexec/gcc/x/liblto_plugin.so');
    expect(() => readTarBounded(arc2(hdr2('q', { type: '2', link: '../x' })), {})).toThrow(/outside the archive/);
  });
  it('case-insensitive duplicates are refused (Foo vs foo)', () => {
    expect(() => readTarBounded(arc2(hdr2('Foo', { body: 'x' }), hdr2('foo', { body: 'y' })), {})).toThrow(/duplicate/i);
  });
  it('a truncated member is refused, not accepted short', () => {
    const full = hdr2('x/a', { body: 'hello' });
    const cut = full.subarray(0, 512 + 2); // header plus two of the five body bytes, and nothing after them
    expect(() => readTarBounded(cut, {})).toThrow(/truncated|size/i);
  });
});

// Security's third pass: the small ones that cost nothing to refuse.
describe('names and symlink targets a toolchain archive never needs', () => {
  const h3 = (name: string, opts: { type?: string; link?: string; body?: string } = {}) => {
    const body = opts.body ?? '';
    const h = Buffer.alloc(512, 0);
    const put = (s: string, off: number) => { h.write(s, off, 'utf8'); }; // utf8 so a non-ASCII name survives the header
    put(name, 0); put('0000644', 100); put('0000000', 108); put('0000000', 116);
    put(body.length.toString(8).padStart(11, '0'), 124);
    put('00000000000', 136); put('        ', 148);
    put(opts.type ?? '0', 156);
    if (opts.link) put(opts.link, 157);
    put('ustar', 257); put('00', 263);
    const sum = h.reduce((a, b) => a + b, 0);
    put(sum.toString(8).padStart(6, '0') + '\0 ', 148);
    const pad = body.length % 512 === 0 ? 0 : 512 - (body.length % 512);
    return Buffer.concat([h, Buffer.from(body, 'utf8'), Buffer.alloc(pad, 0)]);
  };
  const a3 = (...m: Buffer[]) => Buffer.concat([...m, Buffer.alloc(1024, 0)]);

  it('symlink targets that are drive-relative, backslashed, empty or self-looping are refused', () => {
    for (const link of ['C:foo', '..\\x', 'a\\b', '']) {
      expect(() => readTarBounded(a3(h3('q', { type: '2', link })), {})).toThrow(/symlink/);
    }
    expect(() => readTarBounded(a3(h3('q', { type: '2', link: 'q' })), {})).toThrow(/symlink/);
  });
  it('symlink checks fold case, so A -> . then a/x is refused', () => {
    expect(() => readTarBounded(a3(h3('A', { type: '2', link: '.' }), h3('a/x', { body: 'x' })), {})).toThrow(/symlink|refus/i);
    expect(() => readTarBounded(a3(h3('s', { type: '2', link: '.' }), h3('t', { type: '2', link: 'S' })), {})).toThrow(/symlink/i);
  });
  it('non-ASCII and trailing space are refused, while real Linux names with a trailing dot or aux.h are kept', () => {
    for (const n of ['x/caf\u00e9', 'x/trail ']) {
      expect(() => readTarBounded(a3(h3(n, { body: 'x' })), {})).toThrow(/ASCII|trailing space/i);
    }
    for (const n of ['x/bits/basic_file.', 'x/include/aux.h']) {
      expect(readTarBounded(a3(h3(n, { body: 'x' })), {})[0].path).toBe(n);
    }
  });
  it('a file member followed by a member below it is refused (q then q/r)', () => {
    expect(() => readTarBounded(a3(h3('q', { body: 'x' }), h3('q/r', { body: 'y' })), {})).toThrow(/below|parent|refus/i);
  });
});

// Main's hardlink ruling: accepted when the target is an earlier regular file, refused otherwise; the extractor copies
// the bytes and never creates a link, so no link syscall runs on archive content.
describe('hardlinks and the decompression bounds', () => {
  const h4 = (name: string, opts: { type?: string; link?: string; body?: string } = {}) => {
    const body = opts.body ?? '';
    const h = Buffer.alloc(512, 0);
    const put = (s: string, off: number) => { h.write(s, off, 'latin1'); };
    put(name, 0); put('0000644', 100); put('0000000', 108); put('0000000', 116);
    put(body.length.toString(8).padStart(11, '0'), 124);
    put('00000000000', 136); put('        ', 148);
    put(opts.type ?? '0', 156);
    if (opts.link) put(opts.link, 157);
    put('ustar', 257); put('00', 263);
    const sum = h.reduce((a, b) => a + b, 0);
    put(sum.toString(8).padStart(6, '0') + '\0 ', 148);
    const pad = body.length % 512 === 0 ? 0 : 512 - (body.length % 512);
    return Buffer.concat([h, Buffer.from(body, 'latin1'), Buffer.alloc(pad, 0)]);
  };
  const a4 = (...m: Buffer[]) => Buffer.concat([...m, Buffer.alloc(1024, 0)]);

  it('a hardlink to an earlier regular file is accepted and keeps its target', () => {
    const entries = readTarBounded(a4(h4('x/libg.a', { body: 'archive' }), h4('x/libc.a', { type: '1', link: 'x/libg.a' })), {});
    expect(entries.map((e: TarMember) => `${e.type}:${e.path}->${e.link}`)).toEqual(['0:x/libg.a->', '1:x/libc.a->x/libg.a']);
  });
  it('a hardlink target is the exact earlier path: ./f, F and /f are all refused', () => {
    for (const link of ['./f', 'F', '/f', 'x/f']) {
      expect(() => readTarBounded(a4(h4('f', { body: 'bytes' }), h4('h', { type: '1', link })), {})).toThrow(/earlier regular file/);
    }
  });
  it('a hardlink to an earlier hardlink resolves to the final regular file, and records it', () => {
    const entries = readTarBounded(a4(h4('f', { body: 'bytes' }), h4('h1', { type: '1', link: 'f' }), h4('h2', { type: '1', link: 'h1' })), {});
    expect(entries.map((e: TarMember) => `${e.path}:${e.link}:${e.copyFrom ?? ''}`)).toEqual(['f::', 'h1:f:f', 'h2:h1:f']);
  });
  it('a hardlink counts its target bytes toward the expanded cap, so links cannot multiply the output', () => {
    const big = 'x'.repeat(1024 * 1024);
    const members = [h4('f', { body: big }), ...Array.from({ length: 200 }, (_, i) => h4(`h${i}`, { type: '1', link: 'f' }))];
    expect(() => readTarBounded(a4(...members), { maxExpandedBytes: 2 * 1024 * 1024 })).toThrow(/cap/);
    expect(readTarBounded(a4(...members), { maxExpandedBytes: 400 * 1024 * 1024 }).length).toBe(201);
  });
  it('the member count is capped, so a million tiny files cannot exhaust inodes', () => {
    expect(MAX_MEMBERS).toBe(50_000);
    const four = a4(h4('a'), h4('b'), h4('c'), h4('d'));
    expect(() => readTarBounded(four, { maxMembers: 3 })).toThrow(/members/);
    expect(readTarBounded(four, { maxMembers: 4 }).length).toBe(4);
  });
  it('a hardlink to nothing, or to a directory, is refused', () => {
    expect(() => readTarBounded(a4(h4('x/libc.a', { type: '1', link: 'x/missing.a' })), {})).toThrow(/earlier regular file/);
    expect(() => readTarBounded(a4(h4('x/dir', { type: '5' }), h4('x/libc.a', { type: '1', link: 'x/dir' })), {})).toThrow(/earlier regular file/);
  });
  it('the absolute expanded cap bites from byte zero and the ratio only after 64 MiB', () => {
    expect(() => checkExpansion(1, MAX_EXPANDED_BYTES + 1)).toThrow(/cap/);
    expect(() => checkExpansion(1024, RATIO_CHECK_MIN_BYTES)).toThrow(/ratio/);
    expect(checkExpansion(169_923_417, 581_447_680)).toBe(581_447_680);
    expect(checkExpansion(1024, RATIO_CHECK_MIN_BYTES - 1)).toBe(RATIO_CHECK_MIN_BYTES - 1);
  });
});
