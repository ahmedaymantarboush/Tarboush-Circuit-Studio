// Pin bridge between an esp32sim-style cycle-level GPIO emulator and the circuit solver.
// Pure logic: the emulator is injected, so this runs in a Worker, the renderer or a test.
// Accuracy label for everything electrical here: generic-model (logic thresholds, linear ADC).
import type { CpuDebugSnapshot } from '../../types/circuit';
import type { McuPinDriveState } from '../spiceSolver';
import type { BoardRunner } from '../mcuEmulators';

export const pinKey = (boardId: string, pin: number): string => `${boardId}:GPIO${pin}`;

// ESP32-S3 datasheet DC characteristics: VIH min 0.75 x VDD, VIL max 0.25 x VDD. Between them the real
// input is undefined; holding the previous level is this bridge's modelling choice.
export const VIH_FRAC = 0.75;
export const VIL_FRAC = 0.25;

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
  dispose?(): void;
}

export function voltsToLogic(volts: number, prev: boolean | undefined, vdd = 3.3): boolean {
  if (volts >= VIH_FRAC * vdd) return true;
  if (volts <= VIL_FRAC * vdd) return false;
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
}

export class Esp32Runner implements BoardRunner {
  private readonly emu: PinEmulator;
  private readonly boardId: string;
  private readonly inputPins: number[];
  private readonly pins: number[];
  private readonly vdd: number;
  private readonly readPinVoltage: (pin: number) => number;
  private readonly bitBangMinEdges: number;
  private readonly logic = new Map<number, boolean>();
  private readonly last = new Map<number, boolean>();
  private drives: Record<string, McuPinDriveState> = {};

  constructor(o: Esp32RunnerOptions) {
    this.emu = o.emu;
    this.boardId = o.boardId;
    this.inputPins = o.inputPins ?? [];
    this.vdd = o.vdd ?? 3.3;
    this.readPinVoltage = o.readPinVoltage ?? (() => 0);
    this.bitBangMinEdges = o.bitBangMinEdges ?? 4;
    this.pins = [...new Set([...(o.outputPins ?? []), ...this.inputPins])];
    this.emu.observe(true);
    this.refresh([], this.emu.cycles(), this.emu.cycles());
  }

  step(dtMs: number): void {
    for (const pin of this.inputPins) {
      const prev = this.logic.get(pin);
      const lv = voltsToLogic(this.readPinVoltage(pin), prev, this.vdd);
      if (prev === undefined || lv !== prev) {
        this.emu.setInput(pin, lv);
        this.logic.set(pin, lv);
      }
    }
    const start = this.emu.cycles();
    this.emu.run(Math.max(1, Math.round((dtMs / 1000) * this.emu.hz)));
    this.refresh(this.emu.takeEvents(), start, this.emu.cycles());
  }

  private refresh(events: PinEdge[], start: number, end: number): void {
    const drives: Record<string, McuPinDriveState> = {};
    for (const pin of this.pins) {
      const s = this.emu.gpioState(pin);
      const mine = events.filter((e) => e.pin === pin);
      let d = driveFromPin(s, s && s.oe ? this.emu.pwm(pin) : null);
      if (d && d.mode === 'output' && mine.length >= this.bitBangMinEdges) {
        // Firmware toggling faster than a solver step: window average, not a waveform.
        const duty = dutyFromEdges(mine, start, end, this.last.get(pin) ?? false);
        d = { mode: 'pwm', digitalHigh: duty >= 0.5, pwmDuty: duty };
      }
      if (s && s.valid) this.last.set(pin, mine.length ? !!mine[mine.length - 1].level : !!s.out);
      if (d) drives[pinKey(this.boardId, pin)] = d;
    }
    this.drives = drives;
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
    };
  }

  dispose(): void { this.emu.dispose?.(); }
}
