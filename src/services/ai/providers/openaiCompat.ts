import type { AiReply } from '../types';
import { parseReply, GeminiError, redactSecrets, type AiErrorCode } from '../gemini';
import { WEB_JSON_ADDENDUM } from '../prompt';
import type { AiProvider } from '../provider';

export interface OpenAiCompatOptions {
  baseUrl: string;
  model: string;
  temperature: number;
  /** Optional: local servers (Ollama, LM Studio) need none. */
  apiKey?: string;
  fetchImpl?: typeof fetch;
}

/** The server can echo the Authorization header back in its error text: redact the key before the text is shown. */
async function readError(res: Response, apiKey = ''): Promise<string> {
  try {
    const j = await res.json();
    return redactSecrets(String(j?.error?.message ?? (typeof j?.error === 'string' ? j.error : `HTTP ${res.status}`)), apiKey);
  } catch {
    return `HTTP ${res.status}`;
  }
}

/** Any server that speaks POST {base}/chat/completions (Ollama, LM Studio, vLLM, hosted ones). JSON mode + the written contract. */
export function createOpenAiCompatProvider(o: OpenAiCompatOptions): AiProvider {
  const base = o.baseUrl.trim().replace(/\/+$/, '');
  const f = o.fetchImpl ?? fetch;
  const headers = (key?: string): Record<string, string> => ({ 'content-type': 'application/json', ...(key ? { authorization: `Bearer ${key}` } : {}) });
  return {
    id: 'openai-compat',
    async generate({ system, contents, temperature, model, signal }) {
      const messages = [
        { role: 'system', content: `${system}\n\n${WEB_JSON_ADDENDUM}` },
        ...contents.map((c) => ({ role: c.role === 'model' ? 'assistant' : 'user', content: c.parts.map((p) => p.text).join('\n') })),
      ];
      const res = await f(`${base}/chat/completions`, {
        method: 'POST',
        headers: headers(o.apiKey),
        signal,
        body: JSON.stringify({ model: model ?? o.model, messages, temperature: temperature ?? o.temperature, response_format: { type: 'json_object' }, stream: false }),
      });
      if (!res.ok) {
        const msg = await readError(res, o.apiKey ?? '');
        const code: AiErrorCode | undefined = res.status === 401 ? 'hintKey' : res.status === 404 ? 'hintModel' : undefined;
        throw new GeminiError(`Model server: ${msg}${res.status === 401 ? ' (check the key)' : res.status === 404 ? ' (model or address not found)' : ''}`, res.status, undefined, code, msg, 'server');
      }
      const j = await res.json();
      const choice = j?.choices?.[0];
      const raw: string = typeof choice?.message?.content === 'string' ? choice.message.content : '';
      if (choice?.finish_reason === 'length') throw new GeminiError('The reply was cut off (token limit). Ask for a smaller change or split the task.', undefined, true, 'cutOff');
      if (!raw) throw new GeminiError('The model server returned no content.', undefined, undefined, 'serverNoContent');
      const reply: AiReply = parseReply(raw);
      return { reply, raw };
    },
    async listModels(signal) {
      const res = await f(`${base}/models`, { headers: headers(o.apiKey), signal });
      if (!res.ok) throw new GeminiError(await readError(res, o.apiKey ?? ''), res.status);
      const j = await res.json();
      return (j.data ?? []).map((m: any) => String(m.id)).sort();
    },
  };
}
