// RGB colour mixer demo: a common-cathode RGB LED (led-rgb) on PWM pins D9/D10/D11 of an Uno through three resistors, COM to GND.
import { describe, expect, it } from 'vitest';
import { DEMO_PROJECTS } from '../services/demoProjects';
import { normalizeTcsProject } from '../services/exportService';
import { SimulationEngine } from '../simulation/simulationEngine';

const entry = () => DEMO_PROJECTS.find((d) => d.id === 'arduino-rgb-colour-mixer');
const run = (ms: number, mutate?: (p: any) => void) => {
  const raw = JSON.parse(JSON.stringify(entry()!.project));
  mutate?.(raw);
  const { project } = normalizeTcsProject(raw);
  const e = new SimulationEngine(project);
  for (let i = 0; i < ms / 20; i++) e.step(20);
  return { e, t: e.getTelemetry() as any };
};

describe('RGB colour mixer demo', () => {
  it('is registered in the Arduino AVR category with a description', () => {
    const d = entry();
    expect(d).toBeDefined();
    expect(d!.category).toBe('Arduino AVR');
    expect(d!.badge.length).toBeGreaterThan(0);
  });
  it('wires the three colour pins through three resistors to PWM pins and COM to GND, with one RGB LED', () => {
    const p = entry()!.project as any;
    const leds = p.components.filter((c: any) => c.kind === 'led-rgb');
    expect(leds).toHaveLength(1);
    expect(p.components.filter((c: any) => c.kind === 'resistor')).toHaveLength(3);
    const pins = new Set(p.wires.map((w: any) => `${w.from.nodeId}.${w.from.pinId}`).concat(p.wires.map((w: any) => `${w.to.nodeId}.${w.to.pinId}`)));
    for (const k of ['D9', 'D10', 'D11']) expect(pins.has(`uno-1.${k}`), k).toBe(true);
    for (const k of ['R', 'G', 'B', 'GND']) expect(pins.has(`${leds[0].id}.${k}`), k).toBe(true);
  });
  it('runs without faults; each lit colour pin is at or below its forward voltage (a PWM pin node is the mean voltage) and the supply total includes the LED current', () => {
    const base = run(2000, (p) => { p.components = p.components.filter((c: any) => c.kind !== 'led-rgb'); p.wires = p.wires.filter((w: any) => w.to.nodeId !== 'rgb1' && w.from.nodeId !== 'rgb1'); }).t;
    const lit = run(2000).t;
    expect((lit.faults ?? []).map((f: any) => f.id)).toEqual([]);
    const v = lit.nodeVoltages as Record<string, number>;
    const st = lit.componentStates.rgb1;
    // Brightness (0..255 per channel) follows the PWM duty the sketch wrote at this moment.
    expect(st.r + st.g + st.b).toBeGreaterThan(0);
    for (const [k, vf, v0] of [['r', 2.0, v['rgb1:R']], ['g', 3.2, v['rgb1:G']], ['b', 3.2, v['rgb1:B']]] as const) {
      if (st[k] > 0) { expect(v0, k).toBeGreaterThan(0.05); expect(v0, k).toBeLessThan(vf + 0.3); }
    }
    const extra = lit.totalCurrentMa - base.totalCurrentMa;
    expect(extra).toBeGreaterThan(1);
    expect(extra).toBeLessThan(45);
  });
  it('the colour changes over time and the sketch prints it', () => {
    const a = run(300).t.componentStates.rgb1, b = run(3000).t.componentStates.rgb1;
    expect([a.r, a.g, a.b].join()).not.toBe([b.r, b.g, b.b].join());
    expect(Object.values(run(3000).e.getSerialLogs()).join('')).toMatch(/R=\d+ G=\d+ B=\d+/);
  });
});
