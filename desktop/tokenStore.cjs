'use strict';
// GitHub token storage (main process only). The token is encrypted with Electron safeStorage (OS keychain) and the
// ciphertext is the only thing written to disk. Without OS encryption it lives in memory for this session and nothing
// is written. There is no way to read the token over IPC: only main-process code calls get().
const nodeFs = require('node:fs');
const path = require('node:path');

const BLOB = 'github-token.bin';
const SESSION_WARNING = 'OS secure storage is not available here, so the token is kept in memory for this session only and is not saved to disk. You will need to enter it again next time.';

function validateToken(t) {
  // Messages never include the value.
  if (typeof t !== 'string' || t.length < 8 || t.length > 255 || !/^[\x21-\x7e]+$/.test(t)) {
    throw new Error('The token must be 8 to 255 visible characters with no spaces.');
  }
  return t;
}

function createTokenStore({ safeStorage, userDataDir, fs = nodeFs, blobName = BLOB, validate = validateToken }) {
  if (!/^[A-Za-z0-9._-]{1,80}\.bin$/.test(blobName)) throw new Error('Invalid blob name.');
  const file = path.join(userDataDir, blobName);
  let mem = null;
  let loaded = false;

  const available = () => {
    try { return !!safeStorage && typeof safeStorage.isEncryptionAvailable === 'function' && safeStorage.isEncryptionAvailable() === true; } catch { return false; }
  };

  function load() {
    if (loaded) return;
    loaded = true;
    if (!available()) return;
    try {
      if (!fs.existsSync(file)) return;
      const t = safeStorage.decryptString(fs.readFileSync(file));
      if (typeof t === 'string' && t) mem = t;
    } catch {
      mem = null; // corrupt or from another machine/user: treat as not connected
    }
  }

  return {
    save(token) {
      validate(token);
      if (available()) {
        let blob;
        try { blob = safeStorage.encryptString(token); } catch { throw new Error('Could not save the token to the OS keychain.'); }
        const tmp = `${file}.tmp`;
        try {
          fs.mkdirSync(userDataDir, { recursive: true });
          fs.writeFileSync(tmp, blob, { mode: 0o600 });
          fs.renameSync(tmp, file);
        } catch {
          try { fs.rmSync(tmp, { force: true }); } catch { /* ignore */ }
          throw new Error('Could not save the token to the OS keychain.');
        }
      }
      mem = token;
      loaded = true;
    },
    /** Main process only. Never expose over IPC. */
    get() { load(); return mem; },
    status() {
      load();
      return available() ? { connected: mem !== null, storage: 'os-keychain' } : { connected: mem !== null, storage: 'session-only', warning: SESSION_WARNING, warningCode: 'session-only' };
    },
    clear() {
      mem = null; loaded = true;
      try { fs.rmSync(file, { force: true }); } catch { /* ignore */ }
    },
  };
}

module.exports = { createTokenStore, validateToken, SESSION_WARNING };
