import type { TcsBoard, TcsFile, TcsProject } from '../../types/circuit';

/** The model sees project files as "<boardId>/<file name>". File names may themselves contain "/". */
export function filePath(boardId: string, name: string): string {
  return `${boardId}/${name}`;
}

/**
 * "<boardId>/<file name>". Models often drop or mistype the board id, so a path without a known board prefix is taken
 * as a file of the active board (leading "./" or "/" ignored).
 */
export function splitPath(project: TcsProject, rawPath: string): { board: TcsBoard; name: string } | null {
  const path = rawPath.trim().replace(/^\.?\/+/, '');
  if (!path) return null;
  const slash = path.indexOf('/');
  if (slash > 0 && slash < path.length - 1) {
    const board = project.boards.find((b) => b.id === path.slice(0, slash));
    if (board) return { board, name: path.slice(slash + 1) };
  }
  const fallback = project.boards.find((b) => b.id === project.activeBoardId) ?? project.boards[0];
  return fallback ? { board: fallback, name: path } : null;
}

/** File text with a line-number gutter ("   12| code") so the model can cite exact lines. The gutter is not file content. */
export function numberLines(content: string): string {
  const lines = content.split('\n');
  const width = String(lines.length).length;
  return lines.map((l, i) => `${String(i + 1).padStart(width, ' ')}| ${l}`).join('\n');
}

export function boardFiles(project: TcsProject, board: TcsBoard): TcsFile[] {
  return project.fileGroups[board.activeFileGroupId] ?? [];
}

export function listFiles(project: TcsProject): Array<{ path: string; bytes: number; lines: number }> {
  return project.boards.flatMap((b) =>
    boardFiles(project, b).map((f) => ({
      path: filePath(b.id, f.name),
      bytes: f.content.length,
      lines: f.content === '' ? 0 : f.content.split('\n').length - (f.content.endsWith('\n') ? 1 : 0),
    })),
  );
}

export function readFile(project: TcsProject, path: string): string | null {
  const loc = splitPath(project, path);
  if (!loc) return null;
  return boardFiles(project, loc.board).find((f) => f.name === loc.name)?.content ?? null;
}

/** Every file as a path → content map (used for diffs). */
export function snapshotFiles(project: TcsProject): Map<string, string> {
  const m = new Map<string, string>();
  for (const b of project.boards) for (const f of boardFiles(project, b)) m.set(filePath(b.id, f.name), f.content);
  return m;
}

/** Fast non-cryptographic content hash (cyrb53). Used to notice that a file changed after the assistant read it. */
export function contentHash(text: string): string {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36) + ':' + text.length;
}
