import { describe, expect, it, vi } from 'vitest';
import type { TcsProject } from '../types/circuit';
import { runTurn } from '../services/ai/agent';
import { DEFAULT_AI_SETTINGS } from '../services/ai/settings';
import { createFakeProvider } from '../services/ai/providers/fake';
import { GeminiError, generate } from '../services/ai/gemini';
import { createProvider } from '../services/ai/provider';

const project = (): TcsProject => ({
  format: 'tarboush-project', version: 1, exportedAt: '', name: 'T',
  boards: [{ id: 'uno', boardKind: 'arduino-uno', x: 0, y: 0, activeFileGroupId: 'g1', languageMode: 'arduino', serialBaudRate: 9600, libraries: [] }],
  fileGroups: { g1: [{ name: 'main.ino', content: 'void setup() {}\n' }] }, components: [], wires: [], activeBoardId: 'uno',
});
const settings = { ...DEFAULT_AI_SETTINGS, apiKey: '' };
const cut = () => { throw new GeminiError('The reply was cut off (token limit).', undefined, true); };

describe('cut-off replies (token limit)', () => {
  it('flags the error so the loop can recognise it', () => {
    expect(new GeminiError('x', 200, true).cutOff).toBe(true);
    expect(new GeminiError('x').cutOff).toBeFalsy();
  });
  it('gemini marks MAX_TOKENS and the openai-compat length stop as cut off', async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '{"mess' }] }, finishReason: 'MAX_TOKENS' }] }), { status: 200 }));
    await expect(generate({ ...settings, apiKey: 'k'.repeat(20) }, 's', [{ role: 'user', parts: [{ text: 'a' }] }], f as any, undefined, false, { mode: 'none' })).rejects.toMatchObject({ cutOff: true });
  });
  it('one cut-off is retried once with an instruction to make a smaller reply; the retry succeeds', async () => {
    const fake = createFakeProvider([cut, { message: 'smaller answer' }]);
    const r = await runTurn({ settings, provider: fake, project: project(), history: [], userText: 'big task' });
    expect(r.message).toBe('smaller answer');
    expect(fake.calls).toHaveLength(2);
    const last = JSON.stringify(fake.calls[1].contents.at(-1));
    expect(last).toMatch(/cut off/i);
    expect(last).toMatch(/smaller/i);
    expect(fake.calls[1].contents.at(-1)!.role).toBe('user');
  });
  it('a second cut-off in the same turn is reported, not retried forever', async () => {
    const fake = createFakeProvider([cut, cut, { message: 'never reached' }]);
    await expect(runTurn({ settings, provider: fake, project: project(), history: [], userText: 'x' })).rejects.toMatchObject({ cutOff: true });
    expect(fake.calls).toHaveLength(2);
  });
  it('other errors are never retried', async () => {
    const fake = createFakeProvider([() => { throw new Error('quota'); }, { message: 'x' }]);
    await expect(runTurn({ settings, provider: fake, project: project(), history: [], userText: 'x' })).rejects.toThrow('quota');
    expect(fake.calls).toHaveLength(1);
  });
});

describe('schema negotiation is per provider, not module-global', () => {
  const schemaReject = () => new Response(JSON.stringify({ error: { message: 'Invalid schema: anyOf is not supported' } }), { status: 400 });
  const okReply = () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '{"message":"hi"}' }] }, finishReason: 'STOP' }] }), { status: 200 });
  const modeOf = (init: any) => { const g = JSON.parse(init.body).generationConfig; return g.responseSchema ? (JSON.stringify(g.responseSchema).includes('anyOf') ? 'strict' : 'flat') : 'none'; };
  it('provider A falling back does not change what provider B sends first', async () => {
    const seenA: string[] = []; const seenB: string[] = [];
    const fa = vi.fn(async (_u: string, init: any) => { const m = modeOf(init); seenA.push(m); return m === 'strict' ? schemaReject() : okReply(); });
    const fb = vi.fn(async (_u: string, init: any) => { seenB.push(modeOf(init)); return okReply(); });
    const A = createProvider({ ...settings, provider: 'gemini', apiKey: 'a'.repeat(20) }, { fetchImpl: fa as any })!;
    const B = createProvider({ ...settings, provider: 'gemini', apiKey: 'b'.repeat(20) }, { fetchImpl: fb as any })!;
    const call = { system: 's', contents: [{ role: 'user' as const, parts: [{ text: 'a' }] }] };
    await A.generate(call);
    expect(seenA).toEqual(['strict', 'flat']);
    await B.generate(call);
    expect(seenB).toEqual(['strict']);
    await A.generate(call); // A remembers its own level
    expect(seenA).toEqual(['strict', 'flat', 'flat']);
  });
});
