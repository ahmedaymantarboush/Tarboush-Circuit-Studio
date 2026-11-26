// @vitest-environment node
// The test git server must survive git http-backend exiting before it has read the whole request body (EPIPE on its stdin).
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { startGitServer } from './helpers/gitHttpServer';

const post = (origin: string, urlPath: string, body: Buffer, auth: string) =>
  new Promise<number>((resolve) => {
    const req = http.request(origin + urlPath, { method: 'POST', headers: { authorization: auth, 'content-type': 'application/x-git-receive-pack-request', 'content-length': body.length } }, (res) => { res.resume(); res.on('end', () => resolve(res.statusCode ?? 0)); });
    req.on('error', () => resolve(0));
    req.end(body);
  });

describe('gitHttpServer helper', () => {
  it('a big request body to a repo that does not exist never raises an unhandled error', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'epipe-'));
    const server = await startGitServer(root, { user: 'u', token: 't' });
    const auth = 'Basic ' + Buffer.from('u:t').toString('base64');
    const unhandled: unknown[] = [];
    const onErr = (e: unknown) => unhandled.push(e);
    process.on('uncaughtException', onErr);
    try {
      const big = Buffer.alloc(200 * 1024, 7);
      for (let i = 0; i < 40; i++) await post(server.origin, '/no/such/repo.git/git-receive-pack', big, auth);
      await new Promise((r) => setTimeout(r, 100));
    } finally {
      process.off('uncaughtException', onErr);
      await server.close();
    }
    expect(unhandled).toEqual([]);
  }, 60000);
});
