// @vitest-environment node
// Per-kind tuple (docs/notes/xtensa-s2-design.md 5.1/5.2): the worker takes `kind` and derives everything else; inconsistent
// tuples sent straight to the worker are refused and never reach the engine.
import { describe, expect, it } from 'vitest';
import { checkMessage, installEsp32simWorker } from '../simulation/esp32sim/workerEntry';
import { KIND_TUPLES, appHeaderError, pinsAllowed, tupleFor } from '../simulation/esp32sim/engineKinds';
import { chooseEsp32Engine, validateEsp32Image } from '../simulation/esp32sim/engineSelect';
import { createWorkerRunnerFactory, WorkerSlots } from '../simulation/esp32sim/workerPool';
import type { WorkerMsgOut } from '../simulation/esp32sim/workerCore';
import { MCU_CATALOG, getDefaultSdkConfig } from '../catalog/mcuCatalog';

const WASM = new Uint8Array([0, 97, 115, 109]);
import { appImg } from './helpers/espImage';
import { mergedImage } from './helpers/mergedFixture';
const ROM = new Uint8Array([0x7f, 0x45, 0x4c, 0x46, 1, 1, 1, 0]);
const msg = (kind: string, over: Record<string, unknown> = {}) => {
  const t = KIND_TUPLES[kind];
  const merged = t.image === 'merged';
  return { cmd: 'init', kind, board: t.engineBoard, boardId: 'b', app: merged ? mergedImage(t) : appImg(t.chipId), ...(merged ? { rom: ROM } : {}), outputPins: [t.outputs[0]], inputPins: [t.outputs[0]], wasm: WASM, ...over };
};
function rig() {
  const calls: string[] = [];
  const posted: WorkerMsgOut[] = []; const created: Array<{ board: string; flashMb: number; psramMb: number }> = [];
  const scope: any = { onmessage: null, postMessage: (m: WorkerMsgOut) => posted.push(m) };
  installEsp32simWorker(scope, { createEmu: async (o) => { created.push({ board: o.board, flashMb: o.flashMb, psramMb: o.psramMb }); return { hz: 1, cycles: () => 0, loadApp() { calls.push('loadApp'); }, loadMerged(rom: Uint8Array, flash: Uint8Array) { calls.push(`loadMerged:${rom.length}:${flash.length}`); }, boot(direct?: boolean) { calls.push(`boot:${direct}`); }, run() {}, observe() {}, takeEvents: () => [], setInput() {}, gpioState: () => undefined, pwm: () => null, dispose() {} } as any; } });
  return { posted, created, calls, send: (d: unknown) => scope.onmessage({ data: d }) };
}
const errs = (p: WorkerMsgOut[]) => p.filter((m) => m.t === 'error') as Array<{ t: 'error'; message: string }>;

describe('tuple table', () => {
  it('has rows for C3, classic and S3 and nothing for names the engine rejects', () => {
    expect(Object.keys(KIND_TUPLES).sort()).toEqual(['arduino-nano-esp32', 'esp32-c3', 'esp32-c3-supermini', 'esp32-devkit-v1', 'esp32-s3', 'esp32-s3-cam-n16r8', 'esp32-s3-n16r8', 'metro-esp32-s3', 'xiao-esp32-s3']);
    expect(KIND_TUPLES['esp32-s3'].engineBoard).toBe('none'); // 'esp32s3' makes esp32sim_new return 0
    expect(KIND_TUPLES['esp32-devkit-v1'].engineBoard).toBe('esp32');
    expect(tupleFor('__proto__')).toBeNull(); expect(tupleFor('constructor')).toBeNull(); expect(tupleFor(5)).toBeNull();
  });
  it('classic: 34..39 are input-only and never drivable; flash pins 6..11 are not drivable; S3 reaches 48', () => {
    const c = KIND_TUPLES['esp32-devkit-v1'];
    for (const p of [34, 35, 36, 39]) { expect(pinsAllowed(c, [p], [])).toBe(false); expect(pinsAllowed(c, [], [p])).toBe(true); }
    for (const p of [6, 7, 11, 40]) { expect(pinsAllowed(c, [p], [])).toBe(false); expect(pinsAllowed(c, [], [p])).toBe(false); }
    expect(pinsAllowed(c, [2, 4, 33], [34])).toBe(true);
    expect(pinsAllowed(KIND_TUPLES['esp32-s3'], [48], [0])).toBe(true); expect(pinsAllowed(KIND_TUPLES['esp32-s3'], [49], [])).toBe(false);
    for (const p of [22, 23, 24, 25]) { expect(pinsAllowed(KIND_TUPLES['esp32-s3'], [p], [])).toBe(false); expect(pinsAllowed(KIND_TUPLES['esp32-s3'], [], [p])).toBe(false); }
    // ESP32-S3 datasheet (GPIO pin priorities): GPIO26 to GPIO32 are the SPI0/1 flash and PSRAM lines (priority 4, already allocated), so they are not offered as outputs. GPIO33 and GPIO34 are not pins on this board's card at all; 35 to 37 are taken in 8-line (octal) SPI mode and its card marks them reserved.
    for (const p of [21, 35, 37, 48]) expect(pinsAllowed(KIND_TUPLES['esp32-s3'], [p], [p])).toBe(true);
    for (const p of [33, 34]) expect(pinsAllowed(KIND_TUPLES['esp32-s3'], [p], [p])).toBe(false);
    for (const p of [26, 27, 28, 29, 30, 31, 32]) { expect(pinsAllowed(KIND_TUPLES['esp32-s3'], [p], []), `out ${p}`).toBe(false); expect(pinsAllowed(KIND_TUPLES['esp32-s3'], [], [p]), `in ${p}`).toBe(false); }
    expect(KIND_TUPLES['esp32-s3'].outputs).toEqual([...Array.from({ length: 22 }, (_, i) => i), ...Array.from({ length: 14 }, (_, i) => 35 + i)]);
    // Every row: no interior holes except the ones listed, so a new contiguous range cannot creep back in.
    // ESP32-C3 datasheet pin table: GPIO12 SPIHD, 13 SPIWP, 14 SPICS0, 15 SPICLK, 16 SPID, 17 SPIQ are the flash lines (in-package flash on the C3 modules), so they are not drivable outputs. Ids stay valid for saved wires; the engine just does not offer them.
    expect(KIND_TUPLES['esp32-c3'].outputs).toEqual([...Array.from({ length: 12 }, (_, i) => i), 18, 19, 20, 21]);
    for (const k of ['esp32-c3', 'esp32-c3-supermini']) for (const p of [12, 13, 14, 15, 16, 17]) expect(pinsAllowed(KIND_TUPLES[k], [p], []), `${k} GPIO${p}`).toBe(false);
    for (const p of [0, 5, 8, 11, 18, 21]) expect(pinsAllowed(KIND_TUPLES['esp32-c3'], [p], [p]), `GPIO${p}`).toBe(true);
    expect(new Set(KIND_TUPLES['esp32-devkit-v1'].outputs).has(24) || new Set(KIND_TUPLES['esp32-devkit-v1'].outputs).has(20) || [28, 29, 30, 31].some((q) => KIND_TUPLES['esp32-devkit-v1'].outputs.includes(q))).toBe(false);
    expect(pinsAllowed(KIND_TUPLES['esp32-c3'], [21], [])).toBe(true); expect(pinsAllowed(KIND_TUPLES['esp32-c3'], [22], [])).toBe(false);
  });
  it('appHeaderError: magic, chip id both ways, size, short', () => {
    const c3 = KIND_TUPLES['esp32-c3'], s3 = KIND_TUPLES['esp32-s3'], cl = KIND_TUPLES['esp32-devkit-v1'];
    expect(appHeaderError(appImg(5), c3)).toBeNull(); expect(appHeaderError(appImg(9), s3)).toBeNull(); expect(appHeaderError(appImg(0), cl)).toBeNull();
    expect(appHeaderError(appImg(9), cl)).toMatch(/chip id 9/); expect(appHeaderError(appImg(0), s3)).toMatch(/chip id 0/);
    const bad = appImg(5); bad[0] = 0; expect(appHeaderError(bad, c3)).toMatch(/magic/);
    expect(appHeaderError(new Uint8Array(23), c3)).toMatch(/shorter/);
    const noEntry = appImg(5); noEntry[7] = 0; expect(appHeaderError(noEntry, c3)).toMatch(/entry/);
    const noSeg = appImg(5); noSeg[1] = 0; expect(appHeaderError(noSeg, c3)).toMatch(/segment count/);
    const tooMany = appImg(5); tooMany[1] = 17; expect(appHeaderError(tooMany, c3)).toMatch(/segment count/);
    const pastEnd = appImg(5); pastEnd[28] = 200; expect(appHeaderError(pastEnd, c3)).toMatch(/segment runs past/);
    const hdrPast = appImg(5); hdrPast[1] = 3; expect(appHeaderError(hdrPast, c3)).toMatch(/past the end/);
    expect(appHeaderError(appImg(5, 4 * 1024 * 1024 + 1), c3)).toMatch(/larger/);
  });
  it('the main-side image check and the worker read the SAME chip id (one source)', () => {
    const def: any = { kind: 'esp32-c3' };
    const fb: any = { format: 'bin', bytes: Array.from(appImg(5)), totalBytes: appImg(5).length };
    expect(validateEsp32Image(fb, def).ok).toBe(true);
    const wrong: any = { ...fb, bytes: Array.from(appImg(9)) };
    expect(validateEsp32Image(wrong, def).ok).toBe(false);
  });
  it('adding a row does not activate it: S3 and classic still choose the previous runner', () => {
    const board: any = { languageMode: 'hex', firmwareBinary: { totalBytes: 64 } };
    expect(chooseEsp32Engine(board, { kind: 'esp32-s3' } as any)).not.toBe('esp32sim');
    expect(chooseEsp32Engine(board, { kind: 'esp32-devkit-v1' } as any)).not.toBe('esp32sim');
  });
});

describe('worker derives the engine from the kind, and refuses inconsistent tuples before any engine call', () => {
  it('each kind creates the engine from its own row (not from the message)', async () => {
    for (const kind of Object.keys(KIND_TUPLES)) {
      const r = rig(); await r.send(msg(kind));
      expect(errs(r.posted), kind + JSON.stringify(errs(r.posted))).toHaveLength(0);
      const t = KIND_TUPLES[kind];
      expect(r.created).toEqual([{ board: t.engineBoard, flashMb: t.flashMb, psramMb: t.psramMb }]);
    }
  });
  const refused: Array<[string, string, Record<string, unknown>]> = [
    ['classic kind with the S3 engine board', 'esp32-devkit-v1', { board: 'none' }],
    ['S3 kind with the string esp32s3', 'esp32-s3', { board: 'esp32s3' }],
    ['S3 kind with flash 16', 'esp32-s3', { flashMb: 16 }],
    ['classic with PSRAM 8', 'esp32-devkit-v1', { psramMb: 8 }],
    ['classic with PSRAM 4 (not this row)', 'esp32-devkit-v1', { psramMb: 4 }],
    ['pin 40 on classic (input)', 'esp32-devkit-v1', { inputPins: [40] }],
    ['output on classic input-only pin 36', 'esp32-devkit-v1', { outputPins: [36] }],
    ['output on classic flash pin 7', 'esp32-devkit-v1', { outputPins: [7] }],
    ['classic kind with an S3 image (chip id 9)', 'esp32-devkit-v1', { app: mergedImage(KIND_TUPLES['esp32-s3']) }],
    ['S3 kind with a classic image (chip id 0)', 'esp32-s3', { app: mergedImage(KIND_TUPLES['esp32-devkit-v1']) }],
    ['C3 kind with an S3 image', 'esp32-c3', { app: appImg(9) }],
    ['C3 pin 22', 'esp32-c3', { outputPins: [22] }],
    ['S3 output pin 22', 'esp32-s3', { outputPins: [22] }],
    ['S3 output pin 23', 'esp32-s3', { outputPins: [23] }],
    ['S3 output pin 24', 'esp32-s3', { outputPins: [24] }],
    ['S3 output pin 25', 'esp32-s3', { outputPins: [25] }],
    ['S3 input pin 22', 'esp32-s3', { inputPins: [22] }],
    ['S3 input pin 23', 'esp32-s3', { inputPins: [23] }],
    ['S3 input pin 24', 'esp32-s3', { inputPins: [24] }],
    ['S3 input pin 25', 'esp32-s3', { inputPins: [25] }],
    ['unknown kind', 'esp32-s2', {}],
    ['prototype name as kind', '__proto__', {}],
    ['image with a bad magic byte', 'esp32-s3', { app: (() => { const a = mergedImage(KIND_TUPLES['esp32-s3']); a[0] = 0; return a; })() }],
  ];
  for (const [label, kind, over] of refused) {
    it(`refuses: ${label}`, async () => {
      const r = rig();
      const base = Object.hasOwn(KIND_TUPLES, kind) ? msg(kind) : { ...msg('esp32-c3'), kind };
      await r.send({ ...base, ...over });
      expect(r.created, label).toHaveLength(0);
      expect(errs(r.posted), label).toHaveLength(1);
    });
  }
  it('a missing kind is refused (the board field alone is never enough)', async () => {
    const r = rig(); const { kind, ...rest } = msg('esp32-c3') as any; void kind;
    await r.send(rest); expect(r.created).toHaveLength(0); expect(errs(r.posted)).toHaveLength(1);
  });
});

describe('pool factory', () => {
  const mk = (kinds: string[]) => {
    const sent: any[] = [];
    const f = createWorkerRunnerFactory({ slots: new WorkerSlots(), getWasm: () => WASM, createPort: () => ({ postMessage: (m: any) => sent.push(m), onmessage: null, onerror: null } as any), pinsFor: (_b, def) => ({ outputPins: [KIND_TUPLES[def.kind]?.outputs[0] ?? 0], inputPins: [] }) });
    return { f, sent, kinds };
  };
  it('sends the kind and the row board; a kind with no row gets no worker and no slot is left held', () => {
    const { f, sent } = mk([]);
    const slots: any = {};
    void slots;
    expect(f({ id: 'a' } as any, { kind: 'esp32-c3' } as any, appImg(5))).not.toBeNull();
    expect(sent[0].kind).toBe('esp32-c3'); expect(sent[0].board).toBe('esp32c3');
    expect(f({ id: 'b' } as any, { kind: 'esp32-s2' } as any, appImg(5))).toBeNull();
    expect(sent).toHaveLength(1);
  });
});

describe('slice 4: merged flash image and chip ROM through the worker (classic and S3; C3 keeps the app path)', () => {
  const merged = ['esp32-devkit-v1', 'esp32-s3'];
  it('the table says which kinds take a merged image', () => {
    expect(merged.map((k) => KIND_TUPLES[k].image)).toEqual(['merged', 'merged']); expect(KIND_TUPLES['esp32-c3'].image).toBe('app'); expect(KIND_TUPLES['esp32-c3-supermini'].image).toBe('app');
  });
  for (const kind of merged) {
    it(`${kind}: loads the ROM then the whole flash, boots through the ROM (direct=false), never the app path`, async () => {
      const r = rig(); const m = msg(kind) as any; await r.send(m);
      expect(errs(r.posted)).toHaveLength(0); expect(r.calls).toEqual([`loadMerged:${ROM.length}:${m.app.length}`, 'boot:false']);
    });
    it(`${kind}: a missing, tiny, huge or non-ELF ROM is refused before any engine call (this board is stopped without its ROM)`, async () => {
      for (const rom of [undefined, new Uint8Array(0), new Uint8Array([0x7f, 0x45, 0x4c]), new Uint8Array([1, 2, 3, 4, 5]), new Uint8Array([0x7f, 0x45, 0x4c, 0x47]), (() => { const b = new Uint8Array(4 * 1024 * 1024 + 1); b.set([0x7f, 0x45, 0x4c, 0x46]); return b; })(), 'ELF', [0x7f, 0x45, 0x4c, 0x46]]) {
        const r = rig(); await r.send({ ...msg(kind), rom }); expect(r.created, String(rom && (rom as any).length)).toEqual([]); expect(errs(r.posted).length).toBe(1);
      }
      const r = rig(); const { rom, ...no } = msg(kind) as any; void rom; await r.send(no); expect(r.created).toEqual([]); expect(JSON.stringify(r.posted)).toMatch(/stopped without it/);
    });
    it(`${kind}: a ROM at exactly the size bound passes`, async () => {
      const r = rig(); const big = new Uint8Array(4 * 1024 * 1024); big.set([0x7f, 0x45, 0x4c, 0x46]); await r.send({ ...msg(kind), rom: big }); expect(errs(r.posted)).toHaveLength(0);
    });
    it(`${kind}: a single app image (no bootloader or table) is refused as a merged image`, async () => {
      const r = rig(); await r.send({ ...msg(kind), app: appImg(KIND_TUPLES[kind].chipId) }); expect(r.created).toEqual([]); expect(JSON.stringify(r.posted)).toMatch(/image refused/);
    });
  }
  it('a corrupted merged image is refused with the validator reason and the engine is never created', async () => {
    for (const kind of merged) {
      const t = KIND_TUPLES[kind]; const bad = mergedImage(t); bad[t.bootloaderOffset + 12] = 0x77; // wrong chip id in the bootloader
      const r = rig(); await r.send({ ...msg(kind), app: bad }); expect(r.created).toEqual([]); expect(JSON.stringify(r.posted)).toMatch(/image refused: bootloader/);
      const oversize = new Uint8Array(t.flashMb * 1024 * 1024 + 1).fill(0xff); oversize.set(mergedImage(t));
      const r2 = rig(); await r2.send({ ...msg(kind), app: oversize }); expect(r2.created).toEqual([]); expect(errs(r2.posted).length).toBe(1);
    }
  });
  it('C3 does not accept a ROM and still loads as an app with a direct boot', async () => {
    const r = rig(); await r.send({ ...msg('esp32-c3'), rom: ROM }); expect(r.created).toEqual([]); expect(JSON.stringify(r.posted)).toMatch(/ROM is not accepted/);
    const r2 = rig(); await r2.send(msg('esp32-c3')); expect(r2.calls).toEqual(['loadApp', 'boot:undefined']);
  });
  it('the worker derives merged-ness from the kind: a message field claiming image app or merged is ignored', async () => {
    const r = rig(); await r.send({ ...msg('esp32-s3'), image: 'app' }); expect(r.calls[0]).toMatch(/^loadMerged/);
    const r2 = rig(); await r2.send({ ...msg('esp32-c3'), image: 'merged' }); expect(r2.calls[0]).toBe('loadApp');
  });
});


describe('the PSRAM choice: per board from the card, with the kind row as the fallback', () => {
  it("the N16R8 kind has its own row: the S3 chip, 16 MB of flash, 8 MB of PSRAM, and no drive on the octal part's pins", () => {
    const s3 = KIND_TUPLES['esp32-s3'], n16 = KIND_TUPLES['esp32-s3-n16r8'];
    expect(n16.flashMb).toBe(16);
    expect(n16.psramMb).toBe(8);
    expect(n16.engineBoard).toBe('none');
    expect(n16.chipId).toBe(s3.chipId);
    expect(n16.image).toBe(s3.image);
    expect(n16.cpuMhzChoices).toEqual(s3.cpuMhzChoices);
    // The octal PSRAM owns GPIO33-37: a sketch that drove 35 here would blink in the app and be dead on the board.
    for (const p of [35, 36, 37]) expect(n16.outputs, `GPIO${p}`).not.toContain(p);
    for (const p of [33, 34]) expect(n16.outputs, `GPIO${p}`).not.toContain(p); // the card lists no such pin either
    for (const p of [38, 48]) expect(n16.outputs, `GPIO${p}`).toContain(p);
  });
  it('no S3 board row offers a pin its own card marks reserved for the octal PSRAM, or one its card does not have', () => {
    for (const kind of ['esp32-s3', 'esp32-s3-n16r8', 'esp32-s3-cam-n16r8', 'xiao-esp32-s3', 'metro-esp32-s3', 'arduino-nano-esp32']) {
      const def: any = MCU_CATALOG.find((b) => b.kind === kind)!;
      const reserved = def.pins.filter((p: any) => typeof p.gpioNumber === 'number' && /Reserved: octal PSRAM/.test(String(p.strappingNote ?? ''))).map((p: any) => p.gpioNumber);
      for (const p of reserved) expect(KIND_TUPLES[kind].outputs, `${kind} GPIO${p}`).not.toContain(p);
      // Equality, not membership: the row must be exactly the card's own GPIO pins minus the ones it marks reserved. No
      // exemption can be reintroduced without failing here.
      const cardPins: number[] = def.pins.filter((p: any) => typeof p.gpioNumber === 'number').map((p: any) => p.gpioNumber);
      const expected = [...new Set(cardPins)].filter((p: number) => !reserved.includes(p)).sort((a: number, b: number) => a - b);
      expect([...KIND_TUPLES[kind].outputs].sort((a: number, b: number) => a - b), kind).toEqual(expected);
    }
  });
  it('every row declares which PSRAM sizes its kind can be asked for, and nothing else is accepted', async () => {
    expect(KIND_TUPLES['esp32-s3'].psramMbChoices).toEqual([0, 2, 8]);
    expect(KIND_TUPLES['esp32-s3-n16r8'].psramMbChoices).toEqual([0, 2, 8]);
    for (const kind of ['esp32-devkit-v1', 'esp32-c3', 'esp32-c3-supermini']) expect(KIND_TUPLES[kind].psramMbChoices, kind).toEqual([0]);
    for (const [kind, sent, want] of [['esp32-s3-n16r8', 8, 8], ['esp32-s3-n16r8', 2, 2], ['esp32-s3-n16r8', 0, 0], ['esp32-s3', 2, 2], ['esp32-s3', undefined, 8]] as Array<[string, number | undefined, number]>) {
      const r = rig(); await r.send(msg(kind, sent === undefined ? {} : { psramMb: sent }));
      expect(errs(r.posted), `${kind} ${sent}`).toHaveLength(0);
      expect(r.created[0].psramMb, `${kind} ${sent}`).toBe(want);
    }
    for (const [kind, bad] of [['esp32-s3', 4], ['esp32-s3-n16r8', 4], ['esp32-s3-n16r8', 16], ['esp32-devkit-v1', 8]] as Array<[string, number]>) {
      const r = rig(); await r.send(msg(kind, { psramMb: bad }));
      expect(r.created, `${kind} ${bad}`).toEqual([]);
      expect(errs(r.posted)[0].message, `${kind} ${bad}`).toMatch(/PSRAM size does not match the kind/);
    }
  });
  const mk = () => {
    const posted: Array<Record<string, unknown>> = [];
    const rom = new Uint8Array(0x100); rom.set([0x7f, 0x45, 0x4c, 0x46]);
    const f = createWorkerRunnerFactory({
      slots: new WorkerSlots(4),
      getWasm: () => WASM,
      createPort: () => ({ postMessage: (m: Record<string, unknown>) => posted.push(m), onmessage: null, onerror: null, terminate: () => {} }),
      pinsFor: () => ({ outputPins: [2], inputPins: [] }),
      romFor: () => rom,
    } as never);
    return { f, posted };
  };
  const run = (kind: string, sdkConfig?: Record<string, unknown>) => {
    const def = MCU_CATALOG.find((b) => b.kind === kind)!;
    const row = tupleFor(kind)!;
    const t = mk();
    const runner = t.f({ id: `b-${kind}`, boardKind: kind, sdkConfig } as never, def, mergedImage(row));
    return { ...t, runner, init: t.posted[0] as Record<string, unknown> | undefined };
  };
  it('the plain DevKitC-1 sends its card\'s 2 MB, the N16R8 sends nothing because the row already says 8, and off sends 0', () => {
    const n8 = run('esp32-s3');
    expect(n8.runner).not.toBeNull();
    expect(n8.init!.psramMb).toBe(2);
    expect((checkMessage(n8.init).msg as { psramMb?: number } | null)?.psramMb).toBe(2);
    const n16 = run('esp32-s3-n16r8');
    expect(n16.runner).not.toBeNull();
    expect('psramMb' in n16.init!).toBe(false);
    expect((checkMessage(n16.init).msg as { psramMb?: number } | null)?.psramMb).toBe(8);
    const off = run('esp32-s3-n16r8', { psramEnabled: false });
    expect(off.init!.psramMb).toBe(0);
    expect((checkMessage(off.init).msg as { psramMb?: number } | null)?.psramMb).toBe(0);
    const offN8 = run('esp32-s3', { psramEnabled: false });
    expect(offN8.init!.psramMb).toBe(0);
  });
  it('a card size the kind cannot run gets no worker at all rather than a size the engine would refuse', () => {
    const def = { ...MCU_CATALOG.find((b) => b.kind === 'esp32-s3')!, kind: 'esp32-s3', psramKb: 4096 };
    const t = mk();
    expect(t.f({ id: 'bad', boardKind: 'esp32-s3' } as never, def as never, mergedImage(tupleFor('esp32-s3')!))).toBeNull();
    expect(t.posted).toHaveLength(0);
  });
});
