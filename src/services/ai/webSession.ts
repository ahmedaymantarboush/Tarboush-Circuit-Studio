import type { AiReply } from './types';
import { parseReply, GeminiError, type GeminiContent } from './gemini';
import { WEB_JSON_ADDENDUM } from './prompt';
import { BackendError, studioCall } from '../studioBackend';

/** Unofficial fallback used only when no API key is entered: a captured gemini.google.com session, replayed by the local backend. */
export const webSession = {
  async status(): Promise<{ available: boolean; configured: boolean }> {
    try {
      const r = await studioCall<{ configured: boolean }>('GET', '/ai/web/status');
      return { available: true, configured: r.configured };
    } catch {
      return { available: false, configured: false };
    }
  },
  configure: (capture: string | null) => studioCall<{ configured: boolean }>('POST', '/ai/web/config', { capture }),

  async generate(system: string, contents: GeminiContent[]): Promise<{ reply: AiReply; raw: string }> {
    try {
      const { text } = await studioCall<{ text: string }>('POST', '/ai/web/generate', {
        systemInstruction: `${system}\n\n${WEB_JSON_ADDENDUM}`,
        contents,
      });
      return { reply: parseReply(text), raw: text };
    } catch (e) {
      const msg = e instanceof BackendError || e instanceof Error ? e.message : String(e);
      if (/not reachable|not available|No Gemini web session/i.test(msg)) {
        throw new GeminiError('Add your Gemini API key in AI settings first (no web-session fallback is configured either).', undefined, undefined, 'noKey');
      }
      throw new GeminiError(msg);
    }
  },
};
