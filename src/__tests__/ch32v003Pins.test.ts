// The CH32V003F4P6 used the ESP32-C3 layout (GPIO0-10, 18-21, EN, 5V). Verified from WCH CH32V003DS0 V1.8 section 2.1/2.2 TSSOP20 pinout
// (https://ch32-riscv-ug.github.io/CH32V003/datasheet_en/CH32V003DS0.PDF, opened 2026-11-27): 1 PD4, 2 PD5, 3 PD6, 4 PD7, 5 PA1, 6 PA2, 7 VSS, 8 PD0, 9 VDD, 10 PC0,
// 11 PC1, 12 PC2, 13 PC3, 14 PC4, 15 PC5, 16 PC6, 17 PC7, 18 PD1, 19 PD2, 20 PD3; and the openwch arduino_core_ch32 variant (variant_CH32V003F4.cpp digitalPin[], .h,
// opened 2026-11-27): D0 PA1, D1 PA2, D2-D5 PC0-PC3, D6 PC4, D7-D9 PC5-PC7, D10 PD0, D11 PD1, D12 PD2, D13 PD3, D14 PD4, D15 PD5, D16 PD6, D17 PD7; A0 PA2, A1 PA1, A2 PC4,
// A3 PD2, A4 PD3, A5 PD5, A6 PD6, A7 PD4 (comments in digitalPin[]); LED_BUILTIN is PNUM_NOT_DEFINED (no LED). 5 V tolerant (FT) pins: PC1, PC2, PC5, PC6.
// UNVERIFIED: the numeric value of the core's A0..A7 constants (PIN_A0 = PNUM_ANALOG_BASE was not resolved); the simulator uses the digital pin number for them.
// ADC: variant_CH32V003F4.h #define ADC_RESOLUTION 10 and wiring_analog.h 'Default is 10 bits (range from 0 to 1023)' (https://raw.githubusercontent.com/openwch/arduino_core_ch32/main/cores/arduino/wiring_analog.h, opened 2026-11-27).
import { describe, expect, it } from 'vitest';
import { MCU_CATALOG } from '../catalog/mcuCatalog';
import { normalizeTcsProject } from '../services/exportService';
import { SimulationEngine } from '../simulation/simulationEngine';

const b = MCU_CATALOG.find((x) => x.kind === 'ch32v003-dev')!;
const byId = (id: string) => b.pins.find((p) => p.id === id)!;
const edge = (side: 'left' | 'right') => b.pins.filter((p) => p.side === side).sort((x, y) => x.offset - y.offset).map((p) => p.id);
const D: Record<string, number> = { PA1: 0, PA2: 1, PC0: 2, PC1: 3, PC2: 4, PC3: 5, PC4: 6, PC5: 7, PC6: 8, PC7: 9, PD0: 10, PD1: 11, PD2: 12, PD3: 13, PD4: 14, PD5: 15, PD6: 16, PD7: 17 };
const A: Record<string, string> = { A0: 'PA2', A1: 'PA1', A2: 'PC4', A3: 'PD2', A4: 'PD3', A5: 'PD5', A6: 'PD6', A7: 'PD4' };

describe('CH32V003F4P6 pins', () => {
  it('left is TSSOP20 pins 1-10 and right is pins 20 down to 11', () => {
    expect(edge('left')).toEqual(['PD4', 'PD5', 'PD6', 'PD7', 'PA1', 'PA2', 'VSS', 'PD0', 'VDD', 'PC0']);
    expect(edge('right')).toEqual(['PD3', 'PD2', 'PD1', 'PC7', 'PC6', 'PC5', 'PC4', 'PC3', 'PC2', 'PC1']);
  });
  it('labels carry the TSSOP20 pin number', () => {
    expect(byId('PD4').label).toMatch(/^1 /); expect(byId('VDD').label).toMatch(/^9 /); expect(byId('PC1').label).toMatch(/^11 /); expect(byId('PD3').label).toMatch(/^20 /);
  });
  it('simulator pin numbers are the core digitalPin[] indices, exactly the 18 I/O pins', () => {
    for (const [id, n] of Object.entries(D)) expect(byId(id).gpioNumber).toBe(n);
    expect(b.pins.filter((p) => p.gpioNumber !== undefined)).toHaveLength(18);
  });
  it('analog names A0..A7 sit on the pins named in the core and carry that ADC channel', () => {
    for (const [a, id] of Object.entries(A)) { expect(byId(id).arduinoName).toBe(a); expect(byId(id).adcChannel).toBe(Number(a[1])); }
  });
  it('USART PD5 TX / PD6 RX, I2C PC1 SDA / PC2 SCL, SPI PC5 SCK / PC6 MOSI / PC7 MISO, ADC types on PA1 PA2 PC4 PD2 PD3 PD4', () => {
    expect([byId('PD5').type, byId('PD6').type]).toEqual(['uart_tx', 'uart_rx']);
    expect([byId('PC1').type, byId('PC2').type]).toEqual(['i2c_sda', 'i2c_scl']);
    expect([byId('PC5').type, byId('PC6').type, byId('PC7').type]).toEqual(['spi_sck', 'spi_mosi', 'spi_miso']);
    for (const id of ['PA1', 'PA2', 'PC4', 'PD2', 'PD3', 'PD4']) expect(byId(id).type).toBe('adc');
    expect(byId('PC3').type).toBe('pwm'); // PC3 is the one pin typed PWM (TIM1_CH3); other timer pins (PC0, PD0) are labelled but typed gpio: which pins the core's analogWrite accepts is UNVERIFIED
  });
  it('only the four FT pins are 5 V tolerant (PC1, PC2, PC5, PC6), VDD/VSS exist, no LED', () => {
    expect(b.pins.filter((p) => p.fiveVoltTolerant).map((p) => p.id).sort()).toEqual(['PC1', 'PC2', 'PC5', 'PC6']);
    expect(b.fiveVoltTolerantDefault).toBe(false);
    expect([byId('VDD').type, byId('VSS').type]).toEqual(['vcc', 'gnd']);
    expect(b.builtInLedGpio).toBeUndefined();
  });
});

describe('saved projects wired to C3 ids on the CH32V003', () => {
  const mk = (pin: string) => normalizeTcsProject(JSON.parse(JSON.stringify({
    format: 'tarboush-project', version: 1, exportedAt: '', name: 'old', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'ch32v003-dev', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [] }, components: [{ id: 'l1', kind: 'led-red', x: 0, y: 0 }],
    wires: [{ id: 'w1', from: { nodeId: 'b', pinId: pin }, to: { nodeId: 'l1', pinId: 'A' } }] })));
  it.each(['GPIO2', '3V3', 'GND', '5V', 'EN'])('a wire on old id %s is kept with one note; PC3, VDD and VSS load clean', (pin) => {
    const r = mk(pin);
    expect(r.project.wires).toHaveLength(1);
    expect(r.diagnostics.filter((d) => d.includes('does not have'))).toHaveLength(1);
    for (const ok of ['PC3', 'VDD', 'VSS']) expect(mk(ok).diagnostics.filter((d) => d.includes('does not have'))).toEqual([]);
  });
});

const wire = (id: string, a: [string, string], c: [string, string]) => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: c[0], pinId: c[1] } });
function run(code: string, components: any[], wires: any[]) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'ch32v003-dev', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 9600, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: code }] }, components, wires } as any);
  for (let i = 0; i < 25; i++) e.step(20);
  return { out: Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '', e };
}
describe('CH32V003 behaviour on the real pins', () => {
  it.each([['A0', 'PA2'], ['A1', 'PA1'], ['A2', 'PC4'], ['A3', 'PD2'], ['A7', 'PD4']])('analogRead(%s) reads a pot wired to %s', (name, id) => {
    const { out } = run(`void setup(){ Serial.begin(9600); delay(30); Serial.println(analogRead(${name}));; }\nvoid loop(){}`,
      [{ id: 'pot', kind: 'potentiometer', x: 300, y: 0, props: { position: 0.5 } }],
      [wire('a', ['b', 'VDD'], ['pot', 'VCC']), wire('c', ['b', 'VSS'], ['pot', 'GND']), wire('d', ['b', id], ['pot', 'SIG'])]);
    const v = Number(out.split(/\r?\n/).filter(Boolean)[0]);
    expect(v).toBeGreaterThan(500); expect(v).toBeLessThan(524); // 10-bit core default: 0.5 of VDD reads ~512
  });
  it('analogRead tops out at 1023 (10-bit) and analogReadResolution(12) gives the 12-bit scale', () => {
    const wires = [wire('a', ['b', 'VDD'], ['pot', 'VCC']), wire('c', ['b', 'VSS'], ['pot', 'GND']), wire('d', ['b', 'PA2'], ['pot', 'SIG'])];
    const pot = [{ id: 'pot', kind: 'potentiometer', x: 300, y: 0, props: { position: 1 } }];
    const rd = (pre: string) => Number(run(`void setup(){ Serial.begin(9600); delay(30); ${pre} Serial.println(analogRead(A0)); }\nvoid loop(){}`, pot, wires).out.split(/\r?\n/).filter(Boolean)[0]);
    const a10 = rd(''), a12 = rd('analogReadResolution(12);');
    expect(a10).toBeGreaterThan(990); expect(a10).toBeLessThanOrEqual(1023); // pot at the top: a few counts under full scale
    expect(a12).toBeGreaterThan(3960); expect(a12).toBeLessThanOrEqual(4095);
  });
  it('an I2C scan finds a DS3231 on PC1/PC2', () => {
    const { out } = run('#include <Wire.h>\nvoid setup() { Serial.begin(9600); Wire.begin(); for (int a = 1; a < 127; a++) { Wire.beginTransmission(a); if (Wire.endTransmission() == 0) { Serial.print("found 0x"); Serial.println(a, HEX); } } }\nvoid loop() {}',
      [{ id: 'dev', kind: 'ds3231-rtc', x: 300, y: 0 }, { id: 'v', kind: 'power-3v3', x: 0, y: 300 }, { id: 'g', kind: 'power-gnd', x: 0, y: 340 }],
      [wire('w1', ['b', 'PC1'], ['dev', 'SDA']), wire('w2', ['b', 'PC2'], ['dev', 'SCL']), wire('w3', ['v', 'OUT'], ['dev', 'VCC']), wire('w4', ['g', 'GND'], ['dev', 'GND'])]);
    expect(out).toContain('found 0x68');
  });
  it('constants: A0 1, A5 15, D8 8; digitalWrite(D8) on PC6 jumpered to D9 (PC7) reads HIGH', () => {
    const c = run('void setup(){ Serial.begin(9600); Serial.println(A0); Serial.println(A5); Serial.println(D8); }\nvoid loop(){}', [], []);
    expect(c.out.split(/\r?\n/).filter(Boolean).map(Number)).toEqual([1, 15, 8]);
    const r = run('void setup(){ Serial.begin(9600); pinMode(8, OUTPUT); pinMode(9, INPUT); digitalWrite(8, HIGH); delay(30); Serial.println(digitalRead(9)); }\nvoid loop(){}', [], [wire('j', ['b', 'PC6'], ['b', 'PC7'])]);
    expect(r.out.trim()).toBe('1');
  });
  it('the chip has no LED: LED_BUILTIN gives the no-on-board-LED notice and prints -1', () => {
    const { e, out } = run('void setup(){ Serial.begin(9600); pinMode(LED_BUILTIN, OUTPUT); digitalWrite(LED_BUILTIN, HIGH); Serial.println(LED_BUILTIN); }\nvoid loop(){}', [], []);
    const notes = (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => String(x.summary) + ' ' + String(x.detail ?? '')).join('|');
    expect(notes).toMatch(/no on-board LED/i); expect(out.trim()).toBe('-1');
  });
});
