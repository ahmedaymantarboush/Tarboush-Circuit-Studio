// The pin dots are 18px (12px on a breadboard, 6 screen px at 50% zoom), under the 24 by 24 CSS px target of WCAG 2.2
// SC 2.5.8 and too close for its spacing exception. The pin picker list is the equivalent control: one button per pin, 28px tall,
// Tab reachable, and it drives the same wiring path as clicking a dot. Ledger row: pin-hit-area-target-size.
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { CircuitCanvas } from '../components/CircuitCanvas';
import { PIN_PANEL_GAP, PIN_PANEL_MIN, PIN_PANEL_TOP, pinPanelBox } from '../components/PinPickerPanel';
import { CANVAS_BAR_Z, PIN_PANEL_Z } from '../canvas/overlayZ';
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
  // jsdom has no layout, so the canvas and bar rects are mocked and the derivation is what gets checked: the panel's box comes from
  // the measured canvas and bar, not from a stylesheet reserve that can drift from either.
  const rect = (top: number, height: number, width = 375): DOMRect =>
    ({ top, bottom: top + height, left: 0, right: width, width, height, x: 0, y: top, toJSON: () => ({}) }) as DOMRect;
  const measured = (canvasHeight: number, barTop: number, barHeight: number) => {
    const { host } = mount();
    const panel = openPicker(host);
    const root = panel.parentElement as HTMLElement;
    const bar = host.querySelector('.canvas-floating-bar') as HTMLElement;
    expect(root).toBeTruthy();
    expect(bar).toBeTruthy();
    root.getBoundingClientRect = () => rect(0, canvasHeight);
    bar.getBoundingClientRect = () => rect(barTop, barHeight);
    act(() => { window.dispatchEvent(new Event('resize')); });
    return { panel, root, bar };
  };
  const box = (panel: HTMLElement) => ({
    top: Number.parseInt(panel.style.top, 10),
    maxHeight: Number.parseInt(panel.style.maxHeight, 10),
  });

  it('the limit is the measured space above the bar: a phone with 44px touch targets', () => {
    const { panel } = measured(667, 611, 44);
    expect(panel.style.top).toBe('56px');
    expect(panel.style.maxHeight).toBe('543px'); // 611 - 0 - 56 - 12
    expect(box(panel).top + box(panel).maxHeight).toBe(611 - PIN_PANEL_GAP);
    expect(panel.style.overflowY).toBe('hidden');
  });

  it('follows the bar when it grows to two rows, with no breakpoint in between', () => {
    const { panel } = measured(667, 585, 70);
    expect(panel.style.maxHeight).toBe('517px');
  });

  it('fits a landscape phone, where the bar is close to the top of the panel', () => {
    const { panel } = measured(375, 293, 70);
    expect(panel.style.maxHeight).toBe('225px');
    expect(box(panel).top + 225).toBeLessThan(293);
  });

  it('a wide viewport with a tall touch bar gets a limit from the same measurement, not from a wider reserve', () => {
    const { panel } = measured(1180, 1088, 80);
    expect(panel.style.maxHeight).toBe('1020px');
  });

  // Short canvases: the panel moves up to keep its floor, and then takes the whole canvas rather than shrinking to a dead strip.
  it('375x200: the panel moves up to its floor and stays clear of the bar', () => {
    const { panel } = measured(200, 130, 58);
    expect(box(panel)).toEqual({ top: 22, maxHeight: PIN_PANEL_MIN });
    expect(box(panel).top + box(panel).maxHeight).toBe(130 - PIN_PANEL_GAP);
    expect(panel.style.overflowY).toBe('auto');
  });

  it('667x200: same, with the taller two-row bar', () => {
    const { panel } = measured(200, 125, 63);
    expect(box(panel)).toEqual({ top: 17, maxHeight: PIN_PANEL_MIN });
    expect(box(panel).top + box(panel).maxHeight).toBe(125 - PIN_PANEL_GAP);
    expect(panel.style.overflowY).toBe('auto');
  });

  it('under the floor the panel takes the whole canvas and paints over the bar, so a row stays clickable', () => {
    const { panel } = measured(120, 50, 58);
    expect(box(panel)).toEqual({ top: 0, maxHeight: 120 });
    expect(panel.style.overflowY).toBe('auto');
    expect(box(panel).maxHeight).toBeGreaterThanOrEqual(28); // at least one row
  });

  it('a bar whose top is above the canvas top still gets a box, never an unconstrained one', () => {
    const { panel } = measured(120, -10, 58);
    expect(box(panel)).toEqual({ top: 0, maxHeight: 120 });
    expect(panel.style.overflowY).toBe('auto');
  });

  it('says nothing when there is no layout to measure, rather than inventing a limit', () => {
    const panel = openPicker(mount().host);
    expect(panel.style.maxHeight).toBe('');
    expect(panel.style.top).toBe('56px');
  });

  it('a canvas with no height gets no box at all, so there is nothing to render', () => {
    expect(pinPanelBox(0, 0, 100)).toEqual({ top: 0, maxHeight: 0 });
    expect(pinPanelBox(0, -20, 100)).toEqual({ top: 0, maxHeight: 0 });
  });

  it('the box clears the bar when there is room and covers the canvas when there is not, at every size', () => {
    for (const canvasHeight of [20, 60, 120, 200, 320, 375, 568, 667, 844, 1024, 1180]) {
      for (const barHeight of [32, 44, 58, 70, 120]) {
        for (const bottomGap of [6, 12, 24]) {
          const barTop = canvasHeight - bottomGap - barHeight;
          const b = pinPanelBox(0, canvasHeight, barTop);
          const room = barTop - PIN_PANEL_GAP;
          expect(b.top).toBeGreaterThanOrEqual(0);
          expect(b.maxHeight).toBeGreaterThan(0);
          if (room >= PIN_PANEL_MIN) {
            expect(b.top + b.maxHeight).toBeLessThanOrEqual(room + 1);
            expect(b.maxHeight).toBeGreaterThanOrEqual(PIN_PANEL_MIN);
            expect(b.top).toBeLessThanOrEqual(PIN_PANEL_TOP);
          } else {
            expect(b).toEqual({ top: 0, maxHeight: canvasHeight });
          }
        }
      }
    }
  });
});

describe('the pin list paints above the floating bar', () => {
  // jsdom has no paint order, so the ordering is asserted on the one pair of numbers both components read. Two components each holding
  // their own 25 is exactly how the bar came to swallow every row below its top edge.
  it('the panel is strictly above the bar, and both read the shared constants', () => {
    const { host } = mount();
    const panel = openPicker(host);
    const bar = host.querySelector('.canvas-floating-bar') as HTMLElement;
    expect(panel.style.zIndex).toBe(String(PIN_PANEL_Z));
    expect(bar.style.zIndex).toBe(String(CANVAS_BAR_Z));
    expect(Number(panel.style.zIndex)).toBeGreaterThan(Number(bar.style.zIndex));
    expect(PIN_PANEL_Z).toBeGreaterThan(CANVAS_BAR_Z);
  });

  it('the stylesheet no longer sets a z-index for the bar, so there is only one value', () => {
    const css = fs.readFileSync(path.resolve(__dirname, '../index.css'), 'utf8');
    const at = css.indexOf('.canvas-floating-bar {');
    const block = css.slice(at, at + 400);
    expect(block).not.toMatch(/z-index:/);
  });
});
