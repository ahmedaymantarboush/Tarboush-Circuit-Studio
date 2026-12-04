// Thin typed wrapper over the patched esp32sim WebAssembly module (engines/esp32sim/patches).
// Runs anywhere WebAssembly runs (Worker, Node). The module bytes and the JIT host factory are injected.
import type { BootableEmulator } from './workerCore';
import { inspectEngineModule } from './moduleAbi';
import type { PadState, PinEdge, PwmState } from './pinBridge';
import { createEngineGuard } from './engineGuard';
import { DEBUG_EXPORTS } from './debugFeature';
import { checkFault, type EngineFault } from './faultReport';
import { DEBUG_MAX_REGS } from './debugReply';
import { SERIAL_MAX_CHUNK, SERIAL_MAX_INPUT, SERIAL_MAX_MESSAGES, SERIAL_MAX_MESSAGE_BYTES, SERIAL_MAX_PROCESS, SERIAL_MAX_TOTAL, SERIAL_SOURCES, type SerialBatch, type SerialChunk, type SerialSource } from './engineKinds';
import { UART_HOOK_BAUD_MAX, UART_RX_PUSH_MAX_BYTES, UART_TX_RECORD_BYTES, UART_TX_RECORDS_TAKE_MAX, parseUartTxRecords, type UartTxRecord } from './uartRecords';

type Fn = (...a: number[]) => number;
export interface Exports {
  memory: WebAssembly.Memory;
  esp32sim_alloc(n: number): number;
  esp32sim_free(p: number, n: number): void;
  esp32sim_new(p: number, n: number, flashMb: number, psramMb: number): number;
  esp32sim_delete(e: number): void;
  esp32sim_set_jit(e: number, on: number): void;
  esp32sim_cpu_hz(e: number): number;
  esp32sim_ref_hz?(e: number): number; // required by the structural check (moduleAbi); optional here only so small test doubles need not carry it
  esp32sim_cycles(e: number): bigint | number;
  esp32sim_load(e: number, kind: number, p: number, n: number): number;
  esp32sim_boot(e: number, direct: number): number;
  esp32sim_run(e: number, cycles: number, nowMs: number): number;
  /** Take the last bus fault (address, direction, cause). Absent on an engine build that predates the ABI. */
  esp32sim_take_fault?(e: number, out: number): number;
  /** Set the board's PSRAM chip type before boot (engine patch 0009): 0 unspecified, 1 quad, 2 octal. 0 on success, 1 refused. Absent on an engine build that predates it. */
  esp32sim_set_psram_mode?(e: number, mode: number): number;
  esp32sim_gpio_observe: Fn;
  esp32sim_gpio_events_take(e: number): number;
  esp32sim_gpio_events_ptr(e: number): number;
  esp32sim_gpio_set_input: Fn;
  esp32sim_gpio_state(e: number, pin: number): number;
  esp32sim_gpio_pwm_duty(e: number, pin: number): number;
  esp32sim_gpio_pwm_hz(e: number, pin: number): number;
  esp32sim_core_count?: Fn; esp32sim_pc?: Fn; esp32sim_regs_take?: Fn; esp32sim_regs_name_ptr?: Fn; esp32sim_regs_name_len?: Fn; esp32sim_regs_value?: Fn;
  esp32sim_out_take?: Fn; esp32sim_out_kind?: Fn; esp32sim_out_ptr?: Fn; esp32sim_out_len?: Fn; esp32sim_in_text?: Fn;
  /** UART hook (engine patch 0007, docs/notes/esp32sim-bus-hook-abi.md). All four or no hook; each presence-checked. */
  esp32sim_uart_tx_take?: Fn; esp32sim_uart_tx_ptr?: Fn; esp32sim_uart_rx_push?: Fn; esp32sim_uart_drops?: Fn;
}
export interface JitHost { imports: Record<string, unknown> }

export interface WasmEmulatorOptions {
  wasmBytes: BufferSource;
  createJitHost: (getExports: () => unknown) => JitHost;
  board?: string;
  flashMb?: number;
  psramMb?: number;
  /** PSRAM chip type: 1 quad, 2 octal. Absent leaves the engine unspecified. */
  psramMode?: 1 | 2;
  useJit?: boolean;
}
export interface WasmEmulator extends BootableEmulator {
  /** The fixed reference tick rate cycles() and every edge timestamp count in. Convert ticks to seconds with this. */
  readonly refHz: number;
  /** The CPU clock the core runs at right now (a classic ESP32 starts at 40 MHz). Report this; never divide ticks by it. */
  cpuHz(): number;
  logs: string[];
  /** True after any export threw: the instance is never called again (no free, no delete). */
  poisoned(): boolean;
  /** Retired instructions, or undefined when this wasm has no esp32sim_insns (never a made-up 0). */
  insns(): number | undefined;
  /** Take the last bus fault the engine recorded, or null. Taken, so one fault is reported once. */
  takeFault(): EngineFault | null;
  /** True only when ALL FOUR UART hook exports are functions (patch 0007). A partial module is no hook, exactly like an old one. */
  uartHook(): boolean;
  /** Take the engine's UART TX records (byte, routed pads, baud, rx pad, port per byte). Null when no hook; else drained. */
  uartTxRecords(): UartTxRecord[] | null;
  /** A wired part's TX bytes onto a chip pad, toward the UART whose RX route matches. Null = no hook; else the accepted byte count (short = engine queue full, the loss is counted engine-side). Throws on bad arguments. */
  uartRxPush(pin: number, baud: number, bytes: Uint8Array): number | null;
  /** Cumulative engine-side UART counters (tx record overflow, rx drops). Null when no hook. */
  uartHookDrops(): { txOverflow: number; rxDropped: number } | null;
  /** True only when ALL six debug exports are functions. A partial module (pc without regs, or regs without pc) is unavailable. */
  debugAvailable(): boolean;
  /** RAW result: register names are bytes read from engine memory and are NOT checked here. Every consumer must pass the result (plus the arch it knows) through checkDebugReply. A value that is not a 32-bit integer gives undefined WITHOUT poisoning; only a trap poisons.
   * pc and registers of one core, or undefined (never a made-up value): old module, bad core, poisoned engine, bad lengths. A trap inside an export throws once and poisons. */
  debugSnapshot(core: number): { core: number; pc: number; regs: Array<[string, number]> } | undefined;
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
  return buildWasmEmulator(w, { board, flashMb: o.flashMb, psramMb: o.psramMb, psramMode: o.psramMode, useJit: o.useJit }, logs);
}

/** The emulator over a set of exports. Every export call goes through the poison guard (engineGuard.ts). Exported for tests. */
export function buildWasmEmulator(x: Exports, o: { board: string; flashMb?: number; psramMb?: number; psramMode?: 1 | 2; useJit?: boolean }, logs: string[] = []): WasmEmulator {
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
  // The board's PSRAM chip type, before any image is loaded. An engine without the export keeps answering both families, and the
  // log says so once; an engine that has it and refuses the value is a failed start, not a board running with the wrong mode.
  if (o.psramMode !== undefined) {
    if (typeof (x as unknown as Record<string, unknown>).esp32sim_set_psram_mode !== 'function') logs.push('esp32sim: this engine build has no PSRAM mode input, so both quad and octal PSRAM commands are answered (PSRAM mode not applied)');
    else if (g.call('esp32sim_set_psram_mode', emu, o.psramMode) !== 0) throw new Error('esp32sim_set_psram_mode refused the PSRAM mode ' + o.psramMode + ': ' + logs.join(' | '));
  }
  // Two clocks. refHz is the constant rate every cycle count and edge timestamp is in (convert ticks to seconds with THIS, never with
  // cpuHz); cpuHz() is the live clock the core runs at (a classic ESP32 starts at 40 MHz and follows its PLL registers). `hz` stays the
  // reference rate so every existing tick-to-seconds consumer keeps its meaning.
  const refHz = typeof (x as unknown as Record<string, unknown>).esp32sim_ref_hz === 'function' ? g.call('esp32sim_ref_hz', emu) : g.call('esp32sim_cpu_hz', emu);
  const cpuHz = () => g.call('esp32sim_cpu_hz', emu);
  const cycles = () => Number(g.call<bigint | number>('esp32sim_cycles', emu));
  let faultOut = 0; // one 12-byte scratch for takeFault, allocated on first use

  const debugAvailable = () => !g.poisoned() && DEBUG_EXPORTS.every((n) => typeof (x as unknown as Record<string, unknown>)[n] === 'function');
  const uartHookExports = ['esp32sim_uart_tx_take', 'esp32sim_uart_tx_ptr', 'esp32sim_uart_rx_push', 'esp32sim_uart_drops'] as const;
  const uartHook = () => !g.poisoned() && uartHookExports.every((n) => typeof (x as unknown as Record<string, unknown>)[n] === 'function');
  const u32 = (v: unknown): number | undefined => (typeof v === 'number' && Number.isInteger(v) && v >= -0x80000000 && v <= 0xffffffff ? v >>> 0 : undefined);
  function debugSnapshot(core: number) {
    if (!debugAvailable() || !Number.isInteger(core) || core < 0 || core > 1) return undefined;
    const count = g.call('esp32sim_core_count', emu);
    if (!Number.isInteger(count) || count < 1 || count > 2 || core >= count) return undefined; // before pc: a real pc can be 0 or 0xFFFFFFFF
    const pc = u32(g.call('esp32sim_pc', emu, core));
    const n = g.call('esp32sim_regs_take', emu, core);
    if (pc === undefined || !Number.isInteger(n) || n < 1 || n > DEBUG_MAX_REGS) return undefined;
    const regs: Array<[string, number]> = [];
    for (let i = 0; i < n; i++) { // i is always below the count the take returned
      const len = g.call('esp32sim_regs_name_len', emu, i), ptr = u32(g.call('esp32sim_regs_name_ptr', emu, i));
      if (!Number.isInteger(len) || len < 1 || len > 16 || ptr === undefined || ptr === 0 || ptr + len > x.memory.buffer.byteLength) return undefined;
      const value = u32(g.call('esp32sim_regs_value', emu, i));
      if (value === undefined) return undefined;
      regs.push([String.fromCharCode(...mem().subarray(ptr, ptr + len)), value]);
    }
    return { core, pc, regs };
  }

  return {
    hz: refHz,
    refHz,
    cpuHz,
    logs,
    debugAvailable,
    debugSnapshot,
    uartHook,
    uartTxRecords(): UartTxRecord[] | null {
      if (!uartHook()) return null;
      const k = g.call('esp32sim_uart_tx_take', emu); // always drains: the engine buffer cannot grow behind a stalled app
      if (!Number.isSafeInteger(k) || k < 0 || k > UART_TX_RECORDS_TAKE_MAX) throw new Error(`engine returned a UART record count out of range: ${k}`);
      if (k === 0) return [];
      const p = g.call('esp32sim_uart_tx_ptr', emu);
      if (!Number.isSafeInteger(p) || p <= 0 || p + k * UART_TX_RECORD_BYTES > x.memory.buffer.byteLength) throw new Error('engine returned a UART record pointer outside memory');
      return parseUartTxRecords(new Uint8Array(x.memory.buffer, p, k * UART_TX_RECORD_BYTES), k);
    },
    uartRxPush(pin: number, baud: number, bytes: Uint8Array): number | null {
      if (!Number.isInteger(pin) || pin < 0 || pin > 63) throw new Error(`uartRxPush: bad pin ${pin}`);
      if (!Number.isInteger(baud) || baud < 1 || baud > UART_HOOK_BAUD_MAX) throw new Error(`uartRxPush: bad baud ${baud}`);
      if (!(bytes instanceof Uint8Array) || bytes.length < 1 || bytes.length > UART_RX_PUSH_MAX_BYTES) throw new Error(`uartRxPush: bad byte count ${bytes?.length}`);
      if (!uartHook()) return null;
      const accepted = withBytes(bytes, (p, n) => g.call('esp32sim_uart_rx_push', emu, pin, baud, p, n));
      if (!Number.isSafeInteger(accepted) || accepted < 0 || accepted > bytes.length) throw new Error(`engine accepted a UART push out of range: ${accepted} of ${bytes.length}`);
      return accepted;
    },
    uartHookDrops(): { txOverflow: number; rxDropped: number } | null {
      if (!uartHook()) return null;
      const txOverflow = g.call('esp32sim_uart_drops', emu, 0);
      const rxDropped = g.call('esp32sim_uart_drops', emu, 1);
      if (!Number.isSafeInteger(txOverflow) || txOverflow < 0 || !Number.isSafeInteger(rxDropped) || rxDropped < 0) throw new Error('engine returned bad UART drop counters');
      return { txOverflow, rxDropped };
    },
    poisoned: () => g.poisoned(),
    cycles,
    insns: () => (typeof (x as unknown as Record<string, unknown>).esp32sim_insns === 'function' ? Number(g.call<bigint | number>('esp32sim_insns', emu)) : undefined),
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
    takeFault(): EngineFault | null {
      const fn = (x as unknown as Record<string, unknown>).esp32sim_take_fault;
      if (typeof fn !== 'function' || g.poisoned()) return null;
      // One 12-byte scratch, allocated once: three u32s (address, direction, cause).
      if (faultOut === 0) faultOut = g.call('esp32sim_alloc', 12);
      if (!faultOut) return null;
      const hit = g.call('esp32sim_take_fault', emu, faultOut);
      if (!hit) return null;
      const dv = new DataView(x.memory.buffer, faultOut, 12);
      return checkFault({ addr: dv.getUint32(0, true), write: dv.getUint32(4, true) !== 0, cause: dv.getUint32(8, true) });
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
    takeSerial(): SerialBatch {
      if (g.poisoned()) g.call('esp32sim_out_take', emu); // a poisoned engine answers with the poison error, never with a missing-export message
      const xs = x as unknown as Record<string, unknown>;
      if (typeof xs.esp32sim_out_take !== 'function' || typeof xs.esp32sim_out_kind !== 'function' || typeof xs.esp32sim_out_ptr !== 'function' || typeof xs.esp32sim_out_len !== 'function') {
        throw new Error('this engine build has no console output exports (esp32sim_out_*): rebuild it with npm run esp32sim:fetch');
      }
      const k = g.call('esp32sim_out_take', emu); // always drains, so the engine queue cannot grow
      const chunks: SerialChunk[] = []; let dropped = Math.max(0, k - SERIAL_MAX_MESSAGES), total = 0, processed = 0;
      for (let i = 0; i < Math.min(k, SERIAL_MAX_MESSAGES); i++) { // the rest is counted once above, never walked
        if (g.call('esp32sim_out_kind', emu, i) !== 1) continue; // 2 = binary (display, audio): not console
        const p = g.call('esp32sim_out_ptr', emu, i), n = g.call('esp32sim_out_len', emu, i);
        if (!p || n <= 0) continue;
        // Bound the work before decoding or parsing anything: one message and the whole drain have a raw byte budget.
        if (n > SERIAL_MAX_MESSAGE_BYTES || processed + n > SERIAL_MAX_PROCESS) { dropped++; continue; }
        processed += n;
        let m: unknown;
        try { m = JSON.parse(dec.decode(new Uint8Array(x.memory.buffer, p, n))); } catch { continue; }
        const o = m as { t?: unknown; src?: unknown; data?: unknown } | null;
        if (!o || typeof o !== 'object' || o.t !== 'serial' || typeof o.data !== 'string' || typeof o.src !== 'string' || !(SERIAL_SOURCES as readonly string[]).includes(o.src)) continue;
        let data = o.data;
        if (data.length > SERIAL_MAX_CHUNK) { data = data.slice(0, SERIAL_MAX_CHUNK); dropped++; }
        if (total + data.length > SERIAL_MAX_TOTAL) { dropped++; continue; }
        total += data.length; chunks.push({ src: o.src as SerialSource, data });
      }
      return { chunks, dropped };
    },
    sendSerial(src: SerialSource, data: string) {
      if (!(SERIAL_SOURCES as readonly string[]).includes(src) || typeof data !== 'string' || data.length < 1 || data.length > SERIAL_MAX_INPUT) throw new Error('serial input refused: bad source or text');
      if (g.poisoned()) g.call('esp32sim_in_text', emu);
      const typed = x as unknown as Record<string, unknown>;
      if (typeof typed.esp32sim_in_text !== 'function') throw new Error('this engine build has no console input export (esp32sim_in_text)');
      withBytes(enc.encode(JSON.stringify({ t: 'key', src, data })), (p, n) => g.call('esp32sim_in_text', emu, p, n));
    },
    dispose() { g.cleanup('esp32sim_delete', emu); },
  };
}
