import type { AiReply, AiSettings } from './types';
import { generate as geminiGenerate, listModels as geminiListModels, DEFAULT_MODELS, GEMINI_BASE, type GeminiContent, type SchemaState } from './gemini';
import { webSession } from './webSession';
import { createOpenAiCompatProvider } from './providers/openaiCompat';
import { desktopFetch, type DesktopAi } from '../aiBridge';

export interface GenerateCall {
  system: string;
  contents: GeminiContent[];
  temperature?: number;
  model?: string;
  signal?: AbortSignal;
}

/** One model backend. The agent loop only knows this interface. */
export interface AiProvider {
  id: 'gemini' | 'openai-compat' | 'web-session' | 'fake';
  generate(call: GenerateCall): Promise<{ reply: AiReply; raw: string }>;
  listModels?(signal?: AbortSignal): Promise<string[]>;
}

export interface ProviderEnv {
  /** Present in the desktop app: requests go through the main process, which holds the key. */
  desktop?: DesktopAi | null;
  /** Desktop: whether the OS keychain already holds a key for this provider. */
  desktopKeyStored?: boolean;
  fetchImpl?: typeof fetch;
}

/**
 * Builds the provider the settings describe, or null when nothing usable is configured (so no call can be attempted).
 * No paid service is ever chosen by default: the user picks one and supplies their own key.
 */
export function createProvider(settings: AiSettings, env: ProviderEnv = {}): AiProvider | null {
  const provider = settings.provider ?? 'gemini';
  if (provider === 'web-session') return { id: 'web-session', generate: (c) => webSession.generate(c.system, c.contents) };

  if (provider === 'gemini') {
    const onDesktop = !!env.desktop;
    if (onDesktop ? !env.desktopKeyStored : !settings.apiKey) return null;
    const fetchImpl = onDesktop ? desktopFetch(env.desktop!, 'gemini') : env.fetchImpl;
    const apiKey = onDesktop ? '' : settings.apiKey;
    const state: SchemaState = { mode: 'strict' }; // this provider's own negotiation result
    return {
      id: 'gemini',
      generate: (c) => geminiGenerate({ ...settings, apiKey, model: c.model ?? settings.model, temperature: c.temperature ?? settings.temperature }, c.system, c.contents, fetchImpl, c.signal, onDesktop, state),
      listModels: (signal) => geminiListModels(apiKey, fetchImpl, signal),
    };
  }

  if (provider === 'openai-compat') {
    const baseUrl = (settings.baseUrl ?? '').trim();
    if (!baseUrl) return null;
    const fetchImpl = env.desktop ? desktopFetch(env.desktop, 'openai-compat', baseUrl) : env.fetchImpl;
    return createOpenAiCompatProvider({ baseUrl, model: settings.model, temperature: settings.temperature, apiKey: env.desktop ? '' : settings.apiKey, fetchImpl });
  }
  return null;
}

/** Behaviour from before providers existed: a key means Gemini, no key means the web-session fallback. */
export function legacyProvider(settings: AiSettings, fetchImpl?: typeof fetch): AiProvider {
  return settings.apiKey
    ? createProvider({ ...settings, provider: 'gemini' }, { fetchImpl })!
    : { id: 'web-session', generate: (c) => webSession.generate(c.system, c.contents) };
}

export { DEFAULT_MODELS, GEMINI_BASE };
