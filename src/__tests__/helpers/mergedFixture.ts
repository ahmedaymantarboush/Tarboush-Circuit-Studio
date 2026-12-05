// Synthetic merged flash images in the exact profile validateMergedImage accepts (docs/notes/xtensa-s2-design.md, 5.3).
// Layout: bootloader at the kind's offset, partition table at 0x8000 (nvs 0x9000/0x6000, factory 0x10000/0x20000, optional
// ota_1 0x30000/0x20000), 0xFF everywhere else. Shape only; none of this boots.
import type { KindTuple } from '../../simulation/esp32sim/engineKinds';

export interface Entry { type: number; subtype: number; offset: number; size: number; name: string }
export function writeImage(buf: Uint8Array, off: number, chipId: number, o: { segs?: number[]; hash?: boolean; entry?: number } = {}): number {
  const segs = o.segs ?? [16];
  buf[off] = 0xe9; buf[off + 1] = segs.length;
  const entry = o.entry ?? 0x40000400;
  for (let i = 0; i < 4; i++) buf[off + 4 + i] = (entry >>> (8 * i)) & 255;
  buf.fill(0, off + 8, off + 12); buf.fill(0, off + 14, off + 23);
  buf[off + 12] = chipId & 255; buf[off + 13] = chipId >> 8;
  buf[off + 23] = o.hash ? 1 : 0;
  let p = off + 24;
  // The load address follows the rule the engine applies to a flash-mapped segment (mergedImage.ts mappedSegmentError): it has
  // to agree with the segment's own offset in the file modulo 64 KiB, or the cache MMU cannot map it. 0x42000000 is the
  // instruction bus on the C3 and the S3, so this is an image those boards would really map; nothing here boots.
  for (const len of segs) {
    buf.fill(0, p, p + 8);
    const vaddr = 0x4200_0000 + ((p + 8 - off) % 0x10000);
    for (let i = 0; i < 4; i++) buf[p + i] = (vaddr >>> (8 * i)) & 255;
    buf[p + 4] = len & 255; buf[p + 5] = (len >> 8) & 255; buf[p + 6] = (len >> 16) & 255; p += 8; buf.fill(0x5a, p, p + len); p += len;
  }
  let end = off + Math.ceil((p - off + 1) / 16) * 16;
  if (o.hash) end += 32;
  return end;
}
export function writeTable(buf: Uint8Array, entries: Entry[], marker: 'md5' | 'blank' = 'md5'): void {
  buf.fill(0xff, 0x8000, 0x9000);
  let o = 0x8000;
  for (const e of entries) {
    buf[o] = 0xaa; buf[o + 1] = 0x50; buf[o + 2] = e.type; buf[o + 3] = e.subtype;
    for (let i = 0; i < 4; i++) { buf[o + 4 + i] = (e.offset >>> (8 * i)) & 255; buf[o + 8 + i] = (e.size >>> (8 * i)) & 255; }
    buf.fill(0, o + 12, o + 28); for (let i = 0; i < e.name.length; i++) buf[o + 12 + i] = e.name.charCodeAt(i);
    buf.fill(0, o + 28, o + 32); o += 32;
  }
  if (marker === 'md5') { buf[o] = 0xeb; buf[o + 1] = 0xeb; }
}
export const DEFAULT_ENTRIES = (): Entry[] => [
  { type: 1, subtype: 2, offset: 0x9000, size: 0x6000, name: 'nvs' },
  { type: 0, subtype: 0x00, offset: 0x10000, size: 0x20000, name: 'factory' },
  { type: 0, subtype: 0x11, offset: 0x30000, size: 0x20000, name: 'ota_1' },
];
/** A valid merged image of `length` bytes (default: the end of the factory partition, so ota_1 is absent). */
export function mergedImage(t: KindTuple, o: { length?: number; entries?: Entry[]; bootHash?: boolean; appHash?: boolean; marker?: 'md5' | 'blank' } = {}): Uint8Array {
  const buf = new Uint8Array(o.length ?? 0x30000).fill(0xff);
  writeImage(buf, t.bootloaderOffset, t.chipId, { hash: o.bootHash });
  const entries = o.entries ?? DEFAULT_ENTRIES();
  writeTable(buf, entries, o.marker);
  for (const e of entries) if (e.type === 0 && (e.subtype === 0 || e.subtype === 0x10) && e.offset + e.size <= buf.length) writeImage(buf, e.offset, t.chipId, { hash: o.appHash });
  return buf;
}
