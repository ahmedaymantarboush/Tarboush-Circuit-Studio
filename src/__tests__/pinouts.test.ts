import { describe, expect, it } from 'vitest';
import { MCU_CATALOG } from '../catalog/mcuCatalog';

/** Header order as printed on the real boards (top→bottom, USB at the bottom unless stated), from the vendors' pinout diagrams. */
const col = (kind: string, side: 'left' | 'right') =>
  MCU_CATALOG.find((b) => b.kind === kind)!.pins.filter((p) => p.side === side).sort((a, b) => a.offset - b.offset).map((p) => p.id);

describe('MCU header pinouts match the real boards (same pins, same order)', () => {
  it('Raspberry Pi Pico (pins 1-20 left, 40-21 right)', () => {
    expect(col('rp2040-pico', 'left').map((i) => i.replace(/GND\d*/, 'GND'))).toEqual(
      ['GP0', 'GP1', 'GND', 'GP2', 'GP3', 'GP4', 'GP5', 'GND', 'GP6', 'GP7', 'GP8', 'GP9', 'GND', 'GP10', 'GP11', 'GP12', 'GP13', 'GND', 'GP14', 'GP15']);
    expect(col('rp2040-pico', 'right').map((i) => i.replace(/GND\d*/, 'GND'))).toEqual(
      ['VBUS', 'VSYS', 'GND', '3V3_EN', '3V3', 'ADC_VREF', 'GP28', 'AGND', 'GP27', 'GP26', 'RUN', 'GP22', 'GND', 'GP21', 'GP20', 'GP19', 'GP18', 'GND', 'GP17', 'GP16']);
  });

  it('ESP32 DevKit V1 (30-pin DOIT)', () => {
    expect(col('esp32-devkit-v1', 'left')).toEqual(['EN', 'VP', 'VN', 'GPIO34', 'GPIO35', 'GPIO32', 'GPIO33', 'GPIO25', 'GPIO26', 'GPIO27', 'GPIO14', 'GPIO12', 'GPIO13', 'GND', 'VIN']);
    expect(col('esp32-devkit-v1', 'right')).toEqual(['GPIO23', 'GPIO22', 'GPIO1', 'GPIO3', 'GPIO21', 'GPIO19', 'GPIO18', 'GPIO5', 'GPIO17', 'GPIO16', 'GPIO4', 'GPIO2', 'GPIO15', 'GND2', '3V3']);
  });

  it('ESP32-S3-DevKitC-1 (J1 / J3)', () => {
    expect(col('esp32-s3', 'left').slice(0, 14)).toEqual(['3V3', '3V3_2', 'RST', 'GPIO4', 'GPIO5', 'GPIO6', 'GPIO7', 'GPIO15', 'GPIO16', 'GPIO17', 'GPIO18', 'GPIO8', 'GPIO3', 'GPIO46']);
    expect(col('esp32-s3', 'right').slice(0, 5)).toEqual(['GND2', 'TX', 'RX', 'GPIO1', 'GPIO2']);
  });

  it('AI-Thinker ESP32-CAM: two rows of 8 (not the DevKit layout)', () => {
    expect(col('esp32-cam', 'left')).toEqual(['5V', 'GND', 'GPIO12', 'GPIO13', 'GPIO15', 'GPIO14', 'GPIO2', 'GPIO4']);
    expect(col('esp32-cam', 'right')).toEqual(['3V3', 'GPIO16', 'GPIO0', 'GND2', '5V2', 'GPIO3', 'GPIO1', 'GND3']);
    expect(MCU_CATALOG.find((b) => b.kind === 'esp32-cam')!.pins).toHaveLength(16);
  });

  it('Seeed XIAO boards: D0-D6 left; 5V GND 3V3 D10 D9 D8 D7 right', () => {
    const gpios = (kind: string, side: 'left' | 'right') => col(kind, side).map((i) => (i.startsWith('GPIO') ? Number(i.slice(4)) : i));
    expect(gpios('xiao-esp32-s3', 'left')).toEqual([1, 2, 3, 4, 5, 6, 43]);
    expect(gpios('xiao-esp32-s3', 'right')).toEqual(['5V', 'GND', '3V3', 9, 8, 7, 44]);
    expect(gpios('xiao-esp32c3', 'left')).toEqual([2, 3, 4, 5, 6, 7, 21]);
    expect(gpios('xiao-esp32c3', 'right')).toEqual(['5V', 'GND', '3V3', 10, 9, 8, 20]);
    expect(gpios('xiao-esp32-c6', 'left')).toEqual([0, 1, 2, 21, 22, 23, 16]);
    expect(gpios('xiao-esp32-c6', 'right')).toEqual(['5V', 'GND', '3V3', 18, 20, 19, 17]);
    expect(gpios('xiao-rp2040', 'left')).toEqual([26, 27, 28, 29, 6, 7, 0]);
    expect(gpios('xiao-rp2040', 'right')).toEqual(['5V', 'GND', '3V3', 3, 4, 2, 1]);
  });

  it('Arduino Uno: analog + power header on one side, AREF then D13…D0 on the other (the real Uno has an AREF pin by D13); port mapping per ATmega328P datasheet', () => {
    expect(col('arduino-uno', 'right')).toEqual(['AREF', 'D13', 'D12', 'D11', 'D10', 'D9', 'D8', 'D7', 'D6', 'D5', 'D4', 'D3', 'D2', 'D1', 'D0']);
    const uno = MCU_CATALOG.find((b) => b.kind === 'arduino-uno')!;
    const port = (id: string) => { const p = uno.pins.find((x) => x.id === id)!; return `${p.avrPort}${p.avrBit}`; };
    expect(['D0', 'D7', 'D8', 'D13', 'A0', 'A5'].map(port)).toEqual(['D0', 'D7', 'B0', 'B5', 'C0', 'C5']);
  });

  it('camera boards expose the camera pins the driver expects', () => {
    for (const kind of ['esp32-cam', 'esp32-s3-cam-n16r8']) {
      const cam = MCU_CATALOG.find((b) => b.kind === kind)!.camera!;
      const used = Object.values(cam.pins).filter((n) => n >= 0);
      expect(new Set(used).size, `${kind}: camera GPIOs are unique`).toBe(used.length);
    }
  });
});

describe('toolchain dialog', () => {
  it('lists tools from the backend and saves an override path', async () => {
    const React = await import('react');
    const { createRoot } = await import('react-dom/client');
    const { act } = await import('react-dom/test-utils');
    const { ToolchainModal } = await import('../components/ToolchainModal');
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    const tools = [
      { id: 'git', label: 'Git', purpose: 'Clone', source: 'system', path: '/usr/bin/git', version: 'git version 2' },
      { id: 'openocd', label: 'OpenOCD', purpose: 'Flash ARM', source: 'missing', path: null },
    ];
    const posts: any[] = [];
    const realFetch = globalThis.fetch;
    const realLoc = Object.getOwnPropertyDescriptor(globalThis, 'location');
    globalThis.fetch = (async (url: string, init: RequestInit) => {
      if (init?.method === 'POST') {
        posts.push(JSON.parse(String(init.body)));
        return new Response(JSON.stringify({ tools: [tools[0], { ...tools[1], source: 'override', path: '/opt/openocd' }] }), { status: 200 });
      }
      if (String(url).endsWith('/capabilities')) return new Response(JSON.stringify({ backend: true }), { status: 200 });
      return new Response(JSON.stringify({ tools }), { status: 200 });
    }) as unknown as typeof fetch;
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    try {
      await act(async () => { root.render(React.createElement(ToolchainModal, { onClose: () => {} })); });
      await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
      expect(host.textContent).toContain('/usr/bin/git');
      expect(host.textContent).toContain('not found');
      const input = host.querySelectorAll('input')[1] as HTMLInputElement;
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '/opt/openocd');
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
      const set = [...host.querySelectorAll('button')].filter((b) => b.textContent === 'Set')[1] as HTMLButtonElement;
      await act(async () => { set.click(); });
      await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
      expect(posts).toEqual([{ id: 'openocd', path: '/opt/openocd' }]);
      expect(host.textContent).toContain('your path');
    } finally {
      await act(async () => { root.unmount(); });
      globalThis.fetch = realFetch;
      if (realLoc) Object.defineProperty(globalThis, 'location', realLoc);
    }
  });
});
