// The CPU picker: a rate the engine cannot execute is not selectable for a new pick, and a saved one is kept and labelled.
import { describe, expect, it } from 'vitest';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { SdkConfigModal } from '../components/SdkConfigModal';
import { MCU_CATALOG } from '../catalog/mcuCatalog';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const def = (kind: string): any => (MCU_CATALOG as any[]).find((d) => d.kind === kind);
const cfg = (mhz: number): any => ({ target: 'esp32s3', cpuFreqMhz: mhz, flashSizeMb: 4, freeRtosHz: 1000 });
function render(kind: string, mhz: number) {
  const host = document.createElement('div'); document.body.appendChild(host); const root = createRoot(host);
  const d = def(kind);
  act(() => root.render(<SdkConfigModal board={{ id: 'b', sdkConfig: cfg(mhz) } as any} boardDef={d} onSave={() => {}} onClose={() => {}} />));
  return Array.from(host.querySelectorAll('option')).filter((o) => /MHz/.test(o.textContent ?? '') && /^\d+ MHz/.test(o.textContent ?? '')) as HTMLOptionElement[];
}
describe('CPU frequency picker on an S3', () => {
  it('a new project (240) cannot pick 80 or 160, and says why on the option', () => {
    const o = render('esp32-s3', 240);
    const by = (m: number) => o.find((x) => x.value === String(m))!;
    expect(by(240).disabled).toBe(false);
    expect(by(160).disabled).toBe(true); expect(by(160).textContent).toContain('unsupported by this engine');
    expect(by(80).disabled).toBe(true);
  });
  it('a saved 160 stays selected, is not disabled, and is labelled saved', () => {
    const o = render('esp32-s3', 160);
    const sel = o.find((x) => x.value === '160')!;
    expect(sel.disabled).toBe(false); expect(sel.textContent).toContain('(saved)');
  });
});
