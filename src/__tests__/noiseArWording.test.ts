import { describe, it, expect } from 'vitest';
import { NAR } from '../services/noiseStrings';

describe('noise AR wording (everyday Egyptian)', () => {
  it('uses the common term for op-amp and plain words', () => {
    expect(NAR.notConnected).toContain('مكبّر العمليات (op-amp)');
    expect(NAR.notConnected).not.toContain('المكبّرات التشغيلية');
    expect(NAR.notConnected).not.toContain('هتبان');
    expect(NAR.notConnected).not.toContain('إزاحة');
  });
});
