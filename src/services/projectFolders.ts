import type { LanguageMode, TcsProject } from '../types/circuit';
import { MCU_CATALOG, getStarterTemplatesForBoard, findBoardDefinition, unknownBoardKindMessage } from '../catalog/mcuCatalog';

export interface SourceFile {
  path: string;
  content: string;
}

const SKIP_DIRS = new Set(['.git', 'node_modules', '.pio', 'build', '.vscode', '.idea', '__pycache__', 'dist']);
const TEXT_EXT = /\.(ino|c|cc|cpp|cxx|h|hpp|py|txt|md|json|cmake|csv|ini|toml|yml|yaml|s|S|ld|mk|cfg|conf|kconfig|defaults|tcs|vlx)$/i;
const NAMED = /^(CMakeLists\.txt|Makefile|sdkconfig(\.defaults)?|platformio\.ini|partitions\.csv)$/;
const MAX_FILES = 300;
const MAX_BYTES = 512 * 1024;

export const isTextFile = (name: string) => TEXT_EXT.test(name) || NAMED.test(name.split('/').pop() ?? '');

// ───────────────────────────── folder access ─────────────────────────────

type DirHandle = FileSystemDirectoryHandle;

export const canPickFolder = () => typeof window !== 'undefined' && typeof (window as any).showDirectoryPicker === 'function';

export async function pickFolder(): Promise<{ handle: DirHandle; files: SourceFile[] }> {
  const handle: DirHandle = await (window as any).showDirectoryPicker({ mode: 'readwrite' });
  return { handle, files: await readDirectory(handle) };
}

async function readDirectory(dir: DirHandle, prefix = '', out: SourceFile[] = []): Promise<SourceFile[]> {
  for await (const [name, entry] of (dir as any).entries() as AsyncIterable<[string, FileSystemHandle]>) {
    if (out.length >= MAX_FILES) break;
    if (entry.kind === 'directory') {
      if (!SKIP_DIRS.has(name) && !name.startsWith('.')) await readDirectory(entry as DirHandle, `${prefix}${name}/`, out);
    } else if (isTextFile(name)) {
      const file = await (entry as FileSystemFileHandle).getFile();
      if (file.size <= MAX_BYTES) out.push({ path: `${prefix}${name}`, content: await file.text() });
    }
  }
  return out;
}

/** Fallback for browsers without the File System Access API: `<input webkitdirectory>` (read-only). */
export async function readFileList(list: FileList): Promise<SourceFile[]> {
  const out: SourceFile[] = [];
  for (const f of Array.from(list)) {
    const rel = (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name;
    const parts = rel.split('/').slice(1); // drop the picked folder's own name
    if (!parts.length || parts.some((p) => SKIP_DIRS.has(p) || p.startsWith('.'))) continue;
    if (out.length >= MAX_FILES) break;
    if (isTextFile(f.name) && f.size <= MAX_BYTES) out.push({ path: parts.join('/'), content: await f.text() });
  }
  return out;
}

export async function saveProjectToHandle(handle: DirHandle, json: string): Promise<void> {
  const h = handle as any;
  if (h.queryPermission && (await h.queryPermission({ mode: 'readwrite' })) !== 'granted') {
    if ((await h.requestPermission({ mode: 'readwrite' })) !== 'granted') throw new Error('Write permission to the folder was denied.');
  }
  const file = await handle.getFileHandle('project.tcs', { create: true });
  const w = await file.createWritable();
  await w.write(json);
  await w.close();
}

// ───────────────────────────── building projects ─────────────────────────────

/** A folder is an existing Tarboush project when it has project.tcs (or any *.tcs / legacy *.vlx at the root). */
export function findProjectFile(files: SourceFile[]): SourceFile | undefined {
  return (
    files.find((f) => f.path === 'project.tcs') ??
    files.find((f) => !f.path.includes('/') && /\.(tcs|vlx)$/i.test(f.path))
  );
}

const LANG_BY_EXT: Array<[RegExp, LanguageMode]> = [
  [/\.ino$/i, 'arduino'],
  [/\.py$/i, 'micropython'],
  [/\.(c|cc|cpp|h)$/i, 'espidf'],
];

/** Wrap a plain source folder into a new single-board project (sources keep their relative paths). */
export function buildProjectFromFiles(files: SourceFile[], boardKind: string, name: string): TcsProject {
  // An unknown kind used to wrap someone's sources into an Arduino Uno R3 project in silence. Refuse it by name instead:
  // there is no project yet to keep, so this is the one place the refusal is an error rather than a diagnostic.
  const def = findBoardDefinition(boardKind);
  if (!def) throw new Error(unknownBoardKindMessage(boardKind));
  const code = files.filter((f) => !/\.(tcs|vlx)$/i.test(f.path));
  const lang = LANG_BY_EXT.find(([re]) => code.some((f) => re.test(f.path)))?.[1];
  const isLangOk = lang && def.supportedLanguages.includes(lang);
  const id = `${def.kind}-1`;
  const groupId = `group-${id}`;
  const fallback = getStarterTemplatesForBoard(def)[0];
  return {
    format: 'tarboush-project',
    version: 1,
    exportedAt: new Date().toISOString(),
    name,
    boards: [{
      id, boardKind: def.kind, x: 90, y: 70, activeFileGroupId: groupId,
      languageMode: isLangOk ? lang! : def.defaultLanguage, serialBaudRate: 115200, libraries: [],
    }],
    fileGroups: {
      [groupId]: code.length ? code.map((f) => ({ name: f.path, content: f.content })) : [{ name: fallback?.fileName ?? 'main.c', content: fallback?.code ?? '' }],
    },
    components: [],
    wires: [],
    activeBoardId: id,
  };
}

// ───────────────────────────── GitHub (read-only, works in any browser) ─────────────────────────────

export function parseGithubUrl(url: string): { owner: string; repo: string; ref?: string } | null {
  const m = /^(?:https?:\/\/)?(?:www\.)?github\.com\/([^/\s]+)\/([^/\s#?]+?)(?:\.git)?(?:\/tree\/([^\s#?]+))?\/?$/.exec(url.trim());
  return m ? { owner: m[1], repo: m[2], ref: m[3] } : null;
}

/** Public repository files via GitHub's REST API + raw CDN (no token, no backend). */
export async function fetchPublicRepo(url: string, fetchImpl: typeof fetch = fetch): Promise<{ name: string; files: SourceFile[] }> {
  const p = parseGithubUrl(url);
  if (!p) throw new Error('Use a URL like https://github.com/owner/repo');
  const api = `https://api.github.com/repos/${p.owner}/${p.repo}`;
  const meta = await fetchImpl(api);
  if (meta.status === 404) throw new Error('Repository not found, or it is private (link GitHub in the desktop/dev app to open private repos).');
  if (!meta.ok) throw new Error(`GitHub error ${meta.status}${meta.status === 403 ? ' — rate limit reached, try again later' : ''}`);
  const ref = p.ref ?? (await meta.json()).default_branch;
  const treeRes = await fetchImpl(`${api}/git/trees/${encodeURIComponent(ref)}?recursive=1`);
  if (!treeRes.ok) throw new Error(`Could not list ${p.owner}/${p.repo}@${ref}`);
  const tree: Array<{ path: string; type: string; size?: number }> = (await treeRes.json()).tree ?? [];
  const wanted = tree
    .filter((t) => t.type === 'blob' && isTextFile(t.path) && (t.size ?? 0) <= MAX_BYTES && !t.path.split('/').some((s) => SKIP_DIRS.has(s) || s.startsWith('.')))
    .slice(0, MAX_FILES);
  const files = await Promise.all(
    wanted.map(async (t) => {
      const r = await fetchImpl(`https://raw.githubusercontent.com/${p.owner}/${p.repo}/${encodeURIComponent(ref)}/${t.path.split('/').map(encodeURIComponent).join('/')}`);
      if (!r.ok) throw new Error(`Failed to download ${t.path}`);
      return { path: t.path, content: await r.text() };
    }),
  );
  return { name: p.repo, files };
}
