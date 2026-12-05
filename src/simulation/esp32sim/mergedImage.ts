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
      apps.push({ offset: p.offset, size: p.size, subtype: p.subtype, state: 'checked' }); required++;
    } else if (p.offset >= b.length) {
      apps.push({ offset: p.offset, size: p.size, subtype: p.subtype, state: 'absent' });
    } else if (isBlank(b, p.offset, Math.min(end, b.length))) { // the whole available extent, not just the first sector
      apps.push({ offset: p.offset, size: p.size, subtype: p.subtype, state: 'blank' });
    } else {
      if (end > b.length) return no(`app slot "${p.name}" is only partly inside the file`);
      const w = walkImage(b, p.offset, t.chipId, end);
      if ('error' in w) return no(`app slot "${p.name}" ${w.error}`);
      apps.push({ offset: p.offset, size: p.size, subtype: p.subtype, state: 'checked' });
    }
  }
  if (required === 0) return no('the partition table has no factory or ota_0 app partition');
  return { ok: true, apps, partitions: parts };
}
