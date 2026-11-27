// The Feather nRF52840 Express used the Raspberry Pi Pico layout (GP0..GP28, VBUS, RUN). Verified from the Adafruit core
// (variants/feather_nrf52840_express/variant.h and variant.cpp g_ADigitalPinMap, opened 2026-11-26): Arduino pin numbers, the nRF port pin behind each,
// A0..A5 = 14..19, I2C 22/23, SPI 24/25/26, Serial1 TX 0 / RX 1, LED_BUILTIN = 3 (red LED, P1.15, not on a header).
// Header edge order and pin count: confirmed from the official Adafruit pinout PDF on 2026-11-27, see nrf52840Card.test.ts.
import { describe, expect, it } from 'vitest';
import { MCU_CATALOG } from '../catalog/mcuCatalog';
import { normalizeTcsProject } from '../services/exportService';
import { SimulationEngine } from '../simulation/simulationEngine';

const b = MCU_CATALOG.find((x) => x.kind === 'nrf52840-feather')!;
const byId = (id: string) => b.pins.find((p) => p.id === id)!;
// Arduino number -> nRF port pin, from g_ADigitalPinMap
const MAP: Record<string, [number, string]> = {
  D0: [0, 'P0.25'], D1: [1, 'P0.24'], D2: [2, 'P0.10'], D5: [5, 'P1.08'], D6: [6, 'P0.07'], D9: [9, 'P0.26'], D10: [10, 'P0.27'], D11: [11, 'P0.06'], D12: [12, 'P0.08'], D13: [13, 'P1.09'],
  A0: [14, 'P0.04'], A1: [15, 'P0.05'], A2: [16, 'P0.30'], A3: [17, 'P0.28'], A4: [18, 'P0.02'], A5: [19, 'P0.03'],
  D22: [22, 'P0.12'], D23: [23, 'P0.11'], D24: [24, 'P0.15'], D25: [25, 'P0.13'], D26: [26, 'P0.14'],
};

describe('Feather nRF52840 pins', () => {
  it('has no Pico pins (GP*, VBUS, RUN) and every header pin number and nRF port pin matches the Adafruit pin map', () => {
    expect(b.pins.filter((p) => /^GP\d+$|^VBUS$|^VSYS$|^RUN$/.test(p.id))).toEqual([]);
    for (const [id, [n, port]] of Object.entries(MAP)) { expect(byId(id)?.gpioNumber).toBe(n); expect(byId(id).label).toContain(port); }
  });
  it('A0..A5 are ADC with channel = A-number; I2C 22/23, SPI 24/25/26, Serial1 TX 0 / RX 1', () => {
    for (let n = 0; n < 6; n++) expect([byId(`A${n}`).type, byId(`A${n}`).adcChannel]).toEqual(['adc', n]);
    expect([byId('D22').type, byId('D23').type]).toEqual(['i2c_sda', 'i2c_scl']);
    expect([byId('D24').type, byId('D25').type, byId('D26').type]).toEqual(['spi_miso', 'spi_mosi', 'spi_sck']);
    expect([byId('D0').type, byId('D1').type]).toEqual(['uart_tx', 'uart_rx']);
  });
  it('3V3, GND, EN, USB and VBAT exist; the signals are 3.3 V only (no 5 V tolerance claimed)', () => {
    for (const id of ['3V3', 'GND', 'EN', 'USB', 'VBAT', 'RST', 'AREF']) expect(byId(id)).toBeDefined();
    expect(b.pins.filter((p) => p.fiveVoltTolerant)).toEqual([]);
  });
  it('LED_BUILTIN is 3 and the spec names the official pinout PDF', () => {
    expect(b.builtInLedGpio).toBe(3);
    expect(String((b.specs as Record<string, string>)['Pinout source'])).toMatch(/official Adafruit pinout PDF/i);
  });
});

describe('saved projects wired to Pico pins on the Feather nRF52840', () => {
  const mk = (pin: string) => normalizeTcsProject(JSON.parse(JSON.stringify({
    format: 'tarboush-project', version: 1, exportedAt: '', name: 'old', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'nrf52840-feather', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [] }, components: [{ id: 'l1', kind: 'led-red', x: 0, y: 0 }],
    wires: [{ id: 'w1', from: { nodeId: 'b', pinId: pin }, to: { nodeId: 'l1', pinId: 'A' } }] })));
  it.each(['GP26', 'VBUS', 'RUN'])('a wire on removed pin %s is kept with one note; A0, D13 and 3V3 load clean', (pin) => {
    const r = mk(pin);
    expect(r.project.wires).toHaveLength(1);
    expect(r.diagnostics.filter((d) => d.includes('does not have'))).toHaveLength(1);
    for (const ok of ['A0', 'D13', '3V3']) expect(mk(ok).diagnostics.filter((d) => d.includes('does not have'))).toEqual([]);
  });
});

const wire = (id: string, a: [string, string], c: [string, string]) => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: c[0], pinId: c[1] } });
function run(code: string, components: any[], wires: any[]) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'nrf52840-feather', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 9600, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: code }] }, components, wires } as any);
  for (let i = 0; i < 25; i++) e.step(20);
  return { out: Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '', e };
}
describe('Feather nRF52840 behaviour on the real pins', () => {
  it.each(['A0', 'A3', 'A5'])('analogRead(%s) reads a pot wired to %s', (name) => {
    const { out } = run(`void setup(){ Serial.begin(9600); delay(30); Serial.println(analogRead(${name})); }\nvoid loop(){}`,
      [{ id: 'pot', kind: 'potentiometer', x: 300, y: 0, props: { position: 0.5 } }],
      [wire('a', ['b', '3V3'], ['pot', 'VCC']), wire('c', ['b', 'GND'], ['pot', 'GND']), wire('d', ['b', name], ['pot', 'SIG'])]);
    const v = Number(out.split(/\r?\n/).filter(Boolean)[0]);
    expect(v).toBeGreaterThan(300); expect(v).toBeLessThan(4000);
  });
  it('an I2C scan finds a DS3231 on SDA/SCL (D22/D23)', () => {
    const { out } = run('#include <Wire.h>\nvoid setup() { Serial.begin(9600); Wire.begin(); for (int a = 1; a < 127; a++) { Wire.beginTransmission(a); if (Wire.endTransmission() == 0) { Serial.print("found 0x"); Serial.println(a, HEX); } } }\nvoid loop() {}',
      [{ id: 'dev', kind: 'ds3231-rtc', x: 300, y: 0 }, { id: 'v', kind: 'power-3v3', x: 0, y: 300 }, { id: 'g', kind: 'power-gnd', x: 0, y: 340 }],
      [wire('w1', ['b', 'D22'], ['dev', 'SDA']), wire('w2', ['b', 'D23'], ['dev', 'SCL']), wire('w3', ['v', 'OUT'], ['dev', 'VCC']), wire('w4', ['g', 'GND'], ['dev', 'GND'])]);
    expect(out).toContain('found 0x68');
  });
  it('sketch constants: LED_BUILTIN 3, A0 14, A5 19, D13 13; digitalWrite(D13) jumpered to D12 reads HIGH', () => {
    const c = run('void setup(){ Serial.begin(9600); Serial.println(LED_BUILTIN); Serial.println(A0); Serial.println(A5); Serial.println(D13); }\nvoid loop(){}', [], []);
    expect(c.out.split(/\r?\n/).filter(Boolean).map(Number)).toEqual([3, 14, 19, 13]);
    const r = run('void setup(){ Serial.begin(9600); pinMode(D13, OUTPUT); pinMode(D12, INPUT); digitalWrite(D13, HIGH); delay(30); Serial.println(digitalRead(D12)); }\nvoid loop(){}', [], [wire('j', ['b', 'D13'], ['b', 'D12'])]);
    expect(r.out.trim()).toBe('1');
  });
});
