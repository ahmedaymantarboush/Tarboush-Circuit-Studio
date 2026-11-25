import { describe, expect, it, vi } from 'vitest';

async function mount(props: Record<string, unknown>) {
  const React = await import('react');
  const { createRoot } = await import('react-dom/client');
  const { act } = await import('react-dom/test-utils');
  const { SiteHeader } = await import('../components/SiteHeader');
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => {
    root.render(React.createElement(SiteHeader as any, {
      activeRoute: 'home', theme: 'dark', uiLang: 'EN', devicePreview: 'auto',
      onChangeDevicePreview: vi.fn(), onChangeUiLang: vi.fn(), onNavigate: vi.fn(), onToggleTheme: vi.fn(), onNewProject: vi.fn(),
      ...props,
    }));
  });
  return { host, act, root };
}
const labels = (el: Element) => [...el.querySelectorAll('button')].map((b) => b.textContent?.trim());

describe('site header: nothing hides off-screen', () => {
  it('desktop: shows a short inline nav and an "All pages" button that opens every page', async () => {
    const m = await mount({});
    const nav = m.host.querySelector('nav')!;
    expect(nav.querySelectorAll('button').length).toBeLessThanOrEqual(6);
    const more = [...m.host.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'All pages') as HTMLButtonElement;
    expect(more).toBeTruthy();
    await m.act(async () => { more.click(); });
    const drawer = document.querySelector('.mobile-drawer')!;
    expect(drawer).toBeTruthy();
    expect(labels(drawer)).toEqual(expect.arrayContaining(['About', "What's New", 'Apps & Offline', 'My Projects']));
    await m.act(async () => { m.root.unmount(); });
  });
  it('tablet: no device-preview toggle in the bar (it is in the menu)', async () => {
    const m = await mount({ isTablet: true });
    expect(m.host.querySelector('[title^="Switch Responsive Layout Mode"]')).toBeNull();
    await m.act(async () => { m.root.unmount(); });
  });
});
