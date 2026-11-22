import { describe, expect, it } from 'vitest';
import type { TcsProject } from '../types/circuit';
import { applyOperations, diffFiles, lineDiff } from '../services/ai/changes';
import { runTurn } from '../services/ai/agent';
import { DEFAULT_AI_SETTINGS } from '../services/ai/settings';
import { listModels } from '../services/ai/gemini';
import { readFile } from '../services/ai/workspace';

const project = (): TcsProject => ({
  format: 'tarboush-project', version: 1, exportedAt: '', name: 'T',
  boards: [{ id: 'uno', boardKind: 'arduino-uno', x: 0, y: 0, activeFileGroupId: 'g1', languageMode: 'arduino', serialBaudRate: 9600, libraries: [] }],
  fileGroups: { g1: [{ name: 'main.ino', content: 'void setup() {\n  pinMode(13, OUTPUT);\n}\nvoid loop() {\n  delay(100);\n}\n' }, { name: 'old.h', content: '#pragma once\n' }] },
  components: [{ id: 'led1', kind: 'led-red', x: 10, y: 10 }],
  wires: [],
  activeBoardId: 'uno',
});

describe('AI change engine', () => {
  it('edits, creates, moves, copies and deletes files without touching the input', () => {
    const p = project();
    const { project: out, results } = applyOperations(p, [
      { type: 'edit_file', path: 'uno/main.ino', edits: [
        { kind: 'replace', find: 'delay(100);', text: 'delay(500);' },
        { kind: 'insert_after', find: 'pinMode(13, OUTPUT);', text: '\n  Serial.begin(9600);' },
        { kind: 'append', text: '// end\n' },
      ] },
      { type: 'create_file', path: 'uno/util.h', content: '// util\n' },
      { type: 'move_file', from: 'uno/old.h', to: 'uno/lib/old.h' },
      { type: 'copy_file', from: 'uno/util.h', to: 'uno/util_copy.h' },
      { type: 'delete_file', path: 'uno/util.h' },
    ]);
    expect(results.every((r) => r.ok), JSON.stringify(results)).toBe(true);
    expect(readFile(out, 'uno/main.ino')).toContain('delay(500);');
    expect(readFile(out, 'uno/main.ino')).toContain('Serial.begin(9600);');
    expect(readFile(out, 'uno/main.ino')!.endsWith('// end\n')).toBe(true);
    expect(readFile(out, 'uno/lib/old.h')).toBe('#pragma once\n');
    expect(readFile(out, 'uno/old.h')).toBeNull();
    expect(readFile(out, 'uno/util_copy.h')).toBe('// util\n');
    expect(readFile(out, 'uno/util.h')).toBeNull();
    // input untouched
    expect(readFile(p, 'uno/main.ino')).toContain('delay(100);');
    expect(readFile(p, 'uno/old.h')).toBe('#pragma once\n');
  });

  it('supports line-range edits and rejects ambiguous / missing anchors with a rollback', () => {
    const p = project();
    const ok = applyOperations(p, [{ type: 'edit_file', path: 'uno/main.ino', edits: [{ kind: 'replace_lines', startLine: 2, endLine: 2, text: '  pinMode(8, OUTPUT);' }] }]);
    expect(readFile(ok.project, 'uno/main.ino')).toContain('pinMode(8, OUTPUT);');

    const bad = applyOperations(p, [
      { type: 'edit_file', path: 'uno/main.ino', edits: [{ kind: 'replace', find: 'void', text: 'int' }] }, // 2 matches
      { type: 'edit_file', path: 'uno/main.ino', edits: [{ kind: 'append', text: 'x' }, { kind: 'replace', find: 'nope', text: '' }] }, // partial failure
    ]);
    expect(bad.results.map((r) => r.ok)).toEqual([false, false]);
    expect(bad.results[0].summary).toMatch(/matches 2 places/);
    expect(readFile(bad.project, 'uno/main.ino')).toBe(readFile(p, 'uno/main.ino')); // rolled back
  });

  it('handles CRLF files when the model writes LF', () => {
    const p = project();
    p.fileGroups.g1[0].content = 'a\r\nb\r\nc\r\n';
    const { project: out } = applyOperations(p, [{ type: 'edit_file', path: 'uno/main.ino', edits: [{ kind: 'replace', find: 'a\nb', text: 'X\nY' }] }]);
    expect(readFile(out, 'uno/main.ino')).toBe('X\r\nY\r\nc\r\n');
  });

  it('validates circuit operations against the catalogs', () => {
    const p = project();
    const { project: out, results } = applyOperations(p, [
      { type: 'add_component', kind: 'resistor', id: 'r1', propsJson: '{"resistance":330}' },
      { type: 'add_wire', fromNode: 'uno', fromPin: 'D13', toNode: 'r1', toPin: 'A' },
      { type: 'add_wire', fromNode: 'r1', fromPin: 'B', toNode: 'led1', toPin: 'A' },
      { type: 'add_wire', fromNode: 'r1', fromPin: 'NOPE', toNode: 'led1', toPin: 'A' },
      { type: 'add_component', kind: 'not-a-part' },
      { type: 'update_component', id: 'led1', propsJson: '{"color":"#00ff00"}' },
    ]);
    expect(results.map((r) => r.ok)).toEqual([true, true, true, false, false, true]);
    expect(out.components.find((c) => c.id === 'r1')?.props).toEqual({ resistance: 330 });
    expect(out.wires).toHaveLength(2);
    expect(out.components.find((c) => c.id === 'led1')?.props).toEqual({ color: '#00ff00' });

    const removed = applyOperations(out, [{ type: 'remove_component', id: 'r1' }]);
    expect(removed.project.wires).toHaveLength(0);
  });

  it('adds and removes boards with their file group', () => {
    const { project: out } = applyOperations(project(), [{ type: 'add_board', boardKind: 'esp32-s3', id: 'esp' }]);
    expect(out.boards.map((b) => b.id)).toEqual(['uno', 'esp']);
    expect(out.fileGroups['group-esp']?.length).toBeGreaterThan(0);
    const back = applyOperations(out, [{ type: 'remove_board', id: 'esp' }]);
    expect(back.project.fileGroups['group-esp']).toBeUndefined();
  });

  it('diffs files for review', () => {
    const p = project();
    const { project: out } = applyOperations(p, [
      { type: 'edit_file', path: 'uno/main.ino', edits: [{ kind: 'replace', find: 'delay(100);', text: 'delay(500);' }] },
      { type: 'delete_file', path: 'uno/old.h' },
      { type: 'create_file', path: 'uno/new.c', content: 'x' },
    ]);
    const d = diffFiles(p, out);
    expect(d.map((x) => `${x.kind}:${x.path}`)).toEqual(['modified:uno/main.ino', 'created:uno/new.c', 'deleted:uno/old.h']);
    const lines = lineDiff(d[0].before, d[0].after);
    expect(lines.filter((l) => l.t === 'del').map((l) => l.text)).toEqual(['  delay(100);']);
    expect(lines.filter((l) => l.t === 'add').map((l) => l.text)).toEqual(['  delay(500);']);
  });
});

const jsonRes = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const candidate = (reply: unknown) => jsonRes({ candidates: [{ content: { parts: [{ text: JSON.stringify(reply) }] }, finishReason: 'STOP' }] });

describe('AI agent turn', () => {
  it('requests files, receives their contents, then proposes edits — without changing the project', async () => {
    const p = project();
    const before = JSON.stringify(p);
    const calls: any[] = [];
    const fetchImpl = (async (url: string, init: RequestInit) => {
      calls.push({ url, init, body: JSON.parse(String(init.body)) });
      if (calls.length === 1) return candidate({ message: 'Let me look.', requestFiles: ['uno/main.ino', 'uno/missing.c'] });
      return candidate({ message: 'Slower blink.', operations: [{ type: 'edit_file', path: 'uno/main.ino', edits: [{ kind: 'replace', find: 'delay(100);', text: 'delay(1000);' }] }] });
    }) as unknown as typeof fetch;

    const r = await runTurn({ settings: { ...DEFAULT_AI_SETTINGS, apiKey: 'k-secret', model: 'gemini-test' }, project: p, history: [], userText: 'slow the blink', fetchImpl });

    expect(calls).toHaveLength(2);
    expect(calls[0].url).toContain('/models/gemini-test:generateContent');
    expect(calls[0].url).not.toContain('k-secret'); // key never in the URL
    expect((calls[0].init.headers as any)['x-goog-api-key']).toBe('k-secret');
    expect(calls[0].body.generationConfig.responseMimeType).toBe('application/json');
    // round 1: tree only, no file bodies
    const first = calls[0].body.contents.at(-1).parts[0].text as string;
    expect(first).toContain('uno/main.ino (6 lines');
    expect(first).not.toContain('pinMode(13, OUTPUT);\n}');
    // round 2: contents of the requested file, error for the missing one
    const second = calls[1].body.contents.at(-1).parts[0].text as string;
    expect(second).toContain('pinMode(13, OUTPUT)');
    expect(second).toContain('file does not exist');

    expect(r.filesRead).toEqual(['uno/main.ino']);
    expect(r.operations).toHaveLength(1);
    expect(JSON.stringify(p)).toBe(before); // proposal only
  });

  it('surfaces API errors and tolerates non-JSON replies', async () => {
    const bad = (async () => jsonRes({ error: { message: 'API key not valid' } }, 400)) as unknown as typeof fetch;
    await expect(runTurn({ settings: { ...DEFAULT_AI_SETTINGS, apiKey: 'x' }, project: project(), history: [], userText: 'hi', fetchImpl: bad })).rejects.toThrow(/check the key/);

    const plain = (async () => jsonRes({ candidates: [{ content: { parts: [{ text: 'just text' }] } }] })) as unknown as typeof fetch;
    const r = await runTurn({ settings: { ...DEFAULT_AI_SETTINGS, apiKey: 'x' }, project: project(), history: [], userText: 'hi', fetchImpl: plain });
    expect(r.message).toBe('just text');
    expect(r.operations).toEqual([]);

    await expect(runTurn({ settings: DEFAULT_AI_SETTINGS, project: project(), history: [], userText: 'hi' })).rejects.toThrow(/API key/);
  });

  it('lists only generateContent gemini models', async () => {
    const f = (async () => jsonRes({ models: [
      { name: 'models/gemini-2.5-pro', supportedGenerationMethods: ['generateContent'] },
      { name: 'models/embedding-001', supportedGenerationMethods: ['embedContent'] },
      { name: 'models/gemini-2.5-flash', supportedGenerationMethods: ['generateContent', 'countTokens'] },
    ] })) as unknown as typeof fetch;
    expect(await listModels('k', f)).toEqual(['gemini-2.5-flash', 'gemini-2.5-pro']);
  });
});

describe('AI panel', () => {
  it('renders a pending proposal with a diff-ready file list and no auto-apply', async () => {
    const { createElement } = await import('react');
    const { renderToStaticMarkup } = await import('react-dom/server');
    const { AiAgentPanel } = await import('../components/AiAgentPanel');
    let applied = 0;
    const html = renderToStaticMarkup(
      createElement(AiAgentPanel, {
        project: project(),
        telemetry: { nodeVoltages: {}, pinStates: {}, componentStates: {}, faults: [], totalCurrentMa: 0, totalPowerMw: 0 },
        messages: [
          { role: 'user', text: 'slow it down' },
          { role: 'assistant', text: 'Done.', filesRead: ['uno/main.ino'], operations: [
            { type: 'edit_file', path: 'uno/main.ino', reason: 'slower blink', edits: [{ kind: 'replace', find: 'delay(100);', text: 'delay(900);' }] },
            { type: 'delete_file', path: 'uno/ghost.c' },
          ] },
        ],
        setMessages: () => {},
        onApply: () => { applied++; },
      }),
    );
    expect(html).toContain('Proposed changes');
    expect(html).toContain('Apply 1 change');
    expect(html).toContain('does not exist'); // failing op is flagged, not applied
    expect(html).toContain('uno/main.ino');
    expect(applied).toBe(0);
  });
});
