// @vitest-environment node
// App-side slice 1 of the bus hook contract (docs/notes/esp32sim-bus-hook-abi.md): UART TX records from the engine
// routed to wired parts, and a wired part's TX bytes pushed back toward the engine's RX FIFO. All sources here are
// fakes: the real-engine evidence waits for engine patch 0007. The console-edge path (uartPad/uartRoute) stays the
// fallback for an engine without the hook and is covered by esp32simUartRoute.test.ts and esp32simAsync.test.ts.
import { describe, expect, it } from 'vitest';
import type { TcsProject, TcsWire } from '../types/circuit';
import {
  UART_TX_RECORD_BYTES,
  UART_TX_RECORDS_QUEUED_MAX,
  UART_TX_RECORDS_TAKE_MAX,
  UART_TX_RECORDS_PER_FRAME_MAX,
  parseUartTxRecords,
  recordTxGpios,
  type UartTxRecord,
} from '../simulation/esp32sim/uartRecords';
import { buildWasmEmulator, type Exports } from '../simulation/esp32sim/wasmEmu';
import { UartPadRouter, partUartTxTargets, routeUartTxRecords } from '../simulation/esp32sim/uartRoute';
import { AsyncEsp32Runner, type WorkerPort } from '../simulation/esp32sim/asyncRunner';
import { createPinWorkerHandler, type WorkerMsgOut } from '../simulation/esp32sim/workerCore';
import type { PadState, PinEdge, PinEmulator } from '../simulation/esp32sim/pinBridge';

const rec = (over: Partial<UartTxRecord> = {}): UartTxRecord => ({
  cycle: 1000, txPinsLo: 0, txPinsHi: 0, baud: 9600, rxPin: -1, port: 0, byte: 0x41, ...over,
});

/** Serialize records exactly as the engine's 32-byte LE layout (contract section UART). */
const pack = (rs: UartTxRecord[]): Uint8Array => {
  const b = new Uint8Array(rs.length * UART_TX_RECORD_BYTES);
  const dv = new DataView(b.buffer);
  rs.forEach((r, i) => {
    const o = i * UART_TX_RECORD_BYTES;
    dv.setUint32(o, r.cycle >>> 0, true);
    dv.setUint32(o + 4, Math.floor(r.cycle / 2 ** 32), true);
    dv.setUint32(o + 8, r.txPinsLo >>> 0, true);
    dv.setUint32(o + 12, r.txPinsHi >>> 0, true);
    dv.setUint32(o + 16, r.baud >>> 0, true);
    dv.setInt32(o + 20, r.rxPin, true);
    dv.setUint32(o + 24, r.port, true);
    dv.setUint32(o + 28, r.byte, true);
  });
  return b;
};

describe('parseUartTxRecords', () => {
  it('decodes the 32-byte LE layout field for field, including a cycle above 2^32 and an unrouted rx pin', () => {
    const r = rec({ cycle: 2 ** 40 + 7, txPinsLo: (1 << 17) >>> 0, baud: 115200, rxPin: 44, port: 1, byte: 0xff });
    expect(parseUartTxRecords(pack([r]), 1)).toEqual([r]);
  });
  it('decodes several records in order', () => {
    const rs = [rec({ byte: 1 }), rec({ byte: 2, cycle: 1001 }), rec({ byte: 3, cycle: 1002 })];
    expect(parseUartTxRecords(pack(rs), 3).map((r) => r.byte)).toEqual([1, 2, 3]);
  });
  it('refuses a count over the contract bound, a negative count, and a short buffer', () => {
    expect(() => parseUartTxRecords(pack([]), UART_TX_RECORDS_TAKE_MAX + 1)).toThrow(/count/);
    expect(() => parseUartTxRecords(pack([]), -1)).toThrow(/count/);
    expect(() => parseUartTxRecords(pack([rec()]).subarray(0, 31), 1)).toThrow(/buffer/);
    expect(() => parseUartTxRecords(pack([rec()]), 2)).toThrow(/buffer/);
  });
  it('recordTxGpios lists the set pins across both mask words, low GPIO first', () => {
    expect(recordTxGpios(rec())).toEqual([]);
    expect(recordTxGpios(rec({ txPinsLo: (1 << 1) | (1 << 17) }))).toEqual([1, 17]);
    expect(recordTxGpios(rec({ txPinsHi: (1 << (43 - 32)) | (1 << (44 - 32)) }))).toEqual([43, 44]);
  });
});

// ---- wasmEmu: hook detection and the record/drops/push wrappers over fake exports ----
function fakeHookExports(o: { omit?: string[]; records?: UartTxRecord[]; badCount?: number; badPtr?: boolean; pushResult?: number; drops?: [number, number] } = {}) {
  const calls: Array<[string, number[]]> = [];
  let bump = 4096;
  const memory = new WebAssembly.Memory({ initial: 2 });
  const bytes = new Uint8Array(memory.buffer);
  const recPtr = 1024;
  bytes.set(pack(o.records ?? []), recPtr);
  const wrap = (name: string, f: (...a: number[]) => number) => (...a: number[]) => { calls.push([name, a]); return f(...a); };
  const x: Record<string, unknown> = {
    memory,
    esp32sim_alloc: wrap('esp32sim_alloc', (n) => { const p = bump; bump += n + 8; return p; }),
    esp32sim_free: wrap('esp32sim_free', () => 0),
    esp32sim_new: wrap('esp32sim_new', () => 7), esp32sim_delete: wrap('esp32sim_delete', () => 0),
    esp32sim_set_jit: wrap('esp32sim_set_jit', () => 0), esp32sim_cpu_hz: wrap('esp32sim_cpu_hz', () => 1000),
    esp32sim_uart_tx_take: wrap('esp32sim_uart_tx_take', () => o.badCount ?? (o.records ?? []).length),
    esp32sim_uart_tx_ptr: wrap('esp32sim_uart_tx_ptr', () => (o.badPtr ? memory.buffer.byteLength + 1 : recPtr)),
    esp32sim_uart_rx_push: wrap('esp32sim_uart_rx_push', (_e, _pin, _baud, _p, n) => o.pushResult ?? n),
    esp32sim_uart_drops: wrap('esp32sim_uart_drops', (_e, which) => (o.drops ?? [0, 0])[which] ?? 0),
  };
  for (const n of o.omit ?? []) delete x[n];
  return { x: x as unknown as Exports, calls, memory };
}

describe('wasmEmu UART hook', () => {
  const HOOK_EXPORTS = ['esp32sim_uart_tx_take', 'esp32sim_uart_tx_ptr', 'esp32sim_uart_rx_push', 'esp32sim_uart_drops'];
  it('is present only with all four exports; a partial module is no hook and nothing is called', () => {
    expect(buildWasmEmulator(fakeHookExports().x, { board: 'none' }).uartHook()).toBe(true);
    for (const missing of HOOK_EXPORTS) {
      const f = fakeHookExports({ omit: [missing] });
      const emu = buildWasmEmulator(f.x, { board: 'none' });
      expect(emu.uartHook()).toBe(false);
      expect(emu.uartTxRecords()).toBeNull();
      expect(emu.uartRxPush(17, 9600, new Uint8Array([1]))).toBeNull();
      expect(emu.uartHookDrops()).toBeNull();
      expect(f.calls.map(([n]) => n).filter((n) => n.startsWith('esp32sim_uart'))).toEqual([]);
    }
  });
  it('decodes the records the engine took, and an empty take is an empty list', () => {
    const rs = [rec({ byte: 0x41 }), rec({ byte: 0x42, txPinsLo: 1 << 17, port: 1 })];
    const emu = buildWasmEmulator(fakeHookExports({ records: rs }).x, { board: 'none' });
    expect(emu.uartTxRecords()).toEqual(rs);
    expect(buildWasmEmulator(fakeHookExports({ records: [] }).x, { board: 'none' }).uartTxRecords()).toEqual([]);
  });
  it('refuses a misbehaving engine: a count over the bound or a pointer outside memory throws', () => {
    expect(() => buildWasmEmulator(fakeHookExports({ badCount: UART_TX_RECORDS_TAKE_MAX + 1 }).x, { board: 'none' }).uartTxRecords()).toThrow(/count/);
    expect(() => buildWasmEmulator(fakeHookExports({ records: [rec()], badPtr: true }).x, { board: 'none' }).uartTxRecords()).toThrow(/pointer/);
  });
  it('pushes part RX bytes with pin and baud and reports the accepted count; bad arguments are refused', () => {
    const f = fakeHookExports({ pushResult: 2 });
    const emu = buildWasmEmulator(f.x, { board: 'none' });
    expect(emu.uartRxPush(17, 9600, new Uint8Array([1, 2, 3]))).toBe(2);
    const push = f.calls.find(([n]) => n === 'esp32sim_uart_rx_push');
    expect(push?.[1][1]).toBe(17);
    expect(push?.[1][2]).toBe(9600);
    expect(push?.[1][4]).toBe(3);
    expect(() => emu.uartRxPush(64, 9600, new Uint8Array([1]))).toThrow(/pin/);
    expect(() => emu.uartRxPush(17, 0, new Uint8Array([1]))).toThrow(/baud/);
    expect(() => emu.uartRxPush(17, 9600, new Uint8Array(0))).toThrow(/byte/);
  });
  it('reads the two drop counters', () => {
    const emu = buildWasmEmulator(fakeHookExports({ drops: [5, 7] }).x, { board: 'none' });
    expect(emu.uartHookDrops()).toEqual({ txOverflow: 5, rxDropped: 7 });
  });
});

// ---- record routing into the part inboxes (uartRoute.ts) ----
const w = (id: string, a: [string, string], b: [string, string]): TcsWire => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: b[0], pinId: b[1] } });
function project(wires: TcsWire[], kinds: Array<[string, string]> = [['gps', 'neo6m-gps']], boardKind = 'esp32-s3'): TcsProject {
  return {
    format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'espidf', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.c', content: '' }] },
    components: kinds.map(([id, kind]) => ({ id, kind, x: 300, y: 0, props: {} })),
    wires,
  } as unknown as TcsProject;
}
// The S3 header: TX = GPIO43, RX = GPIO44, D7 = GPIO17 (checked against the pin table in one test below).
const S3_GPIO17_PIN = 'GPIO17';

describe('routeUartTxRecords: engine bytes -> wired parts', () => {
  it('the S3 pin table maps the pins this test relies on', () => {
    // Guard the fixture: if the table changes, the routing tests below change meaning.
    const p = project([w('1', ['b', 'RX'], ['gps', 'TX'])]);
    expect(partUartTxTargets(p, 'gps')).toEqual([{ boardId: 'b', boardPin: 'RX', gpio: 44 }]);
  });
  it('a record whose tx_pins hold the wired pad reaches the part, with its real baud', () => {
    const p = project([w('1', ['b', 'TX'], ['gps', 'RX'])]);
    const router = new UartPadRouter({ powered: () => true });
    const r = routeUartTxRecords(router, p, 'b', [rec({ txPinsHi: 1 << (43 - 32), baud: 9600, byte: 0x41 }), rec({ txPinsHi: 1 << (43 - 32), baud: 9600, byte: 0x42 })]);
    expect(r.noPad).toBe(0);
    expect(r.deliveries).toHaveLength(1);
    expect(r.deliveries[0].link.compId).toBe('gps');
    expect(r.deliveries[0].bytes).toEqual([0x41, 0x42]);
    expect(r.deliveries[0].bauds).toEqual([9600]);
    expect(router.inbox('gps')?.text).toBe('AB');
  });
  it('matrix fan-out: a record transmitting on two pads reaches parts on both nets', () => {
    const p = project(
      [w('1', ['b', 'TX'], ['gps', 'RX']), w('2', ['b', S3_GPIO17_PIN], ['mod', 'RXD'])],
      [['gps', 'neo6m-gps'], ['mod', 'sim800l-gsm']],
    );
    const router = new UartPadRouter({ powered: () => true });
    const r = routeUartTxRecords(router, p, 'b', [rec({ txPinsLo: 1 << 17, txPinsHi: 1 << (43 - 32), byte: 0x5a })]);
    expect(r.deliveries.map((d) => d.link.compId).sort()).toEqual(['gps', 'mod']);
    expect(router.inbox('gps')?.text).toBe('Z');
    expect(router.inbox('mod')?.text).toBe('Z');
  });
  it('a record with no routed TX pad is counted noPad and delivered nowhere', () => {
    const p = project([w('1', ['b', 'TX'], ['gps', 'RX'])]);
    const router = new UartPadRouter({ powered: () => true });
    const r = routeUartTxRecords(router, p, 'b', [rec({ txPinsLo: 0, txPinsHi: 0 })]);
    expect(r).toMatchObject({ records: 1, noPad: 1 });
    expect(r.deliveries).toEqual([]);
    expect(router.inbox('gps')).toBeUndefined();
  });
  it('a pad with no wired part is not an error and not a delivery', () => {
    const p = project([]); // nothing wired
    const router = new UartPadRouter({ powered: () => true });
    const r = routeUartTxRecords(router, p, 'b', [rec({ txPinsHi: 1 << (43 - 32) })]);
    expect(r).toMatchObject({ records: 1, noPad: 0 });
    expect(r.deliveries).toEqual([]);
  });
  it('an unpowered part receives nothing', () => {
    const p = project([w('1', ['b', 'TX'], ['gps', 'RX'])]);
    const router = new UartPadRouter({ powered: (id) => id !== 'gps' });
    const r = routeUartTxRecords(router, p, 'b', [rec({ txPinsHi: 1 << (43 - 32) })]);
    expect(r.deliveries).toEqual([]);
    expect(router.inbox('gps')).toBeUndefined();
  });
});

describe('partUartTxTargets: which board pads a part TX pin drives', () => {
  it('finds the board pin on the part TX net', () => {
    const p = project([w('1', ['b', 'RX'], ['gps', 'TX'])]);
    expect(partUartTxTargets(p, 'gps')).toEqual([{ boardId: 'b', boardPin: 'RX', gpio: 44 }]);
  });
  it('an unwired part, an unknown component, and a part without a TX pin have no targets', () => {
    expect(partUartTxTargets(project([]), 'gps')).toEqual([]);
    expect(partUartTxTargets(project([]), 'nope')).toEqual([]);
    expect(partUartTxTargets(project([w('1', ['b', 'RX'], ['led', 'A'])], [['led', 'led-red']]), 'led')).toEqual([]);
  });
});

// ---- worker: hook records on the wire, console framing off, uart-rx in ----
class WEmu implements PinEmulator {
  hz = 1000; now = 0; app: Uint8Array | null = null;
  cycles() { return this.now; }
  run(n: number) { this.now += n; }
  observe() {}
  takeEvents(): PinEdge[] { return []; }
  setInput() {}
  gpioState(): PadState { return { valid: true, out: true, oe: true, pu: false, pd: false }; }
  pwm() { return null; }
  loadApp(a: Uint8Array) { this.app = a; }
  boot() {}
}
class WEmuHook extends WEmu {
  records: UartTxRecord[] = [];
  pushed: Array<{ pin: number; baud: number; bytes: number[] }> = [];
  drops = { txOverflow: 0, rxDropped: 0 };
  outbox = { chunks: [] as Array<{ src: 'usb' | 'uart0' | 'uart1'; data: string }>, dropped: 0 };
  uartHook() { return true; }
  takeUartTxRecords(): UartTxRecord[] { const r = this.records; this.records = []; return r; }
  uartHookDrops() { return this.drops; }
  uartRxPush(pin: number, baud: number, bytes: Uint8Array): number { this.pushed.push({ pin, baud, bytes: Array.from(bytes) }); return bytes.length; }
  takeSerial() { const b = this.outbox; this.outbox = { chunks: [], dropped: 0 }; return b; }
}

describe('worker with the UART hook', () => {
  const init = { cmd: 'init', board: 'esp32s3', boardId: 's3', app: new Uint8Array([9]), outputPins: [2, 43], inputPins: [], vdd: 3.3, uartTxPin: 43, uartBaud: 115200 };
  const adv = (seq: number) => ({ cmd: 'advance', seq, dtMs: 1, volts: {} });
  const setup = async (emu: WEmu) => {
    const out: WorkerMsgOut[] = [];
    const h = createPinWorkerHandler({ createEmu: async () => emu });
    const post = (o: WorkerMsgOut) => out.push(o);
    await h(init as never, post);
    return { out, h, post };
  };
  it('records ride every drives frame (empty when none), so the main thread learns the hook is live', async () => {
    const emu = new WEmuHook();
    const { out, h, post } = await setup(emu);
    await h(adv(1) as never, post);
    const d1 = out.find((m) => m.t === 'drives') as { uartRecords?: unknown[] };
    expect(d1.uartRecords).toEqual([]);
    emu.records = [rec({ txPinsHi: 1 << (43 - 32), byte: 0x41 })];
    await h(adv(2) as never, post);
    const d2 = out.filter((m) => m.t === 'drives')[1] as { uartRecords?: unknown[] };
    expect(d2.uartRecords).toHaveLength(1);
  });
  it('console text is NOT framed onto the TX pad when the hook owns pad routing (no double delivery)', async () => {
    const emu = new WEmuHook();
    const { out, h, post } = await setup(emu);
    emu.outbox = { chunks: [{ src: 'uart0', data: 'A' }], dropped: 0 };
    await h(adv(1) as never, post);
    await h(adv(2) as never, post);
    await h(adv(3) as never, post);
    for (const d of out.filter((m) => m.t === 'drives') as Array<{ uartEdges?: unknown }>) expect(d.uartEdges).toBeUndefined(); // the monitor still got the text (serial message), the pad got no synthesized edges
    expect(out.some((m) => m.t === 'serial')).toBe(true);
  });
  it('engine drop counters ride the frame once nonzero', async () => {
    const emu = new WEmuHook();
    const { out, h, post } = await setup(emu);
    emu.drops = { txOverflow: 3, rxDropped: 2 };
    await h(adv(1) as never, post);
    const d = out.find((m) => m.t === 'drives') as { uartHookDrops?: { txOverflow: number; rxDropped: number; workerDropped: number } };
    expect(d.uartHookDrops).toEqual({ txOverflow: 3, rxDropped: 2, workerDropped: 0 });
  });
  it('uart-rx pushes the part bytes to the engine with pin and baud', async () => {
    const emu = new WEmuHook();
    const { h, post } = await setup(emu);
    await h({ cmd: 'uart-rx', pin: 44, baud: 9600, bytes: [0x24, 0x47] } as never, post);
    expect(emu.pushed).toEqual([{ pin: 44, baud: 9600, bytes: [0x24, 0x47] }]);
  });
  it('uart-rx refuses a bad pin, baud or byte list', async () => {
    const emu = new WEmuHook();
    const { out, h, post } = await setup(emu);
    await h({ cmd: 'uart-rx', pin: 64, baud: 9600, bytes: [1] } as never, post);
    await h({ cmd: 'uart-rx', pin: 44, baud: 0, bytes: [1] } as never, post);
    await h({ cmd: 'uart-rx', pin: 44, baud: 9600, bytes: [256] } as never, post);
    expect(emu.pushed).toEqual([]);
    expect(out.filter((m) => m.t === 'error')).toHaveLength(3);
  });
});

describe('worker without the UART hook (old engine)', () => {
  it('uart-rx is answered not-delivered (accepted null), no invented serial line, and the board keeps running', async () => {
    const emu = new WEmu();
    const out: WorkerMsgOut[] = [];
    const h = createPinWorkerHandler({ createEmu: async () => emu });
    const post = (o: WorkerMsgOut) => out.push(o);
    await h({ cmd: 'init', board: 'esp32s3', boardId: 's3', app: new Uint8Array([9]), outputPins: [2], inputPins: [], vdd: 3.3 } as never, post);
    await h({ cmd: 'uart-rx', id: 1, pin: 44, baud: 9600, bytes: [1] } as never, post);
    await h({ cmd: 'uart-rx', id: 2, pin: 44, baud: 9600, bytes: [2] } as never, post);
    // not delivered is answered per command (accepted null); the one notice is the engine's protocol log, not a serial line
    expect(out.filter((m) => m.t === ('uart-rx-result' as never))).toEqual([{ t: 'uart-rx-result', id: 1, accepted: null }, { t: 'uart-rx-result', id: 2, accepted: null }]);
    expect(out.some((m) => m.t === 'serial')).toBe(false);
    await h({ cmd: 'advance', seq: 1, dtMs: 1, volts: {} } as never, post);
    expect(out.some((m) => m.t === 'drives')).toBe(true); // the board kept running
    const d = out.find((m) => m.t === 'drives') as { uartRecords?: unknown };
    expect(d.uartRecords).toBeUndefined(); // no hook: the field is absent, the fallback path applies
  });
});

// ---- main-thread proxy ----
class FakePort implements WorkerPort {
  sent: Record<string, unknown>[] = [];
  onmessage: ((m: { data: WorkerMsgOut } | WorkerMsgOut) => void) | null = null;
  onerror: ((e: unknown) => void) | null = null;
  terminated = false;
  postMessage(m: Record<string, unknown>) { this.sent.push(m); }
  terminate() { this.terminated = true; }
  reply(m: WorkerMsgOut) { this.onmessage?.({ data: m }); }
}
const READY: WorkerMsgOut = { t: 'ready', hz: 160_000_000, engineHz: 160_000_000 };
const mk = () => {
  const port = new FakePort();
  const runner = new AsyncEsp32Runner({ port, boardId: 's3', board: 'esp32s3', app: new Uint8Array([1]), outputPins: [2], inputPins: [], readPinVoltage: () => 3.3 });
  return { port, runner };
};

describe('AsyncEsp32Runner UART hook', () => {
  it('takeUartTxRecords is null until a frame carries records, then drains them', () => {
    const { port, runner } = mk();
    expect(runner.takeUartTxRecords()).toBeNull();
    port.reply(READY);
    runner.step(5);
    port.reply({ t: 'drives', seq: 1, drives: {}, cycles: 1, emuMs: 5, wallMs: 1 }); // no field: no hook
    expect(runner.takeUartTxRecords()).toBeNull();
    runner.step(5);
    port.reply({ t: 'drives', seq: 2, drives: {}, cycles: 2, emuMs: 5, wallMs: 1, uartRecords: [] });
    expect(runner.takeUartTxRecords()).toEqual([]); // hook live, nothing this frame
    runner.step(5);
    port.reply({ t: 'drives', seq: 3, drives: {}, cycles: 3, emuMs: 5, wallMs: 1, uartRecords: [rec({ byte: 0x41 })] });
    expect(runner.takeUartTxRecords()).toEqual([rec({ byte: 0x41 })]);
    expect(runner.takeUartTxRecords()).toEqual([]); // drained
  });
  it('fails on a malformed record frame: bad field, or over the per-frame bound', () => {
    const { port, runner } = mk();
    port.reply(READY);
    runner.step(5);
    port.reply({ t: 'drives', seq: 1, drives: {}, cycles: 1, emuMs: 5, wallMs: 1, uartRecords: [{ ...rec(), byte: 'x' as unknown as number }] });
    expect(runner.error()?.message).toMatch(/invalid content/);
    const { port: port2, runner: runner2 } = mk();
    port2.reply(READY);
    runner2.step(5);
    port2.reply({ t: 'drives', seq: 1, drives: {}, cycles: 1, emuMs: 5, wallMs: 1, uartRecords: Array.from({ length: UART_TX_RECORDS_PER_FRAME_MAX + 1 }, () => rec()) });
    expect(runner2.error()?.message).toMatch(/invalid content/);
  });
  it('bounds accumulated records and counts the loss', () => {
    const { port, runner } = mk();
    port.reply(READY);
    const frames = Math.ceil(UART_TX_RECORDS_QUEUED_MAX / UART_TX_RECORDS_PER_FRAME_MAX) + 1;
    for (let i = 1; i <= frames; i++) {
      runner.step(5);
      port.reply({ t: 'drives', seq: i, drives: {}, cycles: i, emuMs: 5, wallMs: 1, uartRecords: Array.from({ length: UART_TX_RECORDS_PER_FRAME_MAX }, (_, k) => rec({ byte: k & 0xff })) });
    }
    expect(runner.stats().uartRecordsDropped).toBeGreaterThan(0);
    expect(runner.takeUartTxRecords()?.length).toBe(UART_TX_RECORDS_QUEUED_MAX);
  });
  it('pushUartRx posts uart-rx only once the hook is live, and not-delivered is a false, never a silent ok', () => {
    const { port, runner } = mk();
    expect(runner.pushUartRx(44, 9600, [1])).toBe(false); // hook state unknown: no frame yet
    port.reply(READY);
    runner.step(5);
    port.reply({ t: 'drives', seq: 1, drives: {}, cycles: 1, emuMs: 5, wallMs: 1 }); // no hook
    expect(runner.pushUartRx(44, 9600, [1])).toBe(false);
    expect(port.sent.filter((m) => m.cmd === 'uart-rx')).toHaveLength(0);
    runner.step(5);
    port.reply({ t: 'drives', seq: 2, drives: {}, cycles: 2, emuMs: 5, wallMs: 1, uartRecords: [] }); // hook live
    expect(runner.pushUartRx(44, 9600, [0x24, 0x47])).toBe(true);
    const sent = port.sent.filter((m) => m.cmd === 'uart-rx');
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ pin: 44, baud: 9600, bytes: [0x24, 0x47] });
    expect(runner.stats().uartRxPushed).toBe(2);
  });
  it('pushUartRx refuses bad arguments', () => {
    const { port, runner } = mk();
    port.reply(READY);
    runner.step(5);
    port.reply({ t: 'drives', seq: 1, drives: {}, cycles: 1, emuMs: 5, wallMs: 1, uartRecords: [] });
    expect(() => runner.pushUartRx(64, 9600, [1])).toThrow(/pin/);
    expect(() => runner.pushUartRx(44, 0, [1])).toThrow(/baud/);
    expect(() => runner.pushUartRx(44, 9600, [])).toThrow(/byte/);
    expect(() => runner.pushUartRx(44, 9600, [256])).toThrow(/byte/);
  });
  it('engine drop counters from the worker land in stats (the unrouted-pin loss is visible)', () => {
    const { port, runner } = mk();
    port.reply(READY);
    runner.step(5);
    port.reply({ t: 'drives', seq: 1, drives: {}, cycles: 1, emuMs: 5, wallMs: 1, uartRecords: [], uartHookDrops: { txOverflow: 4, rxDropped: 9, workerDropped: 1 } });
    expect(runner.stats().workerUartTxOverflow).toBe(4);
    expect(runner.stats().workerUartRxDropped).toBe(9);
    expect(runner.stats().workerUartRecordsDropped).toBe(1);
  });
});

// ---- develop's part-model reply path (collectReplies) must not call this runner's own pushUartRx with its other signature ----
import { SimulationEngine } from '../simulation/simulationEngine';
import { registerUartPart, unregisterUartPart } from '../simulation/esp32sim/uartPartRegistry';

describe('console-edge fallback with a registered part model and a runner that has the hook', () => {
  it('does not hand the runner a Uint8Array for its number[] pushUartRx, and does not claim a reply path', () => {
    registerUartPart('neo6m-gps', () => ({ receive() { /* none */ }, take: () => ({ bytes: Uint8Array.from([0x24]), baud: 9600 }), lost: () => 0 }));
    try {
      const e = new SimulationEngine({
        format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
        boards: [{ id: 'b', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
        fileGroups: { g: [{ name: 'main.ino', content: '' }] },
        components: [{ id: 'gps', kind: 'neo6m-gps', x: 300, y: 0, props: {} }],
        wires: [w('1', ['b', 'TX'], ['gps', 'RX'])],
      } as never);
      const calls: unknown[] = [];
      const priv = e as unknown as { runners: Map<string, unknown>; routeUartPads(): void; uartPartPowered: (id: string) => boolean };
      priv.uartPartPowered = () => true;
      priv.runners.set('b', {
        family: 'esp32', takeUartTxRecords: () => null, uartPad: () => ({ gpio: 43, baud: 115200, hz: 160_000_000 }), takeUartPadEdges: () => [], getDebugSnapshot: () => ({ cycles: 1 }),
        pushUartRx(_g: number, _b: number, bytes: number[]) { calls.push(bytes); if (!Array.isArray(bytes)) throw new Error('pushUartRx: bad bytes'); return true; },
      });
      expect(() => priv.routeUartPads()).not.toThrow();
      expect(calls.filter((b) => !Array.isArray(b))).toEqual([]);
    } finally { unregisterUartPart('neo6m-gps'); }
  });
});

// ---- engine level: partUartTx visibility and the record noPad event (simulationEngine.ts) ----
describe('SimulationEngine partUartTx and record events', () => {
  const mk = (wires: TcsWire[]) => new SimulationEngine({
    format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: '' }] },
    components: [{ id: 'gps', kind: 'neo6m-gps', x: 300, y: 0, props: {} }],
    wires,
  } as never);
  const uartDetails = (e: SimulationEngine) => e.getProtocolEvents().filter((ev) => ev.bus === 'UART').map((ev) => ev.detail);
  it('a part answer on a TX pin wired to no board pin is refused, visibly', () => {
    const e = mk([w('1', ['b', 'RX'], ['gps', 'RX'])]);
    expect(e.partUartTx('gps', [0x24], 9600)).toBe(false);
    expect(uartDetails(e).some((d) => d.includes('nothing was delivered'))).toBe(true);
  });
  it('a part answer into a running runner with no UART hook is refused, visibly, naming patch 0007', () => {
    const e = mk([w('1', ['b', 'RX'], ['gps', 'TX'])]);
    (e as unknown as { runners: Map<string, unknown> }).runners.set('b', { family: 'esp32' }); // no pushUartRx: an old engine
    expect(e.partUartTx('gps', [0x24], 9600)).toBe(false);
    expect(uartDetails(e).some((d) => d.includes('no UART hook'))).toBe(true);
  });
  it('a part answer into a hook engine is accepted and logged', () => {
    const e = mk([w('1', ['b', 'RX'], ['gps', 'TX'])]);
    const pushed: unknown[] = [];
    let result: ((n: number | null) => void) | undefined;
    (e as unknown as { runners: Map<string, unknown> }).runners.set('b', { family: 'esp32', pushUartRx: (gpio: number, baud: number, bytes: number[], cb: (n: number | null) => void) => { pushed.push([gpio, baud, bytes]); result = cb; return true; } });
    expect(e.partUartTx('gps', [0x24, 0x47], 9600)).toBe(true);
    expect(pushed).toEqual([[44, 9600, [0x24, 0x47]]]);
    expect(uartDetails(e).some((d) => d.includes('Delivered'))).toBe(false); // handed over is not delivered
    result!(2);
    expect(uartDetails(e).some((d) => d.includes('accepted 2 of 2'))).toBe(true);
  });
  it('a firmware TX routed to no pin surfaces as a counted, visible event, not silence', () => {
    const e = mk([w('1', ['b', 'RX'], ['gps', 'TX'])]);
    (e as unknown as { runners: Map<string, unknown> }).runners.set('b', { family: 'esp32', takeUartTxRecords: () => [rec({ txPinsLo: 0, txPinsHi: 0 }), rec({ txPinsLo: 0, txPinsHi: 0 })] });
    (e as unknown as { routeUartPads(): void }).routeUartPads();
    expect(uartDetails(e).some((d) => d.includes('routed to no pin') && d.includes('2 byte'))).toBe(true);
  });
});
