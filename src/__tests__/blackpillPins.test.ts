import { describe, expect, it } from 'vitest';
import { MCU_CATALOG } from '../catalog/mcuCatalog';
import { SimulationEngine } from '../simulation/simulationEngine';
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
  it('states where the pin types come from', () => {
    expect(String((MCU_CATALOG.find((b) => b.kind === k)!.specs as Record<string, string>)['Pinout source'])).toMatch(/PeripheralPins tables/);
  });
  it('keeps the on-board LED on PC13 and not the Blue Pill order (PB12 present, PA8 on header 2)', () => {
    const d = MCU_CATALOG.find((b) => b.kind === k)!;
    expect(d.pins.find((p) => p.gpioNumber === d.builtInLedGpio)!.id).toBe('PC13');
  });
  it('the PC13 user LED is a sink (active-low), per the WeAct page', () => {
    expect(MCU_CATALOG.find((b) => b.kind === k)!.builtInLedActiveLow).toBe(true);
  });
});

// Regression guard: the Black Pill used the Blue Pill layout, so every working feature keyed by pin type must still work.
const wire = (id: string, a: [string, string], b: [string, string]) => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: b[0], pinId: b[1] } });
function engine(kind: string, code: string, comps: any[], wires: any[]) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: kind, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 9600, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: code }] }, components: comps, wires } as any);
  for (let i = 0; i < 25; i++) e.step(20);
  return (Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '');
}
const SCAN = `#include <Wire.h>
void setup() { Serial.begin(9600); Wire.begin();
  for (int a = 1; a < 127; a++) { Wire.beginTransmission(a); if (Wire.endTransmission() == 0) { Serial.print("found 0x"); Serial.println(a, HEX); } } }
void loop() {}`;
describe.each(['stm32f401-blackpill', 'stm32f411-blackpill'])('%s keeps what worked on the Blue Pill layout', (kind) => {
  it.each([['PA0']])('analogRead on %s reads a potentiometer (only PA0 works from a sketch: PXn names are not defined in the runtime for any STM32 board, Blue Pill included, so analogRead(PA1) reads PA0)', (pin) => {
    const out = engine(kind, `void setup(){ Serial.begin(9600); delay(30); Serial.println(analogRead(${pin})); }\nvoid loop(){}`,
      [{ id: 'pot', kind: 'potentiometer', x: 300, y: 0, props: { position: 0.5 } }],
      [wire('a', ['b', '3V3'], ['pot', 'VCC']), wire('c', ['b', 'GND'], ['pot', 'GND']), wire('d', ['b', pin], ['pot', 'SIG'])]);
    const v = Number(out.split(/\r?\n/).filter(Boolean)[0]);
    expect(v).toBeGreaterThan(470); expect(v).toBeLessThan(550); // 10 bit: STM32duino ADC_RESOLUTION 10
  });
  it.each([['PB9', 'PB8'], ['PB7', 'PB6']])('an I2C scan finds a DS3231 on SDA %s / SCL %s', (sda, scl) => {
    const out = engine(kind, SCAN,
      [{ id: 'dev', kind: 'ds3231-rtc', x: 300, y: 0 }, { id: 'v', kind: 'power-3v3', x: 0, y: 300 }, { id: 'g', kind: 'power-gnd', x: 0, y: 340 }],
      [wire('w1', ['b', sda], ['dev', 'SDA']), wire('w2', ['b', scl], ['dev', 'SCL']), wire('w3', ['v', 'OUT'], ['dev', 'VCC']), wire('w4', ['g', 'GND'], ['dev', 'GND'])]);
    expect(out).toContain('found 0x68');
  });
  it('ADC1 channels: PA0-PA7 are IN0-IN7, PB0 is IN8 and PB1 is IN9, typed adc where they have no other default function', () => {
    const d = MCU_CATALOG.find((b) => b.kind === kind)!.pins;
    for (let i = 0; i < 8; i++) expect(d.find((x) => x.id === `PA${i}`)!.adcChannel).toBe(i);
    for (const [id, ch] of [['PB0', 8], ['PB1', 9]] as const) { const x = d.find((y) => y.id === id)!; expect([x.type, x.adcChannel]).toEqual(['adc', ch]); }
  });
  it('pin types match the Blue Pill for every shared id except the listed, sourced differences', () => {
    const bp = MCU_CATALOG.find((b) => b.kind === 'stm32f103-bluepill')!.pins;
    const d = MCU_CATALOG.find((b) => b.kind === kind)!.pins;
    // PB0/PB1: ADC1 IN8/IN9 (QA). PB10/PB11: USART3 does not exist on F401/F411.
    const allowed = new Set(['PB0', 'PB1', 'PB10', 'PB11']);
    for (const q of bp) { const m = d.find((x) => x.id === q.id); if (m && !allowed.has(q.id)) expect([q.id, m.type]).toEqual([q.id, q.type]); }
  });
  it('PB10 and PB11 are not UART pins here (USART3 is absent on F401/F411), so the allowed-difference set above cannot hide a typed UART', () => {
    const d = MCU_CATALOG.find((b) => b.kind === kind)!.pins;
    for (const id of ['PB10', 'PB11']) { const p = d.find((x) => x.id === id); if (p) expect(['uart_tx', 'uart_rx']).not.toContain(p.type); }
  });
});

describe.each(kinds)('%s saved projects wired to Blue Pill pins', (k) => {
  const mk = (pin: string) => normalizeTcsProject(JSON.parse(JSON.stringify({
    format: 'tarboush-project', version: 1, exportedAt: '', name: 'old', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: k, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [] }, components: [{ id: 'l1', kind: 'led-red', x: 0, y: 0 }],
    wires: [{ id: 'w1', from: { nodeId: 'b', pinId: pin }, to: { nodeId: 'l1', pinId: 'A' } }] })));
  it('a wire on PB11 (a Blue Pill pin the Black Pill lacks) is kept with one note; PB10, PB12 and PA0 load clean', () => {
    const r = mk('PB11');
    expect(r.project.wires).toHaveLength(1);
    expect(r.diagnostics.filter((d) => d.includes('does not have'))).toHaveLength(1);
    for (const ok of ['PB10', 'PB12', 'PA0']) expect(mk(ok).diagnostics.filter((d) => d.includes('does not have'))).toEqual([]);
  });
});
