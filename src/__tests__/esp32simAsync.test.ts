import { describe, expect, it } from 'vitest';
import { AsyncEsp32Runner, type WorkerPort } from '../simulation/esp32sim/asyncRunner';
import { createPinWorkerHandler, type WorkerMsgOut } from '../simulation/esp32sim/workerCore';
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
    port.reply({ t: 'ready' });
    const adv = port.sent.filter((m) => m.cmd === 'advance');
    expect(adv).toHaveLength(1);
    expect(adv[0]).toMatchObject({ dtMs: 10, volts: { 3: 3.3 } });
  });
  it('never blocks: coalesces while a frame is in flight and bounds the queue', () => {
    const { port, runner } = mk({ maxQueuedMs: 50 });
    port.reply({ t: 'ready' });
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
    port.reply({ t: 'ready' });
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
  it('flush resolves when idle and dispose terminates the worker', async () => {
    const { port, runner } = mk();
    port.reply({ t: 'ready' });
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
    port.reply({ t: 'ready' });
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
    expect(out[0]).toEqual({ t: 'ready' });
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
