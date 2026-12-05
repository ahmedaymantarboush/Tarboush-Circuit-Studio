/** A structurally valid ESP app image: header (magic 0xE9, 1 segment, entry point, chip id at byte 12), one 8-byte segment, checksum byte. Shape only, not a bootable firmware. */
export function appImg(chipId: number, padTo = 0): Uint8Array {
  const a = new Uint8Array(Math.max(24 + 8 + 8 + 1, padTo));
  a[0] = 0xe9; a[1] = 1;
  a[4] = 0x00; a[5] = 0x00; a[6] = 0x00; a[7] = 0x40; // entry 0x40000000
  a[12] = chipId & 255; a[13] = chipId >> 8;
  // load address 0x42000020: the segment's bytes start at 0x20 in the file and a flash-mapped segment has to agree with that
  // modulo 64 KiB (mergedImage.ts mappedSegmentError), which is the rule the engine boots by
  a[24] = 0x20; a[25] = 0; a[26] = 0; a[27] = 0x42;
  a[28] = 8; // segment length 8
  return a;
}
