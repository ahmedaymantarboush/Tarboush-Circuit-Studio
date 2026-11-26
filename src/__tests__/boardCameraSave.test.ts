// A board's camera setting (what the camera sees) must survive a project save and load.
import { describe, expect, it } from 'vitest';
import { normalizeTcsProject } from '../services/exportService';

const raw = (camera?: unknown) => ({
  format: 'tarboush-project', version: 1, exportedAt: '', name: 'cam', activeBoardId: 'b',
  boards: [{ id: 'b', boardKind: 'esp32-cam', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [], ...(camera ? { camera } : {}) }],
  fileGroups: { g: [{ name: 'main.ino', content: '' }] }, components: [], wires: [],
});

describe('normalizeTcsProject keeps board.camera', () => {
  it('keeps a pattern, an uploaded image and the webcam source through JSON save and load', () => {
    for (const camera of [{ source: 'pattern' }, { source: 'image', imageDataUrl: 'data:image/png;base64,AAAA' }, { source: 'webcam' }]) {
      const out = normalizeTcsProject(JSON.parse(JSON.stringify(raw(camera)))).project;
      expect(out.boards[0].camera).toEqual(camera);
    }
  });
  it('a board saved without a camera setting stays without one', () => {
    expect(normalizeTcsProject(JSON.parse(JSON.stringify(raw()))).project.boards[0].camera).toBeUndefined();
  });
});
