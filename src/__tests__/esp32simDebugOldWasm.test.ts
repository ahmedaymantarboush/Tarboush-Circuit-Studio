// @vitest-environment node
// The REAL pinned engine (b27f72a), which has none of the six debug exports: the app must say "unavailable", never a valid zero.
// Needs ESP32SIM_OLD_WASM = path to a kept copy of that module, OUTSIDE the repo. Without it this SKIPS LOUDLY. A file whose sha-256
// is not the pinned one FAILS (a wrong or newer module must not silently stand in for the old one).
import { describe, expect, it } from 'vitest';
import { readPinnedWasm } from './helpers/pinnedWasm';
// @ts-expect-error plain mjs helper
import { setMemoryMax } from '../../scripts/wasm-limits.mjs';
import { MEMORY_MAX_PAGES_CEILING } from '../simulation/esp32sim/moduleAbi';
import { createWasmEmulator } from '../simulation/esp32sim/wasmEmu';
import { createJitHost } from '../simulation/esp32sim/jitHost';
import { DEBUG_EXPORTS } from '../simulation/esp32sim/debugFeature';

const PINNED_SHA256 = '96a9c525dfb01db3d7ecec6e36797bafadfa59a348e146b0887223a240077df6'; // esp32sim b27f72a + the local gpio patch, built wasm
const path = process.env.ESP32SIM_OLD_WASM;
if (!path) console.warn('SKIPPED LOUDLY: ESP32SIM_OLD_WASM is not set, so the old-wasm debug test did NOT run');

describe.skipIf(!path)('old pinned wasm has no debug exports', () => {
  it('a file that is not the pinned module is refused by the shared reader before any WebAssembly call', () => {
    expect(() => readPinnedWasm(path!, '0'.repeat(64))).toThrow(/sha-256 mismatch/);
    expect(readPinnedWasm(path!, PINNED_SHA256).length).toBeGreaterThan(1000);
  });
  it('none of the six exports exist, the wrapper says unavailable for every core, and it never returns a zero pc', async () => {
    const bytes = readPinnedWasm(path!, PINNED_SHA256); // hash checked here, before Module or instantiate
    const mod = new WebAssembly.Module(bytes);
    const have = new Set(WebAssembly.Module.exports(mod).map((e) => e.name));
    for (const n of DEBUG_EXPORTS) expect(have.has(n), n).toBe(false);
    // the installer writes the declared memory maximum into the module (scripts/wasm-limits.mjs); do the same here, in memory only
    const limited = setMemoryMax(bytes, MEMORY_MAX_PAGES_CEILING) as Uint8Array<ArrayBuffer>;
    const emu = await createWasmEmulator({ wasmBytes: limited, createJitHost: createJitHost as never, board: 'esp32c3', useJit: false });
    expect(emu.debugAvailable()).toBe(false);
    for (const core of [0, 1, 2, -1]) expect(emu.debugSnapshot(core)).toBeUndefined();
    expect(emu.poisoned()).toBe(false);
    emu.dispose?.();
  });
});
