// Active-low relay module (the common opto board): the coil follows the SOLVED IN voltage, not only an MCU pin drive.
// Input stage (Handsontec 4-channel guide, schematic p. 2): VCC -> R1 (1 kohm) -> opto LED (PC817 VF 1.2 V typ at 20 mA) -> indicator LED -> IN.
// Assumptions stated in the card: indicator LED drops 2.0 V (no source), and the coil is on when the input current is at least 1 mA (PC817 sheet:
// below 1 mA the CTR variation may increase). IF = (VCC - V_IN - 1.2 - 2.0) / 1000. A loud notice is raised for 0.1 mA <= IF < 1.5 mA.
import { describe, expect, it } from 'vitest';
import { circuit, run, wire } from './golden/harness';

const rig = (vin: number, props: Record<string, unknown> = { activeLow: true }, vcc = 5) => {
  const t = run(circuit([{ id: 'v', kind: 'power-5v', props: { voltage: vcc } }, { id: 'vi', kind: 'power-5v', props: { voltage: vin } }, { id: 'g', kind: 'power-gnd' }, { id: 'ry', kind: 'relay-1ch', props }, { id: 'rl', kind: 'resistor', props: { resistance: 1000 } }], [
    wire('1', ['v', 'OUT'], ['ry', 'VCC']), wire('2', ['g', 'GND'], ['ry', 'GND']), wire('3', ['vi', 'OUT'], ['ry', 'IN']),
    wire('4', ['v', 'OUT'], ['ry', 'COM']), wire('5', ['ry', 'NO'], ['rl', 'A']), wire('6', ['rl', 'B'], ['g', 'GND'])]), 5).tel as any;
  return { closed: t.nodeVoltages['ry:NO'] > 4.5, energized: t.componentStates.ry.energized as boolean, ids: (t.faults ?? []).map((f: { id: string }) => f.id) as string[], faults: (t.faults ?? []) as { id: string; detail: string; severity: string }[] };
};
const NOTICE = 'relay-in-threshold-ry';

describe('active-low relay follows the solved IN voltage', () => {
  it('IN at 0 V (1.8 mA): coil on, contact closed, no threshold notice', () => {
    const r = rig(0); expect(r.energized).toBe(true); expect(r.closed).toBe(true); expect(r.ids).not.toContain(NOTICE);
  });
  it('IN at 5 V (supply): coil off, contact open', () => {
    const r = rig(5); expect(r.energized).toBe(false); expect(r.closed).toBe(false); expect(r.ids).not.toContain(NOTICE);
  });
  it('IN at 0.2 V (1.6 mA): on and quiet', () => { const r = rig(0.2); expect(r.energized).toBe(true); expect(r.ids).not.toContain(NOTICE); });
  it('IN at 0.5 V (1.3 mA): on, with the near-threshold notice', () => { const r = rig(0.5); expect(r.energized).toBe(true); expect(r.ids).toContain(NOTICE); });
  it('IN at 0.7 V (1.1 mA): on, with the notice', () => { const r = rig(0.7); expect(r.energized).toBe(true); expect(r.ids).toContain(NOTICE); });
  it('IN at 0.9 V (0.9 mA): off, with the notice', () => { const r = rig(0.9); expect(r.energized).toBe(false); expect(r.closed).toBe(false); expect(r.ids).toContain(NOTICE); });
  it('IN at 1.6 V (0.2 mA): off, with the notice; at 1.8 V (0 mA): off, quiet', () => {
    expect(rig(1.6).ids).toContain(NOTICE); expect(rig(1.6).energized).toBe(false);
    expect(rig(1.8).ids).not.toContain(NOTICE);
  });
  it('a 3.3 V logic high on IN with a 5 V VCC keeps it off (a negative input current)', () => { const r = rig(3.3); expect(r.energized).toBe(false); expect(r.ids).not.toContain(NOTICE); });
  it('VCC at 3.3 V and IN at 0 V gives about 0.1 mA: off, with the notice (Handsontec: 3.3 V use is unreliable)', () => {
    const r = rig(0, { activeLow: true }, 3.3); expect(r.energized).toBe(false); expect(r.ids).toContain(NOTICE);
  });
  it('the notice text states the 1 mA and 2.0 V assumptions, the 1 kohm resistor and that a real board may differ, severity warning', () => {
    const f = rig(0.5).faults.find((x) => x.id === NOTICE)!;
    expect(f.severity).toBe('warning');
    expect(f.detail).toMatch(/1 mA/); expect(f.detail).toMatch(/2\.0 V/); expect(f.detail).toMatch(/1 kohm|1 k/); expect(f.detail).toMatch(/real board/i);
  });
  it('the default (high-trigger) mode is untouched: IN on a 5 V source gives the old no-MCU warning and no threshold notice', () => {
    const r = rig(5, {}); expect(r.ids).toContain('relay-in-no-mcu-ry'); expect(r.ids).not.toContain(NOTICE);
  });
  it('active-low mode with IN on a non-board net no longer raises the no-MCU warning (the solved voltage is followed)', () => {
    expect(rig(0).ids).not.toContain('relay-in-no-mcu-ry');
  });
  it('relay-2ch active-low: each channel follows its own solved IN', () => {
    const t = run(circuit([{ id: 'v', kind: 'power-5v', props: { voltage: 5 } }, { id: 'g', kind: 'power-gnd' }, { id: 'ry', kind: 'relay-2ch', props: { activeLow: true } }], [
      wire('1', ['v', 'OUT'], ['ry', 'VCC']), wire('2', ['g', 'GND'], ['ry', 'GND']), wire('3', ['g', 'GND'], ['ry', 'IN1']), wire('4', ['v', 'OUT'], ['ry', 'IN2'])]), 5).tel as any;
    expect(t.componentStates.ry.energized1).toBe(true); expect(t.componentStates.ry.energized2).toBe(false);
  });
  it('edges: exactly 1 mA (IN at 0.8 V) is on; exactly 1.5 mA (IN at 0.3 V) has no notice; exactly 0.1 mA has one', () => {
    expect(rig(0.8).energized).toBe(true);
    expect(rig(0.3).ids).not.toContain(NOTICE);
    expect(rig(0.3).energized).toBe(true);
  });
  it('IN wired only to a resistor that goes nowhere (floating) does not close the contact', () => {
    const t = run(circuit([{ id: 'v', kind: 'power-5v', props: { voltage: 5 } }, { id: 'g', kind: 'power-gnd' }, { id: 'ry', kind: 'relay-1ch', props: { activeLow: true } }, { id: 'rs', kind: 'resistor', props: { resistance: 1000 } }, { id: 'rl', kind: 'resistor', props: { resistance: 1000 } }], [
      wire('1', ['v', 'OUT'], ['ry', 'VCC']), wire('2', ['g', 'GND'], ['ry', 'GND']), wire('3', ['rs', 'A'], ['ry', 'IN']),
      wire('4', ['v', 'OUT'], ['ry', 'COM']), wire('5', ['ry', 'NO'], ['rl', 'A']), wire('6', ['rl', 'B'], ['g', 'GND'])]), 5).tel as any;
    expect(t.componentStates.ry.energized).toBe(false);
  });
});
