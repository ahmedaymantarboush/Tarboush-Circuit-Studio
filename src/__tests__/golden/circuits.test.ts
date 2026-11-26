// Golden circuits: expected values are closed-form physics (Ohm, RC, diode drop), NOT copies of simulator output.
// Cases the solver gets wrong today are `it.fails`: the gate stays green, the gap stays visible, and the test
// turns red the moment someone fixes the solver, which tells them to flip it to a plain `it`.
import { describe, expect, it } from 'vitest';
import { circuit, near, run, wire } from './harness';
import { solveCircuitElectricalNetwork, createSpiceMemory } from '../../simulation/spiceSolver';
import { COMPONENT_CATALOG } from '../../catalog/componentCatalog';

const V5 = { id: 'v', kind: 'power-5v', props: { voltage: 5 } };
const GND = { id: 'g', kind: 'power-gnd' };
const R = (id: string, ohms: number) => ({ id, kind: 'resistor', props: { resistance: ohms } });

describe('golden: linear DC (should pass today)', () => {
  it('divider 10k/10k from 5 V gives 2.5 V', () => {
    const { tel } = run(circuit([V5, GND, R('r1', 1e4), R('r2', 1e4)], [
      wire('1', ['v', 'OUT'], ['r1', 'A']), wire('2', ['r1', 'B'], ['r2', 'A']), wire('3', ['r2', 'B'], ['g', 'GND'])]));
    expect(near(tel.nodeVoltages['r1:B'], 2.5, 0.01)).toBe(true);
  });

  it('divider 1k/3k from 5 V gives 3.75 V (unequal ratio)', () => {
    const { tel } = run(circuit([V5, GND, R('r1', 1e3), R('r2', 3e3)], [
      wire('1', ['v', 'OUT'], ['r1', 'A']), wire('2', ['r1', 'B'], ['r2', 'A']), wire('3', ['r2', 'B'], ['g', 'GND'])]));
    expect(near(tel.nodeVoltages['r1:B'], 3.75, 0.01)).toBe(true);
  });

  it('LED + 220 ohm from 5 V (catalog led-red Vf 1.85 V): current within 10 percent of (5-1.85)/220 = 14.3 mA', () => {
    const { tel } = run(circuit([V5, GND, R('r', 220), { id: 'l', kind: 'led-red' }], [
      wire('1', ['v', 'OUT'], ['r', 'A']), wire('2', ['r', 'B'], ['l', 'A']), wire('3', ['l', 'K'], ['g', 'GND'])]));
    expect(near(tel.componentStates.l.currentMa, 14.32, 0.10)).toBe(true);
  });

  it('LED with a 5 mA limit and a 220 ohm resistor raises an overcurrent fault; a 40 mA limit does not', () => {
    const mk = (maxCurrentMa: number) => run(circuit([V5, GND, R('r', 220), { id: 'l', kind: 'led-red', props: { maxCurrentMa } }], [
      wire('1', ['v', 'OUT'], ['r', 'A']), wire('2', ['r', 'B'], ['l', 'A']), wire('3', ['l', 'K'], ['g', 'GND'])])).tel.faults;
    expect(mk(5).some((f) => f.id.startsWith('led-overcurrent'))).toBe(true);
    expect(mk(40).some((f) => f.id.startsWith('led-overcurrent'))).toBe(false);
  });

  it('a 5 V source wired straight to GND reports a critical short', () => {
    const { tel } = run(circuit([V5, GND], [wire('1', ['v', 'OUT'], ['g', 'GND'])]));
    expect(tel.faults.some((f) => f.severity === 'critical')).toBe(true);
  });
});

describe('golden: transient (should pass within tolerance today)', () => {
  it('RC charge, R=10k C=10uF (tau 0.1 s): within 5 percent of 5(1-e^(-t/tau)) at 0.2 s, 0.4 s, 1 s', () => {
    const { trace } = run(circuit([V5, GND, R('r', 1e4), { id: 'c', kind: 'capacitor-ceramic', props: { capacitanceUf: 10 } }], [
      wire('1', ['v', 'OUT'], ['r', 'A']), wire('2', ['r', 'B'], ['c', 'A']), wire('3', ['c', 'B'], ['g', 'GND'])]), 50, 0.02);
    for (const frame of [10, 20, 50]) {
      const t = frame * 0.02;
      expect(near(trace[frame - 1].nodeVoltages['c:A'], 5 * (1 - Math.exp(-t / 0.1)), 0.05), `t=${t}`).toBe(true);
    }
  });
});

// ---- Known solver gaps. Each is a real bug found in review (spiceSolver.ts at 192e9ea). ----
  it('zener 1N4733A reverse breakdown: 12 V through 1k (about 6.9 mA) gives 5.1 V - (49 - 6.9) mA x 7 ohm = 4.81 V. DERIVED from the sheet\'s two numbers (5.1 V at 49 mA, ZZT 7 ohm) by a straight line; the sheet gives no value at 6.9 mA', () => {
    const { tel } = run(circuit([{ id: 'v', kind: 'power-5v', props: { voltage: 12 } }, GND, R('r', 1e3), { id: 'z', kind: 'diode-zener-5v1' }], [
      wire('1', ['v', 'OUT'], ['r', 'A']), wire('2', ['r', 'B'], ['z', 'K']), wire('3', ['z', 'A'], ['g', 'GND'])]));
    expect(near(tel.nodeVoltages['z:K'], 4.81, 0.05)).toBe(true);
  });

describe('golden: KNOWN GAPS (it.fails = wrong today; fix the solver, then change to it)', () => {
  it('ideal 5 V source across 1 ohm sits at 5 V (fixed in p0/solver-core: true MNA source rows)', () => {
    const { tel } = run(circuit([V5, GND, R('r', 1)], [wire('1', ['v', 'OUT'], ['r', 'A']), wire('2', ['r', 'B'], ['g', 'GND'])]));
    expect(near(tel.nodeVoltages['r:A'], 5, 0.01)).toBe(true);
  });

  // Beta assumption: 2N2222A min hFE is 75 at Ic=10 mA/Vce=10 V (onsemi P2N2222A datasheet), typical about 100-200. Ib=(5-0.7)/100k=43 uA gives Ic(max)=3.2 mA at hFE 75, well under the 4.8 mA the 1k can pass, so the real part is NOT hard-saturated:
  // Vc about 1.8 V at hFE 75, 0.2 V only if hFE >= 112. The assertion below (Vc < 2.5 V and Vb about 0.7 V) holds for any hFE in 75-300 and still fails today (off, Vc 5 V).
  it('NPN 2N2222, 5 V, 100k base, 1k collector: transistor conducts hard (fixed in p0/solver-core: Ebers-Moll)', () => {
    const { tel } = run(circuit([V5, GND, R('rb', 1e5), R('rc', 1e3), { id: 'q', kind: 'bjt-2n2222' }], [
      wire('1', ['v', 'OUT'], ['rb', 'A']), wire('2', ['rb', 'B'], ['q', 'B']), wire('3', ['v', 'OUT'], ['rc', 'A']),
      wire('4', ['rc', 'B'], ['q', 'C']), wire('5', ['q', 'E'], ['g', 'GND'])]), 3);
    expect(tel.nodeVoltages['q:C']).toBeLessThan(2.5);
    expect(near(tel.nodeVoltages['q:B'], 0.7, 0.15)).toBe(true);
  });

  it('LM358 voltage follower of a 1.25 V divider outputs 1.25 V (fixed in p0/solver-core: real op-amp VCVS with rail clamping)', () => {
    const { tel } = run(circuit([V5, GND, R('ra', 3e3), R('rb', 1e3), { id: 'o', kind: 'lm358' }], [
      wire('1', ['v', 'OUT'], ['ra', 'A']), wire('2', ['ra', 'B'], ['rb', 'A']), wire('3', ['rb', 'B'], ['g', 'GND']),
      wire('4', ['ra', 'B'], ['o', 'IN1+']), wire('5', ['o', 'IN1-'], ['o', 'OUT1']), wire('6', ['v', 'OUT'], ['o', 'VCC']), wire('7', ['g', 'GND'], ['o', 'GND'])]), 10);
    expect(near(tel.nodeVoltages['o:OUT1'], 1.25, 0.02)).toBe(true);
  });

  it('diode 1N4007 (catalog Vf 0.75 V) + 1k from 5 V: resistor voltage is (5-0.75) = 4.25 V within 0.3 percent (fixed in p0/solver-core: Shockley + Newton)', () => {
    const { tel } = run(circuit([V5, GND, { id: 'd', kind: 'diode-1n4007' }, R('r', 1e3)], [
      wire('1', ['v', 'OUT'], ['d', 'A']), wire('2', ['d', 'K'], ['r', 'A']), wire('3', ['r', 'B'], ['g', 'GND'])]));
    expect(near(tel.nodeVoltages['r:A'], 4.25, 0.003)).toBe(true);
  });

  it('LED + 220 ohm (catalog Vf 1.85 V): current within 2 percent of 14.3 mA (fixed in p0/solver-core: Shockley + Newton)', () => {
    const { tel } = run(circuit([V5, GND, R('r', 220), { id: 'l', kind: 'led-red' }], [
      wire('1', ['v', 'OUT'], ['r', 'A']), wire('2', ['r', 'B'], ['l', 'A']), wire('3', ['l', 'K'], ['g', 'GND'])]));
    expect(near(tel.componentStates.l.currentMa, 14.32, 0.02)).toBe(true);
  });

  it('RL step: L=100 mH, R=100 ohm from 5 V (tau 1 ms): inductor current at 1 ms is 63 percent of 50 mA (fixed in p0/solver-core: trapezoidal flux + LTE sub-stepping)', () => {
    const { trace } = run(circuit([V5, GND, { id: 'l', kind: 'inductor', props: { inductanceMh: 100 } }, R('r', 100)], [
      wire('1', ['v', 'OUT'], ['l', 'A']), wire('2', ['l', 'B'], ['r', 'A']), wire('3', ['r', 'B'], ['g', 'GND'])]), 5, 0.001);
    // after 1 ms the resistor node should be 5*(1-e^-1)=3.16 V, not an instant 5 V
    expect(near(trace[0].nodeVoltages['r:A'], 3.16, 0.05)).toBe(true);
  });
  // ngspice-47 reference (scripts/ngspice-compare.ts): the cap node settles at 4.363 V and never exceeds the source.
  // Ours rings through the stiff diode: 5.76 V at t=5 ms (dt 5 ms), worse as dt shrinks (5.88 V at 1 ms). Unphysical: a
  // diode cannot push a capacitor above its source. Independent of ngspice: the 5 V ceiling is plain physics.
  it('diode charging a 10 uF cap (10k bleed) never exceeds the 5 V source and settles near 4.36 V', () => {
    const proj = circuit([V5, GND, { id: 'd', kind: 'diode-1n4007' }, { id: 'c', kind: 'capacitor-ceramic', props: { capacitanceUf: 10 } }, R('rl', 1e4)], [
      wire('1', ['v', 'OUT'], ['d', 'A']), wire('2', ['d', 'K'], ['c', 'A']), wire('3', ['c', 'B'], ['g', 'GND']),
      wire('4', ['d', 'K'], ['rl', 'A']), wire('5', ['rl', 'B'], ['g', 'GND'])]);
    const { trace } = run(proj, 100, 0.005);
    const peak = Math.max(...trace.map((t) => t.nodeVoltages['c:A']));
    expect(peak).toBeLessThanOrEqual(5.05);
    expect(near(trace[trace.length - 1].nodeVoltages['c:A'], 4.36, 0.03)).toBe(true);
  });
  // Found by ngspice compare: wiring a bridge rectifier (catalog behavior 'diode', pins AC1/AC2/PLUS/MINUS) throws
  // TypeError in stampG because the junction looks up pins A and K that this part does not have. Expected: no throw and
  // the + node about 2 diode drops below the 5 V input (ngspice with the catalog diode: see xcheck:solver).
  it('bridge rectifier MB10S with 5 V on AC1 does not crash the solver and powers a 1k load', () => {
    const { tel } = run(circuit([V5, GND, R('r', 1e3), { id: 'b', kind: 'bridge-rectifier' }], [
      wire('1', ['v', 'OUT'], ['b', 'AC1']), wire('2', ['b', 'AC2'], ['g', 'GND']), wire('3', ['b', 'PLUS'], ['r', 'A']),
      wire('4', ['r', 'B'], ['b', 'MINUS']), wire('5', ['b', 'MINUS'], ['g', 'GND'])]));
    expect(tel.nodeVoltages['r:A']).toBeGreaterThan(3.0);
    expect(tel.nodeVoltages['r:A']).toBeLessThan(4.5);
  });

  // Same trap-ringing class as the diode case, through a BJT cutting off: emitter follower at 5 V charges a 10 uF cap
  // with 10k bleed. Physics caps the emitter at Vb - Vbe ~ 4.35 V; measured today: 5.98 V (worse than the diode case).
  it('NPN emitter follower charging a 10 uF cap (10k bleed) never exceeds 4.45 V and settles near 4.37 V', () => {
    const proj = circuit([V5, GND, { id: 'q', kind: 'bjt-2n2222' }, { id: 'c', kind: 'capacitor-ceramic', props: { capacitanceUf: 10 } }, R('rl', 1e4)], [
      wire('1', ['v', 'OUT'], ['q', 'B']), wire('2', ['v', 'OUT'], ['q', 'C']),
      wire('3', ['q', 'E'], ['c', 'A']), wire('4', ['c', 'B'], ['g', 'GND']),
      wire('5', ['q', 'E'], ['rl', 'A']), wire('6', ['rl', 'B'], ['g', 'GND'])]);
    const { trace } = run(proj, 100, 0.005);
    const peak = Math.max(...trace.map((t) => t.nodeVoltages['c:A']));
    expect(peak).toBeLessThanOrEqual(4.45);
    expect(near(trace[trace.length - 1].nodeVoltages['c:A'], 4.37, 0.03)).toBe(true);
  });
});

describe('golden: BSS138 4-ch level shifter (SparkFun BOB-12009 topology)', () => {
  const V3 = { id: 'v3', kind: 'power-3v3' };
  const LS = { id: 'ls', kind: 'level-shifter-4ch' };
  const rails = [
    wire('a', ['v', 'OUT'], ['ls', 'HV']), wire('b', ['v3', 'OUT'], ['ls', 'LV']), wire('c', ['g', 'GND'], ['ls', 'GND']),
  ];

  it('idle: LV side sits at 3.3 V, HV side at 5 V (10k pull-ups, channel off)', () => {
    const { tel } = run(circuit([V5, V3, GND, LS], rails));
    expect(near(tel.nodeVoltages['ls:LV1'], 3.3, 0.02)).toBe(true);
    expect(near(tel.nodeVoltages['ls:HV1'], 5, 0.02)).toBe(true);
  });

  it('low from the LV side pulls the HV side low (channel on: Vgs = LV > Vth)', () => {
    const { tel } = run(circuit([V5, V3, GND, LS], [...rails, wire('d', ['ls', 'LV1'], ['g', 'GND'])]));
    expect(tel.nodeVoltages['ls:LV1']).toBeLessThan(0.01);
    expect(tel.nodeVoltages['ls:HV1']).toBeLessThan(0.2); // 10k to 5 V vs on-channel, real boards read near 0
    expect(near(tel.nodeVoltages['ls:HV2'], 5, 0.02)).toBe(true); // other channels unaffected
  });

  it('low from the HV side pulls the LV side low (reverse conduction through the symmetric channel)', () => {
    const { tel } = run(circuit([V5, V3, GND, LS], [...rails, wire('d', ['ls', 'HV1'], ['g', 'GND'])]));
    expect(tel.nodeVoltages['ls:HV1']).toBeLessThan(0.01);
    expect(tel.nodeVoltages['ls:LV1']).toBeLessThan(0.5);
    expect(near(tel.nodeVoltages['ls:LV2'], 3.3, 0.02)).toBe(true);
  });
});

describe('golden: WS2812B supply current (datasheet: ~1 mA quiescent + 20 mA max per lit channel)', () => {
  const mk = (kind: string, pixels?: [number, number, number][]) =>
    solveCircuitElectricalNetwork(
      circuit([V5, GND, { id: 'n', kind }], [wire('1', ['v', 'OUT'], ['n', 'VCC']), wire('2', ['g', 'GND'], ['n', 'GND'])]),
      {}, createSpiceMemory(), 0.016, [], [], { neopixelPixels: () => pixels },
    ).totalCurrentMa;

  it('single pixel: 1 mA dark, 21 mA full red, 61 mA full white', () => {
    expect(mk('neopixel-single')).toBeCloseTo(1, 1);
    expect(mk('neopixel-single', [[255, 0, 0]])).toBeCloseTo(21, 1);
    expect(mk('neopixel-single', [[255, 255, 255]])).toBeCloseTo(61, 1);
  });

  it('strip-8: 8 mA all dark, 488 mA all full white (matches the 480 mA spec on the entry)', () => {
    expect(mk('neopixel-strip-8')).toBeCloseTo(8, 1);
    expect(mk('neopixel-strip-8', Array.from({ length: 8 }, () => [255, 255, 255] as [number, number, number]))).toBeCloseTo(488, 0);
  });
});

describe('golden: small resistances (shunt range)', () => {
  // Closed form: 5 V across 0.01 + 100 ohm -> the divider node is 5*100/100.01 = 4.999500 V.
  // A min-resistance clamp at 0.05 ohm reads 4.9975 V instead (0.04 percent low): small, but
  // it makes 10 mOhm current-sense shunts read 5x high, so the floor sits at 0.01 ohm.
  it('source via 0.01 ohm into 100 ohm: divider node is 4.9995 V within 0.02 percent', () => {
    const { tel } = run(circuit([V5, GND, R('ra', 0.01), R('rb', 100)], [
      wire('1', ['v', 'OUT'], ['ra', 'A']), wire('2', ['ra', 'B'], ['rb', 'A']), wire('3', ['rb', 'B'], ['g', 'GND'])]));
    expect(near(tel.nodeVoltages['ra:B'], 4.9995, 0.0002, 0.0005)).toBe(true);
  });
});

describe('golden: catalog pin ids vs solver pin lookups (the mismatch class behind the MB10S crash)', () => {
  // Axial diodes declare pin ids A/B with silkscreen labels A/K (twoPin helper). The UI and demo
  // projects wire by id (B); goldens wire by label (K). Both must conduct - a diode open in a
  // UI-built circuit is the same bug class as the MB10S TypeError.
  it('1N4007 conducts when wired by catalog pin ids (A/B), as the UI and demos emit', () => {
    const { tel } = run(circuit([V5, GND, R('r', 1e3), { id: 'd', kind: 'diode-1n4007' }], [
      wire('1', ['v', 'OUT'], ['d', 'A']), wire('2', ['d', 'B'], ['r', 'A']), wire('3', ['r', 'B'], ['g', 'GND'])]));
    expect(near(tel.nodeVoltages['r:A'], 4.25, 0.03)).toBe(true);
  });

  it('every junction-behavior part resolves the pins the solver looks up (id or silkscreen label)', () => {
    for (const c of COMPONENT_CATALOG) {
      const ids = new Set(c.pins.map((p) => p.id));
      const labels = new Set(c.pins.map((p) => p.label));
      const has = (name: string) => ids.has(name) || labels.has(name);
      const isLed = c.behavior === 'led' && c.kind !== 'traffic-light' && c.kind !== 'led-bar-graph';
      if (isLed || c.behavior === 'diode' || c.behavior === 'zener' || c.behavior === 'optocoupler') {
        expect(has('A') && (has('K') || has('B')), `${c.kind} (${c.behavior}) anode/cathode pins`).toBe(true);
      }
      if (c.behavior === 'bridge-rectifier') {
        expect(has('AC1') && has('AC2') && has('PLUS') && has('MINUS'), `${c.kind} bridge pins`).toBe(true);
      }
    }
  });
});

describe('golden: op-amp stiff transitions (regression lock)', () => {
  // LM358 comparator: in+ at 2.5 V (divider), in- an RC from 5 V crossing 2.5 V ~6.9 ms in; 100 nF on the
  // output via 1k. When the output slams 3.5 V -> 0.01 V the rail state engages as an ideal clamp, which
  // absorbs the cap's history current, so no overshoot is physical here. Locks that expectation: the BE
  // re-solve on rail flips must not change it, and a future op-amp model with Rout in rail states must not ring.
  it('LM358 comparator slam: output cap stays within the rails', () => {
    const proj = circuit([V5, GND, { id: 'o', kind: 'lm358' }, R('r1', 1e4), R('r2', 1e4), R('rc', 1e4), { id: 'ci', kind: 'capacitor-ceramic', props: { capacitanceUf: 1 } }, R('ro', 1e3), { id: 'co', kind: 'capacitor-ceramic', props: { capacitanceUf: 0.1 } }], [
      wire('1', ['v', 'OUT'], ['o', 'VCC']), wire('2', ['o', 'GND'], ['g', 'GND']),
      wire('3', ['v', 'OUT'], ['r1', 'A']), wire('4', ['r1', 'B'], ['o', 'IN1+']), wire('5', ['o', 'IN1+'], ['r2', 'A']), wire('6', ['r2', 'B'], ['g', 'GND']),
      wire('7', ['v', 'OUT'], ['rc', 'A']), wire('8', ['rc', 'B'], ['o', 'IN1-']), wire('9', ['o', 'IN1-'], ['ci', 'A']), wire('10', ['ci', 'B'], ['g', 'GND']),
      wire('11', ['o', 'OUT1'], ['ro', 'A']), wire('12', ['ro', 'B'], ['co', 'A']), wire('13', ['co', 'B'], ['g', 'GND'])]);
    const { trace } = run(proj, 100, 0.002);
    const vs = trace.map((t) => t.nodeVoltages['co:A']);
    expect(Math.max(...vs)).toBeLessThanOrEqual(3.55); // high rail is Vcc-1.5 = 3.5 V
    expect(Math.min(...vs)).toBeGreaterThanOrEqual(-0.05);
    expect(vs[vs.length - 1]).toBeLessThan(0.1); // ends slammed low
  });
});
