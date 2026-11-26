'use strict';
// IPC for GitHub linking and git. A fixed allowlist: no generic channel passthrough, no channel that returns a token.
// Every call must come from the app's own main frame, every argument object is checked key by key, and every reply is
// plain data scrubbed of the token (errors carry only a message and a code).
const { redact, redactError } = require('./redact.cjs');

const ID = { type: 'string', max: 64, id: true };
const TEXT = (max) => ({ type: 'string', max });
const SPECS = {
  'github:status': { keys: {} },
  'github:saveToken': { keys: { token: TEXT(512) }, required: ['token'] },
  'github:clearToken': { keys: {} },
  'vcs:clone': { keys: { rootId: ID, url: TEXT(200) }, required: ['rootId', 'url'] },
  'vcs:status': { keys: { rootId: ID }, required: ['rootId'] },
  'vcs:diff': { keys: { rootId: ID, path: TEXT(1024) }, required: ['rootId', 'path'] },
  'vcs:commit': { keys: { rootId: ID, message: TEXT(5000), name: TEXT(100), email: TEXT(200) }, required: ['rootId', 'message', 'name', 'email'] },
  'vcs:branches': { keys: { rootId: ID }, required: ['rootId'] },
  'vcs:checkout': { keys: { rootId: ID, branch: TEXT(100), create: { type: 'boolean' } }, required: ['rootId', 'branch'] },
  'vcs:pull': { keys: { rootId: ID, name: TEXT(100), email: TEXT(200) }, required: ['rootId'] },
  'vcs:push': { keys: { rootId: ID }, required: ['rootId'] },
};
const CHANNELS = Object.keys(SPECS);
const FORBIDDEN_IDS = new Set(['__proto__', 'constructor', 'prototype']);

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
    if (rule.type === 'string') {
      if (v.length > rule.max) throw new Error(`Argument too long: ${k}`);
      if (rule.id && (!/^[A-Za-z0-9_-]{1,64}$/.test(v) || FORBIDDEN_IDS.has(v))) throw new Error('Invalid root.');
    }
    out[k] = v;
  }
  for (const k of spec.required || []) if (!(k in out)) throw new Error(`Missing argument: ${k}`);
  return out;
}

function registerVcsIpc({ ipcMain, isAppFrame, tokenStore, vcs }) {
  const impl = {
    'github:status': async () => tokenStore.status(),
    'github:saveToken': async (a) => { tokenStore.save(a.token); return tokenStore.status(); },
    'github:clearToken': async () => { tokenStore.clear(); return tokenStore.status(); },
    'vcs:clone': (a) => vcs.clone(a),
    'vcs:status': (a) => vcs.status(a),
    'vcs:diff': (a) => vcs.diff(a),
    'vcs:commit': (a) => vcs.commit(a),
    'vcs:branches': (a) => vcs.branches(a),
    'vcs:checkout': (a) => vcs.checkout(a),
    'vcs:pull': (a) => vcs.pull(a),
    'vcs:push': (a) => vcs.push(a),
  };
  for (const channel of CHANNELS) {
    ipcMain.handle(channel, async (event, args) => {
      let secrets = [];
      try {
        let ok = false;
        try { ok = !!isAppFrame(event); } catch { ok = false; }
        if (!ok) throw new Error('Not allowed from this page.');
        if (typeof args?.token === 'string') secrets.push(args.token);
        const t = tokenStore.get(); if (t) secrets.push(t);
        const clean = validate(SPECS[channel], args);
        const data = await impl[channel](clean);
        return { ok: true, data: JSON.parse(redact(JSON.stringify(data ?? null), secrets)) };
      } catch (e) {
        try { const t = tokenStore.get(); if (t && !secrets.includes(t)) secrets.push(t); } catch { /* ignore */ }
        return { ok: false, error: redactError(e, secrets) };
      }
    });
  }
}

module.exports = { registerVcsIpc, CHANNELS };
