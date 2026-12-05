import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Reviewer B's finding, pinned: the row's whole claim is that the APP hands the meter applied time, and a harness that
// re-implements the app's frame loop cannot see the difference. App.tsx is not mounted here (a worker-backed board needs
// the wasm engine, and jsdom has no worker), so this reads the file and asserts the one thing that matters: the frame
// loop goes through paceFrame and nothing in App feeds the meter directly. Reverting that line to
// `speedMeterRef.current.record(dt, ...)` fails this test, which is the mutation that survived before.
const app = readFileSync('src/App.tsx', 'utf8'); // repo convention: vitest runs from the project root

describe('the frame loop is wired through paceFrame', () => {
  it('App calls paceFrame', () => {
    expect(app).toMatch(/paceFrame\(\{/);
  });

  it('nothing in App records to a meter itself: the absence is the property, not the call', () => {
    // Checked by absence rather than by presence: any direct meter call is a `.record(`, whatever the variable is
    // called after the next refactor. A rename cannot make this pass by accident, and a bypass cannot hide in a hook.
    expect(app).not.toMatch(/\.record\(/);
    expect(app).not.toMatch(/speedMeterRef\.current\.record\(/);
  });

  it('App hands over the boards and the engine pacing reader, not a stub', () => {
    expect(app).toMatch(/readBoardPacing:\s*\(id\)\s*=>\s*engine\.getBoardPacing\(id\)/);
    expect(app).toMatch(/boardIds:\s*project\.boards\.map\(\(b\)\s*=>\s*b\.id\)/);
  });

  it('calls it from inside the animation frame loop, once, not from a dead branch elsewhere', () => {
    const loopStart = app.indexOf('const loop = (now: number) =>');
    const loopEnd = app.indexOf('requestAnimationFrame(loop)', loopStart);
    expect(loopStart).toBeGreaterThan(-1);
    expect(loopEnd).toBeGreaterThan(loopStart);
    const body = app.slice(loopStart, loopEnd);
    expect(body.match(/paceFrame\(\{/g) ?? []).toHaveLength(1);
    expect(app.match(/paceFrame\(\{/g) ?? []).toHaveLength(1);
  });

  it('the three pieces the loop needs are constructed once, as refs', () => {
    expect(app).toMatch(/new FrameGovernor\(\)/);
    expect(app).toMatch(/new AppliedClock\(\)/);
    expect(app).toMatch(/new SpeedMeter\(\)/);
  });

  it('a pause and an engine rebuild reset the debt and the baselines, so nothing is replayed', () => {
    expect(app).toMatch(/frameGovernorRef\.current\.reset\(\)/);
    expect(app).toMatch(/appliedClockRef\.current\.reset\(\)/);
  });

  it('App hands the frame snapshot to the boards (so the monitor panel judges what the toolbar does) and to the toolbar', () => {
    expect(app).toMatch(/publishPacing:\s*\(snap,\s*boards\)\s*=>\s*engine\.setPacing\(snap,\s*boards\)/);
    expect(app).toMatch(/setPacingSnapshot\(frame\.pacing\)/);
    expect(app).toMatch(/pacing=\{pacingSnapshot\}/);
  });

  it('a pause tells the boards so, instead of leaving the last running verdict in the monitor', () => {
    expect(app).toMatch(/engineRef\.current\?\.setPacing\(\{ running: false \}\)/);
  });
});
