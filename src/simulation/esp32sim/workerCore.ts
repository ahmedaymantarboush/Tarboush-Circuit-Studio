// Worker side of the async pin layer. Transport-agnostic: `post` sends to the main thread.
import { Esp32Runner, type PinEmulator } from './pinBridge';
import type { McuPinDriveState } from '../spiceSolver';

export interface WorkerInit {
  cmd: 'init';
  board: string;
  boardId: string;
  app: Uint8Array;
  outputPins: number[];
  inputPins: number[];
  vdd?: number;
  flashMb?: number;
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
  createEmu: (o: { board: string; flashMb: number }) => Promise<BootableEmulator>;
  now?: () => number;
}): (msg: WorkerMsgIn, post: (m: WorkerMsgOut) => void) => Promise<void> {
  const now = deps.now ?? (() => Date.now());
  let runner: Esp32Runner | null = null;
  let volts: Record<number, number> = {};
  return async (msg, post) => {
    try {
      if (msg.cmd === 'init') {
        const emu = await deps.createEmu({ board: msg.board, flashMb: msg.flashMb ?? 4 });
        emu.warmUp?.(msg.board); // lets V8 optimise the core before the first real frame
        emu.loadApp(msg.app);
        emu.boot();
        runner = new Esp32Runner({
          emu, boardId: msg.boardId, outputPins: msg.outputPins, inputPins: msg.inputPins,
          vdd: msg.vdd ?? 3.3, readPinVoltage: (p) => volts[p] ?? 0,
        });
        post({ t: 'ready' });
      } else if (msg.cmd === 'advance') {
        if (!runner) throw new Error('advance before init');
        volts = msg.volts ?? {};
        const t0 = now();
        runner.step(msg.dtMs);
        post({ t: 'drives', seq: msg.seq, drives: runner.getPinDrives(), cycles: runner.getDebugSnapshot().cycles, emuMs: msg.dtMs, wallMs: now() - t0 });
      } else if (msg.cmd === 'dispose') {
        runner?.dispose();
        runner = null;
      }
    } catch (e) {
      post({ t: 'error', message: String((e as Error)?.message ?? e) });
    }
  };
}
