// @vitest-environment node
// The worker pool hands the engine several optional settings on one init message: the default console UART pad (uartTxPin,
// uartBaud), the PSRAM size (psramMb) and the CPU frequency (cpuMhz). These were added by separate changes that edit the
// same factory call, so this file asserts that a single board gets all of them, with each value its own.
// Deterministic fakes: the port records the init message, no engine runs. Generic-model; Linux only, Windows and macOS UNVERIFIED.
import { describe, expect, it } from 'vitest';
import { getBoardDefinition } from '../catalog/mcuCatalog';
import { createWorkerRunnerFactory, WorkerSlots } from '../simulation/esp32sim/workerPool';
import { tupleFor } from '../simulation/esp32sim/engineKinds';
import { DEFAULT_CONSOLE_BAUD } from '../simulation/esp32sim/uartRoute';
import type { TcsBoard } from '../types/circuit';

const WASM = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0]);
const ROM = new Uint8Array([0x7f, 0x45, 0x4c, 0x46, 1, 2, 3, 4]);
const APP = new Uint8Array([1, 2, 3, 4]);

function initFor(kind: string, sdkConfig?: Record<string, unknown>): Record<string, unknown> | null {
  const sent: Record<string, unknown>[] = [];
  const def = getBoardDefinition(kind);
  const t = tupleFor(kind);
  const f = createWorkerRunnerFactory({
    slots: new WorkerSlots(),
    getWasm: () => WASM,
    createPort: () => ({ postMessage: (m: Record<string, unknown>) => sent.push(m), onmessage: null, onerror: null, terminate() {} }) as never,
    romFor: () => ROM,
    pinsFor: () => ({ outputPins: t ? [...t.outputs] : [], inputPins: [] }),
  });
  const runner = f({ id: 'b1', boardKind: kind, ...(sdkConfig ? { sdkConfig } : {}) } as unknown as TcsBoard, def, APP);
  return runner ? (sent[0] ?? null) : null;
}

describe('UART pad, PSRAM size and CPU frequency on one init message', () => {
  it('N16R8 with the PSRAM box off: the pad, psramMb 0 and the CPU frequency are all present, each its own value', () => {
    const init = initFor('esp32-s3-n16r8', { psramEnabled: false });
    expect(init).not.toBeNull();
    expect(init).toMatchObject({ uartTxPin: 43, uartBaud: DEFAULT_CONSOLE_BAUD, psramMb: 0 });
    expect(typeof init!.cpuMhz).toBe('number');
    expect(init!.uartTxPin).not.toBe(init!.psramMb);
    expect(init!.cpuMhz).not.toBe(init!.psramMb);
    expect(init!.cpuMhz).not.toBe(init!.uartTxPin);
  });
  it('the plain S3 (card 2 MB, row 8 MB): psramMb 2 together with the pad and the CPU frequency', () => {
    const init = initFor('esp32-s3');
    expect(init).toMatchObject({ uartTxPin: 43, uartBaud: DEFAULT_CONSOLE_BAUD, psramMb: 2 });
    expect(typeof init!.cpuMhz).toBe('number');
  });
  it('N16R8 untouched: no psramMb is sent (it equals the row), the pad and the CPU frequency still are', () => {
    const init = initFor('esp32-s3-n16r8');
    expect(init).toMatchObject({ uartTxPin: 43, uartBaud: DEFAULT_CONSOLE_BAUD });
    expect(init).not.toHaveProperty('psramMb');
    expect(typeof init!.cpuMhz).toBe('number');
  });
});
