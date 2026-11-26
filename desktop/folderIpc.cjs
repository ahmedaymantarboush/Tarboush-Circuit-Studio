'use strict';
// IPC for the local project folder (Phase 2). Fixed allowlist, same rules as vcsIpc: only the app's own main frame
// may call, every argument is checked key by key, and replies are plain data. The renderer never sends an absolute
// path: a root only exists after the native folder dialog (folder:pick), and every other call is (rootId, relative path),
// which folderRoot.cjs confines to that root and refuses for .git and node_modules segments. Error replies are mapped
// to fixed messages by safeMessage (Node fs errors embed the real absolute path, so they are never passed through).
const { pickRoot } = require('./folderRoot.cjs');

const ID = { type: 'string', max: 64, id: true };
const PATH = { type: 'string', max: 1024 };
const SPECS = {
  'folder:pick': { keys: {} },
  'folder:list': { keys: { rootId: ID, path: PATH }, required: ['rootId'] },
  'folder:read': { keys: { rootId: ID, path: PATH }, required: ['rootId', 'path'] },
  'folder:write': { keys: { rootId: ID, path: PATH, text: { type: 'string', max: 5 * 1024 * 1024 } }, required: ['rootId', 'path', 'text'] },
  'folder:scan': { keys: { rootId: ID }, required: ['rootId'] },
  'folder:mkdir': { keys: { rootId: ID, path: PATH }, required: ['rootId', 'path'] },
  'folder:remove': { keys: { rootId: ID, path: PATH }, required: ['rootId', 'path'] },
  'folder:rename': { keys: { rootId: ID, from: PATH, to: PATH }, required: ['rootId', 'from', 'to'] },
};
const CHANNELS = Object.keys(SPECS);
const FORBIDDEN_IDS = new Set(['__proto__', 'constructor', 'prototype']);

// Replies carry a generic message, never the raw error: Node fs errors contain the absolute path
// ("ENOENT: no such file or directory, open '/home/me/proj/x'"). Only messages we wrote ourselves pass through,
// and only when they contain no path separator; everything else becomes a fixed sentence.
const FS_MESSAGES = {
  ENOENT: 'File or folder not found.', ENOTDIR: 'Not a folder.', EISDIR: 'That is a folder, not a file.',
  EACCES: 'Permission denied.', EPERM: 'Permission denied.', EEXIST: 'Already exists.', ENOSPC: 'The disk is full.', EMFILE: 'Too many open files.',
};
const OWN_MESSAGE = /^(invalid path: [a-zA-Z ]+|path is outside the project root|path is not allowed: [.a-z_ ]+ off limits|file too large|unknown root|content must be text|import too large: [a-z -]+|Not allowed from this page\.|Invalid root\.|Invalid arguments?\.|Unknown argument: \w+|Invalid argument: \w+|Argument too long: \w+|Missing argument: \w+|This call takes no arguments\.)$/;
function safeMessage(e) {
  const code = e && typeof e.code === 'string' ? e.code : '';
  if (FS_MESSAGES[code]) return FS_MESSAGES[code];
  const m = String((e && e.message) || '');
  return OWN_MESSAGE.test(m) ? m : 'Folder operation failed.';
}

function validate(spec, args) {
  if (Object.keys(spec.keys).length === 0) {
    if (args !== undefined) throw new Error('This call takes no arguments.');
    return {};
  }
  if (args === null || typeof args !== 'object' || Array.isArray(args)) throw new Error('Invalid arguments.');
  const proto = Object.getPrototypeOf(args);
  if (proto !== Object.prototype && proto !== null) throw new Error('Invalid arguments.');
  const out = {};
  for (const k of Object.keys(args)) {
    const rule = spec.keys[k];
    if (!rule || !Object.prototype.hasOwnProperty.call(spec.keys, k)) throw new Error(`Unknown argument: ${k}`);
    const v = args[k];
    if (typeof v !== rule.type) throw new Error(`Invalid argument: ${k}`);
    if (v.length > rule.max) throw new Error(`Argument too long: ${k}`);
    if (rule.id && (!/^[A-Za-z0-9_-]{1,64}$/.test(v) || FORBIDDEN_IDS.has(v))) throw new Error('Invalid root.');
    out[k] = v;
  }
  for (const k of spec.required || []) if (!(k in out)) throw new Error(`Missing argument: ${k}`);
  return out;
}

// `registry` is the same one vcs uses, so a folder picked here is the folder git works on.
// `getWindow` and `dialog` are injected: dialog is Electron's module, replaced in tests.
function registerFolderIpc({ ipcMain, isAppFrame, registry, dialog, getWindow = () => undefined }) {
  const impl = {
    'folder:pick': () => pickRoot(registry, dialog, getWindow()),
    'folder:list': (a) => registry.list(a.rootId, a.path ?? ''),
    'folder:read': (a) => registry.read(a.rootId, a.path),
    'folder:write': (a) => { registry.write(a.rootId, a.path, a.text); return { written: true }; },
    'folder:scan': (a) => registry.scan(a.rootId),
    'folder:mkdir': (a) => { registry.mkdir(a.rootId, a.path); return { done: true }; },
    'folder:remove': (a) => { registry.remove(a.rootId, a.path); return { done: true }; },
    'folder:rename': (a) => { registry.rename(a.rootId, a.from, a.to); return { done: true }; },
  };
  for (const channel of CHANNELS) {
    ipcMain.handle(channel, async (event, args) => {
      try {
        let ok = false;
        try { ok = !!isAppFrame(event); } catch { ok = false; }
        if (!ok) throw new Error('Not allowed from this page.');
        const data = await impl[channel](validate(SPECS[channel], args));
        return { ok: true, data: data ?? null };
      } catch (e) {
        return { ok: false, error: { message: safeMessage(e) } };
      }
    });
  }
}

module.exports = { registerFolderIpc, CHANNELS, safeMessage };
