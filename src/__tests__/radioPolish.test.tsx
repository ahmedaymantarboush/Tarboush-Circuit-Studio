// Radio panel polish: AR banner is two clean lines, status rows have spacing, and the "no radio" text makes no false claim.
import React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { RadioPanel } from '../components/RadioPanel';
import { RadioHub } from '../services/radioHub';
import { REN, RAR } from '../services/radioStrings';
import { SIMULATED_LABEL } from '../simulation/radio/types';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => { document.body.innerHTML = ''; });
const mount = (radio: never, lang?: string) => { const host = document.createElement('div'); document.body.appendChild(host); act(() => createRoot(host).render(<RadioPanel radio={radio} lang={lang} onClose={() => {}} />)); return host; };

describe('noRadio text', () => {
  it('does not claim the board has no Wi-Fi: the app always passes a hub, so null only means nothing is attached yet', () => {
    expect(REN.noRadio).not.toMatch(/no simulated|already did/i);
    expect(RAR.noRadio).not.toContain('مفيهوش');
    const hub = new RadioHub(() => null, () => 'b1');
    expect(hub.wifi.state().scan).toEqual([]); // no engine yet: idle, empty, not null
  });
});
describe('AR banner', () => {
  it('shows the Arabic sentence and the English label on separate lines, the label left-to-right', () => {
    const host = mount(new RadioHub(() => null, () => 'b1') as never, 'AR');
    const b = host.querySelector('[data-simulated]') as HTMLElement;
    expect(b.textContent).toContain(RAR.simNote);
    expect(b.textContent).toContain(SIMULATED_LABEL);
    const label = [...b.querySelectorAll('span')].find((s) => s.textContent!.includes(SIMULATED_LABEL))!;
    expect(label.style.direction).toBe('ltr');
    expect(label.style.display).toBe('block');
  });
});
describe('status rows', () => {
  it('each row has vertical spacing so a wrapped value does not touch the next row', () => {
    const host = mount(new RadioHub(() => null, () => 'b1') as never, 'EN');
    const rows = [...host.querySelectorAll('[data-ltr]')].map((e) => e.parentElement as HTMLElement);
    expect(rows.length).toBeGreaterThan(3);
    for (const r of rows) expect(r.style.padding).toBe('3px 0px');
  });
});
