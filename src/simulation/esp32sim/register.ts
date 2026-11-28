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
import { getEsp32simFactory, getEsp32simRom, makeEsp32simFactory, registerEsp32simFactory, setEsp32simRom, setEsp32simRomIssue, setEsp32simStatus, type PrimaryRunner } from './engineSelect';
import { tupleFor } from './engineKinds';

/** ESP32-C3 has GPIO0..GPIO21. The same list is observed and driven. */
/** Fallback pin list for a kind with no row: the C3 list without GPIO12 to GPIO17 (SPI flash lines, ESP32-C3 datasheet pin table). */
export const C3_PINS: number[] = [...Array.from({ length: 12 }, (_, i) => i), 18, 19, 20, 21];

/** romS3 is optional: an older desktop has no ROM call, and a binary-mode S3 is then STOPPED (design section 4), never the built-in executor. */
export interface Esp32simBridge { status(): Promise<unknown>; engine(): Promise<unknown>; romS3?(): Promise<unknown> }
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
  // The S3 boots through its mask ROM. Without a verified ROM the S3 stays off the engine; the C3 does not need one.
  setEsp32simRom('esp32s3', null);
  setEsp32simRomIssue(d.api.romS3 ? 'missing' : 'old-desktop');
  try {
    const r = d.api.romS3 ? await d.api.romS3() : null;
    if (isRec(r) && r.ok === true && isRec(r.data) && r.data.rom instanceof Uint8Array && r.data.rom.length > 0) setEsp32simRom('esp32s3', r.data.rom);
  } catch { setEsp32simRom('esp32s3', null); }
  setEsp32simStatus({ installed: true, commit: String(st.commit ?? ''), license: String(st.license ?? ''), accuracyLabel: typeof st.accuracyLabel === 'string' ? st.accuracyLabel : undefined });
  const pool = createWorkerRunnerFactory({
    slots: d.slots, getWasm: () => wasmBytes, createPort: d.createPort,
    romFor: (kind) => (kind === 'esp32-s3' ? getEsp32simRom('esp32s3') : null),
    // Pins come from the kind's row: what firmware may drive, and what it may only observe (input-only pins).
    pinsFor: (_b, def) => { const t = tupleFor(def.kind); return t ? { outputPins: [...t.outputs], inputPins: [...t.outputs, ...t.inputOnly] } : { outputPins: C3_PINS, inputPins: C3_PINS }; },
  });
  registerEsp32simFactory(makeEsp32simFactory({
    createPrimary: (board, def, app) => {
      const r = pool(board, def, app);
      if (!r) throw new Error('no esp32sim worker is available (engine bytes, worker cap or worker creation)');
      return r as unknown as PrimaryRunner;
    },
    createFallback: d.createFallback,
  }));
  return 'active';
}
