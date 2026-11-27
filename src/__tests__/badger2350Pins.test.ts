// Pimoroni Badger 2350 pin map: https://raw.githubusercontent.com/pimoroni/badger2350/main/board/pins.csv (opened 2026-11-27) and the CircuitPython board page
// https://circuitpython.org/board/pimoroni_badger2350/ (five user buttons, reset, home, Qw/ST I2C, SWD, USB-C; no Pico-style header). The catalog used the Raspberry Pi Pico header.
import { describe, expect, it } from 'vitest';
import { MCU_CATALOG } from '../catalog/mcuCatalog';
import { SimulationEngine } from '../simulation/simulationEngine';

const b = MCU_CATALOG.find((x) => x.kind === 'badger-2350')!;
const byGpio = (n: number) => b.pins.find((p) => p.gpioNumber === n);
const CSV: Record<string, number> = { CL0: 0, CL1: 1, CL2: 2, CL3: 3, I2C_SDA: 4, I2C_SCL: 5, BUTTON_DOWN: 6, BUTTON_A: 7, BUTTON_B: 9, BUTTON_C: 10, BUTTON_UP: 11, VBUS_DETECT: 12,
  RTC_ALARM: 13, BUTTON_RESET: 14, BUTTON_INT: 15, INKY_BUSY: 16, INKY_CS: 17, INKY_SCLK: 18, INKY_MOSI: 19, INKY_DC: 20, INKY_RES: 21, BUTTON_HOME: 22, VBAT_SENSE: 26, POWER_EN: 27, SENSE_1V1: 28 };
const wire = (id: string, a: [string, string], c: [string, string]) => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: c[0], pinId: c[1] } });
function run(code: string, components: any[] = [], wires: any[] = []) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'badger-2350', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 9600, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: code }] }, components, wires } as any);
  for (let i = 0; i < 25; i++) e.step(20);
  return { e, out: Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '' };
}

describe('Badger 2350 pins', () => {
  it('has exactly the GPIOs of pins.csv, each labelled with its board function', () => {
    const gp = b.pins.filter((p) => p.gpioNumber !== undefined);
    expect(gp.map((p) => p.gpioNumber).sort((x, y) => x! - y!)).toEqual(Object.values(CSV).sort((x, y) => x - y));
    for (const [name, n] of Object.entries(CSV)) expect(byGpio(n)!.label, name).toContain(name);
  });
  it('is not the Pico header: no GP8, VBUS, VSYS or GP15-as-header pins, no GPIO25 user LED', () => {
    const ids = b.pins.map((p) => p.id);
    for (const bad of ['GP8', 'VBUS', 'VSYS', 'GP25', 'GP29']) expect(ids).not.toContain(bad);
    expect(b.builtInLedGpio).toBeUndefined();
  });
  it('pin types: Qw/ST I2C on GP4/GP5, e-paper SPI0 on GP17/18/19, VBAT_SENSE and SENSE_1V1 are ADC inputs', () => {
    expect([byGpio(4)!.type, byGpio(5)!.type]).toEqual(['i2c_sda', 'i2c_scl']);
    expect([byGpio(18)!.type, byGpio(19)!.type, byGpio(17)!.type]).toEqual(['spi_sck', 'spi_mosi', 'spi_cs']);
    expect([byGpio(26)!.adcChannel, byGpio(28)!.adcChannel]).toEqual([0, 2]);
  });
  it('the Qw/ST connector has 3V3 and GND', () => {
    expect(b.pins.some((p) => p.type === 'vcc' && p.id === '3V3')).toBe(true);
    expect(b.pins.some((p) => p.type === 'gnd')).toBe(true);
  });
});

describe('Badger 2350 keeps what worked (regression: analogRead, I2C scan, Serial, button read)', () => {
  it('analogRead(26) reads a pot on GP26 (10 bit, arduino-pico)', () => {
    const { out } = run('void setup(){ Serial.begin(9600); delay(30); Serial.println(analogRead(26)); }\nvoid loop(){}',
      [{ id: 'pot', kind: 'potentiometer', x: 300, y: 0, props: { position: 0.5 } }],
      [wire('a', ['b', '3V3'], ['pot', 'VCC']), wire('c', ['b', 'GND'], ['pot', 'GND']), wire('d', ['b', 'GP26'], ['pot', 'SIG'])]);
    const v = Number(out.split(/\r?\n/).filter(Boolean)[0]); expect(v).toBeGreaterThan(470); expect(v).toBeLessThan(550);
  });
  it('an I2C scan on the Qw/ST pins (GP4 SDA / GP5 SCL) finds a DS3231', () => {
    const { out } = run('#include <Wire.h>\nvoid setup() { Serial.begin(9600); Wire.begin(); for (int a = 1; a < 127; a++) { Wire.beginTransmission(a); if (Wire.endTransmission() == 0) { Serial.print("found 0x"); Serial.println(a, HEX); } } }\nvoid loop(){}',
      [{ id: 'dev', kind: 'ds3231-rtc', x: 300, y: 0 }, { id: 'v', kind: 'power-3v3', x: 0, y: 300 }, { id: 'g', kind: 'power-gnd', x: 0, y: 340 }],
      [wire('w1', ['b', 'GP4'], ['dev', 'SDA']), wire('w2', ['b', 'GP5'], ['dev', 'SCL']), wire('w3', ['v', 'OUT'], ['dev', 'VCC']), wire('w4', ['g', 'GND'], ['dev', 'GND'])]);
    expect(out).toContain('found 0x68');
  });
  it('Serial output works and digitalWrite(0) drives the CL0 case light pin only', () => {
    const { e, out } = run('void setup(){ Serial.begin(9600); Serial.println("hi"); pinMode(0, OUTPUT); digitalWrite(0, HIGH); }\nvoid loop(){}',
      [{ id: 'r1', kind: 'resistor', x: 300, y: 0, props: { resistance: 1000 } }, { id: 'r2', kind: 'resistor', x: 300, y: 40, props: { resistance: 1000 } }, { id: 'g', kind: 'power-gnd', x: 0, y: 340 }],
      [wire('a', ['b', 'GP0'], ['r1', 'A']), wire('b', ['r1', 'B'], ['g', 'GND']), wire('c', ['b', 'GP1'], ['r2', 'A']), wire('d', ['r2', 'B'], ['g', 'GND'])]);
    expect(out).toContain('hi');
    const v = e.getTelemetry().nodeVoltages as Record<string, number>;
    expect(v['b:GP0']).toBeGreaterThan(2.5); expect(v['b:GP1'] ?? 0).toBeLessThan(0.5);
  });
  it('a button pin (BUTTON_A = GP7) with INPUT_PULLUP reads 0 when wired to GND', () => {
    const { out } = run('void setup(){ Serial.begin(9600); pinMode(7, INPUT_PULLUP); delay(30); Serial.println(digitalRead(7)); }\nvoid loop(){}', [{ id: 'g', kind: 'power-gnd', x: 0, y: 340 }], [wire('a', ['b', 'GP7'], ['g', 'GND'])]);
    expect(Number(out.split(/\r?\n/).filter(Boolean)[0])).toBe(0);
  });
});
