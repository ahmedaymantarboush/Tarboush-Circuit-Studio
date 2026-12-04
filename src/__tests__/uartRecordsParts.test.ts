// @vitest-environment node
// The records path drives the registered UART part models (contract: docs/notes/uart-records-to-part-model-contract.md, cd4d6cd2).
// Accuracy label of the parts: generic-model. Every source here is a fake engine: no real firmware ran. Written red first.
import { describe, expect, it } from 'vitest';
import type { TcsWire } from '../types/circuit';
import type { UartTxRecord } from '../simulation/esp32sim/uartRecords';
import { SimulationEngine } from '../simulation/simulationEngine';
import { registerUartPart, unregisterUartPart, uartPartFactory, type UartPartContext, type UartPartModel } from '../simulation/esp32sim/uartPartRegistry';
import '../simulation/esp32sim/uartParts';
import { UartPadRouter, routeUartTxRecords } from '../simulation/esp32sim/uartRoute';

const HZ = 80_000_000; // deliberately not the 160 MHz CPU rate the other tests use: the part must see ref ticks (units test)
const rec = (over: Partial<UartTxRecord> = {}): UartTxRecord => ({ cycle: 1000, txPinsLo: 0, txPinsHi: 1 << (43 - 32), baud: 9600, rxPin: -1, port: 0, byte: 0x41, ...over });
const w = (id: string, a: [string, string], b: [string, string]): TcsWire => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: b[0], pinId: b[1] } });
const mkEngine = (wires: TcsWire[], props: Record<string, unknown> = { lat: 30.0444, lon: 31.2357 }) => new SimulationEngine({
  format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
  boards: [{ id: 'b', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
  fileGroups: { g: [{ name: 'main.ino', content: '' }] }, components: [{ id: 'gps', kind: 'neo6m-gps', x: 300, y: 0, props }], wires,
} as never);
type Priv = { project: { wires: TcsWire[]; components: unknown[] }; initRunners(): void; runners: Map<string, unknown>; routeUartPads(): void; uartPartPowered: (id: string) => boolean; uartRouter: UartPadRouter };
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
interface Spy { throwOn?: 'receive' | 'take'; lostN?: number; boomReport?: boolean; ctxs: UartPartContext[]; received: { bytes: number[]; cycle: number; baud: number }[]; takes: { now: number; max: number }[]; model: UartPartModel; script: { out: number[]; baud: number } | null; queued: number }
function withSpy<T>(fn: (made: Spy[]) => T, kind = 'neo6m-gps', made: Spy[] = []): T {
  const original = uartPartFactory(kind)!;
  unregisterUartPart(kind);
  registerUartPart(kind, (ctx) => {
    const s: Spy = { ctxs: [ctx], received: [], takes: [], script: null, queued: 0, model: null as never };
    s.model = {
      receive: (bytes, cycle, c) => { if (s.throwOn === 'receive') throw new Error('boom in receive'); s.received.push({ bytes: [...bytes], cycle, baud: c.baud }); s.queued += bytes.length; },
      take: (now, max) => { s.takes.push({ now, max }); if (s.throwOn === 'take') throw new Error('boom in take'); if (!s.script) return null; const o = s.script; s.script = null; return { bytes: Uint8Array.from(o.out), baud: o.baud }; },
      lost: () => { if (s.boomReport) throw new Error('boom in lost'); return s.lostN ?? 0; }, queued: () => { if (s.boomReport) throw new Error('boom in queued'); return s.queued; },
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

const proj2 = (extra: Partial<{ boards: unknown[]; components: unknown[]; wires: TcsWire[] }> = {}) => ({
  format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
  boards: extra.boards ?? [{ id: 'b', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
  fileGroups: { g: [{ name: 'main.ino', content: '' }] },
  components: extra.components ?? [{ id: 'gps', kind: 'neo6m-gps', x: 300, y: 0, props: {} }, { id: 'gsm', kind: 'sim800l-gsm', x: 300, y: 200, props: {} }],
  wires: extra.wires ?? [w('1', ['b', 'TX'], ['gps', 'RX']), w('2', ['gps', 'TX'], ['b', 'RX']), w('3', ['b', 'TX'], ['gsm', 'RXD']), w('4', ['gsm', 'TXD'], ['b', 'RX'])],
} as never);
const mk2 = (extra: Partial<{ boards: unknown[]; components: unknown[]; wires: TcsWire[] }> = {}) => new SimulationEngine(proj2(extra) as never);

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

const B2 = [{ id: 'b', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }, { id: 'b2', boardKind: 'esp32-s3', x: 0, y: 400, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }];
const gpsOn = (board: string) => [{ id: 'gps', kind: 'neo6m-gps', x: 300, y: 0, props: {} }].length ? { components: [{ id: 'gps', kind: 'neo6m-gps', x: 300, y: 0, props: {} }], wires: [w('1', [board, 'TX'], ['gps', 'RX']), w('2', ['gps', 'TX'], [board, 'RX'])] } : null;

describe('review 2: ownership follows the wiring; every model call is guarded; queues drain', () => {
  it('A rewire: a part moved at runtime from board b to board b2 is taken over by b2, and b never drives it again', () => withSpy((made) => {
    const e = mk2({ boards: B2, ...gpsOn('b')! }); priv(e).uartPartPowered = () => true;
    const s1 = { records: [rec()], cycles: 5 }, s2 = { records: [] as UartTxRecord[], cycles: 50 }; const f1 = fake(s1), f2 = fake(s2);
    priv(e).runners.set('b', f1.runner); priv(e).runners.set('b2', f2.runner); priv(e).routeUartPads();
    expect(made.length).toBe(1); expect(made[0].ctxs[0].boardId).toBe('b');
    e.updateProjectTopology(proj2({ boards: B2, ...gpsOn('b2')! }) as never); s2.records = [rec()]; s1.cycles = 6; s2.cycles = 51; priv(e).routeUartPads();
    expect(made.length).toBe(2); expect(made[1].ctxs[0].boardId).toBe('b2'); expect(made[1].received.length).toBe(1);
    s1.cycles = 7; s2.cycles = 52; made[1].script = { out: [3], baud: 9600 }; priv(e).routeUartPads();
    expect(made[0].takes.length).toBe(1); expect(made[1].takes.map((t) => t.now)).toEqual([51, 52]);
    expect(f2.pushes).toEqual([{ gpio: 44, baud: 9600, bytes: [3] }]); expect(f1.pushes).toEqual([]); expect(priv(e).uartRouter.replyStats('gps').otherBoard).toBe(0);
  }));
  it('A board removal: when the owner board has no runner any more, the part is released (held bytes counted as cut)', () => withSpy((made) => {
    const e = mk2({ boards: B2, ...gpsOn('b')! }); priv(e).uartPartPowered = () => true;
    const s1 = { records: [rec()], cycles: 5 }, s2 = { records: [] as UartTxRecord[], cycles: 50 };
    priv(e).runners.set('b', fake(s1).runner); priv(e).runners.set('b2', fake(s2).runner); priv(e).routeUartPads(); expect(made[0].queued).toBe(1);
    priv(e).runners.delete('b'); s2.cycles = 60; priv(e).routeUartPads();
    expect(priv(e).uartRouter.replyStats('gps').cut).toBe(1); expect(made[0].takes.length).toBe(1);
  }));
  it('A power-off then rewire: the new board starts a fresh model', () => withSpy((made) => {
    let on = true; const e = mk2({ boards: B2, ...gpsOn('b')! }); priv(e).uartPartPowered = () => on;
    const s1 = { records: [rec()], cycles: 5 }, s2 = { records: [] as UartTxRecord[], cycles: 50 };
    priv(e).runners.set('b', fake(s1).runner); priv(e).runners.set('b2', fake(s2).runner); priv(e).routeUartPads();
    on = false; priv(e).routeUartPads(); e.updateProjectTopology(proj2({ boards: B2, ...gpsOn('b2')! }) as never); on = true; s2.cycles = 60; priv(e).routeUartPads();
    expect(made.length).toBe(2); expect(made[1].ctxs[0].boardId).toBe('b2');
  }));
  it('B queued() and lost() that throw do not kill the power-off step or replyStats', () => withSpy((made) => {
    let on = true; const e = mkEngine(both); priv(e).uartPartPowered = () => on; const st = { records: [rec()], cycles: 10 }; const f = fake(st);
    priv(e).runners.set('b', f.runner); priv(e).routeUartPads(); made[0].boomReport = true;
    expect(() => priv(e).uartRouter.replyStats('gps')).not.toThrow(); expect(priv(e).uartRouter.replyStats('gps').lost).toBe(0); // live model, lost() throws
    on = false; st.cycles = 20; expect(() => priv(e).routeUartPads()).not.toThrow(); expect(() => priv(e).uartRouter.replyStats('gps')).not.toThrow();
    expect(priv(e).uartRouter.replyStats('gps').cut).toBe(0); expect(priv(e).uartRouter.replyStats('gps').lost).toBe(0);
    made[0].boomReport = true; on = true; st.cycles = 30; priv(e).routeUartPads(); expect(() => priv(e).uartRouter.replyStats('gps')).not.toThrow();
  }));
  it('C a factory that throws is caught, counted and quarantined', () => {
    const original = uartPartFactory('neo6m-gps')!; unregisterUartPart('neo6m-gps'); let calls = 0;
    registerUartPart('neo6m-gps', () => { calls++; throw new Error('boom in factory'); });
    try {
      const e = mkEngine(both); priv(e).uartPartPowered = () => true; const st = { records: [rec()], cycles: 10 }; const f = fake(st); priv(e).runners.set('b', f.runner);
      expect(() => priv(e).routeUartPads()).not.toThrow(); st.cycles = 20; expect(() => priv(e).routeUartPads()).not.toThrow();
      expect(priv(e).uartRouter.replyStats('gps').faulted).toBe(1); expect(calls).toBe(1);
    } finally { unregisterUartPart('neo6m-gps'); registerUartPart('neo6m-gps', original); }
  });
  it('C the loss a part reported is kept when it faults', () => withSpy((made) => {
    const e = mkEngine(both); priv(e).uartPartPowered = () => true; const st = { records: [rec()], cycles: 10 }; const f = fake(st); priv(e).runners.set('b', f.runner);
    priv(e).routeUartPads(); made[0].lostN = 5; made[0].throwOn = 'take'; st.cycles = 20; priv(e).routeUartPads();
    expect(priv(e).uartRouter.replyStats('gps').lost).toBe(5);
  }));
  it('C SIM800L: replies sent in rounds well past the 8192-byte queue bound are all taken, then new replies are accepted and nothing is lost', async () => {
    const { Sim800lModel } = await import('../simulation/esp32sim/uartParts/sim800l');
    const m = new Sim800lModel({ compId: 'm', boardId: 'b', refHz: HZ, baud: 115200, gpio: 43 }); const b = (x: string) => Uint8Array.from(x, (c) => c.charCodeAt(0));
    m.receive(b('ATE0\r'), 0); m.take(1e9, 4096);
    for (let round = 1; round <= 4; round++) { m.receive(b('AT\r'.repeat(1000)), round * 1e9); const got = m.take(round * 1e9 + 1e8, 65536)!; expect(got.bytes.length).toBe(6000); expect(m.queuedBytes()).toBe(0); }
    m.receive(b('AT\r'), 6e9); expect(new TextDecoder().decode(m.take(6e9 + 1e8, 4096)!.bytes)).toBe('\r\nOK\r\n'); expect(m.lost()).toBe(0);
  });
  it('C DFPlayer: replies sent in rounds past the 8192-byte queue bound are all taken, then new replies are accepted and nothing is lost', async () => {
    const { DfplayerModel, dfFrame } = await import('../simulation/esp32sim/uartParts/dfplayer');
    const m = new DfplayerModel({ compId: 'd', boardId: 'b', refHz: HZ, baud: 115200, gpio: 43 }); const q = dfFrame(0x43, 0, 0);
    for (let round = 1; round <= 4; round++) { for (let i = 0; i < 500; i++) m.receive(q, round * 1e9); const got = m.take(round * 1e9 + 1e8, 65536)!; expect(got.bytes.length).toBe(5000); expect(m.queuedBytes()).toBe(0); }
    m.receive(q, 6e9); expect(m.take(6e9 + 1e8, 4096)!.bytes.length).toBe(10); expect(m.lost()).toBe(0);
  });
});

describe('review 3: an unrelated edit keeps an RX-only part; initRunners resets; in-place wire edits are seen', () => {
  const dfProject = (extraComponents: unknown[] = []) => proj2({ components: [{ id: 'df', kind: 'dfplayer-mp3', x: 300, y: 0, props: {} }, ...extraComponents], wires: [w('1', ['b', 'TX'], ['df', 'RX'])] });
  it('1 an RX-only DFPlayer keeps its state across an unrelated project edit with an idle firmware', () => withSpy((made) => {
    const e = new SimulationEngine(dfProject() as never); priv(e).uartPartPowered = () => true; const st = { records: [rec({ baud: 9600 })], cycles: 10 }; const f = fake(st);
    priv(e).runners.set('b', f.runner); priv(e).routeUartPads(); expect(made.length).toBe(1);
    e.updateProjectTopology(dfProject([{ id: 'led1', kind: 'led', x: 0, y: 300, props: {} }]) as never);
    for (const c of [20, 30]) { st.cycles = c; priv(e).routeUartPads(); }
    expect(made.length).toBe(1); expect(priv(e).uartRouter.replyStats('df').cut).toBe(0); expect(made[0].takes.map((t) => t.now)).toEqual([10, 20, 30]);
  }, 'dfplayer-mp3'));
  it('1b but a part really unwired from the board is released', () => withSpy((made) => {
    const e = new SimulationEngine(dfProject() as never); priv(e).uartPartPowered = () => true; const st = { records: [rec({ baud: 9600 })], cycles: 10 }; const f = fake(st);
    priv(e).runners.set('b', f.runner); priv(e).routeUartPads(); expect(made[0].queued).toBe(1);
    e.updateProjectTopology(proj2({ components: [{ id: 'df', kind: 'dfplayer-mp3', x: 300, y: 0, props: {} }], wires: [] }) as never); st.cycles = 20; priv(e).routeUartPads();
    expect(priv(e).uartRouter.replyStats('df').cut).toBe(1); expect(made[0].takes.length).toBe(1);
  }, 'dfplayer-mp3'));
  it('2 initRunners drops the part models and their ownership: the fresh model sees the cycles of the new runner', () => withSpy((made) => {
    const e = mkEngine(both); priv(e).uartPartPowered = () => true; const st = { records: [rec()], cycles: 100_000 }; priv(e).runners.set('b', fake(st).runner); priv(e).routeUartPads();
    expect(made[0].takes.map((t) => t.now)).toEqual([100_000]);
    priv(e).initRunners(); const st2 = { records: [rec()], cycles: 5 }; priv(e).runners.set('b', fake(st2).runner); priv(e).routeUartPads();
    expect(made.length).toBe(2); expect(made[1].takes.map((t) => t.now)).toEqual([5]); expect(made[0].takes.length).toBe(1);
  }));
  it('3 wires replaced in place on the same project object are seen (the target cache is not keyed by the project alone)', () => withSpy((made) => {
    const e = mkEngine(both); priv(e).uartPartPowered = () => true; const st = { records: [rec()], cycles: 10 }; const f = fake(st); priv(e).runners.set('b', f.runner);
    priv(e).routeUartPads(); made[0].script = { out: [1], baud: 9600 }; st.cycles = 20; priv(e).routeUartPads(); expect(f.pushes.length).toBe(1);
    priv(e).project.wires = priv(e).project.wires.filter((x) => x.id !== '2'); // the part's TX no longer reaches the board
    made[0].script = { out: [2], baud: 9600 }; st.cycles = 30; priv(e).routeUartPads();
    expect(f.pushes.length).toBe(1); expect(logs(e).some((l) => /drives no board pin/.test(l))).toBe(true);
  }));
  it('3b wires replaced in place (same project object) from board b to b2: b2 takes the part over', () => withSpy((made) => {
    const e = mk2({ boards: B2, ...gpsOn('b')! }); priv(e).uartPartPowered = () => true;
    const s1 = { records: [rec()], cycles: 5 }, s2 = { records: [] as UartTxRecord[], cycles: 50 };
    priv(e).runners.set('b', fake(s1).runner); priv(e).runners.set('b2', fake(s2).runner); priv(e).routeUartPads(); expect(made[0].ctxs[0].boardId).toBe('b');
    priv(e).project.wires = [w('1', ['b2', 'TX'], ['gps', 'RX']), w('2', ['gps', 'TX'], ['b2', 'RX'])]; s2.records = [rec()]; s1.cycles = 6; s2.cycles = 51; priv(e).routeUartPads();
    expect(made.length).toBe(2); expect(made[1].ctxs[0].boardId).toBe('b2');
  }));
});

describe('cache-key locks: each line of the ownership caches is pinned by a test that goes red without it', () => {
  const gpsProject = () => proj2({ components: [{ id: 'gps', kind: 'neo6m-gps', x: 0, y: 0, props: {} }], wires: [w('1', ['b', 'TX'], ['gps', 'RX'])] }) as unknown as import('../types/circuit').TcsProject;
  const drive = (router: InstanceType<typeof UartPadRouter>, project: import('../types/circuit').TcsProject, deliveries: unknown[], cycle: number) =>
    router.driveRecordParts(project, 'b', cycle, HZ, [{ compId: 'gps', kind: 'neo6m-gps', gpio: -1, baud: 9600, attached: false, targetBoards: [] }], deliveries as never, () => true);
  const owned = (router: InstanceType<typeof UartPadRouter>, project: import('../types/circuit').TcsProject) => { // a part owned by board b, RX-only (no TX target)
    drive(router, project, routeUartTxRecords(router, project, 'b', [rec()]).deliveries, 10); drive(router, project, [], 20); // the second pass computes and caches "still wired"
  };
  it('reachCache is keyed by the wires array: wires replaced in place on the same project release the part', () => withSpy((made) => {
    const router = new UartPadRouter(); const p = gpsProject(); owned(router, p); expect(made[0].queued).toBe(1);
    (p as unknown as { wires: unknown[] }).wires = []; drive(router, p, [], 30);
    expect(router.replyStats('gps').cut).toBe(1);
  }));
  it('reachCache is keyed by the components array: the part removed in place releases it', () => withSpy((made) => {
    const router = new UartPadRouter(); const p = gpsProject(); owned(router, p);
    (p as unknown as { components: unknown[] }).components = []; drive(router, p, [], 30);
    expect(router.replyStats('gps').cut).toBe(1);
  }));
  it('partTargets is keyed by the components array: a component swapped in place for one without that TX pin releases the part', () => withSpy((made) => {
    const e = mkEngine(both); priv(e).uartPartPowered = () => true; const st = { records: [rec()], cycles: 10 }; const f = fake(st); priv(e).runners.set('b', f.runner);
    priv(e).routeUartPads(); expect(made[0].queued).toBe(1); st.cycles = 20; priv(e).routeUartPads(); // targets cached: the part's TX reaches b
    priv(e).project.components = [{ id: 'gps', kind: 'sim800l-gsm', x: 300, y: 0, props: {} }]; st.records = []; st.cycles = 30; priv(e).routeUartPads(); // pins RX/TX do not exist on it any more
    expect(priv(e).uartRouter.replyStats('gps').cut).toBe(1);
  }));
  it('clear() resets the reach cache: after a clear a stale "still wired" answer is not reused', () => withSpy((made) => {
    const router = new UartPadRouter(); const p = gpsProject(); owned(router, p); // cached: wired
    router.clear();
    const link = { boardId: 'b', boardPin: 'TX', gpio: 43, compId: 'gps', compKind: 'neo6m-gps' };
    drive(router, p, [{ link, bytes: [0x41], bauds: [9600], port: 0, lastCycle: 5 }], 40); // owned again, but no pad has been synced since the clear
    expect(made.length).toBe(2); expect(made[1].queued).toBe(1);
    drive(router, p, [], 50); // nothing wires it to a pad this router knows: released
    expect(router.replyStats('gps').cut).toBe(1);
  }));
});

