export declare const lockPathFor: (root: string) => string;
export type LockRecord = { pid: number | null; start: string | null; boot: string | null };
export type LockResult =
  | { ok: true; stale: { pid: number | null; reason: string } | null }
  | { ok: false; holder: number | null; stale: { pid: number | null; reason: string } | null; blockedBy: 'token' | null };
export declare function acquireGateLock(opts: { path: string; pid?: number }): LockResult;
export declare function releaseGateLock(opts: { path: string; pid?: number }): boolean;
export declare function removeIfSame(file: string, judged: LockRecord | null): boolean;
export declare function releaseStealToken(token: string, pid: number): boolean;
export declare function lockRefusal(opts: { lockPath: string; result: Extract<LockResult, { ok: false }> }): string;
export declare function withoutLockLines(status: string, lockRel: string): string;
