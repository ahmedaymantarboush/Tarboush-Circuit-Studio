import type { TcsBoard, TcsFile, TcsProject } from '../../types/circuit';

/** The model sees project files as "<boardId>/<file name>". File names may themselves contain "/". */
export function filePath(boardId: string, name: string): string {
  return `${boardId}/${name}`;
}

export function splitPath(project: TcsProject, path: string): { board: TcsBoard; name: string } | null {
  const slash = path.indexOf('/');
  if (slash <= 0 || slash === path.length - 1) return null;
  const board = project.boards.find((b) => b.id === path.slice(0, slash));
  return board ? { board, name: path.slice(slash + 1) } : null;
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
