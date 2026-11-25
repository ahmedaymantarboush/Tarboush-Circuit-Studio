import { describe, it, expect } from 'vitest';
import { resolveShortcut } from '../services/shortcuts';

const ev = (o: any) => ({ key: '', ctrlKey: false, metaKey: false, shiftKey: false, target: { tagName: 'DIV' }, ...o });

describe('keyboard shortcuts', () => {
  it('Space toggles run/pause', () => expect(resolveShortcut(ev({ key: ' ' }))).toBe('toggleRun'));
  it('Ctrl/Cmd+Z undo, Ctrl+Y and Ctrl+Shift+Z redo', () => {
    expect(resolveShortcut(ev({ key: 'z', ctrlKey: true }))).toBe('undo');
    expect(resolveShortcut(ev({ key: 'z', metaKey: true }))).toBe('undo');
    expect(resolveShortcut(ev({ key: 'y', ctrlKey: true }))).toBe('redo');
    expect(resolveShortcut(ev({ key: 'Z', ctrlKey: true, shiftKey: true }))).toBe('redo');
  });
  it('Ctrl+S saves, even while typing in a field', () => {
    expect(resolveShortcut(ev({ key: 's', ctrlKey: true }))).toBe('save');
    expect(resolveShortcut(ev({ key: 's', ctrlKey: true, target: { tagName: 'TEXTAREA' } }))).toBe('save');
  });
  it('Delete and Backspace delete the selection', () => {
    expect(resolveShortcut(ev({ key: 'Delete' }))).toBe('delete');
    expect(resolveShortcut(ev({ key: 'Backspace' }))).toBe('delete');
  });
  it('plain keys are ignored while typing in inputs, textareas, selects, editors', () => {
    for (const t of [{ tagName: 'INPUT' }, { tagName: 'TEXTAREA' }, { tagName: 'SELECT' }, { tagName: 'DIV', isContentEditable: true }, { tagName: 'DIV', closest: () => ({}) }]) {
      expect(resolveShortcut(ev({ key: ' ', target: t }))).toBeNull();
      expect(resolveShortcut(ev({ key: 'Delete', target: t }))).toBeNull();
      expect(resolveShortcut(ev({ key: 'z', ctrlKey: true, target: t }))).toBeNull();
    }
  });
  it('unrelated keys and Space with a modifier return null', () => {
    expect(resolveShortcut(ev({ key: 'a' }))).toBeNull();
    expect(resolveShortcut(ev({ key: ' ', ctrlKey: true }))).toBeNull();
  });
});
