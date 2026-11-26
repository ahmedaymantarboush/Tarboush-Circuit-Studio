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
  it('solenoid uses its own DC resistance, 4.5 ohm (Adafruit 2776 page: 4.5 +/- 5 percent ohm, 1.1 A at 5 V): 5 V gives 5/4.5 = 1111 mA, 12 V gives 2667 mA', () => {
    expect(rig('solenoid-5v', 5).totalCurrentMa).toBeCloseTo(1111, -1);
    expect(rig('solenoid-5v', 12).totalCurrentMa).toBeCloseTo(2667, -1);
  });
  it('the 5.25 V edge: 5.25 V does not warn, 5.26 V does (strictly above rating x 1.05)', () => {
    const f = (v: number) => ((rig('solenoid-5v', v).faults ?? []) as { id: string }[]).map((x) => x.id);
    expect(f(5.25)).not.toContain('solenoid-overvoltage-m');
    expect(f(5.26)).toContain('solenoid-overvoltage-m');
  });
  it('reverse polarity counts by magnitude: 12 V across the coil the wrong way round still warns, 5 V reversed does not', () => {
    const rev = (v: number) => ((run(circuit([{ id: 'v', kind: 'power-5v', props: { voltage: v } }, { id: 'g', kind: 'power-gnd' }, { id: 'm', kind: 'solenoid-5v' }], [
      wire('1', ['v', 'OUT'], ['m', 'B']), wire('2', ['m', 'A'], ['g', 'GND'])]), 5).tel.faults ?? []) as { id: string }[]).map((x) => x.id);
    expect(rev(12)).toContain('solenoid-overvoltage-m');
    expect(rev(5)).not.toContain('solenoid-overvoltage-m');
  });
  it('the solenoid overvoltage warning has severity warning', () => {
    const f = (rig('solenoid-5v', 12).faults as { id: string; severity: string }[]).find((x) => x.id === 'solenoid-overvoltage-m')!;
    expect(f.severity).toBe('warning');
  });
  it('solenoid warns above its 5 V rating plus 5 percent (5.25 V), not at 5 V or 5.2 V', () => {
    const f = (v: number) => ((rig('solenoid-5v', v).faults ?? []) as { id: string }[]).map((x) => x.id);
    expect(f(12)).toContain('solenoid-overvoltage-m');
    expect(f(5.3)).toContain('solenoid-overvoltage-m');
    expect(f(5.2)).not.toContain('solenoid-overvoltage-m');
    expect(f(5)).not.toContain('solenoid-overvoltage-m');
    expect(((rig('dc-motor', 12).faults ?? []) as { id: string }[]).map((x) => x.id)).not.toContain('solenoid-overvoltage-m');
  });
  it('motor gets an illustrative rpm only; solenoid gets no rpm at all', () => {
    const m = rig('dc-motor', 5).componentStates.m;
    expect(m.rpmIllustrative).toBe(7500);
    expect(m.rpm).toBeUndefined();
    const s = rig('solenoid-5v', 5).componentStates.m;
    expect(s.rpm).toBeUndefined();
    expect(s.rpmIllustrative).toBeUndefined();
  });
  it('the solved circuit uses the same 4.5 ohm: 5 V through 1 ohm into the solenoid leaves 5 x 4.5/5.5 = 4.09 V across it', () => {
    const t = run(circuit([{ id: 'v', kind: 'power-5v', props: { voltage: 5 } }, { id: 'g', kind: 'power-gnd' }, { id: 'r', kind: 'resistor', props: { resistance: 1 } }, { id: 'm', kind: 'solenoid-5v' }], [
      wire('1', ['v', 'OUT'], ['r', 'A']), wire('2', ['r', 'B'], ['m', 'A']), wire('3', ['m', 'B'], ['g', 'GND'])]), 5).tel as any;
    expect(Math.abs(t.nodeVoltages['m:A'] - 4.0909)).toBeLessThan(0.01);
  });
  it('the overvoltage text says risk of overheating, not that the coil will overheat', () => {
    const d = String((rig('solenoid-5v', 12).faults as { id: string; detail: string }[]).find((f) => f.id === 'solenoid-overvoltage-m')!.detail);
    expect(d).toMatch(/risks overheating/);
    expect(d).toMatch(/does not model heating/);
    expect(d).not.toMatch(/would overheat|will overheat/);
  });
});
