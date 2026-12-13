// The seam between a worker refusal and the sentence a person reads (main, 12 Dec: "the last place where a real refusal's
// reason can be lost between the pool and the sentence the person reads").
//
// The input is a real image, not a hand-rolled header: src/__tests__/fixtures/c3-hello-world-app.bin is the ESP-IDF
// hello_world build for the ESP32-C3 that the esp32sim engine ships in its public firmware set
// (web/wasm/fw/public/c3-hello_world.bin: magic 0xe9, chip id 5, 6 segments, 137104 bytes). A case written against a
// convenient header would prove the header; this one proves the path a real image takes to the refusal.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { getBoardDefinition } from '../catalog/mcuCatalog';
import { validateEsp32Image, makeEsp32simFactory } from '../simulation/esp32sim/engineSelect';
import { noWorkerSentence } from '../simulation/esp32sim/register';
import { createWorkerRunnerFactory, describeWorkerRefusal, type WorkerRefusal } from '../simulation/esp32sim/workerPool';
import type { TcsBoard } from '../types/circuit';


/** A minimal C3 app image the validator accepts: header(24) + one segment header(8) + data, chip id 5 (as esp32simStart). */
function minimalImage(): number[] {
  const dl = 16; const b = new Array(24 + 8 + dl).fill(0xa5);
  b[0] = 0xe9; b[1] = 1; const entry = 0x42000000;
  for (let i = 0; i < 4; i++) b[4 + i] = (entry >>> (8 * i)) & 0xff;
  b[12] = 5; b[13] = 0;
  for (let i = 0; i < 4; i++) { b[24 + i] = 0; b[28 + i] = (dl >>> (8 * i)) & 0xff; }
  return b;
}
const REAL = new Uint8Array(readFileSync(join(process.cwd(), 'src/__tests__/fixtures/c3-hello-world-app.bin')));
const fwOf = (bytes: Uint8Array) => ({ format: 'bin', fileName: 'c3-hello-world-app.bin', bytes: Array.from(bytes), baseAddress: 0, entryPoint: 0, totalBytes: bytes.length, blocks: [{ address: 0, data: Array.from(bytes) }] }) as any;
const board = (bytes: Uint8Array): TcsBoard => ({ id: 'c3-1', boardKind: 'esp32-c3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'hex', serialBaudRate: 115200, libraries: [], firmwareBinary: fwOf(bytes) } as any);

function noticesFor(d: { slots: { acquire: (id: string) => (() => void) | null; has: (id: string) => boolean; live: () => number; max: number }; refuse?: WorkerRefusal }) {
  const events: any[] = [];
  const callbacks: any = { onRadioEvent: () => undefined, onSerialOut: () => undefined, onProtocolEvent: (e: any) => events.push(e) };
  let lastRefusal: WorkerRefusal | null = null;
  // The pool is built exactly the way register.ts builds it, with the same onRefuse sink and the same sentence function.
  const pool = createWorkerRunnerFactory({
    onRefuse: (why) => { lastRefusal = why; },
    slots: d.slots as any,
    getWasm: () => new Uint8Array([1, 2, 3]),
    pinsFor: () => ({ outputPins: [0, 1], inputPins: [0, 1] }),
    createPort: () => { throw new Error('no port in this case'); },
  });
  const fallback = { engineName: 'built-in', step() {}, getPinDrives: () => ({}), getDebugSnapshot: () => ({}), dispose() {} };
  const factory = makeEsp32simFactory({
    createPrimary: (b, _def, app) => {
      lastRefusal = null;
      const r = pool(b, _def, app);
      if (!r) throw new Error(noWorkerSentence(b.id, lastRefusal, d.slots.live(), d.slots.max));
      return r as any;
    },
    createFallback: () => fallback as any,
  });
  const ok = new Uint8Array(minimalImage());
  factory(board(ok), getBoardDefinition('esp32-c3'), callbacks);
  return events;
}

const refusingSlots = (why: 'cap' | 'held') => {
  const live = 2;
  return { acquire: () => null, has: () => why === 'held', live: () => live, max: 2 };
};

describe('the refusal reason survives to the sentence a person reads', () => {
  it('a real ESP-IDF C3 app image is refused, and the refusal a person reads names the segment and the reason', () => {
    // The fixture is the ESP-IDF hello_world build the engine ships (chip id 5, 6 segments). Every real ESP-IDF app carries
    // a DROM segment for its string literals, and this engine refuses that on the C3 because its data and instruction buses
    // share one MMU table. So the real input does not reach the pool at all: it reaches the refusal sentence, which is the
    // seam this case exists for. The board keeps the labelled built-in executor (C3), it is not stopped.
    const v = validateEsp32Image(board(REAL).firmwareBinary!, getBoardDefinition('esp32-c3'));
    expect(v.ok).toBe(false);
    if (!v.ok) {
      expect(v.reason).toContain('0x3c01');           // the DROM segment address, from the image itself
      expect(v.reason).toContain('data (DROM) segment');
      expect(v.reason).toContain('MMU table');
    }
    const events: any[] = [];
    const callbacks: any = { onRadioEvent: () => undefined, onSerialOut: () => undefined, onProtocolEvent: (e: any) => events.push(e) };
    const factory = makeEsp32simFactory({ createPrimary: () => { throw new Error('the pool must not be reached'); }, createFallback: () => ({ engineName: 'built-in', step() {}, getPinDrives: () => ({}), getDebugSnapshot: () => ({}), dispose() {} }) as any });
    const runner = factory(board(REAL), getBoardDefinition('esp32-c3'), callbacks);
    expect(String(runner?.engineName ?? '')).toContain('built-in'); // C3 falls back and says so; a ROM kind would stop instead
    const n = events.find((e) => e.bus === 'Sim') ?? {};
    expect(String(n.summary)).toContain('the firmware image was refused');
    expect(String(n.detail)).toContain('data (DROM) segment');
  });

  it('a full pool reaches the person as the pool\'s own sentence, naming the board and the counts', () => {
    const notices = noticesFor({ slots: refusingSlots('cap') });
    const n = notices.find((e) => e.bus === 'Sim') ?? {};
    expect(String(n.summary)).toContain('limited built-in executor');
    expect(String(n.detail)).toBe(describeWorkerRefusal('c3-1', 'slot-cap', 2, 2));
    expect(String(n.detail)).toContain('2 of its 2');
  });

  it('a board still holding its own worker is told that, not that the app is full', () => {
    const notices = noticesFor({ slots: refusingSlots('held') });
    const n = notices.find((e) => e.bus === 'Sim') ?? {};
    expect(String(n.detail)).toBe(describeWorkerRefusal('c3-1', 'slot-held', 2, 2));
    expect(String(n.detail)).toContain('still holds the worker');
  });

  it('a pool that refuses without saying why is reported as a pool bug, never as a board fault', () => {
    const silent = { acquire: () => null, has: () => false, live: () => 0, max: 4 };
    // The sentence function itself: a pool that reports nothing must not be read as a board fault.
    expect(noWorkerSentence('c3-1', null, 0, 4)).toContain('the pool gave no reason (this is a bug in the pool)');
    // And through the real pool: a slot that will not be granted still produces the pool's own cause, never the bug sentence.
    const notices = noticesFor({ slots: silent });
    const n = notices.find((e) => e.bus === 'Sim') ?? {};
    expect(String(n.detail)).toBe(describeWorkerRefusal('c3-1', 'slot-cap', 0, 4));
    expect(String(n.detail)).not.toContain('bug in the pool');
  });
});
