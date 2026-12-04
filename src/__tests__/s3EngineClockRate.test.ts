// The rate the engine executes at is not a choice: the pinned esp32sim build runs the S3 core at one frequency and
// refuses any other (pinBridge.ts:168). A board row whose default, or whose offered choice, is a rate the engine
// cannot execute is a dead board: it starts, the worker comes up, and the runner throws, leaving the board stopped.
// This pins the rows to the engine's rate so no kind carries a latent dead default again.
import { describe, expect, it } from 'vitest';
import { KIND_TUPLES } from '../simulation/esp32sim/engineKinds';
import { S3_CPU_FREQ_MAX_MHZ } from '../simulation/guestClock';

/** The rate this engine build executes at: the datasheet maximum and the engine's fixed rate (240 MHz). */
const ENGINE_CPU_MHZ = S3_CPU_FREQ_MAX_MHZ;

const rowsWithClock = Object.entries(KIND_TUPLES).filter(([, t]) => (t as { cpuMhz?: number }).cpuMhz !== undefined);

describe('every board row that sets a guest CPU frequency uses the rate the engine executes at', () => {
  it('has rows to check, so an empty tuple table cannot pass this by accident', () => {
    expect(rowsWithClock.length).toBeGreaterThan(0);
  });

  it.each(rowsWithClock)('%s defaults to the engine rate', (_kind, t) => {
    expect((t as { cpuMhz?: number }).cpuMhz).toBe(ENGINE_CPU_MHZ);
  });

  it.each(rowsWithClock)('%s offers only rates the engine can execute', (_kind, t) => {
    const choices = (t as { cpuMhzChoices?: readonly number[] }).cpuMhzChoices ?? [];
    expect(choices.length).toBeGreaterThan(0);
    expect([...choices].every((m) => m === ENGINE_CPU_MHZ)).toBe(true);
  });

  it.each(rowsWithClock)('%s keeps its default inside its own choice list', (_kind, t) => {
    const row = t as { cpuMhz?: number; cpuMhzChoices?: readonly number[] };
    expect(row.cpuMhzChoices ?? []).toContain(row.cpuMhz);
  });

  it('names every kind it covers, so a new S3 board cannot slip in unchecked', () => {
    expect(rowsWithClock.map(([k]) => k).sort()).toEqual([
      'arduino-nano-esp32', 'esp32-s3', 'esp32-s3-cam-n16r8', 'esp32-s3-n16r8', 'metro-esp32-s3', 'xiao-esp32-s3',
    ]);
  });
});
