// Small pure helpers for the folder tree panel (kept out of the component so they are easy to test).
export type GitState = 'added' | 'modified' | 'deleted' | 'untracked';
export type Mark = GitState | 'contains-changes';

/** "<name> (copy).<ext>" next to the original; "(copy 2)", "(copy 3)"... when taken. Never returns an existing path. */
export function copyPath(path: string, exists: (p: string) => boolean): string {
  const slash = path.lastIndexOf('/');
  const dir = slash < 0 ? '' : path.slice(0, slash + 1);
  const base = slash < 0 ? path : path.slice(slash + 1);
  const dot = base.lastIndexOf('.');
  const stem = dot <= 0 ? base : base.slice(0, dot);
  const ext = dot <= 0 ? '' : base.slice(dot);
  for (let n = 1; ; n++) {
    const p = `${dir}${stem} (${n === 1 ? 'copy' : `copy ${n}`})${ext}`;
    if (!exists(p)) return p;
  }
}

/** Git state per path from vcs:status, plus "contains-changes" on every parent folder. */
export function gitMarks(files: Array<{ path: string; state: GitState }>): Map<string, Mark> {
  const m = new Map<string, Mark>();
  for (const f of files) {
    m.set(f.path, f.state);
    const segs = f.path.split('/'); segs.pop();
    for (let i = segs.length; i > 0; i--) { const d = segs.slice(0, i).join('/'); if (!m.has(d)) m.set(d, 'contains-changes'); }
  }
  return m;
}
