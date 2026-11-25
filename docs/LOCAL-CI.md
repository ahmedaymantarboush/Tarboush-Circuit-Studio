# Local CI (GitHub Actions are OFF)

This repo does not run CI on GitHub. Everything is local:

| Check | Command | What it proves |
| --- | --- | --- |
| Gate | `npm run gate:fast` | Ledgers, parts registry, unit tests, golden circuits (closed-form physics vs. our solver). |
| ngspice cross-check | `node scripts/ngspice-crosscheck.mjs` | The same golden physics computed by real ngspice, checked against closed-form values. |

## ngspice cross-check (item H)

`scripts/ngspice-crosscheck.mjs` needs `ngspice` on PATH:

- macOS: `brew install ngspice`
- Debian/Ubuntu: `apt install ngspice`
- Windows/others: <https://ngspice.sourceforge.io/download.html>

**It fails loudly when ngspice is missing.** A skipped cross-check is a failed
cross-check; the script exits 1 with install instructions and never passes
silently.

Each case mirrors a golden vitest (diode drop, LED current, NPN switch, RC and
RL steps, zener clamp). Expected values are closed-form physics, not simulator
output, and ngspice models are pinned to the same catalog points the solver uses
(e.g. diode IS through (5 mA, 0.75 V), n=1.8; BJT IS=1e-14 BF=150 BR=1), so the
two simulators are compared on identical physics.

Run it before merging solver-core work, and after changing any device model,
tolerance, or integration scheme in `src/simulation/`.
