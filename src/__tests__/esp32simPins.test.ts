// @vitest-environment node
// Pure parts of the esp32sim pin bridge (no WASM needed): ADC attenuation, UART pad edges, pin-latency stats.
// Accuracy label for everything here: generic-model.
import { describe, expect, it } from 'vitest';

const HZ = 160e6;

describe('S3 ADC model with attenuation (ESP-IDF ranges 950 / 1250 / 1750 / 3100 mV)', async () => {
  const { voltsToAdcRawS3, S3_ADC_RANGE_MV, Esp32PinRunner } = await import('../../spikes/esp32sim/pins/pinBridge.mjs');
  it('range table is the documented one', () => expect(S3_ADC_RANGE_MV).toEqual([950, 1250, 1750, 3100]));
  it('12 dB: 1.65 V is about 53 percent of full scale, 3.3 V saturates', () => {
    expect(Math.abs(voltsToAdcRawS3(1.65, { atten: 3 }) - 2179)).toBeLessThanOrEqual(1);
    expect(voltsToAdcRawS3(3.3, { atten: 3 })).toBe(4095);
    expect(voltsToAdcRawS3(0, { atten: 3 })).toBe(0);
  });
  it('0 dB saturates above 950 mV, 6 dB maps 1750 mV to full scale', () => {
    expect(voltsToAdcRawS3(1.0, { atten: 0 })).toBe(4095);
    expect(voltsToAdcRawS3(0.475, { atten: 0 })).toBe(2048);
    expect(voltsToAdcRawS3(1.75, { atten: 2 })).toBe(4095);
  });
  it('bit width scales the count', () => {
    expect(voltsToAdcRawS3(3.1, { atten: 3, bits: 10 })).toBe(1023);
    expect(voltsToAdcRawS3(3.1, { atten: 3, bits: 9 })).toBe(511);
  });
  it('the runner feeds ADC pins from solver volts and follows setAttenuation', () => {
    const fed: Array<[number, number]> = [];
    const emu = {
      observe() {}, cycles: () => 0, hz: HZ, run() {}, takeEvents: () => [], gpioState: () => ({ valid: true, out: 0, oe: 0, pu: 0, pd: 0 }), pwm: () => null,
      setInput() {}, setAdcRaw(pin: number, raw: number) { fed.push([pin, raw]); return true; }, dispose() {},
    };
    const r = new Esp32PinRunner({ emu, boardId: 'b', outputPins: [], inputPins: [], adcPins: [1], readPinVoltage: () => 1.65 });
    r.step(5);
    expect(Math.abs(fed.at(-1)![1] - 2179)).toBeLessThanOrEqual(1);
    r.setAttenuation(1, 0);
    r.step(5);
    expect(fed.at(-1)).toEqual([1, 4095]);
  });
});

describe('UART TX pad edges (8N1 and friends)', async () => {
  const { uartFrameEdges, decodeUartEdges } = await import('../../spikes/esp32sim/pins/uartPad.mjs');
  const bit = Math.round(HZ / 115200);
  it("'A' (0x41) at 115200 baud: start low, bits LSB first, stop high", () => {
    const e = uartFrameEdges([0x41], 115200, { hz: HZ, startCycle: 1000 });
    expect(e).toEqual([
      { cycle: 1000, level: 0 },            // start bit
      { cycle: 1000 + 1 * bit, level: 1 },  // bit0 = 1
      { cycle: 1000 + 2 * bit, level: 0 },  // bits 1..5 = 0
      { cycle: 1000 + 7 * bit, level: 1 },  // bit6 = 1
      { cycle: 1000 + 8 * bit, level: 0 },  // bit7 = 0
      { cycle: 1000 + 9 * bit, level: 1 },  // stop bit, back to idle
    ]);
  });
  it('0x00 is low for start + 8 data bits, then idle', () => {
    expect(uartFrameEdges([0], 9600, { hz: HZ, startCycle: 0 })).toEqual([{ cycle: 0, level: 0 }, { cycle: 9 * Math.round(HZ / 9600), level: 1 }]);
  });
  it('0xFF is only a start bit', () => {
    const b = Math.round(HZ / 9600);
    expect(uartFrameEdges([0xff], 9600, { hz: HZ, startCycle: 0 })).toEqual([{ cycle: 0, level: 0 }, { cycle: b, level: 1 }]);
  });
  it('even parity adds a bit that makes the number of ones even', () => {
    // 0x01 has one 1: even parity bit = 1. start,1,0*7,parity=1,stop
    const b = Math.round(HZ / 9600);
    expect(uartFrameEdges([0x01], 9600, { hz: HZ, startCycle: 0, parity: 'even' })).toEqual([
      { cycle: 0, level: 0 }, { cycle: b, level: 1 }, { cycle: 2 * b, level: 0 }, { cycle: 9 * b, level: 1 },
    ]);
  });
  it('frames follow each other back to back; two stop bits stretch the frame', () => {
    const b = Math.round(HZ / 9600);
    const e = uartFrameEdges([0xff, 0xff], 9600, { hz: HZ, startCycle: 0, stopBits: 2 });
    expect(e).toEqual([{ cycle: 0, level: 0 }, { cycle: b, level: 1 }, { cycle: 11 * b, level: 0 }, { cycle: 12 * b, level: 1 }]);
  });
  it('decode is the inverse of encode (round trip, several bauds and settings)', () => {
    const msg = [...'Hello, S3!\r\n'].map((c) => c.charCodeAt(0)).concat([0, 255, 0x80, 0x7f]);
    for (const baud of [9600, 115200, 921600]) {
      for (const opt of [{}, { parity: 'even' as const }, { parity: 'odd' as const, stopBits: 2 }]) {
        const e = uartFrameEdges(msg, baud, { hz: HZ, startCycle: 500, ...opt });
        expect(decodeUartEdges(e, baud, { hz: HZ, ...opt })).toEqual({ bytes: msg, framingErrors: 0, parityErrors: 0 });
      }
    }
  });
  it('decode counts a parity error and a framing error', () => {
    const e = uartFrameEdges([0x01], 9600, { hz: HZ, startCycle: 0, parity: 'even' });
    expect(decodeUartEdges(e, 9600, { hz: HZ, parity: 'odd' }).parityErrors).toBe(1);
    const b = Math.round(HZ / 9600);
    // stop bit missing (line stays low through the stop slot)
    const bad = [{ cycle: 0, level: 0 }, { cycle: 12 * b, level: 1 }];
    expect(decodeUartEdges(bad, 9600, { hz: HZ }).framingErrors).toBe(1);
  });
  it('the runner exposes the edges of console bytes at its current cycle', async () => {
    const { Esp32PinRunner } = await import('../../spikes/esp32sim/pins/pinBridge.mjs');
    const emu = { observe() {}, cycles: () => 4096, hz: HZ, run() {}, takeEvents: () => [], gpioState: () => ({ valid: true, out: 1, oe: 1, pu: 0, pd: 0 }), pwm: () => null, setInput() {}, dispose() {} };
    const r = new Esp32PinRunner({ emu, boardId: 'b', outputPins: [43], inputPins: [], readPinVoltage: () => 0 });
    const edges = r.uartTxEdges([0x41], 115200);
    expect(edges[0]).toEqual({ cycle: 4096, level: 0 });
  });

  it('plays queued UART edges onto the TX pad as emulated time passes, and decodes back', async () => {
    const { Esp32PinRunner } = await import('../../spikes/esp32sim/pins/pinBridge.mjs');
    const { decodeUartEdges } = await import('../../spikes/esp32sim/pins/uartPad.mjs');
    let cyc = 0;
    const emu = { observe() {}, cycles: () => cyc, hz: HZ, run(n: number) { cyc += n; }, takeEvents: () => [], gpioState: () => ({ valid: true, out: 1, oe: 1, pu: 0, pd: 0 }), pwm: () => null, setInput() {}, dispose() {} };
    const r = new Esp32PinRunner({ emu, boardId: 'b', outputPins: [43], inputPins: [], readPinVoltage: () => 0, uartTxPin: 43 });
    r.sendUart([0x41, 0x42], 115200);
    r.sendUart([0x43], 115200);
    const got: Array<{ cycle: number; level: number | boolean }> = [];
    let drive: any;
    for (let i = 0; i < 20; i++) { r.step(1); got.push(...r.takeUartPadEdges()); drive = r.getPinDrives()['b:GPIO43'] ?? drive; }
    expect(r.takeUartPadEdges()).toEqual([]);
    expect(decodeUartEdges(got, 115200, { hz: HZ }).bytes).toEqual([0x41, 0x42, 0x43]);
    expect(drive).toBeDefined();
  });
});

describe('async pin layer reports its latency instead of hiding it', async () => {
  const { AsyncPinRunner } = await import('../../spikes/esp32sim/pins/asyncPinRunner.mjs');
  function mk(opts: Record<string, unknown> = {}) {
    const sent: any[] = [];
    let onmessage: (m: any) => void = () => {};
    const port = { postMessage: (m: any) => sent.push(m), set onmessage(f: any) { onmessage = f; }, set onerror(_f: any) {}, terminate() {} };
    const r = new AsyncPinRunner({ port, boardId: 'b', board: 'x', app: new Uint8Array(1), readPinVoltage: () => 0, ...opts });
    onmessage({ t: 'ready' });
    return { r, sent, reply: (m: any) => onmessage(m) };
  }
  it('lagMs is the emulated time requested but not yet applied (queued + in flight)', () => {
    const { r, reply } = mk();
    r.step(5);
    expect(r.stats().lagMs).toBe(5);          // in flight
    r.step(3); r.step(2);
    expect(r.stats().lagMs).toBe(10);         // 5 in flight + 5 queued
    reply({ t: 'drives', seq: 1, drives: {}, emuMs: 5, wallMs: 1 });
    expect(r.stats().lagMs).toBe(5);          // the queued 5 went out as the next frame
    reply({ t: 'drives', seq: 2, drives: {}, emuMs: 5, wallMs: 1 });
    expect(r.stats().lagMs).toBe(0);
  });
  it('dropped time is reported with a share of all requested time', () => {
    const { r } = mk({ maxQueuedMs: 10 });
    for (let i = 0; i < 50; i++) r.step(1);
    const s = r.stats();
    expect(s.droppedMs).toBeGreaterThanOrEqual(30);
    expect(s.droppedShare).toBeCloseTo(s.droppedMs / 50, 5);
  });
  it('describeLatency gives the monitor a plain-language line and the accuracy label', async () => {
    const { describeLatency } = await import('../../spikes/esp32sim/pins/asyncPinRunner.mjs');
    expect(describeLatency({ lagMs: 0, droppedMs: 0, droppedShare: 0, rtf: 3 })).toMatchObject({ label: 'generic-model', level: 'ok' });
    const warn = describeLatency({ lagMs: 40, droppedMs: 0, droppedShare: 0, rtf: 0.8 });
    expect(warn.level).toBe('lagging');
    expect(warn.text).toMatch(/0\.8x/);
    const lost = describeLatency({ lagMs: 10, droppedMs: 300, droppedShare: 0.3, rtf: 0.3 });
    expect(lost.level).toBe('dropping');
    expect(lost.text).toMatch(/300 ms/);
  });
});

describe('UART pad queue edge cases', async () => {
  const { Esp32PinRunner } = await import('../../spikes/esp32sim/pins/pinBridge.mjs');
  const BIT = Math.round(HZ / 115200);
  const mk = (uartTxPin: number | null) => {
    let cyc = 0;
    const emu: any = { observe() {}, cycles: () => cyc, hz: HZ, run(n: number) { cyc += n; }, takeEvents: () => [], gpioState: () => ({ valid: true, out: 1, oe: 1, pu: 0, pd: 0 }), pwm: () => null, setInput() {}, dispose() {}, reset() { cyc = 0; } };
    return new Esp32PinRunner({ emu, boardId: 'b', outputPins: [43], inputPins: [], readPinVoltage: () => 0, uartTxPin });
  };
  const stepBits = (r: any, bits: number) => r.step((bits * BIT / HZ) * 1000);
  it('an edge exactly at the end of the window waits for the next step', () => {
    const r = mk(43);
    r.sendUart([0x41], 115200);
    stepBits(r, 1);
    expect(r.takeUartPadEdges().map((e: any) => e.cycle)).toEqual([0]);
    stepBits(r, 1);
    expect(r.takeUartPadEdges().map((e: any) => e.cycle)).toEqual([BIT]);
  });
  it('played edges leave the queue and the rest stay queued', () => {
    const r = mk(43);
    r.sendUart([0x41], 115200);
    const total = r.uartQueue.length;
    stepBits(r, 2);
    const played = r.takeUartPadEdges().length;
    expect(played).toBeGreaterThan(0);
    expect(r.uartQueue.length).toBe(total - played);
  });
  it('with no uartTxPin nothing is played and nothing is reported', () => {
    const r = mk(null);
    r.sendUart([0x41], 115200);
    stepBits(r, 12);
    expect(r.takeUartPadEdges()).toEqual([]);
  });
  it('reset clears queued frames and the frame-end marker', () => {
    const r = mk(43);
    r.sendUart([0x41, 0x42, 0x43], 115200);
    stepBits(r, 1);
    r.reset();
    expect(r.uartQueue).toEqual([]);
    r.sendUart([0x41], 115200);
    expect(r.uartQueue[0].cycle).toBe(0);
  });
});

describe('the spike runner uses the thresholds of its chip id', async () => {
  const { Esp32PinRunner, CHIP_INPUT_THRESHOLDS } = await import('../../spikes/esp32sim/pins/pinBridge.mjs');
  it('a test-only chip with stricter limits changes the level seen at 2.5 V', () => {
    CHIP_INPUT_THRESHOLDS['test-strict'] = { vih: 0.9, vil: 0.1 };
    try {
      const seen = (chip?: string) => {
        const calls: boolean[] = [];
        const emu: any = { observe() {}, cycles: () => 0, hz: HZ, run() {}, takeEvents: () => [], gpioState: () => undefined, pwm: () => null, setInput: (_p: number, l: boolean) => calls.push(l), dispose() {} };
        new Esp32PinRunner({ emu, boardId: 'b', inputPins: [4], readPinVoltage: () => 2.5, chip }).step(1);
        return calls;
      };
      expect(seen()).toEqual([true]);
      expect(seen('test-strict')).toEqual([false]);
    } finally { delete CHIP_INPUT_THRESHOLDS['test-strict']; }
  });
});

describe('chip id travels main thread -> worker message -> pin runner', async () => {
  const { AsyncPinRunner } = await import('../../spikes/esp32sim/pins/asyncPinRunner.mjs');
  const { createPinWorkerHandler } = await import('../../spikes/esp32sim/pins/pinWorkerCore.mjs');
  const { CHIP_INPUT_THRESHOLDS } = await import('../../spikes/esp32sim/pins/pinBridge.mjs');
  it('a chip with strict limits changes what the worker-side runner feeds the emulator', async () => {
    CHIP_INPUT_THRESHOLDS['test-strict'] = { vih: 0.9, vil: 0.1 };
    try {
      const run = async (chip?: string) => {
        const levels: boolean[] = [];
        const emu: any = { warmUp() {}, loadApp() {}, boot() {}, observe() {}, cycles: () => 0, hz: HZ, run() {}, takeEvents: () => [], gpioState: () => undefined, pwm: () => null, setInput: (_p: number, l: boolean) => levels.push(l), dispose() {} };
        const handle = createPinWorkerHandler({ createEmu: async () => emu });
        const port: any = {
          postMessage(msg: any) { void handle(msg, (m: any) => queueMicrotask(() => port.onmessage?.({ data: m }))); },
          terminate() {},
        };
        const r = new AsyncPinRunner({ port, boardId: 'b', board: 'x', app: new Uint8Array(1), inputPins: [4], readPinVoltage: () => 2.5, chip });
        await r.ready();
        r.step(1);
        await r.flush();
        return levels;
      };
      expect(await run()).toEqual([true]);
      expect(await run('test-strict')).toEqual([false]);
    } finally { delete CHIP_INPUT_THRESHOLDS['test-strict']; }
  });
});
