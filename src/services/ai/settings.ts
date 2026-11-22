import type { AiSettings } from './types';

const KEY = 'tcs.ai.settings.v1';

export const DEFAULT_AI_SETTINGS: AiSettings = {
  apiKey: '',
  model: 'gemini-2.5-flash',
  extraInstructions: '',
  temperature: 0.2,
};

/** Best-effort browser storage (the key never leaves this device except in calls to Google). */
export function loadAiSettings(): AiSettings {
  try {
    const raw = typeof localStorage?.getItem === 'function' ? localStorage.getItem(KEY) : null;
    if (raw) return { ...DEFAULT_AI_SETTINGS, ...JSON.parse(raw) };
  } catch {
    /* ignore */
  }
  return { ...DEFAULT_AI_SETTINGS };
}

export function saveAiSettings(s: AiSettings): void {
  try {
    if (typeof localStorage?.setItem === 'function') localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* ignore */
  }
}
