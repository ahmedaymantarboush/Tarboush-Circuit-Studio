import { describe, expect, it } from 'vitest';
import { MCU_CATALOG } from '../catalog/mcuCatalog';
import { normalizeTcsProject } from '../services/exportService';
import { validInternalLinks } from '../catalog/internalLinks';
import { SimulationEngine } from '../simulation/simulationEngine';
import { solveCircuitElectricalNetwork, createSpiceMemory } from '../simulation/spiceSolver';

// TI Tiva C Series TM4C123G LaunchPad User's Manual SPMU296 (https://www.ti.com/lit/ug/spmu296/spmu296.pdf, opened 2026-11-26),
// Tables 2-3 to 2-6 (J1 to J4) and Table 2-2 (user switches and RGB LED). J1 and J3 are the left stack, J2 and J4 the right stack.
const tiva = MCU_CATALOG.find((b) => b.kind === 'tiva-c-tm4c123')!;
const col = (side: 'left' | 'right') => tiva.pins.filter((p) => p.side === side).sort((a, b) => a.offset - b.offset).map((p) => p.id);
const J1 = ['3V3', 'PB5', 'PB0', 'PB1', 'PE4', 'PE5', 'PB4', 'PA5', 'PA6', 'PA7'];
const J3 = ['5V', 'GND2', 'PD0', 'PD1', 'PD2', 'PD3', 'PE1', 'PE2', 'PE3', 'PF1'];
const J2 = ['GND', 'PB2', 'PE0', 'PF0', 'RESET', 'PB7', 'PB6', 'PA4', 'PA3', 'PA2'];
const J4 = ['PF2', 'PF3', 'PB3', 'PC4', 'PC5', 'PC6', 'PC7', 'PD6', 'PD7', 'PF4'];

describe('TM4C123 LaunchPad headers', () => {
  it('left side is J1 then J3, right side is J2 then J4, in the manual\'s pin order', () => {
    expect(col('left')).toEqual([...J1, ...J3]);
    expect(col('right')).toEqual([...J2, ...J4]);
  });
  it('is not the Blue Pill layout any more (no VBAT, no PA0, no PC13)', () => {
    const ids = tiva.pins.map((p) => p.id);
    for (const bad of ['VBAT', 'PA0', 'PC13', 'PB12']) expect(ids).not.toContain(bad);
  });
  it('every GPIO pin has its own number (the Energia number, see tivaEnergiaNames.test.ts) and its port/pin in the id', () => {
    const g = tiva.pins.filter((p) => p.gpioNumber !== undefined);
    expect(g).toHaveLength(35);
    expect(new Set(g.map((p) => p.gpioNumber)).size).toBe(35);
    const pf4 = tiva.pins.find((p) => p.id === 'PF4')!;
    const pa2 = tiva.pins.find((p) => p.id === 'PA2')!;
    expect([pf4.gpioNumber, pa2.gpioNumber]).toEqual([31, 11]); // Energia pins_energia.h: PF_4 = 31, PA_2 = 11 (not port*8+bit)
  });
  it('analog inputs carry the manual\'s AIN numbers', () => {
    const ain = (id: string) => tiva.pins.find((p) => p.id === id)!.adcChannel;
    expect([ain('PE3'), ain('PE2'), ain('PE1'), ain('PD3'), ain('PD2'), ain('PD1'), ain('PD0'), ain('PE5'), ain('PE4'), ain('PB4'), ain('PB5'), ain('PE0')]).toEqual([0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11, 3]);
  });
  it('the RGB LED and the switches are documented with their pins', () => {
    const specs = tiva.specs as Record<string, string>;
    expect(specs['RGB LED']).toMatch(/PF1.*red/i);
    expect(specs['RGB LED']).toMatch(/PF2.*blue/i);
    expect(specs['RGB LED']).toMatch(/PF3.*green/i);
    expect(specs.Switches).toMatch(/PF4.*SW1/);
    expect(specs.Switches).toMatch(/PF0.*SW2/);
  });
  it('R9 and R10 are 0 ohm links as shipped (SPMU296 BOM: "R1-2, R9-16, R20, R26 ... 0 ohm"; schematic shows R9 and R10 as 0), declared as board links', () => {
    expect(String((tiva.specs as Record<string, string>)['R9/R10'])).toMatch(/PB6 is tied to PD0 and PB7 to PD1/);
    expect(tiva.internalLinks).toEqual([['PB6', 'PD0'], ['PB7', 'PD1']]);
  });
});

describe('saved projects wired to Blue Pill pins on the Tiva-C', () => {
  it('a wire on PC13 (not a Tiva pin) loads, is kept and gets a note; one on PB5 loads clean', () => {
    const mk = (pin: string) => normalizeTcsProject(JSON.parse(JSON.stringify({
      format: 'tarboush-project', version: 1, exportedAt: '', name: 'old', activeBoardId: 'b',
      boards: [{ id: 'b', boardKind: 'tiva-c-tm4c123', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
      fileGroups: { g: [{ name: 'main.ino', content: '' }] }, components: [{ id: 'l1', kind: 'led-red', x: 0, y: 0 }],
      wires: [{ id: 'w1', from: { nodeId: 'b', pinId: pin }, to: { nodeId: 'l1', pinId: 'A' } }] })));
    const bad = mk('PC13');
    expect(bad.project.wires).toHaveLength(1);
    expect(bad.diagnostics.filter((d) => d.includes('does not have'))).toHaveLength(1);
    expect(mk('PB5').diagnostics.filter((d) => d.includes('does not have'))).toEqual([]);
  });
});

describe('the R9/R10 links through the solver', () => {
  const volts = (fromPin: string, toPin: string) => {
    const p: any = { format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
      boards: [{ id: 'b', boardKind: 'tiva-c-tm4c123', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
      fileGroups: { g: [] }, components: [{ id: 'r', kind: 'resistor', x: 0, y: 0, props: { resistance: 10000 } }],
      wires: [{ id: 'w1', from: { nodeId: 'b', pinId: '5V' }, to: { nodeId: 'b', pinId: fromPin } }, { id: 'w2', from: { nodeId: 'b', pinId: toPin }, to: { nodeId: 'r', pinId: 'A' } }, { id: 'w3', from: { nodeId: 'b', pinId: 'GND' }, to: { nodeId: 'r', pinId: 'B' } }] };
    return solveCircuitElectricalNetwork(p, {}, createSpiceMemory(), 0.02, [], []).nodeVoltages[`b:${toPin}`] ?? 0;
  };
  it('5 V on PD0 reaches PB6 and 5 V on PD1 reaches PB7, in both directions', () => {
    expect(volts('PD0', 'PB6')).toBeCloseTo(5, 1);
    expect(volts('PB6', 'PD0')).toBeCloseTo(5, 1);
    expect(volts('PD1', 'PB7')).toBeCloseTo(5, 1);
  });
  it('pins that are not linked stay separate (PD0 does not reach PB7 or PD2)', () => {
    expect(volts('PD0', 'PB7')).toBeCloseTo(0, 1);
    expect(volts('PD0', 'PD2')).toBeCloseTo(0, 1);
  });
});

// internalLinks are untrusted when they come from an imported custom board.
describe('internalLinks on imported custom boards are validated', () => {
  const base = JSON.parse(JSON.stringify(tiva));
  const poison: Array<[string, unknown, number]> = [
    ['null entry', [null], 1],
    ['object entry', [{ a: 'PB6', b: 'PD0' }], 1],
    ['string entry', ['PB6PD0'], 1],
    ['wrong length (1)', [['PB6']], 1],
    ['wrong length (3)', [['PB6', 'PD0', 'PD1']], 1],
    ['non-string ids', [[1, 2]], 1],
    ['pin that does not exist', [['PB6', 'NOPE']], 1],
    ['self link', [['PB6', 'PB6']], 1],
    ['not an array', { PB6: 'PD0' }, 1],
    ['too many (40 valid links)', Array.from({ length: 40 }, () => ['PB6', 'PD0']), 8],
  ];
  const project = (links: unknown): any => ({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'p', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'custom-tiva', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [] }, customBoards: [{ ...base, kind: 'custom-tiva', name: 'Mine', internalLinks: links }],
    components: [{ id: 'r', kind: 'resistor', x: 0, y: 0, props: { resistance: 10000 } }],
    wires: [{ id: 'w1', from: { nodeId: 'b', pinId: '5V' }, to: { nodeId: 'b', pinId: 'PD0' } }, { id: 'w2', from: { nodeId: 'b', pinId: 'PB6' }, to: { nodeId: 'r', pinId: 'A' } }, { id: 'w3', from: { nodeId: 'b', pinId: 'GND' }, to: { nodeId: 'r', pinId: 'B' } }] });
  it.each(poison)('load: %s is dropped with a bilingual diagnostic, no throw', (_n, links, rejected) => {
    const r = normalizeTcsProject(JSON.parse(JSON.stringify(project(links))));
    const kept = (r.project.customBoards as any[])[0].internalLinks as unknown[] | undefined;
    // the 40-link list keeps the first 32 valid ones; every other poison list ends up empty
    expect(kept === undefined ? 0 : kept.length).toBe(rejected === 8 ? 32 : 0);
    const note = r.diagnostics.filter((d) => d.includes('internal link'));
    expect(note).toHaveLength(1);
    expect(note[0]).toContain(`${rejected} internal link`);
    expect(note[0]).toMatch(/[\u0600-\u06FF]/);
  });
  it.each(poison)('solve: %s does not throw even when it skips the loader, and links nothing', (_n, links) => {
    const p = project(links);
    const v = solveCircuitElectricalNetwork(p, {}, createSpiceMemory(), 0.02, p.customBoards, []).nodeVoltages['b:PB6'] ?? 0;
    expect(Number.isFinite(v)).toBe(true);
    if (!Array.isArray(links) || links.length < 40) expect(v).toBeCloseTo(0, 1);
  });
  it('a valid list loads clean and still links PD0 to PB6 in the solver', () => {
    const r = normalizeTcsProject(JSON.parse(JSON.stringify(project([['PB6', 'PD0']]))));
    expect(r.diagnostics.filter((d) => d.includes('internal link'))).toEqual([]);
    expect(solveCircuitElectricalNetwork(project([['PB6', 'PD0']]), {}, createSpiceMemory(), 0.02, project([['PB6', 'PD0']]).customBoards, []).nodeVoltages['b:PB6']).toBeCloseTo(5, 1);
  });
  it('the catalog Tiva links are all valid', () => {
    expect(validInternalLinks(tiva)).toEqual({ links: [['PB6', 'PD0'], ['PB7', 'PD1']], rejected: 0 });
  });
});

// Regression check against the old Blue Pill layout: what keyed off pin type must still work on the real pins.
describe('Tiva-C features keyed by pin type', () => {
  const wire = (id: string, a: [string, string], b: [string, string]) => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: b[0], pinId: b[1] } });
  const scan = (sda: string, scl: string) => {
    const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
      boards: [{ id: 'b', boardKind: 'tiva-c-tm4c123', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 9600, libraries: [] }],
      fileGroups: { g: [{ name: 'main.ino', content: '#include <Wire.h>\nvoid setup() { Serial.begin(9600); Wire.begin(); for (int a = 1; a < 127; a++) { Wire.beginTransmission(a); if (Wire.endTransmission() == 0) { Serial.print("found 0x"); Serial.println(a, HEX); } } }\nvoid loop() {}' }] },
      components: [{ id: 'dev', kind: 'ds3231-rtc', x: 300, y: 0 }, { id: 'v', kind: 'power-3v3', x: 0, y: 300 }, { id: 'g', kind: 'power-gnd', x: 0, y: 340 }],
      wires: [wire('w1', ['b', sda], ['dev', 'SDA']), wire('w2', ['b', scl], ['dev', 'SCL']), wire('w3', ['v', 'OUT'], ['dev', 'VCC']), wire('w4', ['g', 'GND'], ['dev', 'GND'])] } as any);
    for (let i = 0; i < 25; i++) e.step(20);
    return Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '';
  };
  it('an I2C scan finds a DS3231 on I2C0 (PB3/PB2) and on I2C1 (PA7/PA6)', () => {
    expect(scan('PB3', 'PB2')).toContain('found 0x68');
    expect(scan('PA7', 'PA6')).toContain('found 0x68');
  });
  it('pins typed per the manual: UART1 PB0/PB1, SSI0 PA2-PA5, I2C0 PB2/PB3, I2C1 PA6/PA7, AIN channels', () => {
    const t = (id: string) => tiva.pins.find((p) => p.id === id)!.type;
    expect([t('PB0'), t('PB1')]).toEqual(['uart_rx', 'uart_tx']);
    expect([t('PA5'), t('PA4'), t('PA3'), t('PA2')]).toEqual(['spi_mosi', 'spi_miso', 'spi_cs', 'spi_sck']);
    expect([t('PB2'), t('PB3'), t('PA6'), t('PA7')]).toEqual(['i2c_scl', 'i2c_sda', 'i2c_scl', 'i2c_sda']);
  });
  it('the spec says removing R9/R10 cannot be modelled yet', () => {
    expect(String((tiva.specs as Record<string, string>)['R9/R10'])).toMatch(/cannot yet model removing R9\/R10/);
  });
  it('the spec says PWM pins are not typed as PWM yet, and the pins in question are typed gpio', () => {
    expect(String((tiva.specs as Record<string, string>)['PWM'])).toMatch(/PF1-PF3.*not typed as PWM yet/);
    for (const id of ['PF1', 'PF2', 'PF3']) expect(tiva.pins.find((p) => p.id === id)!.type).toBe('gpio');
  });
});
