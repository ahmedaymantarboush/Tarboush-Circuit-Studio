// @vitest-environment node
// Security review of the UART part stack, round 4. Accuracy label of every part here: generic-model. Each case was written red first.
// 1 props reach the model through the router, 2 no valid fix without valid coordinates, 3 the SMS log is bounded, 4 lost() is one unit
// and survives a power-off cut, 5 DFPlayer play track 0 is not acknowledged, and a command ends only at CR (LF alone never does).
import { describe, expect, it } from 'vitest';
import { Neo6mModel } from '../simulation/esp32sim/uartParts/neo6m';
import { nmeaValid } from '../simulation/esp32sim/uartParts/nmea';
import { Sim800lModel, SIM800L_REPLY_DELAY_S } from '../simulation/esp32sim/uartParts/sim800l';
import { DfplayerModel, DF_BAUD, dfFrame } from '../simulation/esp32sim/uartParts/dfplayer';
import { registerUartPart, unregisterUartPart } from '../simulation/esp32sim/uartPartRegistry';
import '../simulation/esp32sim/uartParts';
import { UartPadRouter, drainBoardPad } from '../simulation/esp32sim/uartRoute';
import type { TcsProject } from '../types/circuit';

const HZ = 160_000_000;
const text = (x: { bytes: Uint8Array } | Uint8Array | null | number[]) => (x ? new TextDecoder().decode(x instanceof Uint8Array ? x : Array.isArray(x) ? Uint8Array.from(x) : x.bytes) : '');
const b = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));
const project = (props: Record<string, unknown>, kind = 'neo6m-gps') => ({ format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
  boards: [{ id: 'b', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'espidf', serialBaudRate: 115200, libraries: [] }],
  fileGroups: { g: [{ name: 'main.c', content: '' }] }, components: [{ id: 'gps', kind, x: 0, y: 0, props }],
  wires: [{ id: 'w', from: { nodeId: 'b', pinId: 'TX' }, to: { nodeId: 'gps', pinId: 'RX' } }] } as unknown as TcsProject);
const runner = (cycles: number, got: number[]) => ({ uartPad: () => ({ gpio: 43, baud: 115200, hz: HZ }), takeUartPadEdges: () => [], getDebugSnapshot: () => ({ cycles }),
  pushUartRx: (_g: number, _b: number, x: Uint8Array) => { got.push(...x); return x.length; } }) as any;

describe('1. the router hands the part its component props (the catalog position reaches the GGA text)', () => {
  it('lat/lon set on the project component appear in the sentence the board receives', () => {
    const router = new UartPadRouter(); const got: number[] = []; const p = project({ lat: 30.0444, lon: 31.2357 });
    drainBoardPad(router, p, 'b', runner(0, got)); drainBoardPad(router, p, 'b', runner(HZ, got));
    expect(text(got)).toContain('$GPGGA'); expect(text(got)).toContain(',3002.6640,N,03114.1420,E,1,');
  });
  it('a different position gives a different sentence, so it is not a constant', () => {
    const router = new UartPadRouter(); const got: number[] = []; const p = project({ lat: -10, lon: 20 });
    drainBoardPad(router, p, 'b', runner(0, got)); drainBoardPad(router, p, 'b', runner(HZ, got));
    expect(text(got)).toContain(',1000.0000,S,02000.0000,E,1,');
  });
  it('the lookup works when the board has several pads synced (the cache is keyed by board and pad)', () => {
    const router = new UartPadRouter(); const p = project({ lat: 10, lon: 20 });
    router.syncGpio(p, 'b', 17); router.syncGpio(p, 'b', 43);
    const got: number[] = []; drainBoardPad(router, p, 'b', runner(0, got)); drainBoardPad(router, p, 'b', runner(HZ, got));
    expect(text(got)).toContain(',1000.0000,N,02000.0000,E,1,');
  });
});

describe('2. no valid coordinates, no valid fix', () => {
  const ctx = (props: Record<string, unknown>) => ({ compId: 'g', boardId: 'b', refHz: HZ, baud: 115200, gpio: 43, props: () => props });
  const pair = (props: Record<string, unknown>) => { const m = new Neo6mModel(ctx(props)); m.take(0, 4096); return text(m.take(HZ, 4096)).split(/(?<=\n)/).filter(Boolean); };
  for (const props of [{}, { lat: 'abc', lon: 1 }, { lat: 1, lon: 'abc' }, { lat: 95, lon: 0 }, { lat: -95, lon: 0 }, { lat: 0, lon: 200 }, { lat: 0, lon: -181 }, { lat: null, lon: null }, { lat: '', lon: '' }, { lat: NaN, lon: 1 }, { lat: true, lon: true }]) {
    it(`${JSON.stringify(props)}: GGA quality 0, RMC status V, no position fields, checksums still valid`, () => {
      const [gga, rmc] = pair(props); expect(gga).toBeDefined(); expect(rmc).toBeDefined();
      const g = gga.split(','); expect(g[0]).toBe('$GPGGA'); expect(g[2] + g[3] + g[4] + g[5]).toBe(''); expect(g[6]).toBe('0');
      const r = rmc.split(','); expect(r[0]).toBe('$GPRMC'); expect(r[2]).toBe('V'); expect(r[3] + r[4] + r[5] + r[6]).toBe('');
      expect(nmeaValid(gga)).toBe(true); expect(nmeaValid(rmc)).toBe(true);
    });
  }
  it('a numeric string and the exact limits are valid positions (a fix)', () => {
    for (const props of [{ lat: '30.5', lon: '31.5' }, { lat: 90, lon: 180 }, { lat: -90, lon: -180 }]) { const [g, r] = pair(props); expect(g.split(',')[6]).toBe('1'); expect(r.split(',')[2]).toBe('A'); }
  });
});

describe('3. the SMS log is bounded and the drops are counted', () => {
  it('20001 sends keep at most the cap and count the rest', () => {
    const m = new Sim800lModel({ compId: 'm', boardId: 'b', refHz: HZ, baud: 115200, gpio: 43 });
    m.receive(b('ATE0\r'), 0); m.receive(b('AT+CMGF=1\r'), 0);
    for (let i = 0; i < 20001; i++) { m.receive(b('AT+CMGS="1"\r'), 0); m.receive(Uint8Array.from([0x61, 0x1a]), 0); m.take(1e12, 8192); }
    expect(m.sentSms().length).toBeLessThanOrEqual(64); expect(m.sentSms().length + m.smsDropped()).toBe(20001);
    expect(m.sentSms()[0].text).toBe('a'); // the first ones are kept, in order
  });
});

describe('4. lost() is one unit (reply bytes the part dropped) and survives a power-off cut', () => {
  it('a 64 KiB flood without a line end: lost() is output bytes only, the discarded input is counted apart, no byte is counted twice', () => {
    const m = new Sim800lModel({ compId: 'm', boardId: 'b', refHz: HZ, baud: 115200, gpio: 43 });
    m.receive(new Uint8Array(65536).fill(0x41), 0);
    expect(m.lost()).toBe(65536 - 8192); // echo bytes the 8192-byte queue could not hold
    expect(m.inputDropped()).toBe(65536 - 512); // input past the 512-byte line limit
  });
  it('the count carries over when a power-off cut deletes the model', () => {
    let made = 0; let on = true;
    unregisterUartPart('neo6m-gps'); registerUartPart('neo6m-gps', () => { made++; const first = made === 1; return { receive() {}, take: () => null, lost: () => (first ? 7 : 0), queued: () => 0 }; });
    try {
      const router = new UartPadRouter({ powered: () => on }); const got: number[] = []; const p = project({ lat: 1, lon: 2 });
      drainBoardPad(router, p, 'b', runner(0, got)); expect(router.replyStats('gps').lost).toBe(7);
      on = false; drainBoardPad(router, p, 'b', runner(1, got)); expect(router.replyStats('gps').lost).toBe(7);
      on = true; drainBoardPad(router, p, 'b', runner(2, got)); expect(router.replyStats('gps').lost).toBe(7); // the new model lost 0
    } finally { unregisterUartPart('neo6m-gps'); registerUartPart('neo6m-gps', (c) => new Neo6mModel(c)); }
  });
  it('what a part still held in its own queue at the cut is counted in cut, not silently deleted', () => {
    let on = true;
    unregisterUartPart('neo6m-gps'); registerUartPart('neo6m-gps', () => ({ receive() {}, take: () => null, lost: () => 0, queued: () => 11 }));
    try {
      const router = new UartPadRouter({ powered: () => on }); const got: number[] = []; const p = project({ lat: 1, lon: 2 });
      drainBoardPad(router, p, 'b', runner(0, got)); on = false; drainBoardPad(router, p, 'b', runner(1, got));
      expect(router.replyStats('gps').cut).toBe(11);
    } finally { unregisterUartPart('neo6m-gps'); registerUartPart('neo6m-gps', (c) => new Neo6mModel(c)); }
  });
});

describe('5. DFPlayer play track 0 is not acknowledged; SIM800L ends a command only at CR', () => {
  const D = Math.ceil(0.01 * HZ);
  it('play track 0 with feedback requested: no ACK, no state change, counted as rejected', () => {
    const m = new DfplayerModel({ compId: 'd', boardId: 'b', refHz: HZ, baud: 115200, gpio: 43 });
    m.receive(dfFrame(0x03, 0, 1), 0); expect(m.take(D + 1, 64)).toBeNull(); expect(m.state().playing).toBe(false); expect(m.state().track).toBe(0); expect(m.rejectedCommands()).toBe(1);
    m.receive(dfFrame(0x03, 2, 1), 0); const r = m.take(D + 1, 64)!; expect(r.bytes[3]).toBe(0x41); expect(m.state()).toMatchObject({ playing: true, track: 2 });
  });
  it('replies go out at the fixed 9600 baud, not at the board baud', () => {
    const m = new DfplayerModel({ compId: 'd', boardId: 'b', refHz: HZ, baud: 115200, gpio: 43 });
    m.receive(dfFrame(0x06, 10, 1), 0); expect(m.take(D + 1, 64)!.baud).toBe(DF_BAUD); expect(DF_BAUD).toBe(9600);
  });
  it('SIM800L: a line feed alone never ends a command, a carriage return does', () => {
    const m = new Sim800lModel({ compId: 'm', boardId: 'b', refHz: HZ, baud: 115200, gpio: 43 });
    m.receive(b('ATE0\r'), 0); m.take(1e9, 4096);
    const due = Math.ceil(SIM800L_REPLY_DELAY_S * HZ);
    m.receive(b('AT\n'), 1e9); expect(m.take(1e9 + due + 1, 4096)).toBeNull();
    m.receive(b('\r'), 2e9); expect(text(m.take(2e9 + due + 1, 4096))).toContain('OK');
  });
});
