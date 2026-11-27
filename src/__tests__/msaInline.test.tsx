// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import React from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react-dom/test-utils';
import { AboutPage } from '../pages/AboutPage';
import { REVISION_TEXT } from '../catalog/mcuCatalog';
import { EGYPTIAN_ONLY } from './helpers/egyptian';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const render = (lang: string) => {
  const host = document.createElement('div'); document.body.appendChild(host);
  act(() => createRoot(host).render(<AboutPage lang={lang} onNavigate={() => {}} onOpenUserProject={() => {}} />));
  return host.textContent ?? '';
};

describe('MSA for the About banner and board revision selector', () => {
  it('About banner reads MSA, not Egyptian, and Egyptian stays Egyptian', () => {
    const msa = render('MSA'); const ar = render('AR');
    expect(msa).toContain('افتح المثال الجاهز مباشرة');
    expect(msa).toContain('وليس مجلدًا');
    expect(msa).not.toContain('علطول');
    expect(msa).not.toContain('مش مجلد');
    expect(ar).toContain('علطول');
  });
  it('revision text has MSA with the same keys, filled, no Egyptian-only words', () => {
    expect(Object.keys(REVISION_TEXT.MSA).sort()).toEqual(Object.keys(REVISION_TEXT.AR).sort());
    for (const v of Object.values(REVISION_TEXT.MSA)) {
      expect(v.trim().length).toBeGreaterThan(0);
      expect(v).not.toMatch(EGYPTIAN_ONLY);
    }
    expect(REVISION_TEXT.MSA.title).not.toBe(REVISION_TEXT.AR.title);
  });
});
