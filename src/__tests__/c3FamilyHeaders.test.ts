// RISC-V ESP32 boards that shared one ESP32-C3 header. Sources opened 2026-11-27:
//  - ESP32-C3-DevKitM-1 user guide, header tables J1 and J3 (RGB LED on GPIO8; "No previous versions available"):
//    https://docs.espressif.com/projects/esp-dev-kits/en/latest/esp32c3/esp32-c3-devkitm-1/user_guide.html
//  - ESP32-C6-DevKitC-1 user guide, J1 and J3 (16 rows each, row 16 is NC; versions v1.1 and v1.2 share the header):
//    https://docs.espressif.com/projects/esp-dev-kits/en/latest/esp32c6/esp32-c6-devkitc-1/user_guide.html
//  - ESP32-H2-DevKitM-1 user guide, J1 and J3 (RGB LED on GPIO8):
//    https://docs.espressif.com/projects/esp-dev-kits/en/latest/esp32h2/esp32-h2-devkitm-1/user_guide.html
//  - ESP32-C3 SuperMini (Tenstar, V1601 silkscreen) NuttX page, rows "5V G 3.3 4 3 2 1 0" and "5 6 7 8 9 10 20 21", LED GPIO8 active low:
//    https://nuttx.apache.org/docs/latest/platforms/risc-v/esp32c3/boards/esp32c3-supermini/index.html
//  - arduino-esp32 variants esp32c3, esp32c6, esp32h2 pins_arduino.h (TX RX SDA SCL SS MOSI MISO SCK): github.com/espressif/arduino-esp32/blob/master/variants/<variant>/pins_arduino.h
// UNVERIFIED: the SuperMini is not an Espressif board and its pin labels vary by vendor; which drawing side each column sits on.
import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';
import { MCU_CATALOG } from '../catalog/mcuCatalog';
import { normalizeTcsProject } from '../services/exportService';
import { solveCircuitElectricalNetwork, createSpiceMemory } from '../simulation/spiceSolver';
import { SimulationEngine } from '../simulation/simulationEngine';

type Spec = { kind: string; left: string[]; right: string[]; sda: number; scl: number; adc: number; removed: string[]; adcs: Record<number, number>; led: number; ledLow: boolean; urls: string[] };
const SPECS: Spec[] = [
  { kind: 'esp32-c3', adcs: { 0: 0, 1: 1, 2: 2, 3: 3, 4: 4, 5: 10 }, sda: 8, scl: 9, adc: 3, led: 8, ledLow: false, removed: [],
    left: ['GND', '3V3', '3V3', 'G2', 'G3', 'GND', 'RST', 'GND', 'G0', 'G1', 'G10', 'GND', '5V', '5V', 'GND'],
    right: ['GND', 'G21', 'G20', 'GND', 'G9', 'G8', 'GND', 'G7', 'G6', 'G5', 'G4', 'GND', 'G18', 'G19', 'GND'],
    urls: ['https://docs.espressif.com/projects/esp-dev-kits/en/latest/esp32c3/esp32-c3-devkitm-1/user_guide.html', 'https://github.com/espressif/arduino-esp32/blob/master/variants/esp32c3/pins_arduino.h'] },
  { kind: 'esp32-c3-supermini', adcs: { 0: 0, 1: 1, 2: 2, 3: 3, 4: 4, 5: 10 }, sda: 8, scl: 9, adc: 3, led: 8, ledLow: true, removed: ['EN', 'GPIO18', 'GPIO19', 'GND2'],
    left: ['5V', 'GND', '3V3', 'G4', 'G3', 'G2', 'G1', 'G0'], right: ['G5', 'G6', 'G7', 'G8', 'G9', 'G10', 'G20', 'G21'],
    urls: ['https://nuttx.apache.org/docs/latest/platforms/risc-v/esp32c3/boards/esp32c3-supermini/index.html', 'https://github.com/espressif/arduino-esp32/blob/master/variants/nologo_esp32c3_super_mini/pins_arduino.h'] },
  { kind: 'esp32-c6', adcs: { 0: 0, 1: 1, 2: 2, 3: 3, 4: 4, 5: 5, 6: 6 }, sda: 23, scl: 22, adc: 3, led: 8, ledLow: false, removed: [],
    left: ['3V3', 'RST', 'G4', 'G5', 'G6', 'G7', 'G0', 'G1', 'G8', 'G10', 'G11', 'G2', 'G3', '5V', 'GND'],
    right: ['GND', 'G16', 'G17', 'G15', 'G23', 'G22', 'G21', 'G20', 'G19', 'G18', 'G9', 'GND', 'G13', 'G12', 'GND'],
    urls: ['https://docs.espressif.com/projects/esp-dev-kits/en/latest/esp32c6/esp32-c6-devkitc-1/user_guide.html', 'https://github.com/espressif/arduino-esp32/blob/master/variants/esp32c6/pins_arduino.h'] },
  { kind: 'esp32-h2', adcs: { 1: 0, 2: 1, 3: 2, 4: 3, 5: 4 }, sda: 12, scl: 22, adc: 3, led: 8, ledLow: false, removed: ['GPIO6', 'GPIO7', 'GPIO18', 'GPIO19', 'GPIO20', 'GPIO21'],
    left: ['3V3', 'RST', 'G0', 'G1', 'G2', 'G3', 'G13', 'G14', 'G4', 'G5', 'VBAT', 'GND', '5V', 'GND'],
    right: ['GND', 'G24', 'G23', 'G10', 'G11', 'G25', 'G12', 'G8', 'G22', 'GND', 'G9', 'GND', 'G27', 'G26', 'GND'],
    urls: ['https://docs.espressif.com/projects/esp-dev-kits/en/latest/esp32h2/esp32-h2-devkitm-1/user_guide.html', 'https://github.com/espressif/arduino-esp32/blob/master/variants/esp32h2/pins_arduino.h'] },
];
const OLD = ['3V3', 'EN', 'GPIO0', 'GPIO1', 'GPIO2', 'GPIO3', 'GPIO4', 'GPIO5', 'GND', '5V', 'GPIO21', 'GPIO20', 'GPIO10', 'GPIO9', 'GPIO8', 'GPIO7', 'GPIO6', 'GPIO18', 'GPIO19', 'GND2'];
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
  it('SPI pin types follow the variant (SS, MOSI, MISO, SCK) and VBAT is passive', () => {
    const SPI: Record<string, [number, number, number, number]> = {
      'esp32-c3': [7, 6, 5, 4], 'esp32-c3-supermini': [7, 6, 5, 4], 'esp32-c6': [18, 19, 20, 21], 'esp32-h2': [0, 25, 11, 10],
    };
    const t = (n: number) => defOf(s.kind).pins.find((p) => p.gpioNumber === n)?.type;
    const [ss, mosi, miso, sck] = SPI[s.kind];
    expect([t(ss), t(mosi), t(miso), t(sck)]).toEqual([s.kind === 'esp32-h2' ? 'gpio' : 'spi_cs', 'spi_mosi', 'spi_miso', 'spi_sck']);
    const vbat = defOf(s.kind).pins.find((p) => p.id === 'VBAT');
    expect(vbat?.type).toBe(s.kind === 'esp32-h2' ? 'passive' : undefined);
  });
  it('ADC channel numbers of the analog pins follow the vendor tables, and no other pin has one', () => {
    const got: Record<number, number> = {};
    for (const p of defOf(s.kind).pins) if (p.adcChannel !== undefined) got[p.gpioNumber!] = p.adcChannel;
    expect(got).toEqual(s.adcs);
  });
  it('LED GPIO and polarity', () => {
    expect(defOf(s.kind).builtInLedGpio).toBe(s.led);
    expect(!!defOf(s.kind).builtInLedActiveLow).toBe(s.ledLow);
  });
  it('5V pin is a supply and 3V3 is a supply', () => {
    const d = defOf(s.kind).pins;
    expect(d.filter((p) => p.label.startsWith('5V')).every((p) => p.type === 'vcc')).toBe(true);
    expect(d.filter((p) => p.label === '3V3').every((p) => p.type === 'vcc')).toBe(true);
  });
});

describe.each(SPECS)('$kind behaviour that worked on the shared header still works (regression guard)', (s) => {
  it(`analogRead(${s.adc}) reads a pot wired to GPIO${s.adc}`, () => {
    const { out } = run(s.kind, `void setup(){ Serial.begin(9600); delay(30); Serial.println(analogRead(${s.adc})); }\nvoid loop(){}`,
      [{ id: 'pot', kind: 'potentiometer', x: 300, y: 0, props: { position: 0.5 } }],
      [wire('a', ['b', '3V3'], ['pot', 'VCC']), wire('c', ['b', 'GND'], ['pot', 'GND']), wire('d', ['b', `GPIO${s.adc}`], ['pot', 'SIG'])]);
    const v = Number(out.split(/\r?\n/).filter(Boolean)[0]);
    expect(v).toBeGreaterThan(1900); expect(v).toBeLessThan(2200);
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
  it('analogWrite(10, 255) drives GPIO10 high and digitalWrite(0, LOW) drives GPIO0 low', () => {
    const { e } = run(s.kind, 'void setup(){ pinMode(10, OUTPUT); analogWrite(10, 255); pinMode(0, OUTPUT); digitalWrite(0, LOW); }\nvoid loop(){}',
      [{ id: 'r1', kind: 'resistor', x: 300, y: 0, props: { resistance: 1000 } }, { id: 'r2', kind: 'resistor', x: 300, y: 40, props: { resistance: 1000 } }, { id: 'g', kind: 'power-gnd', x: 0, y: 340 }],
      [wire('w1', ['b', 'GPIO10'], ['r1', 'A']), wire('w2', ['r1', 'B'], ['g', 'GND']), wire('w3', ['b', 'GPIO0'], ['r2', 'A']), wire('w4', ['r2', 'B'], ['g', 'GND'])]);
    const v = e.getTelemetry().nodeVoltages as Record<string, number>;
    expect(v['b:GPIO10']).toBeGreaterThan(2.5); expect(v['b:GPIO0'] ?? 0).toBeLessThan(0.5);
  });
  // SPI: the Arduino runtime does not implement SPI.transfer on any board (unknownMethod.test.ts), so there is no SPI behaviour to guard.
});

describe.each(SPECS)('$kind supply pins through the solver', (s) => {
  it('3V3 is 3.3 V and 5V is 5 V', () => {
    const v = (pin: string) => {
      const p: any = { format: 'tarboush-project', version: 1, exportedAt: '', name: 'c', activeBoardId: 'b',
        boards: [{ id: 'b', boardKind: s.kind, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
        fileGroups: { g: [] }, components: [{ id: 'r', kind: 'resistor', x: 0, y: 0, props: { resistance: 10000 } }],
        wires: [{ id: 'w1', from: { nodeId: 'b', pinId: pin }, to: { nodeId: 'r', pinId: 'A' } }, { id: 'w2', from: { nodeId: 'b', pinId: 'GND' }, to: { nodeId: 'r', pinId: 'B' } }] };
      return solveCircuitElectricalNetwork(p, {}, createSpiceMemory(), 0.02, [], []).nodeVoltages[`b:${pin}`];
    };
    expect(v('3V3')).toBeCloseTo(3.3, 1);
    expect(v('5V')).toBeCloseTo(5, 1);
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

describe('C3 family cards', () => {
  const ledger = readFileSync(`${__dirname}/../../docs/ledgers/sources.json`, 'utf8');
  it.each(SPECS)('$kind card exists, is labelled and its sources are in the ledger', (s) => {
    const card = readFileSync(`${__dirname}/../../docs/validation/boards/${s.kind}.md`, 'utf8');
    expect(card).toContain('`generic-model`');
    for (const u of s.urls) { expect(card).toContain(u); expect(ledger).toContain(u); }
  });
  it('the SuperMini card says it is not an Espressif board and names the UNVERIFIED items', () => {
    expect(readFileSync(`${__dirname}/../../docs/validation/boards/esp32-c3-supermini.md`, 'utf8')).toMatch(/UNVERIFIED: pin labels vary by vendor/);
  });
});
