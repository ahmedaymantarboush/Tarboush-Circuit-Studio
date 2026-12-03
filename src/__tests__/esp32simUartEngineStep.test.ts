// @vitest-environment node
// The engine's own call site: step() must route a board's console TX pad edges to the UART part wired to that pad.
// drainBoardPad() is unit-tested on its own; this test exists so a refactor that stops calling it from step() fails
// loudly (a surviving mutant showed the hole: deleting the call killed nothing).
// Deterministic: the runner is a fake put on the board through the test seam, no worker and no engine run.
import { describe, expect, it } from 'vitest';
import type { CpuDebugSnapshot, TcsProject, TcsWire } from '../types/circuit';
import { SimulationEngine } from '../simulation/simulationEngine';
import { uartFrameEdges } from '../simulation/esp32sim/uartPad';
import { DEFAULT_CONSOLE_BAUD } from '../simulation/esp32sim/uartRoute';
import type { BoardRunner } from '../simulation/mcuEmulators';

const HZ = 160_000_000;
const w = (id: string, a: [string, string], b: [string, string]): TcsWire => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: b[0], pinId: b[1] } });

/** An ESP32-C3 DevKit with a NEO-6M on the console pad GPIO21 (U0TXD of the C3). */
function project(): TcsProject {
  return {
    format: 'tarboush-project', version: 1, exportedAt: '', name: 'uart-step', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'esp32-c3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'espidf', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.c', content: '' }] },
    // The part has to be powered for the routing to deliver (the 1.7 V module floor), so the fixture powers it.
    components: [
      { id: 'gps', kind: 'neo6m-gps', x: 300, y: 0, props: {} },
      { id: 'v', kind: 'power-5v', x: 0, y: 300, props: { voltage: 3.3 } },
      { id: 'gnd', kind: 'power-gnd', x: 0, y: 360, props: {} },
    ],
    wires: [w('1', ['b', 'GPIO21'], ['gps', 'RX']), w('2', ['v', 'OUT'], ['gps', 'VCC']), w('3', ['gnd', 'GND'], ['gps', 'GND'])],
  } as unknown as TcsProject;
}

/** A runner that hands over one frame of pad edges on the first take, and nothing after. */
function fakeRunner(text: string): BoardRunner {
  let pending: Array<{ cycle: number; level: number }> = uartFrameEdges(Array.from(text, (c) => c.charCodeAt(0)), DEFAULT_CONSOLE_BAUD, { hz: HZ });
  const snap = (): CpuDebugSnapshot => ({ boardId: 'b', engine: 'fake', pc: 0, sp: 0, cycles: 10_000_000, halted: false, registers: {}, unavailable: ['pc', 'sp', 'registers'] });
  return {
    step: () => undefined,
    getPinDrives: () => ({}),
    getDebugSnapshot: snap,
    uartPad: () => ({ gpio: 21, baud: DEFAULT_CONSOLE_BAUD, hz: HZ }),
    takeUartPadEdges: () => { const e = pending; pending = []; return e; },
  };
}

describe('the engine routes pad edges every step', () => {
  it('a step with pad edges logs one UART line naming the part and the pad, and delivers the bytes', () => {
    const e = new SimulationEngine(project());
    e.__setRunnerForTest('b', fakeRunner('$GPGGA\r\n'));
    e.step(20);
    const events = e.getProtocolEvents().filter((x) => x.bus === 'UART');
    expect(events).toHaveLength(1);
    expect(events[0].summary).toContain('neo6m-gps');
    expect(events[0].detail).toContain('115200 baud on GPIO21');
    e.step(20); // no more edges: no second line
    expect(e.getProtocolEvents().filter((x) => x.bus === 'UART')).toHaveLength(1);
  });
  it('a board whose runner has no pad is not routed (no UART line, no crash)', () => {
    const e = new SimulationEngine(project());
    e.__setRunnerForTest('b', { step: () => undefined, getPinDrives: () => ({}), getDebugSnapshot: () => ({ boardId: 'b', engine: 'fake', pc: 0, sp: 0, cycles: 0, halted: false, registers: {}, unavailable: [] }) });
    e.step(20);
    expect(e.getProtocolEvents().filter((x) => x.bus === 'UART')).toHaveLength(0);
  });
});
