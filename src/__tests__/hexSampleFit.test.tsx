// A built-in sample is offered only on a board that can run it, and a board it cannot run on is told why in the panel,
// in the validator's own words. Nothing here is a tooltip: the reason is text in the modal.
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { HexUploadModal } from '../components/HexUploadModal';
import { getBoardDefinition } from '../catalog/mcuCatalog';
import { assembleEspC3AppImage, getBuiltInSampleHexFiles, parseRawBinary, parseIntelHex } from '../simulation/firmwareParsers';
import { validateEsp32Image } from '../simulation/esp32sim/engineSelect';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const render = (kind: string) => {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  const def = getBoardDefinition(kind, [], undefined);
  act(() => root.render(<HexUploadModal board={{ id: 'b' } as never} boardDef={def} onFlashFirmware={() => {}} onClose={() => {}} />));
  return { host, def };
};
const sampleButtons = (host: HTMLElement) => [...host.querySelectorAll('button')].map((b) => b.textContent ?? '').filter((t) => /Blink|UART/i.test(t));
const refusals = (host: HTMLElement) => [...host.querySelectorAll('[data-testid="sample-refusal"]')].map((e) => e.textContent ?? '');

describe('a sample is offered only where it runs', () => {
  it('the ESP32-S3 is offered the merged image, and nothing is listed that the board would refuse', () => {
    const { host, def } = render('esp32-s3');
    expect(def.family).toBe('esp-xtensa');
    expect(sampleButtons(host).some((t) => t.includes('ESP32-S3 GPIO2 Blink (.bin, merged flash image)'))).toBe(true);
    expect(refusals(host).length).toBe(0);
    expect(host.querySelector('[data-testid="no-sample-for-board"]')).toBeNull();
  });

  it('the classic ESP32 is told in the panel that it needs a merged image, not offered a .hex', () => {
    const { host } = render('esp32-devkit-v1');
    expect(sampleButtons(host).some((t) => t.includes('GPIO2 Blink'))).toBe(false);
    const r = refusals(host);
    expect(r.length).toBe(1);
    expect(r[0]).toContain('ESP32 GPIO2 Blink (.hex)');
    expect(r[0]).toContain('an Intel HEX file (.hex) is for AVR-style and ARM boards, not ESP32 flash images');
    expect(r[0]).toContain('merged flash image (.bin) with the bootloader at 0x1000');
  });

  it('the ESP32-C3 is offered its own app image, which the board validator accepts', () => {
    const { host } = render('esp32-c3');
    expect(sampleButtons(host).some((t) => t.includes('ESP32-C3 GPIO2 Blink (.bin)'))).toBe(true);
    expect(refusals(host).length).toBe(0);
    const c3 = getBuiltInSampleHexFiles().find((s) => s.id === 'esp-c3-gpio2-blink')!;
    const info = parseRawBinary(new Uint8Array(c3.binBytes!), c3.fileName).info;
    expect(info.format).toBe('bin');
    const v = validateEsp32Image(info, getBoardDefinition('esp32-c3', [], undefined));
    expect(v.ok).toBe(true);
  });

  it('an AVR board is offered its own samples and no ESP sample', () => {
    const { host, def } = render('arduino-uno');
    expect(def.family).toBe('avr8');
    const buttons = sampleButtons(host);
    expect(buttons.some((t) => t.includes('Arduino Uno / ATmega328P D13 Blink'))).toBe(true);
    expect(buttons.some((t) => t.includes('GPIO2 Blink'))).toBe(false);
    expect(refusals(host).length).toBe(0);
    expect(host.querySelector('[data-testid="no-sample-for-board"]')).toBeNull();
  });
});

describe('the shipped ESP images are the ones that were built', () => {
  it('the C3 app image is a well-formed app image: magic, one segment, chip id 5, checksum over the segment data', () => {
    const img = assembleEspC3AppImage();
    const b = Uint8Array.from(img);
    expect(b[0]).toBe(0xe9);
    expect(b[1]).toBe(1);
    expect(b[12] | (b[13] << 8)).toBe(5);
    const entry = (b[4] | (b[5] << 8) | (b[6] << 16) | (b[7] << 24)) >>> 0;
    const segAddr = (b[24] | (b[25] << 8) | (b[26] << 16) | (b[27] << 24)) >>> 0;
    // 0x42000020, not 0x42000000: the segment's bytes start at 0x20 in the file, and a mapped segment has to agree with its
    // own offset modulo 64 KiB or the cache MMU cannot map it (the board's engine refuses it at run time).
    expect(segAddr).toBe(0x42000020);
    expect(entry).toBe(0x42000020);
    const segLen = (b[28] | (b[29] << 8) | (b[30] << 16) | (b[31] << 24)) >>> 0;
    const bodyLen = 32 + segLen;
    const checksumAt = bodyLen + 15 - (bodyLen % 16);
    let sum = 0xef;
    for (let i = 32; i < 32 + segLen; i++) sum ^= b[i];
    expect(b[checksumAt]).toBe(sum);
  });

  it('the C3 blink loops: its last instruction jumps back to the toggle, so the CPU never runs off the end', () => {
    const b = Uint8Array.from(assembleEspC3AppImage());
    const word = (i: number) => (b[32 + 4 * i] | (b[33 + 4 * i] << 8) | (b[34 + 4 * i] << 16) | (b[35 + 4 * i] << 24)) >>> 0;
    const count = 12; // the code is 48 bytes
    // decode just enough to say what each instruction does, so this reads as the loop it checks and not as 12 magic numbers
    const sw = (w: number) => ({ op: w & 0x7f, imm: (((w >>> 25) & 0x7f) << 5) | ((w >>> 7) & 0x1f), rs1: (w >>> 15) & 0x1f, rs2: (w >>> 20) & 0x1f });
    const jal = (w: number) => {
      const raw = (((w >>> 31) & 1) << 20) | (((w >>> 12) & 0xff) << 12) | (((w >>> 20) & 1) << 11) | (((w >>> 21) & 0x3ff) << 1);
      return { op: w & 0x7f, rd: (w >>> 7) & 0x1f, off: raw - (raw & 0x100000 ? 0x200000 : 0) };
    };
    // x2 is the GPIO block base the first instruction loads
    expect(word(0) & 0x7f).toBe(0x37);
    // the enable write goes to the GPIO block (x2), offset 0x24, with GPIO2's bit from x5: the pad is an output
    const enable = sw(word(2));
    expect(enable.op).toBe(0x23);
    expect(enable.rs1).toBe(2);
    expect(enable.imm).toBe(0x24);
    expect(enable.rs2).toBe(5);
    // the last instruction is a jump, and it lands on the first GPIO_OUT_W1TS store - inside the code, not before it
    const jump = jal(word(count - 1));
    expect(jump.op).toBe(0x6f);
    expect(jump.rd).toBe(0);
    const target = (count - 1) * 4 + jump.off;
    expect(target).toBe(3 * 4);
    const high = sw(word(target / 4));
    expect(high.op).toBe(0x23);
    expect(high.rs1).toBe(2);
    expect(high.imm).toBe(4);
  });

  it('the S3 sample is byte for byte the merged image the ESP-IDF author built', () => {
    const s3 = getBuiltInSampleHexFiles().find((s) => s.id === 'esp-s3-gpio2-blink')!;
    const bytes = Uint8Array.from(s3.binBytes!);
    expect(bytes.length).toBe(65_744);
    expect(createHash('sha256').update(bytes).digest('hex')).toBe('38dc717dd35ef53e9133d6366dfe34fc549751ae4566f55f20673f508063ec1f');
    // bootloader at 0x0, partition table at 0x8000, app at 0x10000 with the blink's entry point
    expect(bytes[0]).toBe(0xe9);
    expect(bytes[0x8000]).toBe(0xaa);
    expect(bytes[0x8001]).toBe(0x50);
    expect(bytes[0x10000]).toBe(0xe9);
    expect((bytes[0x10004] | (bytes[0x10005] << 8) | (bytes[0x10006] << 16) | (bytes[0x10007] << 24)) >>> 0).toBe(0x40370008);
    const info = parseRawBinary(bytes, s3.fileName).info;
    expect(validateEsp32Image(info, getBoardDefinition('esp32-s3', [], undefined)).ok).toBe(true);
  });

  it('the old .hex sample is still a .hex, so nothing pretends it is an ESP image', () => {
    const hex = getBuiltInSampleHexFiles().find((s) => s.id === 'esp-gpio2-blink')!;
    expect(hex.binBytes).toBeUndefined();
    expect(parseIntelHex(hex.hexText, hex.fileName).info.format).toBe('ihex');
  });
});
