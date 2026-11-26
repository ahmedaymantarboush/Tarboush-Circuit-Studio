// Relay modules: the coil follows the MCU pin (relay-1ch, relay-2ch per channel), the contact connects COM to NO when energized.
// Expected voltages are plain resistor-divider maths on a 5 V supply through the closed contact.
import { describe, expect, it } from 'vitest';
import { DEMO_PROJECTS } from '../services/demoProjects';
import { normalizeTcsProject } from '../services/exportService';
import { circuit, run, wire } from './golden/harness';
import { SimulationEngine } from '../simulation/simulationEngine';

const sample = () => normalizeTcsProject(JSON.parse(JSON.stringify(DEMO_PROJECTS.find((d) => d.id === 'avr-uno-lcd-servo')!.project))).project;
/** relay on VCC=5V, GND, IN pins on D7 (and D8 for IN2); COM at 5 V, NO to a 1k resistor to GND. Returns NO node voltages. */
const build = (kind: 'relay-1ch' | 'relay-2ch', code: string, props: Record<string, unknown> = {}, noVcc = false, inPin?: string, extra?: (w: (id: string, a: [string, string], c: [string, string]) => void, board: string, p: any) => void) => {
  const p = sample();
  p.components = p.components.filter((c) => c.id !== 'lcd1' && c.id !== 'srv1');
  p.wires = p.wires.filter((w) => !['lcd1', 'srv1'].includes(w.from.nodeId) && !['lcd1', 'srv1'].includes(w.to.nodeId));
  const b = p.boards[0].id;
  const w = (id: string, a: [string, string], c: [string, string]) => p.wires.push({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: c[0], pinId: c[1] } } as never);
  p.components.push({ id: 'ry', kind, x: 0, y: 0, props } as never);
  const chans = kind === 'relay-2ch' ? [1, 2] : [0];
  if (!noVcc) w('v', [b, '5V'], ['ry', 'VCC']);
  w('g', [b, 'GND'], ['ry', 'GND']);
  extra?.(w, b, p);
  chans.forEach((n, i) => {
    const s = n === 0 ? '' : String(n);
    p.components.push({ id: `r${i}`, kind: 'resistor', x: 0, y: 0, props: { resistance: 1000 } } as never);
    w(`in${i}`, [b, inPin ?? (i === 0 ? 'D7' : 'D8')], ['ry', n === 0 ? 'IN' : `IN${n}`]);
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

describe('active-low relay: which IN nets follow the solved voltage', () => {
  const ids = (e: any) => (e.latestTelemetry.faults ?? []).map((f: any) => f.id as string);
  it('IN on a board signal pin keeps the digital rule: low closes, high opens, and no threshold notice is raised', () => {
    const lo = build('relay-1ch', SK('digitalWrite(7, LOW);'), { activeLow: true });
    const hi = build('relay-1ch', SK('digitalWrite(7, HIGH);'), { activeLow: true });
    expect(lo.v(0)).toBeGreaterThan(4.9);
    expect(hi.v(0)).toBeLessThan(0.1);
    expect(ids(lo.e).filter((i: string) => i.startsWith('relay-in-'))).toEqual([]);
  });
  it('a board signal pin left as INPUT, never configured, or INPUT_PULLUP gives off: the optocoupler LED has no current path', () => {
    const act = { activeLow: true };
    expect(build('relay-1ch', 'void setup(){ pinMode(7, INPUT); } void loop(){}', act).v(0)).toBeLessThan(0.1);
    expect(build('relay-1ch', 'void setup(){} void loop(){}', act).v(0)).toBeLessThan(0.1);
    expect(build('relay-1ch', 'void setup(){ pinMode(7, INPUT_PULLUP); } void loop(){}', act).v(0)).toBeLessThan(0.1);
  });
  it('relay-2ch active-low: a driven-low channel is on while the unconfigured channel beside it is off', () => {
    const a = build('relay-2ch', 'void setup(){ pinMode(7, OUTPUT); digitalWrite(7, LOW); } void loop(){}', { activeLow: true });
    expect(a.v(0)).toBeGreaterThan(4.9);
    expect(a.v(1)).toBeLessThan(0.1);
  });
  it('a PWM pin on IN follows the solved voltage: a 2.5 V average is off, a 0.4 V average is on', () => {
    const pwm = (duty: number) => build('relay-1ch', `void setup(){ pinMode(9, OUTPUT); analogWrite(9, ${duty}); } void loop(){}`, { activeLow: true }, false, 'D9').v(0);
    expect(pwm(128)).toBeLessThan(0.1);
    expect(pwm(20)).toBeGreaterThan(4.9);
  });
  it('the default high-trigger mode on an unconfigured pin stays off', () => {
    expect(build('relay-1ch', 'void setup(){} void loop(){}').v(0)).toBeLessThan(0.1);
  });
  it('IN on a board pin that is INPUT and also wired straight to GND (a closed switch or jumper) is on: the solved voltage is 0 V', () => {
    const r = build('relay-1ch', 'void setup(){ pinMode(7, INPUT); } void loop(){}', { activeLow: true }, false, undefined, (w, b) => w('jg', [b, 'D7'], [b, 'GND']));
    expect(r.v(0)).toBeGreaterThan(4.9);
  });
  it('IN on a board pin that is INPUT and wired to GND through a 1 kohm resistor is on (IF about 1.8 mA)', () => {
    const r = build('relay-1ch', 'void setup(){ pinMode(7, INPUT); } void loop(){}', { activeLow: true }, false, undefined, (w, b, p) => {
      p.components.push({ id: 'rg', kind: 'resistor', x: 0, y: 0, props: { resistance: 1000 } });
      w('jr', [b, 'D7'], ['rg', 'A']); w('jr2', ['rg', 'B'], [b, 'GND']);
    });
    expect(r.v(0)).toBeGreaterThan(4.9);
  });
  it('IN on a board pin that is INPUT and also wired to the board 5V pin is off: the solved voltage is 5 V, the digital rule alone would say on', () => {
    const r = build('relay-1ch', 'void setup(){ pinMode(7, INPUT); } void loop(){}', { activeLow: true }, false, undefined, (w, b) => w('j5', [b, 'D7'], [b, '5V']));
    expect(r.v(0)).toBeLessThan(0.1);
  });
  it('IN on an INPUT board pin and a PWM pin shorted together keeps the output rule off: D7 undriven, D9 at 2.5 V average is off', () => {
    const r = build('relay-1ch', 'void setup(){ pinMode(7, INPUT); pinMode(9, OUTPUT); analogWrite(9, 128); } void loop(){}', { activeLow: true }, false, undefined, (w, b) => w('jx', [b, 'D7'], [b, 'D9']));
    expect(r.v(0)).toBeLessThan(0.1);
  });
  it('IN on a driven-low output pin and a shorted PWM pin takes the digital output rule: on', () => {
    const r = build('relay-1ch', 'void setup(){ pinMode(7, OUTPUT); digitalWrite(7, LOW); pinMode(9, OUTPUT); analogWrite(9, 128); } void loop(){}', { activeLow: true }, false, undefined, (w, b) => w('jx', [b, 'D7'], [b, 'D9']));
    expect(r.v(0)).toBeGreaterThan(4.9);
  });
  it('IN on the board 5V pin follows the solved voltage: off', () => {
    expect(build('relay-1ch', SK(''), { activeLow: true }, false, '5V').v(0)).toBeLessThan(0.1);
  });
  it('IN on the board GND pin follows the solved voltage: on', () => {
    expect(build('relay-1ch', SK(''), { activeLow: true }, false, 'GND').v(0)).toBeGreaterThan(4.9);
  });
  it('active-low with nothing on VCC is off with no probe notice', () => {
    const r = build('relay-1ch', SK('digitalWrite(7, LOW);'), { activeLow: true }, true);
    expect(r.v(0)).toBeLessThan(0.1);
    expect(ids(r.e).filter((i: string) => i.startsWith('relay-in-'))).toEqual([]);
  });
});

describe('relay input not on an MCU pin (silent-open guard)', () => {
  const rig = (inFrom: [string, string]) => run(circuit([{ id: 'v', kind: 'power-5v', props: { voltage: 5 } }, { id: 'g', kind: 'power-gnd' }, { id: 'ry', kind: 'relay-1ch' }, { id: 'rl', kind: 'resistor', props: { resistance: 1000 } }], [
    wire('1', ['v', 'OUT'], ['ry', 'VCC']), wire('2', ['g', 'GND'], ['ry', 'GND']), wire('3', inFrom, ['ry', 'IN']),
    wire('4', ['v', 'OUT'], ['ry', 'COM']), wire('5', ['ry', 'NO'], ['rl', 'A']), wire('6', ['rl', 'B'], ['g', 'GND'])]), 5).tel;
  it('IN wired to a 5 V source warns that the coil cannot follow it, and the contact stays open', () => {
    const t = rig(['v', 'OUT']);
    expect(t.faults?.some((f) => f.id === 'relay-in-no-mcu-ry' && f.severity === 'warning')).toBe(true);
    expect(t.nodeVoltages['ry:NO']).toBeLessThan(0.1); // current model: the pin drive is missing, so the coil is off (the warning text does not promise this)
  });
  it('IN wired to an MCU pin raises no such warning', () => {
    const { e } = build('relay-1ch', SK('digitalWrite(7, HIGH);'));
    const f = ((e as any).latestTelemetry.faults ?? []) as { id: string }[];
    expect(f.some((x) => x.id.startsWith('relay-in-no-mcu'))).toBe(false);
  });
  const detailOf = (t: any, id: string) => String(t.faults?.find((f: { id: string }) => f.id === id)?.detail ?? '');
  it('the text never claims the coil or contact state: the default mode with IN on a 5 V source gives a warning that does not say off or open; active-low now follows the solved voltage (off at 5 V) and raises no such warning', () => {
    const run2 = (props: Record<string, unknown>) => run(circuit([{ id: 'v', kind: 'power-5v', props: { voltage: 5 } }, { id: 'g', kind: 'power-gnd' }, { id: 'ry', kind: 'relay-1ch', props }], [
      wire('1', ['v', 'OUT'], ['ry', 'VCC']), wire('2', ['g', 'GND'], ['ry', 'GND']), wire('3', ['v', 'OUT'], ['ry', 'IN'])]), 5).tel as any;
    const low = run2({ activeLow: true });
    expect(low.componentStates.ry.energized).toBe(false); // IN at the supply: no input current, so the active-low coil is off (see relayInput.test.ts)
    expect(detailOf(low, 'relay-in-no-mcu-ry')).toBe('');
    const d = detailOf(run2({}), 'relay-in-no-mcu-ry');
    expect(d.length).toBeGreaterThan(0);
    expect(d).not.toMatch(/stays off|stays open|contact open|never/i);
    expect(d).toMatch(/pin drive/);
    expect(detailOf(run2({}), 'relay-in-no-mcu-ry')).not.toMatch(/stays off|stays open|contact open|never/i);
  });
  it('IN left unwired does not warn', () => {
    const t = run(circuit([{ id: 'v', kind: 'power-5v', props: { voltage: 5 } }, { id: 'g', kind: 'power-gnd' }, { id: 'ry', kind: 'relay-1ch' }], [
      wire('1', ['v', 'OUT'], ['ry', 'VCC']), wire('2', ['g', 'GND'], ['ry', 'GND'])]), 5).tel as any;
    expect((t.faults ?? []).some((f: { id: string }) => f.id.startsWith('relay-in-no-mcu'))).toBe(false);
  });
  it('a series resistor on IN warns and the text names it', () => {
    const t = run(circuit([{ id: 'v', kind: 'power-5v', props: { voltage: 5 } }, { id: 'g', kind: 'power-gnd' }, { id: 'ry', kind: 'relay-1ch' }, { id: 'rs', kind: 'resistor', props: { resistance: 1000 } }], [
      wire('1', ['v', 'OUT'], ['ry', 'VCC']), wire('2', ['g', 'GND'], ['ry', 'GND']), wire('3', ['v', 'OUT'], ['rs', 'A']), wire('4', ['rs', 'B'], ['ry', 'IN'])]), 5).tel as any;
    expect(detailOf(t, 'relay-in-no-mcu-ry')).toMatch(/series resistor/);
  });
  it('relay-2ch: the warning id carries the channel number, only for the wired channel', () => {
    const t = run(circuit([{ id: 'v', kind: 'power-5v', props: { voltage: 5 } }, { id: 'g', kind: 'power-gnd' }, { id: 'ry', kind: 'relay-2ch' }], [
      wire('1', ['v', 'OUT'], ['ry', 'VCC']), wire('2', ['g', 'GND'], ['ry', 'GND']), wire('3', ['v', 'OUT'], ['ry', 'IN2'])]), 5).tel as any;
    const ids = (t.faults ?? []).map((f: { id: string }) => f.id);
    expect(ids).toContain('relay-in-no-mcu-ry2');
    expect(ids).not.toContain('relay-in-no-mcu-ry1');
  });
});
