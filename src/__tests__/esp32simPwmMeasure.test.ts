// @vitest-environment node
// PWM pad edges measured into a pulse (pwmMeasure.ts) and the engine driving a servo's horn angle from it.
// The edges are the same shape the runner and the worker hand out (ledcPad.ts PwmPadEdge); nothing here runs an engine.
import { describe, expect, it } from 'vitest';
import type { CpuDebugSnapshot, TcsProject, TcsWire } from '../types/circuit';
import { PWM_MEASURE_MAX_EDGES_PER_FEED, PwmPadTap, SERVO_PULSE_US, servoAngleFromPulse } from '../simulation/esp32sim/pwmMeasure';
import { SimulationEngine } from '../simulation/simulationEngine';
import type { BoardRunner } from '../simulation/mcuEmulators';

const HZ = 160_000_000;
const cycles = (us: number) => Math.round((us * HZ) / 1e6);
const e = (cycle: number, level: 0 | 1, pin = 5) => ({ cycle, pin, level });

describe('PwmPadTap: a pulse measured from pad edges', () => {
  it('measures the high time of a complete pulse and the period between two rises', () => {
    const t = new PwmPadTap();
    t.feed('b', [e(0, 1), e(cycles(1500), 0), e(cycles(20_000), 1), e(cycles(21_500), 0)], HZ);
    const m = t.measure('b', 5, HZ);
    expect(m.pulseUs).toBeCloseTo(1500, 3);
    expect(m.periodUs).toBeCloseTo(20_000, 3);
    expect(m.pulses).toBe(2);
    expect(m.incomplete).toBe(0);
  });
  it('a pulse straddling two feeds is measured once, from its own rising edge', () => {
    const t = new PwmPadTap();
    t.feed('b', [e(0, 1)], HZ);
    expect(t.measure('b', 5, HZ).pulseUs).toBeNull();
    t.feed('b', [e(cycles(1500), 0)], HZ);
    expect(t.measure('b', 5, HZ).pulseUs).toBeCloseTo(1500, 3);
    expect(t.measure('b', 5, HZ).pulses).toBe(1);
  });
  it('a falling edge with no rise before it is counted incomplete, never turned into a pulse', () => {
    const t = new PwmPadTap();
    t.feed('b', [e(0, 0), e(cycles(1000), 1), e(cycles(2500), 0)], HZ);
    const m = t.measure('b', 5, HZ);
    expect(m.incomplete).toBe(1);
    expect(m.pulses).toBe(1);
    expect(m.pulseUs).toBeCloseTo(1500, 3); // the complete one, not the orphan
  });
  it('an edge repeating the level the tap is already at invents nothing', () => {
    const t = new PwmPadTap();
    // rise, fall, then a second fall with no rise between: the tap is already low, so it is not a new pulse
    t.feed('b', [e(0, 1), e(cycles(1000), 0), e(cycles(3000), 0)], HZ);
    const m = t.measure('b', 5, HZ);
    expect(m.pulses).toBe(1);
    expect(m.incomplete).toBe(0);
    expect(m.pulseUs).toBeCloseTo(1000, 3);
  });
  it('separates pins on the same board and boards on the same pin', () => {
    const t = new PwmPadTap();
    t.feed('b', [e(0, 1, 5), e(cycles(1000), 0, 5), e(0, 1, 6), e(cycles(2000), 0, 6)], HZ);
    t.feed('other', [e(0, 1, 5), e(cycles(1200), 0, 5)], HZ);
    expect(t.measure('b', 5, HZ).pulseUs).toBeCloseTo(1000, 3);
    expect(t.measure('b', 6, HZ).pulseUs).toBeCloseTo(2000, 3);
    expect(t.measure('other', 5, HZ).pulseUs).toBeCloseTo(1200, 3);
    expect(t.measure('b', 9, HZ)).toEqual({ pulseUs: null, periodUs: null, pulses: 0, incomplete: 0 });
  });
  it('ignores an out-of-order edge instead of folding it into a measurement', () => {
    const t = new PwmPadTap();
    t.feed('b', [e(cycles(100), 1), e(cycles(50), 0), e(cycles(1600), 0)], HZ); // the middle edge is older than the first
    expect(t.measure('b', 5, HZ).pulseUs).toBeCloseTo(1500, 3);
  });
  it('bounds one feed and counts the excess, and refuses a feed with no usable clock', () => {
    const many = new Array(PWM_MEASURE_MAX_EDGES_PER_FEED + 7).fill(0).map((_, i) => e(i * 2, (i % 2) as 0 | 1));
    const t = new PwmPadTap();
    t.feed('b', many, HZ);
    expect(t.droppedEdges).toBe(7);
    const t2 = new PwmPadTap();
    t2.feed('b', [e(0, 1), e(cycles(1000), 0)], 0);
    expect(t2.droppedEdges).toBe(2);
    expect(t2.measure('b', 5, 0).pulseUs).toBeNull();
  });
});

describe('servo angle from a measured pulse', () => {
  it('the SG90 range is the catalog datasheet figure (500-2400 us over 0-180 degrees)', () => {
    expect(SERVO_PULSE_US['servo-sg90']).toEqual({ minUs: 500, maxUs: 2400 });
    expect(servoAngleFromPulse('servo-sg90', 500)).toBe(0);
    expect(servoAngleFromPulse('servo-sg90', 2400)).toBe(180);
    expect(servoAngleFromPulse('servo-sg90', 1450)).toBeCloseTo(90, 6);
  });
  it('clamps outside the range and refuses a kind with no stated range', () => {
    expect(servoAngleFromPulse('servo-sg90', 100)).toBe(0);
    expect(servoAngleFromPulse('servo-sg90', 9000)).toBe(180);
    expect(servoAngleFromPulse('servo-mg996r', 1500)).toBeNull(); // the catalog states no pulse width for it
    expect(servoAngleFromPulse('servo-sg90', Number.NaN)).toBeNull();
  });
});

const w = (id: string, a: [string, string], b: [string, string]): TcsWire => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: b[0], pinId: b[1] } });

function rig(kind = 'servo-sg90'): TcsProject {
  return {
    format: 'tarboush-project', version: 1, exportedAt: '', name: 'pwm', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'esp32-c3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'espidf', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.c', content: '' }] },
    components: [{ id: 'servo', kind, x: 300, y: 0, props: {} }],
    wires: [w('1', ['b', 'GPIO5'], ['servo', 'SIG'])],
  } as unknown as TcsProject;
}

/** A runner that hands over PWM edges once and reports a drive for the same pin, so both paths are visible. */
function fakeRunner(edges: Array<{ cycle: number; pin: number; level: 0 | 1 }>, duty = 0.2): BoardRunner {
  let pending = edges;
  const snap = (): CpuDebugSnapshot => ({ boardId: 'b', engine: 'fake', pc: 0, sp: 0, cycles: 10_000_000, halted: false, registers: {}, unavailable: [] });
  return {
    step: () => undefined,
    getPinDrives: () => ({ 'b:GPIO5': { mode: 'pwm', digitalHigh: duty >= 0.5, pwmDuty: duty } }),
    getDebugSnapshot: snap,
    takePwmPadEdges: () => { const x = pending; pending = []; return x; },
    guestClockHz: () => HZ,
  };
}

describe('the engine drives the servo from the measured pulse', () => {
  it('a 1500 us pulse sets the horn angle, even though the averaged duty would say 36 degrees', () => {
    const eng = new SimulationEngine(rig());
    eng.__setRunnerForTest('b', fakeRunner([e(0, 1), e(cycles(1500), 0)], 0.2));
    eng.step(20);
    const angles = eng.getPeripheralState().servoAngles;
    expect(angles.servo).toBe(95); // (1500-500)/(2400-500) * 180 = 94.7
  });
  it('with no pulse measured, the averaged duty still drives the angle (nothing regresses)', () => {
    const eng = new SimulationEngine(rig());
    eng.__setRunnerForTest('b', fakeRunner([], 0.5));
    eng.step(20);
    expect(eng.getPeripheralState().servoAngles.servo).toBe(90);
  });
  it('a kind with no stated pulse range keeps the duty mapping, not a guessed range', () => {
    const eng = new SimulationEngine(rig('servo-mg996r'));
    eng.__setRunnerForTest('b', fakeRunner([e(0, 1), e(cycles(1500), 0)], 0.25));
    eng.step(20);
    expect(eng.getPeripheralState().servoAngles.servo).toBe(45); // 0.25 * 180: the pulse is measured but not converted
  });
});
