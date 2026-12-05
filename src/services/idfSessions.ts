/**
 * Which build session belongs to which project folder, so closing the panel and opening it again reads that build's log
 * instead of starting a blank one. Kept in localStorage: it is a pointer to a session id, not a log, and the log itself
 * lives on the server (in memory while it runs, on disk after it ends).
 */
const KEY = 'idf-build-session:';
const PATH_KEY = 'idf-build-path';

export interface BuildTarget {
  folder?: string;
  folderPath?: string;
}

export function targetKey(t: BuildTarget): string {
  return t.folderPath ? `path:${t.folderPath}` : `folder:${t.folder ?? ''}`;
}

export function rememberSession(key: string, sessionId: string): void {
  try {
    localStorage.setItem(KEY + key, sessionId);
  } catch {
    /* no storage: the panel just starts fresh next time */
  }
}

export function rememberedSession(key: string): string | null {
  try {
    return localStorage.getItem(KEY + key);
  } catch {
    return null;
  }
}

export function forgetSession(key: string): void {
  try {
    localStorage.removeItem(KEY + key);
  } catch {
    /* nothing to forget */
  }
}

/** The last absolute folder path someone built from, so reopening the panel still finds that project's session. */
export function rememberPath(p: string): void {
  try {
    if (p) localStorage.setItem(PATH_KEY, p);
    else localStorage.removeItem(PATH_KEY);
  } catch {
    /* no storage */
  }
}

export function rememberedPath(): string {
  try {
    return localStorage.getItem(PATH_KEY) ?? '';
  } catch {
    return '';
  }
}
