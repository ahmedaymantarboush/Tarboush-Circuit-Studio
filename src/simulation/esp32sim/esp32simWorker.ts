// Entry of the bundled esp32sim worker (emitted as assets/esp32simWorker.js). Everything it can do is in installEsp32simWorker:
// a schema-checked message gate in front of the vendored engine host. No fetch, no importScripts, no eval.
import { installEsp32simWorker, type WorkerScope } from './workerEntry';
import { createWasmEmulator } from './wasmEmu';
import { createJitHost } from './jitHost';

installEsp32simWorker(self as unknown as WorkerScope, {
  createEmu: (o) => createWasmEmulator({ wasmBytes: o.wasm as unknown as BufferSource, createJitHost: createJitHost as never, board: o.board, flashMb: o.flashMb, psramMb: o.psramMb, psramMode: o.psramMode }),
});
