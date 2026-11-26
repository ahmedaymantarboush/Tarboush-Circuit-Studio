import { describe, expect, it } from 'vitest';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { BottomDock } from '../components/BottomDock';
import type { CpuDebugSnapshot } from '../types/circuit';

const telemetry: any = { faults: [], totalCurrentMa: 1, nets: [], components: [], boards: [] };
(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const noop = () => {};
function dock(cpuSnapshots: CpuDebugSnapshot[]) {
  const host = document.createElement('div'); document.body.appendChild(host); const root = createRoot(host);
  act(() => root.render(<BottomDock activeTab="cpu" onChangeTab={noop} activeBoard={undefined} activeBoardDef={undefined} buildLogs={[]} onRunCompile={noop}
    serialLog="" onClearSerial={noop} onSendSerial={noop} scopeSamples={[]} logicSamples={[]} protocolEvents={[]} telemetry={telemetry} cpuSnapshots={cpuSnapshots} />));
  return { container: host };
}
const field = (c: HTMLElement, label: string) => Array.from(c.querySelectorAll('div')).find((d) => !d.querySelector('div') && d.textContent?.startsWith(label))?.textContent;
const base = { halted: false, cycles: 5, registers: {} };

describe('CPU tab: unavailable PC/SP are never shown as numbers', () => {
  it('an esp32sim snapshot shows "PC/Line: unavailable" and "SP: unavailable"', () => {
    const { container } = dock([{ ...base, boardId: 'e', engine: 'esp32sim (generic-model)', pc: 0, sp: 0, unavailable: ['pc', 'sp', 'registers'] }]);
    expect(field(container, 'PC/Line')).toBe('PC/Line: unavailable'); expect(field(container, 'SP:')).toBe('SP: unavailable');
  });
  it('an AVR snapshot (nothing unavailable) still shows hex', () => {
    const { container } = dock([{ ...base, boardId: 'a', engine: 'avr', pc: 255, sp: 2303 }]);
    expect(field(container, 'PC/Line')).toBe('PC/Line: 0xff'); expect(field(container, 'SP:')).toBe('SP: 0x8ff');
  });
  it('a real zero is still shown as 0x0 when the engine did read it', () => {
    const { container } = dock([{ ...base, boardId: 'a', engine: 'avr', pc: 0, sp: 0 }]);
    expect(field(container, 'PC/Line')).toBe('PC/Line: 0x0');
  });
});
