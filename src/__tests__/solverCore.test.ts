// p0/solver-core (Simulation team). Tests first; each letter lands with its tests.
import { describe, expect, it } from 'vitest';
import { circuit, near, run, wire } from './golden/harness';
import { createSpiceMemory, solveCircuitElectricalNetwork } from '../simulation/spiceSolver';

const V5 = { id: 'v', kind: 'power-5v', props: { voltage: 5 } };
const GND = { id: 'g', kind: 'power-gnd' };

describe('A: true voltage-source rows', () => {
  it('ideal 5 V source across 1 ohm holds 5 V (no fake 0.5 ohm drop)', () => {
    const { tel } = run(circuit([V5, GND, { id: 'r', kind: 'resistor', props: { resistance: 1 } }], [
      wire('1', ['v', 'OUT'], ['r', 'A']), wire('2', ['r', 'B'], ['g', 'GND'])]));
    expect(near(tel.nodeVoltages['r:A'], 5, 0.001)).toBe(true);
  });

  it('reports real source branch current: 5 V across 1k -> 5 mA', () => {
    const { tel } = run(circuit([V5, GND, { id: 'r', kind: 'resistor', props: { resistance: 1e3 } }], [
      wire('1', ['v', 'OUT'], ['r', 'A']), wire('2', ['r', 'B'], ['g', 'GND'])]));
    expect(near(tel.sourceCurrentsMa?.['v'] ?? NaN, 5, 0.01)).toBe(true);
  });

  it('parallel identical sources on one net stay at the source voltage', () => {
    const { tel } = run(circuit([V5, { id: 'v2', kind: 'power-5v', props: { voltage: 5 } }, GND, { id: 'r', kind: 'resistor', props: { resistance: 1e3 } }], [
      wire('1', ['v', 'OUT'], ['r', 'A']), wire('2', ['v2', 'OUT'], ['r', 'A']), wire('3', ['r', 'B'], ['g', 'GND'])]));
    expect(near(tel.nodeVoltages['r:A'], 5, 0.001)).toBe(true);
  });

  it('dividers and SDK parts still solve correctly on the new matrix', () => {
    const { tel } = run(circuit([V5, GND, { id: 'r1', kind: 'resistor', props: { resistance: 1e4 } }, { id: 'r2', kind: 'resistor', props: { resistance: 3e3 } }], [
      wire('1', ['v', 'OUT'], ['r1', 'A']), wire('2', ['r1', 'B'], ['r2', 'A']), wire('3', ['r2', 'B'], ['g', 'GND'])]));
    expect(near(tel.nodeVoltages['r1:B'], 5 * 3 / 13, 0.005)).toBe(true);
  });
});

describe('B: Newton-Raphson loop + Shockley junctions', () => {
  // Hand-computed Shockley operating points. The model is pinned through (reference current, catalog Vf):
  // diode n=1.8 at 5 mA, LED n=2 at 15 mA, VT=0.025852. Diode: Is=5.00e-10, 5V/1k -> Vd=0.7425 V; LED Is=4.33e-18 -> Vf=1.8477 V at 14.33 mA.
  it('solves a 1N4007 at its Shockley point (5 V, 1k): Vd = 0.7425 V, not a 0.75 V clamp', () => {
    const { tel } = run(circuit([V5, GND, { id: 'd', kind: 'diode-1n4007' }, { id: 'r', kind: 'resistor', props: { resistance: 1e3 } }], [
      wire('1', ['v', 'OUT'], ['d', 'A']), wire('2', ['d', 'K'], ['r', 'A']), wire('3', ['r', 'B'], ['g', 'GND'])]));
    expect(near(tel.nodeVoltages['d:K'], 5 - 0.7425, 0, 0.002)).toBe(true);
    expect(tel.faults.some((f) => f.id === 'non-convergence')).toBe(false);
  });

  it('solves a red LED at its Shockley point (5 V, 220 ohm): I = 14.33 mA, Vf = 1.848 V', () => {
    const { tel } = run(circuit([V5, GND, { id: 'r', kind: 'resistor', props: { resistance: 220 } }, { id: 'l', kind: 'led-red' }], [
      wire('1', ['v', 'OUT'], ['r', 'A']), wire('2', ['r', 'B'], ['l', 'A']), wire('3', ['l', 'K'], ['g', 'GND'])]));
    expect(near(tel.nodeVoltages['l:A'], 1.8477, 0, 0.003)).toBe(true);
    expect(near(tel.componentStates['l']?.currentMa ?? NaN, 14.33, 0, 0.05)).toBe(true);
  });

  it('reverse-biased diode blocks: anode sits at ~0 V through the resistor', () => {
    const { tel } = run(circuit([V5, GND, { id: 'd', kind: 'diode-1n4007' }, { id: 'r', kind: 'resistor', props: { resistance: 1e3 } }], [
      wire('1', ['v', 'OUT'], ['r', 'A']), wire('2', ['r', 'B'], ['d', 'K']), wire('3', ['d', 'A'], ['g', 'GND'])]));
    expect(near(tel.nodeVoltages['d:K'], 5, 0, 0.01)).toBe(true);
    expect(near(tel.nodeVoltages['d:A'], 0, 0, 0.005)).toBe(true);
  });

  it('pnjlim carries a stiff junction (9 V, 1 ohm) to convergence without a fault', () => {
    const v9 = { id: 'v', kind: 'power-5v', props: { voltage: 9 } };
    const { tel } = run(circuit([v9, GND, { id: 'd', kind: 'diode-1n4007' }, { id: 'r', kind: 'resistor', props: { resistance: 1 } }], [
      wire('1', ['v', 'OUT'], ['r', 'A']), wire('2', ['r', 'B'], ['d', 'A']), wire('3', ['d', 'K'], ['g', 'GND'])]));
    expect(tel.faults.some((f) => f.id === 'non-convergence')).toBe(false);
    expect(near(tel.nodeVoltages['d:A'], 1.0926, 0, 0.02)).toBe(true);
  });

  it('raises an explicit non-convergence fault when iterations are exhausted', () => {
    const proj = circuit([V5, GND, { id: 'd', kind: 'diode-1n4007' }, { id: 'r', kind: 'resistor', props: { resistance: 1e3 } }], [
      wire('1', ['v', 'OUT'], ['d', 'A']), wire('2', ['d', 'K'], ['r', 'A']), wire('3', ['r', 'B'], ['g', 'GND'])]);
    const tel = solveCircuitElectricalNetwork(proj, {}, createSpiceMemory(), 0.02, [], [], { maxIterations: 1 });
    expect(tel.faults.some((f) => f.id === 'non-convergence')).toBe(true);
  });
});

describe('C: Ebers-Moll BJT, level-1 MOSFET, real op-amp VCVS', () => {
  // Hand-computed operating points. 2N2222: beta=150 (catalog), Is=1e-14.
  it('NPN active region (5 V, 1M base, 1k collector): Vb = 0.6435 V, Vc = 4.354 V', () => {
    const { tel } = run(circuit([V5, GND, { id: 'rb', kind: 'resistor', props: { resistance: 1e6 } }, { id: 'rc', kind: 'resistor', props: { resistance: 1e3 } }, { id: 'q', kind: 'bjt-2n2222' }], [
      wire('1', ['v', 'OUT'], ['rb', 'A']), wire('2', ['rb', 'B'], ['q', 'B']), wire('3', ['v', 'OUT'], ['rc', 'A']),
      wire('4', ['rc', 'B'], ['q', 'C']), wire('5', ['q', 'E'], ['g', 'GND'])]));
    expect(near(tel.nodeVoltages['q:B'], 0.6435, 0, 0.01)).toBe(true);
    expect(near(tel.nodeVoltages['q:C'], 4.354, 0, 0.02)).toBe(true);
    expect(tel.faults.some((f) => f.id === 'non-convergence')).toBe(false);
  });

  it('NPN saturates as a switch (5 V, 100k base, 1k collector): Vc well under 1 V', () => {
    const { tel } = run(circuit([V5, GND, { id: 'rb', kind: 'resistor', props: { resistance: 1e5 } }, { id: 'rc', kind: 'resistor', props: { resistance: 1e3 } }, { id: 'q', kind: 'bjt-2n2222' }], [
      wire('1', ['v', 'OUT'], ['rb', 'A']), wire('2', ['rb', 'B'], ['q', 'B']), wire('3', ['v', 'OUT'], ['rc', 'A']),
      wire('4', ['rc', 'B'], ['q', 'C']), wire('5', ['q', 'E'], ['g', 'GND'])]));
    expect(tel.nodeVoltages['q:C']).toBeLessThan(1.0);
    expect(near(tel.nodeVoltages['q:B'], 0.75, 0, 0.1)).toBe(true);
  });

  it('NPN with base at 0 V is cut off: collector sits at 5 V', () => {
    const { tel } = run(circuit([V5, GND, { id: 'rb', kind: 'resistor', props: { resistance: 1e5 } }, { id: 'rc', kind: 'resistor', props: { resistance: 1e3 } }, { id: 'q', kind: 'bjt-2n2222' }], [
      wire('1', ['rb', 'A'], ['g', 'GND']), wire('2', ['rb', 'B'], ['q', 'B']), wire('3', ['v', 'OUT'], ['rc', 'A']),
      wire('4', ['rc', 'B'], ['q', 'C']), wire('5', ['q', 'E'], ['g', 'GND'])]));
    expect(near(tel.nodeVoltages['q:C'], 5, 0, 0.01)).toBe(true);
  });

  // IRLZ44N: vth=1.5, kp=1/(rdsOn*(5-vth)) = 12.99 (derived from catalog rdsOn 0.022 at Vgs 5 V).
  it('MOSFET saturation (gate 1.6 V, 10 ohm drain): Id = 64.9 mA, drain = 4.351 V', () => {
    const g16 = { id: 'vg', kind: 'power-5v', props: { voltage: 1.6 } };
    const { tel } = run(circuit([V5, GND, g16, { id: 'rd', kind: 'resistor', props: { resistance: 10 } }, { id: 'm', kind: 'mosfet-irlz44n' }], [
      wire('1', ['v', 'OUT'], ['rd', 'A']), wire('2', ['rd', 'B'], ['m', 'D']), wire('3', ['m', 'S'], ['g', 'GND']),
      wire('4', ['vg', 'OUT'], ['m', 'G']), wire('5', ['vg', 'GND'], ['g', 'GND'])]));
    expect(near(tel.nodeVoltages['m:D'], 4.351, 0, 0.05)).toBe(true);
  });

  it('MOSFET fully on (gate 5 V, 10 ohm drain): drain near 0; gate at 0 V cuts it off', () => {
    const on = run(circuit([V5, GND, { id: 'rd', kind: 'resistor', props: { resistance: 10 } }, { id: 'm', kind: 'mosfet-irlz44n' }], [
      wire('1', ['v', 'OUT'], ['rd', 'A']), wire('2', ['rd', 'B'], ['m', 'D']), wire('3', ['m', 'S'], ['g', 'GND']),
      wire('4', ['v', 'OUT'], ['m', 'G'])]));
    expect(on.tel.nodeVoltages['m:D']).toBeLessThan(0.05);
    const off = run(circuit([V5, GND, { id: 'rd', kind: 'resistor', props: { resistance: 10 } }, { id: 'm', kind: 'mosfet-irlz44n' }], [
      wire('1', ['v', 'OUT'], ['rd', 'A']), wire('2', ['rd', 'B'], ['m', 'D']), wire('3', ['m', 'S'], ['g', 'GND']),
      wire('4', ['m', 'G'], ['g', 'GND'])]));
    expect(near(off.tel.nodeVoltages['m:D'], 5, 0, 0.01)).toBe(true);
  });

  // LM358 as linear VCVS (A = 1e5, Rout = 25 ohm, rails 0.01..Vcc-1.5).
  it('LM358 follower of a 1.25 V divider outputs 1.25 V through feedback', () => {
    const { tel } = run(circuit([V5, GND, { id: 'ra', kind: 'resistor', props: { resistance: 3e3 } }, { id: 'rb', kind: 'resistor', props: { resistance: 1e3 } }, { id: 'o', kind: 'lm358' }], [
      wire('1', ['v', 'OUT'], ['ra', 'A']), wire('2', ['ra', 'B'], ['rb', 'A']), wire('3', ['rb', 'B'], ['g', 'GND']),
      wire('4', ['ra', 'B'], ['o', 'IN1+']), wire('5', ['o', 'IN1-'], ['o', 'OUT1']), wire('6', ['v', 'OUT'], ['o', 'VCC']), wire('7', ['g', 'GND'], ['o', 'GND'])]));
    expect(near(tel.nodeVoltages['o:OUT1'], 1.25, 0, 0.005)).toBe(true);
    expect(tel.faults.some((f) => f.id === 'non-convergence')).toBe(false);
  });

  it('LM358 non-inverting gain of 2: 1.25 V in, 2.5 V out', () => {
    const { tel } = run(circuit([V5, GND, { id: 'ra', kind: 'resistor', props: { resistance: 3e3 } }, { id: 'rb', kind: 'resistor', props: { resistance: 1e3 } },
      { id: 'rf', kind: 'resistor', props: { resistance: 1e4 } }, { id: 'rg', kind: 'resistor', props: { resistance: 1e4 } }, { id: 'o', kind: 'lm358' }], [
      wire('1', ['v', 'OUT'], ['ra', 'A']), wire('2', ['ra', 'B'], ['rb', 'A']), wire('3', ['rb', 'B'], ['g', 'GND']),
      wire('4', ['ra', 'B'], ['o', 'IN1+']), wire('5', ['o', 'IN1-'], ['rf', 'A']), wire('6', ['rf', 'B'], ['o', 'OUT1']),
      wire('7', ['o', 'IN1-'], ['rg', 'A']), wire('8', ['rg', 'B'], ['g', 'GND']),
      wire('9', ['v', 'OUT'], ['o', 'VCC']), wire('10', ['g', 'GND'], ['o', 'GND'])]));
    expect(near(tel.nodeVoltages['o:OUT1'], 2.5, 0, 0.01)).toBe(true);
  });

  it('LM358 follower of 5 V clips at its high rail (Vcc - 1.5 = 3.5 V)', () => {
    const { tel } = run(circuit([V5, GND, { id: 'o', kind: 'lm358' }, { id: 'rl', kind: 'resistor', props: { resistance: 1e4 } }], [
      wire('1', ['v', 'OUT'], ['o', 'IN1+']), wire('2', ['o', 'IN1-'], ['o', 'OUT1']),
      wire('3', ['v', 'OUT'], ['o', 'VCC']), wire('4', ['g', 'GND'], ['o', 'GND']), wire('5', ['o', 'OUT1'], ['rl', 'A']), wire('6', ['rl', 'B'], ['g', 'GND'])]));
    expect(near(tel.nodeVoltages['o:OUT1'], 3.5, 0, 0.05)).toBe(true);
  });
});

describe('C2: Ebers-Moll PNP (2N3906)', () => {
  // Mirror of the NPN active test: E at 5 V, B via 1M to GND, C via 1k to GND.
  // veb = 0.6435 V -> Vb = 4.3565 V, Ic = 0.6456 mA -> Vc = 0.6456 V.
  it('PNP active region: Vb = 4.3565 V, Vc = 0.6456 V', () => {
    const { tel } = run(circuit([V5, GND, { id: 'rb', kind: 'resistor', props: { resistance: 1e6 } }, { id: 'rc', kind: 'resistor', props: { resistance: 1e3 } }, { id: 'q', kind: 'bjt-2n3906' }], [
      wire('1', ['v', 'OUT'], ['q', 'E']), wire('2', ['rb', 'A'], ['g', 'GND']), wire('3', ['rb', 'B'], ['q', 'B']),
      wire('4', ['rc', 'A'], ['q', 'C']), wire('5', ['rc', 'B'], ['g', 'GND'])]));
    expect(near(tel.nodeVoltages['q:B'], 4.3565, 0, 0.01)).toBe(true);
    expect(near(tel.nodeVoltages['q:C'], 0.6456, 0, 0.02)).toBe(true);
    expect(tel.faults.some((f) => f.id === 'non-convergence')).toBe(false);
  });

  it('PNP cut off when base sits at the emitter rail: Vc = 0', () => {
    const { tel } = run(circuit([V5, GND, { id: 'rb', kind: 'resistor', props: { resistance: 1e5 } }, { id: 'rc', kind: 'resistor', props: { resistance: 1e3 } }, { id: 'q', kind: 'bjt-2n3906' }], [
      wire('1', ['v', 'OUT'], ['q', 'E']), wire('2', ['rb', 'A'], ['v', 'OUT']), wire('3', ['rb', 'B'], ['q', 'B']),
      wire('4', ['rc', 'A'], ['q', 'C']), wire('5', ['rc', 'B'], ['g', 'GND'])]));
    expect(near(tel.nodeVoltages['q:C'], 0, 0, 0.01)).toBe(true);
  });

  it('PNP saturates as a high-side switch (B via 100k to GND): Vc near 5 V', () => {
    const { tel } = run(circuit([V5, GND, { id: 'rb', kind: 'resistor', props: { resistance: 1e5 } }, { id: 'rc', kind: 'resistor', props: { resistance: 1e3 } }, { id: 'q', kind: 'bjt-2n3906' }], [
      wire('1', ['v', 'OUT'], ['q', 'E']), wire('2', ['rb', 'A'], ['g', 'GND']), wire('3', ['rb', 'B'], ['q', 'B']),
      wire('4', ['rc', 'A'], ['q', 'C']), wire('5', ['rc', 'B'], ['g', 'GND'])]));
    expect(tel.nodeVoltages['q:C']).toBeGreaterThan(4.5);
  });
});

describe('D: DC operating point semantics', () => {
  const RC = () => circuit([V5, GND, { id: 'r', kind: 'resistor', props: { resistance: 1e4 } }, { id: 'c', kind: 'capacitor-ceramic', props: { capacitanceUf: 10 } }], [
    wire('1', ['v', 'OUT'], ['r', 'A']), wire('2', ['r', 'B'], ['c', 'A']), wire('3', ['c', 'B'], ['g', 'GND'])]);
  // tau = 100 ms, one 20 ms frame: exact vc = 5*(1-e^-0.2) = 0.906 V (trapezoidal + LTE
  // sub-stepping; the old backward-Euler frame gave 0.833 V). Semantics unchanged: from 0.

  it('fresh run stays zero-state by default (cap charges from 0)', () => {
    const mem = createSpiceMemory();
    const tel = solveCircuitElectricalNetwork(RC(), {}, mem, 0.02, [], []);
    expect(near(tel.nodeVoltages['c:A'], 0.906, 0, 0.05)).toBe(true);
  });

  it('project option startFromDcOperatingPoint initializes the cap at the OP (5 V)', () => {
    const proj = RC();
    (proj as { simulation?: { startFromDcOperatingPoint?: boolean } }).simulation = { startFromDcOperatingPoint: true };
    const mem = createSpiceMemory();
    const tel = solveCircuitElectricalNetwork(proj, {}, mem, 0.02, [], []);
    expect(near(tel.nodeVoltages['c:A'], 5, 0, 0.05)).toBe(true);
    expect(near(mem.capacitorVoltages['c'], 5, 0, 0.05)).toBe(true);
  });

  it('reinitFromDcOp on topology change snaps states to the OP instantly', () => {
    const proj = RC();
    const mem = createSpiceMemory();
    const t1 = solveCircuitElectricalNetwork(proj, {}, mem, 0.02, [], []);
    expect(t1.nodeVoltages['c:A']).toBeLessThan(1.0);
    const t2 = solveCircuitElectricalNetwork(proj, {}, mem, 0.02, [], [], { reinitFromDcOp: true });
    expect(near(t2.nodeVoltages['c:A'], 5, 0, 0.05)).toBe(true);
  });
});

describe('E: trapezoidal integration + adaptive sub-stepping + real inductor flux', () => {
  // RC tau = 10 ms (R=1k, C=10uF), one 16 ms frame: exact vc = 5*(1-e^-1.6) = 4.0405 V.
  // The old fixed backward-Euler frame gave 3.08 V (-24%); trap + LTE sub-stepping must stay within 5%.
  it('RC at coarse frame (tau 10 ms, dt 16 ms) lands within 5% of exact', () => {
    const { tel } = run(circuit([V5, GND, { id: 'r', kind: 'resistor', props: { resistance: 1e3 } }, { id: 'c', kind: 'capacitor-ceramic', props: { capacitanceUf: 10 } }], [
      wire('1', ['v', 'OUT'], ['r', 'A']), wire('2', ['r', 'B'], ['c', 'A']), wire('3', ['c', 'B'], ['g', 'GND'])]), 1, 0.016);
    expect(near(tel.nodeVoltages['c:A'], 4.0405, 0.05)).toBe(true);
  });

  // RL tau = 1 ms (L=100 mH, R=100): i(1ms) = 31.6 mA, resistor node = 3.16 V.
  it('RL step: resistor node reaches 63% of 5 V after 1 ms (inductor flux, not a resistor)', () => {
    const { trace } = run(circuit([V5, GND, { id: 'l', kind: 'inductor', props: { inductanceMh: 100 } }, { id: 'r', kind: 'resistor', props: { resistance: 100 } }], [
      wire('1', ['v', 'OUT'], ['l', 'A']), wire('2', ['l', 'B'], ['r', 'A']), wire('3', ['r', 'B'], ['g', 'GND'])]), 5, 0.001);
    expect(near(trace[0].nodeVoltages['r:A'], 3.16, 0.05)).toBe(true);
  });

  it('RL settles to DC: inductor as short, source delivers 50 mA', () => {
    const { tel } = run(circuit([V5, GND, { id: 'l', kind: 'inductor', props: { inductanceMh: 100 } }, { id: 'r', kind: 'resistor', props: { resistance: 100 } }], [
      wire('1', ['v', 'OUT'], ['l', 'A']), wire('2', ['l', 'B'], ['r', 'A']), wire('3', ['r', 'B'], ['g', 'GND'])]), 60, 0.001);
    expect(near(tel.nodeVoltages['r:A'], 5, 0.005)).toBe(true);
    expect(near(tel.sourceCurrentsMa?.['v'] ?? NaN, 50, 0.02)).toBe(true);
  });

  it('RC accuracy no longer depends on frame rate: same vc at t=32 ms for dt=16 ms and dt=4 ms', () => {
    const mk = (steps: number, dt: number) => run(circuit([V5, GND, { id: 'r', kind: 'resistor', props: { resistance: 1e3 } }, { id: 'c', kind: 'capacitor-ceramic', props: { capacitanceUf: 10 } }], [
      wire('1', ['v', 'OUT'], ['r', 'A']), wire('2', ['r', 'B'], ['c', 'A']), wire('3', ['c', 'B'], ['g', 'GND'])]), steps, dt);
    const exact = 5 * (1 - Math.exp(-3.2)); // 4.796
    expect(near(mk(2, 0.016).tel.nodeVoltages['c:A'], exact, 0.03)).toBe(true);
    expect(near(mk(8, 0.004).tel.nodeVoltages['c:A'], exact, 0.03)).toBe(true);
  });
});

describe('F: real-world ground semantics', () => {
  it('no ground reference at all: clear fault, no made-up voltages', () => {
    const { tel } = run(circuit([{ id: 'r', kind: 'resistor', props: { resistance: 1e3 } }, { id: 'l', kind: 'led-red' }], [
      wire('1', ['r', 'A'], ['l', 'A']), wire('2', ['r', 'B'], ['l', 'K'])]));
    expect(tel.faults.some((f) => f.id === 'no-ground-reference')).toBe(true);
    expect(Object.keys(tel.nodeVoltages)).toHaveLength(0);
  });

  it('every ground symbol is the same node 0 (two grounds, two supplies)', () => {
    const { tel } = run(circuit([V5, GND, { id: 'g2', kind: 'power-gnd' }, { id: 'v2', kind: 'power-5v', props: { voltage: 3.3 } },
      { id: 'r1', kind: 'resistor', props: { resistance: 1e3 } }, { id: 'r2', kind: 'resistor', props: { resistance: 1e3 } }], [
      wire('1', ['v', 'OUT'], ['r1', 'A']), wire('2', ['r1', 'B'], ['g', 'GND']),
      wire('3', ['v2', 'OUT'], ['r2', 'A']), wire('4', ['r2', 'B'], ['g2', 'GND'])]));
    expect(tel.nodeVoltages['g:GND']).toBe(0);
    expect(tel.nodeVoltages['g2:GND']).toBe(0);
    expect(near(tel.nodeVoltages['r1:A'], 5, 0.01)).toBe(true);
    expect(near(tel.nodeVoltages['r2:A'], 3.3, 0.01)).toBe(true);
  });

  it('board GND pins count as ground connections (no ground symbol needed)', () => {
    const proj = circuit([{ id: 'r', kind: 'resistor', props: { resistance: 1e3 } }], [wire('1', ['r', 'A'], ['b', 'GND'])]);
    (proj as { boards?: unknown[] }).boards = [
      { id: 'b', boardKind: 'esp32-devkit-v1', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] },
    ];
    const { tel } = run(proj);
    expect(tel.faults.some((f) => f.id === 'no-ground-reference')).toBe(false);
    expect(tel.nodeVoltages['r:A']).toBe(0);
  });
});

describe('F2: floating subnets in an otherwise grounded circuit', () => {
  // v --R1-- o1 --C1-- o2 --C2-- GND: node o2 has no DC path to ground (caps are
  // open at DC), so in reality its voltage is undefined. The solver must flag the
  // subnet and omit its made-up (leakage-anchored) voltages, while still solving
  // the grounded part.
  it('capacitor-isolated node: floating-subnet fault, its endpoints omitted, grounded part solved', () => {
    const { tel } = run(circuit([V5, GND,
      { id: 'r1', kind: 'resistor', props: { resistance: 1e3 } },
      { id: 'c1', kind: 'capacitor-ceramic', props: { capacitanceUf: 10 } },
      { id: 'c2', kind: 'capacitor-ceramic', props: { capacitanceUf: 10 } }], [
      wire('1', ['v', 'OUT'], ['r1', 'A']), wire('2', ['r1', 'B'], ['c1', 'A']),
      wire('3', ['c1', 'B'], ['c2', 'A']), wire('4', ['c2', 'B'], ['g', 'GND'])]));
    expect(tel.faults.some((f) => f.id === 'floating-subnet')).toBe(true);
    expect(tel.nodeVoltages['c1:B']).toBeUndefined();
    expect(tel.nodeVoltages['c2:A']).toBeUndefined();
    expect(near(tel.nodeVoltages['r1:A'], 5, 0.01)).toBe(true);
  });

  it('high-pass node with a DC path (resistor to ground) is NOT flagged', () => {
    const { tel } = run(circuit([V5, GND,
      { id: 'c1', kind: 'capacitor-ceramic', props: { capacitanceUf: 10 } },
      { id: 'r2', kind: 'resistor', props: { resistance: 1e3 } }], [
      wire('1', ['v', 'OUT'], ['c1', 'A']), wire('2', ['c1', 'B'], ['r2', 'A']), wire('3', ['r2', 'B'], ['g', 'GND'])]));
    expect(tel.faults.some((f) => f.id === 'floating-subnet')).toBe(false);
    expect(tel.nodeVoltages['c1:B']).toBeDefined();
  });
});
