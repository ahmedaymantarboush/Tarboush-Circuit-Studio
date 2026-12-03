// @vitest-environment node
import { describe, expect, it } from 'vitest';
import path from 'node:path';
import { PINS, DEFAULT_CACHE_DIR, fetchPublisherSha256, checksumUrl } from '../../scripts/xtensa-toolchain.mjs';
import { validatePin, checkPublisherChecksum, checkPublisherSha256, parseChecksumFile } from '../../scripts/xtensa-toolchain-lib.mjs';
import fs from 'node:fs';

// The fetch reads the body as a stream (the size cap is enforced while reading), so a fake replies with a body.
const reply = (status: number, body = '', location: string | null = null) => ({
  status,
  headers: { get: (n: string) => (n.toLowerCase() === 'location' ? location : null) },
  body: (async function* () { if (body) yield Buffer.from(body); })(),
});

describe('the committed pin', () => {
  it('is complete, https, on an allowlisted host, and carries the verified digest', () => {
    const pin = PINS['esp-16.2.0_20261109'];
    expect(validatePin(pin)).toBe(pin);
    expect(pin.sha256).toBe('ba3da4d9459bedc951793220bbb57cdaa21a5e9c6e3d292aaece7fda451c74b9');
    expect(pin.licence).toBe('GPL-3.0-with-GCC-exception');
    expect(pin.fetched).toBe('2026-12-03');
    expect(pin.url).toContain('github.com/espressif/crosstool-NG/releases/download/esp-16.2.0_20261109/');
  });

  it('the default cache is outside the repo', () => {
    expect(path.isAbsolute(DEFAULT_CACHE_DIR)).toBe(true);
    expect(DEFAULT_CACHE_DIR.includes(`${path.sep}spike${path.sep}`)).toBe(false);
  });

  it('the release-wide checksum file is fetched, and its line for our asset must agree with the pin', async () => {
    const pin = PINS['esp-16.2.0_20261109'];
    const asset = 'xtensa-esp-elf-16.2.0_20261109-x86_64-linux-gnu.tar.gz';
    const good = `# ${asset}: ${pin.bytes} bytes\n${pin.sha256} *${asset}\n# other.tar.xz: 5 bytes\n${'a'.repeat(64)} *other.tar.xz\n`;
    const seen: string[] = [];
    const fake = async (url: string) => { seen.push(url); return reply(200, good); };
    const out = await fetchPublisherSha256(pin, fake);
    expect(out.sha256).toBe(pin.sha256);
    expect(out.bytes).toBe(pin.bytes);
    expect(seen).toEqual([checksumUrl(pin)]);
    expect(checksumUrl(pin).endsWith('crosstool-NG-esp-16.2.0_20261109-checksum.sha256')).toBe(true);
    // a file without our asset, a wrong digest, a wrong byte count and a 404 are all refused
    await expect(fetchPublisherSha256(pin, async () => reply(200, `${'a'.repeat(64)} *other.tar.xz\n`))).rejects.toThrow(/no line for/);
    await expect(fetchPublisherSha256(pin, async () => reply(200, `# ${asset}: ${pin.bytes} bytes\n${'e'.repeat(64)} *${asset}\n`))).rejects.toThrow(/publisher checksum says/);
    await expect(fetchPublisherSha256(pin, async () => reply(200, `# ${asset}: 7 bytes\n${pin.sha256} *${asset}\n`))).rejects.toThrow(/bytes for/);
    // the fetch path compares bytes unconditionally too: a pin without a count is a refusal, not a skipped check
    const { bytes: _drop, ...noBytes } = pin as unknown as Record<string, unknown>;
    await expect(fetchPublisherSha256(noBytes as unknown as typeof pin, async () => reply(200, good))).rejects.toThrow(/bytes for/);
    await expect(fetchPublisherSha256(pin, async () => reply(404))).rejects.toThrow(/answered 404/);
    // GitHub redirects the checksum asset to its object host, so the redirect is followed with the same discipline
    const hop = 'https://objects.githubusercontent.com/c/checksum.sha256';
    const redirected = async (url: string) => (url === checksumUrl(pin) ? reply(302, '', hop) : reply(200, good));
    expect((await fetchPublisherSha256(pin, redirected)).sha256).toBe(pin.sha256);
    const bad = async (url: string) => (url === checksumUrl(pin) ? reply(302, '', 'https://evil.invalid/c') : reply(200, good));
    await expect(fetchPublisherSha256(pin, bad)).rejects.toThrow(/not allowlisted/);
    expect(parseChecksumFile(`# ${asset}: ${pin.bytes} bytes\n${pin.sha256} *${asset}`, asset)).toEqual({ sha256: pin.sha256, bytes: pin.bytes });
    expect(checkPublisherSha256(pin.sha256, `${pin.sha256}  x`)).toBe(true);
  });
});

describe('the byte check cannot be skipped', () => {
  const pin = PINS['esp-16.2.0_20261109'];
  const asset = 'xtensa-esp-elf-16.2.0_20261109-x86_64-linux-gnu.tar.gz';
  const line = `# ${asset}: ${pin.bytes} bytes\n${pin.sha256} *${asset}\n`;

  it('a pin without a byte count is refused, so no comparison can be skipped for want of one', () => {
    const { bytes, ...noBytes } = pin as unknown as Record<string, unknown>;
    expect(bytes).toBe(169923417);
    expect(() => validatePin(noBytes as unknown as typeof pin)).toThrow(/bytes must be a positive integer/);
    expect(() => validatePin({ ...pin, bytes: 0 })).toThrow(/bytes must be a positive integer/);
    // the type matters: a numeric string would compare unequal to the publisher's number and refuse for the wrong reason
    expect(() => validatePin({ ...pin, bytes: '169923417' } as unknown as typeof pin)).toThrow(/bytes must be a positive integer/);
    expect(() => validatePin({ ...pin, bytes: -1 })).toThrow(/bytes must be a positive integer/);
    expect(() => validatePin({ ...pin, bytes: 169923417.5 })).toThrow(/bytes must be a positive integer/);
  });

  it('the comparison runs whether or not the pin carries bytes, and a line with no count is refused', () => {
    expect(checkPublisherChecksum(pin, line)).toEqual({ sha256: pin.sha256, bytes: pin.bytes });
    // a publisher line with no byte count is a refusal, not a silent pass
    expect(() => checkPublisherChecksum(pin, `${pin.sha256} *${asset}\n`)).toThrow(/the byte check cannot be skipped/);
    // a pin whose bytes disagree is refused even when the digest agrees
    expect(() => checkPublisherChecksum({ ...pin, bytes: 1 }, line)).toThrow(/bytes for .* but the pin says 1/);
    // and a pin that carries no byte count at all cannot slip past the comparison either
    const { bytes: _drop, ...noBytes } = pin as unknown as Record<string, unknown>;
    expect(() => checkPublisherChecksum(noBytes as unknown as typeof pin, line)).toThrow(/but the pin says undefined/);
  });

  it('the real publisher file still carries our line: the fixture is a verbatim excerpt of it', () => {
    // Fetched 2026-12-03 from the release's own checksum asset. The four lines are the whole of it for our stem: the .tar.xz
    // twin sits earlier in the real file, so a parser that matched loosely would pick the wrong digest.
    const fixture = fs.readFileSync(path.join(__dirname, 'fixtures/xtensa-publisher-checksum.sha256'), 'utf8');
    expect(checkPublisherChecksum(pin, fixture)).toEqual({ sha256: pin.sha256, bytes: pin.bytes });
    expect(() => checkPublisherChecksum(pin, fixture.replace(/\.tar\.gz/g, '.tar.xz'))).toThrow(/^xtensa: /);
  });
});
