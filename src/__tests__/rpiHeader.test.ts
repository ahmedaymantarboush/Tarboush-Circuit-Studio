import { describe, expect, it } from 'vitest';
import { MCU_CATALOG } from '../catalog/mcuCatalog';

// Raspberry Pi 4 Model B datasheet (https://pip-assets.raspberrypi.com/categories/545-raspberry-pi-4-model-b/documents/RP-008341-DS-1-raspberry-pi-4-datasheet.pdf,
// opened 2026-11-26): "28 BCM2711 GPIOs available via a standard Raspberry Pi 40-pin header", compatible with all earlier 40-way boards.
// 28 GPIOs are GPIO0 to GPIO27; header pins 27 and 28 are GPIO0 (ID_SD) and GPIO1 (ID_SC).
const kinds = ['rpi-3b', 'rpi-4b', 'rpi-5', 'rpi-zero-2w'];
describe.each(kinds)('%s 40-pin header', (k) => {
  const pins = MCU_CATALOG.find((b) => b.kind === k)!.pins;
  it('exposes GPIO0 to GPIO27, all 28', () => {
    const g = pins.map((p) => p.gpioNumber).filter((n): n is number => n !== undefined).sort((a, b) => a - b);
    expect(g).toEqual(Array.from({ length: 28 }, (_, i) => i));
  });
  it('has 40 pins, and GPIO0/GPIO1 sit on header pins 27 and 28 (row 14, left and right)', () => {
    expect(pins).toHaveLength(40);
    const left = pins.filter((p) => p.side === 'left').sort((a, b) => a.offset - b.offset).map((p) => p.id);
    const right = pins.filter((p) => p.side === 'right').sort((a, b) => a.offset - b.offset).map((p) => p.id);
    expect(left[13]).toBe('GPIO0');
    expect(right[13]).toBe('GPIO1');
    expect(left[14]).toBe('GPIO5');
    expect(right[14]).toBe('GND7');
  });
});
