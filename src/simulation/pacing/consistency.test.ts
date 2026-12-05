import { describe, expect, it } from 'vitest';
import { describeLatency } from '../esp32sim/latency';
import { MAX_SPEED } from '../simSpeed';
import { PACING_KEEP_UP_TOLERANCE, type PacingSnapshot } from './verdict';

// The row's acceptance criterion. Before this, the toolbar called a board "on target" within 10 percent of the speed asked
// for and the monitor panel called it "dropping" above a 1 percent dropped share, so a board dropping 5 percent read
// "running 1.00x" in the toolbar and "falling behind" in the panel. This test mounts the REAL toolbar component and the REAL
// panel function on the same snapshot and requires them to agree on whether the board is behind, across a sweep that
// straddles both old thresholds. A second rule reintroduced in either place fails it.

async function toolbarText(snap: PacingSnapshot): Promise<string> {
  const React = await import('react');
  const { createRoot } = await import('react-dom/client');
  const { act } = await import('react-dom/test-utils');
  const { SpeedControl } = await import('../../components/SpeedControl');
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => {
    root.render(React.createElement(SpeedControl, { speed: snap.target as number, onChange: () => {}, running: snap.running, achieved: snap.applied as number | null, pacing: snap }));
  });
  const text = host.querySelector('[data-testid=speed-readout]')!.textContent ?? '';
  await act(async () => root.unmount());
  host.remove();
  return text;
}

const toolbarBehind = (t: string) => /machine limit|pins lagging/.test(t);
const panelBehind = (level: string) => level === 'dropping' || level === 'lagging';

describe('the toolbar and the monitor panel are one rule', () => {
  it('a board dropping 5 percent is behind in both, not "running 1x" in one and "falling behind" in the other', async () => {
    const snap: PacingSnapshot = { running: true, target: 1, applied: 0.95, droppedShare: 0.05, lagMs: 20, shareBasis: 'recent' };
    const text = await toolbarText(snap);
    const panel = describeLatency({ lagMs: 20, droppedMs: 5, droppedShare: 0.05 }, { pacing: snap });
    expect(text).toBe('running 0.95x (target 1x, machine limit)');
    expect(panel.level).toBe('dropping');
  });

  it('agrees on behind versus fine across rates and shares that straddle the old 10 percent and 1 percent lines', async () => {
    const rates = [1, 1 - PACING_KEEP_UP_TOLERANCE / 2, 1 - PACING_KEEP_UP_TOLERANCE * 1.5, 0.95, 0.91, 0.5];
    const shares = [0, 0.005, 0.02, 0.2];
    const lags = [20, 100];
    let cases = 0;
    for (const applied of rates) for (const droppedShare of shares) for (const lagMs of lags) {
      const snap: PacingSnapshot = { running: true, target: 1, applied, droppedShare, lagMs, shareBasis: 'recent' };
      const text = await toolbarText(snap);
      const panel = describeLatency({ lagMs, droppedMs: droppedShare * 100, droppedShare }, { pacing: snap });
      expect(toolbarBehind(text), `${JSON.stringify(snap)}: toolbar "${text}" vs panel ${panel.level}`).toBe(panelBehind(panel.level));
      cases++;
    }
    expect(cases).toBe(rates.length * shares.length * lags.length);
  });

  it('at max neither surface calls a fault, whatever the dropped share says', async () => {
    const snap: PacingSnapshot = { running: true, target: MAX_SPEED, applied: 1, droppedShare: 1, lagMs: 40, shareBasis: 'recent' };
    const text = await toolbarText(snap);
    const panel = describeLatency({ lagMs: 40, droppedMs: 29_994_900, droppedShare: 1 }, { pacing: snap });
    expect(toolbarBehind(text)).toBe(false);
    expect(panel.level).toBe('unlimited');
  });
});
