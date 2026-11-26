// @vitest-environment node
// Host side of the debug snapshot: one outstanding request, a timeout, and drops for late, duplicate and unknown replies. No real timers.
import { describe, expect, it } from 'vitest';
import { createDebugRequester } from '../simulation/esp32sim/debugRequester';

const good = (core = 0, over: Record<string, unknown> = {}) => ({ core, arch: 'xtensa', pc: 0x40000400, regs: [['a0', 1], ['a1', 0x3fc90000]], ...over });
function make(o: { sendThrows?: boolean; coreCount?: number } = {}) {
  const sent: Array<{ cmd: string; seq: number; core: number }> = [];
  const timers = new Map<number, () => void>(); let next = 1; const cleared: number[] = [];
  const r = createDebugRequester({
    send: (m) => { if (o.sendThrows) throw new Error('port closed'); sent.push(m); },
    setTimer: (fn) => { const id = next++; timers.set(id, fn); return id; },
    clearTimer: (id) => { cleared.push(id as number); timers.delete(id as number); },
    timeoutMs: 500, arch: 'xtensa', coreCount: o.coreCount ?? 2,
  });
  const fire = () => { for (const [id, fn] of [...timers]) { timers.delete(id); fn(); } };
  return { r, sent, timers, fire, cleared };
}

describe('debug requester', () => {
  it('sends one request and resolves with the checked snapshot from the matching reply', async () => {
    const t = make(); const p = t.r.request(0);
    expect(t.sent).toEqual([{ cmd: 'debug-snap', seq: t.sent[0].seq, core: 0 }]);
    expect(t.r.onReply(t.sent[0].seq, good())).toBe(true);
    const res = await p; expect(res.ok && res.snap.sp).toBe(0x3fc90000); expect(t.timers.size).toBe(0);
  });
  it('a second request while one is outstanding is refused as busy and sends nothing', async () => {
    const t = make(); void t.r.request(0);
    const res = await t.r.request(1); expect(res).toEqual({ ok: false, reason: 'busy' }); expect(t.sent.length).toBe(1);
  });
  it('a duplicate reply with the same seq is dropped and does not change the result or a later request', async () => {
    const t = make(); const p = t.r.request(0); const s = t.sent[0].seq;
    expect(t.r.onReply(s, good())).toBe(true); await p;
    expect(t.r.onReply(s, good(0, { pc: 5 }))).toBe(false);
    const p2 = t.r.request(0); expect(t.r.onReply(s, good(0, { pc: 9 }))).toBe(false); // the old seq cannot answer the new request
    expect(t.r.onReply(t.sent[1].seq, good(0, { pc: 7 }))).toBe(true); const res = await p2; expect(res.ok && res.snap.pc).toBe(7);
  });
  it('seq numbers strictly increase and are never reused, also after a timeout', async () => {
    const t = make(); const seen: number[] = [];
    for (let i = 0; i < 4; i++) { const p = t.r.request(0); seen.push(t.sent[i].seq); if (i % 2) t.r.onReply(t.sent[i].seq, good()); else t.fire(); await p; }
    for (let i = 1; i < seen.length; i++) expect(seen[i]).toBeGreaterThan(seen[i - 1]);
  });
  it('a reply for an unknown seq (never sent, or ahead) is dropped and the outstanding request stays open', async () => {
    const t = make(); let done = false; const p = t.r.request(0).then((x) => { done = true; return x; });
    const s = t.sent[0].seq;
    for (const bad of [s + 1, s - 1, 0, -1, 1.5, NaN, '1' as unknown as number]) expect(t.r.onReply(bad, good()), String(bad)).toBe(false);
    await Promise.resolve(); expect(done).toBe(false); t.r.onReply(s, good()); await p;
  });
  it('a never-answering worker gives unavailable at the timeout, and the timer is the only way out', async () => {
    const t = make(); const p = t.r.request(0); t.fire(); expect(await p).toEqual({ ok: false, reason: 'timeout' });
  });
  it('a reply after the timeout is dropped, and the next request works; the earlier value is never returned', async () => {
    const t = make(); const p = t.r.request(0); const s = t.sent[0].seq; t.fire(); await p;
    expect(t.r.onReply(s, good())).toBe(false);
    const p2 = t.r.request(0); t.fire(); expect(await p2).toEqual({ ok: false, reason: 'timeout' });
  });
  it('a reply for another core, a bad shape or a wrong arch resolves unavailable (the request is over, not retried)', async () => {
    for (const raw of [good(1), good(0, { arch: 'riscv' }), { core: 0 }, null, 'x']) {
      const t = make(); const p = t.r.request(0); t.r.onReply(t.sent[0].seq, raw); const res = await p; expect(res.ok, JSON.stringify(raw)).toBe(false);
    }
  });
  it('a core the chip does not have is refused before anything is sent', async () => {
    const t = make({ coreCount: 1 }); expect(await t.r.request(1)).toMatchObject({ ok: false }); expect(t.sent.length).toBe(0);
    for (const c of [2, -1, 0.5, NaN]) { expect(await t.r.request(c as number), String(c)).toMatchObject({ ok: false }); }
    expect(t.sent.length).toBe(0);
  });
  it('dispose resolves a pending request as unavailable, clears the timer, drops later replies and refuses new requests', async () => {
    const t = make(); const p = t.r.request(0); const s = t.sent[0].seq; t.r.dispose();
    expect(await p).toEqual({ ok: false, reason: 'disposed' }); expect(t.timers.size).toBe(0);
    expect(t.r.onReply(s, good())).toBe(false);
    expect(await t.r.request(0)).toEqual({ ok: false, reason: 'disposed' }); expect(t.sent.length).toBe(1);
    t.r.dispose(); // twice is fine
  });
  it('a send that throws gives unavailable, leaves nothing outstanding, and never throws', async () => {
    const t = make({ sendThrows: true }); expect(await t.r.request(0)).toMatchObject({ ok: false }); expect(t.timers.size).toBe(0);
  });
  it('a late timer firing after the reply was handled does nothing', async () => {
    const t = make(); const p = t.r.request(0); const s = t.sent[0].seq; t.r.onReply(s, good()); const res = await p; expect(res.ok).toBe(true);
    const p2 = t.r.request(0); t.fire(); expect(await p2).toEqual({ ok: false, reason: 'timeout' }); // only the second request's timer
  });
  it('a stale timer of an answered request (clearTimer ineffective) cannot time out the NEXT request', async () => {
    const fns: Array<() => void> = []; const sent: Array<{ seq: number }> = [];
    const r = createDebugRequester({ send: (m) => { sent.push(m); }, setTimer: (fn) => { fns.push(fn); return fns.length; }, clearTimer: () => undefined, timeoutMs: 1, arch: 'xtensa', coreCount: 2 });
    const p1 = r.request(0); r.onReply(sent[0].seq, good()); await p1;
    let done = false; const p2 = r.request(0).then((x) => { done = true; return x; });
    fns[0](); await Promise.resolve(); expect(done).toBe(false); // the old timer
    r.onReply(sent[1].seq, good()); expect((await p2).ok).toBe(true);
  });
  it('a chip with core count 3, 0, 1.5 or NaN is refused before anything is sent, for every core', async () => {
    for (const n of [3, 0, 1.5, NaN, -1]) { const t = make({ coreCount: n }); for (const c of [0, 1]) expect(await t.r.request(c), `${n}/${c}`).toMatchObject({ ok: false }); expect(t.sent.length, String(n)).toBe(0); }
  });
  it('a core-1 request is answered by a core-1 reply, and a core-0 reply to it is refused', async () => {
    const t = make(); const p = t.r.request(1); t.r.onReply(t.sent[0].seq, good(1, { pc: 11 })); const res = await p; expect(res.ok && res.snap.core).toBe(1); expect(res.ok && res.snap.pc).toBe(11);
    const t2 = make(); const p2 = t2.r.request(1); t2.r.onReply(t2.sent[0].seq, good(0)); expect((await p2).ok).toBe(false);
  });
});
