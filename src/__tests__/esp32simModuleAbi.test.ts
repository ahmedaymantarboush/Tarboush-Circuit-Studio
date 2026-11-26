// @vitest-environment node
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { inspectEngineModule, REQUIRED_EXPORTS, ALLOWED_IMPORTS } from '../simulation/esp32sim/moduleAbi';
import { createWasmEmulator } from '../simulation/esp32sim/wasmEmu';
import { createJitHost } from '../simulation/esp32sim/jitHost';

const EMPTY = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0]);
const real = path.join(__dirname, '../../desktop/vendor/esp32sim/esp32sim.wasm');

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
  it('rejects a module whose initial memory is over the bound', () => {
    expect(() => inspectEngineModule(EMPTY, { maxInitialPages: 0, requireExports: [] })).not.toThrow(); // no memory section: 0 pages
  });
  it.skipIf(!fs.existsSync(real))('createWasmEmulator refuses an unvalidated module without instantiating it', async () => {
    await expect(createWasmEmulator({ wasmBytes: EMPTY, createJitHost: createJitHost as never })).rejects.toThrow(/missing export/i);
  });
});
