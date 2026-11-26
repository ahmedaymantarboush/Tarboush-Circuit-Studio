// Independent solver validation: run OUR solver and ngspice on the same circuit and compare node voltages.
// (scripts/ngspice-crosscheck.mjs compares ngspice with closed-form numbers only and never runs our solver.)
//
//   npm run xcheck:solver                 loud failure if ngspice is missing; exit 1 on any case outside tolerance
//   NGSPICE=/path/to/ngspice npm run xcheck:solver
//
// Device models on the ngspice side are pinned to the same parameters the solver documents (Shockley points,
// BJT IS/BF, level-1 MOSFET kp, op-amp gain 1e5 with 25 ohm output and rail limits), so a difference is a solver
// bug (matrix stamp, Newton, integration), not a different model. Windows/macOS: unverified (run on Linux only).
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { circuit, run, wire } from '../src/__tests__/golden/harness';

type Comp = { id: string; kind: string; props?: Record<string, unknown> };
type W = ReturnType<typeof wire>;
interface Probe { ng: string; key: string }
interface Case {
  name: string;
  comps: Comp[];
  wires: W[];
  netlist: string;            // body only; probes are appended by the runner
  probes: Probe[];
  knownGap?: string;          // documented solver bug: mismatch is reported as KNOWN-GAP, a sudden match fails (remove the flag)
  dc?: { relTol: number; absTol: number };
  tran?: { dt: number; steps: number; at: number[]; relTol: number; absTol: number; ngStep: string };
}

const VT = 0.025852;
const isFrom = (iRef: number, vf: number, nVt: number) => Math.max(1e-24, iRef / (Math.exp(vf / nVt) - 1));
const V5 = { id: 'v', kind: 'power-5v', props: { voltage: 5 } };
const GND = { id: 'g', kind: 'power-gnd' };
const R = (id: string, ohms: number): Comp => ({ id, kind: 'resistor', props: { resistance: ohms } });
const W_ = wire;
const DC = { relTol: 1e-3, absTol: 1e-3 };
const dIs = isFrom(0.005, 0.75, 1.8 * VT).toExponential(6);
const lIs = isFrom(0.015, 1.85, 2.0 * VT).toExponential(6);

const CASES: Case[] = [
  {
    name: 'divider 10k/10k from 5 V',
    comps: [V5, GND, R('r1', 1e4), R('r2', 1e4)],
    wires: [W_('1', ['v', 'OUT'], ['r1', 'A']), W_('2', ['r1', 'B'], ['r2', 'A']), W_('3', ['r2', 'B'], ['g', 'GND'])],
    netlist: 'V1 in 0 5\nR1 in mid 10k\nR2 mid 0 10k\n.op',
    probes: [{ ng: 'mid', key: 'r1:B' }], dc: DC,
  },
  {
    name: 'ideal 5 V source across 1 ohm (no hidden source resistance)',
    comps: [V5, GND, R('r', 1)],
    wires: [W_('1', ['v', 'OUT'], ['r', 'A']), W_('2', ['r', 'B'], ['g', 'GND'])],
    netlist: 'V1 a 0 5\nR1 a 0 1\n.op',
    probes: [{ ng: 'a', key: 'r:A' }], dc: DC,
  },
  {
    name: 'source via 0.01 ohm into 100 ohm',
    comps: [V5, GND, R('ra', 0.01), R('rb', 100)],
    wires: [W_('1', ['v', 'OUT'], ['ra', 'A']), W_('2', ['ra', 'B'], ['rb', 'A']), W_('3', ['rb', 'B'], ['g', 'GND'])],
    netlist: 'V1 in 0 5\nR1 in x 0.01\nR2 x 0 100\n.op',
    probes: [{ ng: 'x', key: 'rb:A' }], dc: DC,
  },
  {
    name: 'diode 1N4007 + 1k from 5 V',
    comps: [V5, GND, { id: 'd', kind: 'diode-1n4007' }, R('r', 1e3)],
    wires: [W_('1', ['v', 'OUT'], ['d', 'A']), W_('2', ['d', 'K'], ['r', 'A']), W_('3', ['r', 'B'], ['g', 'GND'])],
    netlist: `V1 in 0 5\nD1 in x DIO\nR1 x 0 1k\n.model DIO D(IS=${dIs} N=1.8)\n.op`,
    probes: [{ ng: 'x', key: 'r:A' }], dc: { relTol: 2e-3, absTol: 2e-3 },
  },
  {
    name: 'red LED + 220 ohm from 5 V',
    comps: [V5, GND, R('r', 220), { id: 'l', kind: 'led-red' }],
    wires: [W_('1', ['v', 'OUT'], ['r', 'A']), W_('2', ['r', 'B'], ['l', 'A']), W_('3', ['l', 'K'], ['g', 'GND'])],
    netlist: `V1 in 0 5\nR1 in a 220\nD1 a 0 LED\n.model LED D(IS=${lIs} N=2.0)\n.op`,
    probes: [{ ng: 'a', key: 'l:A' }], dc: { relTol: 2e-3, absTol: 2e-3 },
  },
  {
    name: 'two series diodes + 1k from 5 V (Newton with two junctions)',
    comps: [V5, GND, { id: 'd1', kind: 'diode-1n4007' }, { id: 'd2', kind: 'diode-1n4148' }, R('r', 1e3)],
    wires: [W_('1', ['v', 'OUT'], ['d1', 'A']), W_('2', ['d1', 'K'], ['d2', 'A']), W_('3', ['d2', 'K'], ['r', 'A']), W_('4', ['r', 'B'], ['g', 'GND'])],
    netlist: `V1 in 0 5\nD1 in m DIO\nD2 m x DIO2\nR1 x 0 1k\n.model DIO D(IS=${dIs} N=1.8)\n.model DIO2 D(IS=${isFrom(0.005, 0.7, 1.8 * VT).toExponential(6)} N=1.8)\n.op`,
    probes: [{ ng: 'm', key: 'd1:K' }, { ng: 'x', key: 'r:A' }], dc: { relTol: 3e-3, absTol: 3e-3 },
  },
  {
    name: 'NPN 2N2222 switch: 5 V, 100k base, 1k collector (BF 150)',
    comps: [V5, GND, R('rb', 1e5), R('rc', 1e3), { id: 'q', kind: 'bjt-2n2222' }],
    wires: [W_('1', ['v', 'OUT'], ['rb', 'A']), W_('2', ['rb', 'B'], ['q', 'B']), W_('3', ['v', 'OUT'], ['rc', 'A']), W_('4', ['rc', 'B'], ['q', 'C']), W_('5', ['q', 'E'], ['g', 'GND'])],
    netlist: 'V1 cc 0 5\nRB cc b 100k\nRC cc c 1k\nQ1 c b 0 QN\n.model QN NPN(IS=1e-14 BF=150 BR=1)\n.op',
    probes: [{ ng: 'b', key: 'q:B' }, { ng: 'c', key: 'q:C' }], dc: { relTol: 5e-3, absTol: 5e-3 },
  },
  {
    name: 'NPN active region: 10 V, 470k base, 1k collector (tests beta, not saturation)',
    comps: [{ id: 'v', kind: 'power-5v', props: { voltage: 10 } }, GND, R('rb', 4.7e5), R('rc', 1e3), { id: 'q', kind: 'bjt-2n2222' }],
    wires: [W_('1', ['v', 'OUT'], ['rb', 'A']), W_('2', ['rb', 'B'], ['q', 'B']), W_('3', ['v', 'OUT'], ['rc', 'A']), W_('4', ['rc', 'B'], ['q', 'C']), W_('5', ['q', 'E'], ['g', 'GND'])],
    netlist: 'V1 cc 0 10\nRB cc b 470k\nRC cc c 1k\nQ1 c b 0 QN\n.model QN NPN(IS=1e-14 BF=150 BR=1)\n.op',
    probes: [{ ng: 'b', key: 'q:B' }, { ng: 'c', key: 'q:C' }], dc: { relTol: 5e-3, absTol: 5e-3 },
  },
  {
    name: 'NPN emitter degeneration: 10 V, base divider 47k/10k, RE 1k, RC 2.2k',
    comps: [{ id: 'v', kind: 'power-5v', props: { voltage: 10 } }, GND, R('r1', 4.7e4), R('r2', 1e4), R('rc', 2200), R('re', 1000), { id: 'q', kind: 'bjt-2n2222' }],
    wires: [W_('1', ['v', 'OUT'], ['r1', 'A']), W_('2', ['r1', 'B'], ['r2', 'A']), W_('3', ['r2', 'B'], ['g', 'GND']), W_('4', ['r1', 'B'], ['q', 'B']), W_('5', ['v', 'OUT'], ['rc', 'A']), W_('6', ['rc', 'B'], ['q', 'C']), W_('7', ['q', 'E'], ['re', 'A']), W_('8', ['re', 'B'], ['g', 'GND'])],
    netlist: 'V1 cc 0 10\nR1 cc b 47k\nR2 b 0 10k\nRC cc c 2.2k\nRE e 0 1k\nQ1 c b e QN\n.model QN NPN(IS=1e-14 BF=150 BR=1)\n.op',
    probes: [{ ng: 'b', key: 'q:B' }, { ng: 'e', key: 'q:E' }, { ng: 'c', key: 'q:C' }], dc: { relTol: 5e-3, absTol: 5e-3 },
  },
  {
    name: 'N-MOSFET level 1 low side (IRLZ44N: Vth 1.5, kp 13), gate 1.6 V, 100 ohm drain',
    comps: [V5, { id: 'vg', kind: 'power-5v', props: { voltage: 1.6 } }, GND, R('rd', 100), { id: 'm', kind: 'mosfet-irlz44n' }],
    wires: [W_('1', ['v', 'OUT'], ['rd', 'A']), W_('2', ['rd', 'B'], ['m', 'D']), W_('3', ['vg', 'OUT'], ['m', 'G']), W_('4', ['m', 'S'], ['g', 'GND'])],
    netlist: 'V1 cc 0 5\nVG g 0 1.6\nRD cc d 100\nM1 d g 0 0 NM W=1u L=1u\n.model NM NMOS(LEVEL=1 VTO=1.5 KP=13.0)\n.op',
    probes: [{ ng: 'd', key: 'm:D' }], dc: { relTol: 5e-3, absTol: 5e-3 },
  },
  {
    name: 'zener 5.1 V reverse biased from 9 V through 1k',
    comps: [{ id: 'v', kind: 'power-5v', props: { voltage: 9 } }, GND, R('r', 1e3), { id: 'z', kind: 'diode-zener-5v1' }],
    wires: [W_('1', ['v', 'OUT'], ['r', 'A']), W_('2', ['r', 'B'], ['z', 'K']), W_('3', ['z', 'A'], ['g', 'GND'])],
    netlist: `V1 in 0 9\nR1 in x 1k\nD1 0 x ZD\n.model ZD D(IS=${dIs} N=1.8 BV=5.1 IBV=1m)\n.op`,
    probes: [{ ng: 'x', key: 'r:B' }], dc: { relTol: 2e-2, absTol: 0.1 },
  },
  {
    name: 'PNP 2N3906 high side, active: 5 V, 470k base to GND, 1k collector load',
    comps: [V5, GND, R('rb', 4.7e5), R('rc', 1e3), { id: 'q', kind: 'bjt-2n3906' }],
    wires: [W_('1', ['v', 'OUT'], ['q', 'E']), W_('2', ['q', 'B'], ['rb', 'A']), W_('3', ['rb', 'B'], ['g', 'GND']), W_('4', ['q', 'C'], ['rc', 'A']), W_('5', ['rc', 'B'], ['g', 'GND'])],
    netlist: 'V1 cc 0 5\nRB b 0 470k\nRC c 0 1k\nQ1 c b cc QP\n.model QP PNP(IS=1e-14 BF=150 BR=1)\n.op',
    probes: [{ ng: 'b', key: 'q:B' }, { ng: 'c', key: 'q:C' }], dc: { relTol: 5e-3, absTol: 5e-3 },
  },
  {
    name: 'N-MOSFET saturation: IRLZ44N, gate 1.6 V, 10 ohm drain',
    comps: [V5, { id: 'vg', kind: 'power-5v', props: { voltage: 1.6 } }, GND, R('rd', 10), { id: 'm', kind: 'mosfet-irlz44n' }],
    wires: [W_('1', ['v', 'OUT'], ['rd', 'A']), W_('2', ['rd', 'B'], ['m', 'D']), W_('3', ['vg', 'OUT'], ['m', 'G']), W_('4', ['m', 'S'], ['g', 'GND'])],
    netlist: 'V1 cc 0 5\nVG g 0 1.6\nRD cc d 10\nM1 d g 0 0 NM W=1u L=1u\n.model NM NMOS(LEVEL=1 VTO=1.5 KP=13.0)\n.op',
    probes: [{ ng: 'd', key: 'm:D' }], dc: { relTol: 5e-3, absTol: 5e-3 },
  },
  {
    name: 'bridge rectifier MB10S, DC: AC1 5 V, AC2 GND, 1k load on +/-',
    comps: [V5, GND, R('r', 1e3), { id: 'b', kind: 'bridge-rectifier' }],
    wires: [W_('1', ['v', 'OUT'], ['b', 'AC1']), W_('2', ['b', 'AC2'], ['g', 'GND']), W_('3', ['b', 'PLUS'], ['r', 'A']), W_('4', ['r', 'B'], ['b', 'MINUS']), W_('5', ['b', 'MINUS'], ['g', 'GND'])],
    netlist: `V1 ac1 0 5\nD1 ac1 p DIO\nD2 0 p DIO\nD3 m ac1 DIO\nD4 m 0 DIO\nR1 p m 1k\nV0 m 0 0\n.model DIO D(IS=${dIs} N=1.8)\n.op`,
    knownGap: 'solver throws TypeError on bridge-rectifier (behavior diode, pins AC1/AC2/PLUS/MINUS have no A/K); see golden it.fails',
    probes: [{ ng: 'p', key: 'r:A' }], dc: { relTol: 5e-2, absTol: 0.05 },
  },
  {
    name: 'LM358 follower of a 1.25 V divider (gain 1e5, 25 ohm out, rail limits as documented)',
    comps: [V5, GND, R('ra', 3e3), R('rb', 1e3), { id: 'o', kind: 'lm358' }],
    wires: [W_('1', ['v', 'OUT'], ['ra', 'A']), W_('2', ['ra', 'B'], ['rb', 'A']), W_('3', ['rb', 'B'], ['g', 'GND']), W_('4', ['ra', 'B'], ['o', 'IN1+']), W_('5', ['o', 'IN1-'], ['o', 'OUT1']), W_('6', ['v', 'OUT'], ['o', 'VCC']), W_('7', ['g', 'GND'], ['o', 'GND'])],
    netlist: 'V1 cc 0 5\nRA cc p 3k\nRB p 0 1k\nB1 e 0 V=min(max(1e5*(v(p)-v(m)),0.01),4.8)\nRO e m 25\n.op',
    probes: [{ ng: 'm', key: 'o:OUT1' }], dc: { relTol: 5e-3, absTol: 5e-3 },
  },
  {
    name: 'RC step tau 0.1 s, solver dt 20 ms',
    comps: [V5, GND, R('r', 1e4), { id: 'c', kind: 'capacitor-ceramic', props: { capacitanceUf: 10 } }],
    wires: [W_('1', ['v', 'OUT'], ['r', 'A']), W_('2', ['r', 'B'], ['c', 'A']), W_('3', ['c', 'B'], ['g', 'GND'])],
    netlist: 'V1 in 0 5\nR1 in out 10k\nC1 out 0 10u IC=0',
    probes: [{ ng: 'out', key: 'c:A' }], tran: { dt: 0.02, steps: 50, at: [0.1, 0.2, 0.4, 0.6, 1.0], relTol: 0.02, absTol: 0.02, ngStep: '1m' },
  },
  {
    name: 'RL step tau 1 ms, solver dt 0.1 ms',
    comps: [V5, GND, { id: 'l', kind: 'inductor', props: { inductanceMh: 100 } }, R('r', 100)],
    wires: [W_('1', ['v', 'OUT'], ['l', 'A']), W_('2', ['l', 'B'], ['r', 'A']), W_('3', ['r', 'B'], ['g', 'GND'])],
    netlist: 'V1 in 0 5\nL1 in out 100m IC=0\nR1 out 0 100',
    probes: [{ ng: 'out', key: 'r:A' }], tran: { dt: 1e-4, steps: 50, at: [1e-4, 5e-4, 1e-3, 2e-3, 5e-3], relTol: 0.03, absTol: 0.03, ngStep: '5u' },
  },
  {
    name: 'diode charging a capacitor (nonlinear + reactive): 5 V, D, C 10 uF, 10k bleed, dt 5 ms',
    knownGap: 'node overshoots the 5 V source (up to 5.76 V); see src/__tests__/golden/circuits.test.ts diode+C overshoot',
    comps: [V5, GND, { id: 'd', kind: 'diode-1n4007' }, { id: 'c', kind: 'capacitor-ceramic', props: { capacitanceUf: 10 } }, R('rl', 1e4)],
    wires: [W_('1', ['v', 'OUT'], ['d', 'A']), W_('2', ['d', 'K'], ['c', 'A']), W_('3', ['c', 'B'], ['g', 'GND']), W_('4', ['d', 'K'], ['rl', 'A']), W_('5', ['rl', 'B'], ['g', 'GND'])],
    netlist: `V1 in 0 5\nD1 in out DIO\nC1 out 0 10u IC=0\nR1 out 0 10k\n.model DIO D(IS=${dIs} N=1.8)`,
    probes: [{ ng: 'out', key: 'c:A' }], tran: { dt: 0.005, steps: 100, at: [0.005, 0.02, 0.05, 0.1, 0.3, 0.5], relTol: 0.03, absTol: 0.03, ngStep: '0.5m' },
  },
];

const ngspice = process.env.NGSPICE || 'ngspice';
try { execFileSync(ngspice, ['-v'], { stdio: 'ignore' }); } catch {
  console.error('\n*** NGSPICE COMPARE FAILED: ngspice not found (set NGSPICE=/path/to/ngspice or install it). Never skipped silently. ***\n');
  process.exit(1);
}

const dir = mkdtempSync(join(tmpdir(), 'ngspice-compare-'));
const rows: string[] = [];
let failures = 0;
for (const c of CASES) {
  const rowsBefore = rows.length;
  const out = join(dir, 'out.txt');
  const probes = c.probes.map((p) => `v(${p.ng})`).join(' ');
  const analysis = c.tran ? `.tran ${c.tran.ngStep} ${c.tran.dt * c.tran.steps} uic` : '';
  const netlist = c.netlist.replace(/^\.op$/m, '');
  const cir = `${c.name}\n${netlist}\n${analysis}\n.control\nset wr_vecnames\n${c.tran ? 'run' : 'op'}\nwrdata ${out} ${probes}\n.endc\n.end\n`;
  writeFileSync(join(dir, 'c.cir'), cir);
  try { execFileSync(ngspice, ['-b', join(dir, 'c.cir')], { cwd: dir, stdio: ['ignore', 'pipe', 'pipe'], timeout: 60000 }); }
  catch (e) { console.error(`FAIL  ${c.name}: ngspice error\n${(e as { stdout?: Buffer }).stdout?.toString().slice(-600) ?? e}`); failures++; continue; }
  const table = readFileSync(out, 'utf8').trim().split('\n').slice(1).map((l) => l.trim().split(/\s+/).map(Number));
  // wrdata layout: per probe a (x, value) column pair.
  const ngAt = (probe: number, t: number) => {
    let best = table[0]; for (const r of table) if (Math.abs(r[0] - t) < Math.abs(best[0] - t)) best = r;
    return best[probe * 2 + 1];
  };
  const proj = circuit(c.comps, c.wires);
  if (c.tran) {
    const { trace } = run(proj, c.tran.steps, c.tran.dt);
    for (const t of c.tran.at) {
      const frame = Math.round(t / c.tran.dt) - 1;
      c.probes.forEach((p, i) => {
        const sim = trace[frame].nodeVoltages[p.key]; const ng = ngAt(i, t);
        const err = Math.abs(sim - ng); const ok = err <= Math.max(c.tran!.absTol, Math.abs(ng) * c.tran!.relTol);
        const tag = ok ? 'PASS' : c.knownGap ? 'KNOWN-GAP' : 'FAIL';
        if (tag === 'FAIL') failures++;
        rows.push(`${tag}  ${c.name} @t=${t}s ${p.key}: ours ${sim.toFixed(4)}  ngspice ${ng.toFixed(4)}  err ${err.toExponential(2)}`);
      });
    }
  } else {
    let tel: ReturnType<typeof run>['tel'];
    try { tel = run(proj, 3, 0.02).tel; } catch (e) { failures += c.knownGap ? 0 : 1; rows.push(`${c.knownGap ? 'KNOWN-GAP' : 'FAIL'}  ${c.name}: our solver threw ${(e as Error).message}`); continue; }
    c.probes.forEach((p, i) => {
      const sim = tel.nodeVoltages[p.key]; const ng = table[0][i * 2 + 1];
      const err = Math.abs(sim - ng); const ok = err <= Math.max(c.dc!.absTol, Math.abs(ng) * c.dc!.relTol);
      const tag = ok ? 'PASS' : c.knownGap ? 'KNOWN-GAP' : 'FAIL';
      if (tag === 'FAIL') failures++;
      rows.push(`${tag}  ${c.name} ${p.key}: ours ${sim.toFixed(5)}  ngspice ${ng.toFixed(5)}  err ${err.toExponential(2)}`);
    });
  }
  if (c.knownGap && !rows.slice(rowsBefore).some((r) => r.startsWith('KNOWN-GAP'))) { failures++; rows.push(`FAIL  ${c.name}: now matches ngspice, remove knownGap`); }
}
console.log(rows.join('\n'));
const gaps = rows.filter((r) => r.startsWith('KNOWN-GAP')).length;
if (gaps) console.log(`\n${gaps} comparison(s) are documented known gaps (not counted as failures).`);
console.log(failures ? `\n*** SOLVER VS NGSPICE: ${failures} comparison(s) outside tolerance ***` : `\nSolver matches ngspice on all ${rows.length} comparisons.`);
process.exit(failures ? 1 : 0);
