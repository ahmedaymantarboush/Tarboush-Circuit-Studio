import { describe, expect, it, afterEach } from 'vitest';
import { WorkerSlots, createWorkerRunnerFactory, MAX_WORKERS } from '../simulation/esp32sim/workerPool';
import { setEsp32simStatus } from '../simulation/esp32sim/engineSelect';
import { LIMITS } from '../simulation/esp32sim/workerEntry';
import { KIND_TUPLES } from '../simulation/esp32sim/engineKinds';
import { getBoardDefinition } from '../catalog/mcuCatalog';
import { mergedImage } from './helpers/mergedFixture';
import type { TcsBoard } from '../types/circuit';

afterEach(() => setEsp32simStatus({ installed: false }));

describe('worker slots: one per board, bounded total', () => {
  it('a board gets one slot; a second request for the same board is refused until released', () => {
    const s = new WorkerSlots(4);
    const a = s.acquire('b1'); expect(a).not.toBeNull();
    expect(s.acquire('b1')).toBeNull();
    a!(); expect(s.acquire('b1')).not.toBeNull();
  });
  it('the total is bounded: the slot after the limit is refused, and a release frees one', () => {
    const s = new WorkerSlots(2);
    const r1 = s.acquire('a'); s.acquire('b');
    expect(s.acquire('c')).toBeNull(); expect(s.live()).toBe(2);
    r1!(); expect(s.acquire('c')).not.toBeNull();
  });
  it('releasing twice does not free someone else\'s slot', () => {
    const s = new WorkerSlots(2);
    const a = s.acquire('a')!; a(); const again = s.acquire('a')!; a(); // stale release of the first holder
    expect(s.live()).toBe(1); expect(s.acquire('a')).toBeNull(); again();
    expect(s.live()).toBe(0);
  });
  it('the default bound is small and finite', () => { expect(MAX_WORKERS).toBeGreaterThan(0); expect(MAX_WORKERS).toBeLessThanOrEqual(8); expect(() => new WorkerSlots(0)).toThrow(); expect(() => new WorkerSlots(NaN)).toThrow(); });
});

describe('worker runner factory', () => {
  const def = getBoardDefinition('esp32-c3');
  const board = { id: 'b1', boardKind: 'esp32-c3' } as unknown as TcsBoard;
  const mk = (over: Record<string, unknown> = {}) => {
    const made: any[] = []; let workers = 0; const terminated: number[] = [];
    const deps: any = {
      slots: new WorkerSlots(1),
      getWasm: () => new Uint8Array([0, 97, 115, 109]),
      createPort: () => { workers++; return { postMessage() {}, onmessage: null, onerror: null, terminate: () => { terminated.push(workers); } }; },
      pinsFor: () => ({ outputPins: [2], inputPins: [3] }),
      ...over,
    };
    return { f: createWorkerRunnerFactory(deps), made, workers: () => workers, terminated, deps };
  };
  const app = new Uint8Array([1, 2, 3]);
  it('creates a runner on a held slot', () => {
    const t = mk(); const r = t.f(board, def, app);
    expect(r).not.toBeNull(); expect(t.workers()).toBe(1); expect(t.deps.slots.live()).toBe(1);
  });
  it('admits an S3 image up to its 8 MB flash and refuses larger; C3 keeps the 4 MB app cap', () => {
    const s3def = getBoardDefinition('esp32-s3');
    const s3board = { id: 's3b', boardKind: 'esp32-s3' } as unknown as TcsBoard;
    const ROM = new Uint8Array([0x7f, 0x45, 0x4c, 0x46, 1]);
    for (const len of [5 * 1024 * 1024, 8 * 1024 * 1024]) {
      expect(mk({ romFor: () => ROM }).f(s3board, s3def, mergedImage(KIND_TUPLES['esp32-s3'], { length: len }))).not.toBeNull();
    }
    expect(mk({ romFor: () => ROM }).f(s3board, s3def, new Uint8Array(8 * 1024 * 1024 + 1))).toBeNull();
    expect(mk().f(board, def, new Uint8Array(LIMITS.appBytes + 1))).toBeNull();
  });
  it('passes an optional serial sink through to the runner: validated worker chunks reach it in order', () => {
    const ports: { onmessage: ((m: unknown) => void) | null }[] = [];
    const t = mk({ createPort: () => { const p = { postMessage() {}, onmessage: null as ((m: unknown) => void) | null, onerror: null, terminate() {} }; ports.push(p); return p; } });
    const got: string[] = [];
    const r = t.f(board, def, app, (text: string) => got.push(text));
    expect(r).not.toBeNull();
    expect(ports[0].onmessage).not.toBeNull();
    ports[0].onmessage!({ t: 'serial', seq: 1, chunks: [{ src: 'uart0', data: 'a' }, { src: 'usb', data: 'b' }], dropped: 0 });
    expect(got).toEqual(['a', 'b']);
  });
  it('no wasm bytes: no worker is created and no slot is held (caller falls back)', () => {
    const t = mk({ getWasm: () => null }); expect(t.f(board, def, app)).toBeNull();
    expect(t.workers()).toBe(0); expect(t.deps.slots.live()).toBe(0);
  });
  it('over the cap or a second runner for the same board: null, and no extra worker is created', () => {
    const t = mk(); t.f(board, def, app);
    expect(t.f({ ...board, id: 'b2' } as TcsBoard, def, app)).toBeNull();
    expect(t.f(board, def, app)).toBeNull();
    expect(t.workers()).toBe(1);
  });
  it('disposing the runner terminates its worker and frees the slot', async () => {
    const t = mk(); const r = t.f(board, def, app)!;
    await (r as any).dispose();
    expect(t.terminated).toEqual([1]); expect(t.deps.slots.live()).toBe(0);
    expect(t.f(board, def, app)).not.toBeNull();
  });
  it('a worker that reports an error is terminated by the runner and its slot is freed at once', () => {
    let port: any;
    const t = mk({ createPort: () => (port = { postMessage() {}, onmessage: null, onerror: null, terminate() {} }) });
    t.f(board, def, app);
    expect(t.deps.slots.live()).toBe(1);
    port.onmessage({ data: { t: 'error', message: 'boom' } });
    expect(t.deps.slots.live()).toBe(0);
  });
  it('a native worker error event terminates the worker and frees the slot', () => {
    let port: any; let term = 0;
    const t = mk({ createPort: () => (port = { postMessage() {}, onmessage: null, onerror: null, terminate() { term++; } }) });
    const r: any = t.f(board, def, app)!;
    port.onerror(new Error('script load failed'));
    expect(term).toBe(1); expect(t.deps.slots.live()).toBe(0); expect(r.error()).not.toBeNull();
  });
  it('pinsFor throwing: no throw out of the factory, the worker is not created, no slot is held', () => {
    const t = mk({ pinsFor: () => { throw new Error('bad pins'); } });
    expect(() => t.f(board, def, app)).not.toThrow();
    expect(t.f(board, def, app)).toBeNull();
    expect(t.workers()).toBe(0); expect(t.deps.slots.live()).toBe(0);
  });
  it('getWasm throwing is also contained', () => {
    const t = mk({ getWasm: () => { throw new Error('ipc'); } });
    expect(t.f(board, def, app)).toBeNull(); expect(t.deps.slots.live()).toBe(0);
  });
  it('dispose twice is harmless', async () => {
    const t = mk(); const r: any = t.f(board, def, app)!;
    await r.dispose(); await r.dispose();
    expect(t.deps.slots.live()).toBe(0);
  });
  it('a port that cannot be created frees the slot and returns null', () => {
    const t = mk({ createPort: () => { throw new Error('Worker is not defined'); } });
    expect(t.f(board, def, app)).toBeNull(); expect(t.deps.slots.live()).toBe(0);
  });
  it('oversized app or wasm are refused before a worker exists', () => {
    const t = mk({ getWasm: () => new Uint8Array(17 * 1024 * 1024) });
    expect(t.f(board, def, app)).toBeNull();
    const t2 = mk(); expect(t2.f(board, def, new Uint8Array(4 * 1024 * 1024 + 1))).toBeNull(); expect(t2.workers()).toBe(0);
  });
});
