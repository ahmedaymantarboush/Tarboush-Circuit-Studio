// A server error text can echo the API key back; it must never reach the chat bubble.
import { describe, expect, it } from 'vitest';
import { generate, listModels, redactSecrets } from '../services/ai/gemini';
import { DEFAULT_AI_SETTINGS } from '../services/ai/settings';
import { createOpenAiCompatProvider } from '../services/ai/providers/openaiCompat';

const KEY = 'AIzaSyTESTKEY1234567890abcdefghij';
const failing = (status: number, message: string) => (async () => new Response(JSON.stringify({ error: { message } }), { status, headers: { 'content-type': 'application/json' } })) as unknown as typeof fetch;

describe('redactSecrets', () => {
  it('removes the known key everywhere, and key-shaped strings and bearer tokens', () => {
    expect(redactSecrets(`bad key ${KEY} and again ${KEY}`, KEY)).toBe('bad key [redacted] and again [redacted]');
    expect(redactSecrets('token AIzaSyOTHER1234567890abcdefghijkl leaked', '')).toBe('token [redacted] leaked');
    expect(redactSecrets('sent sk-abcdefghijklmnop1234 here', '')).toBe('sent [redacted] here');
    expect(redactSecrets('Authorization: Bearer abc.def-123', '')).toBe('Authorization: Bearer [redacted]');
  });
  it('leaves ordinary text alone and ignores a very short key (it would redact normal words)', () => {
    expect(redactSecrets('Quota exceeded for model', 'a')).toBe('Quota exceeded for model');
    expect(redactSecrets('Quota exceeded', KEY)).toBe('Quota exceeded');
  });
});

describe('error text shown to the user never contains the API key', () => {
  it('listModels', async () => {
    await expect(listModels(KEY, failing(403, `API key ${KEY} is not valid`))).rejects.toThrow(/\[redacted\]/);
    await listModels(KEY, failing(403, `API key ${KEY} is not valid`)).catch((e) => expect(String(e.message)).not.toContain(KEY));
  });
  it('generate: the error text and the hint', async () => {
    const settings = { ...DEFAULT_AI_SETTINGS, apiKey: KEY };
    const err = await generate(settings, 'sys', [{ role: 'user', parts: [{ text: 'hi' }] }], failing(400, `API key not valid: ${KEY}`)).catch((e) => e);
    expect(String(err.message)).not.toContain(KEY);
    expect(String(err.message)).toContain('[redacted]');
  });
});

describe('non-Google keys and the OpenAI-compatible provider', () => {
  const CUSTOM = 'xcustom-abcdef123456';
  it('redactSecrets removes a key that has no known prefix', () => {
    expect(redactSecrets(`rejected ${CUSTOM}!`, CUSTOM)).toBe('rejected [redacted]!');
  });
  it('gemini generate does not show a custom key either', async () => {
    const settings = { ...DEFAULT_AI_SETTINGS, apiKey: CUSTOM };
    const err = await generate(settings, 'sys', [{ role: 'user', parts: [{ text: 'hi' }] }], failing(401, `bad key ${CUSTOM}`)).catch((e) => e);
    expect(String(err.message)).not.toContain(CUSTOM);
    expect(String(err.message)).toContain('[redacted]');
  });
  it('openai-compat generate and listModels redact the key and a bearer token', async () => {
    const p = createOpenAiCompatProvider({ baseUrl: 'http://x/v1', model: 'm', apiKey: CUSTOM, temperature: 0.2, fetchImpl: failing(401, `Incorrect key ${CUSTOM}; header Bearer ${CUSTOM}`) });
    const e1 = await p.generate({ system: 's', contents: [{ role: 'user', parts: [{ text: 'hi' }] }] } as never).catch((e) => e);
    expect(String(e1.message)).not.toContain(CUSTOM);
    expect(String(e1.message)).toContain('[redacted]');
    const e2 = await p.listModels!().catch((e) => e);
    expect(String(e2.message)).not.toContain(CUSTOM);
  });
});
