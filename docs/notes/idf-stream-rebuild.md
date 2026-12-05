# The idf-stream rebuild

`p0/idf-stream-v6` replaces `36f3f070` (v2), `db188ac0` (idf-elapsed), `a051301f` (v3), `f060bd05` (v4) and the earlier v5 tree. None of them will be landed.

## Why the branch is shaped this way

The author's four patches for the streaming work (f752e07a, 6c66b13b, ed10e219, 74b71f8d) are the client half. They touch `idfClient.ts`, `idfSessions.ts`, `idfStream.ts`, `IdfBuildModal.tsx` and their tests, and nothing under `server/`. The server half - `startIdfBuild`, `buildProgress`, `buildLog`, `cancelBuild` and their routes - is not in any of them, so it is the first commit here.

The two UI defects sit above the streaming work as their own commits, so either can be rejected without the other. The external-path tests are their own commit too.

## The two things that had to be fixed before it would pass

`a051301f` failed static with TS2724: `idfExternalPath.test.ts` imports `resolveExternalProjectDir`, which `server/idfBuild.mjs` does export, but tsc reads `server/idfBuild.d.mts`, and that file never declared it. The tests passed at runtime and did not typecheck. The declaration is added from the implementation and the tests are unchanged.

`f060bd05` failed unit-1 with four ledger-fixture failures, all from one row: `idf-absolute-path-no-ui-control` cites `server/idfBuild.mjs`, and the checker only borrowed a path the fixture copy lacked when it began with `src/` or `scripts/`. The row's citation was right and the guard was wrong; the guard is fixed on `p0/ledger-guard-v2` and this branch is built on it.

## The ledger

The base file is the landed develop's. The four rows this branch adds are appended unchanged, and nothing present on both sides differs: 196 entries, 196 unique ids, `check-ledgers.mjs` ok.
