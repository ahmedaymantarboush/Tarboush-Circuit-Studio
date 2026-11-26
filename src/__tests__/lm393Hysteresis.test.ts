// LM393 non-inverting Schmitt trigger with a 10k pull-up: one solver memory, Vin swept up then down. The loop works with the open-collector
// high-impedance state. Closed form: V+ = (Vin/R1 + Vout/Rf) / (1/R1 + 1/Rf), switch at V+ = Vref = 2.5 V.
// R1 = 10k, Rf = 100k, Rp = 10k to 5 V. Up (output low, 0.01 V): 0.1 Vin + 0.01 * 0.01 = 0.11 * 2.5 -> Vin = 2.749 V.
// Down (output high): Vout = (5/10k + 2.5/100k) / (1/10k + 1/100k) = 4.7727 V, 0.1 Vin + 0.01 * 4.7727 = 0.275 -> Vin = 2.2727 V.
import { describe, expect, it } from 'vitest';
import { circuit, wire } from './golden/harness';
import { solveCircuitElectricalNetwork, createSpiceMemory } from '../simulation/spiceSolver';

const project = () => circuit(
  [{ id: 'v', kind: 'power-5v', props: { voltage: 5 } }, { id: 'vin', kind: 'power-5v', props: { voltage: 0 } }, { id: 'vref', kind: 'power-5v', props: { voltage: 2.5 } },
    { id: 'g', kind: 'power-gnd' }, { id: 'u', kind: 'lm393' }, { id: 'r1', kind: 'resistor', props: { resistance: 1e4 } },
    { id: 'rf', kind: 'resistor', props: { resistance: 1e5 } }, { id: 'rp', kind: 'resistor', props: { resistance: 1e4 } }],
  [wire('1', ['v', 'OUT'], ['u', 'VCC']), wire('2', ['u', 'GND'], ['g', 'GND']), wire('3', ['v', 'GND'], ['g', 'GND']), wire('4', ['vin', 'GND'], ['g', 'GND']), wire('5', ['vref', 'GND'], ['g', 'GND']),
    wire('6', ['vref', 'OUT'], ['u', 'IN1-']), wire('7', ['vin', 'OUT'], ['r1', 'A']), wire('8', ['r1', 'B'], ['u', 'IN1+']), wire('9', ['u', 'OUT1'], ['rf', 'A']), wire('10', ['rf', 'B'], ['u', 'IN1+']),
    wire('11', ['u', 'OUT1'], ['rp', 'A']), wire('12', ['rp', 'B'], ['v', 'OUT'])]);

function sweeper() {
  const p = project();
  const mem = createSpiceMemory();
  return (vin: number) => {
    (p.components.find((c) => c.id === 'vin') as { props: Record<string, unknown> }).props.voltage = vin;
    let tel = solveCircuitElectricalNetwork(p, {}, mem, 0.02, [], []);
    for (let i = 0; i < 3; i++) tel = solveCircuitElectricalNetwork(p, {}, mem, 0.02, [], []);
    return tel.nodeVoltages['u:OUT1'];
  };
}

describe('LM393 Schmitt trigger (open collector + pull-up + positive feedback)', () => {
  it('rising sweep switches high only above 2.749 V, falling sweep switches low only below 2.273 V', () => {
    const out = sweeper();
    expect(out(0)).toBeLessThan(0.1);
    expect(out(2.5)).toBeLessThan(0.1); // inside the band, still low
    expect(out(2.7)).toBeLessThan(0.1);
    expect(out(2.8)).toBeGreaterThan(4.5);
    expect(out(2.5)).toBeGreaterThan(4.5); // inside the band, still high: the memory of the loop
    expect(out(2.29)).toBeGreaterThan(4.5);
    expect(out(2.25)).toBeLessThan(0.1);
    expect(out(2.5)).toBeLessThan(0.1);
  });
  it('the high level is the pull-up divided by the feedback load, 4.7727 V near the falling threshold', () => {
    const out = sweeper();
    out(0); out(3);
    const v = out(2.2727 + 0.004);
    expect(Math.abs(v - 4.7727)).toBeLessThan(0.03);
  });
});
