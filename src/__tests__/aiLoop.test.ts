import { describe, expect, it } from 'vitest';
import type { TcsProject } from '../types/circuit';
import { runTurn } from '../services/ai/agent';
import { DEFAULT_AI_SETTINGS } from '../services/ai/settings';
import { SYSTEM_INSTRUCTION } from '../services/ai/prompt';
import { createFakeProvider } from '../services/ai/providers/fake';

const project = (content = 'void setup() {}\nvoid loop() {}\n'): TcsProject => ({
  format: 'tarboush-project', version: 1, exportedAt: '', name: 'T',
  boards: [{ id: 'uno', boardKind: 'arduino-uno', x: 0, y: 0, activeFileGroupId: 'g1', languageMode: 'arduino', serialBaudRate: 9600, libraries: [] }],
  fileGroups: { g1: [{ name: 'main.ino', content }] },
  components: [], wires: [], activeBoardId: 'uno',
});
const settings = { ...DEFAULT_AI_SETTINGS, apiKey: '' };
const bad = { type: 'edit_file' as const, path: 'uno/main.ino', edits: [{ kind: 'replace' as const, find: 'NOT THERE', text: 'x' }] };
const good = { type: 'edit_file' as const, path: 'uno/main.ino', edits: [{ kind: 'append' as const, text: '// ok\n' }] };

describe('repair budget is separate from the read budget', () => {
  it('many read rounds do not use up the repairs', async () => {
    const fake = createFakeProvider([
      { message: 'r1', requestFiles: ['uno/main.ino'] },
      { message: 'r2', requestFiles: ['uno/x1'] },
      { message: 'r3', requestFiles: ['uno/x2'] },
      { message: 'r4', requestFiles: ['uno/x3'] },
      { message: 'r5', requestFiles: ['uno/x4'] },
      { message: 'try1', operations: [bad] },
      { message: 'try2', operations: [good] },
    ]);
    const r = await runTurn({ settings, provider: fake, project: project(), history: [], userText: 'x' });
    expect(fake.calls).toHaveLength(7);
    expect(r.operations).toHaveLength(1);
    expect(r.operations[0].edits![0].kind).toBe('append');
  });
  it('a model that keeps asking for files ends the turn with a plain message, never a hang', async () => {
    const reads = Array.from({ length: 20 }, (_, i) => ({ message: `r${i}`, requestFiles: [`uno/f${i}`] }));
    const fake = createFakeProvider(reads);
    const r = await runTurn({ settings, provider: fake, project: project(), history: [], userText: 'x' });
    expect(r.operations).toEqual([]);
    expect(fake.calls.length).toBeLessThanOrEqual(10);
    expect(r.messages.length).toBeGreaterThan(0);
  });
});

describe('truncated files are never overwritten', () => {
  const big = 'x'.repeat(130_000) + '\nvoid loop() {}\n';
  it('write_file over a file that was shown clipped is dropped with an explanation', async () => {
    const fake = createFakeProvider([
      { message: 'read', requestFiles: ['uno/main.ino'] },
      { message: 'rewrite', operations: [{ type: 'write_file', path: 'uno/main.ino', content: 'void setup(){}' }] },
    ]);
    const r = await runTurn({ settings, provider: fake, project: project(big), history: [], userText: 'x' });
    expect(r.operations).toEqual([]);
    expect(r.messages.some((m) => /too long|clipped|truncated/i.test(m.text))).toBe(true);
  });
  it('a small edit to a clipped file is still allowed', async () => {
    const fake = createFakeProvider([
      { message: 'read', requestFiles: ['uno/main.ino'] },
      { message: 'edit', operations: [{ type: 'edit_file', path: 'uno/main.ino', edits: [{ kind: 'prepend', text: '// hi\n' }] }] },
    ]);
    const r = await runTurn({ settings, provider: fake, project: project(big), history: [], userText: 'x' });
    expect(r.operations).toHaveLength(1);
  });
});

describe('read cap is exactly 5 file-read rounds', () => {
  it('the 6th consecutive read request ends the turn', async () => {
    const fake = createFakeProvider(Array.from({ length: 20 }, (_, i) => ({ message: `r${i}`, requestFiles: [`uno/f${i}`] })));
    await runTurn({ settings, provider: fake, project: project(), history: [], userText: 'x' });
    expect(fake.calls).toHaveLength(6);
  });
});

describe('line-range edits on a clipped file', () => {
  const lines = Array.from({ length: 20000 }, (_, i) => `// line ${i + 1} padding padding`).join('\n') + '\n';
  const run = async (edit: any) => {
    const fake = createFakeProvider([
      { message: 'read', requestFiles: ['uno/main.ino'] },
      { message: 'edit', operations: [{ type: 'edit_file', path: 'uno/main.ino', edits: [edit] }] },
    ]);
    return runTurn({ settings, provider: fake, project: project(lines), history: [], userText: 'x' });
  };
  it('replace_lines inside the visible part is allowed', async () => {
    expect((await run({ kind: 'replace_lines', startLine: 2, endLine: 3, text: '// x' })).operations).toHaveLength(1);
  });
  it('replace_lines reaching past the last visible line is dropped', async () => {
    const r = await run({ kind: 'replace_lines', startLine: 5, endLine: 19999, text: '' });
    expect(r.operations).toEqual([]);
    expect(r.messages.some((m) => /clipped/i.test(m.text))).toBe(true);
  });
  it('a range covering the whole file counts as a rewrite and is dropped', async () => {
    expect((await run({ kind: 'replace_lines', startLine: 1, endLine: 20000, text: '// gone' })).operations).toEqual([]);
  });
  it('splice that starts beyond the visible part is dropped', async () => {
    expect((await run({ kind: 'splice', line: 19000, column: 0, deleteLength: 0, text: 'x' })).operations).toEqual([]);
  });
});

describe('clipped files: edits must stay inside the visible text', () => {
  // 20000 lines of 31 chars: the clip (120000) falls inside line ~3871; the tail repeats a marker line too.
  const body = Array.from({ length: 20000 }, (_, i) => (i === 5 || i === 19000 ? 'MARKER_LINE_REPEATED_TEXT' : `// line ${i + 1} padding padding`));
  const text = body.join('\n') + '\n';
  const run = async (edit: any, content = text) => {
    const fake = createFakeProvider([
      { message: 'read', requestFiles: ['uno/main.ino'] },
      { message: 'edit', operations: [{ type: 'edit_file', path: 'uno/main.ino', edits: [edit] }] },
    ]);
    return runTurn({ settings, provider: fake, project: project(content), history: [], userText: 'x' });
  };
  it('splice whose deleteLength runs past the visible text is dropped; one inside is kept', async () => {
    expect((await run({ kind: 'splice', line: 3800, column: 0, deleteLength: 50000, text: '' })).operations).toEqual([]);
    expect((await run({ kind: 'splice', line: 3800, column: 0, deleteLength: 10, text: '' })).operations).toHaveLength(1);
  });
  it('splice at the last visible line with a huge deleteLength is dropped (boundary)', async () => {
    const lastSeen = text.slice(0, 120000).split('\n').length - 1;
    expect((await run({ kind: 'splice', line: lastSeen, column: 0, deleteLength: 100000, text: '' })).operations).toEqual([]);
  });
  it('replaceAll or delete of text that also occurs in the hidden tail is dropped', async () => {
    expect((await run({ kind: 'replace', find: 'MARKER_LINE_REPEATED_TEXT', text: 'X', replaceAll: true })).operations).toEqual([]);
    expect((await run({ kind: 'delete', find: 'MARKER_LINE_REPEATED_TEXT', line: 19001, column: 0 })).operations).toEqual([]);
    // a hint at the visible copy is a legitimate single edit
    expect((await run({ kind: 'delete', find: 'MARKER_LINE_REPEATED_TEXT', line: 6, column: 0 })).operations).toHaveLength(1);
  });
  it('replaceAll of text that occurs only in the visible part is kept', async () => {
    expect((await run({ kind: 'replace', find: '// line 7 padding padding', text: 'X', replaceAll: true })).operations).toHaveLength(1);
  });
  it('a long single first line: replace_lines is refused (documented over-strictness); find-based edits still work', async () => {
    const one = 'a'.repeat(130000) + '\nsecond\n';
    expect((await run({ kind: 'replace_lines', startLine: 1, endLine: 1, text: 'x' }, one)).operations).toEqual([]);
    expect((await run({ kind: 'prepend', text: '// hi\n' }, one)).operations).toHaveLength(1);
  });
});

describe('find-based edits must hit visible text (every kind)', () => {
  // Visible part: lines 1..~3870. HIDDEN_ONLY exists only far in the tail; TWICE occurs once visible (line 11) and once hidden.
  const body = Array.from({ length: 20000 }, (_, i) => (i === 18000 ? 'HIDDEN_ONLY_TEXT' : i === 10 || i === 19000 ? 'TWICE_TEXT' : `// line ${i + 1} padding padding`));
  const text = body.join('\n') + '\n';
  const run = async (edit: any, content = text) => {
    const fake = createFakeProvider([
      { message: 'read', requestFiles: ['uno/main.ino'] },
      ...[1, 2, 3].map(() => ({ message: 'edit', operations: [{ type: 'edit_file' as const, path: 'uno/main.ino', edits: [edit] }] })),
    ]);
    return runTurn({ settings, provider: fake, project: project(content), history: [], userText: 'x' });
  };
  for (const kind of ['replace', 'insert_after', 'insert_before', 'delete'] as const) {
    it(`${kind}: find that exists only in the hidden tail is dropped`, async () => {
      expect((await run({ kind, find: 'HIDDEN_ONLY_TEXT', text: 'X' })).operations).toEqual([]);
    });
    it(`${kind}: a line hint that points at the hidden copy is dropped`, async () => {
      expect((await run({ kind, find: 'TWICE_TEXT', line: 19001, column: 0, text: 'X' })).operations).toEqual([]);
    });
    it(`${kind}: a line hint at the visible copy is kept`, async () => {
      expect((await run({ kind, find: 'TWICE_TEXT', line: 11, column: 0, text: 'X' })).operations).toHaveLength(1);
    });
  }
  it('a unique visible match without any hint is kept', async () => {
    expect((await run({ kind: 'replace', find: '// line 7 padding padding', text: 'X' })).operations).toHaveLength(1);
  });
  it('a match that straddles the clip boundary is dropped', async () => {
    const clip = text.slice(0, 120000);
    const cut = clip.lastIndexOf('\n') + 1; // visible text ends here; the next line is partly shown
    const nextEnd = text.indexOf('\n', cut);
    const straddle = text.slice(cut - 4, nextEnd); // end of the last visible line + the whole next (partly shown) line: unique
    expect(straddle.includes('\n')).toBe(true);
    expect((await run({ kind: 'replace', find: straddle, text: 'X' })).operations).toEqual([]);
  });
  it('a match inside the partly shown last line is dropped too (the model never saw a complete line)', async () => {
    const clip = text.slice(0, 120000);
    const cut = clip.lastIndexOf('\n') + 1;
    const partial = text.slice(cut, 120000 - 2);
    expect((await run({ kind: 'replace', find: partial, text: 'X' })).operations).toEqual([]);
  });
  it('an empty find is never applied', async () => {
    const r = await run({ kind: 'replace', find: '', text: 'X' });
    const { applyOperations } = await import('../services/ai/changes');
    const out = applyOperations(project(text), r.operations);
    expect(out.results.every((x) => !x.ok)).toBe(true);
  });
});

describe('failed operations are handed back to the model (what the prompt promises)', () => {
  it('the model gets the reason in a user message and a second chance; a fixed list comes through', async () => {
    const fake = createFakeProvider([{ message: 'a', requestFiles: ['uno/main.ino'] }, { message: 'try1', operations: [bad] }, { message: 'try2', operations: [good] }]);
    const r = await runTurn({ settings, provider: fake, project: project(), history: [], userText: 'x' });
    const last = fake.calls[2].contents.at(-1)!;
    expect(last.role).toBe('user');
    expect(last.parts[0].text).toMatch(/could not be applied/);
    expect(last.parts[0].text).toMatch(/COMPLETE "operations" list/);
    expect(r.operations).toEqual([expect.objectContaining({ type: 'edit_file' })]);
    expect(r.operations[0].edits![0].kind).toBe('append');
  });
  it('at most 2 hand-backs: a third failing list is shown as it is (the user sees the failure)', async () => {
    const fake = createFakeProvider([{ message: 'a', requestFiles: ['uno/main.ino'] }, { message: '1', operations: [bad] }, { message: '2', operations: [bad] }, { message: '3', operations: [bad] }, { message: '4', operations: [good] }]);
    const r = await runTurn({ settings, provider: fake, project: project(), history: [], userText: 'x' });
    expect(fake.calls).toHaveLength(4); // read + first try + 2 hand-backs; the 4th scripted reply is never asked for
    expect(r.operations[0].edits![0].find).toBe('NOT THERE');
  });
  it('the system prompt describes exactly that', () => {
    expect(SYSTEM_INSTRUCTION).toMatch(/test-applies your operations[\s\S]*at most 2 times[\s\S]*COMPLETE "operations" list/);
  });
});
