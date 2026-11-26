// Static flyback check: a motor, solenoid or vibration motor switched by a BJT collector, a MOSFET drain or a board pin with no diode across it
// raises a warning (a real circuit spikes when the coil is switched off). No transient model: only the wiring is checked.
import { describe, expect, it } from 'vitest';
import { circuit, run, wire } from './golden/harness';
import { DEMO_PROJECTS } from '../services/demoProjects';
import { normalizeTcsProject } from '../services/exportService';
import { SimulationEngine } from '../simulation/simulationEngine';

const V = { id: 'v', kind: 'power-5v', props: { voltage: 5 } };
const GND = { id: 'g', kind: 'power-gnd' };
const base = [V, GND];
// load between 5 V and the switch node; switch node pulled low by `sw`
const rig = (load: string, sw: 'bjt' | 'mosfet' | 'none', diode: 'none' | 'across' | 'reversed' | 'led') => {
  const comps: Array<{ id: string; kind: string; props?: Record<string, unknown> }> = [...base, { id: 'm', kind: load }];
  const wires = [wire('1', ['v', 'OUT'], ['m', 'A'])];
  if (sw === 'bjt') {
    comps.push({ id: 'q', kind: 'bjt-2n2222' }, { id: 'rb', kind: 'resistor', props: { resistance: 1000 } });
    wires.push(wire('2', ['m', 'B'], ['q', 'C']), wire('3', ['q', 'E'], ['g', 'GND']), wire('4', ['v', 'OUT'], ['rb', 'A']), wire('5', ['rb', 'B'], ['q', 'B']));
  } else if (sw === 'mosfet') {
    comps.push({ id: 'q', kind: 'mosfet-irlz44n' });
    wires.push(wire('2', ['m', 'B'], ['q', 'D']), wire('3', ['q', 'S'], ['g', 'GND']), wire('4', ['v', 'OUT'], ['q', 'G']));
  } else {
    wires.push(wire('2', ['m', 'B'], ['g', 'GND']));
  }
  if (diode !== 'none') {
    comps.push({ id: 'd', kind: diode === 'led' ? 'led-red' : 'diode-1n4007' });
    // cathode to the supply end, anode to the switched end protects; 'reversed' swaps them
    const [a, k] = diode === 'reversed' ? ['m:A', 'm:B'] : ['m:B', 'm:A'];
    wires.push(wire('6', [a.split(':')[0], a.split(':')[1]], ['d', 'A']), wire('7', [k.split(':')[0], k.split(':')[1]], ['d', 'K']));
  }
  return ((run(circuit(comps, wires), 5).tel.faults ?? []) as { id: string }[]).map((f) => f.id);
};

describe('no-flyback warning', () => {
  it('motor on a BJT collector with no diode warns', () => { expect(rig('dc-motor', 'bjt', 'none')).toContain('no-flyback-m'); });
  it('solenoid on a MOSFET drain with no diode warns', () => { expect(rig('solenoid-5v', 'mosfet', 'none')).toContain('no-flyback-m'); });
  it('a 1N4007 across the motor, cathode to the supply, silences it', () => { expect(rig('dc-motor', 'bjt', 'across')).not.toContain('no-flyback-m'); });
  it('a diode the wrong way round does not count', () => { expect(rig('dc-motor', 'bjt', 'reversed')).toContain('no-flyback-m'); });
  it('an LED across the motor is not a flyback diode', () => { expect(rig('dc-motor', 'bjt', 'led')).toContain('no-flyback-m'); });
  it('a motor wired straight between the supply and ground (no switch) does not warn', () => { expect(rig('dc-motor', 'none', 'none')).not.toContain('no-flyback-m'); });
  it('vibration motor with no diode on a BJT warns too', () => { expect(rig('vibration-motor-rcd1027', 'bjt', 'none')).toContain('no-flyback-m'); });
  const onPin = (diode: boolean) => {
    const p = normalizeTcsProject(JSON.parse(JSON.stringify(DEMO_PROJECTS.find((d) => d.id === 'avr-uno-lcd-servo')!.project))).project;
    p.components = p.components.filter((c) => c.id !== 'lcd1' && c.id !== 'srv1');
    p.wires = p.wires.filter((w) => !['lcd1', 'srv1'].includes(w.from.nodeId) && !['lcd1', 'srv1'].includes(w.to.nodeId));
    const b = p.boards[0].id;
    const w = (id: string, a: [string, string], c: [string, string]) => p.wires.push({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: c[0], pinId: c[1] } } as never);
    p.components.push({ id: 'mo', kind: 'dc-motor', x: 0, y: 0, props: {} } as never);
    w('a', [b, '5V'], ['mo', 'A']); w('b', ['mo', 'B'], [b, 'D7']);
    if (diode) { p.components.push({ id: 'dd', kind: 'diode-1n4007', x: 0, y: 0, props: {} } as never); w('c', ['mo', 'B'], ['dd', 'A']); w('d', ['mo', 'A'], ['dd', 'K']); }
    const e = new SimulationEngine(p);
    for (let i = 0; i < 5; i++) e.step(50);
    return (((e as any).latestTelemetry.faults ?? []) as { id: string }[]).map((f) => f.id);
  };
  it('a motor driven straight from a board pin with no diode warns; with the diode it does not', () => {
    expect(onPin(false)).toContain('no-flyback-mo');
    expect(onPin(true)).not.toContain('no-flyback-mo');
  });
});
