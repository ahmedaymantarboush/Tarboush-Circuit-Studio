// The fallback executor loads firmware.blocks into memory and starts at entryPoint (or baseAddress when that is 0). Two
// things used to be wrong there: a segmented ESP-IDF image was handed over as one block at 0x10000, so the code the image
// carries was never where the entry point pointed; and an image whose entry point is in no block was accepted, so the
// fallback started, loaded nothing useful, and ran nothing without a word. Both are checked here against the images the
// app actually builds, not against a hand-written fixture that could agree with the code.
import { describe, expect, it } from 'vitest';
import { assembleEspC3AppImage, parseRawBinary } from '../simulation/firmwareParsers';
import { sanitizeFirmwareBlocks, safeFallbackBoard } from '../simulation/esp32sim/engineSelect';
import type { TcsBoard } from '../types/circuit';

const events: any[] = [];
const cb: any = { onRadioEvent: () => undefined, onSerialOut: () => undefined, onProtocolEvent: (e: any) => events.push(e) };
const board = (firmwareBinary: any): TcsBoard => ({ id: 'b1', boardKind: 'esp32-c3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'hex', serialBaudRate: 115200, libraries: [], firmwareBinary } as any);

describe('the fallback is given blocks it can actually run', () => {
  it('a segmented app image arrives as its segments, not as one block at 0x10000', () => {
    const info = parseRawBinary(Uint8Array.from(assembleEspC3AppImage()), 'c3.bin').info;
    expect(info.entryPoint).toBe(0x42000020); // pinned: the load address the image's own header and segment name
    expect(info.blocks.length).toBe(1);
    expect(info.blocks[0].address).toBe(0x42000020);
    expect(info.blocks[0].data.length).toBeGreaterThan(0);
    expect(info.blocks.some((b) => b.address === 0x10000)).toBe(false); // the old single block is gone
    const r = sanitizeFirmwareBlocks(info);
    expect(r.ok).toBe(true);
  });

  it('an image whose entry point no block covers is refused, and the fallback gets no blocks', () => {
    const fb: any = { format: 'bin', fileName: 'x.bin', bytes: [1, 2, 3, 4], baseAddress: 0, entryPoint: 0x50000000, totalBytes: 4, blocks: [{ address: 0x42000000, data: [1, 2, 3, 4] }] };
    const r = sanitizeFirmwareBlocks(fb);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.summary).toBe('this image cannot run here');
      expect(r.reason).toBe('This image starts at 0x50000000, and nothing in the file covers that address, so it cannot run here. Load it with the engine, or use an image built for this board.');
    }
    const b = safeFallbackBoard(board(fb), cb);
    expect(b.firmwareBinary!.blocks).toEqual([]);
    const said = events.map((e) => `${e.summary} || ${e.detail ?? ''}`);
    expect(said.some((s) => s.startsWith('this image cannot run here || This image starts at 0x50000000,'))).toBe(true);
  });

  it('a segment table that runs past the end of the file gives no blocks, so it is refused instead of started empty', () => {
    const whole = Uint8Array.from(assembleEspC3AppImage());
    const info = parseRawBinary(whole.slice(0, 30), 'truncated.bin').info; // 24-byte header plus half a segment header
    expect(info.blocks).toEqual([]);
    const r = sanitizeFirmwareBlocks(info);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toContain('nothing in the file covers that address');
  });
});
