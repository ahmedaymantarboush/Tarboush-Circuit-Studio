import { describe, expect, it } from 'vitest';
import { TEN, TAR, TMSA, makeTT, formatWhen } from '../services/toastStrings';
import { MPEN, MPAR, MPMSA, makeMP, formatCounts } from '../services/myProjectsStrings';
import { FEN, FAR, FMSA, makeFT } from '../services/folderStrings';
import { REN, RAR, RMSA, makeRT } from '../services/radioStrings';
import { EN as GEN, AR as GAR, MSA as GMSA, makeT } from '../services/githubStrings';
import { EN as AEN, AR as AAR, MSA as AMSA, makeAiT } from '../services/aiStrings';
import { plainPlaceholders } from '../services/arPlural';
import { localizeLine } from '../services/ai/localize';
import { EGYPTIAN_ONLY } from './helpers/egyptian';

const clean = (s: string) => s.replace(/[\u2066-\u2069]/g, ' ');
const ph = (s: string) => (plainPlaceholders(s).match(/\{\d\}/g) ?? []).sort().join(',');
type Tbl = Record<string, string>;
const sets: [string, Tbl, Tbl, Tbl][] = [
  ['toast', TEN as Tbl, TAR, TMSA], ['myProjects', MPEN as Tbl, MPAR, MPMSA], ['folder', FEN as Tbl, FAR, FMSA],
  ['radio', REN as Tbl, RAR, RMSA], ['github', GEN as Tbl, GAR, GMSA], ['ai', AEN as Tbl, AAR, AMSA],
];
describe('MSA for toast, My Projects, folder, radio, GitHub and AI tables', () => {
  for (const [name, en, ar, msa] of sets) {
    it(`${name}: same keys as English, none empty, same {n} placeholders, no Egyptian-only words, mostly reworded`, () => {
      expect(Object.keys(msa).sort()).toEqual(Object.keys(en).sort());
      let differ = 0;
      for (const k of Object.keys(en)) {
        expect(msa[k]?.trim(), `${name}.${k}`).toBeTruthy();
        expect(ph(msa[k]), `${name}.${k} placeholders (same as the Egyptian string)`).toBe(ph(ar[k]));
        if (/[\u0600-\u06FF]/.test(ar[k])) expect(msa[k], `${name}.${k} has Arabic`).toMatch(/[\u0600-\u06FF]/);
        expect(EGYPTIAN_ONLY.test(clean(msa[k])), `${name}.${k}: ${msa[k]}`).toBe(false);
        if (msa[k] !== ar[k]) differ++;
      }
      expect(differ / Object.keys(en).length).toBeGreaterThan(0.5);
    });
  }
  it('each builder reads the MSA table for MSA and the Egyptian one for AR', () => {
    expect(makeTT('MSA')('errAbort')).toBe(TMSA.errAbort); expect(makeTT('AR')('errAbort')).toBe(TAR.errAbort);
    expect(makeMP('MSA')('newProject')).toBe(MPMSA.newProject); expect(makeMP('AR')('badge')).toBe(MPAR.badge); expect(makeMP('MSA')('badge')).toBe(MPMSA.badge);
    expect(makeFT('MSA')('empty')).toBe(FMSA.empty); expect(makeFT('AR')('empty')).toBe(FAR.empty);
    expect(makeRT('MSA')('cFailed')).toBe(RMSA.cFailed); expect(makeRT('AR')('cFailed')).toBe(RAR.cFailed);
    expect(makeT('MSA')('connect')).toBe(GMSA.connect); expect(makeT('AR')('connect')).toBe(GAR.connect);
    expect(makeAiT('MSA')('eTimeout')).toBe(AMSA.eTimeout); expect(makeAiT('AR')('eTimeout')).toBe(AAR.eTimeout);
    for (const k of ['errAbort', 'resetAll', 'errGeneric'] as const) expect(TMSA[k]).not.toBe(TAR[k]);
  });
  it('inserted values are isolated for MSA toasts (names keep their direction)', () => {
    expect(makeTT('MSA')('opened', 'my file.ino')).toContain('\u2068my file.ino\u2069');
  });
  it('counts: dual forms in MSA (لوحتان, قطعتان, سلكان) and Egyptian forms stay', () => {
    expect(formatCounts('MSA', 2, 2, 2)).toBe('لوحتان · قطعتان · سلكان');
    expect(formatCounts('AR', 2, 2, 2)).toBe('بوردين · قطعتين · سلكين');
    expect(formatCounts('MSA', 1, 1, 1)).toBe('لوحة واحدة · قطعة واحدة · سلك واحد');
    expect(formatCounts('EN', 2, 1, 1)).toBe('2 Boards · 1 Part · 1 Wire');
  });
  it('dates use the Arabic locale for both Arabic variants', () => {
    const ts = new Date(2026, 10, 27, 0, 31).getTime();
    expect(formatWhen('MSA', ts)).toMatch(/[\u0660-\u0669]/);
    expect(formatWhen('EN', ts)).not.toMatch(/[\u0660-\u0669]/);
  });
});

describe('AI result lines in MSA', () => {
  const lines = [
    'Create part "X1" (sensor, 4 pins, i2c)', 'Update part "X1" (sensor)', 'Delete part "X1"', 'Create main.ino', 'Rewrite main.ino', 'Edit main.ino (2 changes)', 'Delete a.h',
    'Move a.h → b.h', 'Copy a.h → b.h', 'Add board esp32 "B1"', 'Update board "B1"', 'Remove board "B1"', 'Add led "D1"', 'Update "D1" (color)', 'Remove "D1" and its wires', 'Wire A → B',
    'main.ino: text to find was not found', 'main.ino: line 9, column 3 is outside the file', 'main.ino: invalid line range 5-2 (file has 3 lines)',
    '"a.h" already exists', '"a.h" does not exist', 'Unknown board "zz"', 'Unknown component "zz"', 'That wire already exists', 'No matching wire',
    'edit_file needs at least one edit', 'A component needs at least one pin', 'Unknown custom component "q"',
  ];
  it('every sample line is turned into Arabic in both sets, MSA differs from Egyptian where the register differs, no Egyptian-only words', () => {
    for (const l of lines) {
      const eg = localizeLine(l, 'AR'), ms = localizeLine(l, 'MSA');
      expect(eg, l).toMatch(/[\u0600-\u06FF]/); expect(ms, l).toMatch(/[\u0600-\u06FF]/);
      expect(EGYPTIAN_ONLY.test(clean(ms)), `${l} -> ${ms}`).toBe(false);
      for (const v of l.match(/"[^"]+"|\b\w+\.\w+\b/g) ?? []) expect(ms, l).toContain(v.replace(/"/g, ''));
    }
    expect(localizeLine('"a.h" already exists', 'MSA')).not.toBe(localizeLine('"a.h" already exists', 'AR'));
    expect(localizeLine('That wire already exists', 'MSA')).not.toBe(localizeLine('That wire already exists', 'AR'));
    expect(localizeLine('Some unknown line', 'MSA')).toBe('Some unknown line');
    expect(localizeLine('Delete part "X1"', 'EN')).toBe('Delete part "X1"');
  });
});

const LTR_RUN = /[A-Za-z0-9][A-Za-z0-9 ./+_\-:→]*[A-Za-z0-9]/g;
describe('direction in mixed Arabic and English strings (all new tables, both Arabic sets)', () => {
  for (const [name, , ar, msa] of sets) {
    for (const [lbl, tbl] of [['Egyptian', ar], ['MSA', msa]] as const) {
      it(`${name} ${lbl}: isolates balanced; every URL, path or dotted English run is isolated`, () => {
        const bad: string[] = [];
        for (const [k, v] of Object.entries(tbl)) {
          if (!/[\u0600-\u06FF]/.test(v)) continue;
          if ((v.match(/\u2066/g) ?? []).length !== (v.match(/\u2069/g) ?? []).length) bad.push(`${k}: unbalanced`);
          const rest = v.replace(/\u2066[^\u2069]*\u2069/g, '');
          for (const m of rest.match(LTR_RUN) ?? []) if (/[/.+]/.test(m) && !/^https:\/\/github\.com\/name\/repository$/.test(m) && !/^Ctrl\+[A-Za-z]+$/.test(m) && !/^\d+(\.\d+)?\w*$/.test(m)) bad.push(`${k}: "${m}"`);
        }
        expect(bad).toEqual([]);
      });
    }
  }
});

const clean2 = (s: string) => s.replace(/[\u2066-\u2069]/g, '').trim();
describe('MSA number agreement (1, 2, 3, 11)', () => {
  const t0 = makeTT('MSA'); const t = (k: string, ...a: any[]) => clean2((t0 as any)(k, ...a));
  it('toast counts agree', () => {
    expect(t('importedFiles', 1, 'a')).toContain('ملف واحد');
    expect(t('importedFiles', 2, 'a')).toContain('ملفين');
    expect(t('importedFiles', 3, 'a')).toContain('3 ملفات');
    expect(t('importedFiles', 11, 'a')).toContain('11 ملفًا');
    expect(t('importedFiles', 2, 'a')).not.toContain('2 ملف ');
  });
  it('my projects pins agree', () => {
    const mp0 = makeMP('MSA'); const mp = (k: string, ...a: any[]) => clean2((mp0 as any)(k, ...a));
    expect(mp('pins', 1)).toBe('طرف واحد');
    expect(mp('pins', 2)).toBe('طرفان');
    expect(mp('pins', 3)).toBe('3 أطراف');
    expect(mp('pins', 11)).toBe('11 طرفًا');
  });
  it('localizeLine pins and edits agree', () => {
    const c = (n: number) => clean2(localizeLine(`Create part "X" (Y, ${n} pins, Z)`, 'MSA'));
    expect(c(1)).toContain('طرف واحد'); expect(c(2)).toContain('طرفان');
    expect(c(3)).toContain('3 أطراف'); expect(c(11)).toContain('11 طرفًا');
    const e = (n: number) => clean2(localizeLine(`Edit a.ino (${n} changes)`, 'MSA'));
    expect(e(2)).toContain('تعديلان'); expect(e(3)).toContain('3 تعديلات'); expect(e(11)).toContain('11 تعديلًا');
  });
  it('ai strings agree', () => {
    const a0 = makeAiT('MSA'); const a = (k: string, ...x: any[]) => clean2((a0 as any)(k, ...x));
    expect(a('nChanges', 1)).toContain('تغيير مقترح واحد'); expect(a('nChanges', 2)).toContain('تغييران'); expect(a('nChanges', 3)).toContain('3 تغييرات'); expect(a('nChanges', 11)).toContain('11 تغييرًا');
  });
});
