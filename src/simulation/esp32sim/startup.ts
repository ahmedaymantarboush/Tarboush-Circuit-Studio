// The only place that connects the esp32sim runtime to the app: the desktop bridge, one global worker cap, the bundled worker
// and the built-in fallback runner. In a plain browser there is no bridge, so this does nothing.
import { GenericArmRiscvHexRunner, type BoardRunner } from '../mcuEmulators';
import { activateEsp32sim, type Esp32simBridge } from './register';
import { safeFallbackBoard, setRunnerEngine } from './engineSelect';
import { WorkerSlots } from './workerPool';
import { createEsp32simPort } from './workerPort';

const slots = new WorkerSlots(); // one instance for the whole app
let started: Promise<unknown> | null = null;

export function startEsp32sim(): Promise<unknown> {
  if (started) return started;
  const api = (globalThis as unknown as { tarboushDesktop?: { esp32sim?: Esp32simBridge } }).tarboushDesktop?.esp32sim;
  started = activateEsp32sim({
    api, slots, createPort: createEsp32simPort,
    createFallback: (board, _def, callbacks): BoardRunner => {
      const g = new GenericArmRiscvHexRunner(board, _def, safeFallbackBoard(board, callbacks).firmwareBinary!, callbacks);
      setRunnerEngine(g, 'generic-hex', true);
      return g;
    },
  }).catch(() => 'unavailable');
  return started;
}
