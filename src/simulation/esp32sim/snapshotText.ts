import type { CpuDebugSnapshot } from '../../types/circuit';

/** Text for the PC and SP fields. A field the engine could not read says so, never a made-up number. */
export function snapshotText(s: CpuDebugSnapshot): { pc: string; sp: string } {
  const hex = (v: number) => `0x${v.toString(16)}`;
  return {
    pc: s.unavailable?.includes('pc') ? 'unavailable' : hex(s.pc),
    sp: s.unavailable?.includes('sp') ? 'unavailable' : hex(s.sp),
  };
}
