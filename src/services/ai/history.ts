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

/** Most characters of earlier conversation sent with each request, and the most from any one message. */
export const HISTORY_BUDGET = 20_000;
export const MAX_HISTORY_MESSAGE = 2_000;

interface Turn { role: 'user' | 'model'; parts: Array<{ text: string }> }

const noteText = (n: number) => `(${n} earlier message${n === 1 ? '' : 's'} left out to keep this request small.)`;

/**
 * Keeps what is sent to the model bounded. Each message is cut to MAX_HISTORY_MESSAGE; then the oldest turns are
 * dropped until the rest fits the budget (a total of exactly the budget is kept). The newest turn is never dropped
 * whole: if it alone is too big, its oldest messages go first. The first turn is always a user turn: when it is
 * not (or when a model turn would come first), a user note takes that place. Whenever anything was left out, the
 * first turn says how many messages. Pure: the input is not changed.
 */
export function compactHistory<T extends Turn>(turns: T[], budget = HISTORY_BUDGET): T[] {
  const cut = (t: string) => (t.length > MAX_HISTORY_MESSAGE ? `${t.slice(0, MAX_HISTORY_MESSAGE)} …[truncated]` : t);
  let out = turns.map((t) => ({ ...t, parts: t.parts.map((p) => ({ ...p, text: cut(p.text) })) })) as T[];
  const size = (t: T) => t.parts.reduce((s, p) => s + p.text.length, 0);
  let sum = out.reduce((s, t) => s + size(t), 0);
  let dropped = 0;
  while (out.length > 1 && sum > budget) { sum -= size(out[0]); dropped += out[0].parts.length; out = out.slice(1); }
  if (out.length === 1 && sum > budget) {
    // The newest turn alone is too big: keep its newest messages.
    let parts = out[0].parts;
    while (parts.length > 1 && sum > budget) { sum -= parts[0].text.length; dropped++; parts = parts.slice(1); }
    out = [{ ...out[0], parts }] as T[];
  }
  if (out.length && out[0].role !== 'user') {
    // A model turn cannot come first. Drop it when something user-side follows, else put a note turn before it.
    if (out.length > 1) { dropped += out[0].parts.length; out = out.slice(1); }
    else return [{ role: 'user', parts: [{ text: noteText(dropped) }] } as T, ...out];
  }
  if (dropped > 0 && out.length > 0) out[0] = { ...out[0], parts: [{ text: noteText(dropped) }, ...out[0].parts] };
  return out;
}
