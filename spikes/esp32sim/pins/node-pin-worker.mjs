// Node worker_threads shim for the pin worker core (used by the gate test). A browser/Electron Worker shim is the same 6 lines
// around self.onmessage / self.postMessage, with wasm bytes from fetch(); not yet run in Electron.
import { parentPort, workerData } from 'node:worker_threads';
import { createPinEmu } from './esp32-pins.mjs';
import { createPinWorkerHandler } from './pinWorkerCore.mjs';
const handle = createPinWorkerHandler({ createEmu: (o) => createPinEmu({ simDir: workerData.simDir, ...o }) });
parentPort.on('message', (m) => handle(m, (r) => parentPort.postMessage(r)));
