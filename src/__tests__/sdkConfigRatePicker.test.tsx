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
  // The saved value is the user's. Opening the panel and pressing Save must hand back the same 160, and the reason is text on the page.
  function open(kind: string, mhz: number) {
    const host = document.createElement('div'); document.body.appendChild(host); const root = createRoot(host);
    const saved: any[] = [];
    act(() => root.render(<SdkConfigModal board={{ id: 'b', sdkConfig: cfg(mhz) } as any} boardDef={def(kind)} onSave={(_id: string, c: any) => saved.push(c)} onClose={() => {}} />));
    const select = Array.from(host.querySelectorAll('select')).find((x) => x.querySelector('option[value="240"]')) as HTMLSelectElement;
    const save = Array.from(host.querySelectorAll('button')).find((b) => /Apply sdkconfig/.test(b.textContent ?? '')) as HTMLButtonElement;
    return { host, select, save, saved };
  }
  it('saving without touching the picker keeps the saved 160, and the reason is on the page', () => {
    const { host, select, save, saved } = open('esp32-s3', 160);
    expect(select.value).toBe('160');
    expect(host.textContent).toContain('this engine build executes at 240 MHz; 160 MHz is not executable');
    expect(host.textContent).toContain('160 MHz stays saved for this project');
    act(() => { save.click(); });
    expect(saved).toHaveLength(1); expect(saved[0].cpuFreqMhz).toBe(160);
  });
  it('picking 240 saves 240, and a new project at 240 shows no reason', () => {
    const a = open('esp32-s3', 160);
    act(() => { a.select.value = '240'; a.select.dispatchEvent(new Event('change', { bubbles: true })); });
    act(() => { a.save.click(); });
    expect(a.saved[0].cpuFreqMhz).toBe(240);
    const b = open('esp32-s3', 240);
    expect(b.host.textContent).not.toContain('is not executable');
  });
  it('a chip this engine does not bind (not an S3) lists its generic rates with none marked unsupported', () => {
    const o = render('esp32-devkit-v1', 240);
    expect(o.length).toBeGreaterThan(0);
    for (const x of o) { expect(x.disabled).toBe(false); expect(x.textContent).not.toContain('unsupported'); }
  });
});
