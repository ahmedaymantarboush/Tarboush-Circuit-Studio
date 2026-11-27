import React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { ExamplesPage } from '../pages/ExamplesPage';
import { DocsPage } from '../pages/DocsPage';
import { AboutPage } from '../pages/AboutPage';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => { document.body.innerHTML = ''; });
const noop = () => {};
const h1 = (el: React.ReactElement) => { const h = document.createElement('div'); document.body.appendChild(h); act(() => createRoot(h).render(el)); return h.querySelector('h1')?.textContent ?? ''; };
const pages: [string, (lang: string) => React.ReactElement][] = [
  ['examples', (lang) => <ExamplesPage lang={lang} onOpenExample={noop} onOpenUserProject={noop} />],
  ['docs', (lang) => <DocsPage lang={lang} onOpenDatasheet={noop} onOpenEditor={noop} />],
  ['about', (lang) => <AboutPage lang={lang} onNavigate={noop} onOpenUserProject={noop} />],
];
describe('page h1 follows the language', () => {
  for (const [name, mk] of pages) {
    it(`${name}: AR heading is Arabic with no English words (brand aside)`, () => {
      const t = h1(mk('AR'));
      expect(t).toMatch(/[\u0600-\u06FF]/);
      expect(t.match(/[A-Za-z]{3,}/g) ?? []).toEqual([]);
    });
    it(`${name}: EN heading stays English`, () => { expect(h1(mk('EN'))).toMatch(/^[A-Za-z &]+$/); });
  }
});
