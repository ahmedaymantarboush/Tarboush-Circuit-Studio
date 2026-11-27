// M5Stack Core (Basic) M-Bus header. Source opened 2026-11-27: https://docs.m5stack.com/en/core/Basic (M-Bus table: pins 1 to 30 as LEFT odd / RIGHT even, PinMap
// sections LCD and TF card, buttons and speaker, Grove port A, "15 x broken-out IO pins": G21 G22 G23 G19 G18 G3 G1 G16 G17 G2 G5 G25 G26 G35 G36).
// The catalog entry used the generic ESP32 DevKit header. UNVERIFIED: the LED on GPIO2 (the page shows no user LED), the drawing side of each column, HPWR and BAT electrical behaviour.
import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';
import { MCU_CATALOG } from '../catalog/mcuCatalog';
import { normalizeTcsProject } from '../services/exportService';
import { solveCircuitElectricalNetwork, createSpiceMemory } from '../simulation/spiceSolver';
import { SimulationEngine } from '../simulation/simulationEngine';

const KIND = 'm5stack-core';
const def = MCU_CATALOG.find((b) => b.kind === KIND)!;
const col = (s: 'left' | 'right') => def.pins.filter((p) => p.side === s).sort((a, b) => a.offset - b.offset);
const nm = (p: any) => (p.gpioNumber !== undefined ? `G${p.gpioNumber}` : p.type === 'gnd' ? 'GND' : p.label.split(/[ /]/)[0]);
const wire = (id: string, a: [string, string], c: [string, string]) => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: c[0], pinId: c[1] } });
function run(code: string, comps: any[] = [], wires: any[] = []) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: KIND, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 9600, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: code }] }, components: comps, wires } as any);
  for (let i = 0; i < 25; i++) e.step(20);
  return { out: Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '', e };
}

describe('M5Stack Core M-Bus (docs table, LEFT odd pins and RIGHT even pins)', () => {
  it('left column, pins 1 to 29: GND GND GND G23 G19 G18 G3 G16 G21 G2 G12 G15 HPWR HPWR HPWR', () => {
    expect(col('left').map(nm)).toEqual(['GND', 'GND', 'GND', 'G23', 'G19', 'G18', 'G3', 'G16', 'G21', 'G2', 'G12', 'G15', 'HPWR', 'HPWR', 'HPWR']);
  });
  it('right column, pins 2 to 30: G35 G36 EN G25 G26 3V3 G1 G17 G22 G5 G13 G0 G34 5V BAT', () => {
    expect(col('right').map(nm)).toEqual(['G35', 'G36', 'EN', 'G25', 'G26', '3V3', 'G1', 'G17', 'G22', 'G5', 'G13', 'G0', 'G34', '5V', 'BAT']);
  });
  it('30 pins, unique ids, 20 GPIO; the 5V pin keeps the id VIN and G36 keeps the id VP', () => {
    const ids = def.pins.map((p) => p.id);
    expect(def.pins).toHaveLength(30);
    expect(new Set(ids).size).toBe(30);
    expect(def.pins.filter((p) => p.gpioNumber !== undefined)).toHaveLength(20);
    expect(def.pins.find((p) => p.label === '5V')!.id).toBe('VIN');
    expect(def.pins.find((p) => p.gpioNumber === 36)!.id).toBe('VP');
  });
  it('the LCD, TF card and button GPIOs are not on the bus: no G4, G14, G27, G32, G33, G37, G38 or G39 pin', () => {
    const g = def.pins.map((p) => p.gpioNumber);
    for (const n of [4, 14, 27, 32, 33, 37, 38, 39]) expect(g).not.toContain(n);
  });
  it('bus types: G21 SDA, G22 SCL, G23 MOSI, G19 MISO, G18 SCK, G3 RX0, G1 TX0, G16 RX2, G17 TX2; G25 and G26 are DAC pins; G34 G35 G36 are input-only ADC', () => {
    const t = (n: number) => def.pins.find((p) => p.gpioNumber === n)!;
    expect([21, 22, 23, 19, 18, 3, 1, 16, 17].map((n) => t(n).type)).toEqual(['i2c_sda', 'i2c_scl', 'spi_mosi', 'spi_miso', 'spi_sck', 'uart_rx', 'uart_tx', 'uart_rx', 'uart_tx']);
    expect([25, 26].map((n) => t(n).label)).toEqual(['G25/DAC1', 'G26/DAC2']);
    for (const n of [34, 35, 36]) { expect(t(n).type).toBe('adc'); expect(t(n).inputOnly).toBe(true); }
  });
  it('HPWR and BAT are passive: nothing is simulated behind them', () => {
    expect(def.pins.filter((p) => ['HPWR', 'BAT'].includes(p.label.split(/[ /]/)[0])).map((p) => p.type)).toEqual(['passive', 'passive', 'passive', 'passive']);
  });
});

describe('M5Stack Core behaviour that worked on the generic header still works (regression guard)', () => {
  it('analogRead(35) reads a pot wired to G35', () => {
    const { out } = run('void setup(){ Serial.begin(9600); delay(30); Serial.println(analogRead(35)); }\nvoid loop(){}',
      [{ id: 'pot', kind: 'potentiometer', x: 300, y: 0, props: { position: 0.5 } }],
      [wire('a', ['b', '3V3'], ['pot', 'VCC']), wire('c', ['b', 'GND'], ['pot', 'GND']), wire('d', ['b', 'GPIO35'], ['pot', 'SIG'])]);
    const v = Number(out.split(/\r?\n/).filter(Boolean)[0]);
    expect(v).toBeGreaterThan(1900); expect(v).toBeLessThan(2200);
  });
  it('an I2C scan finds a DS3231 on G21 / G22', () => {
    const { out } = run('#include <Wire.h>\nvoid setup() { Serial.begin(9600); Wire.begin(); for (int a = 1; a < 127; a++) { Wire.beginTransmission(a); if (Wire.endTransmission() == 0) { Serial.print("found 0x"); Serial.println(a, HEX); } } }\nvoid loop() {}',
      [{ id: 'dev', kind: 'ds3231-rtc', x: 300, y: 0 }, { id: 'v', kind: 'power-3v3', x: 0, y: 300 }, { id: 'g', kind: 'power-gnd', x: 0, y: 340 }],
      [wire('w1', ['b', 'GPIO21'], ['dev', 'SDA']), wire('w2', ['b', 'GPIO22'], ['dev', 'SCL']), wire('w3', ['v', 'OUT'], ['dev', 'VCC']), wire('w4', ['g', 'GND'], ['dev', 'GND'])]);
    expect(out).toContain('found 0x68');
  });
  it('Serial prints', () => {
    expect(run('void setup(){ Serial.begin(9600); Serial.println("hi"); }\nvoid loop(){}').out).toContain('hi');
  });
  it('analogWrite(5, 255) drives G5 high and digitalWrite(13, LOW) drives G13 low', () => {
    const { e } = run('void setup(){ pinMode(5, OUTPUT); analogWrite(5, 255); pinMode(13, OUTPUT); digitalWrite(13, LOW); }\nvoid loop(){}',
      [{ id: 'r1', kind: 'resistor', x: 300, y: 0, props: { resistance: 1000 } }, { id: 'r2', kind: 'resistor', x: 300, y: 40, props: { resistance: 1000 } }, { id: 'g', kind: 'power-gnd', x: 0, y: 340 }],
      [wire('w1', ['b', 'GPIO5'], ['r1', 'A']), wire('w2', ['r1', 'B'], ['g', 'GND']), wire('w3', ['b', 'GPIO13'], ['r2', 'A']), wire('w4', ['r2', 'B'], ['g', 'GND'])]);
    const v = e.getTelemetry().nodeVoltages as Record<string, number>;
    expect(v['b:GPIO5']).toBeGreaterThan(2.5); expect(v['b:GPIO13'] ?? 0).toBeLessThan(0.5);
  });
  // SPI: the Arduino runtime does not implement SPI.transfer on any board (unknownMethod.test.ts), so there is no SPI behaviour to guard; the spi_* pin types are tested above.
});

describe('M5Stack Core supply pins through the solver', () => {
  const v = (pin: string) => {
    const p: any = { format: 'tarboush-project', version: 1, exportedAt: '', name: 'm', activeBoardId: 'b',
      boards: [{ id: 'b', boardKind: KIND, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
      fileGroups: { g: [] }, components: [{ id: 'r', kind: 'resistor', x: 0, y: 0, props: { resistance: 10000 } }],
      wires: [{ id: 'w1', from: { nodeId: 'b', pinId: pin }, to: { nodeId: 'r', pinId: 'A' } }, { id: 'w2', from: { nodeId: 'b', pinId: 'GND' }, to: { nodeId: 'r', pinId: 'B' } }] };
    return solveCircuitElectricalNetwork(p, {}, createSpiceMemory(), 0.02, [], []).nodeVoltages[`b:${pin}`];
  };
  it('3V3 is 3.3 V and the 5V pin (id VIN) is 5 V', () => { expect(v('3V3')).toBeCloseTo(3.3, 1); expect(v('VIN')).toBeCloseTo(5, 1); });
});

describe('saved projects wired to GPIOs that are not on the M-Bus', () => {
  const load = (pins: string[]) => normalizeTcsProject(JSON.parse(JSON.stringify({
    format: 'tarboush-project', version: 1, exportedAt: '', name: 'old', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: KIND, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: '' }] }, components: [{ id: 'l1', kind: 'led-red', x: 0, y: 0 }],
    wires: pins.map((p, i) => ({ id: `w${i}`, from: { nodeId: 'b', pinId: p }, to: { nodeId: 'l1', pinId: 'A' } })),
  })));
  const notes = (r: { diagnostics: string[] }) => r.diagnostics.filter((d) => d.includes('does not have'));
  it('wires on GPIO4, GPIO14, GPIO27, GPIO32, GPIO33 and VN are kept and each is named in English and Arabic', () => {
    const ps = ['GPIO4', 'GPIO14', 'GPIO27', 'GPIO32', 'GPIO33', 'VN'];
    const r = load(ps);
    expect(r.project.wires).toHaveLength(6);
    const n = notes(r);
    expect(n).toHaveLength(6);
    ps.forEach((p, i) => { expect(n[i]).toContain(`"w${i}"`); expect(n[i]).toContain(p); expect(n[i]).toContain('السلك'); });
  });
  it('wires on pins it still has (including VP, VIN, GND2) give no note', () => {
    expect(notes(load(['EN', 'VP', 'GPIO35', 'GPIO34', 'GPIO25', 'GPIO26', 'GPIO13', 'GPIO23', 'GPIO22', 'GPIO21', 'GPIO19', 'GPIO18', 'GPIO5', 'GPIO17', 'GPIO16', 'GPIO2', 'GPIO15', 'GPIO12', 'GPIO0', 'GPIO1', 'GPIO3', 'VIN', 'GND', 'GND2', '3V3']))).toEqual([]);
  });
});

describe('M5Stack Core card', () => {
  const card = () => readFileSync(`${__dirname}/../../docs/validation/boards/${KIND}.md`, 'utf8');
  const ledger = readFileSync(`${__dirname}/../../docs/ledgers/sources.json`, 'utf8');
  it('names the label, the ledgered source and the UNVERIFIED items', () => {
    expect(card()).toContain('`generic-model`');
    expect(card()).toContain('https://docs.m5stack.com/en/core/Basic');
    expect(ledger).toContain('https://docs.m5stack.com/en/core/Basic');
    expect(card()).toMatch(/UNVERIFIED: the on-board LED on GPIO2/);
  });
});
