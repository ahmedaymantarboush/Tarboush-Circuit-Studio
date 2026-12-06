# Contributing to Circuit Studio

This project simulates circuits that people then build. A wrong model that looks right is worse than a missing model, because it produces a confident wrong answer. Most of the rules below come from that one.

## Before you write code

- Open an issue first for anything larger than a fix: a new part, a new MCU, a solver change, an interface change. Agree on the approach before the work, not after the pull request.
- For anything that changes simulation results, bring the source: a datasheet, an application note, a measurement, or a reference implementation you are allowed to read. "It works in another simulator" is a lead, not evidence.
- TODO: issue tracker conventions and labels.

## Ground rules

- **Correctness over coverage.** A part with no model is honest. A part with a wrong model is a bug that produces plausible wrong results. If you cannot model something properly, say so in the part's metadata and leave the gap visible.
- **Never vendor a toolchain.** Compilers and system emulators are external programs, invoked, not bundled and not linked. See [ARCHITECTURE.md](ARCHITECTURE.md).
- **No new dependency without the licence check.** See the third-party section of [README.md](README.md). Record it in the dependency ledger (TODO: path).
- **Do not copy code you do not have the right to copy.** Ideas and behaviour can be re-implemented from specifications. Code cannot be copied from a project whose licence does not permit it, and a rewrite that follows the original line by line is a copy.

## Branches and review

- `develop` holds the integrated work. Branch from `develop` and open your pull request against it.
- `main` carries releases and documentation. It is not a working branch: do not push to it, and do not open pull requests against it.
- Every change gets two independent reviews before it merges. If a change touches security-sensitive code, one of those reviews must be a security review.
- Keep one pull request to one change. A formatting sweep and a behaviour change in the same pull request will be sent back.

## Checks to run before opening a pull request

GitHub Actions is not enabled on this repository. Run the checks locally and put the result in the pull request.

TODO: the exact commands, and what each one covers.

## Adding a part

- One folder per part in the parts library.
- Pins in datasheet order, with their functions. Verify them against the datasheet for the exact part and package, not against a similar board.
- A model for the solver or the emulator, with the source cited in the part's metadata.
- State the accuracy limits of the model in the metadata. Do not claim more fidelity than the model has.
- TODO: the scaffold command and the required files in a part folder.

## Changing the emulator core or the ABI

- The engine ABI is the contract between the UI and the emulator. If you change it, change both sides in the same pull request and say in the description what the change is.
- TODO: the ABI versioning policy.
- A new MCU needs, at minimum: instruction execution, the pin mapping, and a boot path that either uses a pinned ROM or documents why it does not.

## Changing the solver

- A change that alters results on an existing circuit needs a test that pins the new expected behaviour, and a paragraph in the pull request saying which circuits change and why.
- If a circuit no longer converges, that is a regression, not a detail. Report it.

## Commits

- Say what changed and why. A message that restates the diff is not a message.
- Do not mix formatting-only changes with behaviour changes.

## Licence of contributions

The project is licensed under the Apache License, Version 2.0 (see [LICENSE.md](LICENSE.md)), and contributions are accepted under that licence. TODO: decide whether a sign-off is required (DCO) or a contributor agreement (CLA) is needed, and say so here.

## Code of conduct

By participating in this project you agree to [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).
