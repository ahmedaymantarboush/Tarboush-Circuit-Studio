import { describe, expect, it } from 'vitest';
import { AsyncEsp32Runner, type WorkerPort } from '../esp32sim/asyncRunner';
import { describeLatency } from '../esp32sim/latency';
import type { WorkerMsgOut } from '../esp32sim/workerCore';
import { SpeedMeter } from '../simSpeed';
import { AppliedClock } from './applied';
import { paceFrame } from './frame';
import { FrameGovernor } from './governor';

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
function drive(slowFactor: number, seconds = 10) {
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
  const frames = Math.round((seconds * 1000) / FRAME_MS);
  for (let i = 0; i < frames; i++) {
    // The same function App calls. Nothing about the meter call is re-implemented here: if App stops handing over
    // applied time, the only way this file still passes is if paceFrame itself is what changed, and frame.test.ts
    // and wiring.test.ts cover that side.
    paceFrame({ ...parts, speed: 1, elapsedMs: FRAME_MS, step: (d) => runner.step(d), now: () => clock.t });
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
