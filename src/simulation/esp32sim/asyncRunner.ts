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
import { describeLatency } from './latency';
import type { PacingSnapshot } from '../pacing/verdict';
import type { WorkerMsgOut } from './workerCore';
import { SERIAL_MAX_CHUNK, SERIAL_MAX_MESSAGES, SERIAL_SOURCES, UART_EDGES_PER_FRAME_MAX, PWM_EDGES_PER_FRAME_MAX } from './engineKinds';
import type { UartPadEdge } from './uartPad';
import { UART_HOOK_BAUD_MAX, UART_RX_PUSH_MAX_BYTES, UART_TX_RECORDS_PER_FRAME_MAX, UART_TX_RECORDS_QUEUED_MAX, sanitizeUartTxRecord, type UartTxRecord } from './uartRecords';
import type { PwmPadEdge } from './ledcPad';

export interface WorkerPort {
  postMessage(msg: Record<string, unknown>): void;
  onmessage: ((m: { data: WorkerMsgOut } | WorkerMsgOut) => void) | null;
  onerror: ((e: unknown) => void) | null;
  terminate?(): void | Promise<void>;
}

export interface AsyncEsp32RunnerOptions {
  port: WorkerPort;
  boardId: string;
  /** Our board kind (a row of KIND_TUPLES); the worker derives engine board, flash, PSRAM and pins from it. Default: esp32-c3. */
  kind?: string;
  board: string;
  app: Uint8Array;
  /** esp32sim.wasm bytes for the worker (sent once in init). */
  wasm?: Uint8Array;
  /** Chip ROM for merged-image kinds (S3); the worker refuses a merged kind without it. */
  rom?: Uint8Array;
  /** Console UART TX pad to synthesize, with uartBaud (both or neither). Drained via takeUartPadEdges(). */
  uartTxPin?: number;
  /** Baud of the synthesized console UART TX waveform. */
  uartBaud?: number;
  /** The configured guest CPU frequency in MHz (guestClock.ts). The worker checks it against the kind's own choices, and the
      engine refuses a frequency it does not execute at, so a wrong value stops the board loudly instead of timing it wrong. */
  cpuMhz?: number;
  psramMb?: number;
  /** PSRAM chip type from the board's card: 1 quad, 2 octal. Absent means unspecified. */
  psramMode?: 1 | 2;
  outputPins?: number[];
  inputPins?: number[];
  vdd?: number;
  readPinVoltage?: (pin: number) => number;
  maxQueuedMs?: number;
  /** A worker that has not posted ready by then is terminated (default 20 s: the engine is a 4.8 MB wasm). */
  readyTimeoutMs?: number;
  /** A worker that has not answered an advance by then is terminated (default 2 s for at most 100 ms of emulation). */
  advanceTimeoutMs?: number;
  /** Budget while the engine is cold: until it has answered COLD_START_EMU_MS of emulated time. Defaults to {@link COLD_START_TIMEOUT_MS}, or to advanceTimeoutMs when that is set and this is not. */
  coldStartTimeoutMs?: number;
  /** Serial monitor sink: each validated console chunk from the worker, in order. Optional; the counters run either way. */
  onSerialOut?: (text: string) => void;
  clock?: { setTimeout(fn: () => void, ms: number): unknown; clearTimeout(id: unknown): void };
}

/** A cold engine pays a one-time cost (ROM boot plus JIT compile) inside the first advance that runs a full slice: about 2.6 s on one core for a real S3 image, where every later 100 ms advance took 30 to 600 ms. Until the engine has answered one full slice (COLD_START_EMU_MS of emulated time) an advance gets this budget, about five times the measured cost and under the 20 s ready budget. The first advance can be tiny (a few thousand cycles), so the cost is not always in advance number one. */
export const COLD_START_TIMEOUT_MS = 15000;
/** Emulated milliseconds the engine must have answered before the short budget applies: one full ADVANCE_MAX_MS slice. */
export const COLD_START_EMU_MS = 100;
const MAX_DRIVES = 64;
const MAX_UART_EDGES = UART_EDGES_PER_FRAME_MAX; // a maximum advance at maximum baud fits; over it the worker is misbehaving
const MAX_UART_EDGES_QUEUED = 1_000_000; // accumulated edges the app has not drained yet; excess drops into stats().uartEdgesDropped
const MAX_UART_RECORDS = UART_TX_RECORDS_PER_FRAME_MAX; // per worker frame; over it the worker is misbehaving
const MAX_UART_RECORDS_QUEUED = UART_TX_RECORDS_QUEUED_MAX; // accumulated records the app has not drained yet; excess drops into stats().uartRecordsDropped
const MAX_PWM_EDGES = PWM_EDGES_PER_FRAME_MAX; // the worker bounds one frame to this; over it the worker is misbehaving
const MAX_PWM_EDGES_QUEUED = 1_000_000; // accumulated edges the app has not drained yet; excess drops into stats().pwmEdgesDropped
const MODES = new Set(['input', 'input_pullup', 'output', 'pwm', 'dac']);
const MAX_DAC_V = 10;
const num = (v: unknown, lo: number, hi: number): v is number => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
const MAX_ERROR_CHARS = 200;
const isRec = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** The engine's accepted byte count; null = the worker has no UART hook; 'unconfirmed' = posted, no answer (yet). */
export type UartRxResult = number | null | 'unconfirmed';
type UartRxCallback = (accepted: UartRxResult) => void;

export class AsyncEsp32Runner implements BoardRunner {
  private readonly port: WorkerPort;
  private readonly boardId: string;
  private readonly inputPins: number[];
  private readonly readPinVoltage: (pin: number) => number;
  private readonly maxQueuedMs: number;
  private drives: Record<string, McuPinDriveState> = {};
  private uartEdges: UartPadEdge[] = [];
  private uartRecs: UartTxRecord[] = [];
  /** null = no frame seen yet, true = the worker's engine has the UART hook (patch 0007), false = it has not. */
  private uartHookLive: boolean | null = null;
  private uartRxSeq = 0;
  private uartRxPending = new Map<number, UartRxCallback>();
  /** Pushes whose wait was given up: the bytes were posted and the engine may have taken them, so a late result is still honoured (bounded). */
  private uartRxEvicted = new Map<number, UartRxCallback>();
  private pwmEdges: PwmPadEdge[] = [];
  private pendingMs = 0;
  private inFlight = false;
  private seq = 0;
  private isReady = false;
  private err: Error | null = null;
  private closed = false;
  private sentMs = 0;
  private readonly allowedKeys: Set<string>;
  private timer: unknown = null;
  private readonly clock: NonNullable<AsyncEsp32RunnerOptions['clock']>;
  private readonly advanceTimeoutMs: number;
  private readonly coldStartTimeoutMs: number;
  private readonly onSerialOut?: (text: string) => void;
  private readonly uartTxPin?: number;
  private readonly uartBaud?: number;
  private cycles = 0;
  private idle: Array<() => void> = [];
  private readonly readyP: Promise<void>;
  private resolveReady!: () => void;
  private rejectReady!: (e: Error) => void;
  private s = { messagesSent: 0, framesApplied: 0, emulatedMs: 0, requestedMs: 0, droppedMs: 0, workerWallMs: 0, uartEdgesDropped: 0, workerUartDroppedBytes: 0, workerUartDroppedEdges: 0, workerSerialChunks: 0, workerSerialDropped: 0, clockGuestHz: 0, clockEngineHz: 0, pwmEdgesDropped: 0, workerPwmDroppedEdges: 0, uartRecordsDropped: 0, workerUartRecordsDropped: 0, workerUartTxOverflow: 0, workerUartRxDropped: 0, uartRxPushed: 0, uartRecordsInvalid: 0 };

  constructor(o: AsyncEsp32RunnerOptions) {
    this.port = o.port;
    this.boardId = o.boardId;
    this.inputPins = o.inputPins ?? [];
    this.readPinVoltage = o.readPinVoltage ?? (() => 0);
    this.maxQueuedMs = o.maxQueuedMs ?? 100;
    this.allowedKeys = new Set([...(o.outputPins ?? []), ...(o.inputPins ?? [])].map((p) => `${o.boardId}:GPIO${p}`));
    this.clock = o.clock ?? { setTimeout: (f, ms) => setTimeout(f, ms), clearTimeout: (id) => clearTimeout(id as ReturnType<typeof setTimeout>) };
    this.advanceTimeoutMs = o.advanceTimeoutMs ?? 2000;
    this.coldStartTimeoutMs = o.coldStartTimeoutMs ?? o.advanceTimeoutMs ?? COLD_START_TIMEOUT_MS;
    this.onSerialOut = o.onSerialOut;
    if ((o.uartTxPin === undefined) !== (o.uartBaud === undefined)) throw new Error('AsyncEsp32Runner: the UART TX pin and baud must come together');
    this.uartTxPin = o.uartTxPin;
    this.uartBaud = o.uartBaud;
    this.readyP = new Promise((res, rej) => { this.resolveReady = res; this.rejectReady = rej; });
    this.readyP.catch(() => undefined);
    o.port.onmessage = (m) => this.onMessage('data' in m && (m as { data?: unknown }).data !== undefined && !('t' in m) ? (m as { data: WorkerMsgOut }).data : (m as WorkerMsgOut));
    o.port.onerror = (e) => this.fail(new Error(String((e as { message?: string })?.message ?? e).slice(0, MAX_ERROR_CHARS)), true); // a native error ends the worker: terminate and let the owner release it
    this.arm(o.readyTimeoutMs ?? 20000, 'The ESP32 worker did not become ready in time');
    if (o.cpuMhz !== undefined && !num(o.cpuMhz, 1, 1000)) throw new Error('AsyncEsp32Runner: bad CPU frequency');
    o.port.postMessage({ cmd: 'init', kind: o.kind ?? 'esp32-c3', board: o.board, boardId: o.boardId, app: o.app, wasm: o.wasm, ...(o.rom ? { rom: o.rom } : {}), outputPins: o.outputPins ?? [], inputPins: this.inputPins, vdd: o.vdd ?? 3.3, ...(o.uartTxPin !== undefined && o.uartBaud !== undefined ? { uartTxPin: o.uartTxPin, uartBaud: o.uartBaud } : {}), ...(o.cpuMhz !== undefined ? { cpuMhz: o.cpuMhz } : {}), ...(o.psramMb !== undefined ? { psramMb: o.psramMb } : {}), ...(o.psramMode !== undefined ? { psramMode: o.psramMode } : {}) });
  }

  private arm(ms: number, why: string): void {
    this.disarm();
    this.timer = this.clock.setTimeout(() => {
      this.timer = null;
      this.fail(new Error(why), true);
    }, ms);
  }

  private disarm(): void {
    if (this.timer !== null) { this.clock.clearTimeout(this.timer); this.timer = null; }
  }

  ready(): Promise<void> { return this.readyP; }
  error(): Error | null { return this.err; }

  step(dtMs: number): void {
    // A non-finite dt advances nothing and leaves the counters untouched: NaN would poison pendingMs and requestedMs for
    // every later call (the same guard pinBridge.step makes for its carry).
    if (!Number.isFinite(dtMs)) return;
    this.s.requestedMs += dtMs;
    const total = this.pendingMs + dtMs;
    this.pendingMs = Math.min(this.maxQueuedMs, total);
    this.s.droppedMs += total - this.pendingMs;
    this.pump();
  }

  private pump(): void {
    if (this.inFlight || this.pendingMs <= 0 || !this.isReady || this.err || this.closed) return;
    const volts: Record<number, number> = {};
    for (const p of this.inputPins) volts[p] = this.readPinVoltage(p);
    const dtMs = this.pendingMs;
    this.pendingMs = 0;
    this.inFlight = true;
    this.sentMs = dtMs;
    this.s.messagesSent++;
    const budget = this.s.emulatedMs < COLD_START_EMU_MS ? this.coldStartTimeoutMs : this.advanceTimeoutMs;
    this.arm(budget, `The ESP32 worker is unresponsive: it did not answer an advance within ${budget} ms (stopped, or too slow on this host)`);
    this.port.postMessage({ cmd: 'advance', seq: ++this.seq, dtMs, volts });
  }

  private onMessage(m: WorkerMsgOut): void {
    if (this.closed || this.err) return; // late messages after dispose or failure change nothing
    if (!isRec(m)) return this.fail(new Error('The ESP32 worker sent a malformed message'), true);
    if (m.t === 'ready') {
      if (this.isReady) return this.fail(new Error('The ESP32 worker sent ready twice'), true);
      // The one guest clock, as the worker runs it: the configured frequency and the engine's own rate. A frame that does not
      // carry both is malformed; the two are equal by construction (the engine refuses a mismatch before it reports ready).
      if (!num(m.hz, 1, 1e10) || !num(m.engineHz, 1, 1e10)) return this.fail(new Error('The ESP32 worker sent a bad clock'), true);
      this.s.clockGuestHz = m.hz;
      this.s.clockEngineHz = m.engineHz;
      this.disarm();
      this.isReady = true;
      this.resolveReady();
      this.pump();
    } else if (m.t === 'drives') {
      if (!this.inFlight || m.seq !== this.seq) return this.fail(new Error('The ESP32 worker sent a bad frame (sequence mismatch)'), true);
      const clean = this.cleanDrives(m.drives);
      const edges = m.uartEdges === undefined ? [] : this.cleanUartEdges(m.uartEdges);
      const pwmEdges = m.pwmEdges === undefined ? [] : this.cleanPwmEdges(m.pwmEdges);
      this.pendingInvalid = 0;
      const recs = m.uartRecords === undefined ? [] : this.cleanUartRecords(m.uartRecords);
      let droppedOk = true;
      if (m.uartHookDrops !== undefined) { // engine-side UART loss, cumulative (patch 0007)
        const d = m.uartHookDrops;
        const n = (v: unknown) => Number.isSafeInteger(v) && (v as number) >= 0;
        if (!isRec(d) || !n(d.txOverflow) || !n(d.rxDropped) || !n(d.workerDropped)) droppedOk = false;
        else { this.s.workerUartTxOverflow = d.txOverflow as number; this.s.workerUartRxDropped = d.rxDropped as number; this.s.workerUartRecordsDropped = d.workerDropped as number; }
      }
      if (m.uartDropped !== undefined) { // runner-side UART loss, cumulative
        const u = m.uartDropped;
        if (!isRec(u) || !Number.isSafeInteger(u.bytes) || (u.bytes as number) < 0 || !Number.isSafeInteger(u.edges) || (u.edges as number) < 0) droppedOk = false;
        else { this.s.workerUartDroppedBytes = u.bytes as number; this.s.workerUartDroppedEdges = u.edges as number; }
      }
      if (m.pwmDropped !== undefined) { // runner-side PWM edge loss, cumulative
        const p = m.pwmDropped;
        if (!isRec(p) || !Number.isSafeInteger(p.edges) || (p.edges as number) < 0) droppedOk = false;
        else this.s.workerPwmDroppedEdges = p.edges as number;
      }
      const telemetry = Number.isSafeInteger(m.cycles) && m.cycles >= this.cycles && num(m.emuMs, 0, this.sentMs * 1.01 + 1) && num(m.wallMs, 0, 60000);
      if (!clean || !edges || !pwmEdges || !recs || !droppedOk || !telemetry) return this.fail(new Error('The ESP32 worker sent a bad frame (invalid content)'), true);
      this.disarm();
      this.s.uartRecordsInvalid += this.pendingInvalid; this.pendingInvalid = 0;
      this.uartHookLive = m.uartRecords !== undefined; // a hook engine marks every frame; an absent field is no hook
      this.drives = clean;
      if (edges.length) {
        // Accumulate across frames so the app can drain less often, bounded: excess drops and counts in stats().
        const room = Math.max(0, MAX_UART_EDGES_QUEUED - this.uartEdges.length);
        if (edges.length > room) this.s.uartEdgesDropped += edges.length - room;
        this.uartEdges = this.uartEdges.concat(edges.slice(0, room)); // concat, not spread: a full message is 64k edges
      }
      if (pwmEdges.length) {
        const room = Math.max(0, MAX_PWM_EDGES_QUEUED - this.pwmEdges.length);
        if (pwmEdges.length > room) this.s.pwmEdgesDropped += pwmEdges.length - room;
        this.pwmEdges = this.pwmEdges.concat(pwmEdges.slice(0, room));
      }
      if (recs.length) {
        const room = Math.max(0, MAX_UART_RECORDS_QUEUED - this.uartRecs.length);
        if (recs.length > room) this.s.uartRecordsDropped += recs.length - room;
        this.uartRecs = this.uartRecs.concat(recs.slice(0, room));
      }
      this.cycles = m.cycles;
      this.inFlight = false;
      this.s.framesApplied++;
      this.s.emulatedMs += m.emuMs;
      this.s.workerWallMs += m.wallMs;
      this.pump();
      this.notifyIdle();
    } else if (m.t === 'serial') {
      // Console text from the worker, for the serial monitor. Validate strictly, count it, then deliver each chunk in
      // order to the sink when one is attached. A throwing listener must not break the runner: the counts still moved.
      const c = (m as { chunks?: unknown; dropped?: unknown }).chunks;
      const dr = (m as { dropped?: unknown }).dropped;
      const ok = Array.isArray(c) && c.length <= SERIAL_MAX_MESSAGES && Number.isSafeInteger(dr) && (dr as number) >= 0
        && c.every((ch) => isRec(ch) && typeof ch.data === 'string' && ch.data.length <= SERIAL_MAX_CHUNK && typeof ch.src === 'string' && (SERIAL_SOURCES as readonly string[]).includes(ch.src));
      if (!ok) return this.fail(new Error('The ESP32 worker sent a bad frame (invalid content)'), true);
      this.s.workerSerialChunks += (c as unknown[]).length;
      this.s.workerSerialDropped += dr as number;
      if (this.onSerialOut) for (const ch of c as { data: string }[]) { try { this.onSerialOut(ch.data); } catch { /* listener bug: the runner keeps running */ } }
    } else if (m.t === ('uart-rx-result' as string)) {
      const r = m as unknown as { id?: unknown; accepted?: unknown };
      const okAcc = r.accepted === null || (Number.isSafeInteger(r.accepted) && (r.accepted as number) >= 0 && (r.accepted as number) <= UART_RX_PUSH_MAX_BYTES);
      if (!Number.isSafeInteger(r.id) || !okAcc) return this.fail(new Error('The ESP32 worker sent a bad frame (invalid content)'), true);
      const id = r.id as number;
      const cb = this.uartRxPending.get(id) ?? this.uartRxEvicted.get(id);
      if (cb) { this.uartRxPending.delete(id); this.uartRxEvicted.delete(id); try { cb(r.accepted as number | null); } catch { /* listener bug */ } }
    } else if (m.t === 'error') {
      this.fail(new Error(String(m.message).slice(0, MAX_ERROR_CHARS)), true);
    } else {
      this.fail(new Error('The ESP32 worker sent an unknown message'), true);
    }
  }

  /** Copies only allow-listed fields of well-formed drives for this runner's own pins; null when anything is off. */
  private cleanDrives(d: unknown): Record<string, McuPinDriveState> | null {
    if (!isRec(d)) return null;
    const keys = Object.keys(d);
    if (keys.length > MAX_DRIVES) return null;
    const out: Record<string, McuPinDriveState> = {};
    for (const k of keys) {
      const v = d[k];
      if (!this.allowedKeys.has(k) || !isRec(v) || typeof v.mode !== 'string' || !MODES.has(v.mode) || typeof v.digitalHigh !== 'boolean' || !num(v.pwmDuty, 0, 1)) return null;
      if (v.dacVoltage !== undefined && !num(v.dacVoltage, 0, MAX_DAC_V)) return null;
      const c: McuPinDriveState = { mode: v.mode as McuPinDriveState['mode'], digitalHigh: v.digitalHigh, pwmDuty: v.pwmDuty };
      if (v.dacVoltage !== undefined) c.dacVoltage = v.dacVoltage;
      out[k] = c;
    }
    return out;
  }

  /** Well-formed uartEdges only: a bounded list of {cycle, level 0|1}; null when anything is off. */
  private cleanUartEdges(u: unknown): UartPadEdge[] | null {
    if (!Array.isArray(u) || u.length > MAX_UART_EDGES) return null;
    const out: UartPadEdge[] = [];
    for (const e of u) {
      if (!isRec(e) || !Number.isSafeInteger(e.cycle) || (e.cycle as number) < 0 || (e.level !== 0 && e.level !== 1)) return null;
      out.push({ cycle: e.cycle as number, level: e.level as 0 | 1 });
    }
    return out;
  }

  /** Well-formed uartRecords only: a bounded list of validated records; null when anything is off. */
  private cleanUartRecords(u: unknown): UartTxRecord[] | null {
    if (!Array.isArray(u) || u.length > MAX_UART_RECORDS) return null;
    const out: UartTxRecord[] = [];
    let invalid = 0;
    for (const r of u) {
      const c = sanitizeUartTxRecord(r);
      if (c === 'structural') return null; // the worker is broken: fail the frame
      if (c.flag) invalid++;
      if (c.rec) out.push(c.rec);
    }
    this.pendingInvalid = invalid;
    return out;
  }
  private pendingInvalid = 0;

  /** Well-formed pwmEdges only: a bounded list of {cycle, pin, level 0|1}; null when anything is off. */
  private cleanPwmEdges(u: unknown): PwmPadEdge[] | null {
    if (!Array.isArray(u) || u.length > MAX_PWM_EDGES) return null;
    const out: PwmPadEdge[] = [];
    for (const e of u) {
      if (!isRec(e) || !Number.isSafeInteger(e.cycle) || (e.cycle as number) < 0 || (e.level !== 0 && e.level !== 1) || !Number.isSafeInteger(e.pin) || (e.pin as number) < 0 || (e.pin as number) > 255) return null;
      out.push({ cycle: e.cycle as number, pin: e.pin as number, level: e.level as 0 | 1 });
    }
    return out;
  }

  private fail(e: Error, terminate = false): void {
    if (this.closed) return;
    this.disarm();
    this.err = e;
    this.rejectReady(e);
    // the bytes were posted to a worker that is now gone: unconfirmed, which is not the same as "no hook"
    for (const cb of this.uartRxPending.values()) { try { cb('unconfirmed'); } catch { /* listener bug */ } }
    this.uartRxPending.clear();
    this.uartRxEvicted.clear();
    this.inFlight = false;
    this.pendingMs = 0; // a failed runner never sends the queued time, so nothing is left to wait for
    if (terminate) { try { void Promise.resolve(this.port.terminate?.()).catch(() => undefined); } catch { /* already gone */ } }
    this.notifyIdle();
  }

  private notifyIdle(): void {
    if (this.err || (!this.inFlight && this.pendingMs <= 0)) {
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
  /** Synthesized console UART TX pad edges received since the last take (empty when no TX pad is configured).
      Accumulates across frames up to a bound; undrained excess drops and counts in stats().uartEdgesDropped. */
  takeUartPadEdges(): UartPadEdge[] { const e = this.uartEdges; this.uartEdges = []; return e; }

  /** The console UART TX pad these edges belong to, with the baud and the guest clock the worker reported at init; null
      when no pad is configured or the worker has not reported its clock yet. */
  uartPad(): { gpio: number; baud: number; hz: number } | null {
    if (this.uartTxPin === undefined || this.uartBaud === undefined) return null;
    const hz = this.s.clockGuestHz;
    return Number.isFinite(hz) && hz > 0 ? { gpio: this.uartTxPin, baud: this.uartBaud, hz } : null;
  }

  /** LEDC/PWM pad edges received since the last take, cycle-sorted, per pin. For edge consumers (logic
      analyzer, a pin read by another MCU); the averaged-duty drive path is unchanged. Accumulates across
      frames up to a bound; undrained excess drops and counts in stats().pwmEdgesDropped. */
  takePwmPadEdges(): PwmPadEdge[] { const e = this.pwmEdges; this.pwmEdges = []; return e; }

  /** Engine UART TX records (patch 0007) since the last take. Null when the engine has no UART hook (or no frame has
      said yet): the caller stays on the console-edge path. Accumulates across frames up to a bound; undrained excess
      drops and counts in stats().uartRecordsDropped. */
  takeUartTxRecords(): UartTxRecord[] | null {
    if (this.uartHookLive !== true) return null;
    const r = this.uartRecs;
    this.uartRecs = [];
    return r;
  }

  /** A wired part's TX bytes onto a chip pad, toward the UART whose RX route matches. False = not delivered: the hook
      is not live (old engine, or no frame seen yet) or the runner is down. True = handed to the worker; the engine's
      own acceptance and drops surface through stats(). Bad arguments are a caller bug and throw. */
  pushUartRx(gpio: number, baud: number, bytes: number[], onResult?: UartRxCallback): boolean {
    if (!Number.isInteger(gpio) || gpio < 0 || gpio > 63) throw new Error(`pushUartRx: bad pin ${gpio}`);
    if (!Number.isInteger(baud) || baud < 1 || baud > UART_HOOK_BAUD_MAX) throw new Error(`pushUartRx: bad baud ${baud}`);
    if (!Array.isArray(bytes) || bytes.length < 1 || bytes.length > UART_RX_PUSH_MAX_BYTES || !bytes.every((b) => Number.isInteger(b) && b >= 0 && b <= 0xff)) throw new Error('pushUartRx: bad bytes');
    if (this.err || this.closed || this.uartHookLive !== true) return false;
    const id = ++this.uartRxSeq;
    if (onResult) {
      if (this.uartRxPending.size >= 256) { // the worker stopped answering: the oldest wait is given up as NOT CONFIRMED (posted, outcome unknown)
        const [oldId, oldCb] = this.uartRxPending.entries().next().value as [number, UartRxCallback];
        this.uartRxPending.delete(oldId);
        if (this.uartRxEvicted.size >= 1024) this.uartRxEvicted.delete(this.uartRxEvicted.keys().next().value as number);
        this.uartRxEvicted.set(oldId, oldCb);
        try { oldCb('unconfirmed'); } catch { /* listener bug */ }
      }
      this.uartRxPending.set(id, onResult);
    }
    this.port.postMessage({ cmd: 'uart-rx', id, pin: gpio, baud, bytes: bytes.slice() });
    this.s.uartRxPushed += bytes.length;
    return true;
  }

  /** What the hook has lost or refused so far, for a user-visible line. */
  uartHookStats(): { recordsDropped: number; recordsInvalid: number; rxPushed: number; txOverflow: number; rxDropped: number; workerDropped: number } {
    return { recordsDropped: this.s.uartRecordsDropped, recordsInvalid: this.s.uartRecordsInvalid, rxPushed: this.s.uartRxPushed, txOverflow: this.s.workerUartTxOverflow, rxDropped: this.s.workerUartRxDropped, workerDropped: this.s.workerUartRecordsDropped };
  }

  /** The guest clock the engine's cycles are counted in, as the worker reported it (0 before it does). */
  guestClockHz(): number { return this.s.clockGuestHz; }

  /**
   * What the app measured this frame (target, applied rate, windowed dropped share), so the monitor panel judges the same
   * numbers as the toolbar. Null clears it: the panel falls back to this runner's own counters, with no target to judge by.
   */
  setPacing(snapshot: PacingSnapshot | null): void { this.pacing = snapshot; }
  private pacing: PacingSnapshot | null = null;

  /** Level 'modeled': a machine-code emulator of a generic model, not the real chip and not cycle-exact. */
  getMonitor(): BoardMonitor {
    return {
      engine: 'esp32sim worker (generic-model)', level: 'modeled',
      summary: [
        ['Engine', 'esp32sim (generic model)'],
        ['Pin latency', describeLatency(this.stats(), { stopped: !!this.err || this.closed, pacing: this.pacing ?? undefined }).text],
        ['Simulated cycles', String(this.cycles)],
        ['Emulated ms', String(Math.round(this.s.emulatedMs))],
        ['Dropped ms', String(Math.round(this.s.droppedMs))],
      ],
      groups: [], regions: [], variables: [], tasks: [],
    };
  }

  /** lagMs: emulated time the engine asked for that the worker has not applied yet (queued plus in flight). */
  stats() {
    return {
      ...this.s, pendingMs: this.pendingMs, inFlight: this.inFlight,
      lagMs: this.pendingMs + (this.inFlight ? this.sentMs : 0),
      droppedShare: this.s.requestedMs > 0 ? this.s.droppedMs / this.s.requestedMs : 0,
      rtf: this.s.workerWallMs > 0 ? this.s.emulatedMs / this.s.workerWallMs : 0,
    };
  }

  getDebugSnapshot(): CpuDebugSnapshot {
    return { boardId: this.boardId, engine: 'esp32sim worker (generic-model)', pc: 0, sp: 0, cycles: this.cycles, halted: false, registers: {}, unavailable: ['pc', 'sp', 'registers'] };
  }

  async dispose(): Promise<void> {
    this.closed = true;
    this.disarm();
    try { this.port.postMessage({ cmd: 'dispose' }); } catch { /* port already closed */ }
    await this.port.terminate?.();
  }
}
