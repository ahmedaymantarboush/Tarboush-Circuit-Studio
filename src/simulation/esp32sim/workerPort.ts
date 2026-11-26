// Creates the one bundled worker. The URL form below is what lets vite bundle worker.ts and emit it by name.
import type { WorkerPort } from './asyncRunner';

export function createEsp32simPort(): WorkerPort {
  return new Worker(new URL('./esp32simWorker.ts', import.meta.url), { type: 'module', name: 'esp32sim' }) as unknown as WorkerPort;
}
