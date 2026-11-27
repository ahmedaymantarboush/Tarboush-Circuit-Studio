// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import React from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react-dom/test-utils';
import { BoardOptionsModal } from '../components/EditorExtraModals';
import { getBoardDefinition, REVISION_TEXT } from '../catalog/mcuCatalog';
import { MAX_CAMERA_IMAGE_CHARS } from '../services/exportService';
import { EGYPTIAN_ONLY } from './helpers/egyptian';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const def = { ...getBoardDefinition('esp32-s3'), camera: { sensor: 'OV2640' } } as never;
const board = { id: 'b1', boardKind: 'esp32-s3', camera: { source: 'image' } } as never;
const mount = (lang: string) => {
  const host = document.createElement('div'); document.body.appendChild(host);
  act(() => createRoot(host).render(
    <BoardOptionsModal board={board} boardDef={def} canDelete lang={lang} onUpdateBoard={() => {}} onOpenSdkConfig={() => {}} onOpenHexUpload={() => {}} onDeleteBoard={() => {}} onClose={() => {}} />,
  ));
  return host;
};
const upload = async (host: HTMLElement, file: File) => {
  const input = host.querySelector('input[type="file"]') as HTMLInputElement;
  Object.defineProperty(input, 'files', { value: [file], configurable: true });
  await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })); await new Promise((r) => setTimeout(r, 300)); });
  return host.querySelector('[role="alert"]')?.textContent ?? '';
};

describe('Board Settings revision selector and camera upload errors in MSA', () => {
  it('revision title, note and default suffix come from the MSA set, not Egyptian', () => {
    const h = mount('MSA'); const txt = h.textContent ?? '';
    expect(txt).toContain(REVISION_TEXT.MSA.title);
    expect(txt).toContain(REVISION_TEXT.MSA.note);
    expect(txt).toContain(`(${REVISION_TEXT.MSA.dflt})`);
    expect(REVISION_TEXT.MSA.title).not.toBe(REVISION_TEXT.AR.title);
    const ar = mount('AR').textContent ?? '';
    expect(ar).toContain(`(${REVISION_TEXT.AR.dflt})`);
    expect(ar).not.toContain(REVISION_TEXT.MSA.note);
    for (const v of Object.values(REVISION_TEXT.MSA)) expect(v).not.toMatch(EGYPTIAN_ONLY);
  });
  it('both camera upload errors are MSA in MSA and differ from Egyptian', async () => {
    const big = new File([new Uint8Array(Math.ceil(MAX_CAMERA_IMAGE_CHARS * 0.76))], 'a.png', { type: 'image/png' });
    const txt = new File(['hello'], 'a.txt', { type: 'text/plain' });
    const out: Record<string, string> = {};
    for (const lang of ['MSA', 'AR']) {
      out[`${lang}-big`] = await upload(mount(lang), big);
      out[`${lang}-txt`] = await upload(mount(lang), txt);
    }
    for (const k of Object.keys(out)) expect(out[k].length, k).toBeGreaterThan(10);
    expect(out['MSA-big']).toContain('اختر صورة أصغر');
    expect(out['MSA-big']).not.toBe(out['AR-big']);
    expect(out['MSA-txt']).not.toBe(out['AR-txt']);
    expect(out['MSA-big']).not.toMatch(EGYPTIAN_ONLY);
    expect(out['MSA-txt']).not.toMatch(EGYPTIAN_ONLY);
    expect(out['MSA-big']).not.toBe(out['MSA-txt']);
  });
});
