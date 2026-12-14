import { createBoardRunner, type BoardRunner } from '../../simulation/mcuEmulators';
import { getBoardDefinition } from '../../catalog/mcuCatalog';
import type { TcsBoard } from '../../types/circuit';

export interface SketchRun {
  /** Everything the sketch printed, in order. */
  out: string;
  runner: BoardRunner;
}

/**
 * Run an Arduino sketch for a number of steps.
 *
 * `createBoardRunner(...).step(ms)` with one big ms is not the same experiment as many small steps: the sketch's first
 * `millis()` then reads the end of the whole window, so `delay()` inside setup looks like it did nothing and any timing
 * assertion built on it is false. Drive the runner the way the UI does, in small steps, when the question is about time.
 */
export function runSketch(kind: string, code: string, options: { stepMs: number; steps: number }): SketchRun {
  const serial: string[] = [];
  const board: TcsBoard = {
    id: 'b', boardKind: kind, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [],
  };
  const runner = createBoardRunner(board, getBoardDefinition(kind), code, {
    onSerialOut: (t) => serial.push(t),
    onProtocolEvent: () => {},
    readPinVoltage: () => 0,
    onCameraState: () => {},
  });
  for (let i = 0; i < options.steps; i++) runner.step(options.stepMs);
  return { out: serial.join(''), runner };
}

/** The same experiment with the runner driven once for the whole window, for the artefact case. */
export function runSketchOneStep(kind: string, code: string, ms: number): SketchRun {
  return runSketch(kind, code, { stepMs: ms, steps: 1 });
}

/** Every `KEY=<number>` line the sketch printed, as numbers. */
export function numbers(out: string, key: string): number[] {
  return [...out.matchAll(new RegExp(`^${key}=(\\d+)$`, 'gm'))].map((m) => Number(m[1]));
}
