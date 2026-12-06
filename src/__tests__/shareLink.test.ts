import { deflateRawSync, inflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import {
  MAX_SHARE_DECODED_BYTES,
  MAX_SHARE_URL_CHARS,
  SHARE_VERSION_COMPRESSED,
  SHARE_VERSION_PLAIN,
  buildShareUrl,
  decodeSharePayload,
  encodeSharePayload,
  fromBase64Url,
  readSharePayload,
  shareLinkNotice,
  toBase64Url,
  type ShareCodec,
} from '../services/shareLink';
import { normalizeTcsProject } from '../services/exportService';
import type { TcsProject } from '../types/circuit';

/** Deterministic stand-in for the browser codec, so both payload shapes run here. */
const nodeCodec: ShareCodec = {
  deflate: async (b) => new Uint8Array(deflateRawSync(Buffer.from(b))),
  inflate: async (b) => new Uint8Array(inflateRawSync(Buffer.from(b))),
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

  it('refuses a payload that expands past the size limit instead of inflating it', async () => {
    const bomb: ShareCodec = {
      deflate: async (b) => b,
      inflate: async () => new Uint8Array(MAX_SHARE_DECODED_BYTES + 1),
    };
    const enc = await encodeSharePayload(demoProject(), bomb);
    expect(enc.ok).toBe(true);
    if (!enc.ok) return;
    const res = await decodeSharePayload(enc.payload, bomb);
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
