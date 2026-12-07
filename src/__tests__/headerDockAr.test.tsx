// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import React from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react-dom/test-utils';
import { SiteHeader } from '../components/SiteHeader';
import { BottomDock } from '../components/BottomDock';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const KEEP = /\b(Tarboush|Circuit|Studio|StudioTarboush|StudioPRO|PRO|Wi-Fi|BLE|Pro|GitHub|CPU|I|P|mA|mW|ms)\b/g;
const left = (s: string) => (s.replace(KEEP, '').match(/[A-Za-z]{3,}/g) ?? []);
const noop = () => {};
const header = (lang: 'EN' | 'AR', isMobile = false) => {
  const host = document.createElement('div'); document.body.appendChild(host);
  act(() => createRoot(host).render(
    <SiteHeader activeRoute="editor" theme="dark" isMobile={isMobile} uiLang={lang} devicePreview="auto" onChangeDevicePreview={noop} onChangeUiLang={noop}
      onOpenFolder={noop} onOpenRadio={noop} onOpenGitHub={noop} onOpenNoise={noop} onNavigate={noop} onToggleTheme={noop} onNewProject={noop} />));
  if (isMobile) act(() => { (host.querySelector('button[aria-expanded]') ?? host.querySelectorAll('button')[host.querySelectorAll('button').length - 1]).dispatchEvent(new MouseEvent('click', { bubbles: true })); });
  // Read the header the way it is read out: one text node at a time, so two adjacent buttons ("BLE", "GitHub") stay two
  // words instead of running together. The allow-list above no longer has to carry concatenations of them.
  const walker = document.createTreeWalker(host, NodeFilter.SHOW_TEXT);
  const nodes: string[] = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) nodes.push(n.nodeValue ?? '');
  const all = nodes.join(' ') + ' ' + Array.from(host.querySelectorAll('[title],[aria-label]')).map((e) => (e.getAttribute('title') ?? '') + ' ' + (e.getAttribute('aria-label') ?? '')).join(' ');
  return all;
};
const dock = (lang: string) => {
  const host = document.createElement('div'); document.body.appendChild(host);
  const props = { lang, activeTab: 'build', onChangeTab: noop, activeBoard: undefined, activeBoardDef: undefined, buildLogs: [], onRunCompile: noop, serialLog: '', onClearSerial: noop,
    onSendSerial: noop, scopeSamples: [], logicSamples: [], protocolEvents: [], telemetry: { faults: [], totalCurrentMa: 0, totalPowerMw: 0, nets: [], nodeVoltages: {} }, cpuSnapshots: [] } as never;
  act(() => createRoot(host).render(<BottomDock {...(props as object as React.ComponentProps<typeof BottomDock>)} />));
  return Array.from(host.querySelectorAll('.tab-btn')).map((b) => b.textContent ?? '');
};
describe('header and dock tab names', () => {
  it('AR desktop header has no English words', () => { expect(left(header('AR'))).toEqual([]); });
  it('EN header still English', () => { const t = header('EN'); expect(t).toContain('Folder'); expect(t).toContain('Wi-Fi / BLE'); });
  it('AR dock tabs are Arabic', () => { const tabs = dock('AR'); expect(tabs.length).toBe(10); expect(left(tabs.join(' '))).toEqual([]); });
  it('EN dock tabs still English', () => { expect(dock('EN').join('|')).toContain('Compiler Output'); });
});

describe('mobile drawer in Arabic', () => {
  it('title, Close, Wi-Fi row and the rest have no English words', () => {
    const txt = header('AR', true);
    expect(txt).toContain('كل الصفحات');
    expect(left(txt.replace(/Wi-Fi|BLE/g, ''))).toEqual([]);
    expect(txt).not.toContain('Close');
    expect(txt).not.toContain('Studio Views');
  });
});
