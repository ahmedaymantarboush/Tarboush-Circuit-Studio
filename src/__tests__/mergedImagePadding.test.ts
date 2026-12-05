// A merged flash image is the shape esptool's merge_bin writes: bootloader, partition table, app, and nothing after the
// app. The validator must accept that, must still refuse an app image that is cut short, and must keep accepting a file
// that IS padded out to the whole partition, because a lot of tooling pads. The S3 case is the real image from the
// ESP-IDF author, shipped as a sample.
import { describe, expect, it } from 'vitest';
import { validateMergedImage } from '../simulation/esp32sim/mergedImage';
import { KIND_TUPLES } from '../simulation/esp32sim/engineKinds';
import { getBuiltInSampleHexFiles, assembleEspC3AppImage, parseRawBinary } from '../simulation/firmwareParsers';
import { validateEsp32Image } from '../simulation/esp32sim/engineSelect';
import { getBoardDefinition } from '../catalog/mcuCatalog';

const S3 = KIND_TUPLES['esp32-s3'];
const s3Sample = () => Uint8Array.from(getBuiltInSampleHexFiles().find((s) => s.id === 'esp-s3-gpio2-blink')!.binBytes!);

describe('a merged image does not have to be padded to the end of the app partition', () => {
  it('accepts the real merged image the ESP-IDF author built, which stops after the app', () => {
    const img = s3Sample();
    const factory = 0x10000 + 0x100000; // the declared factory partition is far larger than the file
    expect(img.length).toBeLessThan(factory);
    const v = validateMergedImage(img, S3);
    expect(v.ok).toBe(true);
    if (v.ok) expect(v.apps.some((a) => a.offset === 0x10000 && a.state === 'checked')).toBe(true);
  });

  it('still refuses an app image that is cut short, and the sentence names the cut and not padding', () => {
    const full = s3Sample();
    const cut = full.subarray(0, full.length - 8); // inside the app image's last bytes
    const v = validateMergedImage(cut, S3);
    expect(v.ok).toBe(false);
    if (!v.ok) {
      expect(v.reason).toMatch(/runs past the end of the file|cut short/);
      expect(v.reason).toContain('the app image is cut short');
      expect(v.reason).not.toContain('full partition padding is required');
    }
  });

  it('accepts a merged image that IS padded out to the end of the factory partition', () => {
    const full = s3Sample();
    const padded = new Uint8Array(0x10000 + 0x100000).fill(0xff);
    padded.set(full);
    const v = validateMergedImage(padded, S3);
    expect(v.ok).toBe(true);
  });

  it('leaves the C3 app image alone: it is an app image, not a merged one, and its own validator accepts it', () => {
    const info = parseRawBinary(Uint8Array.from(assembleEspC3AppImage()), 'c3.bin').info;
    const v = validateEsp32Image(info, getBoardDefinition('esp32-c3', [], undefined));
    expect(v.ok).toBe(true);
    // and it is not a merged image, so the merged validator refuses it for not reaching the bootloader/table area at all,
    // not for the app-partition padding clause this change removed
    const m = validateMergedImage(Uint8Array.from(assembleEspC3AppImage()), KIND_TUPLES['esp32-c3']);
    expect(m.ok).toBe(false);
    if (!m.ok) {
      expect(m.reason).toContain('shorter than the bootloader and partition-table area');
      expect(m.reason).not.toContain('is not entirely inside the file');
    }
  });
});
