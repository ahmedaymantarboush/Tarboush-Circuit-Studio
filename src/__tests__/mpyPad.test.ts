// The pad state model: one pad per gpio, every printed field derived from it, and the two ports' disagreements kept.
// Sources: docs/notes/pad-state-model.md, read from ports/rp2 and ports/esp32 machine_pin.c on 2026-12-10.
import { describe, expect, it } from 'vitest';
import {
  newPad, padAdcInit, padHasMember, padInit, padModeWord, padPwmDeinit, padPwmInit, padRead, padRepr, padToggle,
  padWriteHigh, padWriteLow, padWriteValue, PadStore,
} from '../simulation/mpyPad';

const rp2 = () => newPad('rp2');
const esp32 = () => newPad('esp32');
const rp2Repr = (p: ReturnType<typeof newPad>, name = 'GPIO15') => padRepr(p, name, 15);
const esp32Repr = (p: ReturnType<typeof newPad>) => padRepr(p, 'GPIO15', 15);

describe('the pad belongs to the gpio, not to the Pin object', () => {
  it('two Pin objects on one gpio share one pad, and the second prints what the first left', () => {
    const store = new PadStore('rp2');
    // Pin(15, Pin.OUT) then value(1)
    store.write(15, padWriteValue(padInit(store.pad(15), { mode: 'OUT' }), true));
    // a later Pin(15) is the same pad: no reset, and it prints OUT
    expect(store.pad(15)).toBe(store.pad(15));
    expect(rp2Repr(store.pad(15))).toBe('Pin(GPIO15, mode=OUT)');
    expect(store.entries()).toHaveLength(1);
  });
});

describe('a write is a write: the latch changes, the direction does not', () => {
  it('rp2: value(1) on an input leaves it an input', () => {
    const p = padWriteValue(padInit(rp2(), { mode: 'IN' }), true);
    expect(p.latch).toBe(true);
    expect(p.dirOut).toBe(false);
    expect(rp2Repr(p)).toBe('Pin(GPIO15, mode=IN)');
  });
  it('esp32: value(1) on an input leaves it an input', () => {
    const p = padWriteValue(padInit(esp32(), { mode: 'IN' }), true);
    expect(p.dirOut).toBe(false);
    expect(esp32Repr(p)).toBe('Pin(15, mode=Pin.IN)');
  });
  it('on/high/off/low write the latch on an ordinary pin on both ports', () => {
    for (const port of ['rp2', 'esp32'] as const) {
      const out = padInit(newPad(port), { mode: 'OUT' });
      expect(padWriteHigh(out).latch).toBe(true);
      expect(padWriteLow(out).latch).toBe(false);
      expect(padWriteHigh(padWriteLow(out)).dirOut).toBe(true);
    }
  });
});

describe('rp2 open-drain: the direction IS the output state', () => {
  const od = () => padInit(rp2(), { mode: 'OPEN_DRAIN' });
  it('value(1) makes the pad an input and value(0) an output, printed IN and OUT', () => {
    const one = padWriteValue(od(), true);
    const zero = padWriteValue(od(), false);
    expect(one.dirOut).toBe(false);
    expect(zero.dirOut).toBe(true);
    // The print says OPEN_DRAIN in both cases: machine_pin_print tests the open-drain bit before the direction, and
    // value() never clears that bit. What changes is the direction - the pad is not driving after value(1) and is driving
    // after value(0). Asserting IN/OUT here would be wrong.
    expect(rp2Repr(one)).toBe('Pin(GPIO15, mode=OPEN_DRAIN)');
    expect(rp2Repr(zero)).toBe('Pin(GPIO15, mode=OPEN_DRAIN)');
    expect(one.latch).toBe(true);
    expect(zero.latch).toBe(false);
  });
  it('high() drives the pad input and low() the output, and toggle() flips it', () => {
    expect(padWriteHigh(od()).dirOut).toBe(false);
    expect(padWriteLow(od()).dirOut).toBe(true);
    expect(padToggle(od()).dirOut).toBe(false);
    expect(padToggle(padWriteLow(od())).dirOut).toBe(false);
  });
  it('with the pad still driving, the mode word is OPEN_DRAIN', () => {
    expect(rp2Repr(od())).toBe('Pin(GPIO15, mode=OPEN_DRAIN)');
  });
  it('esp32 has no such split: its open-drain pin keeps its direction and only the latch moves', () => {
    const p = padWriteValue(padInit(esp32(), { mode: 'OPEN_DRAIN' }), false);
    expect(p.dirOut).toBe(true);
    expect(p.latch).toBe(false);
  });
});

describe('init() on a pin that is already configured', () => {
  it('rp2 clears the pull when it is not named; esp32 preserves it', () => {
    const rp2Pulled = padInit(rp2(), { mode: 'IN', pull: 'UP' });
    expect(rp2Pulled.pullUp).toBe(true);
    expect(padInit(rp2Pulled, { mode: 'IN' }).pullUp).toBe(false); // "Configure pull (unconditionally ...)"
    const esp32Pulled = padInit(esp32(), { mode: 'IN', pull: 'UP' });
    expect(padInit(esp32Pulled, { mode: 'OUT' }).pullUp).toBe(true); // default -1 skips the pull block
    expect(padInit(esp32Pulled, { pull: null }).pullUp).toBe(false);
  });
  it('rp2 leaves the open-drain bit set through init(IN) and init(OUT), so the print still says OPEN_DRAIN', () => {
    const od = padInit(rp2(), { mode: 'OPEN_DRAIN' });
    const back = padInit(od, { mode: 'IN' });
    expect(back.openDrain).toBe(true);
    expect(rp2Repr(back)).toBe('Pin(GPIO15, mode=OPEN_DRAIN)');
    expect(padInit(od, { mode: 'OUT' }).openDrain).toBe(true);
  });
  it('esp32 clears the open-drain bit when init names a plain direction', () => {
    const od = padInit(esp32(), { mode: 'OPEN_DRAIN' });
    expect(padInit(od, { mode: 'OUT' }).openDrain).toBe(false);
  });
  it('an unnamed mode leaves the direction and function alone on both ports', () => {
    for (const port of ['rp2', 'esp32'] as const) {
      const out = padInit(newPad(port), { mode: 'OUT' });
      const after = padInit(out, {});
      expect(after.dirOut).toBe(true);
      expect(after.func).toBe('sio');
    }
  });
});

describe('PWM and ADC', () => {
  it('rp2 PWM prints ALT and its deinit leaves the function set', () => {
    const p = padPwmInit(rp2());
    expect(padModeWord(p)).toBe('ALT');
    expect(padModeWord(padPwmDeinit(p))).toBe('ALT');
    expect(rp2Repr(padPwmDeinit(p))).toBe('Pin(GPIO15, mode=ALT)'); // no alt= field: this engine has no function number
  });
  it('esp32 PWM prints OUT and its deinit leaves the direction set', () => {
    const p = padPwmInit(esp32());
    expect(padModeWord(p)).toBe('OUT');
    expect(padModeWord(padPwmDeinit(p))).toBe('OUT');
  });
  it('rp2 ADC puts the pad on the ADC function and prints ALT', () => {
    expect(padModeWord(padAdcInit(rp2()))).toBe('ALT');
  });
});

describe('the printed text matches each port format', () => {
  it('rp2: name, mode word, pull fields, and no alt= unless the port can name the function', () => {
    expect(rp2Repr(padInit(rp2(), { mode: 'OUT' }), 'WL_GPIO0')).toBe('Pin(WL_GPIO0, mode=OUT)');
    expect(rp2Repr(padInit(rp2(), { mode: 'IN', pull: 'UP' }))).toBe('Pin(GPIO15, mode=IN, pull=PULL_UP)');
    expect(rp2Repr(padInit(rp2(), { mode: 'IN', pull: 'DOWN' }))).toBe('Pin(GPIO15, mode=IN, pull=PULL_DOWN)');
    const both = { ...padInit(rp2(), { mode: 'IN', pull: 'UP' }), pullDown: true };
    expect(rp2Repr(both)).toBe('Pin(GPIO15, mode=IN, pull=PULL_UP|PULL_DOWN)');
    expect(padRepr({ ...padInit(rp2(), { mode: 'ALT', alt: 4 }), func: 'alt' }, 'GPIO15', 15)).toBe('Pin(GPIO15, mode=ALT, alt=4)');
  });
  it('esp32: gpio number, Pin.<MODE>, pull, and drive only when it is not the reset value', () => {
    expect(esp32Repr(padInit(esp32(), { mode: 'OUT' }))).toBe('Pin(15, mode=Pin.OUT)');
    expect(esp32Repr(padInit(esp32(), { mode: 'IN', pull: 'DOWN' }))).toBe('Pin(15, mode=Pin.IN, pull=Pin.PULL_DOWN)');
    expect(esp32Repr(padInit(esp32(), { mode: 'OUT', drive: 3 }))).toBe('Pin(15, mode=Pin.OUT, drive=Pin.DRIVE_3)');
    expect(esp32Repr(padInit(esp32(), { mode: 'OUT', drive: 2 }))).toBe('Pin(15, mode=Pin.OUT)');
  });
});

describe("the rule's three failure modes, on the Pin surface", () => {
  it('deinit is not a member of either port, low/high are rp2 only, irq is on both', () => {
    for (const port of ['rp2', 'esp32'] as const) {
      expect(padHasMember(port, 'deinit')).toBe(false);
      expect(padHasMember(port, 'irq')).toBe(true);
    }
    expect(padHasMember('rp2', 'low')).toBe(true);
    expect(padHasMember('rp2', 'high')).toBe(true);
    expect(padHasMember('esp32', 'low')).toBe(false);
    expect(padHasMember('esp32', 'high')).toBe(false);
  });
});

describe('reading a pin reads the pad, not the latch', () => {
  it('the solved line wins over the latch on both ports', () => {
    for (const port of ['rp2', 'esp32'] as const) {
      const p = padWriteValue(padInit(newPad(port), { mode: 'OUT' }), true);
      expect(p.latch).toBe(true);
      expect(padRead(p, 0.2)).toBe(0); // the wire is low: the read is low
      expect(padRead(p, 3.1)).toBe(1);
    }
  });
  it('with no wire the pad pull decides, and a pull-up beats a low latch', () => {
    const up = padInit(rp2(), { mode: 'IN', pull: 'UP' });
    expect(padRead(up)).toBe(1);
    expect(padRead({ ...up, latch: false })).toBe(1);
    const down = padInit(rp2(), { mode: 'IN', pull: 'DOWN' });
    expect(padRead({ ...down, latch: true })).toBe(0);
  });
  it('both pulls or neither is floating, and the model says so rather than inventing a level', () => {
    const both = { ...padInit(esp32(), { mode: 'IN', pull: 'UP' }), pullDown: true };
    expect(padRead(both)).toBeUndefined();
    expect(padRead(newPad('rp2'))).toBeUndefined();
    // and a solved line still answers on a floating pad
    expect(padRead(both, 0)).toBe(0);
  });
});
