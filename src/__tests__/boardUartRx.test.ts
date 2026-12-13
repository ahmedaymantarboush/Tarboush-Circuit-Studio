// Board-to-board UART on the Arduino-mode runtime: bytes a board prints on its console UART TX leave on that board's
// console TX pad, cross the wire, and land in the UART port of the other board whose receive pin is the wired GPIO.
//
// The case that must fail if the delivery is removed is the first one: the receiver's own program reads the sender's
// characters off Serial1. The other two pin the claim to the pin: a port pinned elsewhere, and a wire to a pin no UART
// listens on, must not produce a delivery line for that port.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';
import { DEMO_PROJECTS } from '../services/demoProjects';

const wire = (id: string, a: [string, string], b: [string, string]) => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: b[0], pinId: b[1] } });

function build(c3Firmware: string, c3Pin: string, target: { id: string; kind: string; pin: string } = { id: 'c3', kind: 'esp32-c3', pin: 'GPIO20' }, unoLine = 'PING') {
  const boards = [
    { id: 'uno', boardKind: 'arduino-uno', x: 0, y: 0, activeFileGroupId: 'g1', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] },
    { id: target.id, boardKind: target.kind, x: 400, y: 0, activeFileGroupId: 'g2', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] },
  ];
  const files = {
    g1: [{ name: 'main.ino', content: `void setup(){ Serial.begin(115200); }\nvoid loop(){ Serial.println("${unoLine}"); delay(200); }` }],
    g2: [{ name: 'main.ino', content: c3Firmware }],
  };
  const wires = [wire('w1', ['uno', 'D1'], [target.id, c3Pin]), wire('w2', ['uno', 'GND'], [target.id, 'GND'])];
  return new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'board-uart', activeBoardId: 'uno',
    boards, fileGroups: files, components: [], wires } as any);
}

const uartLines = (e: SimulationEngine) => (e.getProtocolEvents() as any[])
  .filter((x) => x.bus === 'UART')
  .map((x) => `${String(x.summary)} | ${String(x.detail ?? '')}`);

function run(c3Firmware: string, c3Pin: string, steps = 80) {
  const e = build(c3Firmware, c3Pin);
  for (let i = 0; i < steps; i++) e.step(20);
  const logs = e.getSerialLogs() as Record<string, string>;
  return { c3: logs.c3 ?? '', uartLines: uartLines(e) };
}

const readsSerial1 = (pins: string) =>
  `void setup(){ Serial.begin(115200); Serial1.begin(115200${pins}); }\nvoid loop(){ int c = Serial1.read(); if (c >= 0) Serial.println((char)c); delay(200); }`;

describe('board-to-board UART: one board\'s TX pad onto the other board\'s RX pin', () => {
  it('the receiving program reads the sender\'s characters off the UART pinned to the wired pin', () => {
    const r = run(readsSerial1(', SERIAL_8N1, 20, 21'), 'GPIO20');
    // The receiving program printed the sender's characters: nothing else puts them in this board's log.
    expect(r.c3.replace(/[^A-Z]/g, '')).toContain('PING');
    // The line is written from the delivery, and it names the port and the pin the bytes went to.
    const line = r.uartLines.find((l) => l.includes('UART1')) ?? '';
    expect(line).toContain('uno -> c3');
    expect(line).toContain('GPIO20');
    expect(line).toContain('6 characters');
  });

  it('a UART pinned to another pin does not take the bytes, and no line claims it did', () => {
    const r = run(readsSerial1(', SERIAL_8N1, 9, 21'), 'GPIO20');
    // Nothing arrived at the port the firmware pinned, so the program printed nothing at all.
    expect(r.c3.trim()).toBe('');
    for (const l of r.uartLines) expect(l).not.toContain('UART1 RX');
  });

  it('a wire onto a pin no UART listens on delivers nothing and says nothing', () => {
    const r = run(readsSerial1(', SERIAL_8N1, 20, 21'), 'GPIO7');
    expect(r.c3.trim()).toBe('');
    expect(r.uartLines.filter((l) => l.includes('c3'))).toEqual([]);
  });
});

describe('what the line may claim: the count the queue returned, and the paths that deliver nothing', () => {
  const neverDrains = 'void setup(){ Serial.begin(115200); Serial1.begin(115200, SERIAL_8N1, 20, 21); }\nvoid loop(){ delay(200); }';

  it('a queue that fills mid-line reports what it queued, not what it was offered', () => {
    const e = build(neverDrains, 'GPIO20');
    const runner: any = (e as any).runners.get('c3');
    // The queue's own answer, three times: room for all of it, room for half, room for none.
    expect(runner.sendUartRx(1, 'x'.repeat(4093))).toBe(4093);
    expect(runner.sendUartRx(1, 'abcdef')).toBe(3);
    expect(runner.sendUartRx(1, 'z')).toBe(0);
    for (let i = 0; i < 40; i++) e.step(20);
    const lines = uartLines(e);
    // The line reads that answer: a short queue must read as a short delivery, and never as the number offered.
    expect(lines.some((l) => l.includes('UART1 RX short') && l.includes('lost (RX queue full)'))).toBe(true);
    for (const l of lines) expect(l).not.toContain("Queued 6 of 6 characters into c3's UART1");
  });

  it('a non-ASCII line is counted in the unit the queue holds: no loss is invented while there is room', () => {
    const line = 'café سلام';
    const bytes = Buffer.byteLength(line, 'utf8');
    const chars = line.length;
    // The premise: this line is more bytes than characters, which is exactly what a byte count in the line would misread.
    expect(bytes).toBeGreaterThan(chars);

    const empty = build(neverDrains, 'GPIO20', undefined, line);
    for (let i = 0; i < 40; i++) empty.step(20);
    const roomy = uartLines(empty);
    expect(roomy.some((l) => l.includes('UART1 RX'))).toBe(true);
    for (const l of roomy) expect(l).not.toContain('lost');
    // Every full-form line reads the same number twice, in characters.
    for (const l of roomy.filter((x) => /Queued \d+ of \d+ characters/.test(x))) {
      const m = /Queued (\d+) of (\d+) characters/.exec(l)!;
      expect(m[1]).toBe(m[2]);
    }

    const half = build(neverDrains, 'GPIO20', undefined, line);
    const runner: any = (half as any).runners.get('c3');
    runner.sendUartRx(1, 'x'.repeat(4096 - 5)); // five free slots, the line needs more than that
    for (let i = 0; i < 40; i++) half.step(20);
    const shortLine = uartLines(half).find((l) => l.includes('UART1 RX short')) ?? '';
    expect(shortLine).toContain('characters');
    expect(shortLine).toContain('lost (RX queue full)');
    const m = /Queued (\d+) of (\d+) characters/.exec(shortLine);
    expect(m).toBeTruthy();
    expect(Number(m![1])).toBeLessThanOrEqual(5);

    const full = build(neverDrains, 'GPIO20', undefined, line);
    const fullRunner: any = (full as any).runners.get('c3');
    fullRunner.sendUartRx(1, 'x'.repeat(4096));
    for (let i = 0; i < 40; i++) full.step(20);
    expect(uartLines(full).some((l) => l.includes('UART1 RX short') && l.includes('lost (RX queue full)'))).toBe(true);
  });

  it('the pin-level push path: refused, unaccepted, unconfirmed, and never answered', () => {
    const fake = (pushUartRx: any) => ({ step() {}, getPinDrives: () => ({}), getDebugSnapshot: () => ({}), pushUartRx });
    const lineFor = (pushUartRx: any) => {
      const e = build(neverDrains, 'GPIO20');
      (e as any).runners.set('c3', fake(pushUartRx));
      for (let i = 0; i < 40; i++) e.step(20);
      return uartLines(e).filter((l) => l.includes('c3'));
    };
    expect(lineFor(() => false).some((l) => l.includes('not delivered') && l.includes('engine refused the push'))).toBe(true);
    expect(lineFor((g: number, b: number, by: number[], cb: any) => { cb(null); return true; }).some((l) => l.includes('accepted none of them'))).toBe(true);
    expect(lineFor((g: number, b: number, by: number[], cb: any) => { cb('unconfirmed'); return true; }).some((l) => l.includes('not confirmed'))).toBe(true);
    // A push that is handed over and never answered says nothing: silence, not a delivery. Named as a limit in the pack.
    expect(lineFor(() => true)).toEqual([]);
  });

  it('a UART RX pad with no hook on that board says not delivered and names the pin', () => {
    const e = build('void setup(){ Serial.begin(115200); }\nvoid loop(){ delay(200); }', 'D19', { id: 'mega', kind: 'arduino-mega', pin: 'D19' });
    for (let i = 0; i < 40; i++) e.step(20);
    const line = uartLines(e).find((l) => l.includes('D19')) ?? '';
    expect(line).toContain('not delivered');
    expect(line).toContain("no RX path to that pin");
  });
});

describe('the shipped multi-board UART example does what its name says', () => {
  it('the ESP32-C3 console shows the line the Uno printed on the wire', () => {
    const example = DEMO_PROJECTS.find((d) => d.id === 'multiboard-uart');
    expect(example).toBeTruthy();
    const e = new SimulationEngine(JSON.parse(JSON.stringify(example!.project)) as any);
    for (let i = 0; i < 120; i++) e.step(20);
    const logs = e.getSerialLogs() as Record<string, string>;
    expect(logs['c3-rx'] ?? '').toContain('PING from AVR Uno');
  });
});
