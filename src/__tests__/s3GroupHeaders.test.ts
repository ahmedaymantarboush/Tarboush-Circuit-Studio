// ESP32-S2 Saola-1 and M5Stack Cardputer-Adv shared the ESP32-S3 DevKitC header. Sources opened 2026-11-27:
//  - ESP32-S2-Saola-1 user guide (v1.2 page; "first revision of this board"), tables J2 and J3 (21 rows each, RGB LED on GPIO18):
//    https://docs.espressif.com/projects/esp-dev-kits/en/latest/esp32s2/esp32-s2-saola-1/user_guide_v1.2.html
//  - M5Stack Cardputer-Adv docs, PinMap: EXT 2.54-14P and HY2.0-4P (G1, G2):
//    https://docs.m5stack.com/en/core/Cardputer-Adv
//  - arduino-esp32 esp32s2 variant (TX 43, RX 44, SDA 8, SCL 9, SS 34, MOSI 35, MISO 37, SCK 36, RGB LED 18):
//    https://github.com/espressif/arduino-esp32/blob/master/variants/esp32s2/pins_arduino.h
// UNVERIFIED: Cardputer-Adv on-board LED GPIO (the page lists only the RGB LED behind G38); which drawing side each column is on.
import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';
import { MCU_CATALOG } from '../catalog/mcuCatalog';
import { normalizeTcsProject } from '../services/exportService';
import { solveCircuitElectricalNetwork, createSpiceMemory } from '../simulation/spiceSolver';
import { SimulationEngine } from '../simulation/simulationEngine';

type Spec = { kind: string; left: string[]; right: string[]; sda: number; scl: number; adcPin: number; supply: string; removed: string[]; led: number; urls: string[]; spi: [number, number, number, number]; pwm: number; low: number; supplies: [string, number][]; adcs: Record<number, number>; inputOnly: number[]; labels?: string[]; potPos: number; adcLo: number; adcHi: number };
const SPECS: Spec[] = [
  { kind: 'esp32-s2', adcs: { 1: 0, 2: 1, 3: 2, 4: 3, 5: 4, 6: 5, 7: 6, 8: 7, 9: 8, 10: 9, 11: 10, 12: 11, 13: 12, 14: 13, 15: 14, 16: 15, 17: 16, 18: 17, 19: 18, 20: 19 }, inputOnly: [46], sda: 8, scl: 9, adcPin: 1, supply: '3V3', led: 18, spi: [34, 35, 37, 36], pwm: 10, low: 0, supplies: [['3V3', 3.3], ['5V', 5]], potPos: 0.5, adcLo: 3900, adcHi: 4300, removed: ['3V3_2', 'GPIO48', 'GPIO47', 'GND3', 'GND4'],
    left: ['3V3', 'G0', 'G1', 'G2', 'G3', 'G4', 'G5', 'G6', 'G7', 'G8', 'G9', 'G10', 'G11', 'G12', 'G13', 'G14', 'G15', 'G16', 'G17', '5V', 'GND'],
    right: ['GND', 'RST', 'G46', 'G45', 'G44', 'G43', 'G42', 'G41', 'G40', 'G39', 'G38', 'G37', 'G36', 'G35', 'G34', 'G33', 'G26', 'G21', 'G20', 'G19', 'G18'],
    urls: ['https://docs.espressif.com/projects/esp-dev-kits/en/latest/esp32s2/esp32-s2-saola-1/user_guide_v1.2.html', 'https://github.com/espressif/arduino-esp32/blob/master/variants/esp32s2/pins_arduino.h'] },
  { kind: 'm5stack-cardputer', adcs: { 1: 0, 2: 1, 3: 2, 4: 3, 5: 4, 6: 5 }, inputOnly: [], labels: ['G3/RESET', 'G4/INT', 'G6/BUSY', 'G40/SCK', 'G14/MOSI', 'G39/MISO', 'G5/CS', 'G1/PORT', '5VIN', 'GND', '5VOUT', 'G8/SDA', 'G9/SCL', 'G13/TX', 'G15/RX', 'G2/PORT'], sda: 8, scl: 9, adcPin: 4, supply: '5V', led: 21, spi: [5, 14, 39, 40], pwm: 13, low: 15, supplies: [['5V', 5], ['5VOUT', 5]], potPos: 0.2, adcLo: 1100, adcHi: 1400, removed: ['3V3', '3V3_2', 'RST', 'GPIO7', 'GPIO16', 'GPIO17', 'GPIO18', 'GPIO46', 'GPIO10', 'GPIO11', 'GPIO12', 'GND2', 'TX', 'RX', 'GPIO42', 'GPIO41', 'GPIO38', 'GPIO37', 'GPIO36', 'GPIO35', 'GPIO0', 'GPIO45', 'GPIO48', 'GPIO47', 'GPIO21', 'GPIO20', 'GPIO19', 'GND3', 'GND4'],
    left: ['G3', 'G4', 'G6', 'G40', 'G14', 'G39', 'G5', 'G1'],
    right: ['5VIN', 'GND', '5VOUT', 'G8', 'G9', 'G13', 'G15', 'G2'],
    urls: ['https://docs.m5stack.com/en/core/Cardputer-Adv'] },
];
const OLD = ['3V3', '3V3_2', 'RST', 'GPIO4', 'GPIO5', 'GPIO6', 'GPIO7', 'GPIO15', 'GPIO16', 'GPIO17', 'GPIO18', 'GPIO8', 'GPIO3', 'GPIO46', 'GPIO9', 'GPIO10', 'GPIO11', 'GPIO12', 'GPIO13', 'GPIO14', '5V', 'GND', 'GND2', 'TX', 'RX', 'GPIO1', 'GPIO2', 'GPIO42', 'GPIO41', 'GPIO40', 'GPIO39', 'GPIO38', 'GPIO37', 'GPIO36', 'GPIO35', 'GPIO0', 'GPIO45', 'GPIO48', 'GPIO47', 'GPIO21', 'GPIO20', 'GPIO19', 'GND3', 'GND4'];
const defOf = (k: string) => MCU_CATALOG.find((b) => b.kind === k)!;
const col = (k: string, s: 'left' | 'right') => defOf(k).pins.filter((p) => p.side === s).sort((a, b) => a.offset - b.offset);
const nm = (p: any) => (p.gpioNumber !== undefined ? `G${p.gpioNumber}` : p.type === 'gnd' ? 'GND' : p.label.split(/[ /]/)[0]);
const wire = (id: string, a: [string, string], c: [string, string]) => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: c[0], pinId: c[1] } });
function run(kind: string, code: string, comps: any[] = [], wires: any[] = []) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: kind, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 9600, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: code }] }, components: comps, wires } as any);
  for (let i = 0; i < 25; i++) e.step(20);
  return { out: Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '', e };
}

describe.each(SPECS)('$kind header follows the vendor tables', (s) => {
  it('left column in order', () => { expect(col(s.kind, 'left').map(nm)).toEqual(s.left); });
  it('right column in order', () => { expect(col(s.kind, 'right').map(nm)).toEqual(s.right); });
  it('ids are unique and the pin count is the two columns together', () => {
    const ids = defOf(s.kind).pins.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toHaveLength(s.left.length + s.right.length);
  });
  it('I2C, UART and SPI pin types follow the arduino-esp32 variant (SDA, SCL on the header)', () => {
    const t = (n: number) => defOf(s.kind).pins.find((p) => p.gpioNumber === n)?.type;
    expect([t(s.sda), t(s.scl)]).toEqual(['i2c_sda', 'i2c_scl']);
  });
  it('SPI pin types follow the variant or the EXT table (SS, MOSI, MISO, SCK)', () => {
    const t = (n: number) => defOf(s.kind).pins.find((p) => p.gpioNumber === n)?.type;
    expect(s.spi.map(t)).toEqual(['spi_cs', 'spi_mosi', 'spi_miso', 'spi_sck']);
  });
  it('ADC channel numbers (Arduino analog index, GPIO minus 1 on the S2 and S3) match the variant, and no other pin has one', () => {
    const got: Record<number, number> = {};
    for (const p of defOf(s.kind).pins) if (p.adcChannel !== undefined) got[p.gpioNumber!] = p.adcChannel;
    expect(got).toEqual(s.adcs);
  });
  it('input-only pins are exactly the ones the vendor table marks as input', () => {
    expect(defOf(s.kind).pins.filter((p) => p.inputOnly).map((p) => p.gpioNumber)).toEqual(s.inputOnly);
  });
  it('pin labels follow the vendor table names', () => {
    if (!s.labels) return;
    const pins = defOf(s.kind).pins;
    expect([...pins.filter((p) => p.side === 'left'), ...pins.filter((p) => p.side === 'right')].sort((a, b) => (a.side === b.side ? a.offset - b.offset : a.side === 'left' ? -1 : 1)).map((p) => p.label)).toEqual(s.labels);
  });
  it('LED GPIO and polarity', () => {
    expect(defOf(s.kind).builtInLedGpio).toBe(s.led);
  });
  it('supply pins are supplies', () => {
    const d = defOf(s.kind).pins;
    expect(s.supplies.every(([id]) => d.find((p) => p.id === id)?.type === 'vcc')).toBe(true);
  });
});

describe.each(SPECS)('$kind behaviour that worked on the shared header still works (regression guard)', (s) => {
  it(`analogRead(${s.adcPin}) reads a pot wired to GPIO${s.adcPin}`, () => {
    const { out } = run(s.kind, `void setup(){ Serial.begin(9600); delay(30); Serial.println(analogRead(${s.adcPin})); }\nvoid loop(){}`,
      [{ id: 'pot', kind: 'potentiometer', x: 300, y: 0, props: { position: s.potPos } }],
      [wire('a', ['b', s.supply], ['pot', 'VCC']), wire('c', ['b', 'GND'], ['pot', 'GND']), wire('d', ['b', `GPIO${s.adcPin}`], ['pot', 'SIG'])]);
    const v = Number(out.split(/\r?\n/).filter(Boolean)[0]);
    expect(v).toBeGreaterThan(s.adcLo); expect(v).toBeLessThan(s.adcHi);
  });
  it('an I2C scan finds a DS3231 on the variant default SDA and SCL', () => {
    const { out } = run(s.kind, '#include <Wire.h>\nvoid setup() { Serial.begin(9600); Wire.begin(); for (int a = 1; a < 127; a++) { Wire.beginTransmission(a); if (Wire.endTransmission() == 0) { Serial.print("found 0x"); Serial.println(a, HEX); } } }\nvoid loop() {}',
      [{ id: 'dev', kind: 'ds3231-rtc', x: 300, y: 0 }, { id: 'v', kind: 'power-3v3', x: 0, y: 300 }, { id: 'g', kind: 'power-gnd', x: 0, y: 340 }],
      [wire('w1', ['b', `GPIO${s.sda}`], ['dev', 'SDA']), wire('w2', ['b', `GPIO${s.scl}`], ['dev', 'SCL']), wire('w3', ['v', 'OUT'], ['dev', 'VCC']), wire('w4', ['g', 'GND'], ['dev', 'GND'])]);
    expect(out).toContain('found 0x68');
  });
  it('Serial prints', () => {
    expect(run(s.kind, 'void setup(){ Serial.begin(9600); Serial.println("hi"); }\nvoid loop(){}').out).toContain('hi');
  });
  it('analogWrite on the PWM pin drives it high and digitalWrite LOW on the other pin drives it low', () => {
    const { e } = run(s.kind, `void setup(){ pinMode(${s.pwm}, OUTPUT); analogWrite(${s.pwm}, 255); pinMode(${s.low}, OUTPUT); digitalWrite(${s.low}, LOW); }\nvoid loop(){}`,
      [{ id: 'r1', kind: 'resistor', x: 300, y: 0, props: { resistance: 1000 } }, { id: 'r2', kind: 'resistor', x: 300, y: 40, props: { resistance: 1000 } }, { id: 'g', kind: 'power-gnd', x: 0, y: 340 }],
      [wire('w1', ['b', `GPIO${s.pwm}`], ['r1', 'A']), wire('w2', ['r1', 'B'], ['g', 'GND']), wire('w3', ['b', `GPIO${s.low}`], ['r2', 'A']), wire('w4', ['r2', 'B'], ['g', 'GND'])]);
    const v = e.getTelemetry().nodeVoltages as Record<string, number>;
    expect(v[`b:GPIO${s.pwm}`]).toBeGreaterThan(2.5); expect(v[`b:GPIO${s.low}`] ?? 0).toBeLessThan(0.5);
  });
  // SPI: the Arduino runtime does not implement SPI.transfer on any board (unknownMethod.test.ts), so there is no SPI behaviour to guard.
});

describe.each(SPECS)('$kind supply pins through the solver', (s) => {
  it('each supply pin carries its voltage', () => {
    const v = (pin: string) => {
      const p: any = { format: 'tarboush-project', version: 1, exportedAt: '', name: 'c', activeBoardId: 'b',
        boards: [{ id: 'b', boardKind: s.kind, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
        fileGroups: { g: [] }, components: [{ id: 'r', kind: 'resistor', x: 0, y: 0, props: { resistance: 10000 } }],
        wires: [{ id: 'w1', from: { nodeId: 'b', pinId: pin }, to: { nodeId: 'r', pinId: 'A' } }, { id: 'w2', from: { nodeId: 'b', pinId: 'GND' }, to: { nodeId: 'r', pinId: 'B' } }] };
      return solveCircuitElectricalNetwork(p, {}, createSpiceMemory(), 0.02, [], []).nodeVoltages[`b:${pin}`];
    };
    for (const [pin, volts] of s.supplies) expect(v(pin)).toBeCloseTo(volts, 1);
  });
});

describe.each(SPECS)('$kind saved projects from the shared header', (s) => {
  const load = (pins: string[]) => normalizeTcsProject(JSON.parse(JSON.stringify({
    format: 'tarboush-project', version: 1, exportedAt: '', name: 'old', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: s.kind, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: '' }] }, components: [{ id: 'l1', kind: 'led-red', x: 0, y: 0 }],
    wires: pins.map((p, i) => ({ id: `w${i}`, from: { nodeId: 'b', pinId: p }, to: { nodeId: 'l1', pinId: 'A' } })),
  })));
  const notes = (r: { diagnostics: string[] }) => r.diagnostics.filter((d) => d.includes('does not have'));
  it('wires on pins the board lacks are kept and named in English and Arabic; wires on pins it has give no note', () => {
    const r = load(OLD);
    expect(r.project.wires).toHaveLength(OLD.length);
    const n = notes(r);
    expect(n).toHaveLength(s.removed.length);
    for (const p of s.removed) { const i = OLD.indexOf(p); const m = n.find((x) => x.includes(`"w${i}"`))!; expect(m).toContain(p); expect(m).toContain('السلك'); }
  });
});

describe('S3 group cards', () => {
  const ledger = readFileSync(`${__dirname}/../../docs/ledgers/sources.json`, 'utf8');
  it.each(SPECS)('$kind card exists, is labelled and its sources are in the ledger', (s) => {
    const card = readFileSync(`${__dirname}/../../docs/validation/boards/${s.kind}.md`, 'utf8');
    expect(card).toContain('`generic-model`');
    for (const u of s.urls) { expect(card).toContain(u); expect(ledger).toContain(u); }
  });
  it('the Cardputer card names the UNVERIFIED items', () => {
    expect(readFileSync(`${__dirname}/../../docs/validation/boards/m5stack-cardputer.md`, 'utf8')).toMatch(/UNVERIFIED: the on-board LED GPIO/);
  });
});
