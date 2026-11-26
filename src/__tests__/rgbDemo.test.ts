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

  // One moment can miss a channel: sweep the whole colour wheel (765 hue steps of 15 every 100 ms = 5.1 s) and check every channel in every phase.
  const sweep = (mutate?: (p: any) => void) => {
    const raw = JSON.parse(JSON.stringify(entry()!.project));
    mutate?.(raw);
    const e = new SimulationEngine(normalizeTcsProject(raw).project);
    const seen = { r: false, g: false, b: false };
    const bad: string[] = [];
    const vf = { r: 2.0, g: 3.2, b: 3.2 };
    let lowOnGrid = 0;
    for (let i = 0; i < 270; i++) {
      e.step(20);
      const t = e.getTelemetry() as any;
      const st = t.componentStates.rgb1, v = t.nodeVoltages as Record<string, number>;
      for (const f of t.faults ?? []) bad.push(`${i}:${f.id}`);
      if (t.totalCurrentMa > 80) bad.push(`${i}:current ${t.totalCurrentMa}`);
      for (const k of ['r', 'g', 'b'] as const) {
        const x = v[`rgb1:${k.toUpperCase()}`];
        if (st[k] > 0) {
          seen[k] = true;
          // A PWM pin node is the mean-solve voltage: duty x 5 V (n/51 V for analogWrite value n) while that is below the LED's forward voltage, and about the forward voltage once the mean drive conducts.
          const onGrid = Math.abs(x * 51 - Math.round(x * 51)) < 0.05; // within 1 mV of the grid (the solver leaves a few tenths of a millivolt)
          const conducting = x >= vf[k] - 0.4;
          if (!(x > 0.05 && x < vf[k] + 0.3 && (conducting || onGrid))) bad.push(`${i}:${k}=${st[k]} pin ${x}`);
          if (!conducting && onGrid) lowOnGrid++;
        }
      }
    }
    return { seen, bad, lowOnGrid };
  };
  it('across all three hue phases every channel lights, its pin node is the PWM mean (duty x 5 V), and no fault or overcurrent appears', () => {
    const r = sweep();
    expect(r.seen).toEqual({ r: true, g: true, b: true });
    expect(r.bad).toEqual([]);
    expect(r.lowOnGrid).toBeGreaterThan(20); // the duty x 5 V branch is really exercised (low-duty frames), not only the clamped one
  });
  it('mutants: blue moved from D11 to D12 and the red resistor cut from 220 to 1 ohm are both caught by the sweep', () => {
    const blue = sweep((p) => { for (const w of p.wires) for (const s of [w.from, w.to]) if (s.nodeId === 'uno-1' && s.pinId === 'D11') s.pinId = 'D12'; });
    expect(blue.seen.b === false || blue.bad.length > 0).toBe(true);
    const red = sweep((p) => { p.components.find((c: any) => c.id === 'r-red').props.resistance = 1; });
    expect(red.bad.length).toBeGreaterThan(0);
  });
});
