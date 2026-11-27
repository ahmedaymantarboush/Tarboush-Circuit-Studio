// @vitest-environment node
// Which hex runner an RP board gets (createBoardRunner in src/simulation/mcuEmulators.ts, checked 2026-11-27):
// rp2040js emulates the RP2040 chip, so every board whose chip is an RP2040 must get Rp2040HexRunner, including xiao-rp2040 whose kind does not start with "rp2040".
// UNVERIFIED / open: RP2350 boards (rp2350-pico2 takes the RP2040 runner by its kind prefix, badger-2350 takes the generic runner); rp2040js has no RP2350 core.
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
  it('an RP2350 board is not an RP2040 chip: badger-2350 stays on the generic runner (unchanged)', () => {
    const def = getBoardDefinition('badger-2350');
    expect(def.cpu).toMatch(/^RP2350/);
    expect(createBoardRunner(mk('badger-2350'), def, '', cb)).toBeInstanceOf(GenericArmRiscvHexRunner);
  });
});
