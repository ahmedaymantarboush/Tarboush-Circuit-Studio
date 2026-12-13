// Is this file a Raspberry Pi OS image, and what will the board see when it starts from it? Phase 1 of
// docs/PLAN-RASPBERRY-PI.md: "Pick a Pi OS image, boot raspi3b". A bad image is the likeliest way a first boot fails quietly, so
// this check runs before QEMU is started and refuses with a sentence instead of letting the board print nothing for a minute.
//
// What it reads: the master boot record, the partition entries, and the FAT boot partition's own boot sector. Then it follows the
// root directory of that partition and lists what is in it, so it can say whether the files a Pi boots from are there.
//
// The root directory is the part that matters and the part that is easy to get wrong: on a real Raspberry Pi OS image the boot
// partition is FAT32, the root directory sits several megabytes in (past the reserved sectors and both FATs), and the first
// megabyte holds none of the boot files. A check that scans the start of the partition finds nothing on a good image and says so.
// Read against a real 2026-12-11 Raspberry Pi OS Lite (64-bit) image, the names in that directory are: bootcode.bin, cmdline.txt,
// config.txt, fixup*.dat, kernel8.img, start*.elf, overlays, the dtbs and the licence.
//
// What it does not cover, said plainly. Its fourth limit: the root directory walk stops after 256 clusters, and a directory longer
// than that is reported as incomplete rather than as missing its boot files, so a listing that stops at the cap never becomes a
// "will not boot" claim. It reads the boot partition only: a boot partition that carries the names but not the
// bytes passes here, and only the boot log catches that. The ext4 root partition is never opened, so what is in it is unknown to
// this file. And nothing here has ever been booted: there is no QEMU in the environment this was written in, so twenty-four green
// tests are twenty-four green tests, not a board that started.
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
  reservedSectors: number;
  fatCount: number;
  /** The FAT's size in sectors: the 16-bit field on FAT16, the 32-bit field on FAT32. */
  fatSizeSectors: number;
  /** FAT16 only: the fixed number of root directory entries. */
  rootEntries: number;
  /** FAT32 only: the first cluster of the root directory. */
  rootCluster: number;
  volumeLabel: string;
}

export type PiImageVerdict =
  | {
      state: 'ok';
      path: string;
      sizeBytes: number;
      boot: { offsetBytes: number; sizeBytes: number; fat: 'FAT16' | 'FAT32'; label: string };
      /** Every name in the boot partition's root directory, lower case, in directory order. */
      rootEntries: string[];
      /** The Pi boot file names that are actually there. */
      bootFiles: string[];
      /** Things worth telling the user that do not stop the boot. */
      warnings: string[];
    }
  | { state: 'rejected'; path: string; why: string };

const SECTOR = 512;
const FAT_TYPES = new Set([0x0b, 0x0c, 0x0e]);
const GPT_PROTECTIVE = 0xee;
/** How many directory clusters to follow before giving up: a boot partition's root holds tens of entries, not thousands. When the
 * walk stops here the listing is reported as incomplete, and an incomplete listing never becomes a "will not boot" warning. */
const MAX_ROOT_CLUSTERS = 256;

/** The names a Pi's boot partition carries, as FAT stores them in short form. Used to say what is there. */
export const PI_BOOT_FILES = [
  'bootcode.bin', 'start.elf', 'start4.elf', 'start_cd.elf',
  // kernel7.img is the kernel a 32-bit Raspberry Pi OS image boots on a Pi 2 or 3; kernel8.img is the 64-bit one.
  'kernel.img', 'kernel7.img', 'kernel8.img', 'cmdline.txt', 'config.txt',
];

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
  return {
    fat: isFat32 ? 'FAT32' : 'FAT16',
    bytesPerSector,
    sectorsPerCluster,
    reservedSectors: reserved,
    fatCount,
    fatSizeSectors: isFat32 ? fatSize32 : fatSize16,
    rootEntries,
    rootCluster: isFat32 ? sector.readUInt32LE(44) : 0,
    volumeLabel: label,
  };
}

/**
 * The names in one directory block, and whether the block held the end-of-directory marker.
 *
 * The marker (a first byte of 0x00) ends the whole directory, not the block, and FAT allows it to appear part way through a cluster
 * after entries have been deleted. A reader that only checks the first entry of each cluster keeps walking into clusters that are no
 * longer part of the directory, and reports stale names as if they were there.
 */
export interface DirectoryBlock {
  names: string[];
  /** True when a 0x00 entry ended the directory inside this block. */
  ended: boolean;
}

/** The names in one directory block, in order. Skips deleted entries, the long-file-name entries that precede a name (attribute
 * 0x0F), volume labels (0x08) and the two dot entries. Stops at the entry that marks the end of the directory. */
export function parseDirectoryBlock(buffer: Buffer): DirectoryBlock {
  const names: string[] = [];
  let ended = false;
  for (let at = 0; at + 32 <= buffer.length; at += 32) {
    const first = buffer[at];
    if (first === 0x00) {
      ended = true;
      break;
    }
    if (first === 0xe5) continue;
    const attributes = buffer[at + 11];
    if (attributes === 0x0f) continue;
    if (attributes & 0x08) continue;
    const base = buffer.subarray(at, at + 8).toString('latin1').replace(/\0/g, ' ').trim();
    const ext = buffer.subarray(at + 8, at + 11).toString('latin1').replace(/\0/g, ' ').trim();
    if (base === '.' || base === '..') continue;
    names.push((ext ? `${base}.${ext}` : base).toLowerCase());
  }
  return { names, ended };
}

/** The names in one directory block. A thin wrapper over `parseDirectoryBlock` for callers that do not need the marker. */
export function parseDirectoryEntries(buffer: Buffer): string[] {
  return parseDirectoryBlock(buffer).names;
}

/** Read `length` bytes at `offset`, or fewer when the file ends first. */
function readAt(fd: number, offset: number, length: number): Buffer {
  const buffer = Buffer.alloc(length);
  const read = readSync(fd, buffer, 0, length, offset);
  return buffer.subarray(0, read);
}

/**
 * Every name in the boot partition's root directory. On FAT32 the root is a cluster chain starting at the boot sector's root
 * cluster; on FAT16 it is a fixed region after the FATs. Both are read here, and a chain that leaves the partition stops the walk
 * rather than reading something else.
 */
export interface RootListing {
  /** The names found, in directory order. */
  names: string[];
  /** True when the walk stopped at MAX_ROOT_CLUSTERS with the chain still going: the list is a prefix, not the directory. */
  truncated: boolean;
}

export function readRootDirectory(fd: number, partitionOffset: number, partitionSize: number, boot: FatBootSector): RootListing {
  const clusterBytes = boot.sectorsPerCluster * boot.bytesPerSector;
  const dataStart = partitionOffset + (boot.reservedSectors + boot.fatCount * boot.fatSizeSectors) * boot.bytesPerSector;

  if (boot.fat === 'FAT16') {
    const bytes = Math.min(boot.rootEntries * 32, Math.max(0, partitionOffset + partitionSize - dataStart));
    return { names: parseDirectoryEntries(readAt(fd, dataStart, bytes)), truncated: false };
  }

  const fatOffset = partitionOffset + boot.reservedSectors * boot.bytesPerSector;
  const fat = readAt(fd, fatOffset, boot.fatSizeSectors * boot.bytesPerSector);
  const names: string[] = [];
  let cluster = boot.rootCluster;
  let truncated = false;
  for (let walked = 0; ; walked++) {
    if (cluster < 2) break;
    const offset = dataStart + (cluster - 2) * clusterBytes;
    if (offset + clusterBytes > partitionOffset + partitionSize) break;
    const block = readAt(fd, offset, clusterBytes);
    if (block.length < 32) break;
    const parsed = parseDirectoryBlock(block);
    names.push(...parsed.names);
    // The marker ends the directory wherever it falls in the cluster; a full cluster without one means the chain continues.
    if (parsed.ended || block.length < clusterBytes) break;
    const at = cluster * 4;
    if (at + 4 > fat.length) break;
    const next = fat.readUInt32LE(at) & 0x0fffffff;
    if (next < 2 || next >= 0x0ffffff8) break;
    if (walked + 1 >= MAX_ROOT_CLUSTERS) {
      truncated = true;
      break;
    }
    cluster = next;
  }
  return { names, truncated };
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
      return rejected(
        `${path} does not start with a partition table, so it is not a Raspberry Pi OS image (a compressed .xz or .zip is not one either: unpack it first).`,
      );
    }
    if (partitions.length === 1 && partitions[0].type === GPT_PROTECTIVE) {
      return rejected(`${path} uses a GPT partition table, which this version does not read yet. Raspberry Pi OS images use an MBR table.`);
    }
    // Every partition has to fit inside the file, not only the boot one: a download cut inside the root partition leaves the boot
    // partition whole, and a boot would then fail on the guest's root filesystem instead of here.
    for (const partition of partitions) {
      const end = (partition.startLba + partition.sectorCount) * SECTOR;
      if (end > size) {
        return rejected(
          `${path} is ${size} bytes but partition ${partition.index + 1} claims to run to ${end} bytes, so the image is truncated or was copied before it finished downloading.`,
        );
      }
    }
    const bootPartition = partitions.find((p) => FAT_TYPES.has(p.type));
    if (!bootPartition) {
      const types = partitions.map((p) => `0x${p.type.toString(16).padStart(2, '0')}`).join(', ');
      return rejected(`${path} has no FAT boot partition (its partitions are ${types}). A Raspberry Pi OS image has one, and the board boots from it.`);
    }
    const offsetBytes = bootPartition.startLba * SECTOR;
    const sizeBytes = bootPartition.sectorCount * SECTOR;
    const fat = parseFatBootSector(readAt(fd, offsetBytes, SECTOR));
    if ('why' in fat) return rejected(`${path}: the boot partition is not a FAT volume this app can read: ${fat.why}.`);
    // The FAT is read with a length taken from the image, so the length is checked against the partition first. A boot sector that
    // claims a FAT larger than its own partition is damaged or hostile, and must come back as a sentence, not as a throw.
    const fatBytes = (fat.reservedSectors + fat.fatCount * fat.fatSizeSectors) * fat.bytesPerSector;
    if (fatBytes > sizeBytes) {
      return rejected(`${path}: the boot partition's FAT is larger than the partition, so the image is damaged.`);
    }

    const listing = readRootDirectory(fd, offsetBytes, sizeBytes, fat);
    const rootEntries = listing.names;
    const bootFiles = PI_BOOT_FILES.filter((name) => rootEntries.includes(name));
    const warnings: string[] = [];
    if (listing.truncated) {
      // A prefix is not a directory: an incomplete list cannot support a claim that the boot files are missing.
      warnings.push('The boot partition\'s root directory is longer than this check reads, so the list may be incomplete.');
    } else if (rootEntries.length === 0) {
      warnings.push('The boot partition\'s root directory is empty, so the board would start and find nothing to boot.');
    } else if (bootFiles.length === 0) {
      warnings.push(
        `The boot partition holds ${rootEntries.length} names but none of the Raspberry Pi boot files (bootcode.bin, start.elf, kernel8.img, cmdline.txt), so it will not boot.`,
      );
    }
    return {
      state: 'ok',
      path,
      sizeBytes: size,
      boot: { offsetBytes, sizeBytes, fat: fat.fat, label: fat.volumeLabel },
      rootEntries,
      bootFiles,
      warnings,
    };
  } finally {
    closeSync(fd);
  }
}

/** One sentence for the user. A ready image names the partition it will boot from and what it found there; a rejected one says
 * what is wrong with it. */
export function describeImageVerdict(verdict: PiImageVerdict): string {
  if (verdict.state === 'rejected') return verdict.why;
  const label = verdict.boot.label ? ` labelled ${verdict.boot.label}` : '';
  const files = verdict.bootFiles.length > 0 ? ` It carries ${verdict.bootFiles.join(', ')}.` : '';
  const warning = verdict.warnings.length > 0 ? ` ${verdict.warnings[0]}` : '';
  return `${verdict.path} is a ${verdict.boot.fat} boot partition${label} at byte ${verdict.boot.offsetBytes}, ${Math.round(verdict.boot.sizeBytes / (1024 * 1024))} MB.${files}${warning}`;
}
