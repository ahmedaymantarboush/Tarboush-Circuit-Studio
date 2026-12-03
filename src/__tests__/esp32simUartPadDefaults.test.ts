// @vitest-environment node
// The default console UART pad the worker pool configures (uartRoute.defaultUartTxGpio): without it the worker frames
// no waveform at all and a UART part wired to the TX pad still gets nothing (known gap mcu-uart-no-pad-edges).
// Deterministic fakes: the port records the init message, no engine runs. Generic-model; Linux only, Windows and macOS
// UNVERIFIED.
import { describe, expect, it } from 'vitest';
import { getBoardDefinition } from '../catalog/mcuCatalog';
import { createWorkerRunnerFactory, WorkerSlots } from '../simulation/esp32sim/workerPool';
import { tupleFor } from '../simulation/esp32sim/engineKinds';
import { DEFAULT_CONSOLE_BAUD } from '../simulation/esp32sim/uartRoute';
import type { TcsBoard } from '../types/circuit';

const WASM = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0]);
const ROM = new Uint8Array([0x7f, 0x45, 0x4c, 0x46, 1, 2, 3, 4]);
const APP = new Uint8Array([1, 2, 3, 4]);

/** Build one runner through the real pool factory; returns the init message it posted. */
function initFor(kind: string, opts: { dropPadFromOutputs?: boolean } = {}): Record<string, unknown> | null {
  const sent: Record<string, unknown>[] = [];
  const def = getBoardDefinition(kind);
  const t = tupleFor(kind);
  const outputs = t ? [...t.outputs] : [];
  const pads = opts.dropPadFromOutputs ? outputs.filter((p) => p !== 43) : outputs;
  const f = createWorkerRunnerFactory({
    slots: new WorkerSlots(),
    getWasm: () => WASM,
    createPort: () => ({ postMessage: (m: Record<string, unknown>) => sent.push(m), onmessage: null, onerror: null, terminate() {} }) as never,
    romFor: () => ROM,
    pinsFor: () => ({ outputPins: pads, inputPins: [] }),
  });
  const runner = f({ id: 'b1', boardKind: kind } as TcsBoard, def, APP);
  return runner ? (sent[0] ?? null) : null;
}

describe('default console UART pad in the worker pool', () => {
  it('S3: the U0TXD pad GPIO43 at the console default baud', () => {
    expect(initFor('esp32-s3')).toMatchObject({ uartTxPin: 43, uartBaud: DEFAULT_CONSOLE_BAUD });
  });
  it('C3: GPIO21', () => {
    expect(initFor('esp32-c3')).toMatchObject({ uartTxPin: 21, uartBaud: DEFAULT_CONSOLE_BAUD });
  });
  it('classic ESP32: GPIO1 (its second UART header pin, TX2 on GPIO17, is not the console pad)', () => {
    expect(initFor('esp32-devkit-v1')).toMatchObject({ uartTxPin: 1, uartBaud: DEFAULT_CONSOLE_BAUD });
  });
  it('no pad when the kind cannot drive it: the console is not framed onto a pin the board does not own', () => {
    const init = initFor('esp32-s3', { dropPadFromOutputs: true });
    expect(init).not.toHaveProperty('uartTxPin');
    expect(init).not.toHaveProperty('uartBaud');
  });
  it('a kind with no esp32sim row gets no worker at all (so no pad either)', () => {
    expect(initFor('esp32-s2')).toBeNull();
  });
});
