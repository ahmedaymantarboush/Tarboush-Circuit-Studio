# Resolving a ledger branch onto a moved base

Two branches that both append to `docs/ledgers/known-gaps.json` cannot replay onto a new base with matching patch-ids, because both write the same array. A conflict-named resolution is the honest way to rebuild one of them, and it needs a proof rather than an assertion.

## The procedure

1. Cut a new branch from the current base.
2. Keep the base file, append the reviewed branch's entries unchanged, and take the reviewed version wherever an id exists on both sides.
3. Run `node scripts/ledger-proof.mjs BASE REVIEWED RESOLVED`.
4. Run `node scripts/check-ledgers.mjs` and count entries and unique ids.
5. Put the counts in the commit message, not in an amendment to a pushed commit.

## What the proof establishes

An id that differs between base and reviewed means the resolution had to choose a value, and the only choice that stands is the reviewed one. The script prints that set, the count that took the reviewed version, any reviewed row missing from the resolved file, and any row that came from neither side. `RESOLUTION OK` means the reviewed content is in the resolved file unchanged, so a reviewer's read of the reviewed branch still describes what lands.

## The case that does not qualify

A row that exists on both sides with different content, where the resolution kept the base value or merged the two by hand. That is a new row nobody has read, and it goes back to the reviewer.

## The landing this procedure came from

`c9d7fde1` (p0/rows-b6), rows-b5 rebuilt on `dfcc3fff`: base 183 entries, reviewed 188, resolved 192, 9 added by the reviewed branch, 176 identical on both sides, 3 differing and all 3 taken from the reviewed branch, none missing, none from elsewhere.
