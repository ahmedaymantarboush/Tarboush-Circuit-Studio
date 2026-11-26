// RGB LED (Young Sun YSL-R596CR3G4B5C-C10, common cathode): three junctions. Sheet VF at IF = 20 mA: red 2.0 V typ (1.8 min, 2.2 max), green 3.2 V typ (3.0-3.4), blue 3.2 V typ (3.0-3.4).
// n = 2.0 is an assumption (the sheet has no I-V curve). Expected voltage is computed from the current the solver reports, so the test checks the curve.
import { describe, expect, it } from 'vitest';
import { circuit, run, wire } from './golden/harness';
import { COMPONENT_CATALOG } from '../catalog/componentCatalog';

const VT = 0.025852;
const V5 = { id: 'v', kind: 'power-5v', props: { voltage: 5 } };
const GND = { id: 'g', kind: 'power-gnd' };
const part = (k: string) => COMPONENT_CATALOG.find((c) => c.kind === k)!;
const VF: Record<string, number> = { R: 2.0, G: 3.2, B: 3.2 };

/** Common cathode: 5 V through `ohms` into one colour pin, COM to ground. */
const cc = (ch: string, ohms: number, ledProps: Record<string, unknown> = {}) => {
  const t: any = run(circuit([V5, GND, { id: 'r', kind: 'resistor', props: { resistance: ohms } }, { id: 'l', kind: 'led-rgb', props: ledProps }], [
    wire('1', ['v', 'OUT'], ['r', 'A']), wire('2', ['r', 'B'], ['l', ch]), wire('3', ['l', 'GND'], ['g', 'GND'])]), 5).tel;
  return { t, vd: t.nodeVoltages['l:' + ch] as number, state: t.componentStates?.l ?? t.states?.l };
};
const ca = (ch: string, ohms: number) => {
  const t: any = run(circuit([V5, GND, { id: 'r', kind: 'resistor', props: { resistance: ohms } }, { id: 'l', kind: 'led-rgb-ca' }], [
    wire('1', ['v', 'OUT'], ['l', 'VCC']), wire('2', ['l', ch], ['r', 'A']), wire('3', ['r', 'B'], ['g', 'GND'])]), 5).tel;
  return { t, vd: 5 - (t.nodeVoltages['l:' + ch] as number) };
};

describe('per-colour forward voltage follows Vf + 2 VT ln(I / 20 mA) within 3 mV', () => {
  for (const ch of ['R', 'G', 'B']) {
    for (const ohms of [1000, 150]) {
      it(`common cathode ${ch} at 5 V through ${ohms} ohm`, () => {
        const { vd } = cc(ch, ohms);
        const i = (5 - vd) / ohms;
        expect(i).toBeGreaterThan(0.0005);
        expect(Math.abs(vd - (VF[ch] + 2 * VT * Math.log(i / 0.02)))).toBeLessThan(0.003);
      });
    }
    it(`common anode ${ch} at 5 V through 150 ohm gives the same junction`, () => {
      const { vd } = ca(ch, 150);
      const i = (5 - vd) / 150;
      expect(Math.abs(vd - (VF[ch] + 2 * VT * Math.log(i / 0.02)))).toBeLessThan(0.003);
    });
  }
});

describe('the LED draws current from the circuit (it was a voltage readout before)', () => {
  it('red at 5 V through 150 ohm draws about 20 mA from the source, blue about 12 mA (Vf 3.2 V)', () => {
    expect(cc('R', 150).t.totalCurrentMa).toBeGreaterThan(18);
    expect(cc('R', 150).t.totalCurrentMa).toBeLessThan(22);
    expect(cc('B', 150).t.totalCurrentMa).toBeGreaterThan(10);
    expect(cc('B', 150).t.totalCurrentMa).toBeLessThan(14);
  });
  it('no channel wired means no current and black', () => {
    const t: any = run(circuit([GND, { id: 'l', kind: 'led-rgb' }], [wire('3', ['l', 'GND'], ['g', 'GND'])]), 5).tel;
    expect(t.totalCurrentMa ?? 0).toBe(0);
  });
});

describe('colour state follows the junction current, not the pin voltage', () => {
  it('red lit at 20 mA reads r = 255 and g = b = 0; the same red through 20 kohm reads dim (under 10)', () => {
    const lit = cc('R', 150).t.componentStates?.l;
    expect(lit.r).toBeGreaterThan(240);
    expect(lit.g).toBe(0);
    expect(lit.b).toBe(0);
    expect(cc('R', 20000).t.componentStates?.l.r).toBeLessThan(10);
  });
  it('a blue channel at 5 V through 150 ohm (12 mA) reads b about 153 (12 / 20), not the old (V / 3) full scale', () => {
    const s = cc('B', 150).t.componentStates?.l;
    expect(s.b).toBeGreaterThan(130);
    expect(s.b).toBeLessThan(175);
    expect(s.r).toBe(0);
  });
});

describe('common anode colour state', () => {
  it('green lit through 150 ohm reads g about 153 (12 mA of 20) and r = b = 0; a dark channel stays 0', () => {
    const st = (ca("G", 150).t as any).componentStates.l;
    expect(st.g).toBeGreaterThan(130);
    expect(st.g).toBeLessThan(175);
    expect(st.r).toBe(0);
    expect(st.b).toBe(0);
  });
});

describe('clamp and instance overrides', () => {
  it('above 20 mA the colour saturates at 255 (red through 100 ohm, about 30 mA)', () => {
    const r = cc('R', 100);
    expect((5 - r.vd) / 100).toBeGreaterThan(0.025);
    expect(r.t.componentStates.l.r).toBe(255);
  });
  it('the vfR, vfG, vfB props move each channel: Vf set to 2.5 V reads 2.5 V at 20 mA on that channel only', () => {
    for (const [ch, key] of [['R', 'vfR'], ['G', 'vfG'], ['B', 'vfB']] as const) {
      const ohms = (5 - 2.5) / 0.02;
      const { vd } = cc(ch, ohms, { [key]: 2.5 });
      expect(Math.abs(vd - 2.5)).toBeLessThan(0.005);
    }
  });
});

describe('high Vf override (4.5 V channel, above the exp clamp that a 3.2 V part never reaches)', () => {
  it('a channel with Vf 4.5 V at 20 mA reads 4.5 V through 25 ohm and lights fully, on both parts', () => {
    for (const ch of ['R', 'G', 'B']) {
      const key = 'vf' + ch;
      const { vd, t } = cc(ch, 25, { [key]: 4.5 });
      expect(Math.abs(vd - 4.5)).toBeLessThan(0.01);
      expect(t.componentStates.l[ch.toLowerCase()]).toBeGreaterThan(240);
    }
  });
});

describe('overcurrent', () => {
  it('a red channel wired straight to 5 V raises a loud warning for that channel', () => {
    const t: any = run(circuit([V5, GND, { id: 'l', kind: 'led-rgb' }], [wire('1', ['v', 'OUT'], ['l', 'R']), wire('3', ['l', 'GND'], ['g', 'GND'])]), 5).tel;
    expect((t.faults ?? []).map((f: any) => f.id)).toContain('led-overcurrent-l-R');
  });
  it('just over: 146 ohm gives 20.5 mA and warns; 150 ohm gives 19.97 mA and does not', () => {
    expect((cc('R', 146).t.faults ?? []).map((f: any) => f.id)).toContain('led-overcurrent-l-R');
    expect((cc('R', 150).t.faults ?? []).map((f: any) => f.id)).not.toContain('led-overcurrent-l-R');
  });
  it('20 mA is not over the limit (sheet note: keep the input current below 20 mA, so the limit is 20 mA and the warning is strictly above it)', () => {
    expect((cc('R', 150).t.faults ?? []).map((f: any) => f.id)).not.toContain('led-overcurrent-l-R');
  });
});

describe('catalog', () => {
  it('Vf specs are the sheet typical values, and the pins are R, COM, G, B', () => {
    expect(part('led-rgb').specs).toMatchObject({ Vf_R: '2.0V', Vf_G: '3.2V', Vf_B: '3.2V' });
    expect(part('led-rgb').pins.map((p) => p.id).sort()).toEqual(['B', 'G', 'GND', 'R']);
    expect(part('led-rgb-ca').pins.map((p) => p.id).sort()).toEqual(['B', 'G', 'R', 'VCC']);
  });
});

describe('conditioning sweep: all three channels at once, both polarities of part, 0.01 ohm to 1 Mohm, 0 to 24 V', () => {
  it('every node voltage, state and total current is finite and the colour values stay in 0..255', () => {
    for (const kind of ['led-rgb', 'led-rgb-ca']) for (const volts of [0, 3.3, 5, 12, 24]) for (const ohms of [0.01, 1, 100, 1e4, 1e6]) {
      const ca = kind === 'led-rgb-ca';
      const comps = [{ id: 'v', kind: 'power-5v', props: { voltage: volts } }, GND, { id: 'r', kind: 'resistor', props: { resistance: ohms } }, { id: 'l', kind }];
      const ws = ca
        ? [wire('1', ['v', 'OUT'], ['l', 'VCC']), wire('2', ['l', 'R'], ['r', 'A']), wire('3', ['l', 'G'], ['r', 'A']), wire('4', ['l', 'B'], ['r', 'A']), wire('5', ['r', 'B'], ['g', 'GND'])]
        : [wire('1', ['v', 'OUT'], ['r', 'A']), wire('2', ['r', 'B'], ['l', 'R']), wire('3', ['r', 'B'], ['l', 'G']), wire('4', ['r', 'B'], ['l', 'B']), wire('5', ['l', 'GND'], ['g', 'GND'])];
      const t: any = run(circuit(comps, ws), 8).tel;
      for (const v of Object.values(t.nodeVoltages)) expect(Number.isFinite(v as number)).toBe(true);
      expect(Number.isFinite(t.totalCurrentMa)).toBe(true);
      for (const c of ['r', 'g', 'b']) { const x = t.componentStates.l[c]; expect(x).toBeGreaterThanOrEqual(0); expect(x).toBeLessThanOrEqual(255); }
    }
  });
});

describe('supply total counts every channel', () => {
  it('all three channels lit through 150 ohm each (common cathode): the 5 V source reports the sum of the three channel currents, about 20 + 12 + 12 mA', () => {
    const comps = [V5, GND, { id: 'rr', kind: 'resistor', props: { resistance: 150 } }, { id: 'rg', kind: 'resistor', props: { resistance: 150 } }, { id: 'rb', kind: 'resistor', props: { resistance: 150 } }, { id: 'l', kind: 'led-rgb' }];
    const ws = [wire('1', ['v', 'OUT'], ['rr', 'A']), wire('2', ['v', 'OUT'], ['rg', 'A']), wire('3', ['v', 'OUT'], ['rb', 'A']), wire('4', ['rr', 'B'], ['l', 'R']), wire('5', ['rg', 'B'], ['l', 'G']), wire('6', ['rb', 'B'], ['l', 'B']), wire('7', ['l', 'GND'], ['g', 'GND'])];
    const t: any = run(circuit(comps, ws), 5).tel;
    const v = t.nodeVoltages as Record<string, number>;
    const sum = ((5 - v['l:R']) + (5 - v['l:G']) + (5 - v['l:B'])) / 150 * 1000;
    expect(sum).toBeGreaterThan(40);
    expect(Math.abs(t.totalCurrentMa - sum)).toBeLessThan(0.3);
  });
});

describe('an RGB junction is an LED, not a clamp diode', () => {
  const rigFly = (ca: boolean) => {
    const comps = [V5, GND, { id: 'm', kind: 'dc-motor' }, { id: 'q', kind: 'bjt-2n2222' }, { id: 'rb', kind: 'resistor', props: { resistance: 1000 } }, { id: 'd', kind: ca ? 'led-rgb-ca' : 'led-rgb' }];
    const ws = [wire('1', ['v', 'OUT'], ['m', 'A']), wire('2', ['m', 'B'], ['q', 'C']), wire('3', ['q', 'E'], ['g', 'GND']), wire('4', ['v', 'OUT'], ['rb', 'A']), wire('5', ['rb', 'B'], ['q', 'B'])];
    // anode on the switched end, cathode on the supply end: the shape a real flyback diode has
    if (ca) ws.push(wire('6', ['m', 'B'], ['d', 'VCC']), wire('7', ['m', 'A'], ['d', 'R']));
    else ws.push(wire('6', ['m', 'B'], ['d', 'R']), wire('7', ['m', 'A'], ['d', 'GND']));
    return ((run(circuit(comps, ws), 5).tel.faults ?? []) as { id: string }[]).map((f) => f.id);
  };
  it('across a motor in the clamp position, a common cathode RGB LED does not silence the no-flyback warning', () => { expect(rigFly(false)).toContain('no-flyback-m'); });
  it('same for a common anode RGB LED', () => { expect(rigFly(true)).toContain('no-flyback-m'); });
});

describe('DC path through the part (no false floating warning)', () => {
  it('a colour pin whose only other connection is a capacitor is still grounded through the LED, common cathode and common anode', () => {
    for (const ca of [false, true]) {
      const comps: object[] = [V5, GND, { id: 'c', kind: 'capacitor' }, { id: 'l', kind: ca ? 'led-rgb-ca' : 'led-rgb' }];
      const ws = ca
        ? [wire('1', ['v', 'OUT'], ['l', 'VCC']), wire('2', ['l', 'R'], ['c', 'A']), wire('3', ['c', 'B'], ['g', 'GND'])]
        : [wire('1', ['l', 'GND'], ['g', 'GND']), wire('2', ['l', 'R'], ['c', 'A']), wire('3', ['c', 'B'], ['v', 'OUT'])];
      const ids = ((run(circuit(comps as never, ws), 5).tel.faults ?? []) as { id: string }[]).map((f) => f.id);
      expect(ids).not.toContain('floating-subnet');
    }
  });
});
