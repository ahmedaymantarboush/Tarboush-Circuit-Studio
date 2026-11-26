// Structural check of the engine module before it is instantiated: it must import only the narrow host functions this app
// provides, export the ABI wasmEmu uses, and keep its initial memory within a bound. This is not authenticity: the
// desktop process verifies the SHA-256 recorded by the pinned install, and this only refuses a module that does not fit.
//
// Memory: a module may declare a maximum for its linear memory, and then the engine cannot grow past it. The pinned
// esp32sim.wasm declares none, so growth is limited only by the browser. memoryCapEnforceable reports that honestly;
// nothing here may be described as a memory cap when it is false.
export const ALLOWED_IMPORTS: ReadonlySet<string> = new Set(['host_jit_compile', 'host_jit_release', 'host_log', 'host_profile_now']);
export const REQUIRED_EXPORTS: readonly string[] = [
  'memory', '__indirect_function_table', 'esp32sim_alloc', 'esp32sim_free', 'esp32sim_new', 'esp32sim_delete', 'esp32sim_set_jit',
  'esp32sim_cpu_hz', 'esp32sim_cycles', 'esp32sim_load', 'esp32sim_boot', 'esp32sim_run', 'esp32sim_gpio_events_take',
  'esp32sim_gpio_events_ptr', 'esp32sim_gpio_set_input', 'esp32sim_gpio_state', 'esp32sim_gpio_pwm_duty', 'esp32sim_gpio_pwm_hz',
];
export interface AbiOptions { maxInitialPages?: number; requireExports?: readonly string[] }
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
      if (n < 1) break;
      const flags = b[r++]; let min: number; [min, r] = leb(b, r);
      let max: number | null = null;
      if (flags & 1) [max] = leb(b, r);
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
    if (kind === undefined) throw new Error(`engine module is missing export ${e}`);
    const want = e === 'memory' ? 'memory' : e === '__indirect_function_table' ? 'table' : 'function';
    if (kind !== want) throw new Error(`engine module export ${e} must be a ${want}, not a ${kind}`);
  }
  const memory = memoryLimits(bytes);
  const cap = o.maxInitialPages ?? 1024; // 64 MiB initial
  if (memory.minPages > cap) throw new Error(`engine module initial memory ${memory.minPages} pages is over the ${cap} page bound`);
  return { memory, memoryCapEnforceable: memory.maxPages !== null && memory.maxPages <= 16384 };
}
