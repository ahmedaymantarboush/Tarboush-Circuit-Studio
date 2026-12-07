// The one language control: the button switches English and Arabic, the caret keeps all six, and both Arabic variants
// stay separate. It is a control, so this tests what a press does, not what it looks like.
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LangToggle } from '../components/SiteHeader';
import type { UiLang } from '../services/uiLang';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
let picks: UiLang[];

const mount = (lang: UiLang) => {
  picks = [];
  const render = (l: UiLang) =>
    act(() =>
      root.render(
        <LangToggle
          uiLang={l}
          onChange={(next) => {
            picks.push(next);
            render(next);
          }}
        />,
      ),
    );
  render(lang);
};
const btn = (id: string) => host.querySelector(`[data-testid="${id}"]`) as HTMLButtonElement | null;
const press = async (id: string) => {
  await act(async () => {
    btn(id)!.click();
    await new Promise((r) => setTimeout(r, 5));
  });
};

beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe('LangToggle', () => {
  it('switches English to Arabic and back with one press, and shows which one is on', async () => {
    mount('EN');
    expect(btn('lang-toggle')!.textContent).toContain('EN');
    await press('lang-toggle');
    expect(picks).toEqual(['AR']);
    expect(btn('lang-toggle')!.textContent).toContain('ع');
    await press('lang-toggle');
    expect(picks).toEqual(['AR', 'EN']);
    expect(btn('lang-toggle')!.textContent).toContain('EN');
  });

  it('leaves Arabic for English from either Arabic variant', async () => {
    mount('MSA');
    expect(btn('lang-toggle')!.textContent).toContain('ع');
    await press('lang-toggle');
    expect(picks).toEqual(['EN']);
  });

  it('keeps all six languages in the menu, with Egyptian and fusha separate', async () => {
    mount('EN');
    expect(btn('lang-options')).toBeNull();
    await press('lang-menu');
    const items = [...host.querySelectorAll('[data-testid^="lang-option-"]')].map((e) => e.textContent ?? '');
    expect(items).toHaveLength(6);
    expect(items.some((t) => t.includes('مصري'))).toBe(true);
    expect(items.some((t) => t.includes('فصحى'))).toBe(true);
    expect(items.some((t) => t.includes('English'))).toBe(true);
  });

  it('picks any language from the menu and closes it', async () => {
    mount('EN');
    await press('lang-menu');
    await press('lang-option-MSA');
    expect(picks).toEqual(['MSA']);
    expect(btn('lang-options')).toBeNull();
    expect(btn('lang-toggle')!.textContent).toContain('ع');
  });

  it('says out loud what a press will do, in the language on screen', async () => {
    mount('EN');
    expect(btn('lang-toggle')!.getAttribute('aria-label')).toContain('Switch to Arabic');
    mount('AR');
    const arLabel = btn('lang-toggle')!.getAttribute('aria-label')!;
    expect(arLabel).toContain('إنجليزي');
    expect(arLabel).not.toMatch(/Switch|English/);
    expect(btn('lang-menu')!.getAttribute('aria-label')).not.toMatch(/All languages/);
    expect(btn('lang-menu')!.getAttribute('aria-haspopup')).toBe('menu');
  });
});
