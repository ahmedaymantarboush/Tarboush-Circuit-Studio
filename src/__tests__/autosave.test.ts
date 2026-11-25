import { describe, it, expect } from 'vitest';
import { saveDraft, loadDraft, DRAFT_KEY } from '../services/autosave';

function fakeStorage(opts: { throwOnSet?: boolean } = {}) {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => { if (opts.throwOnSet) throw new DOMException('full', 'QuotaExceededError'); m.set(k, v); },
  };
}

describe('autosave', () => {
  it('saves and reloads a draft', () => {
    const s = fakeStorage();
    const r = saveDraft(s, { name: 'a', n: 1 }, 1000);
    expect(r.ok).toBe(true);
    expect(loadDraft(s)?.project).toEqual({ name: 'a', n: 1 });
    expect(loadDraft(s)?.savedAt).toBe(1000);
  });
  it('reports a quota error instead of failing silently', () => {
    const r = saveDraft(fakeStorage({ throwOnSet: true }), { a: 1 }, 1);
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/full|quota|storage/i);
  });
  it('missing storage is reported, not thrown', () => {
    const r = saveDraft(null, { a: 1 }, 1);
    expect(r.ok).toBe(false);
  });
  it('corrupt draft returns null', () => {
    const s = fakeStorage();
    s.setItem(DRAFT_KEY, '{not json');
    expect(loadDraft(s)).toBeNull();
  });
});
