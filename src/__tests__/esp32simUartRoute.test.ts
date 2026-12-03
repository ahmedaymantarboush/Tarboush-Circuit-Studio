// @vitest-environment node
// App-side UART routing (uartRoute.ts): default console pads, which part pins sit on the pad's net, and the bytes that
// reach them. Pure logic, no engine: the edges come from uartFrameEdges, which is the same synthesis the worker runs.
// The real-WASM proof that the engine's own console bytes come out on the pad is esp32simUartPadWasm.test.ts.
import { describe, expect, it } from 'vitest';
import type { ComponentDefinition, TcsProject, TcsWire } from '../types/circuit';
import { getBoardDefinition } from '../catalog/mcuCatalog';
import { getComponentDefinition } from '../catalog/componentCatalog';
import {
  DEFAULT_CONSOLE_BAUD,
  UART_LINK_MAX_BYTES_PER_DRAIN,
  UART_PART_INBOX_MAX_BYTES,
  UART_PART_MIN_VDD,
  UartPadRouter,
  buildUartLinks,
  defaultUartTxGpio,
  drainBoardPad,
  uartPartPowered,
  uartSupplyPin,
} from '../simulation/esp32sim/uartRoute';
import { uartFrameEdges } from '../simulation/esp32sim/uartPad';

const HZ = 160_000_000; // the rate esp32sim executes at (esp32sim_cpu_hz); the router only needs hz and baud to agree
const BAUD = DEFAULT_CONSOLE_BAUD;

const w = (id: string, a: [string, string], b: [string, string]): TcsWire => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: b[0], pinId: b[1] } });

function project(wires: TcsWire[], kinds: Array<[id: string, kind: string]> = [['gps', 'neo6m-gps']], boardKind = 'esp32-s3'): TcsProject {
  return {
    format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'espidf', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.c', content: '' }] },
    components: kinds.map(([id, kind]) => ({ id, kind, x: 300, y: 0, props: {} })),
    wires,
  } as unknown as TcsProject;
}

const edges = (bytes: number[]) => uartFrameEdges(bytes, BAUD, { hz: HZ });
const ascii = (s: string) => Array.from(s, (c) => c.charCodeAt(0));

describe('default console TX pad', () => {
  it('is the chip U0TXD pad from the board pin table: S3 GPIO43, C3 GPIO21, classic GPIO1', () => {
    expect(defaultUartTxGpio(getBoardDefinition('esp32-s3'))).toBe(43);
    expect(defaultUartTxGpio(getBoardDefinition('esp32-c3'))).toBe(21);
    expect(defaultUartTxGpio(getBoardDefinition('esp32-devkit-v1'))).toBe(1);
  });
  it('is the pad those boards label as UART0 TX, not the second UART header (classic also has TX2 on GPIO17)', () => {
    const classic = getBoardDefinition('esp32-devkit-v1');
    expect(classic.pins.find((p) => p.gpioNumber === 1)?.label).toContain('TX0');
    expect(classic.pins.find((p) => p.gpioNumber === 17)?.label).toContain('TX2');
    expect(classic.pins.filter((p) => p.type === 'uart_tx').length).toBe(2); // the table has two, the default is still U0TXD
  });
  it('is undefined for a kind esp32sim does not run (no engine, no framed console)', () => {
    expect(defaultUartTxGpio(getBoardDefinition('arduino-uno'))).toBeUndefined();
  });
});

describe('links: which part pins are on the pad net', () => {
  it('a UART part whose RX is wired to the TX pad is a link', () => {
    const p = project([w('1', ['b', 'TX'], ['gps', 'RX'])]);
    expect(buildUartLinks(p, 'b', 43)).toEqual([{ boardId: 'b', boardPin: 'TX', gpio: 43, compId: 'gps', compKind: 'neo6m-gps', rxPin: 'RX' }]);
  });
  it('an unwired part, a part wired to another pad, and a non-UART part are not links', () => {
    expect(buildUartLinks(project([]), 'b', 43)).toEqual([]);
    // the S3 header's RX pad (GPIO44) is not the TX pad
    expect(buildUartLinks(project([w('1', ['b', 'RX'], ['gps', 'RX'])]), 'b', 43)).toEqual([]);
    // an LED on the TX pad is not a UART part
    expect(buildUartLinks(project([w('1', ['b', 'TX'], ['led', 'A'])], [['led', 'led-red']]), 'b', 43)).toEqual([]);
  });
  it('a pad that is not on the board is not a link target', () => {
    expect(buildUartLinks(project([w('1', ['b', 'TX'], ['gps', 'RX'])]), 'b', 7)).toEqual([]);
  });
  it('several parts on the same pad are all links (a shared TX line, like a real bus)', () => {
    const p = project([w('1', ['b', 'TX'], ['gps', 'RX']), w('2', ['b', 'TX'], ['mod', 'RXD'])], [['gps', 'neo6m-gps'], ['mod', 'sim800l-gsm']]);
    expect(buildUartLinks(p, 'b', 43).map((l) => l.compId).sort()).toEqual(['gps', 'mod']);
  });
});

describe('delivery: pad edges -> decoded bytes -> the part', () => {
  it('delivers the console bytes to the wired part, and taking clears them', () => {
    const r = new UartPadRouter();
    r.sync(project([w('1', ['b', 'TX'], ['gps', 'RX'])]), 'b', 43);
    const out = r.drain('b', edges(ascii('$GPGGA,123519\r\n')), HZ, BAUD);
    expect(out).toHaveLength(1);
    expect(out[0].link.compId).toBe('gps');
    expect(out[0].dropped).toBe(0);
    expect(out[0].framingErrors).toBe(0);
    expect(r.inbox('gps')?.text).toBe('$GPGGA,123519\r\n');
    expect(r.take('gps')).toEqual(ascii('$GPGGA,123519\r\n'));
    expect(r.inbox('gps')?.bytes).toBe(0);
  });
  it('an unpowered part receives nothing (and an unwired part has no inbox at all)', () => {
    const r = new UartPadRouter({ powered: (id) => id !== 'gps' });
    r.sync(project([w('1', ['b', 'TX'], ['gps', 'RX'])]), 'b', 43);
    expect(r.drain('b', edges(ascii('AT\r\n')), HZ, BAUD)).toEqual([]);
    expect(r.inbox('gps')).toBeUndefined();
  });
  it('a frame split across two drains decodes once and correctly (the stream is cut at an idle gap, not per drain)', () => {
    const r = new UartPadRouter();
    r.sync(project([w('1', ['b', 'TX'], ['gps', 'RX'])]), 'b', 43);
    const all = edges(ascii('HELLO'));
    const half = Math.floor(all.length / 2);
    const now = all[all.length - 1].cycle + 11 * Math.round(HZ / BAUD); // the line has idled for a whole frame
    r.drain('b', all.slice(0, half), HZ, BAUD, all[half - 1].cycle + 1); // mid-frame, line not idle: nothing decodes yet
    expect(r.inbox('gps')).toBeUndefined();
    expect(r.pending('b').edges).toBeGreaterThan(0);
    r.drain('b', all.slice(half), HZ, BAUD, now);
    expect(r.inbox('gps')?.text).toBe('HELLO');
    expect(r.pending('b').edges).toBe(0);
  });
  it('a tail frame is held until the line idles for a whole frame, then decoded once', () => {
    const r = new UartPadRouter();
    r.sync(project([w('1', ['b', 'TX'], ['gps', 'RX'])]), 'b', 43);
    const all = edges(ascii('AT'));
    const bit = Math.round(HZ / BAUD);
    r.drain('b', all, HZ, BAUD, all[all.length - 1].cycle + bit); // less than one idle frame since the last edge
    expect(r.inbox('gps')).toBeUndefined();
    r.drain('b', [], HZ, BAUD, all[all.length - 1].cycle + 11 * bit);
    expect(r.inbox('gps')?.text).toBe('AT');
  });
  it('decoding at the wrong baud does not reproduce the text (the pad timing is what carries the bytes)', () => {
    const r = new UartPadRouter();
    r.sync(project([w('1', ['b', 'TX'], ['gps', 'RX'])]), 'b', 43);
    r.drain('b', edges(ascii('HELLO')), HZ, BAUD / 2);
    expect(r.inbox('gps')?.text).not.toBe('HELLO');
  });
  it('bounds one drain per link and reports the loss', () => {
    const r = new UartPadRouter();
    r.sync(project([w('1', ['b', 'TX'], ['gps', 'RX'])]), 'b', 43);
    const many = new Array(UART_LINK_MAX_BYTES_PER_DRAIN + 100).fill(0x55);
    const out = r.drain('b', edges(many), HZ, BAUD);
    expect(out[0].bytes.length).toBe(UART_LINK_MAX_BYTES_PER_DRAIN);
    expect(out[0].dropped).toBe(100);
  });
  it('bounds a part inbox, drops the oldest bytes and counts them', () => {
    const r = new UartPadRouter();
    r.sync(project([w('1', ['b', 'TX'], ['gps', 'RX'])]), 'b', 43);
    r.drain('b', edges(new Array(UART_PART_INBOX_MAX_BYTES).fill(0x41)), HZ, BAUD); // 'A' fills the inbox
    r.drain('b', edges(ascii('BCD')), HZ, BAUD);
    const box = r.inbox('gps')!;
    expect(box.bytes).toBe(UART_PART_INBOX_MAX_BYTES);
    expect(box.overflow).toBe(3);
    expect(box.text.endsWith('BCD')).toBe(true);
    expect(box.text.startsWith('A')).toBe(true);
  });
  it('a rewire (new project object, wire gone) stops delivery on the next sync', () => {
    const r = new UartPadRouter();
    r.sync(project([w('1', ['b', 'TX'], ['gps', 'RX'])]), 'b', 43);
    r.drain('b', edges(ascii('one')), HZ, BAUD);
    r.sync(project([]), 'b', 43);
    expect(r.drain('b', edges(ascii('two')), HZ, BAUD)).toEqual([]);
    expect(r.inbox('gps')?.text).toBe('one');
  });
  it('a nonsense clock or baud delivers nothing instead of throwing', () => {
    const r = new UartPadRouter();
    r.sync(project([w('1', ['b', 'TX'], ['gps', 'RX'])]), 'b', 43);
    expect(r.drain('b', edges(ascii('x')), 0, BAUD)).toEqual([]);
    expect(r.drain('b', edges(ascii('x')), HZ, Number.NaN)).toEqual([]);
    expect(r.drain('b', [], HZ, BAUD)).toEqual([]);
  });
});

describe('one board turn (the glue the engine calls every step)', () => {
  const fake = (over: { pad?: { gpio: number; baud: number; hz: number } | null; edges?: Array<{ cycle: number; level: number }>; now?: number } = {}) => {
    let taken: Array<{ cycle: number; level: number }> = [];
    const runner = {
      taken: () => taken,
      uartPad: () => (over.pad === undefined ? { gpio: 43, baud: BAUD, hz: HZ } : over.pad),
      takeUartPadEdges: () => { const e = taken; taken = []; return e; },
      getDebugSnapshot: () => ({ cycles: over.now ?? 1_000_000 }),
    };
    if (over.edges) taken = over.edges;
    return runner;
  };
  it('takes the edges, decodes them and reports what it delivered', () => {
    const r = new UartPadRouter();
    const out = drainBoardPad(r, project([w('1', ['b', 'TX'], ['gps', 'RX'])]), 'b', fake({ edges: edges(ascii('OK')) }));
    expect(out?.gpio).toBe(43);
    expect(out?.baud).toBe(BAUD);
    expect(out?.deliveries).toHaveLength(1);
    expect(r.inbox('gps')?.text).toBe('OK');
  });
  it('takes the edges even when no part is wired, so the runner queue cannot grow behind the pad', () => {
    const r = new UartPadRouter();
    const f = fake({ edges: edges(ascii('OK')) });
    const out = drainBoardPad(r, project([]), 'b', f);
    expect(out?.deliveries).toEqual([]);
    expect(f.taken()).toEqual([]); // taken, not left for the next step
  });
  it('a frame still in flight at the end of the step is held, not decoded as if the line had idled', () => {
    const all = edges(ascii('UU'));
    const secondStart = all.findIndex((e, i) => i > 0 && e.level === 0); // the start bit of the second frame
    const partial = all.slice(0, secondStart); // ends on the first frame's stop bit, with the line not yet idle
    expect(partial[partial.length - 1].level).toBe(1);
    const bit = Math.round(HZ / BAUD);
    const r = new UartPadRouter();
    const out = drainBoardPad(r, project([w('1', ['b', 'TX'], ['gps', 'RX'])]), 'b', fake({ edges: partial, now: partial[partial.length - 1].cycle + bit }));
    expect(out?.deliveries).toEqual([]); // one bit of idle is not an idle frame
    expect(r.pending('b').edges).toBe(partial.length);
    expect(r.inbox('gps')).toBeUndefined();
  });
  it('a board with no pad is not routed at all', () => {
    const r = new UartPadRouter();
    expect(drainBoardPad(r, project([]), 'b', fake({ pad: null }))).toBeNull();
    expect(drainBoardPad(r, project([]), 'b', {})).toBeNull();
  });
});

describe('supply gate', () => {
  const def = (kind: string): ComponentDefinition => getComponentDefinition(kind, []);
  it('the six uart-device parts take their supply on a pin the gate can read', () => {
    for (const kind of ['hc05-bluetooth', 'neo6m-gps', 'sim800l-gsm', 'max485-rs485', 'dfplayer-mp3', 'ftdi232-uart']) {
      expect(uartSupplyPin(def(kind)), kind).toBeTruthy();
    }
  });
  it('the gate opens at the module floor and closes below it', () => {
    expect(uartPartPowered(def('neo6m-gps'), () => UART_PART_MIN_VDD)).toBe(true);
    expect(uartPartPowered(def('neo6m-gps'), () => UART_PART_MIN_VDD - 0.01)).toBe(false);
    expect(uartPartPowered(def('neo6m-gps'), () => 0)).toBe(false); // unwired supply
  });
  it('every one of the six receives the same bytes when wired and powered (routing is per part, not per kind)', () => {
    const kinds = ['hc05-bluetooth', 'neo6m-gps', 'sim800l-gsm', 'max485-rs485', 'dfplayer-mp3', 'ftdi232-uart'];
    const comps = kinds.map((k, i) => [`p${i}`, k] as [string, string]);
    const wires = kinds.map((_, i) => w(`${i}`, ['b', 'TX'], [`p${i}`, getComponentDefinition(kinds[i], []).pins.find((p) => p.type === 'uart_rx')!.id]));
    const r = new UartPadRouter({ powered: () => true });
    r.sync(project(wires, comps), 'b', 43);
    const out = r.drain('b', edges(ascii('OK\r\n')), HZ, BAUD);
    expect(out.map((d) => d.link.compId).sort()).toEqual(kinds.map((_, i) => `p${i}`));
    for (let i = 0; i < kinds.length; i++) expect(r.inbox(`p${i}`)?.text, kinds[i]).toBe('OK\r\n');
  });
});
