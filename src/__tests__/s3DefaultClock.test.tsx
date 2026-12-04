// The rate a NEW ESP32-S3 board gets is the rate this engine executes, everywhere that rate is read: the config a new board is
// created with, the resolver the runner uses, the catalog clock, its spec text, and the label drawn on the board. An earlier fix
// changed only the engine row's own field, which nothing reads for the rate, so a new S3 still defaulted to 160 and stopped.
import { describe, expect, it } from 'vitest';
import { MCU_CATALOG, getDefaultSdkConfig } from '../catalog/mcuCatalog';
import { DEMO_PROJECTS } from '../services/demoProjects';
import { S3_ENGINE_CPU_MHZ, boardCpuLabelMhz, guestClockChip, guestClockSpecText, guestCpuDefaultMhz, resolveGuestCpuMhz, s3CpuRateUnsupportedReason } from '../simulation/guestClock';
import { tupleFor } from '../simulation/esp32sim/engineKinds';

const S3_KINDS = ['arduino-nano-esp32', 'esp32-s3', 'esp32-s3-cam-n16r8', 'esp32-s3-n16r8', 'metro-esp32-s3', 'xiao-esp32-s3'];
const def = (kind: string): any => (MCU_CATALOG as any[]).find((d) => d.kind === kind);

describe.each(S3_KINDS)('%s: a new board runs at the rate the engine executes', (kind) => {
  it('is in the catalog and has an engine row', () => { expect(def(kind)).toBeTruthy(); expect(tupleFor(kind)).not.toBeNull(); });
  it('the default config a new board is created with is executable', () => {
    const c = getDefaultSdkConfig(def(kind));
    expect(c.cpuFreqMhz).toBe(S3_ENGINE_CPU_MHZ); expect(s3CpuRateUnsupportedReason(c.cpuFreqMhz)).toBeNull();
  });
  it('the runner-side default and resolver agree with it', () => {
    expect(guestCpuDefaultMhz(kind)).toBe(S3_ENGINE_CPU_MHZ);
    expect(resolveGuestCpuMhz(kind)).toBe(S3_ENGINE_CPU_MHZ);
    expect(tupleFor(kind)!.cpuMhz).toBe(S3_ENGINE_CPU_MHZ);
  });
  it('the catalog clock and its spec text say the same rate, not the ESP-IDF 160 default', () => {
    expect(def(kind).clockMhz).toBe(S3_ENGINE_CPU_MHZ);
    expect(def(kind).specs.Clock).toBe(guestClockSpecText(kind));
    expect(guestClockSpecText(kind)).toContain(`${S3_ENGINE_CPU_MHZ} MHz`);
    expect(guestClockSpecText(kind)).not.toContain('160 MHz default');
  });
  it('the label drawn on the board is the board\'s own configured rate, a saved 160 included', () => {
    expect(boardCpuLabelMhz(def(kind).kind, def(kind).clockMhz, undefined)).toBe(S3_ENGINE_CPU_MHZ);
    expect(boardCpuLabelMhz(def(kind).kind, def(kind).clockMhz, 160)).toBe(160);
  });
});

describe('every shipped example', () => {
  const boards = DEMO_PROJECTS.flatMap((p) => ((p.project as any).boards ?? []).map((b: any) => ({ ex: p.title, b })));
  it('has boards to check', () => { expect(boards.length).toBeGreaterThan(0); });
  it.each(boards.map((x) => [x.ex, x.b.boardKind ?? x.b.kind, x.b] as const))('%s / %s opens at a rate the engine can execute', (_ex, kind, b) => {
    if (guestClockChip(String(kind)) === null) return; // only an S3 is bound to the engine rate
    const saved = (b as any).sdkConfig?.cpuFreqMhz;
    const mhz = saved ?? getDefaultSdkConfig(def(String(kind))).cpuFreqMhz;
    expect(s3CpuRateUnsupportedReason(mhz), `${_ex} ${kind}`).toBeNull();
  });
});
