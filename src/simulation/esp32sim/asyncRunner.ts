// Main-thread proxy with the BoardRunner shape over a Worker running Esp32Runner.
// simulationEngine.step() is synchronous, so this never waits:
//  - step(dt) samples solver voltages and sends one advance if the worker is idle, else queues dt (bounded).
//  - getPinDrives() returns the last drives the worker produced: one frame old at best. Firmware reacts to the
//    solver one frame late and sub-frame timing is lost (bit-banged waveforms arrive as window averages).
//  - if the worker is slower than real time the excess is dropped and counted (stats().droppedMs): simulated
//    time lags wall time visibly instead of blocking the UI.
import type { CpuDebugSnapshot } from '../../types/circuit';
import type { McuPinDriveState } from '../spiceSolver';
import type { BoardRunner } from '../mcuEmulators';
import type { BoardMonitor } from '../monitor';
import type { WorkerMsgOut } from './workerCore';

export interface WorkerPort {
  postMessage(msg: Record<string, unknown>): void;
  onmessage: ((m: { data: WorkerMsgOut } | WorkerMsgOut) => void) | null;
  onerror: ((e: unknown) => void) | null;
  terminate?(): void | Promise<void>;
}

export interface AsyncEsp32RunnerOptions {
  port: WorkerPort;
  boardId: string;
  board: string;
  app: Uint8Array;
  /** esp32sim.wasm bytes for the worker (sent once in init). */
  wasm?: Uint8Array;
  outputPins?: number[];
  inputPins?: number[];
  vdd?: number;
  readPinVoltage?: (pin: number) => number;
  maxQueuedMs?: number;
}

export class AsyncEsp32Runner implements BoardRunner {
  private readonly port: WorkerPort;
  private readonly boardId: string;
  private readonly inputPins: number[];
  private readonly readPinVoltage: (pin: number) => number;
  private readonly maxQueuedMs: number;
  private drives: Record<string, McuPinDriveState> = {};
  private pendingMs = 0;
  private inFlight = false;
  private seq = 0;
  private isReady = false;
  private err: Error | null = null;
  private cycles = 0;
  private idle: Array<() => void> = [];
  private readonly readyP: Promise<void>;
  private resolveReady!: () => void;
  private rejectReady!: (e: Error) => void;
  private s = { messagesSent: 0, framesApplied: 0, emulatedMs: 0, droppedMs: 0, workerWallMs: 0 };

  constructor(o: AsyncEsp32RunnerOptions) {
    this.port = o.port;
    this.boardId = o.boardId;
    this.inputPins = o.inputPins ?? [];
    this.readPinVoltage = o.readPinVoltage ?? (() => 0);
    this.maxQueuedMs = o.maxQueuedMs ?? 100;
    this.readyP = new Promise((res, rej) => { this.resolveReady = res; this.rejectReady = rej; });
    this.readyP.catch(() => undefined);
    o.port.onmessage = (m) => this.onMessage('data' in m && (m as { data?: unknown }).data !== undefined && !('t' in m) ? (m as { data: WorkerMsgOut }).data : (m as WorkerMsgOut));
    o.port.onerror = (e) => this.fail(e instanceof Error ? e : new Error(String((e as { message?: string })?.message ?? e)));
    o.port.postMessage({ cmd: 'init', board: o.board, boardId: o.boardId, app: o.app, wasm: o.wasm, outputPins: o.outputPins ?? [], inputPins: this.inputPins, vdd: o.vdd ?? 3.3 });
  }

  ready(): Promise<void> { return this.readyP; }
  error(): Error | null { return this.err; }

  step(dtMs: number): void {
    const total = this.pendingMs + dtMs;
    this.pendingMs = Math.min(this.maxQueuedMs, total);
    this.s.droppedMs += total - this.pendingMs;
    this.pump();
  }

  private pump(): void {
    if (this.inFlight || this.pendingMs <= 0 || !this.isReady || this.err) return;
    const volts: Record<number, number> = {};
    for (const p of this.inputPins) volts[p] = this.readPinVoltage(p);
    const dtMs = this.pendingMs;
    this.pendingMs = 0;
    this.inFlight = true;
    this.s.messagesSent++;
    this.port.postMessage({ cmd: 'advance', seq: ++this.seq, dtMs, volts });
  }

  private onMessage(m: WorkerMsgOut): void {
    if (m.t === 'ready') {
      this.isReady = true;
      this.resolveReady();
      this.pump();
    } else if (m.t === 'drives') {
      this.drives = m.drives;
      this.cycles = m.cycles;
      this.inFlight = false;
      this.s.framesApplied++;
      this.s.emulatedMs += m.emuMs;
      this.s.workerWallMs += m.wallMs;
      this.pump();
      this.notifyIdle();
    } else if (m.t === 'error') {
      this.fail(new Error(m.message));
    }
  }

  private fail(e: Error): void {
    this.err = e;
    this.rejectReady(e);
    this.inFlight = false;
    this.notifyIdle();
  }

  private notifyIdle(): void {
    if (!this.inFlight && this.pendingMs <= 0) {
      const w = this.idle;
      this.idle = [];
      w.forEach((f) => f());
    }
  }

  /** Resolves when nothing is queued or in flight. For tests and shutdown; the engine never calls it. */
  flush(): Promise<void> {
    return new Promise((res, rej) => {
      if (this.err) return rej(this.err);
      if (!this.inFlight && this.pendingMs <= 0) return res();
      this.idle.push(() => (this.err ? rej(this.err) : res()));
    });
  }

  getPinDrives(): Record<string, McuPinDriveState> { return this.drives; }

  /** Level 'modeled': a machine-code emulator of a generic model, not the real chip and not cycle-exact. */
  getMonitor(): BoardMonitor {
    return {
      engine: 'esp32sim worker (generic-model)', level: 'modeled',
      summary: [['Engine', 'esp32sim (generic model)'], ['Simulated cycles', String(this.cycles)], ['Emulated ms', String(Math.round(this.s.emulatedMs))], ['Dropped ms', String(Math.round(this.s.droppedMs))]],
      groups: [], regions: [], variables: [], tasks: [],
    };
  }

  stats() {
    return { ...this.s, pendingMs: this.pendingMs, inFlight: this.inFlight, rtf: this.s.workerWallMs > 0 ? this.s.emulatedMs / this.s.workerWallMs : 0 };
  }

  getDebugSnapshot(): CpuDebugSnapshot {
    return { boardId: this.boardId, engine: 'esp32sim worker (generic-model)', pc: 0, sp: 0, cycles: this.cycles, halted: false, registers: {} };
  }

  async dispose(): Promise<void> {
    try { this.port.postMessage({ cmd: 'dispose' }); } catch { /* port already closed */ }
    await this.port.terminate?.();
  }
}
