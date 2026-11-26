import React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { DEFAULT_NOISE, cleanNoise, getNoise, withNoise } from '../services/simulationSettings';
import { normalizeTcsProject } from '../services/exportService';
import { NoisePanel } from '../components/NoisePanel';
import { NEN, NAR, makeNT } from '../services/noiseStrings';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => { document.body.innerHTML = ''; });

describe('noise setting (typed, stub)', () => {
  it('defaults: off, seed 1', () => { expect(DEFAULT_NOISE).toEqual({ enabled: false, seed: 1 }); expect(getNoise({} as never)).toEqual(DEFAULT_NOISE); });
  it('cleanNoise keeps good values and heals bad ones', () => {
    expect(cleanNoise({ enabled: true, seed: 42 })).toEqual({ enabled: true, seed: 42 });
    expect(cleanNoise({ enabled: 'yes', seed: 'x' })).toEqual(DEFAULT_NOISE);
    expect(cleanNoise(null)).toEqual(DEFAULT_NOISE);
    expect(cleanNoise({ enabled: true, seed: 3.9 }).seed).toBe(3);
    expect(cleanNoise({ enabled: true, seed: -5 }).seed).toBe(1);
    expect(cleanNoise({ enabled: true, seed: 1e20 }).seed).toBe(1);
  });
  it('withNoise changes only noise and keeps other simulation options', () => {
    const p: any = { simulation: { startFromDcOperatingPoint: true } };
    const n = withNoise(p, { enabled: true });
    expect(n.simulation).toEqual({ startFromDcOperatingPoint: true, noise: { enabled: true, seed: 1 } });
    expect(p.simulation.noise).toBeUndefined();
  });
  it('is saved and loaded with the project; older projects load with no noise field', () => {
    const { project } = normalizeTcsProject({ name: 'x', boards: [], simulation: { noise: { enabled: true, seed: 7 }, startFromDcOperatingPoint: true } });
    expect(project.simulation).toEqual({ startFromDcOperatingPoint: true, noise: { enabled: true, seed: 7 } });
    expect(normalizeTcsProject({ name: 'x', boards: [] }).project.simulation).toBeUndefined();
    expect(normalizeTcsProject({ name: 'x', boards: [], simulation: 5 }).project.simulation).toBeUndefined();
  });
});

function mount(over: Partial<React.ComponentProps<typeof NoisePanel>> = {}) {
  const onChange = vi.fn(); const host = document.createElement('div'); document.body.appendChild(host); const root = createRoot(host);
  act(() => root.render(<NoisePanel noise={{ enabled: false, seed: 1 }} onChange={onChange} onClose={() => {}} {...over} />));
  return { host, onChange };
}
describe('noise panel', () => {
  it('switch is off by default, labelled in plain words, with an honest not-connected note', () => {
    const { host } = mount(); const sw = host.querySelector('[role=switch]') as HTMLElement;
    expect(sw.getAttribute('aria-checked')).toBe('false'); expect(host.textContent).toContain(NEN.title); expect(host.textContent).toContain(NEN.notConnected);
  });
  it('toggling reports the new setting', () => {
    const { host, onChange } = mount(); act(() => (host.querySelector('[role=switch]') as HTMLElement).click());
    expect(onChange).toHaveBeenCalledWith({ enabled: true, seed: 1 });
  });
  it('seed edits are cleaned; junk is ignored', () => {
    const { host, onChange } = mount({ noise: { enabled: true, seed: 5 } }); const inp = host.querySelector('input[type=number]') as HTMLInputElement;
    const set = (v: string) => act(() => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(inp, v); inp.dispatchEvent(new Event('input', { bubbles: true })); });
    set('12'); expect(onChange).toHaveBeenLastCalledWith({ enabled: true, seed: 12 });
    onChange.mockClear(); set(''); expect(onChange).not.toHaveBeenCalled();
  });
  it('seed field is disabled while noise is off', () => { expect((mount().host.querySelector('input[type=number]') as HTMLInputElement).disabled).toBe(true); });
  it('Arabic: complete strings, rtl, same switch', () => {
    expect(Object.keys(NAR).sort()).toEqual(Object.keys(NEN).sort());
    for (const k of Object.keys(NEN) as (keyof typeof NEN)[]) expect(NAR[k], k).toMatch(/[\u0600-\u06FF]/);
    const { host } = mount({ lang: 'AR' }); expect(host.textContent).toContain(NAR.title); expect(host.querySelector('[dir=rtl]')).not.toBeNull();
    expect(makeNT('AR')('title')).toBe(NAR.title);
  });
  it('theme tokens only', () => {
    const src = readFileSync('src/components/NoisePanel.tsx', 'utf8').replace(/var\([^)]*\)/g, '');
    expect(src).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgb\(/);
  });
});

describe('phone entry', () => {
  it('the phone/tablet drawer has a Realistic noise button wired to the panel', () => {
    const header = readFileSync('src/components/SiteHeader.tsx', 'utf8');
    expect(header).toMatch(/data-testid="drawer-noise"/); expect(header).toMatch(/onOpenNoise\?: \(\) => void/);
    expect(readFileSync('src/App.tsx', 'utf8')).toMatch(/onOpenNoise=\{\(\) => setShowNoise\(true\)\}/);
  });
});
