export interface LatencyStats { lagMs: number; droppedMs: number; droppedShare: number; rtf: number }
export function describeLatency(st: LatencyStats, opts?: { lagWarnMs?: number }): { level: 'ok' | 'lagging' | 'dropping'; label: 'generic-model'; text: string };
export class AsyncPinRunner {
  constructor(o: { port: any; boardId: string; board: string; app: Uint8Array; outputPins?: number[]; inputPins?: number[]; vdd?: number; chip?: string; readPinVoltage?: (pin: number) => number; maxQueuedMs?: number });
  ready(): Promise<void>;
  step(dtMs: number): void;
  flush(): Promise<void>;
  getPinDrives(): Record<string, unknown>;
  stats(): LatencyStats & Record<string, number | boolean>;
  dispose(): Promise<void>;
}
