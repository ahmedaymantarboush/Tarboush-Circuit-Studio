/** Client for the local ESP-IDF build routes. Every call is a POST. Nothing here runs by itself: each function is called from a button the user pressed. */
import { studioCall } from './studioBackend';
import { autoParseFirmwareBytes } from '../simulation/firmwareParsers';
import { validateEsp32Image } from '../simulation/esp32sim/engineSelect';
import type { BoardDefinition, FirmwareBinaryInfo } from '../types/circuit';

export interface IdfInfo { idfPath: string; version: string; toolsPath?: string }
export interface IdfBuildResult { ok: true; header: string; log: string; truncated: boolean; bin?: string }
export interface IdfImage { fileName: string; base64: string; parts: { offset: number; file: string; size: number }[] }

export const idf = {
  /** Runs the user's export script to read the version. Only call it after the user asked to check. */
  info: () => studioCall<IdfInfo>('POST', '/idf/info', {}),
  /** Saves the folder, then checks it (which runs its export script). */
  setPath: (path: string | null) => studioCall<IdfInfo | Record<string, never>>('POST', '/idf/path', { path }),
  /** `confirmed` is the exact path and version the user was just shown. The server refuses if either changed. */
  build: (folder: string, confirmed: { idfPath: string; version: string }) => studioCall<IdfBuildResult>('POST', '/idf/build', { folder, command: 'build', confirmed }),
  cancel: () => studioCall<{ canceled: boolean }>('POST', '/idf/cancel', {}),
  image: (folder: string) => studioCall<IdfImage>('POST', '/idf/image', { folder }),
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
export function consentLines(info: IdfInfo, folder: string): string[] {
  return [
    `ESP-IDF folder: ${info.idfPath}`,
    `ESP-IDF version: ${info.version}`,
    `Project folder: ${folder}`,
    'Command: idf.py build',
  ];
}
