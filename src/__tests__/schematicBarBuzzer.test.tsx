// Schematic view: the LED bar graph shows its lit segments and a buzzer shows when it is sounding.
import React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { SchematicSymbol } from '../components/SchematicSymbol';
import { getComponentDefinition } from '../catalog/componentCatalog';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => { document.body.innerHTML = ''; });
const draw = (kind: string, state: Record<string, unknown>) => {
  const def = getComponentDefinition(kind)!;
  const host = document.createElement('div'); document.body.appendChild(host);
  act(() => createRoot(host).render(<SchematicSymbol comp={{ id: 'x1', kind, x: 0, y: 0 } as never} def={def} props={{}} state={state} selected={false} onUpdateProp={() => {}} />));
  return host;
};
const seg = (lit: boolean, brightness = lit ? 0.8 : 0) => ({ currentMa: lit ? 10 : 0, brightness, lit });

describe('schematic LED bar graph', () => {
  it('has ten segment marks, lit exactly where telemetry says', () => {
    const host = draw('led-bar-graph', { segments: Array.from({ length: 10 }, (_, i) => seg(i === 0 || i === 4 || i === 9)) });
    expect(host.querySelectorAll('[data-seg]')).toHaveLength(10);
    expect([...host.querySelectorAll('[data-seg][data-lit="true"]')].map((e) => e.getAttribute('data-seg'))).toEqual(['1', '5', '10']);
  });
  it('with no telemetry all ten are dark', () => {
    const host = draw('led-bar-graph', {});
    expect(host.querySelectorAll('[data-seg]')).toHaveLength(10);
    expect(host.querySelectorAll('[data-lit="true"]')).toHaveLength(0);
  });
  it('other IC boxes get no segment marks', () => {
    expect(draw('ne555', {}).querySelectorAll('[data-seg]')).toHaveLength(0);
  });
});

describe('schematic buzzer', () => {
  for (const kind of ['buzzer-active', 'buzzer-passive']) {
    it(`${kind}: sound waves only while sounding`, () => {
      expect(draw(kind, { active: true }).querySelectorAll('[data-sound-wave]').length).toBeGreaterThan(0);
      document.body.innerHTML = '';
      expect(draw(kind, { active: false }).querySelectorAll('[data-sound-wave]')).toHaveLength(0);
    });
  }
});
