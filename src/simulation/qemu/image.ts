// Is this file a Raspberry Pi OS image, and what will the board see when it starts from it? Phase 1 of
// docs/PLAN-RASPBERRY-PI.md: "Pick a Pi OS image, boot raspi3b". A bad image is the likeliest way a first boot fails quietly, so
// this check runs before QEMU is started and refuses with a sentence instead of letting the board print nothing for a minute.
//
// What it reads: the master boot record, the partition entry of the FAT boot partition, and that partition's FAT boot sector. It
// also looks for the names of the Pi's own boot files in the first megabyte of the boot partition, and reports what it saw as an
// advisory, never as the verdict: a name found there is a hint, not proof, and its absence is a warning, not a refusal.
//
// What it does not read: the kernel itself, the FAT directory structure, or the rest of the image. A well-formed FAT boot
// partition with nothing in it passes the structural check, and the advisory line is the only thing that would say so.
//
// Nothing here starts QEMU, writes to the image, or needs the network. The file is opened read-only and closed before returning.

import { closeSync, openSync, readSync, statSync } from 'node:fs';

/** A partition from the master boot record. */
export interface MbrPartition {
  index: number;
  /** The MBR type byte: 0x0c is FAT32 LBA, 0x0e is FAT16 LBA, 0x0b is FAT32 CHS, 0xee is a GPT protective entry. */
  type: number;
  bootable: boolean;
  startLba: number;
  sectorCount: number;
}

export interface FatBootSector {
  fat: 'FAT16' | 'FAT32';
  bytesPerSector: number;
  sectorsPerCluster: number;
  volumeLabel: string;
}

export type PiImageVerdict =
  | {
      state: 'ok';
      path: string;
      sizeBytes: number;
      boot: { offsetBytes: number; sizeBytes: number; fat: 'FAT16' | 'FAT32'; label: string };
      /** Pi boot file names seen in the first megabyte of the boot partition. Advisory only. */
      bootFiles: string[];
      /** Things worth telling the user that do not stop the boot. */
      warnings: string[];
    }
  | { state: 'rejected'; path: string; why: string };

const SECTOR = 512;
const FAT_TYPES = new Set([0x0b, 0x0c, 0x0e]);
const GPT_PROTECTIVE = 0xee;

/** The names a Pi's boot partition carries. Used only for the advisory scan. */
export const PI_BOOT_FILES = ['bootcode.bin', 'start.elf', 'start4.elf', 'start_cd.elf', 'kernel.img', 'kernel8.img', 'cmdline.txt', 'config.txt'];

/** Read the four 16-byte partition entries. Returns an empty list when the 0x55AA signature is not there: that is not a disk
 * image with a partition table, whatever else it may be. */
export function parseMbr(sector: Buffer): MbrPartition[] {
  if (sector.length < SECTOR) return [];
  if (sector[510] !== 0x55 || sector[511] !== 0xaa) return [];
  const out: MbrPartition[] = [];
  for (let i = 0; i < 4; i++) {
    const at = 446 + i * 16;
    const type = sector[at + 4];
    const startLba = sector.readUInt32LE(at + 8);
    const sectorCount = sector.readUInt32LE(at + 12);
    if (type === 0 && sectorCount === 0) continue;
    out.push({ index: i, type, bootable: sector[at] === 0x80, startLba, sectorCount });
  }
  return out;
}

/**
 * Read the FAT boot sector. The FAT type is decided by the fields, as the specification requires: a zero root-entry count and a
 * zero 16-bit FAT size mean FAT32, and the type strings at 0x36 and 0x52 are checked as a second opinion. A boot sector whose
 * geometry is impossible (zero bytes per sector, a cluster smaller than a sector, no FATs) is refused.
 */
export function parseFatBootSector(sector: Buffer): FatBootSector | { why: string } {
  if (sector.length < SECTOR) return { why: 'the boot partition is shorter than one sector' };
  const jump = sector[0];
  if (jump !== 0xeb && jump !== 0xe9) return { why: 'the boot partition does not start with a boot sector' };
  const bytesPerSector = sector.readUInt16LE(11);
  const sectorsPerCluster = sector[13];
  const reserved = sector.readUInt16LE(14);
  const fatCount = sector[16];
  const rootEntries = sector.readUInt16LE(17);
  const fatSize16 = sector.readUInt16LE(22);
  const fatSize32 = sector.readUInt32LE(36);
  if (![512, 1024, 2048, 4096].includes(bytesPerSector)) return { why: `the boot sector claims ${bytesPerSector} bytes per sector` };
  if (sectorsPerCluster === 0 || (sectorsPerCluster & (sectorsPerCluster - 1)) !== 0) {
    return { why: `the boot sector claims ${sectorsPerCluster} sectors per cluster, which is not a power of two` };
  }
  if (reserved === 0 || fatCount === 0) return { why: 'the boot sector has no reserved sectors or no FAT' };
  const isFat32 = rootEntries === 0 && fatSize16 === 0 && fatSize32 > 0;
  const labelOffset = isFat32 ? 71 : 43;
  const typeString = sector.subarray(isFat32 ? 82 : 54, (isFat32 ? 82 : 54) + 8).toString('latin1');
  const label = sector.subarray(labelOffset, labelOffset + 11).toString('latin1').replace(/\0/g, ' ').trim();
  if (isFat32 && typeString !== 'FAT32   ') return { why: 'the boot sector has FAT32 geometry but does not say FAT32' };
  if (!isFat32 && !typeString.startsWith('FAT')) return { why: 'the boot sector has FAT16 geometry but does not say FAT' };
  return { fat: isFat32 ? 'FAT32' : 'FAT16', bytesPerSector, sectorsPerCluster, volumeLabel: label };
}

/** The Pi boot file names that appear in this buffer, in the order of PI_BOOT_FILES. Case-sensitive: FAT stores upper case. */
export function scanBootFileNames(buffer: Buffer): string[] {
  const text = buffer.toString('latin1').toUpperCase();
  return PI_BOOT_FILES.filter((name) => text.includes(name.toUpperCase()));
}

/** Read `length` bytes at `offset`, or fewer when the file ends first. */
function readAt(fd: number, offset: number, length: number): Buffer {
  const buffer = Buffer.alloc(length);
  const read = readSync(fd, buffer, 0, length, offset);
  return buffer.subarray(0, read);
}

/**
 * Check the image the user picked. Returns a verdict with a sentence for the user, never throws: a missing file, a directory, a
 * truncated download and a file that is simply not an image all come back as `rejected` with a reason.
 */
export function inspectPiImage(path: string): PiImageVerdict {
  const rejected = (why: string): PiImageVerdict => ({ state: 'rejected', path, why });

  let size: number;
  try {
    const stat = statSync(path);
    if (!stat.isFile()) return rejected(`${path} is not a file. Pick the Raspberry Pi OS image itself.`);
    size = stat.size;
  } catch {
    return rejected(`There is no file at ${path}.`);
  }
  if (size < SECTOR) return rejected(`${path} is ${size} bytes, too small to hold a partition table.`);

  let fd: number;
  try {
    fd = openSync(path, 'r');
  } catch (e) {
    return rejected(`${path} could not be opened: ${e instanceof Error ? e.message : String(e)}`);
  }

  try {
    const partitions = parseMbr(readAt(fd, 0, SECTOR));
    if (partitions.length === 0) {
      return rejected(`${path} does not start with a partition table, so it is not a Raspberry Pi OS image (a compressed .xz or .zip is not one either: unpack it first).`);
    }
    if (partitions.length === 1 && partitions[0].type === GPT_PROTECTIVE) {
      return rejected(`${path} uses a GPT partition table, which this version does not read yet. Raspberry Pi OS images use an MBR table.`);
    }
    const boot = partitions.find((p) => FAT_TYPES.has(p.type));
    if (!boot) {
      const types = partitions.map((p) => `0x${p.type.toString(16).padStart(2, '0')}`).join(', ');
      return rejected(`${path} has no FAT boot partition (its partitions are ${types}). A Raspberry Pi OS image has one, and the board boots from it.`);
    }
    const offsetBytes = boot.startLba * SECTOR;
    const sizeBytes = boot.sectorCount * SECTOR;
    if (offsetBytes + sizeBytes > size) {
      return rejected(
        `${path} is ${size} bytes but its boot partition claims to run to ${offsetBytes + sizeBytes} bytes, so the image is truncated or was copied before it finished downloading.`,
      );
    }
    const fat = parseFatBootSector(readAt(fd, offsetBytes, SECTOR));
    if ('why' in fat) return rejected(`${path}: the boot partition is not a FAT volume this app can read: ${fat.why}.`);

    // Advisory only: the names a Pi boot partition carries, looked for in its first megabyte.
    const bootFiles = scanBootFileNames(readAt(fd, offsetBytes, Math.min(sizeBytes, 1024 * 1024)));
    const warnings: string[] = [];
    if (bootFiles.length === 0) {
      warnings.push(
        'None of the Raspberry Pi boot files (bootcode.bin, start.elf, kernel8.img, cmdline.txt) appear in the boot partition. A formatted card would look like this, and it will not boot.',
      );
    }
    return {
      state: 'ok',
      path,
      sizeBytes: size,
      boot: { offsetBytes, sizeBytes, fat: fat.fat, label: fat.volumeLabel },
      bootFiles,
      warnings,
    };
  } finally {
    closeSync(fd);
  }
}

/** One sentence for the user. A ready image names the partition it will boot from; a rejected one says what is wrong with it. */
export function describeImageVerdict(verdict: PiImageVerdict): string {
  if (verdict.state === 'rejected') return verdict.why;
  const label = verdict.boot.label ? ` labelled ${verdict.boot.label}` : '';
  const files = verdict.bootFiles.length > 0 ? ` It carries ${verdict.bootFiles.join(', ')}.` : '';
  const warning = verdict.warnings.length > 0 ? ` ${verdict.warnings[0]}` : '';
  return `${verdict.path} is a ${verdict.boot.fat} boot partition${label} at byte ${verdict.boot.offsetBytes}, ${Math.round(verdict.boot.sizeBytes / (1024 * 1024))} MB.${files}${warning}`;
}
