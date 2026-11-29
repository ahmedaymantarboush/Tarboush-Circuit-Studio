// @vitest-environment node
// Real Wi-Fi mode, slice 3: real transport. Plan rev 3 section 4 + slice 3 test list.
// TLS trust is tested with REAL TLS servers and REAL handshakes; redirect/decode/abort drive a local
// server through the injected dial seam (the engine refuses private IPs by design, so fixtures inject
// at the seam - never by weakening the engine). Env-proof child: NODE_EXTRA_CA_CERTS, system-CA flags
// and NODE_TLS_REJECT_UNAUTHORIZED=0 must not add trust or disable verification.
import { describe, expect, it, beforeAll, afterAll, vi } from 'vitest';

// Every gunzip the transport creates lands here (node:zlib's namespace is frozen, so spying needs a mock).
const gunzipInstances = vi.hoisted(() => ({ list: [] as { destroyed: boolean }[] }));
vi.mock('node:zlib', async (importOriginal) => {
  const z = await importOriginal<typeof import('node:zlib')>();
  return { ...z, createGunzip: (options?: zlib.ZlibOptions) => { const d = z.createGunzip(options); gunzipInstances.list.push(d); return d; } };
});
import * as net from 'node:net';
import * as tls from 'node:tls';
import * as http from 'node:http';
import * as zlib from 'node:zlib';
import * as fs from 'node:fs';
import * as cp from 'node:child_process';
import * as crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import { createBridgeSecureContext, dialOptions, requestOnce, realFetch, assertPinnedNode } from '../bridge/transport';
import type { OriginGrant } from '../simulation/realmode/netPolicy';

const DIR = '/tmp/bridge-tls-fixtures';
const grantsFor = (...hosts: string[]): OriginGrant[] =>
  hosts.map((h) => ({ origin: { scheme: 'https' as const, host: h, port: 443 }, methods: new Set(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'] as const) }));

beforeAll(() => {
  fs.rmSync(DIR, { recursive: true, force: true });
  fs.mkdirSync(DIR, { recursive: true });
  const sh = (cmd: string) => cp.execSync(cmd, { stdio: 'pipe' });
  // "attacker" CA and a server certificate it signs (never trusted by the bridge context)
  sh(`openssl req -x509 -newkey rsa:2048 -keyout ${DIR}/evil-ca.key -out ${DIR}/evil-ca.pem -days 2 -nodes -subj /CN=evil-ca`);
  sh(`openssl req -newkey rsa:2048 -keyout ${DIR}/evil.key -out ${DIR}/evil.csr -nodes -subj /CN=a.example.com`);
  sh(`openssl x509 -req -in ${DIR}/evil.csr -CA ${DIR}/evil-ca.pem -CAkey ${DIR}/evil-ca.key -CAcreateserial -out ${DIR}/evil.pem -days 2`);
  // a CA the TEST trusts, with a SAN cert for a.example.com (production-dial fixture, QA2)
  sh(`openssl req -x509 -newkey rsa:2048 -keyout ${DIR}/test-ca.key -out ${DIR}/test-ca.pem -days 2 -nodes -subj /CN=test-ca`);
  sh(`openssl req -newkey rsa:2048 -keyout ${DIR}/good.key -out ${DIR}/good.csr -nodes -subj /CN=a.example.com`);
  fs.writeFileSync(`${DIR}/ext.cnf`, 'subjectAltName=DNS:a.example.com');
  sh(`openssl x509 -req -in ${DIR}/good.csr -CA ${DIR}/test-ca.pem -CAkey ${DIR}/test-ca.key -CAcreateserial -out ${DIR}/good.pem -days 2 -extfile ${DIR}/ext.cnf`);
});

function tlsServer(cert: string, key: string, handler: (socket: tls.TLSSocket) => void) {
  const srv = tls.createServer({ cert: fs.readFileSync(cert), key: fs.readFileSync(key) }, handler);
  return new Promise<tls.Server>((resolve) => srv.listen(0, '127.0.0.1', () => resolve(srv)));
}

describe('TLS trust (real handshakes)', () => {
  it('the bridge SecureContext refuses a certificate from an untrusted CA', async () => {
    const srv = await tlsServer(`${DIR}/evil.pem`, `${DIR}/evil.key`, (s) => s.end('HTTP/1.1 200 OK\r\nContent-Length: 0\r\n\r\n'));
    const port = (srv.address() as net.AddressInfo).port;
    const result = await new Promise<string>((resolve) => {
      const s = tls.connect({
        socket: net.connect(port, '127.0.0.1'),
        servername: 'a.example.com',
        secureContext: createBridgeSecureContext(),
        rejectUnauthorized: true,
        minVersion: 'TLSv1.2',
      });
      s.on('secureConnect', () => resolve('CONNECTED'));
      s.on('error', (e) => resolve('ERR:' + e.message));
    });
    expect(result).toMatch(/^ERR:/);
    expect(result).not.toBe('CONNECTED');
    srv.close();
  });

  it('env-proof child: NODE_EXTRA_CA_CERTS, system-CA flags and NODE_TLS_REJECT_UNAUTHORIZED=0 add no trust and disable nothing', async () => {
    // The TLS fixture server runs in its OWN child process: spawnSync blocks the parent's event
    // loop, so a server hosted here could never answer the handshake and every child would hang.
    const srvSrc = `
      const tls = require('node:tls'); const fs = require('node:fs');
      const srv = tls.createServer({ cert: fs.readFileSync('${DIR}/evil.pem'), key: fs.readFileSync('${DIR}/evil.key') },
        (s) => s.end('HTTP/1.1 200 OK\\r\\nContent-Length: 0\\r\\n\\r\\n'));
      srv.listen(0, '127.0.0.1', () => console.log(srv.address().port));
    `;
    fs.writeFileSync(`${DIR}/server-child.cjs`, srvSrc);
    const srvChild = cp.spawn(process.execPath, [`${DIR}/server-child.cjs`], { stdio: ['ignore', 'pipe', 'inherit'] });
    const port = await new Promise<number>((resolve, reject) => {
      let buf = '';
      srvChild.stdout.on('data', (d) => { buf += d; const n = parseInt(buf, 10); if (n > 0) resolve(n); });
      srvChild.on('exit', (c) => reject(new Error('server child exited early rc=' + c)));
      setTimeout(() => reject(new Error('server child never listened')), 10000);
    });
    try {
      const childSrc = `
        const tls = require('node:tls'); const net = require('node:net');
        const ctx = tls.createSecureContext({ ca: tls.rootCertificates });
        const s = tls.connect({ socket: net.connect(${port}, '127.0.0.1'), servername: 'a.example.com', secureContext: ctx, rejectUnauthorized: true, minVersion: 'TLSv1.2' });
        s.on('secureConnect', () => { console.log('CONNECTED'); process.exit(0); });
        s.on('error', () => { console.log('REFUSED'); process.exit(1); });
      `;
      fs.writeFileSync(`${DIR}/child.cjs`, childSrc);
      for (const env of [
        { NODE_EXTRA_CA_CERTS: `${DIR}/evil-ca.pem` },
        { NODE_TLS_REJECT_UNAUTHORIZED: '0' },
        { NODE_EXTRA_CA_CERTS: `${DIR}/evil-ca.pem`, NODE_TLS_REJECT_UNAUTHORIZED: '0', NODE_OPTIONS: '--use-system-ca' },
      ]) {
        const r = cp.spawnSync(process.execPath, [`${DIR}/child.cjs`], { env: { ...process.env, ...env }, encoding: 'utf8', timeout: 20000 }); // timeout: a regression must fail, not hang the suite
        expect(r.error, JSON.stringify(env)).toBeUndefined();
        expect(r.stdout.trim(), JSON.stringify(env)).toBe('REFUSED');
        expect(r.status, JSON.stringify(env)).toBe(1);
      }
      // Control: explicitly trusting the CA DOES connect, proving the fixture is sound.
      const ctl = cp.spawnSync(process.execPath, ['-e', childSrc.replace('tls.rootCertificates', `require('node:fs').readFileSync('${DIR}/evil-ca.pem')`)], { encoding: 'utf8', timeout: 20000 });
      expect(ctl.error).toBeUndefined();
      expect(ctl.stdout.trim()).toBe('CONNECTED');
    } finally {
      srvChild.kill();
    }
  });

  it('pinned Node check accepts v22 and refuses anything else', () => {
    expect(() => assertPinnedNode('v22.23.5')).not.toThrow();
    expect(() => assertPinnedNode(process.version)).not.toThrow();
    expect(() => assertPinnedNode('v20.11.0')).toThrow(/pinned Node 22/);
    expect(() => assertPinnedNode('v24.0.0')).toThrow(/pinned Node 22/);
  });
});

// ---- redirect chain / decode caps / abort, over a local server via the injected dial seam ----

const PUBLIC_IP = '93.184.216.34'; // passes engine validation; the dial seam ignores it and stays local

function plainServer(handler: http.RequestListener) {
  const srv = http.createServer(handler);
  return new Promise<http.Server>((resolve) => srv.listen(0, '127.0.0.1', () => resolve(srv)));
}

function seamFor(port: number) {
  return {
    resolve: async () => [PUBLIC_IP],
    dial: async () => net.connect(port, '127.0.0.1'), // plain socket standing in for the TLS pipe
  };
}

describe('redirect chain via the engine', () => {
  it('follows a granted chain: 302 turns a POST into a GET, and so does 303 (fetch semantics, engine redirectPlan)', async () => {
    const seen: string[] = [];
    const srv = await plainServer((req, res) => {
      seen.push(`${req.method} ${req.url}`);
      if (req.url === '/start') { res.writeHead(302, { location: '/two' }).end(); return; }
      if (req.url === '/two') { res.writeHead(303, { location: 'https://b.example.com/final' }).end(); return; }
      res.writeHead(200, { 'content-length': 2 }).end('ok');
    });
    const port = (srv.address() as net.AddressInfo).port;
    const r = await realFetch('https://a.example.com/start', 'POST', { grants: grantsFor('a.example.com', 'b.example.com'), ...seamFor(port) });
    expect(r).toMatchObject({ ok: true, status: 200 });
    if (r.ok) expect(r.body.toString()).toBe('ok');
    expect(seen).toEqual(['POST /start', 'GET /two', 'GET /final']); // 301/302 POST->GET and 303 non-HEAD->GET: fetch semantics, pinned by the engine's redirectPlan
    srv.close();
  });
  it('refuses a 4th redirect and a redirect to an ungranted origin', async () => {
    const srv = await plainServer((_req, res) => res.writeHead(302, { location: '/loop' }).end());
    const port = (srv.address() as net.AddressInfo).port;
    const loop = await realFetch('https://a.example.com/loop', 'GET', { grants: grantsFor('a.example.com'), ...seamFor(port) });
    expect(loop).toMatchObject({ ok: false, code: 'blocked', reason: 'too many redirects' });
    srv.close();
    const srv2 = await plainServer((_req, res) => res.writeHead(302, { location: 'https://evil.example.com/x' }).end());
    const port2 = (srv2.address() as net.AddressInfo).port;
    const denied = await realFetch('https://a.example.com/x', 'GET', { grants: grantsFor('a.example.com'), ...seamFor(port2) });
    expect(denied).toMatchObject({ ok: false, code: 'blocked' });
    expect((denied as { reason: string }).reason).toContain('no grant');
    srv2.close();
  });
});

describe('response decode caps', () => {
  it('decodes a gzip body within caps', async () => {
    const gz = zlib.gzipSync('hello real world');
    const srv = await plainServer((_req, res) => res.writeHead(200, { 'content-encoding': 'gzip' }).end(gz));
    const port = (srv.address() as net.AddressInfo).port;
    const r = await requestOnce('https://a.example.com/g', 'GET', { grants: grantsFor('a.example.com'), ...seamFor(port) });
    expect(r).toMatchObject({ ok: true, status: 200 });
    if (r.ok) expect(r.body.toString()).toBe('hello real world');
    srv.close();
  });
  it('aborts when wire bytes pass the 1 MiB cap', async () => {
    const srv = await plainServer((_req, res) => { res.writeHead(200); res.write(crypto.randomBytes(700000)); res.write(crypto.randomBytes(700000)); res.end(); });
    const port = (srv.address() as net.AddressInfo).port;
    const r = await requestOnce('https://a.example.com/big', 'GET', { grants: grantsFor('a.example.com'), ...seamFor(port) });
    expect(r).toMatchObject({ ok: false, code: 'blocked' });
    expect((r as { reason: string }).reason).toContain('1 MiB');
    srv.close();
  });
  it('aborts a decompression bomb on the decoded cap', async () => {
    const gz = zlib.gzipSync(Buffer.alloc(3 * 1024 * 1024)); // 3 MiB of zeros: tiny on the wire
    const srv = await plainServer((_req, res) => res.writeHead(200, { 'content-encoding': 'gzip' }).end(gz));
    const port = (srv.address() as net.AddressInfo).port;
    const r = await requestOnce('https://a.example.com/bomb', 'GET', { grants: grantsFor('a.example.com'), ...seamFor(port) });
    expect(r).toMatchObject({ ok: false, code: 'blocked' });
    expect((r as { reason: string }).reason).toMatch(/cap|ratio/);
    srv.close();
  });
  it('blocks a small-wire bomb on the ratio cap alone (decoded under the absolute cap)', async () => {
    const gz = zlib.gzipSync(Buffer.alloc(200 * 1024)); // 200 KiB of zeros: ~200 B on the wire, under the 1 MiB absolute cap
    const srv = await plainServer((_req, res) => res.writeHead(200, { 'content-encoding': 'gzip' }).end(gz));
    const port = (srv.address() as net.AddressInfo).port;
    const r = await requestOnce('https://a.example.com/ratio', 'GET', { grants: grantsFor('a.example.com'), ...seamFor(port) });
    expect(r).toMatchObject({ ok: false, code: 'blocked' });
    expect((r as { reason: string }).reason).toContain('ratio'); // pinned REASON: the 32:1 ratio, not the absolute cap
    srv.close();
  });
  it('refuses an unexpected content-encoding and a declared length over cap', async () => {
    const srv = await plainServer((_req, res) => res.writeHead(200, { 'content-encoding': 'zstd' }).end('x'));
    const port = (srv.address() as net.AddressInfo).port;
    const r = await requestOnce('https://a.example.com/z', 'GET', { grants: grantsFor('a.example.com'), ...seamFor(port) });
    expect(r).toMatchObject({ ok: false, code: 'blocked', reason: 'unexpected content-encoding' });
    srv.close();
    const srv2 = await plainServer((_req, res) => res.writeHead(200, { 'content-length': String(2 * 1024 * 1024) }).end('x'));
    const port2 = (srv2.address() as net.AddressInfo).port;
    const r2 = await requestOnce('https://a.example.com/d', 'GET', { grants: grantsFor('a.example.com'), ...seamFor(port2) });
    expect(r2).toMatchObject({ ok: false, code: 'blocked' });
    expect((r2 as { reason: string }).reason).toContain('responseBytes');
    srv2.close();
  });
});

describe('chunked transfer framing', () => {
  it('decodes a chunked body split across writes (framing never reaches the decoder)', async () => {
    const srv = await plainServer((_req, res) => {
      res.writeHead(200, { 'content-type': 'text/plain' }); // no content-length: Node frames it chunked
      res.write('hello ');
      setTimeout(() => { res.write('chunked '); setTimeout(() => res.end('world'), 20); }, 20);
    });
    const port = (srv.address() as net.AddressInfo).port;
    const r = await requestOnce('https://a.example.com/c', 'GET', { grants: grantsFor('a.example.com'), ...seamFor(port) });
    expect(r).toMatchObject({ ok: true, status: 200 });
    if (r.ok) expect(r.body.toString()).toBe('hello chunked world');
    srv.close();
  });
  it('refuses a response carrying both content-length and transfer-encoding (smuggling ambiguity)', async () => {
    const srv = net.createServer((s) => {
      s.on('error', () => { /* expected reset in negative tests */ });
      s.on('data', () => s.end('HTTP/1.1 200 OK\r\ncontent-length: 4\r\ntransfer-encoding: chunked\r\n\r\n4\r\nbody\r\n0\r\n\r\n'));
    });
    await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
    const port = (srv.address() as net.AddressInfo).port;
    const r = await requestOnce('https://a.example.com/x', 'GET', { grants: grantsFor('a.example.com'), ...seamFor(port) });
    expect(r).toMatchObject({ ok: false, code: 'blocked' });
    expect((r as { reason: string }).reason).toContain('content-length');
    srv.close();
  });
  it('refuses a non-chunked transfer-encoding and a malformed chunk size', async () => {
    const srv = await plainServer((_req, res) => res.writeHead(200, { 'transfer-encoding': 'identity' }).end('x'));
    const port = (srv.address() as net.AddressInfo).port;
    const r = await requestOnce('https://a.example.com/te', 'GET', { grants: grantsFor('a.example.com'), ...seamFor(port) });
    expect(r).toMatchObject({ ok: false, code: 'blocked' });
    expect((r as { reason: string }).reason).toContain('transfer-encoding');
    srv.close();
    const srv2 = net.createServer((s) => { s.on('error', () => { /* expected reset in negative tests */ }); s.on('data', () => s.end('HTTP/1.1 200 OK\r\ntransfer-encoding: chunked\r\n\r\nZZ\r\nbody\r\n0\r\n\r\n')); });
    await new Promise<void>((r) => srv2.listen(0, '127.0.0.1', r));
    const port2 = (srv2.address() as net.AddressInfo).port;
    const r2 = await requestOnce('https://a.example.com/bad', 'GET', { grants: grantsFor('a.example.com'), ...seamFor(port2) });
    expect(r2).toMatchObject({ ok: false, code: 'blocked' });
    expect((r2 as { reason: string }).reason).toContain('malformed chunk size'); // pinned REASON: not the downstream CRLF check
    srv2.close();
  });
  it('blocks a chunk missing its trailing CRLF', async () => {
    const srv = net.createServer((s) => { s.on('error', () => { /* expected reset in negative tests */ }); s.on('data', () => s.end('HTTP/1.1 200 OK\r\ntransfer-encoding: chunked\r\n\r\n4\r\nbodyXX0\r\n\r\n')); });
    await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
    const port = (srv.address() as net.AddressInfo).port;
    const r = await requestOnce('https://a.example.com/crlf', 'GET', { grants: grantsFor('a.example.com'), ...seamFor(port) });
    expect(r).toMatchObject({ ok: false, code: 'blocked' });
    expect((r as { reason: string }).reason).toContain('CRLF');
    srv.close();
  });
  it('a server that closes mid-chunk is an early close, not a success', async () => {
    const srv = net.createServer((s) => { s.on('error', () => { /* expected reset in negative tests */ }); s.on('data', () => s.end('HTTP/1.1 200 OK\r\ntransfer-encoding: chunked\r\n\r\n5\r\nhel')); }); // declares 5, sends 3, closes
    await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
    const port = (srv.address() as net.AddressInfo).port;
    const r = await requestOnce('https://a.example.com/trunc', 'GET', { grants: grantsFor('a.example.com'), ...seamFor(port) });
    expect(r.ok).toBe(false);
    expect((r as { code: string }).code).not.toBe('blocked' as never); // no-network early close
    srv.close();
  });
});

describe('response head parsing', () => {
  it('blocks a response header block over the 16 KiB cap instead of throwing', async () => {
    const big = 'x'.repeat(20 * 1024);
    const srv = await plainServer((_req, res) => res.writeHead(200, { 'x-pad': big }).end('ok'));
    const port = (srv.address() as net.AddressInfo).port;
    const r = await requestOnce('https://a.example.com/h', 'GET', { grants: grantsFor('a.example.com'), ...seamFor(port) });
    expect(r).toMatchObject({ ok: false, code: 'blocked' });
    expect((r as { reason: string }).reason).toContain('16 KiB');
    srv.close();
  });
  it('blocks a malformed status line instead of throwing', async () => {
    const srv = net.createServer((s) => { s.on('error', () => { /* expected reset in negative tests */ }); s.on('data', () => s.end('GARBAGE NOT HTTP\r\n\r\n')); });
    await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
    const port = (srv.address() as net.AddressInfo).port;
    const r = await requestOnce('https://a.example.com/m', 'GET', { grants: grantsFor('a.example.com'), ...seamFor(port) });
    expect(r).toMatchObject({ ok: false, code: 'blocked' });
    expect((r as { reason: string }).reason).toContain('malformed');
    srv.close();
  });
});

describe('production dial options (QA2)', () => {
  const dialCheck = (servername: string, port: number, ctx: tls.SecureContext) =>
    new Promise<string>((resolve) => {
      const s = tls.connect(dialOptions('127.0.0.1', port, servername, ctx));
      s.on('secureConnect', () => { s.end(); resolve('connected'); });
      s.on('error', () => resolve('refused'));
    });
  it('untrusted refuses, trusted connects, CN/SAN mismatch refuses', async () => {
    const good = await tlsServer(`${DIR}/good.pem`, `${DIR}/good.key`, (s) => s.end('hi'));
    const port = (good.address() as net.AddressInfo).port;
    const trustedCtx = tls.createSecureContext({ ca: fs.readFileSync(`${DIR}/test-ca.pem`) });
    expect(await dialCheck('a.example.com', port, createBridgeSecureContext())).toBe('refused'); // bundled roots do not trust test-ca
    expect(await dialCheck('a.example.com', port, trustedCtx)).toBe('connected');
    expect(await dialCheck('b.other.com', port, trustedCtx)).toBe('refused'); // identity mismatch, chain trusted
    good.close();
  });
  it('pins verification on: rejectUnauthorized, servername and secureContext are always set', () => {
    const o = dialOptions('93.184.216.34', 443, 'a.example.com', createBridgeSecureContext());
    expect(o.rejectUnauthorized).toBe(true);
    expect(o.servername).toBe('a.example.com');
    expect(o.secureContext).toBeDefined();
    expect(o.minVersion).toBe('TLSv1.2');
    expect(o.host).toBe('93.184.216.34'); // TCP to the engine-validated IP, not the hostname
  });
  it('an IP-literal servername sends no SNI but still checks identity against the IP', () => {
    const o = dialOptions('2606:4700:4700::1111', 443, '2606:4700:4700::1111', createBridgeSecureContext());
    expect(o.servername).toBeUndefined(); // SNI is a hostname; IP literals must not set it (Node rules)
    expect(typeof o.checkServerIdentity).toBe('function'); // identity still verified against the IP
  });
});

describe('first-request grant and URL hygiene (QA1)', () => {
  it('refuses the FIRST request when its origin+method has no grant', async () => {
    let hit = false;
    const srv = await plainServer((_req, res) => { hit = true; res.end('ok'); });
    const port = (srv.address() as net.AddressInfo).port;
    const r = await realFetch('https://a.example.com/x', 'GET', { grants: [], ...seamFor(port) });
    expect(r).toMatchObject({ ok: false, code: 'blocked' });
    expect((r as { reason: string }).reason).toContain('no grant');
    expect(hit).toBe(false); // fail closed: nothing went on the wire
    srv.close();
  });
  it('never sends a fragment on the wire', async () => {
    let line = '';
    const srv = net.createServer((s) => { s.on('error', () => { /* expected reset in negative tests */ }); s.on('data', (d) => { if (!line) { line = d.toString('latin1').split('\r\n')[0]; s.end('HTTP/1.1 200 OK\r\ncontent-length: 2\r\n\r\nok'); } }); });
    await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
    const port = (srv.address() as net.AddressInfo).port;
    const r = await requestOnce('https://a.example.com/x#secret-frag', 'GET', { grants: grantsFor('a.example.com'), ...seamFor(port) });
    expect(r).toMatchObject({ ok: true });
    expect(line).toBe('GET /x HTTP/1.1');
    srv.close();
  });
  it('dials an IPv6 literal with the brackets stripped from the servername', async () => {
    const srv = await plainServer((_req, res) => res.end('ok'));
    const port = (srv.address() as net.AddressInfo).port;
    let seen: string | null = null;
    const r = await requestOnce('https://[2606:4700:4700::1111]/v6', 'GET', {
      grants: grantsFor('[2606:4700:4700::1111]'),
      resolve: async () => ['2606:4700:4700::1111'],
      dial: async (t) => { seen = t.servername; return net.connect(port, '127.0.0.1'); },
    });
    expect(r).toMatchObject({ ok: true });
    expect(seen).toBe('2606:4700:4700::1111');
    srv.close();
  });
});

describe('content-length discipline (QA1)', () => {
  const rawServer = async (reply: string) => {
    const srv = net.createServer((s) => { s.on('error', () => { /* client-side destroy is expected in negative tests */ }); s.on('data', () => s.end(reply)); });
    await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
    return srv;
  };
  const get = (port: number, path = '/cl') => requestOnce(`https://a.example.com${path}`, 'GET', { grants: grantsFor('a.example.com'), ...seamFor(port) });
  it('a body shorter than content-length is an early close, not a success', async () => {
    const srv = await rawServer('HTTP/1.1 200 OK\r\ncontent-length: 100\r\n\r\n0123456789'); // 10 of 100, then FIN
    const port = (srv.address() as net.AddressInfo).port;
    const r = await get(port);
    expect(r).toMatchObject({ ok: false, code: 'no-network' });
    srv.close();
  });
  it('a body past content-length is blocked', async () => {
    const srv = await rawServer('HTTP/1.1 200 OK\r\ncontent-length: 3\r\n\r\n0123456789');
    const port = (srv.address() as net.AddressInfo).port;
    const r = await get(port);
    expect(r).toMatchObject({ ok: false, code: 'blocked' });
    expect((r as { reason: string }).reason).toContain('content-length');
    srv.close();
  });
  it('duplicate content-length headers are refused', async () => {
    const srv = await rawServer('HTTP/1.1 200 OK\r\ncontent-length: 2\r\ncontent-length: 50\r\n\r\nok');
    const port = (srv.address() as net.AddressInfo).port;
    const r = await get(port);
    expect(r).toMatchObject({ ok: false, code: 'blocked' });
    expect((r as { reason: string }).reason).toContain('content-length');
    srv.close();
  });
  it('a non-numeric content-length is refused', async () => {
    const srv = await rawServer('HTTP/1.1 200 OK\r\ncontent-length: abc\r\n\r\nok');
    const port = (srv.address() as net.AddressInfo).port;
    const r = await get(port);
    expect(r).toMatchObject({ ok: false, code: 'blocked' });
    expect((r as { reason: string }).reason).toContain('content-length');
    srv.close();
  });
  it('204 and HEAD are exempt from length enforcement even when a length is declared', async () => {
    const srv = await rawServer('HTTP/1.1 204 No Content\r\ncontent-length: 100\r\n\r\n'); // declares 100, sends none: exempt
    const port = (srv.address() as net.AddressInfo).port;
    const r = await get(port);
    expect(r).toMatchObject({ ok: true, status: 204 });
    if (r.ok) expect(r.body.length).toBe(0);
    srv.close();
    const srv2 = await rawServer('HTTP/1.1 200 OK\r\ncontent-length: 100\r\n\r\n'); // HEAD: no body follows, still ok
    const port2 = (srv2.address() as net.AddressInfo).port;
    const r2 = await requestOnce('https://a.example.com/h', 'HEAD', { grants: grantsFor('a.example.com'), ...seamFor(port2) });
    expect(r2).toMatchObject({ ok: true, status: 200 });
    srv2.close();
  });
});

describe('method allowlist and late-delivery guard (QA2 nits)', () => {
  it('a method outside the runtime allowlist is blocked before the request line', async () => {
    let hit = false;
    const srv = await plainServer((_req, res) => { hit = true; res.end('ok'); });
    const port = (srv.address() as net.AddressInfo).port;
    const r = await requestOnce('https://a.example.com/m', 'FOOBAR' as never, { grants: grantsFor('a.example.com'), ...seamFor(port) });
    expect(r).toMatchObject({ ok: false, code: 'blocked' });
    expect((r as { reason: string }).reason).toContain('allowlist');
    expect(hit).toBe(false);
    srv.close();
  });
  it('bytes delivered after an abort are dropped, never completed into a success (hygiene guard: the outer abort race settles the result first; this only stops late side effects in the orphaned inner run)', async () => {
    const fake = new EventEmitter() as EventEmitter & { write: (b: Buffer, cb: () => void) => boolean; destroy: () => void; destroyed: boolean };
    fake.write = (_b: Buffer, cb: () => void) => { cb(); return true; };
    fake.destroy = () => { fake.destroyed = true; };
    fake.destroyed = false;
    const c = new AbortController();
    const p = requestOnce('https://a.example.com/l', 'GET', {
      grants: grantsFor('a.example.com'), resolve: async () => ['93.184.216.34'], dial: async () => fake as never,
      signal: c.signal, wallMs: 10000,
    });
    fake.emit('data', Buffer.from('HTTP/1.1 200 OK\r\ncontent-length: 5\r\n\r\nhel'));
    c.abort();
    fake.emit('data', Buffer.from('lo')); // late bytes complete the declared length: must NOT succeed
    fake.emit('end');
    const r = await p;
    expect(r).toMatchObject({ ok: false, code: 'aborted' });
  });
});

describe('wall-clock timeout (QA1)', () => {
  it('a silent server times out', async () => {
    const srv = net.createServer((s) => { s.on('error', () => { /* expected reset in negative tests */ }); s.on('data', () => { /* never reply */ }); });
    await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
    const port = (srv.address() as net.AddressInfo).port;
    const t0 = Date.now();
    const r = await requestOnce('https://a.example.com/w', 'GET', { grants: grantsFor('a.example.com'), ...seamFor(port), wallMs: 300 });
    expect(r).toMatchObject({ ok: false, code: 'timeout' });
    expect(Date.now() - t0).toBeLessThan(3000);
    srv.close();
  });
  it('a server stalled mid-body times out', async () => {
    const srv = net.createServer((s) => { s.on('error', () => { /* expected reset in negative tests */ }); s.on('data', () => s.write('HTTP/1.1 200 OK\r\ncontent-length: 100\r\n\r\nabc')); }); // then silence
    await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
    const port = (srv.address() as net.AddressInfo).port;
    const r = await requestOnce('https://a.example.com/w', 'GET', { grants: grantsFor('a.example.com'), ...seamFor(port), wallMs: 300 });
    expect(r).toMatchObject({ ok: false, code: 'timeout' });
    srv.close();
  });
  it('a dial that never connects times out', async () => {
    const t0 = Date.now();
    const r = await requestOnce('https://a.example.com/w', 'GET', {
      grants: grantsFor('a.example.com'), resolve: async () => ['93.184.216.34'],
      dial: () => new Promise(() => { /* never */ }), wallMs: 300,
    });
    expect(r).toMatchObject({ ok: false, code: 'timeout' });
    expect(Date.now() - t0).toBeLessThan(3000);
  });
});

describe('abort at any stage (QA1)', () => {
  const ac = () => { const c = new AbortController(); setTimeout(() => c.abort(), 50); return c; };
  it('abort during DNS resolves aborted', async () => {
    const c = ac();
    const r = await requestOnce('https://a.example.com/a', 'GET', {
      grants: grantsFor('a.example.com'), resolve: () => new Promise(() => { /* never */ }),
      dial: async () => { throw new Error('unreached'); }, signal: c.signal, wallMs: 10000,
    });
    expect(r).toMatchObject({ ok: false, code: 'aborted' });
  });
  it('abort during dial resolves aborted', async () => {
    const c = ac();
    const r = await requestOnce('https://a.example.com/a', 'GET', {
      grants: grantsFor('a.example.com'), resolve: async () => ['93.184.216.34'],
      dial: () => new Promise(() => { /* never */ }), signal: c.signal, wallMs: 10000,
    });
    expect(r).toMatchObject({ ok: false, code: 'aborted' });
  });
  it('abort during the header wait resolves aborted', async () => {
    const srv = net.createServer((s) => { s.on('error', () => { /* expected reset in negative tests */ }); s.on('data', () => { /* never reply */ }); });
    await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
    const port = (srv.address() as net.AddressInfo).port;
    const c = ac();
    const t0 = Date.now();
    const r = await requestOnce('https://a.example.com/a', 'GET', { grants: grantsFor('a.example.com'), ...seamFor(port), signal: c.signal, wallMs: 10000 });
    expect(r).toMatchObject({ ok: false, code: 'aborted' });
    expect(Date.now() - t0).toBeLessThan(3000);
    srv.close();
  });
  it('abort mid-body resolves aborted and delivers nothing late', async () => {
    const srv = net.createServer((s) => { s.on('error', () => { /* expected reset in negative tests */ }); s.on('data', () => s.write('HTTP/1.1 200 OK\r\ncontent-length: 100\r\n\r\nabc')); });
    await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
    const port = (srv.address() as net.AddressInfo).port;
    const c = ac();
    const r = await requestOnce('https://a.example.com/a', 'GET', { grants: grantsFor('a.example.com'), ...seamFor(port), signal: c.signal, wallMs: 10000 });
    expect(r).toMatchObject({ ok: false, code: 'aborted' });
    srv.close();
  });
});

describe('1xx and decoder trip behavior (QA1)', () => {
  it('a 100 Continue is not the final answer', async () => {
    const srv = net.createServer((s) => { s.on('error', () => { /* expected reset in negative tests */ }); s.on('data', () => s.end('HTTP/1.1 100 Continue\r\n\r\nHTTP/1.1 200 OK\r\ncontent-length: 2\r\n\r\nok')); });
    await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
    const port = (srv.address() as net.AddressInfo).port;
    const r = await requestOnce('https://a.example.com/i', 'GET', { grants: grantsFor('a.example.com'), ...seamFor(port) });
    expect(r).toMatchObject({ ok: true, status: 200 });
    if (r.ok) expect(r.body.toString()).toBe('ok');
    srv.close();
  });
  it('a cap trip ends the request while the compressed stream keeps coming', async () => {
    const srv = await plainServer((_req, res) => {
      res.writeHead(200, { 'content-encoding': 'gzip' }); // chunked
      res.on('error', () => { /* client destroy at the cap trip resets the response: expected */ });
      const gz = zlib.createGzip();
      gz.on('data', (c: Buffer) => { if (!res.destroyed) res.write(c); });
      const pump = setInterval(() => gz.write(Buffer.alloc(65536)), 5); // endless zeros
      res.on('close', () => { clearInterval(pump); gz.destroy(); });
    });
    const port = (srv.address() as net.AddressInfo).port;
    const t0 = Date.now();
    const r = await requestOnce('https://a.example.com/endless', 'GET', { grants: grantsFor('a.example.com'), ...seamFor(port), wallMs: 10000 });
    expect(r).toMatchObject({ ok: false, code: 'blocked' });
    expect(Date.now() - t0).toBeLessThan(3000); // the trip ends it long before the wall clock
    srv.close();
  });
});

describe('1xx cap and decoder teardown (QA follow-up)', () => {
  it('more than 8 informational responses is blocked, not followed forever', async () => {
    const srv = net.createServer((s) => {
      s.on('error', () => { /* client destroy at the 9th 1xx resets this socket: expected */ });
      s.on('data', () => { for (let i = 0; i < 50 && !s.destroyed; i++) { if (!s.write('HTTP/1.1 100 Continue\r\n\r\n')) break; } });
    });
    await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
    const port = (srv.address() as net.AddressInfo).port;
    const r = await requestOnce('https://a.example.com/x', 'GET', { grants: grantsFor('a.example.com'), ...seamFor(port), wallMs: 2000 }); // backstop only: the cap trips in ms
    expect(r).toMatchObject({ ok: false, code: 'blocked' });
    expect((r as { reason: string }).reason).toContain('1xx');
    srv.close();
  }, 15000);
  it('the cap trip destroys the decoder (every created gunzip is tracked)', async () => {
    gunzipInstances.list.length = 0;
    const gz = zlib.gzipSync(Buffer.alloc(3 * 1024 * 1024)); // bomb: trips the decoded cap
    const srv = await plainServer((_req, res) => res.writeHead(200, { 'content-encoding': 'gzip' }).end(gz));
    const port = (srv.address() as net.AddressInfo).port;
    const r = await requestOnce('https://a.example.com/bomb', 'GET', { grants: grantsFor('a.example.com'), ...seamFor(port) });
    expect(r).toMatchObject({ ok: false, code: 'blocked' });
    expect(gunzipInstances.list.length).toBe(1);
    expect(gunzipInstances.list[0].destroyed).toBe(true); // pinned: the trip tears the decoder down, no CPU burn after
    srv.close();
  });
});

describe('abort and late-delivery suppression', () => {
  it('an aborted request reports aborted and delivers nothing late', async () => {
    let serverSentAfterAbort = false;
    const srv = await plainServer((_req, res) => {
      res.writeHead(200);
      res.write('part1');
      const iv = setInterval(() => { serverSentAfterAbort = true; try { res.write('more'); } catch { clearInterval(iv); } }, 40);
      setTimeout(() => { clearInterval(iv); try { res.end(); } catch { /* gone */ } }, 800);
    });
    const port = (srv.address() as net.AddressInfo).port;
    const ac = new AbortController();
    const p = requestOnce('https://a.example.com/slow', 'GET', { grants: grantsFor('a.example.com'), signal: ac.signal, ...seamFor(port) });
    setTimeout(() => ac.abort(), 100);
    const r = await p;
    expect(r).toMatchObject({ ok: false, code: 'aborted' });
    await new Promise((res2) => setTimeout(res2, 500)); // server kept sending after the abort
    expect(serverSentAfterAbort).toBe(true);              // late bytes existed...
    expect(r.ok).toBe(false);                             // ...and none were delivered as a result
    srv.close();
  });
});
