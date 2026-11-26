// dc-motor behavior parts (hobby motor, solenoid) are a fixed 24 ohm stand-in. The reported current must be the solved V/R,
// and the rpm figure is illustrative only (none at all for the solenoid).
import { describe, expect, it } from 'vitest';
import { circuit, run, wire } from './golden/harness';

const rig = (kind: string, v: number) => run(circuit([{ id: 'v', kind: 'power-5v', props: { voltage: v } }, { id: 'g', kind: 'power-gnd' }, { id: 'm', kind }], [
  wire('1', ['v', 'OUT'], ['m', 'A']), wire('2', ['m', 'B'], ['g', 'GND'])]), 5).tel as any;

describe('dc-motor behavior telemetry', () => {
  it('hobby motor at 5 V reports 5/24 A = 208 mA (matches the stamped 24 ohm)', () => {
    expect(rig('dc-motor', 5).totalCurrentMa).toBeCloseTo(208.3, 0);
  });
  it('solenoid at 12 V reports 500 mA, not a made-up 25 mA per volt', () => {
    expect(rig('solenoid-5v', 12).totalCurrentMa).toBeCloseTo(500, 0);
  });
  it('motor gets an illustrative rpm only; solenoid gets no rpm at all', () => {
    const m = rig('dc-motor', 5).componentStates.m;
    expect(m.rpmIllustrative).toBe(7500);
    expect(m.rpm).toBeUndefined();
    const s = rig('solenoid-5v', 5).componentStates.m;
    expect(s.rpm).toBeUndefined();
    expect(s.rpmIllustrative).toBeUndefined();
  });
});
