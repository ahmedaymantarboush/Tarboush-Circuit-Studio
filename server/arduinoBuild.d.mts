export class ArduinoError extends Error { code: string; constructor(code: string, message: string); }
export interface ArduinoInstallHint { tool: string; url: string; steps: string[]; }
export interface ArduinoCore { id: string; version: string; name: string; }
export interface ArduinoBoard { fqbn: string; name: string; }
export interface ArduinoDiagnostic { file: string; line: number; column: number | null; severity: string; message: string; }
export interface ArduinoBuildOptions { infoTimeoutMs?: number; buildTimeoutMs?: number; maxOutputBytes?: number; maxSketchBytes?: number; timeoutMs?: number; maxBytes?: number; dataDir?: string; signal?: AbortSignal; }
export interface ArduinoBuildRequest { fqbn?: unknown; sketchName?: unknown; sketchText?: unknown; sketchPath?: unknown; }
export const INSTALL_HINT: ArduinoInstallHint;
/** The resolved arduino-cli, or an ArduinoError('toolchain-missing') that says how to get one. */
export function resolveArduino(root: string): { path: string; source: string };
export const stripAnsi: (s: unknown) => string;
/** The compiler's own diagnostics, as rows: file, line, column, severity, message. */
export function parseDiagnostics(text: string): ArduinoDiagnostic[];
/** found:false is a state the dialog shows (with the install hint), not an exception. */
export function arduinoInfo(root: string, options?: ArduinoBuildOptions): Promise<{ found: false; install: ArduinoInstallHint; message: string } | { found: true; path: string; source: string; version: string; cores: ArduinoCore[]; message: string | null }>;
export function arduinoBoards(root: string, options?: ArduinoBuildOptions): Promise<{ boards: ArduinoBoard[] }>;
/** A failed compile is a returned result (ok:false) with the toolchain's own words; configuration problems throw ArduinoError. */
export function runArduinoBuild(root: string, projectsDir: string, req: ArduinoBuildRequest, options?: ArduinoBuildOptions): Promise<{ ok: boolean; fqbn: string; log: string; diagnostics: ArduinoDiagnostic[]; exitCode: number | null; reason?: string; hex?: { fileName: string; size: number; sha256: string; bytesBase64: string }; sketchName?: string; sizeLine?: string | null }>;
export const arduinoInstallHint: () => ArduinoInstallHint;
