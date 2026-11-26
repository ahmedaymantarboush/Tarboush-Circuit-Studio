import { describe, expect, it } from 'vitest';
import type { TcsProject } from '../types/circuit';
import { applyOperations } from '../services/ai/changes';
import { contentHash, readFile } from '../services/ai/workspace';
import { runTurn } from '../services/ai/agent';
import { DEFAULT_AI_SETTINGS } from '../services/ai/settings';
import { COMPONENT_CATALOG } from '../catalog/componentCatalog';

const resistor = COMPONENT_CATALOG.find((c) => c.behavior === 'resistor')!.kind;
const led = COMPONENT_CATALOG.find((c) => c.behavior === 'led')!.kind;

const board = (id: string, g: string) => ({ id, boardKind: 'arduino-uno', x: 0, y: 0, activeFileGroupId: g, languageMode: 'arduino' as const, serialBaudRate: 9600, libraries: [] });
const project = (boards = 1): TcsProject => ({
  format: 'tarboush-project', version: 1, exportedAt: '', name: 'T',
  boards: boards === 1 ? [board('uno', 'g1')] : [board('uno', 'g1'), board('uno-2', 'g2')],
  fileGroups: { g1: [{ name: 'main.ino', content: 'void setup() {}\nvoid loop() {}\n' }], g2: [{ name: 'main.ino', content: '// second\n' }] },
  components: [{ id: 'r1', kind: resistor, x: 10, y: 10, props: { resistance: 220 } }],
  wires: [],
  activeBoardId: 'uno',
});
const one = (p: TcsProject, op: any, opts?: any) => applyOperations(p, [op], opts).results[0];

describe('component property validation', () => {
  it('rejects values outside the range the simulator accepts', () => {
    const r = one(project(), { type: 'update_component', id: 'r1', props: [{ key: 'resistance', number: -5 }] });
    expect(r.ok).toBe(false);
    expect(r.summary).toMatch(/resistance/);
    expect(r.summary).toMatch(/between/);
  });
  it('rejects the wrong type ("330k" string, not a number)', () => {
    const r = one(project(), { type: 'update_component', id: 'r1', props: [{ key: 'resistance', string: '330k' }] });
    expect(r.ok).toBe(false);
    expect(r.summary).toMatch(/must be a number/);
  });
  it('rejects a non-finite number and a bad colour', () => {
    expect(one(project(), { type: 'update_component', id: 'r1', props: [{ key: 'resistance', number: Infinity }] }).ok).toBe(false);
    expect(one(project(), { type: 'add_component', kind: led, props: [{ key: 'color', string: 'javascript:alert(1)' }] }).ok).toBe(false);
  });
  it('accepts valid values and leaves the project changed', () => {
    const { project: out, results } = applyOperations(project(), [
      { type: 'update_component', id: 'r1', props: [{ key: 'resistance', number: 330 }] },
      { type: 'add_component', kind: led, props: [{ key: 'color', string: '#22c55e' }, { key: 'forwardVoltage', number: 2.1 }] },
    ]);
    expect(results.every((r) => r.ok), JSON.stringify(results)).toBe(true);
    expect(out.components.find((c) => c.id === 'r1')!.props!.resistance).toBe(330);
  });
  it('does not apply a failed update (rolled back)', () => {
    const { project: out } = applyOperations(project(), [{ type: 'update_component', id: 'r1', label: 'X', props: [{ key: 'resistance', number: -1 }] }]);
    expect(out.components[0].label).toBeUndefined();
    expect(out.components[0].props!.resistance).toBe(220);
  });
  it('warns, but does not fail, on a key the part does not list', () => {
    const r = one(project(), { type: 'update_component', id: 'r1', props: [{ key: 'tolerancePct', number: 5 }] });
    expect(r.ok).toBe(true);
    expect(r.warnings?.join(' ')).toMatch(/tolerancePct/);
  });
});

describe('file paths', () => {
  it('multi-board: a path without a board id is refused', () => {
    const r = one(project(2), { type: 'create_file', path: 'util.h', content: '// x\n' });
    expect(r.ok).toBe(false);
    expect(r.summary).toMatch(/board id/);
    expect(r.summary).toMatch(/uno-2/);
  });
  it('multi-board: the bare name never silently picks the active board for an edit', () => {
    const r = one(project(2), { type: 'edit_file', path: 'main.ino', edits: [{ kind: 'append', text: '//x\n' }] });
    expect(r.ok).toBe(false);
  });
  it('a typo in the board id is refused instead of creating a junk file', () => {
    for (const n of [1, 2]) {
      const r = one(project(n), { type: 'create_file', path: 'uno-3/main.ino', content: 'x' });
      expect(r.ok, `boards=${n}`).toBe(false);
      expect(r.summary).toMatch(/board/);
    }
  });
  it('still allows sub-folders inside a board and the full board prefix', () => {
    const ok = applyOperations(project(2), [
      { type: 'create_file', path: 'uno/lib/util.h', content: '// u\n' },
      { type: 'create_file', path: 'uno-2/notes.txt', content: 'n' },
    ]);
    expect(ok.results.every((r) => r.ok)).toBe(true);
    expect(readFile(ok.project, 'uno/lib/util.h')).toBe('// u\n');
    expect(applyOperations(project(), [{ type: 'create_file', path: 'lib/util.h', content: 'x' }]).results[0].ok).toBe(true);
  });
  it('rejects traversal and odd names', () => {
    for (const path of ['uno/../x.c', 'uno//x.c', 'uno/a\\b.c', 'uno/' + 'a'.repeat(300), 'uno/x\0.c']) {
      expect(one(project(), { type: 'create_file', path, content: 'x' }).ok, path).toBe(false);
    }
  });
});

describe('file changed since the assistant read it', () => {
  const p = project();
  const base = { 'uno/main.ino': contentHash(readFile(p, 'uno/main.ino')!) };
  const edit = { type: 'edit_file', path: 'uno/main.ino', edits: [{ kind: 'replace_lines', startLine: 1, endLine: 1, text: 'void setup() { init(); }' }] };
  it('applies when the file is unchanged', () => {
    expect(one(p, edit, { baseHashes: base }).ok).toBe(true);
  });
  it('refuses edit, rewrite and delete when the user edited the file meanwhile', () => {
    const changed = project();
    changed.fileGroups.g1[0].content = '// user added a line\nvoid setup() {}\nvoid loop() {}\n';
    for (const op of [edit, { type: 'write_file', path: 'uno/main.ino', content: 'x' }, { type: 'delete_file', path: 'uno/main.ino' }, { type: 'move_file', from: 'uno/main.ino', to: 'uno/m.ino' }]) {
      const r = one(changed, op, { baseHashes: base });
      expect(r.ok, op.type).toBe(false);
      expect(r.summary).toMatch(/changed since/);
    }
    expect(readFile(changed, 'uno/main.ino')).toContain('user added');
  });
  it('does not block files the model never read, nor when no hashes are given', () => {
    expect(one(p, { type: 'create_file', path: 'uno/new.h', content: 'x' }, { baseHashes: base }).ok).toBe(true);
    expect(one(p, edit).ok).toBe(true);
  });
  it('contentHash is stable and sensitive', () => {
    expect(contentHash('a')).toBe(contentHash('a'));
    expect(contentHash('a')).not.toBe(contentHash('b'));
    expect(contentHash('')).not.toBe(contentHash(' '));
  });
  it('runTurn reports the hash of every file it showed the model', async () => {
    const replies = [
      { message: 'reading', requestFiles: ['uno/main.ino'] },
      { message: 'done', operations: [{ type: 'edit_file', path: 'uno/main.ino', edits: [{ kind: 'append', text: '//e\n' }] }] },
    ];
    let i = 0;
    const fetchImpl = (async () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(replies[i++]) }] }, finishReason: 'STOP' }] }), { status: 200 })) as typeof fetch;
    const r = await runTurn({ settings: { ...DEFAULT_AI_SETTINGS, apiKey: 'test-key' }, project: p, history: [], userText: 'x', fetchImpl });
    expect(r.baseHashes).toEqual(base);
    expect(r.operations).toHaveLength(1);
  });
});
