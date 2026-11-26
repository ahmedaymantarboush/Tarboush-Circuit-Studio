// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import React from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react-dom/test-utils';
import { readFileSync } from 'node:fs';
import { AboutPage } from '../pages/AboutPage';
import { formatCounts } from '../services/myProjectsStrings';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const text = (lang?: string) => {
  const host = document.createElement('div'); document.body.appendChild(host);
  act(() => createRoot(host).render(<AboutPage lang={lang} onNavigate={() => {}} onOpenUserProject={() => {}} />));
  return host.textContent ?? '';
};
describe('About page sample wording', () => {
  it('EN makes no repaired/verified claim, no backticks, and calls it the built-in sample', () => {
    const t = text('EN');
    expect(t).not.toMatch(/repaired|verified|`/i);
    expect(t).toContain('built-in sample');
  });
  it('AR banner is Arabic, with no repaired claim', () => {
    const t = text('AR');
    expect(t).toContain('المثال الجاهز');
    expect(t).not.toMatch(/repaired|verified|`/i);
  });
  it('Landing uses the built-in sample wording', () => {
    const s = readFileSync('src/pages/LandingPage.tsx', 'utf8');
    expect(s).not.toMatch(/Open my-test-project|Live Workspace Preview · my-test-project/);
  });
});
describe('counts use proper singular and plural', () => {
  it('EN', () => {
    expect(formatCounts('EN', 1, 1, 1)).toBe('1 Board · 1 Part · 1 Wire');
    expect(formatCounts('EN', 2, 4, 11)).toBe('2 Boards · 4 Parts · 11 Wires');
    expect(formatCounts('EN', 0, 0, 0)).toBe('0 Boards · 0 Parts · 0 Wires');
  });
  it('AR uses the right form for 1, 2, 3-10 and 11+', () => {
    const c = (b: number, p: number, w: number) => formatCounts('AR', b, p, w).replace(/[\u2066-\u2069]/g, '');
    expect(c(1, 1, 1)).toBe('بورد واحد · قطعة واحدة · سلك واحد');
    expect(c(2, 2, 2)).toBe('بوردين · قطعتين · سلكين');
    expect(c(3, 4, 10)).toBe('3 بوردات · 4 قطع · 10 أسلاك');
    expect(c(11, 12, 15)).toBe('11 بورد · 12 قطعة · 15 سلك');
  });
});
