// @vitest-environment node
// The records path drives the registered UART part models (contract: docs/notes/uart-records-to-part-model-contract.md, cd4d6cd2).
// Accuracy label of the parts: generic-model. Every source here is a fake engine: no real firmware ran. Written red first.
import { describe, expect, it } from 'vitest';
import type { TcsWire } from '../types/circuit';
import type { UartTxRecord } from '../simulation/esp32sim/uartRecords';
import { SimulationEngine } from '../simulation/simulationEngine';
import { registerUartPart, unregisterUartPart, type UartPartContext, type UartPartModel } from '../simulation/esp32sim/uartPartRegistry';
import { Neo6mModel } from '../simulation/esp32sim/uartParts/neo6m';
import '../simulation/esp32sim/uartParts';
import type { UartPadRouter } from '../simulation/esp32sim/uartRoute';

const HZ = 80_000_000; // deliberately not the 160 MHz CPU rate the other tests use: the part must see ref ticks (units test)
const rec = (over: Partial<UartTxRecord> = {}): UartTxRecord => ({ cycle: 1000, txPinsLo: 0, txPinsHi: 1 << (43 - 32), baud: 9600, rxPin: -1, port: 0, byte: 0x41, ...over });
const w = (id: string, a: [string, string], b: [string, string]): TcsWire => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: b[0], pinId: b[1] } });
const mkEngine = (wires: TcsWire[], props: Record<string, unknown> = { lat: 30.0444, lon: 31.2357 }) => new SimulationEngine({
  format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
  boards: [{ id: 'b', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
  fileGroups: { g: [{ name: 'main.ino', content: '' }] }, components: [{ id: 'gps', kind: 'neo6m-gps', x: 300, y: 0, props }], wires,
} as never);
type Priv = { runners: Map<string, unknown>; routeUartPads(): void; uartPartPowered: (id: string) => boolean; uartRouter: UartPadRouter };
const priv = (e: SimulationEngine) => e as unknown as Priv;
const both = [w('1', ['b', 'TX'], ['gps', 'RX']), w('2', ['gps', 'TX'], ['b', 'RX'])]; // firmware TX -> part RX, part TX -> firmware RX
const rxOnly = [w('1', ['b', 'TX'], ['gps', 'RX'])];
const logs = (e: SimulationEngine) => e.getProtocolEvents().filter((x) => x.bus === 'UART').map((x) => `${x.summary} | ${x.detail}`);
const txt = (b: number[]) => new TextDecoder().decode(Uint8Array.from(b));

interface Push { gpio: number; baud: number; bytes: number[] }
function fake(state: { records: UartTxRecord[]; cycles: number; hook?: boolean; accept?: (n: number) => number | null }) {
  const pushes: Push[] = [];
  const runner: Record<string, unknown> = {
    family: 'esp32', takeUartTxRecords: () => state.records.splice(0), getDebugSnapshot: () => ({ cycles: state.cycles }), guestClockHz: () => HZ,
  };
  if (state.hook !== false) runner.pushUartRx = (gpio: number, baud: number, bytes: number[], cb?: (a: number | null | 'unconfirmed') => void) => { pushes.push({ gpio, baud, bytes: [...bytes] }); cb?.(state.accept ? state.accept(bytes.length) : bytes.length); return true; };
  return { runner, pushes };
}
interface Spy { ctxs: UartPartContext[]; received: { bytes: number[]; cycle: number; baud: number }[]; takes: { now: number; max: number }[]; model: UartPartModel; script: { out: number[]; baud: number } | null; queued: number }
function withSpy<T>(fn: (made: Spy[]) => T): T {
  const made: Spy[] = [];
  unregisterUartPart('neo6m-gps');
  registerUartPart('neo6m-gps', (ctx) => {
    const s: Spy = { ctxs: [ctx], received: [], takes: [], script: null, queued: 0, model: null as never };
    s.model = {
      receive: (bytes, cycle, c) => { s.received.push({ bytes: [...bytes], cycle, baud: c.baud }); s.queued += bytes.length; },
      take: (now, max) => { s.takes.push({ now, max }); if (!s.script) return null; const o = s.script; s.script = null; return { bytes: Uint8Array.from(o.out), baud: o.baud }; },
      lost: () => 0, queued: () => s.queued,
    };
    made.push(s); return s.model;
  });
  try { return fn(made); } finally { unregisterUartPart('neo6m-gps'); registerUartPart('neo6m-gps', (c) => new Neo6mModel(c)); }
}

describe('records path drives the part models', () => {
  it('positive: the byte the firmware wrote reaches receive() with the record cycle and the record baud, once per step', () => withSpy((made) => {
    const e = mkEngine(rxOnly); priv(e).uartPartPowered = () => true; const f = fake({ records: [rec({ byte: 0x41, cycle: 900 }), rec({ byte: 0x42, cycle: 1000 })], cycles: 2000 });
    priv(e).runners.set('b', f.runner); priv(e).routeUartPads();
    expect(made.length).toBe(1); expect(made[0].received).toEqual([{ bytes: [0x41, 0x42], cycle: 1000, baud: 9600 }]);
  }));
  it('units: the part sees ref ticks: ctx.refHz is the engine guest clock and take() gets the engine cycle counter', () => withSpy((made) => {
    const e = mkEngine(rxOnly); priv(e).uartPartPowered = () => true; const f = fake({ records: [rec()], cycles: 12345 });
    priv(e).runners.set('b', f.runner); priv(e).routeUartPads();
    expect(made[0].ctxs[0].refHz).toBe(HZ); expect(made[0].takes[0].now).toBe(12345);
  }));
  it('take runs EVERY step for a live part, with or without records, after the receives, and never inside receive', () => withSpy((made) => {
    const e = mkEngine(both); priv(e).uartPartPowered = () => true; const f = fake({ records: [rec()], cycles: 100 });
    priv(e).runners.set('b', f.runner); priv(e).routeUartPads(); f.runner.takeUartTxRecords = () => []; (f.runner.getDebugSnapshot as () => unknown) = () => ({ cycles: 200 });
    priv(e).routeUartPads(); priv(e).routeUartPads();
    expect(made[0].takes.map((t) => t.now)).toEqual([100, 200, 200]); expect(made[0].received.length).toBe(1);
  }));
  it('unprompted: a part that talks on its own is heard with no record at all (the real NEO-6M model)', () => {
    const e = mkEngine(both); priv(e).uartPartPowered = () => true; const st = { records: [] as UartTxRecord[], cycles: 0 }; const f = fake(st);
    priv(e).runners.set('b', f.runner); priv(e).routeUartPads(); expect(f.pushes).toEqual([]); // power-on is time zero
    st.cycles = HZ; priv(e).routeUartPads();
    expect(f.pushes.length).toBe(1); expect(txt(f.pushes[0].bytes)).toContain('$GPGGA'); expect(txt(f.pushes[0].bytes)).toContain(',3002.6640,N,03114.1420,E,1,'); expect(f.pushes[0].baud).toBe(9600);
  });
  it('reply: what take returns goes out through partUartTx at take().baud (not the record baud), and is counted handed, not delivered by us', () => withSpy((made) => {
    const e = mkEngine(both); priv(e).uartPartPowered = () => true; const f = fake({ records: [rec({ baud: 9600 })], cycles: 50 });
    priv(e).runners.set('b', f.runner); priv(e).routeUartPads(); made[0].script = { out: [1, 2, 3], baud: 38400 };
    f.runner.takeUartTxRecords = () => []; priv(e).routeUartPads();
    expect(f.pushes).toEqual([{ gpio: 44, baud: 38400, bytes: [1, 2, 3] }]);
    expect(priv(e).uartRouter.replyStats('gps')).toMatchObject({ handed: 3, refused: 0, delivered: 0 });
    expect(logs(e).some((l) => /Delivered: the engine accepted 3 of 3 bytes at 38400 baud/.test(l))).toBe(true); // the engine's own result event says delivered
  }));
  it('baud: the engine refuses an answer at a baud the firmware UART does not run: logged, and not claimed delivered', () => withSpy((made) => {
    const e = mkEngine(both); priv(e).uartPartPowered = () => true; const f = fake({ records: [rec()], cycles: 50, accept: () => null });
    priv(e).runners.set('b', f.runner); priv(e).routeUartPads(); made[0].script = { out: [9], baud: 57600 }; f.runner.takeUartTxRecords = () => []; priv(e).routeUartPads();
    expect(f.pushes[0].baud).toBe(57600); expect(logs(e).some((l) => /answer not delivered/.test(l))).toBe(true); expect(logs(e).some((l) => /Delivered: the engine accepted/.test(l))).toBe(false);
    expect(priv(e).uartRouter.replyStats('gps').delivered).toBe(0);
  }));
  it('baud mismatch on the way in: the part is not called and the mismatch is logged', () => withSpy((made) => {
    const e = mkEngine(rxOnly); priv(e).uartPartPowered = () => true; const f = fake({ records: [rec({ baud: 115200 })], cycles: 10 });
    priv(e).runners.set('b', f.runner); priv(e).routeUartPads();
    expect(made.every((s) => s.received.length === 0)).toBe(true); expect(logs(e).some((l) => /Baud mismatch/.test(l))).toBe(true);
  }));
  it('power loss: bytes the part still held when power dropped are cut and counted, never sent after power returns', () => withSpy((made) => {
    let on = true; const e = mkEngine(both); priv(e).uartPartPowered = () => on; const st = { records: [rec({ byte: 0x58 })], cycles: 10 }; const f = fake(st);
    priv(e).runners.set('b', f.runner); priv(e).routeUartPads(); expect(made[0].queued).toBe(1);
    on = false; st.cycles = 20; priv(e).routeUartPads();
    expect(priv(e).uartRouter.replyStats('gps').cut).toBe(1);
    on = true; st.cycles = 30; priv(e).routeUartPads();
    expect(made.length).toBe(2); made[1].script = { out: [7], baud: 9600 }; st.cycles = 40; priv(e).routeUartPads();
    expect(f.pushes).toEqual([{ gpio: 44, baud: 9600, bytes: [7] }]); expect(made[0].takes.length).toBe(1); // the old model was not asked again once cut
  }));
  it('no take bytes from a part that is cut: a part with bytes ready is silent while unpowered', () => withSpy((made) => {
    let on = true; const e = mkEngine(both); priv(e).uartPartPowered = () => on; const st = { records: [rec()], cycles: 10 }; const f = fake(st);
    priv(e).runners.set('b', f.runner); priv(e).routeUartPads(); on = false; made[0].script = { out: [5], baud: 9600 }; st.cycles = 20; priv(e).routeUartPads();
    expect(f.pushes).toEqual([]);
  }));
  it('no hook: the answer is refused and logged, not retried, and nothing is claimed', () => withSpy((made) => {
    const e = mkEngine(both); priv(e).uartPartPowered = () => true; const f = fake({ records: [rec()], cycles: 10, hook: false });
    priv(e).runners.set('b', f.runner); priv(e).routeUartPads(); made[0].script = { out: [1], baud: 9600 }; priv(e).routeUartPads();
    expect(logs(e).some((l) => /no UART hook/.test(l))).toBe(true); expect(priv(e).uartRouter.replyStats('gps')).toMatchObject({ handed: 0, refused: 1, delivered: 0 });
    priv(e).routeUartPads(); expect(made[0].takes.length).toBe(3); expect(priv(e).uartRouter.replyStats('gps').refused).toBe(1); // the refused byte is not sent again
  }));
  it('negative: a part whose TX pin drives no board pin: refused and logged', () => withSpy((made) => {
    const e = mkEngine(rxOnly); priv(e).uartPartPowered = () => true; const f = fake({ records: [rec()], cycles: 10 });
    priv(e).runners.set('b', f.runner); priv(e).routeUartPads(); made[0].script = { out: [1], baud: 9600 }; priv(e).routeUartPads();
    expect(f.pushes).toEqual([]); expect(logs(e).some((l) => /drives no board pin/.test(l))).toBe(true); expect(priv(e).uartRouter.replyStats('gps').refused).toBe(1);
  }));
  it('bounds: take is asked for at most one rx_push, and a part that returns more is cut and counted', () => withSpy((made) => {
    const e = mkEngine(both); priv(e).uartPartPowered = () => true; const f = fake({ records: [rec()], cycles: 10 });
    priv(e).runners.set('b', f.runner); priv(e).routeUartPads(); made[0].script = { out: new Array(100_000).fill(1), baud: 9600 }; priv(e).routeUartPads();
    expect(made[0].takes[0].max).toBe(64 * 1024); expect(f.pushes[0].bytes.length).toBe(64 * 1024); expect(priv(e).uartRouter.replyStats('gps').truncated).toBe(100_000 - 64 * 1024);
  }));
  it('without a guest clock the parts are not driven (ref ticks cannot be converted) and the log says so', () => withSpy((made) => {
    const e = mkEngine(both); priv(e).uartPartPowered = () => true; const f = fake({ records: [rec()], cycles: 10 }); delete f.runner.guestClockHz;
    priv(e).runners.set('b', f.runner); priv(e).routeUartPads();
    expect(made.every((s) => s.takes.length === 0)).toBe(true); expect(logs(e).some((l) => /clock/i.test(l))).toBe(true);
  }));
});
