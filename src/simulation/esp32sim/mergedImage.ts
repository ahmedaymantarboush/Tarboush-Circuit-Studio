// Structural check of a user-supplied MERGED flash image (docs/notes/xtensa-s2-design.md, 5.3). Pure: bytes in, verdict out.
// This is SHAPE ONLY. It does not check the image checksum value, the SHA-256 value, sdkconfig compatibility or trust, and it
// makes no claim about secure-boot signature blocks (per-version trailer layouts are not verified here). "Shape OK" is the
// strongest statement; never "compatible" or "valid firmware".
// Profile: explicit default layout only. Bootloader at the kind's offset, partition table at 0x8000 in one 4 KiB sector (so
// the bootloader area and the table occupy 0..0x9000), apps from the table. The file is flash offset 0 onward and must carry
// the app image complete; it need not be padded out to the end of the app's partition, because esptool's merge_bin stops
// after the app and an unflashed partition tail is not damage. Other layouts are refused.
import type { KindTuple } from './engineKinds';

export const TABLE_OFFSET = 0x8000;
export const TABLE_END = 0x9000;
const MAX_ENTRIES = 95;
const APP_ALIGN = 0x10000;
const SECTOR = 0x1000;

export interface PartitionEntry { type: number; subtype: number; offset: number; size: number; name: string }
export type MergedCheck =
  | { ok: true; apps: Array<{ offset: number; size: number; subtype: number; state: 'checked' | 'absent' | 'blank' }>; partitions: PartitionEntry[] }
  | { ok: false; reason: string };

const u32 = (b: Uint8Array, o: number) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
const no = (reason: string): { ok: false; reason: string } => ({ ok: false, reason });

/** Walks an ESP image at `off`: returns the exclusive end offset (checksum padded to 16, plus 32 when the hash flag is set) or an error. */
export function walkImage(b: Uint8Array, off: number, chipId: number, limit: number): { end: number } | { error: string } {
  if (off + 24 > b.length) return { error: 'the header runs past the end of the file' };
  if (b[off] !== 0xe9) return { error: 'does not start with the image magic byte 0xE9' };
  const chip = b[off + 12] | (b[off + 13] << 8);
  if (chip !== chipId) return { error: `is built for chip id ${chip}, this board needs ${chipId}` };
  const segs = b[off + 1];
  if (segs < 1 || segs > 16) return { error: 'segment count is outside 1..16' };
  if (u32(b, off + 4) === 0) return { error: 'has no entry point' };
  let p = off + 24;
  for (let i = 0; i < segs; i++) {
    if (p + 8 > b.length) return { error: 'a segment header runs past the end of the file' };
    p += 8 + u32(b, p + 4);
    if (p > b.length) return { error: 'a segment runs past the end of the file' };
  }
  let end = off + Math.ceil((p - off + 1) / 16) * 16; // the checksum byte is the last byte of a 16-byte block
  if (b[off + 23] === 1) end += 32; // hash_appended
  else if (b[off + 23] !== 0) return { error: 'has an unknown hash flag' };
  if (end > b.length) return { error: 'its checksum or hash runs past the end of the file' };
  if (end > limit) return { error: 'runs past the end of its region' };
  return { end };
}

const isBlank = (b: Uint8Array, from: number, to: number) => { for (let i = from; i < to; i++) if (b[i] !== 0xff) return false; return true; };

// ---- The engine's rules for an app image's flash-mapped segments -----------------------------------------------------
// A segment whose load address is inside a chip's cache windows is not copied into RAM by the loader: it is read out of flash
// through the cache MMU, which maps flash in 64 KiB pages. Two rules follow, and the engine enforces both before it boots
// anything. They are here as well because the panel offers an image only when this side accepts it, and an image the engine
// will refuse must never be offered (the C3 sample was offered, taken by the board and refused at run time for exactly this).
const CACHE_WINDOWS: Record<KindTuple['chip'], { drom: [number, number]; irom: [number, number] }> = {
  esp32: { drom: [0x3f40_0000, 0x3f7f_ffff], irom: [0x400d_0000, 0x404f_ffff] },
  esp32c3: { drom: [0x3c00_0000, 0x3dff_ffff], irom: [0x4200_0000, 0x43ff_ffff] },
  esp32s3: { drom: [0x3c00_0000, 0x3dff_ffff], irom: [0x4200_0000, 0x43ff_ffff] },
};
const inside = (a: number, w: [number, number]) => a >= w[0] && a <= w[1];

/** The refusal for an app image's flash-mapped segments, or null when the engine would take them. `off` is the image's offset
 *  in `b`; an app image is flashed at a 64 KiB-aligned partition offset, so its offset inside the file is its offset inside the
 *  flash page. EVERY mapped segment has to agree with its own file offset modulo 64 KiB, and on the C3 no DROM segment may
 *  appear at all: its data and instruction buses share one MMU table.
 *  Scope and order are the engine's, read from its source and not from a description of it: the check is inside the segment
 *  loop (esp32c3/src/soc.rs line 109, esp32s3/src/soc.rs line 140), the C3's DROM refusal comes before the alignment test
 *  (c3 lines 118-123, alignment at 124), and the alignment test is inside the same loop on both chips (c3 line 124-125,
 *  s3 line 147). So a later segment is refused exactly like the first, and an image carrying DROM is told about DROM even
 *  when its load address is also misaligned. */
export function mappedSegmentError(b: Uint8Array, off: number, t: KindTuple): string | null {
  if (off + 24 > b.length || b[off] !== 0xe9) return null; // not an image header: walkImage words that
  const win = CACHE_WINDOWS[t.chip];
  const segs = b[off + 1];
  let p = off + 24;
  for (let i = 0; i < segs; i++) {
    if (p + 8 > b.length) return null;
    const vaddr = u32(b, p), len = u32(b, p + 4), at = p + 8 - off;
    const drom = inside(vaddr, win.drom), irom = inside(vaddr, win.irom);
    // the engine's order: the DROM refusal is tested before the alignment one
    if (drom && t.chip === 'esp32c3') return `loads a segment into the data bus range at 0x${vaddr.toString(16)}. Every ESP-IDF build carries a data (DROM) segment like this one for its strings and constants, and this chip's engine refuses it because its data and instruction buses share one MMU table. This check is the C3's alone: an ESP32-S3 build does not hit it, so an ESP32-S3 build of the same program runs here, while nothing built for the C3 runs in this simulator today`;
    if (drom || irom) {
      const want = at % 0x10000;
      if (vaddr % 0x10000 !== want) return `loads a flash-mapped segment at 0x${vaddr.toString(16)}, but that segment's bytes start at 0x${at.toString(16)} in the file: 0x${(vaddr % 0x10000).toString(16)} and 0x${want.toString(16)} modulo 64 KiB. The MMU maps flash in 64 KiB pages, so a mapped segment can only come from the page it starts in; an image built by ESP-IDF puts its first segment at 0x20 in the file and loads it at 0x${(win.irom[0] + 0x20).toString(16)}`;
    }
    p += 8 + len;
  }
  return null;
}

export function validateMergedImage(b: Uint8Array, t: KindTuple): MergedCheck {
  const flash = t.flashMb * 1024 * 1024;
  if (b.length > flash) return no('the image is larger than the flash of this board');
  if (b.length < TABLE_END) return no('the image is shorter than the bootloader and partition-table area (0x9000); full padding is required');

  // 1. bootloader
  const bl = walkImage(b, t.bootloaderOffset, t.chipId, TABLE_OFFSET);
  if ('error' in bl) return no(`bootloader at 0x${t.bootloaderOffset.toString(16)} ${bl.error}`);

  // 2. partition table at 0x8000
  const parts: PartitionEntry[] = [];
  let ended = -1;
  for (let i = 0; i < SECTOR / 32; i++) {
    const o = TABLE_OFFSET + i * 32;
    if (b[o] === 0xaa && b[o + 1] === 0x50) {
      if (parts.length >= MAX_ENTRIES) return no('the partition table has more than 95 entries');
      let name = ''; for (let k = 12; k < 28 && b[o + k] !== 0; k++) name += String.fromCharCode(b[o + k]);
      parts.push({ type: b[o + 2], subtype: b[o + 3], offset: u32(b, o + 4), size: u32(b, o + 8), name });
    } else if (b[o] === 0xeb && b[o + 1] === 0xeb) { ended = i + 1; break; }
    else if (isBlank(b, o, o + 32)) { ended = i; break; }
    else return no(`the partition table at 0x8000, entry ${i}, has neither the entry magic, the MD5 marker nor blank bytes`);
  }
  if (ended < 0) return no('the partition table does not end inside its 4 KiB sector');
  if (!isBlank(b, TABLE_OFFSET + ended * 32, TABLE_END)) return no('the partition table sector has non-blank bytes after its end marker');
  if (parts.length === 0) return no('the partition table is empty');

  // 3. alignment, bounds, overlap
  for (const p of parts) {
    const e = `partition "${p.name}"`;
    if (p.offset % SECTOR !== 0) return no(`${e} offset is not 4 KiB aligned`);
    if (p.type === 0 && p.offset % APP_ALIGN !== 0) return no(`${e} is an app partition and its offset is not 64 KiB aligned`);
    if (p.size === 0) return no(`${e} has size 0`);
    if (p.type === 0 && p.size % SECTOR !== 0) return no(`${e} is an app partition and its size is not 4 KiB aligned`);
    if (p.offset + p.size > flash) return no(`${e} extends past the flash of this board`);
    if (p.offset < TABLE_END) return no(`${e} overlaps the bootloader and partition-table area (below 0x9000)`);
  }
  const sorted = [...parts].sort((x, y) => x.offset - y.offset);
  for (let i = 1; i < sorted.length; i++) if (sorted[i].offset < sorted[i - 1].offset + sorted[i - 1].size) return no(`partitions "${sorted[i - 1].name}" and "${sorted[i].name}" overlap`);

  // 4. and 5. apps. type 0: factory = 0x00, ota_N = 0x10..0x1f, test = 0x20.
  const apps: Array<{ offset: number; size: number; subtype: number; state: 'checked' | 'absent' | 'blank' }> = [];
  let required = 0;
  for (const p of parts) {
    if (p.type !== 0) continue;
    const required0 = p.subtype === 0x00 || p.subtype === 0x10;
    const end = p.offset + p.size;
    if (required0) {
      // The file must carry the app IMAGE complete, and it need not carry the rest of the partition. esptool's merge_bin
      // stops after the app: a partition's tail that holds nothing is simply never flashed, and the flash keeps whatever
      // was there. What proves the app is complete is the walk below - it refuses a segment, checksum or hash that runs
      // past the end of the file, which is the damage this clause used to be standing in front of (with the wrong words).
      const w = walkImage(b, p.offset, t.chipId, end);
      if ('error' in w) {
        const cut = end > b.length
          ? ` (the app image is cut short: the file ends at 0x${b.length.toString(16)}, before the end of "${p.name}" at 0x${end.toString(16)}; leaving out the rest of the partition is fine, cutting the image is not)`
          : '';
        return no(`app "${p.name}" ${w.error}${cut}`);
      }
      const mp = mappedSegmentError(b, p.offset, t);
      if (mp) return no(`app "${p.name}" ${mp}`);
      apps.push({ offset: p.offset, size: p.size, subtype: p.subtype, state: 'checked' }); required++;
    } else if (p.offset >= b.length) {
      apps.push({ offset: p.offset, size: p.size, subtype: p.subtype, state: 'absent' });
    } else if (isBlank(b, p.offset, Math.min(end, b.length))) { // the whole available extent, not just the first sector
      apps.push({ offset: p.offset, size: p.size, subtype: p.subtype, state: 'blank' });
    } else {
      if (end > b.length) return no(`app slot "${p.name}" is only partly inside the file`);
      const w = walkImage(b, p.offset, t.chipId, end);
      if ('error' in w) return no(`app slot "${p.name}" ${w.error}`);
      const mp = mappedSegmentError(b, p.offset, t);
      if (mp) return no(`app slot "${p.name}" ${mp}`);
      apps.push({ offset: p.offset, size: p.size, subtype: p.subtype, state: 'checked' });
    }
  }
  if (required === 0) return no('the partition table has no factory or ota_0 app partition');
  return { ok: true, apps, partitions: parts };
}
