// CD4017 decade counter (onsemi MC14017B): the count advances on the rising CLOCK edge while CLOCK ENABLE and RESET are low, RESET high forces Q0,
// CLOCK ENABLE high holds the count, Cout is high for counts 0 to 4 and low for 5 to 9, supply 3 to 18 V, input levels VIL max / VIH min at 5, 10 and 15 V.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';
import { wire } from './golden/harness';
import type { TcsProject } from '../types/circuit';

const uno = { id: 'uno', boardKind: 'arduino-uno', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 9600, libraries: [] };
type W = ReturnType<typeof wire>;

function build(sketch: string, opts: { vdd?: number; wires?: W[]; extra?: object[]; noSupply?: boolean } = {}): TcsProject {
  const wires: W[] = [wire('g1', ['g', 'GND'], ['c', 'VSS']), ...(opts.noSupply ? [] : [wire('v1', ['v', 'OUT'], ['c', 'VDD'])]),
    wire('clk', ['uno', 'D2'], ['c', 'CLK']), wire('rst', ['uno', 'D3'], ['c', 'RST']), wire('ce', ['uno', 'D4'], ['c', 'CLK_EN']), ...(opts.wires ?? [])];
  return {
    format: 'tarboush-project', version: 1, exportedAt: '', name: 'cd4017', boards: [uno], fileGroups: { g: [{ name: 'sketch.ino', content: sketch }] }, activeBoardId: 'uno',
    components: [{ id: 'g', kind: 'power-gnd' }, { id: 'v', kind: 'power-5v', props: { voltage: opts.vdd ?? 5 } }, { id: 'c', kind: 'ic-cd4017' }, ...(opts.extra ?? [])].map((c: any) => ({ x: 0, y: 0, ...c })),
    wires,
  } as unknown as TcsProject;
}
const Q = ['Q0', 'Q1', 'Q2', 'Q3', 'Q4', 'Q5', 'Q6', 'Q7', 'Q8', 'Q9'];
/** Which decoded outputs are high right now (above half of the supply). */
function active(e: SimulationEngine, vdd = 5): number[] {
  const n = e.getTelemetry().nodeVoltages;
  return Q.map((q, i) => ((n[`c:${q}`] ?? 0) > vdd / 2 ? i : -1)).filter((i) => i >= 0);
}
const co = (e: SimulationEngine, vdd = 5) => (e.getTelemetry().nodeVoltages['c:CO'] ?? 0) > vdd / 2;
/** One clock pulse every 200 ms, optional RESET and CLOCK ENABLE levels. */
const pulses = (rst = 'LOW', ce = 'LOW') => `void setup() { pinMode(2, OUTPUT); pinMode(3, OUTPUT); pinMode(4, OUTPUT); digitalWrite(3, ${rst}); digitalWrite(4, ${ce}); }
void loop() { delay(100); digitalWrite(2, HIGH); delay(100); digitalWrite(2, LOW); }`;
/** Step in 50 ms frames and record each new value of the active output. */
function trace(e: SimulationEngine, frames: number): number[] {
  const seen: number[] = [];
  for (let i = 0; i < frames; i++) {
    e.step(50);
    const a = active(e);
    if (a.length === 1 && seen[seen.length - 1] !== a[0]) seen.push(a[0]);
  }
  return seen;
}

describe('CD4017 counts clock edges and decodes one output', () => {
  it('starts at Q0 and walks Q0..Q9 then wraps to Q0, exactly one output high at a time', () => {
    const e = new SimulationEngine(build(pulses()));
    const seen = trace(e, 130);
    expect(seen.slice(0, 13)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 0, 1, 2]);
  });
  it('exactly one decoded output is high in every frame', () => {
    const e = new SimulationEngine(build(pulses()));
    for (let i = 0; i < 60; i++) { e.step(50); expect(active(e), `frame ${i}`).toHaveLength(1); }
  });
  it('Cout is high for counts 0 to 4 and low for 5 to 9 (sheet truth table note)', () => {
    const e = new SimulationEngine(build(pulses()));
    for (let i = 0; i < 130; i++) { e.step(50); const a = active(e); if (a.length === 1) expect(co(e), `count ${a[0]}`).toBe(a[0] < 5); }
  });
  it('CLOCK ENABLE high holds the count at Q0', () => {
    const e = new SimulationEngine(build(pulses('LOW', 'HIGH')));
    expect(trace(e, 60)).toEqual([0]);
  });
  it('RESET high holds Q0; Cout stays high', () => {
    const e = new SimulationEngine(build(pulses('HIGH', 'LOW')));
    expect(trace(e, 60)).toEqual([0]);
    expect(co(e)).toBe(true);
  });
  it('a RESET pulse in the middle of a run returns to Q0 and counting resumes from there', () => {
    const e = new SimulationEngine(build(`int n = 0;
void setup() { pinMode(2, OUTPUT); pinMode(3, OUTPUT); pinMode(4, OUTPUT); digitalWrite(3, LOW); digitalWrite(4, LOW); }
void loop() { delay(100); digitalWrite(2, HIGH); delay(100); digitalWrite(2, LOW); n = n + 1;
  if (n == 4) { delay(100); digitalWrite(3, HIGH); delay(100); digitalWrite(3, LOW); } }`));
    const seen = trace(e, 80);
    // 1, 2, 3, then the 4th pulse is followed by RESET: back to 0, then 1, 2 ...
    expect(seen.slice(0, 7)).toEqual([0, 1, 2, 3, 4, 0, 1]);
  });
  it('a clock edge while RESET is high does not count after RESET falls (no stored edge)', () => {
    const e = new SimulationEngine(build(`void setup() { pinMode(2, OUTPUT); pinMode(3, OUTPUT); pinMode(4, OUTPUT); digitalWrite(4, LOW); digitalWrite(3, HIGH); digitalWrite(2, HIGH); }
void loop() { delay(100); digitalWrite(3, LOW); delay(100000); }`));
    expect(trace(e, 40)).toEqual([0]);
  });
});

describe('CD4017 truth table last row: CLOCK high, CLOCK ENABLE falling advances the count', () => {
  it('GPIO path: CLOCK held high while CLOCK ENABLE is high does not count; CLOCK ENABLE falling then counts once (Q0 to Q1)', () => {
    expect(trace(new SimulationEngine(build(`void setup() { pinMode(2, OUTPUT); pinMode(3, OUTPUT); pinMode(4, OUTPUT); digitalWrite(3, LOW); digitalWrite(4, HIGH); digitalWrite(2, HIGH); delay(100); digitalWrite(4, LOW); }
void loop() { delay(1000); }`)), 40)).toEqual([0, 1]);
  });
  it('GPIO path: a CLOCK ENABLE fall at Q9 wraps to Q0', () => {
    const sk = `void setup() { pinMode(2, OUTPUT); pinMode(3, OUTPUT); pinMode(4, OUTPUT); digitalWrite(3, LOW); digitalWrite(4, LOW);
  for (int i = 0; i < 9; i++) { digitalWrite(2, HIGH); delay(100); digitalWrite(2, LOW); delay(100); }
  digitalWrite(4, HIGH); digitalWrite(2, HIGH); delay(200); digitalWrite(4, LOW); }
void loop() { delay(1000); }`;
    expect(trace(new SimulationEngine(build(sk)), 80).slice(-2)).toEqual([9, 0]);
  });
  it('GPIO path: CLOCK ENABLE falling with CLOCK low does not count', () => {
    expect(trace(new SimulationEngine(build(`void setup() { pinMode(2, OUTPUT); pinMode(3, OUTPUT); pinMode(4, OUTPUT); digitalWrite(3, LOW); digitalWrite(4, HIGH); digitalWrite(2, LOW); delay(100); digitalWrite(4, LOW); }
void loop() { delay(1000); }`)), 40)).toEqual([0]);
  });
  it('GPIO path: CLOCK ENABLE falling with RESET high does not count', () => {
    expect(trace(new SimulationEngine(build(`void setup() { pinMode(2, OUTPUT); pinMode(3, OUTPUT); pinMode(4, OUTPUT); digitalWrite(3, HIGH); digitalWrite(4, HIGH); digitalWrite(2, HIGH); delay(100); digitalWrite(4, LOW); }
void loop() { delay(1000); }`)), 40)).toEqual([0]);
  });
});

describe('CD4017 supply and input levels', () => {
  it('without VDD the outputs are not driven: a 1 k pull-up on Q0 to 5 V stays at 5 V', () => {
    const e = new SimulationEngine(build(pulses(), { noSupply: true, extra: [{ id: 'p', kind: 'power-5v', props: { voltage: 5 } }, { id: 'r', kind: 'resistor', props: { resistance: 1000 } }], wires: [wire('l1', ['c', 'Q0'], ['r', 'A']), wire('l2', ['r', 'B'], ['p', 'OUT'])] }));
    for (let i = 0; i < 10; i++) e.step(50);
    expect(e.getTelemetry().nodeVoltages['c:Q0']).toBeGreaterThan(4.9);
  });
  it('below 3 V the part does not count or drive (supply range 3 to 18 V)', () => {
    const e = new SimulationEngine(build(pulses(), { vdd: 2 }));
    for (let i = 0; i < 60; i++) { e.step(50); expect(active(e, 2)).toEqual([]); }
  });
  it('above 18 V the part is out of range: it does not count or drive', () => {
    const e = new SimulationEngine(build(pulses(), { vdd: 20 }));
    for (let i = 0; i < 60; i++) { e.step(50); expect(active(e, 20)).toEqual([]); }
  });
  it('a clock written high twice in a row is one rising edge', () => {
    const e = new SimulationEngine(build(`void setup() { pinMode(2, OUTPUT); pinMode(3, OUTPUT); pinMode(4, OUTPUT); digitalWrite(3, LOW); digitalWrite(4, LOW); }
void loop() { delay(100); digitalWrite(2, HIGH); digitalWrite(2, HIGH); digitalWrite(2, HIGH); delay(100000); }`));
    expect(trace(e, 10)).toEqual([0, 1]);
  });
  it('RESET written high and low again inside one frame still clears the count (asynchronous reset)', () => {
    const e = new SimulationEngine(build(`void setup() { pinMode(2, OUTPUT); pinMode(3, OUTPUT); pinMode(4, OUTPUT); digitalWrite(3, LOW); digitalWrite(4, LOW); }
void loop() { delay(100);
  digitalWrite(2, HIGH); digitalWrite(2, LOW); digitalWrite(2, HIGH); digitalWrite(2, LOW); digitalWrite(2, HIGH); digitalWrite(2, LOW);
  digitalWrite(3, HIGH); digitalWrite(3, LOW); delay(100000); }`));
    for (let i = 0; i < 6; i++) e.step(50);
    expect(active(e)).toEqual([0]);
  });
  it('a high output is the part supply, not a fixed 5 V: 9 V supply gives 9 V on Q0', () => {
    const e = new SimulationEngine(build(pulses(), { vdd: 9 }));
    e.step(50); // the first pulse comes at 100 ms
    expect(e.getTelemetry().nodeVoltages['c:Q0']).toBeCloseTo(9, 1);
  });
  it('at 10 V supply a 5 V clock is below VIH min (7 V) and never counts; at 5 V supply it counts', () => {
    const slow = new SimulationEngine(build(pulses(), { vdd: 10 }));
    for (let i = 0; i < 60; i++) { slow.step(50); expect(active(slow, 10)).toEqual([0]); }
    const ok = new SimulationEngine(build(pulses(), { vdd: 5 }));
    expect(trace(ok, 60).length).toBeGreaterThan(3);
  });
});

describe('CD4017 with VSS above ground', () => {
  // VSS on a 2 V source and VDD on a 7 V source: a 5 V supply across the part. Outputs swing from VSS to VDD, inputs are judged against VSS.
  const lifted = (sketch: string) => {
    const p = build(sketch, { vdd: 7 });
    p.wires = p.wires.filter((w) => w.to.pinId !== 'VSS' && w.from.pinId !== 'GND');
    (p.components as any[]).push({ id: 'vs', kind: 'power-5v', props: { voltage: 2 }, x: 0, y: 0 });
    p.wires.push(wire('vss', ['vs', 'OUT'], ['c', 'VSS']) as never);
    return p;
  };
  it('a low output sits at VSS (2 V), not at 0 V, and the high output at VDD (7 V)', () => {
    const e = new SimulationEngine(lifted(pulses()));
    for (let i = 0; i < 4; i++) e.step(50);
    const n = e.getTelemetry().nodeVoltages;
    const highs = Q.map((q) => n[`c:${q}`] ?? 0).filter((v) => v > 4.5);
    const lows = Q.map((q) => n[`c:${q}`] ?? 0).filter((v) => v <= 4.5);
    expect(highs).toHaveLength(1);
    expect(highs[0]).toBeCloseTo(7, 1);
    expect(lows).toHaveLength(9);
    for (const v of lows) expect(v).toBeCloseTo(2, 1);
  });
  it('inputs are judged against VSS: a 5 V board pin is 3 V above VSS = 2 V, under VIH min 3.5 V at a 5 V supply, so it never clocks the part', () => {
    const e = new SimulationEngine(lifted(pulses()));
    expect(trace(e, 40)).toEqual([0]);
  });
  it('with VSS at 1 V and VDD at 6 V the same 5 V pin is 4 V above VSS and does clock it', () => {
    const p = lifted(pulses());
    (p.components as any[]).find((c) => c.id === 'vs').props.voltage = 1;
    (p.components as any[]).find((c) => c.id === 'v').props.voltage = 6;
    const e = new SimulationEngine(p);
    expect(trace(e, 130).slice(0, 12)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 0, 1]);
  });
});

describe('CD4017 clocked by a solved signal (not a GPIO write)', () => {
  // D2 drives a 74HC04 inverter; its output is the CLOCK, so the edge exists only in the solved circuit. D2 falling makes CLOCK rise.
  const viaInverter = (vdd = 5) => build(pulses(), {
    vdd,
    wires: [wire('i1', ['uno', 'D2'], ['inv', '1A']), wire('i2', ['inv', '1Y'], ['c', 'CLK']), wire('i3', ['v', 'OUT'], ['inv', 'VCC']), wire('i4', ['g', 'GND'], ['inv', 'GND'])],
    extra: [{ id: 'inv', kind: 'ic-74hc04' }],
  });
  it('counts the rising edges of a solved net, one count per pulse', () => {
    const p = viaInverter();
    p.wires = p.wires.filter((w) => !(w.from.pinId === 'D2' && w.to.pinId === 'CLK'));
    const e = new SimulationEngine(p);
    const seen = trace(e, 130);
    expect(seen.slice(0, 12)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 0, 1]);
  });
  const viaInv = (sketch: string, wires: W[] = []) => {
    const p = viaInverter();
    p.fileGroups = { g: [{ name: 'sketch.ino', content: sketch }] } as never;
    p.wires = p.wires.filter((w) => !(w.from.pinId === 'D2' && w.to.pinId === 'CLK')).concat(wires as never);
    return new SimulationEngine(p);
  };
  it('a GPIO-written clock held high for many frames counts once, not once per frame', () => {
    const p = build(`void setup() { pinMode(2, OUTPUT); pinMode(3, OUTPUT); pinMode(4, OUTPUT); digitalWrite(3, LOW); digitalWrite(4, LOW); delay(100); digitalWrite(2, HIGH); }
void loop() { delay(1000); }`);
    const e = new SimulationEngine(p);
    expect(trace(e, 60)).toEqual([0, 1]);
  });
  it('a solved clock held high for many frames counts once, not once per frame', () => {
    const e = viaInv(`void setup() { pinMode(2, OUTPUT); pinMode(3, OUTPUT); pinMode(4, OUTPUT); digitalWrite(3, LOW); digitalWrite(4, LOW); digitalWrite(2, HIGH); delay(100); digitalWrite(2, LOW); }
void loop() { delay(1000); }`);
    expect(trace(e, 60)).toEqual([0, 1]);
  });
  it('CLOCK ENABLE high holds a solved clock too', () => {
    const e = viaInv(pulses('LOW', 'HIGH'));
    expect(trace(e, 60)).toEqual([0]);
  });
  it('RESET high holds Q0 against a solved clock', () => {
    const e = viaInv(pulses('HIGH', 'LOW'));
    expect(trace(e, 60)).toEqual([0]);
  });
  // Both CLOCK and CLOCK ENABLE come through inverters here, so neither edge is a GPIO write: D4 rising makes CLOCK ENABLE fall.
  const bothSolved = (sketch: string) => {
    const p = viaInverter();
    p.fileGroups = { g: [{ name: 'sketch.ino', content: sketch }] } as never;
    p.wires = p.wires.filter((w) => !(w.from.pinId === 'D2' && w.to.pinId === 'CLK') && !(w.from.pinId === 'D4' && w.to.pinId === 'CLK_EN'))
      .concat([wire('j1', ['uno', 'D4'], ['inv', '2A']), wire('j2', ['inv', '2Y'], ['c', 'CLK_EN'])] as never);
    return new SimulationEngine(p);
  };
  it('solved path: CLOCK high with CLOCK ENABLE falling counts once', () => {
    // D4 low: CE high; D2 low: CLK high; then D4 high: CE falls.
    expect(trace(bothSolved(`void setup() { pinMode(2, OUTPUT); pinMode(3, OUTPUT); pinMode(4, OUTPUT); digitalWrite(3, LOW); digitalWrite(4, LOW); digitalWrite(2, LOW); delay(100); digitalWrite(4, HIGH); }\nvoid loop() { delay(1000); }`), 40)).toEqual([0, 1]);
  });
  it('solved path: CLOCK ENABLE falling with CLOCK low does not count', () => {
    expect(trace(bothSolved(`void setup() { pinMode(2, OUTPUT); pinMode(3, OUTPUT); pinMode(4, OUTPUT); digitalWrite(3, LOW); digitalWrite(4, LOW); digitalWrite(2, HIGH); delay(100); digitalWrite(4, HIGH); }\nvoid loop() { delay(1000); }`), 40)).toEqual([0]);
  });
  it('solved path: CLOCK falling in the same frame as CLOCK ENABLE falling does not count (CLOCK is low after the frame)', () => {
    // D2 low = CLK high, D4 low = CE high; then D2 and D4 both go high: CLK low, CE low.
    expect(trace(bothSolved(`void setup() { pinMode(2, OUTPUT); pinMode(3, OUTPUT); pinMode(4, OUTPUT); digitalWrite(3, LOW); digitalWrite(4, LOW); digitalWrite(2, LOW); delay(100); digitalWrite(2, HIGH); digitalWrite(4, HIGH); }\nvoid loop() { delay(1000); }`), 40)).toEqual([0]);
  });
  it('solved path: CLOCK ENABLE falling with RESET high does not count', () => {
    expect(trace(bothSolved(`void setup() { pinMode(2, OUTPUT); pinMode(3, OUTPUT); pinMode(4, OUTPUT); digitalWrite(3, HIGH); digitalWrite(4, LOW); digitalWrite(2, LOW); delay(100); digitalWrite(4, HIGH); }\nvoid loop() { delay(1000); }`), 40)).toEqual([0]);
  });
  it('ten solved clock pulses wrap Q9 back to Q0 and stop there (no eleventh count)', () => {
    expect(trace(viaInv(`void setup() { pinMode(2, OUTPUT); pinMode(3, OUTPUT); pinMode(4, OUTPUT); digitalWrite(3, LOW); digitalWrite(4, LOW); }
void loop() { for (int i = 0; i < 10; i++) { delay(100); digitalWrite(2, HIGH); delay(100); digitalWrite(2, LOW); } delay(100000); }`), 90)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 0]);
  });
  it('RESET pulsed while a solved clock runs returns to Q0', () => {
    const e = viaInv(`int n = 0;
void setup() { pinMode(2, OUTPUT); pinMode(3, OUTPUT); pinMode(4, OUTPUT); digitalWrite(3, LOW); digitalWrite(4, LOW); }
void loop() { delay(100); digitalWrite(2, HIGH); delay(100); digitalWrite(2, LOW); n = n + 1;
  if (n == 4) { delay(100); digitalWrite(3, HIGH); delay(100); digitalWrite(3, LOW); } }`);
    expect(trace(e, 80).slice(0, 7)).toEqual([0, 1, 2, 3, 4, 0, 1]);
  });
});

describe('CD4017 solved clock with VSS above ground', () => {
  it('a clock from an inverter that swings 0 to 5 V clocks a part with VSS 1 V and VDD 6 V (4 V above VSS) and not one with VSS 2 V and VDD 7 V (3 V above VSS, under VIH min 3.5 V)', () => {
    const mk = (vss: number, vdd: number) => {
      const p = build(pulses(), { vdd });
      p.wires = p.wires.filter((w) => w.to.pinId !== 'VSS' && !(w.from.pinId === 'D2' && w.to.pinId === 'CLK'))
        .concat([wire('i1', ['uno', 'D2'], ['inv', '1A']), wire('i2', ['inv', '1Y'], ['c', 'CLK']), wire('i3', ['uno', '5V'], ['inv', 'VCC']), wire('i4', ['g', 'GND'], ['inv', 'GND']), wire('vss', ['vs', 'OUT'], ['c', 'VSS'])] as never);
      (p.components as any[]).push({ id: 'inv', kind: 'ic-74hc04', x: 0, y: 0 }, { id: 'vs', kind: 'power-5v', props: { voltage: vss }, x: 0, y: 0 });
      return new SimulationEngine(p);
    };
    const n = (e: SimulationEngine) => e.getTelemetry().nodeVoltages;
    const e1 = mk(1, 6);
    const seen1: number[] = [];
    for (let i = 0; i < 130; i++) { e1.step(50); const hi = Q.map((q, k) => ((n(e1)[`c:${q}`] ?? 0) > 3.5 ? k : -1)).filter((k) => k >= 0); if (hi.length === 1 && seen1[seen1.length - 1] !== hi[0]) seen1.push(hi[0]); }
    expect(seen1.slice(0, 12)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 0, 1]);
    const e2 = mk(2, 7);
    const seen2: number[] = [];
    for (let i = 0; i < 60; i++) { e2.step(50); const hi = Q.map((q, k) => ((n(e2)[`c:${q}`] ?? 0) > 4.5 ? k : -1)).filter((k) => k >= 0); if (hi.length === 1 && seen2[seen2.length - 1] !== hi[0]) seen2.push(hi[0]); }
    expect(seen2).toEqual([0]);
  });
});

describe('CD4017 power loss and engine reset', () => {
  it('losing the supply loses the count: after power returns the part is at Q0', () => {
    const p = build(pulses());
    const e = new SimulationEngine(p);
    for (let i = 0; i < 3; i++) e.step(50); // the first pulse at 100 ms: count 1
    expect(active(e)).toEqual([1]);
    const supply = p.components.find((c) => c.id === 'v')!;
    (supply.props as any).voltage = 0;
    e.step(40);
    (supply.props as any).voltage = 5;
    e.step(5); // the outputs follow the supply one frame later, as every part here
    e.step(5);
    expect(active(e)).toEqual([0]);
  });

  it('a project reset puts the counter back to Q0', () => {
    const e = new SimulationEngine(build(pulses()));
    trace(e, 30);
    (e as any).initRunners();
    e.step(1);
    expect(active(e)).toEqual([0]);
  });
});
