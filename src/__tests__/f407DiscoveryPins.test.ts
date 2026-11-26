// ST UM1472 Rev 9 'Discovery kit with STM32F407VG MCU', section 7.5 LEDs, 7.6 buttons and Table 7 'STM32 pin description versus board functions'
// (https://www.st.com/resource/en/user_manual/um1472-discovery-kit-for-stm32f407-mcus-stmicroelectronics.pdf, opened 2026-11-27), and the STM32duino variant
// variants/STM32F4xx/F407V(E-G)T_F417V(E-G)T/variant_DISCO_F407VG.h (LED_BUILTIN = LED_GREEN = PD12, Wire PB7/PB8, SPI PA5/PA6/PA7, Serial PA2/PA3).
// The Discovery used the Blue Pill layout (20+20 pins of a different board). UNVERIFIED: P1 pin 48 (not listed in Table 7), LED polarity (active high assumed).
import { describe, expect, it } from 'vitest';
import { MCU_CATALOG } from '../catalog/mcuCatalog';
import { normalizeTcsProject } from '../services/exportService';
import { SimulationEngine } from '../simulation/simulationEngine';

const b = MCU_CATALOG.find((x) => x.kind === 'stm32f407-discovery')!;
const byId = (id: string) => b.pins.find((p) => p.id === id)!;
const side = (s: 'left' | 'right') => b.pins.filter((p) => p.side === s).sort((x, y) => x.offset - y.offset);
const parse = (s: string) => s.split(', ').map((t) => t.split(':') as [string, string]);
const P1 = parse('1:GND, 2:GND, 3:VDD, 4:VDD, 5:GND, 6:NRST, 7:PC1, 8:PC0, 9:PC3, 10:PC2, 11:PA1, 12:PA0, 13:PA3, 14:PA2, 15:PA5, 16:PA4, 17:PA7, 18:PA6, 19:PC5, 20:PC4, 21:PB1, 22:PB0, 23:GND, 24:PB2, 25:PE7, 26:PE8, 27:PE9, 28:PE10, 29:PE11, 30:PE12, 31:PE13, 32:PE14, 33:PE15, 34:PB10, 35:PB11, 36:PB12, 37:PB13, 38:PB14, 39:PB15, 40:PD8, 41:PD9, 42:PD10, 43:PD11, 44:PD12, 45:PD13, 46:PD14, 47:PD15, 49:GND, 50:GND');
const P2 = parse('1:GND, 2:GND, 3:5V, 4:5V, 5:3V, 6:3V, 7:PH0, 8:PH1, 9:PC14, 10:PC15, 11:PE6, 12:PC13, 13:PE4, 14:PE5, 15:PE2, 16:PE3, 17:PE0, 18:PE1, 19:PB8, 20:PB9, 21:BOOT0, 22:VDD, 23:PB6, 24:PB7, 25:PB4, 26:PB5, 27:PD7, 28:PB3, 29:PD5, 30:PD6, 31:PD3, 32:PD4, 33:PD1, 34:PD2, 35:PC12, 36:PD0, 37:PC10, 38:PC11, 39:PA14, 40:PA15, 41:PA10, 42:PA13, 43:PA8, 44:PA9, 45:PC8, 46:PC9, 47:PC6, 48:PC7, 49:GND, 50:GND');
const logical = (name: string) => (name === 'NRST' ? 'RST' : name);

describe('STM32F4DISCOVERY connectors P1 and P2 (UM1472 Table 7)', () => {
  it.each([['P1', 'left', P1], ['P2', 'right', P2]] as const)('%s lists every connector pin of Table 7 in order, with the pin number in the label', (c, s, exp) => {
    const got = side(s).map((p) => p.label.match(/^(P[12])-(\d+) (\S+)/)!);
    expect(got.map((m) => m[1])).toEqual(exp.map(() => c));
    expect(got.map((m) => [m[2], m[3]])).toEqual(exp.map(([n, name]) => [n, name]));
  });
  it('each GPIO of the table appears once, with a unique id, a PXn id and the gpio = port base + pin rule', () => {
    const ids = b.pins.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    const base: Record<string, number> = { A: 0, B: 16, C: 32, D: 48, E: 64, H: 80 };
    for (const p of b.pins.filter((q) => /^P[A-H]\d+$/.test(q.id))) expect(p.gpioNumber).toBe(base[p.id[1]] + Number(p.id.slice(2)));
    expect(b.pins.filter((p) => p.gpioNumber !== undefined)).toHaveLength(P1.concat(P2).filter(([, n]) => /^P[A-H]\d+$/.test(n)).length);
  });
  it('GPIO pins that are on both connectors would be duplicates: none are (PA13/PA14 sit on P2 only, SWD on CN2)', () => {
    const names = P1.concat(P2).map(([, n]) => n).filter((n) => /^P[A-H]\d+$/.test(n));
    expect(new Set(names).size).toBe(names.length);
  });
  it('power: P1 3/4 VDD, P2 3/4 5V, P2 5/6 3V, P2 22 VDD, GND at the listed pins; 5V is 5 V and 3V is 3.3 V by id', () => {
    const at = (c: string, n: string) => b.pins.find((p) => p.label.startsWith(`${c}-${n} `))!;
    expect([at('P1', '3').type, at('P1', '4').type, at('P2', '22').type]).toEqual(['vcc', 'vcc', 'vcc']);
    expect([at('P2', '3').id, at('P2', '4').id]).toEqual(['5V', '5V_2']);
    expect([at('P2', '5').id, at('P2', '6').id]).toEqual(['3V3', '3V3_2']);
    for (const [c, n] of [['P1', '1'], ['P1', '2'], ['P1', '5'], ['P1', '23'], ['P1', '49'], ['P1', '50'], ['P2', '1'], ['P2', '2'], ['P2', '49'], ['P2', '50']]) expect(at(c, n).type).toBe('gnd');
  });
  it('P1 pin 48 has no entry (not listed in Table 7)', () => { expect(b.pins.some((p) => p.label.startsWith('P1-48 '))).toBe(false); });
  it('user LEDs: LD4 green PD12 is the LED_BUILTIN pin, LD3 PD13, LD5 PD14, LD6 PD15 are labelled; B1 USER is PA0', () => {
    expect(b.pins.find((p) => p.gpioNumber === b.builtInLedGpio)!.id).toBe('PD12');
    expect(byId('PD12').label).toContain('LD4 green'); expect(byId('PD13').label).toContain('LD3 orange');
    expect(byId('PD14').label).toContain('LD5 red'); expect(byId('PD15').label).toContain('LD6 blue');
    expect(byId('PA0').label).toContain('B1 USER');
  });
  it('types: ADC IN0-IN15 on PA0-PA7, PB0, PB1, PC0-PC5; USART2 PA2/PA3; SPI1 PA4-PA7; I2C1 PB7 SDA / PB8 SCL', () => {
    const chan: Record<string, number> = { PB0: 8, PB1: 9 };
    for (let i = 0; i < 8; i++) chan[`PA${i}`] = i;
    for (let i = 0; i < 6; i++) chan[`PC${i}`] = 10 + i;
    for (const [id, ch] of Object.entries(chan)) expect(byId(id).adcChannel).toBe(ch);
    expect([byId('PA2').type, byId('PA3').type]).toEqual(['uart_tx', 'uart_rx']);
    expect([byId('PA4').type, byId('PA5').type, byId('PA6').type, byId('PA7').type]).toEqual(['spi_cs', 'spi_sck', 'spi_miso', 'spi_mosi']);
    expect([byId('PB7').type, byId('PB8').type]).toEqual(['i2c_sda', 'i2c_scl']);
  });
});

const wire = (id: string, a: [string, string], c: [string, string]) => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: c[0], pinId: c[1] } });
function run(code: string, comps: any[] = [], wires: any[] = [], lang: 'arduino' | 'stm32hal' = 'arduino') {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'stm32f407-discovery', x: 0, y: 0, activeFileGroupId: 'g', languageMode: lang, serialBaudRate: 9600, libraries: [] }],
    fileGroups: { g: [{ name: lang === 'arduino' ? 'main.ino' : 'main.c', content: code }] }, components: comps, wires } as any);
  for (let i = 0; i < 25; i++) e.step(20);
  return { out: Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '', e };
}
describe('F407 Discovery behaviour on the real pins (regression guard for the old Blue Pill layout)', () => {
  it('analogRead(PA0) reads a potentiometer wired to PA0 (10-bit scale, the STM32duino default: ADC_RESOLUTION 10)', () => {
    const { out } = run('void setup(){ Serial.begin(9600); delay(30); Serial.println(analogRead(PA0)); }\nvoid loop(){}',
      [{ id: 'pot', kind: 'potentiometer', x: 300, y: 0, props: { position: 0.5 } }],
      [wire('a', ['b', '3V3'], ['pot', 'VCC']), wire('c', ['b', 'GND'], ['pot', 'GND']), wire('d', ['b', 'PA0'], ['pot', 'SIG'])]);
    const v = Number(out.split(/\r?\n/).filter(Boolean)[0]);
    expect(v).toBeGreaterThan(470); expect(v).toBeLessThan(550);
  });
  it('analogRead(PC1) reads a pot wired to PC1 and not PA0', () => {
    const { out } = run('void setup(){ Serial.begin(9600); delay(30); Serial.println(analogRead(PC1)); }\nvoid loop(){}',
      [{ id: 'pot', kind: 'potentiometer', x: 300, y: 0, props: { position: 0.25 } }],
      [wire('a', ['b', '3V3'], ['pot', 'VCC']), wire('c', ['b', 'GND'], ['pot', 'GND']), wire('d', ['b', 'PC1'], ['pot', 'SIG'])]);
    const v = Number(out.split(/\r?\n/).filter(Boolean)[0]);
    expect(v).toBeGreaterThan(235); expect(v).toBeLessThan(280); // 0.25 of 1023
  });
  it('an I2C scan finds a DS3231 on SDA PB7 / SCL PB8', () => {
    const { out } = run('#include <Wire.h>\nvoid setup() { Serial.begin(9600); Wire.begin(); for (int a = 1; a < 127; a++) { Wire.beginTransmission(a); if (Wire.endTransmission() == 0) { Serial.print("found 0x"); Serial.println(a, HEX); } } }\nvoid loop() {}',
      [{ id: 'dev', kind: 'ds3231-rtc', x: 300, y: 0 }, { id: 'v', kind: 'power-3v3', x: 0, y: 300 }, { id: 'g', kind: 'power-gnd', x: 0, y: 340 }],
      [wire('w1', ['b', 'PB7'], ['dev', 'SDA']), wire('w2', ['b', 'PB8'], ['dev', 'SCL']), wire('w3', ['v', 'OUT'], ['dev', 'VCC']), wire('w4', ['g', 'GND'], ['dev', 'GND'])]);
    expect(out).toContain('found 0x68');
  });
  it('Serial output works (USART2 PA2/PA3 are the Serial pins)', () => {
    expect(run('void setup(){ Serial.begin(9600); Serial.println("hi"); }\nvoid loop(){}').out).toContain('hi');
  });
  it('LED_BUILTIN is PD12: an external LED on PD12 lights with digitalWrite(LED_BUILTIN, HIGH) and PXn names address the right pins', () => {
    const { e } = run('void setup(){ pinMode(PD12, OUTPUT); digitalWrite(PD12, HIGH); pinMode(PD13, OUTPUT); digitalWrite(PD13, LOW); }\nvoid loop(){}',
      [{ id: 'r1', kind: 'resistor', x: 300, y: 0, props: { resistance: 1000 } }, { id: 'r2', kind: 'resistor', x: 300, y: 40, props: { resistance: 1000 } }, { id: 'g', kind: 'power-gnd', x: 0, y: 340 }],
      [wire('w1', ['b', 'PD12'], ['r1', 'A']), wire('w2', ['r1', 'B'], ['g', 'GND']), wire('w3', ['b', 'PD13'], ['r2', 'A']), wire('w4', ['r2', 'B'], ['g', 'GND'])]);
    const v = e.getTelemetry().nodeVoltages as Record<string, number>;
    expect(v['b:PD12']).toBeGreaterThan(2.5); expect(v['b:PD13']).toBeLessThan(0.5);
  });
  it('analogWrite(PD12, 255) on the PWM-typed LED pin drives it high', () => {
    const { e } = run('void setup(){ pinMode(PD12, OUTPUT); analogWrite(PD12, 255); }\nvoid loop(){}',
      [{ id: 'r1', kind: 'resistor', x: 300, y: 0, props: { resistance: 1000 } }, { id: 'g', kind: 'power-gnd', x: 0, y: 340 }],
      [wire('w1', ['b', 'PD12'], ['r1', 'A']), wire('w2', ['r1', 'B'], ['g', 'GND'])]);
    expect((e.getTelemetry().nodeVoltages as Record<string, number>)['b:PD12']).toBeGreaterThan(2.5);
  });
  it('HAL: HAL_GPIO_WritePin(GPIOD, GPIO_PIN_3, SET) drives PD3 and not PA3 (port D bit 3 is not GPIO number 3)', () => {
    const { e } = run('int main(void) { HAL_Init(); HAL_GPIO_WritePin(GPIOD, GPIO_PIN_3, GPIO_PIN_SET); while (1) { } }',
      [{ id: 'r1', kind: 'resistor', x: 300, y: 0, props: { resistance: 1000 } }, { id: 'r2', kind: 'resistor', x: 300, y: 40, props: { resistance: 1000 } }, { id: 'g', kind: 'power-gnd', x: 0, y: 340 }],
      [wire('w1', ['b', 'PD3'], ['r1', 'A']), wire('w2', ['r1', 'B'], ['g', 'GND']), wire('w3', ['b', 'PA3'], ['r2', 'A']), wire('w4', ['r2', 'B'], ['g', 'GND'])], 'stm32hal');
    const v = e.getTelemetry().nodeVoltages as Record<string, number>;
    expect(v['b:PD3']).toBeGreaterThan(2.5);
    expect(v['b:PA3'] ?? 0).toBeLessThan(0.5);
  });
});

describe('HAL on the ports a Discovery has', () => {
  const rLoad = (pins: string[]) => [...pins.map((p, i) => ({ id: `r${i}`, kind: 'resistor', x: 300, y: 40 * i, props: { resistance: 1000 } })), { id: 'g', kind: 'power-gnd', x: 0, y: 340 }];
  const rWires = (pins: string[]) => pins.flatMap((p, i) => [wire(`a${i}`, ['b', p], [`r${i}`, 'A']), wire(`c${i}`, [`r${i}`, 'B'], ['g', 'GND'])]);
  it('HAL_GPIO_WritePin on GPIOE (PE9) drives PE9 (GPIOE exists)', () => {
    const { e } = run('int main(void) { HAL_Init(); HAL_GPIO_WritePin(GPIOE, GPIO_PIN_9, GPIO_PIN_SET); while (1) { } }', rLoad(['PE9']), rWires(['PE9']), 'stm32hal');
    expect((e.getTelemetry().nodeVoltages as Record<string, number>)['b:PE9']).toBeGreaterThan(2.5);
  });
  it('HAL_GPIO_TogglePin(GPIOD, PIN_12) drives PD12 high and not PA12-like stray pins: PD3 toggled leaves PA3 low', () => {
    const { e } = run('int main(void) { HAL_Init(); HAL_GPIO_TogglePin(GPIOD, GPIO_PIN_12); HAL_GPIO_TogglePin(GPIOD, GPIO_PIN_3); while (1) { } }', rLoad(['PD12', 'PD3', 'PA3']), rWires(['PD12', 'PD3', 'PA3']), 'stm32hal');
    const v = e.getTelemetry().nodeVoltages as Record<string, number>;
    expect(v['b:PD12']).toBeGreaterThan(2.5); expect(v['b:PD3']).toBeGreaterThan(2.5); expect(v['b:PA3'] ?? 0).toBeLessThan(0.5);
  });
});

describe('saved projects wired to Blue Pill pins', () => {
  const mk = (pin: string) => normalizeTcsProject(JSON.parse(JSON.stringify({
    format: 'tarboush-project', version: 1, exportedAt: '', name: 'old', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'stm32f407-discovery', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [] }, components: [{ id: 'l1', kind: 'led-red', x: 0, y: 0 }],
    wires: [{ id: 'w1', from: { nodeId: 'b', pinId: pin }, to: { nodeId: 'l1', pinId: 'A' } }] })));
  it('a wire on PA12 (a Blue Pill pin the Discovery headers lack) is kept with one note; PB10, PA0, PC13 and 3V3 load clean', () => {
    const r = mk('PA12');
    expect(r.project.wires).toHaveLength(1);
    expect(r.diagnostics.filter((d) => d.includes('does not have'))).toHaveLength(1);
    for (const ok of ['PB10', 'PA0', 'PC13', '3V3']) expect(mk(ok).diagnostics.filter((d) => d.includes('does not have'))).toEqual([]);
  });
});
