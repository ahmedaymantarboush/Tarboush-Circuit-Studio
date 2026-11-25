#!/usr/bin/env node
// Local ngspice cross-check (item H). GitHub Actions are OFF for this repo: this
// script is the way to validate the solver's physics against real ngspice locally.
//
// Each case below is the SAME circuit as a golden vitest, with the expected value
// from closed-form physics (not from our simulator). ngspice computes its own
// answer; we check it lands within tolerance of the closed form. That keeps
// ngspice honest as a reference instead of letting it define correctness.
//
// LOUD FAILURE: if ngspice is not installed this exits 1 with instructions.
// It never silently passes.
//
// Usage: node scripts/ngspice-crosscheck.mjs
// Install: https://ngspice.sourceforge.io/download.html (or `brew install ngspice`, `apt install ngspice`)
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

let ngspice;
try {
  ngspice = execFileSync(process.platform === 'win32' ? 'where' : 'command', process.platform === 'win32' ? ['ngspice'] : ['-v', 'ngspice'], { stdio: ['ignore', 'pipe', 'ignore'], shell: process.platform !== 'win32' }).toString().trim().split('\n')[0];
} catch {
  ngspice = null;
}
if (!ngspice) {
  console.error('');
  console.error('*** NGSPICE CROSS-CHECK FAILED: ngspice is not installed or not on PATH. ***');
  console.error('*** This check never skips silently. Install ngspice and re-run:      ***');
  console.error('***   brew install ngspice   |   apt install ngspice                 ***');
  console.error('***   https://ngspice.sourceforge.io/download.html                  ***');
  console.error('');
  process.exit(1);
}
console.log(`ngspice found: ${ngspice}`);

// Same Shockley pinning as spiceSolver.ts: I(Vf) = iRef at the catalog (vfCurrentMa, vf) point.
const isFromVf = (iRef, vf, nVt) => Math.max(1e-24, iRef / (Math.exp(vf / nVt) - 1));
const VT = 0.02585;

const CASES = [
  {
    name: 'diode 1N4007 + 1k from 5 V: resistor node ~4.25 V',
    // isSat pinned through (5 mA, 0.75 V), n=1.8 — same as the catalog diode.
    netlist: `
V1 in 0 5
R1 in out 1k
D1 out 0 DIO
.model DIO D(IS=${isFromVf(0.005, 0.75, 1.8 * VT).toExponential(4)} N=1.8)
.op
.print op v(out)
.end`,
    checks: [{ re: /v\(out\)\s*=\s*([-\d.e+]+)/i, expected: 4.25, tol: 0.02 }],
  },
  {
    name: 'LED (Vf 1.85 at 15 mA) + 220 ohm from 5 V: current ~14.3 mA',
    netlist: `
V1 in 0 5
R1 in out 220
D1 out 0 LED
.model LED D(IS=${isFromVf(0.015, 1.85, 2.0 * VT).toExponential(4)} N=2.0)
.op
.print op i(v1)
.end`,
    checks: [{ re: /i\(v1\)\s*=\s*([-\d.e+]+)/i, expected: -0.01432, tol: 0.03 }],
  },
  {
    name: 'NPN 2N2222 switch: 5 V, 100k base, 1k collector: Vc < 2.5 V, Vb ~0.7 V',
    netlist: `
V1 cc 0 5
RB cc b 100k
RC cc c 1k
Q1 c b 0 Q2N2222
.model Q2N2222 NPN(IS=1e-14 BF=150 BR=1)
.op
.print op v(c) v(b)
.end`,
    checks: [
      { re: /v\(c\)\s*=\s*([-\d.e+]+)/i, expected: 1.5, tol: 1.0 },
      { re: /v\(b\)\s*=\s*([-\d.e+]+)/i, expected: 0.7, tol: 0.15 },
    ],
  },
  {
    name: 'RC step tau=0.1 s: v(out) at 1 s ~ 5(1-e^-10) = 4.99977 V',
    netlist: `
V1 in 0 PULSE(0 5 0 1u 1u 10 20)
R1 in out 10k
C1 out 0 10u IC=0
.tran 20m 1.2 uic
.control
  run
  wrdata RCOUT v(out)
.endc
.end`,
    dataFile: 'RCOUT', atTime: 1.0, expected: 4.99977, tol: 0.01,
  },
  {
    name: 'RL step tau=1 ms: v(out) at 1 ms ~ 3.16 V (63% of 5 V)',
    netlist: `
V1 in 0 PULSE(0 5 0 1n 1n 10m 20m)
L1 in out 100m IC=0
R1 out 0 100
.tran 5u 1.2m uic
.control
  run
  wrdata RLOUT v(out)
.endc
.end`,
    dataFile: 'RLOUT', atTime: 1e-3, expected: 3.16, tol: 0.05,
  },
  {
    name: 'zener 5.1 V: 12 V through 1k clamps at ~5.1 V',
    netlist: `
V1 in 0 12
R1 in out 1k
D1 0 out DZ
.model DZ D(BV=5.1 IBV=5m N=1)
.op
.print op v(out)
.end`,
    checks: [{ re: /v\(out\)\s*=\s*([-\d.e+]+)/i, expected: 5.1, tol: 0.06 }],
  },
];

const dir = mkdtempSync(join(tmpdir(), 'ngspice-xcheck-'));
let failures = 0;
for (const c of CASES) {
  const cir = join(dir, 'case.cir');
  writeFileSync(cir, c.name + '\n' + c.netlist + '\n');
  let out = '';
  try {
    out = execFileSync(ngspice, ['-b', cir], { cwd: dir, stdio: ['ignore', 'pipe', 'pipe'], timeout: 60000 }).toString();
  } catch (e) {
    console.error(`FAIL  ${c.name}: ngspice exited non-zero\n${e.stdout?.toString() ?? e.message}`);
    failures++;
    continue;
  }
  if (c.dataFile) {
    const rows = readFileSync(join(dir, c.dataFile), 'utf8').trim().split('\n').map((l) => l.trim().split(/\s+/).map(Number));
    let best = rows[0];
    for (const r of rows) if (Math.abs(r[0] - c.atTime) < Math.abs(best[0] - c.atTime)) best = r;
    const ok = Math.abs(best[1] - c.expected) <= c.tol * Math.max(1, Math.abs(c.expected));
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${c.name}  [ngspice: ${best[1].toPrecision(4)} @ t=${best[0]}]`);
    if (!ok) failures++;
  } else {
    for (const chk of c.checks) {
      const m = out.match(chk.re);
      const val = m ? Number(m[1]) : NaN;
      const ok = Number.isFinite(val) && Math.abs(val - chk.expected) <= chk.tol * Math.max(1, Math.abs(chk.expected));
      console.log(`${ok ? 'PASS' : 'FAIL'}  ${c.name}  [ngspice: ${Number.isFinite(val) ? val.toPrecision(4) : 'no match'}]`);
      if (!ok) failures++;
    }
  }
}
if (failures > 0) {
  console.error(`\n*** NGSPICE CROSS-CHECK FAILED: ${failures} case(s) outside tolerance. ***`);
  process.exit(1);
}
console.log('\nAll ngspice cross-checks passed.');
