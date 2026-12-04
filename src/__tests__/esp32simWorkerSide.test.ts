// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { itEngine } from './helpers/engineRequired';
import fs from 'node:fs';
import path from 'node:path';
import { createJitHost, jitBlockShapeError } from '../simulation/esp32sim/jitHost';
import { createPinWorkerHandler, type WorkerMsgOut } from '../simulation/esp32sim/workerCore';
import { installEsp32simWorker } from '../simulation/esp32sim/workerEntry';
import { AsyncEsp32Runner } from '../simulation/esp32sim/asyncRunner';
import { appImg } from './helpers/espImage';
import { EMU_TEXT } from '../components/EmulationBadge';

/** () -> () module importing env.memory and env.table and exporting run; the shape the engine's JIT emits. */
const GOOD = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 4, 1, 96, 0, 0, 2, 29, 2, 3, 101, 110, 118, 6, 109, 101, 109, 111, 114, 121, 2, 0, 1, 3, 101, 110, 118, 5, 116, 97, 98, 108, 101, 1, 112, 0, 1, 3, 2, 1, 0, 7, 7, 1, 3, 114, 117, 110, 0, 0, 10, 4, 1, 2, 0, 11]);

function fakeExports() {
  const memory = new WebAssembly.Memory({ initial: 1 });
  const table = new WebAssembly.Table({ element: 'anyfunc', initial: 1 });
  return { memory, __indirect_function_table: table };
}

describe('vendored JIT host (same results as the pinned jit.mjs on valid blocks; stricter on invalid ones, see the parity test)', () => {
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
    expect(h.stats.failed + h.stats.rejected).toBe(1); // refused by the shape check before compiling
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
  describe('bounds (added on top of the vendored behaviour; refusal returns 0 = interpret the block)', () => {
    const call = (h: ReturnType<typeof createJitHost>, p: number, n: number) => (h.imports.host_jit_compile as (p: number, n: number) => number)(p, n);
    const put = (w: ReturnType<typeof fakeExports>, b: Uint8Array) => new Uint8Array(w.memory.buffer).set(b, 100);
    const quiet = <T,>(f: () => T): T => { const warn = console.warn; console.warn = () => undefined; try { return f(); } finally { console.warn = warn; } };
    it('the real block shape passes the section check', () => { expect(jitBlockShapeError(GOOD)).toBeNull(); });
    it('refuses a block above maxBlockBytes without reading or compiling it', () => {
      const w = fakeExports(); const h = createJitHost(() => w, { maxBlockBytes: GOOD.length - 1 }); put(w, GOOD);
      expect(call(h, 100, GOOD.length)).toBe(0); expect(h.stats.refused).toBe(1); expect(h.stats.compiled).toBe(0);
      expect(w.__indirect_function_table.length).toBe(1);
    });
    it('live-module cap alone: refuses at the cap even when table growth is allowed; a release frees room that reuses the slot', () => {
      const w = fakeExports(); const h = createJitHost(() => w, { maxLiveModules: 3, maxTableGrowth: 1000 }); put(w, GOOD);
      expect([1, 2, 3].map(() => call(h, 100, GOOD.length))).toEqual([1, 2, 3]); expect(w.__indirect_function_table.length).toBe(4);
      expect(call(h, 100, GOOD.length)).toBe(0); expect(h.stats.refused).toBe(1); expect(w.__indirect_function_table.length).toBe(4);
      (h.imports.host_jit_release as (s: number) => void)(2);
      expect(call(h, 100, GOOD.length)).toBe(2); expect(w.__indirect_function_table.length).toBe(4);
    });
    it('table-growth cap alone: stops table.grow at baseline + cap even with live-module room, and churn never grows the table', () => {
      const w = fakeExports(); const h = createJitHost(() => w, { maxLiveModules: 1000, maxTableGrowth: 3 }); put(w, GOOD);
      expect([1, 2, 3].map(() => call(h, 100, GOOD.length))).toEqual([1, 2, 3]);
      expect(call(h, 100, GOOD.length)).toBe(0); expect(h.stats.refused).toBe(1); expect(w.__indirect_function_table.length).toBe(4);
      for (let i = 0; i < 50; i++) { (h.imports.host_jit_release as (s: number) => void)(2); expect(call(h, 100, GOOD.length)).toBe(2); }
      expect(w.__indirect_function_table.length).toBe(4);
    });
    it('table growth by someone else counts against the table cap', () => {
      const w = fakeExports(); const h = createJitHost(() => w, { maxLiveModules: 1000, maxTableGrowth: 3 }); put(w, GOOD);
      call(h, 100, GOOD.length); w.__indirect_function_table.grow(2); // 3 slots over baseline already
      expect(call(h, 100, GOOD.length)).toBe(0); expect(w.__indirect_function_table.length).toBe(4);
    });
    it('a reused slot is given back when installing into the table fails, so it is not lost', () => {
      const w = fakeExports(); const h = createJitHost(() => w); put(w, GOOD);
      const slot = call(h, 100, GOOD.length); (h.imports.host_jit_release as (s: number) => void)(slot);
      const realSet = w.__indirect_function_table.set.bind(w.__indirect_function_table); let fail = true;
      (w.__indirect_function_table as any).set = (i: number, v: unknown) => { if (fail && v) { fail = false; throw new Error('table full'); } return realSet(i, v as never); };
      expect(quiet(() => call(h, 100, GOOD.length))).toBe(0); expect(h.stats.failed).toBe(1);
      expect(call(h, 100, GOOD.length)).toBe(slot); expect(w.__indirect_function_table.length).toBe(2); // same slot, no growth
    });
    it('caps total live bytes', () => {
      const w = fakeExports(); const h = createJitHost(() => w, { maxLiveBytes: GOOD.length * 2 }); put(w, GOOD);
      expect(call(h, 100, GOOD.length)).toBe(1); expect(call(h, 100, GOOD.length)).toBe(2);
      expect(call(h, 100, GOOD.length)).toBe(0); expect(h.stats.refused).toBe(1);
      expect(h.stats.liveBytes).toBe(GOOD.length * 2);
    });
    it('refuses nonsense lengths and an out-of-memory pointer without throwing', () => {
      const w = fakeExports(); const h = createJitHost(() => w);
      for (const n of [0, -1, 1.5, NaN]) expect(call(h, 0, n)).toBe(0);
      expect(quiet(() => call(h, 70000, GOOD.length))).toBe(0);
    });
    it('requires exactly one export named run (a block exporting more, or another name, is rejected)', () => {
      const hex = Buffer.from(GOOD).toString('hex'); const exp = '07070103' + '72756e' + '0000'; // export section: 1 export "run" func 0
      expect(hex.includes(exp)).toBe(true);
      const variants: Array<[string, string]> = [
        ['two exports', '070b0203' + '72756e' + '0000' + '01780000'],
        ['wrong name', '0706010267' + '6f' + '0000'],
        ['non-function export', '0707010372' + '756e' + '0200'],
      ];
      for (const [label, repl] of variants) {
        const bad = Uint8Array.from(Buffer.from(hex.replace(exp, repl), 'hex'));
        const w = fakeExports(); const h = createJitHost(() => w); put(w, bad);
        expect(jitBlockShapeError(bad), label).toBeNull(); // sections are fine: only the export check can refuse it
        expect(quiet(() => call(h, 100, bad.length)), label).toBe(0);
        expect(h.stats.rejected, label).toBe(1);
      }
    });
    // Insert the section at its LEGAL position (before the first section with a larger id; id 0 right after the header), so the
    // order check passes and only the allow-list can refuse it.
    const withSection = (id: number, body: number[]) => {
      const b = Array.from(GOOD); let p = 8; let at = b.length;
      if (id === 0) at = 8;
      else while (p < b.length) { const sid = b[p]; let q = p + 1, size = 0, sh = 0, c: number; do { c = b[q++]; size += (c & 127) * 2 ** sh; sh += 7; } while (c & 128); if (sid > id) { at = p; break; } p = q + size; }
      b.splice(at, 0, id, body.length, ...body); return new Uint8Array(b);
    };
    it('rejects a block that defines its own memory (a huge minimum would allocate at instantiation), table, global, start, data count, data or custom section, each in its legal position', () => {
      for (const [id, body] of [[5, [1, 0, 255, 255, 3]], [4, [1, 0x70, 0, 1]], [6, [0]], [8, [0]], [12, [0]], [11, [0]], [0, [1, 97]]] as Array<[number, number[]]>) {
        const bad = withSection(id, body);
        const w = fakeExports(); const h = createJitHost(() => w); put(w, bad);
        // legal position: the same bytes with the allow-list question removed would pass the order check, so this is the allow-list speaking
        expect(jitBlockShapeError(bad), `section ${id}`).toBe(`section ${id} is not allowed in a JIT block`);
        expect(quiet(() => call(h, 100, bad.length)), `section ${id}`).toBe(0);
        expect(h.stats.rejected, `section ${id}`).toBe(1); expect(h.stats.compiled, `section ${id}`).toBe(0);
      }
    });
    it('rejects out-of-order, repeated and truncated sections', () => {
      const dup = new Uint8Array([...GOOD, ...GOOD.slice(8, 14)]);
      expect(jitBlockShapeError(dup)).toMatch(/order|repeated/);
      expect(jitBlockShapeError(GOOD.slice(0, GOOD.length - 2))).toMatch(/past the end/);
      expect(jitBlockShapeError(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 0x80]))).toMatch(/bad section size/);
      expect(jitBlockShapeError(new Uint8Array([1, 2, 3]))).toMatch(/not a wasm/);
    });
  });
  // ESP32SIM_DEST: see engineRequiredRuntime.test.ts (hidden-engine control); the gate scrubs it
  const vendored = path.join(process.env.ESP32SIM_DEST || path.join(__dirname, '../../desktop/vendor/esp32sim'), 'jit.mjs');
  itEngine('esp32simWorkerSide (vendored jit.mjs)', fs.existsSync(vendored), `${vendored} (desktop/vendor/esp32sim/jit.mjs)`, 'Run: npm run esp32sim:fetch')('parity: same slots and totals as the pinned jit.mjs; an invalid block counts as failed upstream and as rejected here', async () => {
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
        const s = h.stats; const bad = s.failed + ((s as any).rejected ?? 0) + ((s as any).refused ?? 0); return { out, compiled: s.compiled, failedOrRejectedOrRefused: bad, released: s.released, bytes: s.bytes, liveBytes: s.liveBytes, peakModules: s.peakModules };
      } finally { console.warn = warn; }
    };
    const mine = run(createJitHost), up = run(pinned);
    // Upstream counts every refusal as `failed`; the vendored host splits it. The projection sums the three.
    expect(mine).toEqual(up);
    expect(mine.failedOrRejectedOrRefused).toBe(1);
    // The intentional difference, asserted on its own: the invalid input is `rejected` here, `failed` upstream, never silent.
    const w = fakeExports(); const h = createJitHost(() => w); const warn = console.warn; console.warn = () => undefined;
    try { new Uint8Array(w.memory.buffer).set([9, 9], 200); expect((h.imports.host_jit_compile as any)(200, 2)).toBe(0); } finally { console.warn = warn; }
    expect(h.stats.rejected).toBe(1); expect(h.stats.failed).toBe(0);
  });
});

describe('worker entry', () => {
  const mkScope = () => { const posted: WorkerMsgOut[] = []; const scope: any = { onmessage: null, postMessage: (m: WorkerMsgOut) => posted.push(m) }; return { scope, posted }; };
  it('init passes the wasm bytes to the emulator factory and answers ready', async () => {
    const { scope, posted } = mkScope(); let got: any = null;
    const emu: any = { loadApp() {}, boot() {}, run() {}, cycles: () => 0 };
    installEsp32simWorker(scope, { createEmu: async (o: any) => { got = o; return emu; }, handler: undefined });
    await scope.onmessage({ data: { cmd: 'init', kind: 'esp32-c3', board: 'esp32c3', boardId: 'b', app: appImg(5), outputPins: [], inputPins: [], wasm: new Uint8Array([0, 97, 115, 109]) } });
    expect(got.wasm).toBeInstanceOf(Uint8Array);
    expect([...got.wasm]).toEqual([0, 97, 115, 109]);
  });
  it('init without wasm bytes is an error message, and nothing boots', async () => {
    const { scope, posted } = mkScope(); let created = 0;
    installEsp32simWorker(scope, { createEmu: async () => { created++; return {} as any; }, handler: undefined });
    await scope.onmessage({ data: { cmd: 'init', kind: 'esp32-c3', board: 'esp32c3', boardId: 'b', app: appImg(5), outputPins: [], inputPins: [] } });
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
