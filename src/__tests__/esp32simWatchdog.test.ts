import { describe, expect, it } from 'vitest';
import { AsyncEsp32Runner, type WorkerPort } from '../simulation/esp32sim/asyncRunner';
import type { WorkerMsgOut } from '../simulation/esp32sim/workerCore';

const READY: WorkerMsgOut = { t: 'ready', hz: 160_000_000, engineHz: 160_000_000 };

function rig(opts: Record<string, unknown> = {}) {
  let now = 0; const timers: Array<{ id: number; at: number; fn: () => void }> = []; let nid = 1;
  const clock = {
    setTimeout: (fn: () => void, ms: number) => { const id = nid++; timers.push({ id, at: now + ms, fn }); return id; },
    clearTimeout: (id: number) => { const i = timers.findIndex((t) => t.id === id); if (i >= 0) timers.splice(i, 1); },
  };
  const advanceTime = (ms: number) => { now += ms; for (const t of [...timers]) if (t.at <= now && timers.includes(t)) { timers.splice(timers.indexOf(t), 1); t.fn(); } };
  const sent: any[] = []; let terminated = 0;
  const port: WorkerPort = { postMessage: (m) => sent.push(m), onmessage: null, onerror: null, terminate: () => { terminated++; } };
  const r = new AsyncEsp32Runner({ port, boardId: 'b', board: 'esp32c3', outputPins: [2], inputPins: [3], app: new Uint8Array([1]), wasm: new Uint8Array([1]), clock, ...opts } as any);
  const from = (m: unknown) => port.onmessage!({ data: m } as any);
  return { r, port, sent, from, advanceTime, terminated: () => terminated };
}

describe('worker watchdog', () => {
  it('terminates a worker that never becomes ready and fails loudly', async () => {
    const t = rig({ readyTimeoutMs: 1000 });
    t.advanceTime(1001);
    await expect(t.r.ready()).rejects.toThrow(/did not become ready/i);
    expect(t.terminated()).toBe(1);
    expect(t.r.error()).not.toBeNull();
  });
  it('a ready message cancels the ready timeout', async () => {
    const t = rig({ readyTimeoutMs: 1000 });
    t.from(READY); t.advanceTime(5000);
    await t.r.ready(); expect(t.terminated()).toBe(0); expect(t.r.error()).toBeNull();
  });
  it('terminates a worker whose advance does not answer in time', () => {
    const t = rig({ advanceTimeoutMs: 500 });
    t.from(READY); t.r.step(10);
    expect(t.sent.filter((m) => m.cmd === 'advance')).toHaveLength(1);
    t.advanceTime(501);
    expect(t.terminated()).toBe(1); expect(t.r.error()?.message).toMatch(/unresponsive/i);
  });
  // Measured on the real engine (docs/notes/s3-clock-mismatch.md): the first full 100 ms slice of a real S3 image takes about 2.6 s on a
  // cold engine, every later one 30 to 600 ms. In a browser the very first advance is a few thousand cycles, so the cost lands in the
  // SECOND advance: the cold budget lasts until one full slice has been answered, not for advance number one.
  it('a cold engine gets a long budget until one full slice is answered, then the short one', () => {
    const t = rig();
    t.from(READY); t.r.step(10);
    t.from({ t: 'drives', seq: 1, drives: {}, cycles: 18720, emuMs: 0.08, wallMs: 181 });
    t.r.step(10); t.advanceTime(2700);
    expect(t.terminated()).toBe(0); expect(t.r.error()).toBeNull();
    t.from({ t: 'drives', seq: 2, drives: {}, cycles: 24_000_000, emuMs: 100, wallMs: 2600 });
    t.r.step(10); t.advanceTime(2001);
    expect(t.terminated()).toBe(1);
  });
  it('a cold advance that never answers still stops the board, and the notice names the budget it waited', () => {
    const t = rig({ coldStartTimeoutMs: 8000 });
    t.from(READY); t.r.step(10); t.advanceTime(7999); expect(t.terminated()).toBe(0);
    t.advanceTime(2);
    expect(t.terminated()).toBe(1); expect(t.r.error()?.message).toMatch(/did not answer an advance within 8000 ms/);
  });
  it('an answer in time cancels the watchdog and a later step re-arms it', () => {
    const t = rig({ advanceTimeoutMs: 500 });
    t.from(READY); t.r.step(10);
    t.from({ t: 'drives', seq: 1, drives: {}, cycles: 5, emuMs: 10, wallMs: 1 }); t.advanceTime(10000);
    expect(t.terminated()).toBe(0);
    t.r.step(10); t.advanceTime(501); expect(t.terminated()).toBe(1);
  });
  it('after failure no further advance is sent and late messages are ignored', () => {
    const t = rig({ advanceTimeoutMs: 500 });
    t.from(READY); t.r.step(10); t.advanceTime(501);
    const n = t.sent.length;
    t.from({ t: 'drives', seq: 1, drives: { x: {} }, cycles: 99, emuMs: 10, wallMs: 1 }); t.r.step(10);
    expect(t.sent.length).toBe(n); expect(t.r.getPinDrives()).toEqual({});
  });
  it('a drives answer with the wrong seq is a protocol failure', () => {
    const t = rig();
    t.from(READY); t.r.step(10);
    t.from({ t: 'drives', seq: 7, drives: {}, cycles: 1, emuMs: 1, wallMs: 1 });
    expect(t.r.error()?.message).toMatch(/sequence/i); expect(t.terminated()).toBe(1);
  });
  it('drives with unsolicited seq when nothing is in flight is a protocol failure', () => {
    const t = rig();
    t.from(READY);
    t.from({ t: 'drives', seq: 1, drives: {}, cycles: 1, emuMs: 1, wallMs: 1 });
    expect(t.r.error()).not.toBeNull();
  });
  it('malformed messages (not an object, unknown type, too many pins, non-finite cycles) fail without applying', () => {
    for (const bad of [null, 5, { t: 'eval' }, { t: 'drives', seq: 1, drives: Object.fromEntries(Array.from({ length: 200 }, (_, i) => [`p${i}`, {}])), cycles: 1, emuMs: 1, wallMs: 1 }, { t: 'drives', seq: 1, drives: {}, cycles: NaN, emuMs: 1, wallMs: 1 }]) {
      const t = rig(); t.from(READY); t.r.step(10); t.from(bad);
      expect(t.r.error()).not.toBeNull(); expect(t.r.getPinDrives()).toEqual({});
    }
  });
  it('error text from the worker is bounded', () => {
    const t = rig(); t.from({ t: 'error', message: 'x'.repeat(5000) });
    expect(t.r.error()!.message.length).toBeLessThanOrEqual(300);
  });
  it('after dispose a late ready or drives changes nothing and no timer fires', async () => {
    const t = rig({ readyTimeoutMs: 100 });
    await t.r.dispose(); t.advanceTime(1000);
    t.from(READY); t.from({ t: 'drives', seq: 1, drives: { x: {} }, cycles: 1, emuMs: 1, wallMs: 1 });
    expect(t.r.error()).toBeNull(); expect(t.r.getPinDrives()).toEqual({}); expect(t.terminated()).toBe(1);
  });
});

describe('reply content validation (keys, values, telemetry)', () => {
  const good = { mode: 'output', digitalHigh: true, pwmDuty: 0.5 };
  const frame = (over: Record<string, unknown>) => ({ t: 'drives', seq: 1, drives: { 'b:GPIO2': good }, cycles: 10, emuMs: 10, wallMs: 1, ...over });
  const run = (m: unknown) => { const t = rig(); t.from(READY); t.r.step(10); t.from(m); return t; };
  const rejected = (m: unknown) => { const t = run(m); expect(t.r.error()).not.toBeNull(); expect(t.terminated()).toBe(1); expect(t.r.getPinDrives()).toEqual({}); };
  it('control: a valid frame is applied', () => {
    const t = run(frame({})); expect(t.r.error()).toBeNull(); expect(t.r.getPinDrives()['b:GPIO2']).toEqual(good);
  });
  it('a null or non-object drive value', () => { rejected(frame({ drives: { 'b:GPIO2': null } })); rejected(frame({ drives: { 'b:GPIO2': 5 } })); rejected(frame({ drives: { 'b:GPIO2': [] } })); });
  it('a key that belongs to another board or an unknown pin', () => {
    rejected(frame({ drives: { 'other:GPIO2': good } })); rejected(frame({ drives: { 'b:GPIO9': good } })); rejected(frame({ drives: { b2: good } })); rejected(frame({ drives: JSON.parse('{"__proto__":{"mode":"output","digitalHigh":true,"pwmDuty":0}}') }));
  });
  it('an unknown mode, non-boolean digitalHigh, duty outside 0..1 or non-finite', () => {
    rejected(frame({ drives: { 'b:GPIO2': { ...good, mode: 'eval' } } }));
    rejected(frame({ drives: { 'b:GPIO2': { ...good, digitalHigh: 1 } } }));
    for (const pwmDuty of [-0.1, 1.1, NaN, Infinity, '0.5']) rejected(frame({ drives: { 'b:GPIO2': { ...good, pwmDuty } } }));
  });
  it('dacVoltage: non-finite, negative or over the bound; finite in-range is fine', () => {
    for (const dacVoltage of [NaN, -1, 11, '3']) rejected(frame({ drives: { 'b:GPIO2': { mode: 'dac', digitalHigh: false, pwmDuty: 0, dacVoltage } } }));
    expect(run(frame({ drives: { 'b:GPIO2': { mode: 'dac', digitalHigh: false, pwmDuty: 0, dacVoltage: 1.65 } } })).r.error()).toBeNull();
  });
  it('an input pin of this runner is an allowed key', () => {
    expect(run(frame({ drives: { 'b:GPIO3': { mode: 'input', digitalHigh: false, pwmDuty: 0 } } })).r.error()).toBeNull();
  });
  it('telemetry: negative or fractional cycles, negative emuMs/wallMs, emuMs far above what was asked', () => {
    rejected(frame({ cycles: -1 })); rejected(frame({ cycles: 1.5 })); rejected(frame({ emuMs: -1 })); rejected(frame({ wallMs: -1 })); rejected(frame({ emuMs: 1e9 }));
  });
  it('cycles must not go backwards between frames', () => {
    const t = rig(); t.from(READY); t.r.step(10); t.from(frame({ cycles: 100 })); t.r.step(10); t.from(frame({ seq: 2, cycles: 50 }));
    expect(t.r.error()).not.toBeNull(); expect(t.terminated()).toBe(1);
  });
  it('extra properties on a drive are not copied into the applied state', () => {
    const t = run(frame({ drives: { 'b:GPIO2': { ...good, evil: 'x' } } }));
    expect(t.r.getPinDrives()['b:GPIO2']).toEqual(good);
  });
});

describe('flush() when the worker fails with time still queued', () => {
  it('a flush waiting while an advance is in flight and more time is queued rejects when the worker fails', async () => {
    const t = rig({ advanceTimeoutMs: 500 });
    t.from(READY); t.r.step(10); t.r.step(10); // one in flight, 10 ms queued
    const p = t.r.flush(); const settled = p.then(() => 'resolved', (e: Error) => 'rejected: ' + e.message);
    t.advanceTime(501); // watchdog terminates
    expect(await Promise.race([settled, new Promise((r) => setTimeout(() => r('hung'), 50))])).toMatch(/^rejected/);
  });
  it('after a failure the queued time is dropped and a new flush rejects at once', async () => {
    const t = rig({ advanceTimeoutMs: 500 });
    t.from(READY); t.r.step(10); t.r.step(10); t.advanceTime(501);
    expect(t.r.stats().pendingMs).toBe(0);
    await expect(t.r.flush()).rejects.toThrow();
  });
  it('a worker error message with queued time also releases waiting flushes', async () => {
    const t = rig(); t.from(READY); t.r.step(10); t.r.step(10);
    const p = t.r.flush(); t.from({ t: 'error', message: 'boom' });
    await expect(p).rejects.toThrow(/boom/);
  });
});
