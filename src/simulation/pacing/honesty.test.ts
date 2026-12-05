import { describe, expect, it } from 'vitest';
import { AsyncEsp32Runner, type WorkerPort } from '../esp32sim/asyncRunner';
import { describeLatency } from '../esp32sim/latency';
import type { WorkerMsgOut } from '../esp32sim/workerCore';
import { MAX_SPEED, SpeedMeter } from '../simSpeed';
import { AppliedClock } from './applied';
import { paceFrame } from './frame';
import { FrameGovernor } from './governor';
import { describePacing, type PacingSnapshot } from './verdict';

// The defect this file pins: a worker-backed board that cannot keep up drops simulated time, the board runs slow,
// and the speed readout used to say 1.00x anyway because it was fed the time the app ASKED for. On a host 25 percent
// too slow the board runs 0.79x with 19 percent dropped while the readout says 1.00x - the number a person trusts
// sends him looking for a bug in his own sketch. The harness below drives the real runner, the real governor and the
// real meter over a virtual clock, so the numbers are deterministic and say nothing about any real machine's speed.

/** A virtual wall clock: timers fire in order as time advances, so a slow worker costs virtual time, not real time. */
class VirtualClock {
  t = 0;
  private timers: Array<{ at: number; fn: () => void; id: number }> = [];
  private nextId = 1;
  setTimeout(fn: () => void, ms: number) { const id = this.nextId++; this.timers.push({ at: this.t + ms, fn, id }); return id; }
  clearTimeout(id: unknown) { this.timers = this.timers.filter((x) => x.id !== id); }
  advance(ms: number) {
    const end = this.t + ms;
    for (;;) {
      this.timers.sort((a, b) => a.at - b.at);
      const due = this.timers[0];
      if (!due || due.at > end) break;
      this.timers.shift();
      this.t = due.at;
      due.fn();
    }
    this.t = end;
  }
}

/** A worker that emulates dtMs correctly but takes slowFactor x dtMs of wall time to do it. */
class SlowWorker implements WorkerPort {
  onmessage: ((m: { data: WorkerMsgOut } | WorkerMsgOut) => void) | null = null;
  onerror: ((e: unknown) => void) | null = null;
  constructor(private clock: VirtualClock, private slowFactor: number) {}
  postMessage(m: Record<string, unknown>) {
    if (m.cmd === 'init') {
      this.clock.setTimeout(() => this.onmessage?.({ data: { t: 'ready', hz: 240e6, engineHz: 240e6 } as WorkerMsgOut }), 50);
      return;
    }
    if (m.cmd === 'advance') {
      const dtMs = m.dtMs as number;
      const cost = dtMs * this.slowFactor;
      this.clock.setTimeout(() => this.onmessage?.({ data: { t: 'drives', seq: m.seq as number, drives: {}, cycles: 0, emuMs: dtMs, wallMs: cost } as WorkerMsgOut }), cost);
    }
  }
  terminate() {}
}

const FRAME_MS = 1000 / 60;

/** Drives `seconds` of 60 fps frames exactly the way App.tsx does, and reports what each surface would show. */
function drive(slowFactor: number, seconds = 10, speed = 1) {
  const clock = new VirtualClock();
  const port = new SlowWorker(clock, slowFactor);
  const runner = new AsyncEsp32Runner({ port, boardId: 's3', board: 'esp32s3', app: new Uint8Array([1]), outputPins: [2], inputPins: [3], readPinVoltage: () => 3.3, clock });
  const meter = new SpeedMeter();
  const parts = {
    meter,
    governor: new FrameGovernor(),
    applied: new AppliedClock(),
    boardIds: ['s3'],
    readBoardPacing: () => runner.stats(),
  };
  let last: PacingSnapshot | null = null;
  const frames = Math.round((seconds * 1000) / FRAME_MS);
  for (let i = 0; i < frames; i++) {
    // The same function App calls. Nothing about the meter call is re-implemented here: if App stops handing over
    // applied time, the only way this file still passes is if paceFrame itself is what changed, and frame.test.ts
    // and wiring.test.ts cover that side.
    const f = paceFrame({ ...parts, speed, elapsedMs: FRAME_MS, step: (d) => runner.step(d), now: () => clock.t, publishPacing: (snap) => runner.setPacing(snap) });
    last = f.pacing;
    clock.advance(FRAME_MS);
  }
  const st = runner.stats();
  return {
    stats: st,
    trueRate: st.emulatedMs / clock.t,
    droppedShare: st.droppedShare,
    readout: meter.value(),
    requestedReadout: meter.requested(),
    panel: describeLatency(st),
    // The two surfaces as the user sees them: the toolbar's short form, and the monitor row the runner itself renders.
    toolbar: describePacing(last as unknown as PacingSnapshot).short,
    monitorRow: runner.getMonitor().summary.find(([k]) => k === 'Pin latency')![1],
  };
}

describe('the speed readout tells the truth about a board that cannot keep up', () => {
  it('a host 25 percent too slow: the board runs 0.79x and the readout says so, not 1.00x', () => {
    const r = drive(1.25);
    expect(r.trueRate).toBeGreaterThan(0.74);
    expect(r.trueRate).toBeLessThan(0.85);
    expect(r.droppedShare).toBeGreaterThan(0.15);
    expect(r.droppedShare).toBeLessThan(0.25);
    // The readout the user reads follows the board, within a couple of percent over a ten second run.
    expect(r.readout).toBeCloseTo(r.trueRate, 1);
    // What the app asked for is what the old readout showed: a full 1.0x while the board ran at 0.79x.
    expect(r.requestedReadout).toBeCloseTo(1, 1);
    // And the monitor panel already told the truth, so the two surfaces no longer disagree.
    expect(r.panel.level).toBe('dropping');
  });

  it('a host twice too slow: 0.50x on the readout and on the panel', () => {
    const r = drive(2);
    expect(r.trueRate).toBeGreaterThan(0.45);
    expect(r.trueRate).toBeLessThan(0.55);
    expect(r.readout).toBeCloseTo(r.trueRate, 1);
    expect(r.requestedReadout).toBeCloseTo(1, 1);
    expect(r.panel.text).toContain('falling behind');
  });

  it('a host that keeps up: readout and ask agree, and the panel does not cry wolf', () => {
    const r = drive(1);
    expect(r.trueRate).toBeGreaterThan(0.95);
    expect(r.readout).toBeCloseTo(r.trueRate, 1);
    expect(r.requestedReadout).toBeCloseTo(1, 1);
    expect(r.panel.level).not.toBe('dropping');
  });
});

// The sentences, in each state, from the same run. The numbers are a virtual clock's: they pin what the two surfaces
// SAY about a given state, not how fast any real machine is (the one real measurement is a 1 vCPU field capture, 19 percent dropped).
describe('toolbar and monitor panel say the same thing in every state', () => {
  it('keeping up: the toolbar shows the rate and the panel does not claim a fault', () => {
    const r = drive(0.8); // a host with headroom: the worker finishes each chunk inside the frame
    expect(r.toolbar).toBe('running 1x');
    expect(r.monitorRow).toContain('one solver step');
    expect(r.monitorRow).not.toMatch(/falling behind/);
  });

  it('lagging: a host with exactly zero headroom keeps the clock but holds a standing queue, and both surfaces say the pins are late', () => {
    const r = drive(1);
    expect(r.toolbar).toBe('running 1x, pins lagging');
    expect(r.monitorRow).toMatch(/^Pins are \d+ ms behind the circuit\. The clock is keeping up; the pins are late, not lost\.$/);
  });

  it('dropping: the toolbar names the machine limit and the panel quotes a percentage, from the same snapshot', () => {
    const r = drive(1.25);
    expect(r.toolbar).toMatch(/^running 0\.[78]x \(target 1x, machine limit\)$/);
    expect(r.monitorRow).toMatch(/falling behind: \d+ percent of the time the engine asked for was dropped over the last couple of seconds, running at 0\.[78]x real time\./);
  });

  it('unlimited: a board running exactly 1.0x is not "dropping"; the panel says simulated time is not tied to the wall clock', () => {
    const r = drive(1, 10, MAX_SPEED);
    // The defect, reproduced: the runner's own counters at MAX_SPEED say almost everything the engine asked for was dropped.
    expect(r.droppedShare).toBeGreaterThan(0.99);
    expect(r.trueRate).toBeGreaterThan(0.95);
    expect(r.trueRate).toBeLessThan(1.05);
    expect(r.toolbar).toMatch(/^running (0\.9\d|1)x \(max\)$/);
    expect(r.monitorRow).toMatch(/^Running flat out at (0\.9\d|1)x real time: simulated time is not tied to the wall clock/);
    expect(r.monitorRow).not.toMatch(/dropped|falling behind/);
  });

  it('unlimited does not read as "keeping up" by definition: a slow host at max reports its low rate', () => {
    const r = drive(2, 10, MAX_SPEED);
    expect(r.toolbar).toMatch(/^running 0\.[45]x \(max\)$/);
    expect(r.monitorRow).toMatch(/Running flat out at 0\.[45]x real time/);
  });
});
