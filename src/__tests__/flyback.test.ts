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
  it('a reversed diode on an N-channel MOSFET low side does not count either, and the right way round does', () => {
    expect(rig('solenoid-5v', 'mosfet', 'reversed')).toContain('no-flyback-m');
    expect(rig('solenoid-5v', 'mosfet', 'across')).not.toContain('no-flyback-m');
  });
  it('an LED across the motor is not a flyback diode', () => { expect(rig('dc-motor', 'bjt', 'led')).toContain('no-flyback-m'); });
  it('a motor wired straight between the supply and ground (no switch) does not warn', () => { expect(rig('dc-motor', 'none', 'none')).not.toContain('no-flyback-m'); });
  it('vibration motor with no diode on a BJT warns too', () => { expect(rig('vibration-motor-rcd1027', 'bjt', 'none')).toContain('no-flyback-m'); });
  // High side: PNP emitter or PMOS source on +5 V, collector/drain on motor A, motor B on ground.
  // The clamp diode then has its anode on ground (motor B) and its cathode on the switched node (motor A).
  const highSide = (sw: 'pnp' | 'pmos', diode: 'none' | 'clamp' | 'wrong') => {
    const comps: Array<{ id: string; kind: string; props?: Record<string, unknown> }> = [V, GND, { id: 'm', kind: 'dc-motor' }];
    const wires = [wire('1', ['m', 'B'], ['g', 'GND']), wire('2', ['m', 'A'], ['q', sw === 'pnp' ? 'C' : 'D']), wire('3', ['q', sw === 'pnp' ? 'E' : 'S'], ['v', 'OUT'])];
    if (sw === 'pnp') { comps.push({ id: 'q', kind: 'bjt-2n3906' }, { id: 'rb', kind: 'resistor', props: { resistance: 1000 } }); wires.push(wire('4', ['q', 'B'], ['rb', 'A']), wire('5', ['rb', 'B'], ['g', 'GND'])); }
    else { comps.push({ id: 'q', kind: 'mosfet-irf9540' }); wires.push(wire('4', ['q', 'G'], ['g', 'GND'])); }
    if (diode !== 'none') {
      comps.push({ id: 'd', kind: 'diode-1n4007' });
      const [a, k] = diode === 'clamp' ? ['B', 'A'] : ['A', 'B'];
      wires.push(wire('6', ['m', a], ['d', 'A']), wire('7', ['m', k], ['d', 'K']));
    }
    return ((run(circuit(comps, wires), 5).tel.faults ?? []) as { id: string }[]).map((f) => f.id);
  };
  it('high-side PNP load: unprotected warns, a diode anode-to-ground cathode-to-collector silences it, the low-side orientation does not', () => {
    expect(highSide('pnp', 'none')).toContain('no-flyback-m');
    expect(highSide('pnp', 'clamp')).not.toContain('no-flyback-m');
    expect(highSide('pnp', 'wrong')).toContain('no-flyback-m');
  });
  it('high-side P-channel MOSFET load: same three cases', () => {
    expect(highSide('pmos', 'none')).toContain('no-flyback-m');
    expect(highSide('pmos', 'clamp')).not.toContain('no-flyback-m');
    expect(highSide('pmos', 'wrong')).toContain('no-flyback-m');
  });
  it('the warning text says a damaging voltage transient, not only an overshoot above the supply', () => {
    const t = run(circuit([V, GND, { id: 'm', kind: 'dc-motor' }, { id: 'q', kind: 'mosfet-irlz44n' }], [wire('1', ['v', 'OUT'], ['m', 'A']), wire('2', ['m', 'B'], ['q', 'D']), wire('3', ['q', 'S'], ['g', 'GND']), wire('4', ['v', 'OUT'], ['q', 'G'])]), 5).tel as any;
    const d = String(t.faults.find((f: { id: string }) => f.id === 'no-flyback-m').detail);
    expect(d).toMatch(/transient/);
    expect(d).not.toMatch(/far above the supply/);
  });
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

describe('a board supply or ground pin is not a switch', () => {
  const onBoard = (mode: 'v5-bjt-diode' | 'gnd-direct') => {
    const p = normalizeTcsProject(JSON.parse(JSON.stringify(DEMO_PROJECTS.find((d) => d.id === 'avr-uno-lcd-servo')!.project))).project;
    p.components = p.components.filter((c) => c.id !== 'lcd1' && c.id !== 'srv1');
    p.wires = p.wires.filter((w) => !['lcd1', 'srv1'].includes(w.from.nodeId) && !['lcd1', 'srv1'].includes(w.to.nodeId));
    const b = p.boards[0].id;
    const w = (id: string, a: [string, string], c: [string, string]) => p.wires.push({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: c[0], pinId: c[1] } } as never);
    const add = (id: string, kind: string) => p.components.push({ id, kind, x: 0, y: 0, props: {} } as never);
    add('mo', 'dc-motor');
    if (mode === 'v5-bjt-diode') {
      // 5 V pin -> motor -> NPN collector, flyback diode anode on the collector end, cathode on the 5 V pin: protected.
      add('q', 'bjt-2n2222'); add('rb', 'resistor'); add('dd', 'diode-1n4007');
      w('a', [b, '5V'], ['mo', 'A']); w('b', ['mo', 'B'], ['q', 'C']); w('c', ['q', 'E'], [b, 'GND']); w('d', [b, 'D7'], ['rb', 'A']); w('e', ['rb', 'B'], ['q', 'B']);
      w('f', ['mo', 'B'], ['dd', 'A']); w('g', ['mo', 'A'], ['dd', 'K']);
    } else {
      // motor between the 5 V pin and the GND pin, nothing switching it
      w('a', [b, '5V'], ['mo', 'A']); w('b', ['mo', 'B'], [b, 'GND']);
    }
    const e = new SimulationEngine(p);
    for (let i = 0; i < 5; i++) e.step(50);
    return (((e as any).latestTelemetry.faults ?? []) as { id: string }[]).map((f) => f.id);
  };
  it('a motor from the board 5 V pin to a BJT with a correct diode does not warn', () => { expect(onBoard('v5-bjt-diode')).not.toContain('no-flyback-mo'); });
  it('a motor between the board 5 V and GND pins (no switch) does not warn', () => { expect(onBoard('gnd-direct')).not.toContain('no-flyback-mo'); });
});

describe('driver ICs are not flagged as unprotected switches', () => {
  const drv = (kind: 'l298n-driver' | 'l293d') => {
    const src = (id: string, v: number) => ({ id, kind: 'power-5v', props: { voltage: v } });
    const l298 = kind === 'l298n-driver';
    const w = [wire('s', ['v', 'OUT'], ['d', l298 ? 'V12' : 'VCC2']), wire('i1', ['h', 'OUT'], ['d', 'IN1']), wire('i2', ['g', 'GND'], ['d', 'IN2']),
      wire('e', ['h', 'OUT'], ['d', l298 ? 'ENA' : 'EN1']), wire('a', ['d', 'OUT1'], ['m', 'A']), wire('b', ['d', 'OUT2'], ['m', 'B'])];
    for (const p of l298 ? ['GND'] : ['GND', 'GND2', 'GND3', 'GND4']) w.push(wire(`g${p}`, ['g', 'GND'], ['d', p]));
    if (!l298) w.push(wire('l', ['h', 'OUT'], ['d', 'VCC1']));
    const t = run(circuit([src('v', 12), src('h', 5), { id: 'g', kind: 'power-gnd' }, { id: 'd', kind }, { id: 'm', kind: 'dc-motor' }], w), 5).tel as any;
    return { ids: (t.faults ?? []).map((f: { id: string }) => f.id) as string[], v: t.nodeVoltages as Record<string, number> };
  };
  it.each(['l298n-driver', 'l293d'] as const)('powered motor on the %s outputs: driven (a real current flows) and no no-flyback warning', (kind) => {
    const { ids, v } = drv(kind);
    expect(Math.abs(v['d:OUT1'] - v['d:OUT2'])).toBeGreaterThan(5); // the motor really is driven
    expect(ids).not.toContain('no-flyback-m');
  });
});
