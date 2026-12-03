import { describe, expect, it } from 'vitest';
import { AsyncEsp32Runner, type WorkerPort } from '../simulation/esp32sim/asyncRunner';
import { createPinWorkerHandler, type WorkerMsgOut } from '../simulation/esp32sim/workerCore';
import { decodeUartEdges } from '../simulation/esp32sim/uartPad';
import { UART_SEND_MAX_BYTES } from '../simulation/esp32sim/pinBridge';
import { SERIAL_MAX_CHUNK, SERIAL_MAX_MESSAGES, UART_EDGES_PER_FRAME_MAX } from '../simulation/esp32sim/engineKinds';
import type { PinEmulator, PinEdge, PadState } from '../simulation/esp32sim/pinBridge';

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
const mk = (over: Partial<ConstructorParameters<typeof AsyncEsp32Runner>[0]> = {}) => {
  const port = new FakePort();
  const runner = new AsyncEsp32Runner({ port, boardId: 's3', board: 'esp32s3', app: new Uint8Array([1]), outputPins: [2], inputPins: [3], readPinVoltage: () => 3.3, ...over });
  return { port, runner };
};

describe('AsyncEsp32Runner', () => {
  it('sends init first and does not advance until the worker is ready', () => {
    const { port, runner } = mk();
    expect(port.sent[0]).toMatchObject({ cmd: 'init', board: 'esp32s3', boardId: 's3' });
    runner.step(10);
    expect(port.sent.filter((m) => m.cmd === 'advance')).toHaveLength(0);
    port.reply(READY);
    const adv = port.sent.filter((m) => m.cmd === 'advance');
    expect(adv).toHaveLength(1);
    expect(adv[0]).toMatchObject({ dtMs: 10, volts: { 3: 3.3 } });
  });
  it('never blocks: coalesces while a frame is in flight and bounds the queue', () => {
    const { port, runner } = mk({ maxQueuedMs: 50 });
    port.reply(READY);
    runner.step(10);
    runner.step(30); runner.step(30); runner.step(30);
    expect(port.sent.filter((m) => m.cmd === 'advance')).toHaveLength(1);
    expect(runner.stats().pendingMs).toBe(50);
    expect(runner.stats().droppedMs).toBe(40);
    port.reply({ t: 'drives', seq: 1, drives: {}, cycles: 0, emuMs: 10, wallMs: 1 });
    const adv = port.sent.filter((m) => m.cmd === 'advance');
    expect(adv).toHaveLength(2);
    expect(adv[1]).toMatchObject({ dtMs: 50 });
  });
  it('returns the last drives the worker produced (one frame old)', () => {
    const { port, runner } = mk();
    expect(runner.getPinDrives()).toEqual({});
    port.reply(READY);
    runner.step(5);
    const d = { 's3:GPIO2': { mode: 'output' as const, digitalHigh: true, pwmDuty: 1 } };
    port.reply({ t: 'drives', seq: 1, drives: d, cycles: 800, emuMs: 5, wallMs: 1 });
    expect(runner.getPinDrives()).toEqual(d);
    expect(runner.stats().rtf).toBe(5);
  });
  it('turns a worker error into a failed ready() and an exposed error', async () => {
    const { port, runner } = mk();
    port.reply({ t: 'error', message: 'boom' });
    await expect(runner.ready()).rejects.toThrow('boom');
    expect(runner.error()?.message).toBe('boom');
    await expect(runner.flush()).rejects.toThrow('boom');
  });
  it('sends the UART TX pad config on init when given, and validates and accumulates uartEdges', () => {
    const { port, runner } = mk({ uartTxPin: 2, uartBaud: 115200 });
    expect(port.sent[0]).toMatchObject({ cmd: 'init', uartTxPin: 2, uartBaud: 115200 });
    port.reply(READY);
    runner.step(5);
    port.reply({ t: 'drives', seq: 1, drives: {}, cycles: 10, emuMs: 5, wallMs: 1, uartEdges: [{ cycle: 3, level: 0 }, { cycle: 4, level: 1 }] });
    expect(runner.takeUartPadEdges()).toEqual([{ cycle: 3, level: 0 }, { cycle: 4, level: 1 }]);
    expect(runner.takeUartPadEdges()).toEqual([]); // taken means taken
  });
  it('init omits the UART fields when not configured', () => {
    const { port } = mk();
    expect(port.sent[0]).not.toHaveProperty('uartTxPin');
    expect(port.sent[0]).not.toHaveProperty('uartBaud');
  });
  it('uartPad() names the pad, baud and guest clock once the worker reports its clock, and null without a pad', () => {
    const { port, runner } = mk({ uartTxPin: 2, uartBaud: 115200 });
    expect(runner.uartPad()).toBeNull(); // no clock yet: the router has nothing to convert cycles with
    port.reply(READY);
    expect(runner.uartPad()).toEqual({ gpio: 2, baud: 115200, hz: 160_000_000 });
    expect(mk().runner.uartPad()).toBeNull();
  });
  it('refuses a UART TX pin without its baud (and the reverse): the worker would drop the pair anyway', () => {
    expect(() => mk({ uartTxPin: 2 })).toThrow(/come together/);
    expect(() => mk({ uartBaud: 115200 })).toThrow(/come together/);
  });
  it('a uartEdges level outside 0|1 fails the frame loudly', () => {
    const { port, runner } = mk();
    port.reply(READY);
    runner.step(5);
    port.reply({ t: 'drives', seq: 1, drives: {}, cycles: 10, emuMs: 5, wallMs: 1, uartEdges: [{ cycle: 1, level: 2 }] });
    expect(runner.error()?.message).toMatch(/invalid content/);
  });
  it('a uartEdges message over the per-frame cap fails the frame loudly', () => {
    const { port, runner } = mk();
    port.reply(READY);
    runner.step(5);
    const huge = Array.from({ length: UART_EDGES_PER_FRAME_MAX + 1 }, () => ({ cycle: 0, level: 0 as const }));
    port.reply({ t: 'drives', seq: 1, drives: {}, cycles: 10, emuMs: 5, wallMs: 1, uartEdges: huge });
    expect(runner.error()?.message).toMatch(/invalid content/);
  });
  it('undrained edges accumulate up to a bound, then drop and count in stats', () => {
    const { port, runner } = mk({ uartTxPin: 2, uartBaud: 115200 });
    port.reply(READY);
    const frame = Array.from({ length: 65536 }, () => ({ cycle: 0, level: 0 as const }));
    for (let seq = 1; seq <= 16; seq++) { // 16 x 65,536 = 1,048,576 edges over a 1,000,000 bound
      runner.step(5);
      port.reply({ t: 'drives', seq, drives: {}, cycles: seq * 10, emuMs: 5, wallMs: 1, uartEdges: frame });
    }
    expect(runner.takeUartPadEdges()).toHaveLength(1_000_000);
    expect(runner.stats().uartEdgesDropped).toBe(16 * 65536 - 1_000_000);
  });
  it('a malformed uartEdges field fails the frame loudly', () => {
    const { port, runner } = mk();
    port.reply(READY);
    runner.step(5);
    port.reply({ t: 'drives', seq: 1, drives: {}, cycles: 10, emuMs: 5, wallMs: 1, uartEdges: [{ cycle: -1, level: 0 }] });
    expect(runner.error()?.message).toMatch(/invalid content/);
  });
  it('flush resolves when idle and dispose terminates the worker', async () => {
    const { port, runner } = mk();
    port.reply(READY);
    runner.step(5);
    const p = runner.flush();
    port.reply({ t: 'drives', seq: 1, drives: {}, cycles: 1, emuMs: 5, wallMs: 1 });
    await p;
    await runner.dispose();
    expect(port.sent.at(-1)).toMatchObject({ cmd: 'dispose' });
    expect(port.terminated).toBe(true);
  });
  it('snapshot reports the engine and cycles from the last frame', () => {
    const { port, runner } = mk();
    port.reply(READY);
    runner.step(5);
    port.reply({ t: 'drives', seq: 1, drives: {}, cycles: 800, emuMs: 5, wallMs: 1 });
    expect(runner.getDebugSnapshot()).toMatchObject({ boardId: 's3', cycles: 800, halted: false, unavailable: ['pc', 'sp', 'registers'] });
  });
});

class WEmu implements PinEmulator {
  hz = 1000; now = 0; booted = false; app: Uint8Array | null = null; warmed = false; log: string[] = [];
  cycles() { return this.now; }
  run(n: number) { this.now += n; }
  observe() {}
  takeEvents(): PinEdge[] { return []; }
  setInput() {}
  gpioState(): PadState { return { valid: true, out: true, oe: true, pu: false, pd: false }; }
  pwm() { return null; }
  loadApp(a: Uint8Array) { this.app = a; this.log.push('load'); }
  boot() { this.booted = true; this.log.push('boot'); }
  warmUp() { this.warmed = true; this.log.push('warm'); }
  dispose() { this.log.push('dispose'); }
}
describe('createPinWorkerHandler', () => {
  const run = async (msgs: Record<string, unknown>[], emu = new WEmu()) => {
    const out: WorkerMsgOut[] = [];
    const h = createPinWorkerHandler({ createEmu: async () => emu });
    for (const m of msgs) await h(m as never, (o) => out.push(o));
    return { out, emu };
  };
  const init = { cmd: 'init', board: 'esp32s3', boardId: 's3', app: new Uint8Array([9]), outputPins: [2], inputPins: [], vdd: 3.3 };
  it('warms up, loads, boots, then answers advance with drives', async () => {
    const { out, emu } = await run([init, { cmd: 'advance', seq: 1, dtMs: 2, volts: {} }]);
    expect(emu.log).toEqual(['warm', 'load', 'boot']);
    expect(out[0]).toEqual({ t: 'ready', hz: 1000, engineHz: 1000 });
    expect(out[1]).toMatchObject({ t: 'drives', seq: 1, emuMs: 2, cycles: 2 });
    expect((out[1] as { drives: object }).drives).toHaveProperty('s3:GPIO2');
  });
  it('reports advance before init as an error, not a crash', async () => {
    const { out } = await run([{ cmd: 'advance', seq: 1, dtMs: 1, volts: {} }]);
    expect(out[0]).toMatchObject({ t: 'error' });
  });
  it('reports emulator creation failure', async () => {
    const out: WorkerMsgOut[] = [];
    const h = createPinWorkerHandler({ createEmu: async () => { throw new Error('no wasm'); } });
    await h(init as never, (o) => out.push(o));
    expect(out[0]).toEqual({ t: 'error', message: 'no wasm' });
  });
  it('dispose releases the emulator', async () => {
    const { emu } = await run([init, { cmd: 'dispose' }]);
    expect(emu.log.at(-1)).toBe('dispose');
  });
});

class WEmuFault extends WEmu {
  /** One fault, reported once: the engine's take is a take, so the worker says the line once and no more. */
  pending: { addr: number; write: boolean; cause: 1 | 2 | 3 } | null = { addr: 0x3c000000, write: true, cause: 1 };
  takeFault() { const f = this.pending; this.pending = null; return f; }
}
describe('a bus fault in the worker', () => {
  it('posts the line naming the address, and posts it once', async () => {
    const emu = new WEmuFault();
    const out: WorkerMsgOut[] = [];
    const h = createPinWorkerHandler({ createEmu: async () => emu });
    const post = (o: WorkerMsgOut) => out.push(o);
    await h({ cmd: 'init', board: 'esp32s3', boardId: 's3', app: new Uint8Array([9]), outputPins: [2], inputPins: [], vdd: 3.3 } as never, post);
    await h({ cmd: 'advance', seq: 1, dtMs: 1, volts: {} } as never, post);
    const serial = out.filter((m) => m.t === 'serial') as Array<{ chunks: Array<{ src: string; data: string }> }>;
    expect(serial).toHaveLength(1);
    expect(serial[0].chunks[0].data).toContain('0x3c000000');
    expect(serial[0].chunks[0].data).toMatch(/the board stopped/);
    await h({ cmd: 'advance', seq: 2, dtMs: 1, volts: {} } as never, post);
    expect(out.filter((m) => m.t === 'serial'), 'one line, not one per frame').toHaveLength(1);
  });
});

class WEmuQueue extends WEmu {
  queue: Array<{ addr: number; write: boolean; cause: number }> = [];
  takeFault() { return (this.queue.shift() ?? null) as never; }
}
describe('a cause-6 notice in the worker: said in full once, then one short line per command, and the board keeps running', () => {
  it('first line carries the explanation, later ones do not, and advance keeps running', async () => {
    const emu = new WEmuQueue();
    emu.queue = [{ addr: 0x38, write: true, cause: 6 }, { addr: 0x3, write: false, cause: 6 }, { addr: 0xb, write: false, cause: 6 }];
    const out: WorkerMsgOut[] = [];
    const h = createPinWorkerHandler({ createEmu: async () => emu });
    const post = (o: WorkerMsgOut) => out.push(o);
    await h({ cmd: 'init', board: 'esp32s3', boardId: 's3', app: new Uint8Array([9]), outputPins: [2], inputPins: [], vdd: 3.3 } as never, post);
    for (let i = 1; i <= 3; i += 1) await h({ cmd: 'advance', seq: i, dtMs: 1, volts: {} } as never, post);
    const lines = (out.filter((m) => m.t === 'serial') as Array<{ chunks: Array<{ data: string }> }>).map((m) => m.chunks[0].data);
    expect(lines).toHaveLength(3);
    expect(lines[0]).toContain('the model answers anyway');
    expect(lines[1]).toBe('esp32sim: PSRAM command 0x3 (read) before reset or mode-register write; the board is still running.\n');
    expect(lines[2]).not.toContain('the model answers anyway');
    expect(out.filter((m) => m.t === 'drives'), 'cause 6 does not stop the board: every advance still ran').toHaveLength(3);
  });
});

class WEmuSerial extends WEmu {
  constructor(hz = 1000) { super(); this.hz = hz; }
  outbox: { chunks: Array<{ src: 'usb' | 'uart0' | 'uart1'; data: string }>; dropped: number } = { chunks: [], dropped: 0 };
  takeSerial() { const b = this.outbox; this.outbox = { chunks: [], dropped: 0 }; return b; }
}
describe('UART TX pad synthesis in the worker', () => {
  const initUart = { cmd: 'init', board: 'esp32s3', boardId: 's3', app: new Uint8Array([9]), outputPins: [2], inputPins: [], vdd: 3.3, uartTxPin: 2, uartBaud: 1000 };
  const adv = (seq: number, dtMs = 1) => ({ cmd: 'advance', seq, dtMs, volts: {} });
  const drivesMsg = (out: WorkerMsgOut[], n: number) => out.filter((m) => m.t === 'drives')[n] as { uartEdges?: Array<{ cycle: number; level: number }> };
  it('console UART0 bytes are framed onto the configured TX pad and ride the drives message', async () => {
    const emu = new WEmuSerial();
    const out: WorkerMsgOut[] = [];
    const h = createPinWorkerHandler({ createEmu: async () => emu });
    const post = (o: WorkerMsgOut) => out.push(o);
    await h(initUart as never, post);
    await h(adv(1) as never, post); // 1 cycle at hz 1000
    emu.outbox = { chunks: [{ src: 'uart0', data: '5' }], dropped: 0 }; // the firmware prints '5' (0x35)
    await h(adv(2) as never, post); // drained after this slice; the frame queues from cycle 2
    expect(drivesMsg(out, 1).uartEdges).toBeUndefined(); // nothing played yet: the frame starts in the next windows
    await h(adv(3, 20) as never, post); // the whole 10-cycle frame plays out here
    const ue = drivesMsg(out, 2).uartEdges;
    expect(ue).toBeDefined();
    expect(ue![0]).toEqual({ cycle: 2, level: 0 }); // start bit at the cycle the drain happened
    expect(decodeUartEdges(ue!, 1000, { hz: 1000 })).toEqual({ bytes: [0x35], framingErrors: 0, parityErrors: 0 });
  });
  it('usb and uart1 console chunks are not the TX pad: only uart0 is synthesized', async () => {
    const emu = new WEmuSerial();
    const out: WorkerMsgOut[] = [];
    const h = createPinWorkerHandler({ createEmu: async () => emu });
    const post = (o: WorkerMsgOut) => out.push(o);
    await h(initUart as never, post);
    await h(adv(1) as never, post);
    emu.outbox = { chunks: [{ src: 'usb', data: 'u' }, { src: 'uart1', data: 'v' }], dropped: 0 };
    await h(adv(2) as never, post);
    await h(adv(3, 50) as never, post);
    expect(drivesMsg(out, 2).uartEdges).toBeUndefined();
  });
  it('without a configured pad nothing is synthesized, even with UART0 output', async () => {
    const emu = new WEmuSerial();
    const out: WorkerMsgOut[] = [];
    const h = createPinWorkerHandler({ createEmu: async () => emu });
    const post = (o: WorkerMsgOut) => out.push(o);
    await h({ cmd: 'init', board: 'esp32s3', boardId: 's3', app: new Uint8Array([9]), outputPins: [2], inputPins: [], vdd: 3.3 } as never, post);
    await h(adv(1) as never, post);
    emu.outbox = { chunks: [{ src: 'uart0', data: '5' }], dropped: 0 };
    await h(adv(2) as never, post);
    await h(adv(3, 50) as never, post);
    expect(out.filter((m) => m.t === 'drives').every((m) => !('uartEdges' in m))).toBe(true);
    expect(out.every((m) => m.t !== 'error')).toBe(true); // a removed uartTx guard would throw from sendUart and post an error
  });
});

describe('worker to proxy UART path, wired end to end', () => {
  const wire = (emu: WEmuSerial, opts: { uartTxPin?: number; uartBaud?: number; onSerialOut?: (text: string) => void } = {}) => {
    const h = createPinWorkerHandler({ createEmu: async () => emu });
    const port = new FakePort();
    port.postMessage = (m) => { void h(m as never, (o) => port.reply(o)); };
    const runner = new AsyncEsp32Runner({ port, boardId: 's3', board: 'esp32s3', app: new Uint8Array([1]), outputPins: [2], inputPins: [], ...opts });
    return { port, runner };
  };
  it('a maximum-rate burst over a maximum advance fits one drives message and decodes with no loss', async () => {
    const emu = new WEmuSerial(48_000_000); // 240 MHz scaled by 5: 800,000 baud here is 4,000,000 at full scale
    const { runner } = wire(emu, { uartTxPin: 2, uartBaud: 800_000 });
    await runner.ready();
    emu.outbox = { chunks: [{ src: 'uart0', data: 'U'.repeat(UART_SEND_MAX_BYTES) }], dropped: 0 }; // 0x55: an edge every bit
    runner.step(100); await runner.flush(); // this slice drains the console; the burst queues from its end
    expect(runner.takeUartPadEdges()).toEqual([]);
    runner.step(100); await runner.flush(); // 4.8M cycles = 80,000 bit-times: one message of 80,000 edges (past any 64k cap)
    const e1 = runner.takeUartPadEdges();
    expect(runner.error()).toBeNull();
    expect(e1).toHaveLength(80_000);
    expect(e1.length).toBeLessThanOrEqual(UART_EDGES_PER_FRAME_MAX);
    expect(runner.stats().uartEdgesDropped).toBe(0);
    expect(runner.stats().workerUartDroppedBytes).toBe(0);
    expect(runner.stats().workerUartDroppedEdges).toBe(0);
    const d = decodeUartEdges(e1, 800_000, { hz: 48_000_000 });
    expect(d.bytes.length).toBeGreaterThanOrEqual(7999);
    expect(d.bytes.every((b) => b === 0x55)).toBe(true);
    expect(d.framingErrors).toBe(0);
    runner.step(100); await runner.flush();
    expect(runner.takeUartPadEdges().length).toBeGreaterThan(3500); // the 655k-edge burst plays out over many windows
  });
  it('runner-side UART drops ride the drives message into proxy stats', async () => {
    const emu = new WEmuSerial();
    const { runner } = wire(emu, { uartTxPin: 2, uartBaud: 1000 });
    await runner.ready();
    // The engine truncates a chunk to SERIAL_MAX_CHUNK characters, so the byte cap only bites after UTF-8 expansion:
    // 40,000 copies of a 2-byte character encode to 80,000 bytes, 14,464 over the admitted 65,536.
    emu.outbox = { chunks: [{ src: 'uart0', data: 'é'.repeat(40_000) }], dropped: 0 };
    runner.step(1); await runner.flush(); // the drain after this slice admits 64KiB and drops the excess bytes
    runner.step(1); await runner.flush();
    expect(runner.error()).toBeNull();
    expect(runner.stats().workerSerialChunks).toBe(1);
    expect(runner.stats().workerUartDroppedBytes).toBe(80_000 - UART_SEND_MAX_BYTES);
    expect(runner.stats().workerUartDroppedEdges).toBe(0);
    expect(runner.stats().uartEdgesDropped).toBe(0);
  });
  it('firmware console text reaches onSerialOut through the worker wire', async () => {
    const emu = new WEmuSerial();
    const got: string[] = [];
    const { runner } = wire(emu, { onSerialOut: (t) => got.push(t) });
    await runner.ready();
    emu.outbox = { chunks: [{ src: 'uart0', data: 'Hello ' }, { src: 'usb', data: 'world!' }], dropped: 0 };
    runner.step(1); await runner.flush(); // the drain after this slice posts the chunks
    runner.step(1); await runner.flush();
    expect(runner.error()).toBeNull();
    expect(got).toEqual(['Hello ', 'world!']);
    expect(runner.stats().workerSerialChunks).toBe(2);
  });
  it('a malformed uartDropped field fails the frame loudly', () => {
    const port = new FakePort();
    const runner = new AsyncEsp32Runner({ port, boardId: 's3', board: 'esp32s3', app: new Uint8Array([1]), outputPins: [2], inputPins: [] });
    port.reply(READY);
    runner.step(5);
    port.reply({ t: 'drives', seq: 1, drives: {}, cycles: 10, emuMs: 5, wallMs: 1, uartDropped: { bytes: -1, edges: 0 } });
    expect(runner.error()?.message).toMatch(/invalid content/);
  });
});

describe('worker serial messages at the proxy', () => {
  const serialRunner = () => {
    const port = new FakePort();
    const runner = new AsyncEsp32Runner({ port, boardId: 's3', board: 'esp32s3', app: new Uint8Array([1]), outputPins: [2], inputPins: [] });
    port.reply(READY);
    return { port, runner };
  };
  const serialMsg = (over: Record<string, unknown> = {}) =>
    ({ t: 'serial', seq: 1, chunks: [{ src: 'uart0', data: 'x' }], dropped: 0, ...over }) as unknown as WorkerMsgOut;
  it('counts a valid serial message and its dropped count when no listener is attached', () => {
    const { port, runner } = serialRunner();
    port.reply(serialMsg({ chunks: [{ src: 'uart0', data: 'hi' }], dropped: 3 }));
    expect(runner.error()).toBeNull();
    expect(runner.stats().workerSerialChunks).toBe(1);
    expect(runner.stats().workerSerialDropped).toBe(3);
  });
  it('delivers validated chunks to onSerialOut in order, counted as before', () => {
    const port = new FakePort();
    const got: string[] = [];
    const runner = new AsyncEsp32Runner({ port, boardId: 's3', board: 'esp32s3', app: new Uint8Array([1]), outputPins: [2], inputPins: [], onSerialOut: (t) => got.push(t) });
    port.reply(READY);
    port.reply(serialMsg({ chunks: [{ src: 'uart0', data: 'Hello ' }, { src: 'usb', data: 'world!' }], dropped: 2 }));
    expect(runner.error()).toBeNull();
    expect(got).toEqual(['Hello ', 'world!']);
    expect(runner.stats().workerSerialChunks).toBe(2);
    expect(runner.stats().workerSerialDropped).toBe(2);
  });
  it('delivers nothing from a refused serial message', () => {
    const port = new FakePort();
    const got: string[] = [];
    const runner = new AsyncEsp32Runner({ port, boardId: 's3', board: 'esp32s3', app: new Uint8Array([1]), outputPins: [2], inputPins: [], onSerialOut: (t) => got.push(t) });
    port.reply(READY);
    port.reply(serialMsg({ chunks: [{ src: 'uart9', data: 'x' }] }));
    expect(runner.error()?.message).toMatch(/invalid content/);
    expect(got).toEqual([]);
  });
  it('a throwing onSerialOut does not break the runner or the next message', () => {
    const port = new FakePort();
    const got: string[] = [];
    let calls = 0;
    const runner = new AsyncEsp32Runner({ port, boardId: 's3', board: 'esp32s3', app: new Uint8Array([1]), outputPins: [2], inputPins: [], onSerialOut: (t) => { calls++; if (calls === 1) throw new Error('listener bug'); got.push(t); } });
    port.reply(READY);
    port.reply(serialMsg({ chunks: [{ src: 'uart0', data: 'first' }] }));
    port.reply(serialMsg({ chunks: [{ src: 'uart0', data: 'second' }] }));
    expect(runner.error()).toBeNull();
    expect(got).toEqual(['second']);
    expect(runner.stats().workerSerialChunks).toBe(2);
  });
  it('refuses a serial message past the chunk count limit', () => {
    const { port, runner } = serialRunner();
    const chunks = Array.from({ length: SERIAL_MAX_MESSAGES + 1 }, () => ({ src: 'uart0', data: 'x' }));
    port.reply(serialMsg({ chunks }));
    expect(runner.error()?.message).toMatch(/invalid content/);
  });
  it('refuses a chunk whose data is not a string', () => {
    const { port, runner } = serialRunner();
    port.reply(serialMsg({ chunks: [{ src: 'uart0', data: 5 }] }));
    expect(runner.error()?.message).toMatch(/invalid content/);
  });
  it('refuses a chunk past the character cap', () => {
    const { port, runner } = serialRunner();
    port.reply(serialMsg({ chunks: [{ src: 'uart0', data: 'x'.repeat(SERIAL_MAX_CHUNK + 1) }] }));
    expect(runner.error()?.message).toMatch(/invalid content/);
  });
  it('refuses a chunk from an unknown serial source', () => {
    const { port, runner } = serialRunner();
    port.reply(serialMsg({ chunks: [{ src: 'uart9', data: 'x' }] }));
    expect(runner.error()?.message).toMatch(/invalid content/);
  });
  it('refuses a negative dropped count', () => {
    const { port, runner } = serialRunner();
    port.reply(serialMsg({ dropped: -1 }));
    expect(runner.error()?.message).toMatch(/invalid content/);
  });
  it('refuses a fractional dropped count', () => {
    const { port, runner } = serialRunner();
    port.reply(serialMsg({ dropped: 1.5 }));
    expect(runner.error()?.message).toMatch(/invalid content/);
  });
});

describe('worker UART drop counters at the proxy', () => {
  const dropRunner = () => {
    const port = new FakePort();
    const runner = new AsyncEsp32Runner({ port, boardId: 's3', board: 'esp32s3', app: new Uint8Array([1]), outputPins: [2], inputPins: [] });
    port.reply(READY);
    runner.step(5);
    return { port, runner };
  };
  const drives = (uartDropped: unknown) =>
    ({ t: 'drives', seq: 1, drives: {}, cycles: 10, emuMs: 5, wallMs: 1, uartDropped }) as unknown as WorkerMsgOut;
  it('stores nonzero dropped bytes and edges from the drives message', () => {
    const { port, runner } = dropRunner();
    port.reply(drives({ bytes: 2, edges: 7 }));
    expect(runner.error()).toBeNull();
    expect(runner.stats().workerUartDroppedBytes).toBe(2);
    expect(runner.stats().workerUartDroppedEdges).toBe(7);
  });
  it('refuses a negative dropped edge count', () => {
    const { port, runner } = dropRunner();
    port.reply(drives({ bytes: 0, edges: -1 }));
    expect(runner.error()?.message).toMatch(/invalid content/);
  });
  it('refuses a fractional dropped edge count', () => {
    const { port, runner } = dropRunner();
    port.reply(drives({ bytes: 0, edges: 0.5 }));
    expect(runner.error()?.message).toMatch(/invalid content/);
  });
  it('admits exactly the per-frame edge cap and refuses one more', () => {
    // Literal counts, not UART_EDGES_PER_FRAME_MAX, so a mutant that moves the constant is caught:
    // 400,001 = 100 ms at 4 Mbaud (one edge per bit) plus one, the derivation in engineKinds.
    const atCap = Array.from({ length: 400_001 }, () => ({ cycle: 0, level: 0 as const }));
    const { port, runner } = dropRunner();
    port.reply({ t: 'drives', seq: 1, drives: {}, cycles: 10, emuMs: 5, wallMs: 1, uartEdges: atCap });
    expect(runner.error()).toBeNull();
    expect(runner.takeUartPadEdges()).toHaveLength(400_001);
    const overCap = Array.from({ length: 400_002 }, () => ({ cycle: 0, level: 0 as const }));
    const { port: port2, runner: runner2 } = dropRunner();
    port2.reply({ t: 'drives', seq: 1, drives: {}, cycles: 10, emuMs: 5, wallMs: 1, uartEdges: overCap });
    expect(runner2.error()?.message).toMatch(/invalid content/);
  });
});

describe('worker to proxy UART path, full rate and queue overflow', () => {
  const wire = (emu: WEmuSerial, opts: { uartTxPin?: number; uartBaud?: number } = {}) => {
    const h = createPinWorkerHandler({ createEmu: async () => emu });
    const port = new FakePort();
    port.postMessage = (m) => { void h(m as never, (o) => port.reply(o)); };
    const runner = new AsyncEsp32Runner({ port, boardId: 's3', board: 'esp32s3', app: new Uint8Array([1]), outputPins: [2], inputPins: [], ...opts });
    return { port, runner };
  };
  it('full rate: 240 MHz at 4 Mbaud for a maximum advance fits one message and decodes with no loss', async () => {
    const emu = new WEmuSerial(240_000_000);
    const { runner } = wire(emu, { uartTxPin: 2, uartBaud: 4_000_000 });
    await runner.ready();
    emu.outbox = { chunks: [{ src: 'uart0', data: 'U'.repeat(40_000) }], dropped: 0 }; // 40,000 bytes of 0x55: 400,000 edges
    runner.step(100); await runner.flush(); // this slice drains the console; the burst queues from its end
    expect(runner.takeUartPadEdges()).toEqual([]);
    runner.step(100); await runner.flush(); // 24M cycles at 60 cycles per bit: 400,000 edges in one message
    const e1 = runner.takeUartPadEdges();
    expect(runner.error()).toBeNull();
    expect(e1).toHaveLength(400_000);
    expect(e1.length).toBeLessThanOrEqual(UART_EDGES_PER_FRAME_MAX);
    expect(runner.stats().uartEdgesDropped).toBe(0);
    expect(runner.stats().workerUartDroppedBytes).toBe(0);
    expect(runner.stats().workerUartDroppedEdges).toBe(0);
    const d = decodeUartEdges(e1, 4_000_000, { hz: 240_000_000 });
    expect(d.bytes.length).toBeGreaterThanOrEqual(39_999);
    expect(d.bytes.every((b) => b === 0x55)).toBe(true);
    expect(d.framingErrors).toBe(0);
  });
  it('a burst past the worker edge queue drops the excess and reports nonzero dropped edges', async () => {
    const emu = new WEmuSerial(1000);
    const { runner } = wire(emu, { uartTxPin: 2, uartBaud: 1000 });
    await runner.ready();
    // Two full-cap chunks in one drain: 2 x 655,360 edges offered to a 1,000,000-edge queue.
    emu.outbox = { chunks: [{ src: 'uart0', data: 'U'.repeat(UART_SEND_MAX_BYTES) }, { src: 'uart0', data: 'U'.repeat(UART_SEND_MAX_BYTES) }], dropped: 0 };
    runner.step(1); await runner.flush(); // the drain queues 1,000,000 edges and drops 310,720
    runner.step(1); await runner.flush(); // the counters ride this drives message
    expect(runner.error()).toBeNull();
    expect(runner.stats().workerUartDroppedBytes).toBe(0);
    expect(runner.stats().workerUartDroppedEdges).toBe(2 * 10 * UART_SEND_MAX_BYTES - 1_000_000); // 310,720 edges
  });
});
