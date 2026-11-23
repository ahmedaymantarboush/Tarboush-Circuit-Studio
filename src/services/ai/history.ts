import type { ChatMessage } from './types';

const KEY = 'tcs.ai.history.v1';
const MAX_MESSAGES = 200;
const MAX_BYTES = 1_500_000;

/** Chat history survives reloads (browser storage, best effort). */
export function loadHistory(): ChatMessage[] {
  try {
    const raw = typeof localStorage?.getItem === 'function' ? localStorage.getItem(KEY) : null;
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.text === 'string') : [];
  } catch {
    return [];
  }
}

export function saveHistory(messages: ChatMessage[]): void {
  try {
    if (typeof localStorage?.setItem !== 'function') return;
    let keep = messages.slice(-MAX_MESSAGES);
    let json = JSON.stringify(keep);
    // Drop the oldest messages until it fits; a huge proposal must not break saving.
    while (json.length > MAX_BYTES && keep.length > 1) {
      keep = keep.slice(Math.ceil(keep.length / 4));
      json = JSON.stringify(keep);
    }
    localStorage.setItem(KEY, json);
  } catch {
    /* quota or private mode: history stays in memory */
  }
}
