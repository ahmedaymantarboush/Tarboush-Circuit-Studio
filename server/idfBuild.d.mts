export const IDF_KEY: string;
export const IDF_TOOLS_KEY: string;
export const IDF_TARGETS: string[];
export class IdfError extends Error { code: string; constructor(code: string, message: string); }
export interface IdfOptions { exportTimeoutMs?: number; versionTimeoutMs?: number; buildTimeoutMs?: number; maxOutputBytes?: number; signal?: AbortSignal; projectsDir?: string; env?: Record<string, string | undefined>; }
export function setIdfPath(root: string, value: string | null, projectsDir?: string): void;
export function setIdfToolsPath(root: string, value: string | null): void;
export function getIdfPath(root: string): string | null;
export function baseEnv(src?: Record<string, string | undefined>): Record<string, string>;
export function runLimited(cmd: string, args: string[], o: { cwd?: string; env: Record<string, string>; timeoutMs: number; maxBytes: number; signal?: AbortSignal; projectsDir?: string; wantFd3?: boolean }): Promise<{ code: number | null; signal: string | null; output: string; truncated: boolean; timedOut: boolean; canceled: boolean; extra: string }>;
export function allowedArgs(command: unknown, target?: unknown): string[];
export function resolveProjectDir(projectsDir: string, folder: unknown): string;
export function idfInfo(root: string, options?: IdfOptions): Promise<{ idfPath: string; version: string; toolsPath: string }>;
export function runIdf(root: string, projectsDir: string, req: { folder: unknown; command: unknown; target?: unknown; confirmed?: { idfPath: string; version: string } }, options?: IdfOptions): Promise<{ ok: true; header: string; log: string; truncated: boolean; bin?: string }>;
export const MAX_MERGED_BYTES: number;
export function readBuiltImage(projectsDir: string, folder: unknown): { fileName: string; bytes: Buffer; parts: { offset: number; file: string; size: number }[] };
