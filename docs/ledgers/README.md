# Ledgers

- `images.json`: every image in `public/`, `desktop/build/`, `src/assets/`, `docs/images/`. A real photo needs `sourceUrl`, a known `licence`, and `licenceEvidence` (link or saved permission) before `status` can be `cleared`. The gate fails if an image is missing from the ledger or its sha256 no longer matches the file.
- `sources.json`: every runtime dependency, copied snippet, datasheet and data set with its licence. Copyleft (AGPL, GPL, SSPL, non-commercial) may only be listed as `idea-reference-only` with `allowedInRepo: false`. Velxio is AGPL: ideas only, no code.

To add an image: put the file in place, run `node scripts/ledger-image.mjs <path> --kind <kind> --source "<where from>" --licence <licence> --used-by "<part or page>" --added-by "<who>"` and commit the updated ledger with it.

Status values: `cleared` (origin and licence known), `needs-review`, `blocked`, `replace` (origin unknown or unusable; to be replaced with original art). An image with kind or licence `unknown` can never be `cleared`.
