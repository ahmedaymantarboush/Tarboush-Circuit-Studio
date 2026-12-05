// @vitest-environment node
// Merged flash image validator (docs/notes/xtensa-s2-design.md 5.3): one failing sample per rule, passing samples, and the real
// images from the pinned esp32sim checkout (skipped LOUDLY when ESP32SIM_DIR is not set).
import { describe, expect, it } from 'vitest';
import { describeEngine } from './helpers/engineRequired';
import fs from 'node:fs';
import path from 'node:path';
import { KIND_TUPLES } from '../simulation/esp32sim/engineKinds';
import { validateMergedImage, walkImage } from '../simulation/esp32sim/mergedImage';
import { DEFAULT_ENTRIES, mergedImage, writeImage, writeTable, type Entry } from './helpers/mergedFixture';

const kinds = ['esp32-c3', 'esp32-devkit-v1', 'esp32-s3'] as const;
const why = (b: Uint8Array, kind: (typeof kinds)[number]) => { const r = validateMergedImage(b, KIND_TUPLES[kind]); return r.ok ? 'OK' : r.reason; };
const ent = (over: Partial<Entry>[]): Entry[] => { const e = DEFAULT_ENTRIES(); over.forEach((o, i) => Object.assign(e[i], o)); return e; };

for (const kind of kinds) {
  const t = KIND_TUPLES[kind];
  describe(`merged image, ${kind} (bootloader at 0x${t.bootloaderOffset.toString(16)}, chip id ${t.chipId})`, () => {
    it('accepts the default profile: factory complete, ota_1 absent', () => {
      const r = validateMergedImage(mergedImage(t), t);
      expect(r.ok).toBe(true);
      if (r.ok) expect(r.apps.map((a) => a.state)).toEqual(['checked', 'absent']);
    });
    it('accepts a blank ota_1 (0xFF) inside the file, with and without hash trailers, and a blank-marker table', () => {
      const r = validateMergedImage(mergedImage(t, { length: 0x32000 }), t); expect(r.ok && r.apps[1].state).toBe('blank');
      expect(why(mergedImage(t, { bootHash: true, appHash: true }), kind)).toBe('OK');
      expect(why(mergedImage(t, { marker: 'blank' }), kind)).toBe('OK');
    });
    it('rejects the wrong chip id in the bootloader and in the app (both directions)', () => {
      const wrongBl = mergedImage(t); wrongBl[t.bootloaderOffset + 12] = (t.chipId + 1) & 255; expect(why(wrongBl, kind)).toMatch(/bootloader .*chip id/);
      const wrongApp = mergedImage(t); wrongApp[0x10000 + 12] = (t.chipId + 1) & 255; expect(why(wrongApp, kind)).toMatch(/app "factory" .*chip id/);
    });
    it('rejects a bad magic (this is also what an encrypted image looks like)', () => {
      const a = mergedImage(t); a[t.bootloaderOffset] = 0; expect(why(a, kind)).toMatch(/bootloader .*magic/);
      const b = mergedImage(t); b[0x10000] = 0x12; expect(why(b, kind)).toMatch(/app "factory" .*magic/);
      const c = mergedImage(t); c[0x8000] = 0x12; expect(why(c, kind)).toMatch(/partition table at 0x8000, entry 0/);
    });
    it('bootloader walk: past 0x8000, past the file, bad segment count, no entry point, bad hash flag', () => {
      const long = mergedImage(t); writeImage(long, t.bootloaderOffset, t.chipId, { segs: [0x7fe0] }); expect(why(long, kind)).toMatch(/bootloader .*(region|past the end of the file)/);
      const justFits = mergedImage(t); writeImage(justFits, t.bootloaderOffset, t.chipId, { segs: [0x7f00 - t.bootloaderOffset - 0x20] }); writeTable(justFits, DEFAULT_ENTRIES()); expect(why(justFits, kind)).toBe('OK');
      const noEntry = mergedImage(t); noEntry.fill(0, t.bootloaderOffset + 4, t.bootloaderOffset + 8); expect(why(noEntry, kind)).toMatch(/entry point/);
      const zero = mergedImage(t); zero[t.bootloaderOffset + 1] = 0; expect(why(zero, kind)).toMatch(/segment count/);
      const many = mergedImage(t); many[t.bootloaderOffset + 1] = 17; expect(why(many, kind)).toMatch(/segment count/);
      const flag = mergedImage(t); flag[t.bootloaderOffset + 23] = 2; expect(why(flag, kind)).toMatch(/hash flag/);
    });
    it('app walk: past its partition, past the file', () => {
      const long = mergedImage(t); writeImage(long, 0x10000, t.chipId, { segs: [0x20000] }); expect(why(long, kind)).toMatch(/app "factory"/);
      const hashPast = mergedImage(t, { appHash: true }); const e = DEFAULT_ENTRIES(); e[1].size = 0x1000; writeTable(hashPast, e); writeImage(hashPast, 0x10000, t.chipId, { segs: [0xfd0], hash: true }); expect(why(hashPast, kind)).toMatch(/region/);
    });
    it('partition table: entries are validated', () => {
      expect(why(mergedImage(t, { entries: ent([{ offset: 0x9100 }]) }), kind)).toMatch(/not 4 KiB aligned/);
      expect(why(mergedImage(t, { entries: ent([{}, { offset: 0x11000 }]) }), kind)).toMatch(/not 64 KiB aligned/); // 4 KiB aligned but not 64 KiB
      expect(why(mergedImage(t, { entries: ent([{}, { size: 0x20800 }]) }), kind)).toMatch(/size is not 4 KiB aligned/);
      expect(why(mergedImage(t, { entries: ent([{ size: 0 }]) }), kind)).toMatch(/size 0/);
      expect(why(mergedImage(t, { entries: ent([{}, {}, { offset: 0x20000 }]) }), kind)).toMatch(/overlap/);
      expect(why(mergedImage(t, { entries: ent([{ offset: 0x8000 }]) }), kind)).toMatch(/below 0x9000|overlaps/);
      expect(why(mergedImage(t, { entries: ent([{ offset: 0x4000 }]) }), kind)).toMatch(/below 0x9000/);
      expect(why(mergedImage(t, { entries: ent([{ size: 0x7fffffff }]) }), kind)).toMatch(/past the flash/);
      expect(why(mergedImage(t, { entries: ent([{ offset: 0xfffff000, size: 0x2000 }]) }), kind)).toMatch(/past the flash/); // u32 sum would wrap in 32 bits
    });
    it('partition table: sector end marker and trailing bytes', () => {
      const junk = mergedImage(t); junk[0x8000 + 3 * 32] = 0x01; expect(why(junk, kind)).toMatch(/neither the entry magic/);
      const after = mergedImage(t); after[0x8fff] = 0; expect(why(after, kind)).toMatch(/non-blank bytes after/);
      const none = mergedImage(t); none.fill(0xaa, 0x8000, 0x9000); for (let i = 0; i < 128; i++) { none[0x8000 + i * 32] = 0xaa; none[0x8000 + i * 32 + 1] = 0x50; } expect(why(none, kind)).toMatch(/more than 95|does not end/);
      const many = (n: number) => [{ type: 0, subtype: 0, offset: 0x10000, size: 0x20000, name: 'factory' }, ...Array.from({ length: n - 1 }, (_, i) => ({ type: 1, subtype: 2, offset: 0x40000 + i * 0x1000, size: 0x1000, name: 'd' + i }))];
      expect(why(mergedImage(t, { entries: many(95) }), kind)).toBe('OK'); // 95 is the legal maximum
      expect(why(mergedImage(t, { entries: many(96) }), kind)).toMatch(/more than 95/);
      const empty = mergedImage(t, { entries: [] }); expect(why(empty, kind)).toMatch(/empty/);
    });
    it('an optional slot is blank only if its WHOLE available extent is 0xFF (interior hole; repro credited to the Security review of de8b025a)', () => {
      const bl = mergedImage(t, { length: 0x50000 }); // ota_1 at 0x30000..0x50000, fully present, all blank
      const okr = validateMergedImage(bl, t); expect(okr.ok).toBe(true); if (okr.ok) expect(okr.apps[1].state).toBe('blank');
      for (const at of [0x31000, 0x4f000, 0x4ffff]) { // data behind a blank first sector: at the second sector, the last sector, the very last byte
        const b = mergedImage(t, { length: 0x50000 }); b[at] = 0xe9;
        expect(why(b, kind), `data at 0x${at.toString(16)}`).not.toBe('OK');
      }
      const partial = mergedImage(t, { length: 0x38000 }); partial[0x37000] = 0x01; // partly present slot, data after the first sector
      expect(why(partial, kind)).not.toBe('OK');
      const partialBlank = mergedImage(t, { length: 0x38000 }); expect(why(partialBlank, kind)).toBe('OK'); // partly present but all blank is still blank
    });
    it('presence: a factory or ota_0 app must exist, be whole inside the file, and pass', () => {
      expect(why(mergedImage(t, { entries: ent([{}, { subtype: 0x11 }, { subtype: 0x12 }]) }), kind)).toMatch(/no factory or ota_0/);
      // The file must carry the app IMAGE complete and need not carry the rest of its partition (merge_bin stops after the
      // app). So a file cut inside the app is refused as cut short, and one cut after the app but before the partition's end
      // is accepted: the partition tail is simply never flashed.
      const complete = mergedImage(t);
      expect(why(complete.slice(0, 0x10010), kind)).toMatch(/cut short|runs past the end of the file/);
      expect(why(complete.slice(0, 0x2f000), kind)).toBe('OK');
      const blankFactory = mergedImage(t); blankFactory.fill(0xff, 0x10000, 0x10000 + 64); expect(why(blankFactory, kind)).toMatch(/app "factory" .*magic/);
      expect(why(mergedImage(t, { entries: ent([{}, { subtype: 0x10, name: 'app0' }]) }), kind)).toBe('OK'); // ota_0 counts as the required app
    });
    it('other OTA slots: absent and blank are accepted; a populated slot is checked; a partly present one is refused', () => {
      const pop = mergedImage(t, { length: 0x50000 }); writeImage(pop, 0x30000, t.chipId); expect(why(pop, kind)).toBe('OK');
      const popWrong = mergedImage(t, { length: 0x50000 }); writeImage(popWrong, 0x30000, t.chipId + 1); expect(why(popWrong, kind)).toMatch(/app slot "ota_1" .*chip id/);
      const partly = mergedImage(t, { length: 0x38000 }); writeImage(partly, 0x30000, t.chipId); expect(why(partly, kind)).toMatch(/only partly inside/);
      const garbage = mergedImage(t, { length: 0x50000 }); garbage[0x30010] = 0x12; expect(why(garbage, kind)).toMatch(/app slot "ota_1" .*magic/);
    });
    it('size: larger than the flash is refused; shorter than the table area is refused', () => {
      expect(why(new Uint8Array(t.flashMb * 1024 * 1024 + 1), kind)).toMatch(/larger than the flash/);
      expect(why(new Uint8Array(0x8000), kind)).toMatch(/shorter than/);
    });
  });
}

describe('esp32-s3 flash size matches the board it models', () => {
  it('the S3 row is 8 MB like the ESP32-S3-DevKitC-1 (catalog flashKb 8192): images over 4 MB fit, over 8 MB is refused', () => {
    const s3 = KIND_TUPLES['esp32-s3'];
    expect(s3.flashMb).toBe(8);
    expect(why(mergedImage(s3, { length: 5 * 1024 * 1024 }), 'esp32-s3')).toBe('OK');
    expect(why(mergedImage(s3, { length: 8 * 1024 * 1024 }), 'esp32-s3')).toBe('OK');
    expect(why(new Uint8Array(8 * 1024 * 1024 + 1), 'esp32-s3')).toMatch(/larger than the flash/);
    // The 4 MB boards keep their 4 MB bound.
    expect(KIND_TUPLES['esp32-c3'].flashMb).toBe(4);
    expect(KIND_TUPLES['esp32-devkit-v1'].flashMb).toBe(4);
  });
});

describe('walkImage', () => {
  it('computes the exclusive end: header + segments, checksum padded to 16, +32 with the hash flag', () => {
    const b = new Uint8Array(0x200).fill(0xff);
    expect(writeImage(b, 0, 5, { segs: [16] })).toBe(64); expect(walkImage(b, 0, 5, 0x200)).toEqual({ end: 64 });
    expect(writeImage(b, 0, 5, { segs: [23] })).toBe(64); // 24+8+23 = 55, +1 checksum = 56, pad to 64
    expect(writeImage(b, 0, 5, { segs: [24] })).toBe(64); // 24+8+24 = 56, +1 = 57, pad to 64
    expect(writeImage(b, 0, 5, { segs: [32] })).toBe(80); // 64 + 1 = 65, pad to 80
    expect(writeImage(b, 0, 5, { segs: [16], hash: true })).toBe(96); expect(walkImage(b, 0, 5, 0x200)).toEqual({ end: 96 });
  });
});

// ---- Real images from the pinned esp32sim checkout (not committed: they are third-party builds). Reads them, never writes. ----
const dir = process.env.ESP32SIM_DIR;
const rd = (p: string) => (dir && fs.existsSync(path.join(dir, p)) ? new Uint8Array(fs.readFileSync(path.join(dir, p))) : null);
const classicBl = rd('esp32/tests/fixtures/classic-camera/bootloader/bootloader.bin');
const classicPt = rd('esp32/tests/fixtures/classic-camera/partition_table/partition-table.bin');
const classicApp = rd('esp32/tests/fixtures/classic-camera/classic_camera.bin');
const s3Flash = rd('hw/atech/flash-8M.bin');
const r = describeEngine('esp32simMergedImage real images', !!classicBl && !!classicPt && !!classicApp && !!s3Flash, 'the pinned engine checkout in ESP32SIM_DIR (the classic bootloader, partition table and app, and hw/atech/flash-8M.bin)', 'Run: npm run esp32sim:fetch');
r('real images (chip ids and layout confirmed against third-party builds)', () => {
  it('classic: the real bootloader, partition table and app give chip id 0 and pass as a merged 4 MB image', () => {
    const img = new Uint8Array(4 * 1024 * 1024).fill(0xff);
    img.set(classicBl!, 0x1000); img.set(classicPt!, 0x8000); img.set(classicApp!, 0x10000);
    const res = validateMergedImage(img, KIND_TUPLES['esp32-devkit-v1']);
    expect(res.ok, res.ok ? '' : res.reason).toBe(true);
    expect(classicBl![12] | (classicBl![13] << 8)).toBe(0);
    expect(walkImage(img, 0x1000, 0, 0x8000)).toEqual({ end: 0x1000 + classicBl!.length }); // the walk lands exactly on the file end: checksum padding and hash flag are right
    expect(walkImage(img, 0x10000, 0, 0x110000)).toEqual({ end: 0x10000 + classicApp!.length });
  });
  it('classic: the same real image is refused as S3 or C3, and an S3 kind refuses it', () => {
    const img = new Uint8Array(4 * 1024 * 1024).fill(0xff);
    img.set(classicBl!, 0x1000); img.set(classicPt!, 0x8000); img.set(classicApp!, 0x10000);
    for (const k of ['esp32-s3', 'esp32-c3'] as const) expect(validateMergedImage(img, KIND_TUPLES[k]).ok).toBe(false);
  });
  it('S3: the real 8 MB flash dump gives chip id 9, bootloader at 0, app0 at 0x10000, and passes with an 8 MB flash row', () => {
    expect(s3Flash![12] | (s3Flash![13] << 8)).toBe(9);
    const res = validateMergedImage(s3Flash!, { ...KIND_TUPLES['esp32-s3'], flashMb: 8 });
    expect(res.ok, res.ok ? '' : res.reason).toBe(true);
    if (res.ok) expect(res.apps.map((a) => [a.offset, a.state]).slice(0, 2)).toEqual([[0x10000, 'checked'], [0x340000, res.apps[1].state]]);
    expect(validateMergedImage(s3Flash!, KIND_TUPLES['esp32-s3']).ok).toBe(true); // the S3 row is 8 MB like the DevKitC-1 (catalog flashKb 8192)
    expect(validateMergedImage(s3Flash!, { ...KIND_TUPLES['esp32-s3'], flashMb: 4 }).ok).toBe(false); // a smaller flash row still refuses it
    expect(validateMergedImage(s3Flash!, { ...KIND_TUPLES['esp32-devkit-v1'], flashMb: 8, bootloaderOffset: 0 }).ok).toBe(false); // wrong chip
  });
});
