// @vitest-environment node
// Which hex runner an RP board gets (createBoardRunner in src/simulation/mcuEmulators.ts, checked 2026-11-27):
// rp2040js emulates the RP2040 chip, so every board whose chip is an RP2040 must get Rp2040HexRunner, including xiao-rp2040 whose kind does not start with "rp2040".
// RP2350 boards take the generic runner: rp2040js has no RP2350 core and RP2350 firmware must not run on an RP2040 emulator.
import { describe, expect, it } from 'vitest';
import { createBoardRunner, GenericArmRiscvHexRunner, Rp2040HexRunner } from '../simulation/mcuEmulators';
import { getBoardDefinition } from '../catalog/mcuCatalog';

const img = [0x00, 0x20, 0x04, 0x20, 0x01, 0x00, 0x00, 0x10, 0xfe, 0xe7]; // SP, reset vector, "b ." (Thumb)
const mk = (kind: string): any => ({ id: 'b', boardKind: kind, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'hex', serialBaudRate: 115200, libraries: [],
  firmwareBinary: { format: 'bin', fileName: 'x.bin', bytes: img, baseAddress: 0x10000000, entryPoint: 0x10000000, totalBytes: img.length, blocks: [{ address: 0x10000000, data: img }], checksumValid: true } });
const cb: any = { onSerialOut: () => {}, onProtocolEvent: () => {}, readPinVoltage: () => 0 };

describe('hex runner for RP boards', () => {
  it.each(['rp2040-pico', 'rp2040-pico-w', 'xiao-rp2040'])('%s (RP2040 chip) gets the RP2040 runner', (kind) => {
    const def = getBoardDefinition(kind);
    expect(def.cpu).toMatch(/^RP2040/);
    const r = createBoardRunner(mk(kind), def, '', cb);
    expect(r).toBeInstanceOf(Rp2040HexRunner);
    r.step(1);
  });
  it.each(['rp2350-pico2', 'badger-2350'])('%s (RP2350 chip) never gets the RP2040 runner; no RP2350 emulator exists, so it takes the generic runner', (kind) => {
    const def = getBoardDefinition(kind);
    expect(def.cpu).toMatch(/^RP2350/);
    const r = createBoardRunner(mk(kind), def, '', cb);
    expect(r).not.toBeInstanceOf(Rp2040HexRunner);
    expect(r).toBeInstanceOf(GenericArmRiscvHexRunner);
  });
});
