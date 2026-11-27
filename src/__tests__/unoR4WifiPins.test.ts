// Arduino UNO R4 WiFi (ABX00087) header against two sources opened 2026-11-27:
//   https://docs.arduino.cc/resources/datasheets/ABX00087-datasheet.pdf  (section 12.1 JANALOG pins 1 to 14, 12.2 JDIGITAL pins 1 to 18; RA4M1 5 V; A4/A5 are the main I2C bus)
//   https://docs.arduino.cc/resources/pinouts/ABX00087-full-pinout.pdf  (rendered and read: RA4M1 port of every pin, AN numbers, DAC on A0, SDA/SCL = D18/D19 = P101/P100)
// and the core header https://raw.githubusercontent.com/arduino/ArduinoCore-renesas/main/variants/UNOWIFIR4/pins_arduino.h (A0 = 14 ... A5 = 19, DAC = A0)
// and https://raw.githubusercontent.com/arduino/ArduinoCore-renesas/main/cores/arduino/analog.cpp (_analogRequestedReadResolution = 10).
// Judgment: JDIGITAL SCL and SDA carry the nets of A5 and A4, so one pin per net (as the Uno). The RA4M1 ports are not catalog fields: the board is a Cortex-M, PORTx registers do not exist on it.
// UNVERIFIED: the DAC on A0 (analogWrite(A0)), the OPAMP on A1 to A3, the Qwiic connector, the ESP32-S3 header, the LED matrix, and which pins an analogWrite without a timer does what (the sim treats every pin as PWM).
import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';
import { MCU_CATALOG } from '../catalog/mcuCatalog';
import { SimulationEngine } from '../simulation/simulationEngine';

const def: any = MCU_CATALOG.find((b) => b.kind === 'arduino-uno-r4-wifi')!;
const col = (s: 'left' | 'right') => def.pins.filter((p: any) => p.side === s).sort((a: any, b: any) => a.offset - b.offset);
const byId = (id: string) => def.pins.find((p: any) => p.id === id);
const wire = (id: string, a: [string, string], c: [string, string]) => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: c[0], pinId: c[1] } });
function run(code: string, comps: any[] = [], wires: any[] = []) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'arduino-uno-r4-wifi', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 9600, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: code }] }, components: comps, wires } as any);
  for (let i = 0; i < 25; i++) e.step(20);
  return { out: (Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/).filter(Boolean), e };
}
const pot = (sig: string, position = 0.5) => ({ comps: [{ id: 'pot', kind: 'potentiometer', x: 300, y: 0, props: { position } }],
  wires: [wire('a', ['b', '5V'], ['pot', 'VCC']), wire('c', ['b', 'GND'], ['pot', 'GND']), wire('d', ['b', sig], ['pot', 'SIG'])] });

describe('Uno R4 WiFi header', () => {
  it('JANALOG pins 2 to 14 (pin 1 BOOT is not a pin)', () => {
    expect(col('left').map((p: any) => p.id)).toEqual(['IOREF', 'RESET', '3V3', '5V', 'GND', 'GND2', 'VIN', 'A0', 'A1', 'A2', 'A3', 'A4', 'A5']);
  });
  it('JDIGITAL from AREF down: AREF, GND (pin 4), D13 ... D0 (SCL and SDA are the nets of A5 and A4)', () => {
    expect(col('right').map((p: any) => p.id)).toEqual(['AREF', 'GND3', 'D13', 'D12', 'D11', 'D10', 'D9', 'D8', 'D7', 'D6', 'D5', 'D4', 'D3', 'D2', 'D1', 'D0']);
    for (const id of ['GND', 'GND2', 'GND3']) expect(byId(id).type).toBe('gnd');
  });
  it('Arduino numbers A0..A5 = 14..19 with analog index 0..5, D0..D13 = 0..13, and no AVR port names (the chip is an RA4M1)', () => {
    for (let n = 0; n < 6; n++) { const p = byId(`A${n}`); expect([p.id, p.gpioNumber, p.adcChannel]).toEqual([p.id, 14 + n, n]); }
    for (let n = 0; n <= 13; n++) expect([n, byId(`D${n}`).gpioNumber]).toEqual([n, n]);
    expect(def.pins.filter((p: any) => p.avrPort || p.avrBit !== undefined).length).toBe(0);
  });
  it('roles from the datasheet: I2C on A4/A5, UART on D0/D1, SPI on D10..D13, PWM on 3 5 6 9 (10 and 11 are SPI), 5 V', () => {
    expect([byId('A4').type, byId('A5').type]).toEqual(['i2c_sda', 'i2c_scl']);
    expect([byId('D0').type, byId('D1').type]).toEqual(['uart_rx', 'uart_tx']);
    expect([byId('D10').type, byId('D11').type, byId('D12').type, byId('D13').type]).toEqual(['spi_cs', 'spi_mosi', 'spi_miso', 'spi_sck']);
    for (const d of ['D3', 'D5', 'D6', 'D9']) expect(byId(d).type).toBe('pwm');
    expect(def.builtInLedGpio).toBe(13);
    expect(def.operatingVoltage).toBe(5);
  });
});

describe('Uno R4 WiFi behaviour', () => {
  it('analogRead defaults to 10 bits like the core: 5 V reads 1023 and a mid pot about 512', () => {
    const full = run('void setup(){ Serial.begin(9600); delay(30); Serial.println(analogRead(A0)); }\nvoid loop(){}',
      [{ id: 'v', kind: 'power-5v', x: 0, y: 300 }], [wire('w', ['v', 'OUT'], ['b', 'A0'])]);
    expect(Number(full.out[0])).toBe(1023);
    const { comps, wires } = pot('A1');
    const mid = run('void setup(){ Serial.begin(9600); delay(30); Serial.println(analogRead(A1)); Serial.println(analogRead(15)); }\nvoid loop(){}', comps, wires);
    for (const v of mid.out.map(Number)) { expect(v).toBeGreaterThan(505); expect(v).toBeLessThan(518); }
  });
  it('analogReadResolution(12) switches it to 12 bits', () => {
    const { comps, wires } = pot('A0');
    const r = run('void setup(){ Serial.begin(9600); analogReadResolution(12); delay(30); Serial.println(analogRead(A0)); }\nvoid loop(){}', comps, wires);
    expect(Number(r.out[0])).toBeGreaterThan(2030); expect(Number(r.out[0])).toBeLessThan(2066);
  });
  it('an I2C scan finds a DS3231 on A4 (SDA) and A5 (SCL)', () => {
    const r = run('#include <Wire.h>\nvoid setup() { Serial.begin(9600); Wire.begin(); for (int a = 1; a < 127; a++) { Wire.beginTransmission(a); if (Wire.endTransmission() == 0) { Serial.print("found 0x"); Serial.println(a, HEX); } } }\nvoid loop(){}',
      [{ id: 'dev', kind: 'ds3231-rtc', x: 300, y: 0 }, { id: 'v', kind: 'power-5v', x: 0, y: 300 }, { id: 'g', kind: 'power-gnd', x: 0, y: 340 }],
      [wire('w1', ['b', 'A4'], ['dev', 'SDA']), wire('w2', ['b', 'A5'], ['dev', 'SCL']), wire('w3', ['v', 'OUT'], ['dev', 'VCC']), wire('w4', ['g', 'GND'], ['dev', 'GND'])]);
    expect(r.out).toContain('found 0x68');
  });
  it('Serial prints and analogWrite on D3 keeps a duty', () => {
    expect(run('void setup(){ Serial.begin(9600); Serial.println("hi"); }\nvoid loop(){}').out).toContain('hi');
    const r = run('void setup(){ analogWrite(3, 51); }\nvoid loop(){ delay(10); }');
    const d = (r.e as any).runners.get('b').getPinDrives()['b:D3'] as { mode: string; pwmDuty: number };
    expect(d.mode).toBe('pwm'); expect(d.pwmDuty).toBeCloseTo(0.2, 5);
  });
});

describe('Uno R4 WiFi card and ledger', () => {
  const card = readFileSync(`${__dirname}/../../docs/validation/boards/arduino-uno-r4-wifi.md`, 'utf8');
  const ledger = readFileSync(`${__dirname}/../../docs/ledgers/sources.json`, 'utf8');
  it('the card has the seven sections, the generic-model label, and every URL is in the ledger', () => {
    for (const h of ['## Part', '## Accuracy label', '## Sources', '## Model', '## Test cases', '## Known limits', '## Status']) expect(card).toContain(h);
    expect(card).toContain('`generic-model`');
    expect(card).toContain('UNVERIFIED');
    expect(card).toMatch(/Windows and macOS are unverified/);
    for (const u of ['https://docs.arduino.cc/resources/datasheets/ABX00087-datasheet.pdf', 'https://docs.arduino.cc/resources/pinouts/ABX00087-full-pinout.pdf', 'https://raw.githubusercontent.com/arduino/ArduinoCore-renesas/main/variants/UNOWIFIR4/pins_arduino.h', 'https://raw.githubusercontent.com/arduino/ArduinoCore-renesas/main/cores/arduino/analog.cpp']) { expect(card).toContain(u); expect(ledger).toContain(u); }
  });
  it('the full pinout footer grants CC BY-SA 4.0, so the ledger says so (reference only); the datasheet has no open grant', () => {
    const e = JSON.parse(ledger).entries as { url: string; licence: string; use: string }[];
    const pin = e.find((x) => x.url === 'https://docs.arduino.cc/resources/pinouts/ABX00087-full-pinout.pdf')!;
    expect([pin.licence, pin.use]).toEqual(['CC-BY-SA-4.0', 'idea-reference-only']);
    expect(card).toContain('CC-BY-SA-4.0');
    expect(e.find((x) => x.url === 'https://docs.arduino.cc/resources/datasheets/ABX00087-datasheet.pdf')!.licence).toBe('proprietary-own');
  });
});
