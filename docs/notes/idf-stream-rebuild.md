# The idf-stream rebuild, and what the patch list did not say

`p0/idf-stream-v3` replaces `36f3f070` (p0/idf-stream-v2) and `db188ac0` (p0/idf-elapsed). Neither will be gated or landed.

## Why the rebuild is eight commits

The author's four patches for the streaming work (f752e07a, 6c66b13b, ed10e219, 74b71f8d) are the client half. They touch `idfClient.ts`, `idfSessions.ts`, `idfStream.ts`, `IdfBuildModal.tsx` and their tests, and nothing under `server/`. The server half - `startIdfBuild`, `buildProgress`, `buildLog`, `cancelBuild` and the `/idf/build/progress`, `/idf/build/log`, `/idf/cancel` routes - is not in any of them.

Applying the four patches alone gives a dialog that calls three endpoints the server does not have. It fails on the streaming tests, and the reason would name the client rather than the missing server.

So the branch is:

1. `2f35f50d` the server half, in its own commit
2. `737cddbe` the streaming UI (f752e07a)
3. `c4e9c120` restart from the panel (6c66b13b)
4. `b7d6300f` the external-path tests
5. `901544ec` the elapsed defect (ed10e219)
6. `cf8b3c89` the intro copy defect (74b71f8d)
7. `9f292336`, `735a0e28` the ledger rows, with their counts

The last two code commits are separate on purpose: they are different defects with different blast radii, and the reviewer can reject one without the other.

## What proves it is the same change

Everything in the branch other than `docs/ledgers/known-gaps.json` and the two new defects is byte-identical to `36f3f070`'s tree, and the ledger is identical to `36f3f070`'s: 187 entries, 187 unique ids, `scripts/check-ledgers.mjs` ok.
