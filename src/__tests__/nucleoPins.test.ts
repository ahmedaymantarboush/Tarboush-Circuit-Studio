// Nucleo-64 F446RE / L476RG used the Arduino Uno layout. Facts from ST UM1724 (Arduino connector tables, opened 2026-11-26):
// A0 PA0, A1 PA1, A2 PA4, A3 PB0, A4 PC1, A5 PC0, D0 PA3, D1 PA2, D2 PA10, D3 PB3, D4 PB5, D5 PB4, D6 PB10, D7 PA8, D8 PA9, D9 PC7,
// D10 PB6, D11 PA7, D12 PA6, D13 PA5 (LD2), D14 PB9 (SDA), D15 PB8 (SCL). Same map on both kinds.
import { describe, expect, it } from 'vitest';
import { MCU_CATALOG } from '../catalog/mcuCatalog';
import { normalizeTcsProject } from '../services/exportService';
import { SimulationEngine } from '../simulation/simulationEngine';

const MAP: Record<string, string> = { A0: 'PA0', A1: 'PA1', A2: 'PA4', A3: 'PB0', A4: 'PC1', A5: 'PC0', D0: 'PA3', D1: 'PA2', D2: 'PA10', D3: 'PB3', D4: 'PB5', D5: 'PB4', D6: 'PB10', D7: 'PA8', D8: 'PA9', D9: 'PC7', D10: 'PB6', D11: 'PA7', D12: 'PA6', D13: 'PA5', D14: 'PB9', D15: 'PB8' };
const base = { A: 0, B: 16, C: 32 } as Record<string, number>;
const kinds = ['nucleo-f446re', 'nucleo-l476rg'];

describe.each(kinds)('%s pins', (kind) => {
  const b = MCU_CATALOG.find((x) => x.kind === kind)!;
  const pin = (id: string) => b.pins.find((p) => p.id === id)!;
  it('every Arduino name sits on the ST pin and gpio = port base + bit', () => {
    for (const [ard, st] of Object.entries(MAP)) {
      const p = b.pins.find((x) => x.arduinoName === ard)!;
      expect(p?.id).toBe(st);
      expect(p.gpioNumber).toBe(base[st[1]] + Number(st.slice(2)));
    }
  });
  it('A0..A5 are ADC with channel = A-number; I2C is D14/D15, UART D0/D1, SPI D10-D13, PWM as documented', () => {
    for (let n = 0; n < 6; n++) { const p = b.pins.find((x) => x.arduinoName === `A${n}`)!; expect([p.type, p.adcChannel]).toEqual(['adc', n]); }
    const ty = (a: string) => b.pins.find((x) => x.arduinoName === a)!.type;
    expect([ty('D14'), ty('D15')]).toEqual(['i2c_sda', 'i2c_scl']);
    expect([ty('D0'), ty('D1')]).toEqual(['uart_rx', 'uart_tx']);
    expect([ty('D10'), ty('D11'), ty('D12'), ty('D13')]).toEqual(['spi_cs', 'spi_mosi', 'spi_miso', 'spi_sck']);
    for (const d of ['D3', 'D5', 'D6', 'D9']) expect(ty(d)).toBe('pwm');
  });
  it('LED is PA5 (D13) and no pin claims 5 V tolerance', () => {
    expect(b.builtInLedGpio).toBe(5);
    expect(pin('PA5').arduinoName).toBe('D13');
    expect(b.pins.filter((p) => p.fiveVoltTolerant)).toEqual([]);
  });
  it('keeps the power pins by id', () => {
    for (const id of ['3V3', '5V', 'VIN', 'GND', 'IOREF', 'RESET', 'AREF']) expect(pin(id)).toBeDefined();
  });
});

const wire = (id: string, a: [string, string], c: [string, string]) => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: c[0], pinId: c[1] } });
function run(kind: string, code: string, components: any[], wires: any[], lang = 'arduino', file = 'main.ino') {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: kind, x: 0, y: 0, activeFileGroupId: 'g', languageMode: lang, serialBaudRate: 9600, libraries: [] }],
    fileGroups: { g: [{ name: file, content: code }] }, components, wires } as any);
  for (let i = 0; i < 25; i++) e.step(20);
  return { out: Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '', e };
}

describe.each(kinds)('%s behaviour on the real pins', (kind) => {
  it('sketch constants: LED_BUILTIN 5, D13 5, D14 25, A0 0, A2 4, A4 33', () => {
    const { out } = run(kind, 'void setup(){ Serial.begin(9600); Serial.println(LED_BUILTIN); Serial.println(D13); Serial.println(D14); Serial.println(A0); Serial.println(A2); Serial.println(A4); }\nvoid loop(){}', [], []);
    expect(out.split(/\r?\n/).filter(Boolean).map(Number)).toEqual([5, 5, 25, 0, 4, 33]);
  });
  it.each([['A0', 'PA0'], ['A3', 'PB0'], ['A5', 'PC0']])('analogRead(%s) reads a pot wired to %s', (name, id) => {
    const { out } = run(kind, `void setup(){ Serial.begin(9600); delay(30); Serial.println(analogRead(${name})); }\nvoid loop(){}`,
      [{ id: 'pot', kind: 'potentiometer', x: 300, y: 0, props: { position: 0.5 } }],
      [wire('a', ['b', '3V3'], ['pot', 'VCC']), wire('c', ['b', 'GND'], ['pot', 'GND']), wire('d', ['b', id], ['pot', 'SIG'])]);
    const v = Number(out.split(/\r?\n/).filter(Boolean)[0]);
    expect(v).toBeGreaterThan(300); expect(v).toBeLessThan(4000);
  });
  it('an I2C scan finds a DS3231 on D14/D15 (PB9/PB8)', () => {
    const { out } = run(kind, '#include <Wire.h>\nvoid setup() { Serial.begin(9600); Wire.begin(); for (int a = 1; a < 127; a++) { Wire.beginTransmission(a); if (Wire.endTransmission() == 0) { Serial.print("found 0x"); Serial.println(a, HEX); } } }\nvoid loop() {}',
      [{ id: 'dev', kind: 'ds3231-rtc', x: 300, y: 0 }, { id: 'v', kind: 'power-3v3', x: 0, y: 300 }, { id: 'g', kind: 'power-gnd', x: 0, y: 340 }],
      [wire('w1', ['b', 'PB9'], ['dev', 'SDA']), wire('w2', ['b', 'PB8'], ['dev', 'SCL']), wire('w3', ['v', 'OUT'], ['dev', 'VCC']), wire('w4', ['g', 'GND'], ['dev', 'GND'])]);
    expect(out).toContain('found 0x68');
  });
  it('digitalWrite(D13) drives PA5: a jumper to D12 (PA6) reads HIGH, and no pin notice appears', () => {
    const { e, out } = run(kind, 'void setup(){ Serial.begin(9600); pinMode(D13, OUTPUT); pinMode(D12, INPUT); digitalWrite(D13, HIGH); delay(30); Serial.println(digitalRead(D12)); }\nvoid loop(){}', [], [wire('j', ['b', 'PA5'], ['b', 'PA6'])]);
    expect(out.trim()).toBe('1');
    expect(JSON.stringify(e.getProtocolEvents())).not.toMatch(/does not have|not a pin/);
  });
});

describe('saved projects with the old Uno ids on the Nucleo', () => {
  const mk = (pin: string) => normalizeTcsProject(JSON.parse(JSON.stringify({
    format: 'tarboush-project', version: 1, exportedAt: '', name: 'old', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'nucleo-f446re', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [] }, components: [{ id: 'l1', kind: 'led-red', x: 0, y: 0 }],
    wires: [{ id: 'w1', from: { nodeId: 'b', pinId: pin }, to: { nodeId: 'l1', pinId: 'A' } }] })));
  it.each(['D13', 'A0'])('a wire on old id %s is kept with one note; PA5 and 3V3 load clean', (pin) => {
    const r = mk(pin);
    expect(r.project.wires).toHaveLength(1);
    expect(r.diagnostics.filter((d) => d.includes('does not have'))).toHaveLength(1);
    for (const ok of ['PA5', '3V3']) expect(mk(ok).diagnostics.filter((d) => d.includes('does not have'))).toEqual([]);
  });
});
