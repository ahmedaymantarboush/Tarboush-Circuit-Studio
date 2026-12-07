// MicroPython: a list repeats only by a whole number. python3 raises TypeError for `[1] * 2.0` and prints nothing, so the
// simulator refuses the count and gives the 0 its sentence promises, instead of truncating the count and printing a list
// python3 never produces. The refusal mirrors the bytes branch at cPythonRuntime.ts:7703: the value position names 0, and the
// in-place position says the list was left unchanged (the shape of the bytes message at :7781), because its result differs.
// There are two sites, because a JS number has no float-ness left to check at runtime: a float literal count (`[1] * 2.0`,
// `2.0` is `2` by then) is refused in the transpiler's `__listrep` rewrite, which also used to match the `2` of `2.5` and drop
// the `.5`; a computed float (`[1] * (3/2)`, `[1] * x`) is refused in repeatList.
// Measured on 204dea4a, before this change: `[1] * 2.0`, `[1] * 2.5`, `[1] * (3/2)` and `[1] * x` all print "[1, 1]" with no
// notice, so the first, second and fourth cases below are red there and the third is a pin that passes on both trees.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';

function run(body: string) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'try', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'micropython', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.py', content: `${body}\n` }] }, components: [], wires: [] } as any);
  for (let i = 0; i < 8; i++) e.step(20);
  const out = ((Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/)).filter((l) => l !== '');
  const text = (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => String(x.summary) + ' || ' + String(x.detail ?? '')).join('\n');
  return { out, text };
}

const VALUE_SENTENCE = 'a list repeats only by a whole number (TypeError in MicroPython); 0 was used';
const IN_PLACE_SENTENCE = 'a list repeats only by a whole number (TypeError in MicroPython); the list was left unchanged';

describe('a list repeats only by a whole number', () => {
  it('a float literal count is refused, not truncated', () => {
    // 2.0 and 2.5 are two inputs to one refusal: python3 raises for any float count, so both take the same branch and the same
    // assertion, and this is one red, not two
    for (const count of ['2.0', '2.5']) {
      const r = run(`print([1] * ${count})`);
      // the shape pin first: the refusal says what was wrong and what it gave instead
      expect(r.text).toContain(VALUE_SENTENCE);
      // python3 prints nothing here, so no list may appear, and the value the sentence promises is what is printed
      expect(r.out).toEqual(['0']);
    }
  });
  it('a computed float count is refused, not truncated', () => {
    for (const expr of ['(3/2)', 'x']) {
      const r = run(`${expr === 'x' ? 'x = 2.5\n' : ''}print([1] * ${expr})`);
      expect(r.text).toContain(VALUE_SENTENCE);
      expect(r.out).toEqual(['0']);
    }
  });
  it('a whole-number count still repeats the list', () => {
    const r = run('print([1] * 2)');
    expect(r.out).toEqual(['[1, 1]']);
    expect(r.text).toBe('');
  });
  it('a computed float count in place is refused and leaves the list unchanged', () => {
    const r = run('x = [1]\nx *= (3/2)\nprint(x)');
    expect(r.text).toContain(IN_PLACE_SENTENCE);
    // python3 raises and leaves x as it was, so the doubled list python3 never produces must not appear
    expect(r.out).toEqual(['[1]']);
  });
  it('a float literal count in place still repeats (recorded limit)', () => {
    // python3 raises TypeError here and leaves x as [1]. The literal's float-ness is gone before the runtime check can see it
    // (2.0 is 2), and refusing it at transpile time would need the transpiler to know the target is a list; recorded as
    // fw-mpy-list-augmented-repeat-float-literal and pinned here so it cannot change unnoticed.
    const r = run('x = [1]\nx *= 2.0\nprint(x)');
    expect(r.out).toEqual(['[1, 1]']);
    expect(r.text).toBe('');
  });
  it('a string repeated by a float still truncates (recorded limit)', () => {
    // python3 raises TypeError for "ab" * 1.5 and prints nothing; the string repeat path still truncates with Math.trunc, and
    // it is recorded as fw-mpy-string-repeat-float-not-checked, pinned here so it cannot change unnoticed.
    const r = run('print("ab" * 1.5)');
    expect(r.out).toEqual(['ab']);
    expect(r.text).toBe('');
  });
});
