// Raspberry Pi Pico W datasheet (opened 2026-11-26): "GPIO25 OP wireless SPI CS" and "WL_GPIO0 OP connected to user LED".
// The user LED is on the wireless chip, not on an RP2040 pin. The plain Pico datasheet says "GPIO25 OP Connected to user LED".
import { describe, expect, it } from 'vitest';
import { getBoardDefinition } from '../catalog/mcuCatalog';

describe('Pico and Pico W on-board LED', () => {
  it('the plain Pico LED is on GPIO25', () => {
    expect(getBoardDefinition('rp2040-pico').builtInLedGpio).toBe(25);
  });
  it('the Pico W has no LED on an RP2040 pin (GPIO25 is the wireless chip select)', () => {
    expect(getBoardDefinition('rp2040-pico-w').builtInLedGpio).toBeUndefined();
  });
  it('the Pico W says where its LED is', () => {
    const specs = getBoardDefinition('rp2040-pico-w').specs as Record<string, string>;
    expect(specs.LED).toMatch(/WL_GPIO0/);
    expect(specs.LED).toMatch(/Wi-Fi chip/i);
  });
  it('the Pico W labels its LED_BUILTIN number as simulator-internal and unverified, and the spec matches the real value', () => {
    const d = getBoardDefinition('rp2040-pico-w');
    const specs = d.specs as Record<string, string>;
    expect(specs['LED_BUILTIN value']).toMatch(/UNVERIFIED/);
    expect(specs['LED_BUILTIN value']).toContain(String(d.internalLed!.gpio));
  });
  it('the Pico 2 entry is unchanged by this fix (its sheet is checked separately)', () => {
    expect(getBoardDefinition('rp2350-pico2').builtInLedGpio).toBe(25);
  });
});
