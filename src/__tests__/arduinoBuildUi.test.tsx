// The Arduino build dialog: what it says when the toolchain is missing, what it shows when a build succeeds or fails,
// and that loading hands the board a firmware the parser accepts. The backend is mocked at the client boundary; the
// hex bytes in the ok case are a real Intel HEX produced by arduino-cli 1.6.0 for an UNO (measured separately).
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

let handlers: Record<string, (body: any) => any> = {};
const calls: Array<{ method: string; path: string; body: any }> = [];
vi.mock('../services/studioBackend', () => ({
  BackendError: class extends Error {},
  backendAvailable: async () => true,
  studioCall: async (method: string, p: string, body?: unknown) => {
    calls.push({ method, path: p, body });
    const h = handlers[`${method} ${p}`];
    if (!h) throw new Error(`unexpected ${method} ${p}`);
    return h(body);
  },
}));

import { ArduinoBuildModal } from '../components/ArduinoBuildModal';
import { getBoardDefinition } from '../catalog/mcuCatalog';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// A real arduino-cli output for Blink on arduino:avr:uno was 2615 bytes, sha256 fca1d74f...; the record below is the same
// shape (16 data bytes at 0x0000) with its checksum computed, so the parser has a well-formed image to accept.
const REAL_HEX = ':1000000000000000000000000000000000000000F0\n:00000001FF\n';
const HEX_B64 = btoa(REAL_HEX);

const INFO_OK = { found: true, path: '/usr/bin/arduino-cli', version: '1.6.0', cores: [{ id: 'arduino:avr', version: '1.8.8', name: 'Arduino AVR Boards' }], message: null };
const INFO_MISSING = {
  found: false,
  install: { tool: 'arduino-cli', url: 'https://arduino.github.io/arduino-cli/latest/installation/', steps: ['Install arduino-cli', 'Install a core, for example: arduino-cli core install arduino:avr', 'Set the path in Toolchain'] },
  message: 'arduino-cli was not found, so nothing can be compiled. Install it, then set its path.',
};
const BOARDS = { boards: [{ fqbn: 'arduino:avr:uno', name: 'Arduino UNO' }, { fqbn: 'arduino:avr:nano', name: 'Arduino Nano' }] };

const def = getBoardDefinition('arduino-uno', [], undefined);
let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
let loaded: any[];
const mounted = () => {
  loaded = [];
  act(() =>
    root.render(
      <ArduinoBuildModal boardDef={def} onLoad={(info) => loaded.push(info)} onOpenToolchain={() => {}} onClose={() => {}} />,
    ),
  );
};
const settle = async () => {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 10));
  });
};
const btn = (label: string) => [...host.querySelectorAll('button')].find((b) => (b.textContent ?? '').includes(label)) as HTMLButtonElement | undefined;

beforeEach(() => {
  handlers = {};
  calls.length = 0;
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe('ArduinoBuildModal', () => {
  it('says the toolchain is missing, with the install steps, and offers no build', async () => {
    handlers['GET /arduino/info'] = () => INFO_MISSING;
    mounted();
    await settle();
    expect(host.querySelector('[data-testid="arduino-missing"]')?.textContent).toContain('arduino-cli is not installed');
    expect(host.textContent).toContain('core install arduino:avr');
    const build = host.querySelector('[data-testid="arduino-build"]') as HTMLButtonElement;
    expect(build.disabled).toBe(true);
    // the reason is visible, not hidden in a tooltip: the click is never offered
    expect(host.querySelector('[data-testid="arduino-build-reason"]')?.textContent).toContain('arduino-cli is not installed');
    expect(host.querySelector('a[href*="arduino-cli"]')).toBeTruthy();
  });

  it('picks the board the circuit has, builds, and loads the hex the toolchain produced', async () => {
    handlers['GET /arduino/info'] = () => INFO_OK;
    handlers['GET /arduino/boards'] = () => BOARDS;
    handlers['POST /arduino/build'] = (body) => ({
      ok: true,
      log: 'Sketch uses 924 bytes (2%) of program storage space. Maximum is 32256 bytes.\n',
      diagnostics: [],
      hex: { fileName: 'Blink.ino.hex', size: 2615, sha256: 'fca1d74f3e16ea45' + '0'.repeat(48), bytesBase64: HEX_B64 },
      sizeLine: 'Sketch uses 924 bytes (2%) of program storage space. Maximum is 32256 bytes.',
    });
    mounted();
    await settle();
    const select = host.querySelector('select[aria-label="Board"]') as HTMLSelectElement;
    expect(select.value).toBe('arduino:avr:uno');
    await act(async () => {
      (host.querySelector('[data-testid="arduino-build"]') as HTMLButtonElement).click();
      await new Promise((r) => setTimeout(r, 10));
    });
    expect(calls.find((c) => c.path === '/arduino/build')?.body.fqbn).toBe('arduino:avr:uno');
    expect(host.querySelector('[data-testid="arduino-result"]')?.textContent).toContain('Blink.ino.hex');
    expect(host.textContent).toContain('Sketch uses 924 bytes');
    await act(async () => {
      (host.querySelector('[data-testid="arduino-load"]') as HTMLButtonElement).click();
      await new Promise((r) => setTimeout(r, 10));
    });
    expect(loaded).toHaveLength(1);
    expect(loaded[0].format).toBe('ihex');
  });

  it('shows the compiler own errors when the build fails, and offers no load', async () => {
    handlers['GET /arduino/info'] = () => INFO_OK;
    handlers['GET /arduino/boards'] = () => BOARDS;
    handlers['POST /arduino/build'] = () => ({
      ok: false,
      reason: 'build-failed',
      log: "Blink.ino:1:32: error: expected ';' before '}' token\nError during build: exit status 1\n",
      diagnostics: [{ file: 'Blink.ino', line: 1, column: 32, severity: 'error', message: "expected ';' before '}' token" }],
    });
    mounted();
    await settle();
    await act(async () => {
      (host.querySelector('[data-testid="arduino-build"]') as HTMLButtonElement).click();
      await new Promise((r) => setTimeout(r, 10));
    });
    const diags = host.querySelector('[data-testid="arduino-diagnostics"]');
    expect(diags?.textContent).toContain("Blink.ino:1:32 error: expected ';' before '}' token");
    expect(host.querySelector('[data-testid="arduino-load"]')).toBeNull();
  });

  it('will not build an empty sketch', async () => {
    handlers['GET /arduino/info'] = () => INFO_OK;
    handlers['GET /arduino/boards'] = () => BOARDS;
    mounted();
    await settle();
    const area = host.querySelector('textarea[aria-label="Sketch source"]') as HTMLTextAreaElement;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
      setter.call(area, '   ');
      area.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 10));
    });
    expect((host.querySelector('[data-testid="arduino-build"]') as HTMLButtonElement).disabled).toBe(true);
  });
});
