// A board that gets no worker must be told why, in words that name the board and the one cause. The pool used to return
// null from seven different places and the caller threw one sentence naming three of them ("engine bytes, worker cap or
// worker creation"), so a board that simply still held its own slot from the previous run was reported as a cap problem.
// That sentence sent the first diagnosis of the 2026-12-12 worker-slot leak after the wrong cause for an hour.
import { describe, expect, it } from 'vitest';
import { createWorkerRunnerFactory, describeWorkerRefusal, WorkerSlots, type WorkerRefusal } from '../simulation/esp32sim/workerPool';

const board = (id: string) => ({ id, boardKind: 'esp32-c3', languageMode: 'hex', serialBaudRate: 115200 }) as never;
const def = { kind: 'esp32-c3', family: 'esp-riscv', psramKb: undefined, sdkConfig: undefined } as never;
const wasm = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0]);
const app = new Uint8Array(64);

function factory(slots: WorkerSlots, reasons: WorkerRefusal[], over: Record<string, unknown> = {}) {
  return createWorkerRunnerFactory({
    slots, getWasm: () => wasm, onRefuse: (why) => reasons.push(why),
    createPort: () => ({ postMessage() {}, onmessage: null, onerror: null, terminate() {} }) as never,
    pinsFor: () => ({ outputPins: [0, 1, 2], inputPins: [0, 1, 2] }), ...over,
  });
}

describe('a refused worker says which board and which cause', () => {
  it('a board that still holds its own slot is named as such, not as a cap', () => {
    const slots = new WorkerSlots(4);
    const reasons: WorkerRefusal[] = [];
    const make = factory(slots, reasons);
    expect(make(board('b1'), def, app)).not.toBeNull();
    expect(make(board('b1'), def, app), 'the second ask for the same board').toBeNull();
    expect(reasons).toEqual(['slot-held']);
    const why = describeWorkerRefusal('b1', reasons[0], slots.live(), slots.max);
    expect(why).toContain('board b1');
    expect(why).toContain('still holds the worker from its previous run');
    expect(why).toContain('1 of 4 workers in use');
    expect(why).not.toContain('cap');
  });
  it('a full pool that also holds the asking board is still the board\'s own slot, not a cap', () => {
    // The state the leak actually produces: every slot taken and the asking board is one of the holders. The old test asked
    // whether the pool was full, so it answered "cap" here - which is the misdiagnosis this slice exists to remove, and the
    // reason B's first case passed while the pool still got it wrong. B measured this on aee5546eb: two slots, both held,
    // one holder asks again, reasons ['slot-cap'], sentence "the app already holds 2 of its 2 esp32sim workers".
    const slots = new WorkerSlots(2);
    const reasons: WorkerRefusal[] = [];
    const make = factory(slots, reasons);
    expect(make(board('a'), def, app)).not.toBeNull();
    expect(make(board('b'), def, app)).not.toBeNull();
    expect(slots.live()).toBe(2);
    expect(make(board('a'), def, app), 'a holder asks again while the pool is full').toBeNull();
    expect(reasons).toEqual(['slot-held']);
    const why = describeWorkerRefusal('a', reasons[0], slots.live(), slots.max);
    expect(why).toContain('board a still holds the worker from its previous run');
    expect(why).toContain('2 of 2 workers in use');
    expect(why).not.toContain('already holds');
  });

  it('a full pool is a cap, and says so', () => {
    const slots = new WorkerSlots(1);
    const reasons: WorkerRefusal[] = [];
    const make = factory(slots, reasons);
    expect(make(board('a'), def, app)).not.toBeNull();
    expect(make(board('b'), def, app)).toBeNull();
    expect(reasons).toEqual(['slot-cap']);
    expect(describeWorkerRefusal('b', reasons[0], slots.live(), slots.max)).toContain('already holds 1 of its 1 esp32sim workers');
  });
  it('missing engine bytes and a missing ROM keep their own sentences', () => {
    const slots = new WorkerSlots(4);
    const noWasm: WorkerRefusal[] = [];
    expect(factory(slots, noWasm, { getWasm: () => null })(board('b1'), def, app)).toBeNull();
    expect(noWasm).toEqual(['wasm-missing']);
    expect(describeWorkerRefusal('b1', 'wasm-missing', 0, 4)).toContain('engine bytes are missing');
    const noRom: WorkerRefusal[] = [];
    const mergedDef = { kind: 'esp32-s3', family: 'esp-xtensa', psramKb: undefined, sdkConfig: undefined } as never;
    expect(factory(slots, noRom, { romFor: () => null })(board('s3'), mergedDef, app)).toBeNull();
    expect(noRom).toEqual(['rom-missing']);
    expect(describeWorkerRefusal('s3', 'rom-missing', 0, 4)).toContain('pinned chip ROM');
  });
});
