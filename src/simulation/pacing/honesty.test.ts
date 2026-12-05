import { describe, expect, it } from 'vitest';
import { AsyncEsp32Runner, type WorkerPort } from '../esp32sim/asyncRunner';
import { describeLatency } from '../esp32sim/latency';
import type { WorkerMsgOut } from '../esp32sim/workerCore';
import { MAX_SPEED, SpeedMeter } from '../simSpeed';
import { AppliedClock } from './applied';
import { paceFrame } from './frame';
import { FrameGovernor } from './governor';
import { describePacing, pacingState, type PacingSnapshot } from './verdict';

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

/** One board of the project: a worker costing `slow` x its simulated ms, or a synchronous board with no counters. */
type BoardSpec = number | 'sync';

/** Drives `seconds` of 60 fps frames exactly the way App.tsx does, and reports what each surface would show. */
function driveBoards(specs: BoardSpec[], seconds = 10, speed = 1) {
  const clock = new VirtualClock();
  const runners = new Map<string, AsyncEsp32Runner>();
  specs.forEach((spec, i) => {
    if (spec === 'sync') return;
    const port = new SlowWorker(clock, spec);
    runners.set(`b${i}`, new AsyncEsp32Runner({ port, boardId: `b${i}`, board: 'esp32s3', app: new Uint8Array([1]), outputPins: [2], inputPins: [3], readPinVoltage: () => 3.3, clock }));
  });
  const meter = new SpeedMeter();
  const parts = {
    meter,
    governor: new FrameGovernor(),
    applied: new AppliedClock(),
    boardIds: specs.map((_, i) => `b${i}`),
    // A synchronous board reports nothing, exactly like engine.getBoardPacing for a runner without stats().
    readBoardPacing: (id: string) => runners.get(id)?.stats() ?? null,
  };
  let last: PacingSnapshot | null = null;
  const lags: number[] = [];
  const frames = Math.round((seconds * 1000) / FRAME_MS);
  for (let i = 0; i < frames; i++) {
    // The same function App calls. Nothing about the meter call is re-implemented here: if App stops handing over
    // applied time, the only way this file still passes is if paceFrame itself is what changed, and frame.test.ts
    // and wiring.test.ts cover that side.
    const f = paceFrame({ ...parts, speed, elapsedMs: FRAME_MS, step: (d) => runners.forEach((r) => r.step(d)), now: () => clock.t, publishPacing: (snap, boards) => runners.forEach((r, id) => r.setPacing(boards[id] ?? snap)) });
    last = f.pacing;
    clock.advance(FRAME_MS);
  }
  const first = [...runners.values()][0];
  const st = first?.stats();
  return {
    runners,
    snapshot: last as unknown as PacingSnapshot,
    trueRates: [...runners.values()].map((r) => r.stats().emulatedMs / clock.t),
    stats: st,
    trueRate: st ? st.emulatedMs / clock.t : NaN,
    droppedShare: st?.droppedShare,
    readout: meter.value(),
    requestedReadout: meter.requested(),
    panel: st ? describeLatency(st) : undefined,
    // The two surfaces as the user sees them: the toolbar's short form, and the monitor row the first worker renders.
    toolbar: describePacing(last as unknown as PacingSnapshot).short,
    monitorRows: [...runners.values()].map((r) => r.getMonitor().summary.find(([k]) => k === 'Pin latency')?.[1] as string),
    monitorRow: first?.getMonitor().summary.find(([k]) => k === 'Pin latency')?.[1] as string,
  };
}

/** The one-board case the earlier tests use. */
const drive = (slowFactor: number, seconds = 10, speed = 1) => driveBoards([slowFactor], seconds, speed);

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
    expect(r.panel!.level).toBe('dropping');
  });

  it('a host twice too slow: 0.50x on the readout and on the panel', () => {
    const r = drive(2);
    expect(r.trueRate).toBeGreaterThan(0.45);
    expect(r.trueRate).toBeLessThan(0.55);
    expect(r.readout).toBeCloseTo(r.trueRate, 1);
    expect(r.requestedReadout).toBeCloseTo(1, 1);
    expect(r.panel!.text).toContain('falling behind');
  });

  it('a host that keeps up: readout and ask agree, and the panel does not cry wolf', () => {
    const r = drive(1);
    expect(r.trueRate).toBeGreaterThan(0.95);
    expect(r.readout).toBeCloseTo(r.trueRate, 1);
    expect(r.requestedReadout).toBeCloseTo(1, 1);
    expect(r.panel!.level).not.toBe('dropping');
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

// The case the whole row is about: a project with more than one board. Boards run side by side on one clock, so their
// applied times are never added. Before this was pinned, the meter was fed the SUM of the boards' applied ms against one
// frame's ask: two boards that each dropped half their time read "running 1x, keeping up" on both surfaces. Rates below
// are a virtual clock's. A worker costing 2 ms of wall per simulated ms runs at 0.5x.
describe('with several boards the readout speaks for the worst board and never adds them up', () => {
  it('two boards that each keep up read 1x, not 2x', () => {
    const r = driveBoards([0.8, 0.8]);
    expect(r.toolbar).toBe('running 1x');
    expect(r.snapshot.applied).toBeGreaterThan(0.95);
    expect(r.snapshot.applied).toBeLessThan(1.05);
  });

  it('two boards that each run at half speed are dropping on both surfaces, never keeping up', () => {
    const r = driveBoards([2, 2]);
    expect(r.trueRates[0]).toBeGreaterThan(0.45);
    expect(r.trueRates[0]).toBeLessThan(0.55);
    expect(r.toolbar).toMatch(/^running 0\.[45]x \(target 1x, machine limit\)$/);
    expect(pacingState(r.snapshot)).toBe('dropping');
    expect(r.snapshot.droppedShare).toBeGreaterThan(0.4);
    expect(r.monitorRow).toMatch(/falling behind: (4\d|5\d) percent of the time the engine asked for was dropped over the last couple of seconds/);
  });

  it('three boards at half speed read 0.5x, not 1.5x', () => {
    const r = driveBoards([2, 2, 2]);
    expect(r.toolbar).toMatch(/^running 0\.[45]x \(target 1x, machine limit\)$/);
    expect(pacingState(r.snapshot)).toBe('dropping');
  });

  it('a healthy board does not hide a starving one: the toolbar is the worst, not the average', () => {
    const r = driveBoards([0.8, 2]);
    expect(r.toolbar).toMatch(/^running 0\.[45]x \(target 1x, machine limit\)$/);
    expect(pacingState(r.snapshot)).toBe('dropping');
  });

  it('and each panel speaks for its own board: the healthy one does not say it is dropping, the starving one does', () => {
    const r = driveBoards([0.8, 2]);
    const [healthy, starving] = r.monitorRows;
    expect(healthy).not.toMatch(/falling behind|dropped/);
    expect(healthy).toContain('one solver step');
    expect(starving).toMatch(/^Simulated time is falling behind: (4\d|5\d) percent of the time the engine asked for was dropped over the last couple of seconds, running at 0\.[45]x real time\./);
    // The two boards really did run at different rates, which is why one sentence under both cannot be true.
    expect(r.trueRates[0]).toBeGreaterThan(0.95);
    expect(r.trueRates[1]).toBeLessThan(0.55);
  });

  it('three boards with three loads each get their own panel', () => {
    const r = driveBoards([0.8, 1.25, 2]);
    expect(r.monitorRows[0]).not.toMatch(/falling behind/);
    expect(r.monitorRows[1]).toMatch(/falling behind.*running at 0\.[78]x/);
    expect(r.monitorRows[2]).toMatch(/falling behind.*running at 0\.[45]x/);
  });

  it('a worker board beside a synchronous one reads the worker, not half of it', () => {
    const keeping = driveBoards([0.8, 'sync']);
    expect(keeping.toolbar).toBe('running 1x');
    const starving = driveBoards([2, 'sync']);
    expect(starving.toolbar).toMatch(/^running 0\.[45]x \(target 1x, machine limit\)$/);
  });
});

describe('the snapshot paceFrame publishes carries the right basis', () => {
  it('describePacing on the real snapshot calls a windowed share recent, not "since the worker started"', () => {
    const r = driveBoards([2]);
    const v = describePacing(r.snapshot);
    expect(v.state).toBe('dropping');
    expect(v.panel).toContain('over the last couple of seconds');
    expect(v.panel).not.toContain('since the worker started');
  });
});
