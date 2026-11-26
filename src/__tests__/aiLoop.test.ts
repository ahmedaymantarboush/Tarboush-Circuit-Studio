import { describe, expect, it } from 'vitest';
import type { TcsProject } from '../types/circuit';
import { runTurn } from '../services/ai/agent';
import { DEFAULT_AI_SETTINGS } from '../services/ai/settings';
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
