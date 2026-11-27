import React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { BottomDock } from '../components/BottomDock';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => { document.body.innerHTML = ''; });
const KEEP = /\b(UART|I2C|SPI|NFC|Wi-Fi|CH|PC|SP|ESP|ESP32|SPICE|CR2032|AA|mAh|analogRead|Strapping|esp1|GPIO\d*|ESP_LOG|LED|IO|TRIG|ms|V|ESPIDF|LOG|mWUART|digital|esp|x|VCH)\b/gi;
const left = (s: string) => (s.replace(KEEP, '').match(/[A-Za-z]{3,}/g) ?? []);
const noop = () => {};
const base = {
  activeBoard: { id: 'esp1', languageMode: 'espidf', serialBaudRate: 115200 },
  activeBoardDef: { shortName: 'ESP', name: 'ESP32', fiveVoltTolerantDefault: false, pins: [{ id: 'G1', label: 'GPIO1', type: 'digital', inputOnly: true }, { id: 'G2', label: 'GPIO2', type: 'digital' }] },
  buildLogs: [], onRunCompile: noop, serialLog: '', onClearSerial: noop, onSendSerial: noop, scopeSamples: [], logicSamples: [], protocolEvents: [],
  telemetry: { faults: [], totalCurrentMa: 12, totalPowerMw: 40, nodeVoltages: {} },
  cpuSnapshots: [{ boardId: 'esp1', engine: 'x', cycles: 5, pc: 1, sp: 2, registers: {}, currentTask: null }],
};
const tabs = ['build', 'serial', 'plotter', 'scope', 'logic', 'faults', 'cpu', 'monitor', 'pinout', 'aitutor'];
const render = (lang: string, tab: string) => {
  const h = document.createElement('div'); document.body.appendChild(h);
  act(() => createRoot(h).render(<BottomDock {...(base as object as React.ComponentProps<typeof BottomDock>)} lang={lang} activeTab={tab as never} onChangeTab={noop} onOpenFullAi={noop} />));
  const body = h.querySelector('.bottom-dock')!.children[1] as Element;
  const w = document.createTreeWalker(body, NodeFilter.SHOW_TEXT); const parts: string[] = []; let n; while ((n = w.nextNode())) parts.push(n.textContent ?? '');
  return parts.join(' ') + ' ' + [...body.querySelectorAll('option')].map((o) => o.textContent).join(' ');
};
describe('dock bodies in Arabic', () => {
  for (const tab of tabs) {
    it(`${tab}: no English words in AR`, () => { expect(left(render('AR', tab))).toEqual([]); });
  }
  it('EN stays English on the pinout and plotter tabs', () => {
    expect(render('EN', 'pinout')).toContain('5V Tolerant');
    expect(render('EN', 'plotter')).toContain('Auto-Plotting');
  });
});
