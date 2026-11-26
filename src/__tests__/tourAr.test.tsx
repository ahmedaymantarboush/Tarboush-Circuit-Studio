// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import React from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react-dom/test-utils';
import { GuidedTour } from '../components/GuidedTour';
import { TOUR_AR } from '../services/tourStrings';
import { TOUR_STEPS } from '../components/GuidedTour';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const KEEP = /\b(Tarboush|Circuit|Studio|ESP|LED)\b/gi;
const mount = (lang: string) => {
  const host = document.createElement('div'); document.body.appendChild(host);
  act(() => createRoot(host).render(<GuidedTour open lang={lang} onClose={() => {}} />));
  return host;
};
describe('guided tour in Arabic', () => {
  it('has an Arabic title and body for every English step', () => { expect(TOUR_AR.steps.length).toBe(TOUR_STEPS.length); });
  it('every step card, button and counter is Arabic and the card is right-to-left', () => {
    const host = mount('AR');
    for (let i = 0; i < TOUR_STEPS.length; i++) {
      const d = host.querySelector('[role=dialog]')!;
      expect(d.getAttribute('dir')).toBe('rtl');
      expect((d.textContent ?? '').replace(KEEP, '').match(/[A-Za-z]{3,}/g) ?? []).toEqual([]);
      const next = [...d.querySelectorAll('button')].find((b) => b.textContent === TOUR_AR.next);
      if (next) act(() => { next.click(); });
    }
  });
  it('EN stays English and left-to-right', () => {
    const d = mount('EN').querySelector('[role=dialog]')!;
    expect(d.textContent).toContain('Skip tour');
    expect(d.getAttribute('dir')).not.toBe('rtl');
  });
  it('Skip dismisses it in AR and remembers it', () => {
    let closed = 0; localStorage.removeItem('tcs-guided-tour-seen-v1');
    const host = document.createElement('div'); document.body.appendChild(host);
    act(() => createRoot(host).render(<GuidedTour open lang="AR" onClose={() => { closed++; }} />));
    act(() => { ([...host.querySelectorAll('button')].find((b) => b.textContent === TOUR_AR.skip) as HTMLElement).click(); });
    expect(closed).toBe(1); expect(localStorage.getItem('tcs-guided-tour-seen-v1')).toBe('1');
  });
});
