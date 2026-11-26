import React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { FolderTreePanel } from '../components/FolderTreePanel';
import { FEN, FAR, makeFT } from '../services/folderStrings';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });
const TREE = [
  { name: 'src', path: 'src', dir: true, children: [{ name: 'main.ino', path: 'src/main.ino', dir: false }] },
  { name: 'docs', path: 'docs', dir: true, children: [] },
  { name: 'notes.txt', path: 'notes.txt', dir: false },
  { name: 'project.tcs', path: 'project.tcs', dir: false },
];
function fakeWs(over: Record<string, unknown> = {}) {
  const ok = () => Promise.resolve({ status: 'done' });
  return {
    status: 'ready', name: 'my-circuit', message: '', diagnostics: [], busy: false, conflict: null, tree: TREE, truncated: false, treeRevision: 1,
    kind: 'desktop', writable: true, rootId: 'r1', diskChanged: false, dirty: false, dirtyFiles: [], buffers: {}, activeFile: null,
    markDiskChanged: vi.fn(), setActiveFile: vi.fn(), openFolder: vi.fn(async () => true), closeFolder: vi.fn(), reload: vi.fn(async () => {}), save: vi.fn(async () => 'saved'), dismissConflict: vi.fn(),
    saveProjectCopy: vi.fn(async () => ({ status: 'saved', name: 'backup' })),
    openFile: vi.fn(async () => {}), editFile: vi.fn(), saveFile: vi.fn(async () => 'saved'), reloadFile: vi.fn(async () => {}), closeFile: vi.fn(),
    newFile: vi.fn(ok), newFolder: vi.fn(ok), rename: vi.fn(ok), remove: vi.fn(ok), refreshTree: vi.fn(async () => {}), sourceOf: vi.fn(() => null),
    ...over,
  };
}
function mount(ws: ReturnType<typeof fakeWs>, extra: Record<string, unknown> = {}) {
  const host = document.createElement('div'); document.body.appendChild(host);
  const root = createRoot(host);
  act(() => root.render(<FolderTreePanel ws={ws as never} onClose={() => {}} {...extra} />));
  return { host, rerender: (w: ReturnType<typeof fakeWs>) => act(() => root.render(<FolderTreePanel ws={w as never} onClose={() => {}} {...extra} />)) };
}
const btn = (h: HTMLElement, re: RegExp) => [...h.querySelectorAll('button')].find((x) => re.test(x.textContent ?? '') || re.test(x.getAttribute('aria-label') ?? ''))!;
const click = async (h: HTMLElement, re: RegExp) => { await act(async () => { btn(h, re).click(); }); await flush(); };
function type(h: HTMLElement, label: string | RegExp, v: string) {
  const el = [...h.querySelectorAll('input,textarea')].find((x) => (typeof label === 'string' ? x.getAttribute('aria-label') === label : label.test(x.getAttribute('aria-label') ?? ''))) as HTMLInputElement | HTMLTextAreaElement;
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  act(() => { Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); });
}
afterEach(() => { document.body.innerHTML = ''; delete (window as unknown as { tarboushDesktop?: unknown }).tarboushDesktop; });

describe('tree', () => {
  it('shows folders as folders and files as files, in real places, expandable', async () => {
    const h = mount(fakeWs()).host; await flush();
    const items = [...h.querySelectorAll('[role="treeitem"]')];
    expect(items.map((i) => i.textContent)).toEqual(expect.arrayContaining([expect.stringContaining('src'), expect.stringContaining('docs'), expect.stringContaining('notes.txt'), expect.stringContaining('project.tcs')]));
    expect(h.querySelector('[data-path="src"]')!.getAttribute('data-kind')).toBe('folder');
    expect(h.querySelector('[data-path="notes.txt"]')!.getAttribute('data-kind')).toBe('file');
    expect(h.querySelector('[data-path="src/main.ino"]')).toBeNull(); // collapsed
    await click(h, /^src$/);
    expect(h.querySelector('[data-path="src/main.ino"]')!.getAttribute('data-kind')).toBe('file');
  });
  it('folders first as given; truncated and empty notices', async () => {
    const h = mount(fakeWs({ truncated: true })).host; await flush();
    expect(h.textContent).toContain(FEN.truncated);
    const e = mount(fakeWs({ tree: [] })).host; await flush();
    expect(e.textContent).toContain(FEN.empty);
  });
  it('closed workspace shows the open button and calls openFolder', async () => {
    const ws = fakeWs({ status: 'closed', tree: [], kind: 'none', writable: false });
    const h = mount(ws).host; await flush();
    expect(h.textContent).toContain(FEN.noFolder);
    await click(h, /Open folder/); expect(ws.openFolder).toHaveBeenCalled();
  });
  it('clicking a file opens it, and edits go to editFile', async () => {
    const ws = fakeWs(); const m = mount(ws); await flush();
    await click(m.host, /^notes\.txt$/);
    expect(ws.openFile).toHaveBeenCalledWith('notes.txt');
    const ws2 = fakeWs({ activeFile: 'notes.txt', buffers: { 'notes.txt': { path: 'notes.txt', text: 'hello', hash: 'h', dirty: false, source: null } } });
    const h2 = mount(ws2).host; await flush();
    type(h2, /Editing/, 'hello world');
    expect(ws2.editFile).toHaveBeenCalledWith('notes.txt', 'hello world');
  });
  it('Save file is shown for a dirty file and calls saveFile without force', async () => {
    const ws = fakeWs({ activeFile: 'notes.txt', dirtyFiles: ['notes.txt'], buffers: { 'notes.txt': { path: 'notes.txt', text: 'x', hash: 'h', dirty: true, source: null } } });
    const h = mount(ws).host; await flush();
    await click(h, /Save file/); expect(ws.saveFile).toHaveBeenCalledWith('notes.txt');
  });
});

describe('create, rename, delete', () => {
  it('new file asks for a name, creates it next to the chosen folder, and says when the name exists', async () => {
    const ws = fakeWs(); ws.newFile = vi.fn(async () => ({ status: 'exists' })) as never;
    const h = mount(ws).host; await flush();
    await click(h, /New file in src/); type(h, 'name', 'a.txt'); await click(h, /^Create$/);
    expect(ws.newFile).toHaveBeenCalledWith('src/a.txt');
    expect(h.textContent).toContain(FEN.exists);
    ws.newFile = vi.fn(async () => ({ status: 'done' })) as never;
    await click(h, /^Create$/);
    expect(h.querySelector('input[aria-label="name"]')).toBeNull();
  });
  it('new folder at the top uses just the name; names with slashes or dots-only are refused before calling', async () => {
    const ws = fakeWs(); const h = mount(ws).host; await flush();
    await click(h, /^New folder$/); type(h, 'name', '../x'); await click(h, /^Create$/);
    expect(ws.newFolder).not.toHaveBeenCalled();
    type(h, 'name', 'wiring'); await click(h, /^Create$/);
    expect(ws.newFolder).toHaveBeenCalledWith('wiring');
  });
  it('rename keeps the folder and changes the last part', async () => {
    const ws = fakeWs(); const h = mount(ws).host; await flush();
    await click(h, /Rename notes\.txt/); type(h, 'name', 'todo.txt'); await click(h, /^Rename$/);
    expect(ws.rename).toHaveBeenCalledWith('notes.txt', 'todo.txt');
  });
  it('delete asks first, names what goes, and only deletes on the explicit yes', async () => {
    const ws = fakeWs(); const h = mount(ws).host; await flush();
    await click(h, /Delete src$/);
    const d = h.querySelector('[role="alertdialog"]')!;
    expect(d.textContent).toContain('src'); expect(d.textContent).toContain('everything inside'); expect(d.textContent).toContain(FEN.deleteWarn);
    expect(ws.remove).not.toHaveBeenCalled();
    await click(h, /^Cancel$/); expect(ws.remove).not.toHaveBeenCalled(); expect(h.querySelector('[role="alertdialog"]')).toBeNull();
    await click(h, /Delete notes\.txt/); await click(h, /Yes, delete/);
    expect(ws.remove).toHaveBeenCalledWith('notes.txt');
  });
  it('project.tcs cannot be deleted or renamed from the tree', async () => {
    const h = mount(fakeWs()).host; await flush();
    expect(h.querySelector('[aria-label="Delete project.tcs"]')).toBeNull(); expect(h.querySelector('[aria-label="Rename project.tcs"]')).toBeNull();
  });
});

describe('read-only and web', () => {
  it('read-only backend: notice, no edit buttons, files still open', async () => {
    const ws = fakeWs({ writable: false, kind: 'web-readonly', rootId: null });
    const h = mount(ws).host; await flush();
    expect(h.textContent).toContain(FEN.readOnly);
    for (const re of [/New file/, /New folder/, /Delete /, /Rename /, /Save project/]) expect([...h.querySelectorAll('button')].some((b) => re.test(`${b.textContent} ${b.getAttribute('aria-label')}`))).toBe(false);
    await click(h, /^notes\.txt$/); expect(ws.openFile).toHaveBeenCalled();
  });
  it('read-only editor is not editable', async () => {
    const ws = fakeWs({ writable: false, kind: 'web-readonly', activeFile: 'notes.txt', buffers: { 'notes.txt': { path: 'notes.txt', text: 'x', hash: 'h', dirty: false, source: null } } });
    const h = mount(ws).host; await flush();
    expect((h.querySelector('textarea') as HTMLTextAreaElement).readOnly).toBe(true);
  });
});

describe('project state', () => {
  it('no-project offers Save project here', async () => {
    const ws = fakeWs({ status: 'no-project' }); const h = mount(ws).host; await flush();
    expect(h.textContent).toContain(FEN.noProject); await click(h, /Save project here/); expect(ws.save).toHaveBeenCalledWith();
  });
  it('dirty shows a notice and Save project (no force)', async () => {
    const ws = fakeWs({ dirty: true }); const h = mount(ws).host; await flush();
    expect(h.textContent).toContain(FEN.unsaved); await click(h, /^Save project$/); expect(ws.save).toHaveBeenCalledWith();
  });
  it('disk changed: reload asks first when there are unsaved changes, and not otherwise', async () => {
    const clean = fakeWs({ diskChanged: true }); let h = mount(clean).host; await flush();
    await click(h, /Reload from disk/); expect(clean.reload).toHaveBeenCalled();
    document.body.innerHTML = '';
    const d = fakeWs({ diskChanged: true, dirty: true }); h = mount(d).host; await flush();
    await click(h, /Reload from disk/); expect(d.reload).not.toHaveBeenCalled(); expect(h.textContent).toContain(FEN.reloadAsk);
    await click(h, /Yes, reload/); expect(d.reload).toHaveBeenCalled();
  });
  it('shows the workspace message in plain words', async () => {
    const h = mount(fakeWs({ message: 'Something odd' })).host; await flush();
    expect(h.querySelector('[role="status"]')!.textContent).toContain('Something odd');
  });
});

describe('conflict dialog', () => {
  const fileConflict = (reason: string) => fakeWs({ conflict: { scope: 'file', paths: [{ path: 'notes.txt', reason }] }, activeFile: 'notes.txt', buffers: { 'notes.txt': { path: 'notes.txt', text: 'MINE', hash: 'h', dirty: true, source: null } } });
  it('says what happened in plain words, and nothing was overwritten', async () => {
    for (const [r, w] of [['changed-on-disk', 'was changed outside'], ['appeared-on-disk', 'was created outside'], ['removed-on-disk', 'was deleted outside']]) {
      document.body.innerHTML = ''; const h = mount(fileConflict(r)).host; await flush();
      const d = h.querySelector('[role="alertdialog"][data-conflict]')!; expect(d.textContent).toContain('notes.txt'); expect(d.textContent).toContain(w); expect(d.textContent).toContain(FEN.cNothing);
    }
  });
  it('Reload from disk calls reloadFile for a file conflict', async () => {
    const ws = fileConflict('changed-on-disk'); const h = mount(ws).host; await flush();
    await click(h, /^Reload from disk$/); expect(ws.reloadFile).toHaveBeenCalledWith('notes.txt');
  });
  it('Reload from disk calls reload for a project conflict', async () => {
    const ws = fakeWs({ conflict: { scope: 'project', paths: [{ path: 'project.tcs', reason: 'changed-on-disk' }] } }); const h = mount(ws).host; await flush();
    await click(h, /^Reload from disk$/); expect(ws.reload).toHaveBeenCalled();
  });
  it('Save as copy writes my text next to the original under a free name, never overwriting', async () => {
    const ws = fileConflict('changed-on-disk'); ws.tree = [...TREE, { name: 'notes (copy).txt', path: 'notes (copy).txt', dir: false }] as never;
    const h = mount(ws).host; await flush();
    await click(h, /^Save as copy$/);
    expect(ws.newFile).toHaveBeenCalledWith('notes (copy 2).txt', 'MINE');
    expect(ws.dismissConflict).toHaveBeenCalled(); expect(ws.saveFile).not.toHaveBeenCalled();
  });
  it('Keep mine needs a clear second confirm, and then forces', async () => {
    const ws = fileConflict('changed-on-disk'); const h = mount(ws).host; await flush();
    await click(h, /^Keep mine$/);
    expect(ws.saveFile).not.toHaveBeenCalled(); expect(h.textContent).toContain(FEN.keepMineWarn);
    await click(h, /Yes, replace it/); expect(ws.saveFile).toHaveBeenCalledWith('notes.txt', { force: true });
  });
  it('Keep mine for a project conflict forces save()', async () => {
    const ws = fakeWs({ conflict: { scope: 'project', paths: [{ path: 'project.tcs', reason: 'changed-on-disk' }, { path: 'src/main.ino', reason: 'changed-on-disk' }] } });
    const h = mount(ws).host; await flush();
    expect(h.textContent).toContain('src/main.ino');
    await click(h, /^Keep mine$/); await click(h, /Yes, replace it/); expect(ws.save).toHaveBeenCalledWith({ force: true });
  });
  it('the default (focused first) button is never Keep mine, and a project conflict also offers Save as copy', async () => {
    const ws = fakeWs({ conflict: { scope: 'project', paths: [{ path: 'project.tcs', reason: 'changed-on-disk' }] } });
    const h = mount(ws).host; await flush();
    const first = h.querySelector('[data-conflict] button') as HTMLButtonElement; expect(first.textContent).toBe(FEN.reloadFromDisk);
    expect([...h.querySelectorAll('button')].some((b) => b.textContent === FEN.saveAsCopy)).toBe(true);
  });
});

describe('project conflict: save as copy', () => {
  const pc = (over: Record<string, unknown> = {}) => fakeWs({ conflict: { scope: 'project', paths: [{ path: 'project.tcs', reason: 'changed-on-disk' }] }, ...over });
  it('asks the hook to save the project into another folder, says where, and leaves the dialog open', async () => {
    const ws = pc(); const h = mount(ws).host; await flush();
    await click(h, /^Save as copy$/);
    expect(ws.saveProjectCopy).toHaveBeenCalledTimes(1);
    expect(h.querySelector('[role="status"]')!.textContent).toBe(FEN.copyFolderSaved.replace('{0}', 'backup'));
    expect(h.querySelector('[data-conflict]')).not.toBeNull(); // the person still chooses reload or keep mine
    expect(ws.save).not.toHaveBeenCalled(); expect(ws.reload).not.toHaveBeenCalled(); expect(ws.newFile).not.toHaveBeenCalled();
  });
  it('a cancelled folder pick says nothing and changes nothing', async () => {
    const ws = pc({ saveProjectCopy: vi.fn(async () => ({ status: 'cancelled' })) }); const h = mount(ws).host; await flush();
    await click(h, /^Save as copy$/);
    expect(h.querySelector('[role="status"]')).toBeNull(); expect(h.querySelector('[data-conflict]')).not.toBeNull();
  });
  it('a folder that already has a project is refused in plain words, nothing written', async () => {
    const ws = pc({ saveProjectCopy: vi.fn(async () => ({ status: 'conflict', paths: [{ path: 'project.tcs', reason: 'appeared-on-disk' }] })) }); const h = mount(ws).host; await flush();
    await click(h, /^Save as copy$/);
    expect(h.querySelector('[role="status"]')!.textContent).toBe(FEN.copyTaken);
  });
  it('errors and read-only come from the hook message, shown once', async () => {
    const ws = pc({ message: 'Could not save the copy.', saveProjectCopy: vi.fn(async () => ({ status: 'error', message: 'Could not save the copy.' })) }); const h = mount(ws).host; await flush();
    await click(h, /^Save as copy$/);
    expect(h.querySelectorAll('[role="status"]').length).toBe(1); expect(h.querySelector('[role="status"]')!.textContent).toBe('Could not save the copy.');
  });
  it('is disabled while busy, and Arabic words exist for the two new messages', async () => {
    const h = mount(pc({ busy: true })).host; await flush();
    expect((btn(h, /^Save as copy$/) as HTMLButtonElement).disabled).toBe(true);
    expect(FAR.copyFolderSaved).toMatch(/\{0\}/); expect(FAR.copyTaken).toMatch(/[\u0600-\u06FF]/);
  });
});

describe('git marks', () => {
  it('desktop: marks files and parent folders from vcs:status; none when there is no git', async () => {
    const ok = <T,>(data: T) => Promise.resolve({ ok: true as const, data });
    (window as unknown as { tarboushDesktop: unknown }).tarboushDesktop = { github: {}, folder: {}, vcs: { status: vi.fn(() => ok({ branch: 'main', files: [{ path: 'src/main.ino', state: 'modified' }, { path: 'notes.txt', state: 'untracked' }] })) } };
    const h = mount(fakeWs()).host; await flush(); await flush();
    expect(h.querySelector('[data-path="notes.txt"]')!.getAttribute('data-mark')).toBe('untracked');
    expect(h.querySelector('[data-path="src"]')!.getAttribute('data-mark')).toBe('contains-changes');
    expect(h.querySelector('[data-path="notes.txt"]')!.textContent).toContain(FEN.mNew);
    expect(h.querySelector('[data-path="docs"]')!.getAttribute('data-mark')).toBeNull();
  });
  it('web: no marks and no git call', async () => {
    const h = mount(fakeWs({ rootId: null, kind: 'web-fs' })).host; await flush();
    expect(h.querySelector('[data-mark]')).toBeNull();
  });
  it('a failed status call just shows no marks', async () => {
    (window as unknown as { tarboushDesktop: unknown }).tarboushDesktop = { github: {}, folder: {}, vcs: { status: vi.fn(() => Promise.resolve({ ok: false, error: { message: 'not a git repo' } })) } };
    const h = mount(fakeWs()).host; await flush(); expect(h.querySelector('[data-mark]')).toBeNull();
  });
});

describe('Arabic, RTL and theme', () => {
  it('AR has every key, placeholders match, Arabic letters in all', () => {
    expect(Object.keys(FAR).sort()).toEqual(Object.keys(FEN).sort());
    for (const k of Object.keys(FEN) as (keyof typeof FEN)[]) { expect(FAR[k], k).toMatch(/[\u0600-\u06FF]/); expect((FAR[k].match(/\{\d\}/g) ?? []).sort(), k).toEqual((FEN[k].match(/\{\d\}/g) ?? []).sort()); }
    expect(makeFT('FR')('close')).toBe('Close'); expect(makeFT('AR')('copySaved', 'x.txt')).toContain('x.txt');
  });
  it('panel renders Arabic and keeps paths left-to-right', async () => {
    const h = mount(fakeWs({ activeFile: 'notes.txt', buffers: { 'notes.txt': { path: 'notes.txt', text: 'x', hash: 'h', dirty: false, source: null } } }), { lang: 'AR' }).host; await flush();
    expect(h.textContent).toContain(FAR.title); expect(h.textContent).not.toContain('Project folder');
    const row = h.querySelector('[data-path="notes.txt"] [data-name]') as HTMLElement; expect(row.style.direction).toBe('ltr');
    expect((h.querySelector('textarea') as HTMLTextAreaElement).dir).toBe('ltr');
  });
  it('source uses theme variables and logical properties only', () => {
    const src = readFileSync('src/components/FolderTreePanel.tsx', 'utf8').replace(/var\([^)]*\)/g, '');
    expect(src).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgb\(/);
    expect(src).not.toMatch(/margin-?[lL]eft|margin-?[rR]ight|padding-?[lL]eft|padding-?[rR]ight|textAlign: ?'(left|right)'/);
  });
});
