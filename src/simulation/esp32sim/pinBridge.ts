// Pin bridge between an esp32sim-style cycle-level GPIO emulator and the circuit solver.
// Pure logic: the emulator is injected, so this runs in a Worker, the renderer or a test.
// Accuracy label for everything electrical here: generic-model (logic thresholds, linear ADC).
import type { CpuDebugSnapshot } from '../../types/circuit';
import type { McuPinDriveState } from '../spiceSolver';
import type { BoardRunner } from '../mcuEmulators';
import { uartFrameEdges, type UartFrameOptions, type UartPadEdge } from './uartPad';
import type { UartTxRecord } from './uartRecords';
import { cyclesForMs } from '../guestClock';
import { LedcChannelEdges, type PwmPadEdge } from './ledcPad';
import { PWM_EDGES_PER_FRAME_MAX, PWM_EDGES_PER_PIN_WINDOW_MAX } from './engineKinds';
import { faultStops, type EngineFault } from './faultReport';

export const pinKey = (boardId: string, pin: number): string => `${boardId}:GPIO${pin}`;

// ESP32-S3 datasheet DC characteristics: VIH min 0.75 x VDD, VIL max 0.25 x VDD. Between them the real
// input is undefined; holding the previous level is this bridge's modelling choice.
export const VIH_FRAC = 0.75;
export const VIL_FRAC = 0.25;
// Per chip. Same numbers on all three because each datasheet was read and says so (not assumed).
// Sources (opened and read): ESP32-S3 datasheet DC Characteristics (documentation.espressif.com ESP32-S3 datasheet, read earlier); ESP32-C3 datasheet v1.0 Table 13 "DC Characteristics (3.3 V, 25 C)" (cdn.sparkfun.com/assets/1/a/5/a/6/esp32-c3_datasheet_en.pdf); classic ESP32 datasheet Table 13 (alldatasheet.net ESP32-D0WD page 41 and qdatasheet.com ESP32-D0WDQ6-V3 page 43). All three list VIH min 0.75 x VDD and VIL max 0.25 x VDD, VDD being the pad's own power domain.
export const CHIP_INPUT_THRESHOLDS: Record<string, { vih: number; vil: number }> = {
  'esp32-s3': { vih: 0.75, vil: 0.25 },
  'esp32-c3': { vih: 0.75, vil: 0.25 },
  esp32: { vih: 0.75, vil: 0.25 },
};

/** Maps a tuple chip name (engineKinds) to the CHIP_INPUT_THRESHOLDS key. Unknown chips get no entry: the default fractions apply. */
export function thresholdChipFor(chip: string): string | undefined {
  return { esp32c3: 'esp32-c3', esp32s3: 'esp32-s3', esp32: 'esp32' }[chip];
}

export interface PadState { valid: boolean; out: boolean; oe: boolean; pu: boolean; pd: boolean }
export interface PinEdge { cycle: number; pin: number; level: boolean }
export interface PwmState { hz: number; duty: number } // duty 0..65535

export interface PinEmulator {
  hz: number;
  cycles(): number;
  run(cycles: number): void;
  observe(on: boolean): void;
  takeEvents(): PinEdge[];
  setInput(pin: number, level: boolean): void;
  gpioState(pin: number): PadState | undefined;
  pwm(pin: number): PwmState | null;
  insns?(): number | undefined;
  /** The last bus fault the engine recorded, taken once. Absent on an engine build without the fault ABI. */
  takeFault?(): EngineFault | null;
  /** UART hook (patch 0007): all four methods present together, or none. */
  uartHook?(): boolean;
  /** Drain the engine's UART TX records. Null = no hook; the caller stays on the console-edge path. */
  takeUartTxRecords?(): UartTxRecord[] | null;
  /** A wired part's TX bytes onto a chip pad. Null = no hook; else the accepted count (short = engine queue full). */
  uartRxPush?(pin: number, baud: number, bytes: Uint8Array): number | null;
  /** Cumulative engine-side UART counters. Null = no hook. */
  uartHookDrops?(): { txOverflow: number; rxDropped: number } | null;
  dispose?(): void;
}

export function voltsToLogic(volts: number, prev: boolean | undefined, vdd = 3.3, chip?: string): boolean {
  const t = (chip && CHIP_INPUT_THRESHOLDS[chip]) || { vih: VIH_FRAC, vil: VIL_FRAC };
  if (volts >= t.vih * vdd) return true;
  if (volts <= t.vil * vdd) return false;
  return !!prev;
}

/** Linear volts to 12-bit count. Approximation: ignores attenuation, calibration curve and noise. */
export function voltsToAdcRaw(volts: number, vref = 3.3): number {
  return Math.max(0, Math.min(4095, Math.round((volts / vref) * 4095)));
}

export function driveFromPin(s: PadState | undefined, pwm?: PwmState | null): McuPinDriveState | undefined {
  if (!s || !s.valid) return undefined;
  if (s.oe) {
    if (pwm && pwm.duty >= 0) {
      const d = Math.min(1, pwm.duty / 65535);
      return { mode: 'pwm', digitalHigh: d >= 0.5, pwmDuty: d };
    }
    return { mode: 'output', digitalHigh: !!s.out, pwmDuty: s.out ? 1 : 0 };
  }
  return { mode: s.pu ? 'input_pullup' : 'input', digitalHigh: false, pwmDuty: 0 };
}

/** Time-weighted high fraction over [start, end) from edges sorted by cycle. */
export function dutyFromEdges(edges: PinEdge[], start: number, end: number, startLevel: boolean): number {
  if (end <= start) return startLevel ? 1 : 0;
  let level = !!startLevel;
  let t = start;
  let high = 0;
  for (const e of edges) {
    const c = Math.min(Math.max(e.cycle, start), end);
    if (level) high += c - t;
    t = c;
    level = !!e.level;
  }
  if (level) high += end - t;
  return high / (end - start);
}

export interface Esp32RunnerOptions {
  emu: PinEmulator;
  boardId: string;
  outputPins?: number[];
  inputPins?: number[];
  vdd?: number;
  readPinVoltage?: (pin: number) => number;
  bitBangMinEdges?: number;
  /** Chip id for the input thresholds: 'esp32-s3', 'esp32-c3' or 'esp32'. Unknown or missing falls back to the default fractions. */
  chip?: string;
  /** The configured guest CPU frequency in Hz (guestClock.ts). Absent: the engine's own rate. When present it must BE the engine's
      rate, because the engine converts its cycles to time with its own clock (see the constructor). */
  guestCpuHz?: number;
  /** Console UART TX pad: sendUart synthesizes this pad's waveform from the byte stream (the engine models the console UART per byte, gap mcu-uart-no-pad-edges). */
  /** Synthesized console UART TX pad. Must be one of outputPins (the worker entry refuses otherwise): outside them the
      edges still come out of takeUartPadEdges but the pad gets no drive. While set, the waveform owns the pad's drive. */
  uartTxPin?: number;
}

/** Largest single debug step, in engine cycles (about 12 ms at 160 MHz). */
export const STEP_MAX_CYCLES = 2_000_000;

/** Most emulated time one advance may run. Matches the host proxy's queue bound (maxQueuedMs default 100 ms);
a larger single call is capped and the excess is dropped, never carried: a stalled frame cannot pile up cycle debt. */
export const ADVANCE_MAX_MS = 100;
/** Largest byte input sendUart admits in one call: one full serial chunk (SERIAL_MAX_CHUNK in engineKinds). Excess bytes drop and count in uartDroppedBytes. */
export const UART_SEND_MAX_BYTES = 64 * 1024;
/** Most synthesized edges held waiting for emulated time (about 8.7 s of 115200-baud waveform). Excess drops and counts in uartDroppedEdges. */
export const UART_MAX_QUEUED_EDGES = 1_000_000;

export class Esp32Runner implements BoardRunner {
  private readonly emu: PinEmulator;
  private readonly boardId: string;
  private readonly inputPins: number[];
  private readonly pins: number[];
  private readonly vdd: number;
  private readonly chip?: string;
  /** THE guest clock: every cycle-to-time conversion below reads this one value (guestClock.ts). */
  readonly clockHz: number;
  /** The frequency the engine itself executes at (esp32sim_cpu_hz), kept only to check the configured clock against it. */
  readonly engineHz: number;
  private readonly readPinVoltage: (pin: number) => number;
  private readonly bitBangMinEdges: number;
  private readonly uartTxPin?: number;
  private uartQueue: UartPadEdge[] = []; // synthesized TX pad edges not yet reached by emulated time
  /** Bytes/edges dropped by the sendUart and queue bounds: visible overload, never silent loss. workerCore forwards
      both on drives messages (uartDropped); the proxy surfaces them as stats().workerUartDroppedBytes/Edges. */
  uartDroppedBytes = 0;
  uartDroppedEdges = 0;
  private uartLevel = true; // a console UART TX line idles high
  private uartEnd = 0;
  private padEdges: UartPadEdge[] = []; // TX pad edges that fell inside the last run window
  // LEDC/PWM pad edges (ledcPad.ts): synthesized per window from the engine's sampled PWM state,
  // for edge consumers only. The averaged-duty drive path (driveFromPin) does not read them.
  private pwmGens = new Map<number, { gen: LedcChannelEdges; hz: number; duty: number }>();
  private lastPwm: Map<number, PwmState> = new Map(); // last post-window sample; empty while no pin has PWM
  private pwmEdges: PwmPadEdge[] = []; // edges that fell inside the last run window
  /** PWM edges not emitted because a window/frame cap cut them: visible overload, never silent loss.
      workerCore forwards it on drives messages (pwmDropped); the proxy surfaces it as stats().workerPwmDroppedEdges. */
  pwmDroppedEdges = 0;
  private readonly logic = new Map<number, boolean>();
  private readonly last = new Map<number, boolean>();
  private drives: Record<string, McuPinDriveState> = {};

  constructor(o: Esp32RunnerOptions) {
    this.emu = o.emu;
    this.boardId = o.boardId;
    this.inputPins = o.inputPins ?? [];
    this.vdd = o.vdd ?? 3.3;
    this.chip = o.chip;
    this.engineHz = o.emu.hz;
    this.clockHz = o.guestCpuHz ?? o.emu.hz;
    if (!Number.isFinite(this.clockHz) || this.clockHz <= 0) throw new Error(`Esp32Runner: bad guest CPU frequency ${this.clockHz} Hz`);
    // ONE clock, never two: the engine turns its own cycles into time with its own rate (its timers, LEDC and the rest),
    // so a configured frequency that differs would run the guest at one rate and the engine's peripherals at another.
    // Refused loudly rather than timed wrong (docs/notes/s3-guest-clock.md, ledger clock-engine-rate-fixed).
    if (this.clockHz !== this.engineHz) {
      throw new Error(`Esp32Runner: the configured guest CPU frequency ${this.clockHz} Hz is not the rate this engine executes at (${this.engineHz} Hz); this engine build cannot run the CPU at another frequency`);
    }
    this.readPinVoltage = o.readPinVoltage ?? (() => 0);
    this.bitBangMinEdges = o.bitBangMinEdges ?? 4;
    this.uartTxPin = o.uartTxPin;
    this.pins = [...new Set([...(o.outputPins ?? []), ...this.inputPins])];
    this.emu.observe(true);
    this.lastPwm = this.refresh([], this.emu.cycles(), this.emu.cycles());
  }

  private stepCarry = 0;
  /** The fault still to be reported (taken once by the worker), and the stop it caused. The two are separate on purpose:
      reporting the fault must not un-stop the board, or the firmware would carry on after the line was shown. */
  private fault: EngineFault | null = null;
  private stopped = false;

  step(dtMs: number): void {
    // A non-finite dt runs nothing and leaves the carry untouched: NaN would poison stepCarry for every later call.
    if (!Number.isFinite(dtMs)) return;
    if (this.stopped) return; // the board stopped on a bus fault: continuing would run the firmware on garbage
    // clockHz cycles per simulated second, exact to within one cycle: the fraction carries over, so how dt is
    // chunked across calls cannot change the total (a per-call round made slow motion drift and forced at least 1 cycle per call).
    const want = cyclesForMs(this.clockHz, dtMs) + this.stepCarry;
    const cap = cyclesForMs(this.clockHz, ADVANCE_MAX_MS);
    const cycles = Math.min(cap, Math.floor(want));
    this.stepCarry = cycles >= cap ? 0 : want - cycles;
    if (cycles > 0) this.runCycles(cycles);
  }

  /** Run exactly `cycles` engine cycles (a debug step while the host is paused). Integer 1..STEP_MAX_CYCLES, else it throws before the engine is touched. */
  stepCycles(cycles: number): void {
    if (!Number.isInteger(cycles) || cycles < 1 || cycles > STEP_MAX_CYCLES) throw new Error(`step refused: cycles must be an integer from 1 to ${STEP_MAX_CYCLES}`);
    if (this.stopped) return;
    this.runCycles(cycles);
  }

  /** Edges the console UART would put on its TX pad for these bytes, from the emulator's current cycle. generic-model: synthesized from bytes at the configured baud. */
  uartTxEdges(bytes: ArrayLike<number>, baud: number, opts: UartFrameOptions = {}): UartPadEdge[] {
    return uartFrameEdges(bytes, baud, { hz: this.clockHz, startCycle: this.emu.cycles(), ...opts });
  }

  /** Put bytes on the UART TX pad at the emulator's current cycle; the edges play out as emulated time passes and queued frames follow each other. Loud without a configured uartTxPin. */
  sendUart(bytes: ArrayLike<number>, baud: number, opts: UartFrameOptions = {}): void {
    if (this.uartTxPin == null) throw new Error('sendUart: this runner has no UART TX pad (uartTxPin not configured)');
    let admitted = bytes;
    if (bytes.length > UART_SEND_MAX_BYTES) { // bound the work before any edges are generated
      this.uartDroppedBytes += bytes.length - UART_SEND_MAX_BYTES;
      admitted = Array.from({ length: UART_SEND_MAX_BYTES }, (_, i) => bytes[i]);
    }
    const start = Math.max(this.emu.cycles(), this.uartEnd);
    const edges = this.uartTxEdges(admitted, baud, { ...opts, startCycle: start });
    const room = Math.max(0, UART_MAX_QUEUED_EDGES - this.uartQueue.length);
    if (edges.length > room) { this.uartDroppedEdges += edges.length - room; edges.length = room; }
    for (const e of edges) this.uartQueue.push(e); // no spread append: a max chunk is about 655k edges and spread overflows the stack
    const bitsPerFrame = 1 + (opts.dataBits ?? 8) + (opts.parity != null && opts.parity !== 'none' ? 1 : 0) + (opts.stopBits ?? 1);
    this.uartEnd = start + admitted.length * bitsPerFrame * Math.round(this.clockHz / baud); // the next frame starts after this one's stop bit
  }

  /** The fault that stopped this board, or null; taken, so it is reported once. */
  takeFault(): EngineFault | null { const f = this.fault; this.fault = null; return f; }

  /** True when the engine records UART TX bytes with route and baud (patch 0007). Then the console-text framing on the
      TX pad is off: the records carry the real byte, baud and pads, and framing them both would deliver every byte twice. */
  hasUartHook(): boolean { return this.emu.uartHook?.() === true; }
  /** Engine UART TX records since the last drain (empty when the hook is absent or nothing was written). */
  takeUartTxRecords(): UartTxRecord[] { return this.emu.takeUartTxRecords?.() ?? []; }
  /** Cumulative engine-side UART counters, or null without the hook. */
  uartHookDrops(): { txOverflow: number; rxDropped: number } | null { return this.emu.uartHookDrops?.() ?? null; }
  /** A wired part's TX bytes into the engine's RX path: the accepted count, or null when this engine has no hook. */
  uartRxPush(pin: number, baud: number, bytes: Uint8Array): number | null { return this.emu.uartRxPush?.(pin, baud, bytes) ?? null; }

  /** Raw TX pad edges that fell inside the last run window. Each runCycles replaces the set: edges from a window you
      did not drain before the next step are lost. The worker drains every advance/step; a raw user must take every step. */
  takeUartPadEdges(): UartPadEdge[] { const e = this.padEdges; this.padEdges = []; return e; }

  /** LEDC/PWM pad edges that fell inside the last run window, cycle-sorted, per pin. Same drain rule as
      takeUartPadEdges: the worker drains every advance/step; a raw user must take every step. */
  takePwmPadEdges(): PwmPadEdge[] { const e = this.pwmEdges; this.pwmEdges = []; return e; }

  /** A snapshot is usable only with a finite positive frequency and a finite duty: anything else
      (hz=Infinity, NaN) is treated as "no PWM on this pin" instead of throwing. */
  private static pwmOk(p: PwmState | undefined | null): p is PwmState {
    return !!p && Number.isFinite(p.hz) && p.hz > 0 && Number.isFinite(p.duty) && p.duty >= 0;
  }

  /** Pre-window sample of only the pins that already have PWM (generators or the last sample).
      Costs nothing when no pin has PWM: the post-window sample comes free from refresh(), which
      already reads pwm() for every driven pin, so an idle board pays zero extra engine calls. */
  private sampleActivePwm(): Map<number, PwmState> {
    const out = new Map<number, PwmState>();
    if (this.pwmGens.size === 0 && this.lastPwm.size === 0) return out;
    for (const pin of new Set([...this.pwmGens.keys(), ...this.lastPwm.keys()])) {
      const s = this.emu.gpioState(pin);
      if (!s || !s.valid || !s.oe) continue;
      const p = this.emu.pwm(pin);
      if (Esp32Runner.pwmOk(p)) out.set(pin, p);
    }
    return out;
  }

  /** Visible-overload counter: clamped so it can never wrap past MAX_SAFE_INTEGER. */
  private addPwmDropped(n: number): void {
    if (n > 0) this.pwmDroppedEdges = Math.min(Number.MAX_SAFE_INTEGER, this.pwmDroppedEdges + n);
  }

  /** Synthesize this window's LEDC edges per pin, then apply observed changes at the next period
      boundary (ledcPad.ts). Edges never feed the averaged-duty drive path. The frame budget is
      shared: each pin gets min(per-pin cap, remaining frame budget), and once the budget is
      spent the remaining pins are skipped arithmetically (skipWindow) and counted as dropped,
      so one advance never does unbounded work. */
  private runPwmWindows(start: number, end: number, pre: Map<number, PwmState>, post: Map<number, PwmState>): void {
    const pins = new Set<number>([...this.pwmGens.keys(), ...pre.keys(), ...post.keys()]);
    const edges: PwmPadEdge[] = [];
    let budget = PWM_EDGES_PER_FRAME_MAX;
    for (const pin of pins) {
      const p = pre.get(pin);
      const q = post.get(pin);
      let g = this.pwmGens.get(pin);
      let created = false;
      if (!g) {
        // A pin first seen in the post sample started PWM inside this window: its edges begin at
        // the first period boundary at or after the window end (one window of detection latency).
        const first = p ?? q;
        if (!first) continue;
        const gen = new LedcChannelEdges(this.clockHz, p ? start : end); // the configured guest clock is the one time base
        gen.configureSnapshot(first, p ? start : end);
        g = { gen, hz: first.hz, duty: first.duty };
        this.pwmGens.set(pin, g);
        created = true;
      }
      if (!g) continue;
      // A change first observed before this window takes effect at the first period boundary at or
      // after the window start (the engine reports state, not the register-write cycle; the TRM
      // lands updates on a counter overflow either way).
      if (!created) {
        if (p && (p.hz !== g.hz || p.duty !== g.duty)) {
          g.gen.configureSnapshot(p, start);
          g.hz = p.hz; g.duty = p.duty;
        } else if (!p && g.duty >= 0) {
          g.gen.configureOff(start);
          g.duty = -1; // marker: off; -1 != any real duty so a returning PWM reconfigures
        }
      }
      if (budget > 0) {
        const w = g.gen.window(start, end, Math.min(PWM_EDGES_PER_PIN_WINDOW_MAX, budget));
        this.addPwmDropped(w.dropped);
        budget -= w.edges.length;
        for (const e of w.edges) edges.push({ cycle: e.cycle, pin, level: e.level });
      } else {
        // Frame budget spent: advance the phase without emitting, count the loss loudly.
        this.addPwmDropped(g.gen.skipWindow(start, end));
      }
      if (!created) {
        if (q && (q.hz !== g.hz || q.duty !== g.duty)) {
          g.gen.configureSnapshot(q, end);
          g.hz = q.hz; g.duty = q.duty;
        } else if (!q && g.duty >= 0) {
          g.gen.configureOff(end);
          g.duty = -1;
        }
      }
    }
    edges.sort((a, b) => a.cycle - b.cycle);
    this.pwmEdges = edges; // at most PWM_EDGES_PER_FRAME_MAX by the budget above
  }

  private runCycles(n: number): void {
    for (const pin of this.inputPins) {
      const prev = this.logic.get(pin);
      const lv = voltsToLogic(this.readPinVoltage(pin), prev, this.vdd, this.chip);
      if (prev === undefined || lv !== prev) {
        this.emu.setInput(pin, lv);
        this.logic.set(pin, lv);
      }
    }
    const start = this.emu.cycles();
    const pwmPre = this.sampleActivePwm(); // empty and free when no pin has PWM
    this.emu.run(n);
    // The engine takes the load/store exception and goes on, so the fault is asked for after every window: an unmapped
    // access would otherwise look like an idle board. Recorded once, reported once, and no further cycles run.
    const f = this.emu.takeFault?.();
    // A fault already waiting to be taken is not overwritten: a runner user who never calls takeFault would let a non-stopping
    // notice (cause 6, 7) hide a later stopping one. The worker calls takeFault after every advance, so it does not meet this.
    if (f && !this.stopped && !this.fault) { this.fault = f; if (faultStops(f.cause)) this.stopped = true; }
    const end = this.emu.cycles();
    let events = this.emu.takeEvents();
    const txPin = this.uartTxPin;
    if (txPin != null && this.uartQueue.length) {
      let due = 0;
      while (due < this.uartQueue.length && this.uartQueue[due].cycle < end) due++;
      const played = this.uartQueue.splice(0, due);
      this.padEdges = played;
      events = [...events, ...played.map((e) => ({ pin: txPin, cycle: e.cycle, level: !!e.level }))].sort((a, b2) => a.cycle - b2.cycle);
    }
    this.lastPwm = this.refresh(events, start, end); // refresh already read pwm() per driven pin
    this.runPwmWindows(start, end, pwmPre, this.lastPwm);
  }

  /** Rebuild the drive states; also returns the effective PWM state of every driven pin that has
      one (finite, positive frequency), reused as the post-window LEDC sample. */
  private refresh(events: PinEdge[], start: number, end: number): Map<number, PwmState> {
    const drives: Record<string, McuPinDriveState> = {};
    const pwmSeen = new Map<number, PwmState>();
    for (const pin of this.pins) {
      const s = this.emu.gpioState(pin);
      const mine = events.filter((e) => e.pin === pin);
      const p = s && s.oe ? this.emu.pwm(pin) : null;
      if (Esp32Runner.pwmOk(p)) pwmSeen.set(pin, p);
      let d = driveFromPin(s, p);
      if (d && d.mode === 'output' && mine.length >= this.bitBangMinEdges) {
        // Firmware toggling faster than a solver step: window average, not a waveform.
        const duty = dutyFromEdges(mine, start, end, this.last.get(pin) ?? false);
        d = { mode: 'pwm', digitalHigh: duty >= 0.5, pwmDuty: duty };
      }
      if (pin === this.uartTxPin) {
        // The engine models no UART, so its pad model never out-enables this pin: the synthesized waveform owns the
        // drive here. Even 1-3 edges in a window set the window average (a static level would show 0x00 as high),
        // and an edge-free window holds the last level, high at idle, like hardware.
        if (mine.length) {
          const duty = dutyFromEdges(mine, start, end, this.uartLevel);
          d = { mode: 'pwm', digitalHigh: duty >= 0.5, pwmDuty: duty };
          this.uartLevel = !!mine[mine.length - 1].level;
        } else {
          d = { mode: 'output', digitalHigh: this.uartLevel, pwmDuty: this.uartLevel ? 1 : 0 };
        }
      }
      if (s && s.valid) this.last.set(pin, mine.length ? !!mine[mine.length - 1].level : !!s.out);
      if (d) drives[pinKey(this.boardId, pin)] = d;
    }
    this.drives = drives;
    return pwmSeen;
  }

  getPinDrives(): Record<string, McuPinDriveState> { return this.drives; }

  getDebugSnapshot(): CpuDebugSnapshot {
    return {
      boardId: this.boardId,
      engine: 'esp32sim (generic-model)',
      pc: 0,
      sp: 0,
      cycles: this.emu.cycles(),
      halted: false,
      registers: {},
      unavailable: ['pc', 'sp', 'registers'],
      ...this.insnsField(),
    };
  }

  /** insns only when the engine really reported one. */
  private insnsField(): { insns?: number } {
    const n = this.emu.insns?.();
    return typeof n === 'number' && Number.isFinite(n) ? { insns: n } : {};
  }

  dispose(): void { this.emu.dispose?.(); }
}
