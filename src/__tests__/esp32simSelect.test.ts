import { describe, expect, it, afterEach } from 'vitest';
import { createBoardRunner, type BoardRunner } from '../simulation/mcuEmulators';
import { getBoardDefinition, MCU_CATALOG } from '../catalog/mcuCatalog';
import { chooseEsp32Engine, esp32simKindHasRow, isEsp32Family, registerEsp32simFactory, setEsp32simRom, setEsp32simStatus, esp32simEngineName } from '../simulation/esp32sim/engineSelect';
import type { TcsBoard } from '../types/circuit';

const cb: any = { onRadioEvent: () => undefined, onSerialOut: () => undefined, onProtocolEvent: () => undefined };
const fw = { format: 'bin', fileName: 'app.bin', bytes: [1, 2, 3, 4], baseAddress: 0, entryPoint: 0, totalBytes: 4, blocks: [{ address: 0, data: [1, 2, 3, 4] }] };
const board = (kind: string, over: Partial<TcsBoard> = {}): TcsBoard => ({ id: 'b1', boardKind: kind, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'hex', serialBaudRate: 115200, libraries: [], firmwareBinary: fw, ...over } as any);
const INSTALLED = { installed: true, commit: 'b27f72a', accuracyLabel: 'generic-model' };
afterEach(() => { registerEsp32simFactory(null); setEsp32simStatus({ installed: false }); setEsp32simRom('esp32s3', null); setEsp32simRom('esp32', null); });

describe('esp32sim engine choice', () => {
  it('not installed: always the existing runners, engine name is the interpreter or the generic hex runner', () => {
    setEsp32simStatus({ installed: false });
    expect(chooseEsp32Engine(board('esp32-c3'), getBoardDefinition('esp32-c3'))).toBe('generic-hex');
    expect(chooseEsp32Engine(board('esp32-c3', { languageMode: 'arduino', firmwareBinary: undefined }), getBoardDefinition('esp32-c3'))).toBe('interpreter');
  });
  it('installed: only an ESP32-C3 board in firmware-binary mode with an image uses esp32sim', () => {
    setEsp32simStatus(INSTALLED);
    expect(chooseEsp32Engine(board('esp32-c3'), getBoardDefinition('esp32-c3'))).toBe('esp32sim');
    expect(chooseEsp32Engine(board('esp32-c3-supermini'), getBoardDefinition('esp32-c3-supermini'))).toBe('esp32sim');
    // source mode: no Xtensa/RISC-V toolchain here, so the interpreter stays
    expect(chooseEsp32Engine(board('esp32-c3', { languageMode: 'arduino', firmwareBinary: undefined }), getBoardDefinition('esp32-c3'))).toBe('interpreter');
    // empty image: createBoardRunner falls back to the source runtime, so the honest name is the interpreter
    expect(chooseEsp32Engine(board('esp32-c3', { firmwareBinary: { ...fw, totalBytes: 0, bytes: [], blocks: [] } as any }), getBoardDefinition('esp32-c3'))).toBe('interpreter');
    // other chips are not served by this engine
    for (const k of ['esp32-s2', 'esp32-c6']) expect(chooseEsp32Engine(board(k), getBoardDefinition(k))).toBe('generic-hex');
    expect(chooseEsp32Engine(board('esp32-devkit-v1'), getBoardDefinition('esp32-devkit-v1'))).toBe('stopped'); // ROM kind without its ROM: STOPPED, same rule as the S3
    expect(chooseEsp32Engine(board('esp32-s3'), getBoardDefinition('esp32-s3'))).toBe('stopped'); // installed, ROM kind, no ROM: STOPPED (design section 4)
    // non-ESP32 boards are never touched
    expect(chooseEsp32Engine(board('arduino-uno'), getBoardDefinition('arduino-uno'))).toBe('not-esp32');
  });
  it('createBoardRunner uses the registered factory only when esp32sim is chosen', () => {
    const fake = { step() {}, getPinDrives: () => ({}), getDebugSnapshot: () => ({}) , engineName: 'esp32sim' } as unknown as BoardRunner;
    let calls = 0;
    registerEsp32simFactory(() => { calls++; return fake; });
    setEsp32simStatus({ installed: false });
    createBoardRunner(board('esp32-c3'), getBoardDefinition('esp32-c3'), '', cb);
    expect(calls).toBe(0);
    setEsp32simStatus(INSTALLED);
    expect(createBoardRunner(board('esp32-c3'), getBoardDefinition('esp32-c3'), '', cb)).toBe(fake);
    expect(calls).toBe(1);
    createBoardRunner(board('esp32-s3'), getBoardDefinition('esp32-s3'), '', cb);
    createBoardRunner(board('esp32-c3', { languageMode: 'arduino', firmwareBinary: undefined }), getBoardDefinition('esp32-c3'), '', cb);
    expect(calls).toBe(1);
  });
  it('a vendor-named S3 board is labelled with the engine it actually runs, in source mode and on the hex fallback', () => {
    // The two label sites in mcuEmulators used the same kind prefix as the chooser. They are what tells the user which engine
    // is running, so a vendor-named board used to run unlabelled: the same lie one layer down. This drives createBoardRunner.
    setEsp32simStatus({ installed: false });
    for (const kind of ['xiao-esp32-s3', 'metro-esp32-s3', 'arduino-nano-esp32']) {
      const def = getBoardDefinition(kind);
      const src = createBoardRunner(board(kind, { languageMode: 'arduino', firmwareBinary: undefined } as any), def, 'void setup(){}', cb);
      expect((src as any).engineKind, `${kind} source mode`).toBe('interpreter');
      expect((src as any).engineName, `${kind} source mode`).toMatch(/Source interpreter/);
      // hex image with no engine installed: the labelled built-in executor, never a bare family label with no engine named
      const hexRun = createBoardRunner(board(kind), def, '', cb);
      expect((hexRun as any).engineKind, `${kind} hex`).toBe('generic-hex');
      expect((hexRun as any).engineName, `${kind} hex`).toMatch(/Limited built-in executor/);
    }
    // and a non-ESP board is left exactly as it was: no engine label invented for it
    const uno = createBoardRunner(board('arduino-uno', { languageMode: 'arduino', firmwareBinary: undefined } as any), getBoardDefinition('arduino-uno'), 'void setup(){}', cb);
    expect((uno as any).engineKind, 'arduino-uno').toBeUndefined();
  });
  it('the chooser result for every board in the catalog is its chip family plus its engine row, and nothing else', () => {
    // The specification, one level above the psramKb loop: every kind in the catalog, not a hand-picked list. A board named
    // after its vendor is covered by its family; an ESP32 family with no engine row (esp32-s2, esp32-cam) keeps the
    // labelled built-in executor and must not be moved off it by this change.
    setEsp32simStatus(INSTALLED);
    setEsp32simRom('esp32s3', new Uint8Array([0xE9, 0, 0, 0]));
    setEsp32simRom('esp32', new Uint8Array([0xE9, 0, 0, 0]));
    const wrong: string[] = [];
    for (const def of MCU_CATALOG) {
      const want = !isEsp32Family(def) ? 'not-esp32' : (esp32simKindHasRow(def.kind) ? 'esp32sim' : 'generic-hex');
      const got = chooseEsp32Engine(board(def.kind), def);
      if (got !== want) wrong.push(`${def.kind}: ${got}, expected ${want}`);
    }
    expect(wrong).toEqual([]);
    // Security's table, named: the pairs that must stay on the labelled executor, and the three vendor-named S3 boards.
    for (const k of ['esp32-s2', 'esp32-cam']) expect(chooseEsp32Engine(board(k), getBoardDefinition(k)), k).toBe('generic-hex');
    for (const k of ['xiao-esp32-s3', 'metro-esp32-s3', 'arduino-nano-esp32']) expect(chooseEsp32Engine(board(k), getBoardDefinition(k)), k).toBe('esp32sim');
    // Any board whose card states PSRAM must be on the engine when it is installed: that is the claim its modal makes.
    for (const def of MCU_CATALOG) {
      if (def.psramKb === undefined) continue;
      expect(chooseEsp32Engine(board(def.kind), def), `${def.kind} states ${def.psramKb} KB and must be on the engine`).toBe('esp32sim');
    }
  });
  it('every S3 board reaches esp32sim through chooseEsp32Engine and createBoardRunner, whatever its vendor calls it', () => {
    // The map entries are only coverage if something reaches them: this goes through the two functions the app calls, per
    // kind, with a factory registered. A kind whose name does not start with 'esp32' (xiao, metro, nano) used to be refused
    // here as 'not-esp32' and land on the generic executor while its modal promised the engine.
    setEsp32simStatus(INSTALLED);
    setEsp32simRom('esp32s3', new Uint8Array([0xE9, 0, 0, 0]));
    const fake = { step() {}, getPinDrives: () => ({}), getDebugSnapshot: () => ({}), engineName: 'esp32sim' } as unknown as BoardRunner;
    const seen: string[] = [];
    registerEsp32simFactory((b) => { seen.push(b.boardKind); return fake; });
    for (const kind of ['esp32-s3', 'esp32-s3-n16r8', 'esp32-s3-cam-n16r8', 'xiao-esp32-s3', 'metro-esp32-s3', 'arduino-nano-esp32']) {
      const def = getBoardDefinition(kind);
      expect(chooseEsp32Engine(board(kind), def), kind).toBe('esp32sim');
      expect(createBoardRunner(board(kind), def, '', cb), kind).toBe(fake);
    }
    expect(seen).toEqual(['esp32-s3', 'esp32-s3-n16r8', 'esp32-s3-cam-n16r8', 'xiao-esp32-s3', 'metro-esp32-s3', 'arduino-nano-esp32']);
    // and with no factory the board is STOPPED, never a silent run on the generic executor
    registerEsp32simFactory(null);
    for (const kind of ['xiao-esp32-s3', 'metro-esp32-s3', 'arduino-nano-esp32']) {
      const r = createBoardRunner(board(kind), getBoardDefinition(kind), '', cb);
      expect(r.getDebugSnapshot().engine, kind).not.toMatch(/Binary Executor/);
    }
  });
  it('a factory that returns null or throws falls back to the existing runner (never a dead board)', () => {
    setEsp32simStatus(INSTALLED);
    registerEsp32simFactory(() => null);
    const a = createBoardRunner(board('esp32-c3'), getBoardDefinition('esp32-c3'), '', cb);
    expect(a.getDebugSnapshot().engine).toMatch(/Binary Executor/);
    registerEsp32simFactory(() => { throw new Error('worker failed'); });
    const b = createBoardRunner(board('esp32-c3'), getBoardDefinition('esp32-c3'), '', cb);
    expect(b.getDebugSnapshot().engine).toMatch(/Binary Executor/);
  });
  it('the engine name says which engine is running, in words', () => {
    expect(esp32simEngineName('esp32sim', INSTALLED)).toMatch(/esp32sim/i);
    expect(esp32simEngineName('esp32sim', INSTALLED)).toMatch(/generic/i);
    expect(esp32simEngineName('interpreter')).toMatch(/interpreter/i);
    expect(esp32simEngineName('generic-hex')).toMatch(/limited|generic/i);
    expect(esp32simEngineName('stopped')).toMatch(/stopped/i);
    expect(esp32simEngineName('not-esp32')).toBeNull();
  });

  it('engine chosen but the factory returns null or throws, ROM present: stopped loudly, never a silent generic-hex run', () => {
    setEsp32simStatus(INSTALLED);
    setEsp32simRom('esp32s3', new Uint8Array([0x7f, 0x45, 0x4c, 0x46]));
    for (const f of [() => null, () => { throw new Error('ipc down'); }]) {
      registerEsp32simFactory(f as never);
      const events: any[] = [];
      const cbx: any = { onRadioEvent() {}, onSerialOut() {}, onProtocolEvent: (e: any) => events.push(e) };
      const r: any = createBoardRunner(board('esp32-s3'), getBoardDefinition('esp32-s3'), '', cbx);
      expect(r.engineKind).toBe('stopped');
      r.step(16);
      expect(r.getPinDrives()).toEqual({});
      expect(events.filter((e) => e.bus === 'Sim' && /stopped/.test(e.summary))).toHaveLength(1); // loud, once
      // The ROM is present here: the runner name, the debug snapshot and the badge words must not blame a missing ROM.
      expect(r.engineName).toMatch(/could not start/);
      expect(r.engineName).not.toMatch(/ROM/i);
      expect(r.getDebugSnapshot().engine).not.toMatch(/ROM/i);
      expect(esp32simEngineName('stopped')).not.toMatch(/ROM/i);
    }
  });

  it('a ROM that arrives after a stopped board was built is used by the next build (boards are rebuilt on reset), never mid-run', () => {
    setEsp32simStatus(INSTALLED);
    const stopped: any = createBoardRunner(board('esp32-s3'), getBoardDefinition('esp32-s3'), '', cb);
    expect(stopped.engineKind).toBe('stopped');
    // The ROM arrives (the engine is reactivated). The already-built board stays stopped: no mid-run engine swap.
    setEsp32simRom('esp32s3', new Uint8Array([0x7f, 0x45, 0x4c, 0x46]));
    stopped.step(16);
    expect(stopped.getPinDrives()).toEqual({});
    const fake = { step() {}, getPinDrives: () => ({}), getDebugSnapshot: () => ({}), engineName: 'esp32sim' } as unknown as BoardRunner;
    registerEsp32simFactory(() => fake);
    expect(createBoardRunner(board('esp32-s3'), getBoardDefinition('esp32-s3'), '', cb)).toBe(fake);
  });
});
