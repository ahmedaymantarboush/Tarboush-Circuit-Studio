// @vitest-environment node
// The download step: no network here, the fetcher is injected, so every refusal is a fixture.
import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fetchToolchain, installToolchain } from '../../scripts/xtensa-toolchain-lib.mjs';
import zlib from 'node:zlib';

const BODY = Buffer.from('pretend this is a 170 MB tarball');
const SHA = createHash('sha256').update(BODY).digest('hex');
const URL_OK = 'https://github.com/espressif/crosstool-NG/releases/download/esp-16.2.0_20261109/xtensa.tar.gz';
const pin = (over: Record<string, unknown> = {}) => ({
  name: 'xtensa-esp-elf', version: 'test-only', url: URL_OK, sha256: SHA,
  licence: 'GPL-3.0-with-GCC-exception', fetched: '2026-12-03', bytes: BODY.length, ...over,
});
const sandbox = () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'xtensa-fetch-'));
  const repo = path.join(base, 'repo');
  fs.mkdirSync(repo);
  return { base, repo, cache: path.join(base, 'cache') };
};
type Reply = { status: number; location?: string; body?: Buffer };
const fakeFetch = (map: Record<string, Reply>, seen: string[] = []) => async (url: string) => {
  seen.push(url);
  const r = map[url];
  if (!r) throw new Error(`unexpected url ${url}`);
  return {
    status: r.status,
    headers: { get: (n: string) => (n.toLowerCase() === 'location' ? (r.location ?? null) : null) },
    body: (async function* () { if (r.body) yield r.body; })(),
  };
};
const leftovers = (cache: string) => (fs.existsSync(cache) ? fs.readdirSync(cache).filter((n) => n.startsWith('.xtensa-')) : []);

const tarMember = (name: string, body: string) => {
  const h = Buffer.alloc(512, 0);
  const put = (v: string, off: number) => { h.write(v, off, 'latin1'); };
  put(name, 0); put('0000644', 100); put('0000000', 108); put('0000000', 116);
  put(body.length.toString(8).padStart(11, '0'), 124);
  put('00000000000', 136); put('        ', 148); put('0', 156);
  put('ustar', 257); put('00', 263);
  put(h.reduce((a, b) => a + b, 0).toString(8).padStart(6, '0') + '\0 ', 148);
  const pad = body.length % 512 === 0 ? 0 : 512 - (body.length % 512);
  return Buffer.concat([h, Buffer.from(body, 'latin1'), Buffer.alloc(pad, 0)]);
};

describe('the whole chain', () => {
  it('fetches, cross-checks the publisher digest, decompresses, reads and extracts, then cleans up', async () => {
    const { base, repo, cache } = sandbox();
    const tarball = zlib.gzipSync(Buffer.concat([tarMember('d/f.txt', 'hello'), Buffer.alloc(1024, 0)]));
    const sha = createHash('sha256').update(tarball).digest('hex');
    const dest = path.join(cache, 'xtensa-esp-elf-16.2.0');
    const out = await installToolchain(pin({ sha256: sha, bytes: tarball.length }), {
      destDir: dest, cacheDir: cache, repoRoot: repo,
      publisherChecksumText: `# xtensa.tar.gz: ${tarball.length} bytes\n${sha} *xtensa.tar.gz\n`,
      fetchImpl: fakeFetch({ [URL_OK]: { status: 200, body: tarball } }),
    });
    expect(out.counts).toEqual({ files: 1, dirs: 0, symlinks: 0, hardlinks: 0 });
    expect(out.entries).toBe(1);
    expect(fs.readFileSync(path.join(dest, 'd/f.txt'), 'utf8')).toBe('hello');
    expect(fs.readdirSync(cache).sort()).toEqual(['xtensa-esp-elf-16.2.0']);
    fs.rmSync(base, { recursive: true, force: true });
  });

  it('refuses when the publisher digest disagrees with the pin, before anything is extracted', async () => {
    const { base, repo, cache } = sandbox();
    const tarball = zlib.gzipSync(Buffer.concat([tarMember('f', 'x'), Buffer.alloc(1024, 0)]));
    const sha = createHash('sha256').update(tarball).digest('hex');
    const dest = path.join(cache, 'xtensa-esp-elf-16.2.0');
    await expect(installToolchain(pin({ sha256: sha }), {
      destDir: dest, cacheDir: cache, repoRoot: repo,
      publisherChecksumText: `# xtensa.tar.gz: ${tarball.length} bytes\n${'d'.repeat(64)} *xtensa.tar.gz\n`,
      fetchImpl: fakeFetch({ [URL_OK]: { status: 200, body: tarball } }),
    })).rejects.toThrow(/publisher checksum says/);
    expect(fs.existsSync(dest)).toBe(false);
    expect(fs.readdirSync(cache)).toEqual([]);
    fs.rmSync(base, { recursive: true, force: true });
  });
});

describe('fetching the pinned tarball', () => {
  it('refuses to install without a destination, before it downloads anything', async () => {
    const { base, repo, cache } = sandbox();
    const seen: string[] = [];
    await expect(installToolchain(pin(), { cacheDir: cache, repoRoot: repo, fetchImpl: fakeFetch({}, seen) })).rejects.toThrow(/no destination/);
    expect(seen).toEqual([]);
    fs.rmSync(base, { recursive: true, force: true });
  });

  it('downloads to a 0600 file in the resolved cache, hashes what it wrote, and returns it', async () => {
    const { base, repo, cache } = sandbox();
    const out = await fetchToolchain(pin(), { cacheDir: cache, repoRoot: repo, fetchImpl: fakeFetch({ [URL_OK]: { status: 200, body: BODY } }) });
    expect(out.sha256).toBe(SHA);
    expect(out.bytes).toBe(BODY.length);
    expect(fs.readFileSync(out.path).equals(BODY)).toBe(true);
    expect(fs.statSync(out.path).mode & 0o777).toBe(0o600);
    expect(path.dirname(out.path)).toBe(fs.realpathSync(cache));
    fs.rmSync(base, { recursive: true, force: true });
  });

  it('follows a redirect to an allowlisted host and refuses one that is not', async () => {
    const { base, repo, cache } = sandbox();
    const seen: string[] = [];
    const hop = 'https://objects.githubusercontent.com/x/xtensa.tar.gz';
    const out = await fetchToolchain(pin(), {
      cacheDir: cache, repoRoot: repo,
      fetchImpl: fakeFetch({ [URL_OK]: { status: 302, location: hop }, [hop]: { status: 200, body: BODY } }, seen),
    });
    expect(out.sha256).toBe(SHA);
    expect(seen).toEqual([URL_OK, hop]);
    await expect(fetchToolchain(pin(), {
      cacheDir: cache, repoRoot: repo,
      fetchImpl: fakeFetch({ [URL_OK]: { status: 302, location: 'https://evil.invalid/x.tar.gz' } }),
    })).rejects.toThrow(/not allowlisted/);
    fs.rmSync(base, { recursive: true, force: true });
  });

  it('refuses a redirect chain over the hop cap, and a redirect with no location', async () => {
    const { base, repo, cache } = sandbox();
    const map: Record<string, Reply> = {};
    for (let i = 0; i < 8; i += 1) map[`https://objects.githubusercontent.com/h${i}`] = { status: 302, location: `https://objects.githubusercontent.com/h${i + 1}` };
    map[URL_OK] = { status: 302, location: 'https://objects.githubusercontent.com/h0' };
    await expect(fetchToolchain(pin(), { cacheDir: cache, repoRoot: repo, fetchImpl: fakeFetch(map) })).rejects.toThrow(/hop/);
    await expect(fetchToolchain(pin(), { cacheDir: cache, repoRoot: repo, fetchImpl: fakeFetch({ [URL_OK]: { status: 302 } }) })).rejects.toThrow(/redirect/i);
    expect(leftovers(cache)).toEqual([]);
    fs.rmSync(base, { recursive: true, force: true });
  });

  it('refuses a body over the compressed cap while streaming, and leaves no file', async () => {
    const { base, repo, cache } = sandbox();
    await expect(fetchToolchain(pin(), {
      cacheDir: cache, repoRoot: repo, maxCompressedBytes: 1024,
      fetchImpl: fakeFetch({ [URL_OK]: { status: 200, body: Buffer.alloc(4096) } }),
    })).rejects.toThrow(/compressed cap/);
    expect(leftovers(cache)).toEqual([]);
    fs.rmSync(base, { recursive: true, force: true });
  });

  it('refuses bytes that do not match the pin, names both hashes, and leaves no file', async () => {
    const { base, repo, cache } = sandbox();
    const wrong = 'c'.repeat(64);
    await expect(fetchToolchain(pin({ sha256: wrong }), {
      cacheDir: cache, repoRoot: repo,
      fetchImpl: fakeFetch({ [URL_OK]: { status: 200, body: BODY } }),
    })).rejects.toThrow(new RegExp(`${wrong}.*nothing was extracted`));
    expect(leftovers(cache)).toEqual([]);
    fs.rmSync(base, { recursive: true, force: true });
  });

  it('refuses a redirect that downgrades to http, changes the port, or carries credentials', async () => {
    const { base, repo, cache } = sandbox();
    const bad = [
      ['http://objects.githubusercontent.com/x.tar.gz', /not https/],
      ['https://objects.githubusercontent.com:8443/x.tar.gz', /port/],
      ['https://user:pw@objects.githubusercontent.com/x.tar.gz', /credentials/],
    ] as const;
    for (const [location, re] of bad) {
      await expect(fetchToolchain(pin(), {
        cacheDir: cache, repoRoot: repo,
        fetchImpl: fakeFetch({ [URL_OK]: { status: 302, location } }),
      })).rejects.toThrow(re);
    }
    await expect(fetchToolchain(pin({ url: 'http://github.com/espressif/x.tar.gz' }), { cacheDir: cache, repoRoot: repo, fetchImpl: fakeFetch({}) })).rejects.toThrow(/https/);
    expect(leftovers(cache)).toEqual([]);
    fs.rmSync(base, { recursive: true, force: true });
  });

  it('a slow body that keeps arriving completes, while a stalled stream fails instead of hanging', async () => {
    const { base, repo, cache } = sandbox();
    const slow = async () => ({
      status: 200,
      headers: { get: () => null },
      body: (async function* () {
        for (const byte of BODY) { await new Promise((r) => setTimeout(r, 2)); yield Buffer.from([byte]); }
      })(),
    });
    const out = await fetchToolchain(pin(), { cacheDir: cache, repoRoot: repo, fetchImpl: slow, stallMs: 200 });
    expect(out.sha256).toBe(SHA);
    fs.rmSync(out.path, { force: true });
    const stalled = async () => ({
      status: 200,
      headers: { get: () => null },
      body: (async function* () { await new Promise(() => {}); })(),
    });
    await expect(fetchToolchain(pin(), { cacheDir: cache, repoRoot: repo, fetchImpl: stalled, stallMs: 50 })).rejects.toThrow(/no bytes for 50 ms/);
    expect(leftovers(cache)).toEqual([]);
    fs.rmSync(base, { recursive: true, force: true });
  });

  it('refuses to install when neither a checksum URL nor the checksum text is given', async () => {
    const { base, repo, cache } = sandbox();
    await expect(installToolchain(pin(), { destDir: path.join(cache, 'x'), cacheDir: cache, repoRoot: repo, fetchImpl: fakeFetch({ [URL_OK]: { status: 200, body: BODY } }) })).rejects.toThrow(/no publisher checksum/);
    fs.rmSync(base, { recursive: true, force: true });
  });

  it('refuses a non-200 answer, and refuses a cache inside the repo before any request is made', async () => {
    const { base, repo, cache } = sandbox();
    const seen: string[] = [];
    await expect(fetchToolchain(pin(), { cacheDir: cache, repoRoot: repo, fetchImpl: fakeFetch({ [URL_OK]: { status: 404 } }, seen) })).rejects.toThrow(/404/);
    await expect(fetchToolchain(pin(), { cacheDir: path.join(repo, 'cache'), repoRoot: repo, fetchImpl: fakeFetch({}, seen) })).rejects.toThrow(/inside the repo/);
    expect(seen).toEqual([URL_OK]);
    expect(leftovers(cache)).toEqual([]);
    fs.rmSync(base, { recursive: true, force: true });
  });
});
