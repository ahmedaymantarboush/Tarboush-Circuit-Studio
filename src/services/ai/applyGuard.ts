import type { TcsProject } from '../../types/circuit';
import type { ChatMessage } from './types';
import { applyOperations, diffFiles, type FileChange } from './changes';

export const REFUSED_NOTICE = 'Nothing was applied: a selected change failed.';

/** All or nothing: run `apply` only when the proposal was marked complete (every selected change worked). */
export function applyIfComplete(complete: unknown, apply: () => void, refuse: (notice: string) => void): boolean {
  if (complete !== true) { refuse(REFUSED_NOTICE); return false; }
  apply();
  return true;
}

/** The pending (unresolved) proposal as file changes for the editor. Atomic: a failing selected change shows nothing. */
export function computeAiPreview(messages: ChatMessage[], full: TcsProject): FileChange[] | null {
  const pending = [...messages].reverse().find((m) => m.operations?.length && !m.resolution);
  if (!pending?.operations) return null;
  const chosen = pending.operations.filter((_, i) => !(pending.deselected ?? []).includes(i));
  const { project: preview } = applyOperations(full, chosen, { baseHashes: pending.baseHashes, atomic: true });
  const changes = diffFiles(full, preview);
  return changes.length ? changes : null;
}
