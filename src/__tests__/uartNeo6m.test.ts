// @vitest-environment node
// NEO-6M NMEA model. Accuracy label: generic-model. It speaks standard NMEA 0183 GGA and RMC at 9600 baud once per second of ENGINE
// time, from the part's lat/lon props. Not modelled (and not claimed): satellite acquisition time, fix loss, UBX configuration,
// altitude, speed, course. Satellite count, HDOP and the clock are fixed simulated values. Reaches the board only through the
// engine rx_push hook; without it the part is receive-only and this test asserts nothing is claimed delivered.
import { describe, expect, it } from 'vitest';
import { nmeaChecksum, nmeaSentence, nmeaLatLon, nmeaValid, buildGga, buildRmc } from '../simulation/esp32sim/uartParts/nmea';
import { Neo6mModel, NEO6M_BAUD, NEO6M_ACCURACY } from '../simulation/esp32sim/uartParts/neo6m';
import { uartPartFactory } from '../simulation/esp32sim/uartPartRegistry';
import '../simulation/esp32sim/uartParts';
import { UartPadRouter, drainBoardPad } from '../simulation/esp32sim/uartRoute';
import type { TcsProject } from '../types/circuit';

const HZ = 160_000_000;
const ctx = (props: Record<string, unknown> = { lat: 30.0444, lon: 31.2357 }) => ({ compId: 'g', boardId: 'b', refHz: HZ, baud: 115200, gpio: 43, props: () => props });
const text = (b: Uint8Array) => new TextDecoder().decode(b);

describe('NMEA helpers', () => {
  it('checksum is the XOR of the characters between $ and *: the widely published GGA example ends in *47', () => {
    expect(nmeaChecksum('GPGGA,123519,4807.038,N,01131.000,E,1,08,0.9,545.4,M,46.9,M,,')).toBe('47');
  });
  it('a sentence is $body*CS<CR><LF>', () => {
    expect(nmeaSentence('GPGGA,123519,4807.038,N,01131.000,E,1,08,0.9,545.4,M,46.9,M,,')).toBe('$GPGGA,123519,4807.038,N,01131.000,E,1,08,0.9,545.4,M,46.9,M,,*47\r\n');
  });
  it('degrees become ddmm.mmmm and hemisphere letters, south and west included', () => {
    expect(nmeaLatLon(30.0444, 31.2357)).toEqual({ lat: '3002.6640', ns: 'N', lon: '03114.1420', ew: 'E' });
    expect(nmeaLatLon(-33.8688, -151.2093)).toEqual({ lat: '3352.1280', ns: 'S', lon: '15112.5580', ew: 'W' });
  });
  it('rounding that reaches 60.0000 minutes carries into the degrees instead of printing an invalid minute field', () => {
    const r = nmeaLatLon(29.99999999, 0);
    expect(r.lat).toBe('3000.0000');
  });
  it('GGA and RMC carry the position and a valid checksum', () => {
    const gga = buildGga({ lat: 30.0444, lon: 31.2357 }, 0); const rmc = buildRmc({ lat: 30.0444, lon: 31.2357 }, 0);
    expect(gga).toMatch(/^\$GPGGA,120000\.00,3002\.6640,N,03114\.1420,E,1,08,0\.9,/); expect(rmc).toMatch(/^\$GPRMC,120000\.00,A,3002\.6640,N,03114\.1420,E,/);
    for (const s of [gga, rmc]) { const m = /^\$(.*)\*([0-9A-F]{2})\r\n$/.exec(s)!; expect(nmeaChecksum(m[1])).toBe(m[2]); }
  });
});

describe('Neo6mModel', () => {
  it('is registered under the catalog kind and labelled generic-model', () => {
    expect(uartPartFactory('neo6m-gps')).toBeTypeOf('function'); expect(NEO6M_ACCURACY).toBe('generic-model'); expect(NEO6M_BAUD).toBe(9600);
  });
  it('sends nothing before the first second of engine time, then one GGA+RMC pair per second, at 9600 baud, scheduled in engine cycles', () => {
    const m = new Neo6mModel(ctx());
    expect(m.take(0, 1024)).toBeNull();
    expect(m.take(HZ - 1, 1024)).toBeNull();
    const a = m.take(HZ, 1024)!; expect(a.baud).toBe(9600);
    const s = text(a.bytes); expect(s.startsWith('$GPGGA')).toBe(true); expect(s).toContain('$GPRMC');
    expect(m.take(HZ + 5, 1024)).toBeNull();
    expect(text(m.take(2 * HZ, 1024)!.bytes)).toContain('$GPGGA');
  });
  it('a slow sim speed does not change the schedule: due time is engine cycles, so a late step sends one pair, not a burst', () => {
    const m = new Neo6mModel(ctx()); m.take(HZ, 1024);
    const late = m.take(10 * HZ, 4096)!; expect((text(late.bytes).match(/\$GPGGA/g) ?? []).length).toBe(1);
  });
  it('uses the current lat/lon props, so editing them changes the next sentence', () => {
    const props: Record<string, unknown> = { lat: 10, lon: 20 };
    const m = new Neo6mModel(ctx(props)); m.take(0, 1024); expect(text(m.take(HZ, 1024)!.bytes)).toContain('1000.0000,N,02000.0000,E');
    props.lat = -10; expect(text(m.take(2 * HZ, 1024)!.bytes)).toContain('1000.0000,S');
  });
  it('respects maxBytes: the sentences it cannot send now are counted as loss, never trimmed mid-sentence', () => {
    const m = new Neo6mModel(ctx()); m.take(0, 20); const t = m.take(HZ, 20);
    expect(t === null || text(t.bytes).endsWith('\r\n')).toBe(true); expect(m.lost()).toBeGreaterThan(0);
  });
  it('ignores what the board sends (UBX/NMEA configuration is not modelled) and says so by counting it', () => {
    const m = new Neo6mModel(ctx()); m.receive(Uint8Array.from([1, 2, 3]), 10, ctx()); expect(m.ignoredBytes()).toBe(3);
  });
});

describe('through the router: no hook, no delivery', () => {
  const project = { format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'espidf', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.c', content: '' }] }, components: [{ id: 'gps', kind: 'neo6m-gps', x: 0, y: 0, props: { lat: 1, lon: 2 } }],
    wires: [{ id: 'w', from: { nodeId: 'b', pinId: 'TX' }, to: { nodeId: 'gps', pinId: 'RX' } }] } as unknown as TcsProject;
  const runner = (cycles: number, hook?: { got: number[] }) => {
    const r: any = { uartPad: () => ({ gpio: 43, baud: 115200, hz: HZ }), takeUartPadEdges: () => [], getDebugSnapshot: () => ({ cycles }) };
    if (hook) r.pushUartRx = (_g: number, _b: number, bytes: Uint8Array) => { hook.got.push(...bytes); return bytes.length; };
    return r;
  };
  it('without pushUartRx the GPS is receive-only: nothing delivered, even after seconds of engine time', () => {
    const router = new UartPadRouter();
    const d = drainBoardPad(router, project, 'b', runner(5 * HZ))!;
    expect(d.replyPath).toBe('receive-only'); expect(router.replyStats('gps')).toMatchObject({ mode: 'receive-only', delivered: 0, pending: 0 });
  });
  it('with the hook the NMEA bytes arrive at the part\'s baud through it, and only then are counted delivered', () => {
    const router = new UartPadRouter(); const hook = { got: [] as number[] };
    drainBoardPad(router, project, 'b', runner(0, hook)); expect(hook.got).toEqual([]); // power-on is time zero: nothing yet
    drainBoardPad(router, project, 'b', runner(HZ, hook));
    expect(text(Uint8Array.from(hook.got))).toContain('$GPGGA'); expect(router.replyStats('gps').delivered).toBe(hook.got.length);
  });
});

describe('Security inputs: a wrong checksum, a flood, power lost mid-sentence', () => {
  it('the validator rejects a sentence whose checksum or body was altered by one character, so a wrong checksum cannot pass unnoticed', () => {
    const ok = buildGga({ lat: 30.0444, lon: 31.2357 }, 0); expect(nmeaValid(ok)).toBe(true);
    expect(nmeaValid(ok.replace('3002', '3003'))).toBe(false); expect(nmeaValid(ok.replace(/\*[0-9A-F]{2}/, '*00'))).toBe(false); expect(nmeaValid(ok.slice(0, -4))).toBe(false);
  });
  it('every sentence the model emits has a valid checksum, for ordinary, extreme, missing and non-numeric positions', () => {
    for (const props of [{ lat: 30.0444, lon: 31.2357 }, { lat: -90, lon: -180 }, { lat: 90, lon: 180 }, { lat: 59.999999999, lon: 0.00000001 }, {}, { lat: 'x', lon: null }, { lat: NaN, lon: Infinity }]) {
      const m = new Neo6mModel(ctx(props as Record<string, unknown>)); m.take(0, 4096);
      const out = text(m.take(HZ, 4096)!.bytes); const lines = out.split(/(?<=\n)/).filter(Boolean);
      expect(lines.length, JSON.stringify(props)).toBe(2); for (const l of lines) expect(nmeaValid(l), `${JSON.stringify(props)} ${l}`).toBe(true);
    }
  });
  const project = { format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'espidf', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.c', content: '' }] }, components: [{ id: 'gps', kind: 'neo6m-gps', x: 0, y: 0, props: { lat: 1, lon: 2 } }],
    wires: [{ id: 'w', from: { nodeId: 'b', pinId: 'TX' }, to: { nodeId: 'gps', pinId: 'RX' } }] } as unknown as TcsProject;
  const runner = (cycles: number, accept: number, got: number[]) => ({ uartPad: () => ({ gpio: 43, baud: 115200, hz: HZ }), takeUartPadEdges: () => [], getDebugSnapshot: () => ({ cycles }),
    pushUartRx: (_g: number, _b: number, b: Uint8Array) => { const n = Math.min(accept, b.length); got.push(...b.subarray(0, n)); return n; } }) as any;
  it('a flood: a part returning far more than it was allowed is cut to the outbox bound, the excess counted, and memory stays bounded', async () => {
    const { registerUartPart, unregisterUartPart } = await import('../simulation/esp32sim/uartPartRegistry');
    unregisterUartPart('neo6m-gps');
    registerUartPart('neo6m-gps', () => ({ receive() {}, lost: () => 0, take: () => ({ bytes: new Uint8Array(1_000_000).fill(65), baud: 9600 }) }));
    try {
      const router = new UartPadRouter(); const got: number[] = [];
      drainBoardPad(router, project, 'b', runner(0, 0, got));
      const st = router.replyStats('gps');
      expect(st.pending).toBeLessThanOrEqual(64 * 1024); expect(st.truncated).toBeGreaterThanOrEqual(1_000_000 - 64 * 1024);
      drainBoardPad(router, project, 'b', runner(1, 0, got)); expect(router.replyStats('gps').pending).toBeLessThanOrEqual(64 * 1024); // full outbox: take() is not called again
    } finally { unregisterUartPart('neo6m-gps'); registerUartPart('neo6m-gps', (c) => new Neo6mModel(c)); }
  });
  it('power lost mid-sentence: what the part had queued is cut and counted, nothing more is sent, and power-on starts a fresh part', () => {
    let on = true; const router = new UartPadRouter({ powered: () => on }); const got: number[] = [];
    drainBoardPad(router, project, 'b', runner(0, 5, got));
    drainBoardPad(router, project, 'b', runner(HZ, 5, got)); // the engine takes 5 bytes of a pair: the rest waits
    const before = router.replyStats('gps'); expect(before.pending).toBeGreaterThan(0); expect(got.length).toBe(5);
    on = false; drainBoardPad(router, project, 'b', runner(2 * HZ, 5, got));
    const off = router.replyStats('gps'); expect(off.pending).toBe(0); expect(off.cut).toBe(before.pending); expect(got.length).toBe(5);
    drainBoardPad(router, project, 'b', runner(3 * HZ, 1000, got)); expect(got.length).toBe(5); // still off: silent
    on = true; drainBoardPad(router, project, 'b', runner(4 * HZ, 1000, got)); expect(got.length).toBe(5); // fresh model: its first second is not over yet
    drainBoardPad(router, project, 'b', runner(5 * HZ, 1000, got)); expect(text(Uint8Array.from(got.slice(5))).startsWith('$GPGGA')).toBe(true);
  });
});
