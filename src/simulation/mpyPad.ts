// The pad state model, one per port, as `docs/notes/pad-state-model.md` records it from the port sources.
//
// The engine used to keep a per-pin summary of the last call that ran (`mode: 'input' | 'output' | 'pwm' | 'dac'`) and
// print it. Every one of the findings this unit exists to close came from that: a write set a direction it never set on
// the port, a PWM deinit reset a function neither port resets, and a released PWM printed IN. The state here is the
// PAD's - shared by every Pin object on the same gpio - and every printed field is derived from it, never stored.

export type PadPort = 'rp2' | 'esp32';

/** What the pad is currently attached to. rp2 calls this the function select; esp32 reaches it through the GPIO matrix. */
export type PadFunction = 'sio' | 'pwm' | 'adc' | 'alt';

export interface PadState {
  port: PadPort;
  func: PadFunction;
  /** The SIO output driver: rp2's `gpio_is_dir_out`, esp32's `oe`. */
  dirOut: boolean;
  /** The output latch: rp2 `gpio_put`, esp32 `gpio_set_level`. Written by value()/on()/off()/toggle() on both ports. */
  latch: boolean;
  openDrain: boolean;
  pullUp: boolean;
  pullDown: boolean;
  /** esp32 only; GPIO_DRIVE_CAP_2 is the reset value and is not printed. */
  drive: number;
  /** rp2 only: the alternate function number, printed as `alt=%u` when nothing names it. Unset when the function is SIO. */
  altFunction?: number;
}

export const ESP32_DRIVE_CAP_2 = 2;

export function newPad(port: PadPort): PadState {
  return { port, func: 'sio', dirOut: false, latch: false, openDrain: false, pullUp: false, pullDown: false, drive: ESP32_DRIVE_CAP_2 };
}

/** The mode word `machine_pin_print` prints. Each port tests its fields in its own order. */
export function padModeWord(p: PadState): 'IN' | 'OUT' | 'OPEN_DRAIN' | 'ALT' {
  if (p.port === 'rp2') {
    // ports/rp2/machine_pin.c: the whole mode decision is inside `if (funcsel == GPIO_FUNC_SIO)`; anything else is ALT.
    if (p.func !== 'sio') return 'ALT';
    if (p.openDrain) return 'OPEN_DRAIN';
    return p.dirOut ? 'OUT' : 'IN';
  }
  // ports/esp32/machine_pin.c (IDF >= 5.5): `if (gpio_io_config.oe) OUT; else if (od) OPEN_DRAIN; else IN`.
  if (p.dirOut) return 'OUT';
  return p.openDrain ? 'OPEN_DRAIN' : 'IN';
}

/**
 * The text `print(pin)` produces. rp2 names the pin from the board's own pin table (GPIO25, WL_GPIO0), esp32 from the
 * gpio number. `altName` is the name of the alternate function when the port has one; this engine has none, so the rp2
 * `alt=` field is omitted and the caller records that as a known gap rather than inventing a number.
 */
export function padRepr(p: PadState, pinName: string, gpioNumber: number, altName?: string): string {
  const mode = padModeWord(p);
  if (p.port === 'rp2') {
    let s = `Pin(${pinName}, mode=${mode}`;
    if (p.pullUp) s += ', pull=PULL_UP';
    if (p.pullDown) s += p.pullUp ? '|PULL_DOWN' : ', pull=PULL_DOWN';
    if (p.func !== 'sio') {
      if (altName) s += `, alt=${altName}`;
      else if (p.altFunction !== undefined) s += `, alt=${p.altFunction}`;
    }
    return s + ')';
  }
  let s = `Pin(${gpioNumber}, mode=Pin.${mode}`;
  if (p.pullUp) s += ', pull=Pin.PULL_UP';
  else if (p.pullDown) s += ', pull=Pin.PULL_DOWN';
  if (p.drive !== ESP32_DRIVE_CAP_2) s += `, drive=Pin.DRIVE_${p.drive}`;
  return s + ')';
}

export interface PadInitArgs {
  mode?: 'IN' | 'OUT' | 'OPEN_DRAIN' | 'ALT' | null;
  pull?: 'UP' | 'DOWN' | null;
  value?: boolean;
  /** rp2 only: the alternate function number. */
  alt?: number;
  /** esp32 only: GPIO_DRIVE_CAP_*; `undefined` leaves the drive as it is. */
  drive?: number;
}

/**
 * `Pin.init(...)`, as each port's `init_helper` reads it. The two ports disagree on two fields and both disagreements
 * are load-bearing:
 *  - pull: rp2 configures it unconditionally ("Configure pull (unconditionally because None means no-pull)"), so an
 *    unnamed pull CLEARS the pad's; esp32's default is -1 and the block is skipped, so an unnamed pull is PRESERVED.
 *  - open-drain: rp2 disables it only in the alternate-function branch, so init(IN)/init(OUT) on an open-drain pad
 *    leaves the bit set and the print still says OPEN_DRAIN; esp32 carries the bit in the direction argument.
 */
export function padInit(p: PadState, args: PadInitArgs): PadState {
  const next: PadState = { ...p };
  if (args.value !== undefined) next.latch = args.value;
  if (args.mode) {
    switch (args.mode) {
      case 'IN':
        next.func = 'sio';
        next.dirOut = false;
        break;
      case 'OUT':
        next.func = 'sio';
        next.dirOut = true;
        if (next.port === 'esp32') next.openDrain = false;
        break;
      case 'OPEN_DRAIN':
        next.func = 'sio';
        next.dirOut = true;
        next.openDrain = true;
        break;
      case 'ALT':
        next.func = 'alt';
        next.openDrain = false;
        if (args.alt !== undefined) next.altFunction = args.alt;
        break;
    }
  }
  if (p.port === 'rp2') {
    next.pullUp = args.pull === 'UP';
    next.pullDown = args.pull === 'DOWN';
  } else if (args.pull !== undefined) {
    next.pullUp = args.pull === 'UP';
    next.pullDown = args.pull === 'DOWN';
  }
  if (p.port === 'esp32' && args.drive !== undefined) next.drive = args.drive;
  return next;
}

/** `p.value(x)`: both ports write the latch and neither touches the direction - except rp2's open-drain pad, where the
 *  direction IS the output state (`gpio_set_dir(self->id, 1 - value)`). */
export function padWriteValue(p: PadState, v: boolean): PadState {
  // rp2's open-drain branch writes the direction and leaves the latch to whatever set it last; the latch is kept in step
  // with the written value here so a later read of the pad sees what the program asked for.
  if (p.port === 'rp2' && p.openDrain) return { ...p, dirOut: !v, latch: v };
  return { ...p, latch: v };
}

/** `p.on()` / `p.high()`: rp2 open-drain drives the pad input; otherwise both ports write the latch. */
export function padWriteHigh(p: PadState): PadState {
  if (p.port === 'rp2' && p.openDrain) return { ...p, dirOut: false, latch: true };
  return { ...p, latch: true };
}

/** `p.off()` / `p.low()`: rp2 open-drain drives the pad output; otherwise both ports write the latch. */
export function padWriteLow(p: PadState): PadState {
  if (p.port === 'rp2' && p.openDrain) return { ...p, dirOut: true, latch: false };
  return { ...p, latch: false };
}

/** `p.toggle()`: rp2 open-drain flips the direction; otherwise both ports invert the latch. No port restricts this to an
 *  output pin. */
export function padToggle(p: PadState): PadState {
  if (p.port === 'rp2' && p.openDrain) return { ...p, dirOut: !p.dirOut };
  return { ...p, latch: !p.latch };
}

/** `PWM(pin)`: rp2 `gpio_set_function(gpio, GPIO_FUNC_PWM)`; esp32 `gpio_set_direction(pin, GPIO_MODE_INPUT_OUTPUT)`. */
export function padPwmInit(p: PadState): PadState {
  if (p.port === 'rp2') return { ...p, func: 'pwm', openDrain: false };
  return { ...p, func: 'pwm', dirOut: true };
}

/** `PWM.deinit()`: rp2 only disables the slice and esp32 only tears down the LEDC timer - neither resets the pad, so the
 *  print still shows the PWM function's mode. */
export function padPwmDeinit(p: PadState): PadState {
  return { ...p };
}

/** `ADC(pin)`: rp2 `adc_gpio_init` puts the pad on the ADC function, which prints ALT; esp32 leaves the pad's mode. */
export function padAdcInit(p: PadState): PadState {
  if (p.port === 'rp2') return { ...p, func: 'adc' };
  return { ...p };
}

/**
 * `p.value()` with no argument: the PAD's level, not the latch. Both ports read the pad - rp2 `machine_pin_call` returns
 * `gpio_get(self->id)` (SIO GPIO_IN, the pad's input) and esp32 returns `gpio_get_level(index)` (the input register) - so
 * a pin whose latch says 1 but whose line is pulled low reads 0.
 *
 * `padLevel` is the level the circuit solved at that pin, when there is one. Without a wire the pad's own pull decides;
 * with both pulls or neither, the pad is floating and the answer is `undefined`, which the engine turns into its own
 * floating reading rather than inventing a level here.
 */
export function padRead(p: PadState, padLevel?: number): 0 | 1 | undefined {
  if (padLevel !== undefined && Number.isFinite(padLevel)) return padLevel >= 0.5 ? 1 : 0;
  if (p.pullUp && !p.pullDown) return 1;
  if (p.pullDown && !p.pullUp) return 0;
  return undefined;
}

/** The members each port's Pin type actually has, read from its `locals_dict_table` on 2026-12-10. */
export const PIN_MEMBERS: Record<PadPort, { methods: string[]; attrs: string[] }> = {
  rp2: { methods: ['init', 'value', 'low', 'high', 'off', 'on', 'toggle', 'irq'], attrs: ['board', 'cpu'] },
  esp32: { methods: ['init', 'value', 'off', 'on', 'toggle', 'irq'], attrs: ['board'] },
};

/** True when the port's Pin has this method. A member the sim lacks is a named refusal; a member the sim has and the
 *  port does not is a defect (`docs/notes/port-surface-rule.md`, rules 1 and 3). */
export function padHasMember(port: PadPort, method: string): boolean {
  return PIN_MEMBERS[port].methods.includes(method);
}

/**
 * One pad per gpio, not one per Pin object: `Pin(15)` twice gives two objects over the same pad, and a Pin built after
 * another has been configured prints the pad as that other one left it. The engine keys this by gpio number.
 */
export class PadStore {
  private pads = new Map<number, PadState>();
  constructor(private port: PadPort) {}
  /** The pad for this gpio, created at its power-on state the first time it is touched. */
  pad(gpio: number): PadState {
    let p = this.pads.get(gpio);
    if (!p) { p = newPad(this.port); this.pads.set(gpio, p); }
    return p;
  }
  write(gpio: number, next: PadState): PadState {
    this.pads.set(gpio, next);
    return next;
  }
  /** Every pad the program has touched, for the register view and the print. */
  entries(): Array<[number, PadState]> { return [...this.pads.entries()]; }
}
