// A catalog kind the solver cannot model must show up as a critical fault instead of silently reading 0 V everywhere.
import { describe, expect, it } from 'vitest';
import { circuit, near, run, wire } from './golden/harness';
import { solveCircuitElectricalNetwork, createSpiceMemory, noiseKick } from '../simulation/spiceSolver';

const base = (kind: string) => circuit(
  [{ id: 'v', kind: 'power-5v', props: { voltage: 5 } }, { id: 'g', kind: 'power-gnd' }, { id: 'rl', kind: 'resistor', props: { resistance: 1e3 } }, { id: 'q', kind }],
  [wire('1', ['v', 'OUT'], ['rl', 'A']), wire('2', ['rl', 'B'], ['g', 'GND'])]);

describe('solver is loud about parts it cannot model', () => {
  it('a component kind that is not in the catalog raises a critical unknown-kind fault naming the kind', () => {
    const { tel } = run(base('transistor-pnp'));
    const f = tel.faults.find((x: any) => x.id === 'unknown-kind-q');
    expect(f?.severity).toBe('critical');
    expect(f?.detail).toContain('transistor-pnp');
    expect(f?.nodeIds).toEqual(['q']);
  });
  it('a known kind raises no unknown-kind or pin-mismatch fault', () => {
    const { tel } = run(base('mosfet-irf9540'));
    expect(tel.faults.filter((x: any) => /unknown-kind|pin-mismatch/.test(x.id))).toEqual([]);
  });
  it('a transistor or MOSFET definition missing its G/D/S or B/C/E pins raises a pin-mismatch fault', () => {
    const custom = [
      { kind: 'bad-fet', name: 'bad', category: 'Active', behavior: 'mosfet-p', pins: [{ id: 'B', label: 'B', x: 0, y: 0 }, { id: 'C', label: 'C', x: 0, y: 1 }, { id: 'E', label: 'E', x: 0, y: 2 }], defaultProps: {} },
    ] as any;
    const p = base('bad-fet');
    const tel = solveCircuitElectricalNetwork(p, {}, createSpiceMemory(), 0.02, [], custom);
    expect(tel.faults.some((x: any) => x.id === 'pin-mismatch-q')).toBe(true);
  });
  it('an op-amp definition missing IN1+/IN1-/OUT1/VCC raises a pin-mismatch fault, and every catalog op-amp has all four', () => {
    const custom = [{ kind: 'bad-amp', name: 'bad', category: 'Active', behavior: 'opamp', pins: [{ id: 'A', label: 'A', x: 0, y: 0 }], defaultProps: {} }] as any;
    const tel = solveCircuitElectricalNetwork(base('bad-amp'), {}, createSpiceMemory(), 0.02, [], custom);
    const f = tel.faults.find((x: any) => x.id === 'pin-mismatch-q');
    expect(f?.severity).toBe('critical');
    expect(f?.detail).toContain('IN1+/IN1-/OUT1/VCC');
    for (const k of ['lm358', 'lm741', 'lm393']) expect(run(base(k)).tel.faults.filter((x: any) => x.id.startsWith('pin-mismatch'))).toEqual([]);
  });
  it('an unknown kind wired across the lower half of a 10k/10k divider stamps nothing: the midpoint stays at 5 * 10k / 20k = 2.5 V', () => {
    const p = circuit(
      [{ id: 'v', kind: 'power-5v', props: { voltage: 5 } }, { id: 'g', kind: 'power-gnd' },
        { id: 'r1', kind: 'resistor', props: { resistance: 1e4 } }, { id: 'r2', kind: 'resistor', props: { resistance: 1e4 } }, { id: 'q', kind: 'transistor-pnp' }],
      [wire('1', ['v', 'OUT'], ['r1', 'A']), wire('2', ['r1', 'B'], ['r2', 'A']), wire('3', ['r2', 'B'], ['g', 'GND']),
        wire('4', ['q', 'A'], ['r2', 'A']), wire('5', ['q', 'B'], ['g', 'GND'])]);
    const { tel } = run(p);
    expect(near(tel.nodeVoltages['r2:A'], 2.5, 0.001)).toBe(true);
    expect(tel.faults.some((x: any) => x.id === 'unknown-kind-q')).toBe(true);
  });
  it('a transistor-pnp definition that only has G/S/D pins (the old irf9540 shape) raises a pin-mismatch fault naming B/C/E and does not throw', () => {
    const custom = [{ kind: 'bad-pnp', name: 'bad', category: 'Active', behavior: 'transistor-pnp', pins: ['G', 'S', 'D'].map((id, n) => ({ id, label: id, x: 0, y: n })), defaultProps: {} }] as any;
    const tel = solveCircuitElectricalNetwork(base('bad-pnp'), {}, createSpiceMemory(), 0.02, [], custom);
    const f = tel.faults.find((x: any) => x.id === 'pin-mismatch-q');
    expect(f?.severity).toBe('critical');
    expect(f?.detail).toContain('B/C/E');
    expect(f?.detail).toContain('no B/C/E');
  });
  const follower = (vNeg: 'g' | 'v') => run(circuit(
    [{ id: 'v', kind: 'power-5v', props: { voltage: 5 } }, { id: 'v2', kind: 'power-5v', props: { voltage: 2 } }, { id: 'g', kind: 'power-gnd' }, { id: 'u', kind: 'lm741' }, { id: 'rl', kind: 'resistor', props: { resistance: 1e4 } }],
    [wire('1', ['v', 'OUT'], ['u', 'V+']), wire('2', ['v2', 'OUT'], ['u', 'IN+']), wire('3', ['u', 'OUT'], ['u', 'IN-']), wire('4', ['u', 'OUT'], ['rl', 'A']),
      wire('5', ['rl', 'B'], ['g', 'GND']), wire('6', ['v2', 'GND'], ['g', 'GND']), wire('7', ['u', 'V-'], vNeg === 'g' ? ['g', 'GND'] : ['v', 'OUT'])]));
  it('lm741 uses its real pins: a voltage follower on IN+ (pin 3), OUT (pin 6), V+ (pin 7) holds 2 V', () => {
    const { tel } = follower('g');
    expect(near(tel.nodeVoltages['u:OUT'], 2, 0.01)).toBe(true);
    expect(tel.faults.some((x: any) => x.id.startsWith('opamp-split-supply'))).toBe(false);
  });
  it('lm741 with V- not on ground raises a split-supply warning because only a single supply is modelled', () => {
    const f = follower('v').tel.faults.find((x: any) => x.id === 'opamp-split-supply-u');
    expect(f?.severity).toBe('warning');
  });
  const dual = (kind: string, ch: 1 | 2) => {
    const [ip, im, out] = ch === 1 ? ['IN1+', 'IN1-', 'OUT1'] : ['IN2+', 'IN2-', 'OUT2'];
    return run(circuit(
      [{ id: 'v', kind: 'power-5v', props: { voltage: 5 } }, { id: 'v2', kind: 'power-5v', props: { voltage: 2 } }, { id: 'g', kind: 'power-gnd' }, { id: 'u', kind }, { id: 'rl', kind: 'resistor', props: { resistance: 1e4 } }],
      [wire('1', ['v', 'OUT'], ['u', 'VCC']), wire('2', ['u', 'GND'], ['g', 'GND']), wire('3', ['v2', 'OUT'], ['u', ip]), wire('4', ['u', out], ['u', im]), wire('5', ['u', out], ['rl', 'A']),
        wire('6', ['rl', 'B'], ['g', 'GND']), wire('7', ['v2', 'GND'], ['g', 'GND'])]));
  };
  it('LM358 channel 2 works as a follower (IN2+ 2 V, OUT2 tied to IN2-, holds 2 V), same as channel 1', () => {
    expect(near(dual('lm358', 2).tel.nodeVoltages['u:OUT2'], 2, 0.01)).toBe(true);
    expect(near(dual('lm358', 1).tel.nodeVoltages['u:OUT1'], 2, 0.01)).toBe(true);
  });
  it('lm741 clips near its own V+ pin: V+ 9 V, IN+ 12 V, IN- grounded gives V+ - 1.5 V = 7.5 V (the model headroom, taken from the LM358 card, not an LM741 datasheet figure; a V+/V- pin mix-up gives 3.5 V instead)', () => {
    const { tel } = run(circuit(
      [{ id: 'v', kind: 'power-5v', props: { voltage: 9 } }, { id: 'v2', kind: 'power-5v', props: { voltage: 12 } }, { id: 'g', kind: 'power-gnd' }, { id: 'u', kind: 'lm741' }, { id: 'rl', kind: 'resistor', props: { resistance: 1e4 } }],
      [wire('1', ['v', 'OUT'], ['u', 'V+']), wire('2', ['u', 'V-'], ['g', 'GND']), wire('3', ['v2', 'OUT'], ['u', 'IN+']), wire('4', ['u', 'IN-'], ['g', 'GND']),
        wire('5', ['u', 'OUT'], ['rl', 'A']), wire('6', ['rl', 'B'], ['g', 'GND']), wire('7', ['v2', 'GND'], ['g', 'GND']), wire('8', ['v', 'GND'], ['g', 'GND'])]), 3);
    expect(near(tel.nodeVoltages['u:OUT'], 7.5, 0.02)).toBe(true);
  });
  it('a dual op-amp definition that has OUT2 but lacks IN2+ or IN2- raises a pin-mismatch fault naming the missing pin instead of silently reading 0 V', () => {
    const pins = ['IN1+', 'IN1-', 'OUT1', 'VCC', 'OUT2', 'IN2+'].map((id, n) => ({ id, label: id, x: 0, y: n }));
    const custom = [{ kind: 'bad-dual', name: 'bad', category: 'Active', behavior: 'opamp', pins, defaultProps: {} }] as any;
    const tel = solveCircuitElectricalNetwork(base('bad-dual'), {}, createSpiceMemory(), 0.02, [], custom);
    const f = tel.faults.find((x: any) => x.id === 'pin-mismatch-q');
    expect(f?.severity).toBe('critical');
    expect(f?.detail).toContain('no IN2-');
  });
  it('with noise on, each dual channel gets its own offset: follower outputs sit at 2 V + noiseKick(id) and 2 V + noiseKick(id:2), which differ', () => {
    const p: any = circuit(
      [{ id: 'v', kind: 'power-5v', props: { voltage: 5 } }, { id: 'v2', kind: 'power-5v', props: { voltage: 2 } }, { id: 'g', kind: 'power-gnd' }, { id: 'u', kind: 'lm358' }],
      [wire('1', ['v', 'OUT'], ['u', 'VCC']), wire('2', ['u', 'GND'], ['g', 'GND']), wire('3', ['v2', 'GND'], ['g', 'GND']), wire('4', ['v', 'GND'], ['g', 'GND']),
        wire('5', ['v2', 'OUT'], ['u', 'IN1+']), wire('6', ['u', 'OUT1'], ['u', 'IN1-']), wire('7', ['v2', 'OUT'], ['u', 'IN2+']), wire('8', ['u', 'OUT2'], ['u', 'IN2-'])]);
    p.simulation = { noise: { enabled: true, seed: 3 } };
    const { tel } = run(p, 3);
    const n = { enabled: true, seed: 3 };
    const k1 = noiseKick(n, 'u'), k2 = noiseKick(n, 'u:2');
    expect(k1).not.toBe(k2);
    expect(Math.abs(tel.nodeVoltages['u:OUT1'] - (2 + k1))).toBeLessThan(2e-4);
    expect(Math.abs(tel.nodeVoltages['u:OUT2'] - (2 + k2))).toBeLessThan(2e-4);
  });

  // LM393 comparator, channel 1: open-collector output (TI LM393 datasheet: the output can sink, it cannot source; a pull-up makes the high level).
  const comp = (vp: number, vm: number, load: 'pullup' | 'pulldown') => run(circuit(
    [{ id: 'v', kind: 'power-5v', props: { voltage: 5 } }, { id: 'vp', kind: 'power-5v', props: { voltage: vp } }, { id: 'vm', kind: 'power-5v', props: { voltage: vm } },
      { id: 'g', kind: 'power-gnd' }, { id: 'u', kind: 'lm393' }, { id: 'rl', kind: 'resistor', props: { resistance: 1e4 } }],
    [wire('1', ['v', 'OUT'], ['u', 'VCC']), wire('2', ['u', 'GND'], ['g', 'GND']), wire('3', ['vp', 'OUT'], ['u', 'IN1+']), wire('4', ['vm', 'OUT'], ['u', 'IN1-']),
      wire('5', ['vp', 'GND'], ['g', 'GND']), wire('6', ['vm', 'GND'], ['g', 'GND']), wire('7', ['v', 'GND'], ['g', 'GND']), wire('8', ['u', 'OUT1'], ['rl', 'A']),
      wire('9', ['rl', 'B'], load === 'pullup' ? ['v', 'OUT'] : ['g', 'GND'])]), 3);
  it('lm393 output high (IN+ above IN-) is open: with a 10k pull-up to 5 V the output is 5 V, not the op-amp rail V+ - 1.5 V', () => {
    expect(near(comp(3, 1, 'pullup').tel.nodeVoltages['u:OUT1'], 5, 0.01)).toBe(true);
  });
  it('lm393 output high with only a pull-down load sources nothing: it stays at 0 V', () => {
    expect(Math.abs(comp(3, 1, 'pulldown').tel.nodeVoltages['u:OUT1'])).toBeLessThan(0.01);
  });
  it('lm393 output low (IN+ below IN-) sinks the pull-up current: output near 0 V', () => {
    expect(comp(1, 3, 'pullup').tel.nodeVoltages['u:OUT1']).toBeLessThan(0.1);
  });
  it('lm358 keeps its push-pull output: the same high input into a pull-down load still drives the output above 3 V', () => {
    const t = run(circuit(
      [{ id: 'v', kind: 'power-5v', props: { voltage: 5 } }, { id: 'vp', kind: 'power-5v', props: { voltage: 3 } }, { id: 'g', kind: 'power-gnd' }, { id: 'u', kind: 'lm358' }, { id: 'rl', kind: 'resistor', props: { resistance: 1e4 } }],
      [wire('1', ['v', 'OUT'], ['u', 'VCC']), wire('2', ['u', 'GND'], ['g', 'GND']), wire('3', ['vp', 'OUT'], ['u', 'IN1+']), wire('4', ['u', 'IN1-'], ['g', 'GND']), wire('5', ['vp', 'GND'], ['g', 'GND']),
        wire('6', ['v', 'GND'], ['g', 'GND']), wire('7', ['u', 'OUT1'], ['rl', 'A']), wire('8', ['rl', 'B'], ['g', 'GND'])]), 3);
    expect(t.tel.nodeVoltages['u:OUT1']).toBeGreaterThan(3);
  });
  it('lm393 high with nothing pulling the output up raises a floating-output warning; with a pull-up, or when low, it does not', () => {
    const floating = comp(3, 1, 'pulldown').tel.faults.find((x: any) => x.id === 'open-collector-floating-u');
    expect(floating?.severity).toBe('warning');
    expect(floating?.title).toContain('released output still near 0 V');
    expect(floating?.detail).toContain('Output released but still near 0 V');
    expect(floating?.detail).toContain('pull-up');
    expect(floating?.detail).not.toMatch(/floats/);
    expect(comp(3, 1, 'pullup').tel.faults.some((x: any) => x.id.startsWith('open-collector-floating'))).toBe(false);
    expect(comp(1, 3, 'pulldown').tel.faults.some((x: any) => x.id.startsWith('open-collector-floating'))).toBe(false);
  });
  it('a component id that contains a colon still reports the right owner on channel 2 of the floating warning', () => {
    const p = circuit(
      [{ id: 'v', kind: 'power-5v', props: { voltage: 5 } }, { id: 'vp', kind: 'power-5v', props: { voltage: 3 } }, { id: 'vm', kind: 'power-5v', props: { voltage: 1 } }, { id: 'g', kind: 'power-gnd' },
        { id: 'a:b', kind: 'lm393' }, { id: 'rl', kind: 'resistor', props: { resistance: 1e4 } }],
      [wire('1', ['v', 'OUT'], ['a:b', 'VCC']), wire('2', ['a:b', 'GND'], ['g', 'GND']), wire('3', ['vp', 'OUT'], ['a:b', 'IN2+']), wire('4', ['vm', 'OUT'], ['a:b', 'IN2-']),
        wire('5', ['vp', 'GND'], ['g', 'GND']), wire('6', ['vm', 'GND'], ['g', 'GND']), wire('7', ['v', 'GND'], ['g', 'GND']), wire('8', ['a:b', 'OUT2'], ['rl', 'A']), wire('9', ['rl', 'B'], ['g', 'GND'])]);
    const f = run(p, 3).tel.faults.find((x: any) => x.id === 'open-collector-floating-a:b-2');
    expect(f?.nodeIds).toEqual(['a:b']);
  });
  it('lm358 (push-pull) with its high output pulled to ground raises no open-collector warning', () => {
    const t = run(circuit(
      [{ id: 'v', kind: 'power-5v', props: { voltage: 5 } }, { id: 'vp', kind: 'power-5v', props: { voltage: 3 } }, { id: 'g', kind: 'power-gnd' }, { id: 'u', kind: 'lm358' }, { id: 'rl', kind: 'resistor', props: { resistance: 1 } }],
      [wire('1', ['v', 'OUT'], ['u', 'VCC']), wire('2', ['u', 'GND'], ['g', 'GND']), wire('3', ['vp', 'OUT'], ['u', 'IN1+']), wire('4', ['u', 'IN1-'], ['g', 'GND']), wire('5', ['vp', 'GND'], ['g', 'GND']),
        wire('6', ['v', 'GND'], ['g', 'GND']), wire('7', ['u', 'OUT1'], ['rl', 'A']), wire('8', ['rl', 'B'], ['g', 'GND'])]), 3);
    expect(t.tel.faults.some((x: any) => x.id.startsWith('open-collector-floating'))).toBe(false);
  });
});
