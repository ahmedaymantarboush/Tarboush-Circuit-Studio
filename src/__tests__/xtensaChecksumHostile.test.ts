// @vitest-environment node
// Security ran 19 hostile checksum files. Three shapes resolved by position or skipped a check silently: a duplicated
// asset line, a missing or repeated size comment, and a path-prefixed name matched by basename. These are their red
// tests, plus the streaming cap for the text fetch that used to buffer the whole body before refusing it.
import { describe, expect, it } from 'vitest';
import { parseChecksumFile, checkPublisherChecksum, fetchText } from '../../scripts/xtensa-toolchain-lib.mjs';
import { PINS } from '../../scripts/xtensa-toolchain.mjs';

const ASSET = 'xtensa-esp-elf-16.2.0_20261109-x86_64-linux-gnu.tar.gz';
const OUR = 'ba3da4d9459bedc951793220bbb57cdaa21a5e9c6e3d292aaece7fda451c74b9';
const EVIL = 'e'.repeat(64);
const SIZE = 169923417;
// the real pin, with the digest and byte count these cases compare against
const pin = { ...PINS['esp-16.2.0_20261109'], sha256: OUR, bytes: SIZE };
if (!pin.url.endsWith(`/${ASSET}`)) throw new Error('the fixture asset name must be the pinned asset');
const file = (...lines: string[]) => `${lines.join('\n')}\n`;
const digest = (h: string, name: string) => `${h} *${name}`;
const size = (name: string, n: number) => `# ${name}: ${n} bytes`;

describe('the publisher checksum file: position must not decide it', () => {
  it('refuses our asset named twice with two different digests, whichever comes first', () => {
    const oursFirst = file(size(ASSET, SIZE), digest(OUR, ASSET), digest(EVIL, ASSET));
    const evilFirst = file(size(ASSET, SIZE), digest(EVIL, ASSET), digest(OUR, ASSET));
    for (const text of [oursFirst, evilFirst]) {
      expect(() => parseChecksumFile(text, ASSET)).toThrow(/twice|exactly one|ambiguous/);
    }
  });

  it('refuses our asset named twice with the same digest, and two size comments for it', () => {
    expect(() => parseChecksumFile(file(size(ASSET, SIZE), digest(OUR, ASSET), digest(OUR, ASSET)), ASSET)).toThrow(/twice|exactly one|ambiguous/);
    expect(() => parseChecksumFile(file(size(ASSET, SIZE), size(ASSET, SIZE), digest(OUR, ASSET)), ASSET)).toThrow(/size comment/i);
    expect(() => parseChecksumFile(file(size(ASSET, SIZE), size(ASSET, 7), digest(OUR, ASSET)), ASSET)).toThrow(/size comment/i);
  });

  it('refuses a missing size comment instead of silently skipping the byte check', () => {
    expect(() => parseChecksumFile(file(digest(OUR, ASSET)), ASSET)).toThrow(/size comment/i);
    expect(() => checkPublisherChecksum(pin, file(digest(OUR, ASSET)))).toThrow(/size comment/i);
  });

  it('honours a size comment that comes after the digest line', () => {
    expect(parseChecksumFile(file(digest(OUR, ASSET), size(ASSET, SIZE)), ASSET)).toEqual({ sha256: OUR, bytes: SIZE });
    expect(() => checkPublisherChecksum(pin, file(digest(OUR, ASSET), size(ASSET, SIZE + 1)))).toThrow(/bytes for/);
  });

  it('matches the exact file name: a path-prefixed name is refused, never matched by basename', () => {
    expect(() => parseChecksumFile(file(size(ASSET, SIZE), digest(OUR, `other/dir/${ASSET}`)), ASSET)).toThrow(/path|slash|exact/i);
    expect(() => parseChecksumFile(file(size(`other/dir/${ASSET}`, SIZE), digest(OUR, ASSET)), ASSET)).toThrow(/path|slash|exact/i);
    expect(() => parseChecksumFile(file(size(`${ASSET}.sig`, 5), digest(OUR, `${ASSET}.sig`)), ASSET)).toThrow(/no line for/);
  });

  it('accepts the honest shape: one digest, one size comment, other assets in the same file', () => {
    const text = file(size('riscv32-esp-elf.tar.gz', 5), digest('f'.repeat(64), 'riscv32-esp-elf.tar.gz'), size(ASSET, SIZE), digest(OUR, ASSET));
    expect(parseChecksumFile(text, ASSET)).toEqual({ sha256: OUR, bytes: SIZE });
  });
});

describe('the text fetch: the cap is enforced while reading, not after buffering', () => {
  it('stops reading an oversized body at the cap and never buffers the whole thing', async () => {
    let pulled = 0;
    const body = (async function* () {
      for (let i = 0; i < 1000; i += 1) { pulled += 1; yield Buffer.alloc(1024, 0x61); }
    })();
    const fake = async () => ({
      status: 200,
      headers: { get: () => null },
      body,
      text: async () => { throw new Error('buffered the whole body before checking its size'); },
    });
    await expect(fetchText('https://github.com/espressif/x/checksum.sha256', { fetchImpl: fake, maxBytes: 4096 })).rejects.toThrow(/4096-byte cap/);
    expect(pulled).toBeLessThan(10);
  });

  it('returns a small body as text, and refuses one that never ends', async () => {
    const small = async () => ({ status: 200, headers: { get: () => null }, body: (async function* () { yield Buffer.from('abc\n'); })() });
    expect((await fetchText('https://github.com/espressif/x/checksum.sha256', { fetchImpl: small })).text).toBe('abc\n');
    const hang = async () => ({ status: 200, headers: { get: () => null }, body: (async function* () { await new Promise(() => {}); })() });
    await expect(fetchText('https://github.com/espressif/x/checksum.sha256', { fetchImpl: hang, stallMs: 20 })).rejects.toThrow(/no bytes for/);
  });
});
