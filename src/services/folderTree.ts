// The real folder tree of a project folder: files and folders as they are on disk (and in git), editable in place.
// Works through any FolderBackend, so the rules (no .git or node_modules, no traversal, size caps) are the backend's.
import { FOLDER_LIMITS, checkRelPath, type FolderBackend } from './folderBackend';
import { textHash } from './folderProject';

export interface TreeNode { name: string; path: string; dir: boolean; children?: TreeNode[] }
export interface TreeResult { nodes: TreeNode[]; truncated: boolean }

const MAX_DEPTH = 32;
const byName = (a: TreeNode, b: TreeNode) => (a.dir === b.dir ? a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }) || (a.name < b.name ? -1 : 1) : a.dir ? -1 : 1);

/** The whole tree, folders first then files, each sorted by name. Stops at the entry cap and says so (`truncated`). */
export async function listTree(b: FolderBackend, rel = ''): Promise<TreeResult> {
  let count = 0; let truncated = false;
  const walk = async (dir: string, depth: number): Promise<TreeNode[]> => {
    const out: TreeNode[] = [];
    for (const e of await b.list(dir)) {
      if (count >= FOLDER_LIMITS.maxEntries) { truncated = true; break; }
      count++;
      const path = dir ? `${dir}/${e.name}` : e.name;
      const node: TreeNode = { name: e.name, path, dir: e.dir };
      if (e.dir) { if (depth >= MAX_DEPTH) truncated = true; else node.children = await walk(path, depth + 1); }
      out.push(node);
    }
    return out.sort(byName);
  };
  return { nodes: await walk(checkRelPath(rel, { allowEmpty: true }).join('/'), 0), truncated };
}

export type FileWriteResult =
  | { status: 'saved' | 'unchanged'; hash: string }
  | { status: 'conflict'; reason: 'changed-on-disk' | 'appeared-on-disk' | 'removed-on-disk' }
  | { status: 'read-only' }
  | { status: 'error'; message: string };

export async function readFileWithHash(b: FolderBackend, rel: string): Promise<{ text: string; hash: string }> {
  const text = await b.read(rel); return { text, hash: textHash(text) };
}

const parentOf = (rel: string) => { const i = rel.lastIndexOf('/'); return i < 0 ? '' : rel.slice(0, i); };
export async function entryExists(b: FolderBackend, rel: string): Promise<boolean> {
  const segs = checkRelPath(rel); const name = segs.pop()!;
  try { return (await b.list(segs.join('/'))).some((e) => e.name === name); } catch { return false; }
}

/**
 * Saves one file in place. `lastHash` is the hash of the text as last read or written (null for a file the app has not seen).
 * Never overwrites a change made outside the app unless `force`. Identical text is not rewritten.
 */
export async function saveFileChecked(b: FolderBackend, rel: string, text: string, lastHash: string | null, opts: { force?: boolean } = {}): Promise<FileWriteResult> {
  if (!b.writable) return { status: 'read-only' };
  try {
    const exists = await entryExists(b, rel);
    const current = exists ? await b.read(rel) : null;
    if (!opts.force) {
      if (lastHash === null && exists) return { status: 'conflict', reason: 'appeared-on-disk' };
      if (lastHash !== null && !exists) return { status: 'conflict', reason: 'removed-on-disk' };
      if (lastHash !== null && current !== null && textHash(current) !== lastHash) return { status: 'conflict', reason: 'changed-on-disk' };
    }
    if (current === text) return { status: 'unchanged', hash: textHash(text) };
    await b.write(rel, text);
    return { status: 'saved', hash: textHash(text) };
  } catch (e) { return { status: 'error', message: e instanceof Error ? e.message : 'Could not save the file.' }; }
}

export type EntryResult = { status: 'done' } | { status: 'exists' } | { status: 'read-only' } | { status: 'error'; message: string };
async function guarded(b: FolderBackend, fn: () => Promise<EntryResult>): Promise<EntryResult> {
  if (!b.writable) return { status: 'read-only' };
  try { return await fn(); } catch (e) { return { status: 'error', message: e instanceof Error ? e.message : 'The folder operation failed.' }; }
}
/** New empty file (or with text). Fails with `exists` rather than overwriting. */
export const createFile = (b: FolderBackend, rel: string, text = '') => guarded(b, async () => { if (await entryExists(b, rel)) return { status: 'exists' }; await b.write(rel, text); return { status: 'done' }; });
export const createDir = (b: FolderBackend, rel: string) => guarded(b, async () => { if (await entryExists(b, rel)) return { status: 'exists' }; await b.mkdir(rel); return { status: 'done' }; });
export const renameEntry = (b: FolderBackend, from: string, to: string) => guarded(b, async () => { if (await entryExists(b, to)) return { status: 'exists' }; await b.rename(from, to); return { status: 'done' }; });
/** The UI must ask the user first. A folder goes with everything in it. */
export const deleteEntry = (b: FolderBackend, rel: string) => guarded(b, async () => { await b.remove(rel); return { status: 'done' }; });
export { parentOf };
