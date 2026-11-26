import { describe, expect, it } from 'vitest';
import { MCU_CATALOG, activeLowLedLit } from '../catalog/mcuCatalog';
import { SimulationEngine } from '../simulation/simulationEngine';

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
  it('the user LED sinks current into PC13, so the board is flagged active-low', () => {
    expect(bp.builtInLedActiveLow).toBe(true);
    expect(bp.builtInLedGpio).toBe(45);
  });
  it('lit only while the pin is an output driven low; no drive, input and output high are all off', () => {
    expect(activeLowLedLit(undefined)).toBe(false);
    expect(activeLowLedLit({ mode: 'input', digitalHigh: false })).toBe(false);
    expect(activeLowLedLit({ mode: 'output', digitalHigh: true })).toBe(false);
    expect(activeLowLedLit({ mode: 'output', digitalHigh: false })).toBe(true);
  });
  it('an active-high board gets no boardLeds entry (its LED follows the pin voltage)', () => {
    const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'p', activeBoardId: 'p',
      boards: [{ id: 'p', boardKind: 'rp2040-pico', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
      fileGroups: { g: [{ name: 'main.ino', content: 'void setup(){} void loop(){}' }] }, components: [], wires: [] } as any);
    e.step(20);
    expect(e.getTelemetry().boardLeds?.p).toBeUndefined();
  });
});
