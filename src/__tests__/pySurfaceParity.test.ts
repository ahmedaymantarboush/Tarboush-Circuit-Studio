// Parity of the first-hour MicroPython surface against python3.
//
// The python3 column is produced by running python3 during the test, not from a stored
// file, so the expectations cannot drift when the sandbox python changes. Every case
// runs in a fresh esp32-s3 engine in micropython mode and the serial text is compared
// with what python3 printed for the same program.
//
// A disagreement is only allowed when it is listed in GAPS, with a reason and the ledger
// row that records it. Two rules keep the list honest: a listed gap that starts agreeing
// fails the suite (the list can only shrink), and a listed gap that changes between loud
// and silent fails too (the shape of the gap is part of the decision).
import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { SimulationEngine } from '../simulation/simulationEngine';

interface Case { id: string; code: string }

const CASES: Case[] = [
  { id: "L1", code: "print([3,1,2].sort())" },
  { id: "L2", code: "print([1,2,3].count(2))" },
  { id: "L3", code: "print([1,2,3].index(2))" },
  { id: "L4", code: "print([1,2,3].pop())" },
  { id: "L5", code: "print([1,2,3].append(4))" },
  { id: "L6", code: "print([1,2].extend([3]))" },
  { id: "L7", code: "print([1,2,3].insert(1,9))" },
  { id: "L8", code: "print([1,2,3].remove(2))" },
  { id: "L9", code: "print([1,2,3].reverse())" },
  { id: "L10", code: "print([1,2,3].copy())" },
  { id: "L11", code: "print([1,2,3].clear())" },
  { id: "L12", code: "print([1,2,3].count(9))" },
  { id: "T1", code: "print(\"abc\".upper())" },
  { id: "T2", code: "print(\"ABC\".lower())" },
  { id: "T3", code: "print(\" abc \".strip())" },
  { id: "T4", code: "print(\"abc\".replace(\"b\",\"x\"))" },
  { id: "T5", code: "print(\"a,b\".split(\",\"))" },
  { id: "T6", code: "print(\"-\".join([\"a\",\"b\"]))" },
  { id: "T7", code: "print(\"abc\".find(\"b\"))" },
  { id: "T8", code: "print(\"abc\".startswith(\"a\"))" },
  { id: "T9", code: "print(\"abc\".endswith(\"c\"))" },
  { id: "T10", code: "print(\"abc\".index(\"b\"))" },
  { id: "T11", code: "print(\"abc\".count(\"a\"))" },
  { id: "T12", code: "print(\"abc\".isdigit())" },
  { id: "T13", code: "print(\"123\".isdigit())" },
  { id: "T14", code: "print(\"abc\".isalpha())" },
  { id: "T15", code: "print(\"abc\".zfill(5))" },
  { id: "T16", code: "print(\"abc\".title())" },
  { id: "T17", code: "print(\"abc\".capitalize())" },
  { id: "T18", code: "print(\"abc\".format(1))" },
  { id: "T19", code: "print(\"a b\".split())" },
  { id: "T20", code: "print(\"abc\".lstrip(\"a\"))" },
  { id: "T21", code: "print(\"abc\".rstrip(\"c\"))" },
  { id: "T22", code: "print(\"abc\"[1])" },
  { id: "T23", code: "print(\"abc\".encode())" },
  { id: "D1", code: "print({}.get(\"a\"))" },
  { id: "D2", code: "print({\"a\":1}.get(\"b\",0))" },
  { id: "D3", code: "print({\"a\":1}.keys())" },
  { id: "D4", code: "print({\"a\":1}.values())" },
  { id: "D5", code: "print({\"a\":1}.items())" },
  { id: "D6", code: "print({\"a\":1}.pop(\"a\"))" },
  { id: "D7", code: "print({\"a\":1}.setdefault(\"b\",2))" },
  { id: "D8", code: "print({\"a\":1}.update({\"b\":2}))" },
  { id: "D9", code: "print({\"a\":1}.copy())" },
  { id: "D10", code: "print({\"a\":1}.clear())" },
  { id: "D11", code: "print((1,2).count(1))" },
  { id: "D12", code: "print((1,2).index(2))" },
  { id: "D13", code: "print((1,2)[0])" },
  { id: "B1", code: "print(len(\"abc\"))" },
  { id: "B2", code: "print(len([1,2]))" },
  { id: "B3", code: "print(int(\"42\"))" },
  { id: "B4", code: "print(int(3.7))" },
  { id: "B5", code: "print(float(\"1.5\"))" },
  { id: "B6", code: "print(float(2))" },
  { id: "B7", code: "print(str(42))" },
  { id: "B8", code: "print(str(2.0))" },
  { id: "B9", code: "print(list(\"ab\"))" },
  { id: "B10", code: "print(tuple([1,2]))" },
  { id: "B11", code: "print(sum([1,2,3]))" },
  { id: "B12", code: "print(sum([1,2,3],10))" },
  { id: "B13", code: "print(min([3,1,2]))" },
  { id: "B14", code: "print(max([3,1,2]))" },
  { id: "B15", code: "print(min(3,1,2))" },
  { id: "B16", code: "print(abs(-5))" },
  { id: "B17", code: "print(abs(-2.5))" },
  { id: "B18", code: "print(round(2.567,2))" },
  { id: "B19", code: "print(round(2.5))" },
  { id: "B20", code: "print(sorted([3,1,2]))" },
  { id: "B21", code: "print(sorted([3,1,2],reverse=True))" },
  { id: "B22", code: "print(list(range(3)))" },
  { id: "B23", code: "print(list(enumerate([\"a\"])))" },
  { id: "B24", code: "print(list(zip([1],[2])))" },
  { id: "B25", code: "print(list(map(str,[1,2])))" },
  { id: "B26", code: "print(list(filter(None,[0,1,2])))" },
  { id: "B27", code: "print(any([0,1]))" },
  { id: "B28", code: "print(all([1,0]))" },
  { id: "B29", code: "print(next(iter([5])))" },
  { id: "B30", code: "print(bool(0))" },
  { id: "B31", code: "print(bool(\"\"))" },
  { id: "B32", code: "print(chr(65))" },
  { id: "B33", code: "print(ord(\"A\"))" },
  { id: "B34", code: "print(hex(255))" },
  { id: "B35", code: "print(bin(5))" },
  { id: "B36", code: "print(oct(8))" },
  { id: "B37", code: "print(pow(2,10))" },
  { id: "B38", code: "print(divmod(7,2))" },
  { id: "B39", code: "print(repr(\"a\"))" },
  { id: "B40", code: "print(type(1))" },
  { id: "B41", code: "print(isinstance(1,int))" },
  { id: "B42", code: "print(sorted([\"b\",\"a\"]))" },
  { id: "O1", code: "print(1+1)" },
  { id: "O2", code: "print(7/2)" },
  { id: "O3", code: "print(7//2)" },
  { id: "O4", code: "print(7%2)" },
  { id: "O5", code: "print(2**10)" },
  { id: "O6", code: "print(2**0.5)" },
  { id: "O7", code: "print(\"a\"+\"b\")" },
  { id: "O8", code: "print(\"ab\"*3)" },
  { id: "O9", code: "print([1]+[2])" },
  { id: "O10", code: "print([1]*3)" },
  { id: "O11", code: "print([1]*0)" },
  { id: "O12", code: "print(1==1.0)" },
  { id: "O13", code: "print(1<2)" },
  { id: "O14", code: "print(not 0)" },
  { id: "O15", code: "print(0 or \"x\")" },
  { id: "O16", code: "print(1 and 2)" },
  { id: "O17", code: "print(1 in [1,2])" },
  { id: "O18", code: "print(\"b\" in \"abc\")" },
  { id: "O19", code: "print(-5//2)" },
  { id: "O20", code: "print(7/0)" },
  { id: "R1", code: "print((5).bit_length())" },
  { id: "R2", code: "print((2.0).real)" },
  { id: "R3", code: "print([1]*[2][0])" },
  { id: "R4", code: "print((5).real)" },
  { id: "R5", code: "print((2).real)" },
  { id: "R6", code: "print(5.0.bit_length())" },
  { id: "V1", code: "n = 5\nprint(n.bit_length())" },
  { id: "V2", code: "x = 2.0\nprint(x.real)" },
  { id: "V3", code: "n = [2]\nprint([1] * n[0])" },
  { id: "V4", code: "d = {\"a\": 1}\nprint(d.get(\"a\"))" },
  { id: "V5", code: "print({\"a\": 1})" },
  { id: "V6", code: "print((1, 2))" },
  { id: "V7", code: "print((1, 2).count(1))" },
];

interface Gap {
  /** What is wrong, in one sentence. */
  why: string;
  /** The known-gaps ledger row that records it, or null while no row exists. */
  row: string | null;
  /** Whether the simulator says anything on the Sim bus for this case. */
  notice: boolean;
}

const GAPS: Record<string, Gap> = {
  "B8": { why: "a float value is not told apart from an int, so str(2.0) prints 2", row: "fw-mpy-float-value-model", notice: false },
  "B6": { why: "same value model: float(2) prints 2 rather than 2.0, this one notices", row: "fw-mpy-float-value-model", notice: true },
  "V2": { why: "the float-ness is gone once it is in a variable, so x.real prints 2", row: "fw-mpy-float-value-model", notice: false },
  "R2": { why: "the float-ness is gone once it is in a variable or a literal is evaluated, so (2.0).real prints 2", row: "fw-mpy-float-value-model", notice: false },
  "B9": { why: "the builtin is not implemented and prints 0 behind a notice", row: "fw-mpy-builtins-not-implemented", notice: true },
  "B10": { why: "the builtin is not implemented and prints 0 behind a notice", row: "fw-mpy-builtins-not-implemented", notice: true },
  "B11": { why: "the builtin is not implemented and prints 0 behind a notice", row: "fw-mpy-builtins-not-implemented", notice: true },
  "B12": { why: "the builtin is not implemented and prints 0 behind a notice", row: "fw-mpy-builtins-not-implemented", notice: true },
  "B20": { why: "the builtin is not implemented and prints 0 behind a notice", row: "fw-mpy-builtins-not-implemented", notice: true },
  "B21": { why: "the builtin is not implemented and prints 0 behind a notice", row: "fw-mpy-builtins-not-implemented", notice: true },
  "B22": { why: "the builtin is not implemented and prints 0 behind a notice", row: "fw-mpy-builtins-not-implemented", notice: true },
  "B23": { why: "the builtin is not implemented and prints 0 behind a notice", row: "fw-mpy-builtins-not-implemented", notice: true },
  "B24": { why: "the builtin is not implemented and prints 0 behind a notice", row: "fw-mpy-builtins-not-implemented", notice: true },
  "B25": { why: "the builtin is not implemented and prints 0 behind a notice", row: "fw-mpy-builtins-not-implemented", notice: true },
  "B26": { why: "the builtin is not implemented and prints 0 behind a notice", row: "fw-mpy-builtins-not-implemented", notice: true },
  "B27": { why: "the builtin is not implemented and prints 0 behind a notice", row: "fw-mpy-builtins-not-implemented", notice: true },
  "B28": { why: "the builtin is not implemented and prints 0 behind a notice", row: "fw-mpy-builtins-not-implemented", notice: true },
  "B29": { why: "the builtin is not implemented and prints 0 behind a notice", row: "fw-mpy-builtins-not-implemented", notice: true },
  "B32": { why: "the builtin is not implemented and prints 0 behind a notice", row: "fw-mpy-builtins-not-implemented", notice: true },
  "B33": { why: "the builtin is not implemented and prints 0 behind a notice", row: "fw-mpy-builtins-not-implemented", notice: true },
  "B34": { why: "the builtin is not implemented and prints 0 behind a notice", row: "fw-mpy-builtins-not-implemented", notice: true },
  "B35": { why: "the builtin is not implemented and prints 0 behind a notice", row: "fw-mpy-builtins-not-implemented", notice: true },
  "B36": { why: "the builtin is not implemented and prints 0 behind a notice", row: "fw-mpy-builtins-not-implemented", notice: true },
  "B38": { why: "the builtin is not implemented and prints 0 behind a notice", row: "fw-mpy-builtins-not-implemented", notice: true },
  "B39": { why: "the builtin is not implemented and prints 0 behind a notice", row: "fw-mpy-builtins-not-implemented", notice: true },
  "B40": { why: "the builtin is not implemented and prints 0 behind a notice", row: "fw-mpy-builtins-not-implemented", notice: true },
  "B41": { why: "the builtin is not implemented and prints 0 behind a notice", row: "fw-mpy-builtins-not-implemented", notice: true },
  "B42": { why: "the builtin is not implemented and prints 0 behind a notice", row: "fw-mpy-builtins-not-implemented", notice: true },
  "D1": { why: "a dict literal is not modelled and stops the statement, so the line prints nothing", row: "fw-mpy-dict-literal-truncates-file", notice: true },
  "D2": { why: "a dict literal is not modelled and stops the statement, so the line prints nothing", row: "fw-mpy-dict-literal-truncates-file", notice: true },
  "D3": { why: "a dict literal is not modelled and stops the statement, so the line prints nothing", row: "fw-mpy-dict-literal-truncates-file", notice: true },
  "D4": { why: "a dict literal is not modelled and stops the statement, so the line prints nothing", row: "fw-mpy-dict-literal-truncates-file", notice: true },
  "D5": { why: "a dict literal is not modelled and stops the statement, so the line prints nothing", row: "fw-mpy-dict-literal-truncates-file", notice: true },
  "D6": { why: "a dict literal is not modelled and stops the statement, so the line prints nothing", row: "fw-mpy-dict-literal-truncates-file", notice: true },
  "D7": { why: "a dict literal is not modelled and stops the statement, so the line prints nothing", row: "fw-mpy-dict-literal-truncates-file", notice: true },
  "D8": { why: "a dict literal is not modelled and stops the statement, so the line prints nothing", row: "fw-mpy-dict-literal-truncates-file", notice: true },
  "D9": { why: "a dict literal is not modelled and stops the statement, so the line prints nothing", row: "fw-mpy-dict-literal-truncates-file", notice: true },
  "D10": { why: "a dict literal is not modelled and stops the statement, so the line prints nothing", row: "fw-mpy-dict-literal-truncates-file", notice: true },
  "V4": { why: "a dict literal is not modelled and stops the statement, so the line prints nothing", row: "fw-mpy-dict-literal-truncates-file", notice: true },
  "V5": { why: "a dict literal is not modelled and stops the statement, so the line prints nothing", row: "fw-mpy-dict-literal-truncates-file", notice: true },
  "D11": { why: "a tuple is not modelled and prints as separate arguments", row: "fw-mpy-unmodelled-expr-placeholder-value", notice: true },
  "D12": { why: "a tuple is not modelled and prints as separate arguments", row: "fw-mpy-unmodelled-expr-placeholder-value", notice: true },
  "D13": { why: "a tuple is not modelled and prints as separate arguments", row: "fw-mpy-unmodelled-expr-placeholder-value", notice: true },
  "V6": { why: "a tuple is not modelled and prints as separate arguments", row: "fw-mpy-unmodelled-expr-placeholder-value", notice: true },
  "R6": { why: "a float literal followed by an attribute is read as a name, so the attribute is never evaluated and the literal itself prints", row: "fw-mpy-float-literal-attribute-read-as-a-name", notice: true },
  "V7": { why: "a tuple is not modelled and prints as separate arguments", row: "fw-mpy-unmodelled-expr-placeholder-value", notice: true },
  "O20": { why: "an uncaught exception prints a traceback with no file or line frames", row: "fw-mpy-traceback-has-no-file-line-frames", notice: true },
  "R1": { why: "bit_length on a number reads 0 with no notice; no ledger row yet", row: null, notice: false },
  "V1": { why: "bit_length through a variable reads 0 with no notice; no ledger row yet", row: null, notice: false },
  "V3": { why: "a list repeat by a variable-held count gives 1 instead of the list, silently; no ledger row yet", row: null, notice: false },
  "L10": { why: "list.copy() returns None instead of the list, behind a partial-model notice; no ledger row yet", row: null, notice: true },
  "T15": { why: "str.zfill returns 0 behind a partial-model notice; no ledger row yet", row: null, notice: true },
  "T16": { why: "str.title returns 0 behind a partial-model notice; no ledger row yet", row: null, notice: true },
  "T17": { why: "str.capitalize returns 0 behind a partial-model notice; no ledger row yet", row: null, notice: true },
  "T23": { why: "str.encode returns 0 behind a partial-model notice; no ledger row yet", row: null, notice: true },
};

// Gaps with no ledger row yet. Listed here so the absence is a visible decision rather
// than a tolerance, and asserted so the set cannot grow without an edit to this file.
const PENDING_ROWS = [
  "R1",
  "V1",
  "V3",
  "L10",
  "T15",
  "T16",
  "T17",
  "T23",
];

const PY_ORACLE = `
import contextlib, io, json, sys
programs = json.load(sys.stdin)
out = []
for code in programs:
    buf = io.StringIO()
    try:
        with contextlib.redirect_stdout(buf):
            exec(code, {})
        out.append({"ok": True, "out": buf.getvalue().rstrip("\\n")})
    except Exception as e:
        out.append({"ok": False, "out": type(e).__name__ + ": " + str(e)})
print(json.dumps(out))
`;

// The oracle is a real python3, so this suite needs one on the machine that runs it. Two names are
// tried because `python3` is the Linux name and `python` is the Windows and some macOS name. When
// neither runs, the failure names the interpreter rather than the code: a red for a missing python
// must not read like a regression.
function oracleCommand(): { cmd: string; version: string } {
  const tried: string[] = [];
  for (const cmd of ['python3', 'python']) {
    const probe = spawnSync(cmd, ['--version'], { encoding: 'utf8', timeout: 20_000 });
    if (probe.error || probe.status !== 0) { tried.push(`${cmd}: ${probe.error?.message ?? probe.stderr?.trim() ?? `exit ${probe.status}`}`); continue; }
    return { cmd, version: (probe.stdout || probe.stderr).trim() };
  }
  throw new Error(`this suite compares against a real python and none is installed (${tried.join('; ')}). Install python3 (for example: apt-get install python3) on the machine that runs the tests.`);
}

const ORACLE = oracleCommand();

function python3Results(): { ok: boolean; out: string }[] {
  const proc = spawnSync(ORACLE.cmd, ['-c', PY_ORACLE], {
    input: JSON.stringify(CASES.map((c) => c.code)),
    encoding: 'utf8',
    timeout: 60_000,
  });
  if (proc.error || proc.status !== 0) {
    throw new Error(`the python oracle (${ORACLE.cmd} ${ORACLE.version}) did not run: ${proc.error?.message ?? proc.stderr}`);
  }
  const parsed = JSON.parse(proc.stdout) as { ok: boolean; out: string }[];
  if (parsed.length !== CASES.length) throw new Error(`python answered ${parsed.length} of ${CASES.length} cases`);
  return parsed;
}

function simResult(code: string): { out: string; notices: string[] } {
  const engine = new SimulationEngine({
    format: 'tarboush-project', version: 1, exportedAt: '', name: 'parity', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'micropython', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.py', content: code + '\n' }] },
    components: [], wires: [],
  } as never);
  for (let i = 0; i < 8; i++) engine.step(20);
  const raw = Object.values(engine.getSerialLogs() as Record<string, string>)[0] ?? '';
  const notices = (engine.getProtocolEvents() as { bus: string; summary?: string }[])
    .filter((e) => e.bus === 'Sim')
    .map((e) => String(e.summary ?? ''));
  return { out: raw.replace(/\r/g, '').replace(/\n+$/, ''), notices };
}

const PY = python3Results();
const SIM = CASES.map((c) => simResult(c.code));
const DISAGREE = CASES
  .map((c, i) => ({ id: c.id, py: PY[i].out, sim: SIM[i].out, notices: SIM[i].notices }))
  .filter((r) => r.py !== r.sim);

describe('MicroPython first-hour surface agrees with python3', () => {
  it('the python3 oracle ran and answered every case', () => {
    expect(PY.length).toBe(CASES.length);
    expect(PY.filter((r) => r.ok).length).toBeGreaterThan(100);
  });

  it('no case disagrees unless it is a recorded gap', () => {
    const unlisted = DISAGREE
      .filter((r) => !(r.id in GAPS))
      .map((r) => `${r.id} ${CASES.find((c) => c.id === r.id)!.code} py3=${JSON.stringify(r.py)} sim=${JSON.stringify(r.sim)}`);
    expect(unlisted).toEqual([]);
  });

  it('every recorded gap is still open and still says what it used to say', () => {
    const byId = new Map(DISAGREE.map((r) => [r.id, r]));
    const problems: string[] = [];
    for (const [id, gap] of Object.entries(GAPS)) {
      const r = byId.get(id);
      if (!r) { problems.push(`${id} now agrees with python3: the gap is closed, remove it from GAPS`); continue; }
      const loud = r.notices.length > 0;
      if (loud !== gap.notice) problems.push(`${id} changed shape: notice=${loud}, recorded ${gap.notice}`);
    }
    expect(problems).toEqual([]);
  });

  it('every gap names a ledger row that exists, or is explicitly pending', () => {
    const ledger = JSON.parse(fs.readFileSync(path.join(__dirname, '../../docs/ledgers/known-gaps.json'), 'utf8')) as { entries: { id: string }[] };
    const ids = new Set(ledger.entries.map((e) => e.id));
    const missing = Object.entries(GAPS)
      .filter(([, g]) => g.row !== null && !ids.has(g.row))
      .map(([id, g]) => `${id} -> ${g.row}`);
    expect(missing).toEqual([]);
    const pending = Object.entries(GAPS).filter(([, g]) => g.row === null).map(([id]) => id);
    expect(pending.sort()).toEqual([...PENDING_ROWS].sort());
  });

  it('every gap id is a real case', () => {
    const known = new Set(CASES.map((c) => c.id));
    expect(Object.keys(GAPS).filter((id) => !known.has(id))).toEqual([]);
  });

  it('reports the surface counts', () => {
    const silent = DISAGREE.filter((r) => r.notices.length === 0).length;
    console.log(`parity: oracle ${ORACLE.cmd} ${ORACLE.version}; ${CASES.length} cases, ${CASES.length - DISAGREE.length} agree, ${DISAGREE.length - silent} disagree with a notice, ${silent} disagree in silence`);
    expect(CASES.length).toBe(123);
  });
});
