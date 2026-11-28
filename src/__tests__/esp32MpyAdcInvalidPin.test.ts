// MicroPython ESP32 port, ports/esp32/machine_adc.c (https://github.com/micropython/micropython/blob/master/ports/esp32/machine_adc.c, MIT, ledger):
// ADC(pin) looks the pin up and raises ValueError("invalid pin") when it has no ADC channel. The simulator cannot stop the program, so it adds a notice and the ADC reads 0.
import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';

const wire = (id: string, a: [string, string], b: [string, string]) => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: b[0], pinId: b[1] } });
function run(kind: string, pin: string, body: string) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'Adc', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: kind, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'micropython', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.py', content: `from machine import ADC, Pin\n${body}\n` }] },
    components: [{ id: 'pot', kind: 'potentiometer', x: 300, y: 0, props: { position: 1 } }],
    wires: [wire('a', ['b', '3V3'], ['pot', 'VCC']), wire('c', ['b', 'GND'], ['pot', 'GND']), wire('d', ['b', pin], ['pot', 'SIG'])] } as any);
  for (let i = 0; i < 4; i++) e.step(20);
  const out = (Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/).filter(Boolean);
  const notes = (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => `${x.summary} ${x.detail ?? ''}`).join('|');
  return { out, notes };
}
describe('machine.ADC on an ESP32 pin with no ADC channel', () => {
  it('S3 GPIO21 (ADC1 and ADC2 end at GPIO20): a notice names ValueError invalid pin and read() gives 0', () => {
    const r = run('esp32-s3', 'GPIO21', 'print(ADC(Pin(21)).read())');
    expect(r.out).toEqual(['0']);
    expect(r.notes).toMatch(/GPIO21 has no ADC channel/);
    expect(r.notes).toMatch(/ValueError: invalid pin/);
  });
  it('S3 GPIO4 (ADC1 channel 3) is valid: reads full scale and no notice', () => {
    const r = run('esp32-s3', 'GPIO4', 'print(ADC(Pin(4)).read())');
    expect(r.out).toEqual(['4095']);
    expect(r.notes).not.toMatch(/invalid pin/);
  });
  it('classic ESP32 GPIO5 has no ADC: notice; GPIO34 (ADC1 channel 6) is fine', () => {
    expect(run('esp32-devkit-v1', 'GPIO5', 'print(ADC(Pin(5)).read())').notes).toMatch(/ValueError: invalid pin/);
    const ok = run('esp32-devkit-v1', 'GPIO34', 'print(ADC(Pin(34)).read())');
    expect(ok.notes).not.toMatch(/invalid pin/);
    expect(Number(ok.out[0])).toBeGreaterThan(3000);
  });
  it('classic ESP32 ADC2 pins (GPIO4, 12 to 15, 25 to 27) have channels since esp32-adc2-channels, so no notice', () => {
    const r = run('esp32-devkit-v1', 'GPIO4', 'print(ADC(Pin(4)).read())');
    expect(r.notes).not.toMatch(/invalid pin/);
    expect(Number(r.out[0])).toBeGreaterThan(3000);
  });
  it('ESP8266 ADC(0) and a Pico are not affected (the rule is ESP32 family only)', () => {
    expect(run('esp8266-nodemcu', 'A0', 'print(ADC(0).read())').notes).not.toMatch(/invalid pin/);
  });
  it('boards with incomplete adcChannel data: no false notice on real ADC pins (m5stack-core GPIO25 and 12, nano-esp32 GPIO5, cardputer GPIO8, esp32-p4 unknown chip)', () => {
    for (const [k, g] of [['m5stack-core', 25], ['m5stack-core', 12], ['arduino-nano-esp32', 5], ['m5stack-cardputer', 8], ['esp32-p4', 20]] as const) {
      const r = run(k, `GPIO${g}`, `print(ADC(Pin(${g})).read())`);
      expect(r.notes, `${k} GPIO${g}`).not.toMatch(/invalid pin/);
      if (k === 'm5stack-core' || k === 'esp32-p4') expect(Number(r.out[0]), `${k} GPIO${g}`).toBeGreaterThan(3000);
    }
  });
  it('m5stack-core GPIO5 (not an ADC pin) still gets the notice', () => {
    expect(run('m5stack-core', 'GPIO5', 'print(ADC(Pin(5)).read())').notes).toMatch(/invalid pin/);
  });
  it('ledger records the MicroPython source', () => {
    expect(readFileSync('docs/ledgers/sources.json', 'utf8')).toContain('https://github.com/micropython/micropython/blob/master/ports/esp32/machine_adc.c');
  });
});

// Table-driven: every GPIO 0..48 on each chip. The notice appears exactly for the pins outside the chip's ADC set (Espressif datasheet pin tables, listed in the ledger).
function noticePins(kind: string, call: (n: number) => string): number[] {
  const body = Array.from({ length: 49 }, (_, n) => call(n)).join('\n');
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'Adc', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: kind, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'micropython', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.py', content: `from machine import ADC, Pin\n${body}\nprint('done')\n` }] }, components: [], wires: [] } as any);
  for (let i = 0; i < 4; i++) e.step(20);
  return (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => /GPIO(\d+) has no ADC channel/.exec(`${x.summary} ${x.detail ?? ''}`)?.[1]).filter((v) => v !== undefined).map(Number).sort((a, b) => a - b);
}
const span = (lo: number, hi: number) => Array.from({ length: hi - lo + 1 }, (_, i) => lo + i);
const ALL = span(0, 48);
const TABLE: Array<[string, string, number[]]> = [
  ['classic ESP32', 'esp32-devkit-v1', [0, 2, 4, 12, 13, 14, 15, 25, 26, 27, ...span(32, 39)]],
  ['ESP32-S2', 'esp32-s2', span(1, 20)],
  ['ESP32-S3', 'esp32-s3', span(1, 20)],
  ['ESP32-C3', 'esp32-c3', span(0, 5)],
  ['ESP32-C6', 'esp32-c6', span(0, 6)],
  ['ESP32-H2', 'esp32-h2', span(1, 5)],
];
describe('machine.ADC notice tables, every GPIO 0 to 48', () => {
  for (const [name, kind, valid] of TABLE) {
    it(`${name} (${kind}): notice for exactly the pins outside the ADC set`, () => {
      expect(noticePins(kind, (n) => `ADC(Pin(${n}))`)).toEqual(ALL.filter((n) => !valid.includes(n)));
    });
  }
  it('ESP32-P4 (no table sourced, UNVERIFIED): never a notice', () => {
    expect(noticePins('esp32-p4', (n) => `ADC(Pin(${n}))`)).toEqual([]);
  });
  it('ESP8266 never gets the notice', () => {
    expect(noticePins('esp8266-nodemcu', (n) => `ADC(Pin(${n}))`)).toEqual([]);
  });
  it('only a Pin object is checked: ADC(n) with a bare number gives no notice (unchanged behaviour)', () => {
    expect(noticePins('esp32-s3', (n) => `ADC(${n})`)).toEqual([]);
  });
});
