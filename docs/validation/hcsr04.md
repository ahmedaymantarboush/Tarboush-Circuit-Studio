# Validation card: HC-SR04 Ultrasonic Distance Sensor

## Part

- Catalog kind: `hcsr04`
- Manufacturer and part number: Elecfreaks HC-SR04 ultrasonic ranging module.
- Package / dimensions source: Elecfreaks HC-SR04 datasheet (SparkFun mirror): wiring line "Vcc Trig Echo GND", module 45 x 20 x 15 mm.

## Accuracy label

`ideal`

## Sources

- Ultrasonic Ranging Module HC-SR04, Elecfreaks, https://cdn.sparkfun.com/datasheets/Sensors/Proximity/HCSR04.pdf, proprietary-own, accessed 2026-11-26. Listed in docs/ledgers/sources.json.

## Model

Ideal rangefinder with no acoustics. The part property `distanceCm` (slider 2 to 400 cm, default 42) is the target distance. When firmware calls `pulseIn` the interpreter returns `round(distanceCm x 58)` microseconds (`src/simulation/cPythonRuntime.ts`), the inverse of the datasheet formula "us / 58 = centimeters". The TRIG pulse and ECHO pin are not simulated as signals: `pulseIn` on any pin returns the value of the first HC-SR04 in the project.

Datasheet figures (Electric Parameter table): working voltage 5 V DC, working current 15 mA, range 2 cm to 400 cm, measuring angle 15 degrees, trigger input 10 us TTL pulse, module sends eight 40 kHz pulses, suggested measurement cycle over 60 ms. The catalog specs show range and angle.

## Test cases

- `src/__tests__/sensorModels.test.ts` - "HC-SR04: pulseIn returns echo microseconds, distance = us / 58": targets at 35, 120 and 300 cm; the sample sketch (which divides by 58) reads back exactly those values.
- `src/__tests__/pinouts.test.ts` - "hcsr04: Vcc Trig Echo GND ... 2-400 cm".

## Known limits

- No echo timing on the pin: a sketch that times ECHO with its own edge counting, or uses the NewPing / pulseInLong paths, gets nothing from this model.
- No 10 us trigger check, no 60 ms cycle limit, no beam angle, no soft targets or no-echo timeout; a distance outside 2 to 400 cm is not rejected by the model.
- The 5 V supply and 15 mA working current are not enforced.
- With several HC-SR04 parts in one project, all sketches see the first one.

## Status

draft, reviewer: pending QA, date: 2026-11-26
