import { describe, expect, it } from 'vitest';
import { EBEN, EBAR, makeEB, type EBKey } from '../services/editorBarStrings';
import { EBMSA } from '../services/editorBarStringsMsa';

/** Words that only Egyptian speech uses. They must not appear in the Modern Standard set. */
export const EGYPTIAN_ONLY = /(^|[\s(\u2066\u2069"'،:؛.])(بس|مفيش|دلوقتي|ده|دي|دول|عايز\S*|علشان|عشان|اللي|ازاي|إزاي|لسه|لسة|مش|ابعت|ضيف|دوس|خُد|خد|اقفل|اعمل|شوف|روح|كمّل|دوّر|ارجّع|وقّف|بيسجّل|بيقرا|بيبدأ|بيتبني|بتتحاكى|مبتعملش|قايمة|دايرة|الدايرة|اخفي|بتطلع|فيه)(?=$|[\s)\u2066\u2069"'،:؛.…!?؟])/;
const keys = Object.keys(EBEN) as EBKey[];
const ph = (s: string) => (s.match(/\{\d\}/g) ?? []).sort().join(',');
const LTR_RUN = /[A-Za-z0-9][A-Za-z0-9 ./+_\-:→]*[A-Za-z0-9]/g;
const hasAr = (s: string) => /[\u0600-\u06FF]/.test(s);

describe('every Arabic set has every key', () => {
  for (const [name, set] of [['Egyptian', EBAR], ['MSA', EBMSA]] as const) {
    it(`${name}: same keys as English, none empty, same {n} placeholders`, () => {
      expect(Object.keys(set).sort()).toEqual([...keys].sort());
      for (const k of keys) {
        expect(set[k]?.trim(), `${name}.${k} is empty`).toBeTruthy();
        expect(ph(set[k]), `${name}.${k} placeholders`).toBe(ph(EBEN[k]));
      }
    });
  }
  it('makeEB(MSA) really reads the MSA table, AR the Egyptian one, EN English', () => {
    expect(makeEB('MSA')('run')).toBe(EBMSA.run);
    expect(makeEB('AR')('run')).toBe(EBAR.run);
    expect(makeEB('EN')('run')).toBe(EBEN.run);
    expect(EBMSA.run).not.toBe(EBAR.run);
  });
});

describe('register: MSA has no Egyptian-only words; the Egyptian set keeps its own', () => {
  it('MSA strings contain no Egyptian-only words', () => {
    const bad = keys.filter((k) => EGYPTIAN_ONLY.test(EBMSA[k].replace(/[\u2066-\u2069]/g, ' '))).map((k) => `${k}: ${EBMSA[k]}`);
    expect(bad).toEqual([]);
  });
  it('the two sets are really different (at least 120 strings are worded differently)', () => {
    expect(keys.filter((k) => EBMSA[k] !== EBAR[k]).length).toBeGreaterThanOrEqual(120);
  });
});

describe('direction in mixed Arabic and English strings', () => {
  for (const [name, set] of [['Egyptian', EBAR], ['MSA', EBMSA]] as const) {
    it(`${name}: isolates are balanced`, () => {
      for (const k of keys) {
        const o = (set[k].match(/\u2066/g) ?? []).length, c = (set[k].match(/\u2069/g) ?? []).length;
        expect(o, `${name}.${k}`).toBe(c);
      }
    });
    it(`${name}: a multi-word or dotted English run inside Arabic text is isolated so it does not flip`, () => {
      const bad: string[] = [];
      for (const k of keys) {
        const s = set[k];
        if (!hasAr(s)) continue;
        // drop isolated spans, then look for leftover English runs that contain / . + or spaces
        const rest = s.replace(/\u2066[^\u2069]*\u2069/g, '');
        for (const m of rest.match(LTR_RUN) ?? []) {
          if (/[ /.+]/.test(m) && !/^Ctrl\+[A-Z]$/.test(m) && !/^\d+(\.\d+)?$/.test(m)) bad.push(`${k}: "${m}" in ${s}`);
        }
      }
      expect(bad).toEqual([]);
    });
    it(`${name}: no string ends with an English run followed by punctuation (the punctuation would jump to the wrong side)`, () => {
      const bad = keys.filter((k) => hasAr(set[k]) && /[A-Za-z0-9][.:…!?]$/.test(set[k].replace(/[\u2066-\u2069]/g, ''))).map((k) => `${k}: ${set[k]}`);
      expect(bad).toEqual([]);
    });
  }
  it('values inserted into an Arabic string are isolated by makeEB', () => {
    expect(makeEB('MSA')('dkLogic', 'ESP32')).toContain('\u2068ESP32\u2069');
    expect(makeEB('AR')('dkLogic', 'ESP32')).toContain('\u2068ESP32\u2069');
    expect(makeEB('EN')('dkLogic', 'ESP32')).not.toMatch(/[\u2066-\u2069]/);
  });
});
