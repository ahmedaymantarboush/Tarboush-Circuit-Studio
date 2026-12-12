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

function run(c3Firmware: string, c3Pin: string, steps = 80) {
  const boards = [
    { id: 'uno', boardKind: 'arduino-uno', x: 0, y: 0, activeFileGroupId: 'g1', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] },
    { id: 'c3', boardKind: 'esp32-c3', x: 400, y: 0, activeFileGroupId: 'g2', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] },
  ];
  const files = {
    g1: [{ name: 'main.ino', content: 'void setup(){ Serial.begin(115200); }\nvoid loop(){ Serial.println("PING"); delay(200); }' }],
    g2: [{ name: 'main.ino', content: c3Firmware }],
  };
  const wires = [wire('w1', ['uno', 'D1'], ['c3', c3Pin]), wire('w2', ['uno', 'GND'], ['c3', 'GND'])];
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'board-uart', activeBoardId: 'uno',
    boards, fileGroups: files, components: [], wires } as any);
  for (let i = 0; i < steps; i++) e.step(20);
  const logs = e.getSerialLogs() as Record<string, string>;
  const uartLines = (e.getProtocolEvents() as any[])
    .filter((x) => x.bus === 'UART')
    .map((x) => `${String(x.summary)} | ${String(x.detail ?? '')}`);
  return { c3: logs.c3 ?? '', uartLines };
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
    expect(line).toContain('6 bytes');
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
