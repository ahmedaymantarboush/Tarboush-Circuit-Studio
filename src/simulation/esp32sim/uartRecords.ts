// UART hook records: the app side of the UART section of docs/notes/esp32sim-bus-hook-abi.md (engine patch 0007).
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

/** Strict wire validation of a record that crossed postMessage (the worker is trusted but checked, like every frame). */
export function isUartTxRecord(v: unknown): v is UartTxRecord {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return false;
  const r = v as Record<string, unknown>;
  const u32 = (x: unknown) => Number.isSafeInteger(x) && (x as number) >= 0 && (x as number) <= 0xffffffff;
  return (
    Number.isSafeInteger(r.cycle) && (r.cycle as number) >= 0 && (r.cycle as number) <= Number.MAX_SAFE_INTEGER &&
    u32(r.txPinsLo) && u32(r.txPinsHi) &&
    u32(r.baud) && (r.baud as number) <= UART_HOOK_BAUD_MAX &&
    Number.isSafeInteger(r.rxPin) && (r.rxPin as number) >= -1 && (r.rxPin as number) <= 63 &&
    Number.isSafeInteger(r.port) && (r.port as number) >= 0 && (r.port as number) <= 2 &&
    u32(r.byte) && (r.byte as number) <= 0xff
  );
}
