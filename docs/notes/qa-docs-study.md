# QA and tests: official docs study

Pages below were opened and read (fetched in full unless noted) on 2026-11-25. Doc pages describe the latest releases; the repo pins older versions, which is noted where it matters.

## Vitest (repo has 2.1.9; docs fetched are for the newest release)

Sources: https://vitest.dev/api/ , https://vitest.dev/guide/coverage , https://vitest.dev/guide/cli , https://vitest.dev/guide/workspace

- `test.fails` / `it.fails`: "the test is expected to fail. If it does, the test will pass, otherwise it will fail." The docs say it is meant to track known differences in behaviour. This confirms how src/__tests__/golden uses it for known solver gaps. Newer Vitest (4.1) also lists `fails` tests in the run summary; with 2.1.9 they are silent, so the list of gaps lives in the test names. Consider upgrading Vitest so the summary shows them.
- Coverage: default provider is `v8`, but it is optional and needs `npm i -D @vitest/coverage-v8`. The repo has neither the package nor a `coverage` block in vitest.config.ts, so no coverage number can be produced today (disagreement with "coverage" being discussed at all). Docs show `test.coverage.provider`, and `skipFull` etc. in reporters. Thresholds are configurable (not verified in detail: I only grepped the page for "thresholds" and saw no dedicated section). Proposed: add the package and report coverage for src/simulation first.
- CLI `--exclude <globs>` adds extra excludes: matches what scripts/gate.mjs and `test:unit` use. `--project` filters by project name.
- Test Projects: `workspace` is deprecated since 3.2 and replaced by the `projects` config. Our split (unit vs golden) uses directories, not projects; a `projects` config with a `golden` project is the documented way if we want `vitest --project golden`. Not needed yet.

## ngspice (reference simulator for golden values)

Sources: https://ngspice.sourceforge.io/docs/ngspice-html-manual/manual.xhtml (first ~50 KB only: contents and sections up to chapter 2, including 1.4 Convergence); https://ngspice.sourceforge.io/docs/ngspice-manual.pdf (only the contents page came back); https://ngspice.sourceforge.io/docs.html

- Section 1.4: ngspice solves nonlinear circuits with Newton-Raphson. It stops only when both hold: branch currents converge within 0.1 percent or 1 pA (whichever is larger), and node voltages within 0.1 percent or 1 uV. On failure the job terminates with an error (1.4.3).
- Our solver (src/simulation/spiceSolver.ts) uses 3 fixed passes, no residual test, and no failure path. This disagrees with the documented convergence criteria. For golden tests the practical rule: a nonlinear golden test should compare against an ngspice run (RELTOL default 0.001, from 1.4.1) rather than a hand-estimated Vf.
- Section 1.3: device temperature is static per run (`.temp`, `.options temp`, `tnom`); our sensors' temperature props are consistent with that idea, but the solver has no temperature model.
- Not read: transient integration details (trapezoidal/Gear), diode/BJT model chapters. I did not open them, so I make no claims about those.

## Vite

Source: https://vite.dev/guide/build

- Fetched the build guide; it describes `build.target` (lowest `es2015`), dynamic-import behaviour and `vite:preloadError`. My grep found no chunk-size section on that page, so the 1.06 MB single-chunk warning is from our own build output, not from this doc. I did not read the rollup/manualChunks docs, so I cannot cite them for the code-splitting advice.

## Capacitor

Source: https://capacitorjs.com/docs/getting-started/environment-setup

- Page describes Capacitor 8: needs Node 22+, Xcode 26+ and Xcode CLI tools for iOS (Android requirements are further down that page; I only confirmed iOS and Node lines). The repo's mobile/package.json pins `@capacitor/* ^6.2.0`, so the docs I read are for a newer major version than ours. docs/LOCAL-CI.md says Node 22, which matches. Version-specific toolchain requirements for Capacitor 6 were not checked.

## Not studied (outside my pages or not opened)

Electron/electron-builder packaging docs, TypeScript project-references docs, avr8js docs. Other teams own these.

## Changes this suggests (not done yet)

1. Add `@vitest/coverage-v8` and a coverage config; start with src/simulation. (confirmed by Vitest coverage guide)
2. Replace the fixed 3-pass solver iteration with Newton-Raphson using the ngspice tolerances (0.1 percent / 1 pA / 1 uV) and an explicit non-convergence fault. (ngspice 1.4)
3. Cross-check nonlinear golden values against ngspice runs instead of closed-form estimates.
4. Decide whether to move Capacitor 6 to the current major, then re-check mobile toolchain requirements.
