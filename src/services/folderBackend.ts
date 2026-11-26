// One folder API for the UI (Phase 3), whatever the platform gives us:
//  desktop      Electron main process (window.tarboushDesktop.folder), confined by desktop/folderRoot.cjs
//  web-fs       File System Access API (Chrome/Edge): read and write, the user picks the folder and grants access
//  web-readonly <input webkitdirectory> (Firefox/Safari): read only, a copy of what the user picked
//  none         nothing available: callers show `unavailableReason` and keep working without folders
// All backends apply the same path rules and limits as the desktop registry, so behavior does not depend on the platform.

export interface FolderEntry { name: string; dir: boolean }
export interface ScanResult { files: Array<{ path: string; size: number }>; totalBytes: number }
export type FolderKind = 'desktop' | 'web-fs' | 'web-readonly' | 'none';

export interface FolderBackend {
  kind: FolderKind;
  writable: boolean;
  unavailableReason?: string;
  /** Desktop only: the id of the picked folder, which the git calls (vcs:*) use. Null before a pick and on the web, where git is not available. */
  readonly rootId?: string | null;
  /** Opens the native/browser picker. Resolves to null when the user cancels. */
  pick(): Promise<{ name: string } | null>;
  list(rel?: string): Promise<FolderEntry[]>;
  read(rel: string): Promise<string>;
  write(rel: string, text: string): Promise<void>;
  scan(): Promise<ScanResult>;
  /** Creates a folder (and missing parents). Writing a file also creates its parent folders. */
  mkdir(rel: string): Promise<void>;
  /** Deletes a file, or a folder with everything in it. Refuses a folder that contains .git or node_modules. The UI must ask first. */
  remove(rel: string): Promise<void>;
  /** Moves or renames. Fails if the target exists. */
  rename(from: string, to: string): Promise<void>;
}

export const FOLDER_LIMITS = { maxFileBytes: 5 * 1024 * 1024, maxEntries: 5000, maxTotalBytes: 100 * 1024 * 1024 };
const BLOCKED = new Set(['.git', 'node_modules']);

/** Same rules as desktop/folderRoot.cjs: relative only, no traversal, no NUL, no drive letters, never .git or node_modules. */
export function checkRelPath(rel: unknown, { allowEmpty = false } = {}): string[] {
  if (typeof rel !== 'string') throw new Error('invalid path: not a string');
  if (rel === '') { if (allowEmpty) return []; throw new Error('invalid path: empty'); }
  if (rel.includes('\0')) throw new Error('invalid path: NUL byte');
  const norm = rel.replace(/\\/g, '/');
  if (norm.startsWith('/') || /^[A-Za-z]:/.test(norm)) throw new Error('path is outside the project root');
  const segs = norm.split('/').filter(Boolean);
  if (segs.some((s) => s === '..')) throw new Error('path is outside the project root');
  if (segs.some((s) => BLOCKED.has(s.toLowerCase()))) throw new Error('path is not allowed: .git and node_modules are off limits');
  const clean = segs.filter((s) => s !== '.');
  if (clean.length === 0 && !allowEmpty) throw new Error('invalid path: the project folder itself');
  return clean;
}

const tooLarge = () => new Error('file too large');
const readText = (f: Blob): Promise<string> => (typeof f.text === 'function' ? f.text() : new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => rej(r.error); r.readAsText(f); }));
function addToScan(acc: { files: ScanResult['files']; total: number }, path: string, size: number) {
  if (acc.files.length + 1 > FOLDER_LIMITS.maxEntries) throw new Error('import too large: too many files');
  if (acc.total + size > FOLDER_LIMITS.maxTotalBytes) throw new Error('import too large: total size over the limit');
  acc.total += size; acc.files.push({ path, size });
}

// ───────────── desktop ─────────────
type Reply<T> = { ok: true; data: T } | { ok: false; error: { message: string } };
export function desktopBackend(api: any): FolderBackend {
  let rootId: string | null = null;
  const unwrap = async <T,>(p: Promise<Reply<T>>): Promise<T> => { const r = await p; if (!r.ok) throw new Error(r.error?.message || 'Folder call failed.'); return r.data; };
  const need = () => { if (!rootId) throw new Error('No folder is open. Pick a folder first.'); return rootId; };
  return {
    kind: 'desktop', writable: true,
    get rootId() { return rootId; },
    async pick() { const r = await unwrap<{ rootId: string; name: string } | null>(api.pick()); if (!r) return null; rootId = r.rootId; return { name: r.name }; },
    async list(rel = '') { return unwrap<FolderEntry[]>(api.list({ rootId: need(), path: rel })); },
    async read(rel) { return unwrap<string>(api.read({ rootId: need(), path: rel })); },
    async write(rel, text) { await unwrap(api.write({ rootId: need(), path: rel, text })); },
    async scan() { return unwrap<ScanResult>(api.scan({ rootId: need() })); },
    async mkdir(rel) { await unwrap(api.mkdir({ rootId: need(), path: rel })); },
    async remove(rel) { await unwrap(api.remove({ rootId: need(), path: rel })); },
    async rename(from, to) { await unwrap(api.rename({ rootId: need(), from, to })); },
  };
}

// ───────────── web, File System Access API ─────────────
export function webFsBackend(picker: () => Promise<FileSystemDirectoryHandle>): FolderBackend {
  let root: FileSystemDirectoryHandle | null = null;
  const need = () => { if (!root) throw new Error('No folder is open. Pick a folder first.'); return root; };
  const dirAt = async (segs: string[]) => { let d = need(); for (const s of segs) d = await d.getDirectoryHandle(s); return d; };
  const dirAtCreate = async (segs: string[]) => { let d = need(); for (const s of segs) d = await d.getDirectoryHandle(s, { create: true }); return d; };
  const tryEntry = async (d: FileSystemDirectoryHandle, name: string): Promise<FileSystemHandle | null> => {
    try { return await d.getFileHandle(name); } catch { /* not a file */ }
    try { return await d.getDirectoryHandle(name); } catch { return null; }
  };
  const findEntry = async (d: FileSystemDirectoryHandle, name: string) => { const h = await tryEntry(d, name); if (!h) throw new Error('File or folder not found.'); return h; };
  const assertNoBlocked = async (d: FileSystemDirectoryHandle): Promise<void> => {
    for await (const [name, h] of (d as any).entries() as AsyncIterable<[string, FileSystemHandle]>) {
      if (BLOCKED.has(name.toLowerCase())) throw new Error('path is not allowed: .git and node_modules are off limits');
      if (h.kind === 'directory') await assertNoBlocked(h as FileSystemDirectoryHandle);
    }
  };
  const ensureWrite = async (h: any) => {
    if (h.queryPermission && (await h.queryPermission({ mode: 'readwrite' })) !== 'granted'
      && (!h.requestPermission || (await h.requestPermission({ mode: 'readwrite' })) !== 'granted')) throw new Error('Write permission to the folder was denied.');
  };
  return {
    kind: 'web-fs', writable: true,
    async pick() {
      try { root = await picker(); return { name: root.name }; } catch (e: any) { if (e?.name === 'AbortError') return null; throw e; }
    },
    async list(rel = '') {
      const dir = await dirAt(checkRelPath(rel, { allowEmpty: true })); const out: FolderEntry[] = [];
      for await (const [name, h] of (dir as any).entries() as AsyncIterable<[string, FileSystemHandle]>) {
        if (BLOCKED.has(name.toLowerCase())) continue;
        if (out.length >= FOLDER_LIMITS.maxEntries) break;
        out.push({ name, dir: h.kind === 'directory' });
      }
      return out;
    },
    async read(rel) {
      const segs = checkRelPath(rel); const name = segs.pop()!;
      const f = await (await (await dirAt(segs)).getFileHandle(name)).getFile();
      if (f.size > FOLDER_LIMITS.maxFileBytes) throw tooLarge();
      return readText(f);
    },
    async write(rel, text) {
      const segs = checkRelPath(rel); const name = segs.pop()!;
      if (new TextEncoder().encode(text).length > FOLDER_LIMITS.maxFileBytes) throw tooLarge();
      await ensureWrite(need());
      const w = await (await (await dirAtCreate(segs)).getFileHandle(name, { create: true })).createWritable();
      await w.write(text); await w.close();
    },
    async mkdir(rel) { await ensureWrite(need()); await dirAtCreate(checkRelPath(rel)); },
    async remove(rel) {
      const segs = checkRelPath(rel); const name = segs.pop()!; await ensureWrite(need());
      const parent = await dirAt(segs);
      const h = await findEntry(parent, name);
      if (h.kind === 'directory') await assertNoBlocked(h as FileSystemDirectoryHandle);
      await (parent as any).removeEntry(name, { recursive: true });
    },
    async rename(from, to) {
      const a = checkRelPath(from); const b = checkRelPath(to); await ensureWrite(need());
      const an = a.pop()!; const bn = b.pop()!;
      const src = await findEntry(await dirAt(a), an);
      const dstDir = await dirAtCreate(b);
      if (await tryEntry(dstDir, bn)) throw new Error('Already exists.');
      if (src.kind === 'directory') throw new Error('Renaming a folder is not supported in this browser. Use the desktop app.');
      // Copy the bytes as a Blob, never through text: binary files (images, firmware) must survive a rename.
      const blob = await (src as FileSystemFileHandle).getFile();
      const w = await (await dstDir.getFileHandle(bn, { create: true })).createWritable(); await w.write(blob); await w.close();
      await (await dirAt(a) as any).removeEntry(an);
    },
    async scan() {
      const acc = { files: [] as ScanResult['files'], total: 0 };
      const walk = async (dir: FileSystemDirectoryHandle, prefix: string) => {
        for await (const [name, h] of (dir as any).entries() as AsyncIterable<[string, FileSystemHandle]>) {
          if (BLOCKED.has(name.toLowerCase())) continue;
          if (h.kind === 'directory') await walk(h as FileSystemDirectoryHandle, `${prefix}${name}/`);
          else addToScan(acc, `${prefix}${name}`, (await (h as FileSystemFileHandle).getFile()).size);
        }
      };
      await walk(need(), '');
      return { files: acc.files, totalBytes: acc.total };
    },
  };
}

// ───────────── web, read-only fallback ─────────────
const readOnlyError = () => new Error('This browser can only read folders. Use Chrome or Edge, or the desktop app, to save into a folder.');
export function webReadonlyBackend(pickFiles: () => Promise<FileList | null>): FolderBackend {
  let files: Array<{ path: string; file: File }> = [];
  let opened = false;
  const need = () => { if (!opened) throw new Error('No folder is open. Pick a folder first.'); };
  return {
    kind: 'web-readonly', writable: false,
    async pick() {
      const list = await pickFiles(); if (!list || list.length === 0) return null;
      files = [];
      let name = '';
      for (const f of Array.from(list)) {
        const parts = ((f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name).split('/');
        name = parts[0];
        const rest = parts.slice(1);
        if (!rest.length || rest.some((s) => BLOCKED.has(s.toLowerCase()))) continue;
        files.push({ path: rest.join('/'), file: f });
      }
      opened = true; return { name };
    },
    async list(rel = '') {
      need(); const base = checkRelPath(rel, { allowEmpty: true }).join('/'); const pre = base ? `${base}/` : '';
      const seen = new Map<string, boolean>();
      for (const f of files) if (f.path.startsWith(pre)) { const rest = f.path.slice(pre.length); const i = rest.indexOf('/'); seen.set(i < 0 ? rest : rest.slice(0, i), i >= 0); }
      return [...seen].slice(0, FOLDER_LIMITS.maxEntries).map(([name, dir]) => ({ name, dir }));
    },
    async read(rel) {
      need(); const p = checkRelPath(rel).join('/'); const f = files.find((x) => x.path === p);
      if (!f) throw new Error('file not found');
      if (f.file.size > FOLDER_LIMITS.maxFileBytes) throw tooLarge();
      return readText(f.file);
    },
    async write() { throw readOnlyError(); },
    async mkdir() { throw readOnlyError(); },
    async remove() { throw readOnlyError(); },
    async rename() { throw readOnlyError(); },
    async scan() {
      need(); const acc = { files: [] as ScanResult['files'], total: 0 };
      for (const f of files) addToScan(acc, f.path, f.file.size);
      return { files: acc.files, totalBytes: acc.total };
    },
  };
}

const none = (reason: string): FolderBackend => {
  const fail = async (): Promise<never> => { throw new Error(reason); };
  return { kind: 'none', writable: false, unavailableReason: reason, pick: fail, list: fail, read: fail, write: fail, scan: fail, mkdir: fail, remove: fail, rename: fail };
};

/** Picks the best backend for this runtime. `none` never throws on creation; its calls explain why. */
export function getFolderBackend(env: { desktop?: any; showDirectoryPicker?: () => Promise<FileSystemDirectoryHandle>; pickFiles?: () => Promise<FileList | null> } = defaultEnv()): FolderBackend {
  if (env.desktop?.pick) return desktopBackend(env.desktop);
  if (env.showDirectoryPicker) return webFsBackend(env.showDirectoryPicker);
  if (env.pickFiles) return webReadonlyBackend(env.pickFiles);
  return none('Folders are not available in this browser.');
}

function defaultEnv() {
  if (typeof window === 'undefined') return {};
  const w = window as any;
  return {
    desktop: w.tarboushDesktop?.folder,
    showDirectoryPicker: typeof w.showDirectoryPicker === 'function' ? () => w.showDirectoryPicker({ mode: 'readwrite' }) : undefined,
    pickFiles: typeof document !== 'undefined' ? () => new Promise<FileList | null>((resolve) => {
      const i = document.createElement('input'); i.type = 'file'; (i as any).webkitdirectory = true;
      i.onchange = () => resolve(i.files); i.oncancel = () => resolve(null); i.click();
    }) : undefined,
  };
}
