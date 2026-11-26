// @vitest-environment node
// Requester and worker handler wired together through an in-memory channel (no real timers, no wasm).
import { describe, expect, it } from 'vitest';
import { createDebugLink } from '../simulation/esp32sim/debugLink';
import { createPinWorkerHandler, type WorkerMsgOut } from '../simulation/esp32sim/workerCore';
import { buildWasmEmulator, type Exports } from '../simulation/esp32sim/wasmEmu';

const INIT = { cmd: 'init', board: 'none', boardId: 'b', app: new Uint8Array(4), outputPins: [], inputPins: [] } as never;
function emu(o: { regs?: Array<[string, number]>; withDebug?: boolean } = {}) {
  const memory = new WebAssembly.Memory({ initial: 1 }); const bytes = new Uint8Array(memory.buffer);
  const regs = o.regs ?? [['a0', 1], ['a1', 0x3fc90000], ['ps', 0x1f]]; const ptrs: number[] = []; let cyc = 0; let bump = 2048;
  const x: Record<string, unknown> = {
    memory, esp32sim_alloc: (n: number) => { const p = bump; bump += n + 8; return p; }, esp32sim_free: () => 0, esp32sim_new: () => 7, esp32sim_delete: () => 0, esp32sim_set_jit: () => 0,
    esp32sim_cpu_hz: () => 1000, esp32sim_cycles: () => cyc, esp32sim_load: () => 0, esp32sim_boot: () => 0, esp32sim_run: (_e: number, n: number) => { cyc += n; return 0; },
    esp32sim_gpio_observe: () => 0, esp32sim_gpio_events_take: () => 0, esp32sim_gpio_events_ptr: () => 64, esp32sim_gpio_set_input: () => 0, esp32sim_gpio_state: () => 19, esp32sim_gpio_pwm_duty: () => -1, esp32sim_gpio_pwm_hz: () => 0,
  };
  if (o.withDebug !== false) Object.assign(x, {
    esp32sim_core_count: () => 2, esp32sim_pc: (_e: number, c: number) => 0x40000400 + c,
    esp32sim_regs_take: () => { ptrs.length = 0; regs.forEach(([n]) => { const p = bump; bump += 32; for (let i = 0; i < n.length; i++) bytes[p + i] = n.charCodeAt(i); ptrs.push(p); }); return regs.length; },
    esp32sim_regs_name_ptr: (_e: number, i: number) => ptrs[i] ?? 0, esp32sim_regs_name_len: (_e: number, i: number) => regs[i]?.[0].length ?? 0, esp32sim_regs_value: (_e: number, i: number) => regs[i]?.[1] ?? 0,
  });
  return buildWasmEmulator(x as unknown as Exports, { board: 'none' });
}
async function rig(o: Parameters<typeof emu>[0] = {}, drop: (m: unknown) => boolean = () => false) {
  const e = emu(o); const h = createPinWorkerHandler({ createEmu: async () => e as never });
  const timers: Array<() => void> = []; const toWorker: unknown[] = [];
  let link: ReturnType<typeof createDebugLink>;
  const post = (m: WorkerMsgOut) => { link.handleWorkerMessage(m); };
  link = createDebugLink({ postToWorker: (m) => { toWorker.push(m); if (!drop(m)) void h(m as never, post); }, setTimer: (fn) => { timers.push(fn); return timers.length; }, clearTimer: () => undefined, timeoutMs: 100, arch: 'xtensa', coreCount: 2 });
  await h(INIT, post);
  return { link, timers, toWorker, e };
}

describe('debug link: requester wired to the worker handler', () => {
  it('end to end: a request gets a checked snapshot with sp from a1', async () => {
    const r = await rig(); const res = await r.link.requester.request(0);
    expect(res.ok && res.snap.sp).toBe(0x3fc90000); expect(res.ok && res.snap.pc).toBe(0x40000400); expect(res.ok && res.snap.registers.ps).toBe(0x1f);
  });
  it('old wasm (no debug exports): unavailable, not a zero pc', async () => {
    const r = await rig({ withDebug: false }); expect(await r.link.requester.request(0)).toMatchObject({ ok: false });
  });
  it('a missing SP register is per-field unavailable while pc stays valid', async () => {
    const r = await rig({ regs: [['a0', 1]] }); const res = await r.link.requester.request(1);
    expect(res.ok && res.snap.unavailable).toEqual(['sp']); expect(res.ok && res.snap.sp).toBeUndefined(); expect(res.ok && res.snap.pc).toBe(0x40000401);
  });
  it('a hostile register name from the engine memory is refused by the app check, not shown', async () => {
    const r = await rig({ regs: [['A1', 1]] }); expect(await r.link.requester.request(0)).toMatchObject({ ok: false });
  });
  it('a worker that never answers gives unavailable at the timeout, and the next request is not confused by it', async () => {
    let dropFirst = true; const r = await rig({}, () => { const d = dropFirst; dropFirst = false; return d; });
    const p = r.link.requester.request(0); r.timers[0](); expect(await p).toEqual({ ok: false, reason: 'timeout' });
    expect((await r.link.requester.request(0)).ok).toBe(true);
  });
  it('messages that are not a debug reply are ignored by the link, and a debug reply with a bad seq is dropped', async () => {
    const r = await rig({}, () => true); const p = r.link.requester.request(0);
    r.link.handleWorkerMessage({ t: 'ready' } as never); r.link.handleWorkerMessage({ t: 'debug', seq: 999, core: 0, raw: null } as never); r.link.handleWorkerMessage(null as never); r.link.handleWorkerMessage('x' as never);
    r.timers[0](); expect(await p).toEqual({ ok: false, reason: 'timeout' });
  });
  it('the request the link sends is exactly {cmd, seq, core}', async () => {
    const r = await rig(); await r.link.requester.request(1); expect(r.toWorker).toEqual([{ cmd: 'debug-snap', seq: (r.toWorker[0] as { seq: number }).seq, core: 1 }]);
  });
  it('a message of another type that carries the right seq and a valid-looking raw is NOT taken as the reply', async () => {
    const r = await rig({}, () => true); const p = r.link.requester.request(0); const seq = (r.toWorker[0] as { seq: number }).seq;
    for (const t of ['serial', 'drives', 'ready', 'error', undefined]) r.link.handleWorkerMessage({ t, seq, core: 0, raw: { core: 0, arch: 'xtensa', pc: 1, regs: [['a1', 2]] } });
    r.timers[0](); expect(await p).toEqual({ ok: false, reason: 'timeout' });
  });
});
