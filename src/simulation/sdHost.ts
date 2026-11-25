/**
 * Host side of SD over SPI - the part the Arduino SD library does on the MCU:
 * drive the card's SPI command state machine for init and block I/O, and run
 * FAT on top (src/simulation/fat32.ts). Every filesystem operation therefore
 * flows through the simulated SPI wire into the card's flash, never around it.
 */
import { SdCard } from './devices/sd';
import type { BlockIO } from './fat32';

function xferAll(card: SdCard, bytes: number[]): number[] {
  return bytes.map((b) => card.transfer(b));
}

/** Send a command, return its response bytes (R1 first; R3/R7 extended when ext=true). */
function sdCmd(card: SdCard, c: number, arg: number, crc: number, ext: boolean): number[] | null {
  const out = xferAll(card, [0x40 | c, (arg >>> 24) & 0xff, (arg >>> 16) & 0xff, (arg >>> 8) & 0xff, arg & 0xff, crc]);
  const resp: number[] = [];
  for (const b of out) if (b !== 0xff) resp.push(b);
  for (let i = 0; i < 32 && resp.length === 0; i++) {
    const b = card.transfer(0xff);
    if (b !== 0xff) resp.push(b);
  }
  if (resp.length === 0) return null;
  if (ext) resp.push(...xferAll(card, [0xff, 0xff, 0xff, 0xff]));
  return resp;
}

/**
 * SD init sequence per Physical Layer Spec 7.2.1: 80 clocks with CS high,
 * CMD0 (idle), CMD8 (v2 check), ACMD41 until ready, CMD58 (CCS). Returns true
 * when a v2 SDHC card answers; false on timeout/no card.
 */
export function sdSpiInit(card: SdCard): boolean {
  card.deselect();
  for (let i = 0; i < 10; i++) card.transfer(0xff); // 80 clocks, CS high
  card.select();
  try {
    const r0 = sdCmd(card, 0, 0, 0x95, false);
    if (!r0 || r0[0] !== 0x01) return false;
    sdCmd(card, 8, 0x1aa, 0x87, true); // v1 cards answer illegal; either way continue
    let ready = false;
    for (let i = 0; i < 100 && !ready; i++) {
      sdCmd(card, 55, 0, 0x65, false);
      const r = sdCmd(card, 41, 0x40000000, 0x77, false);
      ready = !!r && r[0] === 0x00;
    }
    if (!ready) return false;
    const ocr = sdCmd(card, 58, 0, 0xfd, true);
    return !!ocr && (ocr[1] & 0xc0) === 0xc0; // powered up + CCS (block addressed)
  } finally {
    card.deselect();
  }
}

/** A BlockIO that performs every read/write as real CMD17/CMD24 SPI transactions. */
export class SpiBlockIO implements BlockIO {
  constructor(private card: SdCard) {}
  get blockCount() {
    return this.card.blockCount;
  }

  readBlock(n: number): Uint8Array {
    this.card.select();
    try {
      const r = sdCmd(this.card, 17, n, 0xff, false);
      if (!r || r[0] !== 0x00) throw new Error(`SD: CMD17 block ${n} rejected`);
      let token = 0xff;
      for (let i = 0; i < 64 && token !== 0xfe; i++) token = this.card.transfer(0xff);
      if (token !== 0xfe) throw new Error(`SD: no data token on block ${n}`);
      const data = Uint8Array.from(xferAll(this.card, new Array(512).fill(0xff)));
      this.card.transfer(0xff);
      this.card.transfer(0xff); // CRC
      return data;
    } finally {
      this.card.deselect();
    }
  }

  writeBlock(n: number, data: Uint8Array): void {
    if (data.length !== 512) throw new Error('SD: block writes are 512 bytes');
    this.card.select();
    try {
      const r = sdCmd(this.card, 24, n, 0xff, false);
      if (!r || r[0] !== 0x00) throw new Error(`SD: CMD24 block ${n} rejected`);
      // the data-response (accept) token can arrive on the last CRC clock
      const resp = xferAll(this.card, [0xfe, ...data, 0xff, 0xff]);
      let status = resp.find((v) => v !== 0xff);
      for (let i = 0; status === undefined && i < 16; i++) {
        const s = this.card.transfer(0xff);
        if (s !== 0xff) status = s;
      }
      if (status === undefined || (status & 0x1f) !== 0x05) throw new Error(`SD: write block ${n} not accepted`);
      for (let i = 0; i < 256; i++) if (this.card.transfer(0xff) === 0xff) break; // programming busy
    } finally {
      this.card.deselect();
    }
  }
}
