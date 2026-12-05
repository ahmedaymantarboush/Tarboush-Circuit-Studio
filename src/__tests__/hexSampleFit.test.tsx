// A built-in sample is offered only on a board that can run it, and a board it cannot run on is told why in the panel,
// in the validator's own words. Nothing here is a tooltip: the reason is text in the modal.
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it } from 'vitest';
import { HexUploadModal } from '../components/HexUploadModal';
import { getBoardDefinition } from '../catalog/mcuCatalog';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const render = (kind: string) => {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  const def = getBoardDefinition(kind, [], undefined);
  act(() => root.render(<HexUploadModal board={{ id: 'b' } as never} boardDef={def} onFlashFirmware={() => {}} onClose={() => {}} />));
  return { host, def };
};
const sampleButtons = (host: HTMLElement) => [...host.querySelectorAll('button')].map((b) => b.textContent ?? '').filter((t) => /Blink|UART/i.test(t));

describe('a sample is offered only where it runs', () => {
  it('the ESP32-S3 is not offered the ESP sample it would refuse, and the refusal is text in the panel', () => {
    const { host, def } = render('esp32-s3');
    expect(def.family).toBe('esp-xtensa');
    expect(sampleButtons(host).some((t) => t.includes('GPIO2 Blink'))).toBe(false);
    const refusals = [...host.querySelectorAll('[data-testid="sample-refusal"]')].map((e) => e.textContent ?? '');
    expect(refusals.length).toBe(1);
    expect(refusals[0]).toContain('ESP32 / ESP32-C3 / S3 GPIO2 Blink (.hex)');
    expect(refusals[0]).toContain(`is not offered for ${def.shortName}`);
    expect(refusals[0]).toContain('an Intel HEX file (.hex) is for AVR-style and ARM boards, not ESP32 flash images');
    expect(refusals[0]).toContain('merged flash image (.bin) with the bootloader at 0x0');
    expect(host.querySelector('[data-testid="no-sample-for-board"]')?.textContent).toContain(`No built-in sample runs on ${def.shortName}`);
    // the reason is not hidden in a tooltip
    for (const el of host.querySelectorAll('[title]')) expect(el.getAttribute('title') ?? '').not.toContain('not ESP32 flash images');
  });

  it('an AVR board is offered its own samples and no ESP sample', () => {
    const { host, def } = render('arduino-uno');
    expect(def.family).toBe('avr8');
    const buttons = sampleButtons(host);
    expect(buttons.some((t) => t.includes('Arduino Uno / ATmega328P D13 Blink'))).toBe(true);
    expect(buttons.some((t) => t.includes('GPIO2 Blink'))).toBe(false);
    expect(host.querySelectorAll('[data-testid="sample-refusal"]').length).toBe(0);
    expect(host.querySelector('[data-testid="no-sample-for-board"]')).toBeNull();
  });
});
