// IRF9540N card checks against the International Rectifier IRF9540NPbF sheet (PD-94790A): VGS(th) -2.0 to -4.0 V at -250 uA, RDS(on) 0.117 ohm max at
// VGS -10 V and ID -11 A, VSD -1.6 V max at IS -11 A, leads 1 gate, 2 drain, 3 source. The RDS(on), triode and saturation tests live in pmosfet.test.ts.
import { describe, expect, it } from 'vitest';
import { circuit, run, wire } from './golden/harness';
import { COMPONENT_CATALOG } from '../catalog/componentCatalog';

const part = COMPONENT_CATALOG.find((c) => c.kind === 'mosfet-irf9540')!;
const highSide = (supply: number) => (run(circuit([{ id: 'v', kind: 'power-5v', props: { voltage: supply } }, { id: 'g', kind: 'power-gnd' }, { id: 'rl', kind: 'resistor', props: { resistance: 1000 } }, { id: 'q', kind: 'mosfet-irf9540' }], [
  wire('1', ['v', 'OUT'], ['q', 'S']), wire('2', ['q', 'D'], ['rl', 'A']), wire('3', ['rl', 'B'], ['g', 'GND']), wire('4', ['q', 'G'], ['g', 'GND'])]), 5).tel as any).nodeVoltages['q:D'] as number;

describe('mosfet-irf9540 against IRF9540NPbF', () => {
  it('catalog threshold sits inside the datasheet band 2.0 to 4.0 V', () => {
    const v = (part.defaultProps as { vth: number }).vth;
    expect(v).toBeGreaterThanOrEqual(2); expect(v).toBeLessThanOrEqual(4);
  });
  it('below the datasheet minimum threshold (VSG 1.9 V) the part is off; above the maximum (4.1 V) it conducts', () => {
    expect(Math.abs(highSide(1.9))).toBeLessThan(0.01);
    expect(highSide(4.1)).toBeGreaterThan(4.0);
  });
  it('the body diode at about 1 A drops under the datasheet VSD maximum of 1.6 V', () => {
    const t = run(circuit([{ id: 'v', kind: 'power-5v', props: { voltage: 5 } }, { id: 'g', kind: 'power-gnd' }, { id: 'r', kind: 'resistor', props: { resistance: 4 } }, { id: 'q', kind: 'mosfet-irf9540' }], [
      wire('1', ['v', 'OUT'], ['r', 'A']), wire('2', ['r', 'B'], ['q', 'D']), wire('3', ['q', 'S'], ['g', 'GND']), wire('4', ['q', 'G'], ['q', 'S'])]), 5).tel as any;
    const vsd = t.nodeVoltages['q:D'] - t.nodeVoltages['q:S'];
    expect((5 - t.nodeVoltages['q:D']) / 4).toBeGreaterThan(0.9);
    expect(vsd).toBeLessThan(1.6); expect(vsd).toBeGreaterThan(0.5);
  });
  it('catalog spec shows RDS(on) as the datasheet maximum at its test condition', () => {
    expect((part.specs as Record<string, string>).RdsOn).toBe('0.117 Ω max @VGS -10V');
  });
  it('pins G, D and S exist, in the catalog, exactly as the sheet names them', () => {
    expect(part.pins.map((p) => p.id).sort()).toEqual(['D', 'G', 'S']);
  });
});
