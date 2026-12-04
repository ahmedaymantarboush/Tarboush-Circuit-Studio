// Worker side of the async pin layer. Transport-agnostic: `post` sends to the main thread.
import { ADVANCE_MAX_MS, Esp32Runner, STEP_MAX_CYCLES, type PinEmulator } from './pinBridge';
import type { UartPadEdge } from './uartPad';
import { UART_HOOK_BAUD_MAX, UART_RX_PUSH_MAX_BYTES, UART_TX_RECORDS_PER_FRAME_MAX, type UartTxRecord } from './uartRecords';
import type { PwmPadEdge } from './ledcPad';
import type { McuPinDriveState } from '../spiceSolver';
import { isEngineFailure } from './engineGuard';
import { SERIAL_SOURCES, SERIAL_MAX_INPUT, type SerialBatch, type SerialChunk, type SerialSource } from './engineKinds';
import { msForCycles } from '../guestClock';
import { faultLine } from './faultReport';

export interface WorkerInit {
  cmd: 'init';
  /** Engine board name; the worker entry derives it from `kind`. */
  board: string;
  kind?: string;
  boardId: string;
  app: Uint8Array;
  outputPins: number[];
  inputPins: number[];
  vdd?: number;
  flashMb?: number;
  psramMb?: number;
  /** 'merged': app is a whole flash image and rom is the chip ROM (booted through the ROM). Derived from the kind by the worker entry. */
  image?: 'app' | 'merged';
  /** Input-threshold chip key (pinBridge), derived from the kind's tuple by the worker entry. Absent means the default fractions. */
  chip?: string;
  rom?: Uint8Array;
  /** The engine's esp32sim.wasm bytes (already hash-verified by the desktop process). */
  wasm?: Uint8Array;
  /** Console UART TX pad to synthesize, with uartBaud (both or neither; checked by the worker entry). The engine models no UART peripheral, so the console bytes are framed onto this pad. */
  uartTxPin?: number;
  /** Baud of the synthesized console UART TX waveform (300..4000000). */
  uartBaud?: number;
  /** The configured guest CPU frequency in MHz (guestClock.ts). The worker entry checks it against the kind's own choices;
      absent means the engine's rate, which is the same thing for every kind that has no configurable clock. */
  cpuMhz?: number;
}
export interface WorkerAdvance { cmd: 'advance'; seq: number; dtMs: number; volts: Record<number, number> }
/** Debug step: run exactly `cycles` cycles (1..STEP_MAX_CYCLES). The host sends it while paused; `volts` keeps the last input voltages when absent. */
export interface WorkerStep { cmd: 'step'; seq: number; cycles: number; volts?: Record<number, number> }
export interface WorkerDispose { cmd: 'dispose' }
/** Console input: text as typed on one of the chip's serial sources (usb, uart0, uart1). */
export interface WorkerSerialIn { cmd: 'serial-in'; src: SerialSource; data: string }
/** A wired part's TX bytes onto a chip pad, toward the UART whose RX route matches (engine patch 0007 hook). */
export interface WorkerUartRx { cmd: 'uart-rx'; pin: number; baud: number; bytes: number[] }
/** Ask for the pc and registers of one core. Answered with `debug` (raw null = unavailable). Never moves the engine. */
export interface WorkerDebugSnap { cmd: 'debug-snap'; seq: number; core: 0 | 1 }
export type WorkerMsgIn = WorkerInit | WorkerAdvance | WorkerStep | WorkerDispose | WorkerSerialIn | WorkerUartRx | WorkerDebugSnap;
export type WorkerMsgOut =
  | { t: 'ready'; hz: number; engineHz: number }
  | { t: 'drives'; seq: number; drives: Record<string, McuPinDriveState>; cycles: number; emuMs: number; wallMs: number; uartEdges?: UartPadEdge[]; uartDropped?: { bytes: number; edges: number }; pwmEdges?: PwmPadEdge[]; pwmDropped?: { edges: number }; uartRecords?: UartTxRecord[]; uartHookDrops?: { txOverflow: number; rxDropped: number; workerDropped: number } }
  | { t: 'serial'; seq: number; chunks: SerialChunk[]; dropped: number }
  | { t: 'debug'; seq: number; core: number; raw: { core: number; arch: 'xtensa' | 'riscv'; pc: number; regs: Array<[string, number]> } | null }
  | { t: 'error'; message: string };

/** The emulator the worker drives: the pin surface plus loading, booting and JIT warm-up. */
export interface BootableEmulator extends PinEmulator {
  loadApp(img: Uint8Array): void;
  /** Load the chip ROM, then a whole flash image at offset 0 (the bootloader and partition table are inside it). */
  loadMerged?(rom: Uint8Array, flash: Uint8Array): void;
  /** direct = true boots the app directly (C3 path); false runs the ROM and bootloader. */
  boot(direct?: boolean): void;
  warmUp?(board: string): void;
  /** Drain the engine's console output (always drains; keeps serial text only, bounded). */
  takeSerial?(): SerialBatch;
  sendSerial?(src: SerialSource, data: string): void;
  /** pc and registers of a core, or undefined when unavailable. Optional: an old engine has none. */
  debugSnapshot?(core: number): { core: number; pc: number; regs: Array<[string, number]> } | undefined;
}

export function createPinWorkerHandler(deps: {
  createEmu: (o: { board: string; flashMb: number; psramMb: number }) => Promise<BootableEmulator>;
  now?: () => number;
}): (msg: WorkerMsgIn, post: (m: WorkerMsgOut) => void) => Promise<void> {
  const now = deps.now ?? (() => Date.now());
  const te = new TextEncoder();
  let runner: Esp32Runner | null = null;
  let explained6: Esp32Runner | null = null; // the cause-6 explanation is said once per runner, then one short line per command
  let volts: Record<number, number> = {};
  // Terminal once disposed: nothing created, booted, posted or advanced after that point.
  let disposed = false;
  let initializing = false;
  let console_: BootableEmulator | null = null;
  let uartTx: { pin: number; baud: number } | null = null;
  let arch: 'xtensa' | 'riscv' = 'xtensa';
  let uartRxNoticeSent = false; // the no-hook uart-rx notice is said once per worker
  let workerUartRecordsDropped = 0; // records the per-frame message bound cut (the engine's own bounds are separate)
  return async (msg, post) => {
    if (disposed) return;
    if (msg.cmd === 'dispose') {
      disposed = true;
      runner?.dispose();
      runner = null; console_ = null; uartTx = null;
      return;
    }
    let created: BootableEmulator | null = null;
    try {
      if (msg.cmd === 'init') {
        initializing = true;
        arch = msg.board === 'esp32c3' ? 'riscv' : 'xtensa';
        const emu = await deps.createEmu({ board: msg.board, flashMb: msg.flashMb ?? 4, psramMb: msg.psramMb ?? 0 });
        if (disposed) { emu.dispose?.(); return; } // disposed while the factory was pending: drop the late emulator
        created = emu;
        emu.warmUp?.(msg.board); // lets V8 optimise the core before the first real frame
        if (msg.image === 'merged') {
          if (!emu.loadMerged || !msg.rom) throw new Error('rom load rejected: the engine cannot load a merged image or the chip ROM is missing');
          emu.loadMerged(msg.rom, msg.app);
          emu.boot(false);
        } else {
          emu.loadApp(msg.app);
          emu.boot();
        }
        runner = new Esp32Runner({
          emu, boardId: msg.boardId, outputPins: msg.outputPins, inputPins: msg.inputPins,
          vdd: msg.vdd ?? 3.3, readPinVoltage: (p) => volts[p] ?? 0, chip: msg.chip, uartTxPin: msg.uartTxPin,
          ...(msg.cpuMhz !== undefined ? { guestCpuHz: msg.cpuMhz * 1_000_000 } : {}),
        });
        uartTx = msg.uartTxPin !== undefined && msg.uartBaud !== undefined ? { pin: msg.uartTxPin, baud: msg.uartBaud } : null;
        initializing = false;
        created = null; console_ = emu;
        post({ t: 'ready', hz: runner.clockHz, engineHz: runner.engineHz });
      } else if (msg.cmd === 'advance' || msg.cmd === 'step') {
        if (initializing) return;
        if (!runner) throw new Error(`${msg.cmd} before init`);
        if (msg.cmd === 'step' && (!Number.isInteger(msg.cycles) || msg.cycles < 1 || msg.cycles > STEP_MAX_CYCLES)) throw new Error('step refused: bad cycle count');
        if (msg.volts) volts = msg.volts; else if (msg.cmd === 'advance') volts = {};
        const t0 = now();
        if (msg.cmd === 'advance') runner.step(msg.dtMs); else runner.stepCycles(msg.cycles);
        const c1 = runner.getDebugSnapshot().cycles;
        const emuMs = msg.cmd === 'advance' ? Math.min(msg.dtMs, ADVANCE_MAX_MS) : msForCycles(runner.clockHz, msg.cycles); // the runner caps one advance at ADVANCE_MAX_MS; report what really ran
        const uartEdges = runner.takeUartPadEdges();
        // Runner-side UART loss rides every drives message once nonzero, so the proxy can surface all of it.
        const uartDropped = runner.uartDroppedBytes || runner.uartDroppedEdges ? { bytes: runner.uartDroppedBytes, edges: runner.uartDroppedEdges } : undefined;
        // LEDC/PWM pad edges for edge consumers (capped per window and per frame; loss counted, never silent).
        const pwmEdges = runner.takePwmPadEdges();
        const pwmDropped = runner.pwmDroppedEdges ? { edges: runner.pwmDroppedEdges } : undefined;
        // UART hook (patch 0007): when the engine records TX bytes with route and baud, those records ride every frame
        // (empty or not: the field's presence is how the main thread learns the hook is live), the console-text framing
        // below is off, and the engine's drop counters ride once anything was lost.
        const hook = runner.hasUartHook();
        let uartRecords: UartTxRecord[] | undefined;
        let uartHookDrops: { txOverflow: number; rxDropped: number; workerDropped: number } | undefined;
        if (hook) {
          const recs = runner.takeUartTxRecords();
          if (recs.length > UART_TX_RECORDS_PER_FRAME_MAX) {
            workerUartRecordsDropped += recs.length - UART_TX_RECORDS_PER_FRAME_MAX;
            recs.length = UART_TX_RECORDS_PER_FRAME_MAX;
          }
          uartRecords = recs;
          const d = runner.uartHookDrops();
          if ((d && (d.txOverflow || d.rxDropped)) || workerUartRecordsDropped) {
            uartHookDrops = { txOverflow: d?.txOverflow ?? 0, rxDropped: d?.rxDropped ?? 0, workerDropped: workerUartRecordsDropped };
          }
        }
        post({ t: 'drives', seq: msg.seq, drives: runner.getPinDrives(), cycles: c1, emuMs, wallMs: now() - t0, ...(uartEdges.length ? { uartEdges } : {}), ...(uartDropped ? { uartDropped } : {}), ...(pwmEdges.length ? { pwmEdges } : {}), ...(pwmDropped ? { pwmDropped } : {}), ...(uartRecords ? { uartRecords } : {}), ...(uartHookDrops ? { uartHookDrops } : {}) });
        // The engine queues console text, stats and display frames with no cap: drain every slice, post only serial text.
        const b = console_?.takeSerial?.();
        if (b && (b.chunks.length || b.dropped)) post({ t: 'serial', seq: msg.seq, chunks: b.chunks, dropped: b.dropped });
        // A bus fault is said out loud, in the serial monitor, and the board stops: the runner runs no further cycles after
        // recording it, so the firmware never carries on past an access the real chip would have faulted on.
        const fault = runner.takeFault?.();
        if (fault) {
          const brief = fault.cause === 6 && explained6 === runner;
          if (fault.cause === 6) explained6 = runner;
          post({ t: 'serial', seq: msg.seq, chunks: [{ src: 'uart0', data: faultLine(fault, { brief }) }], dropped: 0 });
        }
        // The engine models no UART peripheral, so the console UART0 bytes are framed onto the configured TX pad here.
        // They queue from the current cycle and play out over the next slices. usb and uart1 chunks are not the TX pad.
        // The console ABI carries text, not bytes: above 0x7f the encoder re-encodes as UTF-8 (a raw byte stream is not
        // preserved). Bytes can arrive faster than the baud rate: they queue at the runner, bounded by
        // UART_MAX_QUEUED_EDGES, and any excess drops and counts in uartDroppedBytes/uartDroppedEdges.
        if (uartTx && !hook && b?.chunks.length) { // no framing when the hook owns the pad: records carry the real bytes
          for (const ch of b.chunks) {
            if (ch.src !== 'uart0') continue;
            const bytes = te.encode(ch.data);
            if (bytes.length) runner.sendUart(Array.from(bytes), uartTx.baud);
          }
        }
      } else if (msg.cmd === 'debug-snap') {
        // Never an error for the user: anything that is not a clean snapshot is "unavailable" (raw null).
        let raw: Extract<WorkerMsgOut, { t: 'debug' }>['raw'] = null;
        if (!initializing && runner && console_?.debugSnapshot) {
          try {
            const r = console_.debugSnapshot(msg.core);
            if (r) raw = { core: r.core, arch, pc: r.pc, regs: r.regs };
          } catch (e) { if (isEngineFailure(e)) throw e; raw = null; }
        }
        post({ t: 'debug', seq: msg.seq, core: msg.core, raw });
      } else if (msg.cmd === 'uart-rx') {
        if (initializing || !runner) throw new Error('uart-rx before init');
        const ok = Number.isInteger(msg.pin) && msg.pin >= 0 && msg.pin <= 63
          && Number.isInteger(msg.baud) && msg.baud >= 1 && msg.baud <= UART_HOOK_BAUD_MAX
          && Array.isArray(msg.bytes) && msg.bytes.length >= 1 && msg.bytes.length <= UART_RX_PUSH_MAX_BYTES
          && msg.bytes.every((b) => Number.isInteger(b) && b >= 0 && b <= 0xff);
        if (!ok) throw new Error('uart-rx refused: bad pin, baud or bytes');
        const accepted = runner.uartRxPush(msg.pin, msg.baud, Uint8Array.from(msg.bytes));
        if (accepted === null && !uartRxNoticeSent) {
          // No hook in this engine: the part's bytes go nowhere, and that is said in the open (the monitor carries the
          // engine's own notices, like the fault lines), once, and the board keeps running. Never an invented delivery.
          uartRxNoticeSent = true;
          post({ t: 'serial', seq: 0, chunks: [{ src: 'uart0', data: 'esp32sim: a wired part answered, but its UART bytes were not delivered: this engine build has no UART hook (patch 0007).\n' }], dropped: 0 });
        }
        // A short accepted count is the engine's bounded queue: the loss is counted engine-side and rides uartHookDrops.
      } else if (msg.cmd === 'serial-in') {
        if (initializing || !runner || !console_) throw new Error('serial-in before init');
        if (!SERIAL_SOURCES.includes(msg.src) || typeof msg.data !== 'string' || msg.data.length < 1 || msg.data.length > SERIAL_MAX_INPUT) throw new Error('serial-in refused: bad source or text');
        if (!console_.sendSerial) throw new Error('serial-in refused: this engine cannot take console input');
        console_.sendSerial(msg.src, msg.data);
      }
    } catch (e) {
      initializing = false;
      if (isEngineFailure(e)) {
        // Poisoned engine: terminal. Never a cleanup call, and nothing is posted after a dispose; the host terminates the worker.
        const alreadyDisposed = disposed;
        disposed = true; runner = null; created = null;
        if (!alreadyDisposed) post({ t: 'error', message: String((e as Error).message) });
        return;
      }
      if (created) { try { created.dispose?.(); } catch { /* already failing */ } }
      if (disposed) return;
      post({ t: 'error', message: String((e as Error)?.message ?? e) });
    }
  };
}
