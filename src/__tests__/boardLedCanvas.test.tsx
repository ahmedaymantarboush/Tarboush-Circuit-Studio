import React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it } from 'vitest';
import { CircuitCanvas } from '../components/CircuitCanvas';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const board = (id: string, boardKind: string, x: number) => ({ id, boardKind, x, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] });
function dots(boardLeds: Record<string, boolean> | undefined, nodeVoltages: Record<string, number>, firstKind = 'stm32f103-bluepill') {
  const project: any = { format: 'tarboush-project', version: 1, exportedAt: '', name: 'c', activeBoardId: 'bp',
    boards: [board('bp', firstKind, 0), board('pw', 'rp2040-pico-w', 400), board('pi', 'rp2040-pico', 800), board('un', 'arduino-uno', 1200)],
    fileGroups: { g: [] }, components: [], wires: [] };
  const telemetry: any = { nodeVoltages, pinStates: {}, componentStates: {}, faults: [], totalCurrentMa: 0, totalPowerMw: 0, boardLeds };
  const host = document.createElement('div'); const root = createRoot(host);
  const Canvas = CircuitCanvas as unknown as React.ComponentType<any>;
  act(() => root.render(<Canvas project={project} telemetry={telemetry} peripheralState={{} as any} customBoards={[]} customComponents={[]} selectedNodeId={null} selectedWireId={null} isRunning={true} />));
  const out: Record<string, boolean> = {};
  host.querySelectorAll('.board-card').forEach((card, i) => {
    const led = card.querySelector('[title*="LED"]') as HTMLElement | null;
    if (led) out[['bp', 'pw', 'pi', 'un'][i]] = led.style.background.includes('34, 197, 94') || led.style.background.includes('#22c55e');
  });
  act(() => root.unmount());
  return out;
}

describe('on-board LED dot on the canvas', () => {
  it('Blue Pill (active-low) follows boardLeds, not the voltage: V=0 with no drive is off', () => {
    expect(dots(undefined, { 'bp:PC13': 0 }).bp).toBe(false);
    expect(dots({ bp: false }, { 'bp:PC13': 0 }).bp).toBe(false);
  });
  it('Blue Pill lit when boardLeds says so, even if the voltage reads high', () => {
    expect(dots({ bp: true }, { 'bp:PC13': 3.3 }).bp).toBe(true);
  });
  it('Blue Pill off when boardLeds is false even at a low voltage', () => {
    expect(dots({ bp: false }, { 'bp:PC13': 0.1 }).bp).toBe(false);
  });
  it('Pico W (internal LED) and Blue Pill in one project each follow their own entry', () => {
    const r = dots({ bp: true, pw: false, pi: true }, {});
    expect(r).toMatchObject({ bp: true, pw: false, pi: true });
    expect(dots({ bp: false, pw: true }, {})).toMatchObject({ bp: false, pw: true });
  });
  it.each(['stm32f401-blackpill', 'stm32f411-blackpill'])('%s PC13 LED (active-low) follows boardLeds, not the voltage', (kind) => {
    expect(dots({ bp: false }, { 'bp:PC13': 3.3 }, kind).bp).toBe(false);
    expect(dots({ bp: true }, { 'bp:PC13': 0 }, kind).bp).toBe(true);
  });
  it('an ordinary board (Uno) still follows its pin voltage and ignores boardLeds', () => {
    expect(dots({ un: false }, { 'un:D13': 5 }).un).toBe(true);
    expect(dots({ un: true }, { 'un:D13': 0 }).un).toBe(false);
  });
});
