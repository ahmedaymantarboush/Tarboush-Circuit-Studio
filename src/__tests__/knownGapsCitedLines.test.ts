// A row that cites a line number is citing a snapshot. This check reads the cited line and compares it with the text quoted
// beside the number, so a number that went stale when something landed above it fails the gate instead of being corrected by
// hand a fifth time. The tests drive the validator directly: the readers are fakes, so a failure here is the rule and not git.
import { describe, expect, it } from 'vitest';
import { validateCitedLines } from '../../scripts/known-gaps-lines.mjs';

const entry = (summary: string, extra: Record<string, string> = {}) => ({ entries: [{ id: 'row-1', area: 'firmware', summary, severity: 'low', status: 'open', owner: 'firmware', evidence: 'src/a.ts', nextStep: 'fix it', added: '2026-12-08', ...extra }] });
const files: Record<string, string[]> = {
  'src/a.ts': ['line one', "      if (this.fbGlobal || this.fbClassAttr) return this.libcFail('assert', 'x');", 'line three'],
};
const opts = {
  readLine: (f: string, n: number) => files[f]?.[n - 1] ?? null,
  lineCount: (f: string) => files[f]?.length ?? null,
  readLineAtSha: (sha: string, f: string, n: number) => (sha === 'abc1234' ? files[f]?.[n - 1] ?? null : null),
  hasCommit: (sha: string) => sha === 'abc1234',
  hasFileAtSha: (sha: string, f: string) => sha === 'abc1234' && !!files[f],
};

describe('a cited line is checked against the text quoted beside it', () => {
  it('passes when the quoted text is on the cited line', () => {
    expect(validateCitedLines(entry("at src/a.ts:2 the line `if (this.fbGlobal || this.fbClassAttr)` is the one"), opts)).toEqual([]);
  });
  it('fails when the number is stale and the text is on another line', () => {
    const errors = validateCitedLines(entry("at src/a.ts:3 the line `if (this.fbGlobal || this.fbClassAttr)` is the one"), opts);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('src/a.ts:3');
    expect(errors[0]).toContain('not on that line');
    expect(errors[0]).toContain('line three');
  });
  it('does not fail a citation whose text is a runtime message rather than the line itself', () => {
    const pre = 'the assert path is wrong because the run said \'a value this assert uses may be what failed here\' and the row goes on to explain, for a reader who was not there, what that sentence means in practice; the code is at src/a.ts:2';
    const errors = validateCitedLines(entry(pre), opts);
    expect(errors).toHaveLength(0);
    expect(errors.notCompared).toHaveLength(1);
  });
  it('still fails a bare citation to a line that does not exist', () => {
    const errors = validateCitedLines(entry('the assert path at src/a.ts:9 is wrong'), opts);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('the file has 3 lines');
  });
  it('does not check a citation whose quote belongs to something else further away', () => {
    const filler = 'the row then explains, at some length, what the run reported and what the reader should do about it, because a row is read by someone who was not there when it was written; ';
    const far = `the run reported 'a value this assert uses may be what failed here' and ${filler}later the code at src/a.ts:2 was read`;
    const errors = validateCitedLines(entry(far), opts);
    expect(errors).toHaveLength(0);
    expect(errors.notCompared).toHaveLength(1);
  });
  it('checks a citation qualified by a commit against that commit', () => {
    const ok = validateCitedLines(entry("at src/a.ts:2 on abc1234 the line `if (this.fbGlobal || this.fbClassAttr)`"), opts);
    expect(ok).toHaveLength(0);
    // the number inside `path:NNN on <sha>` is the same citation LINE_CITE already holds, so it is not counted a second time
    expect(ok.notCounted).toBeUndefined();
    expect(ok.bare).toBeUndefined();
    const stale = validateCitedLines(entry("at src/a.ts:3 on abc1234 the line `if (this.fbGlobal || this.fbClassAttr)`"), opts);
    expect(stale).toHaveLength(1);
  });
  it('fails when the cited line does not exist in the file', () => {
    const errors = validateCitedLines(entry("at src/a.ts:9 the line `if (this.fbGlobal || this.fbClassAttr)`"), opts);
    expect(errors[0]).toContain('the file has 3 lines');
  });
  it('checks a bare number followed by a commit, with the file named earlier in the field', () => {
    // the shape that made this check necessary: "the line `if (...)`, which is 7263 on 265f461c"
    const ok = 'the assert path in src/a.ts - the line `if (this.fbGlobal || this.fbClassAttr)`, which is 2 on abc1234';
    expect(validateCitedLines(entry(ok), opts)).toEqual([]);
    const stale = 'the assert path in src/a.ts - the line `if (this.fbGlobal || this.fbClassAttr)`, which is 3 on abc1234';
    const errors = validateCitedLines(entry(stale), opts);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('src/a.ts:3 on abc1234');
  });
  it('reports a path this tree does not hold as unchecked, not as a failure', () => {
    const errors = validateCitedLines(entry('the row cites src/elsewhere.ts:4 and the line `const x = 1;`'), opts);
    expect(errors).toHaveLength(0);
    expect(errors.unchecked).toHaveLength(1);
    expect(errors.unchecked?.[0]).toContain('src/elsewhere.ts:4');
  });
  it('counts a citation whose quote is not source-like instead of skipping it silently', () => {
    const errors = validateCitedLines(entry('the row cites src/a.ts:2 and quotes `this.vdd = o.vdd` beside it'), opts);
    expect(errors).toHaveLength(0);
    expect(errors.notCompared).toHaveLength(1);
    expect(errors.notCompared?.[0]).toContain('src/a.ts:2');
  });
  it('reports a commit this clone does not hold as unchecked, not as a failure', () => {
    // the esp32p4 shape with a sha on it: the object is not here, so the citation cannot be checked, and that is not a
    // stale number. Reversing this (failing instead of counting) fails this test.
    const errors = validateCitedLines(entry("at src/a.ts:2 on fffffff the line `if (this.fbGlobal || this.fbClassAttr)`"), opts);
    expect(errors).toHaveLength(0);
    expect(errors.unchecked).toHaveLength(1);
    expect(errors.unchecked?.[0]).toContain('commit not in this clone');
  });
  it('fails a commit it holds that does not contain the cited file', () => {
    // the second read failure, kept separate from the first: the commit is here, so this is a wrong citation and not a hole
    const errors = validateCitedLines(entry("at src/gone.ts:2 on abc1234 the line `if (this.fbGlobal || this.fbClassAttr)`"), opts);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('does not contain');
  });
  it('fails a commit it holds whose file has no such line', () => {
    const errors = validateCitedLines(entry("at src/a.ts:99 on abc1234 the line `if (this.fbGlobal || this.fbClassAttr)`"), opts);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('holds src/a.ts but not that line');
  });
  it('counts a bare number after an unrelated earlier path:NNN, and does not drop it', () => {
    // "5 on abc1234" is its own citation even though the field already cited src/a.ts:2 above it
    const errors = validateCitedLines(entry('at src/a.ts:2 the line `if (this.fbGlobal || this.fbClassAttr)` and later 3 on abc1234'), opts);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('src/a.ts:3 on abc1234');
  });
  it('reports a citation with no quote beside it as bare, and counts it', () => {
    // the third skip: nothing to compare against, so the line count is all that can be checked. Dropping it fails this test.
    const errors = validateCitedLines(entry('the row cites src/a.ts:2 with nothing quoted beside it'), opts);
    expect(errors).toHaveLength(0);
    expect(errors.bare).toHaveLength(1);
    expect(errors.bare?.[0]).toContain('src/a.ts:2');
  });
  it('counts a bare number after a prose colon instead of skipping it', () => {
    // "the run said: 3 on abc1234" is a citation, and the earlier guard dropped it because a colon was nearby. If it is
    // skipped again, this stale number passes and this test fails.
    const errors = validateCitedLines(entry('in src/a.ts the run said: 3 on abc1234, and the line `if (this.fbGlobal || this.fbClassAttr)` is the one'), opts);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('src/a.ts:3 on abc1234');
  });

});
