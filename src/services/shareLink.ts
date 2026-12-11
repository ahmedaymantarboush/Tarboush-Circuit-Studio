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
 * The link carries whatever the project holds: its circuit, its sources and,
 * when a board has one, an embedded firmware image, because the payload is the
 * project's own JSON. What a browser does with that is decided by the board: a
 * project without an image runs its source through the source interpreter, and
 * a project that carries an image runs that image on the browser's limited
 * built-in executor instead. Neither of those is a build, which is why building
 * real ESP32 firmware needs the desktop app. A large embedded image is also
 * what usually pushes a project past what a link can carry, which is what
 * `tooBigMessage` says when it refuses.
 */
import type { TcsProject } from '../types/circuit';
import { normalizeTcsProject, projectVersionRefusal } from './exportService';

/**
 * The one sentence the Share dialog shows about what a link does. Approved
 * wording: it promises the circuit and the source, says what the browser does
 * with each kind of project (the ESP32 runs the source through the source
 * interpreter, a project carrying an uploaded image runs that image on the
 * limited built-in executor instead), and keeps building real ESP32 firmware
 * on the desktop app. Do not widen it to promise that the link runs or builds
 * firmware, and do not narrow it to the desktop app alone: both in-browser
 * paths are real.
 *
 * It names the chip's own labels rather than phrases of its own, so a reader
 * can match the dialog to the chip beside the canvas. The copy test pins the
 * source interpreter's exact text and fails if the chip's label changes and
 * this sentence does not follow it.
 */
export const SHARE_LINK_SENTENCE =
  "The link opens this circuit and its source in any browser, with nothing installed. On ESP32 the browser runs the project's source through the source interpreter, which is the name the chip shows; an ESP32 project that carries an uploaded image runs that image on the browser's limited built-in executor instead; building real ESP32 firmware needs the desktop app.";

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

/**
 * Longest payload we will look at before decoding it. A link we build is under
 * 60,000 characters, so this is roomy; what it stops is a link that is megabytes
 * of base64 arriving from somewhere else, decoded and inflated just to be
 * refused afterwards. The refusal has to cost nothing.
 */
export const MAX_SHARE_ENCODED_CHARS = 1_000_000;

/** Thrown when a payload inflates past the limit. Caught and turned into a refusal. */
export const INFLATE_LIMIT = 'share payload expands beyond the limit';

export interface ShareCodec {
  deflate: (bytes: Uint8Array) => Promise<Uint8Array>;
  /**
   * Unbounded inflate. The decoder never calls it: it stays on the interface so
   * a test can hand in a codec that would happily return a whole project here,
   * which is how the decoder's use of the bounded path is pinned. If this member
   * ever disappears, that test has to be rewritten around something else, and
   * that is worth knowing.
   */
  inflate: (bytes: Uint8Array) => Promise<Uint8Array>;
  /**
   * Inflate, stopping as soon as the output passes `limit`, and throw with
   * INFLATE_LIMIT as the message when it does.
   *
   * Required, not optional, on purpose: making it required means omitting the
   * method is a type error rather than a convention someone can drop. It does
   * not stop an implementation from ignoring the limit, which is why the decoder
   * also checks the size of what it gets back.
   */
  inflateStream: (bytes: Uint8Array, limit: number) => Promise<Uint8Array>;
}

export type ShareEncodeResult =
  | { ok: true; payload: string; chars: number; compressed: boolean }
  | { ok: false; reason: 'too-big'; payload: string; chars: number; compressed: boolean; message: string };

export type ShareDecodeFailure = 'empty' | 'malformed' | 'damaged' | 'too-big' | 'not-a-project' | 'too-new';

export type ShareDecodeResult =
  | { ok: true; project: TcsProject; diagnostics: string[] }
  | { ok: false; reason: ShareDecodeFailure; detail: string };

function hasCompressionStream(): boolean {
  return typeof CompressionStream === 'function' && typeof DecompressionStream === 'function';
}

/**
 * The bytes as a stream. `Blob.prototype.stream` is missing in some runtimes
 * (jsdom, for one), so the stream is built by hand when it has to be.
 */
function bytesToStream(bytes: Uint8Array): ReadableStream<Uint8Array> | null {
  const g = globalThis as unknown as { ReadableStream?: typeof ReadableStream };
  if (typeof g.ReadableStream !== 'function') return null;
  return new g.ReadableStream({
    start(controller) {
      controller.enqueue(bytes);
      controller.close();
    },
  }) as ReadableStream<Uint8Array>;
}

/** Read a byte stream, stopping the moment its output passes `limit`. */
async function readAllBounded(stream: ReadableStream<Uint8Array>, limit: number): Promise<Uint8Array> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.length === 0) continue;
      total += value.length;
      // Refuse before keeping the chunk: the limit is on memory spent, not on
      // what is reported afterwards.
      if (total > limit) throw new Error(INFLATE_LIMIT);
      chunks.push(value);
    }
  } finally {
    try {
      await reader.cancel();
    } catch {
      /* the stream is already closed */
    }
    reader.releaseLock();
  }
  const out = new Uint8Array(total);
  let o = 0;
  for (const c of chunks) {
    out.set(c, o);
    o += c.length;
  }
  return out;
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
    inflateStream: (bytes, limit) => {
      const source = bytesToStream(bytes) as ReadableStream<BufferSource> | null;
      if (!source) return Promise.reject(new Error('this runtime has no readable streams'));
      return readAllBounded(source.pipeThrough(new DecompressionStream('deflate-raw')) as ReadableStream<Uint8Array>, limit);
    },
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

/** Read a payload back. Never throws: a broken link is a notice, not a crash. */
export async function decodeSharePayload(
  payload: string,
  codec: ShareCodec | null = browserCodec(),
  /**
   * The normaliser, injectable only so a test can hand in one that throws: the wrap below is the promise that a link
   * never rejects, and a promise with no test is a promise nobody has checked.
   */
  normalize: (raw: unknown) => ReturnType<typeof normalizeTcsProject> = normalizeTcsProject,
): Promise<ShareDecodeResult> {
  if (!payload) return { ok: false, reason: 'empty', detail: 'the link carries no payload' };
  const dot = payload.indexOf('.');
  if (dot <= 0) return { ok: false, reason: 'malformed', detail: 'the link payload has no version tag' };
  const tag = payload.slice(0, dot);
  const body = payload.slice(dot + 1);
  if (tag !== SHARE_VERSION_COMPRESSED && tag !== SHARE_VERSION_PLAIN) {
    return { ok: false, reason: 'malformed', detail: `unknown link version "${tag}"` };
  }
  // Length is checked before the base64 is decoded, so an oversized link costs a
  // string length, not a decode and an inflate.
  if (body.length > MAX_SHARE_ENCODED_CHARS) {
    return { ok: false, reason: 'too-big', detail: 'the payload is longer than a link is allowed to be' };
  }
  const raw = fromBase64Url(body);
  if (!raw) return { ok: false, reason: 'malformed', detail: 'the link payload is not valid base64url' };
  let bytes: Uint8Array = raw;
  if (tag === SHARE_VERSION_COMPRESSED) {
    if (!codec) return { ok: false, reason: 'damaged', detail: 'this link is compressed and this browser cannot decompress it' };
    try {
      bytes = await codec.inflateStream(raw, MAX_SHARE_DECODED_BYTES);
    } catch (e) {
      if (e instanceof Error && e.message === INFLATE_LIMIT) {
        return { ok: false, reason: 'too-big', detail: 'the compressed payload expands past the size a link is allowed to hold' };
      }
      return { ok: false, reason: 'damaged', detail: 'the compressed payload could not be read' };
    }
    // The codec is required to bound, but a codec is code: an implementation that
    // ignores its limit compiles fine. The array already exists by now, so
    // measuring it costs nothing, and this is the only thing that catches such an
    // implementation - the memory is spent either way, but the link is refused.
    if (bytes.length > MAX_SHARE_DECODED_BYTES) {
      return { ok: false, reason: 'too-big', detail: 'the compressed payload expands past the size a link is allowed to hold' };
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
  // A project from a newer build is refused, not normalised: this build would
  // drop fields it does not know and open a circuit that is not the one sent.
  const tooNew = projectVersionRefusal(parsed);
  if (tooNew) return { ok: false, reason: 'too-new', detail: tooNew };
  // The normaliser drops the shapes it knows about; this is the promise that none of them can throw. A shape it
  // misses later becomes a refusal here, not an unhandled rejection in the route.
  let normalized: ReturnType<typeof normalizeTcsProject>;
  try {
    normalized = normalize(parsed);
  } catch {
    return { ok: false, reason: 'not-a-project', detail: 'the payload has a part whose shape this build cannot read' };
  }
  const { project, diagnostics } = normalized;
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
    case 'too-new':
      return `This link was not opened: ${detail}. Open the .tcs file in the newer version of Circuit Studio instead.`;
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
