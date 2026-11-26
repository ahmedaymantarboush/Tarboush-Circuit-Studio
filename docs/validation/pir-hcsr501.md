# Validation card: HC-SR501 PIR Motion Sensor

## Part

- Catalog kind: `pir-hcsr501`
- Manufacturer and part number: HC-SR501 PIR module (LHI778 sensor, BISS0001 controller); sold by many vendors, no single manufacturer sheet.
- Package / dimensions source: none. A three-pin module symbol; the board outline (32 x 24 mm on the vendor sheets) is not drawn to scale.
- Pins in the catalog: VCC, OUT, GND. The sheet text opened lists the pin functions but not their order on the board, so the order is unverified.

## Accuracy label

`ideal`

## Sources

- HC-SR501 sheet (Tayda A-4432), https://www.taydaelectronics.com/datasheets/files/A-4432.pdf (opened, text read, 2026-11-26; proprietary-own, listed in `docs/ledgers/sources.json`): supply 5 to 20 VDC, output high 3.3 V and low 0 V, range 3 to 7 m, 110 degree cone, delay adjustable about 3 s to 5 min, about 3 s block after the delay, single or repeatable trigger jumper, about 1 minute start-up.
- Maker sheet hosted by Particle, https://docs.particle.io/assets/datasheets/makerkit/pir-sensor.pdf (read through a search result excerpt, not the full file): supply 4.5 to 20 V, quiescent current under 50 uA, output 3.3 V / 0 V, delay 0.5 to 200 s, block 2.5 s. The vendors disagree on delay, block time and supply minimum.
- The old catalog link, https://www.mpja.com/download/31227sc.pdf, returns not found; it is replaced by the Tayda sheet.

## Model

`motion` is a toggle in the part panel. In the solver, OUT is an ideal voltage source of 3.3 V when `motion` is on and 0 V when off (sheet: high 3.3 V, low 0 V). That is all: no delay, no block time, no trigger jumper, no start-up period, no sensitivity or range, no supply current. OUT is off when VCC to GND is outside 4.5 to 20 V. The model is `ideal`: a fixed level chosen by the user.

## Test cases

- `src/__tests__/pirCard.test.ts` - "has three pins VCC, OUT, GND".
- `src/__tests__/pirCard.test.ts` - "specs carry the sheet range and supply".
- `src/__tests__/pirCard.test.ts` - "datasheet link is the opened Tayda sheet, not the dead mpja.com link".
- `src/__tests__/pirCard.test.ts` - "motion on: 3.3 V within 5 mV, whatever the 5 V or 12 V supply".
- `src/__tests__/pirCard.test.ts` - "motion off: 0 V within 5 mV".
- `src/__tests__/pirCard.test.ts` - "is an ideal source: a 1 kohm load still reads 3.3 V (3.3 mA)".
- `src/__tests__/pirCard.test.ts` - "no fault is raised for the part".
- `src/__tests__/pirCard.test.ts` - "an unpowered module (VCC floating) does not drive OUT high".
- `src/__tests__/sensorPower.test.ts` - "pir-hcsr501: VCC unconnected gives no output" and "just under 4.5 V gives no output, at 4.5 V and at 20 V it drives 3.3 V" and the unpowered warning `sensor-unpowered-<id>`.

## Known limits

- OUT is driven only while VCC to GND is 4.5 to 20 V (assumed range from the vendor sheets, which differ: 4.5 or 5 V minimum); outside it OUT floats and the warning `sensor-unpowered-<id>` is raised. The supply is found with a DC probe solve on throwaway memory, done only when the project has such a sensor.
- OUT is an ideal source: any load is driven to 3.3 V. The sheet gives no output current limit, and the BISS0001 output cannot source a large current.
- No output hold time, block time, retriggering or start-up period, so firmware written for the real timing is not exercised.
- No supply current: the quiescent current on the sheet (under 50 uA on the Particle sheet) is not drawn from VCC.
- Pin order on the board is unverified.
- Windows and macOS are unverified.

## Status

draft, reviewer: none yet, date: 2026-11-26
