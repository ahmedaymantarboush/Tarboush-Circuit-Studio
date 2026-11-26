import { afterEach, describe, expect, it } from 'vitest';
import { activateEsp32sim, C3_PINS } from '../simulation/esp32sim/register';
import { getEsp32simFactory, getEsp32simStatus, registerEsp32simFactory, setEsp32simStatus } from '../simulation/esp32sim/engineSelect';
import { WorkerSlots } from '../simulation/esp32sim/workerPool';
import { REQUIRED_EXPORTS } from '../simulation/esp32sim/moduleAbi';

afterEach(() => { registerEsp32simFactory(null); setEsp32simStatus({ installed: false }); });

const u = (n: number): number[] => { const o: number[] = []; do { let b = n & 127; n >>>= 7; if (n) b |= 128; o.push(b); } while (n); return o; };
const sec = (id: number, body: number[]) => [id, ...u(body.length), ...body];
const str = (x: string) => [...u(x.length), ...[...x].map((c) => c.charCodeAt(0))];
function goodWasm(): Uint8Array {
  const names = [...REQUIRED_EXPORTS];
  const exp = names.map((n, i) => { const k = n === 'memory' ? 2 : n === '__indirect_function_table' ? 1 : 0; return [...str(n), k, ...u(k === 0 ? i : 0)]; });
  return new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, ...sec(1, [1, 0x60, 0, 0]), ...sec(3, [...u(names.length), ...names.map(() => 0)]), ...sec(4, [1, 0x70, 0, 1]), ...sec(5, [1, 0, 1]), ...sec(7, [...u(names.length), ...exp.flat()]), ...sec(10, [...u(names.length), ...names.flatMap(() => [2, 0, 0x0b])])]);
}
const ok = (data: unknown) => ({ ok: true, data });
const deps = (over: Record<string, unknown> = {}) => ({
  api: { status: async () => ok({ installed: true, commit: 'abc', license: 'MIT', accuracyLabel: 'generic-model' }), engine: async () => ok({ wasm: goodWasm() }) },
  slots: new WorkerSlots(4), createPort: () => ({ postMessage() {}, onmessage: null, onerror: null }) as never,
  createFallback: () => { throw new Error('unused'); }, ...over,
}) as never;

describe('activation of the esp32sim runtime (probe once, register only when installed and valid)', () => {
  it('installed and valid: sets the status and registers the factory', async () => {
    expect(await activateEsp32sim(deps())).toBe('active');
    expect(getEsp32simStatus().installed).toBe(true); expect(getEsp32simFactory()).not.toBeNull();
  });
  it('no desktop bridge (browser): nothing is set or registered', async () => {
    expect(await activateEsp32sim(deps({ api: undefined }))).toBe('unavailable');
    expect(getEsp32simStatus().installed).toBe(false); expect(getEsp32simFactory()).toBeNull();
  });
  it('not installed: status stays not installed and no factory', async () => {
    expect(await activateEsp32sim(deps({ api: { status: async () => ok({ installed: false }), engine: async () => { throw new Error('must not be called'); } } }))).toBe('unavailable');
    expect(getEsp32simFactory()).toBeNull(); expect(getEsp32simStatus().installed).toBe(false);
  });
  it('status call failing or answering not-ok: unavailable, never throws', async () => {
    expect(await activateEsp32sim(deps({ api: { status: async () => { throw new Error('ipc'); }, engine: async () => ok({}) } }))).toBe('unavailable');
    expect(await activateEsp32sim(deps({ api: { status: async () => ({ ok: false, error: { message: 'x' } }), engine: async () => ok({}) } }))).toBe('unavailable');
    expect(getEsp32simFactory()).toBeNull();
  });
  it('engine bytes refused (ipc error, wrong type, empty, oversize, fails the ABI check): status is cleared, no factory', async () => {
    const st = async () => ok({ installed: true, accuracyLabel: 'generic-model' });
    for (const engine of [async () => ({ ok: false, error: { message: 'hash' } }), async () => ok({ wasm: 'abc' }), async () => ok({ wasm: new Uint8Array(0) }), async () => ok({ wasm: new Uint8Array(17 * 1024 * 1024) }), async () => ok({ wasm: new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0]) }), async () => { throw new Error('boom'); }]) {
      expect(await activateEsp32sim(deps({ api: { status: st, engine } }))).toBe('refused');
      expect(getEsp32simStatus().installed).toBe(false); expect(getEsp32simFactory()).toBeNull();
    }
  });
  it('the registered factory falls back (never throws) when the worker cannot be created, and holds no slot afterwards', async () => {
    const slots = new WorkerSlots(1); let fb = 0;
    await activateEsp32sim(deps({ slots, createPort: () => { throw new Error('Worker is not defined'); }, createFallback: () => { fb++; return { engineName: 'f', step() {}, getPinDrives: () => ({}), getDebugSnapshot: () => ({}), dispose() {} } as never; } }));
    expect(slots.live()).toBe(0);
    expect(C3_PINS.length).toBe(22); expect(Math.max(...C3_PINS)).toBe(21);
    expect(fb).toBe(0);
  });
  it('activation is idempotent: a second call does not replace the status or stack a second factory', async () => {
    await activateEsp32sim(deps()); const f = getEsp32simFactory();
    expect(await activateEsp32sim(deps())).toBe('active');
    expect(getEsp32simFactory()).toBe(f);
  });
});

describe('startup wiring', () => {
  it('without a desktop bridge, startEsp32sim registers nothing', async () => {
    const { startEsp32sim } = await import('../simulation/esp32sim/startup');
    await startEsp32sim();
    expect(getEsp32simFactory()).toBeNull(); expect(getEsp32simStatus().installed).toBe(false);
  });
});
