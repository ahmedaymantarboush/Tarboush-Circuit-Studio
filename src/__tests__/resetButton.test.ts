// pushbutton-reset: pressed, it resets the board whose RST / RESET / EN pin it is wired to (rising edge), and it electrically joins its two pins.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';
import { getBoardDefinition } from '../catalog/mcuCatalog';
import { COMPONENT_CATALOG } from '../catalog/componentCatalog';
import { circuit, run, wire } from './golden/harness';

const project = (boardKind: string, pin: string, wired = true) => ({
  format: 'tarboush-project', version: 1, exportedAt: '', name: 'reset', activeBoardId: 'b',
  boards: [{ id: 'b', boardKind, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
  fileGroups: { g: [{ name: 'main.ino', content: 'void setup(){ Serial.begin(9600); Serial.println("BOOT"); }\nvoid loop(){ delay(1000); }' }] },
  components: [{ id: 'rb', kind: 'pushbutton-reset', x: 0, y: 0, props: { pressed: false } }],
  wires: wired ? [{ id: 'w1', from: { nodeId: 'rb', pinId: 'A' }, to: { nodeId: 'b', pinId: pin } }, { id: 'w2', from: { nodeId: 'rb', pinId: 'B' }, to: { nodeId: 'b', pinId: 'GND' } }] : [],
}) as any;
const logOf = (e: SimulationEngine) => ((Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? ''));
const boots = (s: string) => (s.match(/BOOT/g) ?? []).length;
const press = (p: any, pressed: boolean) => { p.components[0].props = { pressed }; };

describe('pushbutton-reset', () => {
  it('catalog: pins A (RST) and B (GND), the pushbutton behaviour, and the CTS PTS125 12 V / 50 mA rating', () => {
    const d = COMPONENT_CATALOG.find((c) => c.kind === 'pushbutton-reset')!;
    expect(d.pins.map((p) => `${p.id}:${p.label}`)).toEqual(['A:RST', 'B:GND']);
    expect(d.behavior).toBe('pushbutton');
    expect(d.partNumber).toBe('SW-RESET-PTS125');
    expect(d.datasheetUrl).toBe('https://www.farnell.com/datasheets/3743015.pdf');
    expect(d.specs).toMatchObject({ Rating: '50 mA @ 12 VDC' });
  });
  it.each([['arduino-uno', 'RESET'], ['esp32-s3-n16r8', 'RST']])('%s: pressing the button wired to %s resets the board once per press', (kind, pin) => {
    const p = project(kind, pin);
    const e = new SimulationEngine(p);
    for (let i = 0; i < 5; i++) e.step(20);
    expect(boots(logOf(e))).toBe(1);
    press(p, true);
    for (let i = 0; i < 5; i++) e.step(20);
    expect(logOf(e)).toContain('--- RESET ---');
    expect(boots(logOf(e))).toBe(2);
    for (let i = 0; i < 5; i++) e.step(20); // still held: no second reset
    expect(boots(logOf(e))).toBe(2);
    press(p, false);
    for (let i = 0; i < 3; i++) e.step(20);
    press(p, true);
    for (let i = 0; i < 3; i++) e.step(20);
    expect(boots(logOf(e))).toBe(3);
  });
  it('wired to a pin that is not RST / RESET / EN (D2), or not wired at all, it does not reset the board', () => {
    for (const p of [project('arduino-uno', 'D2'), project('arduino-uno', 'RESET', false)]) {
      const e = new SimulationEngine(p);
      for (let i = 0; i < 3; i++) e.step(20);
      press(p, true);
      for (let i = 0; i < 5; i++) e.step(20);
      expect(logOf(e)).not.toContain('--- RESET ---');
      expect(boots(logOf(e))).toBe(1);
    }
  });
  it('electrically a closed contact: pressed joins RST to GND (0 V on a 10 k pull-up to 5 V), released leaves it at 5 V', () => {
    const at = (pressed: boolean) => {
      const comps = [{ id: 'g', kind: 'power-gnd' }, { id: 'v', kind: 'power-5v', props: { voltage: 5 } }, { id: 'r', kind: 'resistor', props: { resistance: 10000 } }, { id: 'rb', kind: 'pushbutton-reset', props: { pressed } }];
      const ws = [wire('1', ['v', 'OUT'], ['r', 'A']), wire('2', ['r', 'B'], ['rb', 'A']), wire('3', ['rb', 'B'], ['g', 'GND'])];
      return (run(circuit(comps as never, ws), 2).tel as any).nodeVoltages['rb:A'] as number;
    };
    expect(at(true)).toBeLessThan(0.01);
    expect(at(false)).toBeCloseTo(5, 2);
  });
  it('a board with an EN pin (esp32-devkit-v1) resets when the button is wired to EN', () => {
    expect(getBoardDefinition('esp32-devkit-v1').pins.some((x) => x.id === 'EN')).toBe(true);
    const p = project('esp32-devkit-v1', 'EN');
    const e = new SimulationEngine(p);
    for (let i = 0; i < 5; i++) e.step(20);
    press(p, true);
    for (let i = 0; i < 5; i++) e.step(20);
    expect(boots(logOf(e))).toBe(2);
  });
  it('wire drawn from the board pin to the button (to-side is the button) still resets', () => {
    const p = project('arduino-uno', 'RESET');
    p.wires[0] = { id: 'w1', from: { nodeId: 'b', pinId: 'RESET' }, to: { nodeId: 'rb', pinId: 'A' } };
    const e = new SimulationEngine(p);
    for (let i = 0; i < 5; i++) e.step(20);
    press(p, true);
    for (let i = 0; i < 5; i++) e.step(20);
    expect(boots(logOf(e))).toBe(2);
  });
  it('a plain pushbutton wired to RESET does not reset the board (known limit)', () => {
    const p = project('arduino-uno', 'RESET');
    p.components[0].kind = 'pushbutton';
    const e = new SimulationEngine(p);
    for (let i = 0; i < 5; i++) e.step(20);
    p.components[0].props = { pressed: true };
    for (let i = 0; i < 5; i++) e.step(20);
    expect(logOf(e)).not.toContain('--- RESET ---');
    expect(boots(logOf(e))).toBe(1);
  });
  it('known gap, pinned: the AI-Thinker ESP32-CAM catalog board has no RST, RESET or EN pin, so a reset button cannot be wired to it', () => {
    expect(getBoardDefinition('esp32-cam').pins.some((p) => ['RST', 'RESET', 'EN'].includes(p.id))).toBe(false);
  });
});
