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

To diff what every test's sketch printed across two builds (a language change), run `CORPUS_DUMP_DIR=/tmp/dump-a npm run test:unit -- --reporter=json --outputFile=/tmp/dump-a/vitest.json` on the first build, the same with a second directory on the second, then `node scripts/corpus-dump-merge.mjs /tmp/dump-a` and `... /tmp/dump-b` and diff the two `dump.json` files. The setup file records the sha and whether the tree was dirty in `run.json`, the merge reads the total test count from the JSON reporter output, and it refuses to write a dump below the case floor (`--floor`, 3000 by default), so a partial run cannot pass for a complete one. It also refuses a `run.json` with an empty sha, and with `--require-clean` a run that did not record a clean one (a failed count, or no count at all), so a failing run cannot pass for a baseline either. The dump is inert without the variable, and two runs of one build produce identical files.

A dump is only a baseline if it was taken the same way as the comparison run: the same environment (the gate's `ESP32SIM_REQUIRED=1`, or the fixture tests fail and show up as changes), the same suite selection, and a clean tree at a known sha. And a clean diff covers the third of the suite that prints at all (about 3630 cases out of 10688 tests; most tests never touch an engine), so read it as evidence about those cases, not about every sketch. A dump is never committed: it describes one run of one tree, so the gate refuses to start while a dump-shaped file is in the package root, staged or not, or among the files git lists anywhere in the tree, tracked or untracked. Ignored paths are not walked, so a dump written into a gitignored directory (`.cache/`, `dist/`, `e2e/out/`) is not seen: put `CORPUS_DUMP_DIR` outside the repository, as the line above does, and treat a dump inside the tree as a mistake whether or not the guard can see it. Both scans are anchored to the package root rather than the current directory, so running the gate from a subdirectory cannot blind them, and if git cannot name the work tree the gate says so on stdout and in its summary rather than passing quietly.
