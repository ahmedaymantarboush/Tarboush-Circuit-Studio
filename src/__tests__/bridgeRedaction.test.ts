// @vitest-environment node
// Real Wi-Fi mode, slice 4: seeded secrets in refused headers/errors/queries reach no log, terminal or UI
// (plan rev 3 slice 4). The bridge's surface is refusal-before-print (QA1): a secret smuggled inside a
// refused consent origin is never echoed to the terminal. Anything the desktop main process logs or
// returns goes through desktop/redact.cjs with the token seeded.
import { describe, expect, it, afterEach } from 'vitest';
import * as net from 'node:net';
import * as crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { createBridge, Bridge } from '../bridge/bridge';

const { redact, redactError, scrubPaths, MASK } = createRequire(import.meta.url)('../../desktop/redact.cjs');

const TOKEN = 'a1b2c3d4'.repeat(8); // the 128-bit hex session token shape the CLI prints
const ASSETS = new Map<string, string>([['/', '<html>app</html>'], ['/index.html', '<html>app</html>']]);

function textFrame(text: string): Buffer {
  const payload = Buffer.from(text, 'utf8');
  const mask = crypto.randomBytes(4);
  let header: Buffer;
  if (payload.length < 126) header = Buffer.from([0x81, 0x80 | payload.length]);
  else { header = Buffer.alloc(4); header[0] = 0x81; header[1] = 0x80 | 126; header.writeUInt16BE(payload.length, 2); }
  const masked = Buffer.from(payload);
  for (let i = 0; i < masked.length; i++) masked[i] ^= mask[i % 4];
  return Buffer.concat([header, mask, masked]);
}
async function authedSocket(b: Bridge) {
  const s = net.connect(b.port, '127.0.0.1');
  const frames: any[] = [];
  const waiters: Array<(m: any) => void> = [];
  let buf = Buffer.alloc(0);
  let upgraded = false;
  s.on('data', (d) => {
    buf = Buffer.concat([buf, d]);
    if (!upgraded) {
      const i = buf.indexOf('\r\n\r\n');
      if (i < 0) return;
      upgraded = true;
      buf = buf.subarray(i + 4);
    }
    for (;;) {
      if (buf.length < 2) return;
      const len = buf[1] & 0x7f;
      if (buf.length < 2 + len) return;
      const msg = JSON.parse(buf.subarray(2, 2 + len).toString('utf8'));
      buf = buf.subarray(2 + len);
      const w = waiters.shift();
      if (w) w(msg); else frames.push(msg);
    }
  });
  await new Promise<void>((resolve) => {
    s.on('connect', () => s.write(['GET /ws HTTP/1.1', `Host: 127.0.0.1:${b.port}`, `Origin: http://127.0.0.1:${b.port}`, 'Connection: ' + 'Upgrade', 'Upgrade: websocket', `Sec-WebSocket-Key: ${crypto.randomBytes(16).toString('base64')}`, 'Sec-WebSocket-Version: 13', '', ''].join('\r\n')));
    const t = setInterval(() => { if (upgraded) { clearInterval(t); resolve(); } }, 5);
  });
  const next = () => new Promise<any>((resolve, reject) => { const m = frames.shift(); if (m) resolve(m); else { waiters.push(resolve); setTimeout(() => reject(new Error('queue timeout')), 3000); } });
  s.write(textFrame(JSON.stringify({ type: 'auth', token: TOKEN })));
  await next(); // {type:'authed'}
  return { s, next };
}

let bridges: Bridge[] = [];
afterEach(async () => { for (const b of bridges) await b.close(); bridges = []; });

describe('secrets never reach the terminal or a log', () => {
  it('a token smuggled in a refused consent origin (userinfo, path, query) is never shown to the terminal', async () => {
    let printed: unknown[] = [];
    const b = await createBridge({
      token: TOKEN, assets: ASSETS, alive: 'ok',
      consent: { ask: async (spec) => { printed.push(spec); return 'deny' as const; } },
    });
    bridges.push(b);
    const { s, next } = await authedSocket(b);
    const poisoned = [
      `https://user:${TOKEN}@a.example.com:443/`,
      `https://a.example.com:443/${TOKEN}`,
      `https://a.example.com:443/?key=${TOKEN}`,
    ];
    for (let i = 0; i < poisoned.length; i++) {
      s.write(textFrame(JSON.stringify({ type: 'consent', id: i + 1, origin: poisoned[i], method: 'GET' })));
      expect((await next()).decision).toBe('blocked');
    }
    expect(printed).toEqual([]); // validation happens BEFORE anything reaches the terminal (QA1)
    s.destroy();
  });
  it('redact removes a seeded session token from a log line, a query and an Authorization header', () => {
    expect(redact(`upgrade refused, header echoed ${TOKEN}`, [TOKEN])).not.toContain(TOKEN);
    expect(redact(`GET https://a.example.com/x?key=${TOKEN} 401`, [TOKEN])).not.toContain(TOKEN);
    expect(redact(`Authorization: Bearer ${TOKEN}`, [])).not.toContain(TOKEN); // shape, even unseeded
  });
  it('redactError returns message and code only - no stack, no cause, no headers - with the token scrubbed', () => {
    const err: any = new Error(`dial failed for token ${TOKEN}`);
    err.code = 'ECONNRESET';
    err.cause = new Error(`inner ${TOKEN}`);
    err.stack = `Error: dial failed for token ${TOKEN}\n    at secret.js:1`;
    const out = redactError(err, [TOKEN]);
    expect(Object.keys(out).sort()).toEqual(['code', 'message']);
    expect(JSON.stringify(out)).not.toContain(TOKEN);
    expect(out.code).toBe('ECONNRESET');
  });
  it('a refused-path log line loses both the absolute path and the seeded token', () => {
    const line = `open /home/ahmed/project/.env failed: ${TOKEN} refused`;
    const out = scrubPaths(redact(line, [TOKEN]));
    expect(out).not.toContain(TOKEN);
    expect(out).not.toContain('/home/ahmed');
    expect(out).toContain('<path>');
  });
  it('MASK is the only placeholder, so a UI grepping for it can style every scrub', () => {
    expect(redact(TOKEN, [TOKEN])).toBe(MASK);
  });
});
