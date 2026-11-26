// Small capacitors (1 to 2 nF at dt 20 ms) used to raise a false `non-convergence` warning and read 0 V everywhere.
import { describe, expect, it } from 'vitest';
import { circuit, run, wire } from './golden/harness';
import { createSpiceMemory, solveCircuitElectricalNetwork } from '../simulation/spiceSolver';

/** 5 V -> C -> node -> R -> GND, `frames` frames of dt = 20 ms. */
const rc = (uf: number, ohms: number, frames: number) => {
  const comps = [{ id: 'g', kind: 'power-gnd' }, { id: 'v', kind: 'power-5v', props: { voltage: 5 } }, { id: 'c', kind: 'capacitor-ceramic', props: { capacitanceUf: uf } }, { id: 'r', kind: 'resistor', props: { resistance: ohms } }];
  const ws = [wire('1', ['v', 'OUT'], ['c', 'A']), wire('2', ['c', 'B'], ['r', 'A']), wire('3', ['r', 'B'], ['g', 'GND'])];
  const t: any = run(circuit(comps as never, ws), frames, 0.02).tel;
  return { vb: t.nodeVoltages['r:A'] as number, faults: (t.faults ?? []).map((f: any) => f.id) as string[] };
};

describe('small capacitors', () => {
  it.each([0.001, 0.0015, 0.002, 0.005, 0.01, 1])('%s uF with 10 kohm: no non-convergence warning on any frame', (uf) => {
    for (const frames of [1, 2, 10]) {
      expect(rc(uf, 1e4, frames).faults, `${uf} uF, ${frames} frames`).not.toContain('non-convergence');
    }
  });
  it('1 nF with 10 Mohm (tau 10 ms): after one 20 ms frame the node is 5 x exp(-2) = 0.677 V (closed form), within 3 percent', () => {
    const { vb, faults } = rc(0.001, 1e7, 1);
    expect(faults).toEqual([]);
    expect(Math.abs(vb - 5 * Math.exp(-2)) / (5 * Math.exp(-2))).toBeLessThan(0.03);
  });
  it('DC steady state: a 100 nF capacitor in series with 1 Mohm passes no current after 100 frames (node below 1 mV)', () => {
    expect(rc(0.1, 1e6, 100).vb).toBeLessThan(0.001);
  });
  it('DC steady state: a 1 nF capacitor in series with 100 Mohm passes no current after 200 frames (the 1e-7 S companion floor adds no leak)', () => {
    expect(rc(0.001, 1e8, 200).vb).toBeLessThan(0.001);
  });
  // Case from the independent Security review: the frame runs only floor-size steps (dt/64) and Newton is capped at 2 iterations on a diode,
  // so a floor step fails to converge. The warning must be raised, and not be hidden by a later or earlier step result.
  it('a floor step that fails to converge on a nonlinear circuit still raises non-convergence', () => {
    const p = circuit([{ id: 'g', kind: 'power-gnd' }, { id: 'v', kind: 'power-5v', props: { voltage: 5 } }, { id: 'r', kind: 'resistor', props: { resistance: 1000 } }, { id: 'c', kind: 'capacitor-ceramic', props: { capacitanceUf: 0.001 } }, { id: 'd', kind: 'diode-1n4148' }],
      [wire('1', ['v', 'OUT'], ['r', 'A']), wire('2', ['r', 'B'], ['c', 'A']), wire('3', ['c', 'B'], ['g', 'GND']), wire('4', ['r', 'B'], ['d', 'A']), wire('5', ['d', 'K'], ['g', 'GND'])]);
    const mem = createSpiceMemory();
    mem.adaptiveStepSec = 0.02 / 64;
    const tel = solveCircuitElectricalNetwork(p, {}, mem, 0.02, [], [], { maxIterations: 2 });
    expect(tel.faults.map((f) => f.id)).toContain('non-convergence');
  });
});
