// L298N bridge A (OUT1/OUT2), ST L298 DS0218 Rev 5: Table 5 truth table, Table 4 saturation drops (1 A typ: source 1.35 V, sink 1.2 V),
// supply min VIH + 2.5 = 4.8 V, DC output current max 2 A (Table 1). Hand maths: I = Vs / (1.35 + RL + 1.2).
import { describe, expect, it } from 'vitest';
import { circuit, near, run, wire } from './golden/harness';

type Lvl = 'H' | 'L';
const rig = (vs: number, en: Lvl, in1: Lvl, in2: Lvl, rl: number) => {
  const src = (id: string, v: number) => ({ id, kind: 'power-5v', props: { voltage: v } });
  const drive = (id: string, pin: string, lvl: Lvl) => (lvl === 'H' ? wire(`w${id}`, ['h', 'OUT'], ['d', pin]) : wire(`w${id}`, ['g', 'GND'], ['d', pin]));
  const t = run(circuit([src('v', vs), src('h', 5), { id: 'g', kind: 'power-gnd' }, { id: 'd', kind: 'l298n-driver' }, { id: 'rl', kind: 'resistor', props: { resistance: rl } }], [
    wire('1', ['v', 'OUT'], ['d', 'V12']), wire('2', ['g', 'GND'], ['d', 'GND']), drive('en', 'ENA', en), drive('i1', 'IN1', in1), drive('i2', 'IN2', in2),
    wire('5', ['d', 'OUT1'], ['rl', 'A']), wire('6', ['d', 'OUT2'], ['rl', 'B'])]), 5).tel;
  return { v: t.nodeVoltages, faults: (t.faults ?? []).map((f: { id: string }) => f.id) };
};

describe('l298n-driver bridge A', () => {
  it('forward (IN1 high, IN2 low, EN high): 12 V into 10 ohm gives I = 12/(1.35+10+1.2) = 0.956 A, OUT1 = 12 - 1.35 I, OUT2 = 1.2 I', () => {
    const { v, faults } = rig(12, 'H', 'H', 'L', 10);
    const i = 12 / 12.55;
    expect(near(v['d:OUT1'], 12 - 1.35 * i, 0.005)).toBe(true);
    expect(near(v['d:OUT2'], 1.2 * i, 0.01)).toBe(true);
    expect(faults).not.toContain('floating-subnet');
  });
  it('reverse (IN1 low, IN2 high): the polarity across the load flips', () => {
    const { v } = rig(12, 'H', 'L', 'H', 10);
    expect(v['d:OUT2']).toBeGreaterThan(10);
    expect(v['d:OUT1']).toBeLessThan(1.5);
  });
  it('fast stop (IN1 = IN2): no voltage across the load', () => {
    expect(Math.abs(rig(12, 'H', 'H', 'H', 10).v['d:OUT1'] - rig(12, 'H', 'H', 'H', 10).v['d:OUT2'])).toBeLessThan(0.01);
    expect(Math.abs(rig(12, 'H', 'L', 'L', 10).v['d:OUT1'] - rig(12, 'H', 'L', 'L', 10).v['d:OUT2'])).toBeLessThan(0.01);
  });
  it('enable low: outputs float (free running stop), the load sees nothing even with IN1 high', () => {
    const { v } = rig(12, 'L', 'H', 'L', 10);
    expect(Math.abs(v['d:OUT1'] - v['d:OUT2'])).toBeLessThan(0.01);
    expect(v['d:OUT1']).toBeLessThan(0.1);
  });
  it('supply below the 4.8 V minimum (VIH + 2.5 V): outputs stay off', () => {
    expect(rig(3, 'H', 'H', 'L', 10).v['d:OUT1']).toBeLessThan(0.1);
    expect(rig(5, 'H', 'H', 'L', 10).v['d:OUT1']).toBeGreaterThan(2);
  });
  it('a leg above the 2 A DC rating warns; 0.96 A does not', () => {
    expect(rig(12, 'H', 'H', 'L', 2).faults).toContain('l298-overcurrent-d');
    expect(rig(12, 'H', 'H', 'L', 10).faults).not.toContain('l298-overcurrent-d');
  });
});
