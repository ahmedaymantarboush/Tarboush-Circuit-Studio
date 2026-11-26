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

// Levels as voltages (not only 0/5 V) and both channels, so the logic threshold, the supply minimum and the B-side pin mapping are pinned.
const rigV = (o: { vs?: number; enV: number; inHiV: number; inLoV?: number; ch?: 'A' | 'B'; rl?: number }) => {
  const ch = o.ch ?? 'A';
  const [en, ia, ib, oa, ob] = ch === 'A' ? ['ENA', 'IN1', 'IN2', 'OUT1', 'OUT2'] : ['ENB', 'IN3', 'IN4', 'OUT3', 'OUT4'];
  const src = (id: string, v: number) => ({ id, kind: 'power-5v', props: { voltage: v } });
  const t = run(circuit([src('v', o.vs ?? 12), src('e', o.enV), src('hi', o.inHiV), src('lo', o.inLoV ?? 0), { id: 'g', kind: 'power-gnd' }, { id: 'd', kind: 'l298n-driver' }, { id: 'rl', kind: 'resistor', props: { resistance: o.rl ?? 10 } }], [
    wire('1', ['v', 'OUT'], ['d', 'V12']), wire('2', ['g', 'GND'], ['d', 'GND']), wire('3', ['e', 'OUT'], ['d', en]), wire('4', ['hi', 'OUT'], ['d', ia]), wire('5', ['lo', 'OUT'], ['d', ib]),
    wire('6', ['d', oa], ['rl', 'A']), wire('7', ['d', ob], ['rl', 'B'])]), 5).tel;
  return { hi: t.nodeVoltages[`d:${oa}`], lo: t.nodeVoltages[`d:${ob}`] };
};

describe('l298n-driver thresholds, supply minimum and channel B', () => {
  it('input threshold sits at 1.9 V: 1.8 V reads low (both legs sink), 2.0 V reads high', () => {
    // IN1 at the test level, IN2 low: high reading drives the load (OUT1 high), low reading leaves no voltage across it.
    expect(Math.abs(rigV({ enV: 5, inHiV: 1.8 }).hi - rigV({ enV: 5, inHiV: 1.8 }).lo)).toBeLessThan(0.01);
    expect(rigV({ enV: 5, inHiV: 2.0 }).hi).toBeGreaterThan(10);
  });
  it('enable threshold sits at 1.9 V: 1.8 V is off, 2.0 V is on', () => {
    expect(rigV({ enV: 1.8, inHiV: 5 }).hi).toBeLessThan(0.1);
    expect(rigV({ enV: 2.0, inHiV: 5 }).hi).toBeGreaterThan(10);
  });
  it('supply minimum 4.8 V: 4.5 V and 4.7 V are off, 4.9 V is on', () => {
    expect(rigV({ vs: 4.5, enV: 5, inHiV: 5 }).hi).toBeLessThan(0.1);
    expect(rigV({ vs: 4.7, enV: 5, inHiV: 5 }).hi).toBeLessThan(0.1);
    expect(rigV({ vs: 4.9, enV: 5, inHiV: 5 }).hi).toBeGreaterThan(1.5);
  });
  it('channel B (ENB, IN3, IN4, OUT3, OUT4) follows the same truth table as channel A', () => {
    const i = 12 / 12.55;
    const b = rigV({ enV: 5, inHiV: 5, ch: 'B' });
    expect(near(b.hi, 12 - 1.35 * i, 0.005)).toBe(true);
    expect(near(b.lo, 1.2 * i, 0.01)).toBe(true);
    expect(rigV({ enV: 0, inHiV: 5, ch: 'B' }).hi).toBeLessThan(0.1);
  });
});

describe('unwired enable pins are announced', () => {
  const faultsFor = (kind: string, wired: string[], o: { ins?: string[]; noVcc1?: boolean } = {}) => {
    const src = (id: string, v: number) => ({ id, kind: 'power-5v', props: { voltage: v } });
    const pins = kind === 'l298n-driver' ? { sup: 'V12', gnd: ['GND'] } : { sup: 'VCC2', gnd: ['GND', 'GND2', 'GND3', 'GND4'] };
    const w = [wire('s', ['v', 'OUT'], ['d', pins.sup]), ...pins.gnd.map((p, i) => wire(`g${i}`, ['g', 'GND'], ['d', p])), ...wired.map((p, i) => wire(`e${i}`, ['h', 'OUT'], ['d', p]))];
    if (kind === 'l293d' && !o.noVcc1) w.push(wire('l', ['h', 'OUT'], ['d', 'VCC1']));
    for (const p of o.ins ?? ['IN1', 'IN2', 'IN3', 'IN4']) w.push(wire(`i${p}`, ['h', 'OUT'], ['d', p]));
    return ((run(circuit([src('v', 12), src('h', 5), { id: 'g', kind: 'power-gnd' }, { id: 'd', kind }], w), 3).tel.faults ?? []) as { id: string; severity: string; detail: string }[]);
  };
  it('l298n-driver with ENA and ENB unwired raises one warning per channel, wired ones do not', () => {
    const f = faultsFor('l298n-driver', ['ENB']).map((x) => x.id);
    expect(f).toContain('enable-unwired-d-ENA');
    expect(f).not.toContain('enable-unwired-d-ENB');
    expect(faultsFor('l298n-driver', []).map((x) => x.id)).toEqual(expect.arrayContaining(['enable-unwired-d-ENA', 'enable-unwired-d-ENB']));
    expect(faultsFor('l298n-driver', ['ENA', 'ENB']).map((x) => x.id).some((i) => i.startsWith('enable-unwired'))).toBe(false);
  });
  it('l293d with EN1 and EN2 unwired warns for each', () => {
    const f = faultsFor('l293d', []);
    expect(f.map((x) => x.id)).toEqual(expect.arrayContaining(['enable-unwired-d-EN1', 'enable-unwired-d-EN2']));
    expect(f.find((x) => x.id === 'enable-unwired-d-EN1')!.severity).toBe('warning');
    expect(faultsFor('l293d', ['EN1', 'EN2']).map((x) => x.id).some((i) => i.startsWith('enable-unwired'))).toBe(false);
  });
  it('the jumper sentence is for the L298N module only, not the bare L293D chip', () => {
    const detail = (kind: string) => String((faultsFor(kind, []) as unknown as { id: string; detail: string }[]).find((f) => f.id.startsWith('enable-unwired'))!.detail);
    expect(detail('l298n-driver')).toMatch(/jumper/);
    expect(detail('l293d')).not.toMatch(/jumper|L298N/);
  });
  it('a channel whose IN pins are unwired is unused and gets no enable warning', () => {
    const ids = (kind: string, ins: string[]) => faultsFor(kind, [], { ins }).map((x) => x.id);
    expect(ids('l298n-driver', ['IN1', 'IN2'])).toContain('enable-unwired-d-ENA');
    expect(ids('l298n-driver', ['IN1', 'IN2'])).not.toContain('enable-unwired-d-ENB');
    expect(ids('l298n-driver', ['IN2'])).toContain('enable-unwired-d-ENA');
    expect(ids('l298n-driver', ['IN3'])).toContain('enable-unwired-d-ENB');
    expect(ids('l298n-driver', ['IN4'])).toContain('enable-unwired-d-ENB');
    expect(ids('l298n-driver', ['IN4'])).not.toContain('enable-unwired-d-ENA');
    expect(ids('l293d', ['IN4'])).toContain('enable-unwired-d-EN2');
    expect(ids('l293d', ['IN3'])).toContain('enable-unwired-d-EN2');
    expect(ids('l293d', ['IN3'])).not.toContain('enable-unwired-d-EN1');
    expect(ids('l293d', ['IN2'])).toContain('enable-unwired-d-EN1');
    expect(ids('l293d', ['IN2'])).not.toContain('enable-unwired-d-EN2');
    expect(ids('l298n-driver', []).some((i) => i.startsWith('enable-unwired'))).toBe(false);
  });
  it('l293d with VCC1 (logic supply) unwired warns that the outputs stay off; wired does not', () => {
    const f = faultsFor('l293d', ['EN1', 'EN2'], { noVcc1: true });
    expect(f.find((x) => x.id === 'logic-supply-unwired-d')?.severity).toBe('warning');
    expect(faultsFor('l293d', ['EN1', 'EN2']).map((x) => x.id)).not.toContain('logic-supply-unwired-d');
    expect(faultsFor('l298n-driver', ['ENA', 'ENB']).map((x) => x.id)).not.toContain('logic-supply-unwired-d');
  });
});
