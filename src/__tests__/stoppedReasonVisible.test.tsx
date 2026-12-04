// A stopped board must say why where the user can read it. The runner's own thrown string reaches the Sim notice
// unchanged, and the dock that lists Sim notices shows that string, not only the one-line summary.
import { describe, expect, it } from 'vitest';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { BottomDock } from '../components/BottomDock';
import { createSupervisedEsp32Runner } from '../simulation/esp32sim/engineSelect';
import { s3CpuRateUnsupportedReason } from '../simulation/guestClock';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const telemetry: any = { faults: [], totalCurrentMa: 1, nets: [], components: [], boards: [] };
const noop = () => {};
const THROWN = 'Esp32Runner: the configured guest CPU frequency 160000000 Hz is not the rate this engine executes at (240000000 Hz); this engine build cannot run the CPU at another frequency';

function dockWith(events: any[]) {
  const host = document.createElement('div'); document.body.appendChild(host); const root = createRoot(host);
  act(() => root.render(<BottomDock activeTab="logic" onChangeTab={noop} activeBoard={undefined} activeBoardDef={undefined} buildLogs={[]} onRunCompile={noop}
    serialLog="" onClearSerial={noop} onSendSerial={noop} scopeSamples={[]} logicSamples={[]} protocolEvents={events} telemetry={telemetry} cpuSnapshots={[]} />));
  return host;
}

describe('a stopped board names its reason in the panel', () => {
  it('the dock shows the notice detail, verbatim', () => {
    const host = dockWith([{ id: '1', timeMs: 3, bus: 'Sim', boardId: 'b', summary: 'esp32sim engine stopped: this board is stopped and the image does not run', detail: THROWN }]);
    expect(host.querySelector('[data-testid="protocol-event-detail"]')?.textContent).toBe(THROWN);
  });
  it('an event without detail renders no detail row', () => {
    const host = dockWith([{ id: '1', timeMs: 3, bus: 'Sim', boardId: 'b', summary: 'x' }]);
    expect(host.querySelector('[data-testid="protocol-event-detail"]')).toBeNull();
  });
  it('a ROM-kind runner that fails to start passes the thrown string to the Sim notice unchanged', async () => {
    const events: any[] = [];
    const board: any = { id: 'b' };
    const def: any = { kind: 'esp32-s3', family: 'esp-xtensa' };
    const primary: any = { engineName: 'x', engineKind: 'esp32sim', step() {}, getPinDrives: () => ({}), getDebugSnapshot: () => ({}), error: () => null, ready: () => Promise.reject(new Error(THROWN)) };
    createSupervisedEsp32Runner({ board, def, callbacks: { onProtocolEvent: (e: any) => events.push(e) } as any, createPrimary: () => primary, createFallback: () => { throw new Error('no fallback for a ROM kind'); } });
    await new Promise((r) => setTimeout(r, 0));
    expect(events.length).toBe(1);
    expect(events[0].detail).toBe(THROWN);
  });
  it('the rate reason the picker shows is the engine-limit wording', () => {
    expect(s3CpuRateUnsupportedReason(160)).toBe('this engine build executes at 240 MHz; 160 MHz is not executable');
  });
});
