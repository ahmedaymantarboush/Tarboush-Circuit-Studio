// Thin typed wrapper over window.tarboushDesktop (github, vcs, folder). Every call returns { ok, data } or { ok:false, error }.
// The token only ever goes through saveToken. It is never returned, never kept here and never put in an error message.
export interface BridgeError { message: string; code?: string }
export type Reply<T> = { ok: true; data: T } | { ok: false; error: BridgeError };
export interface TokenStatus { connected: boolean; storage: 'os-keychain' | 'session-only'; warning?: string }
export interface FileChange { path: string; state: 'added' | 'modified' | 'deleted' | 'untracked' }
export interface RepoStatus { branch: string | null; files: FileChange[] }
export interface BranchList { current: string | null; branches: string[] }
export interface DiffResult { path: string; before: string; after: string; truncated: boolean; binary: boolean }
export interface PullResult { result: 'up-to-date' | 'fast-forward' | 'merged' | 'conflict'; files?: string[] }
export interface PickedFolder { rootId: string; name: string }

type Call<A, T> = (a: A) => Promise<Reply<T>>;
export interface DesktopGit {
  github: { status(): Promise<Reply<TokenStatus>>; saveToken(token: string): Promise<Reply<TokenStatus>>; clearToken(): Promise<Reply<TokenStatus>> };
  vcs: {
    clone: Call<{ rootId: string; url: string }, { branch: string }>;
    status: Call<{ rootId: string }, RepoStatus>;
    diff: Call<{ rootId: string; path: string }, DiffResult>;
    commit: Call<{ rootId: string; message: string; name: string; email: string }, { oid: string }>;
    branches: Call<{ rootId: string }, BranchList>;
    checkout: Call<{ rootId: string; branch: string; create?: boolean }, { current: string }>;
    pull: Call<{ rootId: string; name?: string; email?: string }, PullResult>;
    push: Call<{ rootId: string }, { ok: boolean; branch: string }>;
  };
  folder: { pick(): Promise<Reply<PickedFolder | null>> };
}

export function getDesktopGit(): DesktopGit | null {
  const d = (window as unknown as { tarboushDesktop?: Partial<DesktopGit> }).tarboushDesktop;
  return d && d.github && d.vcs && d.folder ? (d as DesktopGit) : null;
}

/** Plain words for the errors people are most likely to hit. Anything else shows the (already redacted) message. */
export function friendlyError(e: BridgeError): string {
  const m = e.message || 'Something went wrong.';
  if (/401|bad credentials|authentication/i.test(m)) return 'GitHub did not accept the token. Check that it is correct and has not expired.';
  if (/403|forbidden|permission/i.test(m)) return 'GitHub said no. Make sure the token can read and write Contents on this repository.';
  if (/404|not found/i.test(m)) return 'GitHub could not find that repository, or the token cannot see it.';
  if (/not fast.?forward|rejected|moved/i.test(m)) return 'GitHub has newer changes. Pull first, then push again.';
  return m;
}

export function isValidRepoUrl(u: string): boolean {
  return /^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+(\.git)?\/?$/.test(u.trim());
}
