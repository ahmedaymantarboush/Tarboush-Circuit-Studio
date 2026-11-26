// On-board LEDs that are not on a header pin. Pico datasheet: "GPIO25 OP Connected to user LED" (GPIO25 is not brought out on the 40 pins).
// Pico W datasheet: GPIO25 is the wireless chip select and "WL_GPIO0 OP connected to user LED" (the LED is on the wireless chip).
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';
import { getBoardDefinition } from '../catalog/mcuCatalog';
import type { TcsProject } from '../types/circuit';

const project = (kind: string, language: 'micropython' | 'arduino', code: string, extra: Partial<TcsProject> = {}): TcsProject => ({
  format: 'tarboush-project', version: 1, exportedAt: '', name: 'led', activeBoardId: 'b',
  boards: [{ id: 'b', boardKind: kind, x: 0, y: 0, activeFileGroupId: 'g', languageMode: language, serialBaudRate: 115200, libraries: [] } as any],
  fileGroups: { g: [{ name: language === 'micropython' ? 'main.py' : 'main.ino', content: code }] },
  components: [], wires: [], ...extra,
});
const leds = (p: TcsProject, ms = 60) => { const e = new SimulationEngine(p); e.step(ms); return { e, on: (e.getTelemetry() as any).boardLeds?.b as boolean | undefined }; };
const mp = (body: string) => `from machine import Pin\nimport time\n${body}\nwhile True:\n    time.sleep_ms(100)\n`;
const ino = (body: string) => `void setup() { pinMode(LED_BUILTIN, OUTPUT); ${body} }\nvoid loop() {}\n`;

describe('Pico W: the LED is WL_GPIO0 on the wireless chip', () => {
  it('has an internal LED named WL_GPIO0, labelled in English and Arabic, and no header pin 25', () => {
    const d: any = getBoardDefinition('rp2040-pico-w');
    expect(d.internalLed.name).toBe('WL_GPIO0');
    expect(d.internalLed.label).toMatch(/wireless/i);
    expect(d.internalLed.labelAr).toMatch(/[\u0600-\u06FF]/);
    expect(d.pins.some((p: any) => p.gpioNumber === 25)).toBe(false);
  });
  it("MicroPython Pin('LED').value(1) lights it and value(0) turns it off", () => {
    expect(leds(project('rp2040-pico-w', 'micropython', mp("led = Pin('LED', Pin.OUT)\nled.value(1)"))).on).toBe(true);
    expect(leds(project('rp2040-pico-w', 'micropython', mp("led = Pin('LED', Pin.OUT)\nled.value(1)\nled.value(0)"))).on).toBe(false);
    expect(leds(project('rp2040-pico-w', 'micropython', mp("led = Pin('WL_GPIO0', Pin.OUT)\nled.on()"))).on).toBe(true);
  });
  it('Arduino digitalWrite(LED_BUILTIN, HIGH) lights it', () => {
    expect(leds(project('rp2040-pico-w', 'arduino', ino('digitalWrite(LED_BUILTIN, HIGH);'))).on).toBe(true);
  });
  it('LED_BUILTIN does not drive a real header pin (it used to alias GP13)', () => {
    const r = { id: 'r', kind: 'resistor', x: 0, y: 0, props: { resistance: 1000 } } as any;
    const g = { id: 'g', kind: 'power-gnd', x: 0, y: 0 } as any;
    const w = (id: string, a: [string, string], c: [string, string]) => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: c[0], pinId: c[1] } });
    const p = project('rp2040-pico-w', 'arduino', ino('digitalWrite(LED_BUILTIN, HIGH);'), { components: [r, g], wires: [w('w1', ['b', 'GP13'], ['r', 'A']), w('w2', ['r', 'B'], ['g', 'GND'])] });
    const e = new SimulationEngine(p); e.step(60);
    expect(e.getTelemetry().nodeVoltages['r:A']).toBeLessThan(0.5);
  });
});

describe('plain Pico: the LED is GPIO25, which is not on the header', () => {
  it('Pin(25) and Pin("LED") both light it', () => {
    expect(leds(project('rp2040-pico', 'micropython', mp('led = Pin(25, Pin.OUT)\nled.value(1)'))).on).toBe(true);
    expect(leds(project('rp2040-pico', 'micropython', mp("led = Pin('LED', Pin.OUT)\nled.value(1)"))).on).toBe(true);
    expect(leds(project('rp2040-pico', 'arduino', ino('digitalWrite(LED_BUILTIN, HIGH);'))).on).toBe(true);
  });
  it('turning it off turns it off', () => {
    expect(leds(project('rp2040-pico', 'micropython', mp('led = Pin(25, Pin.OUT)\nled.value(1)\nled.value(0)'))).on).toBe(false);
  });
});

describe('a board with no on-board LED says so instead of using another pin', () => {
  const noLed = 'esp32-p4';
  it('has no LED at all in the catalog', () => {
    const d: any = getBoardDefinition(noLed);
    expect(d.builtInLedGpio).toBeUndefined();
    expect(d.internalLed).toBeUndefined();
  });
  it('LED_BUILTIN gives a Sim notice and lights nothing', () => {
    const { e, on } = leds(project('esp32-p4', 'arduino', ino('digitalWrite(LED_BUILTIN, HIGH);')));
    expect(on).toBeFalsy();
    const ev = e.getProtocolEvents().filter((x) => x.bus === 'Sim' && /no on-board LED/i.test(x.summary + x.detail));
    expect(ev.length).toBe(1);
  });
  it("Pin('LED') gives the same notice", () => {
    const { e } = leds(project('esp32-p4', 'micropython', mp("led = Pin('LED', Pin.OUT)\nled.value(1)")));
    expect(e.getProtocolEvents().filter((x) => /no on-board LED/i.test(x.summary + x.detail)).length).toBe(1);
  });
});

describe('boards that have a header LED pin still work', () => {
  it('Arduino Uno-style boards: LED_BUILTIN is still their own pin', () => {
    const d: any = getBoardDefinition('esp32-s3');
    expect(typeof d.builtInLedGpio).toBe('number');
  });
});

import { generateFirmwareForCircuit } from '../services/exportService';
describe('generated firmware does not alias a real pin for the LED', () => {
  const gen = (kind: string, language: 'micropython' | 'arduino') => {
    const p = project(kind, language, '');
    return generateFirmwareForCircuit(p, p.boards[0] as any);
  };
  it("Pico W: MicroPython uses Pin('LED') and Arduino uses LED_BUILTIN", () => {
    expect(String(gen('rp2040-pico-w', 'micropython'))).toContain('Pin("LED", Pin.OUT)');
    expect(String(gen('rp2040-pico-w', 'arduino'))).toContain('#define LED_PIN LED_BUILTIN');
  });
  it('a board with no LED gets a comment that pin 2 is only a placeholder', () => {
    expect(String(gen('esp32-p4', 'arduino'))).toMatch(/no on-board LED: pin 2 is only a placeholder/);
    expect(String(gen('esp32-p4', 'micropython'))).toMatch(/no on-board LED: pin 2 is only a placeholder/);
  });
  it('a board whose LED is on a header pin is unchanged', () => {
    expect(String(gen('esp32-s3', 'arduino'))).not.toMatch(/placeholder/);
  });
});

describe('reading the LED back and a wired LED', () => {
  it("Pin('LED').value() returns what was written", () => {
    const e = new SimulationEngine(project('rp2040-pico-w', 'micropython', mp("led = Pin('LED', Pin.OUT)\nled.value(1)\nprint('LED', led.value())")));
    e.step(60);
    expect(e.getSerialLogs().b).toContain('LED 1');
  });
  it('an LED wired to a header pin wins: the generated code uses that pin, not the on-board LED', () => {
    const p = project('rp2040-pico-w', 'arduino', '', {
      components: [{ id: 'l1', kind: 'led-red', x: 0, y: 0 } as any],
      wires: [{ id: 'w1', from: { nodeId: 'b', pinId: 'GP15' }, to: { nodeId: 'l1', pinId: 'A' } }],
    });
    const code = String(generateFirmwareForCircuit(p, p.boards[0] as any));
    expect(code).toContain('#define LED_PIN 15');
    expect(code).not.toContain('LED_BUILTIN');
  });
});
