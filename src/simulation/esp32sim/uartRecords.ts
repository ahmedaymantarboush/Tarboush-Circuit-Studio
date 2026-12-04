// UART hook records: the app side of the UART section of docs/notes/esp32sim-bus-hook-abi.md (the contract, in this
// tree) for engine patch 0007, which does not exist yet: nothing here has run against a real engine.
// One record per byte the firmware wrote to a UART TX FIFO, with the routing and baud the engine decoded at that
// moment from the GPIO matrix, IO_MUX and the divider registers. This replaces the guesses the console-edge path
// runs on (DEFAULT_CONSOLE_BAUD and the board's U0TXD default in uartRoute.ts): real byte, real baud, real pads.
//
// Accuracy label: the byte, baud and route are the engine's own register decode (not generic-model). What this
// transport does not carry: bit-level timing between bytes (the part receives bytes, not a waveform), inverted
// signals, and the wire's electrical state.

/** One TX record on the wire: 32 bytes little-endian. */
export const UART_TX_RECORD_BYTES = 32;
/** Most records one take may return: the engine's own buffer bound (65536, per the contract). */
export const UART_TX_RECORDS_TAKE_MAX = 65536;
/** Most records one worker->main frame may carry. A 100 ms advance at 4 Mbaud is about 40k bytes; this covers it. */
export const UART_TX_RECORDS_PER_FRAME_MAX = 64 * 1024;
/** Most records the main thread accumulates before dropping (and counting) the excess. */
export const UART_TX_RECORDS_QUEUED_MAX = 4 * UART_TX_RECORDS_PER_FRAME_MAX;
/** Most bytes one esp32sim_uart_rx_push call admits. */
export const UART_RX_PUSH_MAX_BYTES = 64 * 1024;
/** Baud sanity bound for the RX push path (the ESP32 UART tops out around 5 Mbaud). */
export const UART_HOOK_BAUD_MAX = 10_000_000;

export interface UartTxRecord {
  /** Engine cycle of the FIFO write (ref_hz epoch, same as gpio events). */
  cycle: number;
  /** TX pad masks: bit n of txPinsLo is GPIO n (0..31), bit n of txPinsHi is GPIO 32+n. Matrix fan-out included. */
  txPinsLo: number;
  txPinsHi: number;
  /** Configured baud at the FIFO write; 0 = none configured. */
  baud: number;
  /** The UART's routed RX pad at that moment; -1 = unrouted. */
  rxPin: number;
  /** UART port 0..2. */
  port: number;
  /** The byte written. */
  byte: number;
}

/** The GPIO numbers a record transmits on, low first (0..63). */
export function recordTxGpios(r: Pick<UartTxRecord, 'txPinsLo' | 'txPinsHi'>): number[] {
  const out: number[] = [];
  for (let i = 0; i < 32; i++) {
    if (r.txPinsLo & (1 << i)) out.push(i);
    if (r.txPinsHi & (1 << i)) out.push(32 + i);
  }
  return out;
}

/**
 * Decode `count` records from an engine buffer. Strict, because the buffer is engine memory: a count outside the
 * contract bound or a buffer too short for the count throws (the engine is misbehaving; the caller fails loudly).
 */
export function parseUartTxRecords(buf: Uint8Array, count: number): UartTxRecord[] {
  if (!Number.isSafeInteger(count) || count < 0 || count > UART_TX_RECORDS_TAKE_MAX) {
    throw new Error(`UART record count ${count} outside 0..${UART_TX_RECORDS_TAKE_MAX}`);
  }
  if (buf.length < count * UART_TX_RECORD_BYTES) {
    throw new Error(`UART record buffer too short: ${buf.length} bytes for ${count} records`);
  }
  const dv = new DataView(buf.buffer, buf.byteOffset, count * UART_TX_RECORD_BYTES);
  const out: UartTxRecord[] = [];
  for (let i = 0; i < count; i++) {
    const o = i * UART_TX_RECORD_BYTES;
    out.push({
      cycle: dv.getUint32(o, true) + dv.getUint32(o + 4, true) * 2 ** 32,
      txPinsLo: dv.getUint32(o + 8, true),
      txPinsHi: dv.getUint32(o + 12, true),
      baud: dv.getUint32(o + 16, true),
      rxPin: dv.getInt32(o + 20, true),
      port: dv.getUint32(o + 24, true),
      byte: dv.getUint32(o + 28, true),
    });
  }
  return out;
}

/**
 * Check one record that crossed postMessage. Two kinds of bad, kept apart on purpose:
 *  - structural (not an object, a field that is not an integer number): the worker is broken, the caller fails the frame.
 *  - a value the firmware can legitimately cause through registers (a divider that gives 80 Mbaud, a stray route): that
 *    record is repaired or dropped and counted, and the rest of the frame stands. Silent repair is never done: every
 *    change is reported through `flag`.
 * Returns 'structural', or { rec: null } for a dropped record, or { rec, flag } where flag is true when a field was repaired.
 */
export function sanitizeUartTxRecord(v: unknown): 'structural' | { rec: UartTxRecord | null; flag: boolean } {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return 'structural';
  const r = v as Record<string, unknown>;
  for (const k of ['cycle', 'txPinsLo', 'txPinsHi', 'baud', 'rxPin', 'port', 'byte']) {
    if (typeof r[k] !== 'number' || !Number.isInteger(r[k])) return 'structural';
  }
  const x = r as unknown as UartTxRecord;
  const u32 = (n: number) => n >= 0 && n <= 0xffffffff;
  if (x.cycle < 0 || x.cycle > Number.MAX_SAFE_INTEGER || !u32(x.txPinsLo) || !u32(x.txPinsHi) || x.byte < 0 || x.byte > 0xff || x.port < 0 || x.port > 2 || !u32(x.baud)) {
    return { rec: null, flag: true };
  }
  let flag = false;
  let baud = x.baud;
  if (baud > UART_HOOK_BAUD_MAX) { baud = 0; flag = true; } // not a baud the UART can run: unknown, never a guess
  let rxPin = x.rxPin;
  if (rxPin < -1 || rxPin > 63) { rxPin = -1; flag = true; }
  return { rec: { cycle: x.cycle, txPinsLo: x.txPinsLo, txPinsHi: x.txPinsHi, baud, rxPin, port: x.port, byte: x.byte }, flag };
}

/** Strict validation (no repair): true only for a record that needs none. */
export function isUartTxRecord(v: unknown): v is UartTxRecord {
  const s = sanitizeUartTxRecord(v);
  return s !== 'structural' && s.rec !== null && !s.flag;
}
