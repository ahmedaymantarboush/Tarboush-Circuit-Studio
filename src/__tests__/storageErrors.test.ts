import { describe, it, expect } from 'vitest';
import { trySetItem } from '../services/autosave';

describe('trySetItem', () => {
  it('returns ok on success', () => {
    const m = new Map<string, string>();
    expect(trySetItem({ getItem: () => null, setItem: (k, v) => void m.set(k, v) }, 'k', 'v', 'Saved projects').ok).toBe(true);
    expect(m.get('k')).toBe('v');
  });
  it('names what failed to save when storage throws', () => {
    const r = trySetItem({ getItem: () => null, setItem: () => { throw new Error('quota'); } }, 'k', 'v', 'Custom parts');
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/Custom parts/);
  });
  it('reports missing storage', () => {
    expect(trySetItem(null, 'k', 'v', 'Saved projects').ok).toBe(false);
  });
});
