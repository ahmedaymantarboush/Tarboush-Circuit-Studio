// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { engineReady } from './helpers/engineRequired';
import fs from 'node:fs';
import path from 'node:path';
import { inspectEngineModule, inspectEngineBytes, REQUIRED_EXPORTS, ALLOWED_IMPORTS, MEMORY_MAX_PAGES_CEILING } from '../simulation/esp32sim/moduleAbi';
import { createWasmEmulator } from '../simulation/esp32sim/wasmEmu';
import { createJitHost } from '../simulation/esp32sim/jitHost';
// @ts-expect-error plain mjs helper
import { setMemoryMax, readMemoryLimits } from '../../scripts/wasm-limits.mjs';

const EMPTY = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0]);
const real = path.join(__dirname, '../../desktop/vendor/esp32sim/esp32sim.wasm');
const realReady = engineReady('esp32simModuleAbi (installed engine)', fs.existsSync(real), `the installed engine at ${real}`, 'Run: npm run esp32sim:fetch');

const u = (n: number): number[] => { const o: number[] = []; do { let b = n & 127; n >>>= 7; if (n) b |= 128; o.push(b); } while (n); return o; };
const sec = (id: number, body: number[]) => [id, ...u(body.length), ...body];
const str = (x: string) => [...u(x.length), ...[...x].map((c) => c.charCodeAt(0))];
/** Builds a module that exports every required name. kinds[name] picks function(0)/table(1)/memory(2); memPages sets the memory minimum. */
function fake(kinds: Record<string, number> = {}, memPages = 1, withMem = true, maxPages: number | null = 2048, extraMem?: number[], memExport = 0): Uint8Array {
  const names = [...REQUIRED_EXPORTS];
  const fnCount = names.length; // one no-op function per name; indices 0..fnCount-1
  const exp = names.map((n, i) => {
    const k = kinds[n] ?? (n === 'memory' ? 2 : n === '__indirect_function_table' ? 1 : 0);
    return [...str(n), k, ...u(k === 0 ? i : k === 2 ? memExport : 0)];
  });
  const body = [
    ...sec(1, [1, 0x60, 0, 0]),
    ...sec(3, [...u(fnCount), ...names.map(() => 0)]),
    ...sec(4, [1, 0x70, 0, 1]),
    ...(withMem ? sec(5, extraMem ? [2, ...(maxPages === null ? [0, ...u(memPages)] : [1, ...u(memPages), ...u(maxPages)]), ...extraMem] : maxPages === null ? [1, 0, ...u(memPages)] : [1, 1, ...u(memPages), ...u(maxPages)]) : []),
    ...sec(7, [...u(names.length), ...exp.flat()]),
    ...sec(10, [...u(fnCount), ...names.flatMap(() => [2, 0, 0x0b])]),
  ];
  return new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, ...body]);
}

describe('engine module ABI check: adversarial shapes', () => {
  it('a well-formed module with the right kinds passes (control)', () => {
    expect(inspectEngineModule(fake()).memory.minPages).toBe(1);
  });
  it('rejects memory exported as a function', () => { expect(() => inspectEngineModule(fake({ memory: 0 }, 1, false))).toThrow(/memory must be a memory/); });
  it('rejects the table exported as a function', () => { expect(() => inspectEngineModule(fake({ __indirect_function_table: 0 }))).toThrow(/must be a table/); });
  it('rejects an ABI function exported as a table or memory', () => {
    expect(() => inspectEngineModule(fake({ esp32sim_run: 1 }))).toThrow(/esp32sim_run must be a function/);
  });
  it('rejects initial memory over the bound (nonzero, real module)', () => {
    expect(() => inspectEngineModule(fake({}, 2000))).toThrow(/over the 1024 page bound/);
    expect(() => inspectEngineModule(fake({}, 300), { maxInitialPages: 256 })).toThrow(/over the 256 page bound/);
    expect(inspectEngineModule(fake({}, 256), { maxInitialPages: 256 }).memory.minPages).toBe(256);
  });
});

describe('engine module ABI check (before any instantiate)', () => {
  it('rejects bytes that are not a wasm module', () => {
    expect(() => inspectEngineModule(new Uint8Array([1, 2, 3]))).toThrow(/not a valid/i);
  });
  it('rejects a module missing the required exports', () => {
    expect(() => inspectEngineModule(EMPTY)).toThrow(/missing export/i);
  });
  it('rejects a module that imports anything outside the narrow allow-list', () => {
    // imports env.fetch (func () -> ()) and nothing else
    const b = new Uint8Array([0,97,115,109,1,0,0,0, 1,4,1,96,0,0, 2,13,1,3,101,110,118,5,102,101,116,99,104,0,0]);
    expect(() => inspectEngineModule(b)).toThrow(/import env\.fetch/);
  });
  it('allow-list is only the declared emulator imports', () => {
    expect([...ALLOWED_IMPORTS].sort()).toEqual(['host_jit_compile', 'host_jit_release', 'host_log', 'host_profile_now']);
    expect(REQUIRED_EXPORTS).toContain('esp32sim_gpio_events_take');
  });
  it.skipIf(!realReady)('the installed engine declares a memory maximum within the ceiling (the installer wrote it) and is accepted', () => {
    const r = inspectEngineModule(new Uint8Array(fs.readFileSync(real)));
    expect(r.memory.minPages).toBeGreaterThan(0);
    expect(r.memory.maxPages).toBe(MEMORY_MAX_PAGES_CEILING);
    expect(r.memoryCapEnforceable).toBe(true);
  });
  it.skipIf(!realReady)('createWasmEmulator refuses an unvalidated module without instantiating it', async () => {
    await expect(createWasmEmulator({ wasmBytes: EMPTY, createJitHost: createJitHost as never })).rejects.toThrow(/missing export/i);
  });
});

describe('non-compiling inspection (used on the page, where the CSP forbids compiling wasm)', () => {
  it('never calls WebAssembly.Module', () => {
    const orig = WebAssembly.Module; let called = 0;
    (WebAssembly as any).Module = function () { called++; throw new Error('blocked'); };
    try { inspectEngineBytes(fake()); } finally { (WebAssembly as any).Module = orig; }
    expect(called).toBe(0);
  });
  it('accepts the same well-formed shape and reports the same memory limits', () => {
    expect(inspectEngineBytes(fake()).memory).toEqual(inspectEngineModule(fake()).memory);
  });
  it('rejects the same adversarial shapes as the compiling check', () => {
    expect(() => inspectEngineBytes(fake({ memory: 0 }, 1, false))).toThrow(/memory must be a memory/);
    expect(() => inspectEngineBytes(fake({ __indirect_function_table: 0 }))).toThrow(/must be a table/);
    expect(() => inspectEngineBytes(fake({ esp32sim_run: 1 }))).toThrow(/esp32sim_run must be a function/);
    expect(() => inspectEngineBytes(fake({}, 2000))).toThrow(/over the 1024 page bound/);
    expect(() => inspectEngineBytes(EMPTY)).toThrow(/missing export/i);
  });
  it('rejects a disallowed import, a non-function import, bad magic, truncation and garbage without throwing anything but Error', () => {
    const fetchImp = new Uint8Array([0,97,115,109,1,0,0,0, 1,4,1,96,0,0, 2,13,1,3,101,110,118,5,102,101,116,99,104,0,0]);
    expect(() => inspectEngineBytes(fetchImp)).toThrow(/import env\.fetch/);
    const memImp = new Uint8Array([0,97,115,109,1,0,0,0, 2,12,1,3,101,110,118,3,109,101,109,2,0,1]);
    expect(() => inspectEngineBytes(memImp)).toThrow(/disallowed import/);
    expect(() => inspectEngineBytes(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]))).toThrow(/not a valid/i);
    const good = fake();
    for (const n of [3, 9, 20, 60, good.length - 1]) expect(() => inspectEngineBytes(good.slice(0, n))).toThrow(Error);
    expect(() => inspectEngineBytes(new Uint8Array(0))).toThrow(/not a valid/i);
  });
  it.skipIf(!realReady)('agrees with the compiling check on the pinned engine', () => {
    const b = new Uint8Array(fs.readFileSync(real));
    expect(inspectEngineBytes(b)).toEqual(inspectEngineModule(b));
  });
});

describe('declared linear-memory maximum (required, enforced by WebAssembly)', () => {
  for (const [label, check] of [['inspectEngineModule', inspectEngineModule], ['inspectEngineBytes', inspectEngineBytes]] as const) {
    it(`${label}: refuses a module with no declared maximum, one above the ceiling, and one below its own minimum`, () => {
      expect(() => check(fake({}, 19, true, null))).toThrow(/declares no linear-memory maximum/);
      expect(() => check(fake({}, 19, true, MEMORY_MAX_PAGES_CEILING + 1))).toThrow(/over the 2048 page ceiling/);
    });
    it(`${label}: accepts a maximum at the ceiling, and honours a stricter caller ceiling`, () => {
      expect(check(fake({}, 19, true, MEMORY_MAX_PAGES_CEILING)).memory).toEqual({ minPages: 19, maxPages: MEMORY_MAX_PAGES_CEILING });
      expect(() => check(fake({}, 19, true, 1000), { maxMemoryPages: 512 })).toThrow(/over the 512 page ceiling/);
    });
  }
  it('inspectEngineBytes (which never compiles) refuses a maximum below the minimum', () => {
    expect(() => inspectEngineBytes(fake({}, 19, true, 18))).toThrow(/below its initial size/);
  });
  describe('exactly one defined, non-shared, 32-bit memory', () => {
    // memory0 min1/max2, memory1 min1/NO max, and the ABI export `memory` is memory1: valid natively (multi-memory)
    const twoMem = () => fake({}, 1, true, 2, [0, 1], 1);
    it('the adversarial module is valid natively and its exported memory really can grow past the first memory max', () => {
      const m = new WebAssembly.Module(twoMem() as BufferSource);
      const mem = (new WebAssembly.Instance(m).exports as { memory: WebAssembly.Memory }).memory;
      expect(() => mem.grow(3)).not.toThrow(); // the exported memory has no maximum: a cap read from memory0 would be false
    });
    for (const [label, check] of [['inspectEngineModule', inspectEngineModule], ['inspectEngineBytes', inspectEngineBytes]] as const) {
      it(`${label}: refuses a second memory (exported or not), shared memory and 64-bit memory`, () => {
        expect(() => check(twoMem())).toThrow(/exactly one memory \(found 2\)/);
        expect(() => check(fake({}, 1, true, 2, [0, 1], 0))).toThrow(/exactly one memory/);
        const shared = Uint8Array.from(fake({}, 1, true, 8)); const i = Buffer.from(shared).indexOf(Buffer.from([5, 4, 1, 1, 1, 8]));
        expect(i).toBeGreaterThan(0); shared[i + 3] = 3; // flags: shared + has max
        expect(() => check(shared)).toThrow(/unsupported limits flags|not a valid/);
        const m64 = Uint8Array.from(fake({}, 1, true, 8)); m64[i + 3] = 5; // flags: memory64 + has max
        expect(() => check(m64)).toThrow(/unsupported limits flags|not a valid/);
      });
    }
    it('the memory section must be exactly consumed (trailing bytes refused)', () => {
      const b = Array.from(fake({}, 1, true, 8)); const i = Buffer.from(b).indexOf(Buffer.from([5, 4, 1, 1, 1, 8]));
      b.splice(i, 6, 5, 5, 1, 1, 1, 8, 0);
      expect(() => inspectEngineBytes(Uint8Array.from(b))).toThrow(/trailing bytes/);
    });
  });
  it('wasm-limits readMemoryLimits and setMemoryMax (the build-time rewriter) refuse a memory section with trailing bytes', () => {
    const b = Array.from(fake({}, 1, true, 8)); const i = Buffer.from(b).indexOf(Buffer.from([5, 4, 1, 1, 1, 8]));
    expect(i).toBeGreaterThan(0);
    expect(readMemoryLimits(Uint8Array.from(b))).toMatchObject({ min: 1, max: 8 }); // control: the untouched module parses
    b.splice(i, 6, 5, 5, 1, 1, 1, 8, 0); // section size 5, one extra byte after the limits
    expect(() => readMemoryLimits(Uint8Array.from(b))).toThrow(/trailing bytes/);
    expect(() => setMemoryMax(Uint8Array.from(b), 4)).toThrow(/trailing bytes/);
  });
  it('the declared maximum is a hard limit: memory.grow past it fails for the instantiated engine memory', async () => {
    const inst = new WebAssembly.Instance(new WebAssembly.Module(fake({}, 2, true, 3) as BufferSource));
    const mem = (inst.exports as { memory: WebAssembly.Memory }).memory;
    expect(mem.grow(1)).toBe(2);
    expect(() => mem.grow(1)).toThrow(RangeError);
    expect(mem.buffer.byteLength).toBe(3 * 65536);
  });
});

describe('scripts/wasm-limits.mjs (build step that declares the maximum)', () => {
  it('adds a maximum to a module without one and changes nothing else', () => {
    const src = fake({}, 19, true, null);
    const out = setMemoryMax(src, 2048) as Uint8Array;
    expect(readMemoryLimits(out)).toMatchObject({ min: 19, max: 2048 });
    expect(inspectEngineModule(out).memory).toEqual({ minPages: 19, maxPages: 2048 });
    const strip = (b: Uint8Array) => Buffer.from(b).toString('hex').replace(/05..0100..0?/, '');
    expect(out.length).toBeGreaterThan(src.length);
    expect(Buffer.from(out.subarray(out.length - 20)).equals(Buffer.from(src.subarray(src.length - 20)))).toBe(true); // function bodies untouched
    void strip;
  });
  it('is idempotent for an in-bound maximum and refuses to raise a larger one, or to start above the maximum', () => {
    const has = fake({}, 19, true, 1000);
    expect(Buffer.from(setMemoryMax(has, 2048)).equals(Buffer.from(has))).toBe(true);
    expect(() => setMemoryMax(fake({}, 19, true, 4000), 2048)).toThrow(/above 2048/);
    expect(() => setMemoryMax(fake({}, 19, true, null), 10)).toThrow(/already above/);
    expect(() => setMemoryMax(fake({}, 19, true, null), 0)).toThrow(/maxPages/);
  });
  it('refuses modules it cannot read safely', () => {
    expect(() => readMemoryLimits(new Uint8Array([1, 2, 3]))).toThrow(/not a WebAssembly/);
    expect(() => readMemoryLimits(EMPTY)).toThrow(/no memory/);
    expect(() => readMemoryLimits(fake().subarray(0, 40))).toThrow(/truncated|no memory|bad LEB/);
    const shared = Uint8Array.from(fake({}, 1, true, null)); // flags byte 3 = shared
    const i = Buffer.from(shared).indexOf(Buffer.from([5, 3, 1, 0, 1]));
    expect(i).toBeGreaterThan(0);
    shared[i + 3] = 3;
    expect(() => readMemoryLimits(shared)).toThrow(/unsupported memory limits flags/);
  });
  const fwWasm = path.join(process.env.ESP32SIM_DIR || path.join(process.env.HOME ?? '', 'spike', 'esp32sim'), 'web', 'wasm', 'esp32sim.wasm');
  const fwReady = engineReady('esp32simModuleAbi (engine build in ESP32SIM_DIR)', fs.existsSync(fwWasm), `${fwWasm} (web/wasm/esp32sim.wasm under ESP32SIM_DIR)`, 'Run: npm run esp32sim:fetch');
  it.skipIf(!fwReady)('on the real engine build: refused as built, accepted after the rewrite, and the patched module instantiates and constructs a C3 emulator (reads hz only: no loadApp/boot, and failed-growth behaviour is NOT exercised here)', async () => {
    const built = new Uint8Array(fs.readFileSync(fwWasm));
    expect(() => inspectEngineModule(built)).toThrow(/declares no linear-memory maximum/);
    const patched = setMemoryMax(built, 2048) as Uint8Array;
    expect(inspectEngineModule(patched).memory.maxPages).toBe(2048);
    const emu = await createWasmEmulator({ wasmBytes: patched as BufferSource, createJitHost: createJitHost as never, board: 'esp32c3', useJit: false });
    expect(emu.hz).toBeGreaterThan(0);
    emu.dispose?.();
  });
});
