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
/** Resolves an absolute project path outside Projects/ to its real path, or throws IdfError when it is not a folder with a CMakeLists.txt or when it lands inside the app, the ESP-IDF install, the app data folder or Projects/. */
export function resolveExternalProjectDir(folderPath: string, root: string, projectsDir: string, dataDir?: string): string;
export function idfInfo(root: string, options?: IdfOptions): Promise<{ idfPath: string; version: string; toolsPath: string }>;
export function runIdf(root: string, projectsDir: string, req: { folder: unknown; command: unknown; target?: unknown; confirmed?: { idfPath: string; version: string } }, options?: IdfOptions): Promise<{ ok: true; header: string; log: string; truncated: boolean; bin?: string }>;
/** Starts a build in the background and returns its session at once. The state is a plain string in the implementation ('running' then one terminal state), so it is declared as one here. */
export function startIdfBuild(root: string, projectsDir: string, req: { folder?: unknown; folderPath?: unknown; command?: unknown; target?: unknown; confirmed?: { idfPath: string; version: string } }, options?: IdfOptions & { dataDir?: string }): Promise<{ sessionId: string; state: string; idfPath: string; version: string; project: string }>;
/** The next slice of log after `from`, plus the state. An unknown session returns only the four base fields. */
export function buildProgress(id: string, from?: number): { state: string; chunk: string; next: number; elapsedMs: number; truncated?: boolean; error?: string | null; bin?: string | null };
/** The whole log: from memory while the session exists, otherwise from the copy on disk when `dataDir` is given. */
export function buildLog(id: string, dataDir?: string): { state: string; log: string; truncated?: boolean; idfPath?: string; version?: string; project?: string; startedAt?: number; endedAt?: number; error?: string | null };
export function cancelBuild(id: string): { canceled: boolean };
export function runningBuildSession(): string | null;
export const MAX_MERGED_BYTES: number;
/** Reads the merged flash image of a finished build: by `folder` under Projects/, or by an absolute `extra.folderPath` resolved the same way the build resolved it. */
export function readBuiltImage(projectsDir: string, folder?: unknown, extra?: { folderPath?: string | null; root?: string; dataDir?: string }): { fileName: string; bytes: Buffer; parts: { offset: number; file: string; size: number }[] };
