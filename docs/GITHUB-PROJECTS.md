# GitHub projects and local folder import: design (Phase 0)

Status: design note. Nothing here is implemented yet. Windows and macOS behaviour is UNVERIFIED until a person runs the checklist in docs/DESKTOP-TESTING.md.

## Goals
1. Link a project to a GitHub repository (public or private) and do normal git work: clone, status, diff, add/commit, branches, pull, push.
2. Open any local folder from disk as a project (not only projects created inside the app).

## Hard rules (from the owner)
- The GitHub token is stored only in OS secure storage via Electron `safeStorage`. Never in project files, logs, URLs, error text, IPC payloads to the renderer, or `.git/config`.
- If `safeStorage.isEncryptionAvailable()` is false (for example Linux without libsecret): keep the token in main-process memory for the session only, show a clear warning, never write a plaintext file.
- Folder import on desktop: explicit user pick, path validation, no access outside the chosen root.
- Web build degrades gracefully: File System Access API where available, otherwise the entry is hidden with a one-line explanation. Token storage on web is out of scope (GitHub linking is desktop only in v1).
- Never force-push. No history rewriting. Conflicts are reported, never auto-resolved.
- Licences: MIT/Apache only. Library choice: `isomorphic-git` (MIT).

## Architecture
Everything touching the token, the disk or git runs in the Electron main process. The renderer gets a narrow API through the existing `contextBridge` preload.

```
renderer (UI)  --IPC allowlist-->  main: vcs service  --> isomorphic-git --> sandboxed fs adapter --> chosen root only
                                         |--> tokenStore (safeStorage) --> credential callback (onAuth)
```

### Token store (`desktop/tokenStore.cjs`)
- `save(token)`: validates shape (non-empty, no whitespace, length cap), encrypts with `safeStorage.encryptString`, writes the ciphertext blob under `app.getPath('userData')`. If encryption is unavailable: memory only.
- `get()` is main-process only. It is never exposed over IPC.
- `status()` returns `{ connected, storage: 'os-keychain' | 'session-only', warning?, warningCode?: 'session-only' }`. It does not return a login name in v1 (that needs a `GET /user` call, planned later). `clear()` deletes the blob.
- isomorphic-git receives credentials only through the `onAuth` callback, per request. Every transport request is checked against the host policy and HTTP redirects are not followed (`followRedirects: false`), so a redirect to another host is never requested. The remote URL stays `https://github.com/owner/repo.git` with no embedded credentials, and no credential helper or token is written to `.git/config`.
- A redaction helper scrubs the token (and `Authorization`/`Basic` values) from every error, log line and IPC reply. Unit test: a fake token never appears in any of them.

### Token guidance shown in the UI
Use a fine-grained personal access token, limited to the selected repositories, with only: Contents (read and write) and Metadata (read). Set an expiry. Do not use classic tokens with `repo` scope unless needed. The app never asks for passwords.

### Local folder (`desktop/folderRoot.cjs`, Phase 2)
- `dialog.showOpenDialog({ properties: ['openDirectory'] })` is the only way a root is chosen. The renderer cannot supply a path as a root.
- Main stores a root id mapped to `fs.realpath(root)`. Every later request carries `(rootId, relativePath)`.
- `resolveInside(root, rel)`: reject absolute paths, drive letters, UNC paths, NUL bytes, `..` segments; join, then `realpath` the result (or its parent for new files) and require it to stay under the root real path. Symlinks that point outside the root are rejected.
- Limits: max file size per read, max files and total size on the import scan; skip `node_modules`, `.git` internals in the scan list (git itself still reads `.git`).
- `folder:read` and `folder:write` reject any path that has a `.git` or `node_modules` segment (case-insensitive, so `.GIT` on Windows or macOS is refused too). The list and the import scan skip them as well. Git operations read `.git` in the main process through isomorphic-git, never through these two calls.
- The import scan (`scan`) stops with an error when it passes the file-count cap (5000) or the total-size cap (100 MB). It skips symlinks.
- Accepted risk (TOCTOU): `resolveInside` checks the real path and the read or write happens a moment later. A local process that can already write inside the picked folder could swap a path for a symlink in that gap. v1 accepts this, because anything able to do that already has write access to the folder, and the check still blocks the renderer from naming a path outside the root.
- Web: `showDirectoryPicker()` with the same relative-path rules inside our wrapper; otherwise hidden.

### IPC surface (allowlist, all inputs validated, no generic `invoke(channel, ...)` passthrough)
`github:status`, `github:saveToken`, `github:clearToken`, `folder:pick`, `folder:list`, `folder:read`, `folder:write`, `vcs:clone`, `vcs:status`, `vcs:diff`, `vcs:commit`, `vcs:branches`, `vcs:checkout`, `vcs:pull`, `vcs:push`. Only the main window frame may call them (check `event.senderFrame` URL against the loopback origin). Channels return plain data and redacted errors.

### vcs service rules
- clone: URL must be `https://github.com/<owner>/<repo>(.git)` in v1 (other hosts later, deliberate). Target directory must be an empty folder inside a chosen root.
- push: fast-forward only, `force` is not an accepted argument. Refuses if the remote moved (tell the user to pull).
- pull: fast-forward, or merge only when conflict-free. On conflict: abort, leave the working tree unchanged, report the files.
- commit: author name and email come from user input in the UI, not from the token.

## Phases
| Phase | What | Owner | Tests first |
| --- | --- | --- | --- |
| 0 | This note | lead | doc claim guard |
| 1 | tokenStore + redaction + vcs service on isomorphic-git, IPC allowlist | MCU team | local bare repo, no network; token never in any output; force-push rejected |
| 2 | folderRoot: pick, resolveInside, list/read/write, limits; web fallback | lead | traversal, symlink escape, absolute, UNC, drive letter, NUL |
| 3 | UI: connect dialog, clone, git panel, open folder; light/dark parity, EN/AR | Frontend | component tests with mocked IPC |
| 4 | Independent security review of 1 to 3 (a different person than the implementer) | reviewer | red-team tests |
| 5 | AI features read the opened project through the validated API, writes need user confirmation | AI team | later |

## Test plan highlights
- `tokenStore`: round trip with a mocked `safeStorage`; unavailable path stays memory-only and writes nothing to disk; token never in thrown errors.
- `resolveInside`: table-driven cases, including symlink to outside, `..%2f`-style names, trailing dots, mixed separators.
- `vcs`: temp bare repo as the "remote": clone, commit, push, second clone pull, diverged push refused, conflicting pull reports and leaves tree clean.
- IPC: unknown channel and bad argument shapes rejected; sender-frame check.

## Out of scope for v1
GitHub OAuth device flow, SSH keys, other git hosts, submodules, LFS, force push, rebase.

## Known limits (stated, not hidden)
- isomorphic-git is slower than native git on large repos.
- Keychain behaviour on Windows and macOS is UNVERIFIED until tested by a person.

## Phase 1 status (implemented)
Files: `desktop/redact.cjs`, `tokenStore.cjs`, `rootFs.cjs`, `vcs.cjs`, `vcsIpc.cjs`; preload exposes `tarboushDesktop.github` and `tarboushDesktop.vcs` (fixed calls, no passthrough, no token getter). Tests: `src/__tests__/{redact,tokenStore,vcs,vcsIpc}.test.ts`, with a real smart-HTTP git server on 127.0.0.1 (`helpers/gitHttpServer.ts`), no network.
- Token canary tests: a fake token never appears in `.git/` (every byte), `.git/config`, request URLs, errors or IPC replies. The credential reaches the server only as the Basic header that isomorphic-git builds from `onAuth`, and `onAuth` and every transport request are refused for any host that is not `https://github.com`.
- `rootFs` stops git writes through a symlink that points outside the chosen root (a hostile repository cannot make a checkout write elsewhere).
- Push is fast-forward only with no `force` argument anywhere in the chain. Pull is fast-forward or conflict-free merge; a conflict returns the file list and leaves HEAD and the tree unchanged. Checkout and pull refuse when tracked files have uncommitted changes.
- `main.cjs` registers these channels with a folder registry. The Phase 2 folder IPC must use that same registry so a `rootId` from a user pick is what `vcs:*` receives.
- Not verified: real OS keychain behaviour (Linux sandbox without libsecret ran in session-only mode, Windows and macOS not run), real github.com (tests use a local server), large repositories, GitHub rate limits, token scope errors beyond 401 and 403.
- Not built yet: `vcs:diff` returns before/after text for one file (no unified diff, 200 KB cap), remote-only branches are not listed, no stash or discard.

## What project files remember about devices
A saved project file (and a repository that holds it) remembers the names of the camera, microphone and speaker you chose for a board or part (`hostDevices`: the browser's device id and the label, for example "USB cam"). It holds no recordings, images or sound. If you share the project, those device names go with it; if the device is not connected on the other computer, the app asks the new user to choose again.
- Errors from git and folder calls never carry an absolute path: file system errors become fixed sentences and any remaining path is replaced with `<path>` before a reply leaves the main process.
