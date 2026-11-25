// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

describe('e2e audit script', () => {
  it('suppresses the guided tour with the real storage key', () => {
    const tour = readFileSync('src/components/GuidedTour.tsx', 'utf8');
    const key = /TOUR_KEY\s*=\s*'([^']+)'/.exec(tour)?.[1];
    expect(key).toBeTruthy();
    expect(readFileSync('e2e/audit.mjs', 'utf8')).toContain(`localStorage.setItem('${key}'`);
  });
});
