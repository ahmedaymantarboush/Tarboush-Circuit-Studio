import React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { MPEN, MPAR, makeMP, formatCounts } from '../services/myProjectsStrings';
import { MyProjectsPage } from '../pages/MyProjectsPage';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => { document.body.innerHTML = ''; });
const noop = () => {};
const proj = { name: 'demo', boards: [{}], components: [{}, {}], wires: [{}] } as never;
const mount = (lang: string, withData: boolean, sampleCounts?: { boards: number; parts: number; wires: number }) => {
  const host = document.createElement('div'); document.body.appendChild(host);
  act(() => createRoot(host).render(
    <MyProjectsPage lang={lang} sampleCounts={sampleCounts} currentProject={proj} savedWorkspaces={withData ? [{ id: '1', savedAt: '11/27/2026, 12:31:52 AM', project: proj } as never] : []}
      customComponents={withData ? [{ kind: 'k', name: 'Chip', pins: [1, 2], partNumber: 'X1', behavior: 'digital' } as never] : []}
      onSaveCurrentProject={noop} onLoadSavedProject={noop} onDeleteSavedProject={noop} onOpenUserProject={noop} onImportTcs={noop}
      onNewProject={noop} onOpenComponentStudio={noop} onPlaceCustomComponent={noop} />));
  return host;
};

describe('My Projects page strings', () => {
  it('AR has the same keys and slots as EN and is Arabic', () => {
    expect(Object.keys(MPAR).sort()).toEqual(Object.keys(MPEN).sort());
    for (const k of Object.keys(MPEN) as (keyof typeof MPEN)[]) {
      const slots = (s: string) => (s.match(/\{\d\}/g) ?? []).sort().join();
      expect(slots(MPAR[k]), k).toBe(slots(MPEN[k]));
      expect(/[\u0600-\u06FF]/.test(MPAR[k]), k).toBe(true);
    }
  });
  it('a missing value never prints undefined', () => { expect(makeMP('EN')('save')).not.toMatch(/undefined/); });
  for (const withData of [false, true]) {
    it(`EN page shows the English table text (data: ${withData})`, () => {
      const t = mount('EN', withData).textContent ?? '';
      expect(t).toContain(MPEN.title); expect(t).toContain(makeMP('EN')('save', 'demo'));
    });
    it(`AR page is RTL and every heading, button and hint is Arabic (data: ${withData})`, () => {
      const host = mount('AR', withData);
      expect(host.querySelector('[dir="rtl"]')).not.toBeNull();
      const t = host.textContent ?? '';
      expect(t).toContain(MPAR.title);
      expect(t).not.toContain(MPEN.title); expect(t).not.toContain('Open in Studio Editor'); expect(t).not.toContain('New Project');
      expect(t).not.toMatch(/Browser-Saved|Create New Component|Import \.TCS/);
      if (withData) { expect(t).toContain(formatCounts('AR', 1, 2, 1)); expect(host.querySelector('button[title="' + MPAR.deleteSnap + '"]')).not.toBeNull(); }
    });
  }
  it('no fixed colours on the page', () => {
    expect(readFileSync('src/pages/MyProjectsPage.tsx', 'utf8')).not.toMatch(/#[0-9a-fA-F]{3,6}\b/);
  });
  it('App hands the page the UI language', () => {
    expect(readFileSync('src/App.tsx', 'utf8')).toMatch(/<MyProjectsPage\s+lang=\{uiLang\}/);
  });
  it('the sample card never lists parts it might not have; it shows the real counts', () => {
    const t = mount('EN', false, { boards: 1, parts: 4, wires: 11 }).textContent ?? '';
    expect(t).toContain('1 Board · 4 Parts · 11 Wires');
    expect(t).not.toMatch(/resistor|PN532|BME280|115200|LED/i);
    expect(MPEN.intro).not.toContain('`');
  });
  it('AR dates use the Arabic locale and no AM/PM', () => {
    const t = mount('AR', true).textContent ?? '';
    expect(t).not.toMatch(/\b(AM|PM)\b/);
    expect(t).toMatch(/[\u0660-\u0669]/);
  });
});
