/**
 * SPI-mode SDHC card: the real command state machine over 512-byte blocks.
 * Storage is sparse (a Map of written blocks), so a 512 MB card costs nothing
 * until firmware writes it. Ships pre-formatted FAT32, like a real card out of
 * the box. The card knows nothing about FAT - hosts do FAT over CMD17/CMD24
 * block reads/writes, exactly like the Arduino SD library.
 *
 * References: SD Physical Layer Simplified Specification 9.10 (SD Association),
 * section 7.2 (SPI mode command set) and 7.3 (responses/data tokens).
 */
import { formatFat32, mountFat32, type BlockIO, type FatEntry } from '../fat32';

const R1_IDLE = 0x01;
const R1_ILLEGAL = 0x04;
const R1_ADDR_ERR = 0x20;
const DATA_TOKEN = 0xfe;
const DATA_ACCEPTED = 0x05; // data-response token: xxx0 010 1

type Phase =
  | { kind: 'cmd'; buf: number[] }
  | { kind: 'resp'; queue: number[]; after?: Phase }
  | { kind: 'write-token' }
  | { kind: 'write-data'; block: number; buf: number[] }
  | { kind: 'write-busy'; busy: number };

export class SdCard implements BlockIO {
  readonly blockCount: number;
  private store = new Map<number, Uint8Array>();
  private selected = false;
  private idle = true;
  private phase: Phase = { kind: 'cmd', buf: [] };
  private acmd41Seen = false;
  private pendingWriteBlock = 0;

  constructor(opts: { sizeMb?: number; preformatted?: boolean } = {}) {
    const sizeMb = opts.sizeMb ?? 512;
    this.blockCount = (sizeMb * 1024 * 1024) / 512;
    if (opts.preformatted !== false) formatFat32(this);
  }

  // ---- BlockIO (raw flash) ----
  readBlock(n: number): Uint8Array {
    if (n < 0 || n >= this.blockCount) throw new Error(`SD: block ${n} out of range`);
    return this.store.get(n)?.slice() ?? new Uint8Array(512);
  }
  writeBlock(n: number, data: Uint8Array): void {
    if (n < 0 || n >= this.blockCount) throw new Error(`SD: block ${n} out of range`);
    if (data.length !== 512) throw new Error('SD: block writes are 512 bytes');
    this.store.set(n, data.slice());
  }

  /** Directory listing, for the app's file view. Mounts read-only on demand. */
  listFiles(path = '/'): FatEntry[] {
    try {
      return mountFat32(this).list(path);
    } catch {
      return [];
    }
  }

  // ---- SPI slave ----
  select(): void {
    this.selected = true;
    // CS falling edge resyncs the command channel (spec 7.2.1); a write in
    // progress is aborted, as on real cards.
    this.phase = { kind: 'cmd', buf: [] };
  }
  deselect(): void {
    this.selected = false;
    this.phase = { kind: 'cmd', buf: [] };
  }

  transfer(b: number): number {
    b &= 0xff;
    if (!this.selected) return 0xff; // DO floats high when deselected
    const p = this.phase;
    switch (p.kind) {
      case 'cmd': {
        p.buf.push(b);
        if (p.buf.length < 6) return 0xff;
        if ((p.buf[0] & 0xc0) !== 0x40) {
          // garbage on the line: hunt for the next command start bit
          p.buf.shift();
          return 0xff;
        }
        const arg = ((p.buf[1] << 24) | (p.buf[2] << 16) | (p.buf[3] << 8) | p.buf[4]) >>> 0;
        return this.exec(p.buf[0] & 0x3f, arg, p.buf[5]);
      }
      case 'resp': {
        const v = p.queue.shift()!;
        if (p.queue.length === 0) this.phase = p.after ?? { kind: 'cmd', buf: [] };
        return v;
      }
      case 'write-token': {
        if (b === 0xff) return 0xff; // host still padding
        if (b !== DATA_TOKEN) {
          // not a data token: treat as a (possibly new) command
          this.phase = { kind: 'cmd', buf: [b] };
          return 0xff;
        }
        this.phase = { kind: 'write-data', block: this.pendingWriteBlock, buf: [] };
        return 0xff;
      }
      case 'write-data': {
        p.buf.push(b);
        if (p.buf.length < 514) return 0xff; // 512 data + 2 CRC (CRC ignored in SPI mode)
        this.writeBlock(p.block, Uint8Array.from(p.buf.slice(0, 512)));
        this.phase = { kind: 'write-busy', busy: 8 };
        return DATA_ACCEPTED;
      }
      case 'write-busy': {
        if (p.busy > 0) {
          p.busy--;
          return 0x00; // DO low while programming
        }
        this.phase = { kind: 'cmd', buf: [] };
        return 0xff;
      }
    }
  }

  private respond(bytes: number[], after?: Phase): number {
    this.phase = { kind: 'resp', queue: bytes, after };
    return 0xff; // response bytes go out on the following clocks
  }

  private exec(cmd: number, arg: number, crc: number): number {
    const idleBit = this.idle ? R1_IDLE : 0;
    switch (cmd) {
      case 0: // GO_IDLE_STATE; CRC 0x95 is checked while not in CRC-off mode
        if (crc !== 0x95) return this.respond([R1_IDLE | R1_ILLEGAL]);
        this.idle = true;
        this.acmd41Seen = false;
        return this.respond([R1_IDLE]);
      case 8: // SEND_IF_COND (v2 cards only); echo check pattern
        if ((arg & 0xfff) !== 0x1aa || crc !== 0x87) return this.respond([R1_IDLE | R1_ILLEGAL]);
        return this.respond([R1_IDLE, 0x00, 0x00, 0x01, 0xaa]);
      case 55: // APP_CMD prefix
        return this.respond([idleBit]);
      case 41: // ACMD41 SD_SEND_OP_COND: busy once, then ready
        if (!this.acmd41Seen) {
          this.acmd41Seen = true;
          return this.respond([R1_IDLE]);
        }
        this.idle = false;
        return this.respond([0x00]);
      case 58: // READ_OCR: power-up done (bit31), CCS=1 SDHC (bit30), 3.2-3.4V window
        return this.respond([idleBit, 0xc0, 0xff, 0x80, 0x00]);
      case 16: // SET_BLOCKLEN: fixed 512 on SDHC, accept
        return this.respond([idleBit]);
      case 17: // READ_SINGLE_BLOCK (block-addressed on SDHC)
        if (arg >= this.blockCount) return this.respond([R1_ADDR_ERR]);
        return this.respond([0x00, DATA_TOKEN, ...this.readBlock(arg), 0xff, 0xff]);
      case 24: // WRITE_BLOCK
        if (arg >= this.blockCount) return this.respond([R1_ADDR_ERR]);
        this.pendingWriteBlock = arg;
        return this.respond([0x00], { kind: 'write-token' });
      case 9: // SEND_CSD
        return this.respond([idleBit, DATA_TOKEN, ...this.csd(), 0xff, 0xff]);
      case 10: // SEND_CID
        return this.respond([idleBit, DATA_TOKEN, ...this.cid(), 0xff, 0xff]);
      case 13: // SEND_STATUS (R2)
        return this.respond([idleBit, 0x00]);
      case 12: // STOP_TRANSMISSION
        return this.respond([idleBit, 0x00]);
      default:
        return this.respond([idleBit | R1_ILLEGAL]);
    }
  }

  /** CSD v2.0 for an SDHC card of this size (CSD_STRUCTURE=1, 25 MHz, 512B blocks). */
  private csd(): number[] {
    const cSize = Math.floor(this.blockCount / 1024) - 1; // capacity = (C_SIZE+1) * 512 KiB
    return [
      0x40, // CSD_STRUCTURE=1
      0x0e, 0x00, 0x32, 0x5b, 0x59, 0x00,
      (cSize >> 16) & 0x3f,
      (cSize >> 8) & 0xff,
      cSize & 0xff,
      0x7f, 0x80, 0x0a, 0x40, 0x00, 0x00,
    ];
  }

  /** CID: MID 0x1B, OID 'SM', product 'TCSIM', rev 1.0, serial, 2026-11. */
  private cid(): number[] {
    return [0x1b, 0x53, 0x4d, 0x54, 0x43, 0x53, 0x49, 0x4d, 0x10, 0x01, 0x23, 0x45, 0x67, 0x00, 0xb6, 0xff];
  }
}
