// The LED bar graph shows which of its 10 segments are lit (and how bright), and a buzzer shows when it is sounding.
import React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { getRealisticArt } from '../components/PartArt';
import { getComponentDefinition } from '../catalog/componentCatalog';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => { document.body.innerHTML = ''; });

const art = (kind: string, state: Record<string, unknown>, props: Record<string, unknown> = {}) => {
  const def = getComponentDefinition(kind)!;
  const el = getRealisticArt({ comp: { id: 'x1', kind, x: 0, y: 0 } as never, def, props, state, selected: false, onUpdateProp: () => {} });
  const host = document.createElement('div'); document.body.appendChild(host);
  act(() => createRoot(host).render(el as React.ReactElement));
  return { host, el };
};
const seg = (n: number, lit: boolean, brightness: number) => ({ currentMa: lit ? 10 : 0, brightness, lit });

describe('LED bar graph art', () => {
  it('draws ten segments, lit exactly where telemetry says so', () => {
    const segments = Array.from({ length: 10 }, (_, i) => seg(i, i < 3 || i === 7, i < 3 || i === 7 ? 0.8 : 0));
    const { host } = art('led-bar-graph', { segments });
    const rects = [...host.querySelectorAll('[data-seg]')];
    expect(rects).toHaveLength(10);
    expect(rects.filter((r) => r.getAttribute('data-lit') === 'true').map((r) => r.getAttribute('data-seg'))).toEqual(['1', '2', '3', '8']);
  });
  it('brighter segments look brighter, and a part with no telemetry yet is all dark', () => {
    const dim = art('led-bar-graph', { segments: [seg(0, true, 0.2)] }).host.querySelector('[data-seg="1"][data-lit="true"]')!;
    document.body.innerHTML = '';
    const bright = art('led-bar-graph', { segments: [seg(0, true, 1)] }).host.querySelector('[data-seg="1"][data-lit="true"]')!;
    expect(Number(bright.getAttribute('fill-opacity'))).toBeGreaterThan(Number(dim.getAttribute('fill-opacity')));
    document.body.innerHTML = '';
    const none = art('led-bar-graph', {}).host;
    expect(none.querySelectorAll('[data-seg]')).toHaveLength(10);
    expect(none.querySelectorAll('[data-lit="true"]')).toHaveLength(0);
  });
  it('does not light a segment that is below the lit threshold even if brightness is a little above 0', () => {
    const { host } = art('led-bar-graph', { segments: [seg(0, false, 0.03)] });
    expect(host.querySelectorAll('[data-lit="true"]')).toHaveLength(0);
  });
});

describe('buzzer art', () => {
  for (const kind of ['buzzer-active', 'buzzer-passive']) {
    it(`${kind}: sound waves only while it is sounding`, () => {
      expect(art(kind, { active: true }).host.querySelectorAll('[data-sound-wave]').length).toBeGreaterThan(0);
      document.body.innerHTML = '';
      expect(art(kind, { active: false }).host.querySelectorAll('[data-sound-wave]')).toHaveLength(0);
    });
  }
  it('the two buzzer types look different (active is a sealed can, passive is a bare disc)', () => {
    const a = art('buzzer-active', {}).host.innerHTML;
    document.body.innerHTML = '';
    const p = art('buzzer-passive', {}).host.innerHTML;
    expect(a).not.toBe(p);
  });
  it('muting the sound (soundEnabled off) still shows the part as driven but with a muted mark', () => {
    const { host } = art('buzzer-active', { active: true }, { soundEnabled: false });
    expect(host.querySelector('[data-muted]')).not.toBeNull();
  });
});
