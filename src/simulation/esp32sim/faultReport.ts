// What the user is told when the CPU touches an address this board does not answer. The engine records the fault
// (address, direction and cause) at the bus; this module turns it into the one line the serial monitor shows and decides
// what is worth saying. Nothing here guesses: a cause code the engine does not define is refused, not worded.
//
// The rule the whole slice follows: a surfaced fault STOPS the board. A firmware that carried on after a load or store the
// real chip would have faulted runs on garbage, and a message without a stop is a new kind of silent wrong answer.

/** The engine's cause codes. 1 to 3 are bus faults, in the bus `Fault` order: unmapped, prohibited, misaligned. 4 to 6 are the
 *  PSRAM command model owning up to an answer that is the model's, not a part's: 4 a command it does not implement (a read
 *  gets 0xff), 5 an access outside the array, 6 the first CPU access through a PSRAM cache window when no SPI1 command had reached the PSRAM chip (the address is a PSRAM byte offset), 7 the classic ESP32
 *  quad PSRAM adapter answering 0xff for a transaction it does not implement (the board keeps running), 8 a PSRAM command of the
 *  other chip family than the board's (psramMode): answered 0xff, the model's answer, and the board stops. */
export const FAULT_CAUSES = [1, 2, 3, 4, 5, 6, 7, 8] as const;
export type FaultCause = (typeof FAULT_CAUSES)[number];

export interface EngineFault {
  /** The address the CPU touched, exactly as the bus recorded it. */
  addr: number;
  /** True for a write, false for a read (or an instruction fetch). */
  write: boolean;
  cause: FaultCause;
}

/** Whether a surfaced cause stops the board. Every one does except 6 and 7: after cause 6 the model still answers correctly for what
 *  it implements, so the board runs on and the line says so. Causes 4 and 5 stop it: the firmware would carry on with a value
 *  the model made up (0xff) or after a write the model refused. */
export const faultStops = (cause: FaultCause): boolean => cause !== 6 && cause !== 7;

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
    case 4: return 'the PSRAM command is not implemented by this model, so a read of it got 0xff, which is the model\'s answer and not a measurement of any part. This is said once per command: later identical answers are silent';
    case 5: return 'the access is outside the PSRAM array; it is refused, and any bytes read past the end got 0xff, the model\'s answer and not a measurement. This is said once per direction: later ones are silent';
    case 7: return 'the classic ESP32 PSRAM adapter does not implement that transaction, so a read of it got 0xff, which is the model\'s answer and not a measurement of any part';
    case 8: return 'the PSRAM command belongs to the other chip type than this board\'s PSRAM (quad or octal), so the model answered 0xff, which is the model\'s answer and not a measurement of any part. The firmware\'s PSRAM driver does not match the board. This is said once per command: later identical answers are silent';
    case 6: return 'the CPU used the PSRAM cache window before any SPI1 command reached the PSRAM chip. The real ESP-IDF driver initialises the chip inside esp_psram_init before it maps the window, so this firmware may not have initialised it (or something earlier did); the model answers anyway, and what a real part does then is not known. This is said once per run'
  }
}

const psramCause = (c: FaultCause): boolean => c >= 4;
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
export function faultLine(f: EngineFault, _opts: { brief?: boolean } = {}): string {
  const what = f.write ? 'wrote to' : 'read from';
  if (psramCause(f.cause)) {
    // For the PSRAM causes the address is a PSRAM offset (causes 5 and 6, the window notice) or the command word (cause 4): not a CPU bus address.
    const dir = f.write ? 'write' : 'read';
    const where = f.cause === 5 ? `PSRAM ${dir} at offset ${hex8(f.addr)}` : f.cause === 6 ? `PSRAM window access (${dir}) at offset ${hex8(f.addr)}` : `PSRAM command 0x${(f.addr >>> 0).toString(16)} (${dir})`;
    const end = faultStops(f.cause) ? 'the board stopped there.' : 'the board is still running.';
    // Cause 6 is one notice per run (engine patch 0010), so every line is said in full; `brief` is accepted and ignored.
    return `esp32sim: ${where}: ${faultReason(f.cause)}; ${end}\n`;
  }
  const lead = f.cause === 1 && isCacheWindow(f.addr) ? 'cache error: ' : '';
  return `esp32sim: ${lead}the CPU ${what} ${hex8(f.addr)}, where ${faultReasonAt(f)}; the board stopped there.\n`;
}
