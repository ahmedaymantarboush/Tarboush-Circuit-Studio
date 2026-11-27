// NodeMCU DevKit v1.0 A0: header A0 -> R13 220k -> ADC node, R14 100k from that node to GND (schematic page 7). The ESP8266EX TOUT input range is 0 to 1.0 V (datasheet 4.9).
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';
import { normalizeTcsProject } from '../services/exportService';
import { MCU_CATALOG } from '../catalog/mcuCatalog';

const wire = (id: string, a: [string, string], b: [string, string]) => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: b[0], pinId: b[1] } });
function run(board: string, pin: string, position: number, customBoards: any[] = [], vcc = '3V3', skipNormalize = false) {
  const raw = JSON.parse(JSON.stringify({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'Adc', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: board, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: 'void setup(){ Serial.begin(9600); delay(30); Serial.println(analogRead(A0)); }\nvoid loop(){ delay(1000); }' }] },
    customBoards, components: [{ id: 'pot', kind: 'potentiometer', x: 300, y: 0, props: { position } }],
    wires: [wire('a', ['b', vcc], ['pot', 'VCC']), wire('c', ['b', 'GND'], ['pot', 'GND']), wire('d', ['b', pin], ['pot', 'SIG'])] }));
  // the same path an imported .tcs file takes
  const proj: any = skipNormalize ? { ...raw, customBoards } : normalizeTcsProject(raw).project;
  const e = new SimulationEngine(proj, proj.customBoards ?? []);
  for (let i = 0; i < 5; i++) e.step(20);
  const out = Number(((Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/).filter(Boolean))[0]);
  const notices = (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => String(x.summary));
  return { out, notices };
}
const read = (board: string, pin: string, position: number) => run(board, pin, position).out;
const def: any = (MCU_CATALOG as any[]).find((b) => b.kind === 'esp8266-nodemcu');

describe('NodeMCU A0 divider', () => {
  it('the board declares R13 220k, R14 100k and a 1.0 V full scale', () => {
    expect(def.adcDivider).toEqual({ rTopOhm: 220000, rBottomOhm: 100000, fullScaleV: 1 });
  });
  it('3.3 V on A0 clips at 1023 (1.031 V at the ADC node is above the 1.0 V range); the pot floor reads under 12', () => {
    expect(read('esp8266-nodemcu', 'A0', 1)).toBe(1023);
    expect(read('esp8266-nodemcu', 'A0', 0)).toBeLessThan(12);
  });
  it('half of 3.3 V reads 527, not 511 (1.65 V * 100/320 = 0.5156 V of 1.0 V)', () => {
    expect(read('esp8266-nodemcu', 'A0', 0.5)).toBe(527);
  });
  it('a quarter of the pot travel reads 264 (the pot model is not exactly linear at the ends)', () => {
    expect(read('esp8266-nodemcu', 'A0', 0.25)).toBe(264);
  });
  it('the D1 mini declares the same divider (Wemos V3.0.0 schematic: R1 220k from A0, R2 100k to GND) and reads 527 at half travel', () => {
    const d1: any = (MCU_CATALOG as any[]).find((b) => b.kind === 'wemos-d1-mini');
    expect(d1.adcDivider).toEqual({ rTopOhm: 220000, rBottomOhm: 100000, fullScaleV: 1 });
    expect(read('wemos-d1-mini', 'A0', 0.5)).toBe(527);
    expect(read('wemos-d1-mini', 'A0', 1)).toBe(1023);
  });
  it('a board with no on-board divider (Pico W) declares none', () => {
    for (const k of ['rp2040-pico-w']) expect((MCU_CATALOG as any[]).find((b) => b.kind === k).adcDivider).toBeUndefined();
  });
  it('GPIO15 carries the boot note (schematic page 2: GPIO15 must keep LOW on every boot)', () => {
    const n = String(def.pins.find((p: any) => p.id === 'GPIO15').strappingNote ?? '');
    expect(n).toMatch(/strapping/i); expect(n).toMatch(/LOW/);
  });
});

describe('imported custom boards with a bad adcDivider (not trusted)', () => {
  const clone = (adcDivider: any) => [{ ...JSON.parse(JSON.stringify(def)), kind: 'esp8266-custom-adc', name: 'Custom ADC', isCustom: true, adcDivider }];
  const bad: Array<[string, any]> = [
    ['0 and 0 ohm', { rTopOhm: 0, rBottomOhm: 0, fullScaleV: 1 }],
    ['rBottom 0', { rTopOhm: 220000, rBottomOhm: 0, fullScaleV: 1 }],
    ['negative resistor', { rTopOhm: -5, rBottomOhm: 100000, fullScaleV: 1 }],
    ['full scale 0', { rTopOhm: 220000, rBottomOhm: 100000, fullScaleV: 0 }],
    ['negative full scale', { rTopOhm: 220000, rBottomOhm: 100000, fullScaleV: -1 }],
    ['NaN encoded as null', { rTopOhm: null, rBottomOhm: 100000, fullScaleV: 1 }],
    ['strings', { rTopOhm: '220000', rBottomOhm: '100000', fullScaleV: '1' }],
    ['missing fields', {}],
    ['Infinity as 1e999', { rTopOhm: 1e999, rBottomOhm: 100000, fullScaleV: 1 }],
    ['overflowing ratio', { rTopOhm: 1.7e308, rBottomOhm: 1e-300, fullScaleV: 1 }],
  ];
  for (const [name, d] of bad) {
    it(`${name}: finite plain VDD-linear reading and one notice`, () => {
      const r = run('esp8266-custom-adc', 'A0', 0.5, clone(d));
      expect(Number.isFinite(r.out)).toBe(true);
      expect(r.out).toBeGreaterThan(505); expect(r.out).toBeLessThan(518);
      expect(r.notices.filter((n) => /ADC divider values are not usable/.test(n)).length).toBe(1);
    });
  }
  // JSON cannot carry Infinity or NaN, so these values reach the engine only through a direct call; the runtime checks them itself
  for (const [name, d] of [['Infinity full scale', { rTopOhm: 220000, rBottomOhm: 100000, fullScaleV: Infinity }], ['NaN resistor', { rTopOhm: NaN, rBottomOhm: 100000, fullScaleV: 1 }], ['Infinity rBottom', { rTopOhm: 220000, rBottomOhm: Infinity, fullScaleV: 1 }], ['Infinity rTop', { rTopOhm: Infinity, rBottomOhm: 100000, fullScaleV: 1 }]] as Array<[string, any]>) {
    it(`${name} (direct, no JSON): plain reading and one notice`, () => {
      const r = run('esp8266-custom-adc', 'A0', 0.5, clone(d), '3V3', true);
      expect(r.out).toBeGreaterThan(505); expect(r.out).toBeLessThan(518);
      expect(r.notices.filter((n) => /ADC divider values are not usable/.test(n)).length).toBe(1);
    });
  }
  it('a valid divider on a custom board works and gives no notice', () => {
    const r = run('esp8266-custom-adc', 'A0', 0.5, clone({ rTopOhm: 220000, rBottomOhm: 100000, fullScaleV: 1 }));
    expect(r.out).toBe(527);
    expect(r.notices).toEqual([]);
  });
  it('a valid rTop of 0 ohm passes the whole voltage (no divider): 1.65 V of a 2.0 V range reads 844, no notice', () => {
    const r = run('esp8266-custom-adc', 'A0', 0.5, clone({ rTopOhm: 0, rBottomOhm: 100000, fullScaleV: 2 }));
    expect(r.out).toBe(844);
    expect(r.notices).toEqual([]);
  });
  it('huge but valid resistors (1e308 and 1e308, whose sum overflows) halve the voltage without overflow: 0.825 V of 1.0 V reads 844', () => {
    expect(run('esp8266-custom-adc', 'A0', 0.5, clone({ rTopOhm: 1e308, rBottomOhm: 1e308, fullScaleV: 1 })).out).toBe(844);
  });
});
