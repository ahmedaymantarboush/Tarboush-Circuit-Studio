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

const alternates = (o: C[]) => o.every((m, i) => i === 0 || m.role !== o[i - 1].role);
const text = (o: C[]) => o.map((m) => m.parts.map((p) => p.text).join('|')).join('||');

describe('compactHistory', () => {
  it('the limits are the documented numbers', () => {
    expect(HISTORY_BUDGET).toBe(20000);
    expect(MAX_HISTORY_MESSAGE).toBe(2000);
  });
  it('leaves a short history untouched', () => {
    const c = mk(4, 100);
    expect(compactHistory(c)).toEqual(c);
  });
  it('an empty history stays empty', () => expect(compactHistory([])).toEqual([]));
  it('drops the oldest messages first and keeps the newest', () => {
    const out = compactHistory(mk(40, 1500));
    expect(total(out)).toBeLessThanOrEqual(HISTORY_BUDGET + 100);
    expect(out.at(-1)!.parts.at(-1)!.text.startsWith('39:')).toBe(true);
    expect(/(^|\|)0:x/.test(text(out))).toBe(false);
  });
  it('starts with a user turn, alternates roles, and the note turn still carries the original user text', () => {
    const out = compactHistory(mk(41, 1500));
    expect(out[0].role).toBe('user');
    expect(alternates(out)).toBe(true);
    expect(out[0].parts[0].text).toMatch(/^\(\d+ earlier messages? left out/);
    expect(out[0].parts.length).toBe(2);
    expect(out[0].parts[1].text).toMatch(/^\d+:x/); // the kept user message is still there after the note
  });
  it('boundary: a total of exactly the budget is kept, one character more drops something', () => {
    const exact: C[] = [
      { role: 'user', parts: [{ text: 'a'.repeat(1000) }] }, { role: 'model', parts: [{ text: 'b'.repeat(HISTORY_BUDGET - 1000) }] },
    ];
    // per-message cap would cut the big one, so use many turns of 2000 chars each
    const turns: C[] = Array.from({ length: 10 }, (_, i) => ({ role: i % 2 === 0 ? 'user' : 'model', parts: [{ text: 'k'.repeat(MAX_HISTORY_MESSAGE) }] }) as C);
    expect(total(turns)).toBe(HISTORY_BUDGET);
    expect(compactHistory(turns)).toEqual(turns);
    const over = [...turns]; over[9] = { role: 'model', parts: [{ text: 'k'.repeat(MAX_HISTORY_MESSAGE) }, { text: 'z' }] };
    const out = compactHistory(over);
    expect(out).not.toEqual(over);
    expect(out[0].parts[0].text).toMatch(/left out/);
    expect(exact.length).toBe(2);
  });
  it('wipe-out case: the newest turn alone is over budget (many merged parts) and is NOT dropped', () => {
    const merged: C = { role: 'model', parts: Array.from({ length: 15 }, (_, i) => ({ text: `${i}:` + 'x'.repeat(2500) })) };
    const out = compactHistory([{ role: 'user', parts: [{ text: 'hello' }] }, merged]);
    expect(out.length).toBeGreaterThan(0);
    expect(out[0].role).toBe('user');
    expect(alternates(out)).toBe(true);
    expect(out.at(-1)!.role).toBe('model');
    expect(out.at(-1)!.parts.at(-1)!.text.startsWith('14:')).toBe(true); // newest message kept
    expect(total(out)).toBeLessThanOrEqual(HISTORY_BUDGET + 100);
    expect(text(out)).toMatch(/\d+ earlier messages left out/);
  });
  it('a lone huge model turn gets a user note in front, never an empty history', () => {
    const out = compactHistory([{ role: 'model', parts: Array.from({ length: 12 }, () => ({ text: 'x'.repeat(2500) })) }]);
    expect(out[0].role).toBe('user');
    expect(out[0].parts[0].text).toMatch(/earlier messages? left out/);
    expect(out.at(-1)!.role).toBe('model');
  });
  it('the note says "1 earlier message" (singular) for one, "N earlier messages" for more, counting each message', () => {
    const one = compactHistory([
      { role: 'user', parts: [{ text: 'old' }] }, { role: 'model', parts: Array.from({ length: 10 }, () => ({ text: 'x'.repeat(2000) })) },
      { role: 'user', parts: [{ text: 'new' }] },
    ] as C[]);
    // everything before the last turn goes: the user turn (1 message) plus the model turn (10 messages) = 11
    expect(text(one)).toMatch(/\(11 earlier messages left out/);
    const single = compactHistory([
      { role: 'user', parts: [{ text: 'q' }] }, { role: 'model', parts: [{ text: 'm'.repeat(2000) }] },
    ] as C[], 1500);
    expect(text(single)).toMatch(/\(1 earlier message left out/);
    expect(text(single)).not.toMatch(/1 earlier messages/);
  });
  it('cuts a single huge message to the per-message cap, with a marker', () => {
    const out = compactHistory([{ role: 'user', parts: [{ text: 'y'.repeat(50000) }] }]);
    expect(out[0].parts[0].text.length).toBeLessThanOrEqual(MAX_HISTORY_MESSAGE + 20);
    expect(out[0].parts[0].text).toMatch(/truncated/);
  });
  it('does not mutate its input', () => {
    const c = mk(40, 1500); const before = JSON.stringify(c);
    compactHistory(c);
    expect(JSON.stringify(c)).toBe(before);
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

describe('compactHistory: a leading model turn that is dropped is counted in the note', () => {
  it('counts every message of the dropped leading model turn', () => {
    const out = compactHistory([
      { role: 'model', parts: [{ text: 'a' }, { text: 'b' }] }, { role: 'user', parts: [{ text: 'u' }] }, { role: 'model', parts: [{ text: 'm' }] },
    ] as C[]);
    expect(out.map((t) => t.role)).toEqual(['user', 'model']);
    expect(out[0].parts[0].text).toMatch(/^\(2 earlier messages left out/);
    expect(out[0].parts[1].text).toBe('u');
  });
  it('adds the budget drops and the leading-model drop together', () => {
    const turns: C[] = [
      { role: 'user', parts: [{ text: 'k'.repeat(2000) }] }, { role: 'model', parts: [{ text: 'k'.repeat(2000) }, { text: 'k'.repeat(2000) }] },
      { role: 'user', parts: [{ text: 'u' }] }, { role: 'model', parts: [{ text: 'm' }] },
    ];
    // budget 2005: drops the first user turn (1), leaving a leading model turn (2 messages) that is then dropped too
    const out = compactHistory(turns, 4003);
    expect(out[0].role).toBe('user');
    expect(out[0].parts[0].text).toMatch(/^\(3 earlier messages left out/);
  });
});
