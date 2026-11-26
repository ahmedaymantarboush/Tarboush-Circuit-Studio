// A catalog electrolytic capacitor is polarized through its catalog defaultProps (A is +, B is -). A placed part carries no props of its own,
// so the reverse-polarity warning has to read the merged props or it never fires.
import { describe, expect, it } from 'vitest';
import { circuit, run, wire } from './golden/harness';

const rc = (kind: string, reversed: boolean, props?: Record<string, unknown>) => run(circuit(
  [{ id: 'v', kind: 'power-5v', props: { voltage: 5 } }, { id: 'g', kind: 'power-gnd' }, { id: 'r', kind: 'resistor', props: { resistance: 330 } }, { id: 'c', kind, ...(props ? { props } : {}) }],
  [wire('1', ['v', 'OUT'], ['r', 'A']), wire('2', ['r', 'B'], ['c', reversed ? 'B' : 'A']), wire('3', ['c', reversed ? 'A' : 'B'], ['g', 'GND']), wire('4', ['v', 'GND'], ['g', 'GND'])]), 60).tel;

describe('electrolytic capacitor reverse polarity warning', () => {
  it('a catalog electrolytic wired backwards (A to ground, B to the 5 V side) raises rev-cap with about -5 V', () => {
    const f = rc('capacitor-electrolytic', true).faults.find((x: any) => x.id === 'rev-cap-c');
    expect(f?.severity).toBe('warning');
    expect(f?.detail).toContain('-5.00V');
  });
  it('the same part wired the right way raises no polarity warning', () => {
    expect(rc('capacitor-electrolytic', false).faults.some((x: any) => x.id === 'rev-cap-c')).toBe(false);
  });
  it('a non-polarized ceramic capacitor wired either way raises none', () => {
    expect(rc('capacitor-ceramic', true).faults.some((x: any) => x.id === 'rev-cap-c')).toBe(false);
  });
  it('a project that sets polarized false on the part overrides the catalog default', () => {
    expect(rc('capacitor-electrolytic', true, { polarized: false }).faults.some((x: any) => x.id === 'rev-cap-c')).toBe(false);
  });
});
