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
import { getEsp32simFactory, makeEsp32simFactory, registerEsp32simFactory, setEsp32simStatus, type PrimaryRunner } from './engineSelect';
import { pinsForKind } from './engineKinds';

/** ESP32-C3 has GPIO0..GPIO21. The same list is observed and driven. */
export const C3_PINS: number[] = Array.from({ length: 22 }, (_, i) => i);

export interface Esp32simBridge { status(): Promise<unknown>; engine(): Promise<unknown> }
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
  setEsp32simStatus({ installed: true, commit: String(st.commit ?? ''), license: String(st.license ?? ''), accuracyLabel: typeof st.accuracyLabel === 'string' ? st.accuracyLabel : undefined });
  const pool = createWorkerRunnerFactory({
    slots: d.slots, getWasm: () => wasmBytes, createPort: d.createPort,
    pinsFor: (_board, def) => pinsForKind(def.kind) ?? { outputPins: [], inputPins: [] }, // a kind with no tuple row gets no pins (workerPool refuses it first)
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
