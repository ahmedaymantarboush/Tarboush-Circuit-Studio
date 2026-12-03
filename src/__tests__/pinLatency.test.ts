// The real ESP32 pin layer must report its latency in the monitor instead of hiding it: pins are one solver step old at
// best, worse when the worker lags, and simulated time is dropped when the queue overflows. generic-model label.
import { describe, expect, it } from 'vitest';
import { AsyncEsp32Runner, type WorkerPort } from '../simulation/esp32sim/asyncRunner';
import type { WorkerMsgOut } from '../simulation/esp32sim/workerCore';
import { describeLatency } from '../simulation/esp32sim/latency';

class FakePort implements WorkerPort {
  sent: Record<string, unknown>[] = [];
  onmessage: ((m: { data: WorkerMsgOut } | WorkerMsgOut) => void) | null = null;
  onerror: ((e: unknown) => void) | null = null;
  postMessage(m: Record<string, unknown>) { this.sent.push(m); }
  terminate() {}
  reply(m: WorkerMsgOut) { this.onmessage?.({ data: m }); }
}
const READY: WorkerMsgOut = { t: 'ready', hz: 160_000_000, engineHz: 160_000_000 };
const drives = (seq: number, emuMs: number, wallMs = 1): WorkerMsgOut => ({ t: 'drives', seq, drives: {}, cycles: seq * 1000, emuMs, wallMs } as WorkerMsgOut);
const mk = (over: Record<string, unknown> = {}) => {
  const port = new FakePort();
  const runner = new AsyncEsp32Runner({ port, boardId: 's3', board: 'esp32s3', app: new Uint8Array([1]), outputPins: [2], inputPins: [3], readPinVoltage: () => 3.3, ...over });
  port.reply(READY);
  return { port, runner };
};

describe('pin latency reported by the real runner', () => {
  it('lagMs is the emulated time queued plus in flight, and 0 once the frame lands', () => {
    const { port, runner } = mk();
    runner.step(5);
    expect(runner.stats().lagMs).toBe(5);       // in flight
    runner.step(3); runner.step(2);
    expect(runner.stats().lagMs).toBe(10);      // 5 in flight + 5 queued
    port.reply(drives(1, 5));
    expect(runner.stats().lagMs).toBe(5);       // the queued 5 went out as the next frame
    port.reply(drives(2, 5));
    expect(runner.stats().lagMs).toBe(0);
  });
  it('droppedShare is the dropped part of all the time the engine asked for', () => {
    const { runner } = mk({ maxQueuedMs: 10 });
    for (let i = 0; i < 50; i++) runner.step(1);
    const s = runner.stats();
    expect(s.droppedMs).toBeGreaterThanOrEqual(30);
    expect(s.droppedShare).toBeCloseTo(s.droppedMs / 50, 5);
  });
  it('the monitor carries the plain-language latency line and the accuracy label', () => {
    const { runner } = mk();
    const mon = runner.getMonitor();
    const row = mon.summary.find(([k]) => k === 'Pin latency');
    expect(row).toBeDefined();
    expect(row![1]).toBe(describeLatency(runner.stats()).text);
    expect(mon.level).toBe('modeled');
    expect(mon.engine).toContain('generic-model');
    // idle: the honest baseline is one solver step, not "no latency"
    expect(row![1]).toMatch(/20 ms of simulated time/);
    expect(row![1]).toMatch(/one solver step/);
  });
  it('a lagging runner says how far behind it is, in the monitor row', () => {
    const { runner } = mk();
    runner.step(20);                            // in flight
    runner.step(1);                             // queued: 21 ms not yet applied
    const lag = runner.getMonitor().summary.find(([k]) => k === 'Pin latency')![1];
    expect(lag).toMatch(/21 ms behind the circuit/);
  });
  it('a dropping runner says how much simulated time was thrown away', () => {
    const { runner } = mk({ maxQueuedMs: 100 });
    runner.step(200);                           // 100 queued, 100 dropped
    const drop = runner.getMonitor().summary.find(([k]) => k === 'Pin latency')![1];
    expect(drop).toMatch(/100 ms dropped \(50 percent\)/);
  });
});

describe('describeLatency (shared wording)', () => {
  it('names the level, keeps the generic-model label and never claims zero latency', () => {
    expect(describeLatency({ lagMs: 0, droppedMs: 0, droppedShare: 0, rtf: 3 })).toMatchObject({ level: 'ok', label: 'generic-model' });
    expect(describeLatency({ lagMs: 0, droppedMs: 0, droppedShare: 0, rtf: 3 }).text).toMatch(/20 ms of simulated time/);
    expect(describeLatency({ lagMs: 40, droppedMs: 0, droppedShare: 0, rtf: 0.8 })).toMatchObject({ level: 'lagging' });
    expect(describeLatency({ lagMs: 40, droppedMs: 0, droppedShare: 0, rtf: 0.8 }).text).toMatch(/40 ms/);
    expect(describeLatency({ lagMs: 10, droppedMs: 300, droppedShare: 0.3, rtf: 0.3 })).toMatchObject({ level: 'dropping' });
    expect(describeLatency({ lagMs: 10, droppedMs: 300, droppedShare: 0.3, rtf: 0.3 }).text).toMatch(/300 ms/);
  });
});
