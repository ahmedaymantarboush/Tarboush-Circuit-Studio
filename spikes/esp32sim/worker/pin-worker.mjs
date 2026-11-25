// Browser/Electron module Worker shim for the pin worker core (same core as pins/node-pin-worker.mjs).
import { createPinEmu } from './pins/esp32-pins.mjs';
import { createPinWorkerHandler } from './pins/pinWorkerCore.mjs';
import { createJitHost } from './sim/jit.mjs';
const wasmBytes = fetch('sim/esp32sim.wasm').then((r) => r.arrayBuffer());
const handle = createPinWorkerHandler({ createEmu: async (o) => createPinEmu({ wasmBytes: await wasmBytes, createJitHost, ...o }) });
self.onmessage = (ev) => handle(ev.data, (m) => self.postMessage(m.t === 'ready' ? { ...m, inWorker: typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope } : m));
