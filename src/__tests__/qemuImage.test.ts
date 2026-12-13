// The image check behind the Raspberry Pi boards (Phase 1 of docs/PLAN-RASPBERRY-PI.md). There is no Raspberry Pi OS image in the
// repository and none is downloaded here: every case builds a small image on disk with the structures the checker reads - a master
// boot record, a FAT boot partition, a boot sector, a FAT and a root directory with real 32-byte entries - so the reader is tested
// against bytes it did not produce itself. The same reader was run by hand against a real 2026-12-11 Raspberry Pi OS Lite (64-bit)
// image, a truncated copy of it and the shipped .xz; see the pack that came with this slice for what each produced.
import { closeSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  PI_BOOT_FILES, describeImageVerdict, inspectPiImage, parseDirectoryBlock, parseDirectoryEntries, parseFatBootSector, parseMbr,
  readRootDirectory,
} from '../simulation/qemu/image';

const dirs: string[] = [];
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });

function tmpDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'pi-image-'));
  dirs.push(dir);
  return dir;
}

const SECTOR = 512;
const START_LBA = 2048;
/** Two FATs of eight sectors each, and 32 reserved sectors: the root directory starts after both terms, so a reader that drops
 * either one lands somewhere else and finds nothing. On a real image the same two terms put the root megabytes in. */
const RESERVED_SECTORS = 32;
const FAT_COUNT = 2;
const FAT_SIZE_SECTORS = 8;
const DEFAULT_BOOT_SECTORS = 128;
const ROOT_SECTORS = 1024;

interface ImageSpec {
  fat?: 'FAT32' | 'FAT16';
  /** Boot partition size in sectors, when a fixture needs a longer root chain. */
  bootSectors?: number;
  /** FAT size in sectors, so a test can claim a FAT larger than the partition. */
  fatSizeSectors?: number;
  /** A root directory of this many chained clusters, with `tailFiles` written in the last one only. `markerInFirstCluster` puts an
   * end-of-directory marker part way through the first cluster, as a shrunk directory does, and leaves the chain going anyway. */
  rootChain?: { clusters: number; tailFiles: string[]; markerInFirstCluster?: boolean };
  label?: string;
  /** Names written as real directory entries in the boot partition's root directory. */
  files?: string[];
  /** Extra entries that must be skipped: long-file-name entries, a volume label, a deleted file. */
  noise?: boolean;
  /** Partition type byte for the boot partition; 0x0c is FAT32 LBA, 0x83 is Linux. */
  partitionType?: number;
  /** Omit the 0x55AA signature at the end of the MBR. */
  noMbrSignature?: boolean;
  /** Claim more sectors in a partition entry than the file holds: 1 cuts inside the boot partition, 2 inside the root one. */
  truncateIn?: 1 | 2;
  /** Overwrite bytes per sector in the boot sector. */
  bytesPerSector?: number;
  /** Write no partition entries at all. */
  noPartitions?: boolean;
  /** Only a GPT protective entry. */
  gpt?: boolean;
  /** Leave the root directory empty (no end-of-directory entries beyond the first zero byte). */
  emptyRoot?: boolean;
}

/** One 32-byte directory entry with an 8.3 name. */
function dirEntry(name: string, options: { attributes?: number; deleted?: boolean } = {}): Buffer {
  const entry = Buffer.alloc(32, 0);
  const isDot = name === '.' || name === '..';
  const dot = name.lastIndexOf('.');
  const base = (isDot ? name : dot === -1 ? name : name.slice(0, dot)).toUpperCase().padEnd(8, ' ');
  const ext = (isDot || dot === -1 ? '' : name.slice(dot + 1)).toUpperCase().padEnd(3, ' ');
  entry.write(base.slice(0, 8), 0, 'latin1');
  entry.write(ext.slice(0, 3), 8, 'latin1');
  entry[11] = options.attributes ?? 0x20;
  if (options.deleted) entry[0] = 0xe5;
  return entry;
}

/** Build an image file that has the shape the checker reads, and return its path. */
function makeImage(spec: ImageSpec = {}): string {
  const fat = spec.fat ?? 'FAT32';
  const bootSectors = spec.bootSectors ?? DEFAULT_BOOT_SECTORS;
  const fatSizeSectors = spec.fatSizeSectors ?? FAT_SIZE_SECTORS;
  const totalBytes = (START_LBA + bootSectors + ROOT_SECTORS) * SECTOR;
  const image = Buffer.alloc(totalBytes);

  if (!spec.noMbrSignature) {
    image[510] = 0x55;
    image[511] = 0xaa;
  }
  if (!spec.noPartitions) {
    const entries = spec.gpt ? [0xee] : [spec.partitionType ?? 0x0c, 0x83];
    entries.forEach((type, i) => {
      const at = 446 + i * 16;
      image[at] = i === 0 ? 0x80 : 0x00;
      image[at + 4] = type;
      const start = i === 0 ? START_LBA : START_LBA + bootSectors;
      const count = i === 0 ? bootSectors : ROOT_SECTORS;
      image.writeUInt32LE(start, at + 8);
      image.writeUInt32LE(spec.truncateIn === i + 1 ? count * 64 : count, at + 12);
    });
  }

  const boot = START_LBA * SECTOR;
  image[boot] = 0xeb;
  image[boot + 1] = 0x3c;
  image[boot + 2] = 0x90;
  image.write('MSWIN4.1', boot + 3, 'latin1');
  image.writeUInt16LE(spec.bytesPerSector ?? SECTOR, boot + 11);
  image[boot + 13] = 1;
  image.writeUInt16LE(RESERVED_SECTORS, boot + 14);
  image[boot + 16] = FAT_COUNT;
  image.writeUInt16LE(fat === 'FAT32' ? 0 : 16, boot + 17);
  image[boot + 21] = 0xf8;
  image.writeUInt16LE(fat === 'FAT32' ? 0 : fatSizeSectors, boot + 22);
  image.writeUInt32LE(bootSectors, boot + 32);
  const fatStart = boot + RESERVED_SECTORS * SECTOR;
  if (fat === 'FAT32') {
    image.writeUInt32LE(fatSizeSectors, boot + 36);
    image.writeUInt32LE(2, boot + 44);
    image.writeUInt16LE(1, boot + 48);
    image.writeUInt16LE(6, boot + 50);
    image.write((spec.label ?? 'bootfs').padEnd(11, ' '), boot + 71, 'latin1');
    image.write('FAT32   ', boot + 82, 'latin1');
  } else {
    image.write((spec.label ?? 'boot').padEnd(11, ' '), boot + 43, 'latin1');
    image.write('FAT16   ', boot + 54, 'latin1');
  }
  image[boot + 510] = 0x55;
  image[boot + 511] = 0xaa;

  // The root directory: for FAT32 the first cluster after the reserved sectors and every FAT, for FAT16 the fixed region there.
  const dataStart = boot + (RESERVED_SECTORS + FAT_COUNT * fatSizeSectors) * SECTOR;
  if (fat === 'FAT32' && spec.rootChain) {
    for (let i = 0; i < spec.rootChain.clusters; i++) {
      const cluster = 2 + i;
      const next = i + 1 < spec.rootChain.clusters ? cluster + 1 : 0x0fffffff;
      image.writeUInt32LE(next, fatStart + cluster * 4);
    }
    for (let i = 0; i < spec.rootChain.clusters; i++) {
      const clusterStart = dataStart + i * SECTOR;
      // A full cluster of 16 entries (512 bytes / 32) has no end-of-directory marker, so the chain continues; a short one would
      // end the directory there, which is exactly what the marker case exercises.
      const filler = i === 0 && spec.rootChain.markerInFirstCluster ? 3 : 16;
      const names = i + 1 < spec.rootChain.clusters ? Array.from({ length: filler }, (_, n) => `f${i}-${n}.TXT`) : spec.rootChain.tailFiles;
      names.forEach((name, n) => dirEntry(name).copy(image, clusterStart + n * 32));
    }
  } else {
    if (fat === 'FAT32') image.writeUInt32LE(0x0fffffff, fatStart + 2 * 4);
    let at = dataStart;
    if (!spec.emptyRoot) {
      if (spec.noise) {
        // A long-file-name entry (attribute 0x0f), a volume label (0x08) and a deleted file (0xe5 first byte).
        at += dirEntry('LONGFI~1.IMG', { attributes: 0x0f }).copy(image, at);
        at += dirEntry('BOOTPART', { attributes: 0x08 }).copy(image, at);
        at += dirEntry('gone.txt', { deleted: true }).copy(image, at);
      }
      for (const name of spec.files ?? []) at += dirEntry(name).copy(image, at);
    }
  }

  const path = join(tmpDir(), 'pi-os.img');
  writeFileSync(path, image);
  return path;
}

describe('the master boot record', () => {
  it('reads a FAT boot partition and its geometry', () => {
    const image = Buffer.alloc(SECTOR);
    image[510] = 0x55;
    image[511] = 0xaa;
    image[446] = 0x80;
    image[450] = 0x0c;
    image.writeUInt32LE(START_LBA, 454);
    image.writeUInt32LE(DEFAULT_BOOT_SECTORS, 458);
    expect(parseMbr(image)).toEqual([{ index: 0, type: 0x0c, bootable: true, startLba: START_LBA, sectorCount: DEFAULT_BOOT_SECTORS }]);
  });

  it('returns nothing without the 0x55AA signature, and skips empty entries', () => {
    expect(parseMbr(Buffer.alloc(SECTOR))).toEqual([]);
    const image = Buffer.alloc(SECTOR);
    image[510] = 0x55;
    image[511] = 0xaa;
    image.writeUInt32LE(2048, 446 + 8);
    image.writeUInt32LE(4096, 446 + 12);
    expect(parseMbr(image)).toHaveLength(1);
  });
});

describe('the FAT boot sector', () => {
  it('reads FAT32 geometry from the fields and the type string', () => {
    const sector = readFileSync(makeImage({ fat: 'FAT32', label: 'bootfs' })).subarray(START_LBA * SECTOR, START_LBA * SECTOR + SECTOR);
    expect(parseFatBootSector(sector)).toEqual({
      fat: 'FAT32', bytesPerSector: 512, sectorsPerCluster: 1, reservedSectors: RESERVED_SECTORS, fatCount: FAT_COUNT,
      fatSizeSectors: FAT_SIZE_SECTORS, rootEntries: 0, rootCluster: 2, volumeLabel: 'bootfs',
    });
  });

  it('refuses a boot sector with impossible geometry', () => {
    const sector = Buffer.alloc(SECTOR);
    sector[0] = 0xeb;
    sector.writeUInt16LE(0, 11);
    sector[13] = 8;
    sector.writeUInt16LE(32, 14);
    sector[16] = 2;
    const parsed = parseFatBootSector(sector);
    expect('why' in parsed && parsed.why).toContain('0 bytes per sector');
  });
});

describe('the root directory', () => {
  it('lists 8.3 names and skips long-name entries, labels, dot entries and deleted files', () => {
    const block = Buffer.concat([
      dirEntry('.'),
      dirEntry('..'),
      dirEntry('LONGFI~1.IMG', { attributes: 0x0f }),
      dirEntry('BOOTPART', { attributes: 0x08 }),
      dirEntry('gone.txt', { deleted: true }),
      dirEntry('KERNEL8.IMG'),
      dirEntry('CMDLINE.TXT'),
      Buffer.alloc(32),
    ]);
    expect(parseDirectoryEntries(block)).toEqual(['kernel8.img', 'cmdline.txt']);
  });

  it('follows the root cluster of a FAT32 volume and the fixed region of a FAT16 one, at two geometries', () => {
    // Two geometries on purpose. At the first the root sits at sector 48 of the partition; at the second (32 reserved plus two FATs
    // of 100 sectors) it sits at sector 232. A reader that replaced the offset with the constant 48 would pass the first and fail
    // the second, which is the defect this test exists to catch: code and fixture agreeing on a number.
    for (const fat of ['FAT32', 'FAT16'] as const)
    for (const geometry of [{ fatSizeSectors: FAT_SIZE_SECTORS, bootSectors: DEFAULT_BOOT_SECTORS }, { fatSizeSectors: 100, bootSectors: 512 }]) {
      const path = makeImage({ fat, files: ['BOOTCODE.BIN', 'START.ELF'], ...geometry });
      const fd = openSync(path, 'r');
      try {
        const sector = readFileSync(path).subarray(START_LBA * SECTOR, START_LBA * SECTOR + SECTOR);
        const boot = parseFatBootSector(sector);
        if ('why' in boot) throw new Error(boot.why);
        // Both terms of the offset matter, and so does the geometry: 32 + 2 * 8 = 48 sectors in, 32 + 2 * 100 = 232 in.
        expect(boot.fatSizeSectors).toBe(geometry.fatSizeSectors);
        expect(readRootDirectory(fd, START_LBA * SECTOR, geometry.bootSectors * SECTOR, boot)).toEqual({
          names: ['bootcode.bin', 'start.elf'],
          truncated: false,
        });
      } finally {
        closeSync(fd);
      }
    }
  });

  it('names only files the Pi actually boots from', () => {
    expect(PI_BOOT_FILES).toContain('bootcode.bin');
    expect(PI_BOOT_FILES).toContain('kernel8.img');
    expect(PI_BOOT_FILES).toContain('cmdline.txt');
  });
});

describe('inspecting an image', () => {
  it('accepts a FAT32 image and names the boot files it found in the root directory', () => {
    const path = makeImage({ files: ['BOOTCODE.BIN', 'START4.ELF', 'KERNEL8.IMG', 'CMDLINE.TXT'], noise: true });
    const verdict = inspectPiImage(path);
    expect(verdict.state).toBe('ok');
    if (verdict.state !== 'ok') throw new Error('expected ok');
    expect(verdict.boot.fat).toBe('FAT32');
    expect(verdict.boot.offsetBytes).toBe(START_LBA * SECTOR);
    expect(verdict.boot.sizeBytes).toBe(DEFAULT_BOOT_SECTORS * SECTOR);
    expect(verdict.bootFiles).toEqual(['bootcode.bin', 'start4.elf', 'kernel8.img', 'cmdline.txt']);
    expect(verdict.warnings).toEqual([]);
    // The noise entries are not reported as files.
    expect(verdict.rootEntries).not.toContain('bootpart');
    expect(verdict.rootEntries).not.toContain('gone.txt');
  });

  it('accepts a FAT16 image', () => {
    const verdict = inspectPiImage(makeImage({ fat: 'FAT16', label: 'boot', files: ['KERNEL.IMG'] }));
    expect(verdict.state).toBe('ok');
    if (verdict.state !== 'ok') throw new Error('expected ok');
    expect(verdict.boot.fat).toBe('FAT16');
    expect(verdict.boot.label).toBe('boot');
    expect(verdict.bootFiles).toEqual(['kernel.img']);
  });

  it('warns about an empty root directory instead of refusing', () => {
    const verdict = inspectPiImage(makeImage({ emptyRoot: true }));
    expect(verdict.state).toBe('ok');
    if (verdict.state !== 'ok') throw new Error('expected ok');
    expect(verdict.warnings[0]).toContain('root directory is empty');
    expect(describeImageVerdict(verdict)).toContain('root directory is empty');
  });

  it('warns when the root holds names but no Pi boot files', () => {
    const verdict = inspectPiImage(makeImage({ files: ['README.TXT', 'PHOTOS'] }));
    expect(verdict.state).toBe('ok');
    if (verdict.state !== 'ok') throw new Error('expected ok');
    expect(verdict.warnings[0]).toContain('2 names');
    expect(verdict.warnings[0]).toContain('will not boot');
  });

  it('refuses a path with no file, and a directory', () => {
    const missingVerdict = inspectPiImage(join(tmpDir(), 'nothing-here.img'));
    expect(missingVerdict.state).toBe('rejected');
    if (missingVerdict.state === 'rejected') expect(missingVerdict.why).toContain('There is no file at');

    const dir = tmpDir();
    mkdirSync(join(dir, 'folder.img'));
    const dirVerdict = inspectPiImage(join(dir, 'folder.img'));
    if (dirVerdict.state !== 'rejected') throw new Error('expected a refusal');
    expect(dirVerdict.why).toContain('is not a file');
  });

  it('refuses a file too small to hold a partition table', () => {
    const path = join(tmpDir(), 'tiny.img');
    writeFileSync(path, Buffer.alloc(100));
    const verdict = inspectPiImage(path);
    if (verdict.state !== 'rejected') throw new Error('expected a refusal');
    expect(verdict.why).toContain('too small');
  });

  it('refuses a file with no partition table, and names compression as the likely cause', () => {
    const path = join(tmpDir(), 'random.img');
    writeFileSync(path, Buffer.alloc(4096, 7));
    const verdict = inspectPiImage(path);
    if (verdict.state !== 'rejected') throw new Error('expected a refusal');
    expect(verdict.why).toContain('does not start with a partition table');
    expect(verdict.why).toContain('unpack it first');
  });

  it('refuses a GPT image with a sentence that says why', () => {
    const verdict = inspectPiImage(makeImage({ gpt: true }));
    if (verdict.state !== 'rejected') throw new Error('expected a refusal');
    expect(verdict.why).toContain('GPT');
    expect(verdict.why).toContain('MBR');
  });

  it('refuses a disk with no FAT partition and names the types it found', () => {
    const verdict = inspectPiImage(makeImage({ partitionType: 0x83 }));
    if (verdict.state !== 'rejected') throw new Error('expected a refusal');
    expect(verdict.why).toContain('no FAT boot partition');
    expect(verdict.why).toContain('0x83');
  });

  it('refuses a cut inside the boot partition, naming the partition and the byte it claims', () => {
    const verdict = inspectPiImage(makeImage({ truncateIn: 1 }));
    if (verdict.state !== 'rejected') throw new Error('expected a refusal');
    expect(verdict.why).toContain('partition 1');
    expect(verdict.why).toContain('truncated');
  });

  it('refuses a cut inside the root partition too, which the boot partition alone would not show', () => {
    const verdict = inspectPiImage(makeImage({ truncateIn: 2 }));
    if (verdict.state !== 'rejected') throw new Error('expected a refusal');
    expect(verdict.why).toContain('partition 2');
  });

  it('refuses a boot sector whose FAT is larger than the partition, instead of throwing', () => {
    // (32 reserved + 2 FATs x 0xFFFFFFFF sectors) x 512 bytes is far past this partition: a damaged or hostile boot sector.
    const verdict = inspectPiImage(makeImage({ fatSizeSectors: 0xffffffff }));
    expect(verdict.state).toBe('rejected');
    if (verdict.state !== 'rejected') throw new Error('expected a refusal');
    expect(verdict.why).toContain("the boot partition's FAT is larger than the partition, so the image is damaged");
  });

  it('reports a root directory longer than the cap as incomplete, and never as missing its boot files', () => {
    // 300 chained clusters with kernel8.img in the last one: past the 256-cluster cap, so the listing is a prefix.
    // This case also depends on the behaviour recorded as the first ledger row in the pack: the end-of-directory marker is only
    // honoured when it is the first entry of a cluster, so a full cluster of names keeps the walk going. If that marker handling is
    // fixed, this fixture has to be rebuilt (its filler clusters must not end in a marker) or this test fails for the wrong reason.
    const verdict = inspectPiImage(makeImage({ bootSectors: 512, rootChain: { clusters: 300, tailFiles: ['KERNEL8.IMG'] } }));
    expect(verdict.state).toBe('ok');
    if (verdict.state !== 'ok') throw new Error('expected ok');
    expect(verdict.warnings).toHaveLength(1);
    expect(verdict.warnings[0]).toContain('longer than this check reads');
    expect(verdict.warnings[0]).not.toContain('will not boot');
    expect(verdict.bootFiles).toEqual([]);
    expect(describeImageVerdict(verdict)).not.toContain('will not boot');
  });

  it('stops the walk at an end-of-directory marker part way through a cluster', () => {
    // A shrunk directory: three entries, then the marker, then clusters that are no longer part of the directory but are still
    // chained. The names past the marker are stale and must not be reported, and the listing is complete, not truncated.
    const block = Buffer.concat([dirEntry('ONE.TXT'), dirEntry('TWO.TXT'), Buffer.alloc(32), dirEntry('STALE.TXT')]);
    expect(parseDirectoryBlock(block)).toEqual({ names: ['one.txt', 'two.txt'], ended: true });
    expect(parseDirectoryEntries(block)).toEqual(['one.txt', 'two.txt']);
    // A full block with no marker continues.
    expect(parseDirectoryBlock(Buffer.concat([dirEntry('A.TXT'), dirEntry('B.TXT')])).ended).toBe(false);
  });

  it('does not report the stale names past the marker in a real image', () => {
    const verdict = inspectPiImage(makeImage({ bootSectors: 512, rootChain: { clusters: 4, tailFiles: ['KERNEL8.IMG'], markerInFirstCluster: true } }));
    if (verdict.state !== 'ok') throw new Error('expected ok');
    expect(verdict.rootEntries).toEqual(['f0-0.txt', 'f0-1.txt', 'f0-2.txt']);
    expect(verdict.bootFiles).toEqual([]);
    // Complete, not truncated: the directory really did end there.
    expect(verdict.warnings[0]).toContain('will not boot');
    expect(verdict.warnings[0]).not.toContain('longer than this check reads');
  });

  it('finds the boot files in a root directory that fits under the cap', () => {
    const verdict = inspectPiImage(makeImage({ bootSectors: 512, rootChain: { clusters: 4, tailFiles: ['KERNEL8.IMG', 'CMDLINE.TXT'] } }));
    if (verdict.state !== 'ok') throw new Error('expected ok');
    expect(verdict.warnings).toEqual([]);
    expect(verdict.bootFiles).toEqual(['kernel8.img', 'cmdline.txt']);
  });

  it('counts kernel7.img, the kernel a 32-bit image boots on a Pi 2 or 3', () => {
    const verdict = inspectPiImage(makeImage({ files: ['KERNEL7.IMG'] }));
    if (verdict.state !== 'ok') throw new Error('expected ok');
    expect(verdict.bootFiles).toEqual(['kernel7.img']);
  });

  it('refuses a boot partition that is not FAT', () => {
    const verdict = inspectPiImage(makeImage({ bytesPerSector: 0 }));
    if (verdict.state !== 'rejected') throw new Error('expected a refusal');
    expect(verdict.why).toContain('not a FAT volume');
  });

  it('gives one sentence per verdict, and the ready one names what it found', () => {
    const ready = inspectPiImage(makeImage({ files: ['BOOTCODE.BIN'] }));
    const line = describeImageVerdict(ready);
    expect(line).toContain('FAT32');
    expect(line).toContain(`byte ${START_LBA * SECTOR}`);
    expect(line).toContain('bootcode.bin');
    expect(line).not.toContain('will not boot');

    const refused = inspectPiImage(join(tmpDir(), 'absent.img'));
    expect(describeImageVerdict(refused)).toContain('There is no file at');
  });
});
