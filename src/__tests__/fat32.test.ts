import { describe, it, expect } from 'vitest';
import { formatFat32, mountFat32, type BlockIO } from '../simulation/fat32';

/** Simple in-memory block device, like an SD card's flash. */
function memBlocks(blockCount: number): BlockIO & { store: Map<number, Uint8Array> } {
  const store = new Map<number, Uint8Array>();
  return {
    store,
    blockCount,
    readBlock(n) {
      if (n < 0 || n >= blockCount) throw new Error(`block ${n} out of range`);
      const b = store.get(n);
      if (b) return b.slice();
      return new Uint8Array(512);
    },
    writeBlock(n, data) {
      if (n < 0 || n >= blockCount) throw new Error(`block ${n} out of range`);
      if (data.length !== 512) throw new Error('block writes are 512 bytes');
      store.set(n, data.slice());
    },
  };
}

const CARD_BLOCKS = 1048576; // 512 MB SDHC

describe('FAT32 volume', () => {
  it('formats and mounts, exposing a valid boot sector', () => {
    const dev = memBlocks(CARD_BLOCKS);
    formatFat32(dev);
    const boot = dev.readBlock(0);
    expect(boot[510]).toBe(0x55);
    expect(boot[511]).toBe(0xaa);
    expect(boot[11]).toBe(0); // 512 bytes/sector little-endian low byte
    expect(boot[12]).toBe(2);
    expect(String.fromCharCode(...boot.slice(82, 90))).toBe('FAT32   ');
    const fs = mountFat32(dev);
    expect(fs.list('/')).toEqual([]);
  });

  it('creates, writes, reads back, and appends a file (round trip through real FAT)', () => {
    const dev = memBlocks(CARD_BLOCKS);
    formatFat32(dev);
    let fs = mountFat32(dev);
    const line = '2026-11-26T01:00:00,temp=24.5,hum=52\n';
    fs.writeFile('/log.txt', new TextEncoder().encode(line));
    expect(fs.exists('/log.txt')).toBe(true);
    expect(fs.list('/').map((f) => f.name)).toContain('LOG.TXT');
    // append across a cluster boundary: > 4 KiB of log lines
    const big = new TextEncoder().encode(line.repeat(400));
    fs.appendFile('/log.txt', big.subarray(line.length)); // keep first line once
    const data = fs.readFile('/log.txt');
    expect(data.length).toBe(line.length + big.length - line.length);
    expect(new TextDecoder().decode(data.subarray(0, line.length))).toBe(line);
  });

  it('persists across unmount/remount (data lives in the block device, not the mount)', () => {
    const dev = memBlocks(CARD_BLOCKS);
    formatFat32(dev);
    mountFat32(dev).writeFile('/a.bin', new Uint8Array([1, 2, 3, 4, 5]));
    const fs2 = mountFat32(dev); // fresh mount, same "card"
    expect(Array.from(fs2.readFile('/a.bin'))).toEqual([1, 2, 3, 4, 5]);
  });

  it('supports subdirectories and remove', () => {
    const dev = memBlocks(CARD_BLOCKS);
    formatFat32(dev);
    const fs = mountFat32(dev);
    fs.mkdir('/logs');
    fs.writeFile('/logs/day1.csv', new TextEncoder().encode('t,h\n1,2\n'));
    expect(fs.list('/').find((f) => f.name === 'LOGS')?.dir).toBe(true);
    expect(fs.list('/logs').map((f) => f.name)).toEqual(['DAY1.CSV']);
    expect(new TextDecoder().decode(fs.readFile('/logs/day1.csv'))).toBe('t,h\n1,2\n');
    fs.remove('/logs/day1.csv');
    expect(fs.exists('/logs/day1.csv')).toBe(false);
  });

  it('uses 8.3 names and is case-insensitive like the Arduino SD library', () => {
    const dev = memBlocks(CARD_BLOCKS);
    formatFat32(dev);
    const fs = mountFat32(dev);
    fs.writeFile('/Log.TXT', new Uint8Array([9]));
    expect(fs.exists('/log.txt')).toBe(true);
    expect(fs.exists('/LOG.TXT')).toBe(true);
  });

  it('rejects reading a missing file', () => {
    const dev = memBlocks(CARD_BLOCKS);
    formatFat32(dev);
    const fs = mountFat32(dev);
    expect(fs.exists('/nope.txt')).toBe(false);
    expect(() => fs.readFile('/nope.txt')).toThrow();
  });
});
