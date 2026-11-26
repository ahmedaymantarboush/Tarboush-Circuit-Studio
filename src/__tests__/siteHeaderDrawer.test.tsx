import React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SiteHeader } from '../components/SiteHeader';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => { document.body.innerHTML = ''; });

function mount(extra: Record<string, unknown>) {
  const host = document.createElement('div'); document.body.appendChild(host); const root = createRoot(host);
  const props: Record<string, unknown> = { activeRoute: 'editor', theme: 'dark', isMobile: true, uiLang: 'EN', devicePreview: 'auto', onChangeDevicePreview: () => {}, onChangeUiLang: () => {}, onNavigate: () => {}, onToggleTheme: () => {}, onNewProject: () => {}, ...extra };
  act(() => root.render(<SiteHeader {...(props as unknown as React.ComponentProps<typeof SiteHeader>)} />));
  return host;
}
const openDrawer = (h: HTMLElement) => act(() => (h.querySelector('button[aria-label="Open Navigation Menu"]') as HTMLElement).click());

describe('phone drawer entries', () => {
  it('Realistic noise: click opens the panel callback and closes the drawer', () => {
    const onOpenNoise = vi.fn(); const h = mount({ onOpenNoise });
    expect(h.querySelector('[data-testid=drawer-noise]')).toBeNull();
    openDrawer(h); expect(h.querySelector('.mobile-drawer')).not.toBeNull();
    act(() => (h.querySelector('[data-testid=drawer-noise]') as HTMLElement).click());
    expect(onOpenNoise).toHaveBeenCalledTimes(1); expect(h.querySelector('.mobile-drawer')).toBeNull();
  });
  it('Wi-Fi / BLE: same behaviour', () => {
    const onOpenRadio = vi.fn(); const h = mount({ onOpenRadio });
    openDrawer(h); act(() => (h.querySelector('[data-testid=drawer-radio]') as HTMLElement).click());
    expect(onOpenRadio).toHaveBeenCalledTimes(1); expect(h.querySelector('.mobile-drawer')).toBeNull();
  });
  it('no entries when the callbacks are not given', () => {
    const h = mount({}); openDrawer(h);
    expect(h.querySelector('[data-testid=drawer-noise]')).toBeNull(); expect(h.querySelector('[data-testid=drawer-radio]')).toBeNull();
  });
});
