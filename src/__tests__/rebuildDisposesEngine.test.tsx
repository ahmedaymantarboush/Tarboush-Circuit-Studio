// The engine the app replaces must be disposed. rebuildEngine builds a new SimulationEngine and used to drop the old
// reference without disposing it, so every runner the old engine held kept its worker slot (WorkerSlots is one app-wide
// map keyed by board id, cap 4) and a board could be refused its own slot on a later run: "esp32sim engine stopped: this
// board is stopped and the image does not run". engineDisposeReleasesRunners.test.ts pins SimulationEngine.dispose()
// itself; this case pins the call site, which is the half that leaked - with both engineRef.current?.dispose() calls
// removed from App.tsx it is the only case that goes red.
//
// requestAnimationFrame is stubbed out: a run starts a frame loop that act() would otherwise wait on until the timeout.
import { describe, expect, it, vi } from 'vitest';
import React, { act } from 'react';
import ReactDOM from 'react-dom/client';
import App from '../App';
import { SimulationEngine } from '../simulation/simulationEngine';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
const tick = async () => { await act(async () => { await new Promise((r) => setTimeout(r, 40)); }); };
const byText = (root: ParentNode, re: RegExp) =>
  [...root.querySelectorAll('button')].find((b) => re.test((b.textContent ?? '').trim())) as HTMLButtonElement | undefined;

describe('rebuilding the engine disposes the one it replaces', () => {
  it('a run after the board set changed disposes the engine it replaces', async () => {
    const raf = vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation(() => 0 as never);
    const disposeSpy = vi.spyOn(SimulationEngine.prototype, 'dispose');
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = ReactDOM.createRoot(container);
    await act(async () => { root.render(React.createElement(App)); });
    await tick();
    const run = byText(container, /^Compile & Run$/);
    expect(run, 'the Compile & Run button').toBeTruthy();
    await act(async () => { run!.click(); });
    await tick();
    expect(disposeSpy, 'the first run has nothing to dispose').not.toHaveBeenCalled();
    // The button reads Stop while a run is up; stopping does not rebuild, so the next Compile & Run is the rebuild.
    const stop = byText(container, /^Stop/);
    if (stop) { await act(async () => { stop.click(); }); await tick(); }
    const addBoard = byText(container, /^Add board$/);
    expect(addBoard, 'the Add board button').toBeTruthy();
    await act(async () => { addBoard!.click(); });
    await tick();
    const tab = byText(container, /MCUs & Dev Kits/);
    if (tab) { await act(async () => { tab.click(); }); await tick(); }
    const add = byText(container, /^Add Board$/);
    expect(add, 'a board row to add').toBeTruthy();
    await act(async () => { add!.click(); });
    await tick();
    const run2 = byText(container, /^Compile & Run$/);
    expect(run2, 'the run button after adding a board').toBeTruthy();
    await act(async () => { run2!.click(); });
    await tick();
    expect(disposeSpy.mock.calls.length, 'the replaced engine was disposed').toBeGreaterThanOrEqual(1);
    disposeSpy.mockRestore();
    raf.mockRestore();
    root.unmount();
  }, 40000);
});
