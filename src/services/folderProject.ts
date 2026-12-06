// A project folder is a folder with one file, `project.tcs`, at its root: the same JSON the app already exports.
// This module opens and saves it through any FolderBackend (desktop, File System Access, read-only web).
// See docs/FOLDER-PROJECT.md for the format and the rules below.
import type { TcsFile, TcsProject } from '../types/circuit';
import { normalizeTcsProject, projectVersionRefusal } from './exportService';
import { checkRelPath, type FolderBackend } from './folderBackend';
import { entryExists } from './folderTree';

export const PROJECT_FILE = 'project.tcs';

/** What we know about the file on disk, so a later save can tell whether someone else changed it (a git pull, an editor). */
export interface FolderProjectState {
  /** Hash of the file text as we last read or wrote it. null when the file did not exist. */
  hash: string | null;
  /** Hash of the canonical content without `exportedAt`; equal means nothing changed. */
  contentHash: string | null;
  exportedAt: string;
  /** Source files the app knows: relative path -> hash of the text as last read or written. */
  files: Record<string, string>;
}

export type ConflictReason = 'changed-on-disk' | 'appeared-on-disk' | 'removed-on-disk';

export type OpenResult =
  | { status: 'opened'; project: TcsProject; diagnostics: string[]; state: FolderProjectState }
  | { status: 'no-project' }
  | { status: 'invalid'; message: string };

export type SaveResult =
  | { status: 'saved'; project: TcsProject; state: FolderProjectState }
  | { status: 'unchanged'; state: FolderProjectState }
  | { status: 'conflict'; reason: ConflictReason; conflicts: Array<{ path: string; reason: ConflictReason }> }
  | { status: 'read-only' }
  | { status: 'error'; message: string };

// FNV-1a 64-bit-ish (two 32-bit lanes). For change detection only, not security.
export function textHash(s: string): string {
  let h1 = 0x811c9dc5 | 0; let h2 = 0x1b873593 | 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 16777619); h2 = Math.imul(h2 ^ c, 2246822519); h2 ^= h1 >>> 13;
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}:${s.length}`;
}

const TOP_ORDER = ['format', 'version', 'exportedAt', 'name', 'boards', 'fileGroups', 'components', 'wires', 'activeBoardId'];
function sortDeep(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(sortDeep);
  if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v as object).sort().map((k) => [k, sortDeep((v as Record<string, unknown>)[k])]));
  return v;
}

/** Canonical text: fixed top-level order, nested keys sorted, 2 spaces, trailing newline. `hostDevices` (the user's chosen camera, microphone, speaker) is saved with the project. */
export function serializeFolderProject(project: TcsProject, exportedAt: string): string {
  const withTime = { ...project, fileGroups: {}, exportedAt } as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const k of TOP_ORDER) if (k in withTime && withTime[k] !== undefined) out[k] = sortDeep(withTime[k]);
  for (const k of Object.keys(withTime).filter((k) => !TOP_ORDER.includes(k)).sort()) if (withTime[k] !== undefined) out[k] = sortDeep(withTime[k]);
  return JSON.stringify(out, null, 2) + '\n';
}
const contentHashOf = (project: TcsProject) => textHash(serializeFolderProject({ ...project, fileGroups: {} }, ''));

async function fileExists(b: FolderBackend): Promise<boolean> {
  return (await b.list('')).some((e) => !e.dir && e.name === PROJECT_FILE);
}

/** Where a group's files live when project.tcs does not say: `src` for a single group, else `src/<group id>`. */
export function defaultSourceDir(groupIds: string[], id: string): string {
  if (groupIds.length <= 1) return 'src';
  const safe = id.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^\.+/, '').slice(0, 64) || 'group';
  return `src/${safe}`;
}
const isText = (t: string) => !t.includes('\0');

export async function openFolderProject(b: FolderBackend): Promise<OpenResult> {
  if (!(await fileExists(b))) return { status: 'no-project' };
  let text: string;
  try { text = await b.read(PROJECT_FILE); } catch (e) { return { status: 'invalid', message: e instanceof Error ? e.message : 'Could not read project.tcs.' }; }
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return { status: 'invalid', message: 'project.tcs is not valid JSON.' }; }
  if (!raw || typeof raw !== 'object' || (raw as { format?: unknown }).format !== 'tarboush-project') return { status: 'invalid', message: 'project.tcs is not a Tarboush Circuit Studio project.' };
  const tooNew = projectVersionRefusal(raw);
  if (tooNew) return { status: 'invalid', message: `project.tcs was not opened: ${tooNew}.` };
  try {
    const { project, diagnostics } = normalizeTcsProject(raw);
    // The folder is the truth for sources: each group's files are the real files in its folder.
    const files: Record<string, string> = {};
    for (const [id, dir] of Object.entries(project.sourceDirs ?? {})) {
      let entries: Array<{ name: string; dir: boolean }> = [];
      try { entries = await b.list(dir); } catch { diagnostics.push(`Source folder "${dir}" for "${id}" was not found.`); continue; }
      const group: TcsFile[] = [];
      for (const e of entries.filter((x) => !x.dir).sort((x, y) => (x.name < y.name ? -1 : 1))) {
        const rel = `${dir}/${e.name}`;
        try { const t = await b.read(rel); if (!isText(t)) continue; group.push({ name: e.name, content: t }); files[rel] = textHash(t); }
        catch { diagnostics.push(`Skipped "${rel}": it could not be read.`); }
      }
      project.fileGroups[id] = group;
    }
    return { status: 'opened', project, diagnostics, state: { hash: textHash(text), contentHash: contentHashOf(project), exportedAt: project.exportedAt, files } };
  } catch (e) { return { status: 'invalid', message: e instanceof Error ? e.message : 'project.tcs could not be read.' }; }
}

/** The state to use for a folder that has no project.tcs yet. */
export const emptyFolderState = (): FolderProjectState => ({ hash: null, contentHash: null, exportedAt: '', files: {} });

/**
 * Saves the project into the folder: circuit to project.tcs, each source file to its real path, only what changed.
 * Never overwrites a change made outside the app: any conflicting path means nothing at all is written and the
 * result lists the paths (pass `force` only after the user chose to keep their version).
 * Files removed in the app are NOT deleted on disk here; deleting is an explicit tree action.
 */
export async function saveFolderProject(b: FolderBackend, project: TcsProject, state: FolderProjectState, opts: { force?: boolean; now?: () => string } = {}): Promise<SaveResult> {
  if (!b.writable) return { status: 'read-only' };
  try {
    const ids = Object.keys(project.fileGroups ?? {});
    const sourceDirs: Record<string, string> = { ...(project.sourceDirs ?? {}) };
    for (const id of ids) sourceDirs[id] ??= defaultSourceDir(ids, id);
    const out: TcsProject = { ...project, sourceDirs, fileGroups: {} };
    const contentHash = contentHashOf(out);

    const sources: Array<{ rel: string; text: string }> = [];
    for (const id of ids) for (const f of project.fileGroups[id]) {
      const rel = checkRelPath(`${sourceDirs[id]}/${f.name}`).join('/');
      if (state.files[rel] !== textHash(f.content)) sources.push({ rel, text: f.content });
    }
    const exists = await fileExists(b);
    const projectChanged = !exists || state.hash === null || state.contentHash !== contentHash;
    if (!projectChanged && sources.length === 0) return { status: 'unchanged', state };

    const conflicts: Array<{ path: string; reason: ConflictReason }> = [];
    if (!opts.force) {
      if (projectChanged) {
        if (state.hash === null && exists) conflicts.push({ path: PROJECT_FILE, reason: 'appeared-on-disk' });
        else if (state.hash !== null && !exists) conflicts.push({ path: PROJECT_FILE, reason: 'removed-on-disk' });
        else if (state.hash !== null && textHash(await b.read(PROJECT_FILE)) !== state.hash) conflicts.push({ path: PROJECT_FILE, reason: 'changed-on-disk' });
      }
      for (const s of sources) {
        const there = await entryExists(b, s.rel); const last = state.files[s.rel] ?? null;
        if (last === null && there) conflicts.push({ path: s.rel, reason: 'appeared-on-disk' });
        else if (last !== null && !there) conflicts.push({ path: s.rel, reason: 'removed-on-disk' });
        else if (last !== null && textHash(await b.read(s.rel)) !== last) conflicts.push({ path: s.rel, reason: 'changed-on-disk' });
      }
    }
    if (conflicts.length) return { status: 'conflict', reason: conflicts[0].reason, conflicts };

    const files = { ...state.files };
    for (const s of sources) { await b.write(s.rel, s.text); files[s.rel] = textHash(s.text); }
    let { hash, exportedAt } = state;
    if (projectChanged) {
      exportedAt = (opts.now ?? (() => new Date().toISOString()))();
      const text = serializeFolderProject(out, exportedAt);
      await b.write(PROJECT_FILE, text); hash = textHash(text);
    }
    return { status: 'saved', project: { ...project, sourceDirs }, state: { hash, contentHash, exportedAt, files } };
  } catch (e) { return { status: 'error', message: e instanceof Error ? e.message : 'Could not save the project.' }; }
}

/** The folder each file group saves to (project.tcs `sourceDirs`, else the default). */
export function resolveSourceDirs(project: TcsProject): Record<string, string> {
  const ids = Object.keys(project.fileGroups ?? {});
  const dirs: Record<string, string> = { ...(project.sourceDirs ?? {}) };
  for (const id of ids) dirs[id] ??= defaultSourceDir(ids, id);
  return dirs;
}

/** True when saving now would write something (no disk access; compares with what was last read or written). */
export function folderProjectDirty(project: TcsProject, state: FolderProjectState): boolean {
  const dirs = resolveSourceDirs(project);
  if (state.hash === null || state.contentHash !== contentHashOf({ ...project, sourceDirs: dirs })) return true;
  for (const id of Object.keys(project.fileGroups ?? {})) for (const f of project.fileGroups[id]) {
    let rel: string; try { rel = checkRelPath(`${dirs[id]}/${f.name}`).join('/'); } catch { return true; }
    if (state.files[rel] !== textHash(f.content)) return true;
  }
  return false;
}
