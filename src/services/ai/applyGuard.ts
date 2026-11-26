export const REFUSED_NOTICE = 'Nothing was applied: a selected change failed.';

/** All or nothing: run `apply` only when the proposal was marked complete (every selected change worked). */
export function applyIfComplete(complete: unknown, apply: () => void, refuse: (notice: string) => void): boolean {
  if (complete !== true) { refuse(REFUSED_NOTICE); return false; }
  apply();
  return true;
}
