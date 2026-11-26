// @vitest-environment node
// The wasm wrapper's debug snapshot: feature detection over all six exports as a group, index discipline, poison, old wasm.
import { describe, expect, it } from 'vitest';
import { buildWasmEmulator, type Exports } from '../simulation/esp32sim/wasmEmu';
import { DEBUG_EXPORTS } from '../simulation/esp32sim/debugFeature';
import { checkDebugReply } from '../simulation/esp32sim/debugReply';

type Reg = [string, number];
interface Opt { cores?: number; regs?: Reg[][]; omit?: string[]; failOn?: string; ret?: Partial<Record<string, number>>; pcs?: number[] }
function fake(o: Opt = {}) {
  const calls: Array<[string, number[]]> = []; let taken: Reg[] = []; let bump = 2048;
  const memory = new WebAssembly.Memory({ initial: 1 });
  const bytes = new Uint8Array(memory.buffer);
  const cores = o.cores ?? 2;
  const regs = o.regs ?? [[['a0', 1], ['a1', 0x3fc90000], ['ps', 0x1f]], [['a0', 2], ['a1', 0x3fc91000], ['ps', 0x2f]]];
  const wrap = (name: string, f: (...a: number[]) => number) => (...a: number[]) => { calls.push([name, a]); if (o.failOn === name) throw new WebAssembly.RuntimeError('unreachable'); return o.ret && name in o.ret ? (o.ret[name] as number) : f(...a); };
  const names: number[] = [];
  const x: Record<string, unknown> = {
    memory,
    esp32sim_alloc: wrap('esp32sim_alloc', (n) => { const p = bump; bump += n + 8; return p; }), esp32sim_free: wrap('esp32sim_free', () => 0),
    esp32sim_new: wrap('esp32sim_new', () => 7), esp32sim_delete: wrap('esp32sim_delete', () => 0), esp32sim_set_jit: wrap('esp32sim_set_jit', () => 0),
    esp32sim_cpu_hz: wrap('esp32sim_cpu_hz', () => 1000),
    esp32sim_core_count: wrap('esp32sim_core_count', () => cores),
    esp32sim_pc: wrap('esp32sim_pc', (_e, c) => (o.pcs ? o.pcs[c] : 0x40000400 + c) | 0),
    esp32sim_regs_take: wrap('esp32sim_regs_take', (_e, c) => {
      taken = regs[c] ?? []; names.length = 0;
      taken.forEach(([n]) => { const p = bump; bump += 32; for (let i = 0; i < n.length; i++) bytes[p + i] = n.charCodeAt(i); names.push(p); });
      return taken.length;
    }),
    esp32sim_regs_name_ptr: wrap('esp32sim_regs_name_ptr', (_e, i) => names[i] ?? 0),
    esp32sim_regs_name_len: wrap('esp32sim_regs_name_len', (_e, i) => taken[i]?.[0].length ?? 0),
    esp32sim_regs_value: wrap('esp32sim_regs_value', (_e, i) => (taken[i]?.[1] ?? 0) | 0),
  };
  for (const n of o.omit ?? []) delete x[n];
  const emu = buildWasmEmulator(x as unknown as Exports, { board: 'none' });
  calls.length = 0;
  const maxValueIndex = () => Math.max(-1, ...calls.filter(([n]) => n === 'esp32sim_regs_value').map(([, a]) => a[1]));
  return { emu, calls, maxValueIndex };
}
const names = (c: Array<[string, number[]]>) => c.map(([n]) => n);

describe('debug feature: all six exports or none', () => {
  it('lists exactly the six exports', () => {
    expect([...DEBUG_EXPORTS].sort()).toEqual(['esp32sim_core_count', 'esp32sim_pc', 'esp32sim_regs_name_len', 'esp32sim_regs_name_ptr', 'esp32sim_regs_take', 'esp32sim_regs_value']);
  });
  it('is available with all six', () => { expect(fake().emu.debugAvailable()).toBe(true); });
  for (const missing of ['esp32sim_core_count', 'esp32sim_pc', 'esp32sim_regs_take', 'esp32sim_regs_name_ptr', 'esp32sim_regs_name_len', 'esp32sim_regs_value']) {
    it(`is unavailable without ${missing}, and then NO debug export is called (pc without regs, or regs without pc, gives nothing)`, () => {
      const f = fake({ omit: [missing] });
      expect(f.emu.debugAvailable()).toBe(false);
      expect(f.emu.debugSnapshot(0)).toBeUndefined();
      expect(f.calls).toEqual([]);
    });
  }
  it('an export that is present but not a function counts as missing', () => {
    const f = fake(); // a wasm global or a number under the same name must not pass
    const x = { memory: new WebAssembly.Memory({ initial: 1 }), esp32sim_alloc: () => 1, esp32sim_free: () => 0, esp32sim_new: () => 7, esp32sim_delete: () => 0, esp32sim_set_jit: () => 0, esp32sim_cpu_hz: () => 1, esp32sim_core_count: 2, esp32sim_pc: () => 1, esp32sim_regs_take: () => 1, esp32sim_regs_name_ptr: () => 1, esp32sim_regs_name_len: () => 1, esp32sim_regs_value: () => 1 };
    expect(buildWasmEmulator(x as unknown as Exports, { board: 'none' }).debugAvailable()).toBe(false);
    expect(f.emu.debugAvailable()).toBe(true);
  });
});

describe('debug snapshot: values and index discipline', () => {
  it('returns pc and the list of the asked core, in order', () => {
    const f = fake(); const s = f.emu.debugSnapshot(1);
    expect(s).toEqual({ core: 1, pc: 0x40000401, regs: [['a0', 2], ['a1', 0x3fc91000], ['ps', 0x2f]] });
  });
  it('checks the core against core_count BEFORE pc or take (a real pc can be 0 or 0xFFFFFFFF)', () => {
    for (const core of [2, 3, 1.5, -1, NaN, Infinity, '1' as unknown as number]) {
      const f = fake({ cores: 2 });
      expect(f.emu.debugSnapshot(core), String(core)).toBeUndefined();
      expect(names(f.calls).filter((n) => n === 'esp32sim_pc' || n === 'esp32sim_regs_take'), String(core)).toEqual([]);
    }
    const one = fake({ cores: 1 }); expect(one.emu.debugSnapshot(1)).toBeUndefined(); expect(names(one.calls)).not.toContain('esp32sim_pc');
    expect(one.emu.debugSnapshot(0)).toBeDefined();
  });
  it('refuses a core_count that is not 1 or 2', () => {
    for (const n of [0, 3, -1, 1000]) { const f = fake({ ret: { esp32sim_core_count: n } }); expect(f.emu.debugSnapshot(0), String(n)).toBeUndefined(); expect(names(f.calls)).not.toContain('esp32sim_pc'); }
  });
  it('treats pc and register values as unsigned (the wasm returns signed 32-bit)', () => {
    const f = fake({ pcs: [0xffffffff, 0], regs: [[['a1', 0xffffffff], ['a2', 0x80000000], ['a3', 0]], []] });
    expect(f.emu.debugSnapshot(0)).toEqual({ core: 0, pc: 0xffffffff, regs: [['a1', 0xffffffff], ['a2', 0x80000000], ['a3', 0]] });
  });
  it('take returning 0, a negative, a fraction or more than 64 gives unavailable and reads no value', () => {
    for (const n of [0, -1, 65, 1000, 2.5]) { const f = fake({ ret: { esp32sim_regs_take: n } }); expect(f.emu.debugSnapshot(0), String(n)).toBeUndefined(); expect(f.maxValueIndex()).toBe(-1); }
  });
  it('accepts exactly 64 registers and never reads a value at or past the count', () => {
    const r64: Reg[] = Array.from({ length: 64 }, (_, i) => [`r${i}`, i]);
    const f = fake({ regs: [r64, r64] }); const s = f.emu.debugSnapshot(0);
    expect(s?.regs.length).toBe(64); expect(f.maxValueIndex()).toBe(63);
    const small = fake(); small.emu.debugSnapshot(0); expect(small.maxValueIndex()).toBe(2);
    expect(Math.max(...small.calls.filter(([n]) => n.startsWith('esp32sim_regs_name')).map(([, a]) => a[1]))).toBe(2);
  });
  it('a REAL list of 65 registers is refused at the boundary (cap 64), with no value read', () => {
    const r65: Reg[] = Array.from({ length: 65 }, (_, i) => [`r${i}`, i]);
    const f = fake({ regs: [r65, r65] }); expect(f.emu.debugSnapshot(0)).toBeUndefined(); expect(f.maxValueIndex()).toBe(-1);
  });
  it('a name with length 0, over 16, or a pointer outside memory gives unavailable', () => {
    const base = fake();
    for (const ret of [{ esp32sim_regs_name_len: 0 }, { esp32sim_regs_name_len: 17 }, { esp32sim_regs_name_len: -1 }, { esp32sim_regs_name_ptr: 0 }, { esp32sim_regs_name_ptr: 65535 }, { esp32sim_regs_name_ptr: -1 }]) {
      const f = fake({ ret }); expect(f.emu.debugSnapshot(0), JSON.stringify(ret)).toBeUndefined();
    }
    expect(base.emu.debugSnapshot(0)).toBeDefined();
  });
  it('the result passes the app reply check once the app adds the arch it knows', () => {
    const s = fake().emu.debugSnapshot(0)!;
    const r = checkDebugReply({ ...s, arch: 'xtensa' }, { arch: 'xtensa', core: 0, coreCount: 2 });
    expect(r.ok && r.snap.sp).toBe(0x3fc90000);
  });
  it('is deterministic: the same calls give the same result', () => {
    const a = fake().emu.debugSnapshot(0), b = fake().emu.debugSnapshot(0); expect(a).toEqual(b);
  });
});

describe('debug snapshot: values the engine returns that are not 32-bit integers (no poison, just unavailable)', () => {
  const bad = [NaN, Infinity, -Infinity, 1.5, 0x100000000, -0x80000001, '5' as unknown as number, null as unknown as number, undefined as unknown as number];
  it('a pc that is not an integer in -2^31..2^32-1 gives unavailable and the engine stays usable', () => {
    for (const v of bad) { const f = fake({ ret: { esp32sim_pc: v } }); expect(f.emu.debugSnapshot(0), String(v)).toBeUndefined(); expect(f.emu.poisoned(), String(v)).toBe(false); }
  });
  it('a register value that is not such an integer gives unavailable and the engine stays usable', () => {
    for (const v of bad) { const f = fake({ ret: { esp32sim_regs_value: v } }); expect(f.emu.debugSnapshot(0), String(v)).toBeUndefined(); expect(f.emu.poisoned(), String(v)).toBe(false); }
  });
  it('the bounds themselves are accepted: -2^31 reads as 0x80000000, 2^32-1 as 0xFFFFFFFF', () => {
    const f = fake({ ret: { esp32sim_pc: -0x80000000 } }); expect(f.emu.debugSnapshot(0)?.pc).toBe(0x80000000);
    const g = fake({ ret: { esp32sim_pc: 0xffffffff } }); expect(g.emu.debugSnapshot(0)?.pc).toBe(0xffffffff);
  });
  it('core -1 and core 1.5 make no engine call at all', () => { const f = fake(); f.emu.debugSnapshot(-1); f.emu.debugSnapshot(1.5); expect(f.calls).toEqual([]); });
});

describe('debug snapshot: poison', () => {
  it('a trap inside a debug export poisons; after that no export is called and nothing is returned', () => {
    for (const failOn of ['esp32sim_core_count', 'esp32sim_pc', 'esp32sim_regs_take', 'esp32sim_regs_name_ptr', 'esp32sim_regs_name_len', 'esp32sim_regs_value']) {
      const f = fake({ failOn });
      expect(() => f.emu.debugSnapshot(0), failOn).toThrow(/trapped/);
      expect(f.emu.poisoned()).toBe(true);
      const before = f.calls.length;
      expect(f.emu.debugSnapshot(0), failOn).toBeUndefined();
      expect(f.emu.debugAvailable(), failOn).toBe(false);
      f.emu.dispose?.();
      expect(f.calls.length, failOn).toBe(before);
    }
  });
});
