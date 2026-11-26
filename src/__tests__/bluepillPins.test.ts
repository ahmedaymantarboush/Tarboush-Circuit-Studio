import { describe, expect, it } from 'vitest';
import { MCU_CATALOG, builtInLedLit } from '../catalog/mcuCatalog';

const bp = MCU_CATALOG.find((b) => b.kind === 'stm32f103-bluepill')!;
const col = (side: 'left' | 'right') => bp.pins.filter((p) => p.side === side).sort((a, b) => a.offset - b.offset).map((p) => p.id);

// Header order from the STM32-base Blue Pill page (https://stm32-base.org/boards/STM32F103C8T6-Blue-Pill.html): header 1 and header 2 pin lists.
describe('STM32F103C8T6 Blue Pill headers', () => {
  it('header 2 is 3.3, G, 5V, B9..B3, A15, A12..A8, B15..B12 (20 pins, PB12 present)', () => {
    expect(col('right')).toEqual(['3V3_2', 'GND3', '5V', 'PB9', 'PB8', 'PB7', 'PB6', 'PB5', 'PB4', 'PB3', 'PA15', 'PA12', 'PA11', 'PA10', 'PA9', 'PA8', 'PB15', 'PB14', 'PB13', 'PB12']);
  });
  it('header 1 is unchanged: VB, C13..C15, A0..A7, B0, B1, B10, B11, R, 3.3, G, G', () => {
    expect(col('left')).toEqual(['VBAT', 'PC13', 'PC14', 'PC15', 'PA0', 'PA1', 'PA2', 'PA3', 'PA4', 'PA5', 'PA6', 'PA7', 'PB0', 'PB1', 'PB10', 'PB11', 'RST', '3V3', 'GND', 'GND2']);
  });
  it('PB12 is port B pin 12 with its own GPIO number', () => {
    const p = bp.pins.find((x) => x.id === 'PB12')!;
    expect([p.stmPort, p.stmPin]).toEqual(['B', 12]);
    const nums = bp.pins.map((x) => x.gpioNumber).filter((n) => n !== undefined);
    expect(new Set(nums).size).toBe(nums.length);
  });
  it('the user LED sinks current into PC13, so it is lit when the pin is LOW', () => {
    expect(bp.builtInLedActiveLow).toBe(true);
    expect(builtInLedLit(bp, 0)).toBe(true);
    expect(builtInLedLit(bp, 3.3)).toBe(false);
    expect(builtInLedLit(bp, 1.0)).toBe(true);
    expect(builtInLedLit(bp, 2.0)).toBe(false);
  });
  it('other boards stay active-high', () => {
    const pico = MCU_CATALOG.find((b) => b.kind === 'rp2040-pico')!;
    expect(builtInLedLit(pico, 3.3)).toBe(true);
    expect(builtInLedLit(pico, 0)).toBe(false);
  });
});
