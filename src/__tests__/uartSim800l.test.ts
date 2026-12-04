// @vitest-environment node
// SIM800L AT-command model. Accuracy label: generic-model. A small, honest subset of V.250 AT behaviour: AT, ATE0/ATE1, AT+CSQ,
// AT+CPIN?, AT+CREG?, AT+CMGF, AT+CMGS (prompt, text, Ctrl-Z). Everything else answers ERROR. All values (signal, SIM state,
// registration, message numbers) are fixed SIMULATED constants, not datasheet numbers; there is no network, no real SMS, no GPRS, no
// timing beyond a fixed simulated reply delay, and the baud is the one the board uses. Its replies reach the board only through the
// engine rx_push hook; without it the part is receive-only. Windows, macOS and real hardware: UNVERIFIED.
import { describe, expect, it } from 'vitest';
import { Sim800lModel, SIM800L_ACCURACY, SIM800L_REPLY_DELAY_S } from '../simulation/esp32sim/uartParts/sim800l';
import { uartPartFactory } from '../simulation/esp32sim/uartPartRegistry';
import '../simulation/esp32sim/uartParts';
import { UartPadRouter, drainBoardPad } from '../simulation/esp32sim/uartRoute';
import type { TcsProject } from '../types/circuit';

const HZ = 160_000_000; const BAUD = 115200;
const ctx = () => ({ compId: 'm', boardId: 'b', refHz: HZ, baud: BAUD, gpio: 43 });
const b = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));
const t = (x: { bytes: Uint8Array } | null) => (x ? new TextDecoder().decode(x.bytes) : '');
const DELAY = Math.ceil(SIM800L_REPLY_DELAY_S * HZ);
/** send one AT line at `cycle`, then read everything due by `cycle + DELAY + 1` */
function ask(m: Sim800lModel, line: string, cycle = 1000): string {
  m.receive(b(line), cycle, ctx());
  return t(m.take(cycle + DELAY + 1, 4096));
}

describe('Sim800lModel', () => {
  it('is registered under the catalog kind, labelled generic-model', () => {
    expect(uartPartFactory('sim800l-gsm')).toBeTypeOf('function'); expect(SIM800L_ACCURACY).toBe('generic-model');
  });
  it('AT answers OK, with the echo of what was typed first (echo is on by default)', () => {
    expect(ask(new Sim800lModel(ctx()), 'AT\r')).toBe('AT\r\r\nOK\r\n');
  });
  it('ATE0 stops the echo, ATE1 brings it back; the line that changes it is still echoed', () => {
    const m = new Sim800lModel(ctx());
    expect(ask(m, 'ATE0\r')).toBe('ATE0\r\r\nOK\r\n');
    expect(ask(m, 'AT\r', 5_000_000_000)).toBe('\r\nOK\r\n');
    expect(ask(m, 'ATE1\r', 10_000_000_000)).toBe('\r\nOK\r\n');
    expect(ask(m, 'AT\r', 15_000_000_000)).toBe('AT\r\r\nOK\r\n');
  });
  it('command words are not case sensitive; a LF is echoed but is not a command', () => {
    expect(ask(new Sim800lModel(ctx()), 'at\r\n')).toBe('at\r\n\r\nOK\r\n');
  });
  it('information commands answer with their line and then OK', () => {
    const m = new Sim800lModel(ctx());
    m.receive(b('ATE0\r'), 10, ctx()); m.take(10 + DELAY + 1, 4096);
    expect(ask(m, 'AT+CSQ\r', 1_000_000_000)).toBe('\r\n+CSQ: 20,0\r\n\r\nOK\r\n');
    expect(ask(m, 'AT+CPIN?\r', 2_000_000_000)).toBe('\r\n+CPIN: READY\r\n\r\nOK\r\n');
    expect(ask(m, 'AT+CREG?\r', 3_000_000_000)).toBe('\r\n+CREG: 0,1\r\n\r\nOK\r\n');
  });
  it('the reply is due DELAY after the last byte, in engine cycles: not earlier, whatever the step size', () => {
    const m = new Sim800lModel(ctx()); m.receive(b('ATE0\r'), 0, ctx()); m.take(DELAY + 1, 4096);
    m.receive(b('AT\r'), 1_000_000_000, ctx());
    expect(m.take(1_000_000_000 + DELAY - 1, 4096)).toBeNull();
    expect(t(m.take(1_000_000_000 + DELAY, 4096))).toBe('\r\nOK\r\n');
  });
  it('replies at the baud the board uses (autobaud modelled as matching), so a wrong wire is the engine\'s framing error, not ours', () => {
    const m = new Sim800lModel({ ...ctx(), baud: 9600 }); m.receive(b('AT\r'), 0, ctx());
    expect(m.take(DELAY + 1, 4096)!.baud).toBe(9600);
  });
  it('an unknown or unsupported command answers ERROR, never an invented success', () => {
    const m = new Sim800lModel(ctx()); m.receive(b('ATE0\r'), 0, ctx()); m.take(DELAY + 1, 4096);
    for (const [i, c] of ['AT+CGATT=1', 'AT+HTTPINIT', 'ATD123;', 'AT+NOPE', 'GARBAGE'].entries()) expect(ask(m, `${c}\r`, (i + 1) * 2_000_000_000), c).toBe('\r\nERROR\r\n');
  });
  it('SMS: AT+CMGF=1, then AT+CMGS="number" gives the > prompt, text ends at Ctrl-Z with +CMGS: n and OK; the text is kept as the sent log, nothing leaves', () => {
    const m = new Sim800lModel(ctx()); m.receive(b('ATE0\r'), 0, ctx()); m.take(DELAY + 1, 4096);
    expect(ask(m, 'AT+CMGF=1\r', 1e9)).toBe('\r\nOK\r\n');
    expect(ask(m, 'AT+CMGS="+201000000000"\r', 2e9)).toBe('\r\n> ');
    m.receive(b('hello'), 3e9, ctx()); m.receive(Uint8Array.from([0x1a]), 3e9 + 10, ctx());
    expect(t(m.take(3e9 + 10 + DELAY + 1, 4096))).toBe('\r\n+CMGS: 1\r\n\r\nOK\r\n');
    expect(m.sentSms()).toEqual([{ to: '+201000000000', text: 'hello' }]);
  });
  it('AT+CMGS without text mode set answers ERROR (no prompt)', () => {
    const m = new Sim800lModel(ctx()); m.receive(b('ATE0\r'), 0, ctx()); m.take(DELAY + 1, 4096);
    expect(ask(m, 'AT+CMGS="+1"\r', 1e9)).toBe('\r\nERROR\r\n');
  });
  it('ESC cancels the message: nothing is logged and no +CMGS is claimed', () => {
    const m = new Sim800lModel(ctx()); m.receive(b('ATE0\rAT+CMGF=1\rAT+CMGS="1"\r'), 0, ctx()); m.take(DELAY + 1, 4096);
    m.receive(b('x'), 1e9, ctx()); m.receive(Uint8Array.from([0x1b]), 1e9 + 1, ctx());
    expect(t(m.take(2e9, 4096))).not.toContain('+CMGS'); expect(m.sentSms()).toEqual([]);
  });
});

describe('bounds and loss, counted not hidden', () => {
  it('a line longer than 512 bytes is dropped whole, answered ERROR, and the discarded input counted apart from lost()', () => {
    const m = new Sim800lModel(ctx()); m.receive(b('ATE0\r'), 0, ctx()); m.take(DELAY + 1, 4096);
    m.receive(b('AT+' + 'A'.repeat(600) + '\r'), 1e9, ctx());
    expect(t(m.take(2e9, 4096))).toBe('\r\nERROR\r\n'); expect(m.inputDropped()).toBe(600 + 3 - 512); expect(m.lost()).toBe(0);
  });
  it('a flood of commands cannot grow the output queue past its bound: the newest replies drop, counted', () => {
    const m = new Sim800lModel(ctx());
    for (let i = 0; i < 5000; i++) m.receive(b('AT\r'), 1000, ctx());
    expect(m.queuedBytes()).toBeLessThanOrEqual(8192); expect(m.lost()).toBeGreaterThan(0);
  });
  it('take() honours maxBytes and never splits a reply it cannot fit: the rest stays queued for the next call', () => {
    const m = new Sim800lModel(ctx()); m.receive(b('ATE0\rAT\rAT\r'), 0, ctx());
    const a = m.take(DELAY + 1, 8)!; expect(a.bytes.length).toBeLessThanOrEqual(8);
    const rest = t(m.take(DELAY + 2, 4096)); expect((t(a) + rest).match(/OK/g)!.length).toBe(3);
  });
});

describe('through the router: no hook, no reply claimed', () => {
  const project = { format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'espidf', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.c', content: '' }] }, components: [{ id: 'm', kind: 'sim800l-gsm', x: 0, y: 0, props: {} }],
    wires: [{ id: 'w', from: { nodeId: 'b', pinId: 'TX' }, to: { nodeId: 'm', pinId: 'RXD' } }] } as unknown as TcsProject;
  it('the modem is receive-only without pushUartRx: the AT command arrives, no OK is ever delivered', async () => {
    const { uartFrameEdges } = await import('../simulation/esp32sim/uartPad');
    const router = new UartPadRouter(); let n = 0;
    const runner: any = { uartPad: () => ({ gpio: 43, baud: BAUD, hz: HZ }), takeUartPadEdges: () => (n++ === 0 ? uartFrameEdges(Array.from(b('AT\r')), BAUD, { hz: HZ }) : []), getDebugSnapshot: () => ({ cycles: 1000 + n * HZ }) };
    drainBoardPad(router, project, 'b', runner); const d = drainBoardPad(router, project, 'b', runner)!;
    expect(d.replyPath).toBe('receive-only'); expect(router.replyStats('m')).toMatchObject({ mode: 'receive-only', delivered: 0, pending: 0 });
    expect(router.inbox('m')?.text).toBe('AT\r');
  });
});
