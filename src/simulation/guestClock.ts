// ONE guest CPU clock per board: the single place that says how many guest CPU cycles make a simulated second,
// and the only place a chip's selectable CPU frequencies are listed. Every cycle-to-time conversion in the app
// reads this module, so no path keeps its own constant (the audit is docs/notes/s3-guest-clock.md).
//
// Facts, and where each one comes from (read for this change, no other number is invented here):
//  - ESP32-S3 datasheet: the CPU runs at up to 240 MHz.
//  - ESP32-S3 Technical Reference Manual, system and clock chapters: the CPU clock is one of the PLL-derived
//    rates 80, 160 or 240 MHz.
//  - ESP-IDF components/esp32s3/Kconfig, prompt "CPU frequency": the choices are 80 MHz, 160 MHz and 240 MHz,
//    and the default is 160 MHz (the 40 MHz entry is the FPGA build only). That is the chip's default (S3_IDF_DEFAULT_CPU_MHZ); this app's
//    default is the rate the engine executes (S3_CPU_FREQ_DEFAULT_MHZ). The ESP-IDF default is what firmware sees
//    unless it changes the clock itself.
// A frequency outside the chip's own list is REFUSED, never clamped or rounded: a wrong frequency silently
// changes every timer the firmware reads (delay, millis/micros, system timer, task tick, LEDC and I2C timing).
export type GuestClockChip = 'esp32-s3';

/** ESP32-S3 CPU frequencies, from the ESP-IDF Kconfig prompt "CPU frequency". 240 MHz is the datasheet maximum. */
export const S3_CPU_FREQ_CHOICES_MHZ: readonly number[] = Object.freeze([80, 160, 240]);
/** The frequency the ESP32-S3 runs at with the default ESP-IDF configuration. A chip fact; this app does not default to it (see S3_CPU_FREQ_DEFAULT_MHZ). */
export const S3_IDF_DEFAULT_CPU_MHZ = 160;
/** The ESP32-S3 datasheet maximum. */
export const S3_CPU_FREQ_MAX_MHZ = 240;
/**
 * The rate the pinned esp32sim engine build executes the S3 core at. The engine refuses any other rate rather than running
 * one rate under another's label (src/simulation/esp32sim/pinBridge.ts:168), so a board that runs on the engine is
 * configured at this rate. The chip's 80 and 160 MHz settings stay in the choice list as chip facts; the engine cannot
 * execute them, and {@link s3CpuRateUnsupportedReason} says so where a rate is offered.
 */
export const S3_ENGINE_CPU_MHZ = S3_CPU_FREQ_MAX_MHZ;
/**
 * The rate a new ESP32-S3 board is configured at, and the ONE constant every reader of "the S3 default" derives from: the engine
 * row, getDefaultSdkConfig, resolveGuestCpuMhz, the catalog clock and spec text, and the label on the board. It is the rate the
 * engine executes, because a board configured at any other rate stops. The ESP-IDF default (160) is S3_IDF_DEFAULT_CPU_MHZ.
 */
export const S3_CPU_FREQ_DEFAULT_MHZ = S3_ENGINE_CPU_MHZ;

/**
 * Why this engine build cannot execute a rate, or null when it can. The wording names the engine limit, not a chip limit:
 * 160 MHz is a real ESP32-S3 rate, and only this engine build cannot run it.
 */
export function s3CpuRateUnsupportedReason(mhz: number): string | null {
  if (mhz === S3_ENGINE_CPU_MHZ) return null;
  return `this engine build executes at ${S3_ENGINE_CPU_MHZ} MHz; ${mhz} MHz is not executable`;
}

/** Every catalog kind whose CPU is an ESP32-S3. An explicit list, not a substring match: `arduino-nano-esp32` is an S3. */
const S3_KINDS: ReadonlySet<string> = new Set([
  'esp32-s3',
  'esp32-s3-n16r8',
  'esp32-s3-cam-n16r8',
  'xiao-esp32-s3',
  'metro-esp32-s3',
  'arduino-nano-esp32',
]);

/** The chip whose CPU clock this module owns for a board kind, or null for a board it does not describe. */
export function guestClockChip(kind: string): GuestClockChip | null {
  return S3_KINDS.has(kind) ? 'esp32-s3' : null;
}

/** The CPU frequencies this board kind can be configured to run at, or null for a kind this module does not describe. */
export function guestCpuChoicesMhz(kind: string): readonly number[] | null {
  return guestClockChip(kind) === null ? null : S3_CPU_FREQ_CHOICES_MHZ;
}

/** The CPU frequency this board kind runs at with its default configuration, or null for a kind this module does not describe. */
export function guestCpuDefaultMhz(kind: string): number | null {
  return guestClockChip(kind) === null ? null : S3_CPU_FREQ_DEFAULT_MHZ;
}

/**
 * The board's configured CPU frequency in MHz: its own setting when it has one, else the chip default.
 * Returns the given value for a board kind this module does not describe (null when there is none).
 * Throws for a frequency the chip cannot run, so a bad project value is loud instead of silently timed wrong.
 */
export function resolveGuestCpuMhz(kind: string, configuredMhz?: number | null): number | null {
  const choices = guestCpuChoicesMhz(kind);
  if (choices === null) return configuredMhz ?? null;
  const mhz = configuredMhz ?? guestCpuDefaultMhz(kind)!;
  if (typeof mhz !== 'number' || !Number.isFinite(mhz) || !choices.includes(mhz)) {
    throw new Error(`${kind}: ${String(configuredMhz)} MHz is not a CPU frequency this chip runs (${choices.join(', ')} MHz)`);
  }
  return mhz;
}

/** The configured CPU frequency in Hz, or null for a board kind this module does not describe. */
export function guestCpuHz(kind: string, configuredMhz?: number | null): number | null {
  const mhz = resolveGuestCpuMhz(kind, configuredMhz);
  return mhz === null ? null : mhz * 1_000_000;
}

/**
 * Guest CPU cycles in `ms` of simulated time at `hz`, exact and unfloored. The caller floors once and keeps the
 * remainder for the next call, so how time is chunked across calls cannot change the total.
 */
export function cyclesForMs(hz: number, ms: number): number {
  if (!Number.isFinite(hz) || hz <= 0) throw new Error(`cyclesForMs needs a positive clock frequency, got ${hz}`);
  return (Math.max(0, ms) * hz) / 1000;
}

/** Simulated milliseconds for `cycles` guest CPU cycles at `hz`. */
export function msForCycles(hz: number, cycles: number): number {
  if (!Number.isFinite(hz) || hz <= 0) throw new Error(`msForCycles needs a positive clock frequency, got ${hz}`);
  return (cycles / hz) * 1000;
}

/** The catalog "Clock" spec text for a board this module describes: the default and the maximum, nothing else. */
export function guestClockSpecText(kind: string): string | null {
  if (guestClockChip(kind) === null) return null;
  return `${S3_CPU_FREQ_DEFAULT_MHZ} MHz (the rate this engine executes; the chip also runs 80 and 160 MHz)`;
}

/** The CPU rate to draw for a board: its own configured value (saved or default), else the catalog clock. Never a second default. */
export function boardCpuLabelMhz(kind: string, catalogClockMhz: number, configuredMhz?: number | null): number {
  return configuredMhz ?? guestCpuDefaultMhz(kind) ?? catalogClockMhz;
}
