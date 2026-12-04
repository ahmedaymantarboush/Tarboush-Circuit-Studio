// The rate the engine executes at is not a choice: the pinned esp32sim build runs the S3 core at one frequency and refuses
// any other (pinBridge.ts:168). A row whose default is a rate the engine cannot execute is a board that starts and then
// stops. The chip's own rates stay in the data as facts; the ones this engine cannot execute carry a reason instead of
// being deleted, and the picker is where that reason is shown.
import { describe, expect, it } from 'vitest';
import { KIND_TUPLES } from '../simulation/esp32sim/engineKinds';
import { S3_CPU_FREQ_CHOICES_MHZ, S3_ENGINE_CPU_MHZ, s3CpuRateUnsupportedReason } from '../simulation/guestClock';

const rowsWithClock = Object.entries(KIND_TUPLES).filter(([, t]) => (t as { cpuMhz?: number }).cpuMhz !== undefined);
const S3_KINDS = ['arduino-nano-esp32', 'esp32-s3', 'esp32-s3-cam-n16r8', 'esp32-s3-n16r8', 'metro-esp32-s3', 'xiao-esp32-s3'];

describe('every board row that sets a guest CPU frequency defaults to the rate the engine executes at', () => {
  it('has rows to check, so an empty tuple table cannot pass this by accident', () => {
    expect(rowsWithClock.length).toBeGreaterThan(0);
  });

  it('pins the six ESP32-S3 kinds by name, so a new board cannot slip in unchecked', () => {
    expect(rowsWithClock.map(([k]) => k).sort()).toEqual(S3_KINDS);
  });

  it.each(rowsWithClock)('%s defaults to a rate this engine can execute', (_kind, t) => {
    const mhz = (t as { cpuMhz?: number }).cpuMhz!;
    expect(mhz).toBe(S3_ENGINE_CPU_MHZ);
    expect(s3CpuRateUnsupportedReason(mhz)).toBeNull();
  });

  it.each(rowsWithClock)('%s keeps the chip rates as facts in its choice list', (_kind, t) => {
    const choices = (t as { cpuMhzChoices?: readonly number[] }).cpuMhzChoices ?? [];
    expect([...choices]).toEqual([...S3_CPU_FREQ_CHOICES_MHZ]);
  });

  it.each(rowsWithClock)('%s gives every unexecutable rate a reason, so none is offered without one', (_kind, t) => {
    const choices = (t as { cpuMhzChoices?: readonly number[] }).cpuMhzChoices ?? [];
    for (const mhz of choices) {
      const reason = s3CpuRateUnsupportedReason(mhz);
      if (mhz === S3_ENGINE_CPU_MHZ) expect(reason).toBeNull();
      else expect(reason).toBe(`this engine build executes at ${S3_ENGINE_CPU_MHZ} MHz; ${mhz} MHz is not executable`);
    }
  });

  it.each(rowsWithClock)('%s keeps its default inside its own choice list', (_kind, t) => {
    const row = t as { cpuMhz?: number; cpuMhzChoices?: readonly number[] };
    expect(row.cpuMhzChoices ?? []).toContain(row.cpuMhz);
  });
});
