# Validation card: DHT22 / AM2302 Temperature and Humidity Sensor

## Part

- Catalog kind: `dht22`
- Manufacturer and part number: Aosong AM2302 (sold as DHT22), 4-pin single row, 2.54 mm pitch.
- Package / dimensions source: AM2302 datasheet (Adafruit mirror), page 2, section 4 "Dimensions" with pin table and section 5 connection diagram.

## Accuracy label

`ideal`

## Sources

- Digital relative humidity & temperature sensor AM2302/DHT22, https://cdn-shop.adafruit.com/datasheets/Digital+humidity+and+temperature+sensor+AM2302.pdf, proprietary-own, accessed 2026-11-26. Listed in docs/ledgers/sources.json.

## Model

The sketch's DHT library calls return the part properties directly (`temperatureC`, `humidity`, defaults 24.5 C and 52 percent) through the interpreter (`src/simulation/cPythonRuntime.ts`, DHT object). No bit-level 1-wire signal appears on the DATA pin. The DHT library read is NaN, like the real library, unless `dht.begin()` ran and a sensor of the constructor's type (DHT22/DHT21 to a `dht22` part, DHT11 to a `dht11` part) has its DATA pin on the same net as the sketch's pin and its supply is at least 3.3 V (AM2302 supply minimum, section 7; the DHT11 minimum of 3.0 V is not checked against its datasheet). A missing pull-up on DATA is not checked.

Pin findings from the datasheet (page 2). The pin table prints: 1 VDD power supply, 2 DATA signal, 3 GND, 4 GND, counted left to right. The connection diagram on the same page wires only pins 1 (VDD), 2 (DATA, with a 1 k pull-up to VDD) and 4 (GND) and leaves pin 3 open. The catalog follows the diagram: VCC, DATA, NC, GND. The table entry for pin 3 looks like a typo in this datasheet, but this page does not settle it.

Datasheet values (section 3 and 7): supply 3.3 V to 5.5 V in the specification table (the electrical characteristics table lists 3.3 min, 5 typ, 6 max); humidity 0 to 100 %RH, temperature -40 to 80 C; accuracy humidity +-2 %RH typ (max +-5 %RH), temperature +-0.5 C; resolution 0.1; repeatability humidity +-1 %RH, temperature +-0.2 C; collecting period 2 s; measuring current 1 to 1.5 mA, standby 40 to 50 uA. Protocol: 40 bits = 16 bit RH + 16 bit temperature + 8 bit checksum, value / 10, temperature sign in the top bit.

## Test cases

- `src/__tests__/sensorModels.test.ts` - "DHT22 / AM2302: temperature and humidity reach the firmware library": 31.5 C and 64 percent set on the part are read back within 0.05.
- `src/__tests__/demoSamples.test.ts` - "weather station sample reads its DHT22": the sample prints the temperature and humidity set on the part (31.5 C / 64 percent and -5.5 C / 12 percent).
- `src/__tests__/pinouts.test.ts` - "dht22: pin 1 VDD, 2 DATA, 3 not connected, 4 GND" (records the table-versus-diagram difference).

## Known limits

- Wiring is checked for the Arduino DHT library only (DATA net, supply, type, begin). No 1-wire timing or checksum on the pin; libraries that bit-bang DATA themselves get nothing from the part. ESP-IDF code has no DHT API path in the interpreter; the weather-station sample therefore uses the Arduino DHT library.
- Accuracy, repeatability, 2 s collecting period, power-up 1 s settle time and supply range are not modelled; values are exact and update instantly.
- Values are not quantised to 0.1.
- No pull-up check: a missing 1 k pull-up on DATA is not a fault.

## Status

draft, reviewer: pending QA, date: 2026-11-26
