import { describe, it, expect } from 'vitest';
import { SdCard } from '../simulation/devices/sd';

/** Drive the card like an SPI master: assert CS, clock bytes, deassert. */
function session(card: SdCard, fn: (xfer: (...bytes: number[]) => number[]) => void) {
  card.select();
  const xfer = (...bytes: number[]) => bytes.map((b) => card.transfer(b));
  fn(xfer);
  card.deselect();
}

/** Send a 6-byte command and read the response until a non-0xFF byte. */
function cmd(xfer: (...bytes: number[]) => number[], c: number, arg: number, crc: number): number[] {
  const out = xfer(0x40 | c, (arg >>> 24) & 0xff, (arg >>> 16) & 0xff, (arg >>> 8) & 0xff, arg & 0xff, crc);
  const resp: number[] = [];
  for (const b of out) if (b !== 0xff) resp.push(b);
  for (let i = 0; i < 16 && resp.length === 0; i++) {
    const b = xfer(0xff)[0];
    if (b !== 0xff) resp.push(b);
  }
  // extended responses (R3/R7) carry 4 more bytes
  if (c === 8 || c === 58) resp.push(...xfer(0xff, 0xff, 0xff, 0xff));
  return resp;
}

function initCard(card: SdCard) {
  session(card, (xfer) => {
    expect(cmd(xfer, 0, 0, 0x95)[0]).toBe(0x01); // CMD0 -> idle
    const r7 = cmd(xfer, 8, 0x1aa, 0x87); // CMD8 -> R7 echo
    expect(r7).toEqual([0x01, 0x00, 0x00, 0x01, 0xaa]);
    cmd(xfer, 55, 0, 0x65); // CMD55
    cmd(xfer, 41, 0x40000000, 0x77); // ACMD41 (HCS) -> may stay busy once
    cmd(xfer, 55, 0, 0x65);
    expect(cmd(xfer, 41, 0x40000000, 0x77)[0]).toBe(0x00); // ready
  });
}

describe('SdCard SPI protocol', () => {
  it('answers the SDHC init sequence per spec (CMD0/CMD8/ACMD41/CMD58)', () => {
    const card = new SdCard();
    initCard(card);
    session(card, (xfer) => {
      const ocr = cmd(xfer, 58, 0, 0xfd); // CMD58 -> R3: busy + CCS
      expect(ocr[0]).toBe(0x00);
      expect(ocr[1] & 0xc0).toBe(0xc0); // bit31 power-up done, bit30 CCS (SDHC, block addressed)
    });
  });

  it('round-trips a 512-byte block (CMD24 write, CMD17 read)', () => {
    const card = new SdCard();
    initCard(card);
    const block = 100;
    const data = Array.from({ length: 512 }, (_, i) => (i * 7 + 3) & 0xff);
    session(card, (xfer) => {
      expect(cmd(xfer, 24, block, 0xff)[0]).toBe(0x00); // CMD24 accepted
      // host sends data token + payload + dummy CRC
      expect(xfer(0xfe)[0]).toBe(0xff);
      xfer(...data);
      const crcResp = xfer(0xff, 0xff); // dummy CRC; the accept token can arrive on these clocks
      let status = crcResp.find((v) => v !== 0xff);
      for (let i = 0; status === undefined && i < 8; i++) {
        const s = xfer(0xff)[0];
        if (s !== 0xff) status = s;
      }
      expect(status! & 0x1f).toBe(0x05); // data accepted
      // card may hold DO low while programming; poll until ready
      for (let i = 0; i < 64; i++) if (xfer(0xff)[0] === 0xff) break;
    });
    session(card, (xfer) => {
      expect(cmd(xfer, 17, block, 0xff)[0]).toBe(0x00); // CMD17 accepted
      let token = 0xff;
      for (let i = 0; i < 64 && token !== 0xfe; i++) token = xfer(0xff)[0];
      expect(token).toBe(0xfe);
      const got = xfer(...new Array(512).fill(0xff));
      expect(got).toEqual(data);
    });
  });

  it('ships pre-formatted: FAT32 boot sector readable at block 0 before any host write', () => {
    const card = new SdCard();
    initCard(card);
    session(card, (xfer) => {
      cmd(xfer, 17, 0, 0xff);
      let token = 0xff;
      for (let i = 0; i < 64 && token !== 0xfe; i++) token = xfer(0xff)[0];
      const boot = xfer(...new Array(512).fill(0xff));
      expect(boot[510]).toBe(0x55);
      expect(boot[511]).toBe(0xaa);
      expect(String.fromCharCode(...boot.slice(82, 90))).toBe('FAT32   ');
    });
  });

  it('rejects CMD0 with a bad CRC like a real card (0x95 required)', () => {
    const card = new SdCard();
    session(card, (xfer) => {
      const r = cmd(xfer, 0, 0, 0x00);
      expect(r[0] & 0x05).toBe(0x05); // idle + illegal command
    });
  });

  it('rejects reads outside the card (CMD17 past last block -> address error)', () => {
    const card = new SdCard();
    initCard(card);
    session(card, (xfer) => {
      expect(cmd(xfer, 17, card.blockCount + 5, 0xff)[0] & 0x20).toBe(0x20);
    });
  });

  it('ignores clocks while deselected (MISO floats high)', () => {
    const card = new SdCard();
    expect(card.transfer(0x40)).toBe(0xff);
    expect(card.transfer(0x00)).toBe(0xff);
  });

  it('keeps data across select/deselect cycles (flash persistence)', () => {
    const card = new SdCard();
    initCard(card);
    session(card, (xfer) => {
      cmd(xfer, 24, 7, 0xff);
      xfer(0xfe);
      xfer(...new Array(512).fill(0xab));
      xfer(0xff, 0xff);
      xfer(0xff);
      for (let i = 0; i < 64 && xfer(0xff)[0] === 0x00; i++);
    });
    session(card, (xfer) => {
      cmd(xfer, 17, 7, 0xff);
      let token = 0xff;
      for (let i = 0; i < 64 && token !== 0xfe; i++) token = xfer(0xff)[0];
      const got = xfer(...new Array(516).fill(0xff));
      expect(got.slice(0, 4)).toEqual([0xab, 0xab, 0xab, 0xab]);
    });
  });
});
