// @vitest-environment node
import { describe, expect, it } from 'vitest';
import path from 'node:path';
import { PINS, DEFAULT_CACHE_DIR, fetchPublisherSha256, checksumUrl } from '../../scripts/xtensa-toolchain.mjs';
import { validatePin, checkPublisherSha256, parseChecksumFile } from '../../scripts/xtensa-toolchain-lib.mjs';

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
    const fake = async (url: string) => { seen.push(url); return { status: 200, text: async () => good }; };
    const out = await fetchPublisherSha256(pin, fake);
    expect(out.sha256).toBe(pin.sha256);
    expect(out.bytes).toBe(pin.bytes);
    expect(seen).toEqual([checksumUrl(pin)]);
    expect(checksumUrl(pin).endsWith('crosstool-NG-esp-16.2.0_20261109-checksum.sha256')).toBe(true);
    // a file without our asset, a wrong digest, a wrong byte count and a 404 are all refused
    await expect(fetchPublisherSha256(pin, async () => ({ status: 200, text: async () => `${'a'.repeat(64)} *other.tar.xz\n` }))).rejects.toThrow(/no line for/);
    await expect(fetchPublisherSha256(pin, async () => ({ status: 200, text: async () => `${'e'.repeat(64)} *${asset}\n` }))).rejects.toThrow(/publisher checksum says/);
    await expect(fetchPublisherSha256(pin, async () => ({ status: 200, text: async () => `# ${asset}: 7 bytes\n${pin.sha256} *${asset}\n` }))).rejects.toThrow(/bytes for/);
    await expect(fetchPublisherSha256(pin, async () => ({ status: 404, text: async () => '' }))).rejects.toThrow(/answered 404/);
    // GitHub redirects the checksum asset to its object host, so the redirect is followed with the same discipline
    const hop = 'https://objects.githubusercontent.com/c/checksum.sha256';
    const redirected = async (url: string) => (url === checksumUrl(pin)
      ? { status: 302, headers: { get: (n: string) => (n.toLowerCase() === 'location' ? hop : null) }, text: async () => '' }
      : { status: 200, headers: { get: () => null }, text: async () => good });
    expect((await fetchPublisherSha256(pin, redirected)).sha256).toBe(pin.sha256);
    const bad = async (url: string) => (url === checksumUrl(pin)
      ? { status: 302, headers: { get: (n: string) => (n.toLowerCase() === 'location' ? 'https://evil.invalid/c' : null) }, text: async () => '' }
      : { status: 200, headers: { get: () => null }, text: async () => good });
    await expect(fetchPublisherSha256(pin, bad)).rejects.toThrow(/not allowlisted/);
    expect(parseChecksumFile(`${pin.sha256} *${asset}`, asset).sha256).toBe(pin.sha256);
    expect(checkPublisherSha256(pin.sha256, `${pin.sha256}  x`)).toBe(true);
  });
});
