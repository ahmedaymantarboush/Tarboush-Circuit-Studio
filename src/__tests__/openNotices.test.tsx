// Opening a project shows EVERY notice from the importer, not only the first one.
import React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { OpenNotices } from '../components/OpenNotices';
import { ONEN, ONAR } from '../services/openNoticeStrings';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => { document.body.innerHTML = ''; });
const mount = (notices: string[], lang?: string, onClose = () => {}) => {
  const host = document.createElement('div'); document.body.appendChild(host);
  act(() => createRoot(host).render(<OpenNotices notices={notices} lang={lang} onClose={onClose} />));
  return host;
};

describe('OpenNotices', () => {
  it('shows nothing when there are no notices', () => {
    expect(mount([]).textContent).toBe('');
  });
  it('lists every notice in order, with a count in the title', () => {
    const host = mount(['First notice', 'Second notice about breadboard rails', 'Third']);
    const items = [...host.querySelectorAll('li')].map((li) => li.textContent);
    expect(items).toEqual(['First notice', 'Second notice about breadboard rails', 'Third']);
    expect(host.textContent).toContain('3 notices');
  });
  it('uses the singular for one notice and a close button that calls onClose', () => {
    const onClose = vi.fn();
    const host = mount(['Only one'], 'EN', onClose);
    expect(host.textContent).toContain('1 notice about this project');
    act(() => (host.querySelector('button') as HTMLButtonElement).click());
    expect(onClose).toHaveBeenCalledTimes(1);
  });
  it('Arabic: RTL, Arabic title, notices kept as they are', () => {
    const host = mount(['a', 'b'], 'AR');
    expect(host.querySelector('[dir="rtl"]')).not.toBeNull();
    expect(host.textContent).toContain('ملاحظتين');
    expect(host.querySelector('button')!.textContent).toBe(ONAR.close);
  });
  it('AR table has the same keys as EN, and the CSS uses tokens only', () => {
    expect(Object.keys(ONAR).sort()).toEqual(Object.keys(ONEN).sort());
    const css = readFileSync('src/index.css', 'utf8');
    const block = css.slice(css.indexOf('.open-notices {'), css.indexOf('}', css.indexOf('.open-notices {')));
    expect(block.length).toBeGreaterThan(20);
    expect(block).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
  });
});

describe('App wiring', () => {
  const app = readFileSync('src/App.tsx', 'utf8');
  it('no longer reduces the importer notices to diagnostics[0]', () => {
    expect(app).not.toMatch(/diagnostics\[0\]/);
    expect(app).toContain('<OpenNotices');
  });
});
