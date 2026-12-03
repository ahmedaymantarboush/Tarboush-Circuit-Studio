// @vitest-environment node
// Brief-5 hookup: the finished build's flash image (build/flasher_args.json) merged for the upload path. Spec: ESP-IDF build docs, esptool merge_bin layout.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { readBuiltImage } from '../../server/idfBuild.mjs';
import { createStudioApi } from '../../server/api.mjs';
import { validateEsp32Image } from '../simulation/esp32sim/engineSelect';
import { KIND_TUPLES } from '../simulation/esp32sim/engineKinds';
import { mergedImage } from './helpers/mergedFixture';

let tmp: string, projects: string, build: string;
beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'idfimg-'));
  projects = path.join(tmp, 'Projects');
  build = path.join(projects, 'demo', 'build');
  fs.mkdirSync(path.join(build, 'bootloader'), { recursive: true });
  fs.mkdirSync(path.join(build, 'partition_table'), { recursive: true });
});
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

const S3 = KIND_TUPLES['esp32-s3'];
/** Split a known-good merged fixture into the three files an IDF build writes, plus flasher_args.json. */
function writeBuild(over: Record<string, string> = {}) {
  const m = mergedImage(S3);
  fs.writeFileSync(path.join(build, 'bootloader', 'bootloader.bin'), m.slice(S3.bootloaderOffset, 0x8000));
  fs.writeFileSync(path.join(build, 'partition_table', 'partition-table.bin'), m.slice(0x8000, 0x9000));
  fs.writeFileSync(path.join(build, 'app.bin'), m.slice(0x10000, 0x30000));
  const flash_files = { [`0x${S3.bootloaderOffset.toString(16)}`]: 'bootloader/bootloader.bin', '0x8000': 'partition_table/partition-table.bin', '0x10000': 'app.bin', ...over };
  fs.writeFileSync(path.join(build, 'flasher_args.json'), JSON.stringify({ flash_files, extra_esptool_args: { chip: 'esp32s3' } }));
  return m;
}
const err = (f: () => unknown) => { try { f(); } catch (e: any) { return e; } return null; };

describe('readBuiltImage', () => {
  it('lays each file at its flash offset, 0xFF between, and the result passes the S3 image check', () => {
    const m = writeBuild();
    const r = readBuiltImage(projects, 'demo');
    expect(r.fileName).toBe('demo-esp32s3-merged.bin');
    expect(r.parts.map((p) => p.offset)).toEqual([S3.bootloaderOffset, 0x8000, 0x10000]);
    expect(r.bytes.length).toBe(0x30000);
    expect(Buffer.compare(r.bytes.subarray(0x10000), Buffer.from(m.subarray(0x10000, 0x30000)))).toBe(0);
    expect(r.bytes[0x9000]).toBe(0xff);
    const bytes = Uint8Array.from(r.bytes);
    const fb: any = { format: 'bin', fileName: r.fileName, bytes: Array.from(bytes), baseAddress: 0, entryPoint: 0, totalBytes: bytes.length, blocks: [] };
    expect(validateEsp32Image(fb, { kind: 'esp32-s3' } as any).ok).toBe(true);
  });
  it('an app-only build (no bootloader or table in flasher_args) is not invented into a merged image; the checker refuses it with the fix', () => {
    writeBuild();
    fs.writeFileSync(path.join(build, 'flasher_args.json'), JSON.stringify({ flash_files: { '0x10000': 'app.bin' } }));
    const r = readBuiltImage(projects, 'demo');
    const bytes = Uint8Array.from(r.bytes);
    const fb: any = { format: 'bin', fileName: r.fileName, bytes: Array.from(bytes), baseAddress: 0, entryPoint: 0, totalBytes: bytes.length, blocks: [] };
    const v: any = validateEsp32Image(fb, { kind: 'esp32-s3' } as any);
    expect(v.ok).toBe(false);
    expect(v.reason).toMatch(/bootloader|partition|merged/);
  });
  it('no build yet says to run Build first', () => {
    expect(err(() => readBuiltImage(projects, 'demo'))?.code).toBe('no-build');
  });
  it('refuses a folder name that escapes', () => {
    expect(err(() => readBuiltImage(projects, '../x'))?.code).toBe('path-escape');
  });
  it.each([
    ['a path out of build/', { '0x10000': '../secret.txt' }],
    ['an absolute path', { '0x10000': '/etc/hosts' }],
    ['a bad offset', { 'zz': 'app.bin' }],
    ['a missing file', { '0x10000': 'nope.bin' }],
  ])('refuses %s in flasher_args.json', (_n, over) => {
    writeBuild();
    fs.writeFileSync(path.join(projects, 'demo', 'secret.txt'), 'secret');
    fs.writeFileSync(path.join(build, 'flasher_args.json'), JSON.stringify({ flash_files: over }));
    expect(err(() => readBuiltImage(projects, 'demo'))?.code).toBe('bad-build');
  });
  it('refuses an absolute entry with the will-not-read text, even when it would resolve to a real file under build/', () => {
    writeBuild();
    // path.join(build, '/app.bin') is build/app.bin and exists, so only the explicit absolute-path check refuses it.
    expect(fs.existsSync(path.join(build, 'app.bin'))).toBe(true);
    for (const rel of ['/app.bin', '/etc/hosts']) {
      fs.writeFileSync(path.join(build, 'flasher_args.json'), JSON.stringify({ flash_files: { '0x10000': rel } }));
      const e = err(() => readBuiltImage(projects, 'demo'));
      expect(e?.code, rel).toBe('bad-build');
      expect(e?.message, rel).toMatch(/lists an entry this app will not read/);
    }
  });
  it('refuses a symlink in build/ that points outside the project', () => {
    writeBuild();
    fs.writeFileSync(path.join(tmp, 'outside.bin'), 'OUTSIDE');
    fs.symlinkSync(path.join(tmp, 'outside.bin'), path.join(build, 'link.bin'));
    fs.writeFileSync(path.join(build, 'flasher_args.json'), JSON.stringify({ flash_files: { '0x10000': 'link.bin' } }));
    expect(err(() => readBuiltImage(projects, 'demo'))?.code).toBe('bad-build');
  });
  it('refuses overlapping files and an oversized merge', () => {
    writeBuild({ '0x8100': 'app.bin' });
    expect(err(() => readBuiltImage(projects, 'demo'))?.message).toMatch(/overlap/);
    writeBuild({ '0xfffffff': 'app.bin' });
    expect(err(() => readBuiltImage(projects, 'demo'))?.message).toMatch(/limit/);
  });
});

describe('POST /idf/image', () => {
  let server: http.Server, port: number;
  beforeEach(async () => {
    const api = createStudioApi({ root: path.join(tmp, 'root'), projectsDir: projects, dataDir: path.join(tmp, 'data') });
    server = http.createServer((req, res) => api(req, res, () => { res.statusCode = 404; res.end('next'); }));
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
    port = (server.address() as { port: number }).port;
  });
  afterEach(async () => { await new Promise((r) => server.close(r)); });
  const call = (method: string, url: string, body?: unknown, headers: Record<string, string> = { 'x-studio-request': '1' }) =>
    new Promise<{ status: number; json: any }>((resolve, reject) => {
      const data = body === undefined ? undefined : JSON.stringify(body);
      const rq = http.request({ host: '127.0.0.1', port, method, path: url, headers: { ...(data ? { 'content-type': 'application/json' } : {}), ...headers } }, (res) => {
        let t = ''; res.on('data', (d) => (t += d)); res.on('end', () => resolve({ status: res.statusCode ?? 0, json: t ? JSON.parse(t) : {} }));
      });
      rq.on('error', reject); if (data) rq.write(data); rq.end();
    });
  it('is POST only and needs the header and a loopback Host', async () => {
    writeBuild();
    expect((await call('GET', '/__studio/idf/image?folder=demo')).status).toBe(404);
    expect((await call('POST', '/__studio/idf/image', { folder: 'demo' }, {})).status).toBe(403);
    expect((await call('POST', '/__studio/idf/image', { folder: 'demo' }, { 'x-studio-request': '1', host: 'evil.example.com' })).status).toBe(403);
  });
  it('returns the merged image as base64 with its parts', async () => {
    const m = writeBuild();
    const r = await call('POST', '/__studio/idf/image', { folder: 'demo' });
    expect(r.status).toBe(200);
    expect(Buffer.from(r.json.base64, 'base64').length).toBe(0x30000);
    expect(r.json.parts).toHaveLength(3);
    expect(Buffer.from(r.json.base64, 'base64').subarray(0x10000, 0x10010).equals(Buffer.from(m.subarray(0x10000, 0x10010)))).toBe(true);
  });
  it('reports a missing build as an error, not an empty image', async () => {
    const r = await call('POST', '/__studio/idf/image', { folder: 'demo' });
    expect(r.status).toBe(400);
    expect(r.json.error).toMatch(/Run Build first/);
  });
});
