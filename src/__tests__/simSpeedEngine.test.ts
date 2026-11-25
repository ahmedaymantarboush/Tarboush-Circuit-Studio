import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';
import { MAX_SPEED, SpeedMeter, advanceFrame } from '../simulation/simSpeed';
import type { TcsProject } from '../types/circuit';

const project: TcsProject = {
  format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'uno',
  boards: [{ id: 'uno', boardKind: 'arduino-uno', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 9600, libraries: [] }],
  fileGroups: { g: [{ name: 'main.ino', content: 'void setup(){pinMode(13,OUTPUT);} void loop(){digitalWrite(13,HIGH);delay(100);digitalWrite(13,LOW);delay(100);}' }] },
  components: [], wires: [],
} as unknown as TcsProject;

/** Drive the real engine through the governor for `frames` animation frames of 16 ms, and report what the meter says. */
function drive(speed: number, frames: number) {
  const e = new SimulationEngine(project);
  const meter = new SpeedMeter(1e9);
  let sim = 0;
  const t0 = performance.now();
  for (let i = 0; i < frames; i++) {
    const f = advanceFrame({ speed, elapsedMs: 16, step: (d) => e.step(d), now: () => performance.now() });
    sim += f.simMs;
    meter.record(f.simMs, 16); // pretend the page runs at a perfect 60 fps
  }
  return { sim, wall: performance.now() - t0, meter: meter.value()! };
}

describe('governor on the real engine', () => {
  it('slow motion: 0.01x advances 1/100 of real time and the meter agrees', () => {
    const r = drive(0.01, 60);
    expect(r.sim).toBeCloseTo(60 * 16 * 0.01, 6);
    expect(r.meter).toBeCloseTo(0.01, 6);
  });
  it('1x advances real time', () => {
    expect(drive(1, 30).sim).toBeCloseTo(30 * 16, 6);
  });
  it('max does much more than 1x per frame budget and stays inside it (plus one chunk)', () => {
    const r = drive(MAX_SPEED, 20);
    console.log(`max-speed on this machine: ${(r.sim / r.wall).toFixed(1)}x real time (sim ${r.sim} ms in ${r.wall.toFixed(0)} ms wall)`);
    expect(r.sim).toBeGreaterThan(20 * 16);
    expect(r.wall).toBeLessThan(20 * (14 + 25) + 200);
  });
});
