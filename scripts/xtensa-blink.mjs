// Builds the register-level blink (firmware/blink) with the fetched Xtensa toolchain and packs the linked ELF into an
// ESP application image (esp_image_header_t + segments + checksum), the shape esptool writes to flash. No network: the
// toolchain must already be installed, and this script never downloads anything.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { repoRoot } from './repo-root.mjs';
import { PINS } from './xtensa-toolchain.mjs';

/** The two chips this firmware is built for, with the toolchain prefix and the flash slot each one boots from. */
export const BLINK_CHIPS = {
  esp32s3: { prefix: 'xtensa-esp32s3-elf-', chipId: 0x0009, defines: ['BLINK_CHIP_S3'], linker: 'blink-s3.ld', loadKind: 'app' },
  esp32: { prefix: 'xtensa-esp32-elf-', chipId: 0x0000, defines: [], linker: 'blink-esp32.ld', loadKind: 'bootloader' },
};

/** The pin this firmware is built with, and the directory name it installs under: both come from the pin, not from a string here. */
export const BLINK_PIN_ID = 'esp-16.2.0_20261109';

export function toolchainDir(cacheDir, pinId = BLINK_PIN_ID) {
  const pin = PINS[pinId];
  if (!pin) throw new Error(`blink: no toolchain pin "${pinId}"`);
  return path.join(cacheDir, `${pin.name}-${pin.version}`);
}

/** Where the toolchain installs: the same cache the fetch script uses, overridable the same way. */
export function toolchainBin(cacheDir, pinId = BLINK_PIN_ID) {
  return path.join(toolchainDir(cacheDir, pinId), 'xtensa-esp-elf', 'bin');
}

/**
 * A compiler that merely exists is not a compiler we verified: the fetch script records the archive digest it installed
 * in `.xtensa-pin.sha256`, and this refuses to run anything from a directory whose marker is missing or names a different
 * archive than the pin. Same class of check as the cache marker: an install is only ours if it says which bytes it came from.
 */
export function checkInstall(cacheDir, pinId = BLINK_PIN_ID) {
  const pin = PINS[pinId];
  if (!pin) throw new Error(`blink: no toolchain pin "${pinId}"`);
  const dir = toolchainDir(cacheDir, pinId);
  const marker = path.join(dir, '.xtensa-pin.sha256');
  if (!fs.existsSync(marker)) {
    throw new Error(`blink: ${dir} carries no .xtensa-pin.sha256; refusing to run a compiler that cannot be tied to the pin (re-run scripts/xtensa-toolchain.mjs)`);
  }
  const recorded = fs.readFileSync(marker, 'utf8').trim().toLowerCase();
  if (recorded !== String(pin.sha256).toLowerCase()) {
    throw new Error(`blink: ${dir} was installed from ${recorded || '(an empty marker)'} but the pin says ${pin.sha256}; refusing to use it`);
  }
  return dir;
}

/** Macro values become -D text, so they are integers in a stated range, never free strings. */
function intIn(name, v, lo, hi) {
  if (v === undefined) return undefined;
  if (!Number.isInteger(v) || v < lo || v > hi) throw new Error(`blink: ${name} must be an integer in ${lo}..${hi}, got ${String(v)}`);
  return v;
}

/** ELF32 little-endian Xtensa: the entry point and the PT_LOAD segments, which is all an app image needs. */
export function elfSegments(buf) {
  if (buf.length < 52 || buf[0] !== 0x7f || buf[1] !== 0x45 || buf[2] !== 0x4c || buf[3] !== 0x46) throw new Error('blink: not an ELF file');
  if (buf[4] !== 1) throw new Error('blink: not a 32-bit ELF');
  if (buf[5] !== 1) throw new Error('blink: not little-endian');
  const entry = buf.readUInt32LE(24);
  const phoff = buf.readUInt32LE(28);
  const phentsize = buf.readUInt16LE(42);
  const phnum = buf.readUInt16LE(44);
  if (phentsize < 32 || phnum < 1 || phnum > 16) throw new Error(`blink: ${phnum} program headers of ${phentsize} bytes is not an image we pack`);
  const segments = [];
  for (let i = 0; i < phnum; i += 1) {
    const p = phoff + i * phentsize;
    if (buf.readUInt32LE(p) !== 1) continue; // PT_LOAD only
    const off = buf.readUInt32LE(p + 4);
    const vaddr = buf.readUInt32LE(p + 8);
    const filesz = buf.readUInt32LE(p + 16);
    if (filesz === 0) continue;
    if (off + filesz > buf.length) throw new Error('blink: a segment runs past the end of the ELF');
    segments.push({ addr: vaddr, data: buf.subarray(off, off + filesz) });
  }
  if (!segments.length) throw new Error('blink: the ELF has no loadable segment');
  return { entry, segments };
}

/**
 * The ESP application image: a 24-byte header, one 8-byte header plus data per segment (each padded to 4 bytes), then
 * the checksum byte (XOR of everything before it, seeded 0xEF). `hash_appended` stays 0: the checksum
 * is what the ROM and the bootloader check, and a SHA-256 would claim a signature this image does not have.
 */
export function appImage({ entry, segments, chipId, spiSize = 2 }) {
  const header = Buffer.alloc(24);
  header[0] = 0xe9;
  header[1] = segments.length;
  header[2] = 0;                           // SPI mode: none, as a RAM-only image needs none
  header[3] = (spiSize << 4) | 0;          // SPI speed 40 MHz, size from the caller
  header.writeUInt32LE(entry, 4);
  header[8] = 0xee;                        // wp_pin: the "no pin" value
  header.writeUInt16LE(chipId, 12);
  header[14] = 0;                          // min_chip_rev
  header.writeUInt16LE(0, 15);             // min_chip_rev_full (bytes 15..16)
  header.writeUInt16LE(0xffff, 17);        // max_chip_rev_full
  header[23] = 0;                          // hash_appended
  const parts = [header];
  const data = [];
  for (const s of segments) {
    // The declared length must be a multiple of 4: the IDF bootloader refuses "invalid segment length" for any other
    // value, and esptool writes the same padded length.
    const pad = (4 - (s.data.length % 4)) % 4;
    const bytes = pad ? Buffer.concat([s.data, Buffer.alloc(pad)]) : s.data;
    const sh = Buffer.alloc(8);
    sh.writeUInt32LE(s.addr, 0);
    sh.writeUInt32LE(bytes.length, 4);
    parts.push(sh, bytes);
    data.push(bytes);
  }
  const body = Buffer.concat(parts);
  // Measured, not assumed: the classic mask ROM and the IDF 5.5.4 second-stage bootloader both read the checksum at the
  // last byte of the body rounded up to 16 bytes, and both XOR only the segment DATA (not the headers), seeded 0xEF.
  // Checked at two code sizes (119 and 195 bytes) with the real ROM: "csum err" reported the byte it read at index
  // align16(body)-1 both times. That was NOT enough: both sizes are 3 and 7 bytes past a multiple of 16, so neither exercised a
  // body that is already a multiple of 16, where Math.ceil(len / 16) * 16 - 1 is len - 1 and the checksum overwrote the last data
  // byte (the checksum was computed over that byte, so it no longer matched and the ROM rejected the image and rebooted forever).
  // The checksum byte must sit AFTER the body: the last byte of the next 16-byte boundary strictly past it, which is the same as
  // the old formula for every length that is not a multiple of 16. The same case is also pinned by appImageChecksum.test.ts (MCU's, by segment size). A single-segment image is what this builds; multi-segment is untested.
  const checksumAt = body.length + 15 - (body.length % 16);
  const image = Buffer.alloc(checksumAt + 1);
  body.copy(image);
  let checksum = 0xef;
  for (const bytes of data) for (const b of bytes) checksum ^= b;
  image[checksumAt] = checksum;
  return image;
}

/** Compile, link and pack one chip's blink. Returns the image plus what the ELF said, so a test can assert on both. */
export function buildBlink(chip, opts = {}) {
  const c = BLINK_CHIPS[chip];
  if (!c) throw new Error(`blink: unknown chip "${chip}"`);
  // The macros are validated before anything is looked for on disk, so a bad value is refused without a toolchain present.
  const halfCycles = intIn('halfCycles', opts.halfCycles, 1_000, 1_000_000_000);
  const pinNumber = intIn('pin', opts.pin, 0, 31);
  const pllSel = intIn('pllSel', opts.pllSel, 0, 2); // classic only: 0/1/2 = PLL 80/160/240 MHz; absent = leave the clock as the ROM left it
  if (pllSel !== undefined && chip !== 'esp32') throw new Error('blink: pllSel is for the classic ESP32 only');
  const cacheDir = opts.cacheDir ?? process.env.XTENSA_CACHE_DIR ?? path.join(process.env.HOME ?? '/root', '.cache', 'tars-toolchain');
  // A caller may point at a compiler directory directly, but only deliberately: passing bin must not become a quiet way to
  // skip checkInstall, which is the one thing that ties the compiler we run to the archive the pin names.
  if (opts.bin !== undefined && opts.allowUnverifiedToolchain !== true) {
    throw new Error('blink: opts.bin skips the install check; pass allowUnverifiedToolchain: true to do that on purpose');
  }
  const bin = opts.bin ?? (checkInstall(cacheDir), toolchainBin(cacheDir));
  const gcc = path.join(bin, `${c.prefix}gcc`);
  if (!fs.existsSync(gcc)) throw new Error(`blink: no toolchain at ${gcc}; fetch it first (scripts/xtensa-toolchain.mjs)`);
  const dir = path.join(repoRoot, 'firmware/blink');
  const outDir = opts.outDir ?? fs.mkdtempSync(path.join(process.env.TMPDIR ?? '/tmp', 'blink-'));
  fs.mkdirSync(outDir, { recursive: true });
  const elfPath = path.join(outDir, `blink-${chip}.elf`);
  const args = [
    '-nostdlib', '-nostartfiles', '-ffreestanding', '-fno-builtin', opts.opt ?? '-Os', '-Wall', '-Werror',
    '-mlongcalls', '-mtext-section-literals', `-T${path.join(dir, c.linker)}`,
    ...c.defines.map((d) => `-D${d}`),
    ...(halfCycles ? [`-DBLINK_HALF_CYCLES=${halfCycles}`] : []),
    ...(pinNumber !== undefined ? [`-DBLINK_PIN=${pinNumber}`] : []),
    ...(pllSel !== undefined ? [`-DBLINK_PLL_SEL=${pllSel}`] : []),
    '-o', elfPath, path.join(dir, 'start.S'), path.join(dir, 'blink.c'),
  ];
  execFileSync(gcc, args, { stdio: 'pipe', timeout: 60_000 });
  const elf = fs.readFileSync(elfPath);
  const { entry, segments } = elfSegments(elf);
  const image = appImage({ entry, segments, chipId: c.chipId });
  return {
    chip, elfPath, image, entry,
    segments: segments.map((s) => ({ addr: s.addr, bytes: s.data.length })),
    sha256: crypto.createHash('sha256').update(image).digest('hex'),
    toolchain: gcc,
  };
}
