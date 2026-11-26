import { describe, expect, it } from 'vitest';
import { MCU_CATALOG } from '../catalog/mcuCatalog';
import { normalizeTcsProject } from '../services/exportService';

// STM32-base WeAct Black Pill pages, header 1 and header 2 tables and "User LED PC13, Mode Sink" (opened 2026-11-26):
// https://stm32-base.org/boards/STM32F401CCU6-WeAct-Black-Pill-V1.2.html and https://stm32-base.org/boards/STM32F411CEU6-WeAct-Black-Pill-V2.0.html
const kinds = ['stm32f401-blackpill', 'stm32f411-blackpill'];
const col = (k: string, side: 'left' | 'right') => MCU_CATALOG.find((b) => b.kind === k)!.pins.filter((p) => p.side === side).sort((a, b) => a.offset - b.offset).map((p) => p.id);
describe.each(kinds)('%s headers', (k) => {
  it('header 1: 5V, G, 3.3, B10, B2, B1, B0, A7..A0, R, C15, C14, C13, VB', () => {
    expect(col(k, 'left')).toEqual(['5V', 'GND', '3V3', 'PB10', 'PB2', 'PB1', 'PB0', 'PA7', 'PA6', 'PA5', 'PA4', 'PA3', 'PA2', 'PA1', 'PA0', 'RST', 'PC15', 'PC14', 'PC13', 'VBAT']);
  });
  it('header 2: B12..B15, A8..A12, A15, B3..B9, 5V, G, 3.3', () => {
    expect(col(k, 'right')).toEqual(['PB12', 'PB13', 'PB14', 'PB15', 'PA8', 'PA9', 'PA10', 'PA11', 'PA12', 'PA15', 'PB3', 'PB4', 'PB5', 'PB6', 'PB7', 'PB8', 'PB9', '5V_2', 'GND2', '3V3_2']);
  });
  it('every GPIO has its own number and its port and pin', () => {
    const pins = MCU_CATALOG.find((b) => b.kind === k)!.pins.filter((p) => p.stmPort);
    expect(pins).toHaveLength(32);
    expect(new Set(pins.map((p) => p.gpioNumber)).size).toBe(32);
    for (const p of pins) expect(p.id).toBe(`P${p.stmPort}${p.stmPin}`);
  });
  it('states that alternate functions are not labelled', () => {
    expect(String((MCU_CATALOG.find((b) => b.kind === k)!.specs as Record<string, string>)['Pinout source'])).toMatch(/alternate functions not labelled/);
  });
  it('keeps the on-board LED on PC13 and not the Blue Pill order (PB12 present, PA8 on header 2)', () => {
    const d = MCU_CATALOG.find((b) => b.kind === k)!;
    expect(d.pins.find((p) => p.gpioNumber === d.builtInLedGpio)!.id).toBe('PC13');
  });
  it('the PC13 user LED is a sink (active-low), per the WeAct page', () => {
    expect(MCU_CATALOG.find((b) => b.kind === k)!.builtInLedActiveLow).toBe(true);
  });
  it('an old wire on the Blue Pill-only pin PB11 loads, is kept and gets a note; PA0 loads clean', () => {
    const mk = (pin: string) => normalizeTcsProject(JSON.parse(JSON.stringify({
      format: 'tarboush-project', version: 1, exportedAt: '', name: 'old', activeBoardId: 'b',
      boards: [{ id: 'b', boardKind: k, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
      fileGroups: { g: [{ name: 'main.ino', content: '' }] }, components: [{ id: 'l1', kind: 'led-red', x: 0, y: 0 }],
      wires: [{ id: 'w1', from: { nodeId: 'b', pinId: pin }, to: { nodeId: 'l1', pinId: 'A' } }] })));
    expect(mk('PB11').project.wires).toHaveLength(1);
    expect(mk('PB11').diagnostics.filter((d) => d.includes('does not have'))).toHaveLength(1);
    expect(mk('PA0').diagnostics.filter((d) => d.includes('does not have'))).toEqual([]);
  });
});
