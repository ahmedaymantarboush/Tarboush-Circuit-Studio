import { describe, it, expect } from 'vitest';
import { needsRebuildOnRun } from '../services/runControl';

const base: any = {
  fileGroups: { g1: [{ name: 'main.c', content: 'x' }] },
  boards: [{ id: 'b1', boardKind: 'uno', languageMode: 'c', activeFileGroupId: 'g1', firmwareBinary: undefined, x: 1 }],
};

describe('pause/run continuity', () => {
  it('first run (no engine built yet) needs a build', () => {
    expect(needsRebuildOnRun(undefined, base)).toBe(true);
  });
  it('resuming an unchanged project keeps the engine and sim time', () => {
    expect(needsRebuildOnRun(base, { ...base })).toBe(false);
  });
  it('moving a board on the canvas does not force a restart', () => {
    const moved = { ...base, boards: [{ ...base.boards[0], x: 99 }] };
    expect(needsRebuildOnRun(base, moved)).toBe(false);
  });
  it('editing code forces a rebuild', () => {
    const edited = { ...base, fileGroups: { g1: [{ name: 'main.c', content: 'y' }] } };
    expect(needsRebuildOnRun(base, edited)).toBe(true);
  });
  it('changing language mode, board kind or firmware forces a rebuild', () => {
    for (const patch of [{ languageMode: 'python' }, { boardKind: 'esp32' }, { firmwareBinary: { fileName: 'a.hex' } }]) {
      expect(needsRebuildOnRun(base, { ...base, boards: [{ ...base.boards[0], ...patch }] })).toBe(true);
    }
  });
  it('adding or removing a board forces a rebuild', () => {
    expect(needsRebuildOnRun(base, { ...base, boards: [] })).toBe(true);
  });
});
