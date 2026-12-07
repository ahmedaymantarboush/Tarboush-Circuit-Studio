// ONE per-kind tuple table: the only place that says which engine board, flash, PSRAM, chip id and pins a board kind gets.
// The main side and the worker both read it (docs/notes/xtensa-s2-design.md, 5.1 and 5.2). The worker takes only `kind` and
// derives everything else from the row; any extra field in a message must equal the row. A kind with no row is not an
// esp32sim kind. Adding a row does NOT activate it: SUPPORTED_KINDS in engineSelect.ts is the separate switch.
import { S3_CPU_FREQ_CHOICES_MHZ, S3_CPU_FREQ_DEFAULT_MHZ } from '../guestClock';

export interface KindTuple {
  /** The board string handed to esp32sim_new. Never taken from a message. */
  engineBoard: string;
  flashMb: number;
  /** PSRAM the engine gives this kind when nothing else says otherwise (the board's own card is the first word: psramKb). */
  psramMb: number;
  /** Every PSRAM size this kind may be asked for, in MB. A message asking for any other value is refused, and 0 is "no PSRAM". */
  psramMbChoices: readonly number[];
  chip: 'esp32c3' | 'esp32' | 'esp32s3';
  /** ESP image header chip id (u16 LE at byte 12). C3 = 5 is in use today; 0 (classic) and 9 (S3) are from the ESP-IDF header and still to be read from real images (slice 3 fixtures). */
  chipId: number;
  /** Flash offset of the second-stage bootloader image in a merged flash image (engine BOOTLOADER_OFFSET: classic 0x1000, S3 and C3 0). */
  bootloaderOffset: number;
  /** What the user supplies: one app image (C3, loaded as an app) or a merged flash image (classic and S3: bootloader, table, apps; booted through the chip ROM). */
  image: 'app' | 'merged';
  /** Pins the firmware may drive (GPIO numbers). */
  outputs: readonly number[];
  /** Input-only pins: may be observed, never driven. */
  inputOnly: readonly number[];
  /** Default guest CPU frequency in MHz (guestClock.ts). Absent: this kind has no configured clock of its own. */
  cpuMhz?: number;
  /** Every CPU frequency this kind may be configured to, in MHz. A message asking for any other value is refused. */
  cpuMhzChoices?: readonly number[];
}
/**
 * Largest chip ROM ELF the worker accepts (real ones are under 1 MB). A bound, not a check of trust.
 * Worker ROM admission is SIZE + ELF MAGIC ONLY (4 bytes to ROM_MAX_BYTES, starts with 7f 45 4c 46). The worker cannot tell a genuine
 * chip ROM from any other ELF. It relies on main's ROM transport contract, landed for both Xtensa chips: the desktop bridge supplies
 * the pinned hash-verified ROM per chip, engineSelect serves a ROM kind only while its ROM is present (without one the board is
 * STOPPED and the Sim says so), and workerPool attaches those bytes. ROM bytes never come from a project, a board or a renderer message.
 * esp32-cam and esp32-s2 have no tuple and no ROM kind; they keep the labelled built-in executor (ledger known-gaps).
 */
export const ROM_MAX_BYTES = 4 * 1024 * 1024;
const range = (lo: number, hi: number): number[] => Array.from({ length: hi - lo + 1 }, (_, i) => lo + i);
// C3 outputs leave out GPIO12 to GPIO17: the ESP32-C3 datasheet pin table gives them the SPI flash functions (SPIHD, SPIWP, SPICS0, SPICLK, SPID, SPIQ). GPIO11 is VDD_SPI and is left as it was (UNVERIFIED for this board).
const C3: KindTuple = { engineBoard: 'esp32c3', flashMb: 4, psramMb: 0, psramMbChoices: [0], chip: 'esp32c3', chipId: 5, bootloaderOffset: 0, image: 'app', outputs: [...range(0, 11), ...range(18, 21)], inputOnly: [] };
/** One ESP32-S3 board row: the same chip, its own flash and PSRAM, and its own drivable pins. */
const s3Row = (flashMb: number, psramMb: number, outputs: number[]): KindTuple => ({
  engineBoard: 'none', flashMb, psramMb, psramMbChoices: [0, 2, 8], chip: 'esp32s3', chipId: 9, bootloaderOffset: 0,
  // The engine executes 240 MHz and refuses any other rate, so the row defaults to the rate that runs. The choice list
  // keeps the chip's three real rates; the ones this engine cannot execute are marked in the picker, not deleted here.
  image: 'merged', outputs, inputOnly: [], cpuMhz: S3_CPU_FREQ_DEFAULT_MHZ, cpuMhzChoices: S3_CPU_FREQ_CHOICES_MHZ,
});
export const KIND_TUPLES: Readonly<Record<string, KindTuple>> = Object.freeze({
  'esp32-c3': C3,
  'esp32-c3-supermini': C3,
  // Classic ESP32: engine board `esp32` is the bare esp32dev. GPIO 34..39 are input-only; 20, 24, 28..31 do not exist; 6..11 are the SPI flash pins and are never driven by the app.
  'esp32-devkit-v1': { engineBoard: 'esp32', flashMb: 4, psramMb: 0, psramMbChoices: [0], chip: 'esp32', chipId: 0, bootloaderOffset: 0x1000, image: 'merged', outputs: [...range(0, 5), ...range(12, 19), 21, 22, 23, ...range(25, 27), 32, 33], inputOnly: range(34, 39) },
  // ESP32-S3: GPIO 0..21 and 26..48 exist; 22..25 do not (Espressif GPIO guide, esp32s3). 26..32 are the SPI0/1 flash and PSRAM lines (datasheet GPIO priority 4) and are left out of the outputs. 35..37 are taken in 8-line (octal) SPI mode and each row that carries octal PSRAM leaves them out. 33/34 are not offered either: this board's own card lists no such pins (a quad-PSRAM devkit does drive them, ledger s3-devkit-gpio33-34-refused).
  // ESP32-S3: flash 8 MB, from this board's own catalog entry (esp32-s3 flashKb 8192, the N8/N8R2 module), not every DevKitC-1 variant; the built S3 sample is an 8 MB image.
  // ESP32-S3: engine board `none` is the bare S3. `esp32s3` is NOT an engine board name (esp32sim_new returns 0).
  // ESP32-S3 rows, one per board kind. The PSRAM size comes from the board's own card first (psramKb); psramMb here is the
  // fallback for a card that states none, and psramMbChoices is what the worker accepts (0 = the sdkconfig box unticked).
  // Pins are that board's own drivable GPIOs, not the generic S3 set: a pin the module cannot drive is not offered.
  'esp32-s3': s3Row(8, 8, [...range(0, 21), ...range(35, 48)]),
  // N16R8: the octal part owns GPIO33-37 (this repo's S3 comment above says so, and the board card marks 35/36/37 reserved),
  // and the card lists no 33/34 pin at all, so the row is exactly the card minus the reserved three - the same as the CAM row.
  'esp32-s3-n16r8': s3Row(16, 8, [...range(0, 21), ...range(38, 48)]),
  // S3-CAM N16R8: the same module with the camera on 4/5/6/7/8/9/10/11/12/13/15/16/17/18 and the microSD on 38/39/40, all
  // usable as GPIO when the camera and card are off, so they stay drivable; 35/36/37 are the octal part's.
  'esp32-s3-cam-n16r8': s3Row(16, 8, [...range(0, 21), ...range(38, 48)]),
  'xiao-esp32-s3': s3Row(8, 8, [1, 2, 3, 4, 5, 6, 7, 8, 9, 43, 44]),
  'metro-esp32-s3': s3Row(16, 8, [...range(1, 18), 21, 39, 40, 41, 42, 45, 47, 48]),
  'arduino-nano-esp32': s3Row(16, 8, [...range(1, 14), 17, 18, 21, 38, 43, 44, 47, 48]),
});
/**
 * The chip names a person reads, keyed by the engine's own chip name. This is the one place that turns an ESP image chip id
 * into words: chipNameForId walks KIND_TUPLES, so the id mapping and the names cannot drift apart.
 */
const CHIP_DISPLAY: Record<KindTuple['chip'], string> = { esp32: 'ESP32', esp32c3: 'ESP32-C3', esp32s3: 'ESP32-S3' };

/** The chip a person would name for an ESP image chip id, or null when no engine kind carries that id. */
export function chipNameForId(id: number): string | null {
  for (const t of Object.values(KIND_TUPLES)) if (t.chipId === id) return CHIP_DISPLAY[t.chip] ?? null;
  return null;
}

export function tupleFor(kind: unknown): KindTuple | null {
  return typeof kind === 'string' && Object.prototype.hasOwnProperty.call(KIND_TUPLES, kind) ? KIND_TUPLES[kind] : null;
}
/** Every pin in the list must be an allowed pin of the row: drivable pins for outputs, drivable plus input-only for inputs. */
export function pinsAllowed(t: KindTuple, outputPins: readonly number[], inputPins: readonly number[]): boolean {
  const out = new Set(t.outputs); const inn = new Set([...t.outputs, ...t.inputOnly]);
  return outputPins.every((p) => out.has(p)) && inputPins.every((p) => inn.has(p));
}
/** Structural header check of an ESP app image against a row: magic 0xE9, chip id at byte 12, and the size bound. Shape only. */
export function appHeaderError(app: Uint8Array, t: KindTuple): string | null {
  if (app.length < 24) return 'image is shorter than the 24-byte header';
  if (app.length > t.flashMb * 1024 * 1024) return 'image is larger than the flash of this board';
  if (app[0] !== 0xe9) return 'image does not start with the app-image magic byte';
  const chip = app[12] | (app[13] << 8);
  if (chip !== t.chipId) return `image is built for chip id ${chip}, this board needs ${t.chipId}`;
  const u32 = (o: number) => (app[o] | (app[o + 1] << 8) | (app[o + 2] << 16) | (app[o + 3] << 24)) >>> 0;
  if (u32(4) === 0) return 'image has no entry point';
  const segs = app[1];
  if (segs < 1 || segs > 16) return 'image segment count is outside 1..16';
  let off = 24;
  for (let i = 0; i < segs; i++) {
    if (off + 8 > app.length) return 'a segment header runs past the end of the image';
    off += 8 + u32(off + 4);
    if (off > app.length) return 'a segment runs past the end of the image';
  }
  return null;
}

/** Console bounds (S4). The engine's own output queue has no cap, so the host drains it every slice and keeps only what fits here. */
export const SERIAL_MAX_MESSAGES = 256;   // outbox messages examined per drain
export const SERIAL_MAX_CHUNK = 64 * 1024; // characters kept from one serial message
/** Most console UART TX edges one drives message may carry: one advance runs at most ADVANCE_MAX_MS (100 ms) and the
    worker entry caps the baud at 4,000,000, so a window holds at most 400,000 bit-times, plus one edge. Worker and
    proxy share this bound, so valid firmware output at maximum baud over a maximum advance always fits one message. */
export const UART_EDGES_PER_FRAME_MAX = 400_001;
/** Most LEDC/PWM edges one pin may emit in one run window. LEDC hardware reaches 40 MHz (8 M edges in a
    maximum 100 ms advance), far past what an edge consumer can use; the cap truncates and counts loudly
    (pwmDroppedEdges), and the averaged-duty path is untouched. 100 k covers 500 kHz PWM over a max advance. */
export const PWM_EDGES_PER_PIN_WINDOW_MAX = 100_000;
/** Most LEDC/PWM edges one drives message may carry across all pins; the worker and the proxy share the bound. */
export const PWM_EDGES_PER_FRAME_MAX = 200_000;
export const SERIAL_MAX_TOTAL = 256 * 1024; // characters kept per drain
export const SERIAL_MAX_MESSAGE_BYTES = 512 * 1024; // raw bytes of one outbox message that are decoded and parsed; a larger one is dropped unread
export const SERIAL_MAX_PROCESS = 1024 * 1024; // raw bytes decoded and parsed per drain in total; later messages are dropped unread
export const SERIAL_MAX_INPUT = 1024;      // characters per input message
export const SERIAL_SOURCES = ['usb', 'uart0', 'uart1'] as const;
export type SerialSource = (typeof SERIAL_SOURCES)[number];
export interface SerialChunk { src: SerialSource; data: string }
export interface SerialBatch { chunks: SerialChunk[]; dropped: number }
