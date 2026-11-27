// MicroPython on ESP8266: machine.ADC(0).read() is 0..1024 for 0 to 1.0 V
// (https://docs.micropython.org/en/latest/esp8266/quickref.html "adc.read() # read value, 0-1024";
//  https://docs.micropython.org/en/latest/esp8266/tutorial/adc.html "between 0 (for 0.0 volts) and 1024 (for 1.0 volts)").
// The simulator scales to the chip's 10-bit ADC, so its range is 0..1023 and 1024 is not reached.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';

const wire = (id: string, a: [string, string], b: [string, string]) => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: b[0], pinId: b[1] } });
function run(board: string, body: string, position = 0.5, vcc = '3V3') {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'Adc', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: board, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'micropython', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.py', content: `from machine import ADC\n${body}\n` }] },
    components: [{ id: 'pot', kind: 'potentiometer', x: 300, y: 0, props: { position } }],
    wires: [wire('a', ['b', vcc], ['pot', 'VCC']), wire('c', ['b', 'GND'], ['pot', 'GND']), wire('d', ['b', 'A0'], ['pot', 'SIG'])] } as any);
  for (let i = 0; i < 4; i++) e.step(20);
  return ((Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/)).filter(Boolean);
}

describe('ESP8266 machine.ADC(0).read() is 10-bit', () => {
  it('NodeMCU: half of 3.3 V reads 527 (the same as analogRead(A0)), not the 12-bit 2111', () => {
    expect(run('esp8266-nodemcu', 'print(ADC(0).read())')).toEqual(['527']);
  });
  it('D1 mini: half of 3.3 V reads on the 10-bit scale (505 to 527 depending on whether its divider is modelled), not 2048', () => {
    const v = Number(run('wemos-d1-mini', 'print(ADC(0).read())')[0]);
    expect(v).toBeGreaterThanOrEqual(505); expect(v).toBeLessThanOrEqual(527);
  });
  it('NodeMCU: a 3.3 V input clips at 1023, never above the documented 1024', () => {
    expect(run('esp8266-nodemcu', 'print(ADC(0).read())', 1)).toEqual(['1023']);
  });
  it('D1 mini: a 3.3 V input reads 1000 to 1024 (the pot model tops out near 3.3 V), not 4054', () => {
    const v = Number(run('wemos-d1-mini', 'print(ADC(0).read())', 1)[0]);
    expect(v).toBeGreaterThanOrEqual(1000); expect(v).toBeLessThanOrEqual(1024);
  });
});
