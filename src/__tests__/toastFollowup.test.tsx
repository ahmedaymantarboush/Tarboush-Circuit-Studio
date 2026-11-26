import React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { makeTT, describeError, switchToast } from '../services/toastStrings';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const h = vi.hoisted(() => ({
  commit: vi.fn(), push: vi.fn(), pull: vi.fn(), read: vi.fn(),
}));
vi.mock('../services/studioBackend', () => ({
  backendAvailable: async () => true,
  git: {
    auth: async () => ({ connected: true }), status: async () => ({ isRepo: true, branch: 'main', changes: [], ahead: 0 }),
    commit: h.commit, push: h.push, pull: h.pull, clone: vi.fn(), setToken: vi.fn(), deviceStart: vi.fn(), devicePoll: vi.fn(),
  },
  folders: { list: async () => [{ folder: 'p1', hasProject: true, isRepo: true }], read: h.read, save: async () => ({}) },
}));
import { OpenProjectModal } from '../components/OpenProjectModal';

afterEach(() => { document.body.innerHTML = ''; vi.clearAllMocks(); });

async function mountModal(lang: string) {
  const onToast = vi.fn(); const onOpen = vi.fn();
  const host = document.createElement('div'); document.body.appendChild(host);
  await act(async () => {
    createRoot(host).render(<OpenProjectModal getProjectJson={() => ({})} projectName="x" link={null} initialTab="git" onOpen={onOpen} onLinkChange={() => {}} onToast={onToast} onClose={() => {}} tt={makeTT(lang)} />);
    await new Promise((r) => setTimeout(r, 30));
  });
  return { onToast, onOpen };
}
const press = async (re: RegExp) => {
  const b = [...document.querySelectorAll('button')].find((x) => re.test(x.textContent ?? '') || re.test(x.getAttribute('title') ?? ''))!;
  await act(async () => { b.click(); await new Promise((r) => setTimeout(r, 30)); });
};

describe('Open-project dialog wiring', () => {
  for (const lang of ['EN', 'AR']) {
    it(`${lang}: committed and nothing-new say different things and carry the folder name`, async () => {
      const tt = makeTT(lang);
      h.push.mockResolvedValue({ pushed: true }); h.commit.mockResolvedValueOnce({ committed: true }).mockResolvedValueOnce({ committed: false });
      const { onToast } = await mountModal(lang);
      await press(/commit/i);
      await press(/commit/i);
      expect(onToast.mock.calls[0][0]).toBe(tt('committedPushed', 'p1'));
      expect(onToast.mock.calls[1][0]).toBe(tt('nothingNewPushed', 'p1'));
      expect(onToast.mock.calls[0][0]).not.toBe(onToast.mock.calls[1][0]);
    });
    it(`${lang}: pull toast carries the folder name`, async () => {
      h.pull.mockResolvedValue({ pulled: true });
      const { onToast } = await mountModal(lang);
      await press(/^Pull$/);
      expect(onToast).toHaveBeenCalledWith(makeTT(lang)('pulledRepo', 'p1'));
    });
  }
  it('opening a repo folder hands the app a key plus the folder name', async () => {
    h.read.mockResolvedValue({ name: 'p1', boards: [], components: [], wires: [] });
    const { onOpen } = await mountModal('EN');
    await press(/Open/);
    expect(onOpen).toHaveBeenCalled();
    expect(onOpen.mock.calls[0][2]).toEqual({ key: 'opened', args: ['p1'] });
  });
});

describe('module switch toast', () => {
  it('one dropped wire uses the singular sentence, several use the plural with the count and pins', () => {
    const tt = makeTT('EN');
    expect(switchToast(tt, 'Bar', [])).toBeNull();
    expect(switchToast(tt, 'Bar', [{ pinId: 'AD0' }])).toBe(tt('switchedDroppedOne', 'Bar', 'AD0'));
    const two = switchToast(tt, 'Bar', [{ pinId: 'AD0' }, { pinId: 'XDA' }, { pinId: 'XDA' }])!;
    expect(two).toBe(tt('switchedDropped', 'Bar', 3, 'AD0, XDA'));
  });
});

describe('error classes', () => {
  const cases: Array<[string, string]> = [
    ['getaddrinfo ENOTFOUND github.com', 'errOffline'], ['TypeError: Failed to fetch', 'errOffline'], ['connect ECONNREFUSED 127.0.0.1:3000', 'errOffline'],
    ['remote: Invalid username or password. HTTP 401', 'errAuth'], ['Bad credentials', 'errAuth'],
    ['HTTP 403 Forbidden: rate limit exceeded', 'errRateLimit'], ['HTTP 429 Too Many Requests', 'errRateLimit'], ['status 429', 'errRateLimit'],
    ['fatal: unable to access: Could not resolve host: github.com', 'errOffline'],
    ['git: object 3f401a9 missing', 'errGeneric'], ['ENOENT: no such file, open /p/proj-429/a', 'errGeneric'], ['remote rejected (protected branch)', 'errGeneric'], ['HTTP 4031 odd', 'errGeneric'],
    ['fatal: could not read from remote: Permission denied (publickey).', 'errForbidden'], ['error: failed to push, fetch first', 'errConflict'],
    ['HTTP 403 Forbidden', 'errForbidden'], ['Permission denied (publickey)', 'errForbidden'],
    ['! [rejected] main -> main (non-fast-forward)', 'errConflict'], ['CONFLICT (content): Merge conflict in a.c', 'errConflict'],
    ['something odd', 'errGeneric'],
  ];
  for (const lang of ['EN', 'AR']) for (const [raw, key] of cases) {
    it(`${lang}: "${raw}" -> ${key}`, () => {
      const spy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const tt = makeTT(lang);
      const out = describeError(new Error(raw), tt);
      expect(out).toBe(tt(key as never));
      if (lang === 'AR') expect(out.replace(/GitHub/g, '')).not.toMatch(/[A-Za-z]{4,}/);
      spy.mockRestore();
    });
  }
});

describe('App wiring that is hard to reach in jsdom', () => {
  const app = readFileSync('src/App.tsx', 'utf8');
  it('folder diagnostics are appended to the notices panel', () => {
    expect(app).toMatch(/onProjectLoaded: \(p, notice, diag\) => \{[^}]*setOpenNotices\(\(prev\) => \[\.\.\.prev, \.\.\.diag\]\)/);
  });
  it('the module switch toast goes through switchToast', () => {
    expect(app).toMatch(/switchToast\(tt,/);
  });
});
