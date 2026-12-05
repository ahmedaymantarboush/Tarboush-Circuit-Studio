// The ESP32-S2 ADC block is 13 bits: ports/esp32/adc.h sets ADC_WIDTH_MIN and ADC_WIDTH_MAX to ADC_BITWIDTH_13 for
// CONFIG_IDF_TARGET_ESP32S2 and says the S2 "is locked at 13 bits", while every other ESP32 in that header gets a 12-bit maximum.
// MicroPython's machine.ADC.read() "returns the raw ADC value ranged according to the resolution of the block", and read_u16 widens the
// raw value with `raw << (16 - bits) | raw >> (2 * bits - 16)` (ports/esp32/machine_adc.c:244-248). Both of those were hardcoded to 12
// bits here, so on an S2 the raw reading was half what the block reports and the widening used the 12-bit shift and mask.
// Expected values are computed from those two formulas, not measured on a board: nothing here was run on hardware.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';

const wire = (id: string, a: [string, string], b: [string, string]) => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: b[0], pinId: b[1] } });
function run(body: string, position: number, boardKind: string) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'Adc', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'micropython', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.py', content: `from machine import ADC, Pin\n${body}\n` }] },
    components: [{ id: 'pot', kind: 'potentiometer', x: 300, y: 0, props: { position } }],
    wires: [wire('a', ['b', '3V3'], ['pot', 'VCC']), wire('c', ['b', 'GND'], ['pot', 'GND']), wire('d', ['b', 'GPIO4'], ['pot', 'SIG'])] } as any);
  for (let i = 0; i < 4; i++) e.step(20);
  return ((Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/)).filter(Boolean);
}

describe('ESP32-S2 machine.ADC bit width', () => {
  it('read() is 13-bit on the S2: half supply reads about 4096, not about 2048', () => {
    // 1.65 V of a 3.3 V supply is 2048 at 12 bits and 4096 at 13
    expect(run('print(ADC(Pin(4)).read())', 0.5, 'esp32-s2')).toEqual(['4096']);
  });

  it('read_u16() widens with the 13-bit shift and mask on the S2', () => {
    // raw 4096: (4096 << 3) | (4096 >> 10) = 32768 | 4
    expect(run('print(ADC(Pin(4)).read_u16())', 0.5, 'esp32-s2')).toEqual(['32772']);
  });

  it('a quarter supply reads 2048 raw and 16386 widened on the S2', () => {
    expect(run('print(ADC(Pin(4)).read())', 0.25, 'esp32-s2')).toEqual(['2048']);
    expect(run('print(ADC(Pin(4)).read_u16())', 0.25, 'esp32-s2')).toEqual(['16386']);
  });

  it('the S3 keeps the 12-bit reading and the 12-bit widening', () => {
    expect(run('print(ADC(Pin(4)).read())', 0.5, 'esp32-s3')).toEqual(['2180']);
    expect(run('print(ADC(Pin(4)).read_u16())', 0.5, 'esp32-s3')).toEqual(['34888']);
    expect(run('print(ADC(Pin(4)).read())', 0.25, 'esp32-s3')).toEqual(['1090']);
    expect(run('print(ADC(Pin(4)).read_u16())', 0.25, 'esp32-s3')).toEqual(['17444']);
  });

  it('a 13-bit read_u16 still fills the 16-bit range at the top', () => {
    const v = Number(run('print(ADC(Pin(4)).read_u16())', 1, 'esp32-s2')[0]);
    expect(v).toBeGreaterThan(64000);
    expect(v).toBeLessThanOrEqual(65535);
  });
});
