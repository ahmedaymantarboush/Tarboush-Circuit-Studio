'use strict';
// Scrubs secrets from any text that leaves the main process (errors, logs, IPC replies).
// Two layers: the exact secrets we know (the stored token, in its common encodings) and shapes we recognise
// (GitHub token formats, Authorization headers, userinfo in URLs), so a token we were never told about is still removed.

const MIN_SECRET = 4;
const MASK = '[redacted]';

function variants(secret) {
  const b = (s) => Buffer.from(s).toString('base64');
  const out = new Set([secret, encodeURIComponent(secret), b(secret), b(`x-access-token:${secret}`), b(`${secret}:`)]);
  return [...out].filter((v) => v.length >= MIN_SECRET);
}

function redact(text, secrets = []) {
  let s = typeof text === 'string' ? text : String(text ?? '');
  const known = [];
  for (const sec of secrets) if (typeof sec === 'string' && sec.length >= MIN_SECRET) known.push(...variants(sec));
  known.sort((a, b) => b.length - a.length);
  for (const k of known) s = s.split(k).join(MASK);
  s = s.replace(/(authorization\s*[:=]\s*)(basic|bearer|token)\s+[^\s"',;]+/gi, `$1$2 ${MASK}`);
  s = s.replace(/\b(basic|bearer)\s+[A-Za-z0-9+/=._~-]{12,}/gi, `$1 ${MASK}`);
  s = s.replace(/\bgithub_pat_[A-Za-z0-9_]{20,}/g, MASK);
  s = s.replace(/\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}/g, MASK);
  s = s.replace(/\b([a-z][a-z0-9+.-]*:\/\/)[^\/\s@]+@/gi, '$1');
  return s;
}

// A plain, serialisable error: message and code only. No stack, no cause, no response bodies, no headers.
function redactError(err, secrets = []) {
  let message = 'unknown error';
  let code = 'Error';
  if (typeof err === 'string') message = err;
  else if (err && typeof err === 'object') {
    if (typeof err.message === 'string' && err.message) message = err.message;
    if (typeof err.code === 'string' && /^[A-Za-z0-9_.-]{1,64}$/.test(err.code)) code = err.code;
  }
  return { message: redact(message, secrets).slice(0, 500), code: redact(code, secrets) };
}

// Node fs errors embed the real absolute path ("ENOENT: no such file or directory, lstat '/home/me/proj'").
// Anything that goes back to the renderer maps them to a fixed sentence and strips any path that is left.
const FS_MESSAGES = {
  ENOENT: 'File or folder not found.', ENOTDIR: 'Not a folder.', EISDIR: 'That is a folder, not a file.',
  EACCES: 'Permission denied.', EPERM: 'Permission denied.', EEXIST: 'Already exists.', ENOSPC: 'The disk is full.', EMFILE: 'Too many open files.',
};
function fsMessage(e) { const c = e && typeof e.code === 'string' ? e.code : ''; return FS_MESSAGES[c] || null; }
// An absolute path (posix or drive-letter) that is not part of a URL; URLs have ':' or '/' or a word character right before their slashes.
const PATH_RE = /(?:(?<![\w:/.>)\]-])\/(?:[^\s'"`<>|:*?]+\/)*[^\s'"`<>|:*?]*|(?<![A-Za-z0-9])[A-Za-z]:[\\/](?![\\/])[^\s'"`<>|:*?]*)/g;
function scrubPaths(text) { return String(text).replace(PATH_RE, '<path>'); }

module.exports = { redact, redactError, MASK, fsMessage, scrubPaths, FS_MESSAGES };
