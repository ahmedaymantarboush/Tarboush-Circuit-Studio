# Validation card: DS3231 Real-Time Clock (I2C)

## Part

- Catalog kind: `ds3231-rtc`
- Manufacturer and part number: Maxim (Analog Devices) DS3231, I2C real-time clock with temperature sensor.
- Package / dimensions source: DS3231 datasheet (Adafruit mirror), page 1 pin configuration and page 18 pin description: 32kHz, VCC, INT/SQW, RST, GND, SDA, SCL (the catalog part shows 32K, SQW, SCL, SDA, VCC, GND).

## Accuracy label

`generic-model`

## Sources

- DS3231 datasheet (Maxim, Adafruit mirror), https://cdn-shop.adafruit.com/product-files/3013/DS3231.pdf, proprietary-own, accessed 2026-11-26. Listed in docs/ledgers/sources.json.

## Model

Register-level device in `src/simulation/devices/i2c.ts` (class `Ds3231`) at address 0x68, built by `src/simulation/devices/factory.ts` for the kind `ds3231-rtc`. Datasheet behaviour used:

- Slave address 1101000 (page 16).
- Time and date in BCD at 00h to 06h, day of week 1 to 7, century bit in the month register (address map, page 11); seconds roll into minutes, hours, days and years from the simulation clock.
- Status register 0Fh: the oscillator-stop flag (OSF) is set at power-up until the time is written, then cleared; only OSF and the alarm flags clear, EN32kHz is writable, BSY is read-only.
- Alarms (page 11 register map, page 12 Table 2 and text, opened 2026-11-27): Alarm 1 at 07h to 0Ah (seconds, minutes, hours, day/date), Alarm 2 at 0Bh to 0Dh (minutes, hours, day/date, matches at 00 seconds). Bit 7 of each register is a mask bit that ignores the field; DY/DT (bit 6 of the day/date register) selects day of week or date of month (a day-of-week alarm is compared with the day register the program wrote: the chip numbers days as the user defines, only counting up at midnight and wrapping 7 to 1, so Monday = 1 libraries work; a written 0 or 8-255 is ignored); the hours register can be in 12-hour form. The match is tested on the once-per-second update; a match sets A1F or A2F (status bits 0 and 1) whether or not the alarm interrupt is enabled, and the flags clear only by writing 0. A step of any length is handled arithmetically (a match anywhere inside it sets the flag; the scan covers at most 366 days because alarms repeat within a year); NaN, infinite and negative steps are ignored and a step is capped at about 100 years.
- Temperature registers 11h and 12h: two's complement, upper byte whole degrees, lower byte in 0.25 C steps (page 15). The value comes from the part's `temperatureC` property (default 24.5).
- Supply gate: the device answers only when VCC is at least 2.3 V (page 2, VCC 2.3 to 5.5 V). The catalog 0.2 mA draw is inside the active supply current figure of 200 uA at 3.63 V (page 3).

## Test cases

- `src/__tests__/i2c.test.ts` - "DS3231: BCD time, rollover, century, status flags": 31 Dec 2026 23:59:59 rolls into 2027, OSF is set until the time is written, -3.25 C reads back as 0xFD 0xC0.
- `src/__tests__/i2c.test.ts` - "DS3231 keeps time via RTClib, flags lost power until set, and reports temperature".
- `src/__tests__/ds3231Alarms.test.ts` - 26 tests: every Table 2 rate for both alarms, 12-hour hour registers (12 AM, 12 PM, 11 PM), date and day-of-week matching, A2 only at 00 seconds, flag set and clear-only behaviour, a 5 s step does not skip a match, huge and non-finite steps stay bounded, the written day register is honoured.
- `src/__tests__/i2c.test.ts` - "an I2C scanner finds only wired AND powered devices".
- `src/__tests__/pinouts.test.ts` - "ds3231-rtc: 32K SQW SCL SDA VCC GND at 0x68 (1101000, DS3231 sheet)".

## Known limits

- Supply loss: the model retains its configuration registers when the supply drops and returns (powered() only gates the bus), so the real part's power-on reset is not modelled. Ledger entry `i2c-models-keep-state-across-supply-loss`.
- The INT/SQW pin never moves: A1F and A2F set on a match, but the A1IE/A2IE interrupt enables and the pin output are not modelled. Configurations outside Table 2 are matched field by field (the sheet calls them illogical).
- The 32 kHz and SQW square-wave outputs are pins only. No aging offset, no trickle-style backup battery, no VBAT pin, no oscillator accuracy (the sheet gives +-2 ppm at 0 to 40 C, page 1).
- Temperature updates on every read, not every 64 seconds as in the device (page 8). Time starts from the simulation start time, not a real clock.
- The 12-hour mode bit is stored but the time is always presented in 24-hour form (alarm hour registers are decoded in either form).

## Status

draft, reviewer: pending QA, date: 2026-11-26
