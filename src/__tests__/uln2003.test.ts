// ULN2003A: COM is the common cathode of the flyback diodes (TI SLRS027T pin 9, "required for inductive loads"). The solver does not model the
// Darlington array, but a load on an output with COM unwired has no clamp path, so a notice is raised from the wiring alone.
import { describe, expect, it } from 'vitest';
import { circuit, run, wire } from './golden/harness';

const rig = (out: string, comWired: boolean) => {
  const wires = [wire('1', ['v', 'OUT'], ['m', 'A']), wire('2', ['m', 'B'], ['u', out]), wire('3', ['g', 'GND'], ['u', 'GND'])];
  if (comWired) wires.push(wire('4', ['v', 'OUT'], ['u', 'COM']));
  const comps = [{ id: 'v', kind: 'power-5v', props: { voltage: 5 } }, { id: 'g', kind: 'power-gnd' }, { id: 'u', kind: 'uln2003a' }, { id: 'm', kind: 'dc-motor' }];
  return ((run(circuit(comps, wires), 5).tel.faults ?? []) as { id: string }[]).map((f) => f.id);
};

describe('ULN2003A COM notice', () => {
  for (const out of ['OUT1', 'OUT4', 'OUT7']) {
    it(`a load on ${out} with COM unwired warns`, () => { expect(rig(out, false)).toContain('uln-com-unwired-u'); });
    it(`a load on ${out} with COM wired does not`, () => { expect(rig(out, true)).not.toContain('uln-com-unwired-u'); });
  }
  it('no output wired means no notice', () => {
    const c = circuit([{ id: 'u', kind: 'uln2003a' }, { id: 'g', kind: 'power-gnd' }], [wire('3', ['g', 'GND'], ['u', 'GND'])]);
    expect(((run(c, 5).tel.faults ?? []) as { id: string }[]).map((f) => f.id)).not.toContain('uln-com-unwired-u');
  });
  it('a load on an output raises a loud not-modelled notice that says the output does not sink', () => {
    const ids = rig('OUT3', true);
    expect(ids).toContain('uln-not-modelled-u');
  });
  it('the not-modelled notice text names the ULN2003A and says the load will not run', () => {
    const wires = [wire('1', ['v', 'OUT'], ['m', 'A']), wire('2', ['m', 'B'], ['u', 'OUT2']), wire('3', ['g', 'GND'], ['u', 'GND']), wire('4', ['v', 'OUT'], ['u', 'COM'])];
    const comps = [{ id: 'v', kind: 'power-5v', props: { voltage: 5 } }, { id: 'g', kind: 'power-gnd' }, { id: 'u', kind: 'uln2003a' }, { id: 'm', kind: 'dc-motor' }];
    const f = ((run(circuit(comps, wires), 5).tel.faults ?? []) as { id: string; detail: string }[]).find((x) => x.id === 'uln-not-modelled-u')!;
    expect(f.detail).toMatch(/not simulated/);
    expect(f.detail).toMatch(/ULN2003A/);
  });
  it('no output wired means no not-modelled notice', () => {
    const c = circuit([{ id: 'u', kind: 'uln2003a' }, { id: 'g', kind: 'power-gnd' }], [wire('3', ['g', 'GND'], ['u', 'GND'])]);
    expect(((run(c, 5).tel.faults ?? []) as { id: string }[]).map((f) => f.id)).not.toContain('uln-not-modelled-u');
  });
  it('the COM notice is conditional on an inductive load and does not state an outcome for every load', () => {
    const wires = [wire('1', ['v', 'OUT'], ['m', 'A']), wire('2', ['m', 'B'], ['u', 'OUT2']), wire('3', ['g', 'GND'], ['u', 'GND'])];
    const comps = [{ id: 'v', kind: 'power-5v', props: { voltage: 5 } }, { id: 'g', kind: 'power-gnd' }, { id: 'u', kind: 'uln2003a' }, { id: 'm', kind: 'dc-motor' }];
    const f = ((run(circuit(comps, wires), 5).tel.faults ?? []) as { id: string; detail: string }[]).find((x) => x.id === 'uln-com-unwired-u')!;
    expect(f.detail).toMatch(/If you drive an inductive load/);
    expect(f.detail).toMatch(/external clamp/);
    expect(f.detail).toMatch(/resistive load does not need/);
  });
  it('both ULN notices have severity warning (not error, not info)', () => {
    const wires = [wire('1', ['v', 'OUT'], ['m', 'A']), wire('2', ['m', 'B'], ['u', 'OUT2']), wire('3', ['g', 'GND'], ['u', 'GND'])];
    const comps = [{ id: 'v', kind: 'power-5v', props: { voltage: 5 } }, { id: 'g', kind: 'power-gnd' }, { id: 'u', kind: 'uln2003a' }, { id: 'm', kind: 'dc-motor' }];
    const fs = (run(circuit(comps, wires), 5).tel.faults ?? []) as { id: string; severity: string }[];
    expect(fs.find((x) => x.id === 'uln-com-unwired-u')!.severity).toBe('warning');
    expect(fs.find((x) => x.id === 'uln-not-modelled-u')!.severity).toBe('warning');
  });
});
