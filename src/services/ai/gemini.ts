import type { AiReply, AiSettings } from './types';
import { FLAT_RESPONSE_SCHEMA, STRICT_RESPONSE_SCHEMA } from './schema';
import { WEB_JSON_ADDENDUM } from './prompt';

export const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta';

export const DEFAULT_MODELS = ['gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-2.5-flash-lite'];

/** Stable reasons for the errors we raise ourselves. The English message stays (the model and logs read it); the panel shows the user's language by code. */
export type AiErrorCode = 'notSetup' | 'noKey' | 'blocked' | 'noContent' | 'serverNoContent' | 'cutOff' | 'hintKey' | 'hintQuota' | 'hintModel';
export class GeminiError extends Error {
  /** `detail` is the provider's own text (or the block reason); `who` names the source for the HTTP hints. */
  constructor(message: string, public status?: number, public cutOff?: boolean, public code?: AiErrorCode, public detail?: string, public who?: 'gemini' | 'server') {
    super(message);
  }
}

export interface GeminiContent {
  role: 'user' | 'model';
  parts: Array<{ text: string }>;
}

type FetchLike = typeof fetch;

/** Server error text can echo the request key. Remove the known key (when long enough to be a key) and key-shaped strings before the text is shown. */
export function redactSecrets(text: string, apiKey: string): string {
  let out = text;
  if (apiKey && apiKey.length >= 8) out = out.split(apiKey).join('[redacted]');
  return out
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, '[redacted]')
    .replace(/\bsk-[0-9A-Za-z_-]{16,}/g, '[redacted]')
    .replace(/(Bearer\s+)[0-9A-Za-z._~+/=-]+/gi, '$1[redacted]');
}

async function readError(res: Response, apiKey = ''): Promise<string> {
  try {
    const j = await res.json();
    return redactSecrets(String(j?.error?.message ?? `HTTP ${res.status}`), apiKey);
  } catch {
    return `HTTP ${res.status}`;
  }
}

/** The key travels in a header, never in the URL (URLs end up in logs and history). */
const headers = (apiKey: string): Record<string, string> => ({ 'content-type': 'application/json', ...(apiKey ? { 'x-goog-api-key': apiKey } : {}) });

export async function listModels(apiKey: string, fetchImpl: FetchLike = fetch, signal?: AbortSignal): Promise<string[]> {
  const res = await fetchImpl(`${GEMINI_BASE}/models?pageSize=200`, { headers: headers(apiKey), signal });
  if (!res.ok) throw new GeminiError(await readError(res, apiKey), res.status);
  const j = await res.json();
  return (j.models ?? [])
    .filter((m: any) => (m.supportedGenerationMethods ?? []).includes('generateContent'))
    .map((m: any) => String(m.name).replace(/^models\//, ''))
    .filter((n: string) => n.startsWith('gemini'))
    .sort();
}

/** Outermost {...} of a string, skipping braces inside JSON strings. */
function firstJsonObject(text: string): string | null {
  const start = text.indexOf('{');
  if (start < 0) return null;
  let depth = 0, inStr = false, esc = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === '\\') esc = true;
      else if (c === '"') inStr = false;
    } else if (c === '"') inStr = true;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return text.slice(start, i + 1);
  }
  return null;
}

const POSITIONED = new Set(['add_component', 'update_component', 'add_board', 'update_board']);

/**
 * With a flat response schema models fill unused fields with placeholders ("to": "", "y": 0, nulls). Drop them so a real
 * "content" is never confused with a filler, and unused coordinates never move anything. `content` / edit `text` keep
 * empty strings (they can be meaningful); the validator decides whether empty is acceptable.
 */
export function sanitizeOperation(raw: any): any {
  const op: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw ?? {})) {
    if (v === null || v === undefined) continue;
    if (v === '' && k !== 'content') continue;
    if (Array.isArray(v) && v.length === 0) continue;
    if (['x', 'y', 'rotation'].includes(k) && !POSITIONED.has(String(raw.type))) continue;
    // nested structures (edits, props, pins, specs): drop null / undefined members only
    op[k] = Array.isArray(v) ? v.map((e) => (e && typeof e === 'object' ? Object.fromEntries(Object.entries(e).filter(([, x]) => x !== null && x !== undefined)) : e)) : v;
  }
  return op;
}

export function parseReply(text: string): AiReply {
  const cleaned = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  let obj: any;
  for (const candidate of [cleaned, firstJsonObject(cleaned)]) {
    if (!candidate) continue;
    try {
      obj = JSON.parse(candidate);
      break;
    } catch {
      /* try next */
    }
  }
  // Model ignored the contract: treat the text as a plain answer rather than failing the turn.
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return { message: text.trim() };
  return {
    message: typeof obj.message === 'string' ? obj.message : '',
    requestFiles: Array.isArray(obj.requestFiles) ? obj.requestFiles.filter((p: unknown) => typeof p === 'string') : undefined,
    operations: Array.isArray(obj.operations) ? obj.operations.filter((o: any) => o && typeof o.type === 'string').map(sanitizeOperation) : undefined,
  };
}

/**
 * Structured output negotiation. Strict (union) schema first; if the model rejects it, the flat schema; if it rejects
 * that too, plain JSON mode with the contract written into the prompt. The level that worked is remembered.
 */
export type SchemaMode = 'strict' | 'flat' | 'none';
const ORDER: SchemaMode[] = ['strict', 'flat', 'none'];
/** Negotiation state. Each provider instance owns one; the module-level one only serves legacy callers and tests. */
export interface SchemaState { mode: SchemaMode }
const legacyState: SchemaState = { mode: 'strict' };
export const resetSchemaMode = () => {
  legacyState.mode = 'strict';
};
const SCHEMA_REJECTED = /schema|anyof|any_of|nesting|too many|too complex|constraint|states|unsupported/i;

export async function generate(
  settings: AiSettings,
  systemInstruction: string,
  contents: GeminiContent[],
  fetchImpl: FetchLike = fetch,
  signal?: AbortSignal,
  /** Desktop: the key is added by the main process, so none is needed here. */
  keyless = false,
  state: SchemaState = legacyState,
): Promise<{ reply: AiReply; raw: string }> {
  if (!settings.apiKey && !keyless) throw new GeminiError('Add your Gemini API key in AI settings first.', undefined, undefined, 'noKey');
  const call = (mode: SchemaMode) =>
    fetchImpl(`${GEMINI_BASE}/models/${encodeURIComponent(settings.model)}:generateContent`, {
      method: 'POST',
      headers: headers(settings.apiKey),
      signal,
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: mode === 'none' ? `${systemInstruction}\n\n${WEB_JSON_ADDENDUM}` : systemInstruction }] },
        contents,
        generationConfig: {
          temperature: settings.temperature,
          responseMimeType: 'application/json',
          ...(mode === 'none' ? {} : { responseSchema: mode === 'strict' ? STRICT_RESPONSE_SCHEMA : FLAT_RESPONSE_SCHEMA }),
        },
      }),
    });

  let res = await call(state.mode);
  while (!res.ok && res.status === 400 && state.mode !== 'none') {
    const msg = await readError(res.clone(), settings.apiKey);
    if (!SCHEMA_REJECTED.test(msg) || /api key/i.test(msg)) break;
    state.mode = ORDER[ORDER.indexOf(state.mode) + 1];
    res = await call(state.mode);
  }
  if (!res.ok) {
    const msg = await readError(res, settings.apiKey);
    const code: AiErrorCode | undefined =
      res.status === 400 && /api key/i.test(msg) ? 'hintKey' : res.status === 429 ? 'hintQuota' : res.status === 404 ? 'hintModel' : undefined;
    const hint =
      code === 'hintKey' ? ' — check the key in AI settings'
      : code === 'hintQuota' ? ' — rate limit or quota reached'
      : code === 'hintModel' ? ' — model not found; pick another in AI settings'
      : '';
    throw new GeminiError(`Gemini: ${msg}${hint}`, res.status, undefined, code, msg, 'gemini');
  }
  const j = await res.json();
  // Reasons come from the provider: clean them once here (key removed, short), and build message and detail from that one value.
  const clean = (v: unknown) => redactSecrets(String(v), settings.apiKey).slice(0, 200);
  if (j.promptFeedback?.blockReason) {
    const reason = clean(j.promptFeedback.blockReason);
    throw new GeminiError(`Gemini blocked the request (${reason}).`, undefined, undefined, 'blocked', reason);
  }
  const cand = j.candidates?.[0];
  const raw = (cand?.content?.parts ?? []).map((p: any) => p.text ?? '').join('');
  if (!raw) {
    const why = cand?.finishReason ? clean(cand.finishReason) : '';
    throw new GeminiError(`Gemini returned no content${why ? ` (${why})` : ''}.`, undefined, undefined, 'noContent', why);
  }
  if (cand.finishReason === 'MAX_TOKENS') throw new GeminiError('The reply was cut off (token limit). Ask for a smaller change or split the task.', undefined, true, 'cutOff');
  return { reply: parseReply(raw), raw };
}
