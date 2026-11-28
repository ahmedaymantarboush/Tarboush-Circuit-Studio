// VS1838B / TL1838 IR receiver: OUT idles high at VCC and goes low during each burst of a NEC frame the "Hold key" control sends; the
// Arduino-IRremote v3/v4 read path (IrReceiver) decodes the recorded marks and spaces. Sheet: supply 2.7 to 5.5 V (https://uelectronics.com/wp-content/uploads/2017/06/VS1838B-Infrared-Receiver.pdf).
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';
import { wire } from './golden/harness';
import { necFrame } from '../simulation/necIr';
import type { TcsProject } from '../types/circuit';

const uno = { id: 'uno', boardKind: 'arduino-uno', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 9600, libraries: [] };
function build(sketch: string, opts: { vcc?: number; wired?: boolean; code?: string } = {}): TcsProject {
  const w = [wire('g1', ['g', 'GND'], ['ir', 'GND']), wire('v1', ['v', 'OUT'], ['ir', 'VCC']), wire('o1', ['uno', 'D2'], ['ir', 'SIG'])];
  return {
    format: 'tarboush-project', version: 1, exportedAt: '', name: 'ir', boards: [uno], fileGroups: { g: [{ name: 'sketch.ino', content: sketch }] }, activeBoardId: 'uno',
    components: [{ id: 'g', kind: 'power-gnd' }, { id: 'v', kind: 'power-5v', props: { voltage: opts.vcc ?? 5 } }, { id: 'ir', kind: 'ir-receiver', props: { lastNecCode: opts.code ?? '0xFF30CF (1)', held: false } }].map((c: any) => ({ x: 0, y: 0, ...c })),
    wires: opts.wired === false ? w.slice(0, 2) : w,
  } as unknown as TcsProject;
}
const press = (p: TcsProject, held: boolean) => { ((p.components as any[]).find((c) => c.id === 'ir').props as any).held = held; };
const out = (e: SimulationEngine) => e.getTelemetry().nodeVoltages['ir:SIG'] ?? 0;

const V3 = `#include <IRremote.hpp>
void setup() { Serial.begin(115200); IrReceiver.begin(2, ENABLE_LED_FEEDBACK); }
void loop() { if (IrReceiver.decode()) { Serial.print("A:"); Serial.print(IrReceiver.decodedIRData.address, HEX); Serial.print(" C:"); Serial.print(IrReceiver.decodedIRData.command, HEX);
  Serial.print(" R:"); Serial.println((IrReceiver.decodedIRData.flags & IRDATA_FLAGS_IS_REPEAT) ? 1 : 0); IrReceiver.resume(); } }`;
const lines = (e: SimulationEngine) => (e.getSerialLogs().uno ?? '').split(/\r?\n/).filter((l) => /^A:/.test(l));
const run = (e: SimulationEngine, ms: number, dt = 5) => { for (let t = 0; t < ms; t += dt) e.step(dt); };

describe('VS1838B OUT pin', () => {
  it('idles high at VCC and stays high with no key held', () => {
    const e = new SimulationEngine(build(V3));
    run(e, 200);
    expect(out(e)).toBeCloseTo(5, 1);
  });
  it('goes low during the first 9 ms burst of a held key and high in the 4.5 ms header space', () => {
    const p = build(V3);
    const e = new SimulationEngine(p);
    run(e, 50);
    press(p, true);
    e.updateProjectTopology(p);
    e.step(2); // frame starts at the beginning of this step
    expect(out(e)).toBeLessThan(0.5);
    run(e, 9);
    expect(out(e)).toBeCloseTo(5, 1); // 11 ms in: inside the header space (9 to 13.5 ms)
  });
  it('the first burst lasts 9 ms from the start of the press step: low at 8.5 ms, high at 9.5 ms', () => {
    const p = build(V3);
    const e = new SimulationEngine(p);
    run(e, 50); press(p, true); e.updateProjectTopology(p);
    e.step(2); e.step(6.5);
    expect(out(e)).toBeLessThan(0.5);
    e.step(1);
    expect(out(e)).toBeCloseTo(5, 1);
  });
  it('the repeat frame starts exactly 110 ms after the previous frame started, not at the next step after that', () => {
    const p = build(V3);
    const e = new SimulationEngine(p);
    run(e, 49); press(p, true); e.updateProjectTopology(p);
    for (let i = 0; i < 16; i++) e.step(7); // 112 ms after the first frame started: a repeat frame is due since 110
    for (let i = 0; i < 1; i++) e.step(7); // 119 ms: 9 ms into a repeat that started at 110
    expect(out(e)).toBeCloseTo(5, 1);
  });
  it('a supply above the 5.5 V maximum or a receiver with no wire on GND does not drive OUT', () => {
    for (const mode of ['over', 'nognd'] as const) {
      const p = build(V3, { vcc: mode === 'over' ? 6 : 5 });
      if (mode === 'nognd') p.wires = p.wires.filter((w) => w.id !== 'g1');
      const e = new SimulationEngine(p);
      run(e, 50); press(p, true); e.updateProjectTopology(p);
      run(e, 300);
      expect(lines(e), mode).toEqual([]);
    }
  });
  it('a frame that began while the receiver was unpowered is never decoded, later repeat frames are', () => {
    const p = build(V3, { vcc: 2 });
    const e = new SimulationEngine(p);
    run(e, 50); press(p, true); e.updateProjectTopology(p);
    run(e, 30);
    ((p.components as any[]).find((c) => c.id === 'v').props as any).voltage = 5; e.updateProjectTopology(p);
    run(e, 400);
    const l = lines(e);
    expect(l.length).toBeGreaterThan(0);
    expect(l.every((x) => x === 'A:0 C:0 R:1')).toBe(true);
  });
  it('a key held while the selected code is not a valid NEC code sends nothing; picking a valid code then sends a full frame', () => {
    const p = build(V3, { code: 'none' });
    const e = new SimulationEngine(p);
    run(e, 50); press(p, true); e.updateProjectTopology(p); run(e, 200);
    expect(lines(e)).toEqual([]);
    ((p.components as any[]).find((c) => c.id === 'ir').props as any).lastNecCode = '0xFF30CF (1)'; e.updateProjectTopology(p);
    run(e, 200);
    expect(lines(e)[0]).toBe('A:0 C:C R:0');
  });
  it('an unpowered receiver (no VCC, or under the 2.7 V minimum) never drives OUT', () => {
    const p = build(V3, { vcc: 2 });
    const e = new SimulationEngine(p);
    run(e, 50); press(p, true); e.updateProjectTopology(p);
    const seen: number[] = [];
    for (let i = 0; i < 40; i++) { e.step(2); seen.push(out(e)); }
    expect(Math.max(...seen) - Math.min(...seen)).toBeLessThan(0.1); // nothing toggles OUT
    run(e, 300);
    expect(lines(e)).toEqual([]);
  });
  it('an unwired OUT pin reaches no sketch', () => {
    const p = build(V3, { wired: false });
    const e = new SimulationEngine(p);
    run(e, 50); press(p, true); e.updateProjectTopology(p); run(e, 300);
    expect(lines(e)).toEqual([]);
  });
});

describe('IRremote v3/v4 read path', () => {
  it('decodes the frame of the selected key: 0xFF30CF is address 0x00 command 0x0C, printed once', () => {
    const p = build(V3);
    const e = new SimulationEngine(p);
    run(e, 50); press(p, true); e.updateProjectTopology(p); run(e, 90); press(p, false); e.updateProjectTopology(p); run(e, 400);
    const l = lines(e);
    expect(l[0]).toBe('A:0 C:C R:0');
  });
  it('a held key sends a repeat frame every 110 ms that decode() reports with the repeat flag and the same command', () => {
    const p = build(V3);
    const e = new SimulationEngine(p);
    run(e, 50); press(p, true); e.updateProjectTopology(p); run(e, 360); press(p, false); e.updateProjectTopology(p); run(e, 300);
    const l = lines(e);
    expect(l[0]).toBe('A:0 C:C R:0');
    expect(l.slice(1)).toEqual(['A:0 C:C R:1', 'A:0 C:C R:1', 'A:0 C:C R:1']);
  });
  it('decode() is false before the frame has ended plus the 8 ms gap, and no key prints nothing', () => {
    const p = build(V3);
    const e = new SimulationEngine(p);
    run(e, 200);
    expect(lines(e)).toEqual([]);
    press(p, true); e.updateProjectTopology(p); run(e, 60);
    expect(lines(e)).toEqual([]); // frame is about 67 ms long
  });
  it('decode() turns true only after the frame has ended and the 8 ms record gap has passed', () => {
    const total = necFrame(0, 0x0c).reduce((a, b) => a + b, 0) / 1000; // ms
    const p = build(V3);
    const e = new SimulationEngine(p);
    run(e, 50, 1); press(p, true); e.updateProjectTopology(p);
    run(e, Math.floor(total + 6), 1); // step(1) pairs: the frame started one step into the press; 6 ms after its end is inside the gap
    expect(lines(e)).toEqual([]);
    run(e, 6, 1);
    expect(lines(e)).toHaveLength(1);
  });
  it('numberOfBits is 32 on a full frame and 0 on a repeat frame (this model: a repeat frame carries no data bits of its own)', () => {
    const sk = `#include <IRremote.hpp>
void setup() { Serial.begin(115200); IrReceiver.begin(2); }
void loop() { if (IrReceiver.decode()) { Serial.print("N:"); Serial.println(IrReceiver.decodedIRData.numberOfBits); IrReceiver.resume(); } }`;
    const p = build(sk);
    const e = new SimulationEngine(p);
    run(e, 50); press(p, true); e.updateProjectTopology(p); run(e, 400);
    const l = e.getSerialLogs().uno.split(/\r?\n/).filter((x: string) => x.startsWith('N:'));
    expect(l[0]).toBe('N:32');
    expect(l.length).toBeGreaterThan(1);
    expect(l.slice(1).every((x: string) => x === 'N:0')).toBe(true);
  });
  it('decodedIRData.protocol is the NEC constant and numberOfBits 32, flags 0 on a first frame', () => {
    const sk = `#include <IRremote.hpp>
void setup() { Serial.begin(115200); IrReceiver.begin(2); }
void loop() { if (IrReceiver.decode()) { Serial.print("P:"); Serial.print(IrReceiver.decodedIRData.protocol == NEC ? 1 : 0); Serial.print(" N:"); Serial.print(IrReceiver.decodedIRData.numberOfBits);
  Serial.print(" F:"); Serial.print(IrReceiver.decodedIRData.flags); Serial.print(" D:"); Serial.println(IrReceiver.decodedIRData.decodedRawData, HEX); IrReceiver.resume(); } }`;
    const p = build(sk);
    const e = new SimulationEngine(p);
    run(e, 50); press(p, true); e.updateProjectTopology(p); run(e, 90); press(p, false); e.updateProjectTopology(p); run(e, 300);
    expect(e.getSerialLogs().uno).toMatch(/P:1 N:32 F:0 D:F30CFF00/);
  });
  it('after IrReceiver.end() decode() is false', () => {
    const sk = V3.replace('IrReceiver.begin(2, ENABLE_LED_FEEDBACK);', 'IrReceiver.begin(2, ENABLE_LED_FEEDBACK); IrReceiver.end();');
    const p = build(sk);
    const e = new SimulationEngine(p);
    run(e, 50); press(p, true); e.updateProjectTopology(p); run(e, 300);
    expect(lines(e)).toEqual([]);
  });
  it('end() then begin(newPin) listens on the new pin: pin 3 has no receiver, so nothing is decoded', () => {
    const sk = V3.replace('IrReceiver.begin(2, ENABLE_LED_FEEDBACK);', 'IrReceiver.begin(2, ENABLE_LED_FEEDBACK); IrReceiver.end(); IrReceiver.begin(3, ENABLE_LED_FEEDBACK);');
    const p = build(sk);
    const e = new SimulationEngine(p);
    run(e, 50); press(p, true); e.updateProjectTopology(p); run(e, 300);
    expect(lines(e)).toEqual([]);
  });
  it('supply bounds: 2.6 V is below the 2.7 V minimum and decodes nothing, 2.7 V and 5.5 V decode', () => {
    for (const [vcc, ok] of [[2.6, false], [2.7, true], [5.5, true]] as const) {
      const p = build(V3, { vcc });
      const e = new SimulationEngine(p);
      run(e, 50); press(p, true); e.updateProjectTopology(p); run(e, 300);
      expect(lines(e).length > 0, String(vcc)).toBe(ok);
    }
  });
  it('a sketch that never calls resume() sees the same frame again and no next one', () => {
    const sk = V3.replace('IrReceiver.resume();', '');
    const p = build(sk);
    const e = new SimulationEngine(p);
    run(e, 50); press(p, true); e.updateProjectTopology(p); run(e, 400);
    const l = lines(e);
    expect(l.length).toBeGreaterThan(3);
    expect(new Set(l).size).toBe(1);
  });
  it('another selected key gives its own command: 0xFFA25D is command 0x45', () => {
    const p = build(V3, { code: '0xFFA25D (POWER)' });
    const e = new SimulationEngine(p);
    run(e, 50); press(p, true); e.updateProjectTopology(p); run(e, 90); press(p, false); e.updateProjectTopology(p); run(e, 300);
    expect(lines(e)[0]).toBe('A:0 C:45 R:0');
  });
});
