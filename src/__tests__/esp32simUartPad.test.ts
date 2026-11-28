import { describe, expect, it } from 'vitest';
import { uartFrameEdges, decodeUartEdges } from '../simulation/esp32sim/uartPad';

// The console UART on the esp32sim path is per byte (gap mcu-uart-no-pad-edges); these synthesized edges are how a
// wired part can see a waveform. generic-model: from bytes at the configured baud, never captured from silicon.
const HZ = 160_000_000;

describe('uartFrameEdges: bytes to pad edges (8N1 unless said otherwise)', () => {
  it('a frame is idle-high, start low, data LSB first, stop high, at hz/baud per bit', () => {
    const edges = uartFrameEdges([0x35], 1_000, { hz: 10_000 }); // 10 cycles per bit; 0x35 = 0b00110101
    // slots: start 0, data 1,0,1,0,1,1,0,0, stop 1 -> edges at each change from idle 1
    expect(edges).toEqual([
      { cycle: 0, level: 0 }, // start
      { cycle: 10, level: 1 }, // bit0 = 1
      { cycle: 20, level: 0 }, // bit1 = 0
      { cycle: 30, level: 1 }, // bit2 = 1
      { cycle: 40, level: 0 }, // bit3 = 0
      { cycle: 50, level: 1 }, // bit4 = 1 (bit5 = 1 too, no edge)
      { cycle: 70, level: 0 }, // bit6 = 0 (bit7 = 0 too)
      { cycle: 90, level: 1 }, // stop
    ]);
  });
  it('starts at startCycle and packs back-to-back bytes with no idle gap', () => {
    const edges = uartFrameEdges([0xff, 0x00], 1_000, { hz: 10_000, startCycle: 5 });
    expect(edges[0]).toEqual({ cycle: 5, level: 0 });
    // 0xff: start low, then 8 ones + stop: one rising edge at slot 1... frame 2 starts right after frame 1's stop slot
    const second = edges.filter((e) => e.cycle >= 5 + 10 * 10);
    expect(second[0]).toEqual({ cycle: 5 + 10 * 10, level: 0 }); // frame 2 start bit, no idle
  });
  it('bytes above 0xff are masked, and missing hz or baud throws', () => {
    expect(() => uartFrameEdges([0], 1_000)).toThrow(/hz and baud/);
    expect(() => uartFrameEdges([0], 0, { hz: 10_000 })).toThrow(/hz and baud/);
    expect(decodeUartEdges(uartFrameEdges([0x1ff], 1_000, { hz: 10_000 }), 1_000, { hz: 10_000 }).bytes).toEqual([0xff]);
  });
});

describe('decodeUartEdges: the inverse, and the error counters', () => {
  it('round-trips bytes through 8N1, 7E1 and 8N2', () => {
    const data = [0x00, 0x55, 0xff, 0x01, 0x80, 0x35];
    for (const opts of [{}, { dataBits: 7, parity: 'even' as const }, { stopBits: 2 }]) {
      const bytes = opts.dataBits === 7 ? data.map((b) => b & 0x7f) : data;
      expect(decodeUartEdges(uartFrameEdges(bytes, 115_200, { hz: HZ, ...opts }), 115_200, { hz: HZ, ...opts })).toEqual({ bytes, framingErrors: 0, parityErrors: 0 });
    }
  });
  it('a low stop bit is a framing error: the byte is dropped and counted', () => {
    const edges = uartFrameEdges([0x35], 1_000, { hz: 10_000 });
    edges.push({ cycle: 95, level: 0 }); // glitch inside the stop slot
    const r = decodeUartEdges(edges, 1_000, { hz: 10_000 });
    expect(r.bytes).toEqual([]); expect(r.framingErrors).toBe(1); expect(r.parityErrors).toBe(0);
  });
  it('a flipped data bit with even parity is a parity error, not a framing error', () => {
    const edges = uartFrameEdges([0x35], 1_000, { hz: 10_000, parity: 'even' });
    const i = edges.findIndex((e) => e.cycle === 30); // bit2 rising edge; move it one bit later
    edges[i] = { cycle: 40, level: 1 };
    const r = decodeUartEdges(edges, 1_000, { hz: 10_000, parity: 'even' });
    expect(r.bytes).toEqual([]); expect(r.framingErrors).toBe(0); expect(r.parityErrors).toBe(1);
  });
});
