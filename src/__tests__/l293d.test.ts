// L293D (TI SLRS008D): function table (A, EN) -> Y, VOH = VCC2 - 1.4 V typ and VOL = 1.2 V typ at 0.6 A, 600 mA continuous per output,
// 1,2EN enables drivers 1 and 2, 3,4EN drivers 3 and 4. Hand maths: R = 1.4/0.6 + RL + 1.2/0.6.
import { describe, expect, it } from 'vitest';
import { circuit, near, run, wire } from './golden/harness';

type Lvl = 'H' | 'L';
const rig = (o: { vcc2?: number; vcc1?: number; en1?: Lvl; en2?: Lvl; in1?: Lvl; in2?: Lvl; in3?: Lvl; in4?: Lvl; rl?: number; grounds?: string[] }) => {
  const src = (id: string, v: number) => ({ id, kind: 'power-5v', props: { voltage: v } });
  const d = (id: string, pin: string, lvl: Lvl = 'L') => wire(`w${id}`, [lvl === 'H' ? 'h' : 'g', lvl === 'H' ? 'OUT' : 'GND'], ['u', pin]);
  const t = run(circuit([src('m', o.vcc2 ?? 12), src('l', o.vcc1 ?? 5), src('h', 5), { id: 'g', kind: 'power-gnd' }, { id: 'u', kind: 'l293d' },
    { id: 'rl', kind: 'resistor', props: { resistance: o.rl ?? 20 } }, { id: 'r3', kind: 'resistor', props: { resistance: 20 } }], [
    wire('1', ['m', 'OUT'], ['u', 'VCC2']), wire('2', ['l', 'OUT'], ['u', 'VCC1']),
    ...(o.grounds ?? ['GND', 'GND2', 'GND3', 'GND4']).map((p, i) => wire(`g${i}`, ['g', 'GND'], ['u', p])),
    d('e1', 'EN1', o.en1 ?? 'H'), d('e2', 'EN2', o.en2 ?? 'L'), d('i1', 'IN1', o.in1 ?? 'H'), d('i2', 'IN2', o.in2 ?? 'L'), d('i3', 'IN3', o.in3 ?? 'H'), d('i4', 'IN4', o.in4 ?? 'L'),
    wire('a', ['u', 'OUT1'], ['rl', 'A']), wire('b', ['u', 'OUT2'], ['rl', 'B']), wire('c', ['u', 'OUT3'], ['r3', 'A']), wire('d', ['u', 'OUT4'], ['r3', 'B'])]), 5).tel;
  return { v: t.nodeVoltages, faults: (t.faults ?? []).map((f: { id: string }) => f.id) };
};

describe('l293d drivers', () => {
  it('forward on drivers 1 and 2: 12 V into 20 ohm, I = 12/(2.333+20+2) = 0.493 A, OUT1 = 12 - 2.333 I, OUT2 = 2 I', () => {
    const { v, faults } = rig({});
    const i = 12 / (1.4 / 0.6 + 20 + 2);
    expect(near(v['u:OUT1'], 12 - (1.4 / 0.6) * i, 0.005)).toBe(true);
    expect(near(v['u:OUT2'], 2 * i, 0.01)).toBe(true);
    expect(faults).not.toContain('floating-subnet');
  });
  it('reverse: IN1 low, IN2 high flips the polarity', () => {
    const { v } = rig({ in1: 'L', in2: 'H' });
    expect(v['u:OUT2']).toBeGreaterThan(10);
    expect(v['u:OUT1']).toBeLessThan(1.5);
  });
  it('1,2EN low floats drivers 1 and 2 (Z); EN2 low leaves drivers 3 and 4 off while 1,2 run', () => {
    const off = rig({ en1: 'L' });
    expect(Math.abs(off.v['u:OUT1'] - off.v['u:OUT2'])).toBeLessThan(0.01);
    const split = rig({ en1: 'H', en2: 'L' });
    expect(Math.abs(split.v['u:OUT3'] - split.v['u:OUT4'])).toBeLessThan(0.01);
    const both = rig({ en1: 'L', en2: 'H' });
    expect(both.v['u:OUT3']).toBeGreaterThan(9);
    expect(Math.abs(both.v['u:OUT1'] - both.v['u:OUT2'])).toBeLessThan(0.01);
  });
  it('outputs stay off when VCC2 or the VCC1 logic supply is below 4.5 V', () => {
    expect(rig({ vcc2: 3 }).v['u:OUT1']).toBeLessThan(0.1);
    expect(rig({ vcc1: 3 }).v['u:OUT1']).toBeLessThan(0.1);
  });
  it('an output above 600 mA warns (10 ohm load draws 0.84 A); 20 ohm does not', () => {
    expect(rig({ rl: 10 }).faults).toContain('l293d-overcurrent-u');
    expect(rig({}).faults).not.toContain('l293d-overcurrent-u');
  });
  it.each(['GND', 'GND2', 'GND3', 'GND4'])('only %s wired to ground: both driver pairs still work (the four ground pins are one die ground)', (pin) => {
    const { v } = rig({ grounds: [pin], en1: 'H', en2: 'H', in1: 'H', in2: 'L', in3: 'H', in4: 'L' });
    const i = 12 / (1.4 / 0.6 + 20 + 2);
    for (const [hi, lo] of [['u:OUT1', 'u:OUT2'], ['u:OUT3', 'u:OUT4']]) {
      expect(near(v[hi], 12 - (1.4 / 0.6) * i, 0.005)).toBe(true);
      expect(near(v[lo], 2 * i, 0.01)).toBe(true);
    }
  });
});
