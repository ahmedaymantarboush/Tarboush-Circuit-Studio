// A replaced engine must give up the board runners it built. The app builds a new SimulationEngine per run and drops the
// old reference; a runner that is never disposed keeps its worker slot (WorkerSlots is one app-wide map keyed by board id,
// capped at 4), so after a few runs the pool answers null for a board and a ROM-kind board is stopped with
// "no esp32sim worker is available". Measured in the browser on 2026-12-12: two boards, third run, S3 board stopped.
import { afterEach, describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';
import { registerEsp32simFactory, setEsp32simRom, setEsp32simStatus } from '../simulation/esp32sim/engineSelect';

afterEach(() => { registerEsp32simFactory(null); setEsp32simStatus({ installed: false }); setEsp32simRom('esp32s3', null); });

function s3Project() {
  return {
    format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
    boards: [{
      id: 'b', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'hex', serialBaudRate: 115200, libraries: [],
      // the engine factory is stubbed here, so the bytes are never validated: the board only has to BE a hex board of a ROM kind
      firmwareBinary: { format: 'bin', bytes: new Array(16).fill(0), totalBytes: 16, checksumValid: true },
    }],
    fileGroups: { g: [{ name: 'main.c', content: '' }] },
    components: [], wires: [],
  } as any;
}

describe('an engine that is replaced frees the runners it built', () => {
  it('dispose() disposes the board runner, which is what frees its worker slot', () => {
    let disposed = 0;
    setEsp32simStatus({ installed: true, accuracyLabel: 'generic-model' });
    setEsp32simRom('esp32s3', new Uint8Array([1, 2, 3, 4]));
    registerEsp32simFactory(() => ({
      engineKind: 'esp32sim', engineName: 'stub', step() {}, getPinDrives: () => ({}), getDebugSnapshot: () => ({}),
      dispose() { disposed++; },
    }) as never);
    const e = new SimulationEngine(s3Project());
    expect(disposed, 'the runner exists before dispose').toBe(0);
    // Written through an optional call so the case runs on a tree where the engine has no dispose at all: that tree is the
    // red state this case exists for, and it fails on the assertion below rather than at compile time.
    (e as unknown as { dispose?: () => void }).dispose?.();
    expect(disposed, 'the replaced engine disposed the runner it built').toBe(1);
  });
});
