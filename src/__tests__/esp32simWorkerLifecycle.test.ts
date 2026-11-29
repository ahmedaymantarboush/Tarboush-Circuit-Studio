// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { installEsp32simWorker, LIMITS } from '../simulation/esp32sim/workerEntry';
import type { WorkerMsgOut } from '../simulation/esp32sim/workerCore';
import { KIND_TUPLES } from '../simulation/esp32sim/engineKinds';
import { mergedImage } from './helpers/mergedFixture';

const WASM = new Uint8Array([0, 97, 115, 109]);
const ROM = new Uint8Array([0x7f, 0x45, 0x4c, 0x46, 1]);
import { appImg } from './helpers/espImage';
const init = (over: Record<string, unknown> = {}) => ({ cmd: 'init', kind: 'esp32-c3', board: 'esp32c3', boardId: 'b', app: appImg(5), outputPins: [2], inputPins: [3], wasm: WASM, ...over });
const adv = (over: Record<string, unknown> = {}) => ({ cmd: 'advance', seq: 1, dtMs: 1, volts: {}, ...over });

function rig() {
  const posted: WorkerMsgOut[] = [];
  const log: string[] = [];
  const scope: any = { onmessage: null, postMessage: (m: WorkerMsgOut) => posted.push(m) };
  let release: (() => void) | null = null;
  let created = 0, stepped = 0;
  const mkEmu = () => ({
    hz: 1000, cycles: () => 0, loadApp() { log.push('load'); }, loadMerged() { log.push('load-merged'); }, boot() { log.push('boot'); },
    step() { stepped++; }, run() { stepped++; }, advance() { stepped++; },
    dispose() { log.push('dispose'); },
    setInput() {}, takeEvents: () => [], pads: () => [], pwm: () => ({}), observe() {}, gpioState: () => 0,
  });
  const deps: any = {
    createEmu: (_o: unknown) => { created++; return new Promise((res) => { release = () => res(mkEmu()); }); },
  };
  installEsp32simWorker(scope, deps);
  return { scope, posted, log, release: () => release?.(), created: () => created, stepped: () => stepped,
    send: (data: unknown) => scope.onmessage({ data }) as Promise<void> };
}
const errors = (p: WorkerMsgOut[]) => p.filter((m) => m.t === 'error').map((m: any) => m.message as string);

describe('worker lifecycle races', () => {
  it('dispose while creation is pending: the late emulator is disposed, never booted, no ready is posted', async () => {
    const r = rig();
    const pending = r.send(init());
    await Promise.resolve();
    await r.send({ cmd: 'dispose' });
    r.release(); await pending;
    await new Promise((x) => setTimeout(x, 5));
    expect(r.log).not.toContain('boot'); expect(r.log).not.toContain('load');
    expect(r.log).toContain('dispose');
    expect(r.posted.filter((m) => m.t === 'ready')).toHaveLength(0);
  });
  it('after dispose every later message is ignored: no init, advance or second dispose has an effect', async () => {
    const r = rig();
    await r.send({ cmd: 'dispose' });
    await r.send(init()); await r.send(adv());
    expect(r.created()).toBe(0); expect(r.posted).toHaveLength(0);
  });
  it('advance before init is an error and runs nothing', async () => {
    const r = rig();
    await r.send(adv());
    expect(errors(r.posted).join()).toMatch(/before init/i); expect(r.stepped()).toBe(0);
  });
  it('a second init while the first is pending is refused and creates only one emulator', async () => {
    const r = rig();
    const first = r.send(init()); await Promise.resolve();
    await r.send(init());
    expect(errors(r.posted).join()).toMatch(/already/i);
    r.release(); await first;
    expect(r.created()).toBe(1);
  });
  it('an advance that arrives while init is pending is refused, not queued', async () => {
    const r = rig();
    const first = r.send(init()); await Promise.resolve();
    await r.send(adv());
    r.release(); await first;
    expect(r.stepped()).toBe(0);
  });
  it('a failure during load/boot disposes the emulator that was created', async () => {
    const posted: WorkerMsgOut[] = []; const log: string[] = [];
    const scope: any = { onmessage: null, postMessage: (m: WorkerMsgOut) => posted.push(m) };
    installEsp32simWorker(scope, { createEmu: async () => ({ loadApp() { throw new Error('bad image'); }, dispose() { log.push('dispose'); } }) as any });
    await scope.onmessage({ data: init() });
    expect(errors(posted).join()).toMatch(/bad image/); expect(log).toEqual(['dispose']);
  });
});

describe('worker message bounds (each refused without booting)', () => {
  const refused = async (data: unknown, expectError = true) => {
    const r = rig(); await r.send(data);
    expect(r.created()).toBe(0);
    if (expectError) expect(errors(r.posted).length).toBe(1);
    return r;
  };
  it('board allow-list', async () => { await refused(init({ board: 'esp32' })); await refused(init({ kind: undefined })); await refused(init({ kind: 'nope' })); });
  it('empty or oversized board id', async () => { await refused(init({ boardId: '' })); await refused(init({ boardId: 'x'.repeat(LIMITS.idBytes + 1) })); });
  it('app image size: empty and over 4MB', async () => { await refused(init({ app: new Uint8Array(0) })); await refused(init({ app: new Uint8Array(LIMITS.appBytes + 1) })); });
  it('app image size is per-kind: an S3 merged image up to its 8 MB flash is admitted, past it refused', async () => {
    const s3init = (app: Uint8Array) => init({ kind: 'esp32-s3', board: 'none', app, rom: ROM, outputPins: [2], inputPins: [] });
    for (const len of [5 * 1024 * 1024, 8 * 1024 * 1024]) {
      const r = rig(); const p = r.send(s3init(mergedImage(KIND_TUPLES['esp32-s3'], { length: len }))); await Promise.resolve(); r.release(); await p;
      expect(r.posted.filter((m) => m.t === 'ready')).toHaveLength(1);
    }
    const over = await refused(s3init(new Uint8Array(8 * 1024 * 1024 + 1)));
    expect(errors(over.posted)[0]).toMatch(/bad app image size/); // the size gate, not a downstream merged-image refusal
    const empty = await refused(s3init(new Uint8Array(0)));
    expect(errors(empty.posted)[0]).toMatch(/bad app image size/);
  });
  it('wasm size: empty and over the bound', async () => { await refused(init({ wasm: new Uint8Array(0) })); await refused(init({ wasm: new Uint8Array(LIMITS.wasmBytes + 1) })); });
  it('wasm that is not a Uint8Array (a string or a plain array)', async () => { await refused(init({ wasm: 'AGFzbQ==' })); await refused(init({ wasm: [0, 97] })); });
  it('pin lists: too many, out of range, non-integer', async () => {
    await refused(init({ outputPins: Array.from({ length: LIMITS.pins + 1 }, (_, i) => i % 40) }));
    await refused(init({ outputPins: [LIMITS.maxPin + 1] })); await refused(init({ inputPins: [-1] })); await refused(init({ inputPins: [1.5] }));
  });
  it('vdd and flash size out of range', async () => { await refused(init({ vdd: 50 })); await refused(init({ vdd: NaN })); await refused(init({ flashMb: 1024 })); await refused(init({ flashMb: 0 })); });
  it('a valid init is accepted (control)', async () => {
    const r = rig(); const p = r.send(init()); await Promise.resolve(); r.release(); await p;
    expect(r.posted.filter((m) => m.t === 'ready')).toHaveLength(1);
  });
});

describe('advance bounds and sequence', () => {
  async function ready() { const r = rig(); const p = r.send(init()); await Promise.resolve(); r.release(); await p; return r; }
  it('dtMs: zero, negative, NaN, Infinity, over the maximum and a string are dropped', async () => {
    const r = await ready();
    for (const dtMs of [0, -1, NaN, Infinity, LIMITS.maxDtMs + 1, '1']) await r.send(adv({ dtMs, seq: 5 }));
    expect(r.stepped()).toBe(0);
  });
  it('volts: too many pins, bad pin keys, non-finite or huge values are dropped', async () => {
    const r = await ready();
    const many = Object.fromEntries(Array.from({ length: LIMITS.pins + 1 }, (_, i) => [i, 1]));
    for (const volts of [many, { 99: 1 }, { a: 1 }, { 2: NaN }, { 2: 1e9 }, null, [1]]) await r.send(adv({ volts, seq: 5 }));
    expect(r.stepped()).toBe(0);
  });
  it('sequence must increase: a repeated or older seq is ignored', async () => {
    const r = await ready();
    await r.send(adv({ seq: 3 })); const n = r.stepped();
    await r.send(adv({ seq: 3 })); await r.send(adv({ seq: 2 }));
    expect(r.stepped()).toBe(n);
  });
  it('step and advance share one sequence: a step with an old or repeated seq is ignored, and so is an advance after a step', async () => {
    const r = await ready();
    await r.send(adv({ seq: 5 })); const n = r.stepped();
    await r.send({ cmd: 'step', seq: 5, cycles: 10 }); await r.send({ cmd: 'step', seq: 4, cycles: 10 }); expect(r.stepped()).toBe(n);
    await r.send({ cmd: 'step', seq: 6, cycles: 10 }); expect(r.stepped()).toBeGreaterThan(n); const m = r.stepped();
    await r.send(adv({ seq: 6 })); expect(r.stepped()).toBe(m);
  });
  it('a bad step reports an error and does not burn its sequence number', async () => {
    const r = await ready();
    await r.send({ cmd: 'step', seq: 9, cycles: 0 }); expect(errors(r.posted).join(' ')).toMatch(/step: cycles must be/);
    const n = r.stepped(); await r.send({ cmd: 'step', seq: 9, cycles: 5 }); expect(r.stepped()).toBeGreaterThan(n);
  });
  it('a bad advance does not burn its sequence number', async () => {
    const r = await ready();
    await r.send(adv({ seq: 7, dtMs: -1 })); await r.send(adv({ seq: 7 }));
    expect(r.stepped()).toBeGreaterThan(0);
  });
});
