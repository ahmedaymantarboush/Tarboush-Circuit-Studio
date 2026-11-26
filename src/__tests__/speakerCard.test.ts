// speaker-8ohm (Same Sky / CUI CMS-15118D-SP): impedance 8 ohm (6.8 to 9.2) at 2 kHz, input power 0.7 W typ and 1.0 W max, Fo 500 Hz at 1 V, 15 x 11 x 3 mm (sameskydevices.com sheet dated 02/07/2025).
import { describe, expect, it } from 'vitest';
import { circuit, run, wire } from './golden/harness';
import { COMPONENT_CATALOG } from '../catalog/componentCatalog';
import { DEMO_PROJECTS } from '../services/demoProjects';
import { normalizeTcsProject } from '../services/exportService';
import { SimulationEngine } from '../simulation/simulationEngine';

const part = COMPONENT_CATALOG.find((c) => c.kind === 'speaker-8ohm')!;
/** 5 V into a series resistor then the speaker to GND; returns the speaker voltage, the solved faults and total current. */
const drive = (rSeries: number) => {
  const nets = rSeries > 0
    ? [wire('1', ['v', 'OUT'], ['r', 'A']), wire('2', ['r', 'B'], ['s', '+']), wire('3', ['s', '-'], ['g', 'GND'])]
    : [wire('1', ['v', 'OUT'], ['s', '+']), wire('3', ['s', '-'], ['g', 'GND'])];
  const parts: any[] = [{ id: 'v', kind: 'power-5v' }, { id: 'g', kind: 'power-gnd' }, { id: 's', kind: 'speaker-8ohm' }];
  if (rSeries > 0) parts.push({ id: 'r', kind: 'resistor', props: { resistance: rSeries } });
  const { tel } = run(circuit(parts, nets));
  return { v: tel.nodeVoltages['s:+'], faults: tel.faults.filter((x) => x.id.includes('speaker')), tel };
};
describe('speaker CMS-15118D-SP impedance and power', () => {
  it('the coil is 8 ohm: 5 V through an 8 ohm resistor puts 2.5 V across it, not the 180 ohm of the old model', () => {
    const x = drive(8);
    expect(x.v).toBeGreaterThan(2.45);
    expect(x.v).toBeLessThan(2.55);
  });
  it('at 0.78 W (2.5 V across 8 ohm) there is no power warning: it is above the 0.7 W typ but under the 1.0 W max', () => {
    expect(drive(8).faults).toHaveLength(0);
  });
  it('5 V straight across the coil (3.1 W) raises a warning that names 3.1 W and the 1.0 W maximum', () => {
    const x = drive(0);
    expect(x.faults).toHaveLength(1);
    expect(x.faults[0].id).toBe('speaker-over-power-s');
    expect(x.faults[0].detail).toContain('3.1 W');
    expect(x.faults[0].detail).toContain('1.0 W');
  });
  it('the 1.0 W maximum is the line: 0.95 W (6.5 ohm in series) is quiet, 1.02 W (6 ohm in series) warns', () => {
    expect(drive(6.5).faults).toHaveLength(0);
    expect(drive(6).faults).toHaveLength(1);
  });
  it('the coil current is V over 8 ohm and counts in the total: 5 V across it reports 625 mA', () => {
    const x = drive(0);
    expect((x.tel.componentStates as any).s.currentMa).toBeGreaterThan(620);
    expect((x.tel.componentStates as any).s.currentMa).toBeLessThan(630);
    expect(x.tel.totalCurrentMa).toBeGreaterThan(600);
  });
});
/** Uno D9 (PWM) straight into the speaker to GND, sketch writes analogWrite(9, level). */
const pwmDrive = (level: number) => {
  const p = normalizeTcsProject(JSON.parse(JSON.stringify(DEMO_PROJECTS.find((d) => d.id === 'avr-uno-lcd-servo')!.project))).project;
  p.components = p.components.filter((c) => c.id !== 'lcd1' && c.id !== 'srv1');
  p.wires = p.wires.filter((w) => !['lcd1', 'srv1'].includes(w.from.nodeId) && !['lcd1', 'srv1'].includes(w.to.nodeId));
  const b = p.boards[0].id;
  p.components.push({ id: 'sp', kind: 'speaker-8ohm', x: 0, y: 0, props: {} } as never);
  p.wires.push({ id: 'w1', from: { nodeId: b, pinId: 'D9' }, to: { nodeId: 'sp', pinId: '+' } } as never, { id: 'w2', from: { nodeId: 'sp', pinId: '-' }, to: { nodeId: b, pinId: 'GND' } } as never);
  p.fileGroups[p.boards[0].activeFileGroupId!] = [{ name: 'sketch.ino', content: `void setup(){ pinMode(9, OUTPUT); analogWrite(9, ${level}); } void loop(){}` }] as never;
  const e = new SimulationEngine(p);
  for (let i = 0; i < 20; i++) e.step(50);
  const tel = (e as any).latestTelemetry;
  return { v: tel.nodeVoltages['sp:+'] as number, faults: (tel.faults as { id: string; detail: string }[]).filter((f) => f.id.includes('speaker')) };
};
describe('speaker driven by PWM (the simulator replaces PWM with its duty-averaged voltage)', () => {
  it('analogWrite(9, 128) is about 50 percent duty: 2.5 V average across the coil and no warning, although a real 5 V square at 50 percent averages 1.56 W (over the 1.0 W max): PWM power is under-reported', () => {
    const x = pwmDrive(128);
    expect(x.v).toBeGreaterThan(2.4);
    expect(x.v).toBeLessThan(2.6);
    expect(x.faults).toHaveLength(0);
  });
  it('analogWrite(9, 255) is full level (5 V, 3.1 W): the warning appears and its text says PWM power is under-reported', () => {
    const x = pwmDrive(255);
    expect(x.faults).toHaveLength(1);
    expect(x.faults[0].detail).toContain('duty-averaged');
    expect(x.faults[0].detail).toContain('under-reported');
  });
});
describe('speaker catalog', () => {
  it('specs and link: CMS-15118D-SP, 8 ohm (6.8 to 9.2), 0.7 W typ and 1.0 W max, Fo 500 Hz, Same Sky sheet', () => {
    expect(part.partNumber).toBe('CMS-15118D-SP');
    expect(part.datasheetUrl).toBe('https://www.sameskydevices.com/product/resource/cms-15118d-sp.pdf');
    const s = JSON.stringify(part.specs);
    for (const t of ['8 Ω', '6.8', '9.2', '0.7 W', '1.0 W', '500 Hz']) expect(s).toContain(t);
    expect(part.defaultProps.impedanceOhm).toBe(8);
    expect(part.defaultProps.maxPowerW).toBe(1);
    expect(part.name).not.toContain('0.5W');
  });
});
