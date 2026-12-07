// Brief 5: what a user gets when they upload a .bin or other file to an ESP32 board. Spec-only: ESP-IDF image format, partition table docs, esptool flash layout.
import { describe, expect, it } from 'vitest';
import { validateEsp32Image } from '../simulation/esp32sim/engineSelect';
import { KIND_TUPLES } from '../simulation/esp32sim/engineKinds';
import { mergedImage, writeImage } from './helpers/mergedFixture';

const S3 = KIND_TUPLES['esp32-s3'];
const CLASSIC = KIND_TUPLES['esp32-devkit-v1'];
const fb = (bytes: Uint8Array, format = 'bin'): any => ({ format, fileName: 'f', bytes: Array.from(bytes), baseAddress: 0, entryPoint: 0, totalBytes: bytes.length, blocks: [] });
const run = (bytes: Uint8Array, kind: string, format = 'bin') => validateEsp32Image(fb(bytes, format), { kind } as any);
const reason = (r: any): string => (r.ok ? '' : r.reason);
const appOnly = (chipId: number, pad = 0x2000): Uint8Array => { const b = new Uint8Array(pad).fill(0xff); writeImage(b, 0, chipId); return b; };

describe('merged image', () => {
  it('a good merged image is accepted on S3 and classic ESP32', () => {
    expect(run(mergedImage(S3), 'esp32-s3').ok).toBe(true);
    expect(run(mergedImage(CLASSIC), 'esp32-devkit-v1').ok).toBe(true);
  });
  it('a bad bootloader names the offset it looked at', () => {
    const c = mergedImage(CLASSIC); c[0x1000] = 0; expect(reason(run(c, 'esp32-devkit-v1'))).toMatch(/bootloader at 0x1000/);
    const s = mergedImage(S3); s[0] = 0; expect(reason(run(s, 'esp32-s3'))).toMatch(/bootloader at 0x0/);
  });
  it('a damaged partition table names 0x8000 and says what to upload', () => {
    const c = mergedImage(S3); c[0x8000] = 0x12;
    const r = reason(run(c, 'esp32-s3')); expect(r).toMatch(/0x8000/); expect(r).toMatch(/merge_bin/);
  });
});
describe('app-only .bin', () => {
  it('is refused on S3 with the two missing pieces and their addresses, and nothing is invented', () => {
    const r = reason(run(appOnly(9), 'esp32-s3'));
    expect(r).toMatch(/app-only/); expect(r).toMatch(/0x10000/); expect(r).toMatch(/bootloader/); expect(r).toMatch(/0x8000/); expect(r).toMatch(/flash address 0x0/);
    expect(run(appOnly(9), 'esp32-s3').ok).toBe(false);
  });
  it('does not claim certainty: a lone bootloader or a cut-short merged image gets the same refusal, so the wording says "looks like" and names those cases', () => {
    const r = reason(run(appOnly(9, 0x4000), 'esp32-s3'));
    expect(r).toMatch(/looks like an app-only image/); expect(r).toMatch(/bootloader on its own/); expect(r).toMatch(/cut short/); expect(r).toMatch(/merge_bin/);
    expect(run(appOnly(9, 0x4000), 'esp32-s3').ok).toBe(false);
  });
  it('on classic ESP32 names the bootloader address 0x1000', () => {
    expect(reason(run(appOnly(0), 'esp32-devkit-v1'))).toMatch(/flash address 0x1000/);
  });
  it('a raw app image is still accepted on the app-image board (C3)', () => {
    expect(run(appOnly(5), 'esp32-c3').ok).toBe(true);
  });
});
describe('wrong chip id', () => {
  it('app-only for the wrong chip says both ids', () => {
    const r = reason(run(appOnly(5), 'esp32-s3')); expect(r).toMatch(/built for ESP32-C3/); expect(r).toMatch(/needs ESP32-S3/);
  });
  it('merged image for the wrong chip is refused', () => {
    const r = reason(run(mergedImage({ ...S3, chipId: 5 }), 'esp32-s3')); expect(r).toMatch(/chip id 5/);
  });
  it('C3 app image for another chip is refused', () => { expect(reason(run(appOnly(9), 'esp32-c3'))).toMatch(/built for ESP32-S3/); });
  it('names a chip the table does not know by its id, so the sentence still reads', () => {
    // chip id 0x00ff is in no row of the table: the sentence falls back to the number, not to an empty word
    const r = reason(run(appOnly(0xff), 'esp32-s3'));
    expect(r).toMatch(/built for 255, but this board needs ESP32-S3/);
  });
  it('does the same in the chip-id rule itself, not only in the app-only sentence', () => {
    const r = reason(run(appOnly(0xff), 'esp32-c3'));
    expect(r).toMatch(/the image is built for 255, this board needs ESP32-C3/);
  });
});
describe('truncated', () => {
  it('a merged image cut inside the app is refused and says what to upload', () => {
    // 0x10010 is inside the app image itself (its header and first segment), not merely before the end of its partition:
    // a file that stops after a COMPLETE app image is a normal merge_bin output and is accepted now.
    const r = reason(run(mergedImage(S3).slice(0, 0x10010), 'esp32-s3'));
    expect(r).toMatch(/cut short|past the end of the file/);
    expect(r).toMatch(/merge_bin/);
  });
  it('a file that stops after a complete app image is accepted even though its partition is not padded', () => {
    const full = mergedImage(S3);
    expect(run(full, 'esp32-s3').ok).toBe(true);
  });
  it('a merged image cut before the table is refused', () => { expect(run(mergedImage(S3).slice(0, 0x4000), 'esp32-s3').ok).toBe(false); });
  it('a truncated C3 app image is refused', () => { expect(run(appOnly(5).slice(0, 30), 'esp32-c3').ok).toBe(false); });
});
describe('wrong file type', () => {
  it.each([['ihex', /Intel HEX/], ['elf', /\.elf/], ['uf2', /uf2/i]])('%s on an ESP32 board says why and what to upload', (f, re) => {
    for (const k of ['esp32-s3', 'esp32-devkit-v1', 'esp32-c3']) { const r = reason(run(new Uint8Array(64), k, f as string)); expect(r).toMatch(re); expect(r).toMatch(/Upload/); }
  });
  it('the merged-board advice names the bootloader offset', () => { expect(reason(run(new Uint8Array(8), 'esp32-devkit-v1', 'ihex'))).toMatch(/0x1000/); });
});
describe('size over flash', () => {
  it('is refused with both sizes', () => {
    const big = new Uint8Array(S3.flashMb * 1024 * 1024 + 1); const r = reason(run(big, 'esp32-s3'));
    expect(r).toMatch(/has 8388608 bytes/);
  });
  it('classic over 4 MB too', () => { expect(reason(run(new Uint8Array(4 * 1024 * 1024 + 16), 'esp32-devkit-v1'))).toMatch(/4 MB/); });
});
