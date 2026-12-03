// What the user is told when the CPU touches an address this board does not answer. The engine records the fault
// (address, direction and cause) at the bus; this module turns it into the one line the serial monitor shows and decides
// what is worth saying. Nothing here guesses: a cause code the engine does not define is refused, not worded.
//
// The rule the whole slice follows: a surfaced fault STOPS the board. A firmware that carried on after a load or store the
// real chip would have faulted runs on garbage, and a message without a stop is a new kind of silent wrong answer.

/** The engine's cause codes, in the bus `Fault` order: 1 unmapped, 2 prohibited, 3 misaligned. */
export const FAULT_CAUSES = [1, 2, 3] as const;
export type FaultCause = (typeof FAULT_CAUSES)[number];

export interface EngineFault {
  /** The address the CPU touched, exactly as the bus recorded it. */
  addr: number;
  /** True for a write, false for a read (or an instruction fetch). */
  write: boolean;
  cause: FaultCause;
}

export const isFaultCause = (v: unknown): v is FaultCause => typeof v === 'number' && (FAULT_CAUSES as readonly number[]).includes(v);

/** Check a raw (addr, write, cause) triple from the engine. An unknown cause gives null: an unworded fault is not invented. */
export function checkFault(raw: { addr: unknown; write: unknown; cause: unknown } | null | undefined): EngineFault | null {
  if (!raw) return null;
  const { addr, write, cause } = raw;
  if (typeof addr !== 'number' || !Number.isInteger(addr) || addr < 0 || addr > 0xffff_ffff) return null;
  if (typeof write !== 'boolean') return null;
  if (!isFaultCause(cause)) return null;
  return { addr: addr >>> 0, write, cause };
}

/** The cause in words, for the line. Each cause says only what the engine knows. */
export function faultReason(cause: FaultCause): string {
  switch (cause) {
    case 1: return 'no memory or device on this board answers at that address';
    case 2: return 'an access of this kind is not allowed at that address';
    case 3: return 'the address is not aligned for that access width';
  }
}

const hex8 = (n: number): string => `0x${(n >>> 0).toString(16).padStart(8, '0')}`;

/** The S3 external-memory cache windows: data bus 0x3C000000-0x3DFFFFFF, instruction bus 0x42000000-0x43FFFFFF. Flash and PSRAM
 *  both appear here only through the cache MMU. A fault in them is a cache fault, not "no device": the address is a legal one,
 *  and it faulted because the cache MMU gave it no usable page. */
export const isCacheWindow = (addr: number): boolean => {
  const a = addr >>> 0;
  return (a >= 0x3c00_0000 && a <= 0x3dff_ffff) || (a >= 0x4200_0000 && a <= 0x43ff_ffff);
};

/** The cause in words for this address. An unmapped access inside a cache window is worded as the cache error it is: the engine
 *  returns no page when the MMU entry is marked invalid and when it points past the memory this board has, and says nothing
 *  finer, so neither does this line. Every other fault keeps the plain cause. */
export function faultReasonAt(f: EngineFault): string {
  if (f.cause === 1 && isCacheWindow(f.addr)) {
    return 'the cache MMU has no usable page for it (no entry was mapped, or the entry points past the memory this board has)';
  }
  return faultReason(f.cause);
}

/** The serial line: the address and the cause, then what happened to the board. Fixed words, no host data. */
export function faultLine(f: EngineFault): string {
  const what = f.write ? 'wrote to' : 'read from';
  const lead = f.cause === 1 && isCacheWindow(f.addr) ? 'cache error: ' : '';
  return `esp32sim: ${lead}the CPU ${what} ${hex8(f.addr)}, where ${faultReasonAt(f)}; the board stopped there.\n`;
}
