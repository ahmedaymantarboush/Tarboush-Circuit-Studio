# Validation card: <part name>

Copy this file to `docs/validation/<part-kind>.md`, fill every section, delete the angle-bracket hints.
`npm run gate` rejects a card with a missing section, a bad accuracy label, or leftover TODO/PLACEHOLDER text.

## Part

- Catalog kind: `<kind>`
- Manufacturer and part number: <e.g. Texas Instruments LM358>
- Package / dimensions source: <datasheet page for body size, pin pitch, pad layout>

## Accuracy label

`generic-model`

<exactly one of: `vendor-model`, `generic-model`, `ideal`, `visual-only`. See the rules below.>

## Sources

<Every file or document this card relies on. One line each: title, URL or path, licence, date accessed. Datasheets and vendor SPICE models must also be listed in docs/ledgers/sources.json. A `vendor-model` card must name the vendor model file (.lib/.mod/.cir) here.>

## Model

<What the simulator actually computes for this part: equations or netlist, which parameters come from the datasheet (with page numbers), which are assumed, solver step and convergence settings.>

## Test cases

<Golden circuits that prove the model. Each: circuit, closed-form or reference-simulator expected value, tolerance, test file and test name. At least one test must exist and pass in `npm run gate` before this card is merged. A part claiming `vendor-model` needs a comparison against the vendor model run in a reference simulator (ngspice), with the numbers.>

## Known limits

<What it does not model. Be specific: temperature, saturation, noise, bandwidth, tolerance, failure modes.>

## Status

<draft | reviewed | released>, reviewer: <name>, date: <YYYY-MM-DD>

---

### Accuracy labels (what the UI may claim)

| Label | Meaning | Minimum evidence |
|---|---|---|
| `vendor-model` | Runs the manufacturer's published model, or a transcription of its parameters, in the solver | Vendor model file listed in Sources; comparison against a reference simulator in Test cases |
| `generic-model` | Textbook model of the part class with datasheet parameters (e.g. Shockley diode, level-1 MOSFET, behavioural op-amp) | Parameter table with datasheet page numbers; closed-form golden tests |
| `ideal` | Idealised behaviour (switch, fixed source, perfect logic) | Stated assumptions in Model; test of the ideal behaviour |
| `visual-only` | Symbol, footprint and pins only; no electrical behaviour | Nothing electrical may be claimed anywhere in the UI or docs |

A part must never be shown with a higher label than its card supports. No card means `visual-only` in documentation.

Consent screens that run code on the user's machine follow `docs/notes/consent-wording.md`.
