import { describe, expect, it } from 'vitest';
import type { TcsProject } from '../types/circuit';
import type { ChatMessage } from '../services/ai/types';
import { compactHistory, HISTORY_BUDGET, MAX_HISTORY_MESSAGE } from '../services/ai/history';
import { runTurn } from '../services/ai/agent';
import { DEFAULT_AI_SETTINGS } from '../services/ai/settings';
import { createFakeProvider } from '../services/ai/providers/fake';

type C = { role: 'user' | 'model'; parts: Array<{ text: string }> };
const mk = (n: number, size: number): C[] => Array.from({ length: n }, (_, i) => ({ role: i % 2 === 0 ? 'user' : 'model', parts: [{ text: `${i}:` + 'x'.repeat(size) }] }) as C);
const total = (c: C[]) => c.reduce((s, m) => s + m.parts.reduce((t, p) => t + p.text.length, 0), 0);

describe('compactHistory', () => {
  it('leaves a short history untouched', () => {
    const c = mk(4, 100);
    expect(compactHistory(c)).toEqual(c);
  });
  it('drops the oldest messages first and keeps the newest', () => {
    const c = mk(40, 1500);
    const out = compactHistory(c);
    expect(total(out)).toBeLessThanOrEqual(HISTORY_BUDGET + 400);
    expect(out.at(-1)!.parts.at(-1)!.text.startsWith('39:')).toBe(true);
    expect(JSON.stringify(out)).not.toContain('"0:x');
  });
  it('starts with a user message, alternates roles, and says how many were left out', () => {
    const out = compactHistory(mk(41, 1500));
    expect(out[0].role).toBe('user');
    expect(out.every((m, i) => i === 0 || m.role !== out[i - 1].role)).toBe(true);
    expect(out[0].parts[0].text).toMatch(/\d+ earlier message/);
  });
  it('cuts a single huge message to the per-message cap, with a marker', () => {
    const out = compactHistory([{ role: 'user', parts: [{ text: 'y'.repeat(50000) }] }]);
    expect(out[0].parts[0].text.length).toBeLessThanOrEqual(MAX_HISTORY_MESSAGE + 60);
    expect(out[0].parts[0].text).toMatch(/truncated/);
  });
  it('does not mutate its input', () => {
    const c = mk(40, 1500); const before = JSON.stringify(c);
    compactHistory(c);
    expect(JSON.stringify(c)).toBe(before);
  });
  it('an empty history stays empty', () => {
    expect(compactHistory([])).toEqual([]);
  });
});

describe('runTurn uses compaction', () => {
  const project = (): TcsProject => ({
    format: 'tarboush-project', version: 1, exportedAt: '', name: 'T',
    boards: [{ id: 'uno', boardKind: 'arduino-uno', x: 0, y: 0, activeFileGroupId: 'g1', languageMode: 'arduino', serialBaudRate: 9600, libraries: [] }],
    fileGroups: { g1: [{ name: 'main.ino', content: 'x\n' }] }, components: [], wires: [], activeBoardId: 'uno',
  });
  it('a 200-message chat sends a bounded history and still ends with the new request', async () => {
    const history: ChatMessage[] = Array.from({ length: 200 }, (_, i) => ({ role: i % 2 === 0 ? 'user' : 'assistant', text: `m${i} ` + 'z'.repeat(3000) }));
    const fake = createFakeProvider([{ message: 'ok' }]);
    await runTurn({ settings: { ...DEFAULT_AI_SETTINGS, apiKey: '' }, provider: fake, project: project(), history, userText: 'NEW REQUEST' });
    const sent = fake.calls[0].contents as C[];
    expect(total(sent.slice(0, -1))).toBeLessThanOrEqual(HISTORY_BUDGET + 400);
    expect(sent.at(-1)!.role).toBe('user');
    expect(sent.at(-1)!.parts[0].text).toContain('NEW REQUEST');
    expect(sent[0].role).toBe('user');
    expect(sent.every((m, i) => i === 0 || m.role !== sent[i - 1].role)).toBe(true);
  });
});
