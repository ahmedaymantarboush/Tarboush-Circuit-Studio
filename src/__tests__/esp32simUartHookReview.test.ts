// @vitest-environment node
// Security review findings A-E on the app-side UART hook. Every input here was observed RED before its fix.
// All sources are fakes: this sha has no engine side, so nothing here proves a real firmware read reaches a part.
// Real-engine proof is engine patch 0007's.
import { describe, expect, it } from 'vitest';
import type { TcsWire } from '../types/circuit';
import type { UartTxRecord } from '../simulation/esp32sim/uartRecords';
import { SimulationEngine } from '../simulation/simulationEngine';
import { AsyncEsp32Runner, type WorkerPort } from '../simulation/esp32sim/asyncRunner';
import { createPinWorkerHandler, type WorkerMsgOut } from '../simulation/esp32sim/workerCore';
import type { PadState, PinEdge, PinEmulator } from '../simulation/esp32sim/pinBridge';

const rec = (over: Partial<UartTxRecord> = {}): UartTxRecord => ({ cycle: 1000, txPinsLo: 0, txPinsHi: 1 << (43 - 32), baud: 9600, rxPin: -1, port: 0, byte: 0x41, ...over });
const w = (id: string, a: [string, string], b: [string, string]): TcsWire => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: b[0], pinId: b[1] } });
const mkEngine = (wires: TcsWire[]) => new SimulationEngine({
  format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
  boards: [{ id: 'b', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
  fileGroups: { g: [{ name: 'main.ino', content: '' }] },
  components: [{ id: 'gps', kind: 'neo6m-gps', x: 300, y: 0, props: {} }],
  wires,
} as never);
type Priv = { runners: Map<string, unknown>; routeUartPads(): void; uartPartPowered: (id: string) => boolean };
const priv = (e: SimulationEngine) => e as unknown as Priv;
const rxWire = [w('1', ['b', 'TX'], ['gps', 'RX'])]; // firmware TX (GPIO43) -> the GPS RX
const details = (e: SimulationEngine) => e.getProtocolEvents().filter((ev) => ev.bus === 'UART').map((ev) => `${ev.summary} | ${ev.detail}`);

describe('A: the record path cannot throw or leak at volume', () => {
  it('140k queued bytes for one part do not throw, stay bounded, and the loss is visible', () => {
    const e = mkEngine(rxWire);
    priv(e).uartPartPowered = () => true;
    priv(e).runners.set('b', { family: 'esp32', takeUartTxRecords: () => Array.from({ length: 140_000 }, (_, i) => rec({ byte: i & 0xff })) });
    expect(() => priv(e).routeUartPads()).not.toThrow();
    const ib = e.takePartUartInbox('gps');
    expect(ib).not.toBeNull();
    expect(ib!.bytes.length).toBeLessThanOrEqual(64 * 1024);
    expect(ib!.overflow).toBeGreaterThan(0);
    expect(details(e).some((d) => /overflow|dropped/i.test(d))).toBe(true);
    expect(e.takePartUartInbox('gps')).toBeNull(); // drained: nothing leaks
  });
});

class FakePort implements WorkerPort {
  sent: Record<string, unknown>[] = [];
  onmessage: ((m: { data: WorkerMsgOut } | WorkerMsgOut) => void) | null = null;
  onerror: ((e: unknown) => void) | null = null;
  postMessage(m: Record<string, unknown>) { this.sent.push(m); }
  terminate() { /* none */ }
  reply(m: WorkerMsgOut) { this.onmessage?.({ data: m }); }
}
const READY: WorkerMsgOut = { t: 'ready', hz: 160_000_000, engineHz: 160_000_000 };
const mkRunner = () => {
  const port = new FakePort();
  const runner = new AsyncEsp32Runner({ port, boardId: 's3', board: 'esp32s3', app: new Uint8Array([1]), outputPins: [2], inputPins: [], readPinVoltage: () => 3.3 });
  port.reply(READY);
  return { port, runner };
};
const frame = (port: FakePort, runner: AsyncEsp32Runner, seq: number, uartRecords: unknown[]) => {
  runner.step(5);
  port.reply({ t: 'drives', seq, drives: {}, cycles: seq, emuMs: 5, wallMs: 1, uartRecords } as WorkerMsgOut);
};

describe('B: one odd record does not kill the frame', () => {
  it('a record at 80 MHz baud is delivered with baud 0 (unknown) and counted, the frame stands', () => {
    const { port, runner } = mkRunner();
    frame(port, runner, 1, [rec({ baud: 80_000_000 }), rec({ byte: 0x42 })]);
    expect(runner.error()).toBeNull();
    const got = runner.takeUartTxRecords()!;
    expect(got).toHaveLength(2);
    expect(got[0].baud).toBe(0);
    expect(got[1].byte).toBe(0x42);
    expect(runner.stats().uartRecordsInvalid).toBe(1);
  });
  it('byte above 0xff, port above 2, a bad cycle: those records are dropped and counted, the frame stands', () => {
    const { port, runner } = mkRunner();
    frame(port, runner, 1, [rec({ byte: 0x1ff }), rec({ port: 3 }), rec({ cycle: 2 ** 60 }), rec({ byte: 0x43 })]);
    expect(runner.error()).toBeNull();
    expect(runner.takeUartTxRecords()!.map((r) => r.byte)).toEqual([0x43]);
    expect(runner.stats().uartRecordsInvalid).toBe(3);
  });
  it('an rxPin outside -1..63 becomes -1 (unrouted) and is counted', () => {
    const { port, runner } = mkRunner();
    frame(port, runner, 1, [rec({ rxPin: 200 })]);
    expect(runner.takeUartTxRecords()![0].rxPin).toBe(-1);
    expect(runner.stats().uartRecordsInvalid).toBe(1);
  });
  it('structural corruption still fails the frame: a string byte, a non-object, a fractional cycle', () => {
    for (const bad of [{ ...rec(), byte: 'x' }, 7, { ...rec(), cycle: 1.5 }]) {
      const { port, runner } = mkRunner();
      frame(port, runner, 1, [bad]);
      expect(runner.error()?.message).toMatch(/invalid content/);
    }
  });
});

describe('C: delivered means the worker said accepted', () => {
  it('runner: pushUartRx result callback gets the worker accepted count, or null when there is no hook', () => {
    const { port, runner } = mkRunner();
    frame(port, runner, 1, []);
    const got: Array<number | null | 'unconfirmed'> = [];
    expect(runner.pushUartRx(44, 9600, [1, 2, 3], (n) => got.push(n))).toBe(true);
    const sent = port.sent.find((m) => m.cmd === 'uart-rx') as { id: number };
    expect(typeof sent.id).toBe('number');
    expect(got).toEqual([]); // nothing claimed at post time
    port.reply({ t: 'uart-rx-result', id: sent.id, accepted: 2 } as WorkerMsgOut);
    expect(got).toEqual([2]);
    port.reply({ t: 'uart-rx-result', id: sent.id, accepted: 2 } as WorkerMsgOut); // a repeat is ignored, not a second callback
    expect(got).toEqual([2]);
  });
  it('worker: uart-rx answers with the accepted count; no hook answers null and posts no serial notice', async () => {
    class E implements PinEmulator {
      hz = 1000; now = 0;
      cycles() { return this.now; } run(n: number) { this.now += n; } observe() {} takeEvents(): PinEdge[] { return []; } setInput() {}
      gpioState(): PadState { return { valid: true, out: true, oe: true, pu: false, pd: false }; } pwm() { return null; } loadApp() {} boot() {}
      uartHook() { return true; } takeUartTxRecords() { return []; } uartHookDrops() { return { txOverflow: 0, rxDropped: 0 }; }
      uartRxPush(_p: number, _b: number, bytes: Uint8Array) { return Math.min(bytes.length, 2); }
    }
    const run = async (emu: PinEmulator) => {
      const out: WorkerMsgOut[] = [];
      const h = createPinWorkerHandler({ createEmu: async () => emu as never });
      const post = (o: WorkerMsgOut) => out.push(o);
      await h({ cmd: 'init', board: 'esp32s3', boardId: 's3', app: new Uint8Array([9]), outputPins: [2], inputPins: [], vdd: 3.3 } as never, post);
      await h({ cmd: 'uart-rx', id: 7, pin: 44, baud: 9600, bytes: [1, 2, 3] } as never, post);
      return out;
    };
    const withHook = await run(new E());
    expect(withHook.find((m) => m.t === ('uart-rx-result' as never))).toMatchObject({ id: 7, accepted: 2 });
    class Bare extends E {}
    for (const m of ['uartHook', 'takeUartTxRecords', 'uartHookDrops', 'uartRxPush']) Object.defineProperty(Bare.prototype, m, { value: undefined });
    const noHook = await run(new Bare());
    expect(noHook.find((m) => m.t === ('uart-rx-result' as never))).toMatchObject({ id: 7, accepted: null });
    expect(noHook.some((m) => m.t === 'serial')).toBe(false); // one notice, in the protocol log, not two
  });
  it('engine: nothing is logged delivered until the result lands; a short count is logged as short', () => {
    const e = mkEngine([w('1', ['b', 'RX'], ['gps', 'TX'])]);
    const cbs: Array<(n: number | null) => void> = [];
    priv(e).runners.set('b', { family: 'esp32', pushUartRx: (_g: number, _b: number, _by: number[], cb: (n: number | null) => void) => { cbs.push(cb); return true; } });
    expect(e.partUartTx('gps', [1, 2, 3], 9600)).toBe(true);
    expect(details(e).some((d) => /delivered/.test(d) && !/not delivered|nothing was delivered/.test(d))).toBe(false);
    cbs[0](2);
    const line = details(e).find((d) => /2 of 3/.test(d));
    expect(line).toBeDefined();
    expect(line).toMatch(/1 (byte )?(lost|not)/);
  });
  it('engine: the hook vanishing after it was live gives one not-delivered notice, however many answers', () => {
    const e = mkEngine([w('1', ['b', 'RX'], ['gps', 'TX'])]);
    const cbs: Array<(n: number | null) => void> = [];
    priv(e).runners.set('b', { family: 'esp32', pushUartRx: (_g: number, _b: number, _by: number[], cb: (n: number | null) => void) => { cbs.push(cb); return true; } });
    e.partUartTx('gps', [1], 9600); e.partUartTx('gps', [2], 9600);
    cbs[0](null); cbs[1](null);
    expect(details(e).filter((d) => /no UART hook/.test(d))).toHaveLength(1);
  });
  it('engine: a TX net wired to two board pads is delivered to both pads', () => {
    const e = mkEngine([w('1', ['b', 'RX'], ['gps', 'TX']), w('2', ['b', 'GPIO17'], ['gps', 'TX'])]);
    const pushed: number[] = [];
    priv(e).runners.set('b', { family: 'esp32', pushUartRx: (g: number) => { pushed.push(g); return true; } });
    e.partUartTx('gps', [1], 9600);
    expect(pushed.sort((a, b) => a - b)).toEqual([17, 44]);
  });
});

describe('D: a baud mismatch is shown, not delivered', () => {
  it('firmware at 115200 into a 9600 part: no bytes in the part, a visible mismatch event', () => {
    const e = mkEngine(rxWire);
    priv(e).uartPartPowered = () => true;
    priv(e).runners.set('b', { family: 'esp32', takeUartTxRecords: () => [rec({ baud: 115200, byte: 0x41 }), rec({ baud: 115200, byte: 0x42 })] });
    priv(e).routeUartPads();
    expect(e.takePartUartInbox('gps')).toBeNull();
    expect(details(e).some((d) => /baud mismatch/i.test(d) && /115200/.test(d) && /9600/.test(d))).toBe(true);
  });
  it('matching baud (within 3%) still delivers', () => {
    const e = mkEngine(rxWire);
    priv(e).uartPartPowered = () => true;
    priv(e).runners.set('b', { family: 'esp32', takeUartTxRecords: () => [rec({ baud: 9600, byte: 0x41 }), rec({ baud: 9650, byte: 0x42 })] });
    priv(e).routeUartPads();
    expect(e.takePartUartInbox('gps')!.bytes).toEqual([0x41, 0x42]);
  });
  it('baud 0 (no divider configured) is not delivered either, and says so', () => {
    const e = mkEngine(rxWire);
    priv(e).uartPartPowered = () => true;
    priv(e).runners.set('b', { family: 'esp32', takeUartTxRecords: () => [rec({ baud: 0 })] });
    priv(e).routeUartPads();
    expect(e.takePartUartInbox('gps')).toBeNull();
    expect(details(e).some((d) => /baud/i.test(d) && /not configured|unknown/i.test(d))).toBe(true);
  });
});

describe('E: counters are visible and the log is not flooded', () => {
  it('a runner reporting dropped or invalid records surfaces one user-visible line', () => {
    const e = mkEngine(rxWire);
    priv(e).runners.set('b', { family: 'esp32', takeUartTxRecords: () => [], uartHookStats: () => ({ recordsDropped: 5, recordsInvalid: 2, rxPushed: 9, txOverflow: 1, rxDropped: 3, workerDropped: 0 }) });
    priv(e).routeUartPads();
    const l = details(e).find((d) => /UART hook/i.test(d));
    expect(l).toBeDefined();
    expect(l).toMatch(/5/); expect(l).toMatch(/invalid/i);
    const n = details(e).length;
    priv(e).routeUartPads(); // unchanged counters: no repeat
    expect(details(e).length).toBe(n);
  });
  it('200 frames of deliveries do not push an unrelated protocol event out of the log', () => {
    const e = mkEngine(rxWire);
    priv(e).uartPartPowered = () => true;
    (e as unknown as { protocolEvents: unknown[] }).protocolEvents.push({ id: 'keep', timeMs: 0, bus: 'I2C', boardId: 'b', summary: 'keep me', detail: 'x' });
    priv(e).runners.set('b', { family: 'esp32', takeUartTxRecords: () => [rec({ baud: 9600 })] });
    for (let i = 0; i < 200; i++) priv(e).routeUartPads();
    expect(e.getProtocolEvents().some((ev) => ev.id === 'keep')).toBe(true);
    expect(e.getProtocolEvents().length).toBeLessThan(80);
  });
});

describe('G: the 256-pending cap gives up waiting, it does not claim the bytes were never sent', () => {
  it('runner: the evicted push is "unconfirmed" (not null) and its late accepted result still arrives', () => {
    const { port, runner } = mkRunner();
    frame(port, runner, 1, []);
    const got: Array<number | null | 'unconfirmed'>[] = [];
    for (let i = 0; i < 258; i++) { const g: Array<number | null | 'unconfirmed'> = []; got.push(g); runner.pushUartRx(44, 9600, [i & 0xff], (n) => g.push(n)); }
    expect(got[0]).toEqual(['unconfirmed']);
    expect(got[1]).toEqual(['unconfirmed']);
    expect(got[2]).toEqual([]);
    const ids = port.sent.filter((m) => m.cmd === 'uart-rx').map((m) => m.id as number);
    port.reply({ t: 'uart-rx-result', id: ids[0], accepted: 1 } as WorkerMsgOut); // the late answer for the evicted push
    expect(got[0]).toEqual(['unconfirmed', 1]);
    port.reply({ t: 'uart-rx-result', id: ids[0], accepted: 1 } as WorkerMsgOut); // still only once
    expect(got[0]).toEqual(['unconfirmed', 1]);
  });
  it('engine: unconfirmed is logged as not confirmed, never as "no UART hook"; a late result then logs Delivered', () => {
    const e = mkEngine([w('1', ['b', 'RX'], ['gps', 'TX'])]);
    const cbs: Array<(n: number | null | 'unconfirmed') => void> = [];
    priv(e).runners.set('b', { family: 'esp32', pushUartRx: (_g: number, _b: number, _by: number[], cb: (n: number | null | 'unconfirmed') => void) => { cbs.push(cb); return true; } });
    e.partUartTx('gps', [1, 2, 3], 9600);
    cbs[0]('unconfirmed');
    expect(details(e).some((d) => /not confirmed/i.test(d))).toBe(true);
    expect(details(e).some((d) => /no UART hook/.test(d))).toBe(false);
    // the cause is unknown (a slow worker also lands here): the line must not claim the worker stopped or went away
    expect(details(e).filter((d) => /not confirmed/i.test(d)).length).toBeGreaterThan(0);
    expect(details(e).filter((d) => /not confirmed/i.test(d)).every((d) => !/went away|stopped|gone|crash/i.test(d))).toBe(true);
    (e as unknown as { simTimeMs: number }).simTimeMs += 1000;
    cbs[0](3);
    expect(details(e).some((d) => /Delivered/.test(d))).toBe(true);
  });
  it('runner: a failed runner leaves pending pushes unconfirmed too (the bytes were posted)', () => {
    const { port, runner } = mkRunner();
    frame(port, runner, 1, []);
    const g: Array<number | null | 'unconfirmed'> = [];
    runner.pushUartRx(44, 9600, [1], (n) => g.push(n));
    port.reply({ t: 'error', message: 'boom' });
    expect(g).toEqual(['unconfirmed']);
  });
});

describe('H: the line throttle never swallows a loss for good', () => {
  const setT = (e: SimulationEngine, ms: number) => { (e as unknown as { simTimeMs: number }).simTimeMs = ms; };
  const stats = (n: number) => ({ recordsDropped: n, recordsInvalid: 0, rxPushed: 0, txOverflow: 0, rxDropped: 0, workerDropped: 0 });
  it('losses 1 then 500 inside the gap: the 500 is shown on a later drain with no new event', () => {
    const e = mkEngine(rxWire);
    let n = 1;
    priv(e).runners.set('b', { family: 'esp32', takeUartTxRecords: () => [], uartHookStats: () => stats(n) });
    setT(e, 10_000); priv(e).routeUartPads();
    expect(details(e).some((d) => /1 records dropped/.test(d))).toBe(true);
    n = 500; setT(e, 10_100); priv(e).routeUartPads();
    setT(e, 10_700); priv(e).routeUartPads();
    expect(details(e).some((d) => /500 records dropped/.test(d))).toBe(true);
    const c = details(e).length;
    setT(e, 12_000); priv(e).routeUartPads(); // nothing new: no repeat
    expect(details(e).length).toBe(c);
  });
  it('a held "not delivered" mismatch line is flushed with its count on a later drain, with no new mismatch', () => {
    const e = mkEngine(rxWire);
    priv(e).uartPartPowered = () => true;
    let batch: UartTxRecord[] = [rec({ baud: 115200 })];
    priv(e).runners.set('b', { family: 'esp32', takeUartTxRecords: () => { const b = batch; batch = []; return b; } });
    setT(e, 20_000); priv(e).routeUartPads();
    batch = [rec({ baud: 115200 }), rec({ baud: 115200 }), rec({ baud: 115200 })];
    setT(e, 20_100); priv(e).routeUartPads(); // held back
    expect(details(e).filter((d) => /baud mismatch/i.test(d))).toHaveLength(1);
    setT(e, 20_800); priv(e).routeUartPads(); // no new records
    const lines = details(e).filter((d) => /baud mismatch|held back/i.test(d));
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatch(/3/);
  });
});
