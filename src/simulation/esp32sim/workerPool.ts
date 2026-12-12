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
  constructor(private readonly maxSlots: number = MAX_WORKERS) {
    if (!Number.isInteger(maxSlots) || maxSlots < 1) throw new Error('worker slot limit must be a positive integer');
  }
  live(): number { return this.held.size; }
  /** Whether this board is one of the holders right now, which is what tells a leaked slot from a full pool. */
  has(boardId: string): boolean { return this.held.has(boardId); }
  /** The cap, so a refusal can say whether it was the board's own slot or the whole pool. */
  get max(): number { return this.maxSlots; }
  /** Returns a release function, or null when the board already holds a worker or the total is full. */
  acquire(boardId: string): (() => void) | null {
    if (this.held.has(boardId) || this.held.size >= this.maxSlots) return null;
    const token = Symbol(boardId);
    this.held.set(boardId, token);
    return () => { if (this.held.get(boardId) === token) this.held.delete(boardId); };
  }
}

/**
 * Why a board got no worker. The pool knows at every return site, and the caller used to throw one sentence naming three
 * possibilities ("engine bytes, worker cap or worker creation"), which is what a board that simply still holds its own
 * slot from the previous run got - it cost an hour of chasing the wrong cause on 2026-12-12. Each reason has its own words.
 */
export type WorkerRefusal = 'no-row' | 'app-size' | 'psram-size' | 'wasm-missing' | 'rom-missing' | 'slot-held' | 'slot-cap' | 'port-failed';

/** The sentence a refusal gets, naming the board and the one cause. `live` and `max` are the slot counts at the refusal. */
export function describeWorkerRefusal(boardId: string, why: WorkerRefusal, live: number, max: number): string {
  switch (why) {
    case 'slot-held':
      return `board ${boardId} still holds the worker from its previous run: the engine that owned it was not disposed before this run asked for a new one (${live} of ${max} workers in use)`;
    case 'slot-cap':
      return `the app already holds ${live} of its ${max} esp32sim workers, so board ${boardId} could not get one`;
    case 'wasm-missing':
      return `the esp32sim engine bytes are missing, so no worker can start for board ${boardId}`;
    case 'rom-missing':
      return `the pinned chip ROM for board ${boardId} is missing, so it gets no worker`;
    case 'psram-size':
      return `board ${boardId} asks for a PSRAM size its chip does not offer, so it gets no worker`;
    case 'app-size':
      return `board ${boardId} has an empty image or one larger than its flash, so it gets no worker`;
    case 'no-row':
      return `board ${boardId} is not a kind the esp32sim engine has a row for, so it gets no worker`;
    case 'port-failed':
      return `the browser refused to create a worker for board ${boardId}`;
  }
}

export interface WorkerRunnerDeps {
  slots: WorkerSlots;
  /** Called once at each refusal with the one reason, before the factory returns null. */
  onRefuse?: (why: WorkerRefusal) => void;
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
    if (!row) { d.onRefuse?.('no-row'); return null; }
    if (app.length === 0 || app.length > appBytesFor(row)) { d.onRefuse?.('app-size'); return null; } // a kind with no tuple row is never an esp32sim board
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
        if (!row.psramMbChoices.includes(want)) { d.onRefuse?.('psram-size'); return null; }
        if (want !== row.psramMb) psramMb = want;
        // The chip type, only when the card states it and a PSRAM is there at all (docs/notes/s3-psram-abi-slice-plan.md, slice 1).
        if (want > 0 && def.psramMode === 'octal') psramMode = 2;
        else if (want > 0 && def.psramMode === 'quad') psramMode = 1;
      }
    } catch { return null; } // before any slot or worker exists
    if (!wasm || wasm.length === 0 || wasm.length > LIMITS.wasmBytes) { d.onRefuse?.('wasm-missing'); return null; }
    let rom: Uint8Array | undefined;
    if (row.image === 'merged') {
      let r: Uint8Array | null = null;
      try { r = d.romFor?.(def.kind) ?? null; } catch { return null; }
      if (!r) { d.onRefuse?.('rom-missing'); return null; } // before any slot or worker exists
      rom = r;
    }
    const release = d.slots.acquire(board.id);
    // The board's own slot first: when the pool is full AND this board is one of the holders, the state is exactly what a
    // leaked slot looks like, and calling it a cap problem is the misdiagnosis this whole slice exists to remove. B measured
    // it on aee5546eb: two slots, both held, one holder asks again, and it was told "the app already holds 2 of its 2".
    if (!release) { d.onRefuse?.(d.slots.has(board.id) ? 'slot-held' : 'slot-cap'); return null; }
    let port: WorkerPort;
    try { port = d.createPort(); } catch { release(); d.onRefuse?.('port-failed'); return null; }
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
