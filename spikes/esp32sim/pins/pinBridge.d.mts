import type { PadEdge, UartOptions } from './uartPad.mjs';
export const S3_ADC_RANGE_MV: number[];
export const VIH_FRAC: number;
export const VIL_FRAC: number;
export function pinKey(boardId: string, pin: number): string;
export const CHIP_INPUT_THRESHOLDS: Record<string, { vih: number; vil: number }>;
export function voltsToLogic(volts: number, prev: boolean | undefined, vdd?: number, chip?: string): boolean;
export function voltsToAdcRaw(volts: number, vref?: number): number;
export function voltsToAdcRawS3(volts: number, opts?: { atten?: number; bits?: number }): number;
export function dutyFromEdges(edges: Array<{ cycle: number; level: unknown }>, start: number, end: number, startLevel: unknown): number;
export class Esp32PinRunner {
  constructor(o: { emu: any; boardId: string; outputPins?: number[]; inputPins?: number[]; adcPins?: number[]; vdd?: number; readPinVoltage?: (pin: number) => number; bitBangMinEdges?: number; uartTxPin?: number | null; chip?: string });
  uartQueue: PadEdge[];
  uartEnd?: number;
  padEdges: PadEdge[];
  setAttenuation(pin: number, atten: number): void;
  uartTxEdges(bytes: ArrayLike<number>, baud: number, opts?: UartOptions): PadEdge[];
  sendUart(bytes: ArrayLike<number>, baud: number, opts?: UartOptions): void;
  reset(): void;
  takeUartPadEdges(): PadEdge[];
  step(dtMs: number): void;
  getPinDrives(): Record<string, { mode: string; digitalHigh: boolean; pwmDuty: number }>;
  stats(): { cycles: number; hz: number };
  dispose(): void;
}
