// ST morpho connectors CN7 and CN10 of the Nucleo-64 boards, pin by pin from ST UM1724 Rev 17 (opened 2026-11-27):
//  - Table 29 "ST morpho connector on NUCLEO-F401RE, NUCLEO-F411RE, NUCLEO-F446RE" (used for nucleo-f446re)
//  - Table 32 "ST morpho connector on NUCLEO-L476RG" (used for nucleo-l476rg)
//    https://www.st.com/resource/en/user_manual/um1724-stm32-nucleo64-boards-mb1136-stmicroelectronics.pdf
// The two tables differ at one position: CN10 pin 18 is PB11 on the L476RG and "-" (not connected) on the F446RE.
// A signal that is on a morpho position AND on an ARDUINO connector is one net, so one catalog pin lists both positions in `morphoPos`.
// The tables give names only, so every morpho GPIO is typed `gpio`: no peripheral claim is made for them. CN7 pins 36/38 are "PC1 or PB9" / "PC0 or PB8" by
// solder bridge (Table 10); the catalog follows the shipped state (SB56/SB51 ON: PC1/PC0, as the Arduino A4/A5 already do).
// UNVERIFIED: AGND, VDD, VBAT, E5V, U5V and BOOT0 are modelled as passive pins (names from the table; no electrical behaviour is claimed); the table gives
// no voltage or tie for AGND/VDD, and U5V/E5V/BOOT0 jumper behaviour is not simulated.
// Windows and macOS are unverified.
import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';
import { MCU_CATALOG } from '../catalog/mcuCatalog';
import { normalizeTcsProject } from '../services/exportService';
import { SimulationEngine } from '../simulation/simulationEngine';

const CN7_ODD = ['PC10', 'PC12', 'VDD', 'BOOT0', '-', '-', 'PA13', 'PA14', 'PA15', 'GND', 'PB7', 'PC13', 'PC14', 'PC15', 'PH0', 'PH1', 'VBAT', 'PC2', 'PC3'];
const CN7_EVEN = ['PC11', 'PD2', 'E5V', 'GND', '-', 'IOREF', 'RESET', '+3.3V', '+5V', 'GND', 'GND', 'VIN', '-', 'PA0', 'PA1', 'PA4', 'PB0', 'PC1', 'PC0'];
const CN10_ODD = ['PC9', 'PB8', 'PB9', 'AVDD', 'GND', 'PA5', 'PA6', 'PA7', 'PB6', 'PC7', 'PA9', 'PA8', 'PB10', 'PB4', 'PB5', 'PB3', 'PA10', 'PA2', 'PA3'];
const CN10_EVEN = (pin18: string) => ['PC8', 'PC6', 'PC5', 'U5V', '-', 'PA12', 'PA11', 'PB12', pin18, 'GND', 'PB2', 'PB1', 'PB15', 'PB14', 'PB13', 'AGND', 'PC4', '-', '-'];

const BOARDS: Record<string, { table: string; pin18: string }> = {
  'nucleo-f446re': { table: 'Table 29', pin18: '-' },
  'nucleo-l476rg': { table: 'Table 32', pin18: 'PB11' },
};
const ID: Record<string, string> = { '+3.3V': '3V3', '+5V': '5V', AVDD: 'AREF' };
const idOf = (name: string) => ID[name] ?? name;

function positions(pin18: string): [string, string][] {
  const out: [string, string][] = [];
  const add = (cn: string, odd: string[], even: string[]) => {
    odd.forEach((n, i) => out.push([`${cn}-${2 * i + 1}`, n]));
    even.forEach((n, i) => out.push([`${cn}-${2 * i + 2}`, n]));
  };
  add('CN7', CN7_ODD, CN7_EVEN);
  add('CN10', CN10_ODD, CN10_EVEN(pin18));
  return out.filter(([, n]) => n !== '-');
}
const base: Record<string, number> = { A: 0, B: 16, C: 32, D: 48, H: 80 };
const PASSIVE = ['VDD', 'BOOT0', 'VBAT', 'E5V', 'U5V', 'AGND', 'AREF', 'RESET'];
const ledger = readFileSync(`${__dirname}/../../docs/ledgers/sources.json`, 'utf8');
const UM = 'https://www.st.com/resource/en/user_manual/um1724-stm32-nucleo64-boards-mb1136-stmicroelectronics.pdf';

describe.each(Object.entries(BOARDS))('%s morpho connectors against UM1724', (kind, { table, pin18 }) => {
  const b = MCU_CATALOG.find((x) => x.kind === kind)!;
  const pos = positions(pin18);
  const pinById = (id: string) => b.pins.find((p) => p.id === id);
  it(`${table} has the named positions on CN7 and CN10 once the "-" (not connected) ones are removed`, () => {
    // CN7: 38 positions, "-" at 9, 11, 10, 26 -> 34. CN10: 38 positions, "-" at 10, 36, 38 and (F446RE only) 18 -> 34 or 35.
    expect(pos.filter(([p]) => p.startsWith('CN7-'))).toHaveLength(34);
    expect(pos.filter(([p]) => p.startsWith('CN10-'))).toHaveLength(pin18 === '-' ? 34 : 35);
  });
  it.each(pos)('%s (%s) is on the catalog pin with that name', (position, name) => {
    const p = pinById(idOf(name === 'GND' ? 'GND' : name));
    expect(p, `${position} ${name} has no catalog pin`).toBeDefined();
    expect((p as any).morphoPos ?? []).toContain(position);
  });
  it('no pin claims a morpho position the table does not list for it', () => {
    const want = new Map<string, string[]>();
    for (const [position, name] of pos) want.set(idOf(name), [...(want.get(idOf(name)) ?? []), position]);
    for (const p of b.pins) expect([...((p as any).morphoPos ?? [])].sort(), p.id).toEqual([...(want.get(p.id) ?? [])].sort());
  });
  it('the board has exactly the port pins the tables and the Arduino header name, and no other', () => {
    const names = new Set(pos.map(([, n]) => n).filter((n) => /^P[A-H]\d+$/.test(n)));
    const arduino = ['PA0', 'PA1', 'PA4', 'PB0', 'PC1', 'PC0', 'PB8', 'PB9', 'PA5', 'PA6', 'PA7', 'PB6', 'PC7', 'PA9', 'PA8', 'PB10', 'PB4', 'PB5', 'PB3', 'PA10', 'PA2', 'PA3'];
    for (const a of arduino) names.add(a);
    expect(b.pins.filter((p) => p.stmPort).map((p) => p.id).sort()).toEqual([...names].sort());
  });
  it('every port pin has stmPort/stmPin, gpio = port base + bit (A 0, B 16, C 32, D 48, H 80) and a unique gpio number', () => {
    const g = b.pins.filter((p) => p.stmPort);
    for (const p of g) {
      expect([p.stmPort, p.stmPin]).toEqual([p.id[1], Number(p.id.slice(2))]);
      expect(p.gpioNumber).toBe(base[p.id[1]] + Number(p.id.slice(2)));
    }
    expect(new Set(g.map((p) => p.gpioNumber)).size).toBe(g.length);
    expect(new Set(b.pins.map((p) => p.id)).size).toBe(b.pins.length);
  });
  it('morpho-only port pins are plain gpio with no peripheral, ADC or tolerance claim; SWD pins carry the ST-LINK note', () => {
    const arduino = new Set(b.pins.filter((p) => p.arduinoName).map((p) => p.id));
    for (const p of b.pins.filter((q) => q.stmPort && !arduino.has(q.id))) {
      expect([p.id, p.type, p.adcChannel, p.fiveVoltTolerant]).toEqual([p.id, 'gpio', undefined, undefined]);
    }
    for (const id of ['PA13', 'PA14']) expect(pinById(id)!.strappingNote).toMatch(/ST-LINK/);
    expect(pinById('BOOT0')!.strappingNote).toMatch(/LOW/);
  });
  it('power and special pins have the modelled type', () => {
    for (const id of PASSIVE) expect([id, pinById(id)!.type]).toEqual([id, 'passive']);
    for (const id of ['3V3', '5V', 'VIN', 'IOREF']) expect(pinById(id)!.type).toBe('vcc');
    expect(pinById('GND')!.type).toBe('gnd');
  });
  it('PB11 exists only on the L476RG', () => {
    expect(!!pinById('PB11')).toBe(kind === 'nucleo-l476rg');
  });
  it('morpho pins sit inside the board and do not overlap another pin on the same side', () => {
    for (const side of ['left', 'right'] as const) {
      const off = b.pins.filter((p) => p.side === side).map((p) => p.offset).sort((x, y) => x - y);
      expect(new Set(off).size).toBe(off.length);
      expect(off[off.length - 1]).toBeLessThan(b.height);
    }
  });
});

describe('Nucleo cards and ledger', () => {
  it.each(Object.keys(BOARDS))('%s card exists, is labelled, cites UM1724 and the ledger has it', (k) => {
    const card = readFileSync(`${__dirname}/../../docs/validation/boards/${k}.md`, 'utf8');
    expect(card).toContain('`generic-model`');
    expect(card).toContain(UM);
    expect(card).toContain(BOARDS[k].table);
    expect(card).toContain('UNVERIFIED');
    expect(ledger).toContain(UM);
    expect(ledger).not.toMatch(/Morpho CN7\/CN10 not modelled/);
  });
});

describe('saved projects keep working with the morpho pins added', () => {
  it.each([['nucleo-f446re'], ['nucleo-l476rg']])('%s: old Arduino-header pin ids load clean and a morpho pin id loads clean', (kind) => {
    const mk = (pin: string) => normalizeTcsProject(JSON.parse(JSON.stringify({
      format: 'tarboush-project', version: 1, exportedAt: '', name: 'old', activeBoardId: 'b',
      boards: [{ id: 'b', boardKind: kind, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
      fileGroups: { g: [] }, components: [{ id: 'l1', kind: 'led-red', x: 0, y: 0 }],
      wires: [{ id: 'w1', from: { nodeId: 'b', pinId: pin }, to: { nodeId: 'l1', pinId: 'A' } }] })));
    for (const ok of ['PA5', 'PA0', 'PB9', '3V3', 'GND', 'IOREF', 'RESET', 'AREF', 'PC10', 'PD2']) expect(mk(ok).diagnostics.filter((d) => d.includes('does not have')), ok).toEqual([]);
  });
});

// Regression on the real pins before and after the morpho pins were added (the same sketches pass on develop): analogRead, I2C scan, UART and PWM, plus the new pins.
// analogRead(A0..), I2C scan and digitalWrite are in nucleoPins.test.ts (unchanged). SPI has no runtime behaviour to guard (unknownMethod.test.ts); the spi_* types are asserted in nucleoPins.test.ts.
const wire = (id: string, a: [string, string], c: [string, string]) => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: c[0], pinId: c[1] } });
function run(kind: string, code: string, components: any[], wires: any[], lang = 'arduino', file = 'main.ino') {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: kind, x: 0, y: 0, activeFileGroupId: 'g', languageMode: lang, serialBaudRate: 9600, libraries: [] }],
    fileGroups: { g: [{ name: file, content: code }] }, components, wires } as any);
  for (let i = 0; i < 25; i++) e.step(20);
  return { out: Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '', e };
}
const load = (pins: string[]) => [...pins.map((_, i) => ({ id: `r${i}`, kind: 'resistor', x: 300, y: 40 * i, props: { resistance: 1000 } })), { id: 'g', kind: 'power-gnd', x: 0, y: 340 }];
const wires = (pins: string[]) => pins.flatMap((p, i) => [wire(`a${i}`, ['b', p], [`r${i}`, 'A']), wire(`c${i}`, [`r${i}`, 'B'], ['g', 'GND'])]);

describe.each(Object.keys(BOARDS))('%s behaviour with the morpho pins present', (kind) => {
  it('UART: Serial output works on D0/D1', () => {
    expect(run(kind, 'void setup(){ Serial.begin(9600); Serial.println("hi"); }\nvoid loop(){}', [], []).out).toContain('hi');
  });
  it('PWM: analogWrite(D9, 255) drives PC7 high', () => {
    const { e } = run(kind, 'void setup(){ pinMode(D9, OUTPUT); analogWrite(D9, 255); }\nvoid loop(){}', load(['PC7']), wires(['PC7']));
    expect((e.getTelemetry().nodeVoltages as Record<string, number>)['b:PC7']).toBeGreaterThan(2.5);
  });
  it('HAL: HAL_GPIO_WritePin drives morpho-only pins on ports C, D and H (PC10, PD2, PH1) and leaves the neighbours low', () => {
    const { e } = run(kind, 'int main(void) { HAL_Init(); HAL_GPIO_WritePin(GPIOC, GPIO_PIN_10, GPIO_PIN_SET); HAL_GPIO_WritePin(GPIOD, GPIO_PIN_2, GPIO_PIN_SET); HAL_GPIO_WritePin(GPIOH, GPIO_PIN_1, GPIO_PIN_SET); while (1) { } }',
      load(['PC10', 'PD2', 'PH1', 'PC11', 'PH0']), wires(['PC10', 'PD2', 'PH1', 'PC11', 'PH0']), 'stm32hal');
    const v = e.getTelemetry().nodeVoltages as Record<string, number>;
    for (const id of ['PC10', 'PD2', 'PH1']) expect(v[`b:${id}`], id).toBeGreaterThan(2.5);
    for (const id of ['PC11', 'PH0']) expect(v[`b:${id}`] ?? 0, id).toBeLessThan(0.5);
  });
  it('Arduino digitalWrite on a morpho-only pin by number: pinMode(PC10) HIGH drives PC10', () => {
    const { e } = run(kind, 'void setup(){ pinMode(PC10, OUTPUT); digitalWrite(PC10, HIGH); }\nvoid loop(){}', load(['PC10']), wires(['PC10']));
    expect((e.getTelemetry().nodeVoltages as Record<string, number>)['b:PC10']).toBeGreaterThan(2.5);
  });
});
