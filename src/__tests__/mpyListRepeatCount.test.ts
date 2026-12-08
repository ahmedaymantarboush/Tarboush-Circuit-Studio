// MicroPython: a list repeats only by a whole number. python3 raises TypeError for `[1] * 2.0` and prints nothing, so the
// simulator refuses the count and gives the 0 its sentence promises, instead of truncating the count and printing a list
// python3 never produces. The refusal mirrors the bytes branch at cPythonRuntime.ts:7703: the value position names 0, and the
// in-place position says the list was left unchanged (the shape of the bytes message at :7781), because its result differs.
// There are two sites, because a JS number has no float-ness left to check at runtime: a float literal count (`[1] * 2.0`,
// `2.0` is `2` by then) is refused in the transpiler's `__listrep` rewrite, which also used to match the `2` of `2.5` and drop
// the `.5`; a computed float (`[1] * (3/2)`, `[1] * x`) is refused in repeatList.
//
// The literal forms the rewrite covers are every one python3's grammar allows: digits with a point (`2.0`, `2.`, `.5`), an
// exponent (`1e2`, `2.0e1`), either with a sign or underscores, and any of those in parentheses. It is an approximation - a
// float that arrives by a route the source text does not show is only refused when the runtime still has a value to test - and
// the cases below are the forms that were measured missing on a4b6422a: `(2.0)` and `1e2` were not refused at all, and `.5`
// and `-2.5` printed `0.0` while the sentence promised 0, which is the trap the umbrella row's nextStep named in as many words.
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
  it('a parenthesized float literal count is refused', () => {
    // measured on a4b6422a: this printed [1, 1] with no Sim event at all, because the count pattern needed a leading digit
    const r = run('print([1] * (2.0))');
    expect(r.text).toContain(VALUE_SENTENCE);
    expect(r.out).toEqual(['0']);
  });
  it('an exponent literal count is refused', () => {
    // measured on a4b6422a: this printed a hundred ones and took the typing note, because `1e2` matched the name branch
    const r = run('print([1] * 1e2)');
    expect(r.text).toContain(VALUE_SENTENCE);
    expect(r.out).toEqual(['0']);
  });
  it('a float literal with no leading digit, and a signed one, print 0 and not 0.0', () => {
    // measured on a4b6422a: both printed `0.0` while the sentence said 0 was used - the trap the umbrella row's nextStep
    // described ("Pin the printed value as well as the notice"), walked into by the commit that closed it
    for (const count of ['.5', '-2.5']) {
      const r = run(`print([1] * ${count})`);
      expect(r.text).toContain(VALUE_SENTENCE);
      expect(r.out).toEqual(['0']);
    }
  });
  it('one refusal, one note, for an exponent-form count', () => {
    // measured on a4b6422a: the refusal note and the exponent-form note both fired for a single refusal
    const r = run('print([1] * 2.0e1)');
    expect(r.out).toEqual(['0']);
    const notices = r.text.split('\n').filter((l) => l !== '').length;
    expect(notices).toBe(1);
    expect(r.text).toContain(VALUE_SENTENCE);
  });
  it('a parenthesized body does not hide the count', () => {
    // measured on 550af9fa: `[f()] * 2.5`, `[(1 + 2)] * 2.5` and `[[1]] * 2.5` all printed 0.0 while the sentence said 0 was
    // used, because the body group refused parentheses and the count rewrite never fired on those lines
    for (const src of ['def f(): return 1\nprint([f()] * 2.5)', 'print([(1 + 2)] * 2.5)', 'print([[1]] * 2.5)']) {
      const r = run(src);
      expect(r.text).toContain(VALUE_SENTENCE);
      expect(r.out).toEqual(['0']);
    }
  });
  it('an exponent count behind a parenthesized body is refused, not repeated', () => {
    // measured on 550af9fa: this printed a hundred ones with no notice at all - the exponent note was suppressed by a line-shape
    // test that fired, while the count rewrite it stood aside for needed a paren-free body and did not fire
    const r = run('def f(): return 1\nprint([f()] * 1e2)');
    expect(r.text).toContain(VALUE_SENTENCE);
    expect(r.out).toEqual(['0']);
    expect(r.text.split('\n').filter((l) => l !== '').length).toBe(1);
  });
  it('a count expression takes ONE subscript with it, and that is the whole of the fix', () => {
    // Until this commit the count group took a name, a member or a call, so `n[0]` was read as the count `n` and the `[0]` left
    // behind indexed the repeated list: [1] * n[0] printed 1 where python3 prints [1, 1]. The group takes one subscript now, and
    // ledger row fw-mpy-repeat-count-expression-prefix-match stays OPEN: the two shapes below are still silent.
    expect(run('n = [2]\nprint([1] * n[0])').out).toEqual(['[1, 1]']);
  });
  it('known limit: a subscript two deep is still read as the count and indexed', () => {
    // The count group takes exactly one `[...]`, so `n[0][0]` is read as the count `n[0]` and the second subscript indexes the
    // repeated list. python3 prints [1, 1]; measured on 97ef5e11 with a fresh engine per case, both forms print 1 with no notice.
    const print = run('n = [[2]]\nprint([1] * n[0][0])');
    expect(print.out).toEqual(['1']);
    expect(print.text).toBe('');
    const assign = run('n = [[2]]\nx = [1] * n[0][0]\nprint(x)');
    expect(assign.out).toEqual(['1']);
    expect(assign.text).toBe('');
  });
  it('known limit: a chained attribute count gets no note', () => {
    // The value is python3's by luck - the count evaluates to 2 - but the count note's regex covers one dot, so `n.real.real`
    // takes neither the note nor the refusal. Pinned so the missing note cannot change unnoticed in either direction.
    const r = run('n = 2\nprint([1] * n.real.real)');
    expect(r.out).toEqual(['[1, 1]']);
    expect(r.text).toBe('');
  });
  it('a body whose parentheses nest two deep prints 0.0, not 0', () => {
    // The rewrite's body group takes one parenthesised level, so these bodies miss it and fall to repeatList. The refusal is
    // right and its sentence is the same one, but the float literal is still in the emitted expression, so the print is
    // formatted as a float: 0.0 where the sentence promises 0. python3 raises TypeError and prints nothing in every case.
    // The case pins the printed value and the sentence, which is what a code change would break; the umbrella row's wording
    // is held by review, not by this case.
    const srcs = [
      'print([((1))] * 2.5)',
      'print([[[1]]] * 2.5)',
      'def f():\n    return 1\nprint([(f())] * 2.5)',
      'def g():\n    return 1\ndef f(v):\n    return v\nprint([f(g())] * 2.5)',
    ];
    for (const src of srcs) {
      const r = run(src);
      expect(r.text, src).toContain(VALUE_SENTENCE);
      expect(r.out, src).toEqual(['0.0']);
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
    // python3 raises TypeError for "ab" * 1.5 and prints nothing; the string repeat path still truncates with Math.trunc. This is
    // the string remainder of fw-mpy-float-repeat-count-truncated-silently, the umbrella row the list half of this commit closes,
    // and it has its own row now - fw-mpy-string-repeat-float-not-checked, which carries the nextStep for fixing it - so the
    // comment points at the row rather than standing in for one. Pinned here so it cannot change unnoticed.
    const r = run('print("ab" * 1.5)');
    expect(r.out).toEqual(['ab']);
    expect(r.text).toBe('');
  });
});
