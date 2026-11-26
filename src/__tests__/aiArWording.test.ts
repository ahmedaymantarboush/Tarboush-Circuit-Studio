import { describe, it, expect } from 'vitest';
import { EN, AR } from '../services/aiStrings';

const ph = (s: string) => (s.match(/\{\d\}/g) || []).sort().join(',');
describe('AI panel AR wording (Egyptian, not stiff MSA)', () => {
  it('keeps the same placeholders as English', () => {
    for (const k of Object.keys(EN) as (keyof typeof EN)[]) { const a = ph(AR[k]).split(',').filter(Boolean); const e = ph(EN[k]).split(','); for (const v of a) expect(e, k).toContain(v); }
  });
  it('avoids stiff MSA words', () => {
    const all = Object.values(AR).join(' ');
    for (const w of ['جارٍ', 'لا يوجد', 'ليس لديك', 'تعذّر', 'استغرق', 'حدث خطأ', 'لن يُطبَّق', 'أنشئ ', 'اطلب كود جهاز', 'مضخم مزدوج', 'يستطيع'])
      expect(all.includes(w), w).toBe(false);
  });
  it('uses the op-amp style terms people say', () => {
    expect(AR.ex3).toContain('ثيرموكوبل');
    expect(AR.keyWorks).toContain('بيشتغل');
  });
});
