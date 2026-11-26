// analogRead() returns the scale the board's Arduino core starts with, not always 12 bits. A sketch written for a 10-bit core
// (map(analogRead(A0), 0, 1023, ...)) otherwise reads double on STM32duino, Teensy 4 and the nRF52 core. Sources are in cPythonRuntime.
import { describe, expect, it } from 'vitest';
import { MCU_CATALOG } from '../catalog/mcuCatalog';
import { SimulationEngine } from '../simulation/simulationEngine';

const wire = (id: string, a: [string, string], b: [string, string]) => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: b[0], pinId: b[1] } });
function read(kind: string, pre = ''): number {
  const board = MCU_CATALOG.find((b) => b.kind === kind)!;
  const pin = board.pins.find((p) => p.type === 'adc' && p.adcChannel !== undefined && p.gpioNumber !== undefined && /^(P[A-K]\d|A\d|GPIO\d|IO\d|D\d)/.test(p.id)) ?? board.pins.find((p) => p.type === 'adc' && p.adcChannel !== undefined)!;
  const supply = board.pins.find((p) => p.id === '3V3') ? '3V3' : '5V';
  const gnd = board.pins.find((p) => p.id === 'GND') ? 'GND' : board.pins.find((p) => /^GND/.test(p.id))!.id;
  const code = `void setup(){ Serial.begin(9600); ${pre} delay(30); Serial.println(analogRead(${pin.gpioNumber})); }\nvoid loop(){}`;
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: kind, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 9600, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: code }] },
    components: [{ id: 'pot', kind: 'potentiometer', x: 300, y: 0, props: { position: 0.5 } }],
    wires: [wire('a', ['b', supply], ['pot', 'VCC']), wire('c', ['b', gnd], ['pot', 'GND']), wire('d', ['b', pin.id], ['pot', 'SIG'])] } as any);
  for (let i = 0; i < 25; i++) e.step(20);
  const serial = Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '';
  return Number(serial.split(/\r?\n/).filter(Boolean)[0]);
}
const near = (v: number, mid: number) => { expect(v).toBeGreaterThan(mid * 0.92); expect(v).toBeLessThan(mid * 1.08); };

describe('default analogRead resolution per core', () => {
  it.each(['stm32f103-bluepill', 'stm32f401-blackpill', 'stm32f411-blackpill', 'stm32f407-discovery', 'nucleo-f446re', 'nucleo-l476rg', 'teensy-40', 'nrf52840-feather', 'rp2040-pico'])('%s reads a half-way pot as about 512 (10 bit)', (k) => near(read(k), 512));
  it.each(['esp32-devkit-v1', 'esp32-s3', 'esp32-c3', 'tiva-c-tm4c123'])('%s reads about 2048 (12 bit)', (k) => near(read(k), 2048));
  it('esp32-s2 reads about 4096 (13 bit, SOC_ADC_RTC_MAX_BITWIDTH)', () => near(read('esp32-s2'), 4096));
  it.each(['stm32f103-bluepill', 'teensy-40', 'nrf52840-feather'])('%s: analogReadResolution(12) still switches to 12 bit', (k) => near(read(k, 'analogReadResolution(12);'), 2048));
  it('analogReadResolution(10) on an ESP32 gives 10 bit', () => near(read('esp32-devkit-v1', 'analogReadResolution(10);'), 512));
});
