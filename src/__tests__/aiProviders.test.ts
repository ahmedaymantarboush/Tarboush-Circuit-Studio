import { describe, expect, it, vi } from 'vitest';
import type { TcsProject } from '../types/circuit';
import { runTurn } from '../services/ai/agent';
import { DEFAULT_AI_SETTINGS } from '../services/ai/settings';
import { createProvider } from '../services/ai/provider';
import { createFakeProvider } from '../services/ai/providers/fake';
import { createOpenAiCompatProvider } from '../services/ai/providers/openaiCompat';
import { desktopFetch, type DesktopAi } from '../services/aiBridge';

const project = (): TcsProject => ({
  format: 'tarboush-project', version: 1, exportedAt: '', name: 'T',
  boards: [{ id: 'uno', boardKind: 'arduino-uno', x: 0, y: 0, activeFileGroupId: 'g1', languageMode: 'arduino', serialBaudRate: 9600, libraries: [] }],
  fileGroups: { g1: [{ name: 'main.ino', content: 'void setup() {}\nvoid loop() {}\n' }] },
  components: [], wires: [], activeBoardId: 'uno',
});
const base = { ...DEFAULT_AI_SETTINGS, apiKey: '' };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });

describe('fake provider drives the whole agent loop (no network, no key)', () => {
  it('read file, then edit it', async () => {
    const fake = createFakeProvider([
      { message: 'Let me read it.', requestFiles: ['uno/main.ino'] },
      { message: 'Adding a delay.', operations: [{ type: 'edit_file', path: 'uno/main.ino', edits: [{ kind: 'replace', find: 'void loop() {}', text: 'void loop() { delay(10); }' }] }] },
    ]);
    const r = await runTurn({ settings: base, provider: fake, project: project(), history: [], userText: 'add delay' });
    expect(r.operations).toHaveLength(1);
    expect(r.filesRead).toEqual(['uno/main.ino']);
    expect(fake.calls).toHaveLength(2);
    expect(JSON.stringify(fake.calls[1].contents)).toContain('void loop() {}');
  });
  it('repair loop: a bad edit is sent back with the reason and the fixed one comes through', async () => {
    const fake = createFakeProvider([
      { message: 'read', requestFiles: ['uno/main.ino'] },
      { message: 'try 1', operations: [{ type: 'edit_file', path: 'uno/main.ino', edits: [{ kind: 'replace', find: 'NOT THERE', text: 'x' }] }] },
      { message: 'try 2', operations: [{ type: 'edit_file', path: 'uno/main.ino', edits: [{ kind: 'append', text: '// ok\n' }] }] },
    ]);
    const r = await runTurn({ settings: base, provider: fake, project: project(), history: [], userText: 'x' });
    expect(JSON.stringify(fake.calls[2].contents)).toMatch(/could not be applied/);
    expect(r.operations[0].edits![0].kind).toBe('append');
  });
  it('blind edits to a file never read are discarded, not applied', async () => {
    const fake = createFakeProvider([
      { message: 'guess', operations: [{ type: 'write_file', path: 'uno/main.ino', content: 'void setup(){}' }] },
      { message: 'still guessing', operations: [{ type: 'write_file', path: 'uno/main.ino', content: 'void setup(){}' }] },
    ]);
    const r = await runTurn({ settings: base, provider: fake, project: project(), history: [], userText: 'x' });
    expect(r.operations.length).toBeLessThanOrEqual(1);
    expect(fake.calls[1].contents.some((c) => c.parts.some((p) => /DISCARDED/.test(p.text)))).toBe(true);
  });
  it('the fake can fail like a real provider', async () => {
    const fake = createFakeProvider([() => { throw new Error('quota'); }]);
    await expect(runTurn({ settings: base, provider: fake, project: project(), history: [], userText: 'x' })).rejects.toThrow('quota');
  });
  it('running out of script is a loud error, not a hang', async () => {
    const fake = createFakeProvider([]);
    await expect(runTurn({ settings: base, provider: fake, project: project(), history: [], userText: 'x' })).rejects.toThrow(/script/i);
  });
});

describe('createProvider', () => {
  it('returns null when nothing is configured (no key, not web-session): no call can be made', () => {
    expect(createProvider({ ...base, provider: 'gemini' }, {})).toBeNull();
    expect(createProvider({ ...base, provider: 'openai-compat', baseUrl: '' }, {})).toBeNull();
  });
  it('gemini needs a key in the browser, but not on desktop where the OS store holds it', () => {
    expect(createProvider({ ...base, provider: 'gemini', apiKey: 'k'.repeat(20) }, {})?.id).toBe('gemini');
    const ai = { request: vi.fn() } as unknown as DesktopAi;
    expect(createProvider({ ...base, provider: 'gemini' }, { desktop: ai, desktopKeyStored: true })?.id).toBe('gemini');
    expect(createProvider({ ...base, provider: 'gemini' }, { desktop: ai, desktopKeyStored: false })).toBeNull();
  });
  it('openai-compatible needs only a base URL (local models need no key)', () => {
    expect(createProvider({ ...base, provider: 'openai-compat', baseUrl: 'http://127.0.0.1:11434/v1' }, {})?.id).toBe('openai-compat');
  });
});

describe('openai-compatible provider', () => {
  const reply = { message: 'hi', operations: [] };
  const ok = (r: unknown) => json({ choices: [{ message: { role: 'assistant', content: JSON.stringify(r) }, finish_reason: 'stop' }] });
  it('sends a JSON-mode chat request and parses the reply', async () => {
    const f = vi.fn(async () => ok(reply));
    const p = createOpenAiCompatProvider({ baseUrl: 'http://127.0.0.1:11434/v1/', model: 'llama3.1', temperature: 0.2, fetchImpl: f as unknown as typeof fetch });
    const out = await p.generate({ system: 'SYS', contents: [{ role: 'user', parts: [{ text: 'a' }] }, { role: 'model', parts: [{ text: 'b' }] }, { role: 'user', parts: [{ text: 'c' }] }] });
    expect(out.reply.message).toBe('hi');
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('http://127.0.0.1:11434/v1/chat/completions');
    const body = JSON.parse(String(init.body));
    expect(body.model).toBe('llama3.1');
    expect(body.response_format).toEqual({ type: 'json_object' });
    expect(body.messages.map((m: any) => m.role)).toEqual(['system', 'user', 'assistant', 'user']);
    expect(body.messages[0].content).toContain('SYS');
    expect(body.messages[0].content).toMatch(/OUTPUT CONTRACT/);
    expect((init.headers as Record<string, string>).authorization).toBeUndefined();
  });
  it('sends a bearer key only when one is given', async () => {
    const f = vi.fn(async () => ok(reply));
    const p = createOpenAiCompatProvider({ baseUrl: 'https://api.example.test/v1', model: 'm', temperature: 0, apiKey: 'sk-test-123456', fetchImpl: f as unknown as typeof fetch });
    await p.generate({ system: 's', contents: [{ role: 'user', parts: [{ text: 'a' }] }] });
    expect(((f.mock.calls[0] as unknown as [string, RequestInit])[1].headers as Record<string, string>).authorization).toBe('Bearer sk-test-123456');
  });
  it('a cut-off reply, an error body and non-JSON text are reported plainly', async () => {
    const mk = (res: Response) => createOpenAiCompatProvider({ baseUrl: 'http://localhost:1/v1', model: 'm', temperature: 0, fetchImpl: (async () => res) as unknown as typeof fetch });
    const call = { system: 's', contents: [{ role: 'user' as const, parts: [{ text: 'a' }] }] };
    await expect(mk(json({ choices: [{ message: { content: '{"message":"x' }, finish_reason: 'length' }] })).generate(call)).rejects.toThrow(/cut off/);
    await expect(mk(json({ error: { message: 'model not found' } }, 404)).generate(call)).rejects.toThrow(/model not found/);
    const plain = await mk(json({ choices: [{ message: { content: 'just words' }, finish_reason: 'stop' }] })).generate(call);
    expect(plain.reply.message).toBe('just words');
  });
});

describe('desktop transport (key stays in the main process)', () => {
  it('turns fetch() into one proxied request and never sends a key header', async () => {
    const request = vi.fn(async () => ({ ok: true as const, data: { status: 200, body: '{"a":1}' } }));
    const f = desktopFetch({ request } as unknown as DesktopAi, 'gemini');
    const res = await f('https://generativelanguage.googleapis.com/v1beta/models/m:generateContent', { method: 'POST', headers: { 'x-goog-api-key': 'LEAK', 'content-type': 'application/json' }, body: '{"x":1}' });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ a: 1 });
    const sent = (request.mock.calls[0] as unknown as [any])[0];
    expect(sent).toMatchObject({ provider: 'gemini', method: 'POST', body: '{"x":1}', url: 'https://generativelanguage.googleapis.com/v1beta/models/m:generateContent' });
    expect(JSON.stringify(sent)).not.toContain('LEAK');
    expect(sent.requestId).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
  });
  it('maps a bridge error to a failed response and an abort to cancel', async () => {
    const cancel = vi.fn(async () => ({ ok: true as const, data: null }));
    const never = new Promise<never>(() => {});
    const request = vi.fn(() => never);
    const f = desktopFetch({ request, cancel } as unknown as DesktopAi, 'gemini');
    const ctl = new AbortController();
    const p = f('https://generativelanguage.googleapis.com/v1beta/models', { signal: ctl.signal });
    ctl.abort();
    await expect(p).rejects.toThrow(/abort/i);
    expect(cancel).toHaveBeenCalledTimes(1);
    const f2 = desktopFetch({ request: async () => ({ ok: false as const, error: { message: 'No key saved.' } }) } as unknown as DesktopAi, 'gemini');
    const res = await f2('https://generativelanguage.googleapis.com/v1beta/models');
    expect(res.ok).toBe(false);
    expect(await res.text()).toContain('No key saved.');
  });
});
