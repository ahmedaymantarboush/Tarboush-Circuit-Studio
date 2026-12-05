// @vitest-environment node
// The built-in ESP32-C3 sample's comments describe GPIO_OUT_W1TS and W1TC at 0x60004008 and 0x6000400C, and for a while the
// bytes wrote 0x60004004 instead - the plain output register - while the comment above them named the write-one registers. The
// blink still worked, because writing 4 then 0 to GPIO_OUT_REG toggles the pin, which is why nothing caught it: the prose and the
// machine code disagreed and only one of them was tested. This test decodes the sample and checks the address every GPIO store
// actually targets, so a comment can no longer drift from the bytes it sits above.
import { describe, expect, it } from 'vitest';
import { assembleEspC3AppImage } from '../simulation/firmwareParsers';

/** The code segment of the app image: a 24-byte image header and an 8-byte segment header come first. */
function codeWords(): number[] {
  const img = assembleEspC3AppImage();
  const bytes = img.slice(32);
  const words: number[] = [];
  for (let i = 0; i + 3 < bytes.length; i += 4) words.push((bytes[i] | (bytes[i + 1] << 8) | (bytes[i + 2] << 16) | (bytes[i + 3] << 24)) >>> 0);
  return words;
}

type Store = { offset: number; rs2: number; rs1: number };
/** Decode `sw rs2, imm(rs1)` out of the RV32I words. Only the store opcode (0100011) and funct3 010 are stores. */
function stores(words: number[]): Store[] {
  const out: Store[] = [];
  for (const w of words) {
    if ((w & 0x7f) !== 0b0100011) continue;
    if (((w >>> 12) & 0x7) !== 0b010) continue;
    const imm = (((w >>> 25) & 0x7f) << 5) | ((w >>> 7) & 0x1f);
    out.push({ offset: imm, rs2: (w >>> 20) & 0x1f, rs1: (w >>> 15) & 0x1f });
  }
  return out;
}

describe('the C3 sample stores to the GPIO registers its comments name', () => {
  it('the base register is the C3 GPIO block', () => {
    const first = codeWords()[0];
    expect(first >>> 12).toBe(0x60004); // lui x2, 0x60004
    expect((first & 0x7f)).toBe(0b0110111);
  });

  it('every GPIO store targets enable 0x24, set 0x08 and clear 0x0C, in that order', () => {
    const gpio = stores(codeWords()).filter((s) => s.rs1 === 2);
    expect(gpio.map((s) => s.offset)).toEqual([0x24, 0x08, 0x0c]);
  });

  it('the W1TC store writes a 1, so its operand is not x0', () => {
    const clear = stores(codeWords()).find((s) => s.rs1 === 2 && s.offset === 0x0c);
    expect(clear).toBeDefined();
    expect(clear!.rs2).not.toBe(0); // writing x0 to a write-one-to-clear register clears nothing
    expect(clear!.rs2).toBe(5); // the GPIO2 mask
  });

  it('the enable and set stores carry the GPIO2 mask', () => {
    for (const offset of [0x24, 0x08]) {
      const s = stores(codeWords()).find((x) => x.rs1 === 2 && x.offset === offset);
      expect(s, `store at 0x${offset.toString(16)}`).toBeDefined();
      expect(s!.rs2).toBe(5);
    }
  });
});
