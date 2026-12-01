// @vitest-environment node
// Worker side of the debug snapshot: the message gate, ordering after the run message, never-throw, poison, no answer before init.
import { describe, expect, it } from 'vitest';
import { createPinWorkerHandler, type WorkerMsgOut } from '../simulation/esp32sim/workerCore';
import { checkMessage, installEsp32simWorker } from '../simulation/esp32sim/workerEntry';
import { appImg } from './helpers/espImage';
import { EngineTrap } from '../simulation/esp32sim/engineGuard';

function emu(o: { snap?: (core: number) => unknown; noDebug?: boolean } = {}) {
  const log: string[] = []; let cyc = 0;
  const e: Record<string, unknown> = {
    hz: 1000, cycles: () => cyc, loadApp() { log.push('loadApp'); }, boot() { log.push('boot'); }, run(n: number) { cyc += n; log.push(`run:${n}`); },
    observe() {}, takeEvents: () => [], setInput() {}, gpioState: () => undefined, pwm: () => null, dispose() { log.push('dispose'); },
  };
  if (!o.noDebug) e.debugSnapshot = (core: number) => { log.push(`snap:${core}`); return o.snap ? o.snap(core) : { core, pc: 0x40000400, regs: [['a0', 1], ['a1', 0x3fc90000]] }; };
  return { e, log };
}
const INIT = { cmd: 'init', board: 'none', boardId: 'b', app: new Uint8Array(4), outputPins: [], inputPins: [] } as never;
function rig(o: Parameters<typeof emu>[0] = {}) {
  const m = emu(o); const posted: WorkerMsgOut[] = [];
  const h = createPinWorkerHandler({ createEmu: async () => m.e as never });
  return { m, posted, send: (x: unknown) => h(x as never, (p) => posted.push(p)) };
}
const dbg = (r: ReturnType<typeof rig>) => r.posted.filter((p) => (p as { t: string }).t === 'debug') as unknown as Array<{ t: 'debug'; seq: number; core: number; raw: unknown }>;

describe('worker debug-snap', () => {
  it('answers after init with the engine snapshot plus the arch the WORKER knows (S3 board gives xtensa)', async () => {
    const r = rig(); await r.send(INIT); await r.send({ cmd: 'debug-snap', seq: 1, core: 1 });
    expect(dbg(r)).toEqual([{ t: 'debug', seq: 1, core: 1, raw: { core: 1, arch: 'xtensa', pc: 0x40000400, regs: [['a0', 1], ['a1', 0x3fc90000]] } }]);
  });
  it('the C3 board gives riscv', async () => {
    const r = rig(); await r.send({ ...(INIT as object), board: 'esp32c3' } as never); await r.send({ cmd: 'debug-snap', seq: 1, core: 0 });
    expect((dbg(r)[0].raw as { arch: string }).arch).toBe('riscv');
  });
  it('before init, or while the engine is still being created, the answer is raw null and the engine is not touched', async () => {
    const r = rig(); await r.send({ cmd: 'debug-snap', seq: 1, core: 0 });
    expect(dbg(r)).toEqual([{ t: 'debug', seq: 1, core: 0, raw: null }]); expect(r.m.log).toEqual([]);
  });
  it('while a (re)init is still creating the engine, a snapshot is answered raw null and the engine is not touched, even if an earlier runner exists', async () => {
    const m = emu(); const posted: WorkerMsgOut[] = []; let release: () => void = () => undefined; let first = true;
    const h = createPinWorkerHandler({ createEmu: () => (first ? ((first = false), Promise.resolve(m.e as never)) : new Promise((res) => { release = () => res(m.e as never); })) });
    const post = (x: WorkerMsgOut) => posted.push(x);
    await h(INIT, post); // runner now exists
    const pending = h(INIT, post); // second init: initializing = true, factory pending
    const callsBefore = m.log.length;
    await h({ cmd: 'debug-snap', seq: 1, core: 0 } as never, post);
    expect(m.log.length).toBe(callsBefore); expect(posted.filter((x) => (x as { t: string }).t === 'debug')).toEqual([{ t: 'debug', seq: 1, core: 0, raw: null }]);
    release(); await pending;
  });
  it('an engine without the debug methods (old wasm) gives raw null, never a zero', async () => {
    const r = rig({ noDebug: true }); await r.send(INIT); await r.send({ cmd: 'debug-snap', seq: 4, core: 0 });
    expect(dbg(r)).toEqual([{ t: 'debug', seq: 4, core: 0, raw: null }]);
  });
  it('an engine that returns undefined (bad core, unavailable) gives raw null', async () => {
    const r = rig({ snap: () => undefined }); await r.send(INIT); await r.send({ cmd: 'debug-snap', seq: 2, core: 1 });
    expect(dbg(r)[0].raw).toBeNull();
  });
  it('a snapshot sent after a run message is taken after that run (message order)', async () => {
    const r = rig(); await r.send(INIT); await r.send({ cmd: 'step', seq: 1, cycles: 5 }); await r.send({ cmd: 'debug-snap', seq: 1, core: 0 });
    expect(r.m.log.indexOf('run:5')).toBeGreaterThan(-1); expect(r.m.log.indexOf('snap:0')).toBeGreaterThan(r.m.log.indexOf('run:5'));
    const kinds = r.posted.map((p) => (p as { t: string }).t); expect(kinds.indexOf('debug')).toBeGreaterThan(kinds.indexOf('drives'));
  });
  it('a snapshot never advances the engine', async () => {
    const r = rig(); await r.send(INIT); await r.send({ cmd: 'debug-snap', seq: 1, core: 0 });
    expect(r.m.log.filter((l) => l.startsWith('run'))).toEqual([]);
  });
  it('a throwing non-engine failure posts raw null for that seq, never throws out of the handler, and the worker keeps working', async () => {
    const r = rig({ snap: () => { throw new Error('boom'); } }); await r.send(INIT);
    await expect(r.send({ cmd: 'debug-snap', seq: 1, core: 0 })).resolves.toBeUndefined();
    expect(dbg(r)).toEqual([{ t: 'debug', seq: 1, core: 0, raw: null }]);
    await r.send({ cmd: 'step', seq: 1, cycles: 3 }); expect(r.m.log).toContain('run:3');
  });
  it('POISON: after an engine trap nothing is called and nothing is posted for later snapshots; it never throws', async () => {
    const r = rig({ snap: () => { throw new EngineTrap('esp32sim_pc', 'unreachable'); } }); await r.send(INIT);
    await expect(r.send({ cmd: 'debug-snap', seq: 1, core: 0 })).resolves.toBeUndefined();
    const before = r.m.log.length, posts = r.posted.length;
    await expect(r.send({ cmd: 'debug-snap', seq: 2, core: 0 })).resolves.toBeUndefined();
    await r.send({ cmd: 'step', seq: 1, cycles: 3 });
    expect(r.m.log.length).toBe(before); expect(r.posted.length).toBe(posts);
  });
  it('after dispose nothing is answered', async () => {
    const r = rig(); await r.send(INIT); await r.send({ cmd: 'dispose' }); const n = r.posted.length, l = r.m.log.length;
    await r.send({ cmd: 'debug-snap', seq: 1, core: 0 }); expect(r.posted.length).toBe(n); expect(r.m.log.length).toBe(l);
  });
});

describe('debug-snap message gate', () => {
  it('accepts exactly {cmd, seq, core} with seq an integer 0..2^31-1 and core 0 or 1, rebuilt from checked fields', () => {
    expect(checkMessage({ cmd: 'debug-snap', seq: 3, core: 1, extra: 'x' }).msg).toEqual({ cmd: 'debug-snap', seq: 3, core: 1 });
    for (const bad of [{ seq: 1.5, core: 0 }, { seq: -1, core: 0 }, { seq: 0x80000000, core: 0 }, { seq: '1', core: 0 }, { seq: 1, core: 2 }, { seq: 1, core: -1 }, { seq: 1, core: '0' }, { seq: 1 }, { core: 0 }]) {
      expect(checkMessage({ cmd: 'debug-snap', ...bad }).msg, JSON.stringify(bad)).toBeNull();
    }
  });
});

describe('debug-snap through the worker entry', () => {
  function entry() {
    const out: unknown[] = []; const scope = { onmessage: null as null | ((e: unknown) => unknown), postMessage: (m: unknown) => { out.push(m); } };
    const m = emu();
    installEsp32simWorker(scope as never, { createEmu: async () => m.e as never });
    return { out, m, send: (x: unknown) => scope.onmessage!({ data: x }) };
  }
  it('a repeated or older debug seq is dropped (no engine call, no reply); a newer one is answered; advance seq is separate', async () => {
    const t = entry();
    await t.send({ cmd: 'init', kind: 'esp32-c3', board: 'esp32c3', boardId: 'b', app: appImg(5), outputPins: [], inputPins: [], wasm: new Uint8Array(8) });
    expect(t.out).toEqual([{ t: 'ready', hz: 1000, engineHz: 1000 }]); // a REAL ready worker, not a refused init
    await t.send({ cmd: 'debug-snap', seq: 5, core: 0 }); const a = t.m.log.filter((l) => l.startsWith('snap')).length;
    await t.send({ cmd: 'debug-snap', seq: 5, core: 0 }); await t.send({ cmd: 'debug-snap', seq: 4, core: 0 });
    expect(t.m.log.filter((l) => l.startsWith('snap')).length).toBe(a);
    await t.send({ cmd: 'debug-snap', seq: 6, core: 0 }); expect(t.m.log.filter((l) => l.startsWith('snap')).length).toBe(a + 1);
  });
});
