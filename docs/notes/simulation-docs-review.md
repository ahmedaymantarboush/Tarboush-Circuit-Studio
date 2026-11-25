# Simulation team: official-docs review (2026-11-25)

Ahmed asked every team to study the official docs for its area and record what changes or
confirms our design. Simulation area = SPICE/MNA solver, nonlinear devices, transient
convergence, analog accuracy. Every URL below was opened and read; nothing is cited from memory.

## Sources actually opened

1. ngspice manual, "Convergence" - https://nmg.gitlab.io/ngspice-manual/introduction/convergence.html
2. ngspice manual, "DC Solution Options" - https://nmg.gitlab.io/ngspice-manual/analysesandoutputcontrol_batchmode/simulatorvariables__options/dcsolutionoptions.html
3. spice-rs book, ch.9 "Transient Analysis" - https://ferrite-systems.github.io/spice-rs/learn/ch09
4. SPICE OPUS / Univ. Ljubljana CAO lecture 9 (time-domain analysis) - https://fides.fe.uni-lj.si/~arpadb/CAO-work/_lectures/_09_lecture_more.php
5. spice-rs book, ch.15 "Simulation Options" (reference excerpts) - https://ferrite-systems.github.io/spice-rs/reference/ch15

## What the docs say (verified against the pages above)

- ngspice's Newton-Raphson loop terminates only when nonlinear branch currents agree within
  0.1% or 1 pA (whichever is larger) AND node voltages within 0.1% or 1 uV (source 1).
  Non-convergence is an error condition, not a silent result. Defaults behind this
  (source 2): RELTOL=0.001, ABSTOL=1 pA, VNTOL=1 uV, ITL1=100 (DC iteration limit),
  GMIN=1e-12, PIVREL=1e-3 / PIVTOL=1e-13 for pivot acceptance.
- Real transient analysis runs the full nonlinear solve at every time point; the timestep is
  ADAPTIVE: reject and cut the step when NR fails or the local truncation error is too large,
  grow it when the solution is smooth; drop to order 1 at source breakpoints (sources 3, 4).
- Companion models: implicit integration turns each reactive element into a conductance in
  parallel with a history current source; SPICE integrates charge/flux, not voltage/current,
  so charge is conserved (source 3).
- Trapezoidal is the SPICE default (second-order, A-stable, but rings on stiff circuits);
  Gear/BDF is the damped alternative for switching/stiff circuits (sources 3, 5).
- GMIN exists to keep the matrix conditioned (source 2) - our 1e-9 S leakage-to-ground trick
  plays the same role and the docs confirm the idea, with ngspice defaulting to 1e-12.

## Where our code disagrees with the docs

All confirmed against src/simulation/spiceSolver.ts at review commit 192e9ea:

1. **No convergence test at all.** The solver runs 3 fixed matrix passes and keeps the result
   whatever it is. The docs make pass-count-until-tolerance the defining loop and treat
   non-convergence as an error. We need explicit convergence criteria and a user-visible
   non-convergence fault (QA flagged the same from source 1).
2. **Fixed, frame-locked timestep.** Our dt is the render frame (8-40 ms). The docs require
   LTE-based accept/reject adaptive stepping. Measured impact: first-frame RC error ~23% at
   tau=10 ms (probe run in the review report).
3. **Backward Euler only, no trapezoidal option.** The docs name trapezoidal the default for
   accuracy (second order). We are first-order everywhere.
4. **No charge-based integration.** We integrate capacitor voltage directly; source 3 explains
   why charge is the conserved quantity to integrate.
5. **No DC operating point before transient.** We start capacitors at 0 V; the standard flow
   computes the DC operating point first (implied by the transient algorithm in source 4).
6. **Junction devices are fixed-Vf piecewise-linear switches**, not exponential (Shockley)
   devices linearized per NR iteration. Same for BJT/MOSFET (switch models, no gain).
7. **Singular matrices are silently patched** (pivot overwritten with 1e-6). The docs give
   pivoting explicit acceptance thresholds (PIVREL/PIVTOL) instead of silent repair.

## What this changes in our design

- The SDK's capability manifest (SOLVER_CAPABILITIES in src/simulation/models/registry.ts)
  matches reality and now has doc backing: newtonRaphson, shockleyJunctions,
  trueVoltageSourceRows, inductorDynamics, floatingGrounds all false today.
- p0/solver-core must deliver, in doc terms: NR loop with RELTOL/ABSTOL/VNTOL and an explicit
  non-convergence fault; DC operating point before transient; trapezoidal integration with
  LTE-based adaptive sub-stepping decoupled from the render frame; charge-based reactive
  state; Shockley diode and Ebers-Moll BJT so SDK parts can honestly claim generic-model.
- Golden nonlinear tests should be cross-checked against real ngspice runs, not hand maths,
  where closed forms do not exist (QA's point; source 1 gives the tolerances to compare at).
