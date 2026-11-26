import React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GitHubPanel } from '../components/GitHubPanel';
import { isValidRepoUrl, friendlyError } from '../services/githubBridge';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });
function mount(el: React.ReactElement) {
  const host = document.createElement('div'); document.body.appendChild(host);
  const root = createRoot(host); act(() => root.render(el));
  return { host, unmount: () => act(() => root.unmount()) };
}
const btn = (h: HTMLElement, re: RegExp) => [...h.querySelectorAll('button')].find((x) => re.test(x.textContent ?? ''))!;
const click = async (h: HTMLElement, re: RegExp) => { await act(async () => { btn(h, re).click(); }); await flush(); };
function type(h: HTMLElement, label: string, v: string) {
  const el = h.querySelector(`[aria-label="${label}"]`) as HTMLInputElement;
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  act(() => { set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); });
}
const ok = <T,>(data: T) => Promise.resolve({ ok: true as const, data });
function setup(over: Record<string, unknown> = {}) {
  const api = {
    github: { status: vi.fn(() => ok({ connected: false, storage: 'os-keychain' })), saveToken: vi.fn(() => ok({ connected: true, storage: 'os-keychain' })), clearToken: vi.fn(() => ok({ connected: false, storage: 'os-keychain' })) },
    folder: { pick: vi.fn(() => ok({ rootId: 'r1', name: 'my-circuit' })) },
    vcs: {
      clone: vi.fn(() => ok({ branch: 'main' })),
      status: vi.fn(() => ok({ branch: 'main', files: [{ path: 'a.ino', state: 'modified' }, { path: 'new.txt', state: 'untracked' }] })),
      diff: vi.fn(() => ok({ path: 'a.ino', before: 'old', after: 'new', truncated: false, binary: false })),
      commit: vi.fn(() => ok({ oid: 'abc' })),
      branches: vi.fn(() => ok({ current: 'main', branches: ['main', 'dev'] })),
      checkout: vi.fn(() => ok({ current: 'dev' })),
      pull: vi.fn(() => ok({ result: 'fast-forward' })),
      push: vi.fn(() => ok({ ok: true, branch: 'main' })),
    },
    ...over,
  };
  (window as unknown as { tarboushDesktop: unknown }).tarboushDesktop = api;
  return api;
}
afterEach(() => { document.body.innerHTML = ''; delete (window as unknown as { tarboushDesktop?: unknown }).tarboushDesktop; });

describe('GitHubPanel', () => {
  it('on the web build says it is desktop only and calls nothing', () => {
    const m = mount(<GitHubPanel onClose={() => {}} />);
    expect(m.host.textContent).toMatch(/desktop app only/i);
    expect(m.host.querySelector('input')).toBeNull();
    m.unmount();
  });
  it('shows the token guidance in plain words', async () => {
    setup(); const m = mount(<GitHubPanel onClose={() => {}} />); await flush();
    const t = m.host.textContent!;
    expect(t).toMatch(/fine-grained/i); expect(t).toMatch(/Contents: read and write/); expect(t).toMatch(/Metadata: read/); expect(t).toMatch(/expiry/i);
    m.unmount();
  });
  it('sends the token only through saveToken, clears the box, and never shows it back', async () => {
    const api = setup(); const m = mount(<GitHubPanel onClose={() => {}} />); await flush();
    const TOKEN = 'github_pat_CANARY123456';
    expect((m.host.querySelector('[aria-label="GitHub token"]') as HTMLInputElement).type).toBe('password');
    type(m.host, 'GitHub token', TOKEN);
    await click(m.host, /^Connect$/);
    expect(api.github.saveToken).toHaveBeenCalledWith(TOKEN);
    expect(document.body.innerHTML).not.toContain(TOKEN);
    expect(m.host.querySelector('[aria-label="GitHub token"]')).toBeNull(); // connected: the box is gone
    expect(m.host.textContent).toMatch(/Connected/);
    m.unmount();
  });
  it('a failed save does not leave the token in the page', async () => {
    const api = setup(); api.github.saveToken = vi.fn(() => Promise.resolve({ ok: false as const, error: { message: 'HTTP 401 Bad credentials' } })) as never;
    const m = mount(<GitHubPanel onClose={() => {}} />); await flush();
    type(m.host, 'GitHub token', 'github_pat_CANARY999');
    await click(m.host, /^Connect$/);
    expect(document.body.innerHTML).not.toContain('CANARY999');
    expect((m.host.querySelector('[aria-label="GitHub token"]') as HTMLInputElement).value).toBe('');
    expect(m.host.textContent).toMatch(/did not accept the token/);
    m.unmount();
  });
  it('shows the session-only warning when the OS keychain is missing', async () => {
    setup({ github: { status: vi.fn(() => ok({ connected: true, storage: 'session-only', warning: 'kept in memory for this session only' })), saveToken: vi.fn(), clearToken: vi.fn() } });
    const m = mount(<GitHubPanel onClose={() => {}} />); await flush();
    expect(m.host.querySelector('[role="alert"]')!.textContent).toMatch(/memory for this session only/);
    m.unmount();
  });
  it('disconnect calls clearToken', async () => {
    const api = setup({ github: { status: vi.fn(() => ok({ connected: true, storage: 'os-keychain' })), saveToken: vi.fn(), clearToken: vi.fn(() => ok({ connected: false, storage: 'os-keychain' })) } });
    const m = mount(<GitHubPanel onClose={() => {}} />); await flush();
    await click(m.host, /Disconnect/);
    expect(api.github.clearToken).toHaveBeenCalled(); expect(m.host.textContent).toMatch(/Not connected/);
    m.unmount();
  });
  it('choosing a folder never sends a path, and loads status and branches', async () => {
    const api = setup(); const m = mount(<GitHubPanel onClose={() => {}} />); await flush();
    await click(m.host, /Choose folder/);
    expect(api.folder.pick).toHaveBeenCalledWith();
    expect(api.vcs.status).toHaveBeenCalledWith({ rootId: 'r1' });
    expect(m.host.textContent).toContain('my-circuit'); expect(m.host.textContent).toContain('a.ino'); expect(m.host.textContent).toMatch(/Changed/);
    m.unmount();
  });
  it('a cancelled folder pick does nothing', async () => {
    const api = setup({ folder: { pick: vi.fn(() => ok(null)) } }); const m = mount(<GitHubPanel onClose={() => {}} />); await flush();
    await click(m.host, /Choose folder/);
    expect(api.vcs.status).not.toHaveBeenCalled(); expect(m.host.textContent).not.toMatch(/Your changes/);
    m.unmount();
  });
  it('clone checks the link first, then sends it with the picked rootId', async () => {
    const api = setup(); const m = mount(<GitHubPanel onClose={() => {}} />); await flush();
    await click(m.host, /Choose folder/);
    type(m.host, 'Repository link', 'http://evil.example/x/y');
    await click(m.host, /^Copy$/);
    expect(api.vcs.clone).not.toHaveBeenCalled(); expect(m.host.textContent).toMatch(/https:\/\/github.com\/name\/repository/);
    type(m.host, 'Repository link', 'https://github.com/me/circuit');
    await click(m.host, /^Copy$/);
    expect(api.vcs.clone).toHaveBeenCalledWith({ rootId: 'r1', url: 'https://github.com/me/circuit' });
    m.unmount();
  });
  it('commit needs message, name and email, then sends them', async () => {
    const api = setup(); const m = mount(<GitHubPanel onClose={() => {}} />); await flush();
    await click(m.host, /Choose folder/);
    await click(m.host, /Save changes/);
    expect(api.vcs.commit).not.toHaveBeenCalled();
    type(m.host, 'Commit message', 'fix wiring'); type(m.host, 'Your name', 'Ahmed'); type(m.host, 'Your email', 'a@b.co');
    await click(m.host, /Save changes/);
    expect(api.vcs.commit).toHaveBeenCalledWith({ rootId: 'r1', message: 'fix wiring', name: 'Ahmed', email: 'a@b.co' });
    m.unmount();
  });
  it('shows a file diff and hides it again', async () => {
    const api = setup(); const m = mount(<GitHubPanel onClose={() => {}} />); await flush();
    await click(m.host, /Choose folder/); await click(m.host, /See changes/);
    expect(api.vcs.diff).toHaveBeenCalledWith({ rootId: 'r1', path: 'a.ino' });
    expect(m.host.querySelector('[aria-label="File changes"]')!.textContent).toContain('old');
    await click(m.host, /^Hide$/); expect(m.host.querySelector('[aria-label="File changes"]')).toBeNull();
    m.unmount();
  });
  it('pull conflict lists the files and says nothing was changed; push has no force option', async () => {
    const api = setup(); api.vcs.pull = vi.fn(() => ok({ result: 'conflict', files: ['a.ino'] })) as never;
    const m = mount(<GitHubPanel onClose={() => {}} />); await flush();
    await click(m.host, /Choose folder/); await click(m.host, /Get latest/);
    expect(m.host.textContent).toMatch(/Nothing was changed.*a\.ino/);
    await click(m.host, /Send to GitHub/);
    expect(api.vcs.push).toHaveBeenCalledWith({ rootId: 'r1' });
    expect(m.host.textContent).not.toMatch(/force/i);
    m.unmount();
  });
  it('a refused push tells the person to get the latest first', async () => {
    const api = setup(); api.vcs.push = vi.fn(() => Promise.resolve({ ok: false as const, error: { message: 'push rejected: not a fast-forward' } })) as never;
    const m = mount(<GitHubPanel onClose={() => {}} />); await flush();
    await click(m.host, /Choose folder/); await click(m.host, /Send to GitHub/);
    expect(m.host.textContent).toMatch(/Pull first|newer changes/);
    m.unmount();
  });
  it('switches and creates branches', async () => {
    const api = setup(); const m = mount(<GitHubPanel onClose={() => {}} />); await flush();
    await click(m.host, /Choose folder/);
    type(m.host, 'New branch name', 'feature-x'); await click(m.host, /New branch/);
    expect(api.vcs.checkout).toHaveBeenCalledWith({ rootId: 'r1', branch: 'feature-x', create: true });
    m.unmount();
  });
  it('works for Arabic: paths, token and links stay left-to-right and layout uses no left/right spacing', async () => {
    setup(); const m = mount(<div dir="rtl"><GitHubPanel onClose={() => {}} /></div>); await flush();
    await click(m.host, /Choose folder/);
    expect((m.host.querySelector('[aria-label="GitHub token"]') as HTMLInputElement | null)?.dir ?? 'ltr').toBe('ltr');
    expect((m.host.querySelector('[aria-label="Repository link"]') as HTMLInputElement).dir).toBe('ltr');
    expect(m.host.innerHTML).not.toMatch(/margin-left|margin-right|padding-left|padding-right|text-align: ?(left|right)/);
    m.unmount();
  });
  it('uses theme variables only, no fixed colours', () => {
    const src = require('node:fs').readFileSync('src/components/GitHubPanel.tsx', 'utf8') as string;
    expect(src.replace(/var\([^)]*\)/g, '')).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgb\(/);
  });
});

describe('helpers', () => {
  it('accepts only github.com repo links', () => {
    expect(isValidRepoUrl('https://github.com/a/b')).toBe(true);
    expect(isValidRepoUrl('https://github.com/a/b.git')).toBe(true);
    for (const bad of ['http://github.com/a/b', 'https://gitlab.com/a/b', 'https://github.com/a', 'git@github.com:a/b.git', 'https://github.com.evil.io/a/b']) expect(isValidRepoUrl(bad)).toBe(false);
  });
  it('friendlyError keeps unknown messages and softens known ones', () => {
    expect(friendlyError({ message: 'weird thing' })).toBe('weird thing');
    expect(friendlyError({ message: 'HTTP Error: 403' })).toMatch(/read and write Contents/);
  });
  it('with a workspace folder it uses that folder, offers no second picker, and tells the app when git changed files', async () => {
    const api = setup(); const changed = vi.fn();
    const m = mount(<GitHubPanel onClose={() => {}} workspace={{ rootId: 'ws1', name: 'blinker' }} onFilesChanged={changed} />); await flush();
    expect(api.folder.pick).not.toHaveBeenCalled();
    expect(api.vcs.status).toHaveBeenCalledWith({ rootId: 'ws1' });
    expect(m.host.textContent).toContain('blinker');
    await click(m.host, /get.*latest|pull|update/i);
    expect(api.vcs.pull).toHaveBeenCalledWith(expect.objectContaining({ rootId: 'ws1' }));
    expect(changed).toHaveBeenCalledTimes(1);
    m.unmount();
  });
});
