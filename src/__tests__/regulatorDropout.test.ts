// Linear regulators are not ideal sources: the output cannot exceed Vin - dropout and needs a ground pin. Dropout values: ST L7805 datasheet
// (Vd = 2 V typ at 1 A, Table 10 L7805C) and AMS1117 datasheet (1.1 V typ, 1.3 V max at 0.8 A). The model uses the typical value at rated current.
import { describe, expect, it } from 'vitest';
import { COMPONENT_CATALOG } from '../catalog/componentCatalog';
import { circuit, near, run, wire } from './golden/harness';

const reg = (kind: string, vin: number, gnd: boolean) => run(circuit(
  [{ id: 'v', kind: 'power-5v', props: { voltage: vin } }, { id: 'g', kind: 'power-gnd' }, { id: 'rl', kind: 'resistor', props: { resistance: 1e3 } }, { id: 'u', kind }],
  [wire('1', ['v', 'OUT'], ['u', 'IN']), wire('2', ['u', 'OUT'], ['rl', 'A']), wire('3', ['rl', 'B'], ['g', 'GND']), wire('4', ['v', 'GND'], ['g', 'GND']), ...(gnd ? [wire('5', ['u', 'GND'], ['g', 'GND'])] : [])]), 3).tel;

describe('linear regulator dropout and ground', () => {
  it('7805 with 12 V in holds 5.0 V', () => expect(near(reg('reg-7805', 12, true).nodeVoltages['u:OUT'], 5, 0.002)).toBe(true));
  it('7805 with 6 V in gives Vin - 2 V = 4.0 V, with 3 V in gives 1.0 V (never above the input)', () => {
    expect(near(reg('reg-7805', 6, true).nodeVoltages['u:OUT'], 4, 0.005)).toBe(true);
    expect(near(reg('reg-7805', 3, true).nodeVoltages['u:OUT'], 1, 0.005)).toBe(true);
  });
  it('AMS1117-3.3 with 5 V in holds 3.3 V, with 4 V in gives 4 - 1.1 = 2.9 V, with 3 V in gives 1.9 V', () => {
    expect(near(reg('reg-ams1117-3v3', 5, true).nodeVoltages['u:OUT'], 3.3, 0.002)).toBe(true);
    expect(near(reg('reg-ams1117-3v3', 4, true).nodeVoltages['u:OUT'], 2.9, 0.005)).toBe(true);
    expect(near(reg('reg-ams1117-3v3', 3, true).nodeVoltages['u:OUT'], 1.9, 0.005)).toBe(true);
  });
  it('input below set voltage + dropout raises a dropout warning; enough input does not', () => {
    expect(reg('reg-7805', 6, true).faults.find((x: any) => x.id === 'regulator-dropout-u')?.severity).toBe('warning');
    expect(reg('reg-7805', 12, true).faults.some((x: any) => x.id === 'regulator-dropout-u')).toBe(false);
  });
  it('GND pin not wired: no output (0 V) and a critical regulator-no-ground fault, instead of a made-up 5 V', () => {
    const t = reg('reg-7805', 12, false);
    expect(Math.abs(t.nodeVoltages['u:OUT'])).toBeLessThan(0.01);
    expect(t.faults.find((x: any) => x.id === 'regulator-no-ground-u')?.severity).toBe('critical');
    expect(reg('reg-7805', 12, true).faults.some((x: any) => x.id === 'regulator-no-ground-u')).toBe(false);
  });
  // LM317 (TI SLVS044Z): reference 1.25 V (1.2 to 1.3) between OUT and ADJ, VOUT = 1.25 x (1 + R2/R1) with the ADJ current term left out.
  const lm = (vin: number, r1: number, r2: number) => run(circuit(
    [{ id: 'v', kind: 'power-5v', props: { voltage: vin } }, { id: 'g', kind: 'power-gnd' }, { id: 'rl', kind: 'resistor', props: { resistance: 1e3 } },
      { id: 'r1', kind: 'resistor', props: { resistance: r1 } }, { id: 'r2', kind: 'resistor', props: { resistance: r2 } }, { id: 'u', kind: 'reg-lm317' }],
    [wire('1', ['v', 'OUT'], ['u', 'IN']), wire('2', ['u', 'OUT'], ['rl', 'A']), wire('3', ['rl', 'B'], ['g', 'GND']), wire('4', ['v', 'GND'], ['g', 'GND']),
      wire('6', ['u', 'OUT'], ['r1', 'A']), wire('7', ['r1', 'B'], ['u', 'ADJ']), wire('8', ['u', 'ADJ'], ['r2', 'A']), wire('9', ['r2', 'B'], ['g', 'GND'])]), 3).tel;
  it('LM317 follows its ADJ divider: R1 240, R2 720 gives 1.25 x 4 = 5.0 V; R2 2640 gives 15 V', () => {
    expect(near(lm(12, 240, 720).nodeVoltages['u:OUT'], 5, 0.01)).toBe(true);
    expect(near(lm(20, 240, 2640).nodeVoltages['u:OUT'], 15, 0.02)).toBe(true);
  });
  it('LM317 with ADJ at ground (R2 tiny) gives the 1.25 V reference and no regulator fault', () => {
    const tl = lm(12, 240, 1e-3);
    expect(near(tl.nodeVoltages['u:OUT'], 1.25, 0.01)).toBe(true);
    expect(tl.faults.some((f: any) => /^regulator-/.test(f.id))).toBe(false);
  });
  it('LM317 needs about 3 V of headroom (TI: reference holds for VIN - VOUT of 3 V or more): 6 V in for a 5 V setting gives 3 V and a dropout warning', () => {
    const tl = lm(6, 240, 720);
    expect(near(tl.nodeVoltages['u:OUT'], 3, 0.02)).toBe(true);
    expect(tl.faults.find((f: any) => f.id === 'regulator-dropout-u')?.severity).toBe('warning');
    expect(lm(12, 240, 720).faults.some((f: any) => f.id === 'regulator-dropout-u')).toBe(false);
  });
  it('reg-7805 leads are IN, GND, OUT in TO-220 order (ST L78 Figure 2 labels INPUT, GROUND, OUTPUT)', () => {
    const pins = COMPONENT_CATALOG.find((p) => p.kind === 'reg-7805')!.pins.slice().sort((a, b) => (a.side === b.side ? a.offset - b.offset : a.side === 'left' ? -1 : 1));
    expect(pins.map((p) => p.id)).toEqual(['IN', 'GND', 'OUT']);
  });

  // Security review: the regulator output is referenced to its own GND pin, and GND must really reach ground (not just touch a wire).
  const regGnd = (extra: any[], wires: any[]) => run(circuit(
    [{ id: 'v', kind: 'power-5v', props: { voltage: 12 } }, { id: 'g', kind: 'power-gnd' }, { id: 'rl', kind: 'resistor', props: { resistance: 1e3 } }, { id: 'u', kind: 'reg-7805' }, ...extra],
    [wire('1', ['v', 'OUT'], ['u', 'IN']), wire('2', ['u', 'OUT'], ['rl', 'A']), wire('3', ['rl', 'B'], ['g', 'GND']), wire('4', ['v', 'GND'], ['g', 'GND']), ...wires]), 3).tel;
  it('GND pin lifted 2 V above ground (second source): the 5 V output rides on it, 7 V to ground, input 12 V gives 7 V and no fault', () => {
    const tl = regGnd([{ id: 'v2', kind: 'power-5v', props: { voltage: 2 } }], [wire('5', ['u', 'GND'], ['v2', 'OUT']), wire('6', ['v2', 'GND'], ['g', 'GND'])]);
    expect(near(tl.nodeVoltages['u:OUT'], 7, 0.01)).toBe(true);
    expect(tl.faults.some((f: any) => f.id === 'regulator-no-ground-u')).toBe(false);
  });
  it('GND pin lifted so far that Vin - Vgnd is under the dropout: output follows Vin - Vgnd - 2 V from the GND pin (11 V gnd, 12 V in gives 11 V)', () => {
    const tl = regGnd([{ id: 'v2', kind: 'power-5v', props: { voltage: 11 } }], [wire('5', ['u', 'GND'], ['v2', 'OUT']), wire('6', ['v2', 'GND'], ['g', 'GND'])]);
    expect(near(tl.nodeVoltages['u:OUT'], 11, 0.01)).toBe(true);
  });
  it('GND wired only to a dangling resistor (other end open): no real ground, critical fault on the regulator, output 0 V', () => {
    const tl = regGnd([{ id: 'rd', kind: 'resistor', props: { resistance: 1e3 } }], [wire('5', ['u', 'GND'], ['rd', 'A'])]);
    expect(tl.faults.find((f: any) => f.id === 'regulator-no-ground-u')?.severity).toBe('critical');
    expect(Math.abs(tl.nodeVoltages['u:OUT'])).toBeLessThan(0.01);
  });
  it('GND reaching ground through a 1k resistor is still grounded: 5 V, no fault', () => {
    const tl = regGnd([{ id: 'rd', kind: 'resistor', props: { resistance: 1e3 } }], [wire('5', ['u', 'GND'], ['rd', 'A']), wire('6', ['rd', 'B'], ['g', 'GND'])]);
    expect(near(tl.nodeVoltages['u:OUT'], 5, 0.01)).toBe(true);
    expect(tl.faults.some((f: any) => f.id === 'regulator-no-ground-u')).toBe(false);
  });
  it('GND wired to the regulator\'s own OUT through a resistor, no load: its own output is not a ground, critical fault, output 0 V', () => {
    const tl = run(circuit(
      [{ id: 'v', kind: 'power-5v', props: { voltage: 12 } }, { id: 'g', kind: 'power-gnd' }, { id: 'rd', kind: 'resistor', props: { resistance: 1e3 } }, { id: 'u', kind: 'reg-7805' }],
      [wire('1', ['v', 'OUT'], ['u', 'IN']), wire('4', ['v', 'GND'], ['g', 'GND']), wire('5', ['u', 'GND'], ['rd', 'A']), wire('6', ['rd', 'B'], ['u', 'OUT'])]), 3).tel;
    expect(tl.faults.find((f: any) => f.id === 'regulator-no-ground-u')?.severity).toBe('critical');
    expect(Math.abs(tl.nodeVoltages['u:OUT'])).toBeLessThan(0.01);
  });
  // Two regulators whose GND pins are wired only to each other: neither has a ground, in either part order.
  const twin = (order: string[]) => run(circuit(
    [{ id: 'v', kind: 'power-5v', props: { voltage: 12 } }, { id: 'g', kind: 'power-gnd' }, { id: 'rl1', kind: 'resistor', props: { resistance: 1e3 } }, { id: 'rl2', kind: 'resistor', props: { resistance: 1e3 } },
      ...order.map((id) => ({ id, kind: 'reg-7805' }))],
    [wire('1', ['v', 'OUT'], ['u1', 'IN']), wire('2', ['v', 'OUT'], ['u2', 'IN']), wire('3', ['u1', 'OUT'], ['rl1', 'A']), wire('4', ['u2', 'OUT'], ['rl2', 'A']),
      wire('5', ['rl1', 'B'], ['g', 'GND']), wire('6', ['rl2', 'B'], ['g', 'GND']), wire('7', ['v', 'GND'], ['g', 'GND']), wire('8', ['u1', 'GND'], ['u2', 'GND'])]), 3).tel;
  for (const order of [['u1', 'u2'], ['u2', 'u1']]) {
    it(`two regulators sharing a floating GND net (order ${order.join(',')}): both get the critical fault and 0 V`, () => {
      const tl = twin(order);
      for (const id of ['u1', 'u2']) {
        expect(tl.faults.find((f: any) => f.id === `regulator-no-ground-${id}`)?.severity).toBe('critical');
        expect(Math.abs(tl.nodeVoltages[`${id}:OUT`])).toBeLessThan(0.01);
      }
    });
  }
  it('reg-lm317 has the three TI pin functions ADJUST, INPUT, OUTPUT (TI SLVS044Z pin functions table)', () => {
    expect(COMPONENT_CATALOG.find((p) => p.kind === 'reg-lm317')!.pins.map((p) => p.id).sort()).toEqual(['ADJ', 'IN', 'OUT']);
  });
  it('LM317 with ADJ wired straight to ground (net 0, no resistor): 1.25 V, not the fixed 3.3 V, and the dropout warning uses the same target', () => {
    const base = (vin: number) => run(circuit(
      [{ id: 'v', kind: 'power-5v', props: { voltage: vin } }, { id: 'g', kind: 'power-gnd' }, { id: 'rl', kind: 'resistor', props: { resistance: 1e3 } }, { id: 'u', kind: 'reg-lm317' }],
      [wire('1', ['v', 'OUT'], ['u', 'IN']), wire('2', ['u', 'OUT'], ['rl', 'A']), wire('3', ['rl', 'B'], ['g', 'GND']), wire('4', ['v', 'GND'], ['g', 'GND']), wire('5', ['u', 'ADJ'], ['g', 'GND'])]), 3).tel;
    const ok = base(12);
    expect(near(ok.nodeVoltages['u:OUT'], 1.25, 0.01)).toBe(true);
    expect(ok.faults.some((f: any) => /^regulator-/.test(f.id))).toBe(false);
    const mid = base(5); // 5 V in is enough for 1.25 V out (needs 4.25 V): no warning, which the wrong 3.3 V target would raise
    expect(near(mid.nodeVoltages['u:OUT'], 1.25, 0.01)).toBe(true);
    expect(mid.faults.some((f: any) => f.id === 'regulator-dropout-u')).toBe(false);
    const low = base(3); // 3 V in, needs 1.25 + 3 = 4.25 V
    expect(near(low.nodeVoltages['u:OUT'], 0, 0.01)).toBe(true);
    expect(low.faults.find((f: any) => f.id === 'regulator-dropout-u')?.severity).toBe('warning');
  });
  it('reg-ams1117-3v3 (AMS ds1117 page 1, SOT-223: 1 ground/adjust, 2 VOUT, 3 VIN): pins GND, OUT, IN; set 3.3 V and dropout 1.1 V typ as in the datasheet', () => {
    const p = COMPONENT_CATALOG.find((c) => c.kind === 'reg-ams1117-3v3')!;
    expect(p.pins.map((q) => q.id).sort()).toEqual(['GND', 'IN', 'OUT']);
    expect(p.defaultProps).toMatchObject({ outputVoltage: 3.3, dropoutV: 1.1 });
  });
});
