// The engine's two rules for an app image's flash-mapped segments, in the front end: the first mapped segment's load address
// has to agree with where its bytes sit in the file modulo 64 KiB, and on the C3 an image with a DROM segment is refused
// outright. The panel offers an image only when this side accepts it, so without these the panel offers what the board
// refuses - which is what happened to the C3 sample, whose segment loaded at 0x42000000 from file offset 0x20.
import { describe, expect, it } from 'vitest';
import { mappedSegmentError, validateMergedImage } from '../simulation/esp32sim/mergedImage';
import { KIND_TUPLES } from '../simulation/esp32sim/engineKinds';
import { validateEsp32Image } from '../simulation/esp32sim/engineSelect';
import { assembleEspC3AppImage, getBuiltInSampleHexFiles, parseRawBinary } from '../simulation/firmwareParsers';
import { getBoardDefinition } from '../catalog/mcuCatalog';
import { mergedImage as fixtureMerged } from './helpers/mergedFixture';

const C3 = KIND_TUPLES['esp32-c3'];
const S3 = KIND_TUPLES['esp32-s3'];
const u32le = (n: number) => [n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff, (n >>> 24) & 0xff];

/** A minimal app image: 24-byte header, then one 8-byte header and its data per segment, then the checksum byte. */
const image = (chipId: number, entry: number, segs: Array<{ vaddr: number; data: number[] }>): Uint8Array => {
  const header = new Array(24).fill(0);
  header[0] = 0xe9; header[1] = segs.length;
  u32le(entry).forEach((v, i) => { header[4 + i] = v; });
  header[12] = chipId & 0xff; header[13] = (chipId >> 8) & 0xff;
  const body: number[] = [...header];
  for (const s of segs) body.push(...u32le(s.vaddr), ...u32le(s.data.length), ...s.data);
  const checksumAt = body.length + 15 - (body.length % 16);
  const out = new Uint8Array(checksumAt + 1).fill(0);
  out.set(body);
  let sum = 0xef;
  for (const s of segs) for (const b of s.data) sum ^= b;
  out[checksumAt] = sum;
  return out;
};
/** The shipped C3 sample with its load address put back where the old code had it: 0x42000000 from file offset 0x20. */
const misalignedC3 = (): Uint8Array => {
  const b = Uint8Array.from(assembleEspC3AppImage());
  u32le(0x42000000).forEach((v, i) => { b[4 + i] = v; b[24 + i] = v; });
  return b;
};
const s3MergedWith = (app: Uint8Array): Uint8Array => {
  const flash = fixtureMerged(S3);
  flash.fill(0xff, 0x10000, 0x30000);
  flash.set(app, 0x10000);
  return flash;
};
const check = (b: Uint8Array) => validateEsp32Image(parseRawBinary(b, 'x.bin').info, getBoardDefinition('esp32-c3', [], undefined));

describe('every flash-mapped segment has to agree with its own file offset modulo 64 KiB', () => {
  it('the shipped C3 sample agrees: 0x20 into the file, loaded at 0x42000020', () => {
    const b = Uint8Array.from(assembleEspC3AppImage());
    expect(mappedSegmentError(b, 0, C3)).toBeNull();
    const v = check(b);
    expect(v.ok).toBe(true);
  });

  it('the same bytes loading at 0x42000000 are refused, in the words of the rule', () => {
    const b = misalignedC3();
    const why = mappedSegmentError(b, 0, C3);
    expect(why).toContain('a flash-mapped segment at 0x42000000');
    expect(why).toContain('0x20 in the file');
    expect(why).toContain('64 KiB');
    const v = check(b);
    expect(v.ok).toBe(false);
    if (!v.ok) expect(v.reason).toBe(`the image ${why}`);
  });

  it('a merged image is held to the same rule for its app, so the panel cannot offer one the board refuses', () => {
    const app = image(9, 0x42000020, [{ vaddr: 0x42000000, data: [0x13, 0x00, 0x00, 0x00] }]);
    const v = validateMergedImage(s3MergedWith(app), S3);
    expect(v.ok).toBe(false);
    if (!v.ok) expect(v.reason).toContain('app "factory" loads a flash-mapped segment at 0x42000000');
    // and the same image with the load address where the bytes are is accepted
    const ok = validateMergedImage(s3MergedWith(image(9, 0x42000020, [{ vaddr: 0x42000020, data: [0x13, 0x00, 0x00, 0x00] }])), S3);
    expect(ok.ok).toBe(true);
  });
});

describe("a later segment is held to the same rule, and the engine's order is kept", () => {
  it('refuses a second mapped segment that does not agree, with the first one fine', () => {
    // 0x20 into the file loads at 0x42000020 (right), the second segment's bytes at 0x30 load at 0x42000000 (wrong)
    const b = image(9, 0x42000020, [
      { vaddr: 0x42000020, data: [0x13, 0x00, 0x00, 0x00] },
      { vaddr: 0x42000000, data: [0x5a, 0x5a, 0x5a, 0x5a] },
    ]);
    const why = mappedSegmentError(b, 0, S3);
    expect(why).toContain('a flash-mapped segment at 0x42000000');
    expect(why).toContain('0x2c in the file');
    const v = validateMergedImage(s3MergedWith(b), S3);
    expect(v.ok).toBe(false);
  });

  it('answers DROM before alignment on the C3, because that is the order the engine tests in', () => {
    // this DROM segment is BOTH in the data bus range and misaligned: the C3's engine refuses it for DROM, so must we
    const b = image(5, 0x42000020, [
      { vaddr: 0x42000020, data: [0x13, 0x00, 0x00, 0x00] },
      { vaddr: 0x3c000000, data: [0x5a, 0x5a, 0x5a, 0x5a] },
    ]);
    const why = mappedSegmentError(b, 0, C3);
    expect(why).toContain('data (DROM) segment');
    expect(why).not.toContain('modulo 64 KiB');
  });
});

describe('a DROM segment is refused on the C3 and is fine on the S3', () => {
  const twoSegs = (): Array<{ vaddr: number; data: number[] }> => [
    { vaddr: 0x42000020, data: [0x13, 0x00, 0x00, 0x00] },
    { vaddr: 0x3c00002c, data: [0x5a, 0x5a, 0x5a, 0x5a] }, // 0x2c: where the second segment's bytes really are
  ];

  it('the C3 refuses it: one MMU table for both buses', () => {
    const b = image(5, 0x42000020, twoSegs());
    const why = mappedSegmentError(b, 0, C3);
    expect(why).toContain('data (DROM) segment');
    expect(why).toContain('share one MMU table');
    expect(check(b).ok).toBe(false);
  });

  it('the S3 takes it: DROM is an ordinary mapping there', () => {
    expect(mappedSegmentError(image(9, 0x42000020, twoSegs()), 0, S3)).toBeNull();
    const v = validateMergedImage(s3MergedWith(image(9, 0x42000020, twoSegs())), S3);
    expect(v.ok).toBe(true);
  });
});

describe('the real S3 sample is untouched by these rules', () => {
  it('its one segment is IRAM at 0x40370000, which the loader copies and the MMU does not map', () => {
    const s3 = Uint8Array.from(getBuiltInSampleHexFiles().find((s) => s.id === 'esp-s3-gpio2-blink')!.binBytes!);
    expect((s3[0x10018] | (s3[0x10019] << 8) | (s3[0x1001a] << 16) | (s3[0x1001b] << 24)) >>> 0).toBe(0x40370000);
    expect(mappedSegmentError(s3, 0x10000, S3)).toBeNull();
    expect(validateMergedImage(s3, S3).ok).toBe(true);
  });
});
