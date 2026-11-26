/** Turns whatever a request threw into one plain sentence the user can act on. Never returns an empty string. */
export function friendlyAiError(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  const status = (e as { status?: number } | null)?.status;
  // The browser gives no detail for a failed network request; the wording differs per browser.
  if (/failed to fetch|networkerror|load failed|fetch failed|network request failed/i.test(msg)) {
    return 'Could not reach the AI server. Check your internet connection (or that your local model server is running) and try again.';
  }
  if (e instanceof Error && e.name === 'TimeoutError') return 'The AI server took too long to answer. Try again, or ask for a smaller change.';
  if (e instanceof TypeError) return `Something went wrong in the app (${msg.trim() || 'TypeError'}). Try again; if it keeps happening, report it with this text.`;
  if (!msg.trim()) return 'The AI request failed for an unknown reason. Try again.';
  if (status === 429 && !/rate limit|quota/i.test(msg)) return `${msg} (too many requests: wait a minute and try again)`;
  if (status === 403 && !/key|permission/i.test(msg)) return `${msg} (the key may not be allowed to use this model)`;
  if (typeof status === 'number' && status >= 500 && !/try again/i.test(msg)) return `${msg} (the AI server is having trouble: try again in a moment)`;
  return msg;
}
