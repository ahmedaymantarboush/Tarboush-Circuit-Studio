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
