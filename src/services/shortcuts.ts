export type ShortcutAction = 'toggleRun' | 'undo' | 'redo' | 'save' | 'delete';

interface KeyEventLike {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  target: unknown;
}

function isTypingTarget(t: unknown): boolean {
  const el = t as { tagName?: string; isContentEditable?: boolean; closest?: (s: string) => unknown } | null;
  if (!el) return false;
  const tag = (el.tagName || '').toUpperCase();
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (el.isContentEditable) return true;
  // Code editor (Monaco/CodeMirror) and other text widgets
  return typeof el.closest === 'function' && !!el.closest('.monaco-editor, .cm-editor, [contenteditable="true"]');
}

/** Map a key event to an editor action, or null. Plain keys never fire while the user is typing. */
export function resolveShortcut(e: KeyEventLike): ShortcutAction | null {
  const mod = e.ctrlKey || e.metaKey;
  const key = e.key.toLowerCase();
  if (mod && key === 's') return 'save';
  if (isTypingTarget(e.target)) return null;
  if (mod && key === 'z') return e.shiftKey ? 'redo' : 'undo';
  if (mod && key === 'y') return 'redo';
  if (mod) return null;
  if (e.key === ' ') return 'toggleRun';
  if (e.key === 'Delete' || e.key === 'Backspace') return 'delete';
  return null;
}
