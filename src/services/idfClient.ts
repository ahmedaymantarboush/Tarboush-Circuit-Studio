/** Client for the local ESP-IDF build routes. Every call is a POST. Nothing here runs by itself: each function is called from a button the user pressed. */
import { makePK } from './modalStrings';
import { studioCall } from './studioBackend';
import { autoParseFirmwareBytes } from '../simulation/firmwareParsers';
import { validateEsp32Image } from '../simulation/esp32sim/engineSelect';
import type { BoardDefinition, FirmwareBinaryInfo } from '../types/circuit';

export interface IdfInfo { idfPath: string; version: string; toolsPath?: string }
export interface IdfImage { fileName: string; base64: string; parts: { offset: number; file: string; size: number }[] }

/** Every end state the server can report for a build (server/idfBuild.mjs). `unknown` means the server has no such session. */
export type IdfBuildState = 'running' | 'ok' | 'failed' | 'canceled' | 'timeout' | 'killed' | 'lost' | 'stalled' | 'unknown';

/** Where a build runs: a folder inside Projects/, or an absolute path outside it. Exactly one of the two. */
export type IdfTarget = { folder: string; folderPath?: undefined } | { folderPath: string; folder?: undefined };

export interface IdfSessionStart { sessionId: string; state: IdfBuildState; idfPath: string; version: string; project: string }
/** One slice of the log plus the state. `next` is the length of the log so far: the next poll asks for from=next. */
export interface IdfProgress { state: IdfBuildState; chunk: string; next: number; elapsedMs: number; truncated?: boolean; error?: string | null; bin?: string | null }
export interface IdfBuildLog { state: IdfBuildState; log: string; truncated?: boolean; idfPath?: string; version?: string; project?: string; startedAt?: number; endedAt?: number | null; error?: string | null }

export const idf = {
  /** Runs the user's export script to read the version. Only call it after the user asked to check. */
  info: () => studioCall<IdfInfo>('POST', '/idf/info', {}),
  /** Saves the folder, then checks it (which runs its export script). */
  setPath: (path: string | null) => studioCall<IdfInfo | Record<string, never>>('POST', '/idf/path', { path }),
  /**
   * Starts a streaming build and returns its session at once; the build then runs on the server. `confirmed` is the exact path and
   * version the user was just shown, and the server refuses if either changed.
   */
  start: (target: IdfTarget, confirmed: { idfPath: string; version: string }) =>
    studioCall<IdfSessionStart>('POST', '/idf/build', { ...target, command: 'build', confirmed, stream: true }),
  /** The next slice from `from`. Offset-addressed: always pass the last `next` back, never 0, so a reconnect resumes. */
  progress: (session: string, from: number) =>
    studioCall<IdfProgress>('GET', `/idf/build/progress?session=${encodeURIComponent(session)}&from=${encodeURIComponent(String(from))}`),
  /** The whole log: from memory while the build runs, from the copy on disk after it ends. */
  log: (session: string) => studioCall<IdfBuildLog>('GET', `/idf/build/log?session=${encodeURIComponent(session)}`),
  /** Cancels a session; the build then ends as `canceled`, and its log stays readable. */
  cancel: (session?: string) => studioCall<{ canceled: boolean }>('POST', '/idf/cancel', session ? { session } : {}),
  image: (target: IdfTarget) => studioCall<IdfImage>('POST', '/idf/image', { ...target }),
};

export function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export type LoadableBuild = { ok: true; info: FirmwareBinaryInfo } | { ok: false; reason: string };

/**
 * Turns a built image into the same firmware record a dropped .bin file becomes, and runs the same image check
 * (validateEsp32Image) the board uses at run time. A refusal carries the checker's own reason; nothing is loaded then.
 */
export function buildToFirmware(image: IdfImage, def: BoardDefinition): LoadableBuild {
  let bytes: Uint8Array;
  try {
    bytes = base64ToBytes(image.base64);
  } catch {
    return { ok: false, reason: 'the build image could not be decoded' };
  }
  const parsed = autoParseFirmwareBytes(bytes, image.fileName);
  if (!parsed.valid) return { ok: false, reason: parsed.errors[0] ?? 'the build image is empty' };
  const check = validateEsp32Image(parsed.info, def);
  if (!check.ok) return { ok: false, reason: check.reason };
  return { ok: true, info: parsed.info };
}

/** The lines the consent prompt shows. Kept as data so a test can check that nothing is left out. */
export function consentLines(info: IdfInfo, folder: string, lang?: string): string[] {
  // English by default, so the existing callers and cases are unchanged; the build panel passes the UI language.
  const pk = makePK(lang);
  return [
    pk('bldConsentFolder', info.idfPath),
    pk('bldConsentVersion', info.version),
    pk('bldConsentProject', folder),
    pk('bldConsentCommand', 'idf.py build'),
  ];
}
