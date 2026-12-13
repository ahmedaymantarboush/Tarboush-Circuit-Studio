// The backend client can show a person a sentence from deep inside an await: a build dialog's red line, a git panel, a folder
// picker. In Arabic that line was English, which reads as unfinished. The language is published by the App effect and read at
// throw time, so this pins both halves: the sentences follow the language, and English stays the default for every caller
// that never publishes one.
import { afterEach, describe, expect, it } from 'vitest';
import { BackendError, studioCall } from '../services/studioBackend';
import { publishUiLang } from '../services/uiLangRuntime';
import { makePK } from '../services/modalStrings';

afterEach(() => { publishUiLang(undefined); });

const message = async (): Promise<string> => {
  try { await studioCall('GET', '/anything'); } catch (e) { return (e as Error).message; }
  return '';
};

describe('the sentences the backend client shows follow the language', () => {
  it('English by default, unchanged from before localisation', async () => {
    publishUiLang(undefined);
    // jsdom serves from http:, so the fetch path is the one that runs here; the file: sentence is pinned by the table case below
    expect(await message()).toBe('The local studio backend is not reachable.');
  });
  it('Arabic once the app publishes Arabic', async () => {
    publishUiLang('AR');
    const m = await message();
    expect(m).toBe(makePK('AR')('bkNotReachable'));
    expect(m).toContain('الخدمة المحلية');
    expect(m).not.toContain('local studio backend');
    expect(makePK('AR')('bkNotAvailable')).toContain('الخدمة المحلية');
  });
  it('MSA once the app publishes MSA', async () => {
    publishUiLang('MSA');
    expect(await message()).toBe(makePK('MSA')('bkNotReachable'));
  });
  it('every sentence in the table is a sentence, not a key', () => {
    for (const lang of [undefined, 'AR', 'MSA'] as const) {
      for (const k of ['bkNotAvailable', 'bkNotReachable', 'bkError'] as const) {
        const s = makePK(lang)(k, 500);
        expect(s.length).toBeGreaterThan(8);
        expect(s).not.toContain('bk');
      }
    }
  });
  it('BackendError is still the error type thrown, so callers that catch it by name keep working', async () => {
    try { await studioCall('GET', '/anything'); } catch (e) { expect(e).toBeInstanceOf(BackendError); }
  });
});
