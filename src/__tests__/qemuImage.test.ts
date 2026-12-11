// The image check behind the Raspberry Pi boards (Phase 1 of docs/PLAN-RASPBERRY-PI.md). There is no Raspberry Pi OS image in this
// box and nothing here downloads one: every case builds a small image on disk with the structures the checker reads - a master boot
// record, a FAT boot partition, a boot sector - so the reader is tested against bytes it did not produce itself.
import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  PI_BOOT_FILES, describeImageVerdict, inspectPiImage, parseFatBootSector, parseMbr, scanBootFileNames,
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

interface ImageSpec {
  fat?: 'FAT32' | 'FAT16';
  label?: string;
  /** Names written into the first megabyte of the boot partition, as FAT stores them: upper case. */
  files?: string[];
  /** Partition type byte; 0x0c is FAT32 LBA, 0x83 is Linux. */
  partitionType?: number;
  /** Omit the 0x55AA signature at the end of the MBR. */
  noMbrSignature?: boolean;
  /** Claim more sectors in the partition entry than the file holds. */
  truncate?: boolean;
  /** Overwrite bytes per sector in the boot sector. */
  bytesPerSector?: number;
  /** Write no partition entries at all. */
  noPartitions?: boolean;
  /** Only a GPT protective entry. */
  gpt?: boolean;
}

/** Build an image file that has the shape the checker reads, and return its path. */
function makeImage(spec: ImageSpec = {}): string {
  const fat = spec.fat ?? 'FAT32';
  const bootSectors = 8192; // 4 MB of boot partition
  const totalBytes = (START_LBA + bootSectors) * SECTOR;
  const image = Buffer.alloc(totalBytes);

  if (!spec.noMbrSignature) {
    image[510] = 0x55;
    image[511] = 0xaa;
  }
  if (!spec.noPartitions) {
    const entries = spec.gpt ? [0xee] : [spec.partitionType ?? 0x0c];
    entries.forEach((type, i) => {
      const at = 446 + i * 16;
      image[at] = i === 0 ? 0x80 : 0x00;
      image[at + 4] = type;
      image.writeUInt32LE(START_LBA, at + 8);
      image.writeUInt32LE(spec.truncate ? bootSectors * 4 : bootSectors, at + 12);
    });
  }

  const boot = START_LBA * SECTOR;
  image[boot] = 0xeb;
  image[boot + 1] = 0x3c;
  image[boot + 2] = 0x90;
  image.write('MSWIN4.1', boot + 3, 'latin1');
  image.writeUInt16LE(spec.bytesPerSector ?? SECTOR, boot + 11);
  image[boot + 13] = 8;
  image.writeUInt16LE(32, boot + 14);
  image[boot + 16] = 2;
  image.writeUInt16LE(fat === 'FAT32' ? 0 : 512, boot + 17);
  image[boot + 21] = 0xf8;
  image.writeUInt16LE(fat === 'FAT32' ? 0 : 32, boot + 22);
  image.writeUInt32LE(bootSectors, boot + 32);
  if (fat === 'FAT32') {
    image.writeUInt32LE(1024, boot + 36);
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

  // Names inside the first megabyte of the partition, clear of the boot sector's own fields.
  (spec.files ?? []).forEach((name, i) => image.write(name, boot + 1024 + i * 32, 'latin1'));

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
    image.writeUInt32LE(8192, 458);
    expect(parseMbr(image)).toEqual([{ index: 0, type: 0x0c, bootable: true, startLba: START_LBA, sectorCount: 8192 }]);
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
    const path = makeImage({ fat: 'FAT32', label: 'bootfs' });
    const sector = readFileSync(path).subarray(START_LBA * SECTOR, START_LBA * SECTOR + SECTOR);
    expect(parseFatBootSector(sector)).toEqual({ fat: 'FAT32', bytesPerSector: 512, sectorsPerCluster: 8, volumeLabel: 'bootfs' });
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

describe('the boot file names', () => {
  it('finds names regardless of case', () => {
    const buffer = Buffer.from('BOOTCODE.BIN\0\0\0KERNEL8.IMG\0', 'latin1');
    expect(scanBootFileNames(buffer)).toEqual(['bootcode.bin', 'kernel8.img']);
  });

  it('names only files the Pi actually boots from', () => {
    expect(PI_BOOT_FILES).toContain('bootcode.bin');
    expect(PI_BOOT_FILES).toContain('kernel8.img');
    expect(PI_BOOT_FILES).toContain('cmdline.txt');
  });
});

describe('inspecting an image', () => {
  it('accepts a FAT32 image and reports the partition and the boot files it saw', () => {
    const path = makeImage({ files: ['BOOTCODE.BIN', 'START4.ELF', 'KERNEL8.IMG', 'CMDLINE.TXT'] });
    const verdict = inspectPiImage(path);
    expect(verdict.state).toBe('ok');
    if (verdict.state !== 'ok') throw new Error('expected ok');
    expect(verdict.boot.fat).toBe('FAT32');
    expect(verdict.boot.offsetBytes).toBe(START_LBA * SECTOR);
    expect(verdict.boot.sizeBytes).toBe(8192 * SECTOR);
    expect(verdict.bootFiles).toEqual(['bootcode.bin', 'start4.elf', 'kernel8.img', 'cmdline.txt']);
    expect(verdict.warnings).toEqual([]);
  });

  it('accepts a FAT16 image', () => {
    const verdict = inspectPiImage(makeImage({ fat: 'FAT16', label: 'boot', files: ['KERNEL.IMG'] }));
    expect(verdict.state).toBe('ok');
    if (verdict.state !== 'ok') throw new Error('expected ok');
    expect(verdict.boot.fat).toBe('FAT16');
    expect(verdict.boot.label).toBe('boot');
  });

  it('passes a partition with no Pi files, and warns instead of refusing', () => {
    const verdict = inspectPiImage(makeImage({ files: [] }));
    expect(verdict.state).toBe('ok');
    if (verdict.state !== 'ok') throw new Error('expected ok');
    expect(verdict.warnings).toHaveLength(1);
    expect(verdict.warnings[0]).toContain('will not boot');
    expect(describeImageVerdict(verdict)).toContain('will not boot');
  });

  it('refuses a path with no file, and a directory', () => {
    const missing = join(tmpDir(), 'nothing-here.img');
    const missingVerdict = inspectPiImage(missing);
    expect(missingVerdict.state).toBe('rejected');
    if (missingVerdict.state === 'rejected') expect(missingVerdict.why).toContain('There is no file at');

    const dir = tmpDir();
    mkdirSync(join(dir, 'folder.img'));
    const dirVerdict = inspectPiImage(join(dir, 'folder.img'));
    expect(dirVerdict.state).toBe('rejected');
    if (dirVerdict.state === 'rejected') expect(dirVerdict.why).toContain('is not a file');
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

  it('refuses an image whose partition runs past the end of the file', () => {
    const verdict = inspectPiImage(makeImage({ truncate: true }));
    if (verdict.state !== 'rejected') throw new Error('expected a refusal');
    expect(verdict.why).toContain('truncated');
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
