// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const req = createRequire(import.meta.url);
const { registerAiIpc, CHANNELS, GEMINI_BASE } = req('../../desktop/aiIpc.cjs');
const { createTokenStore } = req('../../desktop/tokenStore.cjs');

const KEY = ['AIza', 'Sy', 'CANARY_key_value_0123456789abcd'].join('');
const fakeSafe = (available = true) => ({
  isEncryptionAvailable: () => available,
  encryptString: (s: string) => Buffer.from('ENC1' + Buffer.from(s).reverse().toString('hex')),
  decryptString: (b: Buffer) => { const t = b.toString(); if (!t.startsWith('ENC1')) throw new Error('bad'); return Buffer.from(Buffer.from(t.slice(4), 'hex').reverse()).toString(); },
});
let dir: string;
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aik-')); });
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));
const filesUnder = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? filesUnder(path.join(d, e.name)) : [path.join(d, e.name)]));

function setup(opts: { fetchImpl?: any; safe?: any; allow?: boolean } = {}) {
  const handlers: Record<string, Function> = {};
  const ipcMain = { handle: (c: string, f: Function) => (handlers[c] = f) };
  const fetchImpl = opts.fetchImpl ?? vi.fn(async () => new Response('{"ok":true}', { status: 200 }));
  registerAiIpc({ ipcMain, isAppFrame: () => opts.allow !== false, safeStorage: opts.safe ?? fakeSafe(), userDataDir: dir, fetchImpl });
  const call = (c: string, a?: unknown) => handlers[c]({ senderFrame: {} }, a);
  return { handlers, call, fetchImpl };
}

describe('ai key IPC', () => {
  it('exposes a fixed allowlist and no channel that returns a key', () => {
    expect(CHANNELS.sort()).toEqual(['ai:cancel', 'ai:clearKey', 'ai:request', 'ai:saveKey', 'ai:status']);
  });
  it('saves the key encrypted, reports status without it, and clears it', async () => {
    const { call } = setup();
    expect(await call('ai:status', { provider: 'gemini' })).toEqual({ ok: true, data: { connected: false, storage: 'os-keychain' } });
    const saved = await call('ai:saveKey', { provider: 'gemini', key: KEY });
    expect(saved).toEqual({ ok: true, data: { connected: true, storage: 'os-keychain' } });
    expect(JSON.stringify(saved)).not.toContain(KEY);
    const files = filesUnder(dir);
    expect(files).toHaveLength(1);
    expect(fs.readFileSync(files[0]).includes(Buffer.from(KEY))).toBe(false);
    expect((await call('ai:clearKey', { provider: 'gemini' })).data.connected).toBe(false);
    expect(filesUnder(dir)).toEqual([]);
  });
  it('without OS encryption the key is session-only and nothing is written', async () => {
    const { call } = setup({ safe: fakeSafe(false) });
    const r = await call('ai:saveKey', { provider: 'gemini', key: KEY });
    expect(r.data).toMatchObject({ connected: true, storage: 'session-only', warningCode: 'session-only' });
    expect(filesUnder(dir)).toEqual([]);
  });
  it('rejects calls from outside the app frame', async () => {
    const { call, fetchImpl } = setup({ allow: false });
    for (const [c, a] of [['ai:status', { provider: 'gemini' }], ['ai:saveKey', { provider: 'gemini', key: KEY }], ['ai:request', { provider: 'gemini', url: GEMINI_BASE + 'models', method: 'GET', requestId: 'abcdefgh' }]] as const) {
      const r = await call(c, a);
      expect(r.ok, c).toBe(false);
    }
    expect(fetchImpl).not.toHaveBeenCalled();
  });
  it('validates provider names and arguments', async () => {
    const { call } = setup();
    expect((await call('ai:saveKey', { provider: '__proto__', key: KEY })).ok).toBe(false);
    expect((await call('ai:saveKey', { provider: 'gemini', key: 'short' })).ok).toBe(false);
    expect((await call('ai:saveKey', { provider: 'gemini', key: KEY, extra: 1 })).ok).toBe(false);
    expect((await call('ai:status', undefined)).ok).toBe(false);
  });
});

describe('ai:request (authenticated proxy)', () => {
  const ask = (call: Function, over: Record<string, unknown> = {}) => call('ai:request', { provider: 'gemini', url: GEMINI_BASE + 'models/gemini-2.5-flash:generateContent', method: 'POST', body: '{"a":1}', requestId: 'req-00000001', ...over });
  it('adds the stored key as a header in the main process and returns status + body', async () => {
    const { call, fetchImpl } = setup();
    await call('ai:saveKey', { provider: 'gemini', key: KEY });
    const r = await ask(call);
    expect(r).toEqual({ ok: true, data: { status: 200, body: '{"ok":true}' } });
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe(GEMINI_BASE + 'models/gemini-2.5-flash:generateContent');
    expect(init.headers['x-goog-api-key']).toBe(KEY);
    expect(init.method).toBe('POST');
    expect(init.redirect).toBe('error');
  });
  it('refuses to call without a key for gemini', async () => {
    const { call, fetchImpl } = setup();
    const r = await ask(call);
    expect(r.ok).toBe(false);
    expect(r.error.message).toMatch(/key/i);
    expect(fetchImpl).not.toHaveBeenCalled();
  });
  it('only talks to the real Gemini API path, never another host', async () => {
    const { call, fetchImpl } = setup();
    await call('ai:saveKey', { provider: 'gemini', key: KEY });
    for (const url of ['https://evil.example/v1beta/models', 'http://generativelanguage.googleapis.com/v1beta/models', 'https://generativelanguage.googleapis.com.evil.example/v1beta/models', 'https://generativelanguage.googleapis.com/other', 'https://user:pw@generativelanguage.googleapis.com/v1beta/models', GEMINI_BASE + '../../x']) {
      expect((await ask(call, { url })).ok, url).toBe(false);
    }
    expect(fetchImpl).not.toHaveBeenCalled();
  });
  it('openai-compat: https anywhere or http on loopback only; key optional and sent as bearer', async () => {
    const { call, fetchImpl } = setup();
    const o = (over: Record<string, unknown>) => ask(call, { provider: 'openai-compat', baseUrl: 'http://127.0.0.1:11434/v1', url: 'http://127.0.0.1:11434/v1/chat/completions', ...over });
    expect((await o({})).ok).toBe(true);
    expect(fetchImpl.mock.calls[0][1].headers.authorization).toBeUndefined();
    expect((await o({ baseUrl: 'http://192.168.1.5:11434/v1', url: 'http://192.168.1.5:11434/v1/chat/completions' })).ok).toBe(false);
    expect((await o({ baseUrl: 'http://example.com/v1', url: 'http://example.com/v1/chat/completions' })).ok).toBe(false);
    expect((await o({ url: 'http://127.0.0.1:11434/other' })).ok).toBe(false);
    expect((await o({ baseUrl: 'https://api.example.test/v1', url: 'https://api.example.test/v1/chat/completions' })).ok).toBe(true);
    await call('ai:saveKey', { provider: 'openai-compat', key: 'sk-test-0123456789', baseUrl: 'http://127.0.0.1:11434/v1' });
    await o({});
    expect(fetchImpl.mock.calls.at(-1)[1].headers.authorization).toBe('Bearer sk-test-0123456789');
  });
  it('never lets the key come back: it is scrubbed from error bodies and messages', async () => {
    const fetchImpl = vi.fn(async () => new Response(`bad key ${KEY} in request`, { status: 400 }));
    const { call } = setup({ fetchImpl });
    await call('ai:saveKey', { provider: 'gemini', key: KEY });
    const r = await ask(call);
    expect(r.ok).toBe(true);
    expect(JSON.stringify(r)).not.toContain(KEY);
    const boom = setup({ fetchImpl: vi.fn(async () => { throw new Error(`network down for ${KEY}`); }) });
    await boom.call('ai:saveKey', { provider: 'gemini', key: KEY });
    const e = await ask(boom.call);
    expect(e.ok).toBe(false);
    expect(JSON.stringify(e)).not.toContain(KEY);
  });
  it('ignores client-supplied headers, caps body and response size', async () => {
    const big = vi.fn(async () => new Response('x'.repeat(9 * 1024 * 1024), { status: 200 }));
    const { call, fetchImpl } = setup({ fetchImpl: big });
    await call('ai:saveKey', { provider: 'gemini', key: KEY });
    expect((await ask(call, { headers: { authorization: 'x' } })).ok).toBe(false); // unknown argument
    expect((await ask(call, { body: 'x'.repeat(3 * 1024 * 1024) })).ok).toBe(false);
    const r = await ask(call);
    expect(r.ok).toBe(false);
    expect(r.error.message).toMatch(/too large/i);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
  it('ai:cancel aborts an in-flight request', async () => {
    let aborted = false;
    const fetchImpl = vi.fn((_u: string, init: any) => new Promise((_res, rej) => init.signal.addEventListener('abort', () => { aborted = true; rej(new Error('aborted')); })));
    const { call } = setup({ fetchImpl });
    await call('ai:saveKey', { provider: 'gemini', key: KEY });
    const pending = ask(call, { requestId: 'cancel-me-0001' });
    await new Promise((r) => setTimeout(r, 10));
    await call('ai:cancel', { requestId: 'cancel-me-0001' });
    const r = await pending;
    expect(aborted).toBe(true);
    expect(r.ok).toBe(false);
  });
});

describe('token store generalisation', () => {
  it('keeps the GitHub blob name by default and rejects odd blob names', () => {
    const safe = fakeSafe();
    const gh = createTokenStore({ safeStorage: safe, userDataDir: dir });
    gh.save('ghp_exampletoken123');
    expect(fs.readdirSync(dir)).toEqual(['github-token.bin']);
    expect(() => createTokenStore({ safeStorage: safe, userDataDir: dir, blobName: '../x.bin' })).toThrow();
    expect(() => createTokenStore({ safeStorage: safe, userDataDir: dir, blobName: 'a/b.bin' })).toThrow();
  });
  it('AI keys live in their own per-provider files, separate from the GitHub token', async () => {
    const { call } = setup();
    await call('ai:saveKey', { provider: 'gemini', key: KEY });
    await call('ai:saveKey', { provider: 'openai-compat', key: 'sk-test-0123456789', baseUrl: 'https://api.example.test/v1' });
    expect(fs.readdirSync(dir).sort()).toEqual(['ai-key-gemini.bin', 'ai-key-openai-compat.bin']);
  });
  it('the packaged app includes aiIpc.cjs, and main/preload wire it', () => {
    const pkg = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../desktop/package.json'), 'utf8'));
    expect(pkg.build.files).toContain('aiIpc.cjs');
    expect(fs.readFileSync(path.resolve(__dirname, '../../desktop/main.cjs'), 'utf8')).toMatch(/registerAiIpc\(/);
    expect(fs.readFileSync(path.resolve(__dirname, '../../desktop/preload.cjs'), 'utf8')).toMatch(/ai:saveKey/);
  });
});

describe('openai-compat key is bound to the address it was saved for', () => {
  const KEY2 = 'sk-bound-0123456789';
  const o = (call: Function, baseUrl: string) => call('ai:request', { provider: 'openai-compat', baseUrl, url: baseUrl + '/chat/completions', method: 'POST', body: '{}', requestId: 'bind-0000001' });
  it('refuses to save without a base URL, or with a bad one', async () => {
    const { call } = setup();
    expect((await call('ai:saveKey', { provider: 'openai-compat', key: KEY2 })).ok).toBe(false);
    expect((await call('ai:saveKey', { provider: 'openai-compat', key: KEY2, baseUrl: 'http://example.com/v1' })).ok).toBe(false);
  });
  it('sends the key to the saved origin only; another host gets refused and nothing is sent', async () => {
    const { call, fetchImpl } = setup();
    await call('ai:saveKey', { provider: 'openai-compat', key: KEY2, baseUrl: 'https://api.good.test/v1' });
    expect((await o(call, 'https://api.good.test/v1')).ok).toBe(true);
    expect(fetchImpl.mock.calls[0][1].headers.authorization).toBe('Bearer ' + KEY2);
    const bad = await o(call, 'https://evil.test/v1');
    expect(bad.ok).toBe(false);
    expect(bad.error.message).toMatch(/different server/i);
    // the page's own baseUrl is ignored: a lying baseUrl cannot move the key
    const lie = await call('ai:request', { provider: 'openai-compat', baseUrl: 'https://evil.test/v1', url: 'https://evil.test/v1/chat/completions', method: 'POST', body: '{}', requestId: 'bind-0000002' });
    expect(lie.ok).toBe(false);
    // same host, outside the saved path
    expect((await call('ai:request', { provider: 'openai-compat', baseUrl: 'https://api.good.test/v1', url: 'https://api.good.test/admin', method: 'POST', body: '{}', requestId: 'bind-0000003' })).ok).toBe(false);
    expect((await o(call, 'http://api.good.test/v1')).ok).toBe(false);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
  it('the bound key survives a restart and is not readable from disk or replies', async () => {
    const a = setup();
    const saved = await a.call('ai:saveKey', { provider: 'openai-compat', key: KEY2, baseUrl: 'https://api.good.test/v1' });
    expect(JSON.stringify(saved)).not.toContain(KEY2);
    const b = setup();
    expect((await o(b.call, 'https://evil.test/v1')).ok).toBe(false);
    expect((await o(b.call, 'https://api.good.test/v1')).ok).toBe(true);
    for (const f of filesUnder(dir)) expect(fs.readFileSync(f).includes(Buffer.from(KEY2))).toBe(false);
  });
});

describe('hardening pins', () => {
  const { isPrivateHost, MAX_RESPONSE } = req('../../desktop/aiIpc.cjs');
  it('refuses private, link-local and metadata addresses over https, on save', async () => {
    const { call } = setup();
    for (const h of ['169.254.169.254', '10.0.0.5', '192.168.1.1', '172.16.0.1', '[fd00::1]', '[fe80::1]', 'box.local', '0.0.0.0', 'localhost.', '100.64.0.1', '100.127.255.254', 'foo.localhost'])
      expect((await call('ai:saveKey', { provider: 'openai-compat', key: 'sk-test-0123456789', baseUrl: `https://${h}/v1` })).ok, h).toBe(false);
    expect(isPrivateHost('8.8.8.8')).toBe(false);
    expect(isPrivateHost('api.openai.com')).toBe(false);
  });
  it('a loopback key is bound to its port: another port is refused', async () => {
    const { call, fetchImpl } = setup();
    await call('ai:saveKey', { provider: 'openai-compat', key: 'sk-test-0123456789', baseUrl: 'http://127.0.0.1:11434/v1' });
    const r = await call('ai:request', { provider: 'openai-compat', url: 'http://127.0.0.1:9999/v1/chat/completions', method: 'POST', body: '{}', requestId: 'port-00000001' });
    expect(r.ok).toBe(false);
    expect(fetchImpl).not.toHaveBeenCalled();
  });
  it('rejects userinfo and look-alike hosts for Gemini and openai-compat', async () => {
    const { call, fetchImpl } = setup();
    await call('ai:saveKey', { provider: 'gemini', key: KEY });
    for (const url of ['https://generativelanguage.googleapis.com:444/v1beta/models', 'https://generativelanguage.googleapis.com@evil.test/v1beta/models', 'https://generativelanguage.googleapis.com:pw@evil.test/v1beta/models'])
      expect((await call('ai:request', { provider: 'gemini', url, method: 'GET', requestId: 'userinfo-0001' })).ok, url).toBe(false);
    expect((await call('ai:request', { provider: 'openai-compat', baseUrl: 'https://u:p@api.good.test/v1', url: 'https://api.good.test/v1/x', method: 'GET', requestId: 'userinfo-0002' })).ok).toBe(false);
    expect(fetchImpl).not.toHaveBeenCalled();
  });
  it('stops reading a huge streamed reply (no content-length) at the limit', async () => {
    let pulled = 0;
    const body = new ReadableStream({ pull(c) { pulled += 1024 * 1024; c.enqueue(new Uint8Array(1024 * 1024)); if (pulled > 64 * 1024 * 1024) c.close(); } });
    const { call } = setup({ fetchImpl: vi.fn(async () => new Response(body, { status: 200 })) });
    await call('ai:saveKey', { provider: 'gemini', key: KEY });
    const r = await call('ai:request', { provider: 'gemini', url: GEMINI_BASE + 'models', method: 'GET', requestId: 'stream-000001' });
    expect(r.ok).toBe(false);
    expect(r.error.message).toMatch(/too large/i);
    expect(pulled).toBeLessThan(MAX_RESPONSE + 4 * 1024 * 1024);
  });
  it('rejects a declared content-length over the limit before reading', async () => {
    const res = new Response('x', { status: 200, headers: { 'content-length': String(MAX_RESPONSE + 1) } });
    const { call } = setup({ fetchImpl: vi.fn(async () => res) });
    await call('ai:saveKey', { provider: 'gemini', key: KEY });
    expect((await call('ai:request', { provider: 'gemini', url: GEMINI_BASE + 'models', method: 'GET', requestId: 'clen-0000001' })).error.message).toMatch(/too large/i);
  });
});

describe('bound-key storage format', () => {
  it('a legacy blob with no bound address is not saved: status disconnected and no key is sent', async () => {
    const safe = fakeSafe();
    createTokenStore({ safeStorage: safe, userDataDir: dir, blobName: 'ai-key-openai-compat.bin' }).save('sk-legacy-0123456789');
    const handlers: Record<string, Function> = {};
    const fetchImpl = vi.fn(async () => new Response('{}', { status: 200 }));
    registerAiIpc({ ipcMain: { handle: (c: string, f: Function) => (handlers[c] = f) }, isAppFrame: () => true, safeStorage: safe, userDataDir: dir, fetchImpl });
    const call = (c: string, a?: unknown) => handlers[c]({}, a);
    expect((await call('ai:status', { provider: 'openai-compat' })).data.connected).toBe(false);
    await call('ai:request', { provider: 'openai-compat', baseUrl: 'https://api.good.test/v1', url: 'https://api.good.test/v1/x', method: 'GET', requestId: 'legacy-000001' });
    const init = (fetchImpl.mock.calls[0] as any)[1];
    expect(init.headers.authorization).toBeUndefined();
  });
  it('a "|" in the base URL path cannot split the stored value wrongly', async () => {
    const { call, fetchImpl } = setup();
    await call('ai:saveKey', { provider: 'openai-compat', key: 'sk-pipe-0123456789', baseUrl: 'https://api.good.test/a%7Cb/v1' });
    expect((await call('ai:status', { provider: 'openai-compat' })).data.connected).toBe(true);
    const r = await call('ai:request', { provider: 'openai-compat', url: 'https://api.good.test/a%7Cb/v1/chat', method: 'POST', body: '{}', requestId: 'pipe-0000001' });
    expect(r.ok).toBe(true);
    expect(fetchImpl.mock.calls[0][1].headers.authorization).toBe('Bearer sk-pipe-0123456789');
  });
});
