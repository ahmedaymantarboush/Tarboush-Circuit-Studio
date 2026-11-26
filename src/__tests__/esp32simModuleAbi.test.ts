// @vitest-environment node
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { inspectEngineModule, inspectEngineBytes, REQUIRED_EXPORTS, ALLOWED_IMPORTS } from '../simulation/esp32sim/moduleAbi';
import { createWasmEmulator } from '../simulation/esp32sim/wasmEmu';
import { createJitHost } from '../simulation/esp32sim/jitHost';

const EMPTY = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0]);
const real = path.join(__dirname, '../../desktop/vendor/esp32sim/esp32sim.wasm');

const u = (n: number): number[] => { const o: number[] = []; do { let b = n & 127; n >>>= 7; if (n) b |= 128; o.push(b); } while (n); return o; };
const sec = (id: number, body: number[]) => [id, ...u(body.length), ...body];
const str = (x: string) => [...u(x.length), ...[...x].map((c) => c.charCodeAt(0))];
/** Builds a module that exports every required name. kinds[name] picks function(0)/table(1)/memory(2); memPages sets the memory minimum. */
function fake(kinds: Record<string, number> = {}, memPages = 1, withMem = true): Uint8Array {
  const names = [...REQUIRED_EXPORTS];
  const fnCount = names.length; // one no-op function per name; indices 0..fnCount-1
  const exp = names.map((n, i) => {
    const k = kinds[n] ?? (n === 'memory' ? 2 : n === '__indirect_function_table' ? 1 : 0);
    return [...str(n), k, ...u(k === 0 ? i : 0)];
  });
  const body = [
    ...sec(1, [1, 0x60, 0, 0]),
    ...sec(3, [...u(fnCount), ...names.map(() => 0)]),
    ...sec(4, [1, 0x70, 0, 1]),
    ...(withMem ? sec(5, [1, 0, ...u(memPages)]) : []),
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
  it.skipIf(!fs.existsSync(real))('accepts the pinned engine and reports that no memory maximum is declared (so no memory cap is claimed)', () => {
    const r = inspectEngineModule(new Uint8Array(fs.readFileSync(real)));
    expect(r.memory.minPages).toBeGreaterThan(0);
    expect(r.memory.maxPages).toBeNull();
    expect(r.memoryCapEnforceable).toBe(false);
  });
  it.skipIf(!fs.existsSync(real))('createWasmEmulator refuses an unvalidated module without instantiating it', async () => {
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
  it.skipIf(!fs.existsSync(real))('agrees with the compiling check on the pinned engine', () => {
    const b = new Uint8Array(fs.readFileSync(real));
    expect(inspectEngineBytes(b)).toEqual(inspectEngineModule(b));
  });
});
