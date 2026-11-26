// A BJT with collector and emitter swapped runs in the inverted-active region (reverse beta, here BR = 1 for every part). The solver
// does not know the part is wired backwards, so it must say so: warning fault bjt-reversed-<id>.
import { describe, expect, it } from 'vitest';
import { circuit, run, wire } from './golden/harness';

const npn = (swap: boolean) => run(circuit(
  [{ id: 'v', kind: 'power-5v', props: { voltage: 5 } }, { id: 'g', kind: 'power-gnd' }, { id: 'rl', kind: 'resistor', props: { resistance: 1000 } }, { id: 'rb', kind: 'resistor', props: { resistance: 10000 } }, { id: 'q', kind: 'bjt-2n2222' }],
  [wire('1', ['v', 'OUT'], ['rl', 'A']), wire('2', ['rl', 'B'], ['q', swap ? 'E' : 'C']), wire('3', ['q', swap ? 'C' : 'E'], ['g', 'GND']), wire('4', ['v', 'OUT'], ['rb', 'A']), wire('5', ['rb', 'B'], ['q', 'B']), wire('6', ['v', 'GND'], ['g', 'GND'])]), 3).tel;
// PNP high-side switch: emitter to 5 V, collector to a 1k load to ground, base pulled to ground by 10k.
const pnp = (swap: boolean) => run(circuit(
  [{ id: 'v', kind: 'power-5v', props: { voltage: 5 } }, { id: 'g', kind: 'power-gnd' }, { id: 'rl', kind: 'resistor', props: { resistance: 1000 } }, { id: 'rb', kind: 'resistor', props: { resistance: 10000 } }, { id: 'q', kind: 'bjt-2n3906' }],
  [wire('1', ['v', 'OUT'], ['q', swap ? 'C' : 'E']), wire('2', ['q', swap ? 'E' : 'C'], ['rl', 'A']), wire('3', ['rl', 'B'], ['g', 'GND']), wire('4', ['q', 'B'], ['rb', 'A']), wire('5', ['rb', 'B'], ['g', 'GND']), wire('6', ['v', 'GND'], ['g', 'GND'])]), 3).tel;

describe('reversed collector and emitter', () => {
  it('NPN wired correctly (saturated switch): no bjt-reversed fault', () => {
    expect(npn(false).faults.some((f: any) => f.id === 'bjt-reversed-q')).toBe(false);
  });
  it('NPN with C and E swapped raises the warning bjt-reversed-q', () => {
    expect(npn(true).faults.find((f: any) => f.id === 'bjt-reversed-q')?.severity).toBe('warning');
  });
  it('PNP wired correctly: no fault; swapped: warning', () => {
    expect(pnp(false).faults.some((f: any) => f.id === 'bjt-reversed-q')).toBe(false);
    expect(pnp(true).faults.find((f: any) => f.id === 'bjt-reversed-q')?.severity).toBe('warning');
  });
  it('NPN with the base off (cut-off, nothing conducting) is not called reversed', () => {
    const tl = run(circuit(
      [{ id: 'v', kind: 'power-5v', props: { voltage: 5 } }, { id: 'g', kind: 'power-gnd' }, { id: 'rl', kind: 'resistor', props: { resistance: 1000 } }, { id: 'q', kind: 'bjt-2n2222' }],
      [wire('1', ['v', 'OUT'], ['rl', 'A']), wire('2', ['rl', 'B'], ['q', 'C']), wire('3', ['q', 'E'], ['g', 'GND']), wire('4', ['q', 'B'], ['g', 'GND']), wire('6', ['v', 'GND'], ['g', 'GND'])]), 3).tel;
    expect(tl.faults.some((f: any) => f.id === 'bjt-reversed-q')).toBe(false);
  });
  it('NPN swapped but with its base at ground (nothing conducts): no warning, because the reversed junction is not carrying current', () => {
    const tl = run(circuit(
      [{ id: 'v', kind: 'power-5v', props: { voltage: 5 } }, { id: 'g', kind: 'power-gnd' }, { id: 'rl', kind: 'resistor', props: { resistance: 1000 } }, { id: 'q', kind: 'bjt-2n2222' }],
      [wire('1', ['v', 'OUT'], ['rl', 'A']), wire('2', ['rl', 'B'], ['q', 'E']), wire('3', ['q', 'C'], ['g', 'GND']), wire('4', ['q', 'B'], ['g', 'GND']), wire('6', ['v', 'GND'], ['g', 'GND'])]), 3).tel;
    expect(tl.faults.some((f: any) => f.id === 'bjt-reversed-q')).toBe(false);
  });
});
