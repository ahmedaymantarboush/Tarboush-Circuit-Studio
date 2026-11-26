// Optocoupler (PC817): LED side drives a base-less phototransistor; no floating-base transistor model.
import { describe, expect, it } from 'vitest';
import { circuit, run, wire } from './golden/harness';
import { getComponentDefinition } from '../catalog/componentCatalog';

const V5 = { id: 'v', kind: 'power-5v', props: { voltage: 5 } };
const GND = { id: 'g', kind: 'power-gnd' };

function build(drive: boolean) {
  return circuit(
    [V5, GND,
      { id: 'rl', kind: 'resistor', props: { resistance: 330 } },
      { id: 'rc', kind: 'resistor', props: { resistance: 10000 } },
      { id: 'oc', kind: 'optocoupler-pc817' }],
    [
      ...(drive ? [wire('1', ['v', 'OUT'], ['rl', 'A'])] : []),
      wire('2', ['rl', 'B'], ['oc', 'A']),
      wire('3', ['oc', 'K'], ['g', 'GND']),
      wire('4', ['v', 'OUT'], ['rc', 'A']),
      wire('5', ['rc', 'B'], ['oc', 'C']),
      wire('6', ['oc', 'E'], ['g', 'GND']),
    ],
  );
}

describe('optocoupler', () => {
  it('has its own behavior, not the NPN transistor model (no B pin)', () => {
    const def = getComponentDefinition('optocoupler-pc817');
    expect(def?.behavior).toBe('optocoupler');
    expect(def?.pins.some((p) => p.id === 'B')).toBe(false);
  });
  it('LED on pulls the output low; LED off leaves it pulled high', () => {
    const on = run(build(true)).tel.nodeVoltages['oc:C'];
    const off = run(build(false)).tel.nodeVoltages['oc:C'];
    expect(on).toBeLessThan(1.5);
    expect(off).toBeGreaterThan(4.5);
  });

  it('the LED-side exponent clamp follows the calibration point: a 4 V forward-voltage LED hard-driven at 24 V through 1 k still turns the phototransistor on (collector under 0.5 V)', () => {
    const t = run(circuit(
      [{ id: 'v', kind: 'power-5v', props: { voltage: 24 } }, GND, { id: 'v2', kind: 'power-5v', props: { voltage: 5 } },
        { id: 'rl', kind: 'resistor', props: { resistance: 1000 } }, { id: 'rc', kind: 'resistor', props: { resistance: 1000 } },
        { id: 'oc', kind: 'optocoupler-pc817', props: { forwardVoltage: 4 } }],
      [wire('1', ['v', 'OUT'], ['rl', 'A']), wire('2', ['rl', 'B'], ['oc', 'A']), wire('3', ['oc', 'K'], ['g', 'GND']),
        wire('4', ['v2', 'OUT'], ['rc', 'A']), wire('5', ['rc', 'B'], ['oc', 'C']), wire('6', ['oc', 'E'], ['g', 'GND'])]), 5).tel as any;
    expect(t.nodeVoltages['oc:C']).toBeLessThan(0.5);
  });
});
