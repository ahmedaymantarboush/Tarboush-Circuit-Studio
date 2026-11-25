import type { TcsProject } from '../types/circuit';

/**
 * Decide whether pressing Run must rebuild the engine (which restarts sim time at 0).
 * A resume after Pause keeps the engine when nothing that affects firmware changed.
 * Wiring and layout edits are pushed into the live engine separately (updateProjectTopology).
 */
export function needsRebuildOnRun(built: TcsProject | undefined, current: TcsProject): boolean {
  if (!built) return true;
  if (built.fileGroups !== current.fileGroups && JSON.stringify(built.fileGroups) !== JSON.stringify(current.fileGroups)) return true;
  if (built.boards.length !== current.boards.length) return true;
  for (let i = 0; i < built.boards.length; i++) {
    const a = built.boards[i];
    const b = current.boards[i];
    if (
      a.id !== b.id ||
      a.boardKind !== b.boardKind ||
      a.languageMode !== b.languageMode ||
      a.activeFileGroupId !== b.activeFileGroupId ||
      JSON.stringify(a.firmwareBinary ?? null) !== JSON.stringify(b.firmwareBinary ?? null)
    ) return true;
  }
  return false;
}
