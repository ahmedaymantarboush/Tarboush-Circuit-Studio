// Structural check of the engine module before it is instantiated: it must import only the narrow host functions this app
// provides, export the ABI wasmEmu uses, and keep its initial memory within a bound. This is not authenticity: the
// desktop process verifies the SHA-256 recorded by the pinned install, and this only refuses a module that does not fit.
//
// Memory: the module must DECLARE a maximum for its linear memory, and that maximum must not exceed the app's ceiling. A
// declared maximum is enforced by WebAssembly itself (memory.grow past it fails, for the engine and for the JIT modules that
// share its memory), so this is a cap, not sampling. The engine installer writes the declaration into the build
// (scripts/wasm-limits.mjs); a module without one, or above the ceiling, is refused here before it is instantiated.
export const ALLOWED_IMPORTS: ReadonlySet<string> = new Set(['host_jit_compile', 'host_jit_release', 'host_log', 'host_profile_now']);
export const REQUIRED_EXPORTS: readonly string[] = [
  'memory', '__indirect_function_table', 'esp32sim_alloc', 'esp32sim_free', 'esp32sim_new', 'esp32sim_delete', 'esp32sim_set_jit',
  'esp32sim_cpu_hz', 'esp32sim_ref_hz', 'esp32sim_cycles', 'esp32sim_load', 'esp32sim_boot', 'esp32sim_run', 'esp32sim_take_fault', 'esp32sim_gpio_events_take',
  'esp32sim_gpio_events_ptr', 'esp32sim_gpio_set_input', 'esp32sim_gpio_state', 'esp32sim_gpio_pwm_duty', 'esp32sim_gpio_pwm_hz',
];
/** Largest declared linear-memory maximum the app accepts: 2048 pages = 128 MiB (the engine needs about 46 MiB with 16 MB flash + 8 MB PSRAM). */
export const MEMORY_MAX_PAGES_CEILING = 2048;
export interface AbiOptions { maxInitialPages?: number; maxMemoryPages?: number; requireExports?: readonly string[] }

function checkMemory(memory: { minPages: number; maxPages: number | null }, o: AbiOptions): void {
  const cap = o.maxInitialPages ?? 1024; // 64 MiB initial
  if (memory.minPages > cap) throw new Error(`engine module initial memory ${memory.minPages} pages is over the ${cap} page bound`);
  const ceiling = o.maxMemoryPages ?? MEMORY_MAX_PAGES_CEILING;
  if (memory.maxPages === null) throw new Error('engine module declares no linear-memory maximum, so its memory could grow without bound');
  if (memory.maxPages > ceiling) throw new Error(`engine module declares a memory maximum of ${memory.maxPages} pages, over the ${ceiling} page ceiling`);
  if (memory.maxPages < memory.minPages) throw new Error('engine module memory maximum is below its initial size');
}
export interface AbiReport { memory: { minPages: number; maxPages: number | null }; memoryCapEnforceable: boolean }

function leb(b: Uint8Array, p: number): [number, number] {
  let v = 0, s = 0, c: number;
  do { c = b[p++]; v += (c & 127) * 2 ** s; s += 7; } while (c & 128 && s < 35);
  return [v, p];
}

/** Reads the module's own memory section (limits only). Returns zeros when the module defines none. */
function memoryLimits(b: Uint8Array): { minPages: number; maxPages: number | null } {
  let p = 8;
  while (p < b.length) {
    const id = b[p++];
    const [size, q] = leb(b, p); p = q;
    if (id === 5) {
      let r = p; let n: number;
      [n, r] = leb(b, r);
      if (n !== 1) throw new Error(`engine module must define exactly one memory (found ${n}): the cap is only meaningful for the exported one`);
      const flags = b[r++];
      if (flags !== 0 && flags !== 1) throw new Error(`engine module memory has unsupported limits flags ${flags} (shared or 64-bit memory)`);
      let min: number; [min, r] = leb(b, r);
      let max: number | null = null;
      if (flags & 1) [max, r] = leb(b, r);
      if (r !== p + size) throw new Error('engine module memory section has trailing bytes');
      return { minPages: min, maxPages: max };
    }
    p += size;
  }
  return { minPages: 0, maxPages: null };
}

export function inspectEngineModule(bytes: Uint8Array, o: AbiOptions = {}): AbiReport {
  let mod: WebAssembly.Module;
  try { mod = new WebAssembly.Module(bytes as BufferSource); } catch { throw new Error('engine module is not a valid WebAssembly module'); }
  for (const i of WebAssembly.Module.imports(mod)) {
    if (i.module !== 'env' || i.kind !== 'function' || !ALLOWED_IMPORTS.has(i.name)) throw new Error(`engine module has a disallowed import ${i.module}.${i.name}`);
  }
  const kinds = new Map(WebAssembly.Module.exports(mod).map((e) => [e.name, e.kind]));
  for (const e of o.requireExports ?? REQUIRED_EXPORTS) {
    const kind = kinds.get(e);
    if (kind === undefined) throw new Error(`engine module is missing export ${e}: the installed engine does not match this app's pinned engine; run npm run esp32sim:fetch to reinstall it`);
    const want = e === 'memory' ? 'memory' : e === '__indirect_function_table' ? 'table' : 'function';
    if (kind !== want) throw new Error(`engine module export ${e} must be a ${want}, not a ${kind}`);
  }
  const memory = memoryLimits(bytes);
  checkMemory(memory, o);
  return { memory, memoryCapEnforceable: true };
}

// ---- Inspection that never compiles ----
// The page CSP has no 'wasm-unsafe-eval', so the page cannot construct a WebAssembly.Module. This reads the binary's import,
// memory and export sections by hand, bounds-checked, and applies the same rules as inspectEngineModule. The worker, which
// is allowed to compile, still runs the compiling check before boot.
class Reader {
  p: number;
  constructor(private readonly b: Uint8Array, start: number) { this.p = start; }
  byte(): number { if (this.p >= this.b.length) throw new Error('truncated'); return this.b[this.p++]; }
  u32(): number { let v = 0, s = 0, c: number; do { c = this.byte(); v += (c & 127) * 2 ** s; s += 7; if (s > 35) throw new Error('bad leb'); } while (c & 128); return v; }
  name(): string { const n = this.u32(); if (this.p + n > this.b.length || n > 256) throw new Error('bad name'); let t = ''; for (let i = 0; i < n; i++) t += String.fromCharCode(this.b[this.p + i]); this.p += n; return t; }
  limits(): { min: number; max: number | null } { const f = this.byte(); if (f !== 0 && f !== 1) throw new Error(`engine module memory has unsupported limits flags ${f} (shared or 64-bit memory)`); const min = this.u32(); return { min, max: f & 1 ? this.u32() : null }; }
}

export function inspectEngineBytes(bytes: Uint8Array, o: AbiOptions = {}): AbiReport {
  const bad = (): never => { throw new Error('engine module is not a valid WebAssembly module'); };
  if (bytes.length < 8 || bytes[0] !== 0 || bytes[1] !== 0x61 || bytes[2] !== 0x73 || bytes[3] !== 0x6d || bytes[4] !== 1 || bytes[5] || bytes[6] || bytes[7]) bad();
  const exportsKinds = new Map<string, string>();
  let memory = { minPages: 0, maxPages: null as number | null };
  try {
    const r = new Reader(bytes, 8);
    while (r.p < bytes.length) {
      const id = r.byte(); const size = r.u32(); const end = r.p + size;
      if (end > bytes.length) bad();
      if (id === 2) {
        const n = r.u32();
        for (let i = 0; i < n; i++) {
          const mod = r.name(); const field = r.name(); const kind = r.byte();
          if (mod !== 'env' || kind !== 0 || !ALLOWED_IMPORTS.has(field)) throw new Error(`engine module has a disallowed import ${mod}.${field}`);
          r.u32(); // type index
        }
      } else if (id === 5) {
        const n = r.u32();
        if (n !== 1) throw new Error(`engine module must define exactly one memory (found ${n}): the cap is only meaningful for the exported one`);
        const l = r.limits(); memory = { minPages: l.min, maxPages: l.max };
        if (r.p !== end) throw new Error('engine module memory section has trailing bytes');
      } else if (id === 7) {
        const n = r.u32();
        for (let i = 0; i < n; i++) { const name = r.name(); const k = r.byte(); r.u32(); exportsKinds.set(name, k === 0 ? 'function' : k === 1 ? 'table' : k === 2 ? 'memory' : 'global'); }
      }
      r.p = end;
    }
  } catch (e) {
    if (e instanceof Error && /disallowed import|exactly one memory|unsupported limits flags|trailing bytes/.test(e.message)) throw e;
    bad();
  }
  for (const e of o.requireExports ?? REQUIRED_EXPORTS) {
    const kind = exportsKinds.get(e);
    if (kind === undefined) throw new Error(`engine module is missing export ${e}: the installed engine does not match this app's pinned engine; run npm run esp32sim:fetch to reinstall it`);
    const want = e === 'memory' ? 'memory' : e === '__indirect_function_table' ? 'table' : 'function';
    if (kind !== want) throw new Error(`engine module export ${e} must be a ${want}, not a ${kind}`);
  }
  checkMemory(memory, o);
  return { memory, memoryCapEnforceable: true };
}
