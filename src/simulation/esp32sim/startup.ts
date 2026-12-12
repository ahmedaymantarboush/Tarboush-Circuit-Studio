// The only place that connects the esp32sim runtime to the app: the desktop bridge, one global worker cap, the bundled worker
// and the built-in fallback runner. A browser uses the loopback dev endpoint when it is on one, and otherwise the engine and
// ROMs the page's own server publishes; with neither, this does nothing and every board keeps its built-in executor.
import { GenericArmRiscvHexRunner, type BoardRunner } from '../mcuEmulators';
import { activateEsp32sim } from './register';
import { safeFallbackBoard, setRunnerEngine } from './engineSelect';
import { WorkerSlots } from './workerPool';
import { createEsp32simPort } from './workerPort';
import { pickBridges } from './webBridge';

const slots = new WorkerSlots(); // one instance for the whole app
let started: Promise<unknown> | null = null;

export function startEsp32sim(): Promise<unknown> {
  if (started) return started;
  const g = globalThis as unknown as Parameters<typeof pickBridges>[0];
  // Desktop bridge first; in a browser on a loopback host (npm start) the local web endpoint; otherwise the published assets.
  // Every candidate is offered, in that order, and activation takes the first one that answers with the engine installed.
  const apis = pickBridges({ tarboushDesktop: g.tarboushDesktop, location: g.location, fetch: g.fetch?.bind(globalThis) });
  started = activateEsp32sim({
    apis, slots, createPort: createEsp32simPort,
    createFallback: (board, _def, callbacks): BoardRunner => {
      const g = new GenericArmRiscvHexRunner(board, _def, safeFallbackBoard(board, callbacks).firmwareBinary!, callbacks);
      setRunnerEngine(g, 'generic-hex', true);
      return g;
    },
  }).catch(() => 'unavailable');
  return started;
}
