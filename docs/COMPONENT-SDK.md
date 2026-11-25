# Component SDK: add a part without touching core files

A part is one folder. The registry finds it by itself (`src/parts/registry.ts` uses a glob), so you never edit a core file.

```
src/parts/<kind>/part.ts        required   definePart({...})
src/parts/<kind>/behavior.ts    optional   defineBehavior({...}) for bus/behavioral parts
docs/validation/<kind>.md       required   validation card (checked by npm run gate)
```

## 1. Scaffold

```
npm run new-part -- "My Sensor"              # visual-only starter
npm run new-part -- "My Sensor" --behavioral # also creates behavior.ts
```

This creates the folder, a starter `part.ts` and a validation card. The card starts with TODO text on purpose: `npm run gate` fails until you fill it in.

## 2. What goes in part.ts

| Field | Meaning |
|---|---|
| `kind` | lowercase letters, digits, dashes. Must equal the folder name. |
| `accuracy` | `vendor-model`, `generic-model`, `ideal` or `visual-only`. Must equal the label in the validation card. |
| `geometry` | body width/height and every pin (id, label, type, x, y). One pin list serves both views, so wires never move when the view changes. |
| `variants` | selectable versions (for example module boards). Same pin ids as the base part; may override pin positions and props. |
| `source.datasheetUrl` | required. Add `dimensionsMm` from the datasheet for the art. |
| `views.realistic` / `views.schematic` | ids of the drawing routines. Real photos need an `images.json` ledger id. |
| `electrical` | `spice` (subcircuit text, `pinOrder`, `vendorModelFile` for vendor models) or `behavioral` (`bus`, `i2cAddress`). Not allowed for `visual-only`, required for the others. |

## 3. Rules that the gate and tests enforce

- Pin ids unique, pins inside the body, variants keep the same pin ids.
- Both views present. Photos must have a ledger id.
- `spice.pinOrder` equals the part's pin ids; netlist has `.subckt <name>` and `.ends`.
- `vendor-model` needs a vendor model file. `generic-model` and `ideal` need a model and a test.
- `vendorModelFile` is a path relative to the part folder; when model loading is implemented it must resolve inside the part folder (no `..`, no absolute paths).
- I2C address between 0x08 and 0x77. Behavioral parts need `behavior.ts` (analog excluded).
- A validation card exists and states the same accuracy label.
- Never claim a higher label than the card supports.

## 4. Worked examples (read these files)

- Resistor-like analog part with a SPICE subcircuit: `src/parts/_examples/example-ntc-thermistor/part.ts`
- Simple I2C sensor with behavior: `src/parts/_examples/example-i2c-temp-sensor/part.ts` and `behavior.ts`

Folders that start with `_` are examples; the registry ignores them and the tests load them.

## 5. Checklist before a PR

1. `npm run new-part -- "<name>"`
2. Fill `part.ts` from the datasheet (pins, size, sources).
3. Add the electrical model or leave `visual-only`.
4. Fill the validation card, with at least one passing test (golden circuit or unit test).
5. `npm run gate`, paste the summary in the PR.

## 6. Electrical models (Simulation team)

A part's `electrical` block tells the solver what the part IS electrically. The solver looks
the part kind up in the SDK registry at solve time; unmigrated catalog parts still use the
legacy built-in behaviors, so old projects are untouched. Four shapes:

### `primitive` - one built-in kernel covers the part

```ts
electrical: {
  type: 'primitive',
  kernel: 'resistor',                       // see listKernels() in src/simulation/models/registry.ts
  params: { resistance: { eq: 'ntc-beta' } },
}
```

Available kernels: `resistor`, `capacitor`, `inductor` (ESR only, dynamics pending),
`diode-pwl`, `led-pwl`, `zener-pwl` (piecewise-linear junctions), `voltage-source`.
Params are declarative: `{ const: n }`, `{ prop: 'name', min, max, default }`,
`{ eq: 'ntc-beta' | 'ldr-lux' }`, or `{ expr: 'r25*exp(...)', vars: {...} }` (safe
evaluator: numbers, params, + - * / ^, exp/sqrt/pow/abs/min/max/log).

Worked example: `src/parts/ntc-3950/part.ts` (resistor-like analog part).

### `subcircuit` - a small internal netlist of kernels

```ts
electrical: {
  type: 'subcircuit',
  nodes: ['COIL', 'SW'],                    // internal nodes, private to the part
  elements: [
    { id: 'Rcoil', kernel: 'resistor', nodes: ['COIL', '0'], params: { resistance: { prop: 'coilOhms' } } },
  ],
  pinMap: { IN: 'COIL', COM: 'SW' },        // external pin id -> internal node
}
```

### `spice` - a .subckt netlist (vendor-model transcription path)

A SPICE subset is parsed and executed through the same kernels: elements R, C, L, V, D
(with `.model ... D(Vf=..)`), `.subckt/.ends`, `params:` defaults, brace expressions.
Unsupported elements (Q, E, G, ...) are listed as gate errors, not silently dropped.
Element values written as bare identifiers or `{expressions}` stay bound to the part's
props, so a user editing `tempC` changes the live resistance.

Worked example: `src/parts/_examples/example-ntc-thermistor/part.ts`.

### `behavioral` - code in behavior.ts (bus devices, prop-driven sources)

`src/parts/<kind>/behavior.ts` exports `defineBehavior({ create(props) -> { step(ctx), reset? } })`.
`ctx`: `props`, `now` (sim seconds), `readPin(pinId)`, `drivePin(pinId, volts, ohms=0.5)`.
`step` runs on every solver pass because the matrix is rebuilt each pass; keep it
deterministic within a frame (use `ctx.now` to detect a new frame). Declare
`electrical.supply` (vccPin/gndPin/currentMa) so the power ledger counts the part.

Worked example: `src/parts/_examples/example-i2c-temp-sensor/`.

### Honesty rules the gate enforces

`src/simulation/models/registry.ts` exports SOLVER_CAPABILITIES: what the solver can
actually solve today (no Newton loop, no Shockley junctions, no true voltage-source rows,
no inductor dynamics, single global ground). A part whose model needs a missing capability
fails `npm run gate` with a `capability` error, and `vendor-model` is blocked for
piecewise-linear junctions and behavioral parts until p0/solver-core lands. Never label a
part above what its validation card's test cases prove.
