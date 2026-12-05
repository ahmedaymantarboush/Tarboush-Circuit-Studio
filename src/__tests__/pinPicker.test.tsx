// The pin dots are 18px (12px on a breadboard, 6 screen px at 50% zoom), under the 24 by 24 CSS px target of WCAG 2.2
// SC 2.5.8 and too close for its spacing exception. The pin picker list is the equivalent control: one button per pin, 28px tall,
// Tab reachable, and it drives the same wiring path as clicking a dot. Ledger row: pin-hit-area-target-size.
import React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { CircuitCanvas } from '../components/CircuitCanvas';
import { getBoardDefinition } from '../catalog/mcuCatalog';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => { document.body.innerHTML = ''; });

const board = (id: string, boardKind: string, x: number, y: number) => ({ id, boardKind, x, y, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] });
const project = () => ({
  format: 'tarboush-project', version: 1, exportedAt: '', name: 'pins', activeBoardId: 'uno',
  boards: [board('uno', 'arduino-uno', 20, 20)],
  fileGroups: { g: [] },
  components: [{ id: 'r1', kind: 'resistor', x: 320, y: 60 }],
  wires: [],
}) as any;
const telemetry = { nodeVoltages: { 'uno:D13': 5 }, pinStates: {}, componentStates: {}, faults: [], totalCurrentMa: 0, totalPowerMw: 0 } as any;
const UNO_PINS = getBoardDefinition('arduino-uno', [], undefined).pins.length;

function mount(extra: Record<string, unknown> = {}) {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const wires: any[] = [];
  const Canvas = CircuitCanvas as unknown as React.ComponentType<any>;
  act(() => {
    createRoot(host).render(
      <Canvas
        project={project()}
        telemetry={telemetry}
        peripheralState={{}}
        customBoards={[]}
        customComponents={[]}
        selectedNodeId={null}
        selectedWireId={null}
        isRunning={false}
        onAddWire={(w: any) => wires.push(w)}
        {...extra}
      />
    );
  });
  return { host, wires };
}
const openPicker = (host: HTMLElement) => {
  const btn = host.querySelector('[data-testid="pin-picker-open"]') as HTMLButtonElement;
  expect(btn).toBeTruthy();
  act(() => { btn.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
  return host.querySelector('[data-testid="pin-picker"]') as HTMLElement;
};
const row = (host: HTMLElement, key: string) => host.querySelector(`[data-pin="${key}"]`) as HTMLButtonElement;

describe('pin picker list: the equivalent control for the small pin dots', () => {
  it('lists every pin of every board and part, and closes again', () => {
    const { host } = mount();
    const panel = openPicker(host);
    expect(panel).toBeTruthy();
    expect(host.querySelectorAll('[data-pin]').length).toBe(UNO_PINS + 2);
    expect(row(host, 'uno:D13').textContent).toContain('D13');
    expect(row(host, 'r1:A').textContent).toContain('A');
    const close = [...panel.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === 'Close') as HTMLButtonElement;
    act(() => { close.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    expect(host.querySelector('[data-testid="pin-picker"]')).toBeNull();
  });

  it('every row is a real button at least 24px tall, so it meets the target size and takes focus', () => {
    const { host } = mount();
    openPicker(host);
    const rows = [...host.querySelectorAll('[data-pin]')] as HTMLButtonElement[];
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) {
      expect(r.tagName).toBe('BUTTON');
      expect(Number.parseInt(r.style.minHeight, 10)).toBeGreaterThanOrEqual(24);
      r.focus();
      expect(document.activeElement).toBe(r);
    }
  });

  it('picking two rows makes the same wire a dot-to-dot click makes', () => {
    const { host, wires } = mount();
    openPicker(host);
    act(() => { row(host, 'uno:D7').dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    expect(row(host, 'uno:D7').getAttribute('aria-pressed')).toBe('true');
    expect(host.querySelector('[data-testid="pin-picker"]')?.textContent).toContain('Wiring from');
    act(() => { row(host, 'r1:A').dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    expect(wires).toHaveLength(1);
    expect(wires[0].from).toEqual({ nodeId: 'uno', pinId: 'D7' });
    expect(wires[0].to).toEqual({ nodeId: 'r1', pinId: 'A' });
    expect(wires[0].signalType).toBe('digital');
  });

  it('a power pin starts a power wire, exactly like its dot', () => {
    const { host, wires } = mount();
    openPicker(host);
    act(() => { row(host, 'uno:5V').dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    act(() => { row(host, 'r1:A').dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    expect(wires[0].signalType).toBe('power');
  });

  it('the filter narrows the list to matching pins', () => {
    const { host } = mount();
    const panel = openPicker(host);
    const input = panel.querySelector('input') as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    act(() => { setter.call(input, 'd13'); input.dispatchEvent(new Event('input', { bubbles: true })); });
    const rows = [...host.querySelectorAll('[data-pin]')].map((r) => r.getAttribute('data-pin'));
    expect(rows).toEqual(['uno:D13']);
  });

  it('reads in Arabic with the panel right to left, and the pin ids stay readable', () => {
    const { host } = mount({ lang: 'AR' });
    const panel = openPicker(host);
    expect(panel.getAttribute('dir')).toBe('rtl');
    expect(panel.textContent).toMatch(/[\u0600-\u06FF]/);
    expect(panel.textContent).not.toContain('Every pin as a list');
    expect(row(host, 'uno:D13').textContent).toContain('D13/SCK');
    expect(row(host, 'uno:D13').textContent).not.toContain('SCK/D13');
    expect(row(host, 'uno:A4').textContent).toContain('A4/SDA');
    expect(row(host, 'uno:A4').textContent).not.toContain('SDA/A4');
  });

  it('English stays left to right and English', () => {
    const { host } = mount();
    const panel = openPicker(host);
    expect(panel.getAttribute('dir')).toBe('ltr');
    expect(panel.textContent).toContain('Every pin as a list');
  });
});

describe('the pin list leaves room for the floating bar', () => {
  // jsdom has no layout: this checks the contract (a class that CSS sizes, no inline height that would beat it).
  // The 375px screenshots are the proof that the last rows are clear of the bar.
  it('the panel is sized by .pin-picker-panel, with a taller reserve on phones, and has no inline max-height', () => {
    const panel = openPicker(mount().host);
    expect(panel.className).toContain('pin-picker-panel');
    expect(panel.style.maxHeight).toBe('');
    const css = fs.readFileSync(path.resolve(__dirname, '../index.css'), 'utf8');
    expect(css).toMatch(/\.pin-picker-panel \{\s*max-height: calc\(100% - 96px\);/);
    expect(css).toMatch(/@media \(max-width: 768px\) \{\s*\.pin-picker-panel \{\s*max-height: calc\(100% - 160px\);/);
  });
});
