// UART part models, registered by compKind (docs/notes/uart-part-interface.md). The router calls them; a part never pulls an inbox.
// A part sends bytes by RETURNING them from take(): the router carries them to the engine only when the engine has the rx_push hook
// (UartPadSource.pushUartRx). Without it a part is receive-only and nothing it queues is claimed delivered. Windows, macOS and real
// hardware: UNVERIFIED.

export interface UartPartContext {
  compId: string; boardId: string; refHz: number; baud: number; gpio: number;
  /** The part's CURRENT props (edited in the inspector), read when needed, never cached. */
  props?: () => Record<string, unknown>;
  /** The current solver voltage on one of the part's own pins, read when needed, never cached. Undefined when the pin
      is unwired or no solver reading exists yet: the part treats that as a floating input, never as 0 V. */
  pinVolts?: (pinId: string) => number | undefined;
}

export interface UartPartModel {
  /** Bytes the board sent, in drain order, and the engine cycle (ref ticks) of the last byte. */
  receive(bytes: Uint8Array, lastByteCycle: number, ctx: UartPartContext): void;
  /** What the part wants to transmit now, at most maxBytes. Called once per step AFTER receive, never from inside receive. */
  take(nowCycle: number, maxBytes: number): { bytes: Uint8Array; baud: number } | null;
  /** Reply bytes the part itself dropped (one unit: bytes it wanted to send and could not hold). Input it discarded is NOT counted here. */
  lost(): number;
  /** Reply bytes still waiting inside the part. Optional. A power-off cut counts them as cut instead of deleting them silently. */
  queued?(): number;
}

export type UartPartFactory = (ctx: UartPartContext) => UartPartModel;

const registry = new Map<string, UartPartFactory>();

export function registerUartPart(compKind: string, make: UartPartFactory): void {
  if (registry.has(compKind)) throw new Error(`UART part '${compKind}' is already registered`);
  registry.set(compKind, make);
}
export function unregisterUartPart(compKind: string): void { registry.delete(compKind); }
export function uartPartFactory(compKind: string): UartPartFactory | undefined { return registry.get(compKind); }
