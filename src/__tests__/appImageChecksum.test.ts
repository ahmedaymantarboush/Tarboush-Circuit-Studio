// @vitest-environment node
// appImage() puts the checksum byte where the ESP ROM reads it: esptool pads the body with 15 - (len % 16) zero bytes and
// the checksum is the next byte. A body that is already a multiple of 16 gets a full 15 bytes of padding, so the checksum
// is 15 bytes past the end, and the last data byte is never overwritten. Before the fix the position was
// ceil(len/16)*16 - 1, which for a multiple of 16 is the last DATA byte: the checksum was written over it, no longer matched
// the XOR that included it, and the classic ROM rejected the image and rebooted forever (a 208-byte body: sel 0 of the clock
// blink looked like a "hang"). Environment-free; the rule is esptool's, from memory, UNVERIFIED against its source here.
import { describe, expect, it } from 'vitest';
import { appImage } from '../../scripts/xtensa-blink.mjs';

const mk = (len: number) => appImage({ entry: 0x40080000, chipId: 0, segments: [{ addr: 0x40080000, data: Buffer.from(Array.from({ length: len }, (_, i) => (i * 7 + 1) & 0xff)) }] });

describe('appImage checksum position', () => {
  for (const len of [4, 8, 100, 168, 176, 180, 184, 192]) {
    it(`segment of ${len} bytes: data intact, checksum is the XOR of the data, last byte of the 16-aligned image`, () => {
      const img = mk(len);
      const body = 32 + len;
      expect(img.length % 16, 'image is 16-aligned').toBe(0);
      expect(img.length, 'checksum at body + 15 - body%16').toBe(body + 15 - (body % 16) + 1);
      for (let i = 0; i < len; i += 1) expect(img[32 + i], `data byte ${i} untouched`).toBe((i * 7 + 1) & 0xff);
      let x = 0xef; for (let i = 0; i < len; i += 1) x ^= (i * 7 + 1) & 0xff;
      expect(img[img.length - 1]).toBe(x);
    });
  }
});
