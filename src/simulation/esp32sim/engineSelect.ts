// Decides, per board, whether the optional esp32sim engine runs it. Pure logic: no Worker, no IPC, no file access here.
// The app probes the desktop status once at startup and calls setEsp32simStatus; a later step registers the factory that
// builds the Worker-backed runner. Until both exist, every board keeps the runner it had before.
import type { BoardDefinition, FirmwareBinaryInfo, TcsBoard } from '../../types/circuit';
import type { BoardRunner } from '../mcuEmulators';
import type { PeripheralBusCallbacks } from '../cPythonRuntime';

export type Esp32Engine = 'esp32sim' | 'interpreter' | 'generic-hex' | 'not-esp32';
export interface Esp32simStatus { installed: boolean; commit?: string; license?: string; accuracyLabel?: string }
export type Esp32simFactory = (board: TcsBoard, def: BoardDefinition, callbacks: PeripheralBusCallbacks) => BoardRunner | null;

/** Chips the pinned engine build supports. Source-mode boards are never listed: there is no ESP32 compiler in the app. */
const SUPPORTED_KINDS = new Set(['esp32-c3', 'esp32-c3-supermini']);

let status: Esp32simStatus = { installed: false };
let factory: Esp32simFactory | null = null;

export function setEsp32simStatus(s: Esp32simStatus | null | undefined): void {
  status = s && s.installed === true ? { installed: true, commit: s.commit, license: s.license, accuracyLabel: s.accuracyLabel } : { installed: false };
}
export function getEsp32simStatus(): Esp32simStatus { return status; }
export function registerEsp32simFactory(f: Esp32simFactory | null): void { factory = f; }
export function getEsp32simFactory(): Esp32simFactory | null { return factory; }

const isEsp32 = (def: BoardDefinition): boolean => def.kind.startsWith('esp32');
const hasImage = (b: TcsBoard): boolean => b.languageMode === 'hex' && !!b.firmwareBinary && b.firmwareBinary.totalBytes > 0;

export function chooseEsp32Engine(board: TcsBoard, def: BoardDefinition): Esp32Engine {
  if (!isEsp32(def)) return 'not-esp32';
  if (!hasImage(board)) return 'interpreter';
  if (status.installed && SUPPORTED_KINDS.has(def.kind)) return 'esp32sim';
  return 'generic-hex';
}

/** Words for the badge. Says which engine runs; null for boards this module does not decide. */
export function esp32simEngineName(engine: Esp32Engine, s: Esp32simStatus = status): string | null {
  switch (engine) {
    case 'esp32sim': return `esp32sim engine (${s.accuracyLabel || 'generic model'}, not cycle-exact hardware)`;
    case 'interpreter': return 'Source interpreter (not the real chip)';
    case 'generic-hex': return 'Limited built-in executor (generic, few instructions)';
    default: return null;
  }
}

// ---- Image validation: the metadata check in chooseEsp32Engine is not enough, the bytes are checked before any boot. ----
// Layout of an ESP-IDF app image (esp_image_header_t, esp_app_format.h): magic 0xE9 at 0, segment_count at 1, entry_addr
// u32 LE at 4, chip_id u16 LE at 12 (ESP_CHIP_ID_ESP32C3 = 0x0005); segments start at 24, each an 8-byte header
// (load_addr u32, data_len u32) followed by data_len bytes. The pinned engine reads the same layout (esp32p4 check_image).
const MAX_IMAGE_BYTES = 4 * 1024 * 1024; // the 4 MB flash the worker is created with
const CHIP_ID: Record<string, number> = { 'esp32-c3': 5, 'esp32-c3-supermini': 5 };
export type ImageCheck = { ok: true; bytes: Uint8Array } | { ok: false; reason: string };

export function validateEsp32Image(fb: FirmwareBinaryInfo | undefined, def: BoardDefinition): ImageCheck {
  const no = (reason: string): ImageCheck => ({ ok: false, reason });
  if (!fb) return no('no firmware image is loaded');
  if (fb.format !== 'bin') return no(`the image is ${fb.format}, not a raw ESP-IDF app image (.bin)`);
  const raw = fb.bytes;
  if (!Array.isArray(raw)) return no('the image bytes are missing');
  if (raw.length !== fb.totalBytes) return no('the image size does not match its recorded size');
  if (raw.length < 24) return no('the image is shorter than the 24-byte header');
  if (raw.length > MAX_IMAGE_BYTES) return no('the image is larger than the 4 MB flash');
  const b = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) {
    const v = raw[i];
    if (!Number.isInteger(v) || v < 0 || v > 255) return no('the image contains a value that is not a byte');
    b[i] = v;
  }
  if (b[0] !== 0xe9) return no('the image does not start with the app-image magic byte');
  const want = CHIP_ID[def.kind];
  if (want === undefined) return no('this chip is not supported by the engine');
  const chip = b[12] | (b[13] << 8);
  if (chip !== want) return no(`the image is built for chip id ${chip}, this board needs ${want}`);
  const u32 = (o: number) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
  if (u32(4) === 0) return no('the image has no entry point');
  const segs = b[1];
  if (segs < 1) return no('the image has no segments');
  let off = 24;
  for (let i = 0; i < segs; i++) {
    if (off + 8 > b.length) return no('a segment header runs past the end of the image');
    off += 8 + u32(off + 4);
    if (off > b.length) return no('a segment runs past the end of the image');
  }
  return { ok: true, bytes: b };
}

// ---- Runner supervision: the badge reads engineName from the runner that is actually running. ----
export type PrimaryRunner = BoardRunner & { error(): Error | null; ready(): Promise<void> };
export interface SupervisedOptions {
  board: TcsBoard; def: BoardDefinition; callbacks: PeripheralBusCallbacks;
  createPrimary: () => PrimaryRunner; createFallback: () => BoardRunner;
}

function notice(o: { board: TcsBoard; callbacks: PeripheralBusCallbacks }, summary: string, detail?: string): void {
  try { o.callbacks.onProtocolEvent({ bus: 'Sim', boardId: o.board.id, summary, detail } as never); } catch { /* a listener failure must not stop the fallback */ }
}

export function createSupervisedEsp32Runner(o: SupervisedOptions): BoardRunner {
  let primary: PrimaryRunner | null = null;
  let fallback: BoardRunner | null = null;
  const useFallback = (why: string): void => {
    if (fallback) return;
    const p = primary; primary = null;
    try { void Promise.resolve(p?.dispose?.()).catch(() => undefined); } catch { /* already gone */ }
    notice(o, 'esp32sim engine stopped: this board now runs on the limited built-in executor', why);
    fallback = o.createFallback();
    fallback.engineName ??= esp32simEngineName('generic-hex') ?? undefined;
  };
  try {
    primary = o.createPrimary();
    primary.ready().catch((e: unknown) => useFallback(String((e as Error)?.message ?? e)));
  } catch (e) {
    useFallback(String((e as Error)?.message ?? e));
  }
  const cur = (): BoardRunner => {
    if (!fallback && primary) { const e = primary.error(); if (e) useFallback(e.message); }
    return fallback ?? primary!;
  };
  return {
    get engineName() { return fallback ? fallback.engineName : esp32simEngineName('esp32sim'); },
    step: (dt: number) => cur().step(dt),
    getPinDrives: () => cur().getPinDrives(),
    getDebugSnapshot: () => cur().getDebugSnapshot(),
    sendSerialRx: (t: string) => cur().sendSerialRx?.(t),
    getRadio: () => cur().getRadio?.() ?? null,
    dispose: () => { try { void Promise.resolve((fallback ?? primary)?.dispose?.()).catch(() => undefined); } catch { /* ignore */ } },
  } as BoardRunner;
}

/** The factory createBoardRunner calls. Validates the bytes first; any refusal is a loud notice plus the built-in runner. */
export function makeEsp32simFactory(d: { createPrimary: (board: TcsBoard, def: BoardDefinition, app: Uint8Array, callbacks: PeripheralBusCallbacks) => PrimaryRunner; createFallback: (board: TcsBoard, def: BoardDefinition, callbacks: PeripheralBusCallbacks) => BoardRunner }): Esp32simFactory {
  return (board, def, callbacks) => {
    const v = validateEsp32Image(board.firmwareBinary, def);
    if (!v.ok) {
      notice({ board, callbacks }, 'esp32sim engine not used: the firmware image was refused, so this board runs on the limited built-in executor', v.reason);
      const fb = d.createFallback(board, def, callbacks);
      fb.engineName ??= esp32simEngineName('generic-hex') ?? undefined;
      return fb;
    }
    return createSupervisedEsp32Runner({ board, def, callbacks, createPrimary: () => d.createPrimary(board, def, v.bytes, callbacks), createFallback: () => d.createFallback(board, def, callbacks) });
  };
}
