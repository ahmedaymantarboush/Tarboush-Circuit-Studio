// Relay modules: the coil follows the MCU pin (relay-1ch, relay-2ch per channel), the contact connects COM to NO when energized.
// Expected voltages are plain resistor-divider maths on a 5 V supply through the closed contact.
import { describe, expect, it } from 'vitest';
import { DEMO_PROJECTS } from '../services/demoProjects';
import { normalizeTcsProject } from '../services/exportService';
import { circuit, run, wire } from './golden/harness';
import { SimulationEngine } from '../simulation/simulationEngine';

const sample = () => normalizeTcsProject(JSON.parse(JSON.stringify(DEMO_PROJECTS.find((d) => d.id === 'avr-uno-lcd-servo')!.project))).project;
/** relay on VCC=5V, GND, IN pins on D7 (and D8 for IN2); COM at 5 V, NO to a 1k resistor to GND. Returns NO node voltages. */
const build = (kind: 'relay-1ch' | 'relay-2ch', code: string, props: Record<string, unknown> = {}, noVcc = false) => {
  const p = sample();
  p.components = p.components.filter((c) => c.id !== 'lcd1' && c.id !== 'srv1');
  p.wires = p.wires.filter((w) => !['lcd1', 'srv1'].includes(w.from.nodeId) && !['lcd1', 'srv1'].includes(w.to.nodeId));
  const b = p.boards[0].id;
  const w = (id: string, a: [string, string], c: [string, string]) => p.wires.push({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: c[0], pinId: c[1] } } as never);
  p.components.push({ id: 'ry', kind, x: 0, y: 0, props } as never);
  const chans = kind === 'relay-2ch' ? [1, 2] : [0];
  if (!noVcc) w('v', [b, '5V'], ['ry', 'VCC']);
  w('g', [b, 'GND'], ['ry', 'GND']);
  chans.forEach((n, i) => {
    const s = n === 0 ? '' : String(n);
    p.components.push({ id: `r${i}`, kind: 'resistor', x: 0, y: 0, props: { resistance: 1000 } } as never);
    w(`in${i}`, [b, i === 0 ? 'D7' : 'D8'], ['ry', n === 0 ? 'IN' : `IN${n}`]);
    w(`c${i}`, [b, '5V'], ['ry', `COM${s}`]);
    w(`n${i}`, ['ry', `NO${s}`], [`r${i}`, 'A']);
    w(`gr${i}`, [`r${i}`, 'B'], [b, 'GND']);
  });
  p.fileGroups[p.boards[0].activeFileGroupId!] = [{ name: 'sketch.ino', content: code }] as never;
  const e = new SimulationEngine(p);
  for (let i = 0; i < 20; i++) e.step(50);
  const v = (i: number) => ((e as any).latestTelemetry.nodeVoltages[`ry:NO${chans[i] === 0 ? '' : chans[i]}`] ?? NaN) as number;
  return { v, e };
};
const SK = (a: string) => `void setup(){ pinMode(7, OUTPUT); pinMode(8, OUTPUT); ${a} } void loop(){}`;

describe('relay modules', () => {
  it('relay-1ch: IN high closes COM to NO (5 V across the 1k load), IN low leaves NO floating at 0 V', () => {
    expect(build('relay-1ch', SK('digitalWrite(7, HIGH);')).v(0)).toBeGreaterThan(4.9);
    expect(build('relay-1ch', SK('digitalWrite(7, LOW);')).v(0)).toBeLessThan(0.1);
  });
  it('relay-2ch: each channel follows its own input', () => {
    const a = build('relay-2ch', SK('digitalWrite(7, HIGH); digitalWrite(8, LOW);'));
    expect(a.v(0)).toBeGreaterThan(4.9);
    expect(a.v(1)).toBeLessThan(0.1);
    const b = build('relay-2ch', SK('digitalWrite(7, LOW); digitalWrite(8, HIGH);'));
    expect(b.v(0)).toBeLessThan(0.1);
    expect(b.v(1)).toBeGreaterThan(4.9);
  });
  it('relay-1ch and relay-2ch: nothing on VCC means the coil is not energized even with the input high', () => {
    expect(build('relay-1ch', SK('digitalWrite(7, HIGH);'), {}, true).v(0)).toBeLessThan(0.1);
    const b = build('relay-2ch', SK('digitalWrite(7, HIGH); digitalWrite(8, HIGH);'), {}, true);
    expect(b.v(0)).toBeLessThan(0.1);
    expect(b.v(1)).toBeLessThan(0.1);
  });
  it('activeLow inverts both channels: IN low closes the contact', () => {
    const a = build('relay-2ch', SK('digitalWrite(7, LOW); digitalWrite(8, HIGH);'), { activeLow: true });
    expect(a.v(0)).toBeGreaterThan(4.9);
    expect(a.v(1)).toBeLessThan(0.1);
  });
  it('relay-2ch reports energized per channel', () => {
    const { e } = build('relay-2ch', SK('digitalWrite(7, HIGH); digitalWrite(8, LOW);'));
    const st = (e as any).latestTelemetry.componentStates.ry;
    expect(st.energized1).toBe(true);
    expect(st.energized2).toBe(false);
  });
  it('relay-2ch aggregate energized flag is true when either channel is on and false when both are off', () => {
    const flag = (code: string) => (build('relay-2ch', code).e as any).latestTelemetry.componentStates.ry.energized;
    expect(flag(SK('digitalWrite(7, HIGH); digitalWrite(8, LOW);'))).toBe(true);
    expect(flag(SK('digitalWrite(7, LOW); digitalWrite(8, HIGH);'))).toBe(true);
    expect(flag(SK('digitalWrite(7, LOW); digitalWrite(8, LOW);'))).toBe(false);
  });
});

describe('relay input not on an MCU pin (silent-open guard)', () => {
  const rig = (inFrom: [string, string]) => run(circuit([{ id: 'v', kind: 'power-5v', props: { voltage: 5 } }, { id: 'g', kind: 'power-gnd' }, { id: 'ry', kind: 'relay-1ch' }, { id: 'rl', kind: 'resistor', props: { resistance: 1000 } }], [
    wire('1', ['v', 'OUT'], ['ry', 'VCC']), wire('2', ['g', 'GND'], ['ry', 'GND']), wire('3', inFrom, ['ry', 'IN']),
    wire('4', ['v', 'OUT'], ['ry', 'COM']), wire('5', ['ry', 'NO'], ['rl', 'A']), wire('6', ['rl', 'B'], ['g', 'GND'])]), 5).tel;
  it('IN wired to a 5 V source warns that the coil cannot follow it, and the contact stays open', () => {
    const t = rig(['v', 'OUT']);
    expect(t.faults?.some((f) => f.id === 'relay-in-no-mcu-ry' && f.severity === 'warning')).toBe(true);
    expect(t.nodeVoltages['ry:NO']).toBeLessThan(0.1);
  });
  it('IN wired to an MCU pin raises no such warning', () => {
    const { e } = build('relay-1ch', SK('digitalWrite(7, HIGH);'));
    const f = ((e as any).latestTelemetry.faults ?? []) as { id: string }[];
    expect(f.some((x) => x.id.startsWith('relay-in-no-mcu'))).toBe(false);
  });
});
