// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { MAX_PENDING_NET, RadioEngine } from '../simulation/radio';
import type { NetResult, RadioEvent, RadioScenario } from '../simulation/radio/types';

const scenario: RadioScenario = {
  wifi: {
    aps: [
      { ssid: 'Home', auth: 'wpa2-psk', password: 'secret123', channel: 6, rssi: -50, internet: true },
      { ssid: 'Offline', auth: 'open', channel: 1, rssi: -70, internet: false },
    ],
    hosts: [
      { name: 'api.example.test', ip: '203.0.113.5', latencyMs: 40, http: { 'GET /hello': { status: 200, body: 'hi', headers: { 'x-a': '1' } } } },
      { name: 'slow.example.test', ip: '203.0.113.6', latencyMs: 400, http: { 'GET /big': { status: 200, body: 'big' } } },
    ],
  },
};
const connected = (ssid = 'Home', pass = 'secret123') => {
  const r = new RadioEngine(scenario);
  r.wifi.begin('sta'); r.wifi.connect(ssid, pass); r.advance(5000);
  return r;
};
const done = (ev: RadioEvent[]): NetResult[] =>
  ev.filter((e): e is Extract<RadioEvent, { kind: 'net-done' }> => e.kind === 'net-done').map((e) => e.result);

describe('radio mode flag', () => {
  it('is simulated by default, on the engine and in wifi state', () => {
    const r = new RadioEngine(scenario);
    expect(r.mode()).toBe('simulated');
    expect(r.wifi.state().radioMode).toBe('simulated');
  });
  it('refuses real mode loudly, from the constructor and from setMode, and stays simulated', () => {
    expect(() => new RadioEngine(scenario, { mode: 'real' })).toThrow(/real/i);
    const r = new RadioEngine(scenario);
    expect(() => r.setMode('real')).toThrow(/real/i);
    expect(r.mode()).toBe('simulated');
    expect(r.wifi.state().radioMode).toBe('simulated');
  });
});

describe('the one network-request hook (simulated)', () => {
  it('completes after the host latency on advance, never synchronously', () => {
    const r = connected(); const ev: RadioEvent[] = []; r.subscribe((e) => ev.push(e));
    const id = r.net.request({ method: 'GET', host: 'api.example.test', path: '/hello' });
    expect(typeof id).toBe('number');
    expect(done(ev)).toEqual([]); // nothing before virtual time passes
    r.advance(39);
    expect(done(ev)).toEqual([]); // 40 ms host latency not reached
    r.advance(1);
    const d = done(ev);
    expect(d).toHaveLength(1);
    expect(d[0]).toMatchObject({ id, ok: true, status: 200, body: 'hi', headers: { 'x-a': '1' }, simulated: true, tMs: r.now() });
  });
  it('completes in latency order, not request order, with distinct ids', () => {
    const r = connected(); const ev: RadioEvent[] = []; r.subscribe((e) => ev.push(e));
    const slow = r.net.request({ method: 'GET', host: 'slow.example.test', path: '/big' });
    const fast = r.net.request({ method: 'GET', host: 'api.example.test', path: '/hello' });
    expect(slow).not.toBe(fast);
    r.advance(40);
    expect(done(ev).map((d) => d.id)).toEqual([fast]);
    r.advance(360);
    expect(done(ev).map((d) => d.id)).toEqual([fast, slow]);
  });
  it('an unknown host completes with a dns error and DNS packets', () => {
    const r = connected(); const ev: RadioEvent[] = []; r.subscribe((e) => ev.push(e));
    const id = r.net.request({ method: 'GET', host: 'nope.example.test', path: '/' });
    r.advance(1);
    expect(done(ev)).toEqual([expect.objectContaining({ id, ok: false, error: 'dns', simulated: true })]);
    expect(r.wifi.packets().some((p) => p.summary.includes('NXDOMAIN'))).toBe(true);
  });
  it('no connection, and a no-uplink AP, complete with a no-network error', () => {
    const r = new RadioEngine(scenario); const ev: RadioEvent[] = []; r.subscribe((e) => ev.push(e));
    const a = r.net.request({ method: 'GET', host: 'api.example.test', path: '/hello' });
    r.advance(1);
    expect(done(ev)).toEqual([expect.objectContaining({ id: a, ok: false, error: 'no-network' })]);
    const off = connected('Offline', ''); const ev2: RadioEvent[] = []; off.subscribe((e) => ev2.push(e));
    const b = off.net.request({ method: 'GET', host: 'api.example.test', path: '/hello' });
    off.advance(1);
    expect(done(ev2)).toEqual([expect.objectContaining({ id: b, ok: false, error: 'no-network' })]);
  });
  it('https is refused with a tls error, a notice and a NOT SIMULATED packet row', () => {
    const r = connected(); const ev: RadioEvent[] = []; r.subscribe((e) => ev.push(e));
    const id = r.net.request({ method: 'GET', scheme: 'https', host: 'api.example.test', path: '/hello' });
    r.advance(1);
    expect(done(ev)).toEqual([expect.objectContaining({ id, ok: false, error: 'tls' })]);
    expect(ev.some((e) => e.kind === 'notice' && /tls|not simulated/i.test(e.message))).toBe(true);
    expect(r.wifi.packets().some((p) => p.summary.includes('NOT SIMULATED'))).toBe(true);
  });
  it('a request flood over the cap is refused loudly and retains no pending records or timers', () => {
    const r = connected(); const ev: RadioEvent[] = []; r.subscribe((e) => ev.push(e));
    for (let i = 0; i < 8; i++) r.net.request({ method: 'GET', host: 'slow.example.test', path: '/big' }); // 400 ms latency: all pending
    let refused = 0;
    for (let i = 0; i < 1000; i++) {
      try { r.net.request({ method: 'GET', host: 'api.example.test', path: '/hello' }); } catch { refused++; }
    }
    expect(refused).toBe(1000); // every over-cap call threw before any virtual time passed
    expect(ev.filter((e) => e.kind === 'notice')).toHaveLength(1); // one loud notice per cap episode, not one per refusal
    expect(r.wifi.netRefusedCount()).toBe(1000); // the counter keeps the flood visible
    expect(done(ev)).toEqual([]); // a refused call gets no timer and no net-done
    r.advance(401);
    const d = done(ev);
    expect(d).toHaveLength(8); // exactly the admitted requests: no retained timers or pending records
    expect(d.every((x) => x.ok)).toBe(true);
    // Recovery: after the drain the hook accepts again and completes normally.
    const id = r.net.request({ method: 'GET', host: 'api.example.test', path: '/hello' });
    r.advance(41);
    expect(done(ev)).toHaveLength(9);
    expect(done(ev)[8]).toMatchObject({ id, ok: true, status: 200 });
    expect(r.wifi.netTimerCount()).toBe(0); // QA1: a completed request leaves no MAP entry - the callback must delete it
    // A second cap episode after recovery notices again (the once-per-episode flag resets on drain).
    for (let i = 0; i < 8; i++) r.net.request({ method: 'GET', host: 'slow.example.test', path: '/big' });
    expect(r.timerCount()).toBeLessThanOrEqual(MAX_PENDING_NET); // QA1: connected flood is bounded at the cap, timers included
    expect(r.wifi.netTimerCount()).toBeLessThanOrEqual(MAX_PENDING_NET); // MAP entries bounded the same way
    expect(() => r.net.request({ method: 'GET', host: 'api.example.test', path: '/hello' })).toThrow(/cap/);
    expect(r.timerCount()).toBeLessThanOrEqual(MAX_PENDING_NET); // a refused request adds no timer
    expect(r.wifi.netTimerCount()).toBeLessThanOrEqual(MAX_PENDING_NET); // and no MAP entry
    expect(ev.filter((e) => e.kind === 'notice')).toHaveLength(2);
    expect(r.wifi.netRefusedCount()).toBe(1); // the counter reset on drain and counts the new episode
    r.advance(401);
    expect(done(ev)).toHaveLength(17);
  });
  it('a wifi stop completes pending requests with no-network at stop time, never with data, with no ghost later', () => {
    const r = connected(); const ev: RadioEvent[] = []; r.subscribe((e) => ev.push(e));
    const id = r.net.request({ method: 'GET', host: 'slow.example.test', path: '/big' }); // due in 400 ms
    const t0 = r.now();
    r.wifi.stop();
    expect(done(ev)).toEqual([expect.objectContaining({ id, ok: false, error: 'no-network', tMs: t0 })]); // at stop time, before any advance
    r.advance(500); // past the original scheduled time
    expect(done(ev)).toHaveLength(1); // no ghost result from the late timer
  });
  it('a disconnect completes pending requests with no-network immediately', () => {
    const r = connected(); const ev: RadioEvent[] = []; r.subscribe((e) => ev.push(e));
    const id = r.net.request({ method: 'GET', host: 'slow.example.test', path: '/big' });
    r.wifi.disconnect();
    expect(done(ev)).toEqual([expect.objectContaining({ id, ok: false, error: 'no-network' })]);
  });
  it('an abort/retry flood retains no timers or pending ids, and a fresh request completes once', () => {
    const r = new RadioEngine(scenario); // never connected: every request is admitted, then aborted by stop()
    const ev: RadioEvent[] = []; r.subscribe((e) => ev.push(e));
    for (let i = 0; i < 1000; i++) {
      r.net.request({ method: 'GET', host: 'api.example.test', path: '/hello' });
      expect(r.timerCount()).toBeLessThanOrEqual(1); // QA1: the flood never accumulates timers - at most the one just admitted
      expect(r.wifi.netTimerCount()).toBeLessThanOrEqual(1); // same bound on the net-timer MAP
      r.wifi.stop();
      expect(r.timerCount()).toBe(0); // each abort releases its timer immediately, mid-flood, not just at the end
      expect(r.wifi.netTimerCount()).toBe(0); // QA1: and its MAP entry - abortPendingNet must delete, not just cancel
    }
    expect(done(ev)).toHaveLength(1000); // one no-network per stop, at stop time
    expect(r.timerCount()).toBe(0); // no retained timer or closure per aborted request
    expect(r.wifi.netTimerCount()).toBe(0);
    expect(r.wifi.netRefusedCount()).toBe(0);
    r.advance(10);
    expect(done(ev)).toHaveLength(1000); // nothing fires after the aborts
    r.wifi.begin('sta'); r.wifi.connect('Home', 'secret123'); r.advance(5000); // usable again
    const id = r.net.request({ method: 'GET', host: 'api.example.test', path: '/hello' });
    r.advance(41);
    const d = done(ev);
    expect(d).toHaveLength(1001);
    expect(d[1000]).toMatchObject({ id, ok: true, status: 200 });
  });
  it('a reconnect completes pending requests with no-network immediately', () => {
    const r = connected(); const ev: RadioEvent[] = []; r.subscribe((e) => ev.push(e));
    const id = r.net.request({ method: 'GET', host: 'slow.example.test', path: '/big' });
    r.wifi.connect('Home', 'secret123');
    expect(done(ev)).toEqual([expect.objectContaining({ id, ok: false, error: 'no-network' })]);
    r.advance(500);
    expect(done(ev)).toHaveLength(1);
  });
  it('capacity frees when pending requests complete', () => {
    const r = connected();
    for (let i = 0; i < 8; i++) r.net.request({ method: 'GET', host: 'api.example.test', path: '/hello' }); // 40 ms latency: fills the cap
    expect(() => r.net.request({ method: 'GET', host: 'api.example.test', path: '/hello' })).toThrow(/cap/);
    r.advance(41); // all eight complete
    const id = r.net.request({ method: 'GET', host: 'api.example.test', path: '/hello' }); // accepted again
    r.advance(41);
    expect(r.wifi.netRefusedCount()).toBe(0); // the episode counter reset on drain
    expect(typeof id).toBe('number');
  });
  it('records what the virtual host received, like the synchronous path', () => {
    const r = connected();
    r.net.request({ method: 'POST', host: 'api.example.test', path: '/hello?a=1', body: 'x=1', headers: { 'Content-Type': 'text/plain' } });
    r.advance(41);
    expect(r.wifi.requests()).toEqual([expect.objectContaining({ method: 'POST', host: 'api.example.test', path: '/hello', query: 'a=1', body: 'x=1', headers: { 'content-type': 'text/plain' } })]);
  });
});
