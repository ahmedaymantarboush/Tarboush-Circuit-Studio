# Validation card: DHT11 Temperature and Humidity Sensor

## Part

- Catalog kind: `dht11`
- Manufacturer and part number: Aosong DHT11, 4-pin single row in the datasheet. The catalog part is the common 3-pin module with VCC, SDA (the DATA line) and GND; the sheet's pin 3 NC is not on the module.
- Package / dimensions source: DHT11 datasheet (Adafruit mirror, in Chinese), page 6, section 9 pin table: 1 VDD 3 to 5.5 VDC, 2 DATA single-wire serial, 3 NC leave open, 4 GND.

## Accuracy label

`ideal`

## Sources

- DHT11 datasheet (Aosong, Adafruit mirror), https://www.adafruit.com/datasheets/DHT11-chinese.pdf, proprietary-own, accessed 2026-11-26. Listed in docs/ledgers/sources.json.

## Model

The sketch's DHT library calls return the part properties directly (`temperatureC`, `humidity`) through the interpreter (`src/simulation/cPythonRuntime.ts`, DHT object, `readDht` in `simulationEngine.ts`). No single-wire signal appears on the data pin. The part found is the first DHT22 or DHT11 in the project. Catalog defaults are 23 C and 48 percent.

Datasheet values for reference (not modelled): humidity range 20 to 90 %RH and temperature range 0 to 50 C, accuracy +-5 %RH and +-2 C, resolution 1 (page 1 table); supply 3 to 5.5 V, wait 1 s after power-up before sending commands (page 5); measuring current 0.5 to 2.5 mA and average 0.2 to 1 mA, sampling period at least 1 s (page 5). The catalog 2 mA draw sits inside the measuring range.

## Test cases

- `src/__tests__/firmwareParts.test.ts` - "dht11: DHT library returns the part temperature and humidity": 12.5 C and 33 percent set on the part are printed by the sketch.
- `src/__tests__/pinouts.test.ts` - "dht11: VCC, DATA (SDA), GND on the 3-pin module; the bare DHT11 has 4 pins VDD, DATA, NC, GND (Aosong sheet, pin table)".

## Known limits

- No single-wire timing or checksum: a library that bit-bangs the data pin gets nothing from the part.
- Values are exact and change instantly. The real part reports whole degrees and whole percent, accuracy +-2 C and +-5 %RH, and one sample per second at most. None of that is modelled.
- No supply range check, no 1 s power-up wait, no pull-up check.
- A project with both a DHT22 and a DHT11 reads the first one found, whichever pin each is wired to.

## Status

draft, reviewer: pending QA, date: 2026-11-26
