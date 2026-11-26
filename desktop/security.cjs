// Electron hardening, kept free of `electron` imports so it can be unit-tested with plain objects.
// Rules follow the Electron security checklist: deny permissions by default, never navigate away from the app,
// never let the renderer create windows or webviews, and send a strict Content-Security-Policy.

/** Hosts the renderer may call with fetch(). Gemini API (AI panel) and the public datasheet lookups. */
const CONNECT_HOSTS = [
  'https://generativelanguage.googleapis.com',
  'https://archive.org',
  'https://en.wikipedia.org',
];

/** Permissions the app really uses, and only for its own origin: the camera preview and copy-to-clipboard. */
const ALLOWED_PERMISSIONS = new Set(['media', 'clipboard-sanitized-write']);

function buildCsp() {
  return [
    "default-src 'none'",
    "script-src 'self'",
    // React sets inline style attributes everywhere; scripts stay locked to 'self'.
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data:",
    "media-src 'self' blob: mediastream:",
    `connect-src 'self' ${CONNECT_HOSTS.join(' ')}`,
    // Datasheet viewer embeds archive.org books.
    'frame-src https://archive.org',
    "worker-src 'self' blob:",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ].join('; ');
}

/** The one bundled worker script (vite emits it at exactly this name, see esp32simWorkerBuild in vite.config.ts). */
const ESP32SIM_WORKER_PATH = '/assets/esp32simWorker.js';

/**
 * CSP for the worker script response only (a worker runs under the CSP of its own script response). It differs from the
 * page CSP in one thing: 'wasm-unsafe-eval' lets the worker compile WebAssembly. No eval, no network, no blob or remote
 * script, no nested workers.
 */
function buildWorkerCsp() {
  return [
    "default-src 'none'",
    "script-src 'self' 'wasm-unsafe-eval'",
    "connect-src 'none'",
    "worker-src 'none'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ].join('; ');
}

/** Headers for every response of the loopback server. */
function securityHeaders() {
  return {
    'Content-Security-Policy': buildCsp(),
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Permissions-Policy': 'camera=(self), microphone=(), geolocation=(), usb=(), serial=(), payment=()',
  };
}

/**
 * Headers for the response to `rawUrl` (req.url as received). Only the exact canonical worker path, byte for byte, gets the
 * worker CSP: a query, fragment, case change, encoding, dot segments or a repeated slash all keep the page CSP.
 */
function securityHeadersFor(rawUrl) {
  const h = securityHeaders();
  if (typeof rawUrl === 'string' && rawUrl === ESP32SIM_WORKER_PATH) h['Content-Security-Policy'] = buildWorkerCsp();
  return h;
}

function originOf(url) {
  try {
    const u = new URL(String(url));
    return u.protocol === 'file:' ? 'file://' : u.origin;
  } catch {
    return null;
  }
}

/**
 * @param {{ setPermissionRequestHandler: Function, setPermissionCheckHandler: Function }} session
 * @param {() => string[]} getAppOrigins  origins of the app itself (the loopback server, or "file://")
 * @param {{ take: Function, allows: Function } | undefined} consent  per-kind single-use consent store (consent.cjs). Without it, media is always denied.
 */
function hardenSession(session, getAppOrigins, consent) {
  const fromApp = (url) => {
    const o = originOf(url);
    return o !== null && getAppOrigins().includes(o);
  };
  // `media` means camera and/or microphone (and speakers). The app needs the camera and the microphone, one at a time, so a
  // request is allowed only when it asks for exactly ['video'] or exactly ['audio'] AND a matching consent entry exists. A mixed, empty or detail-less request is denied.
  // Returns the single kind ('video' or 'audio') a request asks for, or null (empty, mixed, or anything else).
  const requestKind = (details) => (Array.isArray(details?.mediaTypes) && details.mediaTypes.length === 1 && (details.mediaTypes[0] === 'video' || details.mediaTypes[0] === 'audio') ? details.mediaTypes[0] : null);
  // The check handler gets a single `mediaType` ('video' | 'audio' | 'unknown'); 'video' and 'audio' pass only while a consent entry of that kind exists.
  const checkKind = (details) => (details?.mediaType === 'video' || details?.mediaType === 'audio' ? details.mediaType : null);
  session.setPermissionRequestHandler((_wc, permission, callback, details) => {
    const base = ALLOWED_PERMISSIONS.has(permission) && fromApp(details?.requestingUrl ?? _wc?.getURL?.());
    if (!base) return callback(false);
    if (permission !== 'media') return callback(true);
    // Consent is taken last, so a request denied for any other reason does not use up the user's one-time consent.
    const kind = requestKind(details);
    callback(kind !== null && !!consent && consent.take(kind) !== null);
  });
  session.setPermissionCheckHandler((_wc, permission, requestingOrigin, details) =>
    ALLOWED_PERMISSIONS.has(permission) && fromApp(requestingOrigin) && (permission !== 'media' || (checkKind(details) !== null && !!consent && consent.allows(checkKind(details)))));
  // file:// pages (fallback when the loopback server cannot start) get no headers from us, so add the CSP here.
  if (session.webRequest && typeof session.webRequest.onHeadersReceived === 'function') {
    session.webRequest.onHeadersReceived((details, callback) => {
      const headers = { ...(details.responseHeaders ?? {}) };
      if (String(details.url).startsWith('file:')) headers['Content-Security-Policy'] = [buildCsp()];
      callback({ responseHeaders: headers });
    });
  }
}

/**
 * @param {*} contents  a WebContents
 * @param {{ isAppUrl: (url: string) => boolean, openExternal: (url: string) => void }} opts
 */
function hardenWebContents(contents, { isAppUrl, openExternal }) {
  const external = (url) => {
    try {
      const u = new URL(url);
      if (u.protocol === 'https:') openExternal(url); // http:// is not handed to the OS browser
    } catch {
      /* not a URL: ignore */
    }
  };
  contents.on('will-navigate', (event, url) => {
    if (isAppUrl(url)) return;
    event.preventDefault();
    external(url);
  });
  contents.on('will-redirect', (event, url) => {
    if (!isAppUrl(url)) event.preventDefault();
  });
  contents.on('will-attach-webview', (event) => event.preventDefault());
  contents.setWindowOpenHandler(({ url }) => {
    external(url);
    return { action: 'deny' };
  });
}

module.exports = { buildCsp, buildWorkerCsp, securityHeadersFor, ESP32SIM_WORKER_PATH, securityHeaders, hardenSession, hardenWebContents, originOf, ALLOWED_PERMISSIONS, CONNECT_HOSTS };
