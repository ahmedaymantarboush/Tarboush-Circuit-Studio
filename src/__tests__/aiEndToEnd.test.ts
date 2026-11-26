import { describe, expect, it } from 'vitest';
import type { TcsProject } from '../types/circuit';
import type { ChatMessage } from '../services/ai/types';
import { DEMO_PROJECTS } from '../services/demoProjects';
import { normalizeTcsProject } from '../services/exportService';
import { runTurn } from '../services/ai/agent';
import { computeAiPreview, applyIfComplete } from '../services/ai/applyGuard';
import { applyOperations, diffFiles } from '../services/ai/changes';
import { DEFAULT_AI_SETTINGS } from '../services/ai/settings';
import { createFakeProvider } from '../services/ai/providers/fake';
import { readFile } from '../services/ai/workspace';

// End-to-end dry run on a real sample project: ask, preview, apply, undo. The AI is a scripted fake; no network.
// The undo stack below is a copy of App.tsx's setProject/handleUndo (past list of whole projects), so this test
// proves the project the AI produces is undo-safe, not that the button is wired.
const sample = () => normalizeTcsProject(JSON.parse(JSON.stringify(DEMO_PROJECTS.find((d) => d.project.boards.length === 1 && Object.values(d.project.fileGroups)[0]?.length)!.project))).project;
const settings = { ...DEFAULT_AI_SETTINGS, apiKey: '' };

function firstFile(p: TcsProject) {
  const b = p.boards[0]; const f = p.fileGroups[b.activeFileGroupId][0];
  return { path: `${b.id}/${f.name}`, content: f.content };
}
function undoStack(initial: TcsProject) {
  let project = initial; const past: TcsProject[] = [];
  return {
    get project() { return project; },
    set: (next: TcsProject) => { if (next !== project) past.push(project); project = next; },
    undo: () => { if (past.length) project = past.pop()!; },
  };
}

describe('AI end to end on a sample project', () => {
  it('ask, preview, apply, undo: the project returns exactly to what it was', async () => {
    const start = sample(); const startJson = JSON.stringify(start);
    const { path, content } = firstFile(start);
    const firstLine = content.split('\n').find((l) => l.trim().length > 3)!;
    const provider = createFakeProvider([
      { message: 'Reading it.', requestFiles: [path] },
      { message: 'Added a comment.', operations: [{ type: 'edit_file', path, edits: [{ kind: 'replace', find: firstLine, text: `// added by AI\n${firstLine}` }] }] },
    ]);
    const turn = await runTurn({ settings, provider, project: start, history: [], userText: 'add a comment' });
    expect(turn.operations).toHaveLength(1);
    expect(JSON.stringify(start)).toBe(startJson); // asking changes nothing

    const messages: ChatMessage[] = [{ role: 'assistant', text: turn.message, operations: turn.operations, baseHashes: turn.baseHashes } as ChatMessage];
    const preview = computeAiPreview(messages, start);
    expect(preview).toHaveLength(1);
    expect(preview![0].after).toContain('// added by AI');
    expect(JSON.stringify(start)).toBe(startJson); // previewing changes nothing

    const h = undoStack(start);
    const res = applyOperations(start, turn.operations, { baseHashes: turn.baseHashes, atomic: true });
    expect(applyIfComplete(res.applied, () => h.set(res.project), () => {})).toBe(true);
    expect(readFile(h.project, path)).toContain('// added by AI');
    expect(diffFiles(start, h.project).map((c) => c.path)).toEqual([path]);

    h.undo();
    expect(JSON.stringify(h.project)).toBe(startJson);
    expect(readFile(h.project, path)).toBe(content);
  });

  it('hash guard: if the user edits the file after the AI read it, apply is refused and nothing changes', async () => {
    const start = sample();
    const { path, content } = firstFile(start);
    const firstLine = content.split('\n').find((l) => l.trim().length > 3)!;
    const provider = createFakeProvider([
      { message: 'Reading.', requestFiles: [path] },
      { message: 'Edit.', operations: [{ type: 'edit_file', path, edits: [{ kind: 'replace', find: firstLine, text: `${firstLine} // x` }] }] },
    ]);
    const turn = await runTurn({ settings, provider, project: start, history: [], userText: 'edit' });
    // user keeps typing in the same file
    const typed = JSON.parse(JSON.stringify(start)) as TcsProject;
    const b = typed.boards[0]; typed.fileGroups[b.activeFileGroupId][0].content += '\n// user typed this\n';
    const typedJson = JSON.stringify(typed);

    const res = applyOperations(typed, turn.operations, { baseHashes: turn.baseHashes, atomic: true });
    expect(res.applied).toBe(false);
    expect(res.results[0].summary).toMatch(/changed|stale|since/i);
    expect(JSON.stringify(res.project)).toBe(typedJson);
    expect(computeAiPreview([{ role: 'assistant', text: '', operations: turn.operations, baseHashes: turn.baseHashes } as ChatMessage], typed)).toBeNull();
    let refused = ''; let ran = false;
    expect(applyIfComplete(res.applied, () => { ran = true; }, (n) => { refused = n; })).toBe(false);
    expect(ran).toBe(false); expect(refused).toMatch(/Nothing was applied/);
  });

  it('a file the user changed in a way that does not touch the same text is still refused (hash is per file)', async () => {
    const start = sample(); const { path, content } = firstFile(start);
    const line = content.split('\n').find((l) => l.trim().length > 3)!;
    const provider = createFakeProvider([{ message: 'r', requestFiles: [path] }, { message: 'e', operations: [{ type: 'edit_file', path, edits: [{ kind: 'replace', find: line, text: line }] }] }]);
    const turn = await runTurn({ settings, provider, project: start, history: [], userText: 'x' });
    const typed = JSON.parse(JSON.stringify(start)) as TcsProject;
    typed.fileGroups[typed.boards[0].activeFileGroupId][0].content = content + '\n';
    expect(applyOperations(typed, turn.operations, { baseHashes: turn.baseHashes, atomic: true }).applied).toBe(false);
  });

  it('a second undo step does nothing extra, and a failed (atomic) apply adds no undo step', async () => {
    const start = sample(); const h = undoStack(start);
    const bad = applyOperations(start, [{ type: 'edit_file', path: 'nope/none.ino', edits: [{ kind: 'replace', find: 'a', text: 'b' }] }], { atomic: true });
    applyIfComplete(bad.applied, () => h.set(bad.project), () => {});
    h.undo();
    expect(JSON.stringify(h.project)).toBe(JSON.stringify(start));
  });
});

import { SYSTEM_INSTRUCTION } from '../services/ai/prompt';
describe('system prompt matches how the studio behaves today', () => {
  it('says apply is all or nothing', () => expect(SYSTEM_INSTRUCTION).toMatch(/ALL OR NOTHING[\s\S]*EVERY operation/));
  it('says long files are clipped and a write_file on one is dropped', () => expect(SYSTEM_INSTRUCTION).toMatch(/clipped[\s\S]*write_file on a clipped file is dropped/));
  it('says the earlier chat is shortened and files must be re-requested', () => expect(SYSTEM_INSTRUCTION).toMatch(/earlier conversation[\s\S]*shortened[\s\S]*Re-request a file/));
  it('says a wired pin cannot be removed from a part definition', () => expect(SYSTEM_INSTRUCTION).toMatch(/cannot remove a pin that a placed part still has a wire on/));
  it('no longer promises that operations are applied one by one regardless of failures', () => expect(SYSTEM_INSTRUCTION).not.toMatch(/failing operation is skipped|later operations still run/i));
});
