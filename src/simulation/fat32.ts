/**
 * Real FAT32 over a 512-byte block device (the simulated SD card's flash).
 * The SD card itself is dumb storage; this is the filesystem layer the Arduino
 * SD library implements on the host side. Supports: format, mount, list,
 * read, write (create/replace), append, mkdir, remove. 8.3 names only,
 * matching what the classic Arduino SD library accepts.
 */

export interface BlockIO {
  readonly blockCount: number;
  readBlock(n: number): Uint8Array;
  writeBlock(n: number, data: Uint8Array): void;
}

const SECTOR = 512;
const SEC_PER_CLUS = 8; // 4 KiB clusters
const RESERVED = 32;
const NUM_FATS = 2;
const ROOT_CLUS = 2;
const EOC = 0x0ffffff8;
const ATTR_DIR = 0x10;
const ATTR_ARCHIVE = 0x20;

export interface FatEntry {
  name: string; // 8.3, upper-case
  size: number;
  dir: boolean;
  cluster: number;
}

interface Layout {
  fatStart: number;
  fatSz: number;
  dataStart: number;
  clusterCount: number;
}

function layoutFor(totalBlocks: number): Layout {
  let fatSz = 1024;
  for (;;) {
    const clusterCount = Math.floor((totalBlocks - RESERVED - NUM_FATS * fatSz) / SEC_PER_CLUS);
    const need = Math.ceil(((clusterCount + 2) * 4) / SECTOR);
    if (need === fatSz) return { fatStart: RESERVED, fatSz, dataStart: RESERVED + NUM_FATS * fatSz, clusterCount };
    fatSz = need;
  }
}

function u16(b: Uint8Array, o: number) {
  return b[o] | (b[o + 1] << 8);
}
function u32(b: Uint8Array, o: number) {
  return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
}
function putU16(b: Uint8Array, o: number, v: number) {
  b[o] = v & 0xff;
  b[o + 1] = (v >> 8) & 0xff;
}
function putU32(b: Uint8Array, o: number, v: number) {
  b[o] = v & 0xff;
  b[o + 1] = (v >> 8) & 0xff;
  b[o + 2] = (v >> 16) & 0xff;
  b[o + 3] = (v >>> 24) & 0xff;
}

/** 'foo/bar.log.txt' -> 'BAR .TXT' as the 11 raw 8.3 bytes (name truncated to 8, ext to 3). */
function to83(name: string): Uint8Array {
  const clean = name.toUpperCase().replace(/^\/+|\/+$/g, '');
  const dot = clean.lastIndexOf('.');
  const base = (dot >= 0 ? clean.slice(0, dot) : clean).replace(/[^A-Z0-9_\-]/g, '_').slice(0, 8);
  const ext = (dot >= 0 ? clean.slice(dot + 1) : '').replace(/[^A-Z0-9_]/g, '').slice(0, 3);
  const out = new Uint8Array(11).fill(0x20);
  for (let i = 0; i < base.length; i++) out[i] = base.charCodeAt(i);
  for (let i = 0; i < ext.length; i++) out[8 + i] = ext.charCodeAt(i);
  return out;
}

function name83(b: Uint8Array, o: number): string {
  const base = String.fromCharCode(...b.slice(o, o + 8)).trimEnd();
  const ext = String.fromCharCode(...b.slice(o + 8, o + 11)).trimEnd();
  return ext ? `${base}.${ext}` : base;
}

export function formatFat32(dev: BlockIO, volumeLabel = 'TCS SDCARD'): void {
  const { fatStart, fatSz, dataStart } = layoutFor(dev.blockCount);
  const boot = new Uint8Array(SECTOR);
  boot[0] = 0xeb;
  boot[1] = 0x58;
  boot[2] = 0x90;
  boot.set(new TextEncoder().encode('MSDOS5.0'), 3);
  putU16(boot, 11, SECTOR);
  boot[13] = SEC_PER_CLUS;
  putU16(boot, 14, RESERVED);
  boot[16] = NUM_FATS;
  putU16(boot, 17, 0); // root entries: 0 on FAT32
  putU16(boot, 18, 0); // TotSec16 unused
  boot[21] = 0xf8;
  putU16(boot, 22, 0); // FATSz16 unused
  putU16(boot, 24, 63);
  putU16(boot, 26, 255);
  putU32(boot, 28, 0);
  putU32(boot, 32, dev.blockCount);
  putU32(boot, 36, fatSz);
  putU16(boot, 40, 0);
  putU16(boot, 42, 0);
  putU32(boot, 44, ROOT_CLUS);
  putU16(boot, 48, 1); // FSInfo sector
  putU16(boot, 50, 6); // backup boot sector
  boot[64] = 0x80;
  boot[66] = 0x29;
  putU32(boot, 67, 0x54435321);
  boot.set(new TextEncoder().encode(volumeLabel.padEnd(11, ' ').slice(0, 11)), 71);
  boot.set(new TextEncoder().encode('FAT32   '), 82);
  boot[510] = 0x55;
  boot[511] = 0xaa;
  dev.writeBlock(0, boot);
  dev.writeBlock(6, boot);

  const fsInfo = new Uint8Array(SECTOR);
  putU32(fsInfo, 0, 0x41615252);
  putU32(fsInfo, 484, 0x61417272);
  putU32(fsInfo, 488, 0xffffffff); // free count unknown
  putU32(fsInfo, 492, 3); // next free hint: after root
  putU32(fsInfo, 508, 0xaa550000);
  dev.writeBlock(1, fsInfo);

  for (let f = 0; f < NUM_FATS; f++) {
    const fat0 = new Uint8Array(SECTOR);
    putU32(fat0, 0, 0x0ffffff8); // media descriptor
    putU32(fat0, 4, 0x0fffffff); // reserved
    putU32(fat0, 8, EOC); // root dir cluster: end of chain
    dev.writeBlock(fatStart + f * fatSz, fat0);
  }
  dev.writeBlock(dataStart, new Uint8Array(SECTOR)); // empty root dir
}

class Fat32 {
  private lay: Layout;
  private fat: Uint32Array;
  private dirtySectors = new Map<number, Uint8Array>();

  constructor(private dev: BlockIO) {
    const boot = dev.readBlock(0);
    if (boot[510] !== 0x55 || boot[511] !== 0xaa || u16(boot, 11) !== SECTOR || u32(boot, 36) === 0) {
      throw new Error('not a FAT32 volume');
    }
    if (boot[13] !== SEC_PER_CLUS || u16(boot, 14) !== RESERVED || boot[16] !== NUM_FATS) {
      throw new Error('unsupported FAT32 geometry');
    }
    this.lay = { fatStart: u16(boot, 14), fatSz: u32(boot, 36), dataStart: u16(boot, 14) + boot[16] * u32(boot, 36), clusterCount: 0 };
    this.lay.clusterCount = Math.floor((dev.blockCount - this.lay.dataStart) / SEC_PER_CLUS);
    this.fat = new Uint32Array(this.lay.clusterCount + 2);
    for (let s = 0; s < this.lay.fatSz; s++) {
      const blk = dev.readBlock(this.lay.fatStart + s);
      for (let i = 0; i < SECTOR / 4; i++) {
        const idx = (s * SECTOR) / 4 + i;
        if (idx < this.fat.length) this.fat[idx] = u32(blk, i * 4) & 0x0fffffff;
      }
    }
  }

  private clusBlock(c: number) {
    return this.lay.dataStart + (c - 2) * SEC_PER_CLUS;
  }

  private setFat(c: number, v: number) {
    this.fat[c] = v;
    const sec = this.lay.fatStart + Math.floor((c * 4) / SECTOR);
    let blk = this.dirtySectors.get(sec);
    if (!blk) {
      blk = this.dev.readBlock(sec);
      this.dirtySectors.set(sec, blk);
    }
    putU32(blk, (c * 4) % SECTOR, v | 0x0c000000); // keep reserved high bits set
  }

  private flushFat() {
    for (const [sec, blk] of this.dirtySectors) {
      this.dev.writeBlock(sec, blk);
      const mirror = sec + this.lay.fatSz;
      if (mirror < this.lay.fatStart + NUM_FATS * this.lay.fatSz) this.dev.writeBlock(mirror, blk);
    }
    this.dirtySectors.clear();
  }

  private chain(start: number): number[] {
    const out: number[] = [];
    for (let c = start; c >= 2 && c < EOC && out.length <= this.lay.clusterCount; c = this.fat[c]) out.push(c);
    return out;
  }

  private alloc(): number {
    for (let c = 3; c < this.fat.length; c++) {
      if (this.fat[c] === 0) {
        this.setFat(c, EOC);
        this.writeClus(c, new Uint8Array(SECTOR * SEC_PER_CLUS));
        return c;
      }
    }
    throw new Error('volume full');
  }

  private freeChain(start: number) {
    for (let c = start; c >= 2 && c < EOC; ) {
      const next = this.fat[c];
      this.setFat(c, 0);
      c = next;
    }
  }

  private readClus(c: number): Uint8Array {
    const out = new Uint8Array(SECTOR * SEC_PER_CLUS);
    for (let s = 0; s < SEC_PER_CLUS; s++) out.set(this.dev.readBlock(this.clusBlock(c) + s), s * SECTOR);
    return out;
  }

  private writeClus(c: number, data: Uint8Array) {
    for (let s = 0; s < SEC_PER_CLUS; s++) this.dev.writeBlock(this.clusBlock(c) + s, data.slice(s * SECTOR, (s + 1) * SECTOR));
  }

  private dosDateTime() {
    const d = new Date();
    const time = (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2);
    const date = (((d.getFullYear() - 1980) & 0x7f) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
    return { time, date };
  }

  /** Read the raw 32-byte entries of a directory cluster chain. */
  private readDir(clus: number): { entries: Uint8Array; write: () => void } {
    const cs = this.chain(clus);
    const entries = new Uint8Array(cs.length * SECTOR * SEC_PER_CLUS);
    cs.forEach((c, i) => entries.set(this.readClus(c), i * SECTOR * SEC_PER_CLUS));
    return {
      entries,
      write: () => cs.forEach((c, i) => this.writeClus(c, entries.slice(i * SECTOR * SEC_PER_CLUS, (i + 1) * SECTOR * SEC_PER_CLUS))),
    };
  }

  private resolve(path: string): number {
    // returns the directory cluster containing the final component
    let clus = ROOT_CLUS;
    const parts = path.split('/').filter(Boolean);
    for (let i = 0; i < parts.length - 1; i++) {
      const hit = this.findIn(clus, parts[i]);
      if (!hit || !(hit.attr & ATTR_DIR)) throw new Error(`no such directory: ${parts.slice(0, i + 1).join('/')}`);
      clus = hit.cluster;
    }
    return clus;
  }

  private findIn(dirClus: number, name: string): { attr: number; cluster: number; size: number; index: number } | null {
    const want = to83(name);
    const { entries } = this.readDir(dirClus);
    for (let o = 0; o < entries.length; o += 32) {
      const first = entries[o];
      if (first === 0x00) return null;
      if (first === 0xe5 || entries[o + 11] === 0x0f) continue;
      if (entries.slice(o, o + 11).every((b, i) => b === want[i])) {
        return { attr: entries[o + 11], cluster: (u16(entries, o + 20) << 16) | u16(entries, o + 26), size: u32(entries, o + 28), index: o };
      }
    }
    return null;
  }

  private findEntry(dirClus: number, name: string): { attr: number; cluster: number; size: number } | null {
    return this.findIn(dirClus, name);
  }

  private createEntry(dirClus: number, name: string, attr: number, cluster: number, size: number): void {
    const { entries, write } = this.readDir(dirClus);
    let slot = -1;
    for (let o = 0; o < entries.length; o += 32) {
      if (entries[o] === 0x00 || entries[o] === 0xe5) {
        slot = o;
        break;
      }
    }
    if (slot < 0) throw new Error('directory full');
    const { time, date } = this.dosDateTime();
    entries.fill(0, slot, slot + 32);
    entries.set(to83(name), slot);
    entries[slot + 11] = attr;
    putU16(entries, slot + 14, time);
    putU16(entries, slot + 16, date);
    putU16(entries, slot + 22, time);
    putU16(entries, slot + 24, date);
    putU16(entries, slot + 20, (cluster >>> 16) & 0xffff);
    putU16(entries, slot + 26, cluster & 0xffff);
    putU32(entries, slot + 28, size);
    write();
  }

  private updateEntry(dirClus: number, name: string, cluster: number, size: number): void {
    const { entries, write } = this.readDir(dirClus);
    const hit = this.findIn(dirClus, name);
    if (!hit) throw new Error('entry vanished');
    putU16(entries, hit.index + 20, (cluster >>> 16) & 0xffff);
    putU16(entries, hit.index + 26, cluster & 0xffff);
    putU32(entries, hit.index + 28, size);
    const { time, date } = this.dosDateTime();
    putU16(entries, hit.index + 22, time);
    putU16(entries, hit.index + 24, date);
    write();
  }

  private lastComponent(path: string): string {
    const parts = path.split('/').filter(Boolean);
    if (parts.length === 0) throw new Error('bad path');
    return parts[parts.length - 1];
  }

  list(path: string): FatEntry[] {
    const parts = path.split('/').filter(Boolean);
    let clus = ROOT_CLUS;
    if (parts.length > 0) {
      const hit = this.findIn(ROOT_CLUS, parts[0]) && parts.length === 1 ? this.findIn(ROOT_CLUS, parts[0]) : null;
      if (parts.length === 1 && hit && hit.attr & ATTR_DIR) clus = hit.cluster;
      else clus = this.resolve(path + '/x');
    }
    const { entries } = this.readDir(clus);
    const out: FatEntry[] = [];
    for (let o = 0; o < entries.length; o += 32) {
      const first = entries[o];
      if (first === 0x00) break;
      if (first === 0xe5 || first === 0x2e || entries[o + 11] === 0x0f) continue;
      out.push({ name: name83(entries, o), size: u32(entries, o + 28), dir: (entries[o + 11] & ATTR_DIR) !== 0, cluster: (u16(entries, o + 20) << 16) | u16(entries, o + 26) });
    }
    return out;
  }

  exists(path: string): boolean {
    try {
      return this.findEntry(this.resolve(path), this.lastComponent(path)) !== null;
    } catch {
      return false;
    }
  }

  readFile(path: string): Uint8Array {
    const dir = this.resolve(path);
    const hit = this.findEntry(dir, this.lastComponent(path));
    if (!hit || hit.attr & ATTR_DIR) throw new Error(`no such file: ${path}`);
    const out = new Uint8Array(hit.size);
    let off = 0;
    for (const c of this.chain(hit.cluster)) {
      if (off >= hit.size) break;
      const data = this.readClus(c);
      out.set(data.subarray(0, Math.min(data.length, hit.size - off)), off);
      off += data.length;
    }
    return out;
  }

  /** Write `data` at logical offset `prefix` (append keeps the old first `prefix` bytes). */
  private writeChain(data: Uint8Array, oldStart: number, append: boolean, oldSize = 0): { start: number; size: number } {
    const clusBytes = SECTOR * SEC_PER_CLUS;
    let chain: number[];
    let prefix = 0;
    if (append && oldStart >= 2) {
      chain = this.chain(oldStart);
      prefix = oldSize;
    } else {
      chain = [];
      if (oldStart >= 2) this.freeChain(oldStart);
    }
    const total = prefix + data.length;
    const need = Math.ceil(total / clusBytes);
    while (chain.length < need) {
      const c = this.alloc();
      if (chain.length > 0) this.setFat(chain[chain.length - 1], c);
      chain.push(c);
    }
    let pos = 0;
    while (pos < data.length) {
      const abs = prefix + pos;
      const ci = Math.floor(abs / clusBytes);
      const cOff = abs % clusBytes;
      const take = Math.min(clusBytes - cOff, data.length - pos);
      if (take === clusBytes) {
        this.writeClus(chain[ci], data.subarray(pos, pos + clusBytes));
      } else {
        const chunk = this.readClus(chain[ci]);
        chunk.set(data.subarray(pos, pos + take), cOff);
        this.writeClus(chain[ci], chunk);
      }
      pos += take;
    }
    return { start: chain[0] ?? 0, size: total };
  }

  writeFile(path: string, data: Uint8Array): void {
    const dir = this.resolve(path);
    const name = this.lastComponent(path);
    const hit = this.findEntry(dir, name);
    const old = hit ? hit.cluster : 0;
    const { start, size } = this.writeChain(data, old, false, 0);
    if (hit) this.updateEntry(dir, name, start, size);
    else this.createEntry(dir, name, ATTR_ARCHIVE, start, size);
    this.flushFat();
  }

  appendFile(path: string, data: Uint8Array): void {
    const dir = this.resolve(path);
    const name = this.lastComponent(path);
    const hit = this.findEntry(dir, name);
    if (!hit) {
      this.writeFile(path, data);
      return;
    }
    const { start, size } = this.writeChain(data, hit.cluster, true, hit.size);
    this.updateEntry(dir, name, start || hit.cluster, size);
    this.flushFat();
  }

  mkdir(path: string): void {
    const dir = this.resolve(path);
    const name = this.lastComponent(path);
    if (this.findEntry(dir, name)) return;
    const clus = this.alloc();
    const d = new Uint8Array(SECTOR * SEC_PER_CLUS);
    d[0] = 0x2e; // '.'
    d.fill(0x20, 1, 11);
    d[11] = ATTR_DIR;
    putU16(d, 20, (clus >>> 16) & 0xffff);
    putU16(d, 26, clus & 0xffff);
    d[32] = 0x2e; // '..'
    d[33] = 0x2e;
    d.fill(0x20, 34, 43);
    d[32 + 11] = ATTR_DIR;
    putU16(d, 32 + 20, (dir >>> 16) & 0xffff);
    putU16(d, 32 + 26, dir & 0xffff);
    this.writeClus(clus, d);
    this.createEntry(dir, name, ATTR_DIR, clus, 0);
    this.flushFat();
  }

  remove(path: string): void {
    const dir = this.resolve(path);
    const name = this.lastComponent(path);
    const hit = this.findIn(dir, name);
    if (!hit) throw new Error(`no such file: ${path}`);
    if (hit.attr & ATTR_DIR) throw new Error('remove() only handles files');
    if (hit.cluster >= 2) this.freeChain(hit.cluster);
    const { entries, write } = this.readDir(dir);
    entries[hit.index] = 0xe5;
    write();
    this.flushFat();
  }
}

export function mountFat32(dev: BlockIO) {
  return new Fat32(dev);
}
