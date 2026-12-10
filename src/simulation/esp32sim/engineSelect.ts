// Decides, per board, whether the optional esp32sim engine runs it. Pure logic: no Worker, no IPC, no file access here.
// The app probes the desktop status once at startup and calls setEsp32simStatus; a later step registers the factory that
// builds the Worker-backed runner. Until both exist, every board keeps the runner it had before. A board whose kind needs
// the pinned chip ROM and has none is STOPPED (design section 4): it never runs on the built-in executor.
import { tupleFor, chipNameForId } from './engineKinds';

/** The one sentence for a chip mismatch, in the validator's own voice: the table names the chips and an id outside the table
 *  falls back to the id, so a chip nobody has taught it yet still reads correctly. Ids stay in params beside the names. */
export const CHIP_REFUSAL_EN = 'the image is built for {gotName}, this board needs {wantName}';
export const APP_ONLY_CHIP_EN = 'this file is an app image built for {gotName}, but this board needs {wantName}; rebuild the project for this chip.';

const fillChip = (tpl: string, got: number, want: number): string =>
  tpl.replace('{gotName}', chipNameForId(got) ?? String(got)).replace('{wantName}', chipNameForId(want) ?? String(want));
import { validateMergedImage, walkImage, mappedSegmentError } from './mergedImage';
import type { BoardDefinition, CpuDebugSnapshot, FirmwareBinaryInfo, TcsBoard } from '../../types/circuit';
import type { BoardRunner } from '../mcuEmulators';
import type { McuPinDriveState } from '../spiceSolver';
import type { BoardMonitor } from '../monitor';
import type { PeripheralBusCallbacks } from '../cPythonRuntime';

export type Esp32Engine = 'esp32sim' | 'interpreter' | 'generic-hex' | 'stopped' | 'not-esp32';
export interface Esp32simStatus { installed: boolean; commit?: string; license?: string; accuracyLabel?: string }
export type Esp32simFactory = (board: TcsBoard, def: BoardDefinition, callbacks: PeripheralBusCallbacks) => BoardRunner | null;

/** Chips the pinned engine build supports. Source-mode boards are never listed: there is no ESP32 compiler in the app. */
const SUPPORTED_KINDS = new Set(['esp32-c3', 'esp32-c3-supermini']);

/** Kinds that also need the pinned chip ROM (Xtensa, booted through the mask ROM from a merged flash image). */
export type RomChip = 'esp32s3' | 'esp32';
const ROM_KINDS: Readonly<Record<string, RomChip>> = {
  'esp32-s3': 'esp32s3', 'esp32-s3-n16r8': 'esp32s3', 'esp32-s3-cam-n16r8': 'esp32s3', 'xiao-esp32-s3': 'esp32s3',
  'metro-esp32-s3': 'esp32s3', 'arduino-nano-esp32': 'esp32s3', 'esp32-devkit-v1': 'esp32',
};
const roms: Record<RomChip, Uint8Array | null> = { esp32s3: null, esp32: null };
/** Display name per chip, for notices and reasons. */
const CHIP_LABEL: Record<RomChip, string> = { esp32s3: 'ESP32-S3', esp32: 'classic ESP32' };
/** The desktop-verified mask ROM bytes for a chip, or null. Kept only as bytes, only for a known chip. */
export function setEsp32simRom(chip: RomChip, bytes: Uint8Array | null): void { if (chip === 'esp32s3' || chip === 'esp32') roms[chip] = bytes instanceof Uint8Array && bytes.length > 0 ? bytes : null; }
export function getEsp32simRom(chip: string): Uint8Array | null { return chip === 'esp32s3' || chip === 'esp32' ? roms[chip] : null; }
export function romChipFor(kind: string): RomChip | null { return Object.prototype.hasOwnProperty.call(ROM_KINDS, kind) ? ROM_KINDS[kind] : null; }
/** Why a ROM is absent, per chip, kept only to word the Sim notice. 'old-desktop': the bridge has no ROM call. 'missing': the call failed or returned nothing usable. 'not-served': the page's own server does not publish this ROM, which is a deployment fault and not a bad file. */
export type RomIssue = 'missing' | 'old-desktop' | 'not-served';
const romIssues: Record<RomChip, RomIssue> = { esp32s3: 'missing', esp32: 'missing' };
export function setEsp32simRomIssue(chip: RomChip, i: RomIssue): void { romIssues[chip] = i === 'old-desktop' ? 'old-desktop' : i === 'not-served' ? 'not-served' : 'missing'; }
/** True when this kind has an engine row: a SUPPORTED_KINDS member, or a ROM kind. Exported so a test can enumerate the catalog. */
export const esp32simKindHasRow = (kind: string): boolean => SUPPORTED_KINDS.has(kind) || romChipFor(kind) !== null;
const kindServed = (kind: string): boolean => {
  if (SUPPORTED_KINDS.has(kind)) return true;
  const chip = romChipFor(kind);
  return chip !== null && getEsp32simRom(chip) !== null; // no ROM, no engine: the caller stops the board
};

let status: Esp32simStatus = { installed: false };
let factory: Esp32simFactory | null = null;

export function setEsp32simStatus(s: Esp32simStatus | null | undefined): void {
  status = s && s.installed === true ? { installed: true, commit: s.commit, license: s.license, accuracyLabel: s.accuracyLabel } : { installed: false };
}
export function getEsp32simStatus(): Esp32simStatus { return status; }
export function registerEsp32simFactory(f: Esp32simFactory | null): void { factory = f; }
export function getEsp32simFactory(): Esp32simFactory | null { return factory; }

/**
 * True when this board's chip family is an ESP32, read from the catalog's own family field, never from the kind's name.
 * A prefix test on the kind id is a naming convention pretending to be a type: the S3 boards named after their vendor
 * (xiao-esp32-s3, metro-esp32-s3, arduino-nano-esp32) do not start with 'esp32', and a prefix test dropped all three onto
 * the generic executor while their modal claimed the engine. Any board added later is covered by its family, not its name.
 */
export const isEsp32Family = (def: BoardDefinition): boolean => def.family === 'esp-xtensa' || def.family === 'esp-riscv';
const isEsp32 = isEsp32Family;
const hasImage = (b: TcsBoard): boolean => b.languageMode === 'hex' && !!b.firmwareBinary && b.firmwareBinary.totalBytes > 0;

export function chooseEsp32Engine(board: TcsBoard, def: BoardDefinition): Esp32Engine {
  if (!isEsp32(def)) return 'not-esp32';
  if (!hasImage(board)) return 'interpreter';
  if (status.installed && kindServed(def.kind)) return 'esp32sim';
  // Design section 4: the engine is installed and the kind needs its chip ROM, but the ROM is missing or
  // unverified - the board is STOPPED. It never falls back to the generic-hex executor and the image never runs.
  if (esp32RomFallbackReason(def.kind) !== null) return 'stopped';
  return 'generic-hex';
}

/** Fixed words (no host data) for a ROM-kind image loaded while the engine is installed but its ROM is not; null when this does not apply. */
export function esp32RomFallbackReason(kind: string): string | null {
  if (!status.installed || romChipFor(kind) === null || SUPPORTED_KINDS.has(kind)) return null;
  const chip = romChipFor(kind);
  if (chip === null || getEsp32simRom(chip) !== null) return null;
  // Three faults, three sentences: a desktop build too old to have the call, a file that is there and wrong, and a server
  // that never published the ROM. The last one is a deployment fault, and it is worded as one: there is nothing to press.
  const issue = romIssues[chip];
  if (issue === 'old-desktop') return `this desktop build cannot supply the ${CHIP_LABEL[chip]} ROM`;
  if (issue === 'not-served') return `the ${CHIP_LABEL[chip]} ROM for this board is not on the server that served this page`;
  return `the pinned ${CHIP_LABEL[chip]} ROM is missing or failed its check`;
}
/** One Sim notice when the engine was chosen for a ROM kind but its runner could not start. Never throws; fixed words, no host data. */
export function noticeEsp32StartStopped(board: TcsBoard, def: BoardDefinition, callbacks: PeripheralBusCallbacks): void {
  notice({ board, callbacks }, 'esp32sim engine stopped: the runner could not start, so this board is stopped and the image does not run', 'the engine factory returned no runner or threw');
}

/** One Sim notice when the S3 image is stopped for lack of the ROM. Never throws. */
export function noticeEsp32RomStopped(board: TcsBoard, def: BoardDefinition, callbacks: PeripheralBusCallbacks): void {
  const why = esp32RomFallbackReason(def.kind);
  const chip = romChipFor(def.kind);
  if (why && chip) notice({ board, callbacks }, `esp32sim engine stopped for the ${CHIP_LABEL[chip]}: its ROM is unavailable, so this board is stopped and the image does not run`, why);
}

/** Records on a runner which engine it is, kind and words together, unless the runner already says. */
export function setRunnerEngine(r: BoardRunner, kind: Exclude<Esp32Engine, 'not-esp32'>, force = false): void {
  if (!force && r.engineKind) return;
  r.engineKind = kind;
  r.engineName = esp32simEngineName(kind) ?? undefined;
}

/** Words for the badge. Says which engine runs; null for boards this module does not decide. */
export function esp32simEngineName(engine: Esp32Engine, s: Esp32simStatus = status): string | null {
  switch (engine) {
    case 'esp32sim': return `esp32sim engine (${s.accuracyLabel || 'generic model'}, not cycle-exact hardware)`;
    case 'interpreter': return 'Source interpreter (not the real chip)';
    case 'generic-hex': return 'Limited built-in executor (generic, few instructions)';
    case 'stopped': return 'Stopped (the image does not run)';
    default: return null;
  }
}

// ---- Image validation: the metadata check in chooseEsp32Engine is not enough, the bytes are checked before any boot. ----
// Layout of an ESP-IDF app image (esp_image_header_t, esp_app_format.h): magic 0xE9 at 0, segment_count at 1, entry_addr
// u32 LE at 4, chip_id u16 LE at 12 (ESP_CHIP_ID_ESP32C3 = 0x0005); segments start at 24, each an 8-byte header
// (load_addr u32, data_len u32) followed by data_len bytes. The pinned engine reads the same layout (esp32p4 check_image).
const MAX_IMAGE_BYTES = 4 * 1024 * 1024; // the 4 MB flash the worker is created with
const hex = (n: number): string => `0x${n.toString(16)}`;
const MERGED_HOWTO = (t: { bootloaderOffset: number }): string =>
  `Upload one merged flash image that starts at flash address 0 (bootloader at ${hex(t.bootloaderOffset)}, partition table at 0x8000, app at 0x10000), for example one made with esptool's merge_bin command.`;

/** A file that is not a .bin: one sentence on why, one on what to upload instead. */
export function wrongFileTypeReason(format: string, t: { image: 'app' | 'merged'; bootloaderOffset: number } | null): string {
  const want = t && t.image === 'merged'
    ? `Upload a merged flash image (.bin) with the bootloader at ${hex(t.bootloaderOffset)}, the partition table at 0x8000 and the app at 0x10000.`
    : 'Upload the ESP-IDF app image (.bin) built for this chip.';
  switch (format) {
    case 'ihex': return `an Intel HEX file (.hex) is for AVR-style and ARM boards, not ESP32 flash images. ${want}`;
    case 'elf': return `an .elf file is the linker output with debug data, not a flash image. ${want}`;
    case 'uf2': return `a .uf2 file is for UF2-bootloader boards such as the RP2040, not ESP32 flash images. ${want}`;
    default: return `the file is ${format}, not a .bin flash image. ${want}`;
  }
}

/** An app-only .bin (0xE9 at byte 0, no partition table at 0x8000) given to a merged-image board. Returns the refusal, or null when this is not that case. Nothing is added to the file: no bootloader or table bytes are invented. */
export function detectAppOnlyBin(b: Uint8Array, t: { chipId: number; bootloaderOffset: number }): string | null {
  if (b.length < 24 || b[0] !== 0xe9) return null;
  if (b.length > 0x8001 && b[0x8000] === 0xaa && b[0x8001] === 0x50) return null; // a partition table is there: a merged image starting at 0
  const chip = b[12] | (b[13] << 8);
  // An app-only file is the app image and nothing after it but 0xFF padding. Anything else at 0 with a bad table is a damaged merged image, which validateMergedImage words.
  const w = walkImage(b, 0, chip, b.length);
  if ('error' in w) return null;
  for (let i = w.end; i < b.length; i++) if (b[i] !== 0xff) return null;
  if (chip !== t.chipId) return fillChip(APP_ONLY_CHIP_EN, chip, t.chipId);
  return `this file looks like an app-only image (it starts with 0xE9, holds one image followed only by blank padding, and has no partition table at 0x8000), which is normally flashed at 0x10000. It could also be a bootloader on its own or a merged image that was cut short. This board needs a merged flash image, and this file does not supply a bootloader and partition table together with the app. Upload the app .bin together with its bootloader (flash address ${hex(t.bootloaderOffset)}) and partition-table (flash address 0x8000) files merged into one image, for example with esptool's merge_bin command.`;
}

/** A refusal the dialog can word in the user's language: `code` and `params` are the machine-readable half, `reason` stays the
 *  English sentence the engine's own notices carry and the fallback for a code with no table entry. */
export type ImageRefusalCode = 'chip-id' | 'file-ihex' | 'file-elf' | 'file-uf2' | 'file-other';
export type ImageCheck =
  | { ok: true; bytes: Uint8Array }
  | { ok: false; reason: string; code?: ImageRefusalCode; params?: Record<string, string | number> };

// STRUCTURAL ONLY. This is a shape and bounds check on the bytes, not a proof the image is a good or trusted firmware:
// it does not enforce a segment-count limit, the image checksum byte or the optional SHA-256 trailer. It does apply the
// engine's own two rules for flash-mapped segments (mergedImage.ts mappedSegmentError), because an image the engine refuses
// must not be offered. The engine itself decides whether the image boots.
export function validateEsp32Image(fb: FirmwareBinaryInfo | undefined, def: BoardDefinition): ImageCheck {
  // code and params are attached only when there is a code: a refusal without one must not carry the keys at all, so a
  // later reader can test for the key rather than for its value.
  const no = (reason: string, code?: ImageRefusalCode, params?: Record<string, string | number>): ImageCheck =>
    (code ? { ok: false, reason, code, params } : { ok: false, reason });
  if (!fb) return no('no firmware image is loaded');
  const row0 = tupleFor(def.kind);
  if (fb.format !== 'bin') {
    // The wrong-file-type sentence is ours, so it is wordable: a board that takes an app image gets a code, and a merged-image
    // board keeps the English reason alone until its own group of sentences is worded.
    const fmt = fb.format === 'ihex' || fb.format === 'elf' || fb.format === 'uf2' ? fb.format : 'other';
    const merged = row0?.image === 'merged';
    return merged
      ? no(wrongFileTypeReason(fb.format, row0))
      : no(wrongFileTypeReason(fb.format, row0), `file-${fmt}` as ImageRefusalCode, { format: fb.format });
  }
  const raw = fb.bytes;
  if (!Array.isArray(raw)) return no('the image bytes are missing');
  const row = tupleFor(def.kind);
  if (row && row.image === 'merged') {
    // Xtensa boards take the user's whole flash image (bootloader, partition table, apps), checked for shape only.
    if (raw.length !== fb.totalBytes) return no('the image size does not match its recorded size');
    const flashBytes = row.flashMb * 1024 * 1024;
    if (raw.length > flashBytes) return no(`the image is larger than the flash of this board: it is ${raw.length} bytes but this board has ${flashBytes} bytes (${row.flashMb} MB) of flash; upload a merged flash image no larger than that, or build for a smaller partition layout`);
    const m = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) { const v = raw[i]; if (!Number.isInteger(v) || v < 0 || v > 255) return no('the image contains a value that is not a byte'); m[i] = v; }
    const app = detectAppOnlyBin(m, row);
    if (app) return no(app);
    const mv = validateMergedImage(m, row);
    return mv.ok ? { ok: true, bytes: m } : no(`this board needs a merged flash image (bootloader at 0x${row.bootloaderOffset.toString(16)}, partition table at 0x8000, app at 0x10000): ${mv.reason}. ${MERGED_HOWTO(row)}`);
  }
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
  const want = tupleFor(def.kind)?.chipId;
  if (want === undefined || !row) return no('this chip is not supported by the engine');
  const chip = b[12] | (b[13] << 8);
  if (chip !== want) return no(fillChip(CHIP_REFUSAL_EN, chip, want), 'chip-id', { got: chip, want, gotName: chipNameForId(chip) ?? String(chip), wantName: chipNameForId(want) ?? String(want) });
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
  const mapped = mappedSegmentError(b, 0, row);
  if (mapped) return no(`the image ${mapped}`);
  return { ok: true, bytes: b };
}

// ---- Firmware blocks: the built-in runner copies every block byte by byte, so hostile blocks must be bounded first. ----
const MAX_BLOCKS = 4096;
export type BlocksCheck = { ok: true; firmware: FirmwareBinaryInfo } | { ok: false; reason: string; summary?: string };
export function sanitizeFirmwareBlocks(fb: FirmwareBinaryInfo): BlocksCheck {
  const no = (reason: string): BlocksCheck => ({ ok: false, reason });
  const blocks = (fb as { blocks?: unknown }).blocks;
  if (!Array.isArray(blocks)) return no('firmware.blocks is not a list');
  if (blocks.length > MAX_BLOCKS) return no(`firmware.blocks has more than ${MAX_BLOCKS} blocks`);
  let total = 0;
  for (const b of blocks as Array<{ address?: unknown; data?: unknown }>) {
    if (!b || typeof b !== 'object') return no('a firmware block is not an object');
    const a = b.address;
    if (typeof a !== 'number' || !Number.isInteger(a) || a < 0 || a > 0xffffffff) return no('a firmware block has an address outside 0..2^32-1');
    if (!Array.isArray(b.data)) return no('a firmware block has data that is not an array');
    if (a + b.data.length > 0x100000000) return no('a firmware block runs past the 32-bit address space');
    total += b.data.length;
    if (total > MAX_IMAGE_BYTES) return no('firmware.blocks holds more than 4 MB in total');
    for (let i = 0; i < b.data.length; i++) {
      const v = b.data[i];
      if (!Number.isInteger(v) || (v as number) < 0 || (v as number) > 255) return no('a firmware block holds a value that is not a byte');
    }
  }
  // The built-in runner loads these blocks into memory and starts at entryPoint (or baseAddress when that is 0), so an
  // entry point that no block covers is an image that runs nothing while everything looks started. That is refused with its
  // own reason rather than started empty; it is how a segmented image with a table that runs past the end of the file ends
  // up here, with no blocks to load.
  const fbAny = fb as { entryPoint?: unknown; baseAddress?: unknown };
  const rawEntry = typeof fbAny.entryPoint === 'number' && fbAny.entryPoint !== 0 ? fbAny.entryPoint : fbAny.baseAddress;
  if (typeof rawEntry === 'number') {
    if (!Number.isInteger(rawEntry) || rawEntry < 0 || rawEntry > 0xffffffff) return no('the image entry point is not an address');
    const covered = (blocks as Array<{ address: number; data: number[] }>).some((b) => rawEntry >= b.address && rawEntry < b.address + b.data.length);
    if (!covered) {
      // The words the user reads: what the image is and the two things he can do about it, with the address kept because it
      // is the one fact he can check. The summary is the sentence too, not our category for it.
      return {
        ok: false,
        summary: 'this image cannot run here',
        reason: `This image starts at 0x${rawEntry.toString(16)}, and nothing in the file covers that address, so it cannot run here. Load it with the engine, or use an image built for this board.`,
      };
    }
  }
  return { ok: true, firmware: fb };
}
/** The firmware the built-in runner may be given: the same firmware when its blocks pass, else the firmware with no blocks. */
export function safeFallbackBoard(board: TcsBoard, callbacks: PeripheralBusCallbacks): TcsBoard {
  const fb = board.firmwareBinary;
  if (!fb) return board;
  const r = sanitizeFirmwareBlocks(fb);
  if (r.ok) return board;
  notice({ board, callbacks }, r.summary ?? 'firmware blocks refused: the built-in executor starts with an empty flash', r.reason);
  return { ...board, firmwareBinary: { ...fb, blocks: [] } };
}

// ---- Stopped boards: the cause travels to the runner name, the debug snapshot and the badge tip. ----
/** Why a ROM-kind board is stopped. Each cause has its own words so nothing blames the wrong reason. */
export type Esp32StopCause = 'rom-missing' | 'start-failed' | 'image-refused' | 'run-failed';
const STOP_WORDS: Record<Esp32StopCause, string> = {
  'rom-missing': 'no verified chip ROM',
  'start-failed': 'the engine runner could not start',
  'image-refused': 'the firmware image was refused',
  'run-failed': 'the engine failed while running',
};

/** A binary-mode board stopped (design section 4): nothing steps, no pins move, no registers are claimed. */
export class StoppedBoardRunner implements BoardRunner {
  public engineKind = 'stopped' as const;
  public engineName: string;
  constructor(private readonly board: TcsBoard, private readonly boardDef: BoardDefinition, private readonly cause: Esp32StopCause) {
    this.engineName = `Stopped (${STOP_WORDS[cause]})`;
  }
  public step(): void { /* stopped: nothing runs */ }
  public getPinDrives(): Record<string, McuPinDriveState> { return {}; }
  public getDebugSnapshot(): CpuDebugSnapshot {
    return { boardId: this.board.id, engine: `${this.boardDef.familyLabel} (stopped: ${STOP_WORDS[this.cause]})`, pc: 0, sp: 0, cycles: 0, halted: true, registers: {}, unavailable: ['pc', 'sp', 'registers'] };
  }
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
  let disposed = false;
  const quietDispose = (r: BoardRunner | null): void => {
    try { void Promise.resolve(r?.dispose?.()).catch(() => undefined); } catch { /* already gone */ }
  };
  // The cause is decided by WHERE the failure happened: before the worker is ready nothing ran (start-failed);
  // an error() seen while stepping means the engine failed mid-run (run-failed).
  const useFallback = (why: string, cause: Esp32StopCause): void => {
    if (disposed || fallback) return; // after dispose nothing may be created: it would have no owner
    const p = primary; primary = null;
    quietDispose(p);
    // Design section 4 D2, per the QA decision on d5b0487: a late failure on a ROM kind stops the board loudly.
    // It never swaps to the generic executor mid-run or after; C3 keeps the labelled fallback.
    if (romChipFor(o.def.kind) !== null) {
      notice(o, 'esp32sim engine stopped: this board is stopped and the image does not run', why);
      fallback = new StoppedBoardRunner(o.board, o.def, cause);
      return;
    }
    notice(o, 'esp32sim engine stopped: this board now runs on the limited built-in executor', why);
    fallback = o.createFallback();
    setRunnerEngine(fallback, 'generic-hex', true);
  };
  try {
    primary = o.createPrimary();
    primary.ready().catch((e: unknown) => useFallback(String((e as Error)?.message ?? e), 'start-failed'));
  } catch (e) {
    useFallback(String((e as Error)?.message ?? e), 'start-failed');
  }
  const cur = (): BoardRunner | null => {
    if (disposed) return null;
    if (!fallback && primary) { const e = primary.error(); if (e) useFallback(e.message, 'run-failed'); }
    return fallback ?? primary;
  };
  return {
    get engineName() { return fallback ? fallback.engineName : esp32simEngineName('esp32sim'); },
    get engineKind() { return fallback ? fallback.engineKind : 'esp32sim'; },
    step: (dt: number) => { cur()?.step(dt); },
    getPinDrives: () => cur()?.getPinDrives() ?? {},
    getDebugSnapshot: () => {
      const c = cur();
      if (c) return c.getDebugSnapshot();
      // Disposed: a terminal snapshot. The disposed runners are not called and nothing is revived.
      return { boardId: o.board.id, engine: 'esp32sim runner (disposed)', pc: 0, sp: 0, cycles: 0, halted: true, registers: {}, unavailable: ['pc', 'sp', 'registers'] };
    },
    sendSerialRx: (t: string) => cur()?.sendSerialRx?.(t),
    getRadio: () => cur()?.getRadio?.() ?? null,
    getMonitor: () => cur()?.getMonitor?.() as BoardMonitor,
    dispose: () => {
      if (disposed) return;
      disposed = true; // set first: a pending ready() rejection must not create anything after this point
      const r = fallback ?? primary;
      primary = null;
      quietDispose(r);
    },
  } as BoardRunner;
}

/** The factory createBoardRunner calls. Validates the bytes first; any refusal is a loud notice plus the built-in runner. */
export function makeEsp32simFactory(d: { createPrimary: (board: TcsBoard, def: BoardDefinition, app: Uint8Array, callbacks: PeripheralBusCallbacks) => PrimaryRunner; createFallback: (board: TcsBoard, def: BoardDefinition, callbacks: PeripheralBusCallbacks) => BoardRunner }): Esp32simFactory {
  return (board, def, callbacks) => {
    const v = validateEsp32Image(board.firmwareBinary, def);
    if (!v.ok) {
      // A refused image on a ROM kind stops loudly (same rule as a missing ROM); C3 keeps the labelled fallback.
      if (romChipFor(def.kind) !== null) {
        notice({ board, callbacks }, 'esp32sim engine stopped: the firmware image was refused, so this board is stopped and the image does not run', v.reason);
        return new StoppedBoardRunner(board, def, 'image-refused');
      }
      notice({ board, callbacks }, 'esp32sim engine not used: the firmware image was refused, so this board runs on the limited built-in executor', v.reason);
      const fb = d.createFallback(safeFallbackBoard(board, callbacks), def, callbacks);
      setRunnerEngine(fb, 'generic-hex', true);
      return fb;
    }
    return createSupervisedEsp32Runner({ board, def, callbacks, createPrimary: () => d.createPrimary(board, def, v.bytes, callbacks), createFallback: () => d.createFallback(safeFallbackBoard(board, callbacks), def, callbacks) });
  };
}
