// The Share dialog says exactly what a link does, in the approved words. A
// copy change that widens the promise has to fail here first.
import React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { ShareEmbedModal } from '../components/EditorExtraModals';
import { normalizeTcsProject } from '../services/exportService';
import { SHARE_LINK_SENTENCE } from '../services/shareLink';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => { document.body.innerHTML = ''; });

const project = normalizeTcsProject({
  format: 'tarboush-project',
  version: 1,
  name: 'copy-check',
  boards: [{ id: 'b1', boardKind: 'esp32-c3', activeFileGroupId: 'g1', languageMode: 'espidf', serialBaudRate: 115200 }],
  fileGroups: { g1: [{ name: 'main.c', content: 'int main(void){return 0;}\n', language: 'c' }] },
  components: [],
  wires: [],
  activeBoardId: 'b1',
}).project;

describe('Share dialog wording', () => {
  it('shows the approved sentence once the link is built', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    await act(async () => {
      createRoot(host).render(<ShareEmbedModal project={project} onDownloadTcs={() => {}} onClose={() => {}} />);
      await new Promise((r) => setTimeout(r, 60));
    });
    expect(host.textContent).toContain(SHARE_LINK_SENTENCE);
    // The two things it must never say: that the link runs firmware, or that
    // there is something to download.
    expect(host.textContent).not.toMatch(/runs the firmware|download the app/i);
  });
});
