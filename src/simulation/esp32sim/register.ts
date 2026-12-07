// Turns the optional esp32sim engine on, once, at startup. Nothing here runs until the app calls activateEsp32sim, and
// nothing is registered unless the desktop reports the engine as installed AND its module passes the structural ABI check.
// The factory it registers always has a built-in fallback: any later failure ends with the board on the limited executor.
import type { BoardDefinition, TcsBoard } from '../../types/circuit';
import type { BoardRunner } from '../mcuEmulators';
import type { PeripheralBusCallbacks } from '../cPythonRuntime';
import { LIMITS } from './workerEntry';
import { inspectEngineBytes } from './moduleAbi';
import { createWorkerRunnerFactory, type WorkerSlots } from './workerPool';
import type { WorkerPort } from './asyncRunner';
import { getEsp32simFactory, getEsp32simRom, makeEsp32simFactory, registerEsp32simFactory, romChipFor, setEsp32simRom, setEsp32simRomIssue, setEsp32simStatus, type PrimaryRunner } from './engineSelect';
import { tupleFor } from './engineKinds';

/** ESP32-C3 has GPIO0..GPIO21. The same list is observed and driven. */
/** Fallback pin list for a kind with no row: the C3 list without GPIO12 to GPIO17 (SPI flash lines, ESP32-C3 datasheet pin table). */
export const C3_PINS: number[] = [...Array.from({ length: 12 }, (_, i) => i), 18, 19, 20, 21];

/** The ROM calls are optional: an older desktop has none, and a binary-mode board of that chip is then STOPPED (design section 4), never the built-in executor. */
export interface Esp32simBridge { status(): Promise<unknown>; engine(): Promise<unknown>; romS3?(): Promise<unknown>; romClassic?(): Promise<unknown>;
  /** The in-app ROM download (loopback web bridge only): read progress, and start or resume it. */
  romFetchState?(name: RomChipName): Promise<unknown>; romFetchStart?(name: RomChipName): Promise<unknown> }
export type RomChipName = 'rom-esp32s3' | 'rom-esp32';
export interface ActivateDeps {
  api: Esp32simBridge | undefined;
  /** ONE instance for the whole app: the cap is global. */
  slots: WorkerSlots;
  createPort: () => WorkerPort;
  createFallback: (board: TcsBoard, def: BoardDefinition, callbacks: PeripheralBusCallbacks) => BoardRunner;
}
export type Activation = 'active' | 'unavailable' | 'refused';

const isRec = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
let wasmBytes: Uint8Array | null = null;

export async function activateEsp32sim(d: ActivateDeps): Promise<Activation> {
  if (getEsp32simFactory()) return 'active'; // once
  if (!d.api) return 'unavailable';
  let st: Record<string, unknown>;
  try {
    const r = await d.api.status();
    if (!isRec(r) || r.ok !== true || !isRec(r.data) || r.data.installed !== true) return 'unavailable';
    st = r.data;
  } catch { return 'unavailable'; }
  try {
    const r = await d.api.engine();
    if (!isRec(r) || r.ok !== true || !isRec(r.data)) throw new Error('engine reply');
    const w = r.data.wasm;
    if (!(w instanceof Uint8Array) || w.length === 0 || w.length > LIMITS.wasmBytes) throw new Error('engine bytes');
    inspectEngineBytes(w);
    wasmBytes = w;
  } catch { wasmBytes = null; setEsp32simStatus({ installed: false }); return 'refused'; }
  // The Xtensa chips boot through their mask ROM. Without a verified ROM those kinds stay off the engine; the C3 does not need one.
  for (const chip of ['esp32s3', 'esp32'] as const) {
    const call = chip === 'esp32s3' ? d.api.romS3 : d.api.romClassic;
    setEsp32simRom(chip, null);
    setEsp32simRomIssue(chip, call ? 'missing' : 'old-desktop');
    try {
      const r = call ? await call() : null;
      if (isRec(r) && r.ok === true && isRec(r.data) && r.data.rom instanceof Uint8Array && r.data.rom.length > 0) setEsp32simRom(chip, r.data.rom);
    } catch { setEsp32simRom(chip, null); }
  }
  setEsp32simStatus({ installed: true, commit: String(st.commit ?? ''), license: String(st.license ?? ''), accuracyLabel: typeof st.accuracyLabel === 'string' ? st.accuracyLabel : undefined });
  const pool = createWorkerRunnerFactory({
    slots: d.slots, getWasm: () => wasmBytes, createPort: d.createPort,
    romFor: (kind) => { const chip = romChipFor(kind); return chip ? getEsp32simRom(chip) : null; },
    // Pins come from the kind's row: what firmware may drive, and what it may only observe (input-only pins).
    pinsFor: (_b, def) => { const t = tupleFor(def.kind); return t ? { outputPins: [...t.outputs], inputPins: [...t.outputs, ...t.inputOnly] } : { outputPins: C3_PINS, inputPins: C3_PINS }; },
  });
  registerEsp32simFactory(makeEsp32simFactory({
    createPrimary: (board, def, app, callbacks) => {
      const r = pool(board, def, app, callbacks.onSerialOut);
      if (!r) throw new Error('no esp32sim worker is available (engine bytes, worker cap or worker creation)');
      return r as unknown as PrimaryRunner;
    },
    createFallback: d.createFallback,
  }));
  return 'active';
}

/**
 * After an in-app ROM download: load the ROM the bridge now serves, so a board that was stopped for a missing ROM can run
 * without a page reload. Answers whether the ROM is now present. Nothing else is touched: the factory and the worker pool
 * already read the ROM through getEsp32simRom at runner creation, so the next run of that board picks these bytes up.
 */
export async function reloadEsp32simRom(api: Esp32simBridge | undefined, chip: 'esp32s3' | 'esp32'): Promise<boolean> {
  const call = chip === 'esp32s3' ? api?.romS3 : api?.romClassic;
  if (!call) { setEsp32simRom(chip, null); setEsp32simRomIssue(chip, 'old-desktop'); return false; }
  try {
    const r = await call();
    if (isRec(r) && r.ok === true && isRec(r.data) && r.data.rom instanceof Uint8Array && r.data.rom.length > 0) { setEsp32simRom(chip, r.data.rom); return true; }
  } catch { /* reported as missing below */ }
  setEsp32simRom(chip, null);
  setEsp32simRomIssue(chip, 'missing');
  return false;
}
