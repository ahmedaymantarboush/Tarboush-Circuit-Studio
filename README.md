<p align="center"><img src="public/brand/logo-horizontal.svg" alt="Tarboush Circuit Studio" width="420"></p>

# Tarboush Circuit Studio

Multi-board AVR / ARM / ESP circuit simulator.

## Run (one command)

```sh
npm start
```

Installs all dependencies on first run (pinned by `package-lock.json`), starts the dev server and opens the browser. Requires Node.js 18+.

Desktop window (Electron) instead of browser:

```sh
npm run desktop
```

Offline use: build once (`npm run build:web`), then `npm run serve` serves the built app **and** the local backend (git, project folders, toolchain discovery) with no dev server and no network. The desktop app (`npm run desktop`, or the packaged installer) embeds the same backend. AI needs internet; everything else works offline.

## Other commands

- `npm test` — run tests
- `npm run build` — production build + standalone HTML / app bundles

## Brand assets

SVG masters live in `public/brand/` (`logo-icon`, `logo-horizontal`, `logo-transparent`, `logo-mono`, `favicon`, `og-image`). Primary color: Copper Orange `#E8772E`.
In the UI use `<BrandLogo variant="icon|mark|horizontal|mono|favicon" />` (gradient ids are scoped per instance).
Raster icons (PNG/ICO/ICNS) are generated from those SVGs — see `scripts/brand-assets.sh`.

## Quality gate

`npm run gate` needs the engine, the Xtensa toolchain and Chrome installed, and fails with the exact install commands when one is missing. See docs/LOCAL-CI.md ("The gate needs the engine, Chrome and the toolchain").

To diff what every test's sketch printed across two builds (a language change), run `CORPUS_DUMP_DIR=/tmp/dump-a npm test` on the first build, the same with a second directory on the second, then `node scripts/corpus-dump-merge.mjs /tmp/dump-a` and `... /tmp/dump-b` and diff the two `dump.json` files. The dump is inert without the variable, and two runs of one build produce identical files.
