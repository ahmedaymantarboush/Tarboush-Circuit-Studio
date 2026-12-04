// Vendored from esp32sim (https://github.com/joakimeriksson/esp32sim, MIT), file web/wasm/jit.mjs at the pinned commit
// bb8300680daa7f399bcbca96957e4c064fcd459d (byte-identical at the previous pin b27f72a06f2c162ac75c7ddb5daa16a274abd05a), sha-256 a759ae4a3d1ca6ddd91259ede39e34ebda45ff7ccb9c4ceeff0d1423f44ac294.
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
//
// Bounds added on top of the vendored behaviour (all refuse by returning 0, which the engine treats as "interpret this block";
// no guest instruction has run, so it is safe, and each refusal is counted in stats):
//  - one block is at most maxBlockBytes;
//  - at most maxLiveModules compiled modules are live, and their bytes total at most maxLiveBytes;
//  - the shared function table grows only by handing out a slot, and never beyond baseline + maxTableGrowth (released slots are reused;
//    it is separate from the live-module cap because other engine code could also grow the shared table);
//  - before compiling, the block's section list is checked: only type, import, function, export and code sections, in order, so a
//    block cannot define its own memory, table, globals, data or start function (a declared memory minimum could allocate
//    gigabytes at instantiation), and it must export exactly one function, `run`.
// The pinned engine's real blocks use exactly those five sections and the two imports.
export interface JitExports { memory: WebAssembly.Memory; __indirect_function_table: WebAssembly.Table }

export interface JitLimits { maxBlockBytes: number; maxLiveModules: number; maxLiveBytes: number; maxTableGrowth: number }
export const DEFAULT_JIT_LIMITS: JitLimits = { maxBlockBytes: 256 * 1024, maxLiveModules: 4096, maxLiveBytes: 16 * 1024 * 1024, maxTableGrowth: 4096 };

export interface JitStats { refused: number; rejected: number; compiled: number; failed: number; released: number; compileMs: number; bytes: number; liveBytes: number; peakBytes: number; peakModules: number }

const ALLOWED_SECTIONS: ReadonlySet<number> = new Set([1, 2, 3, 7, 10]);

/** Bounds-checked scan of the block's section list. Returns an error text, or null when the block has the expected shape. */
export function jitBlockShapeError(b: Uint8Array): string | null {
  if (b.length < 8 || b[0] !== 0 || b[1] !== 0x61 || b[2] !== 0x73 || b[3] !== 0x6d || b[4] !== 1 || b[5] || b[6] || b[7]) return 'not a wasm binary';
  let p = 8, last = 0;
  while (p < b.length) {
    const id = b[p++];
    let size = 0, shift = 0, c: number;
    do { if (p >= b.length || shift > 28) return 'bad section size'; c = b[p++]; size += (c & 127) * 2 ** shift; shift += 7; } while (c & 128);
    if (!ALLOWED_SECTIONS.has(id)) return `section ${id} is not allowed in a JIT block`;
    if (id <= last) return 'sections out of order or repeated';
    last = id;
    if (p + size > b.length) return 'section runs past the end';
    p += size;
  }
  return null;
}

export function createJitHost(exports: () => JitExports, limits: Partial<JitLimits> = {}): { stats: JitStats; imports: Record<string, (...a: number[]) => number | void> } {
  const lim: JitLimits = { ...DEFAULT_JIT_LIMITS, ...limits };
  const free: number[] = [];
  const live = new Map<number, number>();
  let baseline = -1;
  const stats: JitStats = { refused: 0, rejected: 0, compiled: 0, failed: 0, released: 0, compileMs: 0, bytes: 0, liveBytes: 0, peakBytes: 0, peakModules: 0 };
  return {
    stats,
    imports: {
      host_jit_compile(ptr: number, len: number): number {
        const start = performance.now();
        try {
          const w = exports();
          if (baseline < 0) baseline = w.__indirect_function_table.length;
          if (!Number.isInteger(len) || len <= 0 || len > lim.maxBlockBytes || live.size >= lim.maxLiveModules || stats.liveBytes + len > lim.maxLiveBytes
            || (!free.length && w.__indirect_function_table.length - baseline >= lim.maxTableGrowth)) { stats.refused++; return 0; }
          const bytes = new Uint8Array(w.memory.buffer, ptr, len).slice();
          const shape = jitBlockShapeError(bytes);
          if (shape) { stats.rejected++; console.warn('[jit] block rejected; interpreting:', shape); return 0; }
          const module = new WebAssembly.Module(bytes);
          const ex = WebAssembly.Module.exports(module);
          if (ex.length !== 1 || ex[0].name !== 'run' || ex[0].kind !== 'function') { stats.rejected++; console.warn('[jit] block rejected; interpreting: exports are not exactly run()'); return 0; }
          const instance = new WebAssembly.Instance(module, { env: { memory: w.memory, table: w.__indirect_function_table } });
          const reused = free.length > 0;
          const slot = reused ? (free.pop() as number) : w.__indirect_function_table.grow(1);
          try { w.__indirect_function_table.set(slot, (instance.exports as { run: Function }).run as never); } catch (e) { if (reused) free.push(slot); throw e; }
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
