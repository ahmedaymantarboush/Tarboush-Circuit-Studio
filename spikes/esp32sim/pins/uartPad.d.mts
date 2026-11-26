export interface UartOptions { hz?: number; startCycle?: number; dataBits?: number; parity?: 'none' | 'even' | 'odd'; stopBits?: number }
export interface PadEdge { cycle: number; level: number | boolean }
export function uartFrameEdges(bytes: ArrayLike<number>, baud: number, opts?: UartOptions): PadEdge[];
export function decodeUartEdges(edges: PadEdge[], baud: number, opts?: UartOptions): { bytes: number[]; framingErrors: number; parityErrors: number };
