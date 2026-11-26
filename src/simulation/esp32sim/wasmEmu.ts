// Thin typed wrapper over the patched esp32sim WebAssembly module (engines/esp32sim/patches).
// Runs anywhere WebAssembly runs (Worker, Node). The module bytes and the JIT host factory are injected.
import type { BootableEmulator } from './workerCore';
import { inspectEngineModule } from './moduleAbi';
import type { PadState, PinEdge, PwmState } from './pinBridge';
import { createEngineGuard } from './engineGuard';

type Fn = (...a: number[]) => number;
export interface Exports {
  memory: WebAssembly.Memory;
  esp32sim_alloc(n: number): number;
  esp32sim_free(p: number, n: number): void;
  esp32sim_new(p: number, n: number, flashMb: number, psramMb: number): number;
  esp32sim_delete(e: number): void;
  esp32sim_set_jit(e: number, on: number): void;
  esp32sim_cpu_hz(e: number): number;
  esp32sim_cycles(e: number): bigint | number;
  esp32sim_load(e: number, kind: number, p: number, n: number): number;
  esp32sim_boot(e: number, direct: number): number;
  esp32sim_run(e: number, cycles: number, nowMs: number): number;
  esp32sim_gpio_observe: Fn;
  esp32sim_gpio_events_take(e: number): number;
  esp32sim_gpio_events_ptr(e: number): number;
  esp32sim_gpio_set_input: Fn;
  esp32sim_gpio_state(e: number, pin: number): number;
  esp32sim_gpio_pwm_duty(e: number, pin: number): number;
  esp32sim_gpio_pwm_hz(e: number, pin: number): number;
}
export interface JitHost { imports: Record<string, unknown> }

export interface WasmEmulatorOptions {
  wasmBytes: BufferSource;
  createJitHost: (getExports: () => unknown) => JitHost;
  board?: string;
  flashMb?: number;
  psramMb?: number;
  useJit?: boolean;
}
export interface WasmEmulator extends BootableEmulator {
  logs: string[];
  /** True after any export threw: the instance is never called again (no free, no delete). */
  poisoned(): boolean;
  insns(): number;
}

const dec = new TextDecoder();
const enc = new TextEncoder();

export async function createWasmEmulator(o: WasmEmulatorOptions): Promise<WasmEmulator> {
  const board = o.board ?? 'esp32c3';
  const logs: string[] = [];
  let w: Exports | undefined;
  const mem = () => new Uint8Array(w!.memory.buffer);
  inspectEngineModule(o.wasmBytes instanceof ArrayBuffer ? new Uint8Array(o.wasmBytes) : new Uint8Array((o.wasmBytes as ArrayBufferView).buffer, (o.wasmBytes as ArrayBufferView).byteOffset, (o.wasmBytes as ArrayBufferView).byteLength));
  const jit = o.createJitHost(() => w);
  const { instance } = await WebAssembly.instantiate(o.wasmBytes, {
    env: {
      ...jit.imports,
      host_profile_now: () => performance.now(),
      host_log: (p: number, n: number) => { logs.push(dec.decode(mem().subarray(p, p + n))); },
    },
  });
  w = instance.exports as unknown as Exports;
  if (typeof w.esp32sim_gpio_events_take !== 'function') {
    throw new Error('esp32sim.wasm lacks the pin ABI: rebuild it with npm run esp32sim:fetch (patch 0001 applied)');
  }
  return buildWasmEmulator(w, { board, flashMb: o.flashMb, psramMb: o.psramMb, useJit: o.useJit }, logs);
}

/** The emulator over a set of exports. Every export call goes through the poison guard (engineGuard.ts). Exported for tests. */
export function buildWasmEmulator(x: Exports, o: { board: string; flashMb?: number; psramMb?: number; useJit?: boolean }, logs: string[] = []): WasmEmulator {
  const g = createEngineGuard(() => x);
  const mem = () => new Uint8Array(x.memory.buffer);
  const withBytes = <T,>(b: Uint8Array, f: (p: number, n: number) => T): T => {
    const p = g.call('esp32sim_alloc', b.length);
    mem().set(b, p);
    try { return f(p, b.length); } finally { g.cleanup('esp32sim_free', p, b.length); }
  };
  const emu = withBytes(enc.encode(o.board), (p, n) => g.call('esp32sim_new', p, n, o.flashMb ?? 4, o.psramMb ?? 0));
  if (!emu) throw new Error('esp32sim_new failed: ' + logs.join(' | '));
  g.call('esp32sim_set_jit', emu, o.useJit === false ? 0 : 1);
  const hz = g.call('esp32sim_cpu_hz', emu);
  const cycles = () => Number(g.call<bigint | number>('esp32sim_cycles', emu));

  return {
    hz,
    logs,
    poisoned: () => g.poisoned(),
    cycles,
    insns: () => (typeof (x as unknown as Record<string, unknown>).esp32sim_insns === 'function' ? Number(g.call<bigint | number>('esp32sim_insns', emu)) : 0),
    loadApp(img) {
      if (withBytes(img, (p, n) => g.call('esp32sim_load', emu, 3, p, n)) !== 0) throw new Error('load failed: ' + logs.join(' | '));
    },
    loadMerged(rom, flash) {
      if (withBytes(rom, (p, n) => g.call('esp32sim_load', emu, 0, p, n)) !== 0) throw new Error('rom load rejected: ' + logs.join(' | '));
      if (withBytes(flash, (p, n) => g.call('esp32sim_load', emu, 5, p, n)) !== 0) throw new Error('flash load failed: ' + logs.join(' | '));
    },
    boot(direct = true) {
      if (g.call('esp32sim_boot', emu, direct ? 1 : 0) !== 0) throw new Error('boot failed: ' + logs.join(' | '));
    },
    run(n) {
      const target = cycles() + n;
      while (cycles() < target) {
        const rc = g.call('esp32sim_run', emu, Math.min(target - cycles(), 2_000_000), Date.now());
        if (rc !== 0) throw new Error(`run stopped rc=${rc}: ${logs.slice(-3).join(' | ')}`);
      }
    },
    observe(on) { g.call('esp32sim_gpio_observe', emu, on ? 1 : 0); },
    takeEvents(): PinEdge[] {
      const k = g.call('esp32sim_gpio_events_take', emu);
      if (!k) return [];
      const p = g.call('esp32sim_gpio_events_ptr', emu);
      const dv = new DataView(x.memory.buffer, p, k * 16);
      const out: PinEdge[] = [];
      for (let i = 0; i < k; i++) {
        out.push({ cycle: Number(dv.getBigUint64(i * 16, true)), pin: dv.getUint32(i * 16 + 8, true), level: dv.getUint32(i * 16 + 12, true) !== 0 });
      }
      return out;
    },
    setInput(pin, level) { g.call('esp32sim_gpio_set_input', emu, pin, level ? 1 : 0); },
    gpioState(pin): PadState {
      const s = g.call('esp32sim_gpio_state', emu, pin);
      return { valid: !!(s & 16), out: !!(s & 1), oe: !!(s & 2), pu: !!(s & 4), pd: !!(s & 8) };
    },
    pwm(pin): PwmState | null {
      const d = g.call('esp32sim_gpio_pwm_duty', emu, pin);
      return d < 0 ? null : { hz: g.call('esp32sim_gpio_pwm_hz', emu, pin), duty: d };
    },
    dispose() { g.cleanup('esp32sim_delete', emu); },
  };
}
