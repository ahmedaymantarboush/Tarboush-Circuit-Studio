import { describe, it, expect } from 'vitest';
import { makeNT } from '../services/noiseStrings';

describe('noise panel scope text', () => {
  it('EN says only op-amp and comparator circuits use it (2 mV offset)', () => {
    const s = makeNT('en')('notConnected');
    expect(s).toContain('op-amp and comparator');
    expect(s).toContain('2 mV');
    expect(s).not.toContain('does not use it yet');
  });
  it('AR mentions 2 mV and no longer says nothing changes', () => {
    const s = makeNT('ar')('notConnected');
    expect(s).toContain('2');
    expect(s).not.toContain('مفيش حاجة بتتغيّر');
  });
});
