// The Arduino Nano ESP32 (ABX00083) used the ESP32-C3 layout (GPIO0-10, 18-21, EN, 5V). Verified from the Arduino datasheet pinout tables 12.1/12.2
// (https://docs.arduino.cc/resources/datasheets/ABX00083-datasheet.pdf, opened 2026-11-26) for the header order and from the arduino-esp32 variant
// (variants/arduino_nano_nora/pins_arduino.h, opened 2026-11-26) for the GPIO behind each name: D0 44 RX, D1 43 TX, D2-D9 5 6 7 8 9 10 17 18, D10 21, D11 38, D12 47, D13 48,
// A0-A7 1 2 3 4 11 12 13 14, LED_BUILTIN = D13. The datasheet's description column swaps D0/D1 (it says "Digital pin 1 / RX"); the variant, which the code uses, has D0 = RX.
// UNVERIFIED: what BOOT0/BOOT1 connect to (the datasheet says "Board Reset 0/1"), so they are listed as unconnected labels.
import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';
import { MCU_CATALOG } from '../catalog/mcuCatalog';
import { normalizeTcsProject } from '../services/exportService';
import { SimulationEngine } from '../simulation/simulationEngine';

const b = MCU_CATALOG.find((x) => x.kind === 'arduino-nano-esp32')!;
const byName = (n: string) => b.pins.find((p) => p.arduinoName === n)!;
const edge = (side: 'left' | 'right') => b.pins.filter((p) => p.side === side).sort((x, y) => x.offset - y.offset).map((p) => p.arduinoName ?? p.id);
const GPIO: Record<string, number> = { D0: 44, D1: 43, D2: 5, D3: 6, D4: 7, D5: 8, D6: 9, D7: 10, D8: 17, D9: 18, D10: 21, D11: 38, D12: 47, D13: 48, A0: 1, A1: 2, A2: 3, A3: 4, A4: 11, A5: 12, A6: 13, A7: 14 };

describe('Arduino Nano ESP32 pins', () => {
  it('header order follows datasheet JP1 then JP2', () => {
    expect(edge('left')).toEqual(['D13', '3V3', 'BOOT0', 'A0', 'A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7', 'VBUS', 'BOOT1', 'GND', 'VIN']);
    expect(edge('right')).toEqual(['D12', 'D11', 'D10', 'D9', 'D8', 'D7', 'D6', 'D5', 'D4', 'D3', 'D2', 'GND2', 'RST', 'D0', 'D1']);
  });
  it('every Arduino name sits on its GPIO (variant table) and the id is GPIO<n>', () => {
    for (const [n, g] of Object.entries(GPIO)) { expect(byName(n)?.gpioNumber).toBe(g); expect(byName(n).id).toBe(`GPIO${g}`); }
  });
  it('A0..A7 are ADC channels 0-7; SDA on A4 and SCL on A5; SPI D10-D13; UART D0 RX / D1 TX', () => {
    // ESP32-S3 IDF table: GPIO1 to 4 are ADC1 channels 0 to 3; GPIO11 to 14 are ADC2 channels 0 to 3, stored as 10 + channel (A4 to A7 are not channels 4 to 7)
    for (let n = 0; n < 4; n++) expect(byName(`A${n}`).adcChannel).toBe(n);
    for (let n = 4; n < 8; n++) expect(byName(`A${n}`).adcChannel).toBe(10 + (n - 4));
    for (const n of [0, 1, 2, 3, 6, 7]) expect(byName(`A${n}`).type).toBe('adc');
    expect([byName('A4').type, byName('A5').type]).toEqual(['i2c_sda', 'i2c_scl']);
    expect([byName('D10').type, byName('D11').type, byName('D12').type, byName('D13').type]).toEqual(['spi_cs', 'spi_mosi', 'spi_miso', 'spi_sck']);
    expect([byName('D0').type, byName('D1').type]).toEqual(['uart_rx', 'uart_tx']);
  });
  it('has no 5V or EN pin (5 V only on VBUS, datasheet 11.4) and LED_BUILTIN is D13 = GPIO48', () => {
    const ids = b.pins.map((p) => p.id);
    expect(ids).not.toContain('5V'); expect(ids).not.toContain('EN');
    expect(b.builtInLedGpio).toBe(48);
    expect(b.pins.find((p) => p.id === 'VBUS')!.type).toBe('vcc');
  });
  it('spec marks BOOT0/BOOT1 UNVERIFIED', () => {
    expect(String((b.specs as Record<string, string>)['Pinout source'])).toMatch(/UNVERIFIED.*BOOT0\/BOOT1/);
  });
});

describe('saved projects wired to C3 ids on the Nano ESP32', () => {
  const mk = (pin: string) => normalizeTcsProject(JSON.parse(JSON.stringify({
    format: 'tarboush-project', version: 1, exportedAt: '', name: 'old', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'arduino-nano-esp32', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [] }, components: [{ id: 'l1', kind: 'led-red', x: 0, y: 0 }],
    wires: [{ id: 'w1', from: { nodeId: 'b', pinId: pin }, to: { nodeId: 'l1', pinId: 'A' } }] })));
  it.each(['5V', 'EN', 'GPIO0', 'GPIO20'])('a wire on removed id %s is kept with one note; GPIO5, GPIO48, 3V3 and GND load clean', (pin) => {
    const r = mk(pin);
    expect(r.project.wires).toHaveLength(1);
    expect(r.diagnostics.filter((d) => d.includes('does not have'))).toHaveLength(1);
    for (const ok of ['GPIO5', 'GPIO48', '3V3', 'GND']) expect(mk(ok).diagnostics.filter((d) => d.includes('does not have'))).toEqual([]);
  });
});

const wire = (id: string, a: [string, string], c: [string, string]) => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: c[0], pinId: c[1] } });
function run(code: string, components: any[], wires: any[]) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'arduino-nano-esp32', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 9600, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: code }] }, components, wires } as any);
  for (let i = 0; i < 25; i++) e.step(20);
  return { out: Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '', e };
}
describe('Arduino Nano ESP32 behaviour on the real pins', () => {
  it('sketch constants: LED_BUILTIN 48, D13 48, D0 44, A0 1, A4 11, A7 14', () => {
    const { out } = run('void setup(){ Serial.begin(9600); Serial.println(LED_BUILTIN); Serial.println(D13); Serial.println(D0); Serial.println(A0); Serial.println(A4); Serial.println(A7); }\nvoid loop(){}', [], []);
    expect(out.split(/\r?\n/).filter(Boolean).map(Number)).toEqual([48, 48, 44, 1, 11, 14]);
  });
  it.each([['A0', 'GPIO1'], ['A3', 'GPIO4'], ['A6', 'GPIO13']])('analogRead(%s) reads a pot wired to %s', (name, id) => {
    const { out } = run(`void setup(){ Serial.begin(9600); delay(30); Serial.println(analogRead(${name})); }\nvoid loop(){}`,
      [{ id: 'pot', kind: 'potentiometer', x: 300, y: 0, props: { position: 0.5 } }],
      [wire('a', ['b', '3V3'], ['pot', 'VCC']), wire('c', ['b', 'GND'], ['pot', 'GND']), wire('d', ['b', id], ['pot', 'SIG'])]);
    const v = Number(out.split(/\r?\n/).filter(Boolean)[0]);
    expect(v).toBeGreaterThan(300); expect(v).toBeLessThan(4000);
  });
  it('an I2C scan finds a DS3231 on A4/A5 (GPIO11/GPIO12)', () => {
    const { out } = run('#include <Wire.h>\nvoid setup() { Serial.begin(9600); Wire.begin(); for (int a = 1; a < 127; a++) { Wire.beginTransmission(a); if (Wire.endTransmission() == 0) { Serial.print("found 0x"); Serial.println(a, HEX); } } }\nvoid loop() {}',
      [{ id: 'dev', kind: 'ds3231-rtc', x: 300, y: 0 }, { id: 'v', kind: 'power-3v3', x: 0, y: 300 }, { id: 'g', kind: 'power-gnd', x: 0, y: 340 }],
      [wire('w1', ['b', 'GPIO11'], ['dev', 'SDA']), wire('w2', ['b', 'GPIO12'], ['dev', 'SCL']), wire('w3', ['v', 'OUT'], ['dev', 'VCC']), wire('w4', ['g', 'GND'], ['dev', 'GND'])]);
    expect(out).toContain('found 0x68');
  });
  it('digitalWrite(D13) drives GPIO48: a jumper to D12 (GPIO47) reads HIGH', () => {
    const { out } = run('void setup(){ Serial.begin(9600); pinMode(D13, OUTPUT); pinMode(D12, INPUT); digitalWrite(D13, HIGH); delay(30); Serial.println(digitalRead(D12)); }\nvoid loop(){}', [], [wire('j', ['b', 'GPIO48'], ['b', 'GPIO47'])]);
    expect(out.trim()).toBe('1');
  });
});

describe('Arduino Nano ESP32 card and source licences', () => {
  const card = readFileSync(`${__dirname}/../../docs/validation/boards/arduino-nano-esp32.md`, 'utf8');
  const ledger = JSON.parse(readFileSync(`${__dirname}/../../docs/ledgers/sources.json`, 'utf8'));
  const entry = (u: string) => ledger.entries.find((e: any) => e.url === u)!;
  it('the card exists, is labelled generic-model and names both sources', () => {
    expect(card).toContain('`generic-model`');
    for (const h of ['## Part', '## Accuracy label', '## Sources', '## Model', '## Test cases', '## Known limits', '## Status']) expect(card).toContain(h);
    expect(card).toContain('https://docs.arduino.cc/resources/datasheets/ABX00083-datasheet.pdf');
    expect(card).toContain('https://raw.githubusercontent.com/espressif/arduino-esp32/master/variants/arduino_nano_nora/pins_arduino.h');
    expect(card).toMatch(/UNVERIFIED/);
  });
  it('the variant is LGPL-2.1, idea-reference-only, never in the repo; the datasheet is proprietary-own', () => {
    const v = entry('https://raw.githubusercontent.com/espressif/arduino-esp32/master/variants/arduino_nano_nora/pins_arduino.h');
    expect(v.licence).toBe('LGPL-2.1');
    expect(v.use).toBe('idea-reference-only');
    expect(v.allowedInRepo).toBe(false);
    expect(entry('https://docs.arduino.cc/resources/datasheets/ABX00083-datasheet.pdf').licence).toBe('proprietary-own');
  });
  it('the board note records the 8 MB PSRAM, the 16 MB flash part and the GPIO0 green channel', () => {
    const note = String((b.specs as Record<string, string>)['Pinout source']);
    expect(note).toMatch(/8 MB octal PSRAM/);
    expect(note).toMatch(/GD25B128EWIGR/);
    expect(note).toMatch(/GPIO0/);
    expect((b.specs as Record<string, string>)['PSRAM']).toBe('8 MB (octal)');
  });
});
