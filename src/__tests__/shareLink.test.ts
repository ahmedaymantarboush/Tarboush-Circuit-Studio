import { deflateRawSync, inflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import {
  INFLATE_LIMIT,
  MAX_SHARE_DECODED_BYTES,
  MAX_SHARE_ENCODED_CHARS,
  MAX_SHARE_URL_CHARS,
  SHARE_VERSION_COMPRESSED,
  SHARE_VERSION_PLAIN,
  browserCodec,
  buildShareUrl,
  decodeSharePayload,
  encodeSharePayload,
  fromBase64Url,
  readSharePayload,
  shareLinkNotice,
  toBase64Url,
  type ShareCodec,
} from '../services/shareLink';
import { PROJECT_FORMAT_VERSION, normalizeTcsProject, projectVersionRefusal } from '../services/exportService';
import type { TcsProject } from '../types/circuit';

/**
 * Deterministic stand-in for the browser codec, so both payload shapes run here.
 * Its inflateStream bounds the output the way the browser's does: zlib stops at
 * maxOutputLength and throws, so a bomb never allocates past the limit.
 */
const nodeCodec: ShareCodec = {
  deflate: async (b) => new Uint8Array(deflateRawSync(Buffer.from(b))),
  inflate: async (b) => new Uint8Array(inflateRawSync(Buffer.from(b))),
  inflateStream: async (b, limit) => {
    try {
      return new Uint8Array(inflateRawSync(Buffer.from(b), { maxOutputLength: limit }));
    } catch (e) {
      // Only the limit being hit means the payload is too big. ERR_OUT_OF_RANGE
      // is a bad limit value, which is our bug and must not read as a property of
      // the payload.
      if ((e as { code?: string }).code === 'ERR_BUFFER_TOO_LARGE') throw new Error(INFLATE_LIMIT);
      throw e;
    }
  },
};

function demoProject(code = 'void setup() { pinMode(2, OUTPUT); }\nvoid loop() { digitalWrite(2, HIGH); delay(500); }\n'): TcsProject {
  return normalizeTcsProject({
    format: 'tarboush-project',
    version: 1,
    name: 'c3-led-button-i2c',
    boards: [{ id: 'b1', boardKind: 'esp32-c3', x: 100, y: 90, activeFileGroupId: 'g1', languageMode: 'espidf', serialBaudRate: 115200 }],
    fileGroups: { g1: [{ name: 'main.c', content: code, language: 'c' }] },
    components: [
      { id: 'led1', kind: 'led', x: 300, y: 120, props: {} },
      { id: 'sw1', kind: 'pushbutton', x: 300, y: 200, props: {} },
      { id: 'sensor1', kind: 'bmp280', x: 380, y: 200, props: {} },
    ],
    wires: [
      { id: 'w1', from: { compId: 'b1', pinId: 'gpio2' }, to: { compId: 'led1', pinId: 'anode' } },
      { id: 'w2', from: { compId: 'b1', pinId: 'gpio4' }, to: { compId: 'sw1', pinId: 'p1' } },
      { id: 'w3', from: { compId: 'b1', pinId: 'gpio8' }, to: { compId: 'sensor1', pinId: 'sda' } },
    ],
    activeBoardId: 'b1',
  }).project;
}

describe('base64url', () => {
  it('round-trips every length remainder', () => {
    for (let n = 0; n <= 8; n++) {
      const bytes = new Uint8Array(Array.from({ length: n }, (_, i) => (i * 37 + 11) & 0xff));
      const back = fromBase64Url(toBase64Url(bytes));
      expect(back, `length ${n}`).not.toBeNull();
      expect(Array.from(back!), `length ${n}`).toEqual(Array.from(bytes));
    }
  });

  it('uses only the url-safe alphabet, with no padding', () => {
    const text = toBase64Url(new Uint8Array([251, 255, 190, 0, 63, 62, 61]));
    expect(text).toMatch(/^[A-Za-z0-9_-]+$/);
  });

  it('refuses characters outside the alphabet', () => {
    expect(fromBase64Url('ab+d')).toBeNull();
    expect(fromBase64Url('ab/cd')).toBeNull();
    expect(fromBase64Url('abcd=')).toBeNull();
  });
});

describe('a share link carries the project', () => {
  it('round-trips a circuit and its source without compression', async () => {
    const project = demoProject();
    const enc = await encodeSharePayload(project, null);
    expect(enc.ok).toBe(true);
    expect(enc.payload.startsWith(SHARE_VERSION_PLAIN + '.')).toBe(true);

    const dec = await decodeSharePayload(enc.payload, null);
    expect(dec.ok).toBe(true);
    if (!dec.ok) return;
    expect(dec.project.name).toBe('c3-led-button-i2c');
    expect(dec.project.boards[0].boardKind).toBe('esp32-c3');
    expect(dec.project.components).toHaveLength(3);
    expect(dec.project.wires).toHaveLength(3);
    // The source is the point of the link: it must come back byte for byte.
    const group = Object.values(dec.project.fileGroups)[0];
    expect(group[0].content).toBe(project.fileGroups['g1'][0].content);
  });

  it('round-trips the same project compressed, and says which shape it used', async () => {
    const project = demoProject();
    const enc = await encodeSharePayload(project, nodeCodec);
    expect(enc.ok).toBe(true);
    if (!enc.ok) return;
    expect(enc.compressed).toBe(true);
    expect(enc.payload.startsWith(SHARE_VERSION_COMPRESSED + '.')).toBe(true);

    const dec = await decodeSharePayload(enc.payload, nodeCodec);
    expect(dec.ok).toBe(true);
    if (!dec.ok) return;
    expect(dec.project.components).toHaveLength(3);
  });

  it('carries an embedded firmware image through the link, which is why the dialog names the built-in executor', async () => {
    // The Share dialog tells the reader that a project carrying an uploaded image runs that image on the browser's
    // limited built-in executor. That sentence is only honest if the link really does carry the image, so the round trip
    // is pinned here rather than described in a comment.
    const project = demoProject();
    const board = project.boards[0];
    board.languageMode = 'hex';
    board.firmwareBinary = {
      format: 'bin',
      fileName: 'app.bin',
      bytes: [0x01, 0x02, 0x03, 0x04],
      baseAddress: 0x10000,
      entryPoint: 0x10000,
      totalBytes: 4,
      blocks: [{ address: 0x10000, data: [0x01, 0x02, 0x03, 0x04] }],
      checksumValid: true,
    } as NonNullable<typeof board.firmwareBinary>;

    const enc = await encodeSharePayload(project, null);
    expect(enc.ok).toBe(true);
    if (!enc.ok) return;
    const dec = await decodeSharePayload(enc.payload, null);
    expect(dec.ok).toBe(true);
    if (!dec.ok) return;
    const back = dec.project.boards[0].firmwareBinary;
    expect(back?.fileName).toBe('app.bin');
    expect(back?.totalBytes).toBe(4);
    expect(back?.bytes).toEqual([0x01, 0x02, 0x03, 0x04]);
    expect(back?.blocks).toEqual([{ address: 0x10000, data: [0x01, 0x02, 0x03, 0x04] }]);
  });

  it('is smaller compressed than plain on a realistic circuit', async () => {
    const project = demoProject();
    const plain = await encodeSharePayload(project, null);
    const packed = await encodeSharePayload(project, nodeCodec);
    expect(plain.ok && packed.ok).toBe(true);
    if (!plain.ok || !packed.ok) return;
    expect(packed.chars).toBeLessThan(plain.chars);
  });

  it('builds a URL whose payload the reader gets back unchanged', async () => {
    const project = demoProject();
    const enc = await encodeSharePayload(project, nodeCodec);
    expect(enc.ok).toBe(true);
    if (!enc.ok) return;
    const url = buildShareUrl('https://example.test/', enc.payload);
    const hash = url.slice(url.indexOf('#'));
    expect(readSharePayload(hash)).toBe(enc.payload);
    const dec = await decodeSharePayload(readSharePayload(hash)!, nodeCodec);
    expect(dec.ok).toBe(true);
  });

  it('reads the payload out of a hash that carries other parameters too', () => {
    expect(readSharePayload('#/editor?embed=1&p=abc.def&x=2')).toBe('abc.def');
    expect(readSharePayload('#/editor')).toBeNull();
    expect(readSharePayload('#/editor?embed=1')).toBeNull();
    expect(readSharePayload('')).toBeNull();
  });
});

describe('a link that cannot be trusted is refused, not half-loaded', () => {
  it('refuses a payload with no version tag', async () => {
    const res = await decodeSharePayload('justtext', nodeCodec);
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.reason).toBe('malformed');
  });

  it('refuses an unknown version rather than guessing', async () => {
    const res = await decodeSharePayload('9.abcdef', nodeCodec);
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.reason).toBe('malformed');
  });

  it('refuses base64url that is not base64url', async () => {
    const res = await decodeSharePayload(`${SHARE_VERSION_PLAIN}.ab+cd/ef`, nodeCodec);
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.reason).toBe('malformed');
  });

  it('refuses a payload that decodes but is not JSON', async () => {
    const bytes = new TextEncoder().encode('not json at all');
    const res = await decodeSharePayload(`${SHARE_VERSION_PLAIN}.${toBase64Url(bytes)}`, nodeCodec);
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.reason).toBe('damaged');
  });

  it('refuses JSON that is not a project', async () => {
    const bytes = new TextEncoder().encode(JSON.stringify({ hello: 'world' }));
    const res = await decodeSharePayload(`${SHARE_VERSION_PLAIN}.${toBase64Url(bytes)}`, nodeCodec);
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.reason).toBe('not-a-project');
  });

  it('refuses a compressed payload when the browser cannot decompress', async () => {
    const enc = await encodeSharePayload(demoProject(), nodeCodec);
    expect(enc.ok).toBe(true);
    if (!enc.ok) return;
    const res = await decodeSharePayload(enc.payload, null);
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.reason).toBe('damaged');
  });

  it('refuses a payload that expands past the size limit, even when it is valid JSON', async () => {
    // The payload is a real project with one enormous field, so it inflates to
    // JSON that parses and has a boards array. Removing the bound would make
    // this load, which is the only way to know the bound is doing the refusing.
    const big = JSON.stringify({
      format: 'tarboush-project',
      version: 1,
      name: 'bomb',
      boards: [],
      pad: 'a'.repeat(MAX_SHARE_DECODED_BYTES + 1024),
    });
    const bytes = new TextEncoder().encode(big);
    expect(bytes.length).toBeGreaterThan(MAX_SHARE_DECODED_BYTES);
    const payload = `${SHARE_VERSION_COMPRESSED}.${toBase64Url(new Uint8Array(deflateRawSync(Buffer.from(bytes))))}`;
    // Small on the wire: the encoded-length cap is not what refuses this one.
    expect(payload.length).toBeLessThan(MAX_SHARE_ENCODED_CHARS);
    expect(JSON.parse(big).boards).toEqual([]);

    const res = await decodeSharePayload(payload, nodeCodec);
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.reason).toBe('too-big');
  });

  it('stops a stream that expands past the limit instead of inflating all of it', async () => {
    const codec = browserCodec();
    // The browser codec is the one that has to bound a stream; if this runtime
    // has no DecompressionStream the test cannot run, and says so.
    expect(codec?.inflateStream, 'the browser codec must provide a streaming inflate').toBeTypeOf('function');
    if (!codec?.inflateStream) return;
    const zeros = new Uint8Array(MAX_SHARE_DECODED_BYTES + 1024);
    const packed = new Uint8Array(deflateRawSync(Buffer.from(zeros)));
    await expect(codec.inflateStream(packed, MAX_SHARE_DECODED_BYTES)).rejects.toThrow(/expands beyond the limit/);
  });

  it('refuses an oversized link before decoding any of it', async () => {
    // Valid base64url of a valid project, longer than a link may be. Without the
    // length check this decodes to a project and opens, so the check is what
    // refuses it.
    const json = JSON.stringify({ format: 'tarboush-project', version: 1, name: 'long', boards: [], pad: 'a'.repeat(MAX_SHARE_ENCODED_CHARS) });
    const payload = `${SHARE_VERSION_PLAIN}.${toBase64Url(new TextEncoder().encode(json))}`;
    expect(payload.length).toBeGreaterThan(MAX_SHARE_ENCODED_CHARS);
    expect(JSON.parse(json).boards).toEqual([]);

    const res = await decodeSharePayload(payload, nodeCodec);
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.reason).toBe('too-big');
  });

  it('loads a project whose parts are the wrong shape by dropping them, not by crashing', async () => {
    // The shapes a hostile link uses: components that are not objects, a wire
    // with a null end, a source group that is not a list. Each one used to reach
    // the canvas and throw there.
    const hostile = {
      format: 'tarboush-project',
      version: 1,
      name: 'hostile',
      boards: [{ id: 'b1', boardKind: 'esp32-c3', activeFileGroupId: 'g1' }],
      components: [null, 7, { kind: 42 }, { id: 'led1', kind: 'led', props: 'not an object' }],
      wires: [
        { from: null },
        { id: 'w1', from: { compId: 'b1', pinId: 'gpio2' }, to: { compId: 'led1', pinId: 'anode' } },
      ],
      fileGroups: { g1: 'not-an-array', g2: [{ name: 'main.c', content: 'int main(void){return 0;}' }, null] },
      activeBoardId: 'b1',
    };
    const payload = `${SHARE_VERSION_PLAIN}.${toBase64Url(new TextEncoder().encode(JSON.stringify(hostile)))}`;

    const res = await decodeSharePayload(payload, nodeCodec);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.project.components.map((c) => c.kind)).toEqual(['led']);
    expect(res.project.components[0].props).toEqual({});
    expect(res.project.wires).toHaveLength(1);
    expect(Object.keys(res.project.fileGroups)).toEqual(['g2']);
    expect(res.project.fileGroups.g2).toHaveLength(1);
    expect(res.diagnostics.join(' ')).toMatch(/Dropped/);
  });

  it('drops a wrong-shaped entry in every collection the normaliser reads, rather than throwing', async () => {
    // The class, not the instance: `boards: [null]` reached b.serialBaudRate and threw, so the reader got an
    // unhandled rejection and no notice. Every collection gets a non-object entry here.
    const hostile = {
      format: 'tarboush-project',
      version: 1,
      name: 'wrong shapes everywhere',
      boards: [null, { id: 'b1', boardKind: 'esp32-c3', activeFileGroupId: 'g1' }, 7],
      components: [null, 5, { id: 'led1', kind: 'led' }],
      wires: [null, 'not-a-wire', { id: 'w1', from: { compId: 'b1', pinId: 'gpio2' }, to: { compId: 'led1', pinId: 'anode' } }],
      fileGroups: { g1: [null, { name: 'main.c', content: 'int main(void){return 0;}' }] },
      sourceDirs: [null, 'not-an-object'],
      simulation: 'not-an-object',
      customBoards: [null, 3],
    };
    const payload = `${SHARE_VERSION_PLAIN}.${toBase64Url(new TextEncoder().encode(JSON.stringify(hostile)))}`;
    const res = await decodeSharePayload(payload, nodeCodec);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.project.boards.map((b) => b.id)).toEqual(['b1']);
    expect(res.project.components.map((c) => c.kind)).toEqual(['led']);
    expect(res.project.wires).toHaveLength(1);
    expect(Object.keys(res.project.fileGroups)).toEqual(['g1']);
    expect(res.project.fileGroups.g1).toHaveLength(1);
    expect(res.project.customBoards ?? []).toHaveLength(0);
    expect(res.diagnostics.join(' ')).toMatch(/Dropped 2 board entries/);
    expect(res.diagnostics.join(' ')).toMatch(/Dropped 2 custom board entries/);
  });

  it('refuses a link whose project makes the normaliser throw, instead of rejecting', async () => {
    // The guard is the fix; this is the promise. Whatever a future shape does to the normaliser, the decoder refuses
    // and the route shows a notice, instead of an unhandled rejection with a blank editor.
    const payload = `${SHARE_VERSION_PLAIN}.${toBase64Url(new TextEncoder().encode(JSON.stringify({ boards: [] })))}`;
    const boom = () => {
      throw new TypeError('a shape nobody guarded');
    };
    const res = await decodeSharePayload(payload, nodeCodec, boom);
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.reason).toBe('not-a-project');
  });

  it('refuses a project from a newer build instead of normalising it', async () => {
    const future = { format: 'tarboush-project', version: PROJECT_FORMAT_VERSION + 1, name: 'future', boards: [] };
    const payload = `${SHARE_VERSION_PLAIN}.${toBase64Url(new TextEncoder().encode(JSON.stringify(future)))}`;
    const res = await decodeSharePayload(payload, nodeCodec);
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.reason).toBe('too-new');
    expect(shareLinkNotice('too-new', 'it was saved by a newer version of Circuit Studio')).toContain('.tcs');
  });

  it('opens an older version, which is what the diagnostics are for', async () => {
    const older = { format: 'tarboush-project', version: 1, name: 'older', boards: [] };
    expect(projectVersionRefusal(older)).toBeNull();
    const res = await decodeSharePayload(`${SHARE_VERSION_PLAIN}.${toBase64Url(new TextEncoder().encode(JSON.stringify(older)))}`, nodeCodec);
    expect(res.ok).toBe(true);
  });

  it('reads a version that is not a number as the current one, and says so', () => {
    const { project, diagnostics } = normalizeTcsProject({ format: 'tarboush-project', version: 'banana', boards: [] });
    expect(project.version).toBe(PROJECT_FORMAT_VERSION);
    expect(diagnostics.join(' ')).toMatch(/not a version number/);
  });

  it('refuses a codec whose unbounded inflate would hand back a whole project', async () => {
    // The decoder has to use the bounded path. This codec is the bait: its
    // unbounded member returns a valid project and its bounded member refuses.
    // A decoder reverted to inflate-then-measure would load the project here and
    // this test would pass a project instead of a refusal.
    const project = demoProject();
    const json = JSON.stringify(project);
    const bait: ShareCodec = {
      deflate: async (b) => new Uint8Array(deflateRawSync(Buffer.from(b))),
      inflate: async () => new TextEncoder().encode(json),
      inflateStream: async () => { throw new Error(INFLATE_LIMIT); },
    };
    const enc = await encodeSharePayload(project, bait);
    expect(enc.ok).toBe(true);
    if (!enc.ok) return;
    expect(enc.compressed).toBe(true);

    const res = await decodeSharePayload(enc.payload, bait);
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.reason).toBe('too-big');
  });

  it('refuses a codec that ignores its limit and returns an oversized array', async () => {
    // An implementation can satisfy the required method and still ignore the
    // limit. The decoder measures what it gets back, so this is refused anyway.
    const project = demoProject();
    const overLimit = new TextEncoder().encode(
      JSON.stringify({ format: 'tarboush-project', version: 1, name: 'over', boards: [], pad: 'a'.repeat(MAX_SHARE_DECODED_BYTES + 16) }),
    );
    const lax: ShareCodec = {
      deflate: async (b) => new Uint8Array(deflateRawSync(Buffer.from(b))),
      inflate: async () => overLimit,
      inflateStream: async () => overLimit,
    };
    const enc = await encodeSharePayload(project, lax);
    expect(enc.ok).toBe(true);
    if (!enc.ok) return;

    const res = await decodeSharePayload(enc.payload, lax);
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.reason).toBe('too-big');
  });

  it('treats a bad limit value as a damaged codec, not as a payload that is too big', async () => {
    // ERR_OUT_OF_RANGE means the limit we passed was wrong, which is our bug. It
    // must not be reported to the reader as a property of the payload.
    const broken: ShareCodec = {
      deflate: async (b) => new Uint8Array(deflateRawSync(Buffer.from(b))),
      inflate: async () => new Uint8Array(),
      inflateStream: async () => {
        const e = new Error('The value of "options.maxOutputLength" is out of range');
        (e as { code?: string }).code = 'ERR_OUT_OF_RANGE';
        throw e;
      },
    };
    const enc = await encodeSharePayload(demoProject(), broken);
    expect(enc.ok).toBe(true);
    if (!enc.ok) return;
    const res = await decodeSharePayload(enc.payload, broken);
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.reason).toBe('damaged');
  });

  it('refuses to build a link that no chat app would carry, and says why', async () => {
    const project = demoProject();
    // A board with an embedded firmware image is the realistic way to get here.
    project.boards[0].firmwareBinary = {
      name: 'app.bin',
      size: 400_000,
      base64: 'A'.repeat(400_000),
    } as unknown as NonNullable<TcsProject['boards'][0]['firmwareBinary']>;

    const enc = await encodeSharePayload(project, null);
    expect(enc.ok).toBe(false);
    if (enc.ok) return;
    expect(enc.reason).toBe('too-big');
    expect(enc.chars).toBeGreaterThan(MAX_SHARE_URL_CHARS);
    expect(enc.message).toContain('.tcs');
    expect(shareLinkNotice('too-big', 'detail')).toContain('.tcs');
  });

  it('gives a sentence a person can act on for each failure', () => {
    expect(shareLinkNotice('damaged', 'the payload is not JSON')).toContain('.tcs');
    expect(shareLinkNotice('not-a-project', 'the payload is not a Circuit Studio project')).toContain('not a Circuit Studio project');
    expect(shareLinkNotice('malformed', 'unknown link version "9"')).toContain('unknown link version');
    expect(shareLinkNotice('empty', '')).toContain('no project');
  });
});
