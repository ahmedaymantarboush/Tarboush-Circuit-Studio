# Security/backend: official docs review (2026-11-25)

Scope: Electron desktop wrapper, Capacitor mobile shell, local studio backend (server/), Gemini integration, secrets, injection, path traversal.

## Docs actually opened

1. Electron Security checklist - https://www.electronjs.org/docs/latest/tutorial/security
2. Electron Process Sandboxing - https://www.electronjs.org/docs/latest/tutorial/sandbox
3. Electron Context Isolation - https://www.electronjs.org/docs/latest/tutorial/context-isolation
4. Capacitor Security Best Practices - https://capacitorjs.com/docs/guides/security
5. Express Production Best Practices: Security - https://expressjs.com/en/advanced/best-practice-security.html (reference only; our backend is a custom node:http server, not Express)
6. Using Gemini API keys - https://ai.google.dev/gemini-api/docs/api-key
7. OWASP Path Traversal - https://owasp.org/www-community/attacks/Path_Traversal

## What the docs confirm about the current design

- `contextIsolation: true` + `nodeIntegration: false` (desktop/main.cjs:20-21) match checklist items 2-3. The preload (desktop/preload.cjs) exposes only three static strings via contextBridge and no ipcRenderer, which is the pattern the Context Isolation doc marks as safe.
- No IPC channels exist at all, so checklist item 17 (validate IPC senders) is currently N/A. If IPC is ever added, validate `senderFrame` per origin from day one.
- `setWindowOpenHandler` denies all new windows and only forwards http(s) URLs to `shell.openExternal` (desktop/main.cjs:53-57), matching items 14-15 as long as the scheme filter stays http/https-only.
- The studio backend (server/api.mjs) requires a loopback Host plus the custom `x-studio-request` header (DNS-rebinding / CSRF guard), caps request bodies at 20 MB, and validates the `/ai/web/generate` conversation shape. Consistent with the "do not trust user input" section of the Express doc, applied to our custom server.
- Path traversal posture matches OWASP's "accept known good, normalize before file I/O": `safeFolder` (server/git.mjs:8-13) uses a strict allowlist regex plus `..` rejection, and `serveStatic` (desktop/localServer.cjs) normalizes and enforces the webRoot prefix.
- Secrets on disk are written mode 0o600: GitHub token (server/git.mjs:38), Gemini web capture (server/geminiWeb.mjs:182).
- No Gemini API key is embedded anywhere; AI calls go through the local backend, the "backend proxy" pattern both the Capacitor doc and the Gemini API key doc recommend over client-side keys.

## Where the current code disagrees with the docs

1. **`sandbox: false`** (desktop/main.cjs:22). Checklist item 4 and the Process Sandboxing doc: sandboxed renderers are the default since Electron 20 and should stay on. Our preload only calls `require('electron')`, exactly what a sandboxed preload may do, so `sandbox: true` should be adoptable as-is. The p0/esp32sim-spike worker already proves the sandboxed pattern (25/25 isolation checks).
2. **Electron 33.4.11 pinned** (desktop/package-lock.json). Checklist item 16: use a current version; only the latest few majors get security fixes, and 33 is outside that window. Upgrade one major at a time per the doc.
3. **No Content-Security-Policy anywhere**: index.html has no CSP meta tag, and the loopback server sets no CSP header. Checklist item 7 and the Capacitor doc both call for one; the `file://` fallback path can only get it via a meta tag. The spike's CSP (`default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; connect-src 'self'; style-src 'self'`) is a proven template from our own repo.
4. **`android.allowMixedContent: true`** (mobile/capacitor.config.json). The Capacitor doc says apps should only talk to https endpoints; mixed content is a dev convenience and should be removed or scoped before release.
5. **No `setPermissionRequestHandler`, no `will-navigate` handler** (desktop/main.cjs). Checklist items 5 and 13: Electron auto-approves all permission requests by default, and navigation from the main window is unrestricted. Risk is moderate because content is loopback/local-first, but a deny-by-default permission handler plus a 127.0.0.1 navigation allowlist is cheap insurance.
6. **`file://` fallback** (desktop/main.cjs catch branch). Checklist item 18 prefers a custom protocol over `file://`, whose pages get extra privileges. Low priority; it only fires when the local backend fails to start.
7. **Gemini integration is a replayed, undocumented batchexecute web RPC** from a user-pasted capture (server/geminiWeb.mjs header comment). No official doc supports this mechanism; it can break or be rejected at any time (the code's own comment says so). If the app moves to the official API, the Gemini doc's rules apply: read the key from the `GEMINI_API_KEY` env var, never ship keys client-side, use restricted keys (unrestricted standard keys are now rejected; auth keys are the default for new keys since May 2026). The capture file is a session credential at rest protected only by file mode; on mobile, the Capacitor doc recommends Keychain/Keystore for such tokens.

## Notes

- The Express doc is reference material: our server is node:http, so Helmet/rate-limiter advice does not map directly. The transferable items (input validation, `npm audit` dependency checks) are partially covered already.
- Simulation-side docs (ngspice manual etc.) are the Simulation team's area, not covered here.
