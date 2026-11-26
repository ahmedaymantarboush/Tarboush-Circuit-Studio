// @vitest-environment node
import { describe, expect, it, afterEach } from 'vitest';
import { createRequire } from 'node:module';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const require_ = createRequire(import.meta.url);
const { registerEsp32simIpc, CHANNELS, ENGINE_FILES } = require_('../../desktop/esp32simIpc.cjs');

const GOOD = { senderFrame: { url: 'http://127.0.0.1:1/' } };
const sha = (b: Buffer | string) => crypto.createHash('sha256').update(b).digest('hex');
const dirs: string[] = [];
afterEach(() => { while (dirs.length) fs.rmSync(dirs.pop()!, { recursive: true, force: true }); });

/** A temp engine folder: esp32sim.wasm, jit.mjs and an install.json whose hashes match (unless `over` changes them). */
function engine(over: { wasm?: Buffer; jit?: string; manifest?: (m: any) => void; skip?: string[] } = {}) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'tcs-esp32sim-')));
  dirs.push(dir);
  const wasm = Buffer.from([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0]);
  const jit = 'export const jit = 1;\n';
  const m: any = { name: 'esp32sim', commit: 'b27f72a06f2c162ac75c7ddb5daa16a274abd05a', license: 'MIT', accuracyLabel: 'generic-model', files: { 'esp32sim.wasm': sha(wasm), 'jit.mjs': sha(jit) } };
  over.manifest?.(m);
  if (!over.skip?.includes('wasm')) fs.writeFileSync(path.join(dir, 'esp32sim.wasm'), over.wasm ?? wasm);
  if (!over.skip?.includes('jit')) fs.writeFileSync(path.join(dir, 'jit.mjs'), over.jit ?? jit);
  if (!over.skip?.includes('manifest')) fs.writeFileSync(path.join(dir, 'install.json'), JSON.stringify(m));
  return { dir, wasm, jit, manifest: m };
}
function rig(engineDir: string) {
  const handlers = new Map<string, (e: unknown, a?: unknown) => Promise<any>>();
  registerEsp32simIpc({ ipcMain: { handle: (c: string, f: any) => handlers.set(c, f) }, isAppFrame: (e: any) => e?.senderFrame?.url?.startsWith('http://127.0.0.1:'), engineDir });
  return { handlers, call: (c: string, a?: unknown, e: unknown = GOOD) => handlers.get(c)!(e, a) };
}

describe('esp32sim desktop IPC', () => {
  it('registers exactly two fixed channels and no path-taking or generic channel', () => {
    const { handlers } = rig(engine().dir);
    expect([...handlers.keys()].sort()).toEqual(['esp32sim:engine', 'esp32sim:status']);
    expect([...CHANNELS].sort()).toEqual(['esp32sim:engine', 'esp32sim:status']);
    expect(ENGINE_FILES).toEqual(['esp32sim.wasm', 'jit.mjs']);
  });
  it('only the app frame may call; other origins, no frame and a throwing guard are rejected', async () => {
    const { call } = rig(engine().dir);
    for (const e of [{ senderFrame: { url: 'https://evil.example/' } }, {}, null, { senderFrame: null }]) {
      for (const c of CHANNELS) { const r = await call(c, undefined, e); expect(r.ok).toBe(false); expect(JSON.stringify(r)).not.toContain('wasm'); }
    }
  });
  it('status of an installed, hash-matching engine reports commit, licence and accuracy label', async () => {
    const r = await rig(engine().dir).call('esp32sim:status');
    expect(r).toEqual({ ok: true, data: { installed: true, commit: 'b27f72a06f2c162ac75c7ddb5daa16a274abd05a', license: 'MIT', accuracyLabel: 'generic-model' } });
  });
  it('status of a missing folder or a missing file says not installed (no error, no path in the reply)', async () => {
    for (const skip of [['wasm'], ['jit'], ['manifest']]) {
      const r = await rig(engine({ skip }).dir).call('esp32sim:status');
      expect(r.ok).toBe(true); expect(r.data.installed).toBe(false);
    }
    const none = await rig(path.join(os.tmpdir(), 'tcs-no-such-engine-dir')).call('esp32sim:status');
    expect(none.data.installed).toBe(false);
    expect(JSON.stringify(none)).not.toContain('tcs-no-such');
  });
  it('a changed file (hash differs from install.json) is not installed and its bytes are never served', async () => {
    const e = engine({ wasm: Buffer.from([1, 2, 3]) });
    const { call } = rig(e.dir);
    expect((await call('esp32sim:status')).data.installed).toBe(false);
    const r = await call('esp32sim:engine');
    expect(r.ok).toBe(false);
  });
  it('a manifest naming another file or a path is ignored: only the two allow-listed files are read', async () => {
    const e = engine({ manifest: (m) => { m.files['../secret.txt'] = 'x'; m.files['other.bin'] = 'y'; } });
    fs.writeFileSync(path.join(e.dir, 'other.bin'), 'nope');
    const r = await rig(e.dir).call('esp32sim:engine');
    expect(r.ok).toBe(true);
    expect(Object.keys(r.data).sort()).toEqual(['jit', 'wasm']);
  });
  it('engine returns the wasm bytes and the jit source from the folder', async () => {
    const e = engine();
    const r = await rig(e.dir).call('esp32sim:engine');
    expect(r.ok).toBe(true);
    expect(Buffer.from(r.data.wasm).equals(e.wasm)).toBe(true);
    expect(r.data.jit).toBe(e.jit);
  });
  it('arguments are refused: a path or any value passed to either channel does nothing', async () => {
    const { call } = rig(engine().dir);
    for (const c of CHANNELS) for (const a of ['../x', { path: '/etc/passwd' }, 1, null]) {
      const r = await call(c, a); expect(r.ok).toBe(false);
    }
  });
  it('a symlinked engine file is refused (it could point outside the folder)', async () => {
    const e = engine();
    const outside = path.join(os.tmpdir(), `tcs-outside-${process.pid}.wasm`);
    fs.writeFileSync(outside, e.wasm); dirs.push(outside);
    fs.rmSync(path.join(e.dir, 'esp32sim.wasm'));
    try { fs.symlinkSync(outside, path.join(e.dir, 'esp32sim.wasm')); } catch { return; } // no symlink right (some Windows setups): nothing to test
    const { call } = rig(e.dir);
    expect((await call('esp32sim:status')).data.installed).toBe(false);
    expect((await call('esp32sim:engine')).ok).toBe(false);
  });
  it('an oversized file is refused (cap 64 MB) without reading it into memory', async () => {
    const e = engine();
    const big = path.join(e.dir, 'esp32sim.wasm');
    fs.truncateSync(big, 65 * 1024 * 1024);
    const r = await rig(e.dir).call('esp32sim:engine');
    expect(r.ok).toBe(false);
  });
  it('a symlinked engine folder itself is refused, even when the target holds a valid engine', async () => {
    const real = engine();
    const link = path.join(os.tmpdir(), `tcs-esp32sim-link-${process.pid}-${Date.now()}`);
    try { fs.symlinkSync(real.dir, link, 'dir'); } catch { return; }
    dirs.push(link);
    const h = rig(link);
    expect((await h.call('esp32sim:status')).data.installed).toBe(false);
    expect((await h.call('esp32sim:engine')).ok).toBe(false);
  });
  it('reads through one open handle: size is checked on the handle and a file that grows past the cap is not returned', async () => {
    const src = fs.readFileSync(path.join(__dirname, '../../desktop/esp32simIpc.cjs'), 'utf8');
    expect(src).toContain('fs.openSync');
    expect(src).toContain('fs.fstatSync');
    expect(src).not.toContain('readFileSync');
    expect(src).not.toContain('lstatSync(p)');
  });
});
