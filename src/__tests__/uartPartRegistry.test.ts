// @vitest-environment node
// The UART part registry (docs/notes/uart-part-interface.md): a part model is registered by compKind, the router hands it the bytes the
// board sent (receive) and, only when the engine can carry a reply (the rx_push hook), collects what it wants to say (take).
// Without the hook a part is receive-only and NOTHING is claimed delivered. Windows, macOS and real hardware: UNVERIFIED.
import { afterEach, describe, expect, it } from 'vitest';
import type { TcsProject, TcsWire } from '../types/circuit';
import { UartPadRouter, drainBoardPad } from '../simulation/esp32sim/uartRoute';
import { registerUartPart, unregisterUartPart, type UartPartModel, type UartPartContext } from '../simulation/esp32sim/uartPartRegistry';
import { uartFrameEdges } from '../simulation/esp32sim/uartPad';

const HZ = 160_000_000; const BAUD = 115200;
const w = (id: string, a: [string, string], b: [string, string]): TcsWire => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: b[0], pinId: b[1] } });
function project(kind: string): TcsProject {
  return {
    format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'espidf', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.c', content: '' }] },
    components: [{ id: 'p', kind, x: 300, y: 0, props: {} }],
    wires: [w('w1', ['b', 'TX'], ['p', 'RX'])],
  } as unknown as TcsProject;
}
const ascii = (s: string) => Array.from(s, (c) => c.charCodeAt(0));
const KIND = 'neo6m-gps';
class Echo implements UartPartModel {
  got: number[] = []; cycles: number[] = []; ctxs: UartPartContext[] = []; queue: number[] = []; taken = 0;
  constructor(public ctx: UartPartContext) { this.ctxs.push(ctx); }
  receive(bytes: Uint8Array, last: number): void { this.got.push(...bytes); this.cycles.push(last); this.queue.push(...bytes); }
  take(_now: number, max: number) { this.taken++; if (!this.queue.length) return null; const b = Uint8Array.from(this.queue.splice(0, max)); return { bytes: b, baud: 9600 }; }
  lost() { return 0; }
}
let made: Echo[] = [];
const install = (kind = KIND) => registerUartPart(kind, (ctx) => { const m = new Echo(ctx); made.push(m); return m; });
afterEach(() => { unregisterUartPart(KIND); made = []; });
const fakeRunner = (bytes: number[], pushed?: { calls: unknown[][]; accept: number }) => {
  let sent = false;
  const r: any = {
    uartPad: () => ({ gpio: 43, baud: BAUD, hz: HZ }),
    takeUartPadEdges: () => { if (sent) return []; sent = true; return uartFrameEdges(bytes, BAUD, { hz: HZ }); },
    getDebugSnapshot: () => ({ cycles: 5_000_000 }),
  };
  if (pushed) r.pushUartRx = (gpio: number, baud: number, b: Uint8Array) => { pushed.calls.push([gpio, baud, Array.from(b)]); return Math.min(b.length, pushed.accept); };
  return r;
};

describe('registerUartPart', () => {
  it('hands the bytes the board sent to the registered model with a context, in order, with the cycle of the last byte', () => {
    install();
    const router = new UartPadRouter();
    drainBoardPad(router, project(KIND), 'b', fakeRunner(ascii('$GPGGA')));
    expect(made).toHaveLength(1);
    expect(String.fromCharCode(...made[0].got)).toBe('$GPGGA');
    expect(made[0].ctxs[0]).toMatchObject({ compId: 'p', boardId: 'b', refHz: HZ, baud: BAUD, gpio: 43 });
    expect(made[0].cycles[0]).toBeGreaterThan(0);
  });
  it('a kind with no registered model keeps today\'s behaviour: the inbox view only', () => {
    const router = new UartPadRouter();
    drainBoardPad(router, project(KIND), 'b', fakeRunner(ascii('hi')));
    expect(router.inbox('p')?.text).toBe('hi');
    expect(made).toHaveLength(0);
  });
  it('refuses to register one kind twice (a second registration would silently replace a model)', () => {
    install();
    expect(() => install()).toThrow(/already registered/);
  });
});

describe('the reply path needs the real hook, and is never faked', () => {
  it('WITHOUT the hook: the part is receive-only, take() is not called, and no reply is claimed delivered', () => {
    install();
    const router = new UartPadRouter();
    const d = drainBoardPad(router, project(KIND), 'b', fakeRunner(ascii('AT')));
    expect(made[0].taken).toBe(0);
    expect(d?.replyPath).toBe('receive-only');
    expect(d?.replies).toEqual([]);
    expect(router.replyStats('p')).toMatchObject({ mode: 'receive-only', delivered: 0, pending: 0, lost: 0 });
  });
  it('WITH the hook: take() bytes go to the hook with the part\'s baud, and only the accepted count is delivered', () => {
    install();
    const router = new UartPadRouter();
    const pushed = { calls: [] as unknown[][], accept: 1 };
    const d = drainBoardPad(router, project(KIND), 'b', fakeRunner(ascii('OK'), pushed));
    expect(d?.replyPath).toBe('hook');
    expect(pushed.calls[0]).toEqual([43, 9600, [79, 75]]);
    expect(router.replyStats('p')).toMatchObject({ mode: 'hook', delivered: 1, pending: 1 });
  });
  it('a short count leaves the rest in the part\'s outbox for the next step, and the bound drops the newest, counted', () => {
    install();
    const router = new UartPadRouter();
    const pushed = { calls: [] as unknown[][], accept: 0 };
    drainBoardPad(router, project(KIND), 'b', fakeRunner(ascii('XYZ'), pushed));
    expect(router.replyStats('p')).toMatchObject({ delivered: 0, pending: 3 });
    pushed.accept = 99;
    drainBoardPad(router, project(KIND), 'b', fakeRunner([], pushed));
    expect(router.replyStats('p')).toMatchObject({ delivered: 3, pending: 0 });
  });
  it('a reply is never counted delivered by a runner that lacks the hook, even if the part has bytes queued (the mutant: counting take() as delivery)', () => {
    install();
    const router = new UartPadRouter();
    const d = drainBoardPad(router, project(KIND), 'b', fakeRunner(ascii('AT+CSQ')));
    expect(d?.replies.reduce((n, r) => n + r.delivered, 0)).toBe(0);
    expect(router.replyStats('p').delivered).toBe(0);
  });
});
