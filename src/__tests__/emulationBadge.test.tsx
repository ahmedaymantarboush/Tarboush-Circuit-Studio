import React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { EmulationBadge, EMU_TEXT, ENGINE_TEXT, ENGINE_TIP } from '../components/EmulationBadge';
import { EditorMenuBar } from '../components/EditorMenuBar';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
function mount(el: React.ReactElement) { const host = document.createElement('div'); document.body.appendChild(host); const root = createRoot(host); act(() => root.render(el)); return { host, root }; }
afterEach(() => { document.body.innerHTML = ''; vi.useRealTimers(); });
const noop = () => {};

describe('EmulationBadge', () => {
  it('says in plain words what is running, with text (not only colour)', () => {
    const cases: Array<['emulated' | 'interpreted' | 'experimental', string, string]> = [['emulated', 'Real chip', 'chip-green'], ['interpreted', 'Simplified', 'chip-amber'], ['experimental', 'Limited', 'chip-red']];
    for (const [lvl, label, cls] of cases) {
      document.body.innerHTML = '';
      const { host } = mount(<EmulationBadge getLevel={() => lvl} />);
      const b = host.querySelector('[data-emulation]') as HTMLElement;
      expect(b.getAttribute('data-emulation')).toBe(lvl); expect(b.textContent).toBe(label); expect(b.className).toContain(cls);
      expect((b.getAttribute('title') ?? '').length).toBeGreaterThan(30);
      expect(b.getAttribute('role')).toBe('status');
    }
  });
  it('the tooltips are honest: simplified is not the real machine, limited will not run most firmware', () => {
    expect(EMU_TEXT.EN.interpreted.tip).toMatch(/not the real (chip|machine)/i);
    expect(EMU_TEXT.EN.experimental.tip).toMatch(/most (real )?firmware will not run/i);
    expect(EMU_TEXT.EN.emulated.tip).toMatch(/machine code/i);
  });
  it('shows nothing when no engine is running yet', () => {
    expect(mount(<EmulationBadge getLevel={() => null} />).host.querySelector('[data-emulation]')).toBeNull();
  });
  it('follows the engine: re-reads every second, and the engine can change (reset replaces it)', () => {
    vi.useFakeTimers(); let lvl: 'emulated' | 'interpreted' | null = null;
    const { host } = mount(<EmulationBadge getLevel={() => lvl} />);
    expect(host.querySelector('[data-emulation]')).toBeNull();
    lvl = 'interpreted'; act(() => { vi.advanceTimersByTime(1100); });
    expect(host.querySelector('[data-emulation]')!.textContent).toBe('Simplified');
    lvl = 'emulated'; act(() => { vi.advanceTimersByTime(1100); });
    expect(host.querySelector('[data-emulation]')!.textContent).toBe('Real chip');
  });
  it('stops polling when removed', () => {
    vi.useFakeTimers(); const get = vi.fn(() => 'emulated' as const);
    const { root } = mount(<EmulationBadge getLevel={get} />); act(() => root.unmount()); const n = get.mock.calls.length;
    act(() => { vi.advanceTimersByTime(5000); }); expect(get.mock.calls.length).toBe(n);
  });
  it('Arabic words exist for all three levels and are used in AR', () => {
    for (const k of ['emulated', 'interpreted', 'experimental'] as const) { expect(EMU_TEXT.AR[k].label).toMatch(/[\u0600-\u06FF]/); expect(EMU_TEXT.AR[k].tip).toMatch(/[\u0600-\u06FF]/); }
    const { host } = mount(<EmulationBadge getLevel={() => 'interpreted'} lang="AR" />);
    expect(host.querySelector('[data-emulation]')!.textContent).toBe(EMU_TEXT.AR.interpreted.label);
  });
  it('uses the themed chip classes only, no fixed colours', () => {
    const src = readFileSync('src/components/EmulationBadge.tsx', 'utf8').replace(/var\([^)]*\)/g, '');
    expect(src).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgb\(/);
  });
});

describe('toolbar', () => {
  function bar(isMobile: boolean, getEmulationLevel?: () => 'emulated' | null) {
    const props: any = new Proxy({ projectName: 'p', isMobile, boards: [], activeBoardId: '', customBoards: [], isRunning: false, isRecording: false, simTimeMs: 0, simSpeed: 1, viewMode: 'both', explorerOpen: true, bottomDockOpen: true, showElectricalOverlay: true, snapToGrid: true, canUndo: false, canRedo: false, getEmulationLevel }, { get: (t: any, k: string) => (k in t ? t[k] : noop) });
    return mount(<EditorMenuBar {...props} />).host;
  }
  it('desktop and phone toolbars show the badge when the app gives a level source', () => {
    expect(bar(false, () => 'emulated').querySelector('[data-emulation]')!.textContent).toBe('Real chip');
    expect(bar(true, () => 'emulated').querySelector('[data-emulation]')!.textContent).toBe('Real chip');
  });
  it('no source, no badge', () => { expect(bar(false).querySelector('[data-emulation]')).toBeNull(); });
});

describe('engine name next to the badge', () => {
  it('shows which engine runs, as visible text (EN and AR), from the engine the app reports', () => {
    for (const kind of ['esp32sim', 'interpreter', 'generic-hex', 'stopped'] as const) {
      document.body.innerHTML = '';
      const en = mount(<EmulationBadge getLevel={() => 'emulated'} getEngine={() => ({ kind, name: 'full name for ' + kind })} />).host.querySelector('[data-engine]') as HTMLElement;
      expect(en.getAttribute('data-engine')).toBe(kind);
      expect(en.textContent).toBe(ENGINE_TEXT.EN[kind]);
      expect(en.getAttribute('title')).toBe(ENGINE_TIP.EN[kind] + ' (full name for ' + kind + ')');
      document.body.innerHTML = '';
      const ar = mount(<EmulationBadge getLevel={() => 'emulated'} getEngine={() => ({ kind, name: 'x' })} lang="AR" />).host.querySelector('[data-engine]') as HTMLElement;
      expect(ar.textContent).toBe(ENGINE_TEXT.AR[kind]);
      expect(ar.textContent).toMatch(/[\u0600-\u06FF]/);
      const tip = ar.getAttribute('title') ?? '';
      expect(tip.startsWith(ENGINE_TIP.AR[kind])).toBe(true);
      expect(ENGINE_TIP.AR[kind]).toMatch(/[\u0600-\u06FF]/);
      expect(tip).toContain('\u2066x\u2069'); // the English engine name stays left-to-right inside the Arabic tooltip
    }
  });
  it('the esp32sim label says it is a generic model, not cycle-exact hardware', () => {
    expect(ENGINE_TEXT.EN.esp32sim).toMatch(/esp32sim/i);
    expect(ENGINE_TEXT.EN.esp32sim).toMatch(/generic|model/i);
  });
  it('a runner that reports an engine but no level (the esp32sim worker) still shows the engine, and no level chip', () => {
    const { host } = mount(<EmulationBadge getLevel={() => null} getEngine={() => ({ kind: 'esp32sim', name: 'n' })} />);
    expect(host.querySelector('[data-emulation]')).toBeNull();
    expect(host.querySelector('[data-engine="esp32sim"]')).not.toBeNull();
  });
  it('no engine reported: no engine label (boards this feature does not decide)', () => {
    expect(mount(<EmulationBadge getLevel={() => 'emulated'} getEngine={() => null} />).host.querySelector('[data-engine]')).toBeNull();
  });
  it('follows a change of runner: the label updates when the board falls back (re-read every second)', () => {
    vi.useFakeTimers(); let kind: 'esp32sim' | 'generic-hex' = 'esp32sim';
    const { host } = mount(<EmulationBadge getLevel={() => 'emulated'} getEngine={() => ({ kind, name: kind })} />);
    expect(host.querySelector('[data-engine]')!.getAttribute('data-engine')).toBe('esp32sim');
    kind = 'generic-hex'; act(() => { vi.advanceTimersByTime(1100); });
    expect(host.querySelector('[data-engine]')!.getAttribute('data-engine')).toBe('generic-hex');
  });
  it('the toolbar passes the engine source through on desktop and phone', () => {
    const props: any = (isMobile: boolean) => new Proxy({ projectName: 'p', isMobile, boards: [], activeBoardId: '', customBoards: [], isRunning: false, isRecording: false, simTimeMs: 0, simSpeed: 1, viewMode: 'both', explorerOpen: true, bottomDockOpen: true, getEmulationLevel: () => 'emulated', getEngine: () => ({ kind: 'esp32sim', name: 'n' }) }, { get: (t: any, k: string) => (k in t ? t[k] : noop) });
    for (const m of [false, true]) { document.body.innerHTML = ''; expect(mount(<EditorMenuBar {...props(m)} />).host.querySelector('[data-engine="esp32sim"]')).not.toBeNull(); }
  });
});

describe('esp32sim tooltip makes no unsupported claim', () => {
  it('says a generic ESP32 model, but not that it is built from public specifications (EN and AR)', () => {
    expect(ENGINE_TIP.EN.esp32sim).toContain('generic ESP32 model');
    expect(ENGINE_TIP.EN.esp32sim).not.toMatch(/public specification/i);
    expect(ENGINE_TIP.AR.esp32sim).toContain('نموذج ESP32 عام');
    expect(ENGINE_TIP.AR.esp32sim).not.toContain('مواصفات عامة');
  });
});
