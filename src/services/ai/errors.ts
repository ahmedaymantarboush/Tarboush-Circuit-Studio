import { makeAiT } from '../aiStrings';
import { GeminiError } from './gemini';

/** Turns whatever a request threw into one plain sentence the user can act on. Never returns an empty string. */
export function friendlyAiError(e: unknown, lang?: string): string {
  const t = makeAiT(lang);
  const msg = e instanceof Error ? e.message : String(e);
  const status = (e as { status?: number } | null)?.status;
  // Errors we raise ourselves carry a code: show the user's language (the English message stays for the model and logs).
  if (e instanceof GeminiError && e.code) {
    const who = t(e.who === 'server' ? 'whoServer' : 'whoGemini');
    switch (e.code) {
      case 'notSetup': return t('eNotSetup');
      case 'noKey': return t('eNoKey');
      case 'blocked': return t('eBlocked', e.detail ?? '');
      case 'noContent': return e.detail ? t('eNoContentWhy', e.detail) : t('eNoContent');
      case 'serverNoContent': return t('eServerNoContent');
      case 'cutOff': return t('eCutOff');
      case 'hintKey': return t('eHintKey', who, e.detail ?? '');
      case 'hintQuota': return t('eHintQuota', who, e.detail ?? '');
      case 'hintModel': return t('eHintModel', who, e.detail ?? '');
    }
  }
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
