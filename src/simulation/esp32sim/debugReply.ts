// Check a debug snapshot reply (the engine's pc and register list, possibly relayed by the worker) before the app shows it.
// The reply is treated as untrusted: only this exact shape passes, and the result is rebuilt from the checked fields.
// A refused reply means "unavailable"; no value is ever guessed or kept from an older reply.

export const DEBUG_MAX_REGS = 64;
const NAME = /^[a-z][a-z0-9_]{0,15}$/;
const U32_MAX = 0xffffffff;

export type DebugArch = 'xtensa' | 'riscv';
export interface DebugSnap {
  core: 0 | 1;
  arch: DebugArch;
  pc: number;
  /** Absent when the SP register is not in the list. */
  sp?: number;
  /** Null-prototype map: a register called "constructor" cannot reach Object.prototype. */
  registers: Record<string, number>;
  unavailable?: Array<'sp'>;
}
export type DebugReplyCheck = { ok: true; snap: DebugSnap } | { ok: false; reason: string };

const no = (reason: string): DebugReplyCheck => ({ ok: false, reason });
const isU32 = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= U32_MAX;
/** SP register by arch: Xtensa a1, RISC-V the register named sp (x2; a1 there is x11). */
const SP_NAME: Record<DebugArch, string> = { xtensa: 'a1', riscv: 'sp' };

/** What the APP knows and asked for. The reply is never allowed to choose these. */
export interface DebugExpect { arch: DebugArch; core: 0 | 1; coreCount: number }

export function checkDebugReply(raw: unknown, expect: DebugExpect): DebugReplyCheck {
  try { return check(raw, expect); } catch { return no('reply could not be read'); }
}

function check(raw: unknown, expect: DebugExpect): DebugReplyCheck {
  if (!Number.isInteger(expect.coreCount) || expect.coreCount < 1 || expect.coreCount > 2) return no('core count is not 1 or 2');
  if (expect.core >= expect.coreCount) return no('that core does not exist on this chip');
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return no('reply is not an object');
  const o = raw as Record<string, unknown>;
  const keys = Object.keys(o);
  if (keys.length !== 4 || !['core', 'arch', 'pc', 'regs'].every((k) => keys.includes(k))) return no('reply has missing or extra fields');
  const core = o.core, arch = o.arch, pc = o.pc, regs = o.regs;
  if (core !== 0 && core !== 1) return no('core must be 0 or 1');
  if (arch !== 'xtensa' && arch !== 'riscv') return no('unknown arch');
  if (!isU32(pc)) return no('pc is not an unsigned 32-bit integer');
  if (!Array.isArray(regs)) return no('regs is not a list');
  if (core !== expect.core) return no('reply is for another core than the one asked');
  if (arch !== expect.arch) return no('reply arch is not the arch of this chip');
  if (regs.length === 0) return no('empty register list');
  if (regs.length > DEBUG_MAX_REGS) return no('too many registers');
  const registers: Record<string, number> = Object.create(null);
  for (const e of regs) {
    if (!Array.isArray(e) || e.length !== 2) return no('a register entry is not a [name, value] pair');
    const [n, v] = e as [unknown, unknown];
    if (typeof n !== 'string' || !NAME.test(n)) return no('a register name is not allowed');
    if (!isU32(v)) return no('a register value is not an unsigned 32-bit integer');
    if (n in registers) return no('duplicate register name');
    registers[n] = v;
  }
  const spName = SP_NAME[arch];
  const snap: DebugSnap = { core, arch, pc, registers };
  if (spName in registers) snap.sp = registers[spName]; else snap.unavailable = ['sp'];
  return { ok: true, snap };
}
