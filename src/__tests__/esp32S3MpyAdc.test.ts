// MicroPython ESP32 port: ADC.read() "returns the raw ADC value ranged according to the resolution of the block, e.g., 0-4095 for 12-bit resolution"
// and "The C2 & S3 are stuck at 12 bits" (https://docs.micropython.org/en/latest/esp32/quickref.html, ADCBlock and ADC.read, opened 2026-11-27).
// The pin is above the S3 default attenuation range, so a 3.3 V input reads full scale.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';

const wire = (id: string, a: [string, string], b: [string, string]) => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: b[0], pinId: b[1] } });
function run(body: string, position: number) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'Adc', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'micropython', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.py', content: `from machine import ADC, Pin\n${body}\n` }] },
    components: [{ id: 'pot', kind: 'potentiometer', x: 300, y: 0, props: { position } }],
    wires: [wire('a', ['b', '3V3'], ['pot', 'VCC']), wire('c', ['b', 'GND'], ['pot', 'GND']), wire('d', ['b', 'GPIO4'], ['pot', 'SIG'])] } as any);
  for (let i = 0; i < 4; i++) e.step(20);
  return ((Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/)).filter(Boolean);
}

describe('ESP32-S3 machine.ADC read()', () => {
  it('read() is 12-bit: a 3.3 V input is above the default range and reads 4095, not 1023 or 65535', () => {
    expect(run('print(ADC(Pin(4)).read())', 1)).toEqual(['4095']);
  });
  it('a mid input reads between 0 and 4095 on the 12-bit scale (not clipped)', () => {
    const v = Number(run('print(ADC(Pin(4)).read())', 0.2)[0]);
    expect(v).toBeGreaterThan(500); expect(v).toBeLessThan(4095);
  });
});
