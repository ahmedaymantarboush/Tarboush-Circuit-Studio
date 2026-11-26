// A real smart-HTTP git server for tests (git http-backend behind Node's http), with Basic auth and a request log.
// No network: it listens on 127.0.0.1 only. Used to prove what the client sends and where credentials go.
import http from 'node:http';
import { spawn } from 'node:child_process';
import type { AddressInfo } from 'node:net';

export interface GitServer {
  origin: string;
  seen: { urls: string[]; auth: string[] };
  close: () => Promise<void>;
}

export async function startGitServer(projectRoot: string, o: { user: string; token: string; echoBadPasswordInBody?: boolean }): Promise<GitServer> {
  const seen = { urls: [] as string[], auth: [] as string[] };
  const good = 'Basic ' + Buffer.from(`${o.user}:${o.token}`).toString('base64');
  const server = http.createServer((req, res) => {
    seen.urls.push(req.url ?? '');
    const a = req.headers.authorization;
    seen.auth.push(a ?? '');
    if (!a) { res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="git"' }).end(); return; }
    if (a !== good) {
      const pw = Buffer.from(a.replace(/^Basic /, ''), 'base64').toString().split(':').slice(1).join(':');
      res.writeHead(403, { 'content-type': 'text/plain' }).end(o.echoBadPasswordInBody ? `bad credentials for password ${pw}` : 'forbidden');
      return;
    }
    const chunks: Buffer[] = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const body = Buffer.concat(chunks);
      const [pathname, qs = ''] = (req.url ?? '/').split('?');
      const p = spawn('git', ['http-backend'], {
        env: {
          PATH: process.env.PATH ?? '', GIT_PROJECT_ROOT: projectRoot, GIT_HTTP_EXPORT_ALL: '1', REQUEST_METHOD: req.method ?? 'GET',
          PATH_INFO: pathname, QUERY_STRING: qs, CONTENT_TYPE: req.headers['content-type'] ?? '', CONTENT_LENGTH: String(body.length),
          REMOTE_USER: o.user, REMOTE_ADDR: '127.0.0.1', HTTP_CONTENT_ENCODING: String(req.headers['content-encoding'] ?? ''),
          GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'http.receivepack', GIT_CONFIG_VALUE_0: 'true',
        },
      });
      // git may exit before it has read the whole body (bad path, auth, size). Ignore only that EPIPE; anything else is a real fault.
      p.stdin.on('error', (e: NodeJS.ErrnoException) => { if (e.code !== 'EPIPE') throw e; });
      p.stdin.end(body);
      const out: Buffer[] = [];
      p.stdout.on('data', (c) => out.push(c));
      p.on('close', () => {
        const raw = Buffer.concat(out);
        const sep = raw.indexOf('\r\n\r\n');
        const head = raw.subarray(0, sep).toString().split('\r\n');
        let status = 200; const headers: Record<string, string> = {};
        for (const h of head) { const i = h.indexOf(':'); const k = h.slice(0, i); const v = h.slice(i + 1).trim(); if (k.toLowerCase() === 'status') status = parseInt(v, 10); else headers[k] = v; }
        res.writeHead(status, headers).end(raw.subarray(sep + 4));
      });
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const port = (server.address() as AddressInfo).port;
  return { origin: `http://127.0.0.1:${port}`, seen, close: () => new Promise((r) => { server.closeAllConnections?.(); server.close(() => r()); }) };
}
