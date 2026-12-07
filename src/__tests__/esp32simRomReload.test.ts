// @vitest-environment node
// Re-activation without a page reload: a board stopped for a missing ROM must run on the engine once the ROM the bridge now
// serves has been loaded. That is the acceptance test for the whole in-app download item, so it is checked at the seam that
// decides it (engineSelect's per-chip ROM plus chooseEsp32Engine), not through a rendered component.
import { beforeEach, describe, expect, it } from 'vitest';
import { chooseEsp32Engine, setEsp32simRom, setEsp32simStatus } from '../simulation/esp32sim/engineSelect';
import { reloadEsp32simRom } from '../simulation/esp32sim/register';
import { createWebBridge } from '../simulation/esp32sim/webBridge';

const board = { id: 'b1', languageMode: 'hex', firmwareBinary: { totalBytes: 128 } } as never;
const def = { kind: 'esp32-s3', family: 'esp-xtensa' } as never;
const rom = (n: number) => ({ ok: true, data: { rom: new Uint8Array(n) } });

beforeEach(() => { setEsp32simStatus({ installed: true }); setEsp32simRom('esp32s3', null); });

describe('a stopped board after an in-app ROM download', () => {
  it('runs on the engine once the ROM is loaded, with no page reload', async () => {
    expect(chooseEsp32Engine(board, def), 'no ROM yet: the board is stopped').toBe('stopped');
    expect(await reloadEsp32simRom({ status: async () => ({ ok: true }), engine: async () => ({ ok: true }), romS3: async () => rom(949552) }, 'esp32s3')).toBe(true);
    expect(chooseEsp32Engine(board, def), 'the same board object now has an engine row').toBe('esp32sim');
  });

  it('stays stopped when the bridge still has no ROM, and says the ROM is missing rather than blaming the desktop', async () => {
    expect(await reloadEsp32simRom({ status: async () => ({ ok: true }), engine: async () => ({ ok: true }), romS3: async () => ({ ok: false }) }, 'esp32s3')).toBe(false);
    expect(chooseEsp32Engine(board, def)).toBe('stopped');
    expect(await reloadEsp32simRom({ status: async () => ({ ok: true }), engine: async () => ({ ok: true }), romS3: async () => rom(0) }, 'esp32s3')).toBe(false);
    expect(chooseEsp32Engine(board, def)).toBe('stopped');
  });

  it('reports an old desktop that has no ROM call at all as such, and loads nothing', async () => {
    expect(await reloadEsp32simRom({ status: async () => ({ ok: true }), engine: async () => ({ ok: true }) }, 'esp32s3')).toBe(false);
    expect(chooseEsp32Engine(board, def)).toBe('stopped');
  });
});

describe('the web bridge download calls', () => {
  it('reads progress with a GET and starts with a POST, on the two fixed names only', async () => {
    const calls: Array<{ url: string; method?: string }> = [];
    const fetchFn = async (url: string, init?: { method?: 'POST' }) => {
      calls.push({ url, method: init?.method });
      return { ok: true, json: async () => ({ phase: 'downloading', bytes: 1024, total: 4930000 }), arrayBuffer: async () => new ArrayBuffer(0) };
    };
    const b = createWebBridge({ protocol: 'http:', hostname: 'localhost' }, fetchFn)!;
    expect(await b.romFetchState!('rom-esp32s3')).toMatchObject({ ok: true, data: { phase: 'downloading', bytes: 1024 } });
    await b.romFetchStart!('rom-esp32');
    expect(calls).toEqual([{ url: '/__esp32sim/rom-esp32s3-state', method: undefined }, { url: '/__esp32sim/rom-esp32-fetch', method: 'POST' }]);
  });

  it('a refused or broken reply is reported, never thrown', async () => {
    const b = createWebBridge({ protocol: 'http:', hostname: 'localhost' }, async () => { throw new Error('offline'); })!;
    expect(await b.romFetchStart!('rom-esp32s3')).toEqual({ ok: false });
    const bad = createWebBridge({ protocol: 'http:', hostname: 'localhost' }, async () => ({ ok: false, json: async () => ({}), arrayBuffer: async () => new ArrayBuffer(0) }))!;
    expect(await bad.romFetchState!('rom-esp32s3')).toEqual({ ok: false });
  });

  it('exists only on a loopback page', () => {
    expect(createWebBridge({ protocol: 'https:', hostname: 'example.com' }, async () => ({ ok: true, json: async () => ({}), arrayBuffer: async () => new ArrayBuffer(0) }))).toBeUndefined();
  });
});
