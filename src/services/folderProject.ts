// A project folder is a folder with one file, `project.tcs`, at its root: the same JSON the app already exports.
// This module opens and saves it through any FolderBackend (desktop, File System Access, read-only web).
// See docs/FOLDER-PROJECT.md for the format and the rules below.
import type { TcsProject } from '../types/circuit';
import { normalizeTcsProject } from './exportService';
import type { FolderBackend } from './folderBackend';

export const PROJECT_FILE = 'project.tcs';

/** What we know about the file on disk, so a later save can tell whether someone else changed it (a git pull, an editor). */
export interface FolderProjectState {
  /** Hash of the file text as we last read or wrote it. null when the file did not exist. */
  hash: string | null;
  /** Hash of the canonical content without `exportedAt`; equal means nothing changed. */
  contentHash: string | null;
  exportedAt: string;
}

export type OpenResult =
  | { status: 'opened'; project: TcsProject; diagnostics: string[]; state: FolderProjectState }
  | { status: 'no-project' }
  | { status: 'invalid'; message: string };

export type SaveResult =
  | { status: 'saved'; state: FolderProjectState }
  | { status: 'unchanged'; state: FolderProjectState }
  | { status: 'conflict'; reason: 'changed-on-disk' | 'appeared-on-disk' | 'removed-on-disk' }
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

/** Canonical text: fixed top-level order, nested keys sorted, 2 spaces, trailing newline. `hostDevices` is never written (machine specific). */
export function serializeFolderProject(project: TcsProject, exportedAt: string): string {
  const { hostDevices: _drop, ...rest } = project as TcsProject & { hostDevices?: unknown };
  const withTime = { ...rest, exportedAt } as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const k of TOP_ORDER) if (k in withTime && withTime[k] !== undefined) out[k] = sortDeep(withTime[k]);
  for (const k of Object.keys(withTime).filter((k) => !TOP_ORDER.includes(k)).sort()) if (withTime[k] !== undefined) out[k] = sortDeep(withTime[k]);
  return JSON.stringify(out, null, 2) + '\n';
}
const contentHashOf = (project: TcsProject) => textHash(serializeFolderProject(project, ''));

async function fileExists(b: FolderBackend): Promise<boolean> {
  return (await b.list('')).some((e) => !e.dir && e.name === PROJECT_FILE);
}

export async function openFolderProject(b: FolderBackend): Promise<OpenResult> {
  if (!(await fileExists(b))) return { status: 'no-project' };
  let text: string;
  try { text = await b.read(PROJECT_FILE); } catch (e) { return { status: 'invalid', message: e instanceof Error ? e.message : 'Could not read project.tcs.' }; }
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return { status: 'invalid', message: 'project.tcs is not valid JSON.' }; }
  if (!raw || typeof raw !== 'object' || (raw as { format?: unknown }).format !== 'tarboush-project') return { status: 'invalid', message: 'project.tcs is not a Tarboush Circuit Studio project.' };
  try {
    const { project, diagnostics } = normalizeTcsProject(raw);
    return { status: 'opened', project, diagnostics, state: { hash: textHash(text), contentHash: contentHashOf(project), exportedAt: project.exportedAt } };
  } catch (e) { return { status: 'invalid', message: e instanceof Error ? e.message : 'project.tcs could not be read.' }; }
}

/** The state to use for a folder that has no project.tcs yet. */
export const emptyFolderState = (): FolderProjectState => ({ hash: null, contentHash: null, exportedAt: '' });

/**
 * Writes project.tcs. Never overwrites a change made outside the app: if the file differs from what we last read or wrote
 * the result is `conflict` and nothing is written (pass `force` only after the user chose to keep their version).
 * Saving unchanged content writes nothing, so it makes no git diff.
 */
export async function saveFolderProject(b: FolderBackend, project: TcsProject, state: FolderProjectState, opts: { force?: boolean; now?: () => string } = {}): Promise<SaveResult> {
  if (!b.writable) return { status: 'read-only' };
  try {
    const contentHash = contentHashOf(project);
    const exists = await fileExists(b);
    if (!opts.force) {
      if (state.hash === null && exists) return { status: 'conflict', reason: 'appeared-on-disk' };
      if (state.hash !== null && !exists) return { status: 'conflict', reason: 'removed-on-disk' };
      if (state.hash !== null && textHash(await b.read(PROJECT_FILE)) !== state.hash) return { status: 'conflict', reason: 'changed-on-disk' };
    }
    if (exists && state.contentHash === contentHash && state.hash !== null) return { status: 'unchanged', state };
    const exportedAt = (opts.now ?? (() => new Date().toISOString()))();
    const text = serializeFolderProject(project, exportedAt);
    await b.write(PROJECT_FILE, text);
    return { status: 'saved', state: { hash: textHash(text), contentHash, exportedAt } };
  } catch (e) { return { status: 'error', message: e instanceof Error ? e.message : 'Could not save project.tcs.' }; }
}
