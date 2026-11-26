// The project folder as app state: one hook, one place. The UI (Frontend) only calls this; it never touches the backend.
// The folder on disk is the truth. project.tcs holds the circuit, source files are real files (see docs/FOLDER-PROJECT.md).
import type { ToastNotice } from '../services/toastStrings';
import { useCallback, useMemo, useRef, useState } from 'react';
import type { TcsProject } from '../types/circuit';
import { getFolderBackend, type FolderBackend, type FolderKind } from '../services/folderBackend';
import { emptyFolderState, folderProjectDirty, openFolderProject, resolveSourceDirs, saveFolderProject, textHash, type ConflictReason, type FolderProjectState } from '../services/folderProject';
import { createDir, createFile, deleteEntry, listTree, readFileWithHash, renameEntry, saveFileChecked, type EntryResult, type TreeNode } from '../services/folderTree';

export type WorkspaceStatus = 'closed' | 'no-project' | 'ready' | 'error';
export interface WorkspaceConflict { paths: Array<{ path: string; reason: ConflictReason }>; scope: 'project' | 'file' }
export interface OpenBuffer { path: string; text: string; hash: string; dirty: boolean; /** Part of a board's code: edits go to the project, not a separate buffer. */ source: { groupId: string; name: string } | null }

export interface UseFolderWorkspaceOptions {
  /** The app's current project (read every render). */
  project: TcsProject;
  /** A project was read from the folder: replace the app's project with it. `notice` is a short line for a toast (diagnostics). */
  onProjectLoaded: (project: TcsProject, notice: ToastNotice, diagnostics: string[]) => void;
  /** Updates the app's project (used for edits to source files and to record `sourceDirs` after a save). */
  onProjectChange: (update: (p: TcsProject) => TcsProject) => void;
  /** Tests inject a backend; the app uses the platform default. */
  backend?: FolderBackend;
  /** Tests inject the backend used by saveProjectCopy; the app uses the platform default. */
  copyBackend?: () => FolderBackend;
}

export function useFolderWorkspace(opts: UseFolderWorkspaceOptions) {
  const { project } = opts;
  const o = useRef(opts); o.current = opts;
  const backendRef = useRef<FolderBackend | null>(null);
  const [status, setStatus] = useState<WorkspaceStatus>('closed');
  const [name, setName] = useState('');
  const [message, setMessage] = useState('');
  const [diagnostics, setDiagnostics] = useState<string[]>([]);
  const [state, setState] = useState<FolderProjectState>(emptyFolderState());
  const stateRef = useRef(state); stateRef.current = state;
  const [tree, setTree] = useState<TreeNode[]>([]);
  const [truncated, setTruncated] = useState(false);
  const [buffers, setBuffers] = useState<Record<string, OpenBuffer>>({});
  const [active, setActive] = useState<string | null>(null);
  const [conflict, setConflict] = useState<WorkspaceConflict | null>(null);
  const [busy, setBusy] = useState(false);
  const [rev, setRev] = useState(0);
  const [diskChanged, setDiskChanged] = useState(false);

  const backend = () => backendRef.current;
  const fail = (e: unknown) => { setMessage(e instanceof Error ? e.message : 'The folder operation failed.'); };
  const guard = async <T,>(fn: () => Promise<T>): Promise<T | undefined> => { setBusy(true); try { return await fn(); } catch (e) { fail(e); return undefined; } finally { setBusy(false); } };

  const refreshTree = useCallback(async () => {
    const b = backendRef.current; if (!b) return;
    const t = await listTree(b); setTree(t.nodes); setTruncated(t.truncated); setRev((n) => n + 1);
  }, []);

  const sourceOf = useCallback((path: string): OpenBuffer['source'] => {
    const p = o.current.project; const dirs = resolveSourceDirs(p);
    for (const [id, dir] of Object.entries(dirs)) {
      if (path.startsWith(`${dir}/`) && !path.slice(dir.length + 1).includes('/') && (p.fileGroups[id] ?? []).some((f) => f.name === path.slice(dir.length + 1))) return { groupId: id, name: path.slice(dir.length + 1) };
    }
    return null;
  }, []);

  const load = useCallback(async () => {
    const b = backendRef.current!;
    const r = await openFolderProject(b);
    setConflict(null); setBuffers({}); setActive(null); setMessage(''); setDiskChanged(false);
    if (r.status === 'opened') {
      setState(r.state); setDiagnostics(r.diagnostics); setStatus('ready');
      o.current.onProjectLoaded(r.project, r.diagnostics.length ? { key: 'folderOpenedNotes', args: [r.diagnostics.length] } : { key: 'folderOpened' }, r.diagnostics);
    } else if (r.status === 'no-project') { setState(emptyFolderState()); setDiagnostics([]); setStatus('no-project'); }
    else { setStatus('error'); setMessage(r.message); }
    await refreshTree();
  }, [refreshTree]);

  /** Asks the user for a folder (native dialog or browser picker), then opens its project and tree. Call from a click. */
  const openFolder = useCallback(() => guard(async () => {
    const b = o.current.backend ?? getFolderBackend();
    if (b.kind === 'none') { setMessage(b.unavailableReason ?? 'Folders are not available here.'); return false; }
    const picked = await b.pick(); if (!picked) return false;
    backendRef.current = b; setName(picked.name); await load(); return true;
  }), [load]); // eslint-disable-line react-hooks/exhaustive-deps

  const closeFolder = useCallback(() => {
    backendRef.current = null; setStatus('closed'); setName(''); setTree([]); setBuffers({}); setActive(null); setConflict(null); setMessage(''); setState(emptyFolderState());
  }, []);

  /** Re-reads project.tcs and the tree from disk and replaces the app's project. The UI must ask first when `dirty` is true. */
  const reload = useCallback(() => guard(async () => { if (backendRef.current) await load(); }), [load]);

  /** Folder has no project.tcs yet: write the app's current project into it. */
  const save = useCallback((o2: { force?: boolean } = {}) => guard(async () => {
    const b = backendRef.current; if (!b) return undefined;
    const r = await saveFolderProject(b, o.current.project, stateRef.current, o2);
    if (r.status === 'saved') { setState(r.state); setConflict(null); setMessage(''); setStatus('ready'); o.current.onProjectChange((p) => ({ ...p, sourceDirs: r.project.sourceDirs })); await refreshTree(); }
    else if (r.status === 'unchanged') { setConflict(null); }
    else if (r.status === 'conflict') setConflict({ paths: r.conflicts, scope: 'project' });
    else if (r.status === 'read-only') setMessage('This browser can only read folders. Use Chrome, Edge or the desktop app to save.');
    else setMessage(r.message);
    return r.status;
  }), [refreshTree]);
  /** Git (pull, checkout, clone) changed files in the folder. Refreshes the tree and sets `diskChanged` so the UI can offer a reload. Never replaces the app's project by itself. */
  const markDiskChanged = useCallback(() => { setDiskChanged(true); void refreshTree(); }, [refreshTree]);
  /**
   * "Save as copy": asks the user for ANOTHER folder and writes the app's current project there (project.tcs plus source files).
   * The open folder, its files, the conflict and the app's project are left as they are. Never overwrites: a folder that already
   * has a project.tcs (including the open one) comes back as `conflict`. Call from a click (it opens the folder picker).
   */
  const saveProjectCopy = useCallback(async (): Promise<{ status: 'saved'; name: string } | { status: 'cancelled' } | { status: 'read-only' } | { status: 'conflict'; paths: Array<{ path: string; reason: ConflictReason }> } | { status: 'error'; message: string }> => {
    setBusy(true);
    try {
      const target = o.current.copyBackend?.() ?? getFolderBackend();
      if (target.kind === 'none') return { status: 'error', message: target.unavailableReason ?? 'Folders are not available here.' };
      if (!target.writable) { setMessage('This browser can only read folders. Use Chrome, Edge or the desktop app to save a copy.'); return { status: 'read-only' }; }
      const picked = await target.pick(); if (!picked) return { status: 'cancelled' };
      const r = await saveFolderProject(target, o.current.project, emptyFolderState());
      if (r.status === 'saved') return { status: 'saved', name: picked.name };
      if (r.status === 'conflict') return { status: 'conflict', paths: r.conflicts };
      if (r.status === 'read-only') return { status: 'read-only' };
      if (r.status === 'error') { setMessage(r.message); return { status: 'error', message: r.message }; }
      return { status: 'error', message: 'Nothing was saved.' };
    } catch (e) { const m = e instanceof Error ? e.message : 'Could not save the copy.'; setMessage(m); return { status: 'error', message: m }; }
    finally { setBusy(false); }
  }, []);
  const dismissConflict = useCallback(() => setConflict(null), []);

  // ── files in the tree ──
  const openFile = useCallback((path: string) => guard(async () => {
    const b = backendRef.current; if (!b) return;
    const src = sourceOf(path);
    if (src) { setActive(path); setBuffers((m) => ({ ...m, [path]: { path, text: (o.current.project.fileGroups[src.groupId].find((f) => f.name === src.name)?.content ?? ''), hash: '', dirty: false, source: src } })); return; }
    const { text, hash } = await readFileWithHash(b, path);
    setBuffers((m) => ({ ...m, [path]: { path, text, hash, dirty: false, source: null } })); setActive(path);
  }), [sourceOf]);

  const editFile = useCallback((path: string, text: string) => {
    const src = sourceOf(path);
    if (src) { o.current.onProjectChange((p) => ({ ...p, fileGroups: { ...p.fileGroups, [src.groupId]: p.fileGroups[src.groupId].map((f) => (f.name === src.name ? { ...f, content: text } : f)) } })); return; }
    setBuffers((m) => (m[path] ? { ...m, [path]: { ...m[path], text, dirty: true } } : m));
  }, [sourceOf]);

  /** Saves one non-source file in place. Source files are saved by `save()` together with project.tcs. */
  const saveFile = useCallback((path: string, f: { force?: boolean } = {}) => guard(async () => {
    const b = backendRef.current; const buf = buffers[path]; if (!b || !buf) return undefined;
    if (buf.source) return save(f);
    const r = await saveFileChecked(b, path, buf.text, buf.hash, f);
    if (r.status === 'saved' || r.status === 'unchanged') { setBuffers((m) => ({ ...m, [path]: { ...m[path], hash: r.hash, dirty: false } })); setConflict(null); }
    else if (r.status === 'conflict') setConflict({ scope: 'file', paths: [{ path, reason: r.reason }] });
    else if (r.status === 'read-only') setMessage('This browser can only read folders. Use Chrome, Edge or the desktop app to save.');
    else if (r.status === 'error') setMessage(r.message);
    return r.status;
  }), [buffers, save]);

  /** Throws away the buffer and reads the file from disk again (the "Reload from disk" choice for one file). */
  const reloadFile = useCallback((path: string) => guard(async () => {
    const b = backendRef.current; if (!b) return;
    const { text, hash } = await readFileWithHash(b, path);
    setBuffers((m) => ({ ...m, [path]: { path, text, hash, dirty: false, source: null } })); setConflict(null);
  }), []);

  const closeFile = useCallback((path: string) => { setBuffers((m) => { const { [path]: _x, ...rest } = m; return rest; }); setActive((a) => (a === path ? null : a)); }, []);

  const entryOp = useCallback(async (fn: (b: FolderBackend) => Promise<EntryResult>): Promise<EntryResult> => {
    const b = backendRef.current; if (!b) return { status: 'error', message: 'No folder is open.' };
    setBusy(true);
    try { const r = await fn(b); if (r.status === 'error') setMessage(r.message); else if (r.status === 'read-only') setMessage('This browser can only read folders. Use Chrome, Edge or the desktop app to change files.'); await refreshTree(); return r; }
    finally { setBusy(false); }
  }, [refreshTree]);
  const under = (path: string, root: string) => path === root || path.startsWith(`${root}/`);
  const dropBuffers = (root: string) => { setBuffers((m) => Object.fromEntries(Object.entries(m).filter(([k]) => !under(k, root)))); setActive((a) => (a && under(a, root) ? null : a)); };

  const newFile = useCallback((path: string, text = '') => entryOp((b) => createFile(b, path, text)), [entryOp]);
  const newFolder = useCallback((path: string) => entryOp((b) => createDir(b, path)), [entryOp]);
  const rename = useCallback(async (from: string, to: string) => { const r = await entryOp((b) => renameEntry(b, from, to)); if (r.status === 'done') dropBuffers(from); return r; }, [entryOp]);
  /** The UI must ask the user first. Deleting a folder deletes everything in it. */
  const remove = useCallback(async (path: string) => { const r = await entryOp((b) => deleteEntry(b, path)); if (r.status === 'done') dropBuffers(path); return r; }, [entryOp]);

  const dirty = useMemo(() => status === 'ready' && folderProjectDirty(project, state), [status, project, state]);
  const dirtyFiles = useMemo(() => Object.values(buffers).filter((b) => b.dirty && !b.source).map((b) => b.path), [buffers]);
  const b = backendRef.current;
  return {
    status, name, message, diagnostics, busy, conflict, tree, truncated, treeRevision: rev,
    kind: (b?.kind ?? 'none') as FolderKind, writable: !!b?.writable,
    /** Desktop only. Pass this to the git panel so it works on the same folder. */
    rootId: b?.rootId ?? null,
    /** The project (circuit or source) has unsaved changes compared with the folder. */
    diskChanged, markDiskChanged, dirty, dirtyFiles, buffers, activeFile: active, setActiveFile: setActive,
    openFolder, closeFolder, reload, save, saveProjectCopy, dismissConflict,
    openFile, editFile, saveFile, reloadFile, closeFile, newFile, newFolder, rename, remove, refreshTree, sourceOf,
  };
}
export type FolderWorkspace = ReturnType<typeof useFolderWorkspace>;
export { textHash };
