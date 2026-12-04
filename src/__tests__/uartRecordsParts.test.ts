// @vitest-environment node
// The records path drives the registered UART part models (contract: docs/notes/uart-records-to-part-model-contract.md, cd4d6cd2).
// Accuracy label of the parts: generic-model. Every source here is a fake engine: no real firmware ran. Written red first.
import { describe, expect, it } from 'vitest';
import type { TcsWire } from '../types/circuit';
import type { UartTxRecord } from '../simulation/esp32sim/uartRecords';
import { SimulationEngine } from '../simulation/simulationEngine';
import { registerUartPart, unregisterUartPart, uartPartFactory, type UartPartContext, type UartPartModel } from '../simulation/esp32sim/uartPartRegistry';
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
interface Spy { throwOn?: 'receive' | 'take'; ctxs: UartPartContext[]; received: { bytes: number[]; cycle: number; baud: number }[]; takes: { now: number; max: number }[]; model: UartPartModel; script: { out: number[]; baud: number } | null; queued: number }
function withSpy<T>(fn: (made: Spy[]) => T, kind = 'neo6m-gps', made: Spy[] = []): T {
  const original = uartPartFactory(kind)!;
  unregisterUartPart(kind);
  registerUartPart(kind, (ctx) => {
    const s: Spy = { ctxs: [ctx], received: [], takes: [], script: null, queued: 0, model: null as never };
    s.model = {
      receive: (bytes, cycle, c) => { if (s.throwOn === 'receive') throw new Error('boom in receive'); s.received.push({ bytes: [...bytes], cycle, baud: c.baud }); s.queued += bytes.length; },
      take: (now, max) => { s.takes.push({ now, max }); if (s.throwOn === 'take') throw new Error('boom in take'); if (!s.script) return null; const o = s.script; s.script = null; return { bytes: Uint8Array.from(o.out), baud: o.baud }; },
      lost: () => 0, queued: () => s.queued,
    };
    made.push(s); return s.model;
  });
  try { return fn(made); } finally { unregisterUartPart(kind); registerUartPart(kind, original); }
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

const mk2 = (extra: Partial<{ boards: unknown[]; components: unknown[]; wires: TcsWire[] }> = {}) => new SimulationEngine({
  format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
  boards: extra.boards ?? [{ id: 'b', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
  fileGroups: { g: [{ name: 'main.ino', content: '' }] },
  components: extra.components ?? [{ id: 'gps', kind: 'neo6m-gps', x: 300, y: 0, props: {} }, { id: 'gsm', kind: 'sim800l-gsm', x: 300, y: 200, props: {} }],
  wires: extra.wires ?? [w('1', ['b', 'TX'], ['gps', 'RX']), w('2', ['gps', 'TX'], ['b', 'RX']), w('3', ['b', 'TX'], ['gsm', 'RXD']), w('4', ['gsm', 'TXD'], ['b', 'RX'])],
} as never);

describe('review: a faulting part, a flood, two boards', () => {
  for (const site of ['receive', 'take'] as const) {
    it(`a part that throws in ${site} does not kill the step: counted, logged once, quarantined, and the other part is still driven`, () => withSpy((gpsMade) => withSpy((gsmMade) => {
      const e = mk2(); priv(e).uartPartPowered = () => true; const st = { records: [rec()], cycles: 10 }; const f = fake(st); priv(e).runners.set('b', f.runner);
      (gpsMade[0] as Spy | undefined)?.throwOn; // created on the first step
      const first = () => { priv(e).routeUartPads(); };
      // arm the throw before the first step by making the factory's first instance throw
      expect(first).not.toThrow(); // no part misbehaved yet
      gpsMade[0].throwOn = site; st.records = [rec()]; st.cycles = 20;
      expect(() => priv(e).routeUartPads()).not.toThrow();
      expect(priv(e).uartRouter.replyStats('gps').faulted).toBe(1);
      expect(logs(e).filter((l) => /gps/.test(l) && /threw|fault/i.test(l)).length).toBe(1);
      const gsmTakes = gsmMade[0].takes.length; st.records = [rec()]; st.cycles = 30; expect(() => priv(e).routeUartPads()).not.toThrow(); st.cycles = 40;
      priv(e).routeUartPads();
      expect(gsmMade[0].takes.length).toBe(gsmTakes + 2); // the healthy part is driven every step
      expect(gpsMade.length).toBe(1); expect(gpsMade[0].takes.length).toBeLessThanOrEqual(2); // the faulted model is not asked again
      expect(priv(e).uartRouter.replyStats('gps').faulted).toBe(1); // and does not fault again every step
    }, 'sim800l-gsm'), 'neo6m-gps'));
  }
  it('recovery: a quarantined part starts with a fresh model at its next power-on', () => withSpy((made) => {
    let on = true; const e = mk2(); priv(e).uartPartPowered = () => on; const st = { records: [rec()], cycles: 10 }; const f = fake(st); priv(e).runners.set('b', f.runner);
    priv(e).routeUartPads(); made[0].throwOn = 'take'; st.cycles = 20; priv(e).routeUartPads(); expect(priv(e).uartRouter.replyStats('gps').faulted).toBe(1);
    on = false; st.cycles = 30; priv(e).routeUartPads(); on = true; st.cycles = 40; priv(e).routeUartPads();
    expect(made.length).toBe(2); expect(made[1].takes.length).toBe(1); expect(priv(e).uartRouter.replyStats('gps').faulted).toBe(1);
  }));
  it('flood: a firmware that writes 20000 bytes in one step hands the part at most the per-step cap, the rest counted as dropped', () => withSpy((made) => {
    const e = mkEngine(rxOnly); priv(e).uartPartPowered = () => true;
    const f = fake({ records: Array.from({ length: 20_000 }, (_, i) => rec({ byte: i & 0xff, cycle: 1000 + i })), cycles: 30_000 });
    priv(e).runners.set('b', f.runner); priv(e).routeUartPads();
    expect(made[0].received[0].bytes.length).toBe(16 * 1024); expect(priv(e).uartRouter.replyStats('gps').rxDropped).toBe(20_000 - 16 * 1024);
    expect(logs(e).some((l) => /dropped|cap/i.test(l) && /gps/.test(l))).toBe(true);
  }));
  it('the SIM800L model takes a 64 KiB input quickly (no quadratic queue sum): under 100 ms', async () => {
    const { Sim800lModel } = await import('../simulation/esp32sim/uartParts/sim800l');
    const m = new Sim800lModel({ compId: 'm', boardId: 'b', refHz: HZ, baud: 115200, gpio: 43 }); const t0 = performance.now();
    m.receive(new Uint8Array(64 * 1024).fill(0x41), 0); expect(performance.now() - t0).toBeLessThan(100);
  });
  it('two boards: a part wired to board 2 is driven once per step, with board 2 cycles, never again on board 1 pass', () => withSpy((made) => {
    const boards = [{ id: 'b', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }, { id: 'b2', boardKind: 'esp32-s3', x: 0, y: 400, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }];
    const e = mk2({ boards, components: [{ id: 'gps', kind: 'neo6m-gps', x: 300, y: 0, props: {} }], wires: [w('1', ['b2', 'TX'], ['gps', 'RX']), w('2', ['gps', 'TX'], ['b2', 'RX'])] });
    priv(e).uartPartPowered = () => true; const s1 = { records: [] as UartTxRecord[], cycles: 5 }; const s2 = { records: [rec()], cycles: 10 };
    priv(e).runners.set('b', fake(s1).runner); priv(e).runners.set('b2', fake(s2).runner);
    priv(e).routeUartPads(); s2.records = []; s1.cycles = 6; s2.cycles = 11; priv(e).routeUartPads(); s1.cycles = 7; s2.cycles = 12; priv(e).routeUartPads();
    expect(made.length).toBe(1); expect(made[0].takes.map((t) => t.now)).toEqual([10, 11, 12]); expect(made[0].ctxs[0].boardId).toBe('b2');
  }));
});
