#!/usr/bin/env node
// Fetch, verify and install the pinned Xtensa toolchain into a cache outside the repo, then print where it landed.
// Nothing is committed: the toolchain is GPL-3.0-with-GCC-exception and is downloaded, extracted and invoked as a
// separate process. Rules and limits: docs/notes/xtensa-toolchain-fetch.md. Ledger: docs/ledgers/sources.json.
import os from 'node:os';
import path from 'node:path';
import { fetchText, installToolchain, parseChecksumFile, validatePin } from './xtensa-toolchain-lib.mjs';

/** The pin. Written only after the script's own download reproduced these bytes and Espressif's .sha256 agreed. */
export const PINS = {
  'esp-16.2.0_20261109': {
    name: 'xtensa-esp-elf',
    version: '16.2.0_20261109',
    url: 'https://github.com/espressif/crosstool-NG/releases/download/esp-16.2.0_20261109/xtensa-esp-elf-16.2.0_20261109-x86_64-linux-gnu.tar.gz',
    sha256: 'ba3da4d9459bedc951793220bbb57cdaa21a5e9c6e3d292aaece7fda451c74b9',
    licence: 'GPL-3.0-with-GCC-exception',
    fetched: '2026-12-03',
    bytes: 169923417,
  },
};

/** The cache lives outside the repo by default, and cacheRoot() refuses anything else. */
export const DEFAULT_CACHE_DIR = process.env.XTENSA_CACHE_DIR ?? path.join(os.homedir(), '.cache', 'tars-toolchain');

/** The release-wide checksum file Espressif ships: one file, one line per asset. The second, independent value. */
export const CHECKSUM_ASSET = 'crosstool-NG-esp-16.2.0_20261109-checksum.sha256';

export function checksumUrl(pin) {
  return new URL(CHECKSUM_ASSET, pin.url).toString();
}

export async function fetchPublisherSha256(pin, fetchImpl = globalThis.fetch) {
  const { text } = await fetchText(checksumUrl(pin), { fetchImpl });
  const assetName = path.basename(new URL(pin.url).pathname);
  const { sha256, bytes } = parseChecksumFile(text, assetName);
  if (sha256 !== pin.sha256) {
    throw new Error(`xtensa: the publisher checksum says ${sha256} but the pin says ${pin.sha256}; refusing to use either`);
  }
  if (bytes !== null && bytes !== pin.bytes) {
    throw new Error(`xtensa: the publisher says ${bytes} bytes for ${assetName} but the pin says ${pin.bytes}; refusing`);
  }
  return { text, sha256, bytes };
}

export async function install(pinId = 'esp-16.2.0_20261109', opts = {}) {
  const pin = PINS[pinId];
  if (!pin) throw new Error(`xtensa: unknown pin "${pinId}"; known: ${Object.keys(PINS).join(', ')}`);
  validatePin(pin);
  const cacheDir = opts.cacheDir ?? DEFAULT_CACHE_DIR;
  const repoRoot = opts.repoRoot ?? process.cwd();
  return installToolchain(pin, {
    cacheDir,
    repoRoot,
    destDir: path.join(cacheDir, `${pin.name}-${pin.version}`),
    // the library fetches the checksum itself through the same checked path, so the check cannot be forgotten
    checksumUrl: checksumUrl(pin),
    fetchImpl: opts.fetchImpl,
  });
}

if (process.argv[1] && import.meta.url === `file://${process.argv[1]}`) {
  const pinId = process.argv[2] ?? 'esp-16.2.0_20261109';
  install(pinId)
    .then((out) => {
      console.log(`installed ${pinId}: ${out.entries} entries, ${out.expandedBytes} bytes expanded`);
      console.log(`files ${out.counts.files} dirs ${out.counts.dirs} symlinks ${out.counts.symlinks} hardlinks ${out.counts.hardlinks}`);
      console.log(`cache: ${path.join(DEFAULT_CACHE_DIR, `${PINS[pinId].name}-${PINS[pinId].version}`)}`);
    })
    .catch((e) => { console.error(`xtensa: ${e.message}`); process.exitCode = 1; });
}
