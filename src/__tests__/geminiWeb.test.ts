// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { createStudioApi } from '../../server/api.mjs';
import { buildRequest, extractReply, parseCapture } from '../../server/geminiWeb.mjs';
import { parseReply } from '../services/ai/gemini';
import { runTurn } from '../services/ai/agent';
import { DEFAULT_AI_SETTINGS } from '../services/ai/settings';

/** A synthetic "Copy as fetch" capture with FAKE tokens, same structure as a real Gemini web RPC. */
const URL_ = 'https://gemini.google.com/_/BardChatUi/data/batchexecute?rpcids=q4uTj&bl=boq_x&f.sid=1&hl=en&_reqid=17801244&rt=c';
function makeCapture(host = URL_) {
  const payload = { contents: [{ role: 'user', parts: [{ text: 'hi' }] }], systemInstruction: { parts: [{ text: 'old persona' }] }, tools: [{ google_search: {} }] };
  const inner = [null, JSON.stringify(payload), 1];
  const frame = [[['q4uTj', JSON.stringify(inner), null, 'generic']]];
  const body = `f.req=${encodeURIComponent(JSON.stringify(frame))}&at=FAKE-TOKEN%3A123&`;
  return `fetch(${JSON.stringify(host)}, ${JSON.stringify({
    headers: { 'content-type': 'application/x-www-form-urlencoded;charset=utf-8', 'x-same-domain': '1' },
    referrer: 'https://gemini.google.com/', body, method: 'POST', mode: 'cors', credentials: 'omit',
  })});`;
}

const wrb = (text: string) => `)]}'\n\n99\n${JSON.stringify([['wrb.fr', 'q4uTj', JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] }), null]])}\n`;

let tmp = '';
let server: http.Server;
let base = '';
const seen: Array<{ url: string; init: any }> = [];
let respond: () => Response = () => new Response(wrb('{"message":"ok"}'));

async function call(method: string, p: string, body?: unknown) {
  const r = await fetch(base + '/__studio' + p, { method, headers: { 'content-type': 'application/json', 'x-studio-request': '1' }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, json: (await r.json()) as any };
}

beforeAll(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gweb-'));
  const api = createStudioApi({
    root: tmp, projectsDir: path.join(tmp, 'Projects'), dataDir: path.join(tmp, '.studio'),
    webRetries: 0,
    webFetchImpl: (async (url: string, init: any) => { seen.push({ url, init }); return respond(); }) as unknown as typeof fetch,
  });
  server = http.createServer((req, res) => api(req, res, () => { res.statusCode = 404; res.end(); }));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => { server.close(); fs.rmSync(tmp, { recursive: true, force: true }); });

describe('Gemini web-session fallback (server)', () => {
  it('is unconfigured by default and refuses to generate', async () => {
    expect((await call('GET', '/ai/web/status')).json.configured).toBe(false);
    const r = await call('POST', '/ai/web/generate', { contents: [{ role: 'user', parts: [{ text: 'hi' }] }] });
    expect(r.status).toBe(400);
    expect(r.json.error).toMatch(/No Gemini web session/);
  });

  it('only accepts a well-formed capture of gemini.google.com', async () => {
    expect((await call('POST', '/ai/web/config', { capture: 'curl https://example.com' })).status).toBe(400);
    expect((await call('POST', '/ai/web/config', { capture: makeCapture('https://evil.example.com/x?a=1') })).json.error).toMatch(/gemini\.google\.com/);
    expect((await call('POST', '/ai/web/config', { capture: makeCapture('http://gemini.google.com/x') })).status).toBe(400);
    expect(fs.existsSync(path.join(tmp, '.studio', 'gemini-web-capture.txt'))).toBe(false);
  });

  it('stores the session privately and replays it with OUR conversation, keeping tokens and headers', async () => {
    expect((await call('POST', '/ai/web/config', { capture: makeCapture() })).json.configured).toBe(true);
    const file = path.join(tmp, '.studio', 'gemini-web-capture.txt');
    expect(fs.statSync(file).mode & 0o077).toBe(0); // owner-only

    respond = () => new Response(wrb('{"message":"pong","operations":[]}'));
    const out = await call('POST', '/ai/web/generate', {
      systemInstruction: 'You are the studio engineer.',
      contents: [{ role: 'user', parts: [{ text: 'blink an LED' }] }],
    });
    expect(out.json.text).toBe('{"message":"pong","operations":[]}');

    const sent = seen.at(-1)!;
    expect(new URL(sent.url).hostname).toBe('gemini.google.com');
    expect(sent.init.headers['x-same-domain']).toBe('1');
    expect(sent.init.headers.Origin).toBe('https://gemini.google.com');
    expect(Number(new URL(sent.url).searchParams.get('_reqid'))).toBeGreaterThan(17801244);
    const form = new URLSearchParams(sent.init.body);
    expect(form.get('at')).toBe('FAKE-TOKEN:123'); // session token preserved verbatim
    const frame = JSON.parse(form.get('f.req')!);
    const payload = JSON.parse(JSON.parse(frame[0][0][1])[1]);
    expect(payload.contents).toEqual([{ role: 'user', parts: [{ text: 'blink an LED' }] }]);
    expect(payload.systemInstruction.parts[0].text).toBe('You are the studio engineer.');
    expect(payload.tools).toBeUndefined(); // no search grounding: we need plain JSON output
  });

  it('turns auth failures and sign-in pages into actionable errors', async () => {
    respond = () => new Response('forbidden', { status: 403 });
    const a = await call('POST', '/ai/web/generate', { contents: [{ role: 'user', parts: [{ text: 'x' }] }] });
    expect(a.json.error).toMatch(/expired or was rejected/);
    respond = () => new Response('<html>Sign in - accounts.google.com</html>');
    const b = await call('POST', '/ai/web/generate', { contents: [{ role: 'user', parts: [{ text: 'x' }] }] });
    expect(b.json.error).toMatch(/sign-in/i);
    respond = () => new Response(wrb('x'));
  });

  it('validates the conversation shape and can remove the session', async () => {
    expect((await call('POST', '/ai/web/generate', { contents: [{ role: 'system', parts: [] }] })).status).toBe(400);
    expect((await call('POST', '/ai/web/config', { capture: null })).json.configured).toBe(false);
    expect(fs.existsSync(path.join(tmp, '.studio', 'gemini-web-capture.txt'))).toBe(false);
  });
});

describe('web RPC helpers', () => {
  it('parseCapture/buildRequest round-trip', () => {
    const cap = parseCapture(makeCapture());
    expect(cap.payload.contents[0].parts[0].text).toBe('hi');
    const { url, init } = buildRequest(cap, [{ role: 'user', parts: [{ text: 'a' }] }], 'sys', 0);
    expect(url).toContain('gemini.google.com');
    expect(init.body).toContain('at=FAKE-TOKEN%3A123');
  });

  it('extracts the model text from nested batchexecute frames', () => {
    expect(extractReply(wrb('hello'))).toBe('hello');
    expect(() => extractReply('{}')).toThrow(/not recognised/);
  });
});

describe('reply parsing without a response schema', () => {
  it('accepts bare JSON, fenced JSON and JSON surrounded by prose (with braces inside strings)', () => {
    expect(parseReply('{"message":"a"}').message).toBe('a');
    expect(parseReply('```json\n{"message":"b","requestFiles":["x/y"]}\n```').requestFiles).toEqual(['x/y']);
    const r = parseReply('Sure! Here you go:\n{"message":"c } tricky","operations":[{"type":"delete_file","path":"u/a.c"}]}\nHope that helps.');
    expect(r.message).toBe('c } tricky');
    expect(r.operations).toHaveLength(1);
    expect(parseReply('just words').message).toBe('just words');
  });
});

describe('agent transport selection', () => {
  it('without an API key it uses the local web-session route and appends the JSON contract', async () => {
    const calls: any[] = [];
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async (url: string, init: any) => {
      calls.push({ url: String(url), body: JSON.parse(init.body) });
      return new Response(JSON.stringify({ text: '{"message":"from web session"}' }), { status: 200 });
    }) as unknown as typeof fetch;
    try {
      const r = await runTurn({
        settings: { ...DEFAULT_AI_SETTINGS, apiKey: '' },
        project: { format: 'tarboush-project', version: 1, exportedAt: '', name: 'p', boards: [], fileGroups: {}, components: [], wires: [], activeBoardId: '' },
        history: [], userText: 'hello',
      });
      expect(r.message).toBe('from web session');
      expect(calls[0].url).toContain('/__studio/ai/web/generate');
      expect(calls[0].body.systemInstruction).toContain('OUTPUT CONTRACT');
      expect(calls[0].body.contents.at(-1).parts[0].text).toContain('USER REQUEST:\nhello');
    } finally {
      globalThis.fetch = realFetch;
    }
  });
});
