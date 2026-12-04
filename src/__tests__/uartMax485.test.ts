// @vitest-environment node
// MAX485 RS-485 transceiver model, its direction-pin contract, and the catalog baud fields (ledger row
// sim-uart-parts-no-catalog-baud-spec). Accuracy label: generic-model. Datasheet: Analog MAX1487-MAX491 (covers the
// MAX485): VIH min 2.0 V and VIL max 0.8 V on DE, DI and RE; DI is the driver input, RO the receiver output; the
// receiver has a fail-safe logic-high on an open input (General Description, a datasheet-family statement); slew rate
// not limited, transmits up to 2.5 Mbps. SIM800 baud: SIM800 Hardware Design V1.09 section 2.1 (autobauding 1200 to
// 115200 bps, factory default). DFPlayer baud: DFR0299 datasheet V1.0 Table 2.1 and section 3.1 (default 9600 bps).
// Windows, macOS and real hardware: UNVERIFIED.
import { describe, expect, it } from 'vitest';
import { Max485Model, MAX485_KIND, MAX485_ACCURACY, MAX485_VIH_V, MAX485_VIL_V } from '../simulation/esp32sim/uartParts/max485';
import { registerUartPart, unregisterUartPart, uartPartFactory, type UartPartContext } from '../simulation/esp32sim/uartPartRegistry';
import '../simulation/esp32sim/uartParts';
import { UartPadRouter, type UartRecordDelivery } from '../simulation/esp32sim/uartRoute';
import type { TcsProject, TcsWire } from '../types/circuit';
import { uartFrameEdges } from '../simulation/esp32sim/uartPad';
import { SimulationEngine } from '../simulation/simulationEngine';
import type { UartTxRecord } from '../simulation/esp32sim/uartRecords';

const HZ = 160_000_000;
const w = (id: string, a: [string, string], b: [string, string]): TcsWire => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: b[0], pinId: b[1] } });
const rec = (over: Partial<UartTxRecord> = {}): UartTxRecord => ({ cycle: 1000, txPinsLo: 0, txPinsHi: 1 << (43 - 32), baud: 9600, rxPin: -1, port: 0, byte: 0x41, ...over });
function project(wires: TcsWire[], kinds: Array<[string, string]>): TcsProject {
  return {
    format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'espidf', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.c', content: '' }] },
    components: kinds.map(([id, kind]) => ({ id, kind, x: 300, y: 0, props: {} })),
    wires,
  } as unknown as TcsProject;
}
const voltsCtx = (v: () => number | undefined): UartPartContext => ({ compId: 'm', boardId: 'b', refHz: HZ, baud: 9600, gpio: 43, pinVolts: () => v() });

describe('Max485Model direction contract', () => {
  it('is registered under the catalog kind, generic-model, with the datasheet input thresholds', () => {
    expect(uartPartFactory(MAX485_KIND)).toBeTypeOf('function');
    expect(MAX485_KIND).toBe('max485-rs485');
    expect(MAX485_ACCURACY).toBe('generic-model');
    expect(MAX485_VIH_V).toBe(2.0); // datasheet: Input High Voltage min on DE, DI, RE
    expect(MAX485_VIL_V).toBe(0.8); // datasheet: Input Low Voltage max on DE, DI, RE
  });
  it('a floating DE/RE (no wire, no reading) is receive mode: DI bytes are ignored, none accepted', () => {
    const m = new Max485Model(voltsCtx(() => undefined));
    m.receive(Uint8Array.from([0x41, 0x42]), 1000);
    expect(m.direction()).toBe('receive');
    expect(m.diIgnored()).toBe(2);
    expect(m.diAccepted()).toBe(0);
  });
  it('DE/RE high is transmit mode: DI bytes are accepted by the driver, and RO stays silent (take gives nothing)', () => {
    const m = new Max485Model(voltsCtx(() => 3.3));
    m.receive(Uint8Array.from([0x41, 0x42]), 1000);
    expect(m.direction()).toBe('transmit');
    expect(m.diAccepted()).toBe(2);
    expect(m.diIgnored()).toBe(0);
    expect(m.take(2000, 4096)).toBeNull(); // RO must stay silent while transmitting
  });
  it('DE/RE low is receive mode: DI bytes are ignored', () => {
    const m = new Max485Model(voltsCtx(() => 0));
    m.receive(Uint8Array.from([0x41]), 1000);
    expect(m.direction()).toBe('receive');
    expect(m.diIgnored()).toBe(1);
    expect(m.diAccepted()).toBe(0);
  });
  it('direction is sampled once per receive() call (one-step lag, counters only): a change applies to the next call, a call is never split', () => {
    let v: number | undefined = 3.3; let reads = 0;
    const m = new Max485Model(voltsCtx(() => { reads++; return v; }));
    m.receive(Uint8Array.from([0x41, 0x42, 0x43]), 1000); // sampled high: all 3 bytes follow transmit
    expect(reads).toBe(1); // one sample for the whole call
    v = 0; // the firmware drops DE/RE after this call
    m.receive(Uint8Array.from([0x44]), 1001); // the next call samples low
    expect(m.diAccepted()).toBe(3);
    expect(m.diIgnored()).toBe(1);
  });
  it('thresholds, behavior: exactly VIH (2.0 V) is transmit, exactly VIL (0.8 V) is receive, just inside the band holds', () => {
    const at = (v: number, first: number | undefined) => { let x = first; const m = new Max485Model(voltsCtx(() => x)); m.receive(Uint8Array.from([1]), 1); x = v; m.receive(Uint8Array.from([1]), 2); return m.direction(); };
    expect(at(2.0, 0)).toBe('transmit'); // >= VIH from receive
    expect(at(0.8, 3.3)).toBe('receive'); // <= VIL from transmit
    expect(at(1.99, 0)).toBe('receive'); // below VIH from receive: holds
    expect(at(0.81, 3.3)).toBe('transmit'); // above VIL from transmit: holds
  });
  it('floating sets the held direction to receive: high, then floating, then 1.4 V stays receive', () => {
    let v: number | undefined = 3.3;
    const m = new Max485Model(voltsCtx(() => v));
    expect(m.direction()).toBe('transmit');
    v = undefined; expect(m.direction()).toBe('receive');
    v = 1.4; expect(m.direction()).toBe('receive');
  });
  it('receiver fail-safe (open receiver input only): receive mode never emits phantom bytes', () => {
    const m = new Max485Model(voltsCtx(() => 0)); // receive mode, nothing on the bus
    expect(m.take(100000, 4096)).toBeNull();
    expect(m.take(0, 4096)).toBeNull();
  });
  it('holds nothing and loses nothing: the bus side has no peers in the catalog, so take is always null and loss is 0', () => {
    const m = new Max485Model(voltsCtx(() => 3.3));
    m.receive(Uint8Array.from([0x41, 0x42, 0x43]), 1000);
    expect(m.take(2000, 4096)).toBeNull();
    expect(m.lost()).toBe(0);
    expect(m.queued()).toBe(0);
  });
});

describe('records path feeds the direction pin (ctx.pinVolts)', () => {
  function drive(volts: number | undefined): Max485Model[] {
    const made: Max485Model[] = [];
    const original = uartPartFactory(MAX485_KIND)!;
    unregisterUartPart(MAX485_KIND);
    registerUartPart(MAX485_KIND, (ctx) => { const m = new Max485Model(ctx); made.push(m); return m; });
    try {
      const p = project([w('1', ['b', 'TX'], ['m', 'DI']), w('2', ['m', 'RO'], ['b', 'RX'])], [['m', MAX485_KIND]]);
      const router = new UartPadRouter({ powered: () => true, pinVolts: () => volts });
      const delivery: UartRecordDelivery = { link: { boardId: 'b', boardPin: 'TX', gpio: 43, compId: 'm', compKind: MAX485_KIND, rxPin: 'DI' }, bytes: [0x41], bauds: [9600], port: 0, lastCycle: 1000 };
      router.driveRecordParts(p, 'b', 2000, HZ, [{ compId: 'm', kind: MAX485_KIND, gpio: 43, baud: 9600, attached: true, targetBoards: ['b'] }], [delivery], () => true);
    } finally {
      unregisterUartPart(MAX485_KIND);
      registerUartPart(MAX485_KIND, original);
    }
    return made;
  }
  it('DE/RE driven high by the solver net: the driver accepts the firmware byte', () => {
    const made = drive(3.3);
    expect(made).toHaveLength(1);
    expect(made[0].diAccepted()).toBe(1);
    expect(made[0].diIgnored()).toBe(0);
  });
  it('DE/RE unwired (no net voltage): the byte is ignored (receive mode)', () => {
    const made = drive(undefined);
    expect(made).toHaveLength(1);
    expect(made[0].diIgnored()).toBe(1);
    expect(made[0].diAccepted()).toBe(0);
  });
});

describe('engine key: the real SimulationEngine feeds DE/RE from nodeVoltages[`${id}:DE`], and an unwired pin is floating', () => {
  type Priv = { project: TcsProject; latestTelemetry: { nodeVoltages: Record<string, number> }; uartRouter: { pinVolts?: unknown }; wiredPinVolts(id: string, pin: string): number | undefined };
  const mk = (wires: TcsWire[]) => new SimulationEngine(project(wires, [['m', MAX485_KIND]]) as never);
  const pv = (e: SimulationEngine) => e as unknown as Priv;
  it('DE/RE wired: the part sees the solver voltage on key m:DE', () => {
    const e = mk([w('1', ['b', 'TX'], ['m', 'DI']), w('2', ['b', 'GPIO17'], ['m', 'DE'])]);
    pv(e).latestTelemetry.nodeVoltages['m:DE'] = 3.3;
    expect(pv(e).wiredPinVolts('m', 'DE')).toBe(3.3);
    pv(e).latestTelemetry.nodeVoltages['m:DE'] = 0.2;
    expect(pv(e).wiredPinVolts('m', 'DE')).toBe(0.2);
  });
  it('DE/RE unwired: the solver key exists as 0 V but the part gets undefined (floating)', () => {
    const e = mk([w('1', ['b', 'TX'], ['m', 'DI'])]);
    pv(e).latestTelemetry.nodeVoltages['m:DE'] = 0;
    expect(pv(e).wiredPinVolts('m', 'DE')).toBeUndefined();
    pv(e).latestTelemetry.nodeVoltages['m:DE'] = 3.3; // stale reading of a wire removed since
    expect(pv(e).wiredPinVolts('m', 'DE')).toBeUndefined();
  });
  it('the router the engine builds hands pinVolts to the part on the records path: wired high -> accepted, unwired -> ignored', () => {
    for (const [wired, volts, want] of [[true, 3.3, 'accepted'], [false, 3.3, 'ignored']] as const) {
      const e = mk([w('1', ['b', 'TX'], ['m', 'DI']), ...(wired ? [w('2', ['b', 'GPIO17'], ['m', 'DE'])] : [])]);
      pv(e).latestTelemetry.nodeVoltages['m:DE'] = volts; pv(e).latestTelemetry.nodeVoltages['m:VCC'] = 5;
      const router = (e as unknown as { uartRouter: UartPadRouter }).uartRouter;
      const made: Max485Model[] = []; const original = uartPartFactory(MAX485_KIND)!;
      unregisterUartPart(MAX485_KIND); registerUartPart(MAX485_KIND, (c) => { const m = new Max485Model(c); made.push(m); return m; });
      try {
        const delivery: UartRecordDelivery = { link: { boardId: 'b', boardPin: 'TX', gpio: 43, compId: 'm', compKind: MAX485_KIND, rxPin: 'DI' }, bytes: [0x41], bauds: [9600], port: 0, lastCycle: 1000 };
        router.driveRecordParts(pv(e).project, 'b', 2000, HZ, [{ compId: 'm', kind: MAX485_KIND, gpio: 43, baud: 9600, attached: true, targetBoards: ['b'] }], [delivery], () => true);
      } finally { unregisterUartPart(MAX485_KIND); registerUartPart(MAX485_KIND, original); }
      expect(made).toHaveLength(1);
      expect(want === 'accepted' ? made[0].diAccepted() : made[0].diIgnored()).toBe(1);
    }
  });
  it('console path: a part made by drain() also gets pinVolts', () => {
    const e = mk([w('1', ['b', 'TX'], ['m', 'DI']), w('2', ['b', 'GPIO17'], ['m', 'DE'])]);
    pv(e).latestTelemetry.nodeVoltages['m:DE'] = 3.3; pv(e).latestTelemetry.nodeVoltages['m:VCC'] = 5;
    const router = (e as unknown as { uartRouter: UartPadRouter }).uartRouter;
    const made: Max485Model[] = []; const original = uartPartFactory(MAX485_KIND)!;
    unregisterUartPart(MAX485_KIND); registerUartPart(MAX485_KIND, (c) => { const m = new Max485Model(c); made.push(m); return m; });
    try {
      router.sync(pv(e).project, 'b', 43);
      const edges = uartFrameEdges([0x41], 9600, { hz: HZ });
      router.drain('b', edges, HZ, 9600, 40 * Math.round(HZ / 9600));
    } finally { unregisterUartPart(MAX485_KIND); registerUartPart(MAX485_KIND, original); }
    expect(made.length).toBeGreaterThan(0);
    expect(made[0].diAccepted() + made[0].diIgnored()).toBeGreaterThan(0);
    expect(made[0].diAccepted()).toBeGreaterThan(0); // pinVolts reached the console-path part: high = transmit
  });
});
