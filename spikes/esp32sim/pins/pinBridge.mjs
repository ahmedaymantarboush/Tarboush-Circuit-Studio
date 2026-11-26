// Pin bridge between the esp32sim emulator (cycle-level GPIO) and Circuit Studio's solver
// (McuPinDriveState keyed `${boardId}:GPIO${n}`; BoardRunner.step/getPinDrives).
// Pure ESM, no node: imports, so it runs in a Worker, the renderer or Node.
// Accuracy label for everything electrical here: generic-model (logic thresholds, linear ADC), see README.

import { uartFrameEdges } from './uartPad.mjs';

export const pinKey = (boardId, pin) => `${boardId}:GPIO${pin}`;

// VIH/VIL as fractions of VDD. Source: ESP32-S3 Series Datasheet, DC Characteristics (3.3 V, 25 C):
// VIH min 0.75 x VDD, VIL max 0.25 x VDD (https://documentation.espressif.com/ESP32-S3_Datasheet_En.html,
// section 5.4 in the current online edition; v1.6 PDF table 4.4 "DC Characteristics"). VDD = the pad supply (VDD3P3).
// These are guaranteed limits, not a switching point: between them the real input is undefined, and holding the
// previous level (hysteresis) is this bridge's modelling choice. C3 and classic were read as well, see CHIP_INPUT_THRESHOLDS.
export const VIH_FRAC = 0.75, VIL_FRAC = 0.25;
// Per chip. Same numbers on all three because each datasheet was read and says so (not assumed).
// Sources (opened and read): ESP32-S3 datasheet DC Characteristics (documentation.espressif.com ESP32-S3 datasheet, read earlier); ESP32-C3 datasheet v1.0 Table 13 "DC Characteristics (3.3 V, 25 C)" (cdn.sparkfun.com/assets/1/a/5/a/6/esp32-c3_datasheet_en.pdf); classic ESP32 datasheet Table 13 (alldatasheet.net ESP32-D0WD page 41 and qdatasheet.com ESP32-D0WDQ6-V3 page 43). All three list VIH min 0.75 x VDD and VIL max 0.25 x VDD, VDD being the pad's own power domain.
export const CHIP_INPUT_THRESHOLDS = {
  'esp32-s3': { vih: 0.75, vil: 0.25 },
  'esp32-c3': { vih: 0.75, vil: 0.25 },
  esp32: { vih: 0.75, vil: 0.25 },
};

/** Volts at the pad -> logic level, with hysteresis: between VIL and VIH the previous level holds. */
export function voltsToLogic(volts, prev, vdd = 3.3, chip) {
  const t = CHIP_INPUT_THRESHOLDS[chip] ?? { vih: VIH_FRAC, vil: VIL_FRAC };
  if (volts >= t.vih * vdd) return true;
  if (volts <= t.vil * vdd) return false;
  return !!prev;
}

/** Linear volts -> 12-bit count. APPROXIMATION: ignores attenuation, calibration curve and noise of the real SAR ADC. */
export function voltsToAdcRaw(volts, vref = 3.3) {
  return Math.max(0, Math.min(4095, Math.round((volts / vref) * 4095)));
}

/**
 * ESP32-S3 measurable input range per attenuation setting, in mV: 0 dB, 2.5 dB, 6 dB, 12 dB. Source: ESP-IDF ESP32-S3 ADC doc
 * (https://docs.espressif.com/projects/esp-idf/en/v4.4.8/esp32s3/api-reference/peripherals/adc.html) and, for 12 dB, the ESP FAQ
 * (0 ~ 3100 mV). Classic ESP32 and C3 ranges differ and were not checked.
 */
export const S3_ADC_RANGE_MV = [950, 1250, 1750, 3100];

/** Volts at the pad -> ADC count for the S3: full scale is the attenuation range, saturating above it. No calibration curve, no noise. generic-model. */
export function voltsToAdcRawS3(volts, { atten = 3, bits = 12 } = {}) {
  const fullScaleV = S3_ADC_RANGE_MV[Math.max(0, Math.min(3, atten))] / 1000;
  const max = 2 ** bits - 1;
  return Math.max(0, Math.min(max, Math.round((volts / fullScaleV) * max)));
}

/**
 * Pad snapshot -> McuPinDriveState. `s` = { valid, out, oe, pu, pd }, `pwm` = { hz, duty } (duty 0..65535) from the
 * chip's hardware PWM when running. Returns undefined for a pin the chip does not have.
 */
export function driveFromPin(s, pwm) {
  if (!s || !s.valid) return undefined;
  if (s.oe) {
    if (pwm && pwm.duty >= 0) { const d = Math.min(1, pwm.duty / 65535); return { mode: 'pwm', digitalHigh: d >= 0.5, pwmDuty: d }; }
    return { mode: 'output', digitalHigh: !!s.out, pwmDuty: s.out ? 1 : 0 };
  }
  return { mode: s.pu ? 'input_pullup' : 'input', digitalHigh: false, pwmDuty: 0 };
}

/** Time-weighted high fraction over [start, end) from edges [{cycle, level}] sorted by cycle, starting at `startLevel`. Also covers bit-banged PWM. */
export function dutyFromEdges(edges, start, end, startLevel) {
  if (end <= start) return startLevel ? 1 : 0;
  let level = !!startLevel, t = start, high = 0;
  for (const e of edges) {
    const c = Math.min(Math.max(e.cycle, start), end);
    if (level) high += c - t;
    t = c; level = !!e.level;
  }
  if (level) high += end - t;
  return high / (end - start);
}

/**
 * BoardRunner-shaped wrapper around a pin emulator (see esp32-pins.mjs).
 * step(dtMs): read solver voltages for input pins, apply with hysteresis, run dt of emulated time, refresh drives.
 * Synchronous on purpose: the same object runs inside the Worker, and the main-thread proxy (see README) caches getPinDrives().
 */
export class Esp32PinRunner {
  constructor({ emu, boardId, outputPins = [], inputPins = [], adcPins = [], vdd = 3.3, readPinVoltage = () => 0, bitBangMinEdges = 4, uartTxPin = null, chip }) {
    Object.assign(this, { emu, boardId, outputPins, inputPins, adcPins, vdd, readPinVoltage, bitBangMinEdges, uartTxPin, chip });
    this.uartQueue = [];      // synthesized TX pad edges not yet reached by emulated time
    this.padEdges = [];       // TX pad edges that fell inside the last step, for parts that decode UART
    this.atten = new Map(); // per ADC pin, 0..3; the firmware's own setting is not readable from the emulator, so the host sets it
    this.pins = [...new Set([...outputPins, ...inputPins])];
    this.logic = new Map();   // last logic level applied per input pin
    this.last = new Map();    // last known output level per pin (for the duty estimate)
    this.drives = {};
    this.emu.observe(true);
    this._refresh([], this.emu.cycles(), this.emu.cycles());
  }
  /** Attenuation of one ADC pad (0 0 dB, 1 2.5 dB, 2 6 dB, 3 12 dB). Default 12 dB. */
  setAttenuation(pin, atten) { this.atten.set(pin, atten); }
  /** Edges the console UART would put on its TX pad for these bytes, starting at the emulator's current cycle. generic-model: synthesized from bytes. */
  uartTxEdges(bytes, baud, opts = {}) { return uartFrameEdges(bytes, baud, { hz: this.emu.hz, startCycle: this.emu.cycles(), ...opts }); }
  /** Put bytes on the UART TX pad (uartTxPin) at the emulator's current cycle; edges play out as emulated time passes. Queued frames follow each other. generic-model. */
  sendUart(bytes, baud, opts = {}) {
    const start = Math.max(this.emu.cycles(), this.uartEnd ?? 0);
    this.uartQueue.push(...this.uartTxEdges(bytes, baud, { ...opts, startCycle: start }));
    const bitsPerFrame = 1 + (opts.dataBits ?? 8) + (opts.parity && opts.parity !== 'none' ? 1 : 0) + (opts.stopBits ?? 1);
    this.uartEnd = start + bytes.length * bitsPerFrame * Math.round(this.emu.hz / baud); // next frame starts after this one's stop bit
  }
  /** Drop pending UART frames and the frame-end marker (call when the emulated chip resets; cycles restart). */
  reset() { this.uartQueue = []; this.uartEnd = 0; this.padEdges = []; this.emu.reset?.(); }
  /** Raw TX pad edges that fell inside the last step() window. */
  takeUartPadEdges() { const e = this.padEdges; this.padEdges = []; return e; }
  step(dtMs) {
    for (const pin of this.adcPins) this.emu.setAdcRaw(pin, voltsToAdcRawS3(this.readPinVoltage(pin), { atten: this.atten.get(pin) ?? 3 }));
    for (const pin of this.inputPins) {
      const prev = this.logic.get(pin);
      const lv = voltsToLogic(this.readPinVoltage(pin), prev, this.vdd, this.chip);
      if (prev === undefined || lv !== prev) { this.emu.setInput(pin, lv); this.logic.set(pin, lv); }
    }
    const start = this.emu.cycles();
    this.emu.run(Math.max(1, Math.round((dtMs / 1000) * this.emu.hz)));
    const end = this.emu.cycles();
    let events = this.emu.takeEvents();
    if (this.uartTxPin != null && this.uartQueue.length) {
      let n = 0;
      while (n < this.uartQueue.length && this.uartQueue[n].cycle < end) n++;
      const due = this.uartQueue.splice(0, n);
      this.padEdges = due;
      events = [...events, ...due.map((e) => ({ pin: this.uartTxPin, cycle: e.cycle, level: !!e.level }))].sort((a, b) => a.cycle - b.cycle);
    }
    this._refresh(events, start, end);
  }
  _refresh(events, start, end) {
    const drives = {};
    for (const pin of this.pins) {
      const s = this.emu.gpioState(pin);
      const mine = events.filter((e) => e.pin === pin);
      let d = driveFromPin(s, s && s.oe ? this.emu.pwm(pin) : null);
      if (d && d.mode === 'output' && mine.length >= this.bitBangMinEdges) {
        // Firmware toggling faster than a solver step: report the window average. Label: ideal-average, not a waveform.
        const duty = dutyFromEdges(mine, start, end, this.last.get(pin) ?? false);
        d = { mode: 'pwm', digitalHigh: duty >= 0.5, pwmDuty: duty };
      }
      if (s && s.valid) this.last.set(pin, mine.length ? !!mine[mine.length - 1].level : !!s.out);
      if (d) drives[pinKey(this.boardId, pin)] = d;
    }
    this.drives = drives;
  }
  getPinDrives() { return this.drives; }
  stats() { return { cycles: this.emu.cycles(), hz: this.emu.hz }; }
  dispose() { this.emu.dispose(); }
}
