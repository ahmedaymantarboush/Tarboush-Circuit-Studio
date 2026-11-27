// NodeMCU DevKit v1.0 header against the official schematic NODEMCU_DEVKIT_V1.0.PDF (nodemcu/nodemcu-devkit-v1.0), opened 2026-11-27.
// The cover page reads ver 1.0 25/01/2015; the title blocks on pages 5 and 7 read ver 0.9 20/11/2014 (the pages used here).
//   https://github.com/nodemcu/nodemcu-devkit-v1.0/raw/master/NODEMCU_DEVKIT_V1.0.PDF
// Page 5 "IO CONN": J1 pins 1..15 and J2 pins 1..15 (THT_Male_P_1x15 each); page 2 ESP-12 pin names; page 7 ADC divider R13 220k / R14 100k.
// UNVERIFIED: the schematic does not print GPIO numbers for the flash pins SD_D1, SD_CMD, SD_D0, SD_CLK (shown as SPI_INT, SPI_MOSI, SPI_MISO, SPI_CLK), so they are passive here.
// UNVERIFIED: which edge of a real board J1 and J2 sit on. J1 is the left column here, J2 the right.
import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';
import { MCU_CATALOG } from '../catalog/mcuCatalog';
import { SimulationEngine } from '../simulation/simulationEngine';
import { solveCircuitElectricalNetwork, createSpiceMemory } from '../simulation/spiceSolver';

const KIND = 'esp8266-nodemcu';
const def = MCU_CATALOG.find((b) => b.kind === KIND)! as any;
const col = (s: 'left' | 'right') => def.pins.filter((p: any) => p.side === s).sort((a: any, b: any) => a.offset - b.offset);
const wire = (id: string, a: [string, string], c: [string, string]) => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: c[0], pinId: c[1] } });
function run(code: string, comps: any[] = [], wires: any[] = []) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: KIND, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 9600, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: code }] }, components: comps, wires } as any);
  for (let i = 0; i < 25; i++) e.step(20);
  return { out: Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '', e };
}

const J1 = ['A0', 'ADC', 'RSV', 'GPIO10', 'GPIO9', 'SD1', 'CMD', 'SD0', 'CLK', 'GND', '3V3', 'EN', 'RST', 'GND2', 'VIN'];
const J2 = ['GPIO16', 'GPIO5', 'GPIO4', 'GPIO0', 'GPIO2', '3V3_2', 'GND3', 'GPIO14', 'GPIO12', 'GPIO13', 'GPIO15', 'GPIO3', 'GPIO1', 'GND4', '3V3_3'];

describe('NodeMCU DevKit v1.0 header (schematic page 5, J1 and J2)', () => {
  it('J1 pins 1 to 15: A0, ADC, RESV, GPIO10, GPIO9, SD_D1, SD_CMD, SD_D0, SD_CLK, GND, 3V3, EN, nRST, GND, 5V', () => {
    expect(col('left').map((p: any) => p.id)).toEqual(J1);
  });
  it('J2 pins 1 to 15: D0..D4 (GPIO16 5 4 0 2), 3V3, GND, D5..D8 (GPIO14 12 13 15), D9 RX GPIO3, D10 TX GPIO1, GND, 3V3', () => {
    expect(col('right').map((p: any) => p.id)).toEqual(J2);
  });
  it('30 pins, and every id from before this card still exists (saved wires stay connected)', () => {
    expect(def.pins).toHaveLength(30);
    const ids = def.pins.map((p: any) => p.id);
    for (const old of ['A0', 'RSV', 'GND', 'GPIO10', 'GPIO9', 'EN', 'RST', '3V3', 'VIN', 'GPIO16', 'GPIO5', 'GPIO4', 'GPIO0', 'GPIO2', 'GPIO14', 'GPIO12', 'GPIO13', 'GPIO15', 'GPIO3', 'GPIO1']) expect(ids).toContain(old);
    expect(new Set(ids).size).toBe(30);
  });
  it('D labels on the J2 and J1 GPIO pins follow the schematic (D0..D10, D11 on GPIO9, D12 on GPIO10)', () => {
    const lab = (id: string) => def.pins.find((p: any) => p.id === id).label;
    const want: Record<string, string> = { GPIO16: 'D0', GPIO5: 'D1', GPIO4: 'D2', GPIO0: 'D3', GPIO2: 'D4', GPIO14: 'D5', GPIO12: 'D6', GPIO13: 'D7', GPIO15: 'D8', GPIO3: 'D9', GPIO1: 'D10', GPIO9: 'D11', GPIO10: 'D12' };
    for (const [id, d] of Object.entries(want)) expect(lab(id), id).toMatch(new RegExp(`(^|[ /])${d}([ /]|$)`));
  });
  it('GPIO numbers match the ESP-12 net names on the schematic', () => {
    const g = (id: string) => def.pins.find((p: any) => p.id === id).gpioNumber;
    expect(['GPIO16', 'GPIO5', 'GPIO4', 'GPIO0', 'GPIO2', 'GPIO14', 'GPIO12', 'GPIO13', 'GPIO15', 'GPIO3', 'GPIO1', 'GPIO9', 'GPIO10'].map(g)).toEqual([16, 5, 4, 0, 2, 14, 12, 13, 15, 3, 1, 9, 10]);
  });
  it('bus pin types: D1 SCL, D2 SDA, D5 SCK, D6 MISO, D7 MOSI, D8 CS, RX, TX', () => {
    const t = (id: string) => def.pins.find((p: any) => p.id === id).type;
    expect(['GPIO5', 'GPIO4', 'GPIO14', 'GPIO12', 'GPIO13', 'GPIO15', 'GPIO3', 'GPIO1'].map(t)).toEqual(['i2c_scl', 'i2c_sda', 'spi_sck', 'spi_miso', 'spi_mosi', 'spi_cs', 'uart_rx', 'uart_tx']);
  });
  it('the four flash pins and the raw ADC pin are passive (no gpio number)', () => {
    for (const id of ['SD1', 'CMD', 'SD0', 'CLK', 'ADC', 'RSV']) {
      const p = def.pins.find((x: any) => x.id === id);
      expect(p.type, id).toBe('passive');
      expect(p.gpioNumber, id).toBeUndefined();
    }
  });
  it('supplies: 3V3 on J1 11, J2 6 and J2 15 (vcc); 5V on VIN; four grounds', () => {
    const t = (id: string) => def.pins.find((p: any) => p.id === id).type;
    expect(['3V3', '3V3_2', '3V3_3', 'VIN'].map(t)).toEqual(['vcc', 'vcc', 'vcc', 'vcc']);
    expect(def.pins.filter((p: any) => p.type === 'gnd').map((p: any) => p.id)).toEqual(['GND', 'GND2', 'GND3', 'GND4']);
    expect(def.pins.find((p: any) => p.id === 'VIN').label).toContain('5V');
  });
  it('A0 is the analog input (ADC index 0, gpio 17), the only pin with an ADC channel', () => {
    const a = def.pins.find((p: any) => p.id === 'A0');
    expect([a.type, a.adcChannel, a.gpioNumber]).toEqual(['adc', 0, 17]);
    expect(def.pins.filter((p: any) => p.adcChannel !== undefined).map((p: any) => p.id)).toEqual(['A0']);
  });
  it('GPIO0 and GPIO2 carry a boot strapping note (schematic page 2: GPIO0 high run, low flash; GPIO2 must be high at boot)', () => {
    const n = (id: string) => String(def.pins.find((p: any) => p.id === id).strappingNote ?? '');
    expect(n('GPIO0')).toMatch(/strapping/i);
    expect(n('GPIO2')).toMatch(/strapping/i);
    expect(n('GPIO15')).toMatch(/LOW/);
  });
  it('the on-board LED stays on GPIO2 (schematic: GPIO2 / TXD1 pin D4)', () => {
    expect(def.builtInLedGpio).toBe(2);
  });
});

describe('NodeMCU behaviour before and after the layout change (regression guard)', () => {
  it('analogRead(A0) reads a pot wired to A0', () => {
    const { out } = run('void setup(){ Serial.begin(9600); delay(30); Serial.println(analogRead(A0)); }\nvoid loop(){}',
      [{ id: 'pot', kind: 'potentiometer', x: 300, y: 0, props: { position: 0.5 } }],
      [wire('a', ['b', '3V3'], ['pot', 'VCC']), wire('c', ['b', 'GND'], ['pot', 'GND']), wire('d', ['b', 'A0'], ['pot', 'SIG'])]);
    const v = Number(out.split(/\r?\n/).filter(Boolean)[0]);
    expect(v).toBe(527); // changed from 505..518: R13/R14 divider and 1.0 V ADC range modelled (nodemcuAdcDivider.test.ts)
  });
  it('an I2C scan finds a DS3231 on GPIO4 (SDA) / GPIO5 (SCL)', () => {
    const { out } = run('#include <Wire.h>\nvoid setup() { Serial.begin(9600); Wire.begin(); for (int a = 1; a < 127; a++) { Wire.beginTransmission(a); if (Wire.endTransmission() == 0) { Serial.print("found 0x"); Serial.println(a, HEX); } } }\nvoid loop(){}',
      [{ id: 'dev', kind: 'ds3231-rtc', x: 300, y: 0 }, { id: 'v', kind: 'power-3v3', x: 0, y: 300 }, { id: 'g', kind: 'power-gnd', x: 0, y: 340 }],
      [wire('w1', ['b', 'GPIO4'], ['dev', 'SDA']), wire('w2', ['b', 'GPIO5'], ['dev', 'SCL']), wire('w3', ['v', 'OUT'], ['dev', 'VCC']), wire('w4', ['g', 'GND'], ['dev', 'GND'])]);
    expect(out).toContain('found 0x68');
  });
  it('Serial prints (UART on TX/RX)', () => {
    expect(run('void setup(){ Serial.begin(9600); Serial.println("hi"); }\nvoid loop(){}').out).toContain('hi');
  });
  it('analogWrite(5, 1023) drives GPIO5 high and digitalWrite(4, LOW) drives GPIO4 low (PWM and digital)', () => {
    const { e } = run('void setup(){ pinMode(5, OUTPUT); analogWrite(5, 1023); pinMode(4, OUTPUT); digitalWrite(4, LOW); }\nvoid loop(){}',
      [{ id: 'r1', kind: 'resistor', x: 300, y: 0, props: { resistance: 1000 } }, { id: 'r2', kind: 'resistor', x: 300, y: 40, props: { resistance: 1000 } }, { id: 'g', kind: 'power-gnd', x: 0, y: 340 }],
      [wire('w1', ['b', 'GPIO5'], ['r1', 'A']), wire('w2', ['r1', 'B'], ['g', 'GND']), wire('w3', ['b', 'GPIO4'], ['r2', 'A']), wire('w4', ['r2', 'B'], ['g', 'GND'])]);
    const v = e.getTelemetry().nodeVoltages as Record<string, number>;
    expect(v['b:GPIO5']).toBeGreaterThan(2.5); expect(v['b:GPIO4'] ?? 0).toBeLessThan(0.5);
  });
  // SPI: the Arduino runtime does not implement SPI.transfer on any board (unknownMethod.test.ts), so there is no SPI behaviour to compare; the spi_* pin types are checked above.
});

describe('NodeMCU supply pins through the solver', () => {
  const v = (pin: string, gnd = 'GND') => {
    const p: any = { format: 'tarboush-project', version: 1, exportedAt: '', name: 'n', activeBoardId: 'b',
      boards: [{ id: 'b', boardKind: KIND, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
      fileGroups: { g: [] }, components: [{ id: 'r', kind: 'resistor', x: 0, y: 0, props: { resistance: 10000 } }],
      wires: [{ id: 'w1', from: { nodeId: 'b', pinId: pin }, to: { nodeId: 'r', pinId: 'A' } }, { id: 'w2', from: { nodeId: 'b', pinId: gnd }, to: { nodeId: 'r', pinId: 'B' } }] };
    return solveCircuitElectricalNetwork(p, {}, createSpiceMemory(), 0.02, [], []).nodeVoltages[`b:${pin}`];
  };
  it('3V3 pins are 3.3 V and VIN (5V) is 5 V, with the load returned to any of the four GND pins', () => {
    expect(v('3V3')).toBeCloseTo(3.3, 1);
    expect(v('3V3_2')).toBeCloseTo(3.3, 1);
    expect(v('3V3_3')).toBeCloseTo(3.3, 1);
    expect(v('VIN')).toBeCloseTo(5, 1);
    for (const g of ['GND2', 'GND3', 'GND4']) expect(v('3V3', g), g).toBeCloseTo(3.3, 1);
  });
});

describe('NodeMCU card', () => {
  const card = readFileSync(`${__dirname}/../../docs/validation/boards/esp8266-nodemcu.md`, 'utf8');
  const ledger = readFileSync(`${__dirname}/../../docs/ledgers/sources.json`, 'utf8');
  it('has the sections, label, source in card and ledger, and the UNVERIFIED items', () => {
    for (const h of ['## Part', '## Accuracy label', '## Sources', '## Model', '## Test cases', '## Known limits', '## Status']) expect(card).toContain(h);
    expect(card).toContain('`generic-model`');
    const u = 'https://github.com/nodemcu/nodemcu-devkit-v1.0/raw/master/NODEMCU_DEVKIT_V1.0.PDF';
    expect(card).toContain(u);
    expect(ledger).toContain(u);
    expect(card).toMatch(/UNVERIFIED/);
    expect(card).toMatch(/220k|220 k/);
    expect(card).toContain('Windows and macOS are unverified');
  });
});
