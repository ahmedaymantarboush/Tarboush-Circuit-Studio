// The Wi-Fi/Bluetooth panel tells the truth when the circuit has no board, or only boards without a radio (e.g. an Uno).
import React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { RadioPanel, boardHasRadio } from '../components/RadioPanel';
import { RadioHub } from '../services/radioHub';
import { REN, RAR } from '../services/radioStrings';
import { MCU_CATALOG } from '../catalog/mcuCatalog';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => { document.body.innerHTML = ''; });
const hub = () => new RadioHub(() => null, () => 'b1') as never;
const mount = (board: unknown, lang?: string) => { const host = document.createElement('div'); document.body.appendChild(host); act(() => createRoot(host).render(<RadioPanel radio={hub()} board={board as never} lang={lang} onClose={() => {}} />)); return host; };
const byKind = (k: string) => MCU_CATALOG.find((b) => b.kind === k)!;

describe('boardHasRadio reads the real board definition', () => {
  it('Uno: no. ESP32 DevKit, Uno R4 WiFi, Pico W, H2 (BLE only): yes. P4 has no radio: no', () => {
    expect(boardHasRadio(byKind('arduino-uno'))).toBe(false);
    expect(boardHasRadio(byKind('esp32-devkit-v1'))).toBe(true);
    expect(boardHasRadio(byKind('arduino-uno-r4-wifi'))).toBe(true);
    expect(boardHasRadio(byKind('rp2040-pico-w'))).toBe(true);
    expect(boardHasRadio(byKind('esp32-h2'))).toBe(true);
    expect(boardHasRadio(byKind('esp32-p4'))).toBe(false);
  });
});
describe('panel messages', () => {
  it('board without a radio: names the board, says it has no Wi-Fi or Bluetooth, and shows no tabs (EN)', () => {
    const host = mount({ name: 'Arduino Uno', kind: 'arduino-uno', hasWifi: false, hasBle: false });
    expect(host.textContent).toContain('Arduino Uno has no Wi-Fi or Bluetooth');
    expect(host.querySelector('[role=tablist]')).toBeNull();
  });
  it('no board in the circuit: says so (EN) and in Arabic', () => {
    expect(mount(null).textContent).toContain(REN.noBoard);
    document.body.innerHTML = '';
    const ar = mount(null, 'AR');
    expect(ar.textContent).toContain(RAR.noBoard);
    expect(RAR.noBoard).toMatch(/[\u0600-\u06FF]/);
  });
  it('AR board without a radio: Arabic text, board name kept left-to-right', () => {
    const ar = mount({ name: 'Arduino Uno', hasWifi: false, hasBle: false }, 'AR');
    expect(ar.textContent).toContain('\u2066Arduino Uno\u2069');
    expect(ar.textContent).toContain('مفيهوش واي فاي ولا بلوتوث');
  });
  it('board with a radio, or no board info given: normal tabs', () => {
    expect(mount({ name: 'ESP32', hasWifi: true, hasBle: true }).querySelector('[role=tablist]')).not.toBeNull();
    document.body.innerHTML = '';
    expect(mount(undefined).querySelector('[role=tablist]')).not.toBeNull();
  });
  it('the dead noRadio string is gone, and the app passes the active board', () => {
    expect('noRadio' in REN).toBe(false);
    expect(readFileSync('src/App.tsx', 'utf8')).toMatch(/<RadioPanel[^>]*board=\{/);
  });
});
