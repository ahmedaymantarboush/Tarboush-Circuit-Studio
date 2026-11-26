// @vitest-environment node
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createJitHost } from '../simulation/esp32sim/jitHost';
import { createPinWorkerHandler, type WorkerMsgOut } from '../simulation/esp32sim/workerCore';
import { installEsp32simWorker } from '../simulation/esp32sim/workerEntry';
import { AsyncEsp32Runner } from '../simulation/esp32sim/asyncRunner';
import { EMU_TEXT } from '../components/EmulationBadge';

/** () -> () module importing env.memory and env.table and exporting run; the shape the engine's JIT emits. */
const GOOD = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 4, 1, 96, 0, 0, 2, 29, 2, 3, 101, 110, 118, 6, 109, 101, 109, 111, 114, 121, 2, 0, 1, 3, 101, 110, 118, 5, 116, 97, 98, 108, 101, 1, 112, 0, 1, 3, 2, 1, 0, 7, 7, 1, 3, 114, 117, 110, 0, 0, 10, 4, 1, 2, 0, 11]);

function fakeExports() {
  const memory = new WebAssembly.Memory({ initial: 1 });
  const table = new WebAssembly.Table({ element: 'anyfunc', initial: 1 });
  return { memory, __indirect_function_table: table };
}

describe('vendored JIT host (same behaviour as the pinned jit.mjs)', () => {
  it('compiles a guest block into the table, releases it, and reuses the slot', () => {
    const w = fakeExports(); const h = createJitHost(() => w);
    new Uint8Array(w.memory.buffer).set(GOOD, 100);
    const slot = (h.imports.host_jit_compile as (p: number, n: number) => number)(100, GOOD.length);
    expect(slot).toBe(1);
    expect(typeof w.__indirect_function_table.get(slot)).toBe('function');
    expect(h.stats.compiled).toBe(1); expect(h.stats.liveBytes).toBe(GOOD.length);
    (h.imports.host_jit_release as (s: number) => void)(slot);
    expect(w.__indirect_function_table.get(slot)).toBeNull();
    expect(h.stats.released).toBe(1); expect(h.stats.liveBytes).toBe(0);
    expect((h.imports.host_jit_compile as (p: number, n: number) => number)(100, GOOD.length)).toBe(slot); // free list reuse
  });
  it('invalid bytes: returns 0 (interpret the block), counts a failure, does not throw', () => {
    const w = fakeExports(); const h = createJitHost(() => w);
    new Uint8Array(w.memory.buffer).set([1, 2, 3, 4], 0);
    const warn = console.warn; console.warn = () => undefined;
    try { expect((h.imports.host_jit_compile as (p: number, n: number) => number)(0, 4)).toBe(0); } finally { console.warn = warn; }
    expect(h.stats.failed).toBe(1);
  });
  it('a guest module may only import env.memory and env.table: any other import fails to link and returns 0', () => {
    const w = fakeExports(); const h = createJitHost(() => w);
    // same module but the first import renamed (env.memory -> env.memorx)
    const bad = GOOD.slice(); const i = bad.findIndex((_, k) => String.fromCharCode(...bad.slice(k, k + 6)) === 'memory'); bad[i + 5] = 'x'.charCodeAt(0);
    new Uint8Array(w.memory.buffer).set(bad, 0);
    const warn = console.warn; console.warn = () => undefined;
    try { expect((h.imports.host_jit_compile as (p: number, n: number) => number)(0, bad.length)).toBe(0); } finally { console.warn = warn; }
  });
  it('releasing an unknown slot is a no-op', () => {
    const w = fakeExports(); const h = createJitHost(() => w);
    expect(() => (h.imports.host_jit_release as (s: number) => void)(99)).not.toThrow();
    expect(h.stats.released).toBe(0);
  });
  const vendored = path.join(__dirname, '../../desktop/vendor/esp32sim/jit.mjs');
  it.skipIf(!fs.existsSync(vendored))('parity: the pinned jit.mjs and the vendored copy give the same results on the same inputs', async () => {
    const pinned = (await import(/* @vite-ignore */ vendored)).createJitHost;
    const run = (make: typeof createJitHost) => {
      const w = fakeExports(); const h = make(() => w);
      new Uint8Array(w.memory.buffer).set(GOOD, 10); new Uint8Array(w.memory.buffer).set([9, 9], 200);
      const warn = console.warn; console.warn = () => undefined;
      try {
        const out = [
          (h.imports.host_jit_compile as any)(10, GOOD.length), (h.imports.host_jit_compile as any)(200, 2), (h.imports.host_jit_compile as any)(10, GOOD.length),
        ];
        (h.imports.host_jit_release as any)(out[0]); out.push((h.imports.host_jit_compile as any)(10, GOOD.length));
        const s = h.stats; return { out, compiled: s.compiled, failed: s.failed, released: s.released, bytes: s.bytes, liveBytes: s.liveBytes, peakModules: s.peakModules };
      } finally { console.warn = warn; }
    };
    expect(run(createJitHost)).toEqual(run(pinned));
  });
});

describe('worker entry', () => {
  const mkScope = () => { const posted: WorkerMsgOut[] = []; const scope: any = { onmessage: null, postMessage: (m: WorkerMsgOut) => posted.push(m) }; return { scope, posted }; };
  it('init passes the wasm bytes to the emulator factory and answers ready', async () => {
    const { scope, posted } = mkScope(); let got: any = null;
    const emu: any = { loadApp() {}, boot() {}, run() {}, cycles: () => 0 };
    installEsp32simWorker(scope, { createEmu: async (o: any) => { got = o; return emu; }, handler: undefined });
    await scope.onmessage({ data: { cmd: 'init', board: 'esp32c3', boardId: 'b', app: new Uint8Array([1]), outputPins: [], inputPins: [], wasm: new Uint8Array([0, 97, 115, 109]) } });
    expect(got.wasm).toBeInstanceOf(Uint8Array);
    expect([...got.wasm]).toEqual([0, 97, 115, 109]);
  });
  it('init without wasm bytes is an error message, and nothing boots', async () => {
    const { scope, posted } = mkScope(); let created = 0;
    installEsp32simWorker(scope, { createEmu: async () => { created++; return {} as any; }, handler: undefined });
    await scope.onmessage({ data: { cmd: 'init', board: 'esp32c3', boardId: 'b', app: new Uint8Array([1]), outputPins: [], inputPins: [] } });
    expect(created).toBe(0);
    expect(posted.some((m) => m.t === 'error' && /wasm/i.test(m.message))).toBe(true);
  });
  it('a message that is not an object with a known cmd is ignored and never throws', async () => {
    const { scope, posted } = mkScope();
    installEsp32simWorker(scope, { createEmu: async () => ({}) as any, handler: undefined });
    for (const bad of [null, 5, 'x', {}, { data: null }, { data: { cmd: 'eval', code: '1' } }]) await expect(scope.onmessage(bad)).resolves.toBeUndefined();
    expect(posted).toHaveLength(0);
  });
  it('the async runner sends the wasm bytes in init', () => {
    const sent: any[] = [];
    const port: any = { postMessage: (m: any) => sent.push(m), onmessage: null, onerror: null };
    new AsyncEsp32Runner({ port, boardId: 'b', board: 'esp32c3', app: new Uint8Array([1]), wasm: new Uint8Array([7]) });
    expect([...sent[0].wasm]).toEqual([7]);
  });
});

describe('esp32sim level wording', () => {
  it('has its own generic-model level: not "Real chip", honest tip, in EN and AR', () => {
    for (const lang of ['EN', 'AR'] as const) {
      const t = (EMU_TEXT as any)[lang].modeled;
      expect(t.label.length).toBeGreaterThan(2);
      expect(t.label).not.toBe(EMU_TEXT[lang].emulated.label);
    }
    expect((EMU_TEXT as any).EN.modeled.label).toMatch(/model/i);
    expect((EMU_TEXT as any).EN.modeled.tip).toMatch(/not (cycle-exact|measured|the real)/i);
    expect((EMU_TEXT as any).AR.modeled.tip).toMatch(/[\u0600-\u06FF]/);
  });
  it('the worker runner reports level "modeled", never "emulated"', () => {
    const port: any = { postMessage() {}, onmessage: null, onerror: null };
    const r = new AsyncEsp32Runner({ port, boardId: 'b', board: 'esp32c3', app: new Uint8Array([1]), wasm: new Uint8Array([7]) });
    const m = (r as any).getMonitor();
    expect(m.level).toBe('modeled');
    expect(m.engine).toMatch(/esp32sim/i);
  });
});

describe('the generic-model tip says it has not been checked on a real desktop yet', () => {
  it('EN and AR both state it, until a person runs docs/notes/esp32sim-manual-test-plan.md', () => {
    expect((EMU_TEXT as any).EN.modeled.tip).toMatch(/not (yet )?(been )?(checked|verified|tested) on a real desktop/i);
    expect((EMU_TEXT as any).AR.modeled.tip).toMatch(/لسه (متجربش|ماتجربش|مش متجرب)/);
  });
});
