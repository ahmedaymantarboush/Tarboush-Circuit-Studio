// Worker side of the async pin layer. Transport-agnostic: `post` sends to the main thread.
import { Esp32Runner, type PinEmulator } from './pinBridge';
import type { McuPinDriveState } from '../spiceSolver';
import { isEngineFailure } from './engineGuard';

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
  /** The engine's esp32sim.wasm bytes (already hash-verified by the desktop process). */
  wasm?: Uint8Array;
}
export interface WorkerAdvance { cmd: 'advance'; seq: number; dtMs: number; volts: Record<number, number> }
export interface WorkerDispose { cmd: 'dispose' }
export type WorkerMsgIn = WorkerInit | WorkerAdvance | WorkerDispose;
export type WorkerMsgOut =
  | { t: 'ready' }
  | { t: 'drives'; seq: number; drives: Record<string, McuPinDriveState>; cycles: number; emuMs: number; wallMs: number }
  | { t: 'error'; message: string };

/** The emulator the worker drives: the pin surface plus loading, booting and JIT warm-up. */
export interface BootableEmulator extends PinEmulator {
  loadApp(img: Uint8Array): void;
  boot(): void;
  warmUp?(board: string): void;
}

export function createPinWorkerHandler(deps: {
  createEmu: (o: { board: string; flashMb: number; psramMb: number }) => Promise<BootableEmulator>;
  now?: () => number;
}): (msg: WorkerMsgIn, post: (m: WorkerMsgOut) => void) => Promise<void> {
  const now = deps.now ?? (() => Date.now());
  let runner: Esp32Runner | null = null;
  let volts: Record<number, number> = {};
  // Terminal once disposed: nothing created, booted, posted or advanced after that point.
  let disposed = false;
  let initializing = false;
  return async (msg, post) => {
    if (disposed) return;
    if (msg.cmd === 'dispose') {
      disposed = true;
      runner?.dispose();
      runner = null;
      return;
    }
    let created: BootableEmulator | null = null;
    try {
      if (msg.cmd === 'init') {
        initializing = true;
        const emu = await deps.createEmu({ board: msg.board, flashMb: msg.flashMb ?? 4, psramMb: msg.psramMb ?? 0 });
        if (disposed) { emu.dispose?.(); return; } // disposed while the factory was pending: drop the late emulator
        created = emu;
        emu.warmUp?.(msg.board); // lets V8 optimise the core before the first real frame
        emu.loadApp(msg.app);
        emu.boot();
        runner = new Esp32Runner({
          emu, boardId: msg.boardId, outputPins: msg.outputPins, inputPins: msg.inputPins,
          vdd: msg.vdd ?? 3.3, readPinVoltage: (p) => volts[p] ?? 0,
        });
        initializing = false;
        created = null;
        post({ t: 'ready' });
      } else if (msg.cmd === 'advance') {
        if (initializing) return;
        if (!runner) throw new Error('advance before init');
        volts = msg.volts ?? {};
        const t0 = now();
        runner.step(msg.dtMs);
        post({ t: 'drives', seq: msg.seq, drives: runner.getPinDrives(), cycles: runner.getDebugSnapshot().cycles, emuMs: msg.dtMs, wallMs: now() - t0 });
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
