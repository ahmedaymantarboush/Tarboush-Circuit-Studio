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

The sketch's DHT library calls return the part properties (`temperatureC`, `humidity`) rounded to whole units, because the sheet gives a resolution of 1 degree C and 1 %RH (`dhtReading` in `src/simulation/sensorNoise.ts`; rounding to nearest is an assumption, the sheet gives only the resolution). The part answers only when the sketch's DHT type is `DHT11`, its DATA pin shares a net with the sketch's pin, GND is wired and VCC minus GND is at least 3.0 V (`readDht` in `simulationEngine.ts`); otherwise `readTemperature()` and `readHumidity()` return NaN, which prints as `nan`. Library `readTemperature` and `readHumidity` are declared `float` in DHT.h, so a whole value prints with two decimals (`12.00`). No single-wire signal appears on the data pin. The Adafruit library adds the tenths byte (`data[3] & 0x0f`) for DHT11 in newer versions; a real DHT11 sends 0 there, so whole units is what a sketch sees. Catalog defaults are 23 C and 48 percent.

Datasheet values for reference (not modelled): humidity range 20 to 90 %RH and temperature range 0 to 50 C, accuracy +-5 %RH and +-2 C, resolution 1 (page 1 table); supply 3 to 5.5 V, wait 1 s after power-up before sending commands (page 5); measuring current 0.5 to 2.5 mA and average 0.2 to 1 mA, sampling period at least 1 s (page 5). The catalog 2 mA draw sits inside the measuring range.

## Test cases

- `src/__tests__/firmwareParts.test.ts` - "dht11: DHT library returns the part temperature and humidity in whole units": 12.4 C and 33 percent set on a wired, powered part print as `12.00` and `33.00`; the ds18b20 test in the same file shows a sketch with no DHT part reads `nan`.
- `src/__tests__/noiseModel.test.ts` - "a dht11 reports whole degrees and whole percent (Aosong sheet: resolution 1), even when the part is set to fractions".
- `src/__tests__/pinouts.test.ts` - "dht11: VCC, DATA (SDA), GND on the 3-pin module; the bare DHT11 has 4 pins VDD, DATA, NC, GND (Aosong sheet, pin table)".

## Known limits

- No single-wire timing or checksum: a library that bit-bangs the data pin gets nothing from the part.
- Values change instantly and carry no error: the real part's accuracy is +-2 C and +-5 %RH and it samples once per second at most. Whole units are modelled, accuracy and sample rate are not.
- No supply range check, no 1 s power-up wait, no pull-up check.
- Two DHT11 parts on the same net read the first one found.

## Status

draft, reviewer: pending QA, date: 2026-11-26
