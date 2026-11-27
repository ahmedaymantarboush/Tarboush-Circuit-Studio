// WEMOS LOLIN32 boards. Sources opened 2026-11-27:
//  - LOLIN32 v1.0.0 schematic https://mischianti.org/wp-content/uploads/2023/11/schematic_wemos_lolin32_v1.0.0.pdf (rendered, headers P2 1x16 and P3 1x20, LED2 on IO5 to 3V3),
//    wiki page https://web.archive.org/web/20181114100348/wiki.wemos.cc/products:lolin32:lolin32 (26 digital IO, 12 analog inputs, 4 MB flash).
//  - LOLIN32 Lite wiki page https://web.archive.org/web/20181114100401/https:/wiki.wemos.cc/products:lolin32:lolin32_lite (19 digital IO, 6 analog), arduino-esp32 variant
//    https://github.com/espressif/arduino-esp32/blob/master/variants/lolin32-lite/pins_arduino.h (LED_BUILTIN 22, SDA 19, SCL 23, SS 5, MOSI 23, MISO 19, SCK 18, TX 1, RX 3).
// UNVERIFIED: the Lite pin set and header order (third-party list https://www.espboards.dev/esp32/lolin32-lite/, no vendor schematic found).
// Both boards used the generic ESP32 DevKit header.
import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';
import { MCU_CATALOG } from '../catalog/mcuCatalog';
import { normalizeTcsProject } from '../services/exportService';
import { solveCircuitElectricalNetwork, createSpiceMemory } from '../simulation/spiceSolver';
import { SimulationEngine } from '../simulation/simulationEngine';

const V1 = 'wemos-lolin32-v1';
const LITE = 'wemos-lolin32';
const def = (k: string) => MCU_CATALOG.find((b) => b.kind === k)!;
const col = (k: string, s: 'left' | 'right') => def(k).pins.filter((p) => p.side === s).sort((a, b) => a.offset - b.offset);
const names = (k: string, s: 'left' | 'right') => col(k, s).map((p) => (p.gpioNumber !== undefined ? `G${p.gpioNumber}` : p.type === 'gnd' ? 'GND' : p.type === 'vcc' ? p.label : p.id));
const wire = (id: string, a: [string, string], c: [string, string]) => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: c[0], pinId: c[1] } });
function run(kind: string, code: string, comps: any[] = [], wires: any[] = []) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: kind, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 9600, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: code }] }, components: comps, wires } as any);
  for (let i = 0; i < 25; i++) e.step(20);
  return { out: Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '', e };
}

describe('LOLIN32 v1.0.0 headers (schematic P2 and P3)', () => {
  it('P2 (left): 3V3 EN VP VN 32 33 34 35 25 26 27 14 12 13 5V GND', () => {
    expect(names(V1, 'left')).toEqual(['3V3', 'EN', 'G36', 'G39', 'G32', 'G33', 'G34', 'G35', 'G25', 'G26', 'G27', 'G14', 'G12', 'G13', '5V', 'GND']);
    expect(col(V1, 'left')[1].id).toBe('EN');
  });
  it('P3 (right): GND TX0 RX0 3V3 22 21 GND GND 19 23 18 5 3V3 17 16 4 0 GND 2 15', () => {
    expect(names(V1, 'right')).toEqual(['GND', 'G1', 'G3', '3V3', 'G22', 'G21', 'GND', 'GND', 'G19', 'G23', 'G18', 'G5', '3V3', 'G17', 'G16', 'G4', 'G0', 'GND', 'G2', 'G15']);
  });
  it('26 digital IO as the wiki says: 16 + 20 pins minus 3V3 x3, GND x5, EN, 5V; the 5V pin has the id VIN', () => {
    expect(def(V1).pins).toHaveLength(36);
    expect(def(V1).pins.filter((p) => p.gpioNumber !== undefined)).toHaveLength(26);
    expect(def(V1).pins.find((p) => p.label === '5V')!.id).toBe('VIN');
  });
  it('LED is on GPIO5 and lights when LOW', () => {
    expect(def(V1).builtInLedGpio).toBe(5);
    expect(def(V1).builtInLedActiveLow).toBe(true);
  });
  it('pin ids are unique', () => {
    const ids = def(V1).pins.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('LOLIN32 Lite (kind wemos-lolin32 keeps the id) is labelled UNVERIFIED and follows the arduino-esp32 variant', () => {
  it('LED is GPIO22, I2C SDA 19 and SCL 23, SPI SCK 18 and CS 5', () => {
    const t = (g: number) => def(LITE).pins.find((p) => p.gpioNumber === g)!.type;
    expect(def(LITE).builtInLedGpio).toBe(22);
    expect([t(19), t(23), t(18), t(5)]).toEqual(['i2c_sda', 'i2c_scl', 'spi_sck', 'spi_cs']);
  });
  it('the pin set is the third-party list, with no GPIO21, 1, 3, VIN or 5V pin, and it says UNVERIFIED in the specs', () => {
    const ids = def(LITE).pins.map((p) => p.id);
    for (const bad of ['GPIO21', 'GPIO1', 'GPIO3', 'VIN']) expect(ids).not.toContain(bad);
    expect(def(LITE).pins).toHaveLength(26);
    expect(String((def(LITE).specs as Record<string, string>)['Pinout source'])).toMatch(/^UNVERIFIED/);
  });
});

describe.each([V1, LITE])('%s behaviour that worked on the generic header still works (regression guard)', (k) => {
  const sda = k === V1 ? 'GPIO21' : 'GPIO19';
  const scl = k === V1 ? 'GPIO22' : 'GPIO23';
  it('analogRead(34) reads a pot wired to GPIO34', () => {
    const { out } = run(k, 'void setup(){ Serial.begin(9600); delay(30); Serial.println(analogRead(34)); }\nvoid loop(){}',
      [{ id: 'pot', kind: 'potentiometer', x: 300, y: 0, props: { position: 0.5 } }],
      [wire('a', ['b', '3V3'], ['pot', 'VCC']), wire('c', ['b', 'GND'], ['pot', 'GND']), wire('d', ['b', 'GPIO34'], ['pot', 'SIG'])]);
    const v = Number(out.split(/\r?\n/).filter(Boolean)[0]);
    expect(v).toBeGreaterThan(1900); expect(v).toBeLessThan(2200);
  });
  it('an I2C scan finds a DS3231 on the default I2C pins', () => {
    const { out } = run(k, '#include <Wire.h>\nvoid setup() { Serial.begin(9600); Wire.begin(); for (int a = 1; a < 127; a++) { Wire.beginTransmission(a); if (Wire.endTransmission() == 0) { Serial.print("found 0x"); Serial.println(a, HEX); } } }\nvoid loop() {}',
      [{ id: 'dev', kind: 'ds3231-rtc', x: 300, y: 0 }, { id: 'v', kind: 'power-3v3', x: 0, y: 300 }, { id: 'g', kind: 'power-gnd', x: 0, y: 340 }],
      [wire('w1', ['b', sda], ['dev', 'SDA']), wire('w2', ['b', scl], ['dev', 'SCL']), wire('w3', ['v', 'OUT'], ['dev', 'VCC']), wire('w4', ['g', 'GND'], ['dev', 'GND'])]);
    expect(out).toContain('found 0x68');
  });
  it('Serial prints', () => {
    expect(run(k, 'void setup(){ Serial.begin(9600); Serial.println("hi"); }\nvoid loop(){}').out).toContain('hi');
  });
  it('analogWrite(4, 255) drives GPIO4 high and digitalWrite(13, LOW) drives GPIO13 low', () => {
    const { e } = run(k, 'void setup(){ pinMode(4, OUTPUT); analogWrite(4, 255); pinMode(13, OUTPUT); digitalWrite(13, LOW); }\nvoid loop(){}',
      [{ id: 'r1', kind: 'resistor', x: 300, y: 0, props: { resistance: 1000 } }, { id: 'r2', kind: 'resistor', x: 300, y: 40, props: { resistance: 1000 } }, { id: 'g', kind: 'power-gnd', x: 0, y: 340 }],
      [wire('w1', ['b', 'GPIO4'], ['r1', 'A']), wire('w2', ['r1', 'B'], ['g', 'GND']), wire('w3', ['b', 'GPIO13'], ['r2', 'A']), wire('w4', ['r2', 'B'], ['g', 'GND'])]);
    const v = e.getTelemetry().nodeVoltages as Record<string, number>;
    expect(v['b:GPIO4']).toBeGreaterThan(2.5); expect(v['b:GPIO13'] ?? 0).toBeLessThan(0.5);
  });
  // SPI: the Arduino runtime does not implement SPI.transfer on any board (unknownMethod.test.ts), so no SPI behaviour to guard; the spi_* pin types are tested above.
});

describe('LOLIN32 supply pins through the solver', () => {
  const v = (kind: string, pin: string) => {
    const p: any = { format: 'tarboush-project', version: 1, exportedAt: '', name: 'l', activeBoardId: 'b',
      boards: [{ id: 'b', boardKind: kind, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
      fileGroups: { g: [] }, components: [{ id: 'r', kind: 'resistor', x: 0, y: 0, props: { resistance: 10000 } }],
      wires: [{ id: 'w1', from: { nodeId: 'b', pinId: pin }, to: { nodeId: 'r', pinId: 'A' } }, { id: 'w2', from: { nodeId: 'b', pinId: 'GND' }, to: { nodeId: 'r', pinId: 'B' } }] };
    return solveCircuitElectricalNetwork(p, {}, createSpiceMemory(), 0.02, [], []).nodeVoltages[`b:${pin}`];
  };
  it('v1: 3V3, 3V3_2 and 3V3_3 are 3.3 V and VIN is 5 V', () => {
    for (const p of ['3V3', '3V3_2', '3V3_3']) expect(v(V1, p)).toBeCloseTo(3.3, 1);
    expect(v(V1, 'VIN')).toBeCloseTo(5, 1);
  });
  it('Lite: 3V3 is 3.3 V', () => { expect(v(LITE, '3V3')).toBeCloseTo(3.3, 1); });
});

describe('saved projects wired to pins a LOLIN32 board does not have', () => {
  const load = (kind: string, pins: string[]) => normalizeTcsProject(JSON.parse(JSON.stringify({
    format: 'tarboush-project', version: 1, exportedAt: '', name: 'old', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: kind, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: '' }] }, components: [{ id: 'l1', kind: 'led-red', x: 0, y: 0 }],
    wires: pins.map((p, i) => ({ id: `w${i}`, from: { nodeId: 'b', pinId: p }, to: { nodeId: 'l1', pinId: 'A' } })),
  })));
  const notes = (r: { diagnostics: string[] }) => r.diagnostics.filter((d) => d.includes('does not have'));
  it('Lite: wires on GPIO21, GPIO1, GPIO3 and VIN are kept and each is named in English and Arabic', () => {
    const r = load(LITE, ['GPIO21', 'GPIO1', 'GPIO3', 'VIN']);
    expect(r.project.wires).toHaveLength(4);
    const n = notes(r);
    expect(n).toHaveLength(4);
    ['GPIO21', 'GPIO1', 'GPIO3', 'VIN'].forEach((p, i) => { expect(n[i]).toContain(`"w${i}"`); expect(n[i]).toContain(p); expect(n[i]).toContain('السلك'); });
  });
  it('v1 keeps every pin id the old generic header used: wires on them load with no note', () => {
    expect(notes(load(V1, ['EN', 'VP', 'VN', 'GPIO34', 'GPIO21', 'GPIO22', 'GPIO1', 'GPIO3', 'GPIO0', 'GPIO2', 'GND', 'GND2', '3V3', 'VIN']))).toEqual([]);
  });
  it('Lite: wires on pins it still has give no note', () => {
    expect(notes(load(LITE, ['GPIO0', 'GPIO19', 'GPIO23', 'GPIO22', 'GND', '3V3', 'EN', 'VP']))).toEqual([]);
  });
});

describe('LOLIN32 cards', () => {
  const ledger = readFileSync(`${__dirname}/../../docs/ledgers/sources.json`, 'utf8');
  it.each([V1, LITE])('%s card exists, is labelled, cites ledgered sources', (k) => {
    const card = readFileSync(`${__dirname}/../../docs/validation/boards/${k}.md`, 'utf8');
    expect(card).toContain('`generic-model`');
    const urls = card.match(/https?:\/\/[^\s),;]+/g) ?? [];
    expect(urls.length).toBeGreaterThan(1);
    for (const u of urls) if (/wemos|mischianti|espressif\/arduino-esp32|espboards/.test(u)) expect(ledger).toContain(u.replace(/[.]$/, ''));
  });
  it('the Lite card says UNVERIFIED for the pin set and order', () => {
    expect(readFileSync(`${__dirname}/../../docs/validation/boards/${LITE}.md`, 'utf8')).toMatch(/UNVERIFIED: the pin set and the header order/);
  });
});
