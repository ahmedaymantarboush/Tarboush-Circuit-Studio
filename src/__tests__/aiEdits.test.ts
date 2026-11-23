import { describe, expect, it } from 'vitest';
import type { TcsProject } from '../types/circuit';
import { applyFileEdit, applyOperations, changedLineNumbers, fullDiff, lineColOf } from '../services/ai/changes';
import { runTurn } from '../services/ai/agent';
import { DEFAULT_AI_SETTINGS } from '../services/ai/settings';
import { loadHistory, saveHistory } from '../services/ai/history';
import { numberLines, readFile, splitPath } from '../services/ai/workspace';
import { SYSTEM_INSTRUCTION, RESPONSE_SCHEMA } from '../services/ai/prompt';

const SRC = 'int a = 1;\nint b = 2;\nint a2 = a + a;\nvoid loop() {\n\tdelay(100);\n}\n';
const project = (): TcsProject => ({
  format: 'tarboush-project', version: 1, exportedAt: '', name: 'T', activeBoardId: 'esp',
  boards: [{ id: 'esp', boardKind: 'esp32-devkit-v1', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
  fileGroups: { g: [{ name: 'main.ino', content: SRC }] },
  components: [], wires: [],
});

describe('position-based edits', () => {
  it('splice replaces exact characters at line/column and reports the resolved position', () => {
    // line 2 = "int b = 2;"  → column 8 is the "2"
    const r = applyFileEdit(SRC, { kind: 'splice', line: 2, column: 8, deleteLength: 1, text: '42', find: '2' }, 0);
    expect(r.content).toContain('int b = 42;');
    expect(r.details).toEqual([{ kind: 'splice', line: 2, column: 8, removed: '2', inserted: '42' }]);
  });

  it('splice can insert, delete, and verifies the claimed old text', () => {
    expect(applyFileEdit('abc', { kind: 'splice', line: 1, column: 1, deleteLength: 0, text: 'X' }, 0).content).toBe('aXbc');
    expect(applyFileEdit('abc', { kind: 'splice', line: 1, column: 1, deleteLength: 1, text: '' }, 0).content).toBe('ac');
    expect(() => applyFileEdit('abc', { kind: 'splice', line: 1, column: 1, deleteLength: 1, text: 'Z', find: 'q' }, 0)).toThrow(/not the "find" text/);
    expect(() => applyFileEdit('abc', { kind: 'splice', line: 9, column: 0, text: '' }, 0)).toThrow(/outside the file/);
    expect(() => applyFileEdit('abc', { kind: 'splice', line: 1, column: 2, deleteLength: 5, text: '' }, 0)).toThrow(/past the end/);
  });

  it('line/column choose between repeated occurrences instead of failing', () => {
    // "a" appears many times; the model points at line 3, column 9 (the first "a" after "= ")
    const r = applyFileEdit(SRC, { kind: 'replace', find: 'a', text: 'x', line: 3, column: 9 }, 0);
    expect(r.details[0]).toMatchObject({ line: 3, column: 9, removed: 'a', inserted: 'x' });
    expect(r.content.split('\n')[2]).toBe('int a2 = x + a;');
    // without a hint it is still an error
    expect(() => applyFileEdit(SRC, { kind: 'replace', find: 'a', text: 'x' }, 0)).toThrow(/give its "line"/);
  });

  it('replaceAll reports every occurrence', () => {
    const r = applyFileEdit('x y x', { kind: 'replace', find: 'x', text: 'z', replaceAll: true }, 0);
    expect(r.content).toBe('z y z');
    expect(r.details.map((d) => `${d.line}:${d.column}`)).toEqual(['1:0', '1:4']);
  });

  it('tolerates a copied line-number gutter in "find"', () => {
    const r = applyFileEdit(SRC, { kind: 'replace', find: '5|\tdelay(100);', text: '\tdelay(500);' }, 0);
    expect(r.content).toContain('delay(500);');
  });

  it('lineColOf maps offsets to 1-based line / 0-based column', () => {
    expect(lineColOf('ab\ncd', 4)).toEqual({ line: 2, column: 1 });
  });

  it('edit_file results carry the details for every edit, in order', () => {
    const { results } = applyOperations(project(), [{ type: 'edit_file', path: 'esp/main.ino', edits: [
      { kind: 'replace', find: 'delay(100)', text: 'delay(900)', line: 5, column: 1 },
      { kind: 'splice', line: 1, column: 8, deleteLength: 1, text: '7' },
    ] }]);
    expect(results[0].ok).toBe(true);
    expect(results[0].edits!.map((d) => [d.line, d.column])).toEqual([[5, 1], [1, 8]]);
  });
});

describe('paths and numbered contents', () => {
  it('a path without the board id falls back to the active board', () => {
    const p = project();
    expect(splitPath(p, 'main.ino')?.board.id).toBe('esp');
    expect(splitPath(p, './main.ino')?.name).toBe('main.ino');
    expect(splitPath(p, 'wrongboard/main.ino')?.name).toBe('wrongboard/main.ino'); // unknown prefix = a folder inside the active board
    expect(readFile(p, 'esp/main.ino')).toBe(SRC);
    expect(readFile(p, 'main.ino')).toBe(SRC);
    const { project: out, results } = applyOperations(p, [{ type: 'edit_file', path: 'main.ino', edits: [{ kind: 'append', text: '// x\n' }] }]);
    expect(results[0].ok).toBe(true);
    expect(readFile(out, 'esp/main.ino')!.endsWith('// x\n')).toBe(true);
  });

  it('numberLines adds a gutter that is easy to strip', () => {
    expect(numberLines('a\nb')).toBe('1| a\n2| b');
    expect(numberLines('x\n'.repeat(11).slice(0, -1)).split('\n')[9]).toBe('10| x');
  });
});

describe('diffs for the editor', () => {
  it('fullDiff keeps every line; changedLineNumbers returns new-file line numbers', () => {
    const before = 'a\nb\nc\nd';
    const after = 'a\nB\nc\nd\ne';
    expect(fullDiff(before, after).map((l) => l.t)).toEqual(['ctx', 'del', 'add', 'ctx', 'ctx', 'add']);
    expect(changedLineNumbers(before, after)).toEqual([2, 5]);
    expect(changedLineNumbers(null, 'x\ny')).toEqual([1, 2]);
  });
});

const res = (body: unknown) => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(body) }] }, finishReason: 'STOP' }] }), { status: 200 });

describe('model messages and history', () => {
  it('returns every round\'s message, sends numbered contents, and merges consecutive assistant turns', async () => {
    const calls: any[] = [];
    const f = (async (_u: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body));
      calls.push(body);
      if (calls.length === 1) return res({ message: 'Looking at main.ino first.', requestFiles: ['esp/main.ino'] });
      return res({ message: 'Slowing the loop on line 5.', operations: [{ type: 'edit_file', path: 'esp/main.ino', edits: [{ kind: 'splice', line: 5, column: 7, deleteLength: 3, text: '900' }] }] });
    }) as unknown as typeof fetch;

    const history = [
      { role: 'user' as const, text: 'hello' },
      { role: 'assistant' as const, text: 'first bubble' },
      { role: 'assistant' as const, text: 'second bubble' },
    ];
    const r = await runTurn({ settings: { ...DEFAULT_AI_SETTINGS, apiKey: 'k' }, project: project(), history, userText: 'slow it', fetchImpl: f });

    expect(r.messages.map((m) => m.text)).toEqual(['Looking at main.ino first.', 'Slowing the loop on line 5.']);
    expect(r.messages[0].filesRead).toEqual(['esp/main.ino']);
    expect(r.messages[1].filesRead).toEqual([]);
    expect(r.operations).toHaveLength(1);

    // round 2 request: numbered file view + instruction about the gutter
    const second = calls[1].contents.at(-1).parts[0].text as string;
    expect(second).toContain('line-number gutter');
    expect(second).toContain('numbered');
    expect(second).toContain('5| \\tdelay(100);');
    // history: no two consecutive roles
    const roles = calls[0].contents.map((c: any) => c.role);
    expect(roles).toEqual(['user', 'model', 'user']);
    expect(calls[0].contents[1].parts).toHaveLength(2); // both assistant bubbles in one model turn
  });

  it('the instruction and schema ask for positions on every edit', () => {
    expect(SYSTEM_INSTRUCTION).toMatch(/POSITIONS/);
    expect(SYSTEM_INSTRUCTION).toMatch(/"line" = 1-based line number, "column" = 0-based character index/);
    expect(SYSTEM_INSTRUCTION).toMatch(/ALWAYS present and always shown/);
    const edit = ((RESPONSE_SCHEMA as any).properties.operations.items.properties.edits.items.properties) as any;
    expect(Object.keys(edit)).toEqual(expect.arrayContaining(['line', 'column', 'deleteLength']));
    expect(edit.kind.enum).toContain('splice');
  });

  it('history round-trips through storage and is capped', () => {
    const store = new Map<string, string>();
    const real = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) } });
    try {
      const msgs = Array.from({ length: 260 }, (_, i) => ({ role: (i % 2 ? 'assistant' : 'user') as 'user' | 'assistant', text: `m${i}`, ...(i === 259 ? { resolution: 'applied' as const, note: 'Applied 1 of 1 change' } : {}) }));
      saveHistory(msgs);
      const back = loadHistory();
      expect(back).toHaveLength(200);
      expect(back.at(-1)).toMatchObject({ text: 'm259', resolution: 'applied', note: 'Applied 1 of 1 change' });
      store.set('tcs.ai.history.v1', '{not json');
      expect(loadHistory()).toEqual([]);
    } finally {
      if (real) Object.defineProperty(globalThis, 'localStorage', real);
    }
  });
});

describe('never erase a file the model was not shown', () => {
  const settings = { ...DEFAULT_AI_SETTINGS, apiKey: 'k' };

  it('requestFiles + operations in the same reply: the operations are discarded and the file is sent first', async () => {
    const calls: any[] = [];
    const f = (async (_u: string, init: RequestInit) => {
      calls.push(JSON.parse(String(init.body)));
      if (calls.length === 1) {
        // the failure the user hit: asks for the file AND proposes a rewrite with no content
        return res({ message: 'Rewriting main.ino', requestFiles: ['esp/main.ino'], operations: [{ type: 'write_file', path: 'esp/main.ino' }] });
      }
      return res({ message: 'Now with the real text.', operations: [{ type: 'edit_file', path: 'esp/main.ino', edits: [{ kind: 'replace', find: 'delay(100);', text: 'delay(900);', line: 5, column: 1 }] }] });
    }) as unknown as typeof fetch;
    const r = await runTurn({ settings, project: project(), history: [], userText: 'slow', fetchImpl: f });
    expect(calls).toHaveLength(2);
    expect(calls[1].contents.at(-1).parts[0].text).toContain('5| \\tdelay(100);');
    expect(r.operations).toHaveLength(1);
    expect(r.operations[0].type).toBe('edit_file'); // the blind write_file never reached the user
    const { project: out } = applyOperations(project(), r.operations);
    expect(readFile(out, 'esp/main.ino')).toContain('delay(900);');
    expect(readFile(out, 'esp/main.ino')).toContain('int a = 1;'); // nothing erased
  });

  it('editing an existing file it never asked for triggers an automatic read', async () => {
    const calls: any[] = [];
    const f = (async (_u: string, init: RequestInit) => {
      calls.push(JSON.parse(String(init.body)));
      if (calls.length === 1) return res({ message: 'Editing directly.', operations: [{ type: 'edit_file', path: 'main.ino', edits: [{ kind: 'append', text: '// x\n' }] }] });
      return res({ message: 'Now based on the file.', operations: [{ type: 'edit_file', path: 'main.ino', edits: [{ kind: 'append', text: '// y\n' }] }] });
    }) as unknown as typeof fetch;
    const r = await runTurn({ settings, project: project(), history: [], userText: 'x', fetchImpl: f });
    expect(calls).toHaveLength(2);
    expect(JSON.stringify(calls[1].contents.at(-1))).toMatch(/DISCARDED/);
    expect(r.messages.map((m) => m.text)).toEqual(['Editing directly.', 'Now based on the file.']);
    expect(r.messages[0].filesRead).toEqual(['esp/main.ino']);
  });

  it('blind changes still pending when the rounds run out are dropped, with an explanation', async () => {
    let n = 0;
    const f = (async () => {
      n++;
      if (n < 6) return res({ message: `looking ${n}`, requestFiles: [`ghost${n}.c`] }); // keeps asking for files that do not exist
      return res({ message: 'finally', operations: [{ type: 'write_file', path: 'esp/main.ino', content: 'int x;\n' }] });
    }) as unknown as typeof fetch;
    const r = await runTurn({ settings, project: project(), history: [], userText: 'x', fetchImpl: f });
    expect(n).toBe(6);
    expect(r.operations).toEqual([]);
    expect(r.messages.at(-1)!.text).toMatch(/dropped because they modify files the assistant was never shown/);
  });

  it('write_file without content / with empty content never empties an existing file', () => {
    const p = project();
    for (const op of [{ type: 'write_file' as const, path: 'esp/main.ino' }, { type: 'write_file' as const, path: 'esp/main.ino', content: '' }]) {
      const { project: out, results } = applyOperations(p, [op]);
      expect(results[0].ok).toBe(false);
      expect(results[0].summary).toMatch(/left untouched|would erase/);
      expect(readFile(out, 'esp/main.ino')).toBe(SRC);
    }
    expect(applyOperations(p, [{ type: 'create_file', path: 'esp/n.c' }]).results[0].ok).toBe(false);
    expect(applyOperations(p, [{ type: 'create_file', path: 'esp/n.c', content: '' }]).results[0].ok).toBe(true);
  });

  it('warns about drastic shrinking and abbreviation placeholders; strips a copied gutter', () => {
    const big = Array.from({ length: 40 }, (_, i) => `int v${i} = ${i};`).join('\n') + '\n';
    const p = project();
    p.fileGroups.g[0].content = big;
    const shrink = applyOperations(p, [{ type: 'write_file', path: 'esp/main.ino', content: 'int v0 = 0;\n' }]).results[0];
    expect(shrink.ok).toBe(true);
    expect(shrink.warnings?.[0]).toMatch(/Replaces 40 lines with only 1/);
    const abbreviated = applyOperations(p, [{ type: 'write_file', path: 'esp/main.ino', content: 'int a;\n// ... rest of the code unchanged\nint b;\n' + 'x'.repeat(400) }]).results[0];
    expect(abbreviated.warnings?.join(' ')).toMatch(/abbreviation/);
    const gutter = applyOperations(project(), [{ type: 'write_file', path: 'esp/main.ino', content: '1| int a = 1;\n2| int b = 2;\n3| int c = 3;\n' }]);
    expect(readFile(gutter.project, 'esp/main.ino')).toBe('int a = 1;\nint b = 2;\nint c = 3;\n');
  });

  it('the instruction forbids blind edits and abbreviated rewrites', () => {
    expect(SYSTEM_INSTRUCTION).toMatch(/NEVER CHANGE A FILE YOU HAVE NOT BEEN SHOWN/);
    expect(SYSTEM_INSTRUCTION).toMatch(/Never send "requestFiles" and "operations" together/);
    expect(SYSTEM_INSTRUCTION).toMatch(/COMPLETE new file/);
  });
});

it('edits that delete most of a file are flagged', () => {
  const p = project();
  p.fileGroups.g[0].content = Array.from({ length: 30 }, (_, i) => `int v${i} = ${i};`).join('\n') + '\n';
  const r = applyOperations(p, [{ type: 'edit_file', path: 'esp/main.ino', edits: [{ kind: 'replace_lines', startLine: 1, endLine: 29, text: '' }] }]).results[0];
  expect(r.ok).toBe(true);
  expect(r.warnings?.[0]).toMatch(/remove most of the file \(30 → 1 lines\)/);
});

describe('repair loop and reply sanitising (real-world Gemini output)', () => {
  const settings = { ...DEFAULT_AI_SETTINGS, apiKey: 'k' };

  it('drops filler fields so an absent "content" stays absent', async () => {
    const { parseReply } = await import('../services/ai/gemini');
    const r = parseReply(JSON.stringify({ message: 'm', operations: [
      { type: 'write_file', path: 'a/b.c', reason: 'x', to: '', y: 0 },
      { type: 'add_wire', fromNode: 'a', fromPin: 'P', toNode: 'b', toPin: 'Q', y: 0, x: 0 },
      { type: 'add_component', kind: 'resistor', x: 10, y: 0 },
      { type: 'edit_file', path: 'a/b.c', edits: [{ kind: 'delete', find: 'x', text: '', startLine: null }] },
    ] }));
    expect(r.operations![0]).toEqual({ type: 'write_file', path: 'a/b.c', reason: 'x' });
    expect(r.operations![1]).toEqual({ type: 'add_wire', fromNode: 'a', fromPin: 'P', toNode: 'b', toPin: 'Q' });
    expect(r.operations![2]).toMatchObject({ x: 10, y: 0 }); // positions are meaningful for components
    expect(r.operations![3].edits![0]).toEqual({ kind: 'delete', find: 'x', text: '' }); // empty text = deletion is kept
  });

  it('a write_file without content is sent back to the model with the reason, and the fixed reply is what the user sees', async () => {
    const calls: any[] = [];
    const f = (async (_u: string, init: RequestInit) => {
      calls.push(JSON.parse(String(init.body)));
      if (calls.length === 1) return res({ message: 'Need the file.', requestFiles: ['esp/main.ino'] });
      if (calls.length === 2) return res({ message: 'Rewriting it.', operations: [{ type: 'write_file', path: 'esp/main.ino', reason: 'blink', to: '', y: 0 }] }); // the real failure: no content
      return res({ message: 'Here is the full file.', operations: [{ type: 'write_file', path: 'esp/main.ino', content: 'void setup() {}\nvoid loop() {}\n' }] });
    }) as unknown as typeof fetch;
    const r = await runTurn({ settings, project: project(), history: [], userText: 'rewrite', fetchImpl: f });
    expect(calls).toHaveLength(3);
    const feedback = calls[2].contents.at(-1).parts[0].text as string;
    expect(feedback).toContain('could not be applied');
    expect(feedback).toContain('write_file esp/main.ino');
    expect(feedback).toContain('COMPLETE');
    expect(r.messages.map((m) => m.text)).toEqual(['Need the file.', 'Rewriting it.', 'Here is the full file.']);
    expect(r.operations).toHaveLength(1);
    expect((r.operations[0] as any).content).toContain('void loop()');
    const { project: out, results } = applyOperations(project(), r.operations);
    expect(results[0].ok).toBe(true);
    expect(readFile(out, 'esp/main.ino')).toContain('void setup() {}');
  });

  it('after the repair attempts the failing operation is shown as failed — the file is never erased', async () => {
    let n = 0;
    const f = (async () => {
      n++;
      if (n === 1) return res({ message: 'read', requestFiles: ['esp/main.ino'] });
      return res({ message: `try ${n}`, operations: [{ type: 'write_file', path: 'esp/main.ino' }] });
    }) as unknown as typeof fetch;
    const r = await runTurn({ settings, project: project(), history: [], userText: 'x', fetchImpl: f });
    expect(n).toBe(4); // read + first try + two repairs
    const { project: out, results } = applyOperations(project(), r.operations);
    expect(results[0].ok).toBe(false);
    expect(readFile(out, 'esp/main.ino')).toBe(SRC);
  });

  it('retries of the same unanswered request are not sent to the model repeatedly', async () => {
    const calls: any[] = [];
    const f = (async (_u: string, init: RequestInit) => { calls.push(JSON.parse(String(init.body))); return res({ message: 'ok' }); }) as unknown as typeof fetch;
    const history = Array.from({ length: 5 }, () => ({ role: 'user' as const, text: 'make it GPIO 3' }));
    await runTurn({ settings, project: project(), history, userText: 'think again', fetchImpl: f });
    const userTexts = calls[0].contents.flatMap((c: any) => c.parts.map((p: any) => p.text));
    expect(userTexts.filter((t: string) => t === 'make it GPIO 3')).toHaveLength(1);
  });
});
