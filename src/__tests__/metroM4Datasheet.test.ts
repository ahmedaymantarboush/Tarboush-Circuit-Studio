// Adafruit Metro M4 Express (SAMD51) against sources opened 2026-11-27:
//   Adafruit pinout PDF https://raw.githubusercontent.com/adafruit/Adafruit-Metro-M4-Express-PCB/master/Adafruit%20Metro%20M4%20Express%20Pinout.pdf, rendered at 300 dpi and read: left power header
//   (NC) IOREF RST 3.3 5V GND GND VIN, analog header A0 PA02, A1 PA05, A2 PA06, A3 PA04, A4 PB08, A5 PB09 (14/A0 ... 19/A5), right header SCL 21/A7 PB03, SDA 20/A6 PB02, AREF, GND,
//   D13 PA16, D12 PA17, D11 PA19, D10 PA18, D9 PA20, D8 PA21, then D7 PB12, D6 PB15, D5 PB14, D4 PB13, D3 PB16, D2 PB17, D1 PA22, D0 PA23; ICSP MISO 24 PA14, SCK 25 PA13, MOSI 26 PA12.
//   Adafruit SAMD core variants/metro_m4 variant.h and variant.cpp (LGPL-2.1, reference only): NUM_DIGITAL_PINS 20, PIN_A0 14 ... PIN_A7 21, PIN_WIRE_SDA 22, PIN_WIRE_SCL 23, PIN_SPI_MISO 24,
//     PIN_SPI_SCK 25, PIN_SPI_MOSI 26, SS = PIN_A2, LED_BUILTIN 13, ADC channels A0 0, A1 5, A2 6, A3 4, A4 2, A5 3, entries 20 and 21 PB02 ch14 and PB03 ch15 "same as sda" and "same as scl".
// Judgments: the SDA and SCL pads are PB02 and PB03, which the core numbers twice (20 and 21 as A6 and A7, 22 and 23 as the Wire pins). The pad carries the Wire number and analogRead of
// A6 or A7 reads the same pad. The ICSP 5V, RESET and GND are the nets of the power header, so only MISO, SCK and MOSI get pads (one pin per net).
// UNVERIFIED: the NC pin 1 of the power header, what IOREF is wired to, the USB host, the QSPI flash, the NeoPixel, the RX and TX LEDs, the second SPI on D10-D12 and the SAMD51 datasheet itself
// for this board (only its ADC claim is in the Feather M4 ledger record).
import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';
import { MCU_CATALOG } from '../catalog/mcuCatalog';
import { SimulationEngine } from '../simulation/simulationEngine';

const def: any = MCU_CATALOG.find((b) => b.kind === 'metro-m4')!;
const col = (s: 'left' | 'right') => def.pins.filter((p: any) => p.side === s).sort((a: any, b: any) => a.offset - b.offset);
const byId = (id: string) => def.pins.find((p: any) => p.id === id);
const wire = (id: string, a: [string, string], c: [string, string]) => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: c[0], pinId: c[1] } });
function run(code: string, comps: any[] = [], wires: any[] = []) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'metro-m4', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 9600, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: code }] }, components: comps, wires } as any);
  for (let i = 0; i < 25; i++) e.step(20);
  const notices = (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => String(x.summary));
  return { out: (Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/).filter(Boolean), notices, e };
}
const pot = (sig: string) => ({ comps: [{ id: 'pot', kind: 'potentiometer', x: 300, y: 0, props: { position: 0.5 } }],
  wires: [wire('a', ['b', '3V3'], ['pot', 'VCC']), wire('c', ['b', 'GND'], ['pot', 'GND']), wire('d', ['b', sig], ['pot', 'SIG'])] });
const near512 = (v: number) => { expect(v).toBeGreaterThan(505); expect(v).toBeLessThan(518); };

describe('Metro M4 header', () => {
  it('left column: IOREF, RESET, 3V3, 5V, GND, GND2, VIN, A0..A5, then the ICSP nets MISO, SCK, MOSI (the NC pin has no pad)', () => {
    expect(col('left').map((p: any) => p.id)).toEqual(['IOREF', 'RESET', '3V3', '5V', 'GND', 'GND2', 'VIN', 'A0', 'A1', 'A2', 'A3', 'A4', 'A5', 'MISO', 'SCK', 'MOSI']);
  });
  it('right column from the top: SCL, SDA, AREF, GND3, D13 ... D0', () => {
    expect(col('right').map((p: any) => p.id)).toEqual(['SCL', 'SDA', 'AREF', 'GND3', 'D13', 'D12', 'D11', 'D10', 'D9', 'D8', 'D7', 'D6', 'D5', 'D4', 'D3', 'D2', 'D1', 'D0']);
    expect(def.pins).toHaveLength(34);
  });
  it('ids unique, offsets unique per side, supply and ground types', () => {
    expect(new Set(def.pins.map((p: any) => p.id)).size).toBe(34);
    for (const s of ['left', 'right'] as const) { const o = col(s).map((p: any) => p.offset); expect(new Set(o).size).toBe(o.length); }
    for (const id of ['3V3', '5V', 'VIN', 'IOREF']) expect([id, byId(id).type]).toEqual([id, 'vcc']);
    for (const id of ['GND', 'GND2', 'GND3']) expect(byId(id).type).toBe('gnd');
    for (const id of ['RESET', 'AREF']) expect(byId(id).type).toBe('passive');
  });
  it('Arduino number of every I/O pad is the core number (variant.h and variant.cpp)', () => {
    const want: Record<string, number> = { D0: 0, D1: 1, D2: 2, D3: 3, D4: 4, D5: 5, D6: 6, D7: 7, D8: 8, D9: 9, D10: 10, D11: 11, D12: 12, D13: 13,
      A0: 14, A1: 15, A2: 16, A3: 17, A4: 18, A5: 19, SDA: 22, SCL: 23, MISO: 24, SCK: 25, MOSI: 26 };
    for (const [id, n] of Object.entries(want)) expect([id, byId(id).gpioNumber]).toEqual([id, n]);
    expect(def.pins.filter((p: any) => p.gpioNumber !== undefined)).toHaveLength(Object.keys(want).length);
  });
  it('ADC channels are the SAMD51 channel numbers of the core table: A0 0, A1 5, A2 6, A3 4, A4 2, A5 3, SDA 14, SCL 15', () => {
    const want: Record<string, number> = { A0: 0, A1: 5, A2: 6, A3: 4, A4: 2, A5: 3, SDA: 14, SCL: 15 };
    for (const [id, ch] of Object.entries(want)) expect([id, byId(id).adcChannel]).toEqual([id, ch]);
    expect(def.pins.filter((p: any) => p.adcChannel !== undefined)).toHaveLength(8);
  });
  it('roles: I2C SDA and SCL, UART D0 RX and D1 TX, SPI MISO, SCK, MOSI on the ICSP pads', () => {
    expect([byId('SDA').type, byId('SCL').type]).toEqual(['i2c_sda', 'i2c_scl']);
    expect([byId('D0').type, byId('D1').type]).toEqual(['uart_rx', 'uart_tx']);
    expect([byId('MISO').type, byId('SCK').type, byId('MOSI').type]).toEqual(['spi_miso', 'spi_sck', 'spi_mosi']);
  });
  it('port pin in every pad label (pinout PDF)', () => {
    const want: Record<string, string> = { A0: 'PA02', A1: 'PA05', A2: 'PA06', A3: 'PA04', A4: 'PB08', A5: 'PB09', SCL: 'PB03', SDA: 'PB02', AREF: 'PA03',
      D13: 'PA16', D12: 'PA17', D11: 'PA19', D10: 'PA18', D9: 'PA20', D8: 'PA21', D7: 'PB12', D6: 'PB15', D5: 'PB14', D4: 'PB13', D3: 'PB16', D2: 'PB17', D1: 'PA22', D0: 'PA23',
      MISO: 'PA14', SCK: 'PA13', MOSI: 'PA12' };
    for (const [id, port] of Object.entries(want)) expect([id, byId(id).label]).toEqual([id, expect.stringContaining(port)]);
  });
  it('3.3 V logic, not 5 V tolerant, 120 MHz, USB, LED_BUILTIN is D13', () => {
    expect([def.operatingVoltage, def.fiveVoltTolerantDefault, def.clockMhz, def.hasUsb, def.builtInLedGpio]).toEqual([3.3, false, 120, true, 13]);
  });
});

describe('Metro M4 behaviour', () => {
  it('analogRead(A0), analogRead(14) and analogRead(0) read the pot on A0', () => {
    const { comps, wires } = pot('A0');
    const r = run('void setup(){ Serial.begin(9600); delay(30); Serial.println(analogRead(A0)); Serial.println(analogRead(14)); Serial.println(analogRead(0)); }\nvoid loop(){}', comps, wires);
    expect(r.out).toHaveLength(3);
    r.out.map(Number).forEach(near512);
    expect(r.notices).toEqual([]);
  });
  it('analogRead(A5) and analogRead(5) read A5', () => {
    const { comps, wires } = pot('A5');
    const r = run('void setup(){ Serial.begin(9600); delay(30); Serial.println(analogRead(A5)); Serial.println(analogRead(5)); }\nvoid loop(){}', comps, wires);
    expect(r.out).toHaveLength(2);
    r.out.map(Number).forEach(near512);
  });
  it('analogRead(A6), analogRead(6) and analogRead(20) read the pot on the SDA pad; A7, 7 and 21 read the SCL pad (core A6 20, A7 21)', () => {
    const sda = pot('SDA'); const scl = pot('SCL');
    const a = run('void setup(){ Serial.begin(9600); delay(30); Serial.println(analogRead(A6)); Serial.println(analogRead(6)); Serial.println(analogRead(20)); }\nvoid loop(){}', sda.comps, sda.wires);
    const b = run('void setup(){ Serial.begin(9600); delay(30); Serial.println(analogRead(A7)); Serial.println(analogRead(7)); Serial.println(analogRead(21)); }\nvoid loop(){}', scl.comps, scl.wires);
    expect(a.out).toHaveLength(3); expect(b.out).toHaveLength(3);
    [...a.out, ...b.out].map(Number).forEach(near512);
    expect(a.notices).toEqual([]);
  });
  it('analogRead(22), analogRead(23), analogRead(SDA) and analogRead(SCL) read 0: the Wire entries 22 and 23 have no ADC channel in variant.cpp (only 20 and 21 do)', () => {
    const sda = pot('SDA'); const scl = pot('SCL');
    const a = run('void setup(){ Serial.begin(9600); delay(30); Serial.println(analogRead(22)); Serial.println(analogRead(SDA)); Serial.println(analogRead(A6)); }\nvoid loop(){}', sda.comps, sda.wires);
    const b = run('void setup(){ Serial.begin(9600); delay(30); Serial.println(analogRead(23)); Serial.println(analogRead(SCL)); Serial.println(analogRead(A7)); }\nvoid loop(){}', scl.comps, scl.wires);
    expect(a.out.map(Number).slice(0, 2)).toEqual([0, 0]);
    expect(b.out.map(Number).slice(0, 2)).toEqual([0, 0]);
    near512(Number(a.out[2])); near512(Number(b.out[2]));
    expect(a.notices.some((n) => /analogRead\(22\) is not an analog input/.test(n))).toBe(true);
    expect(b.notices.some((n) => /analogRead\(23\) is not an analog input/.test(n))).toBe(true);
  });
  it('the sketch names follow the core: A0 14, A6 20, A7 21, SDA 22, SCL 23, MISO 24, SCK 25, MOSI 26, SS 16, LED_BUILTIN 13', () => {
    const r = run('void setup(){ Serial.begin(9600); Serial.println(A0); Serial.println(A6); Serial.println(A7); Serial.println(SDA); Serial.println(SCL); Serial.println(MISO); Serial.println(SCK); Serial.println(MOSI); Serial.println(SS); Serial.println(LED_BUILTIN); }\nvoid loop(){}');
    expect(r.out).toEqual(['14', '20', '21', '22', '23', '24', '25', '26', '16', '13']);
  });
  it('an I2C scan finds a DS3231 on the SDA and SCL pads', () => {
    const r = run('#include <Wire.h>\nvoid setup() { Serial.begin(9600); Wire.begin(); for (int a = 1; a < 127; a++) { Wire.beginTransmission(a); if (Wire.endTransmission() == 0) { Serial.print("found 0x"); Serial.println(a, HEX); } } }\nvoid loop() {}',
      [{ id: 'dev', kind: 'ds3231-rtc', x: 300, y: 0 }, { id: 'v', kind: 'power-3v3', x: 0, y: 300 }, { id: 'g', kind: 'power-gnd', x: 0, y: 340 }],
      [wire('w1', ['b', 'SDA'], ['dev', 'SDA']), wire('w2', ['b', 'SCL'], ['dev', 'SCL']), wire('w3', ['v', 'OUT'], ['dev', 'VCC']), wire('w4', ['g', 'GND'], ['dev', 'GND'])]);
    expect(r.out).toContain('found 0x68');
  });
  it('digitalWrite(LED_BUILTIN) drives D13 and Serial prints', () => {
    const r = run('void setup(){ Serial.begin(9600); Serial.println("hi"); pinMode(LED_BUILTIN, OUTPUT); digitalWrite(LED_BUILTIN, HIGH); }\nvoid loop(){ delay(10); }');
    expect(r.out).toContain('hi');
    expect((r.e as any).runners.get('b').getPinDrives()['b:D13']?.digitalHigh).toBe(true);
  });
  it('reads are 10 bits by default', () => {
    const c = { comps: [{ id: 'pot', kind: 'potentiometer', x: 300, y: 0, props: { position: 1 } }],
      wires: [wire('a', ['b', '3V3'], ['pot', 'VCC']), wire('c', ['b', 'GND'], ['pot', 'GND']), wire('d', ['b', 'A1'], ['pot', 'SIG'])] };
    const r = run('void setup(){ Serial.begin(9600); delay(30); Serial.println(analogRead(A1)); }\nvoid loop(){}', c.comps, c.wires);
    expect(Number(r.out[0])).toBeGreaterThan(1000); expect(Number(r.out[0])).toBeLessThanOrEqual(1023);
  });
});

describe('Metro M4 card and ledger', () => {
  const card = readFileSync(`${__dirname}/../../docs/validation/boards/metro-m4.md`, 'utf8');
  const ledger = readFileSync(`${__dirname}/../../docs/ledgers/sources.json`, 'utf8');
  it('the card has the seven sections, the generic-model label, the SDA/SCL double numbering and its URLs are in the ledger', () => {
    for (const h of ['## Part', '## Accuracy label', '## Sources', '## Model', '## Test cases', '## Known limits', '## Status']) expect(card).toContain(h);
    expect(card).toContain('`generic-model`');
    expect(card).toMatch(/Windows and macOS are unverified/);
    expect(card).toContain('UNVERIFIED');
    expect(card).toMatch(/SDA.*20.*22/s);
    for (const u of ['https://raw.githubusercontent.com/adafruit/ArduinoCore-samd/master/variants/metro_m4/variant.cpp', 'https://raw.githubusercontent.com/adafruit/Adafruit-Metro-M4-Express-PCB/master/Adafruit%20Metro%20M4%20Express%20Pinout.pdf']) { expect(card).toContain(u); expect(ledger).toContain(u); }
  });
});
