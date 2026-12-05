# The idf-stream rebuild, and what the patch list did not say

`p0/idf-stream-v4` replaces `36f3f070` (p0/idf-stream-v2), `db188ac0` (p0/idf-elapsed) and `a051301f` (p0/idf-stream-v3). None of the three will be gated or landed.

## Why the rebuild is six commits

The author's four patches for the streaming work (f752e07a, 6c66b13b, ed10e219, 74b71f8d) are the client half. They touch `idfClient.ts`, `idfSessions.ts`, `idfStream.ts`, `IdfBuildModal.tsx` and their tests, and nothing under `server/`. The server half - `startIdfBuild`, `buildProgress`, `buildLog`, `cancelBuild` and the `/idf/build/progress`, `/idf/build/log`, `/idf/cancel` routes - is not in any of them.

Applying the four patches alone gives a dialog that calls three endpoints the server does not have. So the server half is the first commit here, and the two UI defects sit above the streaming work as their own commits so either can be rejected alone.

## Why the external-path tests are not in this branch

`a051301f` carried them as their own commit and failed the static part on the exact sha:

    src/__tests__/idfExternalPath.test.ts(10,10): error TS2724:
    '"../../server/idfBuild.mjs"' has no exported member named 'resolveExternalProjectDir'.
    Did you mean 'resolveProjectDir'?

The export is there in the tree (`server/idfBuild.mjs` line 493, one definition, and node resolves it), so this is a typecheck-visible mismatch between the test patch and the server patch rather than a missing function. The two patches were never typechecked together, and neither was in front of me as a pair. Rather than edit the author's test to make the error go away, the test commit is left out of this branch and the pair goes back to its author. The server path logic itself is unchanged from the patch.

## What proves it is the same change

Everything in the branch other than `docs/ledgers/known-gaps.json` and the two UI defects is byte-identical to `36f3f070`'s tree, and the ledger is identical to `36f3f070`'s: 187 entries, 187 unique ids, `scripts/check-ledgers.mjs` ok.
