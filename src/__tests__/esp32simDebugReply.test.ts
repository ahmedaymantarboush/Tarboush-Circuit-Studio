// @vitest-environment node
// App-side check of a debug snapshot reply (pc, registers) from the engine or the worker. No wasm needed.
// Anything that is not exactly the expected shape is refused and the snapshot says "unavailable".
import { describe, expect, it } from 'vitest';
import { checkDebugReply, DEBUG_MAX_REGS } from '../simulation/esp32sim/debugReply';

const xt = (over: Record<string, unknown> = {}) => ({ core: 0, arch: 'xtensa', pc: 0x40000400, regs: [['a0', 1], ['a1', 0x3fc90000], ['ps', 0x1f]], ...over });
const rv = (over: Record<string, unknown> = {}) => ({ core: 0, arch: 'riscv', pc: 0x42000000, regs: [['ra', 5], ['sp', 0x3fc80000], ['a1', 7]], ...over });
const XT = { arch: 'xtensa', core: 0, coreCount: 2 } as const;
const RV = { arch: 'riscv', core: 0, coreCount: 1 } as const;
const bad = (v: unknown, e: any = XT) => { const r = checkDebugReply(v, e); expect(r.ok, JSON.stringify(v)).toBe(false); };

describe('checkDebugReply: SP comes from the right register per arch', () => {
  it('xtensa SP is a1', () => { const r = checkDebugReply(xt(), XT); expect(r.ok && r.snap.sp).toBe(0x3fc90000); });
  it('riscv SP is the register named sp, never a1', () => { const r = checkDebugReply(rv(), RV); expect(r.ok && r.snap.sp).toBe(0x3fc80000); });
  it('a missing SP register leaves sp unavailable (not 0) but keeps pc', () => {
    const r = checkDebugReply(xt({ regs: [['a0', 1]] }), XT);
    expect(r.ok && r.snap.unavailable).toEqual(['sp']); expect(r.ok && r.snap.sp).toBeUndefined(); expect(r.ok && r.snap.pc).toBe(0x40000400);
  });
  it('riscv with only a1 has no SP', () => { const r = checkDebugReply(rv({ regs: [['a1', 9]] }), RV); expect(r.ok && r.snap.unavailable).toEqual(['sp']); });
});

describe('checkDebugReply: numbers', () => {
  it('accepts 0, 0x7FFFFFFF, 0x80000000 and 0xFFFFFFFF unchanged (unsigned)', () => {
    for (const v of [0, 0x7fffffff, 0x80000000, 0xffffffff]) { const r = checkDebugReply(xt({ pc: v, regs: [['a1', v]] }), XT); expect(r.ok && r.snap.pc).toBe(v); expect(r.ok && r.snap.sp).toBe(v); }
  });
  it('refuses NaN, Infinity, fractions, negatives, 2^32, strings and null for pc and for a register', () => {
    for (const v of [NaN, Infinity, -Infinity, 1.5, -1, 0x100000000, '5', null, undefined]) { bad(xt({ pc: v })); bad(xt({ regs: [['a1', v]] })); }
  });
});

describe('checkDebugReply: shape', () => {
  it('refuses a bad core, arch, non-object, array, extra field, missing field', () => {
    for (const v of [xt({ core: 2 }), xt({ core: -1 }), xt({ core: 0.5 }), xt({ core: '0' }), xt({ arch: 'arm' }), xt({ arch: 1 }), null, 5, 'x', [], xt({ extra: 1 }), xt({ regs: 'a1' }), xt({ regs: undefined }), { core: 0, arch: 'xtensa', regs: [] }]) bad(v);
  });
  it('refuses a register entry that is not a [name, value] pair', () => {
    for (const regs of [[['a1']], [['a1', 1, 2]], [['a1', 1], 'a2'], [{ a1: 1 }], [[1, 1]]]) bad(xt({ regs }));
  });
  it('refuses names outside [a-z][a-z0-9_]{0,15}', () => {
    for (const n of ['', 'A1', '1a', 'a-1', 'a1\n', 'a1\u0000', 'é', 'a'.repeat(17), '__proto__', ' a1']) bad(xt({ regs: [[n, 1]] }));
  });
  it('accepts a 16-byte name', () => { expect(checkDebugReply(xt({ regs: [['a'.repeat(16), 1]] }), XT).ok).toBe(true); });
  it('refuses a duplicate name', () => bad(xt({ regs: [['a1', 1], ['a1', 2]] })));
  it('64 registers accepted, 65 refused', () => {
    const mk = (n: number) => Array.from({ length: n }, (_, i) => ['r' + i, i]);
    expect(DEBUG_MAX_REGS).toBe(64); expect(checkDebugReply(xt({ regs: mk(64) }), XT).ok).toBe(true); bad(xt({ regs: mk(65) }));
  });
  it('a register named constructor or toString cannot reach Object.prototype (null-prototype map)', () => {
    const r = checkDebugReply(xt({ regs: [['constructor', 1], ['tostring', 2], ['a1', 3]] }), XT);
    expect(r.ok).toBe(true);
    if (r.ok) { expect(Object.getPrototypeOf(r.snap.registers)).toBeNull(); expect(r.snap.registers.constructor).toBe(1); expect(({} as Record<string, unknown>).constructor).toBe(Object); }
  });
  it('the result is rebuilt: a getter or proxy on the input is read once, extra keys never copied', () => {
    let reads = 0; const input = xt(); Object.defineProperty(input, 'pc', { get() { reads++; return 4; }, enumerable: true });
    const r = checkDebugReply(input, XT); expect(r.ok).toBe(true); expect(reads).toBe(1);
    if (r.ok) expect(Object.keys(r.snap).sort()).toEqual(['arch', 'core', 'pc', 'registers', 'sp', 'unavailable'].filter((k) => k !== 'unavailable'));
  });
});

describe('checkDebugReply: the app, not the reply, decides arch, core and core count', () => {
  it('a hostile riscv reply for an xtensa chip is refused, and the reverse', () => { bad(rv(), XT); bad(xt(), RV); });
  it('a reply for core 1 when core 0 was asked is refused', () => { bad(xt({ core: 1 }), XT); bad(xt({ core: 0 }), { ...XT, core: 1 }); });
  it('core 1 is refused on a one-core chip even if the reply says core 1 and the app asked for 1', () => { bad(xt({ core: 1 }), { arch: 'xtensa', core: 1, coreCount: 1 }); });
  it('core 1 is accepted on a two-core chip when asked', () => { expect(checkDebugReply(xt({ core: 1 }), { ...XT, core: 1 }).ok).toBe(true); });
  it('a core count of 0, 3, 1.5 or NaN from the app is refused', () => { for (const coreCount of [0, 3, 1.5, NaN, -1]) bad(xt(), { ...XT, coreCount }); });
});
describe('checkDebugReply: never throws, and an empty register list is refused', () => {
  it('a throwing getter, a revoked proxy and a hostile toString give ok:false, not an exception', () => {
    const g = xt(); Object.defineProperty(g, 'pc', { get() { throw new Error('boom'); }, enumerable: true });
    expect(() => checkDebugReply(g, XT)).not.toThrow(); expect(checkDebugReply(g, XT).ok).toBe(false);
    const { proxy, revoke } = Proxy.revocable({}, {}); revoke();
    expect(() => checkDebugReply(proxy, XT)).not.toThrow(); expect(checkDebugReply(proxy, XT).ok).toBe(false);
    const hostile = xt({ regs: [[{ toString() { throw new Error('x'); } }, 1]] });
    expect(() => checkDebugReply(hostile, XT)).not.toThrow(); expect(checkDebugReply(hostile, XT).ok).toBe(false);
  });
  it('an empty register list is refused', () => bad(xt({ regs: [] })));
});
