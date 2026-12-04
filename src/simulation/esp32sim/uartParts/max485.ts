// MAX485 RS-485 transceiver model. Accuracy label: generic-model. A transparent half-duplex level/line converter:
// it carries UART bytes between the TTL side (DI/RO) and the differential bus, with no protocol, framing or buffering
// of its own. Modelled: the DE/RE direction pin (high = transmit: the driver takes DI bytes; low = receive: DI is
// ignored; floating = receive, the fail-safe direction), the datasheet input thresholds (VIH min 2.0 V, VIL max 0.8 V
// on DE, DI, RE; between them the datasheet leaves the input undefined, so the model holds the previous direction), the
// direction is sampled once per receive() call (one engine step): a change takes effect with a one-step lag and the bytes
// of one call all follow one direction (counters only, no timing inside a frame), and the receiver fail-safe (an OPEN
// receiver input reads logic-high; this says nothing about an idle or undriven terminated bus; datasheet General
// Description, a datasheet-family statement covering the MAX485 with no per-part exception). The solver reports 0 V for
// an unwired pin, so the engine hands the part undefined for a pin with no wire (floating). NOT modelled:
// the A/B bus side (the catalog part carries no A/B pins, so bytes the driver takes go no further and are counted in
// diAccepted), the other transceiver on a real bus, Modbus or any protocol, termination, contention, and analog
// levels on RO. Pin semantics follow the datasheet: DI is the driver input (board TX), RO the receiver output (board
// RX). Replies reach the board only through the engine's rx_push hook, and this part never has any. Windows, macOS
// and real hardware: UNVERIFIED.
import { registerUartPart, type UartPartContext, type UartPartModel } from '../uartPartRegistry';

export const MAX485_KIND = 'max485-rs485';
export const MAX485_ACCURACY = 'generic-model';
/** Datasheet electrical characteristics: Input High Voltage min on DE, DI and RE. */
export const MAX485_VIH_V = 2.0;
/** Datasheet electrical characteristics: Input Low Voltage max on DE, DI and RE. */
export const MAX485_VIL_V = 0.8;

export class Max485Model implements UartPartModel {
  private dir: 'transmit' | 'receive' = 'receive'; // the fail-safe direction before any level is seen
  private accepted = 0; // bytes the driver took in transmit mode (the bus side is not modelled: they go no further)
  private ignored = 0; // DI bytes in receive mode
  constructor(private readonly ctx: UartPartContext) {}

  /** The resolved direction: high (>= VIH) transmit, low (<= VIL) receive, floating receive, between the thresholds
      the datasheet leaves undefined so the previous direction holds. */
  direction(): 'transmit' | 'receive' {
    const v = this.ctx.pinVolts?.('DE');
    if (v === undefined || !Number.isFinite(v)) { this.dir = 'receive'; return 'receive'; } // floating: receive, and mid-band then holds receive
    if (v >= MAX485_VIH_V) this.dir = 'transmit';
    else if (v <= MAX485_VIL_V) this.dir = 'receive';
    return this.dir;
  }

  diAccepted(): number { return this.accepted; }
  diIgnored(): number { return this.ignored; }
  /** Reply bytes the part wanted to send and could not hold. This part never sends: 0. */
  lost(): number { return 0; }
  queued(): number { return 0; }

  receive(bytes: Uint8Array, _lastByteCycle: number): void {
    if (this.direction() === 'transmit') this.accepted += bytes.length;
    else this.ignored += bytes.length;
  }

  /** RO never carries bytes here: in transmit the receiver is disabled, in receive an open bus reads fail-safe high
      (an idle line, no start bit), and no bus peer exists in the catalog to drive it. */
  take(_nowCycle: number, _maxBytes: number): null {
    return null;
  }
}

registerUartPart(MAX485_KIND, (ctx) => new Max485Model(ctx));
