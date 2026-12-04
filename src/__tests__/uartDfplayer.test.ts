// @vitest-environment node
// DFPlayer Mini serial-frame model. Accuracy label: generic-model. 10-byte frames 7E FF 06 CMD FB P1 P2 CKH CKL EF at 9600 baud, checksum
// = 0 - sum of bytes 1..6 (16 bit). Modelled: init, play track, play, pause, stop, next, previous, volume, reset, and the status/volume
// queries; with feedback requested it acknowledges with 0x41. NOT modelled: any audio, an SD card or its files, folders, equalizer,
// busy pin. A command it does not know gets no reply (the real error frames are not claimed). Replies reach the board only through
// the engine rx_push hook; without it the part is receive-only. Windows, macOS and real hardware: UNVERIFIED.
import { describe, expect, it } from 'vitest';
import { dfChecksum, dfFrame, dfParse, DF_BAUD, DfplayerModel, DFPLAYER_ACCURACY, DFPLAYER_REPLY_DELAY_S } from '../simulation/esp32sim/uartParts/dfplayer';
import { uartPartFactory } from '../simulation/esp32sim/uartPartRegistry';
import '../simulation/esp32sim/uartParts';
import { UartPadRouter, drainBoardPad } from '../simulation/esp32sim/uartRoute';
import type { TcsProject } from '../types/circuit';

const HZ = 160_000_000;
const ctx = () => ({ compId: 'd', boardId: 'b', refHz: HZ, baud: 115200, gpio: 43 });
const DELAY = Math.ceil(DFPLAYER_REPLY_DELAY_S * HZ);
const hex = (b: Uint8Array | number[]) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join(' ');
/** send a frame at `cycle`, read what is due after the delay */
function ask(m: DfplayerModel, cmd: number, p1 = 0, p2 = 0, fb = 0, cycle = 1000): string {
  m.receive(dfFrame(cmd, (p1 << 8) | p2, fb), cycle);
  const t = m.take(cycle + DELAY + 1, 4096); return t ? hex(t.bytes) : '';
}

describe('frame helpers', () => {
  it('the checksum of the published example "play track 1" frame 7E FF 06 03 00 00 01 FE F7 EF', () => {
    expect(hex(dfFrame(0x03, 1, 0))).toBe('7e ff 06 03 00 00 01 fe f7 ef');
    expect(dfChecksum([0xff, 0x06, 0x03, 0x00, 0x00, 0x01])).toBe(0xfef7);
  });
  it('parse accepts a good frame and refuses a wrong checksum, wrong length, wrong start or end byte', () => {
    const good = Array.from(dfFrame(0x06, 20, 0));
    expect(dfParse(good)).toEqual({ cmd: 0x06, fb: 0, param: 20 });
    const badCk = [...good]; badCk[8] ^= 1; expect(dfParse(badCk)).toBeNull();
    expect(dfParse(good.slice(0, 9))).toBeNull();
    expect(dfParse([0x7f, ...good.slice(1)])).toBeNull(); expect(dfParse([...good.slice(0, 9), 0xee])).toBeNull();
  });
});

describe('DfplayerModel', () => {
  it('is registered under the catalog kind, generic-model, 9600 baud', () => {
    expect(uartPartFactory('dfplayer-mp3')).toBeTypeOf('function'); expect(DFPLAYER_ACCURACY).toBe('generic-model'); expect(DF_BAUD).toBe(9600);
  });
  it('a command with feedback off gets no acknowledgement; with feedback on it gets 0x41', () => {
    const m = new DfplayerModel(ctx());
    expect(ask(m, 0x06, 0, 20, 0, 1000)).toBe('');
    expect(ask(m, 0x06, 0, 21, 1, 1_000_000_000)).toBe(hex(dfFrame(0x41, 0, 0)));
  });
  it('volume 0..30 is stored and returned by the query 0x43; above 30 is clamped to 30', () => {
    const m = new DfplayerModel(ctx());
    ask(m, 0x06, 0, 12, 0, 1e9); expect(ask(m, 0x43, 0, 0, 0, 2e9)).toBe(hex(dfFrame(0x43, 12, 0)));
    ask(m, 0x06, 0, 99, 0, 3e9); expect(ask(m, 0x43, 0, 0, 0, 4e9)).toBe(hex(dfFrame(0x43, 30, 0)));
  });
  it('play track, pause, play, stop drive the status the query 0x42 reports: 0 stopped, 1 playing, 2 paused', () => {
    const m = new DfplayerModel(ctx()); const status = (c: number) => ask(m, 0x42, 0, 0, 0, c);
    expect(status(1e9)).toBe(hex(dfFrame(0x42, 0, 0)));
    ask(m, 0x03, 0, 5, 0, 2e9); expect(status(3e9)).toBe(hex(dfFrame(0x42, 1, 0))); expect(m.state()).toMatchObject({ playing: true, track: 5 });
    ask(m, 0x0e, 0, 0, 0, 4e9); expect(status(5e9)).toBe(hex(dfFrame(0x42, 2, 0)));
    ask(m, 0x0d, 0, 0, 0, 6e9); expect(status(7e9)).toBe(hex(dfFrame(0x42, 1, 0)));
    ask(m, 0x16, 0, 0, 0, 8e9); expect(status(9e9)).toBe(hex(dfFrame(0x42, 0, 0)));
  });
  it('play (0x0D) with no track selected: the datasheet defines the acknowledgement as "received", so it is ACKed, nothing starts playing, and no error frame is invented', () => {
    // DFRobot DFR0299 datasheet V1.0 section 3.2 lists 0x0D only as "Playback"; section 3.3.3 says the ACK byte asks the module to confirm it
    // received the command; section 3.3.4 documents only three 0x40 error frames (busy, incomplete frame, verification error). Nothing there
    // defines play with no track, so the model claims nothing beyond the ACK: state unchanged, no 0x40 frame.
    const m = new DfplayerModel(ctx());
    expect(ask(m, 0x0d, 0, 0, 1, 1e9)).toBe(hex(dfFrame(0x41, 0, 0)));
    expect(m.state()).toMatchObject({ playing: false, paused: false, track: 0 });
    expect(ask(m, 0x42, 0, 0, 0, 2e9)).toBe(hex(dfFrame(0x42, 0, 0)));
    expect(m.unknownCommands()).toBe(0); expect(m.rejectedCommands()).toBe(0);
  });
  it('next and previous change the track number, never below 1', () => {
    const m = new DfplayerModel(ctx()); ask(m, 0x03, 0, 2, 0, 1e9);
    ask(m, 0x01, 0, 0, 0, 2e9); expect(m.state().track).toBe(3); ask(m, 0x02, 0, 0, 0, 3e9); ask(m, 0x02, 0, 0, 0, 4e9); ask(m, 0x02, 0, 0, 0, 5e9); expect(m.state().track).toBe(1);
  });
  it('reset returns volume and playback to their start values', () => {
    const m = new DfplayerModel(ctx()); ask(m, 0x06, 0, 5, 0, 1e9); ask(m, 0x03, 0, 4, 0, 2e9); ask(m, 0x0c, 0, 0, 0, 3e9);
    expect(m.state()).toMatchObject({ playing: false, paused: false, track: 0, volume: 30 });
  });
  it('the reply is due the simulated delay after the last byte, in engine cycles', () => {
    const m = new DfplayerModel(ctx()); m.receive(dfFrame(0x43, 0, 0), 5_000);
    expect(m.take(5_000 + DELAY - 1, 4096)).toBeNull(); expect(m.take(5_000 + DELAY, 4096)!.baud).toBe(9600);
  });
  it('an unknown command gets NO reply (no invented error frame) and is counted', () => {
    const m = new DfplayerModel(ctx()); expect(ask(m, 0x77, 0, 1, 1, 1e9)).toBe(''); expect(m.unknownCommands()).toBe(1);
  });
  it('a frame with a wrong checksum is refused, counted, and answers nothing; the next good frame still works (resync on 0x7E)', () => {
    const m = new DfplayerModel(ctx()); const bad = Array.from(dfFrame(0x06, 7, 1)); bad[7] ^= 0xff;
    m.receive(Uint8Array.from(bad), 1e9); expect(m.take(2e9, 4096)).toBeNull(); expect(m.badFrames()).toBe(1); expect(m.state().volume).toBe(30);
    m.receive(Uint8Array.from([1, 2, 3, ...dfFrame(0x06, 8, 0)]), 3e9); expect(m.state().volume).toBe(8); // leading garbage skipped
  });
  it('a frame split across two receive() calls is assembled once', () => {
    const m = new DfplayerModel(ctx()); const f = dfFrame(0x06, 9, 0);
    m.receive(f.subarray(0, 4), 1e9); m.receive(f.subarray(4), 1e9 + 5); expect(m.state().volume).toBe(9);
  });
});

describe('bounds and loss', () => {
  it('a flood of queries cannot grow the output past 8 KiB: the newest replies drop, counted', () => {
    const m = new DfplayerModel(ctx());
    for (let i = 0; i < 5000; i++) m.receive(dfFrame(0x43, 0, 0), 1000);
    expect(m.queuedBytes()).toBeLessThanOrEqual(8192); expect(m.lost()).toBeGreaterThan(0);
  });
  it('take() honours maxBytes and keeps whole frames: the rest waits', () => {
    const m = new DfplayerModel(ctx()); m.receive(dfFrame(0x43, 0, 0), 0); m.receive(dfFrame(0x42, 0, 0), 0);
    const a = m.take(DELAY, 10)!; expect(a.bytes.length).toBe(10); expect(m.take(DELAY, 10)!.bytes.length).toBe(10);
  });
});

describe('through the router: no hook, no reply claimed', () => {
  const project = { format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'espidf', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.c', content: '' }] }, components: [{ id: 'd', kind: 'dfplayer-mp3', x: 0, y: 0, props: {} }],
    wires: [{ id: 'w', from: { nodeId: 'b', pinId: 'TX' }, to: { nodeId: 'd', pinId: 'RX' } }] } as unknown as TcsProject;
  it('without pushUartRx the player is receive-only and nothing is delivered', async () => {
    const { uartFrameEdges } = await import('../simulation/esp32sim/uartPad');
    const router = new UartPadRouter(); let n = 0;
    const runner: any = { uartPad: () => ({ gpio: 43, baud: 9600, hz: HZ }), takeUartPadEdges: () => (n++ === 0 ? uartFrameEdges(Array.from(dfFrame(0x43, 0, 0)), 9600, { hz: HZ }) : []), getDebugSnapshot: () => ({ cycles: 1000 + n * HZ }) };
    drainBoardPad(router, project, 'b', runner); const d = drainBoardPad(router, project, 'b', runner)!;
    expect(d.replyPath).toBe('receive-only'); expect(router.replyStats('d')).toMatchObject({ mode: 'receive-only', delivered: 0, pending: 0 });
  });
});
