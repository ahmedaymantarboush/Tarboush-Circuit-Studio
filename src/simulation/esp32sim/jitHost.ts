// Vendored from esp32sim (https://github.com/joakimeriksson/esp32sim, MIT), file web/wasm/jit.mjs at the pinned commit
// b27f72a06f2c162ac75c7ddb5daa16a274abd05a, sha-256 a759ae4a3d1ca6ddd91259ede39e34ebda45ff7ccb9c4ceeff0d1423f44ac294.
// MIT License, Copyright (c) 2026 Joakim Eriksson, Alice and Mattia Fiumara. Ported to TypeScript; behaviour is the same
// (a parity test runs both when the engine is installed). Kept as reviewed source so the worker never executes JavaScript
// that arrived over IPC.
//
// Every host import this file gives the engine, and the only dynamic wasm compile path:
//  - host_jit_compile(ptr, len): copies len bytes out of the engine's own memory, compiles them with new WebAssembly.Module
//    and instantiates them with exactly two imports, env.memory and env.table (the engine's memory and function table).
//    A module that imports anything else fails to link and the block is interpreted instead.
//  - host_jit_release(slot): clears a table slot this file handed out.
// There is no fetch, DOM, file, timer or generic host-call here.
export interface JitExports { memory: WebAssembly.Memory; __indirect_function_table: WebAssembly.Table }

export interface JitStats { compiled: number; failed: number; released: number; compileMs: number; bytes: number; liveBytes: number; peakBytes: number; peakModules: number }

export function createJitHost(exports: () => JitExports): { stats: JitStats; imports: Record<string, (...a: number[]) => number | void> } {
  const free: number[] = [];
  const live = new Map<number, number>();
  const stats: JitStats = { compiled: 0, failed: 0, released: 0, compileMs: 0, bytes: 0, liveBytes: 0, peakBytes: 0, peakModules: 0 };
  return {
    stats,
    imports: {
      host_jit_compile(ptr: number, len: number): number {
        const start = performance.now();
        try {
          const w = exports();
          const bytes = new Uint8Array(w.memory.buffer, ptr, len).slice();
          const module = new WebAssembly.Module(bytes);
          const instance = new WebAssembly.Instance(module, { env: { memory: w.memory, table: w.__indirect_function_table } });
          const slot = free.length ? (free.pop() as number) : w.__indirect_function_table.grow(1);
          w.__indirect_function_table.set(slot, (instance.exports as { run: Function }).run as never);
          live.set(slot, len); stats.compiled++; stats.bytes += len;
          stats.liveBytes += len; stats.peakBytes = Math.max(stats.peakBytes, stats.liveBytes);
          stats.peakModules = Math.max(stats.peakModules, live.size);
          return slot;
        } catch (error) {
          stats.failed++;
          // Compilation failure is safe to interpret: no guest instruction has run.
          console.warn('[jit] compilation failed; interpreting block:', error);
          return 0;
        } finally { stats.compileMs += performance.now() - start; }
      },
      host_jit_release(slot: number): void {
        const len = live.get(slot);
        if (len === undefined) return;
        live.delete(slot); stats.liveBytes -= len;
        exports().__indirect_function_table.set(slot, null);
        free.push(slot); stats.released++;
      },
    },
  };
}
