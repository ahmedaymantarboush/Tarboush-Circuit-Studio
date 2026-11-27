import React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { EBEN, EBAR, makeEB } from '../services/editorBarStrings';
import { EditorMenuBar } from '../components/EditorMenuBar';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => { document.body.innerHTML = ''; });

// Names that stay English on purpose (formats, products, code).
const KEEP = /\b(ESP|ESP32|ESP-IDF|IDF|IDE|GPIO|SPICE|KiCad|WebSerial|MQTT|Wi-Fi|OLED|USB|SDK|TCS|JSON|CSV|PNG|SVG|CIR|NET|MD|HEX|UF2|BIN|ELF|ZIP|BOM|Mouser|DigiKey|GitHub|Git|AI|IC|MCU|MCUs|C|S|Z|Y|W|Ctrl|Space|sdkconfig|chip|json|hex|my-test-project|[\d.]+s?)\b/gi;
const englishLeft = (txt: string) => (txt.replace(KEEP, '').match(/[A-Za-z]{3,}/g) ?? []);

async function mount(lang: string, mobile = false) {
  const noop = () => {};
  const props: Record<string, unknown> = new Proxy(
    { projectName: 'p', isMobile: mobile, boards: [], activeBoardId: '', customBoards: [], isRunning: false, isRecording: false, uiLang: lang,
      simTimeMs: 0, simSpeed: 1, viewMode: 'both', explorerOpen: true, bottomDockOpen: true, showElectricalOverlay: true, snapToGrid: true, canUndo: true, canRedo: true, linkedLabel: undefined, onOpenNoise: noop },
    { get: (t: Record<string, unknown>, k: string) => (k in t ? t[k] : noop) });
  const host = document.createElement('div'); document.body.appendChild(host);
  await act(async () => { createRoot(host).render(React.createElement(EditorMenuBar as never, props as never)); });
  return host;
}

describe('editor bar strings', () => {
  it('AR has the same keys and slots as EN, and every AR value contains Arabic', () => {
    expect(Object.keys(EBAR).sort()).toEqual(Object.keys(EBEN).sort());
    for (const k of Object.keys(EBEN) as (keyof typeof EBEN)[]) {
      const slots = (s: string) => (s.match(/\{\d\}/g) ?? []).sort().join();
      expect(slots(EBAR[k]), k).toBe(slots(EBEN[k]));
      expect(/[\u0600-\u06FF]/.test(EBAR[k]), k).toBe(true);
    }
  });
  it('a missing value never prints undefined', () => { expect(makeEB('EN')('saveTo')).not.toMatch(/undefined/); });

  it('AR desktop bar and every menu show no English words', async () => {
    const host = await mount('AR');
    const seen: string[] = [];
    const collect = () => { seen.push(host.textContent ?? '', ...[...host.querySelectorAll('[title]')].map((e) => e.getAttribute('title') ?? '')); };
    collect();
    for (const name of EBAR.menuFile ? [EBAR.menuFile, EBAR.menuEdit, EBAR.menuView, EBAR.menuSimulate, EBAR.menuTools, EBAR.menuHelp] : []) {
      const b = [...host.querySelectorAll('button.tab-btn')].find((x) => x.textContent === name)!;
      expect(b, name).toBeTruthy();
      await act(async () => { b.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
      collect();
    }
    const left = englishLeft(seen.join(' | '));
    expect(left).toEqual([]);
    expect(seen.join(' ')).toContain(EBAR.compileRun);
  });
  it('AR phone bar has no English words', async () => {
    const host = await mount('AR', true);
    const txt = (host.textContent ?? '') + [...host.querySelectorAll('[title]')].map((e) => e.getAttribute('title')).join(' ');
    expect(englishLeft(txt)).toEqual([]);
  });
  it('EN still shows the English words', async () => {
    const host = await mount('EN');
    expect(host.textContent).toContain(EBEN.compileRun);
    expect(host.textContent).toContain(EBEN.menuFile);
  });
});
