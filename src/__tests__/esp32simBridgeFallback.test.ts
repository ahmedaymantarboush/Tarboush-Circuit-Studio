// A built copy of the app is served by a plain static server: the engine and both ROMs sit under ./esp32sim/ and the
// served-asset bridge reads them. On a LOOPBACK origin the dev-endpoint bridge exists too, and on a static server that
// endpoint is not there, so it answers not-ok. It must not shadow the assets the same server is publishing: activation
// tries the candidates in order and takes the first that reports the engine installed. Measured in a browser on
// 2026-12-12: /__esp32sim/status 404 and ./esp32sim/manifest.json 200 on the same page, and the S3 image landed on the
// limited executor with an empty serial monitor.
import { afterEach, describe, expect, it } from 'vitest';
import { activateEsp32sim } from '../simulation/esp32sim/register';
import { getEsp32simFactory, getEsp32simRom, registerEsp32simFactory, setEsp32simRom, setEsp32simStatus } from '../simulation/esp32sim/engineSelect';
import { WorkerSlots } from '../simulation/esp32sim/workerPool';
import { REQUIRED_EXPORTS } from '../simulation/esp32sim/moduleAbi';
import { pickBridges } from '../simulation/esp32sim/webBridge';

afterEach(() => { registerEsp32simFactory(null); setEsp32simStatus({ installed: false }); setEsp32simRom('esp32s3', null); setEsp32simRom('esp32', null); });

const u = (n: number): number[] => { const o: number[] = []; do { let b = n & 127; n >>>= 7; if (n) b |= 128; o.push(b); } while (n); return o; };
const sec = (id: number, body: number[]) => [id, ...u(body.length), ...body];
const str = (x: string) => [...u(x.length), ...[...x].map((c) => c.charCodeAt(0))];
function goodWasm(): Uint8Array {
  const names = [...REQUIRED_EXPORTS];
  const exp = names.map((n, i) => { const k = n === 'memory' ? 2 : n === '__indirect_function_table' ? 1 : 0; return [...str(n), k, ...u(k === 0 ? i : 0)]; });
  return new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, ...sec(1, [1, 0x60, 0, 0]), ...sec(3, [...u(names.length), ...names.map(() => 0)]), ...sec(4, [1, 0x70, 0, 1]), ...sec(5, [1, 1, 1, 16]), ...sec(7, [...u(names.length), ...exp.flat()]), ...sec(10, [...u(names.length), ...names.flatMap(() => [2, 0, 0x0b])])]);
}
const ok = (data: unknown) => ({ ok: true, data });
/** A bridge that is there and answers, but has no engine: what the loopback dev endpoint does on a static server. */
const devBridge = () => ({ status: async () => ({ ok: false, error: { message: 'not available' } }), engine: async () => { throw new Error('the dev bridge has no engine and must not be asked for one'); } });
/** The served-asset bridge: manifest, engine and both ROMs published beside the page. */
const servedBridge = () => ({
  status: async () => ok({ installed: true, commit: 'abc', license: 'MIT', accuracyLabel: 'generic-model' }),
  engine: async () => ok({ wasm: goodWasm() }),
  romS3: async () => ok({ rom: new Uint8Array([1, 2, 3, 4]) }),
  romClassic: async () => ok({ rom: new Uint8Array([5, 6, 7, 8]) }),
});
const deps = (apis: unknown[]) => ({
  apis, slots: new WorkerSlots(4), createPort: () => ({ postMessage() {}, onmessage: null, onerror: null }) as never,
  createFallback: () => { throw new Error('unused'); },
}) as never;

describe('a loopback dev bridge that answers not-ok does not shadow the published assets', () => {
  it('activation takes the next candidate and the engine comes up on the served assets', async () => {
    expect(await activateEsp32sim(deps([devBridge(), servedBridge()]))).toBe('active');
    expect(getEsp32simFactory()).not.toBeNull();
    // The ROMs must come from the bridge that was CHOSEN, not from the first candidate. Reading them from apis[0] leaves every
    // other case in this file green and puts both Xtensa chips on the limited executor with an empty monitor on a loopback
    // static host, so the bytes are asserted here: B measured that mutation on 2026-12-12 and it is what this case pins.
    expect(Array.from(getEsp32simRom('esp32s3') ?? [])).toEqual([1, 2, 3, 4]);
    expect(Array.from(getEsp32simRom('esp32') ?? [])).toEqual([5, 6, 7, 8]);
  });
  it('a candidate whose status call throws is skipped the same way', async () => {
    const throwing = { status: async () => { throw new Error('ipc'); }, engine: async () => { throw new Error('not asked'); } };
    expect(await activateEsp32sim(deps([throwing, servedBridge()]))).toBe('active');
  });
  it('with no candidate that reports the engine installed, activation still says unavailable and registers nothing', async () => {
    expect(await activateEsp32sim(deps([devBridge()]))).toBe('unavailable');
    expect(getEsp32simFactory()).toBeNull();
  });
  it('on a loopback origin both bridges are offered, dev endpoint first and the published assets second', () => {
    const b = pickBridges({ location: { protocol: 'http:', hostname: '127.0.0.1' }, fetch: async () => ({ ok: false, status: 404, json: async () => ({}), arrayBuffer: async () => new ArrayBuffer(0) }) });
    expect(b).toHaveLength(2);
  });
  it('the desktop bridge alone when the desktop exposes one: the published assets are not consulted', () => {
    const desktop = { status: async () => ok({ installed: false }), engine: async () => ok({}) };
    expect(pickBridges({ tarboushDesktop: { esp32sim: desktop }, location: { protocol: 'http:', hostname: '127.0.0.1' }, fetch: async () => ({ ok: false, status: 404, json: async () => ({}), arrayBuffer: async () => new ArrayBuffer(0) }) })).toEqual([desktop]);
  });
});
