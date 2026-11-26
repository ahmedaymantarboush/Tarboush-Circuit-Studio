// ULN2003A per-channel model (TI SLRS027T, figure 7-2): 2.7 kohm input resistor, two NPNs in a Darlington, 7.2 kohm and 3 kohm pulldowns, clamp diode OUT to COM.
// Sheet points for the ULN2003A at 25 C: VCE(sat) 0.9/1.0/1.2 V typ (1.1/1.3/1.6 max) at II 250/350/500 uA with IC 100/200/350 mA; II 0.93 mA typ (1.35 max) at VI 3.85 V;
// VI(on) 2.4/2.7/3.0 V max at IC 200/250/300 mA, VCE 2 V; clamp VF 1.7 V typ (2.0 max) at IF 350 mA; peak IC 500 mA, VCE 50 V absolute maximum.
import { describe, expect, it } from 'vitest';
import { circuit, run, wire } from './golden/harness';

const GND = { id: 'g', kind: 'power-gnd' };
const src = (id: string, volts: number) => ({ id, kind: 'power-5v', props: { voltage: volts } });
const R = (id: string, ohms: number) => ({ id, kind: 'resistor', props: { resistance: ohms } });
const U = { id: 'u', kind: 'uln2003a' };

/** Channel 1: `vs` through `rl` to OUT1; input from `vin` through `rin` (0 = direct); COM to `com` volts when given. */
const rig = (vs: number, rl: number, vin: number, rin = 10, com?: number, ch = 1) => {
  const comps: object[] = [GND, src('vs', vs), R('rl', rl), src('vi', vin), R('ri', rin), U];
  const ws = [wire('1', ['vs', 'OUT'], ['rl', 'A']), wire('2', ['rl', 'B'], ['u', `OUT${ch}`]), wire('3', ['vi', 'OUT'], ['ri', 'A']), wire('4', ['ri', 'B'], ['u', `IN${ch}`]), wire('5', ['u', 'GND'], ['g', 'GND'])];
  if (com !== undefined) { comps.push(src('vc', com)); ws.push(wire('6', ['vc', 'OUT'], ['u', 'COM'])); }
  const t: any = run(circuit(comps as never, ws), 6).tel;
  const v = t.nodeVoltages as Record<string, number>;
  return { t, vce: v[`u:OUT${ch}`], vin: v[`u:IN${ch}`], ic: (vs - v[`u:OUT${ch}`]) / rl, ii: (vin - v[`u:IN${ch}`]) / rin, ids: (t.faults ?? []).map((f: any) => f.id) as string[] };
};

describe('VCE(sat) at the three sheet points, input current set with an external resistor', () => {
  // [II uA, IC mA, typ V, max V, Rin ohm that gives that II from 5 V, load ohm from 5 V]
  for (const [iiUa, icMa, typ, max, rin, rl] of [[250, 100, 0.9, 1.1, 11781, 41], [350, 200, 1.0, 1.3, 7557, 20], [500, 350, 1.2, 1.6, 4428, 10.86]] as const) {
    it(`II ${iiUa} uA, IC about ${icMa} mA: input current within 8 percent, VCE within 0.1 V of ${typ} V and under the ${max} V maximum`, () => {
      const r = rig(5, rl, 5, rin);
      expect(Math.abs(r.ii * 1e6 - iiUa) / iiUa).toBeLessThan(0.08);
      expect(r.ic * 1000).toBeGreaterThan(icMa * 0.93);
      expect(r.ic * 1000).toBeLessThan(icMa * 1.07);
      expect(Math.abs(r.vce - typ)).toBeLessThan(0.1);
      expect(r.vce).toBeLessThan(max);
    });
  }
});

describe('input current and turn-on', () => {
  it('VI 3.85 V into the input: II within 0.9 to 1.2 mA (sheet 0.93 typ, 1.35 max; 0.94 with the 1 kohm load)', () => {
    const r = rig(5, 1000, 3.95, 100);
    expect(r.vin).toBeGreaterThan(3.82);
    expect(r.vin).toBeLessThan(3.88);
    expect(r.ii * 1000).toBeGreaterThan(0.9);
    expect(r.ii * 1000).toBeLessThan(1.2);
  });
  for (const [vi, icMa] of [[2.4, 200], [2.7, 250], [3.0, 300]] as const) {
    it(`VI(on): at ${vi} V (sheet maximum) the channel sinks ${icMa} mA with VCE at or under 2 V`, () => {
      const rl = 5 / (icMa / 1000);
      const r = rig(7, rl, vi, 10);
      expect(r.vce).toBeLessThanOrEqual(2.0);
      expect(r.ic * 1000).toBeGreaterThan(icMa * 0.99);
    });
  }
  it('turn-on knee (regression pin of the fitted model, not a sheet number): VI 1.3 V into 1 kohm from 7 V sinks 0.03 to 0.06 mA, still below the Darlington turn-on', () => {
    const r = rig(7, 1000, 1.3, 10);
    expect(r.ic * 1000).toBeGreaterThan(0.03);
    expect(r.ic * 1000).toBeLessThan(0.06);
  });
  it('off: input at 0 V and at 0.8 V leaves the output at the supply (under 1 mA leakage into 1 kohm)', () => {
    for (const vi of [0, 0.8]) {
      const r = rig(12, 1000, vi, 10);
      expect(r.vce).toBeGreaterThan(11.9);
    }
  });
});

describe('channels are independent and each input drives its own output', () => {
  for (let k = 1; k <= 7; k++) {
    it(`IN${k} high pulls OUT${k} low and leaves the other six outputs at the supply`, () => {
      const comps: object[] = [GND, src('vs', 5), src('vi', 5), U];
      const ws = [wire('0', ['u', 'GND'], ['g', 'GND']), wire('a', ['vi', 'OUT'], ['u', `IN${k}`])];
      for (let j = 1; j <= 7; j++) { comps.push(R(`rl${j}`, 1000)); ws.push(wire(`s${j}`, ['vs', 'OUT'], [`rl${j}`, 'A']), wire(`o${j}`, [`rl${j}`, 'B'], ['u', `OUT${j}`])); }
      const v = (run(circuit(comps as never, ws), 6).tel as any).nodeVoltages as Record<string, number>;
      for (let j = 1; j <= 7; j++) {
        if (j === k) expect(v[`u:OUT${j}`]).toBeLessThan(0.8); // a Darlington stays above one Vbe (about 0.7 V) at 5 mA
        else expect(v[`u:OUT${j}`]).toBeGreaterThan(4.9);
      }
    });
  }
});

describe('clamp diode from OUT to COM', () => {
  it('OUT pushed above COM (5 V) by a 10 V source through 10 ohm conducts: OUT sits one clamp drop above COM, 1.6 to 1.8 V (sheet 1.7 typ at 350 mA)', () => {
    const r = rig(10, 10, 0, 10, 5);
    expect(r.vce - 5).toBeGreaterThan(1.6);
    expect(r.vce - 5).toBeLessThan(1.8);
    const i = (10 - r.vce) / 10;
    expect(Math.abs(r.vce - 5 - (1.7 + 2 * 0.025852 * Math.log(i / 0.35)))).toBeLessThan(0.006);
  });
  it('with COM at the supply and the channel on, the clamp does not conduct: OUT stays low', () => {
    expect(rig(12, 100, 5, 10, 12).vce).toBeLessThan(1.5);
  });
});

describe('warnings', () => {
  it('a channel sinking over 500 mA (peak collector current maximum) raises uln-overcurrent for that channel', () => {
    expect(rig(5, 3, 5, 10).ids).toContain('uln-overcurrent-u-1');
    expect(rig(5, 20, 5, 10).ids).not.toContain('uln-overcurrent-u-1');
  });
  it('the 500 mA threshold is sharp: about 445 mA (9.7 ohm) is quiet, about 550 mA (7.8 ohm) warns', () => {
    const lo = rig(5, 9.7, 5, 10);
    const hi = rig(5, 7.8, 5, 10);
    expect(lo.ic).toBeGreaterThan(0.43);
    expect(lo.ic).toBeLessThan(0.49);
    expect(hi.ic).toBeGreaterThan(0.51);
    expect(hi.ic).toBeLessThan(0.58);
    expect(lo.ids).not.toContain('uln-overcurrent-u-1');
    expect(hi.ids).toContain('uln-overcurrent-u-1');
  });
  it('an output held above 50 V (collector-emitter maximum) raises uln-vce-high', () => {
    expect(rig(60, 1000, 0, 10).ids).toContain('uln-vce-high-u-1');
    expect(rig(45, 1000, 0, 10).ids).not.toContain('uln-vce-high-u-1');
    expect(rig(52, 1000, 0, 10).ids).toContain('uln-vce-high-u-1');
    expect(rig(48, 1000, 0, 10).ids).not.toContain('uln-vce-high-u-1');
  });
  it('the old not-simulated notice is gone now the outputs are modelled', () => {
    expect(rig(5, 100, 5, 10, 5).ids).not.toContain('uln-not-modelled-u');
  });
});

describe('conditioning sweep', () => {
  it('inputs 0 to 30 V, supplies 0 to 60 V, loads 0.1 ohm to 1 Mohm, all seven channels at once: finite node voltages, no non-convergence', () => {
    for (const vin of [0, 3.3, 5, 12, 30]) for (const vs of [0, 5, 24, 60]) for (const rl of [0.1, 10, 1000, 1e6]) {
      const comps: object[] = [GND, src('vs', vs), src('vi', vin), U, src('vc', vs)];
      const ws = [wire('0', ['u', 'GND'], ['g', 'GND']), wire('c', ['vc', 'OUT'], ['u', 'COM'])];
      for (let j = 1; j <= 7; j++) {
        comps.push(R(`rl${j}`, rl));
        ws.push(wire(`s${j}`, ['vs', 'OUT'], [`rl${j}`, 'A']), wire(`o${j}`, [`rl${j}`, 'B'], ['u', `OUT${j}`]), wire(`i${j}`, ['vi', 'OUT'], ['u', `IN${j}`]));
      }
      const t: any = run(circuit(comps as never, ws), 6).tel;
      for (const x of Object.values(t.nodeVoltages)) expect(Number.isFinite(x as number)).toBe(true);
      expect((t.faults ?? []).map((f: any) => f.id)).not.toContain('non-convergence');
    }
  });
});

describe('topology against figure 7-2, solved by a separate hand-written nodal solver', () => {
  // Independent of spiceSolver: Ebers-Moll with the model constants, KCL at the base (after the 2.7 kohm), at the Q1-emitter/Q2-base node and at the output.
  const VT = 0.025852;
  const Q1 = { is: 1.03e-14, bf: 1.605 };
  const Q2 = { is: 1.6785e-14, bf: 390.3 };
  const em = (vb: number, vc: number, ve: number, q: { is: number; bf: number }) => {
    const icc = q.is * (Math.exp(Math.min((vb - ve) / VT, 80)) - 1);
    const ice = q.is * (Math.exp(Math.min((vb - vc) / VT, 80)) - 1);
    return { ib: icc / q.bf + ice, ic: icc - 2 * ice };
  };
  const solve = (vpin: number, vs: number, rl: number) => {
    const f = (x: number[]) => {
      const [vc, vb, vm] = x;
      const a = em(vb, vc, vm, Q1), b = em(vm, vc, 0, Q2);
      return [(vs - vc) / rl - a.ic - b.ic, (vpin - vb) / 2700 - a.ib - (vb - vm) / 7200, a.ic + a.ib + (vb - vm) / 7200 - b.ib - vm / 3000];
    };
    let x = [vs / 2, 1.2, 0.7];
    for (let it = 0; it < 400; it++) {
      const f0 = f(x);
      const J = [0, 1, 2].map((j) => { const y = x.slice(); y[j] += 1e-7; return f(y).map((v, i) => (v - f0[i]) / 1e-7); });
      // J[j][i] = df_i/dx_j; solve Jt d = -f0 by Cramer
      const m = [0, 1, 2].map((i) => [J[0][i], J[1][i], J[2][i]]);
      const det = (a: number[][]) => a[0][0] * (a[1][1] * a[2][2] - a[1][2] * a[2][1]) - a[0][1] * (a[1][0] * a[2][2] - a[1][2] * a[2][0]) + a[0][2] * (a[1][0] * a[2][1] - a[1][1] * a[2][0]);
      const D = det(m);
      const d = [0, 1, 2].map((k) => det(m.map((row, i) => row.map((v, j) => (j === k ? -f0[i] : v)))) / D);
      const step = Math.min(1, 0.3 / Math.max(1e-12, ...d.map(Math.abs)));
      x = x.map((v, i) => v + step * d[i]);
      if (Math.max(...d.map(Math.abs)) < 1e-12) break;
    }
    return { vce: x[0], vb: x[1], vm: x[2] };
  };
  for (const [vs, rl, vin, rin] of [[5, 41, 5, 11781], [5, 20, 5, 7557], [5, 10.86, 5, 4428], [12, 1000, 3, 100], [5, 1000, 5, 10]] as const) {
    it(`supply ${vs} V, load ${rl} ohm, input ${vin} V through ${rin} ohm: output voltage matches the hand-solved netlist within 30 mV (telemetry is rounded to 1 mV and the pin voltage is exponential in the base current)`, () => {
      const r = rig(vs, rl, vin, rin);
      const h = solve(r.vin, vs, rl);
      expect(Math.abs(r.vce - h.vce)).toBeLessThan(0.03);
    });
  }
});
