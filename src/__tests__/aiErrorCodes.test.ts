import { describe, expect, it } from 'vitest';
import { generate, GeminiError, type AiErrorCode } from '../services/ai/gemini';
import { createOpenAiCompatProvider } from '../services/ai/providers/openaiCompat';
import { runTurn } from '../services/ai/agent';
import { friendlyAiError } from '../services/ai/errors';
import { DEFAULT_AI_SETTINGS } from '../services/ai/settings';
import { makeAiT, AR, EN } from '../services/aiStrings';
import type { TcsProject } from '../types/circuit';

const settings = { ...DEFAULT_AI_SETTINGS, apiKey: 'AIzaTestKey123456789' };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });
const gem = (r: () => Response) => generate(settings, 'sys', [{ role: 'user', parts: [{ text: 'hi' }] }], (async () => r()) as unknown as typeof fetch).catch((e) => e);
const compat = (r: () => Response) => createOpenAiCompatProvider({ baseUrl: 'http://x/v1', model: 'm', temperature: 0.2, apiKey: 'k', fetchImpl: (async () => r()) as unknown as typeof fetch })
  .generate({ system: 's', contents: [{ role: 'user', parts: [{ text: 'hi' }] }], temperature: 0.2, model: 'm' }).catch((e) => e);
const project = { format: 'tarboush-project', version: 1, exportedAt: '', name: 'T', boards: [], fileGroups: {}, components: [], wires: [], activeBoardId: '' } as unknown as TcsProject;

const cases: Array<[string, AiErrorCode, () => Promise<unknown>, (l: string) => string]> = [
  ['no key', 'noKey', () => generate({ ...settings, apiKey: '' }, 's', [], fetch).catch((e) => e), (l) => makeAiT(l)('eNoKey')],
  ['not set up', 'notSetup', () => runTurn({ settings: { ...settings, provider: 'openai-compat', baseUrl: '' }, project, telemetry: { faults: [] } as never, history: [], userText: 'x' } as never).catch((e) => e), (l) => makeAiT(l)('eNotSetup')],
  ['blocked', 'blocked', () => gem(() => json({ promptFeedback: { blockReason: 'SAFETY' } })), (l) => makeAiT(l)('eBlocked', 'SAFETY')],
  ['no content with a reason', 'noContent', () => gem(() => json({ candidates: [{ finishReason: 'OTHER', content: { parts: [] } }] })), (l) => makeAiT(l)('eNoContentWhy', 'OTHER')],
  ['cut off (gemini)', 'cutOff', () => gem(() => json({ candidates: [{ finishReason: 'MAX_TOKENS', content: { parts: [{ text: '{"message":"a"' }] } }] })), (l) => makeAiT(l)('eCutOff')],
  ['bad key (gemini)', 'hintKey', () => gem(() => json({ error: { message: 'API key not valid' } }, 400)), (l) => makeAiT(l)('eHintKey', makeAiT(l)('whoGemini'), 'API key not valid')],
  ['quota (gemini)', 'hintQuota', () => gem(() => json({ error: { message: 'Quota exceeded' } }, 429)), (l) => makeAiT(l)('eHintQuota', makeAiT(l)('whoGemini'), 'Quota exceeded')],
  ['model not found (gemini)', 'hintModel', () => gem(() => json({ error: { message: 'no such model' } }, 404)), (l) => makeAiT(l)('eHintModel', makeAiT(l)('whoGemini'), 'no such model')],
  ['bad key (server)', 'hintKey', () => compat(() => json({ error: { message: 'bad token' } }, 401)), (l) => makeAiT(l)('eHintKey', makeAiT(l)('whoServer'), 'bad token')],
  ['model not found (server)', 'hintModel', () => compat(() => json({ error: 'nope' }, 404)), (l) => makeAiT(l)('eHintModel', makeAiT(l)('whoServer'), 'nope')],
  ['cut off (server)', 'cutOff', () => compat(() => json({ choices: [{ finish_reason: 'length', message: { content: '{' } }] })), (l) => makeAiT(l)('eCutOff')],
  ['empty (server)', 'serverNoContent', () => compat(() => json({ choices: [{ message: { content: '' } }] })), (l) => makeAiT(l)('eServerNoContent')],
];

describe('a provider that echoes the key in a reason does not leak it', () => {
  const KEY = settings.apiKey;
  const leak = (s: string) => expect(s).not.toContain(KEY);
  it.each([
    ['block reason', () => json({ promptFeedback: { blockReason: `bad ${KEY} here` } })],
    ['finish reason', () => json({ candidates: [{ finishReason: `stop ${KEY}`, content: { parts: [] } }] })],
    ['block reason, Bearer and sk- forms', () => json({ promptFeedback: { blockReason: 'Bearer abc.def-ghi sk-0123456789abcdefghij AIzaSyA1234567890123456789012' } })],
  ])('%s', async (_n, r) => {
    const e = (await gem(r)) as GeminiError;
    expect(e.code === 'blocked' || e.code === 'noContent').toBe(true);
    for (const v of [e.message, e.detail ?? '', friendlyAiError(e, 'EN'), friendlyAiError(e, 'AR')]) { leak(v); expect(v).not.toMatch(/AIza[0-9A-Za-z_-]{20,}|sk-[0-9A-Za-z_-]{16,}|Bearer\s+abc/); }
    expect(e.detail).toContain('[redacted]');
  });
  it('a very long reason is cut short', async () => {
    const e = (await gem(() => json({ promptFeedback: { blockReason: 'x'.repeat(5000) } }))) as GeminiError;
    expect((e.detail ?? '').length).toBeLessThanOrEqual(200);
    expect(friendlyAiError(e, 'AR').length).toBeLessThan(400);
  });
});

describe('errors we raise carry a code and show in the chosen language', () => {
  it.each(cases)('%s', async (_n, code, run, want) => {
    const e = (await run()) as GeminiError;
    expect(e).toBeInstanceOf(GeminiError);
    expect(e.code).toBe(code);
    expect(e.message).toMatch(/[A-Za-z]{4}/); // English text stays for the model and logs
    expect(friendlyAiError(e, 'EN')).toBe(want('EN'));
    expect(friendlyAiError(e, 'AR')).toBe(want('AR'));
    expect(friendlyAiError(e, 'AR')).toMatch(/[\u0600-\u06FF]/);
  });
  it('a plain provider error without a code is shown as before', () => {
    expect(friendlyAiError(new GeminiError('boom', 400), 'AR')).toBe('boom');
  });
  it('every new string exists in both languages', () => {
    for (const k of ['eNotSetup', 'eNoKey', 'eBlocked', 'eNoContent', 'eNoContentWhy', 'eServerNoContent', 'eCutOff', 'eHintKey', 'eHintQuota', 'eHintModel', 'whoGemini', 'whoServer'] as const) {
      expect(EN[k].length, k).toBeGreaterThan(0); expect(AR[k].length, k).toBeGreaterThan(0);
    }
  });
});
