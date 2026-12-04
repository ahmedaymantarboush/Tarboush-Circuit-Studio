// Bounds how many esp32sim workers can exist: one per board, MAX_WORKERS in total. A refused request returns null and the
// caller keeps the built-in runner. Pure logic: the Worker itself is created by an injected function.
import { tupleFor } from './engineKinds';
import type { BoardDefinition, TcsBoard } from '../../types/circuit';
import { AsyncEsp32Runner, type WorkerPort } from './asyncRunner';
import { LIMITS, appBytesFor } from './workerEntry';
import { resolveGuestCpuMhz } from '../guestClock';
import { DEFAULT_CONSOLE_BAUD, defaultUartTxGpio } from './uartRoute';

export const MAX_WORKERS = 4;

export class WorkerSlots {
  private readonly held = new Map<string, symbol>();
  constructor(private readonly max: number = MAX_WORKERS) {
    if (!Number.isInteger(max) || max < 1) throw new Error('worker slot limit must be a positive integer');
  }
  live(): number { return this.held.size; }
  /** Returns a release function, or null when the board already holds a worker or the total is full. */
  acquire(boardId: string): (() => void) | null {
    if (this.held.has(boardId) || this.held.size >= this.max) return null;
    const token = Symbol(boardId);
    this.held.set(boardId, token);
    return () => { if (this.held.get(boardId) === token) this.held.delete(boardId); };
  }
}

export interface WorkerRunnerDeps {
  slots: WorkerSlots;
  /** The verified esp32sim.wasm bytes, or null when the engine is not available. */
  getWasm: () => Uint8Array | null;
  createPort: () => WorkerPort;
  /** The verified chip ROM for a kind that boots through one (S3), else null. A merged kind with no ROM gets no worker. */
  romFor?: (kind: string) => Uint8Array | null;
  pinsFor: (board: TcsBoard, def: BoardDefinition) => { outputPins: number[]; inputPins: number[] };
}

/** Builds the primary runner for one board, or null (no slot, no wasm, bad sizes, port failure). Nothing is left held on null. `onSerialOut` is the serial-monitor sink for the board's console text. */
export function createWorkerRunnerFactory(d: WorkerRunnerDeps): (board: TcsBoard, def: BoardDefinition, app: Uint8Array, onSerialOut?: (text: string) => void) => AsyncEsp32Runner | null {
  return (board, def, app, onSerialOut) => {
    const row = tupleFor(def.kind);
    if (!row || app.length === 0 || app.length > appBytesFor(row)) return null; // a kind with no tuple row is never an esp32sim board
    let wasm: Uint8Array | null; let pins: { outputPins: number[]; inputPins: number[] };
    let cpuMhz: number | undefined; let psramMb: number | undefined; let psramMode: 1 | 2 | undefined;
    let uart: { uartTxPin: number; uartBaud: number } | Record<string, never> = {};
    try {
      wasm = d.getWasm(); pins = d.pinsFor(board, def);
      // Default console UART pad: the chip's U0TXD pin from the board's own pin table, so console text reaches a UART part
      // wired to it with nothing configured by hand. A board whose header leaves the pad out gets none (never a wrong pad),
      // and a pad this kind cannot drive gets none either. The baud is the ESP-IDF console default because the engine
      // models no UART, so the baud the firmware configured cannot be read back (uartRoute.ts).
      const txGpio = defaultUartTxGpio(def);
      if (txGpio !== undefined && pins.outputPins.includes(txGpio)) uart = { uartTxPin: txGpio, uartBaud: DEFAULT_CONSOLE_BAUD };
      // The board's configured CPU frequency (guestClock.ts): the default for its chip unless the project sets one. A value
      // the chip cannot run throws here, so the board is stopped loudly instead of being timed at a frequency it never has.
      // Only a kind whose tuple lists CPU frequencies sends cpuMhz at all: the worker entry refuses the field for any other
      // kind, so forwarding a non-configurable chip's sdkConfig value would stop that board at init (c3, classic ESP32).
      cpuMhz = row.cpuMhzChoices ? resolveGuestCpuMhz(def.kind, board.sdkConfig?.cpuFreqMhz) ?? undefined : undefined;
      // PSRAM, for a kind whose row carries it: the board's own card (psramKb) decides the size, the row is the fallback, and
      // the sdkconfig box switched off means an engine with none, which is what the chip looks like without the memory. Only
      // sent when it differs from the row, so an untouched N16R8 project sends nothing. A card size the kind does not declare
      // gets no worker at all: a size the engine would refuse is worse than a board that says it cannot run.
      if (row.psramMb > 0) {
        const want = board.sdkConfig?.psramEnabled === false ? 0 : def.psramKb !== undefined ? def.psramKb / 1024 : row.psramMb;
        if (!row.psramMbChoices.includes(want)) return null;
        if (want !== row.psramMb) psramMb = want;
        // The chip type, only when the card states it and a PSRAM is there at all (docs/notes/s3-psram-abi-slice-plan.md, slice 1).
        if (want > 0 && def.psramMode === 'octal') psramMode = 2;
        else if (want > 0 && def.psramMode === 'quad') psramMode = 1;
      }
    } catch { return null; } // before any slot or worker exists
    if (!wasm || wasm.length === 0 || wasm.length > LIMITS.wasmBytes) return null;
    let rom: Uint8Array | undefined;
    if (row.image === 'merged') {
      let r: Uint8Array | null = null;
      try { r = d.romFor?.(def.kind) ?? null; } catch { return null; }
      if (!r) return null; // before any slot or worker exists
      rom = r;
    }
    const release = d.slots.acquire(board.id);
    if (!release) return null;
    let port: WorkerPort;
    try { port = d.createPort(); } catch { release(); return null; }
    const wrapped: WorkerPort = {
      postMessage: (m) => port.postMessage(m),
      get onmessage() { return port.onmessage; }, set onmessage(f) { port.onmessage = f; },
      get onerror() { return port.onerror; }, set onerror(f) { port.onerror = f; },
      terminate: () => { release(); return port.terminate?.(); },
    };
    try {
      return new AsyncEsp32Runner({ port: wrapped, boardId: board.id, kind: def.kind, board: row.engineBoard, app, wasm, rom, outputPins: pins.outputPins, inputPins: pins.inputPins, onSerialOut, ...uart, ...(cpuMhz !== undefined ? { cpuMhz } : {}), ...(psramMb !== undefined ? { psramMb } : {}), ...(psramMode !== undefined ? { psramMode } : {}) });
    } catch { release(); try { void port.terminate?.(); } catch { /* gone */ } return null; }
  };
}
