import { describe, expect, it, vi } from 'vitest';
import { applyIfComplete, REFUSED_NOTICE } from '../services/ai/applyGuard';

describe('applyIfComplete', () => {
  it('applies only when complete is exactly true', () => {
    const apply = vi.fn(); const refuse = vi.fn();
    expect(applyIfComplete(true, apply, refuse)).toBe(true);
    expect(apply).toHaveBeenCalledTimes(1);
    expect(refuse).not.toHaveBeenCalled();
  });
  it.each([false, undefined, null, 'true', 1, {}])('refuses %p and never applies', (v) => {
    const apply = vi.fn(); const refuse = vi.fn();
    expect(applyIfComplete(v, apply, refuse)).toBe(false);
    expect(apply).not.toHaveBeenCalled();
    expect(refuse).toHaveBeenCalledWith(REFUSED_NOTICE);
  });
  it('App.tsx routes applyAiProject through it (the default is refuse)', async () => {
    const fs = await import('node:fs');
    const src = fs.readFileSync('src/App.tsx', 'utf8');
    expect(src).toContain("applyIfComplete(complete, () => applyAiProjectNow(applied, notice), showToast)");
    expect(src).toMatch(/applyAiProject = \(applied: TcsProject, notice: string, complete = false\)/);
  });
});
