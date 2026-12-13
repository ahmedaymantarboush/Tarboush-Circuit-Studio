// Turns the optional esp32sim engine on, once, at startup. Nothing here runs until the app calls activateEsp32sim, and
// nothing is registered unless the desktop reports the engine as installed AND its module passes the structural ABI check.
// The factory it registers always has a built-in fallback: any later failure ends with the board on the limited executor.
import type { BoardDefinition, TcsBoard } from '../../types/circuit';
import type { BoardRunner } from '../mcuEmulators';
import type { PeripheralBusCallbacks } from '../cPythonRuntime';
import { LIMITS } from './workerEntry';
import { inspectEngineBytes } from './moduleAbi';
import { createWorkerRunnerFactory, describeWorkerRefusal, type WorkerRefusal, type WorkerSlots } from './workerPool';
import type { WorkerPort } from './asyncRunner';
import { getEsp32simFactory, getEsp32simRom, makeEsp32simFactory, registerEsp32simFactory, romChipFor, setEsp32simRom, setEsp32simRomIssue, setEsp32simStatus, type PrimaryRunner } from './engineSelect';
import { tupleFor } from './engineKinds';

/** ESP32-C3 has GPIO0..GPIO21. The same list is observed and driven. */
/** Fallback pin list for a kind with no row: the C3 list without GPIO12 to GPIO17 (SPI flash lines, ESP32-C3 datasheet pin table). */
export const C3_PINS: number[] = [...Array.from({ length: 12 }, (_, i) => i), 18, 19, 20, 21];

/** The sentence a board gets when the pool handed it no worker: the one cause the pool reported, or the sentence that says
    the pool reported none at all (which is a pool bug, not a board fault). Exported because the seam between a refusal and the
    words a person reads is exactly where a reason goes missing, and it gets its own case. */
export function noWorkerSentence(boardId: string, refusal: WorkerRefusal | null, live: number, max: number): string {
  return refusal
    ? describeWorkerRefusal(boardId, refusal, live, max)
    : `board ${boardId} got no esp32sim worker, and the pool gave no reason (this is a bug in the pool)`;
}

/** The ROM calls are optional: an older desktop has none, and a binary-mode board of that chip is then STOPPED (design section 4), never the built-in executor. */
export interface Esp32simBridge { status(): Promise<unknown>; engine(): Promise<unknown>; romS3?(): Promise<unknown>; romClassic?(): Promise<unknown> }
export interface ActivateDeps {
  /** Candidate bridges in the order to try them: the first that reports the engine installed is the one used. */
  apis: Esp32simBridge[];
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
  // The first bridge that reports the engine installed wins, and the engine and ROMs then come from that same bridge.
  // A loopback dev endpoint that answers not-ok (a static build served on 127.0.0.1 has none) must not hide the assets the
  // page's own server publishes, which is the one deployment a built copy has.
  let api: Esp32simBridge | null = null;
  let st: Record<string, unknown> | null = null;
  for (const cand of d.apis) {
    try {
      const r = await cand.status();
      if (!isRec(r) || r.ok !== true || !isRec(r.data) || r.data.installed !== true) continue;
      api = cand; st = r.data; break;
    } catch { continue; }
  }
  if (!api || !st) return 'unavailable';
  try {
    const r = await api.engine();
    if (!isRec(r) || r.ok !== true || !isRec(r.data)) throw new Error('engine reply');
    const w = r.data.wasm;
    if (!(w instanceof Uint8Array) || w.length === 0 || w.length > LIMITS.wasmBytes) throw new Error('engine bytes');
    inspectEngineBytes(w);
    wasmBytes = w;
  } catch { wasmBytes = null; setEsp32simStatus({ installed: false }); return 'refused'; }
  // The Xtensa chips boot through their mask ROM. Without a verified ROM those kinds stay off the engine; the C3 does not need one.
  for (const chip of ['esp32s3', 'esp32'] as const) {
    const call = chip === 'esp32s3' ? api.romS3 : api.romClassic;
    setEsp32simRom(chip, null);
    setEsp32simRomIssue(chip, call ? 'missing' : 'old-desktop');
    try {
      const r = call ? await call() : null;
      if (isRec(r) && r.ok === true && isRec(r.data) && r.data.rom instanceof Uint8Array && r.data.rom.length > 0) setEsp32simRom(chip, r.data.rom);
      // A bridge that knows why it has no ROM says so: the served-asset bridge can tell a file the server does not publish
      // from one that is there and wrong, and those are two different faults with two different sentences.
      else if (isRec(r) && r.romIssue === 'not-served') setEsp32simRomIssue(chip, 'not-served');
    } catch { setEsp32simRom(chip, null); }
  }
  setEsp32simStatus({ installed: true, commit: String(st.commit ?? ''), license: String(st.license ?? ''), accuracyLabel: typeof st.accuracyLabel === 'string' ? st.accuracyLabel : undefined });
  // The pool reports the one reason it refused; the throw below says that reason and the board, not three guesses.
  let lastRefusal: WorkerRefusal | null = null;
  const pool = createWorkerRunnerFactory({
    onRefuse: (why) => { lastRefusal = why; },
    slots: d.slots, getWasm: () => wasmBytes, createPort: d.createPort,
    romFor: (kind) => { const chip = romChipFor(kind); return chip ? getEsp32simRom(chip) : null; },
    // Pins come from the kind's row: what firmware may drive, and what it may only observe (input-only pins).
    pinsFor: (_b, def) => { const t = tupleFor(def.kind); return t ? { outputPins: [...t.outputs], inputPins: [...t.outputs, ...t.inputOnly] } : { outputPins: C3_PINS, inputPins: C3_PINS }; },
  });
  registerEsp32simFactory(makeEsp32simFactory({
    createPrimary: (board, def, app, callbacks) => {
      lastRefusal = null;
      const r = pool(board, def, app, callbacks.onSerialOut);
      if (!r) throw new Error(noWorkerSentence(board.id, lastRefusal, d.slots.live(), d.slots.max));
      return r as unknown as PrimaryRunner;
    },
    createFallback: d.createFallback,
  }));
  return 'active';
}
