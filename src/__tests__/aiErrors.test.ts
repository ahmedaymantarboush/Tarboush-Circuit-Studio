import { describe, expect, it } from 'vitest';
import { friendlyAiError } from '../services/ai/errors';
import { GeminiError } from '../services/ai/gemini';

describe('friendlyAiError', () => {
  it.each(['Failed to fetch', 'NetworkError when attempting to fetch resource.', 'Load failed', 'fetch failed'])('network failure "%s" says what to check', (m) => {
    expect(friendlyAiError(new TypeError(m))).toMatch(/Could not reach the AI server.*internet.*local model server/);
  });
  it('a timeout says so', () => {
    const e = new Error('x'); e.name = 'TimeoutError';
    expect(friendlyAiError(e)).toMatch(/took too long/);
  });
  it('429, 403 and 5xx get an action; messages that already have one are left alone', () => {
    expect(friendlyAiError(new GeminiError('Model server: slow down', 429))).toMatch(/wait a minute/);
    expect(friendlyAiError(new GeminiError('Gemini: x — rate limit or quota reached', 429))).toBe('Gemini: x — rate limit or quota reached');
    expect(friendlyAiError(new GeminiError('Model server: denied', 403))).toMatch(/may not be allowed/);
    expect(friendlyAiError(new GeminiError('Model server: boom', 503))).toMatch(/try again in a moment/);
    expect(friendlyAiError(new GeminiError('Model server: boom, try again', 503))).toBe('Model server: boom, try again');
  });
  it('plain errors, strings and empty messages', () => {
    expect(friendlyAiError(new Error('The AI is not set up yet. Open AI settings.'))).toBe('The AI is not set up yet. Open AI settings.');
    expect(friendlyAiError('oops')).toBe('oops');
    expect(friendlyAiError(new Error(''))).toMatch(/unknown reason/);
    expect(friendlyAiError(undefined)).not.toBe('');
  });
  it('a plain programming TypeError is NOT called a network problem, and keeps its details', () => {
    const m = friendlyAiError(new TypeError("Cannot read properties of undefined (reading 'x')"));
    expect(m).not.toMatch(/Could not reach/);
    expect(m).toMatch(/^Something went wrong in the app/);
    expect(m).toContain("Cannot read properties of undefined (reading 'x')");
  });
  it('a TypeError with an empty message still says something', () => expect(friendlyAiError(new TypeError(''))).toMatch(/Something went wrong in the app \(TypeError\)/));
  it('a non-TypeError with a fetch-style message still counts as a network failure', () => {
    expect(friendlyAiError(new Error('Failed to fetch'))).toMatch(/Could not reach the AI server/);
  });
  it('status 500 exactly gets the server-trouble advice, 499 does not', () => {
    expect(friendlyAiError(new GeminiError('Model server: boom', 500))).toMatch(/try again in a moment/);
    expect(friendlyAiError(new GeminiError('Model server: odd', 499))).toBe('Model server: odd');
  });
  it('a whitespace-only message is treated as empty', () => {
    expect(friendlyAiError(new Error('   \n '))).toMatch(/unknown reason/);
    expect(friendlyAiError('  ')).toMatch(/unknown reason/);
  });
});
