export const DRAFT_KEY = 'tarboush_autosave_draft_v1';

export interface StorageLike {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
}
export interface Draft<T = unknown> { project: T; savedAt: number }
export interface SaveResult { ok: boolean; error?: string }

/** Save the working project. Never throws; a failure comes back so the UI can tell the user. */
export function saveDraft(storage: StorageLike | null | undefined, project: unknown, now: number): SaveResult {
  if (!storage) return { ok: false, error: 'Browser storage is unavailable, so work is not being autosaved.' };
  try {
    storage.setItem(DRAFT_KEY, JSON.stringify({ project, savedAt: now }));
    return { ok: true };
  } catch (e) {
    const name = e instanceof Error ? e.name : '';
    return { ok: false, error: `Autosave failed (${name || 'storage error'}): browser storage is full or blocked. Save the project to a file.` };
  }
}

export function loadDraft(storage: StorageLike | null | undefined): Draft | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(DRAFT_KEY);
    if (!raw) return null;
    const d = JSON.parse(raw);
    return d && typeof d === 'object' && 'project' in d ? (d as Draft) : null;
  } catch {
    return null;
  }
}

/** Write one key and report failure by name, so each caller can tell the user what was not saved. */
export function trySetItem(storage: StorageLike | null | undefined, key: string, value: string, label: string): SaveResult {
  if (!storage) return { ok: false, error: `${label} could not be saved: browser storage is unavailable.` };
  try {
    storage.setItem(key, value);
    return { ok: true };
  } catch {
    return { ok: false, error: `${label} could not be saved: browser storage is full or blocked. Export to a file.` };
  }
}
