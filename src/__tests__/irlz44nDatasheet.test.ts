// IRLZ44N (International Rectifier / Infineon PD-94831, pages 1 and 2) against the solver. The datasheet gives MAX values:
// RDS(on) 0.022 ohm at VGS 10 V ID 25 A, 0.025 at VGS 5 V ID 25 A, 0.035 at VGS 4 V ID 21 A; VGS(th) 1.0 to 2.0 V; VSD 1.3 V max at IS 25 A.
// The model applies the catalog 0.022 at VGS 5 V (see the card), so these tests state how it compares, including where it is above a maximum.
import { describe, expect, it } from 'vitest';
import { COMPONENT_CATALOG } from '../catalog/componentCatalog';
import { circuit, run, wire } from './golden/harness';

const R = 0.1;
/** Drain voltage and current with a supply behind 0.1 ohm, source at ground. */
const onState = (supply: number, vgs: number) => {
  const t = run(circuit(
    [{ id: 'v', kind: 'power-5v', props: { voltage: supply } }, { id: 'vg', kind: 'power-5v', props: { voltage: vgs } }, { id: 'g', kind: 'power-gnd' }, { id: 'rl', kind: 'resistor', props: { resistance: R } }, { id: 'q', kind: 'mosfet-irlz44n' }],
    [wire('1', ['v', 'OUT'], ['rl', 'A']), wire('2', ['rl', 'B'], ['q', 'D']), wire('3', ['q', 'S'], ['g', 'GND']), wire('4', ['vg', 'OUT'], ['q', 'G']), wire('5', ['v', 'GND'], ['g', 'GND']), wire('6', ['vg', 'GND'], ['g', 'GND'])]), 3).tel;
  const vd = t.nodeVoltages['q:D'];
  const id = (supply - vd) / R;
  return { vd, id, rdsOhm: vd / id };
};

describe('mosfet-irlz44n against the datasheet', () => {
  it('catalog: VDSS 55 V, ID 47 A, RDS(on) 22 mOhm (the 10 V maximum), VGS(th) 1.0 to 2.0 V with the model threshold inside it', () => {
    const p = COMPONENT_CATALOG.find((c) => c.kind === 'mosfet-irlz44n')!;
    expect(p.specs).toMatchObject({ Vds: '55V', Id: '47A', RdsOn: '22 mΩ' });
    const vth = Number(p.defaultProps?.vth);
    expect(vth).toBeGreaterThanOrEqual(1.0);
    expect(vth).toBeLessThanOrEqual(2.0);
  });
  it('VGS 5 V, ID about 25 A: the model RDS(on) is at or under the datasheet maximum 25 mOhm', () => {
    const s = onState(3, 5);
    expect(s.id).toBeGreaterThan(23);
    expect(s.id).toBeLessThan(27);
    expect(s.rdsOhm).toBeLessThanOrEqual(0.025);
  });
  it('VGS 4 V, ID about 21 A: the model RDS(on) is about 36.7 mOhm, 5 percent above the datasheet maximum 35 mOhm (known limit)', () => {
    const s = onState(3, 4);
    expect(s.id).toBeGreaterThan(20);
    expect(s.id).toBeLessThan(23);
    expect(s.rdsOhm).toBeGreaterThan(0.035);
    expect(s.rdsOhm).toBeLessThan(0.040);
  });
  it('body diode at IS about 25 A (drain and source swapped, gate off): generic junction, VSD under the datasheet 1.3 V maximum', () => {
    const t = run(circuit(
      [{ id: 'v', kind: 'power-5v', props: { voltage: 3.7 } }, { id: 'vg', kind: 'power-gnd' }, { id: 'g', kind: 'power-gnd' }, { id: 'rl', kind: 'resistor', props: { resistance: R } }, { id: 'q', kind: 'mosfet-irlz44n' }],
      [wire('1', ['v', 'OUT'], ['rl', 'A']), wire('2', ['rl', 'B'], ['q', 'S']), wire('3', ['q', 'D'], ['g', 'GND']), wire('4', ['q', 'G'], ['g', 'GND']), wire('5', ['v', 'GND'], ['g', 'GND'])]), 3).tel;
    const vsd = t.nodeVoltages['q:S'];
    const is = (3.7 - vsd) / R;
    expect(is).toBeGreaterThan(20);
    expect(is).toBeLessThan(30);
    expect(vsd).toBeLessThan(1.3);
  });
});
