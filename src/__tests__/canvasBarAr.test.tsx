import { describe, it, expect } from 'vitest';
import { EBEN, EBAR, makeEB } from '../services/editorBarStrings';
import { EBMSA } from '../services/editorBarStringsMsa';
import { EGYPTIAN_ONLY } from './helpers/egyptian';

const KEYS = ['barDatasheet', 'tipRemoveBoard', 'tipDuplicate', 'tipDelete', 'barWireSelected', 'mobBoardOptions', 'mobFlashHex'] as const;
describe('canvas bar and mobile board panel words', () => {
  it('are English in EN, Arabic in AR and MSA, and MSA has no Egyptian-only words', () => {
    for (const k of KEYS) {
      expect(EBEN[k], k).toMatch(/[A-Za-z]/);
      for (const set of [EBAR, EBMSA]) expect(set[k], k).toMatch(/[\u0600-\u06FF]/);
      expect(EBMSA[k], k).not.toMatch(EGYPTIAN_ONLY);
    }
    expect(makeEB('MSA')('tipRemoveBoard')).toBe('حذف اللوحة');
    expect(makeEB('AR')('tipRemoveBoard')).toBe('امسح البورد');
  });
  it('the Egyptian-only list catches b+present verbs and leaves normal MSA words alone', () => {
    for (const w of ['بتطلب', 'بيطلب', 'بتفتح', 'بنفحص', 'بيرفع']) expect(` ${w} `, w).toMatch(EGYPTIAN_ONLY);
    for (const w of ['يطلب', 'بيت', 'بنية', 'بعد', 'بين', 'بنفسجي']) expect(` ${w} `, w).not.toMatch(EGYPTIAN_ONLY);
  });
});
