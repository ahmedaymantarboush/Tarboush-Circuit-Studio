import { makeAiT } from '../aiStrings';

/** Turns whatever a request threw into one plain sentence the user can act on. Never returns an empty string. */
export function friendlyAiError(e: unknown, lang?: string): string {
  const t = makeAiT(lang);
  const msg = e instanceof Error ? e.message : String(e);
  const status = (e as { status?: number } | null)?.status;
  // The browser gives no detail for a failed network request; the wording differs per browser.
  if (/failed to fetch|networkerror|load failed|fetch failed|network request failed/i.test(msg)) return t('eNetwork');
  if (e instanceof Error && e.name === 'TimeoutError') return t('eTimeout');
  if (e instanceof TypeError) return t('eApp', msg.trim() || 'TypeError');
  if (!msg.trim()) return t('eUnknown');
  if (status === 429 && !/rate limit|quota/i.test(msg)) return t('e429', msg);
  if (status === 403 && !/key|permission/i.test(msg)) return t('e403', msg);
  if (typeof status === 'number' && status >= 500 && !/try again/i.test(msg)) return t('e5xx', msg);
  return msg;
}
