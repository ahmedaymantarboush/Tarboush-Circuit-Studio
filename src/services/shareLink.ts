/**
 * Share links: a project carried in the URL fragment.
 *
 * The payload rides in the hash, so it never reaches a server: the page is the
 * only thing that reads it. It goes through `normalizeTcsProject` on the way in,
 * the same path a `.tcs` file takes, because a link is untrusted input exactly
 * like a file is.
 *
 * Two payload shapes, both tagged so an old link keeps working:
 *   `1.<base64url(deflate-raw(json))>`   when CompressionStream is available
 *   `1u.<base64url(json)>`              when it is not (older browsers, tests)
 *
 * The link carries the circuit and its sources. It does not carry a compiled
 * firmware image by design: the browser cannot build one, so a shared circuit
 * runs its firmware on the desktop app.
 */
import type { TcsProject } from '../types/circuit';
import { normalizeTcsProject } from './exportService';

/**
 * The one sentence the Share dialog shows about what a link does. Approved
 * wording: it promises the circuit and the source, and puts firmware on the
 * desktop, which is where it runs. Do not widen it to promise that the link
 * runs firmware, and do not promise a build button until that path has been
 * driven end to end by a person.
 */
export const SHARE_LINK_SENTENCE =
  'The link opens this circuit and its source in any browser, with nothing installed. Building and running firmware happens in the desktop app, where the engine executes it.';

/** Query parameter that carries the payload, in the hash: `#/editor?p=...`. */
export const SHARE_PARAM = 'p';
export const SHARE_VERSION_COMPRESSED = '1';
export const SHARE_VERSION_PLAIN = '1u';

/**
 * Longest link we will build. WhatsApp refuses a message above 65,536
 * characters and email clients wrap long URLs, so a link that is not
 * comfortably under that is a link that arrives broken.
 */
export const MAX_SHARE_URL_CHARS = 60_000;

/** Largest payload we will decode. A link is untrusted input. */
export const MAX_SHARE_DECODED_BYTES = 8 * 1024 * 1024;

export interface ShareCodec {
  deflate: (bytes: Uint8Array) => Promise<Uint8Array>;
  inflate: (bytes: Uint8Array) => Promise<Uint8Array>;
}

export type ShareEncodeResult =
  | { ok: true; payload: string; chars: number; compressed: boolean }
  | { ok: false; reason: 'too-big'; payload: string; chars: number; compressed: boolean; message: string };

export type ShareDecodeFailure = 'empty' | 'malformed' | 'damaged' | 'too-big' | 'not-a-project';

export type ShareDecodeResult =
  | { ok: true; project: TcsProject; diagnostics: string[] }
  | { ok: false; reason: ShareDecodeFailure; detail: string };

function hasCompressionStream(): boolean {
  return typeof CompressionStream === 'function' && typeof DecompressionStream === 'function';
}

/** The browser's own codec, or null where it does not exist. */
export function browserCodec(): ShareCodec | null {
  if (!hasCompressionStream()) return null;
  const pipe = (bytes: Uint8Array, stream: CompressionStream | DecompressionStream) =>
    new Response(new Blob([bytes as unknown as BlobPart]).stream().pipeThrough(stream))
      .arrayBuffer()
      .then((b) => new Uint8Array(b));
  return {
    deflate: (bytes) => pipe(bytes, new CompressionStream('deflate-raw')),
    inflate: (bytes) => pipe(bytes, new DecompressionStream('deflate-raw')),
  };
}

const B64URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

/** base64url without padding. Chunked so a large project cannot blow the stack. */
export function toBase64Url(bytes: Uint8Array): string {
  let out = '';
  let i = 0;
  for (; i + 2 < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
    out += B64URL[(n >> 18) & 63] + B64URL[(n >> 12) & 63] + B64URL[(n >> 6) & 63] + B64URL[n & 63];
  }
  const rest = bytes.length - i;
  if (rest === 1) {
    const n = bytes[i] << 16;
    out += B64URL[(n >> 18) & 63] + B64URL[(n >> 12) & 63];
  } else if (rest === 2) {
    const n = (bytes[i] << 16) | (bytes[i + 1] << 8);
    out += B64URL[(n >> 18) & 63] + B64URL[(n >> 12) & 63] + B64URL[(n >> 6) & 63];
  }
  return out;
}

/** Strict inverse: anything outside the alphabet, or a length that cannot exist, is refused. */
export function fromBase64Url(text: string): Uint8Array | null {
  if (text.length % 4 === 1) return null;
  const out = new Uint8Array(Math.floor((text.length * 3) / 4));
  let acc = 0;
  let bits = 0;
  let o = 0;
  for (let i = 0; i < text.length; i++) {
    const v = B64URL.indexOf(text[i]);
    if (v < 0) return null;
    acc = (acc << 6) | v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[o++] = (acc >> bits) & 0xff;
    }
  }
  return out.subarray(0, o);
}

function tooBigMessage(chars: number): string {
  return `This project is too large for a link: the link would be ${chars.toLocaleString()} characters, and a link has to stay under ${MAX_SHARE_URL_CHARS.toLocaleString()} to survive a chat app or an email client. Send the .tcs file instead. A project with an embedded firmware image is usually the reason.`;
}

/**
 * Turn a project into a payload. `codec` exists so a test can exercise both
 * shapes on a runtime where CompressionStream is present.
 */
export async function encodeSharePayload(
  project: TcsProject,
  codec: ShareCodec | null = browserCodec(),
): Promise<ShareEncodeResult> {
  const json = new TextEncoder().encode(JSON.stringify(project));
  let bytes: Uint8Array = json;
  let compressed = false;
  let tag = SHARE_VERSION_PLAIN;
  if (codec) {
    try {
      bytes = await codec.deflate(json);
      compressed = true;
      tag = SHARE_VERSION_COMPRESSED;
    } catch {
      bytes = json;
      compressed = false;
      tag = SHARE_VERSION_PLAIN;
    }
  }
  const payload = `${tag}.${toBase64Url(bytes)}`;
  const chars = payload.length;
  if (chars > MAX_SHARE_URL_CHARS) {
    return { ok: false, reason: 'too-big', payload, chars, compressed, message: tooBigMessage(chars) };
  }
  return { ok: true, payload, chars, compressed };
}

async function inflateBounded(bytes: Uint8Array, codec: ShareCodec): Promise<Uint8Array> {
  const out = await codec.inflate(bytes);
  if (out.length > MAX_SHARE_DECODED_BYTES) throw new Error('share payload expands beyond the limit');
  return out;
}

/** Read a payload back. Never throws: a broken link is a notice, not a crash. */
export async function decodeSharePayload(
  payload: string,
  codec: ShareCodec | null = browserCodec(),
): Promise<ShareDecodeResult> {
  if (!payload) return { ok: false, reason: 'empty', detail: 'the link carries no payload' };
  const dot = payload.indexOf('.');
  if (dot <= 0) return { ok: false, reason: 'malformed', detail: 'the link payload has no version tag' };
  const tag = payload.slice(0, dot);
  const body = payload.slice(dot + 1);
  if (tag !== SHARE_VERSION_COMPRESSED && tag !== SHARE_VERSION_PLAIN) {
    return { ok: false, reason: 'malformed', detail: `unknown link version "${tag}"` };
  }
  const raw = fromBase64Url(body);
  if (!raw) return { ok: false, reason: 'malformed', detail: 'the link payload is not valid base64url' };
  let bytes: Uint8Array = raw;
  if (tag === SHARE_VERSION_COMPRESSED) {
    if (!codec) return { ok: false, reason: 'damaged', detail: 'this link is compressed and this browser cannot decompress it' };
    try {
      bytes = await inflateBounded(raw, codec);
    } catch {
      return { ok: false, reason: 'damaged', detail: 'the compressed payload could not be read' };
    }
  } else if (raw.length > MAX_SHARE_DECODED_BYTES) {
    return { ok: false, reason: 'too-big', detail: 'the payload is larger than a link is allowed to be' };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return { ok: false, reason: 'damaged', detail: 'the payload is not JSON' };
  }
  if (!parsed || typeof parsed !== 'object' || !Array.isArray((parsed as { boards?: unknown }).boards)) {
    return { ok: false, reason: 'not-a-project', detail: 'the payload is not a Circuit Studio project' };
  }
  const { project, diagnostics } = normalizeTcsProject(parsed);
  return { ok: true, project, diagnostics };
}

/** The payload in a `#/editor?p=...` hash, or null. */
export function readSharePayload(hash: string): string | null {
  if (!hash) return null;
  const q = hash.indexOf('?');
  if (q < 0) return null;
  const query = hash.slice(q + 1);
  for (const part of query.split('&')) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    if (part.slice(0, eq) !== SHARE_PARAM) continue;
    try {
      return decodeURIComponent(part.slice(eq + 1));
    } catch {
      return part.slice(eq + 1);
    }
  }
  return null;
}

/** Build the URL a person can send. */
export function buildShareUrl(origin: string, payload: string): string {
  const base = (origin || 'https://tarboush.studio').replace(/\/+$/, '');
  return `${base}/#/editor?${SHARE_PARAM}=${encodeURIComponent(payload)}`;
}

/** One sentence a person can act on when a link does not load. */
export function shareLinkNotice(reason: ShareDecodeFailure, detail: string): string {
  switch (reason) {
    case 'too-big':
      return `This link was not opened: ${detail}. Ask for the .tcs file instead.`;
    case 'not-a-project':
      return `This link was not opened: ${detail}.`;
    case 'damaged':
      return `This link is damaged and was not opened: ${detail}. Ask the sender for the .tcs file.`;
    case 'malformed':
      return `This link is not a valid share link: ${detail}.`;
    case 'empty':
    default:
      return 'This link carries no project.';
  }
}
